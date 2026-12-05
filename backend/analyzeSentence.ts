/**
 * backend/analyzeSentence.ts
 *
 * Express route handler for POST /api/sentence-analysis/detailed
 *
 * ─── Pipeline ──────────────────────────────────────────────────────────────────
 *
 *   1. Validate + sanitize request body (Zod)
 *   1a. Premium gate (backend/paidAi/paidAiGate.ts): session token, verified
 *       App Store subscription, per-subscription daily quota, global USD
 *       budget, duplicate detection — reserved atomically before any call.
 *       Between the session check and the reservation: an exact copy of the
 *       word's example, or of a sentence the app showed on this card
 *       (`shown`), is refused — 422 example_copy, no model call, no quota.
 *   1b. Reserve server-side concurrency (backend/aiBudget.ts)
 *   2. Call AI model (analyzeSentenceWithModel)
 *   3. Normalize model output (normalizeDetailedAnalysisResult)
 *   4. Log outcome
 *   5. Return JSON response.  A verified result carries its Sentence Builder
 *      award (`reward`, backend/paidAi/sentenceAwards.ts), recorded before the
 *      response is sent and stored with the result, so a replay returns the
 *      same award.  A fallback carries none.
 *
 * ─── Error handling ────────────────────────────────────────────────────────────
 *
 *   - Invalid request body        → 400  (safe details, no internals)
 *   - No / invalid Premium session → 401  (auth_required, invalid_token, device_not_registered)
 *   - Subscription not active      → 402 / 403
 *   - Copy of a shown example      → 422  example_copy
 *   - Same request still running   → 409  (a finished duplicate gets the stored result)
 *   - Premium daily quota spent    → 429  quota_exhausted (+ X-Quota-* headers)
 *   - Paid AI off / budget spent   → 503
 *   - Per-client AI budget spent   → 429  (+ Retry-After)
 *   - Global AI budget / capacity  → 503  (+ Retry-After)
 *   - OPENAI_API_KEY not set       → 503  (operational — not a client error)
 *   - Model timeout / provider err → 200  (buildFallbackResult, logged)
 *   - Empty / unparseable response → 200  (buildFallbackResult, logged)
 *   - Normalization error          → 200  (buildFallbackResult, logged)
 *
 *   The endpoint NEVER returns 500 to the client after request validation passes.
 *   Fallback results are served over crashes so the app stays usable.
 *
 * ─── Settlement of the Premium reservation ─────────────────────────────────────
 *
 *   Verified result     → quota unit kept, actual cost booked, result stored
 *                         for duplicates
 *   Fallback (verified: false) → quota unit given back (the learner got no
 *                         evaluation), provider cost stays in the global budget
 *   No call made        → reservation cancelled (config error, concurrency refusal)
 *
 * ─── Security ──────────────────────────────────────────────────────────────────
 *
 *   - No stack traces in client responses
 *   - No raw provider error details in client responses
 *   - No internal prompt text exposed
 *   - All validation errors reference field names only, not internal logic
 */

import { Router, Request, Response }               from 'express';
import { z }                                        from 'zod';
import { analyzeSentenceWithModel, ModelCallError } from './ai/analyzeSentenceWithModel';
import {
  normalizeDetailedAnalysisResult,
  buildFallbackResult,
}                                                   from './ai/normalizeDetailedAnalysisResult';
import { callLanguageTool, isLanguageToolEnabled }  from './ai/languageToolService';
import { assessCorrection }                         from '../src/services/sentenceAnalysisService';
import { log, safeErrorSummary }                    from './logger';
import { getRequestId }                             from './middleware/requestId';
import { clientKey, detailedAnalysisLimiter }       from './middleware/rateLimiter';
import {
  accountSubject, authorizePaidSession, reservePaidCall, utcDay, FEATURES, subjectRef,
  type GateDenied,
}                                                   from './paidAi/paidAiGate';
import { awardIdFor, builtInExamplesFor, sentenceWordKey, verdictReward } from './paidAi/sentenceAwards';
import { isExampleCopy }                            from '../src/utils/exampleCopy';
import { bookedAnalysisMicroUsd }                   from './paidAi/pricing';
import type { PaidAiRuntime }                       from './paidAi/runtime';
import type { AiBudget }                            from './aiBudget';
import type { ModelUsage }                          from './ai/analyzeSentenceWithModel';
import type { SentenceAnalysisRequest }             from './types';
import type { SentenceAward }                       from './store/paidAiStore';

