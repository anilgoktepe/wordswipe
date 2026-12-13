// ─── Paused lesson (Sprint 8.5, A10) ──────────────────────────────────────────
//
// Pure (no react-native imports): the reducer, the migration and the test
// suites share it.  A lesson that starts from Home is saved so it can resume
// after the user leaves it, the app is killed or the phone restarts.
//
// What is saved: the lesson id, its kind (which daily right it used), the
// local day it started, the word ids, the current flashcard and the quiz
// state — questions in their order, the current question, the wrong options
// already tried on it, the session tally and the in-quiz streak.  No word
// text beyond the quiz options, and never a user sentence.
//
// Redo sessions (Results "Tekrar Et") and Zorlandıklarım practice are not
// saved: they use no daily right, and saving them would replace a lesson that
// did.

import type { QuizDirection } from './quizGenerator';
import type { QuizTally } from './quizScoring';

/** Lessons that are saved and can resume — each started from Home. */
export type SavedLessonKind = 'free-base' | 'free-bonus' | 'premium';
export type LessonKind = SavedLessonKind | 'redo' | 'practice';

export interface StoredQuestion {
  wordId: number;
  direction: QuizDirection;
  prompt: string;
  options: string[];
  correctIndex: number;
  reask?: boolean;
}

export interface LessonQuizState {
  questions: StoredQuestion[];
  currentQ: number;
  /** Wrong options already tapped on the current question. */
  tried: number[];
  /** The current question was answered correctly; the move to the next one may not have been saved. */
  answered: boolean;
  tally: QuizTally;
  streak: number;
  /** XP before the quiz began — Results shows what this quiz earned. */
  xpBefore: number;
}

export interface ActiveLesson {
  id: string;
  kind: SavedLessonKind;
  /** Local day the lesson started (the day whose right it used). */
  day: string;
  wordIds: number[];
  cardIndex: number;
  quiz: LessonQuizState | null;
}

const SAVED_KINDS: ReadonlySet<string> = new Set<SavedLessonKind>(['free-base', 'free-bonus', 'premium']);

export const isSavedLessonKind = (k: unknown): k is SavedLessonKind =>
  typeof k === 'string' && SAVED_KINDS.has(k);

/**
 * The cards the user has met in a flashcard deck: every card up to and
 * including the one on screen.  None until a card has been drawn.  An early
 * "Teste geç" quizzes only these (product decision 2026-12-13); the rest stay
 * new for later lessons.
 */
export function cardsSeen<W>(words: readonly W[], currentIndex: number, cardShown: boolean): W[] {
  if (!cardShown || words.length === 0) return [];
  return words.slice(0, Math.min(Math.max(currentIndex, 0), words.length - 1) + 1);
}

/**
 * A1: the in-quiz streak bonus belongs to new-word lessons.  A redo session
 * and a Zorlandıklarım practice pay at most the plain per-word quiz XP.
 */
export function lessonEarnsStreakBonus(kind: LessonKind | undefined): boolean {
  return isSavedLessonKind(kind);
}

/**
 * Where a saved quiz continues.  An answered question is never asked again
 * (its XP and SRS step are already applied); a question with a wrong tap
 * keeps it, so the next tap is a retry, not a fresh first attempt.
 */
export function resumeQuizPoint(q: LessonQuizState): { currentQ: number; tried: number[]; done: boolean } {
  const next = q.answered ? q.currentQ + 1 : q.currentQ;
  if (next >= q.questions.length) return { currentQ: q.questions.length, tried: [], done: true };
  return { currentQ: next, tried: q.answered ? [] : [...q.tried], done: false };
}

/** A live question as saved: the word by id, never the word object. */
export function toStoredQuestion(q: {
  word: { id: number }; direction: QuizDirection; prompt: string; options: string[]; correctIndex: number; reask?: boolean;
}): StoredQuestion {
  return {
    wordId: q.word.id,
    direction: q.direction,
    prompt: q.prompt,
    options: [...q.options],
    correctIndex: q.correctIndex,
    ...(q.reask ? { reask: true } : {}),
  };
}

/**
 * The saved quiz as live questions, continuing at resumeQuizPoint.  A word
 * that no longer exists (a custom word deleted meanwhile) drops its
 * questions; the current question keeps its place among the rest.
 */
export function restoreQuestions<W extends { id: number }>(
  quiz: LessonQuizState,
  wordsById: ReadonlyMap<number, W>,
): { questions: Array<Omit<StoredQuestion, 'wordId'> & { word: W }>; currentQ: number; tried: number[]; done: boolean } {
  const point = resumeQuizPoint(quiz);
  const questions: Array<Omit<StoredQuestion, 'wordId'> & { word: W }> = [];
  let currentQ = -1;
  let tried: number[] = [];
  quiz.questions.forEach((sq, i) => {
    const word = wordsById.get(sq.wordId);
    if (!word) return;
    if (currentQ === -1 && i >= point.currentQ) {
      currentQ = questions.length;
      tried = i === point.currentQ ? point.tried : [];
    }
    const { wordId: _id, ...rest } = sq;
    questions.push({ ...rest, word });
  });
  if (currentQ === -1) return { questions, currentQ: questions.length, tried: [], done: true };
  return { questions, currentQ, tried, done: false };
}

/** A lesson id unique on this device (not a security token). */
export function newLessonId(now: number = Date.now()): string {
  return `${now.toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

// ─── Validation (migration) ──────────────────────────────────────────────────

const isIndex = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0;
const isIdArray = (v: unknown): v is number[] => Array.isArray(v) && v.every(id => Number.isInteger(id));

function isStoredQuestion(v: unknown): v is StoredQuestion {
  if (!v || typeof v !== 'object') return false;
  const q = v as Record<string, unknown>;
  return Number.isInteger(q.wordId)
    && (q.direction === 'en-tr' || q.direction === 'tr-en')
    && typeof q.prompt === 'string'
    && Array.isArray(q.options) && q.options.length > 0 && q.options.every(o => typeof o === 'string')
    && isIndex(q.correctIndex) && (q.correctIndex as number) < q.options.length
    && (q.reask === undefined || typeof q.reask === 'boolean');
}

function isQuizState(v: unknown): v is LessonQuizState {
  if (!v || typeof v !== 'object') return false;
  const q = v as Record<string, unknown>;
  const t = q.tally as Record<string, unknown> | undefined;
  return Array.isArray(q.questions) && q.questions.every(isStoredQuestion)
    && isIndex(q.currentQ)
    && Array.isArray(q.tried) && q.tried.every(isIndex)
    && typeof q.answered === 'boolean'
    && !!t && typeof t === 'object' && isIndex(t.correct) && isIndex(t.incorrect) && isIdArray(t.wrongWordIds)
    && isIndex(q.streak)
    && typeof q.xpBefore === 'number' && Number.isFinite(q.xpBefore) && q.xpBefore >= 0;
}

/** A saved lesson the app can trust, or false.  null ("no lesson") is valid. */
export function isValidActiveLesson(v: unknown): v is ActiveLesson | null {
  if (v === null) return true;
  if (!v || typeof v !== 'object' || Array.isArray(v)) return false;
  const l = v as Record<string, unknown>;
  return typeof l.id === 'string' && l.id !== ''
    && isSavedLessonKind(l.kind)
    && typeof l.day === 'string'
    && isIdArray(l.wordIds)
    && isIndex(l.cardIndex)
    && (l.quiz === null || isQuizState(l.quiz));
}
