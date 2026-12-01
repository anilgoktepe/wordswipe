/**
 * src/config/premiumPolicy.ts
 *
 * Premium fair-use defaults, shared by the app (paywall copy, quota display
 * before the server has answered) and the server (enforcement default).
 *
 * The server is the authority: PREMIUM_DAILY_AI_ANALYSES on the server
 * overrides this value, and the app shows the limit the server reports once it
 * has one.  The paywall states this default before purchase, so changing the
 * server value without an app update makes the paywall copy stale — change
 * both together.
 *
 * Decision 2026-12-01 (docs/product/monetization.md): Free users get no paid
 * AI at all; Premium starts at 50 detailed analyses per UTC day.  This is a
 * launch value, not a final commercial limit.
 *
 * Pure TypeScript — no React Native import — so backend code can import it.
 */

/** Detailed (GPT) Sentence Builder analyses per Premium subscription per UTC day. */
export const PREMIUM_DAILY_AI_ANALYSES_DEFAULT = 50;
