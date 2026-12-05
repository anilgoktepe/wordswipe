/**
 * backend/apple/notificationsRoute.ts
 *
 *   POST /api/apple/notifications   { signedPayload }   (App Store Server Notifications V2)
 *
 * Apple calls this URL when a subscription changes: renewal, expiry, billing
 * problems, and — the reason it exists — REFUND and REVOKE, which must remove
 * Premium without waiting for the app to re-verify.  Configure the URL in App
 * Store Connect (docs/subscription-architecture.md).
 *
 * Trust: the payload is accepted only if it verifies against Apple's root
 * (jwsVerifier.ts) and names our bundle id (and our app id when Apple sends
 * it).  Anyone can POST here; nobody but Apple can produce a valid signature.
 * The nested signed transaction and renewal info are verified the same way.
 *
 * Responses: 200 when handled or deliberately ignored (Apple stops retrying),
 * 400 when the signature or shape is wrong, 503 / 500 when we could not apply
 * it (Apple retries later).  Each notificationUUID is applied once: its mark
 * and its entitlement change are one transaction (L4).
 */

import { Router, Request, Response } from 'express';
import { normalizeEnvironment, parseRenewalInfo, parseSubscriptionTransaction } from './signedData';
import { MAX_NOTIFICATION_JWS_LENGTH } from './jwsVerifier';
import { subjectRef } from '../paidAi/paidAiGate';
import type { PaidAiRuntime } from '../paidAi/runtime';
import { getRequestId } from '../middleware/requestId';
import { appleNotificationsLimiter } from '../middleware/rateLimiter';
import { log } from '../logger';

const REVOKING_TYPES = new Set(['REFUND', 'REVOKE']);
const UUID_RE = /^[A-Za-z0-9-]{1,64}$/;

export function createAppleNotificationsRouter(rt: PaidAiRuntime): Router {
  const router = Router();
  router.post('/', appleNotificationsLimiter, (req, res) => _handle(rt, req, res));
  return router;
}

function _handle(rt: PaidAiRuntime, req: Request, res: Response): void {
  const reqId = getRequestId(res);
  if (rt.unavailableReason !== null || !rt.store) {
    res.status(503).json({ error: 'unavailable' });
    return;
  }
  const store = rt.store;
  const cfg = rt.config;
  const now = Date.now();

  let p: Record<string, any>;
  try {
    p = rt.verifier.verify(req.body?.signedPayload, now, MAX_NOTIFICATION_JWS_LENGTH);
  } catch {
    log.warn('apple_notification_rejected', reqId, { why: 'signature' });
    res.status(400).json({ error: 'invalid signature' });
    return;
  }

  const type = typeof p.notificationType === 'string' ? p.notificationType : '';
  const uuid = typeof p.notificationUUID === 'string' && UUID_RE.test(p.notificationUUID) ? p.notificationUUID : '';
  const data = p.data && typeof p.data === 'object' ? p.data : null;
  const environment = normalizeEnvironment(data?.environment);
  if (!type || !uuid || !data || !environment || data.bundleId !== cfg.bundleId ||
      (cfg.appAppleId !== null && data.appAppleId !== undefined && Number(data.appAppleId) !== cfg.appAppleId)) {
    log.warn('apple_notification_rejected', reqId, { why: 'payload', type: type.slice(0, 40) });
    res.status(400).json({ error: 'invalid notification' });
    return;
  }

  // Everything that only reads the payload happens first; the mark and the
  // entitlement write then commit together (L4): a crash in between leaves
  // neither, and Apple's retry applies the notification.
  let tx: ReturnType<typeof parseSubscriptionTransaction> | null;
  let renewal: ReturnType<typeof parseRenewalInfo> | null = null;
  try {
    tx = data.signedTransactionInfo
      ? parseSubscriptionTransaction(rt.verifier.verify(data.signedTransactionInfo, now), cfg.bundleId)
      : null;
    if (tx && tx.environment === environment && data.signedRenewalInfo) {
      renewal = parseRenewalInfo(rt.verifier.verify(data.signedRenewalInfo, now));
    }
  } catch {
    log.error('apple_notification_failed', reqId, { type });
    res.status(500).json({ error: 'not applied' });
    return;
  }

  let applied = false;
  let fresh: boolean;
  try {
    fresh = store.applyNotificationOnce(uuid, now, () => {
      // TEST notifications, other products, consumables: recorded, nothing to apply.
      if (!tx || tx.environment !== environment) return;
      const prior = store.getEntitlement(tx.originalTransactionId);
      const signedAt = typeof p.signedDate === 'number' ? p.signedDate : tx.signedAt;
      const revokedAt = type === 'REFUND_REVERSED' ? null
        : tx.revokedAt ?? (REVOKING_TYPES.has(type) ? signedAt : null);
      const status = Number.isInteger(data.status) && data.status >= 1 && data.status <= 5 ? data.status : null;
      applied = store.upsertEntitlement({
        originalTransactionId: tx.originalTransactionId,
        environment,
        productId:      tx.productId,
        expiresAt:      tx.expiresAt,
        graceExpiresAt: renewal?.graceExpiresAt ?? null,
        revokedAt,
        autoRenew:      renewal ? renewal.autoRenew : prior?.autoRenew ?? false,
        status:         revokedAt !== null ? 5 : status,
        source:         'notification',
        signedAt,
        updatedAt:      now,
      });
    });
  } catch {
    // Rolled back with its mark: Apple's retry applies it.
    log.error('apple_notification_failed', reqId, { type });
    res.status(500).json({ error: 'not applied' });
    return;
  }

  if (!fresh) {
    log.info('apple_notification_duplicate', reqId, { type });
  } else if (!tx || tx.environment !== environment) {
    log.info('apple_notification_ignored', reqId, { type });
  } else {
    log.info('apple_notification_applied', reqId, { type, applied, subject: subjectRef(tx.originalTransactionId), environment });
  }
  res.json({ ok: true });
}
