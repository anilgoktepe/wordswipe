// ─── Quiz answer scoring ──────────────────────────────────────────────────────
//
// Pure (no react-native imports) so scripts/quiz-test.ts can exercise the real
// rules.  QuizScreen calls this for every correct selection.

export const BASE_QUIZ_XP = 5;

export interface AnswerScore {
  baseXp: number;
  bonusXp: number;
  /** In-quiz streak after this answer; null = this answer does not touch it. */
  newStreak: number | null;
}

/**
 * Score a correct selection.  `streak` is the in-quiz streak before it.
 *
 * Policy A (CLAUDE.md, decided 2026-11-28): only a first-attempt correct
 * earns XP and moves the streak.  A retry-correct (or a re-ask) earns nothing
 * and returns newStreak null: it must not write the streak at all, because
 * the `streak` a caller passes can be stale (a wrong and a right tap inside
 * one render share a closure) and would undo the wrong tap's reset.  Wrong
 * taps are scored by wrongAnswerStreak.
 */
export function computeAnswerXp({ isFirstAttempt, streak, streakBonusEnabled }: {
  isFirstAttempt: boolean;
  streak: number;
  streakBonusEnabled: boolean;
}): AnswerScore {
  if (!isFirstAttempt) return { baseXp: 0, bonusXp: 0, newStreak: null };
  const newStreak = streak + 1;
  const bonusXp = streakBonusEnabled && newStreak > 0 && newStreak % 3 === 0
    ? (newStreak >= 10 ? 5 : 3)
    : 0;
  return { baseXp: BASE_QUIZ_XP, bonusXp, newStreak };
}

/**
 * In-quiz streak after a wrong tap; null = leave it.
 *
 * A6 (Sprint 8.5): a re-ask is practice — missing it neither earns nor costs
 * anything, so the streak stays.  A graded wrong answer resets it to 0.
 */
export function wrongAnswerStreak({ graded }: { graded: boolean }): number | null {
  return graded ? 0 : null;
}

// ─── Session tally (what Results shows) ──────────────────────────────────────

export interface QuizTally {
  correct: number;
  incorrect: number;
  /** Words missed on the first attempt, once each — "Yanlış Kelimeleri Tekrar Et". */
  wrongWordIds: number[];
}

export const EMPTY_TALLY: QuizTally = Object.freeze({
  correct: 0,
  incorrect: 0,
  wrongWordIds: Object.freeze([]) as unknown as number[],
});

/**
 * Apply one tap to the session tally.  Only a graded first attempt counts:
 * a retry after a wrong tap and a re-ask are practice (Policy A).  Returns a
 * new tally (or the same one when nothing counts); never mutates.
 *
 * QuizScreen applies taps to a ref in tap order, so the value Results gets is
 * right even when a wrong and a right tap land inside one render.
 */
export function tallyAnswer(
  t: QuizTally,
  a: { wordId: number; graded: boolean; isFirstAttempt: boolean; correct: boolean },
): QuizTally {
  if (!a.graded || !a.isFirstAttempt) return t;
  if (a.correct) return { ...t, correct: t.correct + 1 };
  return {
    ...t,
    incorrect: t.incorrect + 1,
    wrongWordIds: t.wrongWordIds.includes(a.wordId) ? t.wrongWordIds : [...t.wrongWordIds, a.wordId],
  };
}
