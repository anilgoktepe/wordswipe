/**
 * Word Match engine (WordSwipe Global, Phase 1) — pure, no React Native.
 *
 * The player matches English words (left) to their meanings (right).  Cards
 * are identified by the stable word id, never by their text: two words that
 * share a meaning (house/home → ev, utils/quizGenerator wordsConflict) never
 * meet in one round, so every round has exactly one correct partner per card.
 *
 * Results are kept in their own small record (recordRound): a round is not
 * lesson XP and not SRS evidence — matching a word once does not mean it is
 * learned.  Tests: scripts/wordmatch-test.ts (npm run test:wordmatch).
 */

import type { Word } from '../../data/vocabulary';
import { mulberry32, wordsConflict } from '../../utils/quizGenerator';

/** Smallest round that is still a game. */
export const MIN_PAIRS = 3;
/** Largest round: six pairs is the most a phone column holds legibly. */
export const MAX_PAIRS = 6;

export interface MatchPair { id: number; term: string; meaning: string }

export interface MatchRound {
  pairs: MatchPair[];
  /** Pair ids in left-column (English) order. */
  left: number[];
  /** Pair ids in right-column (meaning) order — never the same as left. */
  right: number[];
}

export type Side = 'left' | 'right';

export interface MatchState {
  round: MatchRound;
  matched: number[];
  selected: { side: Side; id: number } | null;
  mistakes: number;
  completed: boolean;
}

export type TapOutcome = 'select' | 'deselect' | 'switch' | 'match' | 'mismatch' | 'ignored';

export interface TapResult {
  state: MatchState;
  outcome: TapOutcome;
  /** On 'mismatch': the two cards that did not belong together. */
  wrong?: { left: number; right: number };
}

function shuffle<T>(items: readonly T[], rng: () => number): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

const usable = (v: Word) => v.word.trim().length > 0 && v.translation.trim().length > 0;

/**
 * Builds a round of up to `size` pairs from `pool`, or null when the pool
 * cannot give MIN_PAIRS words with distinct meanings.  Words in `avoid` (for
 * example the previous round) are used only when nothing else is left.
 */
export function buildRound(
  pool: readonly Word[],
  opts: { size: number; seed: number; avoid?: readonly number[] },
): MatchRound | null {
  const rng = mulberry32(opts.seed);
  const size = Math.max(MIN_PAIRS, Math.min(MAX_PAIRS, Math.floor(opts.size)));
  const avoid = new Set(opts.avoid ?? []);
  const seen = new Set<number>();
  const candidates = pool.filter(v => usable(v) && !seen.has(v.id) && (seen.add(v.id), true));
  const ordered = [
    ...shuffle(candidates.filter(v => !avoid.has(v.id)), rng),
    ...shuffle(candidates.filter(v => avoid.has(v.id)), rng),
  ];

  const chosen: Word[] = [];
  for (const v of ordered) {
    if (chosen.length >= size) break;
    if (chosen.some(c => wordsConflict(c, v))) continue;
    chosen.push(v);
  }
  if (chosen.length < MIN_PAIRS) return null;

  const pairs = chosen.map(v => ({ id: v.id, term: v.word.trim(), meaning: v.translation.trim() }));
  const left = pairs.map(p => p.id);
  let right = shuffle(left, rng);
  // A right column in the left column's order gives the answer away.
  if (right.every((id, i) => id === left[i])) right = [...right.slice(1), right[0]];
  return { pairs, left, right };
}

export function initMatch(round: MatchRound): MatchState {
  return { round, matched: [], selected: null, mistakes: 0, completed: false };
}

/**
 * One tap on a card.  Pure: returns a new state (or the same object when the
 * tap changes nothing), so a repeated or late tap can never count twice.
 */
export function tap(state: MatchState, side: Side, id: number): TapResult {
  const ignored: TapResult = { state, outcome: 'ignored' };
  if (state.completed) return ignored;
  if (!state.round.left.includes(id)) return ignored;
  if (state.matched.includes(id)) return ignored;

  const sel = state.selected;
  if (!sel) return { state: { ...state, selected: { side, id } }, outcome: 'select' };
  if (sel.side === side) {
    if (sel.id === id) return { state: { ...state, selected: null }, outcome: 'deselect' };
    return { state: { ...state, selected: { side, id } }, outcome: 'switch' };
  }

  const leftId = side === 'left' ? id : sel.id;
  const rightId = side === 'right' ? id : sel.id;
  if (leftId === rightId) {
    const matched = [...state.matched, id];
    return {
      state: { ...state, matched, selected: null, completed: matched.length === state.round.left.length },
      outcome: 'match',
    };
  }
  return {
    state: { ...state, selected: null, mistakes: state.mistakes + 1 },
    outcome: 'mismatch',
    wrong: { left: leftId, right: rightId },
  };
}

// ─── Progression and the saved record ────────────────────────────────────────

/** Pairs for the next round: 4 at first, 5 after 3 rounds, 6 after 8 — never above the screen cap. */
export function pairsForRound(roundsCompleted: number, screenCap: number): number {
  const wanted = roundsCompleted >= 8 ? 6 : roundsCompleted >= 3 ? 5 : 4;
  return Math.max(MIN_PAIRS, Math.min(wanted, screenCap, MAX_PAIRS));
}

export interface MatchRecord {
  v: 1;
  roundsCompleted: number;
  pairsMatched: number;
  perfectRounds: number;
  /** The last recorded round: a second report of it changes nothing. */
  lastRoundId: string | null;
}

export const EMPTY_RECORD: MatchRecord = {
  v: 1, roundsCompleted: 0, pairsMatched: 0, perfectRounds: 0, lastRoundId: null,
};

export function recordRound(rec: MatchRecord, r: { roundId: string; pairs: number; mistakes: number }): MatchRecord {
  if (rec.lastRoundId === r.roundId) return rec;
  return {
    ...rec,
    roundsCompleted: rec.roundsCompleted + 1,
    pairsMatched: rec.pairsMatched + r.pairs,
    perfectRounds: rec.perfectRounds + (r.mistakes === 0 ? 1 : 0),
    lastRoundId: r.roundId,
  };
}

const count = (x: unknown) => typeof x === 'number' && Number.isInteger(x) && x >= 0;

export function parseRecord(raw: string | null): MatchRecord {
  if (!raw) return EMPTY_RECORD;
  try {
    const o = JSON.parse(raw);
    if (!o || o.v !== 1) return EMPTY_RECORD;
    if (!count(o.roundsCompleted) || !count(o.pairsMatched) || !count(o.perfectRounds)) return EMPTY_RECORD;
    if (o.lastRoundId !== null && typeof o.lastRoundId !== 'string') return EMPTY_RECORD;
    return {
      v: 1,
      roundsCompleted: o.roundsCompleted,
      pairsMatched: o.pairsMatched,
      perfectRounds: o.perfectRounds,
      lastRoundId: o.lastRoundId,
    };
  } catch {
    return EMPTY_RECORD;
  }
}
