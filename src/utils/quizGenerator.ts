// ─── Quiz question generation ────────────────────────────────────────────────
//
// Kept free of react-native imports so scripts/quiz-test.ts can import and
// exercise the real implementation under plain Node.
//
// Two directions, the same for every meaning language (Phase 2):
//   term-meaning  prompt = English word, options = meanings (recognition)
//   meaning-term  prompt = a meaning, options = English words.  Still multiple
//                 choice — "active recognition", not free production.
// Lessons saved before Phase 2 store the old names 'en-tr' / 'tr-en';
// parseQuizDirection reads both.
//
// Option safety (a wrong "correct" option is worse than a weaker distractor):
//   • Two words CONFLICT when they share an English meaning or a meaning in
//     their meaning language, or when their meaning languages differ (one
//     question never mixes languages).  Meanings are the parts of a field
//     split on , ; / with any parenthesised qualifier dropped, compared after
//     normalizeMeaning (Unicode NFC, case, spacing; Turkish İ/ı explicitly;
//     accents and ß kept — they can change a meaning).  A conflicting word is
//     never an option, and no two options conflict with each other — so
//     exactly one option is correct and no two options read the same.
//   • Blank words or meanings are never options.
//   • Distractors come from the same part of speech first, then the same
//     level: level same-POS → fallback same-POS → level any → fallback any.
//     Nothing is invented; a tiny pool yields fewer than four options.
//   • The correct position is uniform.  Tests pass a seeded rng.

import { Word, getWordsByLevel } from '../data/vocabulary';
import type { WordProgress } from './srs';
import { normalizeMeaning, normalizeTerm } from '../content/normalize';
import { wordMeaningLang, type MeaningLang } from '../i18n/languages';

export type QuizDirection = 'term-meaning' | 'meaning-term';

/** A stored direction, including the names saved before Phase 2, or null. */
export function parseQuizDirection(v: unknown): QuizDirection | null {
  if (v === 'term-meaning' || v === 'en-tr') return 'term-meaning';
  if (v === 'meaning-term' || v === 'tr-en') return 'meaning-term';
  return null;
}

export interface QuizQuestion {
  word: Word;
  direction: QuizDirection;
  /** What the learner reads: the English word (term-meaning) or its meaning (meaning-term). */
  prompt: string;
  options: string[];
  correctIndex: number;
  /** In-session re-ask of a missed word: practice only — no XP, no SRS, no score. */
  reask?: boolean;
}

export interface QuizOptions {
  /** Defaults to Math.random; tests pass mulberry32(seed). */
  rng?: () => number;
  /** Defaults to term-meaning for every word. */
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

function meanings(field: string, norm: (s: string) => string): string[] {
  const parts = field.replace(/\([^)]*\)/g, ' ').split(/[,;/]/).map(norm).filter(Boolean);
  return parts.length > 0 ? parts : [norm(field)].filter(Boolean);
}

/** lang null = a damaged meaning-language code: such a word is never offered. */
interface Candidate { word: Word; lang: MeaningLang | null; en: string[]; meaning: string[] }

function toCandidate(word: Word): Candidate | null {
  const lang = wordMeaningLang(word);
  const en = meanings(word.word, normalizeTerm);
  const meaning = lang ? meanings(word.translation, s => normalizeMeaning(s, lang)) : [];
  return lang && en.length > 0 && meaning.length > 0 ? { word, lang, en, meaning } : null;
}

const overlaps = (a: string[], b: string[]) => a.some(x => b.includes(x));
const conflict = (a: Candidate, b: Candidate) =>
  a.lang !== b.lang || overlaps(a.en, b.en) || overlaps(a.meaning, b.meaning);

/**
 * True when two words cannot share one question or one Word Match round: they
 * share an English sense, or a sense in their meaning language (house/home →
 * "ev" in Turkish; time/weather → "tiempo" in Spanish), or their meaning
 * languages differ.  Conflicts are per language: house/home do not conflict
 * in Spanish (casa / hogar).  A word whose text is blank conflicts with
 * nothing (callers skip blank words themselves).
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
    const direction = opts.directionFor?.(word) ?? 'term-meaning';
    const lang = wordMeaningLang(word);
    const target = toCandidate(word)
      ?? { word, lang, en: [normalizeTerm(word.word)], meaning: lang ? [normalizeMeaning(word.translation, lang)] : [] };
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

    const show = (w: Word) => (direction === 'meaning-term' ? w.word : w.translation).trim();
    const options = chosen.map(c => show(c.word));
    const correctIndex = Math.floor(rng() * (options.length + 1));
    options.splice(correctIndex, 0, show(word));
    const prompt = (direction === 'meaning-term' ? word.translation : word.word).trim();

    return { word, direction, prompt, options, correctIndex };
  });
}

/**
 * Can this question be shown?  generateQuiz degrades to fewer than four options
 * when the pool has no more safe distractors; the screen asks only questions
 * with exactly four different options, one of them the word's own text.
 */
export function isPlayableQuestion(q: QuizQuestion): boolean {
  const { options, correctIndex, word, direction } = q;
  if (!Array.isArray(options) || options.length !== 4) return false;
  if (!Number.isInteger(correctIndex) || correctIndex < 0 || correctIndex >= 4) return false;
  const lang = wordMeaningLang(word);
  if (!lang) return false;
  const toKey = direction === 'meaning-term' ? normalizeTerm : (o: string) => normalizeMeaning(o, lang);
  const keys = options.map(o => (typeof o === 'string' ? toKey(o) : ''));
  if (keys.some(k => !k) || new Set(keys).size !== 4) return false;
  return options[correctIndex] === (direction === 'meaning-term' ? word.word : word.translation).trim();
}

export const playableQuestions = (qs: QuizQuestion[]): QuizQuestion[] => qs.filter(isPlayableQuestion);

/**
 * Recognition first, then active recall.  A word that was never answered
 * correctly, or is currently difficult, is asked term→meaning; otherwise
 * meaning→term whenever those successes lag behind the term→meaning ones.
 */
export function chooseDirection(p: WordProgress | undefined): QuizDirection {
  if (!p || p.correctCount === 0 || p.isDifficult) return 'term-meaning';
  return p.recallCorrect < p.correctCount - p.recallCorrect ? 'meaning-term' : 'term-meaning';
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
