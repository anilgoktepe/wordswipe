/**
 * backend/entitlement/entitlementPolicy.ts
 *
 * The one rule for "does this subscription have Premium right now".
 *
 *   environment not allowed on this server            → no  (environment_not_allowed)
 *   refunded / revoked (revocationDate, status 5)     → no  (revoked)
 *   in billing grace period (status 4, grace ahead)   → yes (inGracePeriod)
 *   expired (status 2)                                → no  (expired)
 *   billing retry without grace (status 3)            → no  (billing_retry)
 *   otherwise: paid period still running              → yes
 *
 * Auto-renew being switched off does not matter: the user paid for the
 * current period and keeps Premium until it ends.
 *
 * `status` is the App Store Server API subscription status (1 active,
 * 2 expired, 3 billing retry, 4 grace period, 5 revoked); null when the record
 * came from a signed transaction alone (non-strict development mode only).
 */

export type AppStoreEnvironment = 'Production' | 'Sandbox';

export interface EntitlementRecord {
  originalTransactionId: string;
  environment:    string;
  productId:      string;
  /** ms since epoch */
  expiresAt:      number;
  graceExpiresAt: number | null;
  revokedAt:      number | null;
  autoRenew:      boolean;
  status:         number | null;
  /** Where the record came from. */
  source:         'api' | 'notification' | 'jws';
  /** signedDate of the App Store data the record was built from (ordering). */
  signedAt:       number;
  updatedAt:      number;
}

export type InactiveReason = 'expired' | 'revoked' | 'billing_retry' | 'environment_not_allowed';

export type EntitlementDecision =
  | { active: true;  inGracePeriod: boolean }
  | { active: false; reason: InactiveReason };

/**
 * When Apple's App Store Server API cannot be reached, a stored record that
 * Apple itself confirmed (API answer or signed notification) within this
 * window may still issue a session.  Refunds also arrive as notifications, so
 * a recent record is not a refund blind spot.  A record built from the
 * device's signed transaction alone (development) never qualifies.
 */
export const APPLE_OUTAGE_GRACE_MS = 72 * 60 * 60 * 1000;

export function usableDuringAppleOutage(rec: EntitlementRecord | null, now: number): boolean {
  return rec !== null && rec.source !== 'jws' && now - rec.updatedAt <= APPLE_OUTAGE_GRACE_MS;
}

/**
 * M3: how long verify answers from Apple's last word on a subscription
 * instead of asking the App Store Server API again.  Without it, one valid
 * signed transaction replayed from many IPs costs one Apple call each, and
 * Apple's per-app quota is shared by every buyer.
 */
export const APPLE_RECHECK_REUSE_MS = 60_000;

/**
 * The stored record may stand in for a new Apple call when Apple itself
 * produced it (API answer or signed notification) less than
 * APPLE_RECHECK_REUSE_MS ago, for the same App Store environment, and the
 * device brings nothing newer: a renewal or new purchase has a later expiry
 * and is always checked with Apple at once.  A paid or grace period that
 * ended since Apple's answer is a billing transition (renewed? grace?) with
 * no newer transaction on the device: Apple is asked.  So is a device copy
 * that carries a revocation date (a refund the stored answer predates).  A
 * refund or revocation in the window also arrives by notification.
 */
export function reusableAppleCheck(
  rec: EntitlementRecord | null,
  tx: { environment: string; expiresAt: number; revokedAt: number | null },
  now: number,
): boolean {
  if (!rec || rec.source === 'jws' || rec.environment !== tx.environment || tx.revokedAt !== null) return false;
  const age = now - rec.updatedAt;
  if (age < 0 || age >= APPLE_RECHECK_REUSE_MS || tx.expiresAt > rec.expiresAt) return false;
  const endedSinceAnswer = (end: number | null) => end !== null && rec.updatedAt < end && end <= now;
  return !endedSinceAnswer(rec.expiresAt) && !endedSinceAnswer(rec.graceExpiresAt);
}

export function evaluateEntitlement(
  rec: EntitlementRecord,
  now: number,
  allowedEnvironments: readonly string[],
): EntitlementDecision {
  if (!allowedEnvironments.includes(rec.environment)) return { active: false, reason: 'environment_not_allowed' };
  if (rec.revokedAt !== null || rec.status === 5)       return { active: false, reason: 'revoked' };

  if (rec.status === 4) {
    if (rec.graceExpiresAt !== null && rec.graceExpiresAt > now) return { active: true, inGracePeriod: true };
    if (rec.expiresAt > now)                                     return { active: true, inGracePeriod: false };
    return { active: false, reason: 'billing_retry' };
  }
  if (rec.status === 2) return { active: false, reason: 'expired' };
  if (rec.status === 3) return { active: false, reason: 'billing_retry' };

  return rec.expiresAt > now
    ? { active: true, inGracePeriod: false }
    : { active: false, reason: 'expired' };
}
