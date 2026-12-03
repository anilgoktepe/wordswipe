import type { WordProgress } from './srs';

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
