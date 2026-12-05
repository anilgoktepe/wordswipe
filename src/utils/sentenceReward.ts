/**
 * Sentence Builder reward decision — the single place that turns an analysis
 * outcome into XP and an SRS effect.  Pure: used by SentenceBuilderScreen for
 * both the on-screen badge and the award in handleNext, and by the tests.
 *
 * Only a VERIFIED evaluation can award XP or advance SRS: a real model
 * response normalized by the backend (local → LanguageTool → AI → strict
 * merge).  Everything else is unverified and earns nothing:
 *   • a local 'perfect' with no detailed result (e.g. free AI quota used up)
 *   • the backend fallback (model error / timeout / unparseable output)
 *   • the client fallback (backend unreachable → LanguageTool → mock)
 * A local rule engine pass is a quick check, not a grammar verification.
 */

import type { EvaluationVerdict } from '../services/detailedAnalysisService';

export type SentenceRewardKind =
  | 'verified-perfect'     // 10 XP, SRS advances
  | 'verified-acceptable'  //  5 XP, SRS advances (surface issues only)
  | 'verified-flawed'      //  0 XP, review pulled forward
  | 'verified-rejected'    //  0 XP, review pulled forward
  | 'local-fail'           //  0 XP, review pulled forward (deterministic local error)
  | 'unverified';          //  0 XP, SRS untouched (nothing could be confirmed)

export interface SentenceReward {
  kind: SentenceRewardKind;
  xp:   0 | 5 | 10;
  /** 'advance' = MARK_WORD_LEARNED ('use'), 'review' = SCHEDULE_WORD_REVIEW, 'none' = no SRS change. */
  srs:  'advance' | 'review' | 'none';
}

export function decideSentenceReward(
  local:    { status: 'perfect' | 'partial' | 'fail' },
  detailed: { verdict: EvaluationVerdict; verified: boolean } | null,
): SentenceReward {
  if (detailed?.verified) {
    switch (detailed.verdict) {
      case 'PERFECT':    return { kind: 'verified-perfect',    xp: 10, srs: 'advance' };
      case 'ACCEPTABLE': return { kind: 'verified-acceptable', xp: 5,  srs: 'advance' };
      case 'FLAWED':     return { kind: 'verified-flawed',     xp: 0,  srs: 'review' };
      case 'REJECTED':   return { kind: 'verified-rejected',   xp: 0,  srs: 'review' };
    }
  }
  // No verified evaluation.  A local 'fail' is deterministic (target word
  // missing or a high-precision structural rule), so it may schedule a review.
  // Anything else stays neutral: the sentence may well be correct.
  if (local.status === 'fail') return { kind: 'local-fail', xp: 0, srs: 'review' };
  return { kind: 'unverified', xp: 0, srs: 'none' };
}

/** The SRS action a reward dispatches for the word (null = SRS untouched). */
export type SentenceSrsAction =
  | { type: 'MARK_WORD_LEARNED'; wordId: number; evidence: 'use' }
  | { type: 'SCHEDULE_WORD_REVIEW'; wordId: number };

/**
 * Only a verified success is evidence, and it is 'use' (active evidence for
 * mastery, see utils/srs).  FLAWED / REJECTED / a local fail pull the review
 * forward without recording a failure; an unverified attempt (outage, quota,
 * fallback) leaves SRS untouched.
 */
export function sentenceSrsAction(reward: SentenceReward, wordId: number): SentenceSrsAction | null {
  if (reward.srs === 'advance') return { type: 'MARK_WORD_LEARNED', wordId, evidence: 'use' };
  if (reward.srs === 'review') return { type: 'SCHEDULE_WORD_REVIEW', wordId };
  return null;
}

/**
 * A2 (Sprint 8.5): a Sentence Builder submission that counts as daily study
 * activity — Free or Premium, verified or not.  At least three words (letters
 * only; numbers and punctuation are not words) and the target word used, per
 * the local check.  An empty or invalid submission is not activity, and the
 * activity itself (UPDATE_STREAK) is once per day, so repeats add nothing.
 * Activity is not XP: it earns nothing and is no SRS evidence.
 */
export function isMeaningfulSentenceAttempt(sentence: string, local: { usedTargetWord: boolean }): boolean {
  if (!local.usedTargetWord) return false;
  return (sentence.match(/\p{L}+/gu) ?? []).length >= 3;
}
