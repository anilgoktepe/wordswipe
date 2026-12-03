/**
 * src/config/premiumPolicy.ts
 *
 * Premium policy values shared by the app and the server.
 *
 * The server is the authority for the daily limit: PREMIUM_DAILY_AI_ANALYSES
 * on the server overrides the default below.  The app never quotes this
 * default — the paywall shows the number GET /api/entitlement/policy reports,
 * or no number at all when the server cannot be asked.
 *
 * Decision 2026-12-01 (docs/product/monetization.md): Free users get no paid
 * AI at all; Premium starts at 50 detailed analyses per UTC day.  This is a
 * launch value, not a final commercial limit.
 *
 * Pure TypeScript — no React Native import — so backend code can import it.
 */

/** Server default: detailed (GPT) Sentence Builder analyses per Premium subscription per UTC day. */
export const PREMIUM_DAILY_AI_ANALYSES_DEFAULT = 50;

/**
 * How long past the server's last known access date (accessUntil) the app
 * keeps local Premium perks while it cannot reach the server or the store.
 * A renewal that happened while offline is unknown to the device, so a paid
 * subscription keeps working through a short outage; a lapsed one does not
 * keep its perks indefinitely.  Product parameter, not an Apple rule.
 */
export const OFFLINE_PREMIUM_GRACE_MS = 3 * 24 * 60 * 60 * 1000;

/**
 * Whether local Premium perks should end although the entitlement check could
 * not be completed: true only when the server's last access date is known and
 * more than OFFLINE_PREMIUM_GRACE_MS ago.  Unknown (null) → keep the last answer.
 */
export function offlinePremiumLapsed(accessUntilMs: number | null, now: number): boolean {
  if (accessUntilMs === null || !Number.isFinite(accessUntilMs)) return false;
  return now > accessUntilMs + OFFLINE_PREMIUM_GRACE_MS;
}

/**
 * May a new Premium purchase start?  From the server's answer to
 * GET /api/entitlement/policy (status null = no answer: offline, timeout).
 *
 *   for_sale      — the server says Premium AI is configured
 *   not_for_sale  — the server says it is not: no purchase, a lasting state
 *   unknown       — no usable answer: no purchase, a temporary state (retry)
 *
 * Restore and subscription management never depend on this.
 */
export type PremiumSales = 'for_sale' | 'not_for_sale' | 'unknown';

export interface PremiumPolicyAnswer {
  sales: PremiumSales;
  /** The server's daily detailed-analysis limit; null when not known. */
  dailyLimit: number | null;
}

export function readPremiumPolicy(status: number | null, body: unknown): PremiumPolicyAnswer {
  const b = status === 200 && body && typeof body === 'object' ? body as Record<string, unknown> : null;
  const available = b?.paidAiAvailable;
  const limit = b?.sentenceAnalysisDailyLimit;
  return {
    sales: available === true ? 'for_sale' : available === false ? 'not_for_sale' : 'unknown',
    dailyLimit: typeof limit === 'number' && Number.isInteger(limit) && limit > 0 ? limit : null,
  };
}
