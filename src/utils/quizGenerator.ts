// ─── Quiz question generation ────────────────────────────────────────────────
//
// Kept free of react-native imports so scripts/quiz-test.ts can import and
// exercise the real implementation under plain Node.
//
// Two directions:
//   en-tr  prompt = English word, options = Turkish meanings (recognition)
//   tr-en  prompt = Turkish meaning, options = English words.  Still multiple
//          choice — "active recognition", not free production.
//
// Option safety (a wrong "correct" option is worse than a weaker distractor):
//   • Two words CONFLICT when they share an English meaning or a Turkish
//     meaning.  Meanings are the parts of a field split on , ; / with any
//     parenthesised qualifier dropped, compared case-insensitively with
//     Turkish İ/ı handled explicitly.  A conflicting word is never an option,
//     and no two options conflict with each other — so exactly one option is
//     correct and no two options read the same.
//   • Blank words or meanings are never options.
//   • Distractors come from the same part of speech first, then the same
//     level: level same-POS → fallback same-POS → level any → fallback any.
//     Nothing is invented; a tiny pool yields fewer than four options.
//   • The correct position is uniform.  Tests pass a seeded rng.

import { Word, getWordsByLevel } from '../data/vocabulary';
import type { WordProgress } from './srs';

export type QuizDirection = 'en-tr' | 'tr-en';

export interface QuizQuestion {
  word: Word;
  direction: QuizDirection;
  /** What the learner reads: the English word (en-tr) or its meaning (tr-en). */
  prompt: string;
  options: string[];
  correctIndex: number;
  /** In-session re-ask of a missed word: practice only — no XP, no SRS, no score. */
  reask?: boolean;
}

export interface QuizOptions {
  /** Defaults to Math.random; tests pass mulberry32(seed). */
  rng?: () => number;
  /** Defaults to en-tr for every word. */
  directionFor?: (word: Word) => QuizDirection;
  /** Used only when the level pool cannot supply three safe distractors. */
  fallbackPool?: Word[];
}

/** Small seedable PRNG (mulberry32) — deterministic quizzes in tests. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Explicit Turkish casing: 'I'→'ı' and 'İ'→'i' before toLowerCase, so the
// result does not depend on the JS engine's locale support (Hermes).
const trNorm = (s: string) => s.normalize('NFC').replace(/I/g, 'ı').replace(/İ/g, 'i').toLowerCase().replace(/\s+/g, ' ').trim();
const enNorm = (s: string) => s.normalize('NFC').toLowerCase().replace(/\s+/g, ' ').trim();

function meanings(field: string, norm: (s: string) => string): string[] {
  const parts = field.replace(/\([^)]*\)/g, ' ').split(/[,;/]/).map(norm).filter(Boolean);
  return parts.length > 0 ? parts : [norm(field)].filter(Boolean);
}

interface Candidate { word: Word; en: string[]; tr: string[] }

function toCandidate(word: Word): Candidate | null {
  const en = meanings(word.word, enNorm);
  const tr = meanings(word.translation, trNorm);
  return en.length > 0 && tr.length > 0 ? { word, en, tr } : null;
}

const overlaps = (a: string[], b: string[]) => a.some(x => b.includes(x));
const conflict = (a: Candidate, b: Candidate) => overlaps(a.en, b.en) || overlaps(a.tr, b.tr);

/**
 * True when two words cannot share one question or one Word Match round: they
 * share an English or a Turkish sense (house/home → ev), after case, spacing,
 * Unicode form and Turkish I/İ casing are normalised.  A word whose text is
 * blank conflicts with nothing (callers skip blank words themselves).
 */
export function wordsConflict(a: Word, b: Word): boolean {
  const ca = toCandidate(a), cb = toCandidate(b);
  return ca !== null && cb !== null && conflict(ca, cb);
}

function shuffled<T>(items: T[], rng: () => number): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/**
 * Builds one multiple-choice question per word.
 *
 * The vocabulary has 83 Turkish meanings shared by several English words
 * (ev = house/home, ay = moon/month); the conflict rule above keeps those out
 * of each other's options in both directions.
 */
export function generateQuiz(
  words: Word[],
  level: 'easy' | 'medium' | 'hard',
  levelPool: Word[] = getWordsByLevel(level),
  opts: QuizOptions = {},
): QuizQuestion[] {
  const rng = opts.rng ?? Math.random;
  const levelCands = levelPool.map(toCandidate).filter((c): c is Candidate => c !== null);
  const fallbackCands = (opts.fallbackPool ?? []).map(toCandidate).filter((c): c is Candidate => c !== null);

  return words.map(word => {
    const direction = opts.directionFor?.(word) ?? 'en-tr';
    const target = toCandidate(word) ?? { word, en: [enNorm(word.word)], tr: [trNorm(word.translation)] };
    const pos = word.partOfSpeech;
    const samePos = (c: Candidate) => pos !== undefined && c.word.partOfSpeech === pos;

    const tiers = [
      levelCands.filter(samePos),
      fallbackCands.filter(samePos),
      levelCands.filter(c => !samePos(c)),
      fallbackCands.filter(c => !samePos(c)),
    ];

    const chosen: Candidate[] = [];
    const used = new Set<number>([word.id]);
    for (const tier of tiers) {
      for (const c of shuffled(tier, rng)) {
        if (chosen.length >= 3) break;
        if (used.has(c.word.id)) continue;
        used.add(c.word.id);
        if (conflict(c, target) || chosen.some(o => conflict(c, o))) continue;
        chosen.push(c);
      }
      if (chosen.length >= 3) break;
    }

    const show = (w: Word) => (direction === 'tr-en' ? w.word : w.translation).trim();
    const options = chosen.map(c => show(c.word));
    const correctIndex = Math.floor(rng() * (options.length + 1));
    options.splice(correctIndex, 0, show(word));
    const prompt = (direction === 'tr-en' ? word.translation : word.word).trim();

    return { word, direction, prompt, options, correctIndex };
  });
}

/**
 * Recognition first, then active recall.  A word that was never answered
 * correctly, or is currently difficult, is asked EN→TR; otherwise TR→EN
 * whenever TR→EN successes lag behind the EN→TR ones.
 */
export function chooseDirection(p: WordProgress | undefined): QuizDirection {
  if (!p || p.correctCount === 0 || p.isDifficult) return 'en-tr';
  return p.recallCorrect < p.correctCount - p.recallCorrect ? 'tr-en' : 'en-tr';
}

/** Questions placed between a missed word and its re-ask, when available. */
export const REASK_GAP = 2;

/**
 * Re-asks a missed word later in the same session (`fresh` = a new question
 * for it, new options, same direction).  At most once per word; never as the
 * very next question — when the missed question is the last, there is no
 * re-ask (the next SRS review covers it).
 */
export function scheduleReask(questions: QuizQuestion[], current: number, fresh: QuizQuestion): QuizQuestion[] {
  if (current + 1 >= questions.length) return questions;
  if (questions.some(q => q.reask && q.word.id === fresh.word.id)) return questions;
  const at = Math.min(current + 1 + REASK_GAP, questions.length);
  return [...questions.slice(0, at), { ...fresh, reask: true }, ...questions.slice(at)];
}
