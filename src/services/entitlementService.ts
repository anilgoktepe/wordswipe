/**
 * src/services/entitlementService.ts
 *
 * Client half of the server-side Premium entitlement (Sprint 6).
 *
 *   POST /api/entitlement/verify  { installId, transactions: [App Store JWS] }
 *     → { premium: true, token, tokenExpiresAt, entitlement, quota }
 *     → { premium: false, reason }
 *
 * Premium is decided ONLY by the server's verify answer.  A StoreKit event on
 * its own never makes the app Premium; the session token this answer carries
 * is what the paid endpoints accept.
 *
 *   • installId — random, persisted in AsyncStorage.  Not a secret: the server
 *     binds a session token to it and caps devices per subscription.
 *   • session token — kept in memory only (never persisted, never logged).
 *     Lost on restart; the app-level refresh verifies again on launch.
 *
 * Never log a token, a signed transaction, a transaction id or a sentence.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import { API_BASE_URL } from '../config/apiConfig';
import { readPremiumPolicy, type PremiumPolicyAnswer } from '../config/premiumPolicy';
import type { PaidAiSession, SessionTokenResult } from './detailedAnalysisService';

const INSTALL_ID_KEY = '@wordswipe_install_id';
/** The server's last access date for this device's subscription (epoch ms). */
const ACCESS_UNTIL_KEY = '@wordswipe_premium_access_until';
const VERIFY_URL = `${API_BASE_URL}/api/entitlement/verify`;
const POLICY_URL = `${API_BASE_URL}/api/entitlement/policy`;
const VERIFY_TIMEOUT_MS = 15_000;
/** A token this close to expiry is renewed before use. */
const TOKEN_RENEW_MARGIN_MS = 5 * 60_000;

// ─── Types ─────────────────────────────────────────────────────────────────────

export type VerifyResult =
  | { kind: 'premium' }
  | { kind: 'not_premium'; reason: string }
  /** 503, rate limit, bad request, network or unparseable answer — undecided. */
  | { kind: 'unavailable' };

// ─── Module state ──────────────────────────────────────────────────────────────

let _installId: Promise<string> | null = null;
let _session: { token: string; expiresAtMs: number } | null = null;
let _inflightRenewal: Promise<SessionTokenResult> | null = null;

/**
 * Supplies the device's current signed transactions for our products:
 * null = the store could not be asked, [] = none.  Registered by
 * subscriptionService once the IAP connection is up.
 */
let _transactionSource: (() => Promise<string[] | null>) | null = null;

export function setTransactionSource(source: () => Promise<string[] | null>): void {
  _transactionSource = source;
}

// ─── installId ─────────────────────────────────────────────────────────────────

const ID_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';

function _newInstallId(): string {
  let id = '';
  for (let i = 0; i < 32; i++) id += ID_ALPHABET[Math.floor(Math.random() * ID_ALPHABET.length)];
  return id;
}

function _getInstallId(): Promise<string> {
  if (!_installId) {
    _installId = (async () => {
      try {
        const saved = await AsyncStorage.getItem(INSTALL_ID_KEY);
        if (saved && /^[A-Za-z0-9]{16,64}$/.test(saved)) return saved;
      } catch { /* storage unavailable — fall through to a fresh id */ }
      const id = _newInstallId();
      AsyncStorage.setItem(INSTALL_ID_KEY, id).catch(() => {});
      return id;
    })();
  }
  return _installId;
}

// ─── Public policy ─────────────────────────────────────────────────────────────

/**
 * The server's sales policy: whether a new Premium purchase may start, and
 * the daily detailed-analysis limit the paywall may quote.  Never throws; no
 * answer → { sales: 'unknown', dailyLimit: null }.
 */
export async function fetchPremiumPolicy(): Promise<PremiumPolicyAnswer> {
  // No backend in this build: nothing can verify a purchase, so none may start.
  if (!API_BASE_URL) return { sales: 'not_for_sale', dailyLimit: null };
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), VERIFY_TIMEOUT_MS);
  try {
    const res = await fetch(POLICY_URL, { signal: controller.signal });
    return readPremiumPolicy(res.status, res.status === 200 ? await res.json() : null);
  } catch {
    return readPremiumPolicy(null, null);
  } finally {
    clearTimeout(timeoutId);
  }
}

