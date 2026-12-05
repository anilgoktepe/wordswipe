/**
 * backend/entitlement/entitlementRoutes.ts
 *
 *   POST /api/entitlement/verify   { installId, transactions: [signed transaction JWS, …] }
 *   GET  /api/entitlement/status   Authorization: Bearer <session token>
 *   GET  /api/entitlement/policy   public: may Premium be sold (paidAiAvailable),
 *                                  and the daily analysis limit the paywall may
 *                                  quote (no other data)
 *
 * verify is how the app turns a StoreKit purchase into a Premium session:
 *
 *   1. every JWS must verify against Apple's root (jwsVerifier.ts) and be a
 *      subscription to one of OUR products in OUR bundle (signedData.ts);
 *   2. its App Store environment must be allowed on this server (production
 *      default: Production only).  Where Sandbox is allowed (TestFlight, App
 *      Review) it runs on its own quota and budget (paidAiGate.ts), and a
 *      Sandbox transaction can never take over a Production record;
 *   3. Apple's App Store Server API is asked for the subscription's CURRENT
 *      status (refund, revocation, expiry, grace) — the device's copy may be old.
 *      Apple's answer is reused for a minute unless the device brings a newer
 *      transaction, and concurrent verifies of one subscription share one
 *      call (M3, entitlementPolicy.ts reusableAppleCheck);
 *   4. the record is stored, the policy (entitlementPolicy.ts) decides, and an
 *      active subscription gets a 24 h session token bound to this device.
 *
 * Quota belongs to the subscription (originalTransactionId), not the device:
 * restoring on a new phone or sharing a signed transaction cannot multiply
 * paid usage.  At most MAX_DEVICES_PER_SUBSCRIPTION devices hold a session at
 * once; a new device is always admitted and the least recently verified one is
 * signed out.
 *
 * "premium: false" answers are 200 with a reason — they are normal states, not
 * errors.  503 means the server could not decide (fails closed: no token).
 */

import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { MAX_JWS_LENGTH } from '../apple/jwsVerifier';
import { AppleApiUnavailable } from '../apple/appStoreServerApi';
import { parseSubscriptionTransaction, type VerifiedTransaction } from '../apple/signedData';
import { evaluateEntitlement, reusableAppleCheck, usableDuringAppleOutage, type EntitlementRecord } from './entitlementPolicy';
import { issueSessionToken, verifySessionToken, bearerToken } from './sessionToken';
import { quotaSubject, featureLimit, subjectRef, utcDay, FEATURES } from '../paidAi/paidAiGate';
import { MAX_DEVICES_PER_SUBSCRIPTION, SESSION_TOKEN_TTL_SECONDS, type PaidAiRuntime } from '../paidAi/runtime';
import { entitlementStatusLimiter, entitlementVerifyLimiter } from '../middleware/rateLimiter';
import { getRequestId } from '../middleware/requestId';
import { log } from '../logger';

const MAX_TRANSACTIONS = 3;

const VerifySchema = z.object({
  installId:    z.string().regex(/^[A-Za-z0-9_-]{8,64}$/),
  transactions: z.array(z.string().min(1).max(MAX_JWS_LENGTH)).min(1).max(MAX_TRANSACTIONS),
});

/** Most to least informative, for the single reason a non-premium answer gives. */
const REASON_ORDER = ['revoked', 'expired', 'billing_retry', 'environment_not_allowed', 'not_found', 'invalid_transaction'];

const unavailable = (res: Response) =>
  res.status(503).json({ error: 'Premium verification is temporarily unavailable.', code: 'verification_unavailable' });

function quotaView(rt: PaidAiRuntime, otid: string, environment: string, now: number) {
  const { day, resetAt } = utcDay(now);
  const feature = FEATURES.sentenceAnalysis.name;
  return {
    sentenceAnalysis: {
      used:    rt.store!.usage(quotaSubject(otid, feature, environment), day),
      limit:   featureLimit(rt.gate, feature, environment),
      resetAt,
    },
  };
}

function entitlementView(rec: EntitlementRecord, inGracePeriod: boolean) {
  // accessUntil: the end of what the server granted — the grace period's end
  // while in grace.  The app keeps it to end offline Premium perks once it is
  // well past (src/config/premiumPolicy.ts).
  const accessUntil = inGracePeriod && rec.graceExpiresAt !== null ? rec.graceExpiresAt : rec.expiresAt;
  return {
    productId:     rec.productId,
    environment:   rec.environment,
    expiresAt:     new Date(rec.expiresAt).toISOString(),
    accessUntil:   new Date(accessUntil).toISOString(),
    autoRenew:     rec.autoRenew,
    inGracePeriod,
  };
}

