/**
 * backend/paidAi/paidAiGate.ts
 *
 * The single authorization path in front of every paid provider call
 * (OpenAI analysis, DeepL translation).  Nothing reaches a paid provider
 * without a "reserved" answer from here.
 *
 *   1. credential present           → else 401 auth_required
 *   2. paid features configured     → else 503 paid_ai_unavailable
 *   3. session token valid          → else 401 invalid_token
 *   4. call can be priced           → else 503 paid_ai_unavailable
 *   5. device still registered      → else 401 device_not_registered
 *   6. subscription active now      → else 402 entitlement_inactive
 *                                        / 403 environment_not_allowed
 *      (the token's environment must be the record's: a Sandbox session never
 *      draws on a Production subscription, nor the reverse)
 *   7. atomic reservation (one SQLite transaction):
 *        duplicate of a running call    → 409 analysis_in_progress
 *        duplicate of a finished call   → its stored result, no charge
 *        daily quota spent              → 429 quota_exhausted
 *        daily / monthly USD budget     → 503 budget_exhausted
 *   Store failure anywhere in 5–7     → 503 store_unavailable
 *
 * Sandbox purchases (TestFlight, App Review) cost the buyer nothing, so they
 * use their own quota subject, their own daily limit and their own USD budget
 * periods ("sbx:…"): test traffic can neither spend nor be refused by the
 * Production budget.
 *
 * The client's own claims (isPremium, user id, transaction id in the body or
 * headers) are never read.  Identity comes only from the server-signed
 * session token, and Premium only from the stored, App Store-verified record.
 *
 * Every grant must end in exactly one settle() or cancel() — see the callers.
 *
 * Steps 1–6 are also available alone (authorizePaidSession): a caller that
 * must refuse a request before any quota is reserved (an example copy, A11)
 * or that makes no paid call at all (award recovery) uses them, then
 * reservePaidCall for step 7.
 */

import { createHash } from 'crypto';
import { bearerToken, verifySessionToken, type SessionClaims } from '../entitlement/sessionToken';
import { evaluateEntitlement } from '../entitlement/entitlementPolicy';
import type { PaidAiStore, SettleInput } from '../store/paidAiStore';
import { log } from '../logger';

export const FEATURES = {
  sentenceAnalysis: { name: 'sentence-analysis' },
  translation:      { name: 'translation' },
} as const;

export type Feature = typeof FEATURES[keyof typeof FEATURES];
export type FeatureName = Feature['name'];

export interface GateDeps {
  store:                 PaidAiStore | null;
  tokenSecret:           string;
  now:                   () => number;
  allowedEnvironments:   readonly string[];
  limits:                Record<FeatureName, number>;
  dailyBudgetMicroUsd:   number;
  monthlyBudgetMicroUsd: number;
  /** The same three for Sandbox purchases. */
  sandboxLimits:                Record<FeatureName, number>;
  sandboxDailyBudgetMicroUsd:   number;
  sandboxMonthlyBudgetMicroUsd: number;
  /** Non-null → paid features are off (configuration); never a secret. */
  unavailableReason:     string | null;
}

export interface QuotaInfo { used: number; limit: number; resetAt: string }

export interface GateRequest {
  authorization:    unknown;
  feature:          Feature;
  /** Identical material from the same subscription = the same request.  null → no dedupe. */
  dedupeMaterial:   string | null;
  /** Worst-case cost of the call; null = unpriced → refused. */
  estimateMicroUsd: number | null;
}

export interface SessionRequest {
  authorization:     unknown;
  /** Worst-case cost of the paid call this is for; null = unpriced → refused.  Omitted when no paid call follows. */
  estimateMicroUsd?: number | null;
}

// `kind` is the discriminant: boolean literals do not narrow without strictNullChecks.
export type GateDenied = { ok: false; kind: 'denied'; status: number; body: Record<string, unknown>; headers: Record<string, string> };

