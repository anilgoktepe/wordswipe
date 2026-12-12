// ─── GoalRing: the daily lesson goal as ring segments (UI/UX 2.0) ───────────
//
// Pure (no react-native imports): components/GoalRing draws it and
// scripts/srs-test.ts tests it.  One segment per lesson in today's goal; the
// ring counts FINISHED lessons (AppState.dailyLessonsCompleted, owner decision
// 2026-12-10), never started ones.  First-attempt-correct words are a separate
// metric and do not enter the ring.

/** More segments than this no longer read as lessons at ring size. */
const MAX_SEGMENTS = 4;

export const GOAL_RING_LABEL = 'Günlük ders hedefi';

export interface GoalRingModel {
  /** Segments drawn: one per lesson in the goal, 1…MAX_SEGMENTS. */
  target: number;
  /** Filled segments, 0…target. */
  done: number;
  /** Lessons finished past the target (e.g. the bonus lesson); drawn as no segment. */
  extra: number;
  complete: boolean;
  /** What VoiceOver reads after GOAL_RING_LABEL. */
  accessibilityValue: string;
}

const wholeCount = (n: number): number => (Number.isFinite(n) && n > 0 ? Math.floor(n) : 0);

export function goalRingModel({ completed, target }: { completed: number; target: number }): GoalRingModel {
  const goal = Math.min(Math.max(wholeCount(target), 1), MAX_SEGMENTS);
  const finished = wholeCount(completed);
  const done = Math.min(finished, goal);
  const complete = finished >= goal;
  const accessibilityValue = complete
    ? `Hedef tamam, ${finished} ders tamamlandı`
    : done === 0
      ? (goal === 1 ? 'Bugünkü ders henüz tamamlanmadı' : `${goal} dersten hiçbiri henüz tamamlanmadı`)
      : `${goal} dersten ${done} tanesi tamamlandı`;
  return { target: goal, done, extra: finished - done, complete, accessibilityValue };
}
