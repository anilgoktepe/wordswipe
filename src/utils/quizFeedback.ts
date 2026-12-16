// ─── Quiz answer feedback ─────────────────────────────────────────────────────
//
// What a tap may show, say and play.  Pure (no react-native imports) so
// scripts/quiz-test.ts can pin it.  The learning rules live in quizScoring:
// this module only reads their result, so the screen can never celebrate or
// announce points that the scoring did not give.

import type { AnswerScore } from './quizScoring';
import { t } from '../i18n/strings';

/** Pause after a correct tap before the next question (unchanged since Sprint 7). */
export const ANSWER_ADVANCE_MS = 700;

/**
 * The "+N XP" bubble: fade in, hold, fade out.  It ends before
 * ANSWER_ADVANCE_MS, so a bubble never lands on the next question.
 */
export const XP_POPUP_TIMING = { in: 150, hold: 300, out: 200 } as const;

/** Streak counts that get the Kor pill pulse. */
const STREAK_MILESTONES: ReadonlySet<number> = new Set([3, 5, 10]);

export const wrongAnswerAnnouncement = (): string => t('quiz.wrongAnnounce');

export interface CorrectAnswerFeedback {
  /** XP this tap really earned: the "+N XP" bubble and the XP announcement.  0 = say nothing about points. */
  shownXp: number;
  /** The full-screen reward flash: only together with shownXp > 0. */
  rewardFlash: boolean;
  /** A real streak reached 3 / 5 / 10: the Kor pill pulses, with or without XP. */
  streakMilestone: boolean;
  /** success for a reward or a streak milestone; light just confirms the answer. */
  haptic: 'success' | 'light';
  announcement: string;
}

/**
 * Feedback for a correct tap; the ✓ on the option is always shown.  `score`
 * is computeAnswerXp's result for it: Policy A gives a retry and a re-ask
 * newStreak null and no XP.  `alreadyPaidToday`: the reducer pays a word once
 * per day, so its XP is neither shown nor celebrated again (Results retry,
 * re-quiz, reopened lesson) — the streak still moves and may be celebrated.
 */
export function correctAnswerFeedback({ score, alreadyPaidToday }: {
  score: AnswerScore;
  alreadyPaidToday: boolean;
}): CorrectAnswerFeedback {
  const earned = score.baseXp + score.bonusXp;
  const shownXp = earned > 0 && !alreadyPaidToday ? earned : 0;
  const streakMilestone = score.newStreak !== null && STREAK_MILESTONES.has(score.newStreak);
  return {
    shownXp,
    rewardFlash: shownXp > 0,
    streakMilestone,
    haptic: shownXp > 0 || streakMilestone ? 'success' : 'light',
    announcement: shownXp > 0 ? t('quiz.correctAnnounceXp', { xp: shownXp }) : t('quiz.correctAnnounce'),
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

/**
 * The delayed step after a correct answer (next question or Results).  The
 * answer itself is already saved at the tap, so this step only moves the
 * screen on, and it is the one thing that can outlive the screen:
 * - pause() while the exit dialog is open (no Results under the dialog);
 * - resume() when the dialog is cancelled: a full delay again, then once;
 * - cancel() on a confirmed exit and on unmount: never runs.
 * A second schedule() replaces the first.  `clock` is injectable for tests.
 */
export interface AnswerAdvance {
  schedule(step: () => void): void;
  pause(): void;
  resume(): void;
  cancel(): void;
}

export function createAnswerAdvance(
  delayMs: number,
  clock: { set: (fn: () => void, ms: number) => unknown; clear: (id: unknown) => void } = {
    set: (fn, ms) => setTimeout(fn, ms),
    clear: id => clearTimeout(id as ReturnType<typeof setTimeout>),
  },
): AnswerAdvance {
  let pending: (() => void) | null = null;
  let timer: unknown = null;
  const stop = () => {
    if (timer !== null) clock.clear(timer);
    timer = null;
  };
  const start = () => {
    stop();
    timer = clock.set(() => {
      const step = pending;
      timer = null;
      pending = null;
      step?.();
    }, delayMs);
  };
  return {
    schedule(step) { pending = step; start(); },
    pause() { stop(); },
    resume() { if (pending && timer === null) start(); },
    cancel() { stop(); pending = null; },
  };
}