// ─── Validation limits ────────────────────────────────────────────────────────

const MAX_TARGET_WORD_LEN  = 80;
const MAX_SENTENCE_LEN     = 800;
const MAX_USER_LEVEL_LEN   = 10;
const MAX_ISSUES_COUNT     = 20;
const MAX_MESSAGE_TR_LEN   = 300;
const MAX_ISSUE_TYPE_LEN   = 50;
const MAX_SHOWN_COUNT      = 8;

// ─── Request validation schema ────────────────────────────────────────────────
//
// Strings are trimmed at the schema level so downstream code never sees
// leading/trailing whitespace.  Empty-after-trim strings are rejected.

const LocalIssueSchema = z.object({
  type:      z.string().trim().min(1).max(MAX_ISSUE_TYPE_LEN),
  subtype:   z.string().trim().max(MAX_ISSUE_TYPE_LEN).optional(),
  severity:  z.enum(['error', 'warning', 'suggestion']),
  messageTr: z.string().trim().min(1).max(MAX_MESSAGE_TR_LEN),
});

const LocalAnalysisSchema = z.object({
  status:         z.enum(['fail', 'partial', 'perfect']),
  usedTargetWord: z.boolean(),
  targetWordMode: z.enum(['exact', 'family', 'missing', 'typo_suspected']),
  score:          z.number().int().min(0).max(100),
  confidence:     z.enum(['low', 'medium', 'high']),
  issues:         z.array(LocalIssueSchema).max(MAX_ISSUES_COUNT),
});

const RequestBodySchema = z.object({
  targetWord:    z.string().trim().min(1).max(MAX_TARGET_WORD_LEN),
  sentence:      z.string().trim().min(1).max(MAX_SENTENCE_LEN),
  userLevel:     z.string().trim().max(MAX_USER_LEVEL_LEN).optional(),
  localAnalysis: LocalAnalysisSchema,
  // One Sentence Builder attempt (one word card).  Never reaches the prompt;
  // it is part of the duplicate key so a cached result only answers a retry
  // of the SAME attempt — a new attempt is a new evaluation, not a replay.
  attemptId:     z.string().regex(/^[A-Za-z0-9_-]{8,64}$/).optional(),
  // A11: sentences the app showed on this card (corrections, alternatives,
  // examples).  Only used to refuse an exact copy; never reaches the prompt,
  // the duplicate key or a log.  Sending it can only cost the sender.
  shown:         z.array(z.string().trim().min(1).max(MAX_SENTENCE_LEN)).max(MAX_SHOWN_COUNT).optional(),
});

// ─── Router ───────────────────────────────────────────────────────────────────

export function createAnalyzeSentenceRouter(budget: AiBudget, paidAi: PaidAiRuntime): Router {
  const router = Router();

  // Rate limiting applied before the handler.
  router.use(detailedAnalysisLimiter);

  router.post('/', (req: Request, res: Response) => _handle(req, res, budget, paidAi));

  return router;
}

/** The award a verified result carries; null when it could not be recorded. */
type AwardFn = (result: { verdict: Parameters<typeof verdictReward>[0]['verdict']; verified: boolean }) => SentenceAward | null;

/** What the pipeline produced, for settling the Premium reservation. */
type AnalysisOutcome =
  | { kind: 'no_call' }
  | { kind: 'served'; verified: boolean; resultJson: string | null };

// ─── Route handler ────────────────────────────────────────────────────────────

