import { isNewWord, type WordProgress } from './srs';

type Counts = Pick<WordProgress, 'correctCount' | 'wrongCount' | 'usedCorrect'>;

/**
 * Quiz first-attempt accuracy over the given progress records, as a whole
 * percent; null when no quiz question has been answered yet.
 *
 * wrongCount counts first-attempt quiz misses only. correctCount also counts
 * verified Sentence Builder uses (MARK_WORD_LEARNED 'use', tracked in
 * usedCorrect), so those are subtracted to keep this a quiz rate.
 */
export function quizFirstAttemptRate(records: Counts[]): number | null {
  let correct = 0;
  let wrong = 0;
  for (const p of records) {
    correct += Math.max(0, p.correctCount - p.usedCorrect);
    wrong += p.wrongCount;
  }
  const answered = correct + wrong;
  return answered > 0 ? Math.round((correct / answered) * 100) : null;
}

// ─── First-attempt rate from reliable data (Sprint 8.5, A9) ──────────────────
//
// Records migrated from the pre-Sprint 7 format carry made-up counts (a
// "learned" flag became correctCount 1), and nothing in a record tells them
// apart from real answers.  So Stats reads a counter that starts with this
// version and counts graded first answers only — no retries, no re-asks, no
// sentences.  quizFirstAttemptRate above is no longer shown.

export interface QuizStats {
  /** Graded first answers counted. */
  answered: number;
  /** Of those, correct. */
  correct: number;
  /**
   * null: the counter covers every quiz answer of this install.  A day
   * string: counting started that day; earlier answers exist but are not used.
   */
  since: string | null;
}

/** Below this many answers Stats says there is not enough data. */
export const QUIZ_RATE_MIN_ANSWERS = 10;

/** The counter for a save that has none: since today if quiz history exists. */
export function startQuizStats(records: Counts[], today: string): QuizStats {
  const hasQuizHistory = records.some(p => p.wrongCount > 0 || p.correctCount - p.usedCorrect > 0);
  return { answered: 0, correct: 0, since: hasQuizHistory ? today : null };
}

export function countQuizFirstAnswer(stats: QuizStats, correct: boolean): QuizStats {
  return { ...stats, answered: stats.answered + 1, correct: stats.correct + (correct ? 1 : 0) };
}

/** The rate to show, as a whole percent — null until the minimum is reached. */
export function quizStatsRate(stats: QuizStats): { percent: number | null; answered: number; needed: number } {
  const percent = stats.answered >= QUIZ_RATE_MIN_ANSWERS
    ? Math.round((stats.correct / stats.answered) * 100)
    : null;
  return { percent, answered: stats.answered, needed: QUIZ_RATE_MIN_ANSWERS };
}

export function isQuizStats(v: unknown): v is QuizStats {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return false;
  const q = v as Record<string, unknown>;
  const isCount = (n: unknown): n is number => Number.isInteger(n) && (n as number) >= 0;
  return isCount(q.answered) && isCount(q.correct) && q.correct <= q.answered
    && (q.since === null || typeof q.since === 'string');
}

// ─── Word metrics: one definition each (Sprint A, D1) ────────────────────────
//
// Stats, Kelimelerim, the word pool, Settings, the Home "Cümle Kur" badge and
// the Sentence Builder pool all read these, so no two screens count the same
// words differently.  Stages are masteryOf (srs.ts), unchanged.
//
//   Tanıştığın (met)       the word was graded in a quiz at least once, right
//                          or wrong.  A record seeded by SET_SESSION_WORDS is
//                          not enough: nothing records that a flashcard was
//                          actually shown, so a flashcard-only word is not met.
//   Çalıştığın (studied)   met, or shown as a card (countStudied, Phase 1.1).
//   Doğru bildiğin         answered correctly on the first attempt at least
//   (known correct)        once (a verified Sentence Builder use counts, as it
//                          always did).  This is the Sentence Builder pool.
//
// Counts run over the vocabulary passed in (built-in + custom, as the screens
// build it), so an orphan record never inflates them.

type Rec = Record<number, WordProgress>;

export function isMet(p: WordProgress | undefined): p is WordProgress {
  return !!p && !isNewWord(p);
}

/** isLearned, or correctCount >= 1 for a record that lost the flag: neither old rule's words are dropped. */
export function isKnownCorrect(p: WordProgress | undefined): boolean {
  return !!p && (p.isLearned || p.correctCount >= 1);
}

export function metWords<W extends { id: number }>(words: W[], wp: Rec): W[] {
  return words.filter(w => isMet(wp[w.id]));
}

export function countMet(words: { id: number }[], wp: Rec): number {
  return metWords(words, wp).length;
}

/**
 * Çalıştığın (studied, Phase 1.1): met in a quiz, or shown as a card
 * (cardsSeenWordIds, recorded since 2026-12-15).  Home and Profile show this.
 * A save from before the card record counts exactly its met words, so the
 * number never drops below what was shown before.
 */
export function countStudied(words: { id: number }[], wp: Rec, cardsSeenWordIds: readonly number[] | undefined): number {
  const seen = new Set(cardsSeenWordIds ?? []);
  return words.filter(w => isMet(wp[w.id]) || seen.has(w.id)).length;
}

export function knownCorrectWords<W extends { id: number }>(words: W[], wp: Rec): W[] {
  return words.filter(w => isKnownCorrect(wp[w.id]));
}

export function countKnownCorrect(words: { id: number }[], wp: Rec): number {
  return knownCorrectWords(words, wp).length;
}

/**
 * First-attempt quiz successes of one word.  correctCount also holds verified
 * Sentence Builder uses (usedCorrect); wrongCount is quiz-only.
 */
export function quizCorrectCount(p: Pick<WordProgress, 'correctCount' | 'usedCorrect'>): number {
  return Math.max(0, p.correctCount - p.usedCorrect);
}
