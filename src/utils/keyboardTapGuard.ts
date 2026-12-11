/**
 * A tap the keyboard put under the finger.  When the iOS keyboard shows or
 * hides, Sentence Builder's layout moves (~40 pt, the example hint folds) and
 * "Bu kelimeyi atla" lands where "Analiz Et" was.  A finger that came down
 * within KEYBOARD_SETTLE_MS of that move was aimed at the layout before it.
 * The window covers the keyboard animation (~250 ms) and the layout after it.
 *
 * Judged when the finger comes down, not when it lifts: a 100–150 ms tap
 * otherwise slips past the window (device QA 2026-12-11), and a tap that
 * itself raises the keyboard would be wrongly ignored.
 */
export const KEYBOARD_SETTLE_MS = 400;

export function createKeyboardTapGuard() {
  let movedAt = -Infinity;
  let pressBeganDuringMove = false;
  return {
    keyboardMoved(at: number): void {
      movedAt = at;
    },
    pressIn(at: number): void {
      pressBeganDuringMove = at - movedAt < KEYBOARD_SETTLE_MS;
    },
    /** Decides one press: an accessibility click (onPress with no press-in) is never judged by an earlier tap. */
    pressAllowed(): boolean {
      const allowed = !pressBeganDuringMove;
      pressBeganDuringMove = false;
      return allowed;
    },
  };
}