/** Steps 1–6 passed: a valid session on a registered device with an active subscription. */
export type PaidSession = { ok: true; kind: 'session'; claims: SessionClaims; environment: string; now: number };

export type GateResult =
  | GateDenied
  | { ok: true; kind: 'cached'; claims: SessionClaims; result: string }
  | { ok: true; kind: 'reserved'; claims: SessionClaims; quota: QuotaInfo; headers: Record<string, string>;
      /** The duplicate key of this call (null without dedupe material). */
      evalKey: string | null;
      settle(outcome: SettleInput): void; cancel(): void };

/** UTC day and the instant it ends. */
export function utcDay(now: number): { day: string; month: string; resetAt: string } {
  const d = new Date(now);
  const next = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1);
  const iso = d.toISOString();
  return { day: iso.slice(0, 10), month: iso.slice(0, 7), resetAt: new Date(next).toISOString() };
}

/** Non-reversible label for logs: never log a transaction id or token. */
export function subjectRef(originalTransactionId: string): string {
  return createHash('sha256').update(`wordswipe-sub:${originalTransactionId}`).digest('hex').slice(0, 12);
}

const isSandbox = (environment: string) => environment === 'Sandbox';

export function quotaSubject(originalTransactionId: string, feature: FeatureName, environment: string): string {
  return `${isSandbox(environment) ? 'sbx' : 'sub'}:${originalTransactionId}:${feature}`;
}

/** The subscription itself, across features (the Sentence Builder XP ledger). */
export function accountSubject(originalTransactionId: string, environment: string): string {
  return `${isSandbox(environment) ? 'sbx' : 'sub'}:${originalTransactionId}`;
}

/** The daily quota of `feature` for a purchase from `environment`. */
export function featureLimit(deps: GateDeps, feature: FeatureName, environment: string): number {
  return (isSandbox(environment) ? deps.sandboxLimits : deps.limits)[feature];
}

function deny(status: number, code: string, message: string, extra: Record<string, unknown> = {}, headers: Record<string, string> = {}): GateDenied {
  return { ok: false, kind: 'denied', status, body: { error: message, code, ...extra }, headers };
}

function quotaHeaders(q: QuotaInfo): Record<string, string> {
  return {
    'X-Quota-Limit':     String(q.limit),
    'X-Quota-Remaining': String(Math.max(0, q.limit - q.used)),
    'X-Quota-Reset':     q.resetAt,
  };
}

/** Steps 1–6.  Touches no quota and no budget. */
export function authorizePaidSession(deps: GateDeps, req: SessionRequest): GateDenied | PaidSession {
  const token = bearerToken(req.authorization);
  if (!token) return deny(401, 'auth_required', 'Premium sign-in required.');

  if (deps.unavailableReason !== null || !deps.store) {
    return deny(503, 'paid_ai_unavailable', 'Premium analysis is temporarily unavailable.');
  }

  const now = deps.now();
  const claims = verifySessionToken(deps.tokenSecret, token, now);
  if (!claims) return deny(401, 'invalid_token', 'Premium sign-in expired. Please refresh.');

  if (req.estimateMicroUsd !== undefined && (req.estimateMicroUsd === null || !Number.isFinite(req.estimateMicroUsd))) {
    return deny(503, 'paid_ai_unavailable', 'Premium analysis is temporarily unavailable.');
  }

  const store = deps.store;
  try {
    if (!store.hasDevice(claims.sub, claims.dev)) {
      return deny(401, 'device_not_registered', 'This device was signed out of Premium. Please refresh.');
    }
    const rec = store.getEntitlement(claims.sub);
    if (!rec) return deny(402, 'entitlement_inactive', 'Premium is not active.');
    if (rec.environment !== claims.env) {
      return deny(403, 'environment_not_allowed', 'This purchase is not valid on this server.');
    }
    const decision = evaluateEntitlement(rec, now, deps.allowedEnvironments);
    if ('reason' in decision) {
      return decision.reason === 'environment_not_allowed'
        ? deny(403, 'environment_not_allowed', 'This purchase is not valid on this server.')
        : deny(402, 'entitlement_inactive', 'Premium is not active.', { reason: decision.reason });
    }
    return { ok: true, kind: 'session', claims, environment: rec.environment, now };
  } catch {
    log.error('paid_ai_store_unavailable', null, { stage: 'session' });
    return deny(503, 'store_unavailable', 'Premium analysis is temporarily unavailable.');
  }
}