async function _handle(req: Request, res: Response, budget: AiBudget, paidAi: PaidAiRuntime): Promise<void> {
  const reqId     = getRequestId(res);
  const startedAt = Date.now();

  // ── 1. Validate + sanitize request body ─────────────────────────────────────
  const parseResult = RequestBodySchema.safeParse(req.body);

  if (!parseResult.success) {
    // Map Zod errors to safe field-path messages — no internal logic exposed.
    const fieldErrors = parseResult.error.issues.map(i => ({
      field:   i.path.join('.') || 'body',
      message: i.message,
    }));

    log.warn('request_validation_failed', reqId, {
      ip:         req.ip ?? 'unknown',
      errorCount: fieldErrors.length,
    });

    res.status(400).json({
      error:  'Invalid request',
      fields: fieldErrors,
    });
    return;
  }

  // Unknown fields (isPremium, usage counters, …) are stripped by the schema:
  // the client's own claims never influence quota or prompt.
  const { shown, ...evaluated } = parseResult.data;
  const body = evaluated as SentenceAnalysisRequest;
  const { sentence } = body;

  // Abuse guard: reject whitespace-only sentence that passed the trim but somehow
  // contains only punctuation / non-meaningful content.
  if (!sentence.replace(/[^a-zA-Z]/g, '').length) {
    log.warn('request_no_alpha_content', reqId, { ip: req.ip ?? 'unknown' });
    res.status(400).json({
      error:   'Invalid request',
      message: 'Sentence must contain at least one letter.',
    });
    return;
  }

  // ── 1a. Premium gate ────────────────────────────────────────────────────────
  //
  //   Paid AI is Premium-only.  Identity and Premium come from the server's
  //   session token and the App Store-verified record — never from the body.
  //   The quota unit and the worst-case cost are reserved atomically here;
  //   every path below ends in exactly one settle() or cancel().
  //
  const refuse = (d: GateDenied) => {
    log.info('paid_ai_refused', reqId, { code: String(d.body.code), status: d.status });
    for (const [h, v] of Object.entries(d.headers)) res.setHeader(h, v);
    res.status(d.status).json(d.body);
  };
  const session = authorizePaidSession(paidAi.gate, {
    authorization:    req.headers.authorization,
    estimateMicroUsd: paidAi.analysisEstimateMicroUsd,
  });
  if (session.kind === 'denied') { refuse(session); return; }

  // A11: an exact copy of an example the app showed earns nothing, so it costs
  // no paid call and no quota.  After the session check: the copy answer is
  // Premium-only like the evaluation.  The built-in examples are looked up
  // here; `shown` can only add references, never remove them.
  if (isExampleCopy(sentence, [...builtInExamplesFor(body.targetWord), ...(shown ?? [])])) {
    log.info('analysis_example_copy', reqId, { subject: subjectRef(session.claims.sub), shownCount: shown?.length ?? 0 });
    res.status(422).json({ error: 'Example sentence copied', code: 'example_copy' });
    return;
  }

  const paid = reservePaidCall(paidAi.gate, session, {
    authorization:    req.headers.authorization,
    feature:          FEATURES.sentenceAnalysis,
    dedupeMaterial:   JSON.stringify(body),
    estimateMicroUsd: paidAi.analysisEstimateMicroUsd,
  });
  if (paid.kind === 'denied') { refuse(paid); return; }
  if (paid.kind === 'cached') {
    log.info('analysis_duplicate_served', reqId, { subject: subjectRef(paid.claims.sub) });
    res.setHeader('X-Idempotent-Replay', 'true');
    res.type('application/json').send(paid.result);
    return;
  }
  for (const [h, v] of Object.entries(paid.headers)) res.setHeader(h, v);

  // A3: the award of a verified result, recorded in the XP ledger under an id
  // derived from this evaluation's duplicate key.  A store failure gives no
  // award (logged) — the evaluation itself is still served.
  const store = paidAi.gate.store;
  const evalKey = paid.evalKey;
  const award: AwardFn = result => {
    if (!store || evalKey === null) return null;
    const { verdictXp, evidence } = verdictReward(result, body.localAnalysis);
    try {
      return store.recordSentenceAward({
        awardId:   awardIdFor(evalKey),
        subject:   accountSubject(session.claims.sub, session.environment),
        installId: session.claims.dev,
        attemptId: body.attemptId ?? null,
        day:       utcDay(session.now).day,
        wordKey:   sentenceWordKey(body.targetWord),
        verdictXp, evidence,
        now:       session.now,
      });
    } catch {
      log.error('sentence_award_failed', reqId, { subject: subjectRef(session.claims.sub) });
      return null;
    }
  };

  // ── 1b. Reserve AI budget ───────────────────────────────────────────────────
  //
  //   Only valid requests reach this point, so malformed traffic never spends
  //   budget.  Refused requests make no outbound call at all (no model, no LT).
  //   The slot is released in `finally` — after the model call has really
  //   ended, never on client disconnect.
  //
  const key   = clientKey(req);
  const grant = budget.tryAcquire(key);
  if ('reason' in grant) {   // refused (`in` narrows without strictNullChecks)
    paid.cancel();
    const clientScoped = grant.reason === 'client-daily' || grant.reason === 'client-concurrency';
    log.warn('ai_budget_refused', reqId, { reason: grant.reason, client: key });
    res.setHeader('Retry-After', String(grant.retryAfterSeconds));
    res.status(clientScoped ? 429 : 503).json(
      clientScoped
        ? { error: 'Too many requests',
            message: 'Analysis limit reached. Please try again later.',
            retryAfterSeconds: grant.retryAfterSeconds }
        : { error: 'Service temporarily unavailable',
            message: 'The analysis service is busy. Please try again later.',
            retryAfterSeconds: grant.retryAfterSeconds },
    );
    return;
  }

  const meter: { usage: ModelUsage | null } = { usage: null };
  let outcome: AnalysisOutcome | null = null;
  try {
    outcome = await _analyze(body, res, reqId, startedAt, u => { meter.usage = u; }, award);
  } finally {
    grant.release();
    if (outcome?.kind === 'no_call') {
      paid.cancel();
    } else {
      // An unexpected throw (outcome null) is treated like a fallback: the
      // provider may have been called.  Unknown usage (timeout, provider
      // error) keeps the worst-case booking; an SDK retry before a reported
      // completion keeps a one-request worst case per extra attempt.
      //
      // The quota unit is given back only when the provider billed no
      // completion (timeout, network, 5xx).  A billed completion is charged
      // even if its content was unusable: the user's text is in the prompt,
      // so a refund there would let one subscription steer the model into
      // the fallback and spend the global budget without using its quota.
      const verified = outcome?.kind === 'served' && outcome.verified;
      const actual = meter.usage ? bookedAnalysisMicroUsd(meter.usage.model, meter.usage) : null;
      paid.settle({
        userCharged:    verified || meter.usage !== null,
        actualMicroUsd: actual ?? paidAi.analysisEstimateMicroUsd,
        result:         verified && outcome?.kind === 'served' ? outcome.resultJson : null,
      });
    }
  }
}

