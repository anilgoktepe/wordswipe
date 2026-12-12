// ─── Quiz answer feedback ─────────────────────────────────────────────────────
//
// What a tap may show, say and play.  Pure (no react-native imports) so
// scripts/quiz-test.ts can pin it.  The learning rules live in quizScoring:
// this module only reads their result, so the screen can never celebrate or
// announce points that the scoring did not give.

import type { AnswerScore } from './quizScoring';

/** Pause after a correct tap before the next question (unchanged since Sprint 7). */
export const ANSWER_ADVANCE_MS = 700;

/**
 * The "+N puan" bubble: fade in, hold, fade out.  It ends before
 * ANSWER_ADVANCE_MS, so a bubble never lands on the next question.
 */
export const XP_POPUP_TIMING = { in: 150, hold: 300, out: 200 } as const;

/** Streak counts that get the Kor pill pulse. */
const STREAK_MILESTONES: ReadonlySet<number> = new Set([3, 5, 10]);

export const WRONG_ANSWER_ANNOUNCEMENT = 'Yanlış. Doğru cevabı seçmeye devam et.';

export interface CorrectAnswerFeedback {
  /** XP to show and announce; 0 = say nothing about points. */
  shownXp: number;
  /** A real first-try correct: success flash and haptic.  A retry or re-ask only confirms. */
  celebrate: boolean;
  haptic: 'success' | 'light';
  announcement: string;
  streakMilestone: boolean;
}

/**
 * Feedback for a correct tap.  `score` is computeAnswerXp's result for it:
 * Policy A gives a retry and a re-ask newStreak null and no XP.
 * `alreadyPaidToday`: the reducer pays a word once per day, so its XP is not
 * shown again (Results retry, re-quiz, reopened lesson).
 */
export function correctAnswerFeedback({ score, alreadyPaidToday }: {
  score: AnswerScore;
  alreadyPaidToday: boolean;
}): CorrectAnswerFeedback {
  const earned = score.baseXp + score.bonusXp;
  const shownXp = earned > 0 && !alreadyPaidToday ? earned : 0;
  const celebrate = score.newStreak !== null;
  return {
    shownXp,
    celebrate,
    haptic: celebrate ? 'success' : 'light',
    announcement: shownXp > 0 ? `Doğru, ${shownXp} puan` : 'Doğru',
    streakMilestone: score.newStreak !== null && STREAK_MILESTONES.has(score.newStreak),
  };
}

export interface XPPopupAnchor {
  left: number;
  top: number;
  width: number;
}

/**
 * The bubble's anchor from the tapped option's onLayout frame.  The frame is
 * in the options container's coordinates and the bubble renders in that same
 * container, so no mapping is needed and scrolling cannot make it stale.
 * Null when there is no usable frame: the bubble keeps its legacy position.
 */
export function xpPopupAnchor(frame: unknown): XPPopupAnchor | null {
  if (!frame || typeof frame !== 'object') return null;
  const { x, y, width } = frame as { x?: unknown; y?: unknown; width?: unknown };
  if (typeof x !== 'number' || typeof y !== 'number' || typeof width !== 'number') return null;
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(width) || width <= 0) return null;
  return { left: x, top: y, width };
}

/**
 * Where the hint after a wrong tap goes.  Above the options when it fits in
 * the free gap between the card and the options, so nothing moves.  When the
 * gap is too small (large text, small screens) it goes below the options
 * instead: inserting it above would push the options down under the finger.
 * Anything not measured yet counts as "does not fit".
 */
export function hintFitsAbove({ room, hintHeight }: { room: number; hintHeight: number }): boolean {
  if (!Number.isFinite(room) || !Number.isFinite(hintHeight) || hintHeight <= 0) return false;
  return hintHeight <= room;
}
