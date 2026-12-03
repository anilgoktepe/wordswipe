/**
 * backend/paidAi/pricing.ts
 *
 * What a paid call can cost, in micro-USD (1e-6 USD), for the global budget.
 *
 * Before a call the budget books its WORST case: the full system prompt and
 * the largest user message request validation lets through, uncached, the
 * whole completion cap, and the one SDK retry.  After the call the booking is
 * replaced by the cost of the usage the provider reported.
 *
 * Prices: USD per 1M tokens = micro-USD per token.  Source: the OpenAI pricing
 * page, read 2026-12-01 (same table as scripts/ai-eval-live.ts).  A model not
 * listed here has no price, and a paid call with no price is refused — the
 * budget cannot cap what it cannot price.
 */

import { SENTENCE_ANALYSIS_SYSTEM_PROMPT } from '../ai/prompts/sentenceAnalysisPrompt';
import { MAX_RETRIES, REASONING_MAX_TOKENS, MAX_TOKENS, type ModelUsage } from '../ai/analyzeSentenceWithModel';

interface Price { prefix: string; input: number; cachedInput: number; output: number }

const PRICES: Price[] = [
  { prefix: 'gpt-4o-mini', input: 0.15, cachedInput: 0.075, output: 0.60 },
  { prefix: 'gpt-6-luna',  input: 0.10, cachedInput: 0.01,  output: 0.50 },
];

/** Largest user message request validation admits (sentence, target word, local issues). */
const MAX_USER_MESSAGE_CHARS = 8_000;
/** Conservative: real English/Turkish text runs nearer 4 characters per token. */
const CHARS_PER_TOKEN = 3;

/**
 * DeepL API Pro bills per character.  USD 25 per 1M characters is DeepL's
 * long-standing list price; it was NOT re-checked against deepl.com in
 * Sprint 6 — confirm it before launch.  The Free API plan bills nothing but is
 * capped by DeepL; booking a Pro price either way keeps the budget conservative.
 */
const DEEPL_MICRO_USD_PER_CHAR = 25;

/** A dated snapshot of a listed model, e.g. "gpt-6-luna-2026-11-20". */
const SNAPSHOT_SUFFIX_RE = /^-\d{4}-\d{2}-\d{2}$/;

/**
 * The exact model or a dated snapshot of it — never any other name that
 * merely starts the same way ("gpt-6-luna-pro" is a different, pricier model
 * and is left unpriced, so paid calls with it are refused).
 */
function _price(model: string): Price | null {
  return PRICES.find(p => model === p.prefix ||
    (model.startsWith(p.prefix) && SNAPSHOT_SUFFIX_RE.test(model.slice(p.prefix.length)))) ?? null;
}

/** Worst-case cost of ONE upstream request for a detailed analysis, or null if unpriced. */
export function worstCaseAttemptMicroUsd(model: string): number | null {
  const p = _price(model);
  if (!p) return null;
  const inputTokens  = Math.ceil((SENTENCE_ANALYSIS_SYSTEM_PROMPT.length + MAX_USER_MESSAGE_CHARS) / CHARS_PER_TOKEN);
  const outputTokens = Math.max(REASONING_MAX_TOKENS, MAX_TOKENS);
  return Math.ceil(inputTokens * p.input + outputTokens * p.output);
}

/** Worst-case cost of one detailed analysis with `model` (every SDK retry billed), or null if unpriced. */
export function worstCaseMicroUsd(model: string): number | null {
  const one = worstCaseAttemptMicroUsd(model);
  return one === null ? null : one * (1 + MAX_RETRIES);
}

/**
 * Cost to book for a call whose last request reported `usage`.  Each earlier
 * attempt (an SDK retry) has no reported usage and may have been billed, so
 * it is booked at the one-request worst case.
 */
export function bookedAnalysisMicroUsd(model: string, usage: Omit<ModelUsage, 'model'>): number | null {
  const actual = actualMicroUsd(model, usage);
  const perAttempt = worstCaseAttemptMicroUsd(model);
  if (actual === null || perAttempt === null) return null;
  return actual + Math.max(0, (usage.attempts ?? 1) - 1) * perAttempt;
}

/** Cost of reported usage, or null if the model is unpriced. */
export function actualMicroUsd(model: string, usage: Omit<ModelUsage, 'model'>): number | null {
  const p = _price(model);
  if (!p) return null;
  const cached   = Math.max(0, Math.min(usage.prompt_tokens, usage.prompt_tokens_details?.cached_tokens ?? 0));
  const uncached = usage.prompt_tokens - cached;
  return Math.ceil(uncached * p.input + cached * p.cachedInput + usage.completion_tokens * p.output);
}

/** Cost of translating `chars` characters with DeepL. */
export function deeplMicroUsd(chars: number): number {
  return chars * DEEPL_MICRO_USD_PER_CHAR;
}
