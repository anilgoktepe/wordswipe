/**
 * backend/ai/analyzeSentenceWithModel.ts
 *
 * Provider adapter for the AI model call — OpenAI.
 *
 * Swapping providers only requires changing this file.
 * The route handler and normalization logic are provider-agnostic.
 */

import { AsyncLocalStorage } from 'node:async_hooks';
import OpenAI from 'openai';
import {
  SENTENCE_ANALYSIS_SYSTEM_PROMPT,
  buildUserMessage,
} from './prompts/sentenceAnalysisPrompt';
import type { SentenceAnalysisRequest } from '../types';
import { DEFAULT_OPENAI_MODEL } from '../env';

// ─── Configuration ─────────────────────────────────────────────────────────────

// The client gives up after FETCH_TIMEOUT_MS (src/services/detailedAnalysisService.ts);
// the whole server pipeline — this call, then the LanguageTool check of the
// correction — must finish before that, or the learner gets a fallback while
// the server still finishes (and pays for) the analysis.  Measured live
// (gpt-4o-mini, 27 calls): 1.8–5.9 s typically, 8.1 and 8.7 s at the tail; a
// degenerate response ran to max_tokens in 19 s.  gpt-6-luna (effort low,
// 44 calls): 1.9–5.8 s, p95 4.7 s.  The call is raced against
// this timer: the abort alone does not end the SDK's retry back-off, which
// honours a provider Retry-After without limit.  Pinned by
// scripts/ai-eval-replay-test.ts (T1).
export const MODEL_TIMEOUT_MS = 12_000;
const MODEL_NAME        = process.env.OPENAI_MODEL ?? DEFAULT_OPENAI_MODEL;
const MODEL_TEMPERATURE = 0.1;
export const MAX_TOKENS = 1000;
// Reasoning models (o-series, gpt-5 / gpt-6 families — the default gpt-6-luna
// is one) take max_completion_tokens, which also counts their reasoning
// tokens, and a reasoning effort instead of a temperature.  Effort 'low' is
// what was measured; temperature / max_tokens apply when OPENAI_MODEL selects
// a non-reasoning model such as gpt-4o-mini.
const IS_REASONING_MODEL   = /^(o\d|gpt-5|gpt-6)(?!.*-chat)/.test(MODEL_NAME);   // *-chat ids are not reasoning models
const REASONING_EFFORT     = 'low' as const;
export const REASONING_MAX_TOKENS = 2000;
// The SDK default (2) made one admitted analysis up to 3 upstream requests.
// One retry still rides out a transient blip; anything worse falls back.
export const MAX_RETRIES = 1;

// ─── Typed error ──────────────────────────────────────────────────────────────

export class ModelCallError extends Error {
  constructor(
    message: string,
    public readonly code: 'timeout' | 'provider' | 'empty_response' | 'config',
    public readonly cause?: unknown,
  ) {
    super(message);
    this.name = 'ModelCallError';
  }
}

export type RawModelOutput = string | object;

/** Token usage the provider reported for a completed call (for cost accounting). */
export interface ModelUsage {
  model:             string;
  prompt_tokens:     number;
  completion_tokens: number;
  prompt_tokens_details?: { cached_tokens?: number } | null;
  /**
   * HTTP requests the SDK made for this one call (1 + its retries).  The
   * provider reports usage for the last one only; an earlier attempt that
   * failed may still have been billed (pricing.ts books a worst case for it).
   */
  attempts?: number;
}

// Counts every request the SDK sends inside one analyzeSentenceWithModel call,
// including its own retries, which the caller cannot otherwise see.
const _attemptCounter = new AsyncLocalStorage<{ n: number }>();
const _countingFetch = (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
  const counter = _attemptCounter.getStore();
  if (counter) counter.n++;
  return fetch(input, init);
};

// ─── Main export ──────────────────────────────────────────────────────────────

export async function analyzeSentenceWithModel(
  req: SentenceAnalysisRequest,
  onUsage?: (usage: ModelUsage) => void,
): Promise<RawModelOutput> {
  const client      = _getOpenAIClient();
  const userMessage = buildUserMessage(req);

  const controller = new AbortController();
  let timeoutId: ReturnType<typeof setTimeout> | undefined;
  const timedOut = new Promise<never>((_, reject) => {
    timeoutId = setTimeout(() => {
      controller.abort();
      reject(new ModelCallError(`Model request timed out after ${MODEL_TIMEOUT_MS}ms`, 'timeout'));
    }, MODEL_TIMEOUT_MS);
  });

  let completion: Awaited<ReturnType<typeof client.chat.completions.create>>;

  const attempts = { n: 0 };
  const call = _attemptCounter.run(attempts, () => client.chat.completions.create(
    {
      model:           MODEL_NAME,
      ...(IS_REASONING_MODEL
        ? { max_completion_tokens: REASONING_MAX_TOKENS, reasoning_effort: REASONING_EFFORT }
        : { temperature: MODEL_TEMPERATURE, max_tokens: MAX_TOKENS }),
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: SENTENCE_ANALYSIS_SYSTEM_PROMPT },
        { role: 'user',   content: userMessage },
      ],
    },
    { signal: controller.signal },
  ));
  // The losing side of the race still settles later (after the SDK's
  // back-off); keep that from surfacing as an unhandled rejection.
  call.catch(() => undefined);

  try {
    completion = await Promise.race([call, timedOut]);
  } catch (err: unknown) {
    clearTimeout(timeoutId);
    if (err instanceof ModelCallError) throw err;
    throw new ModelCallError(
      `AI provider error: ${(err as { message?: string })?.message ?? 'unknown'}`,
      'provider',
      err,
    );
  }

  clearTimeout(timeoutId);

  if (onUsage && completion.usage) {
    onUsage({
      model:                 completion.model ?? MODEL_NAME,
      prompt_tokens:         completion.usage.prompt_tokens ?? 0,
      completion_tokens:     completion.usage.completion_tokens ?? 0,
      prompt_tokens_details: completion.usage.prompt_tokens_details ?? null,
      attempts:              Math.max(1, attempts.n),
    });
  }

  const content = completion.choices[0]?.message?.content;

  if (!content || content.trim().length === 0) {
    throw new ModelCallError('Model returned an empty response', 'empty_response');
  }

  try {
    return JSON.parse(content) as object;
  } catch {
    return content;
  }
}

// ─── OpenAI client factory ─────────────────────────────────────────────────────

let _openAIClient: OpenAI | null = null;

function _getOpenAIClient(): OpenAI {
  if (_openAIClient) return _openAIClient;

  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) {
    throw new ModelCallError(
      'OPENAI_API_KEY environment variable is not set',
      'config',
    );
  }

  _openAIClient = new OpenAI({ apiKey, maxRetries: MAX_RETRIES, fetch: _countingFetch });
  return _openAIClient;
}
