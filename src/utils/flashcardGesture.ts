/**
 * UI/UX 2.0 Faz 3 — pure pieces of the flashcard swipe, so scripts/quiz-test.ts
 * can run them under Node (no react-native import).
 *
 * CrossingTracker: which side the finger has just crossed into, so the screen
 * gives exactly one haptic per crossing.  A side counts as crossed with the
 * same strict test the release uses (|dx| > threshold).  It re-arms only once
 * the finger is back inside `threshold - hysteresis`, so jitter on the line
 * does not buzz again; backing off and crossing again does.
 *
 * DecisionLatch: one card takes one decision.  The first claim (a button, the
 * release of a swipe, a VoiceOver action or "Teste geç") wins; every later
 * claim is refused until the next card releases it.
 */
export type SwipeSide = 'left' | 'right';

export interface CrossingTracker {
  /** The side crossed into by this move, or null. */
  update(dx: number): SwipeSide | null;
  /** A new gesture starts: forget the previous crossing. */
  reset(): void;
}

export function createCrossingTracker(threshold: number, hysteresis = 8): CrossingTracker {
  let armedSide: SwipeSide | null = null;
  return {
    update(dx) {
      const side: SwipeSide | null = dx > threshold ? 'right' : dx < -threshold ? 'left' : null;
      if (side && side !== armedSide) {
        armedSide = side;
        return side;
      }
      if (!side && armedSide && Math.abs(dx) < threshold - hysteresis) armedSide = null;
      return null;
    },
    reset() {
      armedSide = null;
    },
  };
}

export interface DecisionLatch {
  readonly held: boolean;
  /** true for the first claim; false while the latch is already held. */
  claim(): boolean;
  release(): void;
}

export function createDecisionLatch(): DecisionLatch {
  let held = false;
  return {
    get held() { return held; },
    claim() {
      if (held) return false;
      held = true;
      return true;
    },
    release() { held = false; },
  };
}
