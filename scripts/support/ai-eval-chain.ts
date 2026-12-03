/**
 * scripts/support/ai-eval-chain.ts
 *
 * The client half of the Sentence Builder chain, shared by the live AI
 * evaluation (scripts/ai-eval-live.ts) and its offline replay gate
 * (scripts/ai-eval-replay-test.ts), so both score a backend response exactly
 * the way the app does: analyzeSentenceDetailed → decideSentenceReward →
 * decideCorrectionDisplay.  Production modules are imported, not copied —
 * except shouldAutoAnalyze, which lives in a screen file Node cannot import.
 *
 * Needs the react-native shim (tsx --require ./scripts/support/react-native-shim.cjs).
 */

import {
  analyzeSentenceLocal,
  toLocalAnalysisSummary,
  LocalAnalysisResult,
} from '../../src/services/sentenceAnalysisService';
import {
  analyzeSentenceDetailed,
  FETCH_TIMEOUT_MS,
  DetailedAnalysisResult,
} from '../../src/services/detailedAnalysisService';
import { decideSentenceReward }    from '../../src/utils/sentenceReward';
import { decideCorrectionDisplay } from '../../src/utils/correctionDisplay';
import { vocabulary }              from '../../src/data/vocabulary';

export { FETCH_TIMEOUT_MS as CLIENT_TIMEOUT_MS };

export interface EvalInput { targetWord: string; sentence: string; userLevel?: string }

// Copied from src/screens/SentenceBuilderScreen.tsx (shouldAutoAnalyze).  Keep in sync.
export function shouldAutoAnalyze(result: LocalAnalysisResult, sentence: string): boolean {
  if (!result.usedTargetWord) return false;
  if (sentence.trim().split(/\s+/).filter(Boolean).length < 4) return false;
  if (result.status !== 'fail') return true;
  return !!result.correctedSentence;
}

/** Local analysis plus the request body the app would send. */
export function prepare(input: EvalInput) {
  const local = analyzeSentenceLocal({ targetWord: input.targetWord, sentence: input.sentence });
  return {
    local,
    auto:    shouldAutoAnalyze(local, input.sentence),
    request: { targetWord: input.targetWord, sentence: input.sentence, userLevel: input.userLevel, localAnalysis: toLocalAnalysisSummary(local) },
  };
}

/**
 * What the learner ends up with, given the backend's response.  A response
 * slower than the client timeout never reaches the app: the client falls back
 * (unverified) exactly as it does on a network error.
 */
export async function finalOutcome(
  input:            EvalInput,
  prepared:         ReturnType<typeof prepare>,
  backendJson:      unknown,
  backendLatencyMs: number | null,
) {
  const { local, auto, request } = prepared;
  const clientTimedOut = backendLatencyMs !== null && backendLatencyMs > FETCH_TIMEOUT_MS;

  const realFetch = globalThis.fetch;
  const requestedUrls: string[] = [];
  globalThis.fetch = (async (url: unknown) => {
    requestedUrls.push(String(url));
    if (String(url).includes('/api/sentence-analysis/detailed') && backendJson && !clientTimedOut) {
      return new Response(JSON.stringify(backendJson), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    // Backend unreachable / timed out, and no client-side LanguageTool in
    // the evaluation: the client serves its unverified fallback.
    throw Object.assign(new Error('eval: no network for this request'), { name: 'AbortError' });
  }) as typeof fetch;
  let detailed: DetailedAnalysisResult | null = null;
  try {
    detailed = auto ? await analyzeSentenceDetailed(request) : null;
  } finally {
    globalThis.fetch = realFetch;
  }

  const reward  = decideSentenceReward(local, detailed);
  const example = (vocabulary as Array<{ word: string; example: string }>)
    .find(v => v.word.toLowerCase() === input.targetWord.toLowerCase())?.example;
  const display = decideCorrectionDisplay({ sentence: input.sentence, targetWord: input.targetWord, wordExample: example, local, detailed });

  return {
    clientTimedOut,
    requestedUrls,
    verdict:          detailed?.verdict ?? null,
    verified:         detailed?.verified ?? false,
    xp:               reward.xp,
    kind:             reward.kind,
    srs:              reward.srs,
    correctionShown:  display.panelCorrected ?? display.localCorrected,
    correctionSource: display.panelCorrected ? (detailed?.correctionSource ?? null) : (display.localCorrected ? 'local' : null),
    alternative:      display.alternative,
    examples:         display.examples,
    shortFeedbackTr:  detailed?.shortFeedbackTr ?? local.feedbackTr,
    issues:           (detailed?.issues ?? []).map(i => ({ type: i.type, subtype: i.subtype, severity: i.severity, messageTr: i.messageTr })),
  };
}
