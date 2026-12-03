// ─── Quiz answer scoring ──────────────────────────────────────────────────────
//
// Pure (no react-native imports) so scripts/quiz-test.ts can exercise the real
// rules.  QuizScreen calls this for every correct selection.

export const BASE_QUIZ_XP = 5;

export interface AnswerScore {
  baseXp: number;
  bonusXp: number;
  /** In-quiz streak after this answer. */
  newStreak: number;
}

/**
 * Score a correct selection.  `streak` is the in-quiz streak before it.
 *
 * Policy A (CLAUDE.md, decided 2026-11-28): only a first-attempt correct
 * earns XP and moves the streak.  A retry-correct earns nothing and leaves
 * the streak where the wrong tap put it (0).  Wrong taps are not scored here;
 * QuizScreen resets the streak on them.
 */
export function computeAnswerXp({ isFirstAttempt, streak, streakBonusEnabled }: {
  isFirstAttempt: boolean;
  streak: number;
  streakBonusEnabled: boolean;
}): AnswerScore {
  if (!isFirstAttempt) return { baseXp: 0, bonusXp: 0, newStreak: streak };
  const newStreak = streak + 1;
  const bonusXp = streakBonusEnabled && newStreak > 0 && newStreak % 3 === 0
    ? (newStreak >= 10 ? 5 : 3)
    : 0;
  return { baseXp: BASE_QUIZ_XP, bonusXp, newStreak };
}
