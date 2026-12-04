// ─── Spaced-repetition engine ─────────────────────────────────────────────────
//
// Pure: no react-native imports and no hidden clock — every function that
// depends on time takes `now` (Unix ms).  AppContext's reducer delegates to
// this module, and scripts/srs-test.ts exercises it (and the reducer) directly.
//
// Model: an SM-2-derived scheduler for binary outcomes (the app grades with
// multiple choice, Sentence Builder verdicts — there is no "easy/hard" rating).
//
//   • A word is DUE when it has been answered at least once and
//     nextReviewAt <= now.  Only a success on a due (or brand-new) word moves
//     the schedule forward; answering early proves less and changes nothing,
//     so cramming one word five times in a day no longer earns a 30-day gap.
//   • Intervals: first success 1 day → 3 days → previous × ease (≈ 7, 16, 37,
//     85 days), capped at MAX_INTERVAL_DAYS.  A success after an overdue gap
//     credits half of the extra time (a user returning after a long break is
//     not punished for remembering).
//   • A wrong first attempt always sends the word back to relearning
//     (interval 0, due again in 1 day).  If the word had graduated
//     (interval ≥ 3 days) it is a lapse: ease drops, the lapse is counted.
//   • Evidence kinds are kept apart: recognising the meaning (EN→TR) is
//     'recognition', choosing the English word for a Turkish meaning (TR→EN)
//     is 'recall', a verified Sentence Builder success is 'use'.  TR→EN is
//     still multiple choice — active recognition, not free production — so
//     'recall' is the stronger of two recognition tasks, not proof the word
//     can be produced unaided.  All three move the schedule the same way;
//     only recall/use count as active evidence for mastery.
//
// Mastery is DERIVED (masteryOf), never stored, so a later failure always
// takes it away — it is not a badge.

export const MS_PER_DAY = 86_400_000;

/** Wrong answer → relearn: the word is due again after this many days. */
export const RELEARN_DELAY_DAYS = 1;
/** Second successful step; intervals below this are "learning". */
export const GRADUATING_INTERVAL_DAYS = 3;
/** Longest gap between reviews. */
export const MAX_INTERVAL_DAYS = 90;
export const DEFAULT_EASE = 2.3;
export const MIN_EASE = 1.3;
export const MAX_EASE = 3.0;
export const LAPSE_EASE_PENALTY = 0.2;
/** Distinct-day first-attempt successes that clear the difficult flag. */
export const DIFFICULT_CLEAR_STREAK = 3;
/** Mastery needs a long interval, several spaced successes and active use. */
export const MASTERY_MIN_INTERVAL_DAYS = 21;
export const MASTERY_MIN_SPACED_SUCCESSES = 3;

export type Evidence = 'recognition' | 'recall' | 'use';

export type Mastery = 'new' | 'learning' | 'reviewing' | 'difficult' | 'mastered';

// ─── Per-word progress record ────────────────────────────────────────────────
export interface WordProgress {
  /** Quiz/lesson encounters (counted once, at the first graded answer). */
  seenCount: number;
  /** First-attempt correct answers, any timing (early practice included). */
  correctCount: number;
  /** First-attempt wrong answers. */
  wrongCount: number;
  /** Was the very first graded answer wrong? */
  firstAttemptWrong: boolean;
  /** Recognised correctly at least once — the review/Sentence Builder pool.
   *  NOT a mastery claim; see masteryOf. */
  isLearned: boolean;
  /** Answered wrong and not yet recovered (or kept by the user). */
  isDifficult: boolean;
  /** Distinct-day first-attempt successes since the word became difficult. */
  consecutiveCorrect: number;
  /** Unix ms: the word is due for review from this moment. */
  nextReviewAt: number;

  // ── Sprint 7 (schema v2) — scheduler state ──────────────────────────────
  /** Current scheduled interval in days; 0 = new or relearning. */
  intervalDays: number;
  /** Growth factor for the next graduated interval (SM-2 "ease"). */
  ease: number;
  /** Times a graduated word was forgotten. */
  lapses: number;
  /** Successes on a DUE review (independent, spaced retrievals). */
  spacedSuccesses: number;
  /** Unix ms of the last graded review that moved the schedule; 0 = unknown. */
  lastReviewedAt: number;
  /** Local calendar day (Date#toDateString) of the last first-attempt success, or of the
   *  last failure (which spends that day for difficult recovery); '' = unknown. */
  lastSuccessDay: string;
  /** TR→EN multiple-choice successes (picking the English word for a meaning). */
  recallCorrect: number;
  /** Verified Sentence Builder successes (correct use in a sentence). */
  usedCorrect: number;
}

export function emptyProgress(): WordProgress {
  return {
    seenCount: 0,
    correctCount: 0,
    wrongCount: 0,
    firstAttemptWrong: false,
    isLearned: false,
    isDifficult: false,
    consecutiveCorrect: 0,
    nextReviewAt: 0,
    intervalDays: 0,
    ease: DEFAULT_EASE,
    lapses: 0,
    spacedSuccesses: 0,
    lastReviewedAt: 0,
    lastSuccessDay: '',
    recallCorrect: 0,
    usedCorrect: 0,
  };
}