/** What the policy answer needs beyond the paid AI runtime. */
export interface SalesConfig {
  /** OPENAI_API_KEY is set. */
  modelConfigured: boolean;
  /** AI_DAILY_GLOBAL_LIMIT (0 = kill switch). */
  dailyGlobalLimit: number;
}

/**
 * Whether Premium may be sold: everything a Premium analysis needs is
 * configured — entitlement verification and its store, the model, non-zero
 * USD budgets and a non-zero global daily limit.  Configuration only:
 * today's budget spent, a provider outage or a busy server are temporary and
 * do not stop sales.  The app starts no new purchase without `true`; restore
 * and subscription management never ask (verify keeps working for existing
 * subscribers).
 */
export function premiumForSale(rt: PaidAiRuntime, sales: SalesConfig): boolean {
  return rt.unavailableReason === null && rt.store !== null &&
    sales.modelConfigured && sales.dailyGlobalLimit > 0 &&
    rt.config.dailyBudgetMicroUsd > 0 && rt.config.monthlyBudgetMicroUsd > 0;
}

/** Apple calls in flight, by environment and subscription (M3 single flight). */
type AppleInFlight = Map<string, Promise<EntitlementRecord | 'not_found'>>;

export function createEntitlementRouter(rt: PaidAiRuntime, sales: SalesConfig): Router {
  const router = Router();
  const paidAiAvailable = premiumForSale(rt, sales);
  const inFlight: AppleInFlight = new Map();
  router.post('/verify', entitlementVerifyLimiter, (req, res) => {
    _verify(rt, inFlight, req, res).catch(() => {
      log.error('entitlement_verify_failed', getRequestId(res));
      if (!res.headersSent) unavailable(res);
    });
  });
  router.get('/status', entitlementStatusLimiter, (req, res) => _status(rt, req, res));
  // What the paywall may sell and promise.  Without this answer the app starts
  // no purchase and quotes no number.  Never cached: the purchase re-check
  // must reach the server (a cached "for sale" outlives a config change, and
  // a cached answer hides an outage).
  router.get('/policy', entitlementStatusLimiter, (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      paidAiAvailable,
      sentenceAnalysisDailyLimit: rt.config.premiumDailyAnalyses,
    });
  });
  return router;
}