// ─── Last known access date ────────────────────────────────────────────────────

/**
 * The accessUntil the server reported on its last Premium answer, or null when
 * unknown (never verified, or the last answer was not Premium).  Used only to
 * end local Premium perks after a long offline lapse — never to grant them.
 */
export async function lastKnownAccessUntil(): Promise<number | null> {
  try {
    const saved = await AsyncStorage.getItem(ACCESS_UNTIL_KEY);
    const ms = saved === null ? NaN : Number(saved);
    return Number.isFinite(ms) ? ms : null;
  } catch {
    return null;
  }
}

function _rememberAccessUntil(ms: number | null): void {
  (ms === null ? AsyncStorage.removeItem(ACCESS_UNTIL_KEY) : AsyncStorage.setItem(ACCESS_UNTIL_KEY, String(ms)))
    .catch(() => {});
}

// ─── Session token ─────────────────────────────────────────────────────────────

export function clearSession(): void {
  _session = null;
}

/** The in-memory token if it is still comfortably valid; never verifies. */
export function currentSessionToken(): string | null {
  if (!_session || _session.expiresAtMs - Date.now() <= TOKEN_RENEW_MARGIN_MS) return null;
  return _session.token;
}

/**
 * Sends 1–3 signed transactions to the server.  On a Premium answer the
 * session token is stored; on a non-Premium answer it is dropped; when the
 * server could not decide the current token (if any) is left alone — the
 * server re-checks the entitlement on every paid call anyway.
 */
export async function verifyTransactions(transactions: string[]): Promise<VerifyResult> {
  if (transactions.length === 0) return { kind: 'not_premium', reason: 'not_found' };
  if (!API_BASE_URL) return { kind: 'unavailable' };

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), VERIFY_TIMEOUT_MS);
  try {
    const installId = await _getInstallId();
    const res = await fetch(VERIFY_URL, {
      method:  'POST',
      headers: { 'Content-Type': 'application/json' },
      body:    JSON.stringify({ installId, transactions: transactions.slice(0, 3) }),
      signal:  controller.signal,
    });
    if (res.status !== 200) return { kind: 'unavailable' };

    const body = await res.json() as Record<string, unknown>;
    if (body.premium === true && typeof body.token === 'string') {
      const expiresAtMs = Date.parse(String(body.tokenExpiresAt));
      _session = { token: body.token, expiresAtMs: Number.isFinite(expiresAtMs) ? expiresAtMs : 0 };
      const accessUntil = Date.parse(String((body.entitlement as Record<string, unknown> | undefined)?.accessUntil));
      _rememberAccessUntil(Number.isFinite(accessUntil) ? accessUntil : null);
      return { kind: 'premium' };
    }
    if (body.premium === false) {
      _session = null;
      _rememberAccessUntil(null);
      return { kind: 'not_premium', reason: typeof body.reason === 'string' ? body.reason : 'not_found' };
    }
    return { kind: 'unavailable' };
  } catch {
    return { kind: 'unavailable' };
  } finally {
    clearTimeout(timeoutId);
  }
}

/**
 * A usable session token: the current one, or a fresh one from a verify of
 * the device's transactions.  Concurrent callers share one verify.
 */
export async function ensureToken(forceRenew = false): Promise<SessionTokenResult> {
  if (forceRenew) {
    _session = null;
  } else {
    const token = currentSessionToken();
    if (token) return { kind: 'token', token };
  }
  if (!_inflightRenewal) {
    _inflightRenewal = (async (): Promise<SessionTokenResult> => {
      const transactions = _transactionSource ? await _transactionSource() : null;
      if (transactions === null) return { kind: 'unavailable' };
      if (transactions.length === 0) {
        _session = null;
        return { kind: 'not_premium', reason: 'not_found' };
      }
      const result = await verifyTransactions(transactions);
      if (result.kind === 'not_premium') return result;
      const token = currentSessionToken();
      return result.kind === 'premium' && token ? { kind: 'token', token } : { kind: 'unavailable' };
    })().finally(() => { _inflightRenewal = null; });
  }
  return _inflightRenewal;
}

/** What the paid Sentence Builder analysis uses to authenticate. */
export const paidAiSession: PaidAiSession = {
  getToken: (renew: boolean) => ensureToken(renew),
};