// ─── Calendar helpers (local time, DST-safe) ─────────────────────────────────

/**
 * Local calendar day of `now` (shifted by `offsetDays`), in the format the
 * app has always stored (Date#toDateString).  Calendar arithmetic, not
 * now ± 24 h: on a 23- or 25-hour DST day the subtraction lands on the wrong
 * date.
 */
export function dayString(now: number, offsetDays = 0): string {
  const d = new Date(now);
  if (offsetDays !== 0) {
    d.setHours(12, 0, 0, 0);
    d.setDate(d.getDate() + offsetDays);
  }
  return d.toDateString();
}

/**
 * Milliseconds from `now` to the next local midnight, i.e. until dayString(now)
 * changes.  Built from calendar fields, so a 23- or 25-hour DST day is exact;
 * exactly at midnight the next one is a full day away.
 */
export function msUntilNextDay(now: number): number {
  const d = new Date(now);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getTime() - now;
}

// ─── Queries ─────────────────────────────────────────────────────────────────

/** Never graded (seeded by a lesson but not answered yet, or absent). */
export function isNewWord(p: WordProgress | undefined): boolean {
  return !p || (p.correctCount === 0 && p.wrongCount === 0);
}

/** Graded at least once and its review time has come. */
export function isDue(p: WordProgress | undefined, now: number): boolean {
  return !!p && !isNewWord(p) && p.nextReviewAt <= now;
}

/**
 * How overdue a due word is relative to its interval (0 = exactly due).
 * Used to put the most at-risk words first.
 */
export function overdueRatio(p: WordProgress, now: number): number {
  const late = Math.max(0, now - p.nextReviewAt);
  return late / (Math.max(1, p.intervalDays) * MS_PER_DAY);
}

/** Interval (days) the next successful due review would get. */
export function nextIntervalDays(p: WordProgress, now: number): number {
  if (p.intervalDays <= 0) return 1;
  if (p.intervalDays < GRADUATING_INTERVAL_DAYS) return GRADUATING_INTERVAL_DAYS;
  // Elapsed time since the last review; unknown (migrated data) or a clock
  // that went backwards → assume the scheduled interval, never more.
  const elapsedDays = p.lastReviewedAt > 0 && now > p.lastReviewedAt
    ? (now - p.lastReviewedAt) / MS_PER_DAY
    : p.intervalDays;
  // Early (a review pulled forward by a failed sentence or a retry): the
  // recall only proves the time that actually passed, so grow from that and
  // never shrink — an early success must not earn a full interval of growth.
  if (elapsedDays < p.intervalDays) {
    return Math.min(MAX_INTERVAL_DAYS, Math.max(p.intervalDays, Math.round(elapsedDays * p.ease)));
  }
  const overdueDays = elapsedDays - p.intervalDays;
  const raw = Math.round((p.intervalDays + overdueDays / 2) * p.ease);
  return Math.min(MAX_INTERVAL_DAYS, Math.max(p.intervalDays + 1, raw));
}

/**
 * New → never graded.  Difficult → failed and not recovered.  Mastered →
 * long interval, several spaced successes, active evidence, and not left
 * unreviewed far past its due date.  Reviewing → graduated to long gaps.
 * Learning → everything else that has been graded.
 */
export function masteryOf(p: WordProgress | undefined, now: number): Mastery {
  if (!p || isNewWord(p)) return 'new';
  if (p.isDifficult) return 'difficult';
  const staleness = overdueRatio(p, now);
  if (
    p.intervalDays >= MASTERY_MIN_INTERVAL_DAYS &&
    p.spacedSuccesses >= MASTERY_MIN_SPACED_SUCCESSES &&
    p.recallCorrect + p.usedCorrect >= 1 &&
    staleness <= 1
  ) return 'mastered';
  if (p.intervalDays >= 7) return 'reviewing';
  return 'learning';
}

// ─── Transitions ─────────────────────────────────────────────────────────────

/**
 * A first-attempt success.  Counts and evidence always update; the schedule
 * moves only when the word was due (or brand new).
 */
export function applySuccess(p: WordProgress, now: number, evidence: Evidence): WordProgress {
  const fresh = isNewWord(p);
  const due = fresh || p.nextReviewAt <= now;
  const today = dayString(now);

  // Difficult recovery: one step per calendar day, so a single cramming
  // session cannot clear the flag.
  let isDifficult = p.isDifficult;
  let consecutiveCorrect = p.consecutiveCorrect;
  if (p.isDifficult) {
    const next = p.lastSuccessDay === today ? p.consecutiveCorrect : p.consecutiveCorrect + 1;
    isDifficult = next < DIFFICULT_CLEAR_STREAK;
    consecutiveCorrect = isDifficult ? next : 0;
  }

  const updated: WordProgress = {
    ...p,
    correctCount: p.correctCount + 1,
    seenCount: fresh ? p.seenCount + 1 : p.seenCount,
    isLearned: true,
    isDifficult,
    consecutiveCorrect,
    lastSuccessDay: today,
    recallCorrect: p.recallCorrect + (evidence === 'recall' ? 1 : 0),
    usedCorrect: p.usedCorrect + (evidence === 'use' ? 1 : 0),
  };
  if (!due) return updated;

  const interval = nextIntervalDays(p, now);
  return {
    ...updated,
    intervalDays: interval,
    nextReviewAt: now + interval * MS_PER_DAY,
    lastReviewedAt: now,
    // An immediate first-exposure success is not a spaced retrieval.
    spacedSuccesses: fresh ? p.spacedSuccesses : p.spacedSuccesses + 1,
  };
}