async function _verify(rt: PaidAiRuntime, inFlight: AppleInFlight, req: Request, res: Response): Promise<void> {
  const reqId = getRequestId(res);
  const parsed = VerifySchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid request', code: 'invalid_request' });
    return;
  }
  if (rt.unavailableReason !== null || !rt.store) { unavailable(res); return; }

  const store = rt.store;
  const cfg = rt.config;
  const now = Date.now();

  // 1. Signature and fields.  Keep the newest transaction of each subscription.
  const newest = new Map<string, VerifiedTransaction>();
  for (const jws of parsed.data.transactions) {
    let tx: VerifiedTransaction | null = null;
    try { tx = parseSubscriptionTransaction(rt.verifier.verify(jws, now), cfg.bundleId); } catch { /* not App Store-signed */ }
    if (!tx) continue;
    const prev = newest.get(tx.originalTransactionId);
    if (!prev || tx.expiresAt > prev.expiresAt || (tx.expiresAt === prev.expiresAt && tx.signedAt > prev.signedAt)) {
      newest.set(tx.originalTransactionId, tx);
    }
  }
  if (newest.size === 0) {
    log.info('entitlement_verify', reqId, { premium: false, reason: 'invalid_transaction' });
    res.json({ premium: false, reason: 'invalid_transaction' });
    return;
  }

  // 2–4. Environment, current status from Apple, policy.
  const reasons: string[] = [];
  let couldNotDecide = false;
  let best: { rec: EntitlementRecord; inGracePeriod: boolean } | null = null;

  for (const tx of newest.values()) {
    const otid = tx.originalTransactionId;
    if (!cfg.allowedEnvironments.includes(tx.environment)) { reasons.push('environment_not_allowed'); continue; }

    if (rt.appleApi && reusableAppleCheck(store.getEntitlement(otid), tx, now)) {
      // M3: Apple answered for this subscription moments ago; nothing newer here.
    } else if (rt.appleApi) {
      const api = rt.appleApi;
      try {
        const key = `${tx.environment}:${otid}`;
        let call = inFlight.get(key);
        if (!call) {
          call = api.subscriptionRecord(tx.transactionId, otid, tx.environment, now)
            .finally(() => inFlight.delete(key));
          inFlight.set(key, call);
        }
        const fresh = await call;
        if (fresh === 'not_found') { reasons.push('not_found'); continue; }
        store.upsertEntitlement(fresh);
      } catch (err) {
        if (!(err instanceof AppleApiUnavailable)) throw err;
        log.warn('apple_api_unavailable', reqId, { why: err.message, subject: subjectRef(otid) });
        if (!usableDuringAppleOutage(store.getEntitlement(otid), now)) {
          couldNotDecide = true;
          continue;
        }
      }
    } else {
      // Development only — strict mode refuses to run without the API (env.ts).
      // The signed transaction alone: no refund or renewal status.
      store.upsertEntitlement({
        originalTransactionId: otid, environment: tx.environment, productId: tx.productId,
        expiresAt: tx.expiresAt, graceExpiresAt: null, revokedAt: tx.revokedAt, autoRenew: false,
        status: null, source: 'jws', signedAt: tx.signedAt, updatedAt: now,
      });
    }

    const rec = store.getEntitlement(otid);
    if (!rec) { couldNotDecide = true; continue; }
    // The stored record belongs to another App Store environment (the upsert
    // refuses to switch it): this transaction does not speak for that record.
    if (rec.environment !== tx.environment) { reasons.push('invalid_transaction'); continue; }
    const decision = evaluateEntitlement(rec, now, cfg.allowedEnvironments);
    if ('reason' in decision) { reasons.push(decision.reason); continue; }
    if (!best || rec.expiresAt > best.rec.expiresAt) best = { rec, inGracePeriod: decision.inGracePeriod };
  }

  if (best) {
    const otid = best.rec.originalTransactionId;
    const installId = parsed.data.installId;
    store.registerDevice(otid, installId, now, MAX_DEVICES_PER_SUBSCRIPTION);
    const exp = Math.floor(now / 1000) + SESSION_TOKEN_TTL_SECONDS;
    const token = issueSessionToken(rt.gate.tokenSecret, { sub: otid, dev: installId, env: best.rec.environment, exp }, now);
    log.info('entitlement_verify', reqId, { premium: true, subject: subjectRef(otid), environment: best.rec.environment, grace: best.inGracePeriod });
    res.json({
      premium:        true,
      token,
      tokenExpiresAt: new Date(exp * 1000).toISOString(),
      entitlement:    entitlementView(best.rec, best.inGracePeriod),
      quota:          quotaView(rt, otid, best.rec.environment, now),
    });
    return;
  }

  if (couldNotDecide) {
    log.warn('entitlement_verify', reqId, { premium: false, reason: 'verification_unavailable' });
    unavailable(res);
    return;
  }

  const reason = REASON_ORDER.find(r => reasons.includes(r)) ?? 'invalid_transaction';
  log.info('entitlement_verify', reqId, { premium: false, reason });
  res.json({ premium: false, reason });
}

function _status(rt: PaidAiRuntime, req: Request, res: Response): void {
  const token = bearerToken(req.headers.authorization);
  if (!token) { res.status(401).json({ error: 'Premium sign-in required.', code: 'auth_required' }); return; }
  if (rt.unavailableReason !== null || !rt.store) { unavailable(res); return; }

  const now = Date.now();
  const claims = verifySessionToken(rt.gate.tokenSecret, token, now);
  if (!claims) { res.status(401).json({ error: 'Premium sign-in expired. Please refresh.', code: 'invalid_token' }); return; }

  try {
    if (!rt.store.hasDevice(claims.sub, claims.dev)) {
      res.status(401).json({ error: 'This device was signed out of Premium. Please refresh.', code: 'device_not_registered' });
      return;
    }
    const rec = rt.store.getEntitlement(claims.sub);
    const decision = rec ? evaluateEntitlement(rec, now, rt.config.allowedEnvironments) : null;
    res.setHeader('Cache-Control', 'no-store');
    if (!rec || !decision || 'reason' in decision) {
      res.json({ premium: false, reason: decision && 'reason' in decision ? decision.reason : 'not_found' });
      return;
    }
    res.json({
      premium:     true,
      entitlement: entitlementView(rec, decision.inGracePeriod),
      quota:       quotaView(rt, claims.sub, rec.environment, now),
    });
  } catch {
    log.error('paid_ai_store_unavailable', getRequestId(res), { route: 'status' });
    unavailable(res);
  }
}
