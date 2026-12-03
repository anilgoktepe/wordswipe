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
 * taps are not scored here; QuizScreen resets the streak on them.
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