/** Step 7 for a session from authorizePaidSession. */
export function reservePaidCall(deps: GateDeps, session: PaidSession, req: GateRequest): GateResult {
  if (req.estimateMicroUsd === null || !Number.isFinite(req.estimateMicroUsd) || !deps.store) {
    return deny(503, 'paid_ai_unavailable', 'Premium analysis is temporarily unavailable.');
  }
  const store = deps.store;
  const { claims, environment, now } = session;
  const { day, month, resetAt } = utcDay(now);
  try {
    const sandbox = isSandbox(environment);
    const limit   = featureLimit(deps, req.feature.name, environment);
    const subject = quotaSubject(claims.sub, req.feature.name, environment);
    const periodPrefix = sandbox ? 'sbx:' : '';
    const dedupeKey = req.dedupeMaterial === null ? null
      : createHash('sha256').update(`${subject}\n${req.dedupeMaterial}`).digest('hex');
    const outcome = store.reserve({
      subject, day, limit,
      dailyPeriod: `${periodPrefix}d:${day}`, monthlyPeriod: `${periodPrefix}m:${month}`,
      estimateMicroUsd: req.estimateMicroUsd,
      dailyBudgetMicroUsd:   sandbox ? deps.sandboxDailyBudgetMicroUsd   : deps.dailyBudgetMicroUsd,
      monthlyBudgetMicroUsd: sandbox ? deps.sandboxMonthlyBudgetMicroUsd : deps.monthlyBudgetMicroUsd,
      dedupeKey, now,
    });

    switch (outcome.kind) {
      case 'cached':
        return { ok: true, kind: 'cached', claims, result: outcome.result };
      case 'in_progress':
        return deny(409, 'analysis_in_progress', 'This request is already being processed.', {}, { 'Retry-After': '2' });
      case 'quota': {
        const q = { used: outcome.used, limit, resetAt };
        return deny(429, 'quota_exhausted', 'Daily Premium limit reached.', { limit, used: outcome.used, resetAt }, quotaHeaders(q));
      }
      case 'budget':
        log.warn('paid_ai_budget_exhausted', null, { feature: req.feature.name, sandbox });
        return deny(503, 'budget_exhausted', 'Premium analysis is temporarily unavailable.');
      case 'reserved': {
        const id = outcome.id;
        const quota = { used: outcome.used, limit, resetAt };
        const safely = (what: string, fn: () => void) => {
          try { fn(); } catch { log.error('paid_ai_store_write_failed', null, { what }); }
        };
        return {
          ok: true, kind: 'reserved', claims, quota, headers: quotaHeaders(quota), evalKey: dedupeKey,
          settle: (o: SettleInput) => safely('settle', () => store.settle(id, o)),
          cancel: () => safely('cancel', () => store.cancel(id)),
        };
      }
    }
  } catch {
    log.error('paid_ai_store_unavailable', null, { feature: req.feature.name });
    return deny(503, 'store_unavailable', 'Premium analysis is temporarily unavailable.');
  }
}

/** Steps 1–7 in one call. */
export function authorizePaidCall(deps: GateDeps, req: GateRequest): GateResult {
  const session = authorizePaidSession(deps, { authorization: req.authorization, estimateMicroUsd: req.estimateMicroUsd });
  if (session.kind === 'denied') return session;
  return reservePaidCall(deps, session, req);
}
