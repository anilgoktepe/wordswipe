/**
 * backend/apple/signedData.ts
 *
 * Field checks for App Store-signed payloads AFTER their signature has been
 * verified (jwsVerifier.ts).  A valid signature proves Apple signed the data;
 * these checks prove the data is about THIS app's Premium subscription:
 *
 *   bundleId     = our bundle id           (another app's purchase is not ours)
 *   productId    ∈ our subscription ids    (another product does not grant Premium)
 *   type         = Auto-Renewable Subscription
 *   environment  = Production | Sandbox    (Xcode / local StoreKit testing never)
 *   ids, dates   present and well-formed
 *
 * Returns null on any mismatch — callers treat it as "not a valid Premium
 * transaction".
 */

import { ALL_PRODUCT_IDS } from '../../src/config/subscriptionProducts';
import type { AppStoreEnvironment } from '../entitlement/entitlementPolicy';

const ID_RE = /^\d{1,32}$/;

export interface VerifiedTransaction {
  transactionId:         string;
  originalTransactionId: string;
  productId:             string;
  environment:           AppStoreEnvironment;
  expiresAt:             number;
  revokedAt:             number | null;
  signedAt:              number;
}

export interface VerifiedRenewal {
  originalTransactionId: string;
  autoRenew:             boolean;
  graceExpiresAt:        number | null;
  signedAt:              number;
}

/** App Store Server Notifications may spell the environment in lower case. */
export function normalizeEnvironment(v: unknown): AppStoreEnvironment | null {
  if (typeof v !== 'string') return null;
  const s = v.toLowerCase();
  return s === 'production' ? 'Production' : s === 'sandbox' ? 'Sandbox' : null;
}

const _ms = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null);

export function parseSubscriptionTransaction(p: Record<string, unknown>, bundleId: string): VerifiedTransaction | null {
  const environment = normalizeEnvironment(p.environment);
  const expiresAt   = _ms(p.expiresDate);
  const signedAt    = _ms(p.signedDate);
  if (p.bundleId !== bundleId) return null;
  if (typeof p.productId !== 'string' || !(ALL_PRODUCT_IDS as readonly string[]).includes(p.productId)) return null;
  if (p.type !== 'Auto-Renewable Subscription') return null;
  if (!environment || expiresAt === null || signedAt === null) return null;
  if (typeof p.transactionId !== 'string' || !ID_RE.test(p.transactionId)) return null;
  if (typeof p.originalTransactionId !== 'string' || !ID_RE.test(p.originalTransactionId)) return null;
  return {
    transactionId:         p.transactionId,
    originalTransactionId: p.originalTransactionId,
    productId:             p.productId,
    environment,
    expiresAt,
    revokedAt:             _ms(p.revocationDate),
    signedAt,
  };
}

export function parseRenewalInfo(p: Record<string, unknown>): VerifiedRenewal | null {
  const signedAt = _ms(p.signedDate);
  if (typeof p.originalTransactionId !== 'string' || !ID_RE.test(p.originalTransactionId) || signedAt === null) return null;
  return {
    originalTransactionId: p.originalTransactionId,
    autoRenew:             p.autoRenewStatus === 1,
    graceExpiresAt:        _ms(p.gracePeriodExpiresDate),
    signedAt,
  };
}