async function _analyze(
  body:      SentenceAnalysisRequest,
  res:       Response,
  reqId:     string,
  startedAt: number,
  onUsage:   (usage: ModelUsage) => void,
  award:     AwardFn,
): Promise<AnalysisOutcome> {
  const { targetWord, sentence, localAnalysis } = body;

  log.info('analysis_started', reqId, {
    sentenceLen:    sentence.length,
    targetWordLen:  targetWord.length,
    localStatus:    localAnalysis.status,
    localScore:     localAnalysis.score,
    localIssues:    localAnalysis.issues.length,
  });

  // ── 2. Launch LT + model in parallel ───────────────────────────────────────
  //
  //   LanguageTool (only when a licensed endpoint is configured — off by
  //   default, then this resolves to null at once) is launched alongside the
  //   model call so both round-trips happen concurrently.  LT findings are fed
  //   into the normalizer to enforce a structural-grammar floor the AI cannot
  //   override; the local rules' floor (localAnalysis) applies either way.
  //
  const ltPromise = callLanguageTool(sentence, reqId).catch(() => null);

  let rawOutput: unknown;
  try {
    rawOutput = await analyzeSentenceWithModel(body, onUsage);
  } catch (err) {
    const { code, message } = safeErrorSummary(err);

    // Config error (missing API key) → 503 so ops can detect misconfiguration.
    if (err instanceof ModelCallError && err.code === 'config') {
      log.error('model_config_error', reqId, { message });
      res.status(503).json({
        error:   'Service temporarily unavailable',
        message: 'The analysis service is not configured. Please try again later.',
      });
      return { kind: 'no_call' };
    }

    // Timeout / provider / empty response → fallback 200.
    // Still await LT before building fallback so structural floor is applied.
    const ltResult = await ltPromise;
    log.error('model_call_failed', reqId, {
      errorCode:  code,
      durationMs: Date.now() - startedAt,
      ltMatches:  ltResult?.matches.length ?? 0,
    });
    const fallback = buildFallbackResult(localAnalysis, targetWord, code, ltResult);
    log.info('analysis_fallback_served', reqId, {
      reason:     code,
      durationMs: Date.now() - startedAt,
    });
    res.json(fallback);
    return { kind: 'served', verified: false, resultJson: null };
  }

  // ── 3. Await LT + normalize ─────────────────────────────────────────────────
  const ltResult = await ltPromise;

  if (ltResult) {
    log.info('lt_findings', reqId, {
      structural: ltResult.hasStructuralError,
      spelling:   ltResult.hasSpellingError,
      matches:    ltResult.matches.length,
    });
  }

  let result;
  try {
    result = normalizeDetailedAnalysisResult(rawOutput, localAnalysis, targetWord, ltResult, sentence);
  } catch (err) {
    // normalizeDetailedAnalysisResult is designed not to throw, but guard anyway.
    const { code } = safeErrorSummary(err);
    log.error('normalization_error', reqId, { errorCode: code });
    const fallback = buildFallbackResult(localAnalysis, targetWord, 'normalize-threw', ltResult);
    log.info('analysis_fallback_served', reqId, {
      reason:     'normalize-threw',
      durationMs: Date.now() - startedAt,
    });
    res.json(fallback);
    return { kind: 'served', verified: false, resultJson: null };
  }

  // ── 4. Correction integrity gate ────────────────────────────────────────────
  //
  //   The normalizer's _isCorrectionTrusted() checks confidence, error count and
  //   structural patterns, but not the corrected sentence as a whole.  This gate
  //   does, before the correction reaches the client:
  //     a. always — the deterministic local check (assessCorrection: target
  //        word kept, no grammar problem the local rules see, meaning and
  //        polarity kept, rule-made fixes limited to single-clause sentences).
  //        The client applies the same check; running it here makes the
  //        server's answer safe on its own, for every client version.
  //     b. only when a licensed LanguageTool endpoint is configured — LT on the
  //        corrected sentence; a structural error, or LT failing, suppresses it.
  //   LanguageTool off (the default) is not a failure: (a) alone decides.
  //   naturalAlternative is not validated here (it is a suggestion, not a
  //   direct fix, and may intentionally use different vocabulary).
  //
  if (result.correctedSentence !== null) {
    const source = result.verified && result.correctionSource === 'ai' ? 'ai' : 'languagetool';
    let correctionPassed = assessCorrection(sentence, result.correctedSentence, targetWord, source).safe;
    if (correctionPassed && isLanguageToolEnabled()) {
      // callLanguageTool never rejects; null (LT failed) → no correction.
      const correctionLt = await callLanguageTool(result.correctedSentence, reqId).catch(() => null);
      correctionPassed = correctionLt !== null && !correctionLt.hasStructuralError;
    }
    if (!correctionPassed) {
      log.info('correction_integrity_failed', reqId, {
        correctedLen: result.correctedSentence.length,
      });
      result = { ...result, correctedSentence: null };
    }
  }

  // ── 5. Log outcome ──────────────────────────────────────────────────────────
  log.info('analysis_complete', reqId, {
    status:          result.status,
    verdict:         result.verdict,
    score:           result.score,
    grammarScore:    result.grammarScore,
    confidence:      result.confidence,
    issueCount:      result.issues.length,
    hasCorrected:    result.correctedSentence !== null,
    hasAlternative:  result.naturalAlternative !== null,
    ltStructural:    ltResult?.hasStructuralError ?? false,
    isFallback:      result.tags.includes('fallback-response'),
    durationMs:      Date.now() - startedAt,
  });

  // ── 6. Return ────────────────────────────────────────────────────────────────
  //   Only a verified result has an award; it is part of the stored result, so
  //   a replay of this evaluation returns the same award id.
  const resultJson = JSON.stringify(result.verified === true ? { ...result, reward: award(result) } : result);
  res.type('application/json').send(resultJson);
  return { kind: 'served', verified: result.verified === true, resultJson };
}