/** A wrong first attempt: relearn tomorrow; a graduated word lapses. */
export function applyFailure(p: WordProgress, now: number): WordProgress {
  const isFirstEver = isNewWord(p);
  const lapse = p.intervalDays >= GRADUATING_INTERVAL_DAYS;
  return {
    ...p,
    wrongCount: p.wrongCount + 1,
    firstAttemptWrong: isFirstEver ? true : p.firstAttemptWrong,
    isDifficult: true,
    consecutiveCorrect: 0,
    isLearned: isFirstEver ? false : p.isLearned,
    seenCount: isFirstEver ? p.seenCount + 1 : p.seenCount,
    intervalDays: 0,
    ease: lapse ? Math.max(MIN_EASE, p.ease - LAPSE_EASE_PENALTY) : p.ease,
    lapses: lapse ? p.lapses + 1 : p.lapses,
    lastReviewedAt: now,
    nextReviewAt: now + RELEARN_DELAY_DAYS * MS_PER_DAY,
    // The failure day is spent: a success later that day (the answer was
    // just shown) does not count toward recovery.
    lastSuccessDay: dayString(now),
  };
}

/**
 * A lighter "look at this again soon" signal (a FLAWED / REJECTED sentence,
 * a deterministic local fail).  Brings the review to at most 1 day away but
 * never postpones a review that is already sooner — a due word stays due.
 */
export function pullReviewForward(p: WordProgress, now: number): WordProgress {
  const soon = now + RELEARN_DELAY_DAYS * MS_PER_DAY;
  const nextReviewAt = p.nextReviewAt > 0 ? Math.min(p.nextReviewAt, soon) : soon;
  return nextReviewAt === p.nextReviewAt ? p : { ...p, nextReviewAt };
}

// ─── Persisted-data hygiene ──────────────────────────────────────────────────

const LEGACY_LADDER_DAYS = [1, 3, 7, 14, 30];

/** The interval the pre-Sprint 7 engine assigned after `correctCount` successes. */
export function legacyIntervalDays(correctCount: number): number {
  if (correctCount <= 0) return 0;
  return LEGACY_LADDER_DAYS[Math.min(correctCount, LEGACY_LADDER_DAYS.length) - 1];
}

const count = (v: unknown): number =>
  typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0;
const flag = (v: unknown): boolean => v === true;

/**
 * Turns one stored entry into a valid WordProgress, or null if it is not an
 * object at all.  Missing or invalid fields get safe defaults; nothing is
 * invented.
 *
 *   fromSchema < 2 → the entry predates the scheduler fields: intervalDays is
 *   the interval the old engine itself assigned (0 for a difficult word,
 *   which was in relearning); history the old engine never kept (lapses,
 *   spaced successes, last review time, active evidence) stays 0 / unknown.
 *
 * Idempotent: sanitizing an already valid v2 entry returns an equal entry.
 */
export function sanitizeWordProgress(raw: unknown, fromSchema: number): WordProgress | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const base = emptyProgress();
  const p: WordProgress = {
    seenCount: count(r.seenCount),
    correctCount: count(r.correctCount),
    wrongCount: count(r.wrongCount),
    firstAttemptWrong: flag(r.firstAttemptWrong),
    isLearned: flag(r.isLearned),
    isDifficult: flag(r.isDifficult),
    consecutiveCorrect: count(r.consecutiveCorrect),
    // Invalid review time → due now: the word resurfaces instead of vanishing.
    nextReviewAt: count(r.nextReviewAt),
    intervalDays: base.intervalDays,
    ease: base.ease,
    lapses: count(r.lapses),
    spacedSuccesses: count(r.spacedSuccesses),
    lastReviewedAt: count(r.lastReviewedAt),
    lastSuccessDay: typeof r.lastSuccessDay === 'string' ? r.lastSuccessDay : '',
    recallCorrect: count(r.recallCorrect),
    usedCorrect: count(r.usedCorrect),
  };
  if (fromSchema >= 2 && typeof r.intervalDays === 'number' && Number.isFinite(r.intervalDays)) {
    p.intervalDays = Math.min(MAX_INTERVAL_DAYS, Math.max(0, Math.round(r.intervalDays)));
  } else {
    p.intervalDays = p.isDifficult ? 0 : legacyIntervalDays(p.correctCount);
  }
  if (typeof r.ease === 'number' && Number.isFinite(r.ease)) {
    p.ease = Math.min(MAX_EASE, Math.max(MIN_EASE, r.ease));
  }
  return p;
}
