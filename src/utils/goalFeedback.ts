// ─── Goal feedback on Home: only a real, seen lesson finish (UI/UX 2.0 Faz 4) ─
//
// Pure (no react-native imports): HomeScreen and QuizScreen use it,
// scripts/srs-test.ts tests it.  In session only — nothing is persisted, so a
// restart, a backup restore or a remount never replays a celebration (a
// once-a-day record is the goalCelebratedDay field of Faz 5).
//
//   - QuizScreen marks a real lesson finish (FINISH_LESSON) with its day.
//   - Home remembers the count it showed while focused (survives a remount).
//   - On focus, the ring animates from that count only if exactly one lesson
//     finish happened on the same day; it celebrates only when that finish
//     crossed the real goal.

let pendingFinish: string | null = null;

/** A lesson really finished (FINISH_LESSON) on this calendar day (AppState.todayDate format). */
export function markLessonFinished(day: string): void {
  pendingFinish = day;
}

/** The pending finish, once: a second take (remount, refocus) gets null. */
export function takeLessonFinished(): string | null {
  const day = pendingFinish;
  pendingFinish = null;
  return day;
}

/** The pending finish without using it up (a new mount's first frame). */
export function peekLessonFinished(): string | null {
  return pendingFinish;
}

// What the focused Home last showed.  Module memory, not component state:
// Results' "Devam Et" replaces the route with a new Main, so Home returns as a
// new mount and its own state would be gone.
let shownGoal: { day: string; count: number } | null = null;

export function rememberShownGoal(shown: { day: string; count: number }): void {
  shownGoal = shown;
}

export function lastShownGoal(): { day: string; count: number } | null {
  return shownGoal;
}

export interface GoalFeedback {
  /** Animate the ring from this count; null → show the state as it is. */
  animateFrom: number | null;
  /** The finish crossed the real goal: celebrate once. */
  celebrate: boolean;
}

export function goalFeedback({ shown, focus, finishedDay }: {
  /** What Home showed when it lost focus; null if it never showed a value. */
  shown: { day: string; count: number } | null;
  /** Today's state as Home regains focus. */
  focus: { day: string; count: number; target: number };
  finishedDay: string | null;
}): GoalFeedback {
  const none: GoalFeedback = { animateFrom: null, celebrate: false };
  if (!shown || finishedDay === null) return none;
  if (shown.day !== focus.day || finishedDay !== focus.day) return none;
  if (focus.count !== shown.count + 1) return none;
  const validGoal = Number.isInteger(focus.target) && focus.target >= 1;
  return {
    animateFrom: shown.count,
    celebrate: validGoal && shown.count < focus.target && focus.count >= focus.target,
  };
}
