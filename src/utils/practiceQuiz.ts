/**
 * Standalone Quiz (WordSwipe Global, Phase 1): the words for a quiz started
 * from Home, with no lesson before it.  Pure — tests: scripts/quiz-test.ts
 * (PQ cases).
 *
 * Up to QUIZ_SIZE built-in words of the user's level: words the user already
 * met come first (up to half), then new words, so a user with no history gets
 * a full quiz too.  A short pool gives a short quiz — never repeats.
 */

import type { Word } from '../data/vocabulary';
import type { WordProgress } from './srs';

export const QUIZ_SIZE = 10;

function shuffle<T>(items: readonly T[], rng: () => number): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

export function pickPracticeWords(
  vocab: readonly Word[],
  opts: {
    level: Word['level'] | null;
    wordProgress: Record<number, WordProgress>;
    rng?: () => number;
    size?: number;
  },
): Word[] {
  const rng = opts.rng ?? Math.random;
  const size = opts.size ?? QUIZ_SIZE;
  const level = opts.level ?? 'easy';
  const seen = new Set<number>();
  const pool = vocab.filter(w =>
    w.source !== 'custom'
    && w.level === level
    && w.word.trim() !== ''
    && w.translation.trim() !== ''
    && !seen.has(w.id) && (seen.add(w.id), true));

  const met = shuffle(pool.filter(w => opts.wordProgress[w.id]), rng);
  const fresh = shuffle(pool.filter(w => !opts.wordProgress[w.id]), rng);
  const metFirst = met.slice(0, Math.ceil(size / 2));
  const rest = [...fresh, ...met.slice(metFirst.length)];
  return shuffle([...metFirst, ...rest.slice(0, size - metFirst.length)], rng);
}

/**
 * A My Words session (Phase 1.1): words never started in a session come
 * first, in the order given (the screen passes newest first), then the ones
 * started longest ago.  So successive free sessions walk the whole collection
 * before a word repeats; a new word comes in the next session; ids of deleted
 * words in the rotation are simply not found.  Tests: scripts/srs-test.ts (CR).
 */
export function pickCustomSession<W extends { id: number }>(
  words: readonly W[],
  rotation: readonly number[] | undefined,
  cap: number,
): W[] {
  const at = new Map((rotation ?? []).map((id, i) => [id, i] as const));
  const fresh = words.filter(w => !at.has(w.id));
  const used = words.filter(w => at.has(w.id)).sort((a, b) => at.get(a.id)! - at.get(b.id)!);
  return [...fresh, ...used].slice(0, cap);
}
