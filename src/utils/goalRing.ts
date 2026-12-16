// ─── GoalRing: the daily lesson goal as ring segments (UI/UX 2.0) ───────────
//
// Pure (no react-native imports): components/GoalRing draws it and
// scripts/srs-test.ts tests it.  One segment per lesson in today's goal; the
// ring counts FINISHED lessons (AppState.dailyLessonsCompleted, owner decision
// 2026-12-10), never started ones.  First-attempt-correct words are a separate
// metric and do not enter the ring.
//
// The real goal and the segments drawn are separate (Faz 4): completion is
// always measured against the real goal, never against what the ring can
// draw, and an invalid goal never completes.

import { t, tn } from '../i18n/strings';

/** More segments than this no longer read as lessons at ring size. */
const MAX_SEGMENTS = 4;

/** The ring's VoiceOver label; read at render, so it follows the UI language. */
export const goalRingLabel = (): string => t('goalRing.label');

export interface GoalRingModel {
  /** The real goal in lessons; 0 when the goal given is not a whole number ≥ 1. */
  target: number;
  /** Lessons counted toward the goal: the real count, at most the goal (no goal → the real count). */
  done: number;
  /** Segments drawn, 1…MAX_SEGMENTS. */
  segments: number;
  /** Filled segments, 0…segments; all of them only when the goal is complete. */
  filled: number;
  /** Lessons finished past the goal (e.g. the bonus lesson); drawn as no segment. */
  extra: number;
  /** "+N" beside the ring past the goal, else null. */
  extraLabel: string | null;
  complete: boolean;
  /** What VoiceOver reads after goalRingLabel(). */
  accessibilityValue: string;
}

const wholeCount = (n: number): number => (Number.isFinite(n) && n > 0 ? Math.floor(n) : 0);
const isGoal = (n: number): boolean => Number.isInteger(n) && n >= 1;

export function goalRingModel({ completed, target }: { completed: number; target: number }): GoalRingModel {
  const finished = wholeCount(completed);
  if (!isGoal(target)) {
    return {
      target: 0, done: finished, segments: 1, filled: 0, extra: 0, extraLabel: null, complete: false,
      accessibilityValue: tn('goalRing.unknown', finished),
    };
  }
  const done = Math.min(finished, target);
  const complete = finished >= target;
  const segments = Math.min(target, MAX_SEGMENTS);
  // Past four lessons a segment stands for several: round down, so the ring
  // closes only when the goal does.
  const filled = complete ? segments : Math.floor((done * segments) / target);
  const extra = finished - done;
  const accessibilityValue = complete
    ? tn('goalRing.reached', finished)
    : done === 0
      ? (target === 1 ? t('goalRing.noneOne') : t('goalRing.none', { target }))
      : t('goalRing.some', { target, done });
  return { target, done, segments, filled, extra, extraLabel: extra > 0 ? `+${extra}` : null, complete, accessibilityValue };
}
