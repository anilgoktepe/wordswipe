/**
 * backend/apple/appStoreServerApi.ts
 *
 * Asks Apple for the current status of a subscription:
 *   GET /inApps/v1/subscriptions/{transactionId}   (Get All Subscription Statuses)
 *
 * A signed transaction from the device proves a purchase happened; only this
 * call (or a signed App Store Server Notification) tells whether it has since
 * been refunded, revoked, renewed or entered billing retry / grace period.
 *
 * Authentication: an ES256 JWT signed with the App Store Connect In-App
 * Purchase key (kid = APPLE_IAP_KEY_ID, iss = APPLE_IAP_ISSUER_ID,
 * aud = "appstoreconnect-v1", bid = bundle id, exp ≤ 60 min — 5 min here).
 *
 * The answer is trusted only after its own checks: response bundleId and
 * environment match, appAppleId matches when Apple sends it, and the signed
 * transaction / renewal info inside verify like any other App Store JWS.
 */

import { sign as cryptoSign, type KeyObject } from 'crypto';
import type { AppleJwsVerifier } from './jwsVerifier';
import { parseRenewalInfo, parseSubscriptionTransaction } from './signedData';
import type { AppStoreEnvironment, EntitlementRecord } from '../entitlement/entitlementPolicy';

const BASE_URLS: Record<AppStoreEnvironment, string> = {
  Production: 'https://api.storekit.apple.com',
  Sandbox:    'https://api.storekit-sandbox.apple.com',
};
const TIMEOUT_MS   = 5_000;
const JWT_LIFETIME = 5 * 60;   // seconds

/** Apple could not be asked (network, timeout, 5xx, 401, 429, malformed answer). */
export class AppleApiUnavailable extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AppleApiUnavailable';
  }
}

export interface AppStoreServerApiOptions {
  keyId:        string;
  issuerId:     string;
  privateKey:   KeyObject;
  bundleId:     string;
  appAppleId:   number | null;
  verifier:     AppleJwsVerifier;
  /** Test mode only (env.ts): one loopback URL in place of Apple's hosts. */
  baseUrlOverride: string | null;
}

export class AppStoreServerApi {
  constructor(private readonly o: AppStoreServerApiOptions) {}

  private _jwt(): string {
    const iat = Math.floor(Date.now() / 1000);
    const b64 = (v: object) => Buffer.from(JSON.stringify(v)).toString('base64url');
    const input = `${b64({ alg: 'ES256', kid: this.o.keyId, typ: 'JWT' })}.${b64({
      iss: this.o.issuerId, iat, exp: iat + JWT_LIFETIME, aud: 'appstoreconnect-v1', bid: this.o.bundleId,
    })}`;
    const sig = cryptoSign('sha256', Buffer.from(input), { key: this.o.privateKey, dsaEncoding: 'ieee-p1363' });
    return `${input}.${sig.toString('base64url')}`;
  }

  /**
   * The current record for subscription `originalTransactionId`, looked up by
   * one of its transaction ids, or 'not_found' when Apple does not know it.
   * @throws {AppleApiUnavailable} when Apple's answer could not be obtained or trusted.
   */
  async subscriptionRecord(
    transactionId: string,
    originalTransactionId: string,
    environment: AppStoreEnvironment,
    now: number = Date.now(),
  ): Promise<EntitlementRecord | 'not_found'> {
    const base = this.o.baseUrlOverride ?? BASE_URLS[environment];
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    let res: Response;
    try {
      res = await fetch(`${base}/inApps/v1/subscriptions/${encodeURIComponent(transactionId)}`, {
        headers: { Authorization: `Bearer ${this._jwt()}` },
        signal:  controller.signal,
      });
    } catch {
      throw new AppleApiUnavailable('request failed or timed out');
    } finally {
      clearTimeout(timer);
    }

    if (res.status === 404) return 'not_found';
    if (res.status !== 200) throw new AppleApiUnavailable(`HTTP ${res.status}`);

    let body: any;
    try { body = await res.json(); } catch { throw new AppleApiUnavailable('response is not JSON'); }
    if (body?.bundleId !== this.o.bundleId || body?.environment !== environment) {
      throw new AppleApiUnavailable('response is for another app or environment');
    }
    if (this.o.appAppleId !== null && body.appAppleId !== undefined && Number(body.appAppleId) !== this.o.appAppleId) {
      throw new AppleApiUnavailable('response is for another app id');
    }

    const entries: any[] = Array.isArray(body.data)
      ? body.data.flatMap((g: any) => (Array.isArray(g?.lastTransactions) ? g.lastTransactions : []))
      : [];
    const entry = entries.find(e => e?.originalTransactionId === originalTransactionId);
    if (!entry) return 'not_found';

    let tx, renewal;
    try {
      tx      = parseSubscriptionTransaction(this.o.verifier.verify(entry.signedTransactionInfo, now), this.o.bundleId);
      renewal = entry.signedRenewalInfo ? parseRenewalInfo(this.o.verifier.verify(entry.signedRenewalInfo, now)) : null;
    } catch {
      throw new AppleApiUnavailable('signed data in the response does not verify');
    }
    if (!tx || tx.originalTransactionId !== originalTransactionId || tx.environment !== environment ||
        (renewal && renewal.originalTransactionId !== originalTransactionId)) {
      throw new AppleApiUnavailable('signed data in the response does not match the request');
    }
    const status = Number(entry.status);
    if (!Number.isInteger(status) || status < 1 || status > 5) {
      throw new AppleApiUnavailable('unknown subscription status');   // fail closed, never guess
    }

    return {
      originalTransactionId,
      environment,
      productId:      tx.productId,
      expiresAt:      tx.expiresAt,
      graceExpiresAt: renewal?.graceExpiresAt ?? null,
      revokedAt:      tx.revokedAt,
      autoRenew:      renewal?.autoRenew ?? false,
      status,
      source:         'api',
      signedAt:       Math.max(tx.signedAt, renewal?.signedAt ?? 0),
      updatedAt:      now,
    };
  }
}
