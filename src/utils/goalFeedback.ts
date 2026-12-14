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

// ─── Home's goal state machine ───────────────────────────────────────────────
// HomeScreen feeds it focus / data / blur / in-view events and applies the
// result: the ring it draws, whether the celebration is up, what to remember
// as the next return's baseline, and when to cheer (haptic + announcement).

export type ShownGoal = { day: string; count: number };

export interface HomeGoal {
  /** What the ring draws; animate = fill from the previous value. */
  ring: { day: string; count: number; animate: boolean };
  celebrating: boolean;
  focused: boolean;
  /** The stack's entrance transition has ended (or never ran). */
  inView: boolean;
  /** A real finish is waiting for the screen to be in view to fill the ring. */
  pending: boolean;
  /** The goal was reached but the panel is not visible yet: cheer once it is. */
  cheerPending: boolean;
}

export type HomeGoalEvent =
  | { type: 'focus'; day: string; count: number; target: number; finishedDay: string | null; shown: ShownGoal | null; reduceMotion: boolean }
  | { type: 'data'; day: string; count: number; target: number }
  | { type: 'blur' }
  | { type: 'inView'; day: string; count: number };

export interface HomeGoalStep {
  state: HomeGoal;
  /** Store as lastShownGoal (the next return's baseline); null = leave it. */
  remember: ShownGoal | null;
  /** Fire the goal-complete haptic and announcement now. */
  cheer: boolean;
}

/** A new mount: show what Home last showed if a finish is waiting, else the state as it is. */
export function homeGoalInit({ shown, day, count, target, finishedDay }: {
  shown: ShownGoal | null; day: string; count: number; target: number; finishedDay: string | null;
}): HomeGoal {
  const fb = goalFeedback({ shown, focus: { day, count, target }, finishedDay });
  return {
    ring: { day, count: fb.animateFrom ?? count, animate: false },
    celebrating: false, focused: false, inView: false, pending: false, cheerPending: false,
  };
}

/**
 * One Home event → the next state plus what to do now.  Feedback is for what
 * can be seen: during the entrance fade the fill and the cheer wait for
 * `inView` (Reduce Motion shows both at once).  The baseline remembered for
 * the next return is always the real count, so leaving early never hides the
 * next real finish.  A new day ends a celebration still on screen.
 */
export function homeGoalStep(s: HomeGoal, e: HomeGoalEvent): HomeGoalStep {
  switch (e.type) {
    case 'focus': {
      const fb = goalFeedback({ shown: e.shown, focus: { day: e.day, count: e.count, target: e.target }, finishedDay: e.finishedDay });
      const visible = s.inView || e.reduceMotion;
      const pending = fb.animateFrom !== null && !visible;
      const state: HomeGoal = {
        ...s,
        focused: true,
        pending,
        celebrating: fb.celebrate,
        cheerPending: fb.celebrate && !visible,
        ring: pending ? s.ring : { day: e.day, count: e.count, animate: fb.animateFrom !== null },
      };
      return { state, remember: { day: e.day, count: e.count }, cheer: fb.celebrate && visible };
    }
    case 'data': {
      if (!s.focused) return { state: s, remember: null, cheer: false };
      const newDay = e.day !== s.ring.day;
      // A new day, or a goal now above today's count (Premium ended), ends the
      // celebration and any cheer still waiting for the fade.
      const unmet = !(e.target > 0 && e.count >= e.target);
      const state: HomeGoal = {
        ...s,
        // A fill waiting for the fade keeps its start; `inView` brings the latest count.
        ring: s.pending && !newDay ? s.ring : { day: e.day, count: e.count, animate: false },
        ...(newDay ? { celebrating: false, pending: false, cheerPending: false } : null),
        ...(unmet ? { celebrating: false, cheerPending: false } : null),
      };
      return { state, remember: { day: e.day, count: e.count }, cheer: false };
    }
    case 'blur': {
      const state: HomeGoal = { ...s, focused: false, pending: false, celebrating: false, cheerPending: false };
      return { state, remember: null, cheer: false };
    }
    case 'inView': {
      const state: HomeGoal = s.pending
        ? { ...s, inView: true, pending: false, cheerPending: false, ring: { day: e.day, count: e.count, animate: true } }
        : { ...s, inView: true, cheerPending: false };
      return {
        state,
        remember: s.focused ? { day: e.day, count: e.count } : null,
        cheer: s.cheerPending && s.celebrating && s.focused,
      };
    }
  }
}
