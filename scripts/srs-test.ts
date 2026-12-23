/**
 * WordSwipe — SRS / learning-engine regression suite.
 *
 * Run:  npm run test:srs                 (summary per section, failures in full)
 *       npm run test:srs -- --verbose    (every case)
 *
 * PRODUCTION CODE ONLY.  Until Sprint 7 this file re-implemented the reducer
 * cases and HomeScreen's selection by hand ("mirrors AppContext.tsx exactly"),
 * so it could not see production drift — it kept testing
 * GRANT_AI_ANALYSIS_BONUS after that action had been deleted.  Every case
 * below calls the real reducer (src/context/AppContext.tsx), the engine
 * (src/utils/srs.ts), the migration (src/utils/progressMigration.ts) and the
 * selection module (src/utils/reviewQueue.ts).  react-native, react-native-iap
 * and AsyncStorage are replaced by scripts/support/store-fakes.cjs.
 *
 * Time is controlled: Date is replaced by a subclass whose "now" the runner
 * sets before each case (default 2026-12-03 10:00, Europe/Istanbul); cases
 * that need another zone switch process.env.TZ and the runner restores it.
 *
 * ─── What happened to the pre-Sprint 7 cases ────────────────────────────────
 *   kept (same intent, now against production): A1–A5, B1–B6, C2–C5, D1–D5,
 *     E1, E2, E4, E5, G1–G3, G5, G6, H1–H11, H16–H19 (now Q7–Q9)
 *   changed, because the policy changed on purpose:
 *     A7/A8  "2nd correct → 3 days, 5th → 30 days (max)" counted answers at
 *            any time.  Now only a success on a DUE word moves the schedule
 *            (cramming one word five times in a day earned a 30-day gap), and
 *            graduated intervals grow by ease: 1, 3, 7, 16, 37, 85, cap 90.
 *     C1     still "≈ now + 1 day" for a word that is not due; a word that is
 *            already due now stays due instead of being postponed (C6).
 *     E3     "3 consecutive corrects clear difficult" → 3 successes on 3
 *            distinct days (E6: same-day repeats are short-term memory).
 *     H12–H15 "Tekrar Et offers every learned word, due or not, ordered due →
 *            difficult → correctCount" → due words only while any are due,
 *            most overdue (relative to interval) first, difficult words capped
 *            and interleaved; extra practice only when nothing is due (Q1–Q12).
 *            H12's "a wrong-never-correct word is not in Tekrar Et" is
 *            reversed: a due word must not be hidden from review (Q10).
 *   dropped: F1–F3, G4 — GRANT_AI_ANALYSIS_BONUS / extraAiAnalyses no longer
 *     exist in production; the cases only exercised their own copy.
 */

import type { AppState, Action } from '../src/context/AppContext';
import type { Word } from '../src/data/vocabulary';
import type { WordProgress } from '../src/utils/srs';
import * as fs from 'fs';
import * as path from 'path';

// ─── Controlled clock (installed before any production module loads) ─────────
const RealDate = Date;
let fakeNow: number | null = null;
class FakeDate extends RealDate {
  constructor(...args: unknown[]) {
    // @ts-ignore — forwards whatever the caller passed to the real Date
    super(...(args.length ? args : [fakeNow ?? RealDate.now()]));
  }
  static now(): number { return fakeNow ?? RealDate.now(); }
}
(globalThis as any).Date = FakeDate;
const DEFAULT_TZ = 'Europe/Istanbul';
process.env.TZ = DEFAULT_TZ;

const DAY = 86_400_000;
const HOUR = 3_600_000;
const T0 = RealDate.parse('2026-12-03T10:00:00+03:00'); // Thu 3 Dec 2026, Istanbul

function setNow(ms: number): void { fakeNow = ms; }
function advance(ms: number): void { fakeNow = (fakeNow ?? T0) + ms; }
function now(): number { return Date.now(); }

// ─── Production modules ──────────────────────────────────────────────────────
// required (not imported) so they load after the fake clock is installed.
const App = require('../src/context/AppContext') as typeof import('../src/context/AppContext');
require('../src/i18n/strings').setUiLang('tr');
const Srs = require('../src/utils/srs') as typeof import('../src/utils/srs');
const Mig = require('../src/utils/progressMigration') as typeof import('../src/utils/progressMigration');
const Queue = require('../src/utils/reviewQueue') as typeof import('../src/utils/reviewQueue');
const Reward = require('../src/utils/sentenceReward') as typeof import('../src/utils/sentenceReward');
const AsyncStorage = require('@react-native-async-storage/async-storage').default as {
  getItem(k: string): Promise<string | null>;
  setItem(k: string, v: string): Promise<void>;
  removeItem(k: string): Promise<void>;
};

const { reducer, initialState } = App;
const { emptyProgress, dayString, masteryOf, isDue } = Srs;

// ─── Helpers ─────────────────────────────────────────────────────────────────

function fresh(): AppState {
  const today = dayString(now());
  return { ...initialState, todayDate: today, adsDate: today, isPremium: false };
}

function run(s: AppState, ...actions: Action[]): AppState {
  return actions.reduce(reducer, s);
}

/** Cast for actions this suite sends that older reducers do not declare. */
const act = (a: Record<string, unknown>) => a as unknown as Action;

const learn = (wordId: number, evidence?: string) => act({ type: 'MARK_WORD_LEARNED', wordId, ...(evidence ? { evidence } : {}) });
const wrong = (wordId: number): Action => ({ type: 'ADD_DIFFICULT_WORD', wordId });
const review = (wordId: number): Action => ({ type: 'SCHEDULE_WORD_REVIEW', wordId });
const quizXp = (wordId: number, amount = 5) => act({ type: 'AWARD_QUIZ_XP', wordId, amount });

function withWp(s: AppState, id: number, p: Partial<WordProgress>): AppState {
  return { ...s, wordProgress: { ...s.wordProgress, [id]: { ...emptyProgress(), ...p } } };
}

function wp(s: AppState, id: number): WordProgress {
  const p = s.wordProgress[id];
  if (!p) throw new Error(`no progress for word ${id}`);
  return p;
}

function word(id: number, extra: Record<string, unknown> = {}): Word {
  return { id, word: `w${id}`, translation: `t${id}`, example: '', level: 'easy', ...extra } as Word;
}
const words = (...ids: number[]) => ids.map(id => word(id));
const range = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => a + i);

function fixture(name: string): any {
  return JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', name), 'utf8'));
}

function assert(cond: unknown, msg: string): void {
  if (!cond) throw new Error(msg);
}
function eq<T>(actual: T, expected: T, label: string): void {
  if (actual !== expected) throw new Error(`${label}: expected ${String(expected)}, got ${String(actual)}`);
}
function sorted(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(sorted);
  if (v && typeof v === 'object') {
    return Object.fromEntries(Object.keys(v as object).sort().map(k => [k, sorted((v as any)[k])]));
  }
  return v;
}
function sameJSON(a: unknown, b: unknown, label: string): void {
  const ja = JSON.stringify(sorted(a)), jb = JSON.stringify(sorted(b));
  if (ja !== jb) throw new Error(`${label}:\n      got      ${String(ja).slice(0, 400)}\n      expected ${String(jb).slice(0, 400)}`);
}

// ─── Runner ──────────────────────────────────────────────────────────────────

interface Case { name: string; fn: () => void | Promise<void> }
const cases: Case[] = [];
function test(name: string, fn: () => void | Promise<void>): void { cases.push({ name, fn }); }

// ═══ A. First-attempt success (MARK_WORD_LEARNED) ════════════════════════════

test('A1: success → isLearned, correctCount 1, seenCount 1', () => {
  const s = run(fresh(), learn(1));
  eq(wp(s, 1).isLearned, true, 'isLearned');
  eq(wp(s, 1).correctCount, 1, 'correctCount');
  eq(wp(s, 1).seenCount, 1, 'seenCount');
});

test('A2: two successes → correctCount 2 (counts always update)', () => {
  eq(wp(run(fresh(), learn(1), learn(1)), 1).correctCount, 2, 'correctCount');
});

test('A3: success on a non-difficult word leaves consecutiveCorrect at 0', () => {
  eq(wp(run(fresh(), learn(1)), 1).consecutiveCorrect, 0, 'consecutiveCorrect');
});

test('A4: success → nextReviewAt is in the future', () => {
  assert(wp(run(fresh(), learn(1)), 1).nextReviewAt > now(), 'nextReviewAt must be in the future');
});

test('A5 [criterion 2]: first success → interval 1 day, due exactly now + 1 day', () => {
  const p = wp(run(fresh(), learn(1)), 1);
  eq(p.intervalDays, 1, 'intervalDays');
  eq(p.nextReviewAt, now() + DAY, 'nextReviewAt');
});

test('A6: second success when due → 3 days', () => {
  let s = run(fresh(), learn(1));
  setNow(wp(s, 1).nextReviewAt);
  s = run(s, learn(1));
  eq(wp(s, 1).intervalDays, 3, 'intervalDays');
  eq(wp(s, 1).nextReviewAt, now() + 3 * DAY, 'nextReviewAt');
});

test('A7: on-time successes climb 1, 3, 7, 16, 37, 85, 90 (cap)', () => {
  let s = fresh();
  const seen: number[] = [];
  for (let i = 0; i < 8; i++) {
    if (i > 0) setNow(wp(s, 1).nextReviewAt);
    s = run(s, learn(1));
    seen.push(wp(s, 1).intervalDays);
  }
  eq(seen.join(','), '1,3,7,16,37,85,90,90', 'interval ladder');
});

test('A8: a word counts toward dailyProgress once per day', () => {
  const s = run(fresh(), learn(1), learn(1), learn(2));
  eq(s.dailyProgress, 2, 'dailyProgress');
  eq(s.dailyLearnedIds.join(','), '1,2', 'dailyLearnedIds');
});

test('A9 [criterion 1]: a word seeded by a lesson starts new — not due, not in review, in the lesson pool', () => {
  const s = run(fresh(), { type: 'SET_SESSION_WORDS', words: words(1) });
  const p = wp(s, 1);
  eq(masteryOf(p, now()), 'new', 'mastery');
  eq(p.intervalDays, 0, 'intervalDays');
  eq(p.ease, Srs.DEFAULT_EASE, 'ease');
  eq(isDue(p, now()), false, 'isDue');
  eq(Queue.buildReviewQueue(words(1), s.wordProgress, { now: now(), cap: 5 }).words.length, 0, 'review queue');
  eq(Queue.selectNewLessonWords(words(1), { level: 'easy', wordProgress: s.wordProgress, lastLessonWordIds: [], lessonSize: 5 }).length, 1, 'lesson pool');
});

// ═══ I. Interval integrity — early answers do not inflate the schedule ════════

test('I1: success on a word that is not due yet → schedule unchanged, counts updated', () => {
  let s = run(fresh(), learn(1));
  const before = wp(s, 1);
  advance(2 * HOUR);
  s = run(s, learn(1));
  eq(wp(s, 1).nextReviewAt, before.nextReviewAt, 'nextReviewAt');
  eq(wp(s, 1).intervalDays, 1, 'intervalDays');
  eq(wp(s, 1).correctCount, 2, 'correctCount');
});

test('I2: five successes in one day (cramming) → still a 1-day interval, not 30', () => {
  let s = fresh();
  for (let i = 0; i < 5; i++) { s = run(s, learn(1)); advance(10 * 60_000); }
  eq(wp(s, 1).intervalDays, 1, 'intervalDays');
  eq(wp(s, 1).nextReviewAt, T0 + DAY, 'nextReviewAt');
});

test('I3: success after an overdue gap credits half the extra time', () => {
  // 7-day interval, reviewed 14 days late: round((7 + 14/2) × 2.3) = 32
  let s = withWp(fresh(), 1, { correctCount: 3, isLearned: true, intervalDays: 7, lastReviewedAt: T0 - 21 * DAY, nextReviewAt: T0 - 14 * DAY });
  s = run(s, learn(1));
  eq(wp(s, 1).intervalDays, 32, 'intervalDays');
});

test('I4: remembering after a very long break is not punished — interval capped at 90', () => {
  let s = withWp(fresh(), 1, { correctCount: 2, isLearned: true, intervalDays: 3, lastReviewedAt: T0 - 203 * DAY, nextReviewAt: T0 - 200 * DAY });
  s = run(s, learn(1));
  eq(wp(s, 1).intervalDays, Srs.MAX_INTERVAL_DAYS, 'intervalDays');
});

test('I5: spacedSuccesses counts due reviews only — not the first exposure, not early answers', () => {
  let s = run(fresh(), learn(1));
  eq(wp(s, 1).spacedSuccesses, 0, 'after first exposure');
  s = run(s, learn(1));
  eq(wp(s, 1).spacedSuccesses, 0, 'after an early answer');
  setNow(wp(s, 1).nextReviewAt);
  s = run(s, learn(1));
  eq(wp(s, 1).spacedSuccesses, 1, 'after a due review');
});

test('I6: a clock that went backwards (last review "in the future") does not inflate the interval', () => {
  let s = withWp(fresh(), 1, { correctCount: 3, isLearned: true, intervalDays: 7, lastReviewedAt: T0 + 5 * DAY, nextReviewAt: T0 - 1 });
  s = run(s, learn(1));
  eq(wp(s, 1).intervalDays, 16, 'intervalDays (on-time growth, round(7 × 2.3))');
});

test('I7: before / at / after the due moment', () => {
  const base = withWp(fresh(), 1, { correctCount: 1, isLearned: true, intervalDays: 1, lastReviewedAt: T0 - DAY, nextReviewAt: T0 });
  setNow(T0 - 1);
  eq(isDue(wp(base, 1), now()), false, '1 ms before: due');
  eq(wp(run(base, learn(1)), 1).intervalDays, 1, '1 ms before: interval');
  setNow(T0);
  eq(isDue(wp(base, 1), now()), true, 'at: due');
  eq(wp(run(base, learn(1)), 1).intervalDays, 3, 'at: interval');
  setNow(T0 + 5 * HOUR);
  eq(wp(run(base, learn(1)), 1).intervalDays, 3, 'after: interval');
});

// ═══ B. First-attempt wrong (ADD_DIFFICULT_WORD) ═════════════════════════════

test('B1: wrong → isDifficult', () => {
  eq(wp(run(fresh(), wrong(1)), 1).isDifficult, true, 'isDifficult');
});

test('B2: wrong → wrongCount 1', () => {
  eq(wp(run(fresh(), wrong(1)), 1).wrongCount, 1, 'wrongCount');
});

test('B3: wrong → consecutiveCorrect resets to 0', () => {
  const s = withWp(fresh(), 1, { correctCount: 2, wrongCount: 1, isDifficult: true, isLearned: true, consecutiveCorrect: 2, intervalDays: 1, nextReviewAt: T0 });
  eq(wp(run(s, wrong(1)), 1).consecutiveCorrect, 0, 'consecutiveCorrect');
});

test('B4: wrong → due again exactly now + 1 day', () => {
  eq(wp(run(fresh(), wrong(1)), 1).nextReviewAt, now() + DAY, 'nextReviewAt');
});

test('B5: wrong on a never-answered word → isLearned stays false', () => {
  eq(wp(run(fresh(), wrong(1)), 1).isLearned, false, 'isLearned');
});

test('B6: wrong on a learned word → isLearned preserved', () => {
  eq(wp(run(fresh(), learn(1), wrong(1)), 1).isLearned, true, 'isLearned');
});

test('B7 [criterion 3]: a wrong answer replans — a word due in 10 days is due tomorrow', () => {
  let s = withWp(fresh(), 1, { correctCount: 4, isLearned: true, intervalDays: 16, lastReviewedAt: T0 - 6 * DAY, nextReviewAt: T0 + 10 * DAY });
  s = run(s, wrong(1));
  eq(wp(s, 1).intervalDays, 0, 'intervalDays');
  eq(wp(s, 1).nextReviewAt, T0 + DAY, 'nextReviewAt');
});

// ═══ L. Lapses and relearning ═════════════════════════════════════════════════

test('L1: forgetting a graduated word is a lapse — ease drops, lapse counted', () => {
  let s = withWp(fresh(), 1, { correctCount: 4, isLearned: true, intervalDays: 16, lastReviewedAt: T0 - 16 * DAY, nextReviewAt: T0 });
  s = run(s, wrong(1));
  eq(wp(s, 1).lapses, 1, 'lapses');
  eq(Math.round(wp(s, 1).ease * 100) / 100, 2.1, 'ease');
});

test('L2: a wrong answer while still learning (interval < 3) is not a lapse', () => {
  let s = run(fresh(), learn(1));
  setNow(wp(s, 1).nextReviewAt);
  s = run(s, wrong(1));
  eq(wp(s, 1).lapses, 0, 'lapses');
  eq(wp(s, 1).ease, Srs.DEFAULT_EASE, 'ease');
});

test('L3 [criterion 4]: a word forgotten after a long time re-enters relearning: 1 → 3 → ×ease', () => {
  let s = withWp(fresh(), 1, { correctCount: 5, isLearned: true, intervalDays: 37, spacedSuccesses: 4, recallCorrect: 1, lastReviewedAt: T0 - 157 * DAY, nextReviewAt: T0 - 120 * DAY });
  s = run(s, wrong(1));
  eq(masteryOf(wp(s, 1), now()), 'difficult', 'mastery after forgetting');
  const steps: number[] = [];
  for (let i = 0; i < 3; i++) {
    setNow(wp(s, 1).nextReviewAt);
    s = run(s, learn(1));
    steps.push(wp(s, 1).intervalDays);
  }
  eq(steps.join(','), '1,3,6', 'relearning steps (ease 2.1 after the lapse)');
});

test('L4: ease never drops below the floor', () => {
  let s = withWp(fresh(), 1, { correctCount: 4, isLearned: true, intervalDays: 16, ease: 1.35, nextReviewAt: T0 });
  s = run(s, wrong(1));
  eq(wp(s, 1).ease, Srs.MIN_EASE, 'ease');
});

// ═══ C. Light review signal (SCHEDULE_WORD_REVIEW — Sentence Builder FLAWED/REJECTED) ═

test('C1: a word not due for 10 days comes back within 1 day', () => {
  let s = withWp(fresh(), 1, { correctCount: 3, isLearned: true, intervalDays: 16, nextReviewAt: T0 + 10 * DAY });
  s = run(s, review(1));
  eq(wp(s, 1).nextReviewAt, T0 + DAY, 'nextReviewAt');
});

test('C2: does not change correctCount', () => {
  eq(wp(run(fresh(), learn(1), review(1)), 1).correctCount, 1, 'correctCount');
});

test('C3: does not change wrongCount', () => {
  eq(wp(run(fresh(), learn(1), review(1)), 1).wrongCount, 0, 'wrongCount');
});

test('C4: does not change isDifficult', () => {
  eq(wp(run(fresh(), learn(1), review(1)), 1).isDifficult, false, 'isDifficult');
});

test('C5: does not change isLearned', () => {
  eq(wp(run(fresh(), learn(1), review(1)), 1).isLearned, true, 'isLearned');
});

test('C6: a word that is already due stays due — the signal never postpones a review', () => {
  let s = withWp(fresh(), 1, { correctCount: 3, isLearned: true, intervalDays: 7, nextReviewAt: T0 - 2 * DAY });
  s = run(s, review(1));
  eq(wp(s, 1).nextReviewAt, T0 - 2 * DAY, 'nextReviewAt');
  eq(isDue(wp(s, 1), now()), true, 'isDue');
});

test('C7: leaves interval and ease alone (lighter than a wrong answer)', () => {
  let s = withWp(fresh(), 1, { correctCount: 3, isLearned: true, intervalDays: 16, ease: 2.5, nextReviewAt: T0 + 10 * DAY });
  s = run(s, review(1));
  eq(wp(s, 1).intervalDays, 16, 'intervalDays');
  eq(wp(s, 1).ease, 2.5, 'ease');
});

test('C8: a review the signal pulled forward does not earn a full interval of growth', () => {
  // 37-day interval reviewed at T0; a failed sentence on day 5 pulls the review to day 6.
  let s = withWp(fresh(), 1, { correctCount: 5, isLearned: true, intervalDays: 37, ease: 2.3, spacedSuccesses: 2, lastReviewedAt: T0, nextReviewAt: T0 + 37 * DAY });
  setNow(T0 + 5 * DAY); s = run(s, review(1));
  setNow(T0 + 6 * DAY); s = run(s, learn(1));
  eq(wp(s, 1).intervalDays, 37, 'intervalDays (not round(37 × 2.3) = 85)');
  eq(wp(s, 1).nextReviewAt, T0 + 6 * DAY + 37 * DAY, 'nextReviewAt');
});

test('C9: an early review grows from the time that actually passed', () => {
  const p = { ...emptyProgress(), correctCount: 5, isLearned: true, intervalDays: 37, ease: 2.3, lastReviewedAt: T0, nextReviewAt: T0 + DAY };
  eq(Srs.nextIntervalDays(p, T0 + 20 * DAY), 46, '20 days elapsed → round(20 × 2.3)');
  eq(Srs.nextIntervalDays({ ...p, nextReviewAt: T0 + 37 * DAY }, T0 + 37 * DAY), 85, 'on time → round(37 × 2.3), unchanged');
});

// ═══ D. Wrong, then right on the retry (same quiz) ════════════════════════════
// QuizScreen: first attempt wrong → ADD_DIFFICULT_WORD; retry right → SCHEDULE_WORD_REVIEW.

const wrongThenRetry = () => run(fresh(), wrong(1), review(1));

test('D1: word remains difficult', () => {
  eq(wp(wrongThenRetry(), 1).isDifficult, true, 'isDifficult');
});

test('D2: wrongCount stays 1', () => {
  eq(wp(wrongThenRetry(), 1).wrongCount, 1, 'wrongCount');
});

test('D3: correctCount stays 0 — a retry is not an independent recall', () => {
  eq(wp(wrongThenRetry(), 1).correctCount, 0, 'correctCount');
});

test('D4: due again in 1 day (not immediately)', () => {
  eq(wp(wrongThenRetry(), 1).nextReviewAt, now() + DAY, 'nextReviewAt');
});

test('D5: not due right now', () => {
  eq(isDue(wp(wrongThenRetry(), 1), now()), false, 'isDue');
});

// ═══ E. Recovering a difficult word ══════════════════════════════════════════

/** Fail at T0, then succeed once per day on days 1..n (each time due). */
function recover(days: number): AppState {
  let s = run(fresh(), wrong(1));
  for (let d = 1; d <= days; d++) {
    setNow(Math.max(wp(s, 1).nextReviewAt, T0 + d * DAY));
    s = run(s, learn(1));
  }
  return s;
}

test('E1: one success → still difficult', () => {
  eq(wp(recover(1), 1).isDifficult, true, 'isDifficult');
});

test('E2: successes on two days → still difficult', () => {
  eq(wp(recover(2), 1).isDifficult, true, 'isDifficult');
});

test('E3: successes on three distinct days → difficult cleared', () => {
  eq(wp(recover(3), 1).isDifficult, false, 'isDifficult');
});

test('E4: after clearing, consecutiveCorrect resets to 0', () => {
  eq(wp(recover(3), 1).consecutiveCorrect, 0, 'consecutiveCorrect');
});

test('E5: a wrong answer during recovery resets the count', () => {
  let s = recover(2);
  s = run(s, wrong(1));
  eq(wp(s, 1).consecutiveCorrect, 0, 'consecutiveCorrect');
  eq(wp(s, 1).isDifficult, true, 'isDifficult');
});

test('E6: three successes on the same day do not clear difficult', () => {
  let s = run(fresh(), wrong(1));
  setNow(T0 + DAY + HOUR);
  s = run(s, learn(1), learn(1), learn(1));
  eq(wp(s, 1).isDifficult, true, 'isDifficult');
  eq(wp(s, 1).consecutiveCorrect, 1, 'consecutiveCorrect');
});

test('E7: REMOVE_DIFFICULT_WORD (user choice) clears the flag and keeps history', () => {
  const s = run(fresh(), learn(1), wrong(1), { type: 'REMOVE_DIFFICULT_WORD', wordId: 1 });
  eq(wp(s, 1).isDifficult, false, 'isDifficult');
  eq(wp(s, 1).wrongCount, 1, 'wrongCount');
});

test('E8: a success on the day of the failure does not count toward recovery', () => {
  let s = run(fresh(), wrong(1));
  setNow(T0 + HOUR); s = run(s, learn(1));   // e.g. Results → "Yanlış kelimeleri tekrar et"
  eq(wp(s, 1).consecutiveCorrect, 0, 'consecutiveCorrect on the failure day');
  setNow(T0 + DAY + HOUR); s = run(s, learn(1));
  eq(wp(s, 1).consecutiveCorrect, 1, 'consecutiveCorrect the next day');
});

// ═══ R. Mastery is derived, needs evidence, and can be lost ═══════════════════

const graduated = (p: Partial<WordProgress>): WordProgress => ({
  ...emptyProgress(), correctCount: 5, isLearned: true, intervalDays: 37, spacedSuccesses: 4,
  lastReviewedAt: T0 - DAY, nextReviewAt: T0 + 36 * DAY, ...p,
});

test('R1: one correct answer is not mastery', () => {
  eq(masteryOf(wp(run(fresh(), learn(1)), 1), now()), 'learning', 'mastery');
});

test('R2: long interval + spaced successes but recognition only → reviewing, not mastered', () => {
  eq(masteryOf(graduated({}), now()), 'reviewing', 'mastery');
});

test('R3: + one active recall → mastered', () => {
  eq(masteryOf(graduated({ recallCorrect: 1 }), now()), 'mastered', 'mastery');
});

test('R4: mastery is revocable — one forgotten review takes it away', () => {
  let s = withWp(fresh(), 1, graduated({ recallCorrect: 1, nextReviewAt: T0 }));
  eq(masteryOf(wp(s, 1), now()), 'mastered', 'before');
  s = run(s, wrong(1));
  eq(masteryOf(wp(s, 1), now()), 'difficult', 'after');
});

test('R5: left unreviewed for more than twice its interval → no longer shown as mastered', () => {
  const p = graduated({ recallCorrect: 1, nextReviewAt: T0 - 40 * DAY });
  eq(masteryOf(p, now()), 'reviewing', 'mastery');
});

test('R6: evidence kinds are recorded separately; recognition is the default', () => {
  const s = run(fresh(), learn(1), learn(2, 'recall'), learn(3, 'use'));
  eq(wp(s, 1).recallCorrect + wp(s, 1).usedCorrect, 0, 'recognition adds no active evidence');
  eq(wp(s, 2).recallCorrect, 1, 'recall');
  eq(wp(s, 3).usedCorrect, 1, 'use');
});

// ═══ G. Day rollover ═════════════════════════════════════════════════════════

function studiedToday(): AppState {
  return {
    ...run(fresh(), learn(1), learn(2), quizXp(1)),
    dailyBannersShown: 2,
    dailyInterstitialsShown: 2,
    dailyFreeLessonsStarted: 2,
    dailyLessonBonusClaimed: true,
    dailyBonusSessionStarted: true,
    lastReviewWordIds: [1],
  };
}

test('G1: CHECK_NEW_DAY on a new day resets dailyProgress', () => {
  const s = studiedToday(); advance(DAY);
  eq(run(s, { type: 'CHECK_NEW_DAY' }).dailyProgress, 0, 'dailyProgress');
});

test('G2: CHECK_NEW_DAY resets dailyLearnedIds', () => {
  const s = studiedToday(); advance(DAY);
  eq(run(s, { type: 'CHECK_NEW_DAY' }).dailyLearnedIds.length, 0, 'dailyLearnedIds');
});

test('G3: CHECK_NEW_DAY resets both daily ad counts', () => {
  const s = studiedToday(); advance(DAY);
  const n = run(s, { type: 'CHECK_NEW_DAY' });
  eq(n.dailyBannersShown, 0, 'dailyBannersShown');
  eq(n.dailyInterstitialsShown, 0, 'dailyInterstitialsShown');
});

test('G5: CHECK_NEW_DAY resets the session flags', () => {
  const s = studiedToday(); advance(DAY);
  const n = run(s, { type: 'CHECK_NEW_DAY' });
  eq(n.dailyFreeLessonsStarted, 0, 'dailyFreeLessonsStarted');
  eq(n.dailyLessonBonusClaimed, false, 'dailyLessonBonusClaimed');
  eq(n.dailyBonusSessionStarted, false, 'dailyBonusSessionStarted');
});

test('G6: CHECK_NEW_DAY on the same day returns the same state', () => {
  const s = studiedToday(); advance(HOUR);
  assert(run(s, { type: 'CHECK_NEW_DAY' }) === s, 'state object must be unchanged');
});

test('G7: answering after midnight without CHECK_NEW_DAY resets the session flags too', () => {
  const s = studiedToday();
  setNow(RealDate.parse('2026-12-04T00:05:00+03:00'));
  const n = run(s, learn(3));
  eq(n.dailyProgress, 1, 'dailyProgress');
  eq(n.dailyFreeLessonsStarted, 0, 'dailyFreeLessonsStarted (a Free user must not be locked out of the new day)');
  eq(n.dailyLessonBonusClaimed, false, 'dailyLessonBonusClaimed');
});

test('G8: a new day clears the last-review rotation and the quiz-XP ledger', () => {
  const s = studiedToday(); advance(DAY);
  const n = run(s, { type: 'CHECK_NEW_DAY' });
  eq(n.lastReviewWordIds.length, 0, 'lastReviewWordIds');
  eq(((n as any).quizXpWordIds ?? ['missing']).length, 0, 'quizXpWordIds');
});

test('G9: a session started after midnight on a stale state keeps its flags through the first answer', () => {
  const s = run(fresh(), learn(1));                       // 3 Dec, no session yet
  setNow(RealDate.parse('2026-12-04T00:05:00+03:00'));   // app stayed open: no CHECK_NEW_DAY
  // Each setter alone, so each one's own day roll is what is tested.
  const then = (type: string) => run(s, act({ type }), learn(3));
  eq(then('MARK_BASE_SESSION_STARTED').todayDate, dayString(now()), 'todayDate');
  eq(then('MARK_BASE_SESSION_STARTED').dailyFreeLessonsStarted, 1, 'dailyFreeLessonsStarted (no second free base session)');
  eq(then('CLAIM_LESSON_BONUS').dailyLessonBonusClaimed, true, 'dailyLessonBonusClaimed');
  eq(then('MARK_BONUS_SESSION_STARTED').dailyBonusSessionStarted, true, 'dailyBonusSessionStarted');
  eq(run(s, act({ type: 'RECORD_AD_SHOWN', format: 'interstitial' }), learn(3)).dailyInterstitialsShown, 1, 'dailyInterstitialsShown');
});

// ═══ K. Time zones, DST, clock changes ════════════════════════════════════════

function inTZ(tz: string): void { process.env.TZ = tz; }

test('K1: streak survives the spring-forward night (New York, 8 → 9 Mar 2026)', () => {
  inTZ('America/New_York');
  setNow(RealDate.parse('2026-03-08T12:00:00-04:00'));
  const s = { ...fresh(), streak: 5, lastStudyDate: dayString(now()) };
  setNow(RealDate.parse('2026-03-09T00:30:00-04:00'));
  const n = run(s, { type: 'UPDATE_STREAK' });
  eq(n.streak, 6, 'streak');
  eq(n.lastStudyDate, 'Mon Mar 09 2026', 'lastStudyDate');
});

test('K2: streak survives the fall-back day (New York, 31 Oct → 1 Nov 2026, 25-hour day)', () => {
  inTZ('America/New_York');
  const s = { ...fresh(), streak: 5, lastStudyDate: 'Sat Oct 31 2026' };
  setNow(RealDate.parse('2026-11-01T23:30:00-05:00'));
  eq(run(s, { type: 'UPDATE_STREAK' }).streak, 6, 'streak');
});

test('K3: reopening the app after the spring-forward night keeps the streak', () => {
  inTZ('America/New_York');
  setNow(RealDate.parse('2026-03-09T00:30:00-04:00'));
  const n = run(fresh(), { type: 'LOAD_STATE', state: { streak: 5, lastStudyDate: 'Sun Mar 08 2026' } as any });
  eq(n.streak, 5, 'streak');
});

test('K4: midnight — study at 23:59, next answer at 00:01 is a new day and extends the streak', () => {
  setNow(RealDate.parse('2026-12-03T23:59:00+03:00'));
  let s = run({ ...fresh(), streak: 2, lastStudyDate: 'Wed Dec 02 2026' }, learn(1), { type: 'UPDATE_STREAK' });
  eq(s.streak, 3, 'streak on day 1');
  setNow(RealDate.parse('2026-12-04T00:01:00+03:00'));
  s = run(s, { type: 'CHECK_NEW_DAY' });
  eq(s.dailyProgress, 0, 'dailyProgress after midnight');
  s = run(s, learn(2), { type: 'UPDATE_STREAK' });
  eq(s.streak, 4, 'streak on day 2');
  eq(s.dailyProgress, 1, 'dailyProgress on day 2');
});

test('K5: several sessions on one day count the streak once', () => {
  const s = run({ ...fresh(), streak: 2, lastStudyDate: 'Wed Dec 02 2026' }, { type: 'UPDATE_STREAK' });
  advance(3 * HOUR);
  const n = run(s, { type: 'UPDATE_STREAK' });
  eq(n.streak, 3, 'streak');
  assert(n === s, 'second UPDATE_STREAK on the same day must be a no-op');
});

test('K6: flying west (Istanbul → New York) does not start a second "today"', () => {
  setNow(RealDate.parse('2026-12-03T00:30:00+03:00'));
  let s = run({ ...fresh(), streak: 3, lastStudyDate: 'Wed Dec 02 2026' }, learn(1), { type: 'UPDATE_STREAK' });
  eq(s.todayDate, 'Thu Dec 03 2026', 'todayDate in Istanbul');
  inTZ('America/New_York');
  advance(HOUR); // 17:30 on Wed 2 Dec in New York
  s = run(s, { type: 'CHECK_NEW_DAY' }, learn(2), { type: 'UPDATE_STREAK' });
  eq(s.dailyProgress, 2, 'dailyProgress carried, not reset');
  eq(s.todayDate, 'Thu Dec 03 2026', 'todayDate never moves backwards');
  eq(s.streak, 4, 'streak');
  setNow(RealDate.parse('2026-12-03T00:10:00-05:00')); // New York midnight
  s = run(s, { type: 'CHECK_NEW_DAY' });
  eq(s.dailyProgress, 2, 'no second reset at the local midnight');
  setNow(RealDate.parse('2026-12-04T00:10:00-05:00'));
  s = run(s, { type: 'CHECK_NEW_DAY' });
  eq(s.dailyProgress, 0, 'the next real day resets');
});

test('K7: flying east (Istanbul → Tokyo) reaches the next day early — one normal reset', () => {
  setNow(RealDate.parse('2026-12-03T20:00:00+03:00'));
  let s = run({ ...fresh(), streak: 3, lastStudyDate: 'Wed Dec 02 2026' }, learn(1), { type: 'UPDATE_STREAK' });
  inTZ('Asia/Tokyo');
  advance(HOUR); // 03:00 on Fri 4 Dec in Tokyo
  s = run(s, { type: 'CHECK_NEW_DAY' }, { type: 'UPDATE_STREAK' });
  eq(s.dailyProgress, 0, 'dailyProgress');
  eq(s.streak, 5, 'streak');
});

test('K8: clock set back several days → counters reset (no lock-out), todayDate follows the clock', () => {
  let s = run(fresh(), learn(1));
  s = { ...s, dailyFreeLessonsStarted: 1 };
  setNow(T0 - 3 * DAY);
  s = run(s, { type: 'CHECK_NEW_DAY' });
  eq(s.dailyFreeLessonsStarted, 0, 'dailyFreeLessonsStarted');
  eq(s.todayDate, dayString(now()), 'todayDate');
});

test('K9: due status is absolute time — changing the zone does not make reviews due', () => {
  const s = run(fresh(), learn(1));
  for (const tz of ['Pacific/Kiritimati', 'Pacific/Pago_Pago', 'Asia/Kolkata']) {
    inTZ(tz);
    eq(isDue(wp(s, 1), now()), false, `isDue in ${tz}`);
    eq(Queue.buildReviewQueue(words(1), s.wordProgress, { now: now(), cap: 5 }).mode, 'practice', `queue mode in ${tz}`);
  }
});

test('K10 [criterion 19]: a zone change produces no extra quiz XP for the same word', () => {
  setNow(RealDate.parse('2026-12-03T00:30:00+03:00'));
  let s = run(fresh(), quizXp(1));
  inTZ('America/New_York');
  advance(HOUR);
  s = run(s, { type: 'CHECK_NEW_DAY' }, quizXp(1));
  setNow(RealDate.parse('2026-12-03T00:10:00-05:00'));
  s = run(s, { type: 'CHECK_NEW_DAY' }, quizXp(1));
  eq(s.xp, 5, 'xp');
});

test('K11: a long absence (400 days) — streak ends, nothing is lost, every review is waiting', () => {
  let s = fresh();
  for (const id of range(1, 30)) s = run(s, learn(id));
  const saved = JSON.parse(JSON.stringify(App.persistableState({ ...s, streak: 9, lastStudyDate: dayString(now()) })));
  advance(400 * DAY);
  const n = run(fresh(), { type: 'LOAD_STATE', state: saved });
  eq(n.streak, 0, 'streak');
  eq(Object.keys(n.wordProgress).length, 30, 'words kept');
  const q = Queue.buildReviewQueue(words(...range(1, 30)), n.wordProgress, { now: now(), cap: 10 });
  eq(q.dueCount, 30, 'dueCount');
  eq(q.words.length, 10, 'session capped');
});

test('K12 [C7]: flying west after midnight does not reset the daily ad count (same day rule as rollDay)', () => {
  setNow(T0 + 14 * HOUR); // 00:00 Istanbul, 4 Dec
  const banner = act({ type: 'RECORD_AD_SHOWN', format: 'banner' });
  let s = run(fresh(), banner, banner);
  eq(s.dailyBannersShown, 2, 'two banners today');
  process.env.TZ = 'America/New_York'; // 16:00, 3 Dec there — the stored day is one ahead
  eq(run(s, banner).dailyBannersShown, 3, 'the next banner counts on, not from 0');
  s = reloadState(s);
  eq(s.dailyBannersShown, 2, 'a cold start keeps the count');
  advance(10 * HOUR); // 02:00, 4 Dec in New York: the stored day (4 Dec) is simply today now
  eq(s.todayDate, dayString(now()), 'the stored day did not move back');
  eq(run(s, banner).dailyBannersShown, 3, 'still the same ad day as the other daily counters');
});

// ═══ AF. Ad frequency: each format its own daily cap (Sprint A final, 2026-12-11) ══
// Banner and interstitial no longer share one count: a Results banner must not
// use up the day's interstitial (device QA 2026-12-10).  A rewarded ad counts
// against neither; every full-screen ad (interstitial, rewarded) starts the gap
// that keeps two of them from coming back to back.

const adShown = (format: string) => act({ type: 'RECORD_AD_SHOWN', format });

test('AF1: a banner counts only against the banner cap and starts no full-screen gap', () => {
  const s = run(fresh(), adShown('banner'));
  eq(s.dailyBannersShown, 1, 'dailyBannersShown');
  eq(s.dailyInterstitialsShown, 0, 'dailyInterstitialsShown');
  eq(s.lastFullScreenAdAt, null, 'lastFullScreenAdAt');
});

test('AF2: an interstitial counts only against the interstitial cap and starts the gap', () => {
  const s = run(fresh(), adShown('banner'), adShown('banner'), adShown('interstitial'));
  eq(s.dailyBannersShown, 2, 'dailyBannersShown');
  eq(s.dailyInterstitialsShown, 1, 'dailyInterstitialsShown (two banners took none of it)');
  eq(s.lastFullScreenAdAt, now(), 'lastFullScreenAdAt');
});

test('AF3: a rewarded ad uses neither daily cap but starts the gap', () => {
  const s = run(fresh(), adShown('rewarded'));
  eq(s.dailyBannersShown, 0, 'dailyBannersShown');
  eq(s.dailyInterstitialsShown, 0, 'dailyInterstitialsShown');
  eq(s.lastFullScreenAdAt, now(), 'lastFullScreenAdAt');
});

test('AF4: a new day resets both counts — on CHECK_NEW_DAY and on the next ad of a stale state; the gap stays', () => {
  const s = run(fresh(), adShown('banner'), adShown('interstitial'));
  const at = s.lastFullScreenAdAt;
  advance(DAY);
  const n = run(s, { type: 'CHECK_NEW_DAY' });
  eq(n.dailyBannersShown, 0, 'dailyBannersShown');
  eq(n.dailyInterstitialsShown, 0, 'dailyInterstitialsShown');
  eq(n.lastFullScreenAdAt, at, 'lastFullScreenAdAt (a time, not a daily count)');
  const m = run(s, adShown('interstitial'));
  eq(m.dailyInterstitialsShown, 1, 'the first interstitial of the new day counts from 0');
  eq(m.dailyBannersShown, 0, 'yesterday\'s banners are gone too');
});

test('AF5: a cold start keeps both counts and the gap', () => {
  const s = reloadState(run(fresh(), adShown('banner'), adShown('interstitial'), adShown('interstitial')));
  eq(s.dailyBannersShown, 1, 'dailyBannersShown');
  eq(s.dailyInterstitialsShown, 2, 'dailyInterstitialsShown');
  eq(s.lastFullScreenAdAt, now(), 'lastFullScreenAdAt');
});

test('AF6: a reset keeps today\'s counts and the gap; undo takes the larger count and the later gap', () => {
  const used = run(fresh(), adShown('banner'), adShown('interstitial'));
  const snap = JSON.parse(JSON.stringify(App.persistableState(run(fresh(), adShown('banner'), adShown('banner')))));
  const reset = run(used, { type: 'RESET_PROGRESS' });
  eq(reset.dailyBannersShown, 1, 'dailyBannersShown kept');
  eq(reset.dailyInterstitialsShown, 1, 'dailyInterstitialsShown kept');
  eq(reset.lastFullScreenAdAt, used.lastFullScreenAdAt, 'lastFullScreenAdAt kept');
  const undone = run(reset, act({ type: 'RESTORE_PROGRESS', state: snap }));
  eq(undone.dailyBannersShown, 2, 'the larger banner count');
  eq(undone.dailyInterstitialsShown, 1, 'the larger interstitial count');
  eq(undone.lastFullScreenAdAt, used.lastFullScreenAdAt, 'the later gap');
});

test('AF7: an older save with one shared count fills both caps with it (each format starts the day at least as used)', () => {
  const old = { ...JSON.parse(JSON.stringify(App.persistableState(fresh()))), dailyAdsShown: 2 };
  delete old.dailyBannersShown; delete old.dailyInterstitialsShown; delete old.lastFullScreenAdAt;
  const s = run(fresh(), { type: 'LOAD_STATE', state: old });
  eq(s.dailyBannersShown, 2, 'dailyBannersShown');
  eq(s.dailyInterstitialsShown, 2, 'dailyInterstitialsShown');
  eq(s.lastFullScreenAdAt, null, 'no gap known');
  eq((s as any).dailyAdsShown, undefined, 'the shared count is gone');
});

test('AF8: a malformed gap time or count is dropped by the migration', () => {
  const bad = { ...JSON.parse(JSON.stringify(App.persistableState(fresh()))), lastFullScreenAdAt: 'soon', dailyInterstitialsShown: -1 };
  const s = run(fresh(), { type: 'LOAD_STATE', state: bad });
  eq(s.lastFullScreenAdAt, null, 'lastFullScreenAdAt');
  eq(s.dailyInterstitialsShown, 0, 'dailyInterstitialsShown');
});

// ═══ X. Quiz XP ledger (reducer side of Quiz Policy A) ════════════════════════

test('X1 [criterion 11]: AWARD_QUIZ_XP pays the amount and records the word', () => {
  const s = run(fresh(), quizXp(1));
  eq(s.xp, 5, 'xp');
  assert(((s as any).quizXpWordIds ?? []).includes(1), 'ledger must contain word 1');
});

test('X2 [criterion 10]: the same word again the same day pays nothing (re-answer, double tap, Results retry)', () => {
  eq(run(fresh(), quizXp(1), quizXp(1), quizXp(1)).xp, 5, 'xp');
});

test('X3: a different word the same day pays; the same word the next day pays again', () => {
  let s = run(fresh(), quizXp(1), quizXp(2));
  eq(s.xp, 10, 'xp same day');
  advance(DAY);
  s = run(s, quizXp(1));
  eq(s.xp, 15, 'xp next day');
});

test('X4: reopening the app the same day keeps the ledger — no duplicate XP', () => {
  const s = run(fresh(), quizXp(1));
  const saved = JSON.parse(JSON.stringify(App.persistableState(s)));
  advance(HOUR);
  const n = run(run(fresh(), { type: 'LOAD_STATE', state: saved }), quizXp(1));
  eq(n.xp, 5, 'xp');
});

test('X5: reopening on a later day starts a fresh ledger', () => {
  const saved = JSON.parse(JSON.stringify(App.persistableState(run(fresh(), quizXp(1)))));
  advance(DAY);
  const n = run(run(fresh(), { type: 'LOAD_STATE', state: saved }), quizXp(1));
  eq(n.xp, 10, 'xp');
});

test('X6 [criterion 13]: XP and SRS are independent — XP never touches progress, progress never touches XP', () => {
  const a = run(fresh(), quizXp(1));
  eq(Object.keys(a.wordProgress).length, 0, 'AWARD_QUIZ_XP must not create progress');
  const b = run(fresh(), learn(1), wrong(2), review(1));
  eq(b.xp, 0, 'SRS actions must not pay XP');
  const c = run(fresh(), learn(1), quizXp(1));
  sameJSON(c.wordProgress, run(fresh(), learn(1)).wordProgress, 'progress with and without the XP award');
});

test('X7 [A1]: a separate redo session the same day pays a word missed earlier, once; a known word never twice', () => {
  // Lesson: word 1 first-attempt correct (+5), word 2 first-attempt wrong (no
  // award), its in-session re-ask is practice (QuizScreen sends nothing).
  let s = run(fresh(), quizXp(1), learn(1), wrong(2));
  eq(s.xp, 5, 'xp after the lesson');
  // Redo session ("Yanlış Kelimeleri Tekrar Et" / "Tekrar Et") later that day.
  s = run(s, quizXp(1), quizXp(2));
  eq(s.xp, 10, 'word 1 pays nothing again, word 2 pays its first +5');
  // A third session the same day pays neither.
  s = run(s, quizXp(1), quizXp(2));
  eq(s.xp, 10, 'xp after a third session');
});

// ═══ M. Migration and data integrity ═════════════════════════════════════════

test('M1 [criterion 17]: a pre-Sprint 7 save keeps every value', () => {
  const raw = fixture('progress-v1.json');
  const { loaded, report } = Mig.migratePersistedState(raw, T0);
  eq(report.fromSchema, 1, 'fromSchema');
  eq(report.droppedEntries, 0, 'droppedEntries');
  eq(report.invalidFields.length, 0, 'invalidFields');
  for (const key of Object.keys(raw)) {
    if (key === '_comment' || key === 'wordProgress') continue;
    sameJSON(loaded[key], raw[key], `field ${key}`);
  }
  for (const [id, entry] of Object.entries<any>(raw.wordProgress)) {
    const p = (loaded.wordProgress as any)[id];
    for (const k of Object.keys(entry)) eq(p[k], entry[k], `word ${id} ${k}`);
  }
  eq(loaded.schemaVersion, Mig.SCHEMA_VERSION, 'schemaVersion');
});

test('M2: migrated words get the interval the old engine gave them, and no invented history', () => {
  const wpm = Mig.migratePersistedState(fixture('progress-v1.json'), T0).loaded.wordProgress as Record<number, WordProgress>;
  eq([1, 2, 3, 4, 9001].map(id => wpm[id].intervalDays).join(','), '30,0,0,0,1', 'intervals');
  for (const id of [1, 2, 3, 4, 9001]) {
    eq(wpm[id].lapses, 0, `word ${id} lapses`);
    eq(wpm[id].spacedSuccesses, 0, `word ${id} spacedSuccesses`);
    eq(wpm[id].lastReviewedAt, 0, `word ${id} lastReviewedAt`);
    eq(wpm[id].recallCorrect + wpm[id].usedCorrect, 0, `word ${id} active evidence`);
    eq(wpm[id].ease, Srs.DEFAULT_EASE, `word ${id} ease`);
  }
});

test('M3: migration is idempotent', () => {
  for (const f of ['progress-v1.json', 'progress-legacy-arrays.json', 'progress-corrupt.json']) {
    const once = Mig.migratePersistedState(fixture(f), T0).loaded;
    const twice = Mig.migratePersistedState(JSON.parse(JSON.stringify(once)), T0).loaded;
    sameJSON(twice, once, f);
  }
});

test('M4 [criterion 22]: a damaged save loads without crashing and keeps every usable part', () => {
  const s = run(fresh(), { type: 'LOAD_STATE', state: fixture('progress-corrupt.json') });
  eq(s.level, null, 'level (invalid "expert" → default)');
  eq(s.xp, 0, 'xp ("lots" → default)');
  eq(s.streak, 0, 'streak (-3 → default)');
  eq(s.lessonSize, initialState.lessonSize, 'lessonSize (0 → default)');
  eq(s.profileName, 'Ada', 'profileName kept');
  eq(s.practiceSeenIds.join(','), '1,4', 'practiceSeenIds: integers kept');
  eq(s.customWords.map(w => w.id).join(','), '9100', 'customWords: the valid one kept');
  eq(Object.keys(s.wordProgress).sort().join(','), '1,4,5', 'wordProgress entries kept');
  eq(wp(s, 1).correctCount, 3, 'word 1 intact');
  eq(wp(s, 4).wrongCount, 1, 'word 4 usable fields kept');
  eq(wp(s, 5).nextReviewAt, 0, 'word 5: an infinite review time becomes "due now", not "never"');
  eq(s.learnedWordIds.length, 2, 'derived learnedWordIds');
});

test('M5: migration never fabricates mastery', () => {
  const wpm = Mig.migratePersistedState(fixture('progress-v1.json'), T0).loaded.wordProgress as Record<number, WordProgress>;
  for (const id of Object.keys(wpm)) {
    assert(masteryOf(wpm[Number(id)], T0) !== 'mastered', `word ${id} must not be mastered after migration`);
  }
});

test('M6: the oldest format (id arrays) is still converted', () => {
  const s = run(fresh(), { type: 'LOAD_STATE', state: fixture('progress-legacy-arrays.json') });
  eq(s.level, 'easy', 'level');
  eq(s.xp, 40, 'xp');
  eq(s.learnedWordIds.slice().sort().join(','), '10,11,12', 'learned');
  eq(s.difficultWords.slice().sort().join(','), '12,13', 'difficult');
  eq(wp(s, 10).intervalDays, 1, 'learned word interval');
  eq(wp(s, 13).nextReviewAt, now(), 'difficult word due now');
});

test('M7: LOAD_STATE of a pre-Sprint 7 save on the same day restores daily state and schema', () => {
  setNow(RealDate.parse('2026-12-02T20:00:00+03:00'));
  const s = run(fresh(), { type: 'LOAD_STATE', state: fixture('progress-v1.json') });
  eq((s as any).schemaVersion, Mig.SCHEMA_VERSION, 'schemaVersion');
  eq(s.dailyProgress, 3, 'dailyProgress');
  eq(s.streak, 4, 'streak');
  eq(s.lastReviewWordIds.join(','), '1', 'lastReviewWordIds restored on the same day');
  eq(s.isPremium, false, 'isPremium');
  eq(s.customWords[0].word, 'serendipity', 'custom word');
});

test('M8: readSavedState backs up a save before it is migrated — once, never overwritten', async () => {
  await AsyncStorage.removeItem(App.BACKUP_KEY);
  const raw = JSON.stringify(fixture('progress-v1.json'));
  await AsyncStorage.setItem(App.STORAGE_KEY, raw);
  const saved = await App.readSavedState(T0);
  eq((saved as any).xp, 345, 'returned state');
  eq(await AsyncStorage.getItem(App.BACKUP_KEY), raw, 'backup = the raw pre-migration save');
  await AsyncStorage.setItem(App.STORAGE_KEY, JSON.stringify({ xp: 1 }));
  await App.readSavedState(T0);
  eq(await AsyncStorage.getItem(App.BACKUP_KEY), raw, 'an existing backup is never overwritten');
  await AsyncStorage.removeItem(App.BACKUP_KEY);
  await AsyncStorage.removeItem(App.STORAGE_KEY);
});

test('M9: a save that is not valid JSON is backed up before the app starts fresh', async () => {
  await AsyncStorage.removeItem(App.BACKUP_KEY);
  await AsyncStorage.setItem(App.STORAGE_KEY, '{"xp": 12, "wordProgress": {');
  eq(await App.readSavedState(T0), null, 'nothing usable');
  eq(await AsyncStorage.getItem(App.BACKUP_KEY), '{"xp": 12, "wordProgress": {', 'raw text kept');
  await AsyncStorage.removeItem(App.BACKUP_KEY);
  await AsyncStorage.removeItem(App.STORAGE_KEY);
});

test('M10: a current, valid save and an empty store write no backup', async () => {
  await AsyncStorage.removeItem(App.BACKUP_KEY);
  await AsyncStorage.removeItem(App.STORAGE_KEY);
  eq(await App.readSavedState(T0), null, 'empty store');
  const current = JSON.stringify(App.persistableState(run(fresh(), learn(1))));
  await AsyncStorage.setItem(App.STORAGE_KEY, current);
  await App.readSavedState(T0);
  eq(await AsyncStorage.getItem(App.BACKUP_KEY), null, 'backup');
  await AsyncStorage.removeItem(App.STORAGE_KEY);
});

test('M11: a corrupt save is kept even when an upgrade backup already exists', async () => {
  const corruptKey = `${App.CORRUPT_KEY_PREFIX}${T0}`;
  await AsyncStorage.setItem(App.BACKUP_KEY, '{"upgrade":"copy"}');
  await AsyncStorage.setItem(App.STORAGE_KEY, '{"xp": 40, "wordProgress": {');
  eq(await App.readSavedState(T0), null, 'nothing usable');
  eq(await AsyncStorage.getItem(App.BACKUP_KEY), '{"upgrade":"copy"}', 'the upgrade backup is untouched');
  eq(await AsyncStorage.getItem(corruptKey), '{"xp": 40, "wordProgress": {', 'the corrupt save is kept under its own key');
  await AsyncStorage.removeItem(corruptKey);
  await AsyncStorage.removeItem(App.BACKUP_KEY);
  await AsyncStorage.removeItem(App.STORAGE_KEY);
});

// ═══ N. Reopening the app ════════════════════════════════════════════════════

function busyState(): AppState {
  let s = run(fresh(), learn(1), learn(2, 'recall'), wrong(3), quizXp(1), { type: 'UPDATE_STREAK' },
    { type: 'SET_LAST_REVIEW_WORDS', wordIds: [1, 2] },
    { type: 'ADD_CUSTOM_WORD', word: word(9001, { level: 'medium' }) });
  setNow(wp(s, 1).nextReviewAt); // the next day: a due review, studied again
  s = run(s, learn(1), { type: 'UPDATE_STREAK' });
  return s;
}

test('N1 [criterion 18]: learning state survives closing and reopening the same day', () => {
  const s = busyState();
  const saved = JSON.parse(JSON.stringify(App.persistableState(s)));
  advance(HOUR);
  const n = run(fresh(), { type: 'LOAD_STATE', state: saved });
  sameJSON(n.wordProgress, s.wordProgress, 'wordProgress');
  for (const k of ['xp', 'streak', 'lastStudyDate', 'dailyProgress', 'todayDate'] as const) eq(n[k], s[k], k);
  sameJSON(n.lastReviewWordIds, s.lastReviewWordIds, 'lastReviewWordIds');
  sameJSON((n as any).quizXpWordIds, (s as any).quizXpWordIds, 'quizXpWordIds');
  sameJSON(n.customWords, s.customWords, 'customWords');
  sameJSON(n.learnedWordIds, s.learnedWordIds, 'learnedWordIds');
});

test('N2: reopening the next day resets daily counters only', () => {
  const s = busyState();
  const saved = JSON.parse(JSON.stringify(App.persistableState(s)));
  advance(DAY);
  const n = run(fresh(), { type: 'LOAD_STATE', state: saved });
  sameJSON(n.wordProgress, s.wordProgress, 'wordProgress');
  eq(n.dailyProgress, 0, 'dailyProgress');
  eq(n.streak, s.streak, 'streak (studied yesterday)');
  eq(n.lastReviewWordIds.length, 0, 'lastReviewWordIds');
});

test('N3: transient and derived fields are not persisted', () => {
  const p = App.persistableState({ ...busyState(), sessionWords: words(1), sessionResults: { correct: 1, incorrect: 0, wrongWordIds: [] } }) as Record<string, unknown>;
  for (const k of ['sessionWords', 'sessionResults', 'learnedWordIds', 'difficultWords']) {
    assert(!(k in p), `${k} must not be persisted`);
  }
  eq(p.schemaVersion, Mig.SCHEMA_VERSION, 'schemaVersion persisted');
});

// ═══ H. Lesson and Zorlandıklarım selection (src/utils/reviewQueue.ts) ════════

const pool = (n: number) => range(1, n).map(id => word(id));
const lesson = (vocab: Word[], wpm: Record<number, WordProgress>, extra: Record<string, unknown> = {}) =>
  Queue.selectNewLessonWords(vocab, { level: 'easy', wordProgress: wpm, lastLessonWordIds: [], lessonSize: 20, ...extra } as any).map(w => w.id);

test('H1: lesson pool = never-answered words only', () => {
  const wpm = { 2: { ...emptyProgress(), correctCount: 1 }, 4: emptyProgress() };
  eq(lesson(pool(5), wpm).join(','), '1,3,4,5', 'pool');
});

test('H2: a word answered correctly once is not in the lesson pool', () => {
  eq(lesson(pool(2), { 1: { ...emptyProgress(), correctCount: 1 } }).join(','), '2', 'pool');
});

test('H3: a word answered wrong is not in the lesson pool', () => {
  eq(lesson(pool(2), { 1: { ...emptyProgress(), wrongCount: 1, isDifficult: true } }).join(','), '2', 'pool');
});

test('H4: a word in recovery is not in the lesson pool', () => {
  eq(lesson(pool(2), { 1: { ...emptyProgress(), wrongCount: 1, correctCount: 1, isDifficult: true } }).join(','), '2', 'pool');
});

test('H5: the previous lesson is excluded', () => {
  eq(lesson(pool(4), {}, { lastLessonWordIds: [1, 2] }).join(','), '3,4', 'pool');
});

test('H6: at most lessonSize words', () => {
  eq(lesson(pool(30), {}, { lessonSize: 5 }).length, 5, 'size');
});

test('H7: fewer than lessonSize when the pool is smaller — no padding', () => {
  eq(lesson(pool(3), {}, { lessonSize: 10 }).length, 3, 'size');
});

test('H8: empty when every word at the level has been answered', () => {
  const wpm = Object.fromEntries(range(1, 3).map(id => [id, { ...emptyProgress(), correctCount: 1 }]));
  eq(lesson(pool(3), wpm).length, 0, 'size');
});

test('H9: Zorlandıklarım includes words in recovery (difficult with correctCount > 0)', () => {
  const wpm = { 1: { ...emptyProgress(), correctCount: 2, wrongCount: 1, isDifficult: true, nextReviewAt: T0 + DAY } };
  eq(Queue.selectDifficultWords(pool(2), wpm, T0).map(w => w.id).join(','), '1', 'difficult');
});

test('H10: Zorlandıklarım includes wrong-never-correct words', () => {
  const wpm = { 2: { ...emptyProgress(), wrongCount: 1, isDifficult: true, nextReviewAt: T0 + DAY } };
  eq(Queue.selectDifficultWords(pool(2), wpm, T0).map(w => w.id).join(','), '2', 'difficult');
});

test('H11: Zorlandıklarım excludes unseen words', () => {
  eq(Queue.selectDifficultWords(pool(3), { 1: emptyProgress() }, T0).length, 0, 'difficult');
});

test('H20: hard level puts C1 before C2, id order within each', () => {
  const vocab = [
    word(1, { level: 'hard', cefrLevel: 'C2' }), word(2, { level: 'hard', cefrLevel: 'C1' }),
    word(3, { level: 'hard', cefrLevel: 'C2' }), word(4, { level: 'hard', cefrLevel: 'C1' }),
  ];
  eq(lesson(vocab, {}, { level: 'hard' }).join(','), '2,4,1,3', 'order');
});

test('H21: Zorlandıklarım lists due difficult words first, most overdue first', () => {
  const wpm = {
    1: { ...emptyProgress(), wrongCount: 1, isDifficult: true, intervalDays: 0, nextReviewAt: T0 + DAY },
    2: { ...emptyProgress(), wrongCount: 1, isDifficult: true, intervalDays: 0, nextReviewAt: T0 - HOUR },
    3: { ...emptyProgress(), wrongCount: 1, isDifficult: true, intervalDays: 0, nextReviewAt: T0 - 3 * DAY },
  };
  eq(Queue.selectDifficultWords(pool(3), wpm, T0).map(w => w.id).join(','), '3,2,1', 'order');
});

test('H22 [criterion 21]: an empty pool or no level is safe', () => {
  eq(Queue.selectNewLessonWords([], { level: 'easy', wordProgress: {}, lastLessonWordIds: [], lessonSize: 5 }).length, 0, 'empty vocab');
  eq(Queue.selectNewLessonWords(pool(3), { level: null, wordProgress: {}, lastLessonWordIds: [], lessonSize: 5 }).length, 0, 'no level');
  eq(Queue.selectDifficultWords([], {}, T0).length, 0, 'difficult, empty');
  const q = Queue.buildReviewQueue([], {}, { now: T0, cap: 5 });
  eq(q.mode, 'none', 'review mode');
  eq(q.words.length + q.dueCount + q.poolSize, 0, 'review counts');
});

// ═══ Q. Tekrar Et queue ══════════════════════════════════════════════════════

const due = (id: number, p: Partial<WordProgress> = {}): [number, WordProgress] =>
  [id, { ...emptyProgress(), correctCount: 1, isLearned: true, intervalDays: 1, lastReviewedAt: T0 - DAY - HOUR, nextReviewAt: T0 - HOUR, ...p }];
const later = (id: number, p: Partial<WordProgress> = {}): [number, WordProgress] =>
  [id, { ...emptyProgress(), correctCount: 1, isLearned: true, intervalDays: 3, lastReviewedAt: T0 - DAY, nextReviewAt: T0 + 2 * DAY, ...p }];
const queue = (vocab: Word[], entries: [number, WordProgress][], cap = 5, last: number[] = []) =>
  Queue.buildReviewQueue(vocab, Object.fromEntries(entries), { now: T0, cap, lastReviewWordIds: last });

test('Q1 [criterion 5]: while anything is due, future reviews are not pulled into today', () => {
  const q = queue(pool(3), [due(1), later(2), later(3)]);
  eq(q.mode, 'due', 'mode');
  eq(q.words.map(w => w.id).join(','), '1', 'words');
});

test('Q2: most overdue relative to its interval comes first', () => {
  const q = queue(pool(3), [
    due(1, { intervalDays: 30, nextReviewAt: T0 - 5 * DAY }),  // 5/30 late
    due(2, { intervalDays: 1, nextReviewAt: T0 - 2 * DAY }),   // 2/1 late
    due(3, { intervalDays: 7, nextReviewAt: T0 - 7 * DAY }),   // 7/7 late
  ]);
  eq(q.words.map(w => w.id).join(','), '2,3,1', 'order');
});

test('Q3 [criterion 6]: capping a session never loses reviews — the rest stay due and come next', () => {
  let s = fresh();
  for (const [id, p] of range(1, 12).map(id => due(id, { nextReviewAt: T0 - id * HOUR }))) s = withWp(s, id, p);
  const vocab = pool(12);
  const served: number[] = [];
  for (let round = 0; round < 3; round++) {
    const q = Queue.buildReviewQueue(vocab, s.wordProgress, { now: now(), cap: 5 });
    eq(q.dueCount, 12 - served.length, `round ${round} dueCount`);
    for (const w of q.words) { served.push(w.id); s = run(s, learn(w.id)); }
  }
  eq(served.length, 12, 'all served');
  eq(new Set(served).size, 12, 'none twice');
  eq(Queue.buildReviewQueue(vocab, s.wordProgress, { now: now(), cap: 5 }).dueCount, 0, 'nothing left due');
});

test('Q4 [criterion 7]: no duplicates, even when the vocabulary lists an id twice', () => {
  const vocab = [word(1), word(2), word(1, { word: 'custom shadow' }), word(3)];
  const q = queue(vocab, [due(1), due(2), due(3)]);
  eq(q.words.map(w => w.id).join(','), '1,2,3', 'words');
  eq(q.words[0].word, 'w1', 'first occurrence wins');
});

test('Q5: a capped session is at most 60% difficult words, never two in a row when avoidable', () => {
  const entries = [
    ...range(1, 10).map(id => due(id, { isDifficult: true, wrongCount: 1, intervalDays: 0, nextReviewAt: T0 - 3 * DAY })),
    ...range(11, 20).map(id => due(id)),
  ];
  const q = queue(pool(20), entries, 5);
  const isHard = (id: number) => id <= 10;
  const hard = q.words.filter(w => isHard(w.id)).length;
  eq(q.words.length, 5, 'size');
  assert(hard <= Math.ceil(5 * Queue.MAX_DIFFICULT_SHARE), `difficult share too high: ${hard}/5`);
  for (let i = 1; i < q.words.length; i++) {
    assert(!(isHard(q.words[i].id) && isHard(q.words[i - 1].id)), `two difficult words in a row at ${i}: ${q.words.map(w => w.id)}`);
  }
});

test('Q6: when only difficult words are due, the session still fills up', () => {
  const entries = range(1, 6).map(id => due(id, { isDifficult: true, wrongCount: 1, intervalDays: 0 }));
  eq(queue(pool(6), entries, 5).words.length, 5, 'size');
});

test('Q7 (H16): nothing due → extra practice, skipping the last review session', () => {
  const q = queue(pool(6), range(1, 6).map(id => later(id)), 3, [1, 2, 3]);
  eq(q.mode, 'practice', 'mode');
  eq(q.words.map(w => w.id).join(','), '4,5,6', 'words');
});

test('Q8 (H17/H18): practice does not backfill with the last session; empty when all were just reviewed', () => {
  eq(queue(pool(4), range(1, 4).map(id => later(id)), 3, [1, 2, 3]).words.map(w => w.id).join(','), '4', 'one fresh word');
  const q = queue(pool(3), range(1, 3).map(id => later(id)), 3, [1, 2, 3]);
  eq(q.mode, 'none', 'mode');
  eq(q.poolSize, 3, 'poolSize (the pool exists, it was just reviewed)');
});

test('Q9 (H19): no last session → practice is simply the words closest to due', () => {
  const q = queue(pool(5), range(1, 5).map(id => later(id, { nextReviewAt: T0 + (6 - id) * DAY })), 3);
  eq(q.words.map(w => w.id).join(','), '5,4,3', 'words');
});

test('Q10: a due word that was only ever answered wrong is offered in review (not hidden)', () => {
  const q = queue(pool(2), [due(1, { correctCount: 0, wrongCount: 1, isLearned: false, isDifficult: true, intervalDays: 0 }), due(2)]);
  eq(q.words.map(w => w.id).sort().join(','), '1,2', 'words');
});

test('Q11: practice answers do not move the schedule', () => {
  let s = fresh();
  for (const [id, p] of range(1, 3).map(id => later(id))) s = withWp(s, id, p);
  const q = Queue.buildReviewQueue(pool(3), s.wordProgress, { now: now(), cap: 5 });
  eq(q.mode, 'practice', 'mode');
  const before = JSON.stringify(q.words.map(w => [wp(s, w.id).nextReviewAt, wp(s, w.id).intervalDays]));
  for (const w of q.words) s = run(s, learn(w.id));
  eq(JSON.stringify(q.words.map(w => [wp(s, w.id).nextReviewAt, wp(s, w.id).intervalDays])), before, 'schedule');
});

test('Q12: seeded-but-unanswered words never enter review', () => {
  const q = queue(pool(2), [[1, emptyProgress()], due(2)]);
  eq(q.words.map(w => w.id).join(','), '2', 'words');
  eq(q.poolSize, 1, 'poolSize');
});

// Daily plan, review line (HomeScreen Tekrar Et subtitle).

test('Q13: due reviews are named as due, with their count', () => {
  eq(Queue.reviewSubtitle(queue(pool(3), [due(1), due(2), later(3)])), '2 kelimenin tekrar zamanı geldi', 'subtitle');
});

test('Q14: a capped session does not hide the rest — the total due is shown', () => {
  const q = queue(pool(12), range(1, 12).map(id => due(id)));
  eq(Queue.reviewSubtitle(q), '12 kelimenin tekrar zamanı geldi (bu oturumda 5)', 'subtitle');
});

test('Q15 [criterion 20]: once today\'s reviews are done, the plan says so (practice is extra)', () => {
  let s = withWp(withWp(fresh(), 1, due(1)[1]), 2, due(2)[1]);
  s = run(s, learn(1), learn(2));
  const q = Queue.buildReviewQueue(pool(2), s.wordProgress, { now: now(), cap: 5 });
  eq(q.mode, 'practice', 'mode');
  eq(q.dueCount, 0, 'dueCount');
  eq(Queue.reviewSubtitle(q), 'Tekrar zamanı gelen yok · ekstra pratik', 'subtitle');
});

test('Q16 [criterion 21]: an empty word pool is safe everywhere', () => {
  const q = Queue.buildReviewQueue([], {}, { now: now(), cap: 5 });
  eq(q.mode, 'none', 'mode');
  eq(q.words.length, 0, 'words');
  eq(Queue.reviewSubtitle(q), 'Önce birkaç kelime öğren', 'subtitle');
  eq(Queue.selectNewLessonWords([], { level: 'easy', wordProgress: {}, lastLessonWordIds: [], lessonSize: 5 }).length, 0, 'lesson');
  eq(Queue.selectDifficultWords([], {}, now()).length, 0, 'difficult');
  eq(Queue.buildReviewQueue(pool(3), {}, { now: now(), cap: 5 }).mode, 'none', 'words never answered');
});

test('Q17 [3C.1]: a custom word and the built-in word with the same English text are two words — queue, difficult list and lesson pool keep both', () => {
  // Phase 3C.1: a normal lesson teaches the built-in word, My Words the custom one; each
  // has progress of its own, so the selectors work by id and never merge the pair by text.
  const builtIn = word(1, { word: 'apple' });
  const custom  = word(900001, { word: ' Apple ', source: 'custom' });
  const wpm = Object.fromEntries([due(1, { isDifficult: true }), due(900001, { isDifficult: true })]);
  eq(Queue.buildReviewQueue([builtIn, custom], wpm, { now: T0, cap: 5 }).words.map(w => w.id).sort((a, b) => a - b).join(','), '1,900001', 'Tekrar Et reviews both');
  eq(Queue.selectDifficultWords([builtIn, custom], wpm, T0).map(w => w.id).sort((a, b) => a - b).join(','), '1,900001', 'Zorlandıklarım keeps both');
  eq(lesson([builtIn, custom], {}).join(','), '1,900001', 'the selector itself keeps both (the pool decides what a lesson may hold)');
});

// ═══ S. Sentence Builder → SRS (criteria 14, 15) ═════════════════════════════
// SentenceBuilderScreen dispatches exactly sentenceSrsAction(decideSentenceReward(…)).

type Detailed = Parameters<typeof Reward.decideSentenceReward>[1];

function afterSentence(s: AppState, id: number, local: 'perfect' | 'partial' | 'fail', detailed: Detailed): AppState {
  const a = Reward.sentenceSrsAction(Reward.decideSentenceReward({ status: local }, detailed), id);
  return a ? run(s, a as unknown as Action) : s;
}

test('S1: AI outage / quota / network (no evaluation) → SRS untouched, not a failure', () => {
  const before = withWp(fresh(), 1, graduated({}));
  for (const local of ['perfect', 'partial'] as const) {
    sameJSON(wp(afterSentence(before, 1, local, null), 1), wp(before, 1), `progress unchanged (local ${local})`);
  }
});

test('S2: an unverified model answer (backend or client fallback) is not mastery evidence', () => {
  const s = afterSentence(withWp(fresh(), 1, graduated({})), 1, 'perfect', { verdict: 'PERFECT', verified: false });
  eq(wp(s, 1).usedCorrect, 0, 'usedCorrect');
  eq(masteryOf(wp(s, 1), now()), 'reviewing', 'mastery');
});

test('S3: a verified PERFECT / ACCEPTABLE sentence is recorded as use — active evidence', () => {
  for (const verdict of ['PERFECT', 'ACCEPTABLE'] as const) {
    const s = afterSentence(withWp(fresh(), 1, graduated({})), 1, 'perfect', { verdict, verified: true });
    eq(wp(s, 1).usedCorrect, 1, `${verdict} usedCorrect`);
    eq(wp(s, 1).recallCorrect, 0, `${verdict} recallCorrect`);
    eq(masteryOf(wp(s, 1), now()), 'mastered', `${verdict} mastery`);
  }
});

test('S4: a verified sentence on the quiz day adds evidence, not a second schedule step', () => {
  let s = run(fresh(), learn(1));
  const scheduled = wp(s, 1);
  s = afterSentence(s, 1, 'perfect', { verdict: 'PERFECT', verified: true });
  eq(wp(s, 1).intervalDays, scheduled.intervalDays, 'intervalDays');
  eq(wp(s, 1).nextReviewAt, scheduled.nextReviewAt, 'nextReviewAt');
  eq(wp(s, 1).usedCorrect, 1, 'usedCorrect');
});

test('S5: FLAWED / REJECTED / local fail → review pulled forward, never a recorded failure', () => {
  const cases: Array<['perfect' | 'fail', Detailed]> = [
    ['perfect', { verdict: 'FLAWED', verified: true }],
    ['perfect', { verdict: 'REJECTED', verified: true }],
    ['fail', null],
  ];
  for (const [local, detailed] of cases) {
    const s = afterSentence(withWp(fresh(), 1, graduated({})), 1, local, detailed);
    const label = detailed?.verdict ?? 'local fail';
    eq(wp(s, 1).wrongCount, 0, `${label} wrongCount`);
    eq(wp(s, 1).isDifficult, false, `${label} isDifficult`);
    eq(wp(s, 1).lapses, 0, `${label} lapses`);
    eq(wp(s, 1).nextReviewAt <= now() + DAY, true, `${label} due within a day`);
  }
});

// ═══ U. The day changes while the app is open (Sprint 8) ═════════════════════
// A foreground app gets no AppState change at midnight, so AppProvider arms a
// timer for the next local midnight (msUntilNextDay) and dispatches
// CHECK_NEW_DAY.  The day roll itself is rollDay, unchanged; CHECK_NEW_DAY
// also ends a streak that is over, exactly like a cold start (LOAD_STATE).

test('U1: the midnight timer is set for the next local midnight', () => {
  setNow(RealDate.parse('2026-12-03T23:59:30+03:00'));
  eq(Srs.msUntilNextDay(now()), 30_000, 'ms until midnight');
  setNow(RealDate.parse('2026-12-03T00:00:00+03:00'));
  eq(Srs.msUntilNextDay(now()), DAY, 'exactly at midnight → the next one');
});

test('U2: on the 23-hour spring-forward day (New York) the timer still lands on midnight', () => {
  inTZ('America/New_York');
  setNow(RealDate.parse('2026-03-08T00:30:00-05:00'));
  eq(Srs.msUntilNextDay(now()), 22.5 * HOUR, 'ms until midnight');
});

test('U3: on the 25-hour fall-back day (New York) the timer still lands on midnight', () => {
  inTZ('America/New_York');
  setNow(RealDate.parse('2026-11-01T00:30:00-04:00'));
  eq(Srs.msUntilNextDay(now()), 24.5 * HOUR, 'ms until midnight');
});

test('U4: when the timer fires, CHECK_NEW_DAY rolls the day — a new state, so Home re-renders', () => {
  const s = { ...studiedToday(), dailyProgress: 5 };
  setNow(now() + Srs.msUntilNextDay(now()));
  const n = run(s, { type: 'CHECK_NEW_DAY' });
  assert(n !== s, 'state must change so the screen re-renders');
  eq(n.dailyProgress, 0, 'dailyProgress');
  eq(n.todayDate, dayString(now()), 'todayDate');
  eq(n.streak, s.streak, 'streak (studied yesterday: still alive)');
});

test('U5: a streak that ended while the app stayed open is cleared on CHECK_NEW_DAY', () => {
  // Last study Tue 1 Dec; it is Thu 3 Dec — Wed was missed.
  const s = { ...fresh(), streak: 6, lastStudyDate: 'Tue Dec 01 2026', todayDate: 'Wed Dec 02 2026' };
  eq(run(s, { type: 'CHECK_NEW_DAY' }).streak, 0, 'streak');
});

test('U6: a live streak survives midnight (studied yesterday or today)', () => {
  for (const last of [dayString(now(), -1), dayString(now())]) {
    const s = { ...fresh(), streak: 6, lastStudyDate: last, todayDate: dayString(now(), -1) };
    eq(run(s, { type: 'CHECK_NEW_DAY' }).streak, 6, `streak (last study ${last})`);
  }
});

test('U7: warm resume and cold start agree on the streak for every gap', () => {
  for (const gap of [0, 1, 2, 3, 30]) {
    const last = dayString(now(), -gap);
    const warm = run({ ...fresh(), streak: 4, lastStudyDate: last, todayDate: dayString(now(), -1) }, { type: 'CHECK_NEW_DAY' });
    const cold = run(fresh(), { type: 'LOAD_STATE', state: { streak: 4, lastStudyDate: last } as any });
    eq(warm.streak, cold.streak, `gap ${gap} days`);
  }
});

test('U8: a stored day one ahead (flew west) keeps the day, the goal and the streak', () => {
  const ahead = dayString(now(), 1);
  const s = { ...fresh(), streak: 6, lastStudyDate: ahead, todayDate: ahead, dailyProgress: 3 };
  assert(run(s, { type: 'CHECK_NEW_DAY' }) === s, 'state object must be unchanged');
});

// ═══ W. Word library stages (Sprint 8) ═══════════════════════════════════════
// The library groups words by masteryOf — the same derivation the badges use.

const mastered = (p: Partial<WordProgress> = {}) => graduated({ recallCorrect: 1, ...p });

function stagedState(): AppState {
  let s = fresh();
  s = withWp(s, 1, {});                     // seeded by a lesson, never answered
  s = run(s, learn(2));                     // one success
  s = { ...s, wordProgress: { ...s.wordProgress, 3: graduated({}), 5: mastered() } };
  s = run(s, wrong(4));                     // failed
  return s;
}

test('W1: every word in the pool sits in exactly the stage masteryOf gives it', () => {
  const s = stagedState();
  const g = Queue.groupByStage(words(1, 2, 3, 4, 5, 6), s.wordProgress, now());
  const where = (id: number) => (Object.keys(g) as Array<keyof typeof g>).filter(k => g[k].some(w => w.id === id));
  for (const id of [2, 3, 4, 5]) {
    const stages = where(id);
    eq(stages.length, 1, `word ${id}: number of stages`);
    eq(stages[0], masteryOf(wp(s, id), now()), `word ${id}: stage`);
  }
  eq(where(1).length, 0, 'a word seeded by a lesson but never answered is in no stage (Sprint A, D1)');
  eq(where(6).length, 0, 'a word never shown is in no stage');
});

test('W2: stage counts — Öğreniliyor 1, Tekrarda 1, Zorlu 1, Pekişti 1; the seeded word is no stage', () => {
  const g = Queue.groupByStage(words(1, 2, 3, 4, 5, 6), stagedState().wordProgress, now());
  eq(g.new.length, 0, 'new'); eq(g.learning.length, 1, 'learning'); eq(g.reviewing.length, 1, 'reviewing');
  eq(g.difficult.length, 1, 'difficult'); eq(g.mastered.length, 1, 'mastered');
});

test('W3: a "Pekişti" word left far past its review shows as Tekrarda — no stale claim', () => {
  const s = withWp(fresh(), 1, mastered());
  setNow(wp(s, 1).nextReviewAt + 40 * DAY);
  const g = Queue.groupByStage(words(1), s.wordProgress, now());
  eq(g.mastered.length, 0, 'mastered');
  eq(g.reviewing.length, 1, 'reviewing');
});

test('W4: custom words are grouped like built-in ones', () => {
  const custom = word(900, { source: 'custom' });
  const s = run(fresh(), wrong(900));
  const g = Queue.groupByStage([...words(1), custom], s.wordProgress, now());
  eq(g.difficult.map(w => w.id).join(), '900', 'difficult');
});

test('W5: Stats first-attempt rate counts quiz answers only, not verified sentence uses', () => {
  // Word 1: first-attempt correct in the quiz, then a verified Sentence Builder
  // use (also counted in correctCount). Word 2: first-attempt wrong. Quiz rate = 1 / 2.
  const s = run(fresh(), learn(1), learn(1, 'use'), wrong(2));
  eq(wp(s, 1).correctCount, 2, 'word 1 correctCount (quiz + sentence)');
  eq(wp(s, 1).usedCorrect, 1, 'word 1 usedCorrect');
  let Stats: { quizFirstAttemptRate(r: WordProgress[]): number | null } | null = null;
  try { Stats = require('../src/utils/progressStats'); } catch (e) { assert(false, `progressStats loads: ${String(e).slice(0, 120)}`); }
  eq(Stats!.quizFirstAttemptRate([wp(s, 1), wp(s, 2)]), 50, 'quiz first-attempt rate');
  eq(Stats!.quizFirstAttemptRate([]), null, 'nothing answered → no rate');
  eq(Stats!.quizFirstAttemptRate([wp(run(fresh(), learn(3, 'use')), 3)]), null, 'only sentence uses → no rate');
});

// ═══ WM. One definition per word metric (Sprint A, Package D1) ═══════════════
//
//   Tanıştığın    = the word was graded in a quiz at least once (correct or wrong).
//                   A record seeded by SET_SESSION_WORDS is not enough: no per-card
//                   exposure event is stored, so a flashcard-only word is not counted.
//   Doğru bildiğin = answered correctly on the first attempt at least once
//                   (isLearned, or correctCount >= 1 for a record that lost the flag).
//                   The Home "Cümle Kur" badge, the Settings count and the Sentence
//                   Builder pool (state.learnedWordIds) are all this one set.
//   Aşama          = masteryOf, unchanged.

function metrics(): any {
  try { return require('../src/utils/progressStats'); } catch (e) { assert(false, `progressStats loads: ${String(e).slice(0, 120)}`); }
}

test('WM1: a word seeded at session start is not met; the first graded answer — right or wrong — meets it', () => {
  const M = metrics();
  let s = run(fresh(), { type: 'SET_SESSION_WORDS', words: words(1, 2, 3) });
  eq(Object.keys(s.wordProgress).length, 3, 'seeded records');
  eq(M.isMet(wp(s, 1)), false, 'seeded word');
  eq(M.isMet(undefined), false, 'no record');
  s = run(s, learn(2), wrong(3));
  eq(M.isMet(wp(s, 2)), true, 'first-attempt correct');
  eq(M.isMet(wp(s, 3)), true, 'first-attempt wrong');
  eq(M.isMet(wp(s, 1)), false, 'still seeded only');
});

test('WM2: countMet counts met words of the vocabulary — custom words included, orphan records and unmet words not', () => {
  const M = metrics();
  const custom = word(900, { source: 'custom' });
  let s = run(fresh(), { type: 'SET_SESSION_WORDS', words: words(1, 2) }, learn(1), learn(900), wrong(901));
  s = run(s, { type: 'ADD_CUSTOM_WORD', word: custom });
  const vocab = [...words(1, 2, 3), custom];
  eq(M.countMet(vocab, s.wordProgress), 2, 'word 1 (built-in) + word 900 (custom); 2 only seeded, 3 untouched, 901 not in vocabulary');
  eq(M.countMet([], s.wordProgress), 0, 'empty vocabulary');
});

test('WM3: isKnownCorrect — first-attempt correct yes; only wrong no; wrong then right yes; unseen no', () => {
  const M = metrics();
  const s = run(fresh(), learn(1), wrong(2), wrong(3), learn(3));
  eq(M.isKnownCorrect(wp(s, 1)), true, 'correct');
  eq(M.isKnownCorrect(wp(s, 2)), false, 'only wrong');
  eq(M.isKnownCorrect(wp(s, 3)), true, 'wrong, then right on a later review');
  eq(M.isKnownCorrect(undefined), false, 'no record');
  eq(M.isKnownCorrect(emptyProgress()), false, 'seeded');
});

test('WM4: isKnownCorrect never drops a word either old rule counted (isLearned flag, or correctCount >= 1)', () => {
  const M = metrics();
  eq(M.isKnownCorrect({ ...emptyProgress(), isLearned: true }), true, 'flag only (old SB pool / Settings)');
  eq(M.isKnownCorrect({ ...emptyProgress(), correctCount: 2 }), true, 'count only (old Home badge)');
});

test('WM5: Home badge, Settings count and the Sentence Builder pool are one set, custom words included', () => {
  const M = metrics();
  const custom = word(900, { source: 'custom' });
  let s = run(fresh(), { type: 'ADD_CUSTOM_WORD', word: custom }, learn(1), learn(900), wrong(2), learn(3, 'use'));
  s = { ...s, wordProgress: { ...s.wordProgress, 4: { ...emptyProgress(), correctCount: 1 } } };
  s = run(s, wrong(5));
  const vocab = [...words(1, 2, 3, 4, 5, 6), custom];
  const pool = vocab.filter(w => s.learnedWordIds.includes(w.id)).map(w => w.id).sort((a, b) => a - b);
  eq(pool.join(), '1,3,4,900', 'Sentence Builder pool (state.learnedWordIds ∩ vocabulary)');
  eq(M.countKnownCorrect(vocab, s.wordProgress), pool.length, 'badge / Settings count = pool size');
  eq(M.knownCorrectWords(vocab, s.wordProgress).map((w: Word) => w.id).sort((a: number, b: number) => a - b).join(), pool.join(), 'same words');
});

test('WM6: quizCorrectCount is the first-attempt quiz successes — verified sentence uses are not in it', () => {
  const M = metrics();
  const s = run(fresh(), learn(1), learn(1, 'use'), learn(2, 'use'), wrong(3));
  eq(wp(s, 1).correctCount, 2, 'correctCount includes the sentence');
  eq(M.quizCorrectCount(wp(s, 1)), 1, 'quiz successes of word 1');
  eq(M.quizCorrectCount(wp(s, 2)), 0, 'sentence only');
  eq(M.quizCorrectCount(wp(s, 3)), 0, 'wrong only');
});

test('WM7: the screens read these metrics from progressStats, not from their own filters', () => {
  const src = (f: string) => fs.readFileSync(path.join(__dirname, '..', 'src', f), 'utf8').replace(/\/\/.*$/gm, '');
  const home = src('screens/HomeScreen.tsx');
  const settings = src('screens/SettingsScreen.tsx');
  // Global 3.0: Home no longer shows a known-correct count (it only fed the
  // removed Cümle Kur card); it still counts met words through progressStats.
  // Adapted 2026-12-16 (Phase 1.1): Home and Profile show "studied" words —
  // countStudied, which is countMet plus cards shown (progressStats).  Same
  // intent: one shared definition, no private filter.
  eq(/countStudied\(/.test(home), true, 'Home uses countStudied');
  eq(/p\.correctCount > 0 \|\| p\.wrongCount > 0|wp\.correctCount >= 1/.test(home), false, 'Home has no private filter');
  eq(/countKnownCorrect\(/.test(settings), true, 'Settings uses countKnownCorrect');
  eq(/p\.isLearned === true/.test(settings), false, 'Settings has no private filter');
  eq(/countStudied\(/.test(src('screens/StatsScreen.tsx')), true, 'Stats uses countStudied');
  // WordSwipe Global (2026-12-15): My Words no longer shows a met count (its
  // Kelime Havuzu card left the UX); it must not grow a private filter either.
  eq(/p\.correctCount > 0 \|\| p\.wrongCount > 0|wp\.correctCount >= 1|isLearned/.test(src('screens/MyWordsScreen.tsx')), false, 'My Words has no private met filter');
  eq(/countMet\(|metWords\(/.test(src('screens/DifficultWordsScreen.tsx')), true, 'word pool uses the same metric');
  eq(/quizCorrectCount\(/.test(src('screens/DifficultWordsScreen.tsx')), true, 'word card shows the quiz first-attempt count');
});

test('WM8: no screen shows "öğrenilen" / "Öğrendiğin" for a word set any more (glossary: Tanıştığın / Doğru bildiğin)', () => {
  const dir = path.join(__dirname, '..', 'src', 'screens');
  const offenders = fs.readdirSync(dir).filter(f => f.endsWith('.tsx'))
    .filter(f => /öğrenilen kelime|Öğrendiğin kelime|öğrendiğin ve zorlandığın|öğrendiklerini|kelime öğrenmedin|kelimeleri öğren,|pekiştir/i.test(fs.readFileSync(path.join(dir, f), 'utf8').replace(/\/\/.*$/gm, '')));
  eq(offenders.join(), '', 'files still using the old wording');
});

// Sprint A simulator QA: the reset alert says the level is kept, so the reset
// must not send the user back through level selection; every Settings alert
// has a Turkish button (an alert without buttons shows the system "OK").
test('RS13: a reset keeps the level and returns to Home, not level selection', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'screens', 'SettingsScreen.tsx'), 'utf8');
  const reset = src.slice(src.indexOf("dispatch({ type: 'RESET_PROGRESS' })"), src.indexOf('const handleRestoreCopy'));
  eq(/replace\('LevelSelection'\)/.test(reset), false, 'reset navigates to LevelSelection');
  // Adapted 2026-12-15 (WordSwipe Global): Settings is now pushed over Main
  // from Profil, so replace('Main') would stack a second Main. Same intent,
  // stricter: the stack is reset to exactly one Main route.
  eq(/reset\?\.\(\{ index: 0, routes: \[\{ name: 'Main' \}\] \}\)/.test(reset), true, 'reset returns to a single Main');
});

test('RS14: no Settings alert falls back to the English system "OK" button', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'screens', 'SettingsScreen.tsx'), 'utf8');
  // Alert.alert(title, message) with no buttons array → the system "OK".
  const bare = src.match(/Alert\.alert\(\s*[^\[]*?\)\s*;/g)?.filter(a => !/\[/.test(a)) ?? [];
  eq(bare.length, 0, `alerts without buttons: ${bare.map(a => a.slice(0, 60)).join(' | ')}`);
});

test('RS15: Home never says "after your first lesson" once a lesson is done today', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'screens', 'HomeScreen.tsx'), 'utf8');
  // WordSwipe Global (2026-12-15): Home has no welcome line any more — it shows
  // the real streak / XP / met counts (zero for a new user) — so the stale
  // "after your first lesson" copy cannot appear at all.  (Was: the line was
  // gated on isNewUser && lessonsToday === 0.)
  eq(/İlk dersinden sonra|after your first lesson/i.test(src), false, 'no "after your first lesson" copy on Home');
  eq(/t\('home\.streakA11y', \{ n: state\.streak \}\)/.test(src), true, 'streak shown from the real count');
  eq(/t\('home\.xpA11y', \{ n: state\.xp \}\)/.test(src), true, 'XP shown from the real count');
});

// ═══ P. Paused lesson — resume (Sprint 8.5, A10) ═════════════════════════════
//
// A lesson the user leaves (exit, app killed, phone restarted) resumes where it
// stopped.  The daily free right is used when the lesson starts — in the same
// reducer step that creates it — and resuming never uses another one.

const startLesson = (kind: string, ids: number[], id = 'L1', extra: Record<string, unknown> = {}) =>
  act({ type: 'START_LESSON', id, kind, words: ids.map(i => word(i, extra)) });
const lessonCard = (index: number, id = 'L1') => act({ type: 'LESSON_CARD', id, index });
const lessonQuizStart = (quiz: object, id = 'L1') => act({ type: 'LESSON_QUIZ_START', id, quiz });
const lessonQuizProgress = (patch: object, id = 'L1') => act({ type: 'LESSON_QUIZ_PROGRESS', id, patch });
const finishLesson = (id = 'L1') => act({ type: 'FINISH_LESSON', id });
const reloadState = (s: AppState) =>
  run(fresh(), { type: 'LOAD_STATE', state: JSON.parse(JSON.stringify(App.persistableState(s))) });
const lessonOf = (s: AppState) => (s as any).activeLesson ?? null;
function storedQuiz(ids: number[], xpBefore = 0) {
  return {
    questions: ids.map(i => ({ wordId: i, direction: 'term-meaning', prompt: `w${i}`, options: [`t${i}`, 'a', 'b', 'c'], correctIndex: 0 })),
    currentQ: 0, tried: [] as number[], answered: false,
    tally: { correct: 0, incorrect: 0, wrongWordIds: [] as number[] }, streak: 0, xpBefore,
  };
}
function lessonModule(): any {
  try { return require('../src/utils/activeLesson'); }
  catch (e) { throw new Error(`src/utils/activeLesson loads: ${String(e).slice(0, 120)}`); }
}

test('P1 [A10]: starting a free lesson records it and uses today\'s free right in the same step', () => {
  const s = run(fresh(), startLesson('free-base', [1, 2, 3]));
  const l = lessonOf(s);
  assert(l, 'activeLesson is set');
  eq(l.id, 'L1', 'id');
  eq(l.kind, 'free-base', 'kind');
  eq(l.day, dayString(now()), 'day');
  eq(l.wordIds.join(), '1,2,3', 'wordIds');
  eq(l.cardIndex, 0, 'cardIndex');
  eq(l.quiz, null, 'quiz not started');
  eq(s.dailyFreeLessonsStarted, 1, 'free right used');
  eq(s.sessionWords.length, 3, 'session words');
  eq(Object.keys(s.wordProgress).length, 3, 'words seeded like SET_SESSION_WORDS');
});

test('P2 [A10]: the bonus lesson uses the bonus flag; a Premium lesson uses no free right', () => {
  const b = run(fresh(), startLesson('free-bonus', [1]));
  eq(b.dailyBonusSessionStarted, true, 'bonus flag');
  eq(b.dailyFreeLessonsStarted, 0, 'base flag untouched');
  const p = run({ ...fresh(), isPremium: true }, startLesson('premium', [1]));
  eq(p.dailyFreeLessonsStarted > 0 || p.dailyBonusSessionStarted, false, 'premium uses no flag');
  eq(lessonOf(p).kind, 'premium', 'kind');
});

test('P3 [A10]: a free lesson never replaces an unfinished one; a Premium lesson may', () => {
  let s = run(fresh(), startLesson('free-base', [1, 2]), startLesson('free-bonus', [3, 4], 'L2'));
  eq(lessonOf(s).id, 'L1', 'the unfinished lesson stays');
  eq(s.dailyBonusSessionStarted, false, 'the refused start uses no bonus right');
  s = run(s, startLesson('premium', [5], 'L3'));
  eq(lessonOf(s).id, 'L3', 'premium replaces');
});

test('P4 [A10]: the current card and the used right survive a restart the same day', () => {
  const s = run(fresh(), startLesson('free-base', [1, 2, 3]), lessonCard(2));
  advance(HOUR);
  const n = reloadState(s);
  eq(lessonOf(n)?.cardIndex, 2, 'cardIndex after restart');
  eq(lessonOf(n)?.kind, 'free-base', 'kind after restart');
  eq(n.dailyFreeLessonsStarted, 1, 'the right stays used — no new free lesson');
});

test('P5 [A10]: updates for another lesson id change nothing', () => {
  const s = run(fresh(), startLesson('free-base', [1, 2, 3]), lessonCard(1));
  const t = run(s, lessonCard(2, 'other'), lessonQuizStart(storedQuiz([1]), 'other'), lessonQuizProgress({ currentQ: 1 }, 'other'), finishLesson('other'));
  sameJSON(lessonOf(t), lessonOf(s), 'lesson after foreign updates');
  // Same once the quiz runs: another lesson's answer must not move this one.
  const q = run(s, lessonQuizStart(storedQuiz([1, 2, 3])));
  sameJSON(lessonOf(run(q, lessonQuizProgress({ currentQ: 2, answered: true }, 'other'))), lessonOf(q), 'quiz after a foreign answer');
  eq(lessonOf(run(fresh(), lessonCard(1))), null, 'no lesson → nothing created');
});

test('P6 [A10]: the quiz starts once — a resumed quiz keeps its saved questions and order', () => {
  const s = run(fresh(), startLesson('free-base', [1, 2, 3]), lessonQuizStart(storedQuiz([1, 2, 3], 7)));
  eq(lessonOf(s).quiz.questions.map((q: any) => q.wordId).join(), '1,2,3', 'saved order');
  eq(lessonOf(s).quiz.xpBefore, 7, 'xpBefore');
  const t = run(s, lessonQuizStart(storedQuiz([3, 2, 1])));
  eq(lessonOf(t).quiz.questions.map((q: any) => q.wordId).join(), '1,2,3', 'a second start is ignored');
});

test('P7 [A10]: an answered question is saved with its learning step and is not asked again after a restart', () => {
  const L = lessonModule();
  let s = run(fresh(), startLesson('free-base', [1, 2, 3]), lessonQuizStart(storedQuiz([1, 2, 3])));
  // QuizScreen's correct first tap on word 1: XP, SRS and the snapshot in one handler.
  s = run(s, quizXp(1), learn(1, 'recognition'),
    lessonQuizProgress({ answered: true, tally: { correct: 1, incorrect: 0, wrongWordIds: [] }, streak: 1 }));
  const n = reloadState(s);
  const q = lessonOf(n).quiz;
  eq(q.answered, true, 'answered saved');
  eq(q.tally.correct, 1, 'tally saved');
  eq(q.streak, 1, 'streak saved');
  const point = L.resumeQuizPoint(q);
  eq(point.currentQ, 1, 'resume moves past the answered question');
  eq(point.tried.length, 0, 'fresh attempt on the next question');
  eq(point.done, false, 'not done');
  eq(n.xp, 5, 'xp not paid twice');
  eq(wp(n, 1).correctCount, 1, 'SRS step not applied twice');
});

test('P8 [A10]: resume points — a tried wrong option stays tried; an answered last question finishes', () => {
  const L = lessonModule();
  const base = storedQuiz([1, 2]);
  const mid = L.resumeQuizPoint({ ...base, currentQ: 1, tried: [2] });
  eq(mid.currentQ, 1, 'same question');
  eq(mid.tried.join(), '2', 'the wrong tap stays (no fresh first attempt)');
  eq(mid.done, false, 'not done');
  const end = L.resumeQuizPoint({ ...base, currentQ: 1, answered: true });
  eq(end.done, true, 'answered last question → done');
  eq(L.resumeQuizPoint({ ...base, currentQ: 9 }).done, true, 'out of range → done');
});

test('P9 [A10]: finishing clears the lesson; nothing is left to resume', () => {
  const s = run(fresh(), startLesson('free-base', [1]), lessonQuizStart(storedQuiz([1])), finishLesson());
  eq(lessonOf(s), null, 'cleared');
  eq(lessonOf(reloadState(s)), null, 'cleared after restart');
  eq(s.dailyFreeLessonsStarted, 1, 'the right stays used');
});

test('P10 [A10]: yesterday\'s lesson resumes the next day without using the new day\'s right', () => {
  let s = run(fresh(), startLesson('free-base', [1, 2]), lessonCard(1));
  const yesterday = dayString(now());
  advance(DAY);
  s = reloadState(s);
  eq(lessonOf(s)?.day, yesterday, 'the lesson is kept, dated yesterday');
  eq(s.dailyFreeLessonsStarted, 0, 'today\'s right is still free');
  s = run(s, finishLesson());
  eq(s.dailyFreeLessonsStarted, 0, 'finishing yesterday\'s lesson does not use today\'s right');
  s = run(s, startLesson('free-base', [3], 'L2'));
  eq(lessonOf(s)?.id, 'L2', 'today\'s lesson starts');
  eq(s.dailyFreeLessonsStarted, 1, 'and uses today\'s right');
});

test('P11 [A10]: midnight with the app open keeps the lesson and frees the new day\'s right', () => {
  let s = run(fresh(), startLesson('free-base', [1, 2]));
  advance(DAY);
  s = run(s, { type: 'CHECK_NEW_DAY' });
  eq(lessonOf(s)?.id, 'L1', 'lesson kept');
  eq(s.dailyFreeLessonsStarted, 0, 'new day\'s right');
});

test('P12 [A10]: flying west after midnight does not open a second free lesson', () => {
  setNow(T0 + 14 * HOUR); // 00:00 Istanbul, 4 Dec
  let s = run(fresh(), startLesson('free-base', [1]), finishLesson());
  process.env.TZ = 'America/New_York'; // 16:00, 3 Dec there
  s = reloadState(s);
  eq(s.dailyFreeLessonsStarted, 1, 'the stored day is one ahead → still today, right stays used');
});

test('P13 [A10]: migration — missing, malformed and valid saved lessons', () => {
  const ok = run(fresh(), startLesson('free-base', [1, 2]), lessonQuizStart(storedQuiz([1, 2])));
  const saved = JSON.parse(JSON.stringify(App.persistableState(ok)));
  // Valid: round-trips unchanged; migrating twice changes nothing.
  const once = Mig.migratePersistedState(saved, now());
  sameJSON(once.loaded.activeLesson, saved.activeLesson, 'valid lesson kept');
  sameJSON(Mig.migratePersistedState(once.loaded, now()).loaded, once.loaded, 'idempotent');
  eq(once.report.invalidFields.includes('activeLesson'), false, 'valid lesson not reported');
  // Missing (an older save): no lesson, nothing reported.
  const { activeLesson: _drop, ...older } = saved;
  const old = Mig.migratePersistedState(older, now());
  eq('activeLesson' in old.loaded, false, 'older save has no lesson');
  eq(lessonOf(reloadState({ ...fresh(), ...(older as any) })), null, 'older save loads with no lesson');
  // Malformed: dropped and reported, everything else still loads.
  for (const bad of [
    { ...saved.activeLesson, kind: 'redo' },
    { ...saved.activeLesson, wordIds: ['1'] },
    { ...saved.activeLesson, id: 42 },
    { ...saved.activeLesson, quiz: { ...saved.activeLesson.quiz, currentQ: -1 } },
    { ...saved.activeLesson, quiz: { ...saved.activeLesson.quiz, questions: [{ wordId: 1 }] } },
    'lesson',
  ]) {
    const m = Mig.migratePersistedState({ ...saved, activeLesson: bad }, now());
    eq('activeLesson' in m.loaded, false, `malformed ${JSON.stringify(bad).slice(0, 40)} dropped`);
    eq(m.report.invalidFields.includes('activeLesson'), true, 'and reported');
    eq((m.loaded as any).xp, saved.xp, 'the rest still loads');
  }
  eq(Mig.migratePersistedState({ ...saved, activeLesson: null }, now()).report.invalidFields.length, 0, 'null is a valid "no lesson"');
});

test('P14 [A10]: the saved lesson holds ids and quiz state only — no example sentences', () => {
  const s = run(fresh(), startLesson('free-base', [1, 2], 'L1', { example: 'A private example sentence.' }));
  const json = JSON.stringify(App.persistableState(s).activeLesson);
  assert(!json.includes('private example'), 'no sentence text in the saved lesson');
});

test('P16 [A10]: restoring the saved quiz — words resolve by id; a word deleted meanwhile drops its questions', () => {
  const L = lessonModule();
  const quiz = { ...storedQuiz([1, 2, 3]), currentQ: 2, tried: [1] };
  const byId = new Map(words(1, 2, 3).map(w => [w.id, w]));
  const all = L.restoreQuestions(quiz, byId);
  eq(all.questions.map((q: any) => q.word.id).join(), '1,2,3', 'all resolved');
  eq(all.currentQ, 2, 'same question');
  eq(all.tried.join(), '1', 'tried kept');
  eq(all.questions[0].options.join(), 't1,a,b,c', 'options as saved');
  // Word 1 (already answered) was deleted: question 3 is now index 1.
  const gone = L.restoreQuestions(quiz, new Map([[2, word(2)], [3, word(3)]]));
  eq(gone.questions.map((q: any) => q.word.id).join(), '2,3', 'deleted word dropped');
  eq(gone.currentQ, 1, 'current question keeps its place');
  eq(gone.tried.join(), '1', 'tried kept');
  // The current word was deleted: the next question starts fresh.
  const cur = L.restoreQuestions(quiz, new Map([[1, word(1)], [2, word(2)]]));
  eq(cur.done, true, 'nothing left after the deleted current question');
  // Round trip: a live question saves as ids, never the word object.
  const stored = L.toStoredQuestion({ word: word(5, { example: 'Secret.' }), direction: 'meaning-term', prompt: 't5', options: ['w5', 'x'], correctIndex: 0, reask: true });
  sameJSON(stored, { wordId: 5, direction: 'meaning-term', prompt: 't5', options: ['w5', 'x'], correctIndex: 0, reask: true }, 'stored question');
});

test('P17 [A10]: a lesson started on a stale state past midnight uses the new day\'s right', () => {
  let s = run(fresh(), startLesson('free-base', [1]), finishLesson());
  advance(DAY); // no CHECK_NEW_DAY: the app stayed in memory
  s = run(s, startLesson('free-base', [2], 'L2'));
  eq(s.todayDate, dayString(now()), 'day rolled first');
  eq(lessonOf(s)?.day, dayString(now()), 'lesson dated today');
  eq(s.dailyFreeLessonsStarted, 1, 'today\'s right used');
  const reopened = reloadState(s);
  eq(reopened.dailyFreeLessonsStarted, 1, 'and still used after a restart');
});

test('P15 [A10]: RESET_PROGRESS clears the saved lesson', () => {
  const s = run(fresh(), startLesson('free-base', [1]), { type: 'RESET_PROGRESS' });
  eq(lessonOf(s), null, 'cleared');
});

// ─── SB — Sentence Builder awards on the device (Sprint 8.5, A3) ─────────────
//
// The server decides what a verified evaluation pays and sends it as an
// award with an id.  The app adds each award id once — a replay, a double tap
// or a recovered award that already arrived adds nothing — and remembers the
// attempts whose response may have been lost until the server is asked.

function ledgerModule(): any {
  try { return require('../src/utils/sentenceAwardLedger'); }
  catch (e) { throw new Error(`src/utils/sentenceAwardLedger loads: ${String(e).slice(0, 120)}`); }
}
const awardId = (n: number) => n.toString(16).padStart(32, '0');
const applyAward = (n: number, xp: number) => act({ type: 'APPLY_SENTENCE_AWARD', awardId: awardId(n), xp });
const pending = (attemptId: string) => act({ type: 'SENTENCE_ATTEMPT_PENDING', attemptId });
const resolved = (...attemptIds: string[]) => act({ type: 'SENTENCE_ATTEMPTS_RESOLVED', attemptIds });
const pendingIds = (s: AppState) => ((s as any).pendingSentenceAttempts ?? []).map((p: any) => p.attemptId).join(',');

test('SB1 [A3]: an award adds its XP once; the same award id again adds nothing', () => {
  const s = run(fresh(), applyAward(1, 10));
  eq(s.xp, 10, 'first time');
  eq(run(s, applyAward(1, 10)).xp, 10, 'replay / double tap');
  eq(((s as any).appliedSentenceAwards ?? []).join(), awardId(1), 'remembered');
});

test('SB2 [A3]: ACCEPTABLE then PERFECT on one card — both awards count (+5 +5), not only the last', () => {
  const s = run(fresh(), applyAward(1, 5), applyAward(2, 5));
  eq(s.xp, 10, 'the day\'s best for the word');
  eq(run(s, applyAward(1, 5), applyAward(2, 5)).xp, 10, 'replays add nothing');
});

test('SB3 [A3]: applied award ids survive a restart — a replay after relaunch adds nothing', () => {
  const s = reloadState(run(fresh(), applyAward(7, 10)));
  eq(s.xp, 10, 'xp kept');
  eq(run(s, applyAward(7, 10)).xp, 10, 'not paid twice after restart');
});

test('SB4 [A3]: the applied list is bounded and keeps the most recent ids', () => {
  const L = ledgerModule();
  let s = fresh();
  for (let i = 1; i <= L.MAX_APPLIED_AWARDS + 5; i++) s = run(s, applyAward(i, 0));
  const list = (s as any).appliedSentenceAwards as string[];
  eq(list.length, L.MAX_APPLIED_AWARDS, 'bounded');
  eq(list[list.length - 1], awardId(L.MAX_APPLIED_AWARDS + 5), 'newest kept');
  eq(list.includes(awardId(1)), false, 'oldest dropped');
});

test('SB5 [A3]: an award never subtracts or adds a fraction', () => {
  const s = run(fresh(), applyAward(1, -10), applyAward(2, 2.7));
  eq(s.xp, 2, 'negative → 0, fraction floored');
});

test('SB6 [A3]: a sent attempt stays pending until resolved; re-sending replaces its mark; marks expire after three days', () => {
  const L = ledgerModule();
  let s = run(fresh(), pending('attempt-aaaaaaa1'), pending('attempt-bbbbbbb2'), pending('attempt-aaaaaaa1'));
  eq(pendingIds(s), 'attempt-bbbbbbb2,attempt-aaaaaaa1', 're-sent attempt moves to the end, once');
  s = run(s, resolved('attempt-bbbbbbb2'));
  eq(pendingIds(s), 'attempt-aaaaaaa1', 'resolved removed');
  eq(pendingIds(reloadState(s)), 'attempt-aaaaaaa1', 'kept across a restart');
  advance(L.PENDING_ATTEMPT_TTL_MS);
  eq(pendingIds(run(s, pending('attempt-ccccccc3'))), 'attempt-ccccccc3', 'expired mark dropped');
  eq(pendingIds(run(s, resolved())), '', 'expired mark dropped on resolve too');
});

test('SB7 [A3]: the pending list is bounded', () => {
  const L = ledgerModule();
  let s = fresh();
  for (let i = 0; i < L.MAX_PENDING_ATTEMPTS + 3; i++) s = run(s, pending(`attempt-${String(i).padStart(8, '0')}`));
  eq((s as any).pendingSentenceAttempts.length, L.MAX_PENDING_ATTEMPTS, 'bounded');
});

test('SB8 [A3]: recovery asks for the most recent live attempts, at most one request\'s worth', () => {
  const L = ledgerModule();
  const t = now();
  const list = Array.from({ length: 25 }, (_, i) => ({ attemptId: `attempt-${String(i).padStart(8, '0')}`, at: t - (25 - i) * 1000 }));
  const asked = L.attemptsToRecover([{ attemptId: 'attempt-expired0', at: t - L.PENDING_ATTEMPT_TTL_MS - 1 }, ...list], t);
  eq(asked.length, L.MAX_RECOVERY_IDS, 'one request');
  eq(asked[0], 'attempt-00000024', 'newest first');
  eq(asked.includes('attempt-expired0'), false, 'expired not asked');
});

test('SB9 [A3]: recovery settles found attempts and old unfound ones, but not a young one that may still be in flight', () => {
  const L = ledgerModule();
  const t = now();
  const list = [
    { attemptId: 'attempt-found001', at: t - 1000 },
    { attemptId: 'attempt-young001', at: t - 1000 },
    { attemptId: 'attempt-old00001', at: t - L.RECOVERY_MIN_AGE_MS },
    { attemptId: 'attempt-notasked', at: t - L.RECOVERY_MIN_AGE_MS * 10 },
  ];
  const award = { awardId: awardId(1), attemptId: 'attempt-found001', day: '2026-12-03', wordKey: 'decide', xp: 10, verdictXp: 10, evidence: true };
  const settled = L.attemptsSettledByRecovery(list, ['attempt-found001', 'attempt-young001', 'attempt-old00001'], [award], t);
  eq(settled.join(), 'attempt-found001,attempt-old00001', 'settled');
});

test('SB10 [A3]: a recovered award and the late response carrying it are applied once', () => {
  const s = run(fresh(), pending('attempt-late0001'), applyAward(3, 10), resolved('attempt-late0001'), applyAward(3, 10));
  eq(s.xp, 10, 'once');
  eq(pendingIds(s), '', 'resolved');
});

test('SB11 [A3]: parseSentenceAward accepts only a well-formed server award', () => {
  const L = ledgerModule();
  const ok = { awardId: awardId(9), attemptId: 'attempt-sb000001', day: '2026-12-03', wordKey: 'decide', xp: 5, verdictXp: 10, evidence: true };
  sameJSON(L.parseSentenceAward({ ...ok, extra: 'dropped' }), ok, 'valid, unknown fields dropped');
  sameJSON(L.parseSentenceAward({ ...ok, attemptId: null }), { ...ok, attemptId: null }, 'no attempt id is valid');
  for (const bad of [null, 'x', [], { ...ok, awardId: 'short' }, { ...ok, awardId: awardId(0xabcdef).toUpperCase() }, { ...ok, xp: 11 }, { ...ok, xp: -1 },
    { ...ok, xp: 2.5 }, { ...ok, verdictXp: 20 }, { ...ok, evidence: 'yes' }, { ...ok, attemptId: 'bad id!' }, { ...ok, day: 3 }]) {
    eq(L.parseSentenceAward(bad), null, `rejected ${JSON.stringify(bad).slice(0, 60)}`);
  }
});

test('SB12 [A3]: the app adds the server\'s grant, never more than its own reading of the result is worth', () => {
  const L = ledgerModule();
  const a = (xp: number) => ({ awardId: awardId(1), attemptId: null, day: 'd', wordKey: 'w', xp, verdictXp: 10, evidence: true });
  eq(L.awardXpToApply(a(10), 10), 10, 'agree');
  eq(L.awardXpToApply(a(5), 10), 5, 'cap remainder');
  eq(L.awardXpToApply(a(0), 10), 0, 'cap reached');
  eq(L.awardXpToApply(a(10), 0), 0, 'the app\'s stricter reading wins');
});

test('SB13 [A3]: migration — missing, malformed and valid award lists', () => {
  const ok = run(fresh(), applyAward(1, 10), pending('attempt-mig00001'));
  const saved = JSON.parse(JSON.stringify(App.persistableState(ok)));
  const once = Mig.migratePersistedState(saved, now());
  sameJSON(once.loaded.appliedSentenceAwards, saved.appliedSentenceAwards, 'valid applied list kept');
  sameJSON(once.loaded.pendingSentenceAttempts, saved.pendingSentenceAttempts, 'valid pending list kept');
  sameJSON(Mig.migratePersistedState(once.loaded, now()).loaded, once.loaded, 'idempotent');
  const { appliedSentenceAwards: _a, pendingSentenceAttempts: _p, ...older } = saved;
  const old = run(fresh(), { type: 'LOAD_STATE', state: older as any });
  eq(((old as any).appliedSentenceAwards ?? null)?.length, 0, 'older save → empty applied list');
  eq(((old as any).pendingSentenceAttempts ?? null)?.length, 0, 'older save → empty pending list');
  for (const [field, bad] of [
    ['appliedSentenceAwards', ['not-an-id']], ['appliedSentenceAwards', 'x'],
    ['pendingSentenceAttempts', [{ attemptId: 'x', at: 1 }]], ['pendingSentenceAttempts', [{ attemptId: 'attempt-mig00001' }]],
  ] as const) {
    const m = Mig.migratePersistedState({ ...saved, [field]: bad }, now());
    eq(field in m.loaded, false, `${field} dropped`);
    eq(m.report.invalidFields.includes(field), true, `${field} reported`);
    eq(m.loaded.xp, saved.xp, 'xp still loads');
  }
});

test('SB14 [A3]: RESET_PROGRESS clears pending attempts but keeps applied award ids — an old award never pays into the new start', () => {
  const s = run(fresh(), applyAward(1, 10), pending('attempt-rst00001'), { type: 'RESET_PROGRESS' });
  eq(s.xp, 0, 'xp reset');
  eq(pendingIds(s), '', 'pending cleared');
  eq(run(s, applyAward(1, 10)).xp, 0, 'a replay of an award applied before the reset adds nothing');
});

test('SB15 [A2]: a meaningful Sentence Builder attempt — at least three words and the target word used — is daily activity', () => {
  const R = Reward as any;
  assert(typeof R.isMeaningfulSentenceAttempt === 'function', 'isMeaningfulSentenceAttempt exists');
  const used = { usedTargetWord: true }, missing = { usedTargetWord: false };
  eq(R.isMeaningfulSentenceAttempt('She decided to stay.', used), true, 'own sentence');
  eq(R.isMeaningfulSentenceAttempt('I decided it.', used), true, 'three words');
  eq(R.isMeaningfulSentenceAttempt('decided it', used), false, 'two words');
  eq(R.isMeaningfulSentenceAttempt('   ', used), false, 'empty');
  eq(R.isMeaningfulSentenceAttempt('a b c d e', missing), false, 'target word not used');
  eq(R.isMeaningfulSentenceAttempt('decide, decide... decide!', used), true, 'punctuation is not a word but words are');
  eq(R.isMeaningfulSentenceAttempt('123 456 789 decide', used), false, 'numbers are not words');
});

test('SB16 [A2]: the activity a meaningful attempt records is the daily study day — once per day, no XP', () => {
  const s = run(fresh(), { type: 'UPDATE_STREAK' }, { type: 'UPDATE_STREAK' });
  eq(s.streak, 1, 'one study day, however many attempts');
  eq(s.xp, 0, 'activity is not XP');
});

// ═══ PE. Early "Teste geç" — the quiz asks only the cards the user met (Faz 4 §1.1) ═
//
// Product decision 2026-12-13: an early "Teste geç" quizzes the cards the user
// has actually met (every card up to the one on screen).  The unseen words get
// no answer, XP or SRS step and stay new for later lessons.  No card shown →
// no quiz.  The lesson counts toward the daily goal once, when its quiz ends.
// FlashcardScreen sends FINISH_CARDS with cardsSeen(...) — these cases drive
// the real reducer with that action and the quiz answers QuizScreen sends.

const { lessonLocked } = require('../src/utils/dailyAllowance') as typeof import('../src/utils/dailyAllowance');
const finishCards = (ids: number[], id: string | null = 'L1') =>
  act({ type: 'FINISH_CARDS', ...(id ? { id } : {}), words: ids.map(i => word(i)) });
const ids = (ws: { id: number }[]) => ws.map(w => w.id).join();
/** What QuizScreen dispatches for a first-attempt answer on each word. */
function answerQuiz(s: AppState, right: number[], wrongIds: number[] = []): AppState {
  for (const i of right) s = run(s, quizXp(i), learn(i));
  for (const i of wrongIds) s = run(s, wrong(i));
  return s;
}
const nextLesson = (s: AppState, pool: number[]) =>
  Queue.selectNewLessonWords(words(...pool), { level: 'easy', wordProgress: s.wordProgress, lastLessonWordIds: s.lastLessonWordIds, lessonSize: 20 });

test('PE1: cardsSeen — every card up to the one on screen; none before a card is shown', () => {
  const { cardsSeen } = lessonModule();
  assert(typeof cardsSeen === 'function', 'activeLesson exports cardsSeen');
  const ws = words(1, 2, 3, 4, 5);
  eq(ids(cardsSeen(ws, 0, true)), '1', 'first card only');
  eq(ids(cardsSeen(ws, 1, true)), '1,2', 'two cards');
  eq(ids(cardsSeen(ws, 4, true)), '1,2,3,4,5', 'whole deck');
  eq(cardsSeen(ws, 0, false).length, 0, 'no card drawn yet');
  eq(cardsSeen([], 0, true).length, 0, 'empty deck');
  eq(ids(cardsSeen(ws, 9, true)), '1,2,3,4,5', 'an index past the end is clamped');
});

test('PE2: "Teste geç" after the first of five cards — quiz, last lesson and saved lesson hold that one word', () => {
  const s = run(fresh(), startLesson('free-base', [1, 2, 3, 4, 5]), finishCards([1]));
  eq(ids(s.sessionWords), '1', 'quiz words (QuizScreen reads sessionWords)');
  eq(s.lastLessonWordIds.join(), '1', 'last lesson');
  eq(lessonOf(s).wordIds.join(), '1', 'saved lesson words (resume reads these)');
  eq(lessonOf(s).cardIndex, 0, 'card index inside the kept words');
});

test('PE3: after two cards — unseen words get no answer, XP or SRS step and stay in the next lesson pool', () => {
  let s = run(fresh(), startLesson('free-base', [1, 2, 3, 4, 5]), lessonCard(1), finishCards([1, 2]));
  eq(ids(s.sessionWords), '1,2', 'quiz words');
  s = answerQuiz(s, [1], [2]);
  s = run(s, finishLesson());
  for (const i of [3, 4, 5]) {
    eq(Srs.isNewWord(s.wordProgress[i]), true, `word ${i} still new`);
    eq(s.wordProgress[i]?.isDifficult ?? false, false, `word ${i} not difficult`);
    eq(s.quizXpWordIds?.includes(i) ?? false, false, `word ${i} earned no XP`);
  }
  eq(ids(nextLesson(s, [1, 2, 3, 4, 5])), '3,4,5', 'next lesson offers exactly the unseen words');
  eq(s.dailyLessonsCompleted, 1, 'the short lesson counts once, at the quiz end');
});

test('PE4: the whole deck — the same as before (all five words)', () => {
  const s = run(fresh(), startLesson('free-base', [1, 2, 3, 4, 5]), lessonCard(4), finishCards([1, 2, 3, 4, 5]));
  eq(ids(s.sessionWords), '1,2,3,4,5', 'quiz words');
  eq(s.lastLessonWordIds.join(), '1,2,3,4,5', 'last lesson');
  eq(lessonOf(s).wordIds.join(), '1,2,3,4,5', 'saved words');
  eq(lessonOf(s).cardIndex, 4, 'card index kept');
});

test('PE5: no card shown — nothing changes and no quiz can start', () => {
  const s = run(fresh(), startLesson('free-base', [1, 2, 3]));
  sameJSON(run(s, finishCards([])), s, 'state after an empty FINISH_CARDS');
});

test('PE6: leave the early quiz and restart — it resumes with the same question set; a half quiz adds no goal', () => {
  let s = run(fresh(), startLesson('free-base', [1, 2, 3, 4, 5]), lessonCard(1), finishCards([1, 2]),
    lessonQuizStart(storedQuiz([1, 2])));
  s = answerQuiz(s, [1]);
  s = run(s, lessonQuizProgress({ currentQ: 0, answered: true }));
  advance(HOUR);
  const n = reloadState(s);
  eq(lessonOf(n).wordIds.join(), '1,2', 'resume words after restart');
  eq(lessonOf(n).quiz.questions.map((q: any) => q.wordId).join(), '1,2', 'same saved questions');
  eq(lessonModule().resumeQuizPoint(lessonOf(n).quiz).currentQ, 1, 'continues at question 2');
  eq(n.dailyLessonsCompleted, 0, 'a half quiz does not move the daily goal');
  eq(n.dailyFreeLessonsStarted, 1, 'no right given back or taken again');
});

test('PE7: killed between "Teste geç" and the quiz start — the lesson resumes on the kept cards only', () => {
  const s = run(fresh(), startLesson('free-base', [1, 2, 3, 4, 5]), lessonCard(2), finishCards([1, 2, 3]));
  const n = reloadState(s);
  eq(lessonOf(n).wordIds.join(), '1,2,3', 'kept words');
  eq(lessonOf(n).quiz, null, 'quiz not started');
  eq(lessonOf(n).cardIndex, 2, 'on the last seen card');
});

test('PE8: an old saved quiz keeps its questions; a lesson whose quiz runs is never trimmed', () => {
  const s = run(fresh(), startLesson('free-base', [1, 2, 3, 4, 5]), lessonQuizStart(storedQuiz([1, 2, 3, 4, 5])));
  const n = reloadState(s);
  eq(lessonOf(n).wordIds.join(), '1,2,3,4,5', 'old record words kept');
  eq(lessonOf(n).quiz.questions.length, 5, 'old record questions kept');
  eq(lessonOf(run(n, finishCards([1]))).wordIds.join(), '1,2,3,4,5', 'running quiz not trimmed');
});

test('PE9: daily rights and the goal are not doubled — no extra lesson from an early finish', () => {
  let s = run(fresh(), startLesson('free-base', [1, 2, 3]), finishCards([1]));
  s = answerQuiz(s, [1]);
  s = run(s, finishLesson(), finishLesson());
  eq(s.dailyLessonsCompleted, 1, 'FINISH_LESSON twice counts once');
  s = run(s, startLesson('free-base', [4, 5, 6], 'L2'), finishCards([4], 'L2'));
  s = answerQuiz(s, [4]);
  s = run(s, finishLesson('L2'));
  eq(s.dailyFreeLessonsStarted, 2, 'two free rights used');
  eq(s.dailyLessonsCompleted, 2, 'two short lessons = 2/2');
  eq(lessonLocked(s), true, 'no third free lesson from early finishes');
  let b = run(s, startLesson('free-bonus', [7, 8, 9], 'L3'), finishCards([7], 'L3'));
  eq(b.dailyBonusSessionStarted, true, 'the bonus right is used once');
  b = run(b, startLesson('free-bonus', [10], 'L4'));
  eq(lessonOf(b).id, 'L3', 'a second bonus lesson cannot start over the first');
});

test('PE10: a redo session (not saved) trims its own words and leaves a paused lesson alone', () => {
  const s = run({ ...fresh(), isPremium: true }, startLesson('premium', [1, 2, 3]),
    { type: 'SET_SESSION_WORDS', words: words(7, 8, 9) }, finishCards([7, 8], null));
  eq(ids(s.sessionWords), '7,8', 'redo quiz words');
  eq(lessonOf(s).wordIds.join(), '1,2,3', 'paused lesson untouched');
});

test('PE12: Results after a short lesson — "Tekrar Et" redo, Sentence Builder and Son ders use the met words', () => {
  let s = run(fresh(), startLesson('free-base', [1, 2, 3, 4, 5]), lessonCard(1), finishCards([1, 2]));
  s = answerQuiz(s, [1, 2]);
  s = run(s, finishLesson());
  eq(ids(s.sessionWords), '1,2', 'Results reads sessionWords (redo / Sentence Builder)');
  const redo = run(s, { type: 'SET_SESSION_WORDS', words: s.sessionWords }, finishCards([1], null));
  eq(ids(redo.sessionWords), '1', 'an early redo narrows again to what it met');
  eq(s.lastLessonWordIds.join(), '1,2', 'Son ders list');
  eq(lessonOf(s), null, 'lesson finished');
});

test('PE11: Premium short lesson — goal 1/1 after its quiz, words stay new for the next lesson', () => {
  let s = run({ ...fresh(), isPremium: true }, startLesson('premium', [1, 2, 3, 4]), finishCards([1]));
  s = answerQuiz(s, [1]);
  s = run(s, finishLesson());
  eq(s.dailyLessonsCompleted, 1, 'goal');
  eq(ids(nextLesson(s, [1, 2, 3, 4])), '2,3,4', 'unseen words next');
});

// ═══ QS. First-attempt rate from reliable data only (Sprint 8.5, A9) ══════════
//
// Records migrated from the pre-Sprint 7 format carry made-up counts, and the
// counts cannot tell those apart from real answers.  So the rate comes from a
// counter that starts with this version: graded first answers only.  A user
// with earlier quiz history sees it as "since this version"; below the minimum
// the screen says there is not enough data instead of a percentage.

function statsModule(): any {
  try { return require('../src/utils/progressStats'); } catch (e) { assert(false, `progressStats loads: ${String(e).slice(0, 120)}`); }
}
const quizAnswer = (correct: boolean) => act({ type: 'COUNT_QUIZ_ANSWER', correct });
const qs = (s: AppState) => (s as any).quizStats ?? null;

test('QS1 [A9]: a fresh install counts every quiz answer from the start', () => {
  const S = statsModule();
  sameJSON(S.startQuizStats([], dayString(now())), { answered: 0, correct: 0, since: null }, 'no history');
  const onlySentences = run(fresh(), learn(3, 'use'));
  sameJSON(S.startQuizStats([wp(onlySentences, 3)], dayString(now())), { answered: 0, correct: 0, since: null }, 'sentence uses are not quiz history');
  sameJSON(qs(fresh()), { answered: 0, correct: 0, since: null }, 'initial state');
});

test('QS2 [A9]: earlier quiz history cannot be separated → counting starts today, the earlier answers are not used', () => {
  const S = statsModule();
  const old = run(fresh(), learn(1), wrong(2));
  sameJSON(S.startQuizStats([wp(old, 1), wp(old, 2)], dayString(now())), { answered: 0, correct: 0, since: dayString(now()) }, 'since today');
  // A save from before this version: progress but no counter.
  const { quizStats: _q, ...older } = JSON.parse(JSON.stringify(App.persistableState(old)));
  // Loaded as stored: spreading it over fresh() would bring the new field back.
  const loaded = run(fresh(), { type: 'LOAD_STATE', state: older as any });
  sameJSON(qs(loaded), { answered: 0, correct: 0, since: dayString(now()) }, 'older save → counter since today');
  advance(3 * DAY);
  sameJSON(qs(reloadState(loaded)), { answered: 0, correct: 0, since: dayString(now() - 3 * DAY) }, 'the start day does not move on later loads');
});

test('QS3 [A9]: each graded first answer counts once; the counter survives a restart', () => {
  const s = run(fresh(), quizAnswer(true), quizAnswer(false), quizAnswer(true));
  sameJSON(qs(s), { answered: 3, correct: 2, since: null }, 'counted');
  sameJSON(qs(reloadState(s)), qs(s), 'restart');
  eq(s.xp, 0, 'counting is not XP');
});

test('QS4 [A9]: no percentage below 10 answers; at 10 and above, a whole percent', () => {
  const S = statsModule();
  eq(S.QUIZ_RATE_MIN_ANSWERS, 10, 'minimum');
  sameJSON(S.quizStatsRate({ answered: 0, correct: 0, since: null }), { percent: null, answered: 0, needed: 10 }, 'nothing yet');
  sameJSON(S.quizStatsRate({ answered: 9, correct: 9, since: null }), { percent: null, answered: 9, needed: 10 }, '9 is not enough');
  sameJSON(S.quizStatsRate({ answered: 10, correct: 7, since: null }), { percent: 70, answered: 10, needed: 10 }, '70%');
  sameJSON(S.quizStatsRate({ answered: 3, correct: 2, since: null }).percent, null, 'small samples never show a rate');
  eq(S.quizStatsRate({ answered: 12, correct: 5, since: '2026-12-05' }).percent, 42, 'rounded');
});

test('QS5 [A9]: RESET_PROGRESS starts the counter over, covering the new start completely', () => {
  const s = run(fresh(), quizAnswer(true), { type: 'RESET_PROGRESS' });
  sameJSON(qs(s), { answered: 0, correct: 0, since: null }, 'reset');
});

test('QS6 [A9]: migration keeps a valid counter, drops a malformed one (and loading then starts it as for an older save)', () => {
  const S = statsModule();
  const ok = run(fresh(), learn(1), quizAnswer(true));
  const saved = JSON.parse(JSON.stringify(App.persistableState(ok)));
  const once = Mig.migratePersistedState(saved, now());
  sameJSON(once.loaded.quizStats, saved.quizStats, 'valid kept');
  sameJSON(Mig.migratePersistedState(once.loaded, now()).loaded, once.loaded, 'idempotent');
  for (const bad of [
    { answered: 1, correct: 2, since: null }, { answered: -1, correct: 0, since: null }, { answered: 1.5, correct: 0, since: null },
    { answered: 1, correct: 0 }, { answered: 1, correct: 0, since: 5 }, 'x', null,
  ]) {
    eq(S.isQuizStats(bad), false, `invalid ${JSON.stringify(bad)}`);
    const m = Mig.migratePersistedState({ ...saved, quizStats: bad }, now());
    eq('quizStats' in m.loaded, false, `dropped ${JSON.stringify(bad)}`);
    eq(m.report.invalidFields.includes('quizStats'), true, 'reported');
  }
  const dropped = run(fresh(), { type: 'LOAD_STATE', state: { ...saved, quizStats: 'x' } });
  sameJSON(qs(dropped), { answered: 0, correct: 0, since: dayString(now()) }, 'malformed → since today (the history has quiz answers)');
});

// ─── NR: daily reminder (Sprint 8.5B, §5) ────────────────────────────────────
// The plan is pure: at most one reminder a day, at the chosen local time,
// none on a day already studied, review words first with their real count.
// applyReminderPlan takes the notification API as a parameter, so the
// cancel / schedule bookkeeping runs here against a recording fake.

function reminderModule(): any {
  try { return require('../src/utils/reminderPlan'); } catch (e) { assert(false, `reminderPlan loads: ${String(e).slice(0, 120)}`); }
}
const ON = { enabled: true, hour: 20, minute: 0, prompted: true };
const at = (iso: string) => RealDate.parse(iso);
const localHM = (ms: number) => { const d = new Date(ms); return `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`; };
function planOf(input: Record<string, unknown>): any[] {
  const R = reminderModule();
  return R.planReminders({ now: now(), prefs: ON, lastStudyDate: null, reviewTimes: [], ...input });
}

/** A recording stand-in for the expo-notifications calls the app makes. */
function fakeNotifications(opts: { granted?: boolean; scheduled?: string[]; delay?: number } = {}) {
  const scheduled = new Map<string, any>((opts.scheduled ?? []).map(id => [id, { identifier: id }]));
  const log: string[] = [];
  const wait = () => new Promise(r => setTimeout(r, opts.delay ?? 0));
  return {
    scheduled, log,
    api: {
      getPermissionsAsync: async () => { await wait(); return { status: opts.granted === false ? 'denied' : 'granted' }; },
      getAllScheduledNotificationsAsync: async () => { await wait(); return [...scheduled.values()]; },
      cancelScheduledNotificationAsync: async (id: string) => { await wait(); log.push(`cancel ${id}`); scheduled.delete(id); },
      scheduleNotificationAsync: async (r: any) => {
        await wait();
        log.push(`schedule ${r.identifier}`);
        // iOS replaces a pending request with the same identifier.
        scheduled.set(r.identifier, r);
        return r.identifier;
      },
    },
  };
}

test('NR1 [§5]: reminders are off until the user turns them on', () => {
  const R = reminderModule();
  sameJSON(R.DEFAULT_REMINDER, { enabled: false, hour: 20, minute: 0, prompted: false }, 'default');
  eq(planOf({ prefs: R.DEFAULT_REMINDER }).length, 0, 'off → nothing planned');
  eq(planOf({ prefs: { ...ON, enabled: false } }).length, 0, 'turned off after the prompt → nothing planned');
  sameJSON((fresh() as any).reminder, R.DEFAULT_REMINDER, 'initial state');
});

test('NR2 [§5]: at most one reminder a day, at the chosen local time, for the next three days', () => {
  const plan = planOf({});
  eq(plan.length, 3, 'three days');
  eq(plan.map(p => p.id).join(','), 'ws_reminder_2026-12-03,ws_reminder_2026-12-04,ws_reminder_2026-12-05', 'one id per local day');
  eq(plan.map(p => localHM(p.fireAt)).join(','), '20:00,20:00,20:00', 'at 20:00 local');
  eq(plan[0].fireAt, at('2026-12-03T20:00:00+03:00'), 'today 20:00 Istanbul');
  eq(new Set(plan.map(p => p.id)).size, plan.length, 'no two on one day');
  eq(planOf({ prefs: { ...ON, hour: 9, minute: 30 } }).map(p => localHM(p.fireAt)).join(','), '9:30,9:30', 'a time already passed today waits for tomorrow');
  eq(planOf({ prefs: { ...ON, hour: 9, minute: 30 } })[0].id, 'ws_reminder_2026-12-04', 'first is tomorrow');
});

test('NR3 [§5]: a day already studied gets no reminder; the next days still do', () => {
  const plan = planOf({ lastStudyDate: dayString(now()) });
  eq(plan.map(p => p.id).join(','), 'ws_reminder_2026-12-04,ws_reminder_2026-12-05', 'today skipped');
  // Flying west: the stored study day is one ahead of the clock — still today (isCurrentDay).
  const ahead = planOf({ lastStudyDate: dayString(now(), 1) });
  eq(ahead.some(p => p.id === 'ws_reminder_2026-12-03'), false, 'a study day one ahead counts as today');
  eq(planOf({ lastStudyDate: dayString(now(), -1) }).length, 3, 'studied yesterday → today is still reminded');
  // The reducer side: studying today removes today's reminder from the plan.
  const R = reminderModule();
  const studied = run(fresh(), { type: 'UPDATE_STREAK' } as Action);
  const p2 = R.planReminders({ now: now(), prefs: ON, lastStudyDate: studied.lastStudyDate, reviewTimes: [] });
  eq(p2[0].id, 'ws_reminder_2026-12-04', 'after study the first reminder is tomorrow');
});

test('NR4 [§5]: review words come first, with the real number due at that moment', () => {
  const R = reminderModule();
  // Word 1 due now, word 2 due tomorrow 08:00, word 3 due in a week; word 4 never graded.
  let s = run(fresh(), learn(1), learn(2), learn(3));
  s = withWp(s, 1, { ...wp(s, 1), nextReviewAt: now() - HOUR });
  s = withWp(s, 2, { ...wp(s, 2), nextReviewAt: at('2026-12-04T08:00:00+03:00') });
  s = withWp(s, 3, { ...wp(s, 3), nextReviewAt: now() + 7 * DAY });
  s = withWp(s, 4, { nextReviewAt: 0 }); // seeded by a lesson, never answered
  const vocab = words(1, 2, 3, 4);
  const times = R.reviewTimes(vocab, s.wordProgress);
  eq(times.length, 3, 'only graded words have a review time');
  const plan = R.planReminders({ now: now(), prefs: ON, lastStudyDate: null, reviewTimes: times });
  eq(plan.map(p => `${p.kind}:${p.dueCount}`).join(','), 'review:1,review:2,review:2', 'counts per day');
  for (const p of plan) {
    eq(p.dueCount, Queue.buildReviewQueue(vocab, s.wordProgress, { now: p.fireAt, cap: 5 }).dueCount, `${p.id}: same count Tekrar Et would show`);
    assert(p.body.includes(String(p.dueCount)), `${p.id}: the body says the real count — ${p.body}`);
  }
  const none = R.planReminders({ now: now(), prefs: ON, lastStudyDate: null, reviewTimes: [now() + 30 * DAY] });
  eq(none.map(p => `${p.kind}:${p.dueCount}`).join(','), 'study:0,study:0,study:0', 'nothing due → a plain study reminder');
  assert(!/\d/.test(none[0].title + none[0].body), 'a study reminder states no number');
  // A deleted custom word's progress is not counted.
  eq(R.reviewTimes(words(1), s.wordProgress).length, 1, 'only words still in the vocabulary');
});

test('NR5 [§5]: reminder copy — no urgency, shaming, streak-loss claim or AI promise', () => {
  const R = reminderModule();
  const texts: string[] = [];
  for (const reviewTimes of [[], [now() - HOUR], [now() - HOUR, now() - 2 * HOUR, now() - 3 * HOUR]]) {
    for (const p of R.planReminders({ now: now(), prefs: ON, lastStudyDate: null, reviewTimes })) texts.push(p.title, p.body);
  }
  assert(texts.length >= 6, 'copy collected');
  for (const t of texts) {
    assert(!/!/.test(t), `no exclamation: ${t}`);
    assert(!/seri|tehlike|kaybed|sıfırlan|hemen|son şans|acele|kaçırma|AI|yapay|zeka|cümle/i.test(t), `banned wording: ${t}`);
  }
});

test('NR6 [§5]: local time holds across a DST change and after a time-zone change', () => {
  const R = reminderModule();
  inTZ('Europe/Berlin');
  setNow(at('2027-03-27T10:00:00+01:00')); // Sat; summer time starts Sun 28 Mar 02:00
  const plan = R.planReminders({ now: now(), prefs: ON, lastStudyDate: null, reviewTimes: [] });
  eq(plan.map(p => p.id).join(','), 'ws_reminder_2027-03-27,ws_reminder_2027-03-28,ws_reminder_2027-03-29', 'calendar days');
  eq(plan.map(p => localHM(p.fireAt)).join(','), '20:00,20:00,20:00', '20:00 on both sides of the change');
  eq(plan[1].fireAt - plan[0].fireAt, 23 * HOUR, 'the short day is 23 hours');
  // Re-planned after a move to New York: 20:00 there, not 20:00 Istanbul.
  inTZ('America/New_York');
  setNow(at('2026-12-03T10:00:00-05:00'));
  const ny = R.planReminders({ now: now(), prefs: ON, lastStudyDate: null, reviewTimes: [] });
  eq(ny[0].fireAt, at('2026-12-03T20:00:00-05:00'), 'today 20:00 New York');
});

test('NR7 [§5]: settings — valid times only; kept across restart, migration and reset', () => {
  const R = reminderModule();
  for (const bad of [
    { ...ON, hour: 24 }, { ...ON, hour: -1 }, { ...ON, minute: 60 }, { ...ON, hour: 7.5 },
    { ...ON, enabled: 'yes' }, { enabled: true, hour: 20, minute: 0 }, null, 'x',
  ]) eq(R.isReminderPrefs(bad), false, `invalid ${JSON.stringify(bad)}`);
  eq(R.isReminderPrefs(ON), true, 'valid');
  const s = run(fresh(), act({ type: 'SET_REMINDER', patch: { enabled: true, hour: 9, minute: 0, prompted: true } }));
  sameJSON((s as any).reminder, { enabled: true, hour: 9, minute: 0, prompted: true }, 'set');
  sameJSON((run(s, act({ type: 'SET_REMINDER', patch: { hour: 25 } })) as any).reminder, (s as any).reminder, 'an invalid time is ignored');
  sameJSON((reloadState(s) as any).reminder, (s as any).reminder, 'restart');
  sameJSON((run(s, { type: 'RESET_PROGRESS' }) as any).reminder, (s as any).reminder, 'a progress reset keeps the setting');
  const saved = JSON.parse(JSON.stringify(App.persistableState(s)));
  sameJSON(Mig.migratePersistedState(saved, now()).loaded.reminder, (s as any).reminder, 'migration keeps a valid setting');
  const bad = Mig.migratePersistedState({ ...saved, reminder: { enabled: true, hour: 99, minute: 0, prompted: true } }, now());
  eq('reminder' in bad.loaded, false, 'a malformed setting is dropped');
  const { reminder: _r, ...older } = saved;
  sameJSON((run(fresh(), { type: 'LOAD_STATE', state: older as any }) as any).reminder, R.DEFAULT_REMINDER, 'an older save starts with reminders off');
});

test('NR8 [§5]: the permission is offered once, after the first lesson, never at launch', () => {
  const R = reminderModule();
  eq(R.shouldOfferReminder(R.DEFAULT_REMINDER), true, 'not asked yet');
  eq(R.shouldOfferReminder({ ...R.DEFAULT_REMINDER, prompted: true }), false, 'declined → not again');
  eq(R.shouldOfferReminder(ON), false, 'accepted → not again');
  eq(R.shouldOfferReminder({ ...R.DEFAULT_REMINDER, enabled: true }), false, 'already on (Settings) → not offered');
  const app = fs.readFileSync(path.join(__dirname, '..', 'App.js'), 'utf8');
  eq(/requestPermissionsAsync/.test(app), false, 'App.js does not ask for the permission at launch');
});

test('NR9 [§5]: applying a plan replaces the old reminders — no duplicate, legacy channels gone, others untouched', async () => {
  const R = reminderModule();
  const n = fakeNotifications({ scheduled: ['ws_daily_challenge', 'ws_streak_reminder', 'ws_add_word_reminder', 'ws_sentence_reminder', 'ws_reminder_2026-12-01', 'someone_else'] });
  const plan = planOf({});
  await R.applyReminderPlan(plan, n.api);
  eq([...n.scheduled.keys()].sort().join(','), ['someone_else', ...plan.map(p => p.id)].sort().join(','), 'exactly the plan, plus what is not ours');
  const req = n.scheduled.get('ws_reminder_2026-12-03');
  eq(req.fireAt, plan[0].fireAt, 'fires at the planned moment');
  eq(req.title, plan[0].title, 'title');
  await R.applyReminderPlan(plan, n.api);
  eq(n.scheduled.size, plan.length + 1, 'applying twice adds nothing');
  // After studying today: today's reminder is cancelled, the rest stay.
  await R.applyReminderPlan(planOf({ lastStudyDate: dayString(now()) }), n.api);
  eq(n.scheduled.has('ws_reminder_2026-12-03'), false, 'today cancelled after study');
  eq(n.scheduled.has('ws_reminder_2026-12-04'), true, 'tomorrow kept');
  // Turned off: every reminder of ours is cancelled.
  await R.applyReminderPlan([], n.api);
  eq([...n.scheduled.keys()].join(','), 'someone_else', 'off → none of ours left');
});

test('NR10 [§5]: without the permission nothing is scheduled; concurrent applies end with the last plan', async () => {
  const R = reminderModule();
  const denied = fakeNotifications({ granted: false, scheduled: ['ws_streak_reminder'] });
  await R.applyReminderPlan(planOf({}), denied.api);
  eq(denied.scheduled.size, 0, 'nothing scheduled, the legacy reminder still cancelled');
  const n = fakeNotifications({ delay: 2 });
  const sync = R.createReminderSync(async () => n.api);
  const first = planOf({});
  const second = planOf({ lastStudyDate: dayString(now()) });
  await Promise.all([sync(first), sync(second)]);
  eq([...n.scheduled.keys()].sort().join(','), second.map((p: any) => p.id).sort().join(','), 'the later plan wins');
  // A failing API does not break the next sync.
  let fail = true;
  const flaky = R.createReminderSync(async () => { if (fail) { fail = false; throw new Error('unavailable'); } return n.api; });
  await flaky(first);
  await flaky(first);
  eq(n.scheduled.has('ws_reminder_2026-12-03'), true, 'recovers after a failure');
});

// ─── RS: reset copy and undo (Sprint A, P1-8) ────────────────────────────────

function snapshotModule(): any {
  try { return require('../src/utils/progressSnapshot'); } catch (e) { assert(false, `progressSnapshot loads: ${String(e).slice(0, 120)}`); }
}

/** An in-memory AsyncStorage stand-in; failWrites makes setItem throw, dropWrites loses the value. */
function memoryStorage(seed: Record<string, string> = {}, opts: { failWrites?: boolean; dropWrites?: boolean } = {}) {
  const map = new Map<string, string>(Object.entries(seed));
  return {
    map,
    getItem: async (k: string) => (map.has(k) ? map.get(k)! : null),
    setItem: async (k: string, v: string) => {
      if (opts.failWrites) throw new Error('disk full');
      if (!opts.dropWrites) map.set(k, v);
    },
    removeItem: async (k: string) => { map.delete(k); },
    getAllKeys: async () => [...map.keys()],
  };
}

const RS_PREFIX = '@wordswipe_state_prereset_';

function progressed(): AppState {
  const s = run(fresh(), learn(1), learn(2), wrong(3), quizXp(1), { type: 'UPDATE_STREAK' },
    { type: 'ADD_CUSTOM_WORD', word: word(9001) });
  return { ...s, xp: 422 };
}

test('RS1 [P1-8]: the copy is written before the reset runs, under its own key, and holds the saved progress', async () => {
  const Snap = snapshotModule();
  const store = memoryStorage();
  const s = progressed();
  const order: string[] = [];
  const ok = await Snap.snapshotThen(store, App.persistableState(s), T0, () => {
    order.push(store.map.has(`${RS_PREFIX}${T0}`) ? 'copy-then-apply' : 'apply-without-copy');
  });
  eq(ok, true, 'returns true');
  eq(order.join(), 'copy-then-apply', 'apply runs after the copy exists');
  sameJSON(JSON.parse(store.map.get(`${RS_PREFIX}${T0}`)!), JSON.parse(JSON.stringify(App.persistableState(s))), 'copy = the persisted state');
});

test('RS2 [P1-8]: when the copy cannot be written, nothing is applied', async () => {
  const Snap = snapshotModule();
  for (const store of [memoryStorage({}, { failWrites: true }), memoryStorage({}, { dropWrites: true })]) {
    let applied = false;
    const ok = await Snap.snapshotThen(store, App.persistableState(progressed()), T0, () => { applied = true; });
    eq(ok, false, 'returns false');
    eq(applied, false, 'reset not applied');
  }
});

test('RS3 [P1-8]: only the 3 newest copies are kept; no other key is ever touched', async () => {
  const Snap = snapshotModule();
  const others: Record<string, string> = {
    [App.STORAGE_KEY]: '{"xp":1}',
    [App.BACKUP_KEY]: '{"upgrade":"copy"}',
    [`${App.CORRUPT_KEY_PREFIX}5`]: '{bad',
    [`${RS_PREFIX}notanumber`]: '{"xp":2}',
    '@other_app_key': 'x',
  };
  const store = memoryStorage({ ...others });
  for (let i = 1; i <= 5; i++) await Snap.snapshotThen(store, { xp: i }, T0 + i, () => {});
  const copies = [...store.map.keys()].filter(k => /^@wordswipe_state_prereset_\d+$/.test(k)).sort();
  eq(copies.join(), [3, 4, 5].map(i => `${RS_PREFIX}${T0 + i}`).join(), 'the 3 newest copies');
  for (const [k, v] of Object.entries(others)) eq(store.map.get(k), v, `untouched ${k}`);
});

test('RS4 [P1-8]: the latest readable copy is offered (with its XP); none → null', async () => {
  const Snap = snapshotModule();
  eq(await Snap.latestSnapshot(memoryStorage({ [App.BACKUP_KEY]: '{"xp":5}' })), null, 'no copy → null');
  const store = memoryStorage({
    [`${RS_PREFIX}${T0 + 1}`]: JSON.stringify(App.persistableState(progressed())),
    [`${RS_PREFIX}${T0 + 2}`]: '{"xp": 7, "wordProgress": {',
  });
  const latest = await Snap.latestSnapshot(store);
  eq(latest?.key, `${RS_PREFIX}${T0 + 1}`, 'an unreadable newer copy is skipped');
  eq(latest?.savedAt, T0 + 1, 'savedAt from the key');
  eq(latest?.xp, 422, 'xp');
  eq(await Snap.readSnapshot(store, `${RS_PREFIX}${T0 + 2}`), null, 'unreadable → null');
  eq(await Snap.readSnapshot(memoryStorage({ k: '42' }), 'k'), null, 'not an object → null');
});

test('RS5 [P1-8]: RESTORE_PROGRESS brings back the progress through the load path; what a reset keeps stays as it is now', () => {
  const before = progressed();
  const snap = JSON.parse(JSON.stringify(App.persistableState(before)));
  let after = run(before, { type: 'RESET_PROGRESS' });
  after = run(after,
    act({ type: 'SET_THEME_PREFERENCE', preference: 'dark' }),
    act({ type: 'SET_REMINDER', patch: { enabled: true, hour: 9, minute: 0, prompted: true } }),
    { type: 'SET_PROFILE_NAME', name: 'Ayşe' },
    { type: 'SET_LEVEL', level: 'medium' },
    { type: 'ADD_CUSTOM_WORD', word: word(9002) },
    { type: 'SET_PREMIUM', isPremium: true });
  const r = run(after, act({ type: 'RESTORE_PROGRESS', state: snap }));
  eq(r.xp, 422, 'xp back');
  eq(r.streak, before.streak, 'streak back');
  sameJSON(r.wordProgress, before.wordProgress, 'word progress back');
  eq(r.learnedWordIds.join(), before.learnedWordIds.join(), 'derived learned ids');
  eq(r.difficultWords.join(), before.difficultWords.join(), 'derived difficult ids');
  eq((r as any).themePreference, 'dark', 'theme choice kept');
  eq(r.reminder.hour, 9, 'reminder kept');
  eq(r.profileName, 'Ayşe', 'name kept');
  eq(r.level, 'medium', 'level kept');
  eq(r.isPremium, true, 'subscription state kept (server-owned)');
  eq(r.customWords.map(w => w.id).join(), '9001,9002', 'custom words kept as they are now');
});

test('RS6 [P1-8]: restoring cannot pay a word\'s quiz XP twice the same day or reopen a used free lesson', () => {
  const before = run(fresh(), quizXp(1));
  const snap = JSON.parse(JSON.stringify(App.persistableState(before)));
  const after = run(before, { type: 'RESET_PROGRESS' }, quizXp(2), startLesson('free-base', [5]));
  const r = run(after, act({ type: 'RESTORE_PROGRESS', state: snap }));
  const paid = r.xp;
  eq(run(r, quizXp(2)).xp, paid, 'word 2 already paid today');
  eq(run(r, quizXp(1)).xp, paid, 'word 1 already paid today');
  eq(r.dailyFreeLessonsStarted, 1, 'free lesson used after the reset stays used');
  eq((r as any).activeLesson?.id, 'L1', 'the lesson in progress is kept');
});

test('RS7 [P1-8]: a malformed copy changes nothing; bad entries are dropped by the migration', () => {
  const s = progressed();
  for (const bad of [null, 42, 'x', [1, 2]]) {
    eq(run(s, act({ type: 'RESTORE_PROGRESS', state: bad })), s, `ignored ${JSON.stringify(bad)}`);
  }
  const snap = JSON.parse(JSON.stringify(App.persistableState(s)));
  snap.wordProgress['notanid'] = { garbage: true };
  snap.xp = 'lots';
  const r = run(fresh(), act({ type: 'RESTORE_PROGRESS', state: snap }));
  eq(Object.keys(r.wordProgress).sort().join(), Object.keys(s.wordProgress).sort().join(), 'the bad entry is dropped');
  eq(r.xp, 0, 'an invalid xp is not trusted');
});

test('RS8 [P1-8]: reset → undo: the restore itself is undoable and nothing is lost', async () => {
  const Snap = snapshotModule();
  const store = memoryStorage();
  let s = progressed();
  await Snap.snapshotThen(store, App.persistableState(s), T0, () => { s = run(s, { type: 'RESET_PROGRESS' }); });
  eq(s.xp, 0, 'reset');
  s = run(s, quizXp(7));
  const first = await Snap.latestSnapshot(store);
  const snap = await Snap.readSnapshot(store, first.key);
  await Snap.snapshotThen(store, App.persistableState(s), T0 + 1000, () => { s = run(s, act({ type: 'RESTORE_PROGRESS', state: snap })); });
  eq(s.xp, 422, 'progress back');
  const second = await Snap.latestSnapshot(store);
  eq(second.key, `${RS_PREFIX}${T0 + 1000}`, 'the state replaced by the restore is the newest copy');
  eq(second.xp, 5, 'it holds the progress made after the reset');
});

const rsCopyKeys = (store: { map: Map<string, string> }) =>
  [...store.map.keys()].filter(k => /^@wordswipe_state_prereset_\d/.test(k)).sort();

test('RS9 [review P2]: reset → reset → repeated undos never prune the copy with the most progress', async () => {
  const Snap = snapshotModule();
  const store = memoryStorage({ [`${RS_PREFIX}notanumber`]: '{"xp":9999}' });
  let s = progressed();
  await Snap.snapshotThen(store, App.persistableState(s), T0, () => { s = run(s, { type: 'RESET_PROGRESS' }); });
  await Snap.snapshotThen(store, App.persistableState(s), T0 + 1, () => { s = run(s, quizXp(7)); }, 'reset');
  for (let i = 2; i <= 6; i++) {
    await Snap.snapshotThen(store, { ...App.persistableState(s), xp: i }, T0 + i, () => {}, 'restore');
  }
  const listed = await Snap.listSnapshots(store);
  const best = listed.find((c: any) => c.xp === 422);
  assert(!!best, 'the 422-point copy is still stored and listed');
  eq(best?.savedAt, T0, 'it is the copy taken before the first reset');
  eq(listed.length, Snap.MAX_SNAPSHOTS + 1, 'bounded: the 3 newest + the most valuable older one');
  eq(rsCopyKeys(store).length, Snap.MAX_SNAPSHOTS + 1, 'nothing else left in storage');
  eq(listed.map((c: any) => c.savedAt).join(), [T0 + 6, T0 + 5, T0 + 4, T0].join(), 'newest first');
  eq(store.map.get(`${RS_PREFIX}notanumber`), '{"xp":9999}', 'a foreign key is never touched');
});

test('RS10 [review P2]: no new copy when the state equals the newest copy; the action still runs', async () => {
  const Snap = snapshotModule();
  const store = memoryStorage();
  const state = App.persistableState(progressed());
  await Snap.snapshotThen(store, state, T0, () => {});
  let applied = false;
  const ok = await Snap.snapshotThen(store, JSON.parse(JSON.stringify(state)), T0 + 1, () => { applied = true; }, 'restore');
  eq(ok, true, 'returns true');
  eq(applied, true, 'the action runs');
  eq(rsCopyKeys(store).length, 1, 'no duplicate copy');
  await Snap.snapshotThen(store, { ...state, xp: 1 }, T0 + 2, () => {});
  eq(rsCopyKeys(store).length, 2, 'a different state is copied');
});

test('RS11 [review P2]: a copy records why it was taken; old copies read as taken before a reset', async () => {
  const Snap = snapshotModule();
  const store = memoryStorage({ [`${RS_PREFIX}${T0}`]: '{"xp":422}' });
  await Snap.snapshotThen(store, { xp: 5 }, T0 + 1, () => {}, 'restore');
  await Snap.snapshotThen(store, { xp: 6 }, T0 + 2, () => {});
  const listed = await Snap.listSnapshots(store);
  eq(listed.map((c: any) => `${c.xp}:${c.origin}`).join(), '6:reset,5:restore,422:reset', 'origin per copy');
  eq((await Snap.latestSnapshot(store))?.origin, 'reset', 'latestSnapshot carries the origin too');
  sameJSON(JSON.parse(store.map.get(listed[1].key)!), { xp: 5 }, 'the stored value is the state itself');
});

test('RS12 [review P2]: Settings offers every stored copy by its content, not as "undo the reset"', () => {
  const Snap = snapshotModule();
  const before = Snap.describeSnapshot({ key: 'k', savedAt: T0, xp: 422, origin: 'reset' }, '3 Aralık 14:05');
  // Phase 1 final gate (2026-12-16): the XP value is called "XP".  (Was: "422 puan".)
  eq(before.title, 'Kopyaya Dön · 422 XP', 'title names the content');
  eq(before.subtitle, '3 Aralık 14:05 · sıfırlamadan önce kaydedildi', 'reset copy');
  const undo = Snap.describeSnapshot({ key: 'k', savedAt: T0, xp: 5, origin: 'restore' }, '3 Aralık 14:06');
  eq(undo.subtitle, '3 Aralık 14:06 · geri yüklemeden önce kaydedildi', 'restore copy');
  eq(Snap.describeSnapshot({ key: 'k', savedAt: T0, xp: null, origin: 'reset' }, 'x').title, 'Kopyaya Dön', 'no xp → no number');
  const settings = fs.readFileSync(path.join(__dirname, '..', 'src', 'screens', 'SettingsScreen.tsx'), 'utf8');
  assert(/listSnapshots\(/.test(settings), 'Settings lists the stored copies');
  assert(/describeSnapshot\(/.test(settings), 'rows are labelled by content');
  assert(!/Sıfırlamayı Geri Al/.test(withText(settings)), 'no row or alert still claims to undo the reset');
  assert(/'restore'\)/.test(settings), 'the copy taken before a restore is marked as such');
});

// ─── TH: system / light / dark theme (Sprint A, P2-7) ────────────────────────

test('TH1 [P2-7]: a new user follows the system appearance', () => {
  const s = fresh();
  eq((s as any).themePreference, 'system', 'default preference');
  eq(run(s, act({ type: 'SET_SYSTEM_DARK', dark: true })).darkMode, true, 'system dark → dark');
  eq(run(s, act({ type: 'SET_SYSTEM_DARK', dark: true }), act({ type: 'SET_SYSTEM_DARK', dark: false })).darkMode, false, 'system light → light');
});

test('TH2 [P2-7]: an explicit Light / Dark choice wins over the system; an unknown value is ignored', () => {
  const sysDark = run(fresh(), act({ type: 'SET_SYSTEM_DARK', dark: true }));
  eq(run(sysDark, act({ type: 'SET_THEME_PREFERENCE', preference: 'light' })).darkMode, false, 'light while the system is dark');
  const dark = run(fresh(), act({ type: 'SET_THEME_PREFERENCE', preference: 'dark' }));
  eq(dark.darkMode, true, 'dark while the system is light');
  eq(run(dark, act({ type: 'SET_SYSTEM_DARK', dark: false })).darkMode, true, 'a system change does not override the choice');
  eq((run(dark, act({ type: 'SET_THEME_PREFERENCE', preference: 'purple' })) as any).themePreference, 'dark', 'unknown preference ignored');
  eq(run(dark, act({ type: 'SET_THEME_PREFERENCE', preference: 'system' })).darkMode, false, 'back to the (light) system');
});

test('TH3 [P2-7]: an older save — darkMode true → Dark; false or missing → System', () => {
  const v1 = fixture('progress-v1.json');
  eq(v1.darkMode, true, 'fixture premise');
  const sysDark = run(fresh(), act({ type: 'SET_SYSTEM_DARK', dark: true }));
  const fromTrue = run(fresh(), { type: 'LOAD_STATE', state: v1 });
  eq((fromTrue as any).themePreference, 'dark', 'saved true → dark');
  eq(fromTrue.darkMode, true, 'dark even when the system is light');
  const fromFalse = run(sysDark, { type: 'LOAD_STATE', state: { ...v1, darkMode: false } });
  eq((fromFalse as any).themePreference, 'system', 'saved false → system');
  eq(fromFalse.darkMode, true, 'follows the (dark) system');
  const { darkMode: _d, ...missing } = v1;
  eq((run(fresh(), { type: 'LOAD_STATE', state: missing }) as any).themePreference, 'system', 'missing → system');
});

test('TH4 [P2-7]: the preference is validated, persisted, idempotent and kept by a reset', () => {
  const s = run(fresh(), act({ type: 'SET_THEME_PREFERENCE', preference: 'light' }), act({ type: 'SET_SYSTEM_DARK', dark: true }));
  const saved = JSON.parse(JSON.stringify(App.persistableState(s)));
  eq(saved.themePreference, 'light', 'persisted');
  eq('systemDark' in saved, false, 'the system appearance is not persisted');
  const once = Mig.migratePersistedState(saved, now());
  eq(once.loaded.themePreference, 'light', 'migration keeps a valid value');
  sameJSON(Mig.migratePersistedState(once.loaded, now()).loaded, once.loaded, 'idempotent');
  const bad = Mig.migratePersistedState({ ...saved, themePreference: 'purple', darkMode: true }, now());
  eq('themePreference' in bad.loaded, false, 'an invalid value is dropped');
  assert(bad.report.invalidFields.includes('themePreference'), 'and reported');
  eq((reloadState(s) as any).themePreference, 'light', 'restart keeps it');
  const reset = run(s, { type: 'RESET_PROGRESS' });
  eq((reset as any).themePreference, 'light', 'reset keeps it');
  eq(reset.darkMode, false, 'and the effective appearance');
});

// ─── FL: daily free allowance — 2 lessons, shared across levels (Sprint A, C1/C3)
//
// A free user gets FREE_DAILY_LESSONS lessons of FREE_SESSION_CAP new words a
// day, counted when a lesson starts (a paused lesson holds its right), shared
// by every level.  The daily goal counts finished lessons, so a lesson with a
// mistake still completes it.  Rules: src/utils/dailyAllowance.ts.

function allowanceModule(): any {
  try { return require('../src/utils/dailyAllowance'); }
  catch (e) { throw new Error(`src/utils/dailyAllowance loads: ${String(e).slice(0, 120)}`); }
}
const freeUsed = (s: AppState) => (s as any).dailyFreeLessonsStarted;
const twoFreeLessons = (s: AppState) =>
  run(s, startLesson('free-base', [1, 2]), finishLesson(), startLesson('free-base', [3, 4], 'L2'), finishLesson('L2'));

test('FL1 [C1]: each free lesson started counts — two a day; Premium and bonus lessons use no free lesson', () => {
  eq(allowanceModule().FREE_DAILY_LESSONS, 2, 'two free lessons a day');
  const one = run(fresh(), startLesson('free-base', [1, 2]));
  eq(freeUsed(one), 1, 'counted when it starts');
  eq(freeUsed(twoFreeLessons(fresh())), 2, 'second lesson counted');
  eq(freeUsed(run({ ...fresh(), isPremium: true }, startLesson('premium', [1]))), 0, 'Premium');
  eq(freeUsed(run(fresh(), startLesson('free-bonus', [1]))), 0, 'the bonus lesson has its own flag');
});

test('FL2 [C1, P2-2]: changing level hands out no extra free lesson and no extra bonus lesson', () => {
  let s = twoFreeLessons({ ...fresh(), level: 'easy' });
  s = run(s, { type: 'CLAIM_LESSON_BONUS' }, startLesson('free-bonus', [5], 'L3'), finishLesson('L3'));
  s = run(s, { type: 'SET_LEVEL', level: 'medium' }, { type: 'SET_LEVEL', level: 'hard' });
  eq(s.level, 'hard', 'level changed');
  eq(freeUsed(s), 2, 'free lessons stay used');
  eq(s.dailyBonusSessionStarted, true, 'bonus lesson stays used');
  eq(allowanceModule().lessonLocked(s), true, 'Home stays locked for new lessons');
});

test('FL3 [C1]: the count belongs to the day — restart keeps it; midnight, next-day start and a stale state reset it', () => {
  const s = twoFreeLessons(fresh());
  eq(freeUsed(reloadState(s)), 2, 'same-day restart keeps it');
  advance(DAY);
  eq(freeUsed(run(s, { type: 'CHECK_NEW_DAY' })), 0, 'midnight with the app open');
  eq(freeUsed(reloadState(s)), 0, 'cold start the next day');
  eq(freeUsed(run(s, startLesson('free-base', [5], 'L3'))), 1, 'stale state: the day rolls first, then the lesson counts');
});

test('FL4 [C1]: migration — the old one-lesson flag becomes a count (same day true → 1); bad counts are dropped', () => {
  const old = { xp: 10, todayDate: dayString(now()), dailyBaseSessionStarted: true };
  const m = Mig.migratePersistedState(old, now());
  eq((m.loaded as any).dailyFreeLessonsStarted, 1, 'true → 1');
  sameJSON(Mig.migratePersistedState(m.loaded, now()).loaded, m.loaded, 'idempotent');
  eq((Mig.migratePersistedState({ ...old, dailyBaseSessionStarted: false }, now()).loaded as any).dailyFreeLessonsStarted ?? 0, 0, 'false → 0');
  eq((Mig.migratePersistedState({ ...old, dailyFreeLessonsStarted: 2 }, now()).loaded as any).dailyFreeLessonsStarted, 2, 'a saved count wins');
  eq(freeUsed(run(fresh(), { type: 'LOAD_STATE', state: old as any })), 1, 'same day: one free lesson used');
  const bad = Mig.migratePersistedState({ dailyFreeLessonsStarted: 'two' }, now());
  eq(bad.report.invalidFields.includes('dailyFreeLessonsStarted'), true, 'a non-count is reported');
  eq('dailyFreeLessonsStarted' in bad.loaded, false, 'and dropped');
  advance(DAY);
  eq(freeUsed(run(fresh(), { type: 'LOAD_STATE', state: old as any })), 0, 'a save from an earlier day: fresh count');
});

test('FL5 [C1]: undoing a reset cannot reopen a free lesson — the higher count wins', () => {
  const before = twoFreeLessons(fresh());
  const snap2 = JSON.parse(JSON.stringify(App.persistableState(before)));
  // A reset keeps today's count (FL10), so "now 1" is a state that started one lesson.
  const after = run(fresh(), startLesson('free-base', [5], 'L3'));
  eq(freeUsed(run(after, act({ type: 'RESTORE_PROGRESS', state: snap2 }))), 2, 'copy 2, now 1 → 2');
  const snap1 = JSON.parse(JSON.stringify(App.persistableState(run(fresh(), startLesson('free-base', [1]), finishLesson()))));
  eq(freeUsed(run(twoFreeLessons(fresh()), act({ type: 'RESTORE_PROGRESS', state: snap1 }))), 2, 'copy 1, now 2 → 2');
});

test('FL6 [C1/C2]: the lesson gate and the rewarded +5 offer', () => {
  const A = allowanceModule();
  const st = (p: Record<string, unknown>) => ({
    isPremium: false, dailyFreeLessonsStarted: 0, dailyLessonBonusClaimed: false,
    dailyBonusSessionStarted: false, firstSessionComplete: true, ...p,
  });
  eq(A.lessonLocked(st({ dailyFreeLessonsStarted: 0 })), false, '0 used → open');
  eq(A.lessonLocked(st({ dailyFreeLessonsStarted: 1 })), false, '1 used → the second lesson is open');
  eq(A.lessonLocked(st({ dailyFreeLessonsStarted: 2 })), true, '2 used → locked');
  eq(A.lessonLocked(st({ dailyFreeLessonsStarted: 2, dailyLessonBonusClaimed: true })), false, 'claimed +5 → the bonus lesson opens');
  eq(A.lessonLocked(st({ dailyFreeLessonsStarted: 2, dailyLessonBonusClaimed: true, dailyBonusSessionStarted: true })), true, 'bonus lesson used → locked');
  eq(A.lessonLocked(st({ isPremium: true, dailyFreeLessonsStarted: 9 })), false, 'Premium is never locked');
  eq(A.bonusWordsActive(st({ dailyLessonBonusClaimed: true })), true, 'claimed, not started → active');
  eq(A.canOfferLessonBonus(st({ dailyFreeLessonsStarted: 1 })), false, 'not while a free lesson is left');
  eq(A.canOfferLessonBonus(st({ dailyFreeLessonsStarted: 2 })), true, 'after both free lessons');
  eq(A.canOfferLessonBonus(st({ dailyFreeLessonsStarted: 2, firstSessionComplete: false })), false, 'never in the first session');
  eq(A.canOfferLessonBonus(st({ dailyFreeLessonsStarted: 2, dailyLessonBonusClaimed: true })), false, 'once a day');
  eq(A.canOfferLessonBonus(st({ dailyFreeLessonsStarted: 2, isPremium: true })), false, 'not on Home for Premium');
});

test('FL7 [C3, P2-1]: the daily goal counts finished lessons — a lesson with a mistake still counts', () => {
  const A = allowanceModule();
  const goal = (s: AppState) => { const g = A.dailyGoal(s); return `${g.done}/${g.target}/${g.complete}`; };
  let s = run(fresh(), startLesson('free-base', [1, 2, 3, 4, 5]), learn(1), learn(2), learn(3), learn(4), wrong(5), finishLesson());
  eq(goal(s), '1/2/false', 'one of two free lessons, 4 of 5 first-attempt right');
  s = run(s, startLesson('free-base', [6, 7], 'L2'), wrong(6), wrong(7), finishLesson('L2'));
  eq(goal(s), '2/2/true', 'two finished lessons, mistakes and all → complete');
  eq(goal(run(s, { type: 'CLAIM_LESSON_BONUS' }, startLesson('free-bonus', [8], 'L3'), finishLesson('L3'))), '2/2/true', 'never past the target');
  eq(goal(run(fresh(), startLesson('free-base', [1]), learn(1))), '0/2/false', 'a lesson counts when it is finished');
  eq(goal(run(fresh(), startLesson('free-base', [1]), finishLesson('other'))), '0/2/false', 'another lesson id counts nothing');
  eq(goal(run({ ...fresh(), isPremium: true }, startLesson('premium', [1]), wrong(1), finishLesson())), '1/1/true', 'Premium: one finished lesson');
  eq(goal(reloadState(s)), '2/2/true', 'kept across a restart');
  advance(DAY);
  eq(goal(run(s, { type: 'CHECK_NEW_DAY' })), '0/2/false', 'a new day starts at 0');
});

test('FL8 [C3, H3]: Home\'s main button is always a learning action — never Premium', () => {
  const A = allowanceModule();
  const p = (x: Record<string, unknown>) => A.homePrimary({
    hasActiveLesson: false, reviewMode: 'none', canStartLesson: false, difficultCount: 0, learnedCount: 0, ...x,
  });
  eq(p({ hasActiveLesson: true, reviewMode: 'due', canStartLesson: true }), 'resume', 'a paused lesson first');
  eq(p({ reviewMode: 'due', canStartLesson: true }), 'review', 'then due reviews');
  eq(p({ canStartLesson: true, reviewMode: 'practice' }), 'lesson', 'then a new lesson');
  eq(p({ reviewMode: 'practice', difficultCount: 2, learnedCount: 3 }), 'practice', 'lessons used → free practice');
  eq(p({ difficultCount: 2, learnedCount: 3 }), 'difficult', 'then difficult words');
  eq(p({ learnedCount: 3 }), 'sentence', 'then Cümle Kur');
  eq(p({}), 'none', 'nothing to do → no main button');
  const learning = new Set(['resume', 'review', 'lesson', 'practice', 'difficult', 'sentence', 'none']);
  for (const hasActiveLesson of [false, true]) for (const reviewMode of ['none', 'due', 'practice'])
    for (const canStartLesson of [false, true]) for (const difficultCount of [0, 2]) for (const learnedCount of [0, 3]) {
      const r = p({ hasActiveLesson, reviewMode, canStartLesson, difficultCount, learnedCount });
      assert(learning.has(r), `${JSON.stringify({ hasActiveLesson, reviewMode, canStartLesson, difficultCount, learnedCount })} → ${r}`);
    }
});

// ─── GR: GoalRing — the daily lesson goal as ring segments (UI/UX 2.0 Faz 0) ──
//
// Owner decision 2026-12-10: the ring counts FINISHED lessons (0/2, 1/2, 2/2);
// first-attempt-correct words stay a separate metric.  utils/goalRing turns the
// raw count into what the ring draws and what VoiceOver reads.

function goalRingModule(): any {
  try { return require('../src/utils/goalRing'); }
  catch (e) { throw new Error(`src/utils/goalRing loads: ${String(e).slice(0, 120)}`); }
}
const ring = (completed: number, target: number) => {
  const m = goalRingModule().goalRingModel({ completed, target });
  return `${m.done}/${m.target}/${m.extra}/${m.complete}`;
};

test('GR1: a segment fills per finished lesson; the goal completes at the target', () => {
  eq(ring(0, 2), '0/2/0/false', 'no lesson finished');
  eq(ring(1, 2), '1/2/0/false', 'one of two');
  eq(ring(2, 2), '2/2/0/true', 'both → complete');
  eq(ring(0, 1), '0/1/0/false', 'a one-lesson goal');
  eq(ring(1, 1), '1/1/0/true', 'its lesson finished → complete');
});

test('GR2: lessons past the target fill no extra segment and are kept as extra', () => {
  eq(ring(3, 2), '2/2/1/true', 'a bonus lesson after both free lessons');
  eq(ring(4, 1), '1/1/3/true', 'more lessons than a one-lesson goal');
});

test('GR3: invalid input draws a safe ring, never a broken one', () => {
  eq(ring(-1, 2), '0/2/0/false', 'negative count → nothing finished');
  eq(ring(NaN, 2), '0/2/0/false', 'NaN count');
  eq(ring(Infinity, 2), '0/2/0/false', 'infinite count is not a real count');
  eq(ring(1.7, 2), '1/2/0/false', 'a part lesson is not a lesson');
  // Faz 4: an invalid goal never completes (it used to be clamped to 1, so one
  // lesson showed "tamam" and the gold frame), and a goal past four segments
  // keeps its real size (it used to complete at the fourth lesson).
  eq(ring(1, 0), '1/0/0/false', 'zero target → no goal, never complete');
  eq(ring(0, -3), '0/0/0/false', 'negative target → no goal');
  eq(ring(3, NaN), '3/0/0/false', 'NaN target → no goal, the real count kept');
  eq(ring(2, 2.5), '2/0/0/false', 'a fractional target is not a lesson goal');
  eq(ring(1, 9), '1/9/0/false', 'a goal past four segments keeps its real size');
});

// Faz 4: the real goal and the segments drawn are separate.
const drawn = (completed: number, target: number) => {
  const m = goalRingModule().goalRingModel({ completed, target });
  return `${m.filled}/${m.segments}`;
};

test('GR6: the drawn segments never claim more than the real goal', () => {
  eq(drawn(1, 2), '1/2', 'one segment per lesson up to four');
  eq(drawn(4, 4), '4/4', 'four of four');
  eq(drawn(4, 5), '3/4', 'four of five: three of four segments, not a full ring');
  eq(ring(4, 5), '4/5/0/false', 'four of five is not complete');
  eq(ring(5, 5), '5/5/0/true', 'five of five completes');
  eq(drawn(5, 5), '4/4', 'complete fills every segment');
  eq(drawn(8, 9), '3/4', 'eight of nine still leaves a segment open');
  eq(drawn(1, 0), '0/1', 'no goal → one empty segment');
  eq(drawn(3, 2), '2/2', 'past the goal: every segment, nothing extra drawn');
});

test('GR7: past the goal the real count is kept and read out', () => {
  const G = goalRingModule();
  const m = G.goalRingModel({ completed: 3, target: 1 });
  eq(`${m.extra}/${m.extraLabel}`, '2/+2', 'Premium 3 of 1 → +2');
  eq(G.goalRingModel({ completed: 2, target: 2 }).extraLabel, null, 'at the goal: no +N');
  eq(m.accessibilityValue, 'Hedef tamam, 3 ders tamamlandı', 'VoiceOver says the real count');
  eq(G.goalRingModel({ completed: 1, target: 0 }).accessibilityValue,
    'Günlük hedef bilinmiyor, bugün 1 ders tamamlandı', 'no goal → no "tamam", the real count');
  eq(G.goalRingModel({ completed: 4, target: 5 }).accessibilityValue, '5 dersten 4 tanesi tamamlandı', 'goal past four segments');
});

test('GR4: VoiceOver reads the lesson count in Turkish, with no colour needed', () => {
  const G = goalRingModule();
  const v = (completed: number, target: number) => G.goalRingModel({ completed, target }).accessibilityValue;
  eq(G.goalRingLabel(), 'Günlük ders hedefi', 'label');
  eq(v(0, 2), '2 dersten hiçbiri henüz tamamlanmadı', '0/2');
  eq(v(1, 2), '2 dersten 1 tanesi tamamlandı', '1/2');
  eq(v(2, 2), 'Hedef tamam, 2 ders tamamlandı', '2/2');
  eq(v(3, 2), 'Hedef tamam, 3 ders tamamlandı', 'past the target: the real count');
  eq(v(0, 1), 'Bugünkü ders henüz tamamlanmadı', '0/1');
  eq(v(1, 1), 'Hedef tamam, 1 ders tamamlandı', '1/1');
});

test('GR5: fed from AppState, a started lesson is not a finished one', () => {
  const A = allowanceModule();
  const fromState = (s: AppState) => ring((s as any).dailyLessonsCompleted, A.dailyGoal(s).target);
  let s = run(fresh(), startLesson('free-base', [1, 2]));
  eq(fromState(s), '0/2/0/false', 'started, not finished');
  s = run(s, learn(1), wrong(2), finishLesson());
  eq(fromState(s), '1/2/0/false', 'finished with a mistake → one segment');
  s = run(s, finishLesson());
  eq(fromState(s), '1/2/0/false', 'the same lesson finished twice counts once');
  s = run(s, startLesson('free-base', [3], 'L2'), finishLesson('L2'));
  eq(fromState(s), '2/2/0/true', 'second lesson → complete');
  s = run(s, { type: 'CLAIM_LESSON_BONUS' }, startLesson('free-bonus', [4], 'L3'), finishLesson('L3'));
  eq(fromState(s), '2/2/1/true', 'the bonus lesson is extra, not a third segment');
  eq(fromState(reloadState(s)), '2/2/1/true', 'kept across a restart');
  advance(DAY);
  eq(fromState(run(s, { type: 'CHECK_NEW_DAY' })), '0/2/0/false', 'a new day starts empty');
});

test('GR8: Home feeds the ring the real count — Premium 0/1, 1/1, over; free 0/2, 1/2, 2/2, over', () => {
  const A = allowanceModule();
  const home = (s: AppState) => {
    const m = goalRingModule().goalRingModel({ completed: (s as any).dailyLessonsCompleted, target: A.dailyGoal(s).target });
    return `${m.done}/${m.target}/${m.extraLabel ?? '-'}/${m.complete}`;
  };
  let p = run(fresh(), act({ type: 'SET_PREMIUM', isPremium: true }));
  eq(home(p), '0/1/-/false', 'Premium 0/1');
  p = run(p, startLesson('premium', [1]), finishLesson());
  eq(home(p), '1/1/-/true', 'Premium 1/1');
  p = run(p, startLesson('premium', [2], 'L2'), finishLesson('L2'), startLesson('premium', [3], 'L3'), finishLesson('L3'));
  eq(home(p), '1/1/+2/true', 'Premium three lessons → 1/1 +2 (dailyGoal() alone says 1/1)');
  let f = fresh();
  eq(home(f), '0/2/-/false', 'free 0/2');
  f = run(f, startLesson('free-base', [1]), finishLesson());
  eq(home(f), '1/2/-/false', 'free 1/2');
  f = run(f, startLesson('free-base', [2], 'L2'), finishLesson('L2'));
  eq(home(f), '2/2/-/true', 'free 2/2');
  f = run(f, { type: 'CLAIM_LESSON_BONUS' }, startLesson('free-bonus', [3], 'L3'), finishLesson('L3'));
  eq(home(f), '2/2/+1/true', 'free + bonus → 2/2 +1');
});

// ─── Phase 1.1 stabilization (WordSwipe Global, 2026-12-16) ─────────────────
// Product decisions: a finished card session, quiz or Word Match round is a
// study day (once per calendar day, through UPDATE_STREAK); any of the three
// ends the first session; free My Words sessions walk the whole collection;
// Profile shows only what is measured.
const scr = (f: string) => fs.readFileSync(path.join(__dirname, '..', 'src', f), 'utf8')
  .replace(/\{\/\*[\s\S]*?\*\/\}/g, '').replace(/\/\/.*$/gm, '');
// Phase 2: user-facing text lives in src/i18n/strings.ts.  A source assertion on
// a Turkish literal becomes: the source uses that key, tr[key] is the original
// literal, and en[key] exists.
const STR = require('../src/i18n/strings') as typeof import('../src/i18n/strings');
const usesKey = (src: string, key: string, trText: string, label: string): void => {
  assert(src.includes(`'${key}'`), `${label}: source uses t('${key}')`);
  eq((STR.STRING_TABLES.tr as Record<string, string>)[key], trText, `${label}: tr[${key}]`);
  assert(((STR.STRING_TABLES.en as Record<string, string>)[key] ?? '').length > 0, `${label}: en[${key}] exists`);
};
// A source plus the Turkish text of every table key it names: a "the screen
// never says X" assertion keeps its force after the copy moved out of the file.
const withText = (src: string): string =>
  src + '\n' + Object.entries(STR.STRING_TABLES.tr).filter(([k]) => src.includes(`'${k}'`)).map(([, v]) => v).join('\n');
const activity = () => require('../src/utils/studyActivity');
const practice = () => require('../src/utils/practiceQuiz');

test('SA1: a card session is study when the deck was finished or at least five cards were met', () => {
  const { cardSessionIsStudy, MIN_ACTIVITY_CARDS } = activity();
  eq(MIN_ACTIVITY_CARDS, 5, 'threshold');
  const cases: [number, number, boolean][] = [[0, 5, false], [1, 5, false], [4, 5, false], [5, 5, true], [4, 10, false], [5, 10, true], [3, 3, true], [1, 1, true], [0, 0, false]];
  for (const [seen, deck, want] of cases) eq(cardSessionIsStudy(seen, deck), want, `${seen} of ${deck}`);
});

test('SA2: cards, Word Match and Quiz on one day move the streak once; the next day once more', () => {
  setNow(T0);
  let s = run({ ...fresh(), streak: 2, lastStudyDate: dayString(now(), -1) }, { type: 'UPDATE_STREAK' });
  s = run(s, { type: 'UPDATE_STREAK' }, { type: 'UPDATE_STREAK' });
  eq(s.streak, 3, 'same day: once');
  advance(DAY);
  s = run(s, { type: 'CHECK_NEW_DAY' }, { type: 'UPDATE_STREAK' });
  eq(s.streak, 4, 'next day');
  setNow(T0);
});

test('SA3: study at 23:59 and at 00:01 are two days, across a reload; the week strip shows both', () => {
  const late = RealDate.parse('2026-12-03T23:59:00+03:00');
  setNow(late);
  let s = run({ ...fresh(), streak: 0, lastStudyDate: null }, { type: 'UPDATE_STREAK' });
  eq(s.streak, 1, 'first day');
  setNow(late + 2 * 60_000);
  s = run(fresh(), { type: 'LOAD_STATE', state: JSON.parse(JSON.stringify(App.persistableState(s))) });
  eq(s.streak, 1, 'reloaded after midnight');
  s = run(s, { type: 'UPDATE_STREAK' });
  eq(s.streak, 2, 'new calendar day');
  const days = weekModule().weekStripModel({ now: now(), streak: s.streak, lastStudyDate: s.lastStudyDate }).days;
  eq(days.slice(-2).map((d: any) => d.state).join(), 'done,done', 'week strip');
  setNow(T0);
});

test('SA4: Flashcard and Word Match record the study day at completion, nowhere else', () => {
  const fc = scr('screens/FlashcardScreen.tsx');
  const finish = fc.slice(fc.indexOf('const finishLesson'), fc.indexOf('const openSummaryQuiz'));
  assert(/const counts = cardSessionIsStudy\(seenWords\.length, words\.length\);\s*if \(counts\) dispatch\(\{ type: 'UPDATE_STREAK' \}\)/.test(finish), 'card summary records the day when the session counts');
  eq((fc.match(/UPDATE_STREAK/g) ?? []).length, 1, 'Flashcard: one place');
  const wm = scr('screens/WordMatchScreen.tsx');
  const round = wm.slice(wm.indexOf('const finishRound'), wm.indexOf('const statusOf'));
  assert(/recordedRef\.current = roundId;[\s\S]*dispatch\(\{ type: 'UPDATE_STREAK' \}\)/.test(round), 'a completed round records the day, once per round');
  eq((wm.match(/UPDATE_STREAK/g) ?? []).length, 1, 'Word Match: one place');
});

test('FS1: leaving a card summary or a finished match ends the first session; going on to its quiz does not', () => {
  const Ad = require('../src/utils/adPolicy');
  eq(Ad.cardsSummaryExitEndsFirstSession('home'), true, 'home');
  eq(Ad.cardsSummaryExitEndsFirstSession('more'), false, 'more cards: the next summary ends it (no ad consent mid-deck)');
  eq(Ad.cardsSummaryExitEndsFirstSession('quiz'), false, 'quiz: Results ends it');
  eq(Ad.matchExitEndsFirstSession(0), false, 'no round finished');
  eq(Ad.matchExitEndsFirstSession(1), true, 'a round finished');
});

test('FS2: the wiring — only after a finished session, and no ad, reminder or Premium prompt in it', () => {
  const fc = scr('screens/FlashcardScreen.tsx');
  assert(/cardsSummaryExitEndsFirstSession\(summaryExitRef\.current\)\) dispatch\(\{ type: 'COMPLETE_FIRST_SESSION' \}\)/.test(fc), 'Flashcard: on leaving the summary');
  const wm = scr('screens/WordMatchScreen.tsx');
  assert(/matchExitEndsFirstSession\(roundsDoneRef\.current\)\) dispatch\(\{ type: 'COMPLETE_FIRST_SESSION' \}\)/.test(wm), 'Word Match: on leaving after a finished round');
  for (const [name, src] of [['Flashcard', fc], ['Word Match', wm]] as const) {
    assert(!/requestReminderPermission|useInterstitialAd|BannerAd|navigate\('Premium'\)/.test(src), `${name}: no ad, reminder prompt or Premium in the session`);
  }
});

test('ST1: studied words = graded in a quiz or shown as a card; orphan ids ignored; never below met', () => {
  const M = metrics();
  const s = run(fresh(), learn(1), act({ type: 'FINISH_CARDS', words: words(1, 2) }));
  const vocab = words(1, 2, 3);
  eq(M.countStudied(vocab, s.wordProgress, (s as any).cardsSeenWordIds), 2, 'word 1 (quiz + card), word 2 (card)');
  eq(M.countStudied(words(1), s.wordProgress, [2, 99]), 1, 'ids outside the vocabulary');
  eq(M.countStudied(vocab, s.wordProgress, []), M.countMet(vocab, s.wordProgress), 'a save with no card record: equals met');
});

test('ST2: Profile shows only measured numbers — no daily lesson goal, stages or Zorlu', () => {
  const stats = scr('screens/StatsScreen.tsx');
  assert(!/Günlük hedef|dailyGoal\(|StageBadge|STAGE_ORDER|Zorlu| ders\b/.test(withText(stats)), 'old lesson-model copy');
  assert(/countStudied\(/.test(stats) && /quizStatsRate\(/.test(stats), 'studied words and real quiz accuracy');
  assert(/countStudied\(/.test(scr('screens/HomeScreen.tsx')), 'Home counts the same studied words');
  const strings = scr('i18n/strings.ts');
  assert(!/ilerlemeye sayılmaz/.test(strings), 'the card summary no longer says cards do not count');
});

test('CR1: free My Words sessions walk the whole collection before any word repeats', () => {
  let s: AppState = { ...fresh(), customWords: words(...range(1, 25)).map(w => ({ ...w, source: 'custom' })) as Word[] };
  const sessions: string[] = [];
  for (let i = 0; i < 3; i++) {
    const pick: Word[] = practice().pickCustomSession(s.customWords, (s as any).customRotation, 10);
    sessions.push(pick.map(w => w.id).join());
    s = run(s, act({ type: 'MARK_CUSTOM_PRACTICED', wordIds: pick.map(w => w.id) }));
  }
  eq(sessions.join(' | '), `${range(1, 10).join()} | ${range(11, 20).join()} | 21,22,23,24,25,1,2,3,4,5`, 'sessions');
});

test('CR2: an added word comes next; deleted and edited words do not break the rotation', () => {
  let s: AppState = { ...fresh(), customWords: words(...range(1, 12)).map(w => ({ ...w, source: 'custom' })) as Word[] };
  const pick = (st: AppState, cap = 5): number[] => practice().pickCustomSession(st.customWords, (st as any).customRotation, cap).map((w: Word) => w.id);
  s = run(s, act({ type: 'MARK_CUSTOM_PRACTICED', wordIds: pick(s) }));
  s = run(s, { type: 'ADD_CUSTOM_WORD', word: word(13, { source: 'custom' }) },
    act({ type: 'DELETE_CUSTOM_WORD', wordId: 6 }),
    act({ type: 'UPDATE_CUSTOM_WORD', wordId: 7, word: 'renamed', translation: 'yeni' }));
  eq(pick(s).join(), '7,8,9,10,11', 'deleted 6 gone, edited 7 keeps its place');
  eq(practice().pickCustomSession([...s.customWords].reverse(), (s as any).customRotation, 5).map((w: Word) => w.id)[0], 13, 'newest-first list: the added word leads');
});

test('CR3: the rotation survives a reload; an old save loads as []; a reset clears it and keeps the words', () => {
  const s = run({ ...fresh(), customWords: words(1, 2).map(w => ({ ...w, source: 'custom' })) as Word[] }, act({ type: 'MARK_CUSTOM_PRACTICED', wordIds: [2, 1] }));
  const back = run(fresh(), { type: 'LOAD_STATE', state: JSON.parse(JSON.stringify(App.persistableState(s))) });
  eq(((back as any).customRotation ?? []).join(), '2,1', 'reloaded');
  const { customRotation: _drop, ...old } = App.persistableState(s) as any;
  eq(((run(fresh(), { type: 'LOAD_STATE', state: JSON.parse(JSON.stringify(old)) }) as any).customRotation ?? null)?.length, 0, 'legacy → []');
  const reset = run(s, { type: 'RESET_PROGRESS' });
  eq(((reset as any).customRotation).length, 0, 'reset clears the rotation');
  eq(reset.customWords.length, 2, 'words kept');
});

test('CR4: My Words starts Kartlar and Quiz from the rotation; Premium still takes every word', () => {
  const mw = scr('screens/MyWordsScreen.tsx');
  assert(/pickCustomSession\(sorted, state\.customRotation, sessionCap\)/.test(mw), 'rotation pick');
  assert(/MARK_CUSTOM_PRACTICED/.test(mw), 'rotation advances');
  assert(!/sorted\.slice\(0, sessionCap\)/.test(mw), 'no fixed first-N slice');
  assert(/isPremium \? sorted\.length : Math\.min\(sorted\.length, QUIZ_SIZE\)/.test(mw), 'Premium cap unchanged');
  assert(!/LEVEL_BADGE|'Orta'/.test(mw), 'no made-up level badge on personal words');
});

test('P11a: "Yeni Quiz" explains a short pool; only a Home quiz replays as a general quiz', () => {
  const res = scr('screens/ResultsScreen.tsx');
  const h = res.slice(res.indexOf('const handleNewQuiz'), res.indexOf('const leavingRef'));
  assert(/words\.length < 4\) \{\s*Alert\.alert\(t\('quiz\.notEnough'\), t\('quiz\.notEnoughBody'\), \[\{ text: t\('common\.ok'\) \}\]\)/.test(h), 'an alert with an OK button, not a silent no-op');
  usesKey(h, 'common.ok', 'Tamam', 'the alert button reads Tamam');
  assert(/replay: route\?\.params\?\.source === 'practice' \? 'quiz' : undefined/.test(scr('screens/QuizScreen.tsx')), 'a My Words quiz never replays as a general one');
});

test('P11b: copy follows the real configuration; the reset says what happens to Word Match', () => {
  const prem = scr('screens/PremiumScreen.tsx');
  assert(!/\b(5|10) kelime|8, 10, 15 ve 20/.test(withText(prem)), 'no hard-coded sizes in Premium');
  assert(/FREE_SESSION_CAP/.test(prem) && /QUIZ_SIZE/.test(prem), 'Premium reads the caps');
  const set = scr('screens/SettingsScreen.tsx');
  assert(!/8, 10, 15 ve 20/.test(withText(set)), 'no hard-coded sizes in Settings');
  const reset = set.slice(set.indexOf('const handleReset'), set.indexOf("dispatch({ type: 'RESET_PROGRESS' })"));
  assert(!/ders hakları|zorlandığın/.test(reset), 'no lesson rights or Zorlu wording');
  assert(/settings\.resetBody1/.test(reset) && /settings\.resetBody2/.test(reset), 'the reset alert is built from the body keys');
  const T = STR.STRING_TABLES.tr as Record<string, string>;
  assert(/Eşleştir/.test(T['settings.resetBody2']), 'Word Match record is mentioned');
  assert(!/ders hakları|zorlandığın/.test(T['settings.resetBody1'] + T['settings.resetBody2'] + T['settings.resetBody3'] + T['settings.resetBody4']), 'no lesson rights or Zorlu wording in the alert text');
});

test('P11c: no third-party dictionary call from Flashcard; AddWord keeps Kaydet reachable', () => {
  assert(!/wordEnrichment|prefetchEnrichments/.test(scr('screens/FlashcardScreen.tsx')), 'Flashcard sends no word to dictionaryapi.dev');
  const aw = scr('screens/AddWordScreen.tsx');
  assert(/keyboardDismissMode="interactive"/.test(aw), 'drag dismisses the keyboard');
  assert(/submitBehavior="blurAndSubmit"/.test(aw), 'return on the example closes the keyboard');
});

// Device QA 2026-12-16: leaving the card summary with "Ana sayfaya dön" did
// not end the first session.  React Navigation 7's navigate() goes back to an
// earlier route only with { pop: true } (routers StackRouter, NAVIGATE); a bare
// navigate('Main') PUSHES a second Main, so the card screen stays mounted under
// it — its unmount cleanup never runs and the stack grows every session.
test('P11e: the card screen goes home by popping back to Main, not by pushing a new Main', () => {
  const fc = scr('screens/FlashcardScreen.tsx');
  assert(!/navigation\.navigate\('Main'\)/.test(fc), 'no navigate(\'Main\') (pushes a new Main in v7)');
  eq((fc.match(/navigation\.popTo\('Main'\)/g) ?? []).length, 3, 'summary, empty deck and exit modal pop back to Main');
});

// Device QA 2026-12-16: a personal word's card showed "Orta" — the level the
// add form stores by default, not one the user chose; the list badge was
// already removed (CR4), the card chip carried the same claim.
test('P11f: the card shows no level chip for a personal word', () => {
  const fc = scr('screens/FlashcardScreen.tsx');
  assert(/\{word\.source !== 'custom' \? \(\s*<View style=\{\[styles\.chip[\s\S]{0,200}\{levelLabelOf\(word\.level\)\}/.test(fc), 'level chip only for built-in words');
});

// Device QA 2026-12-16 (accessibility extra large): Profile's two tiles cut
// "Toplam puan" — the text column had no flexShrink, so it overflowed its tile.
test('P11g: Profile metric text wraps inside its tile and the tiles stack at large text', () => {
  const st = scr('screens/StatsScreen.tsx');
  eq((st.match(/<View style=\{styles\.metricText\}>/g) ?? []).length, 2, 'both tiles use the shrinking text column');
  assert(/metricText: \{ flexShrink: 1 \}/.test(st), 'metricText shrinks');
  // Shrinking alone broke words mid-word ("Çalışm-a"); at large text the two
  // tiles stack, as My Words' buttons do (COMPACT_FONT_SCALE 1.35).
  assert(/const \{ fontScale \} = useWindowDimensions\(\);/.test(st), 'reads the font scale');
  assert(/<View style=\{fontScale >= COMPACT_FONT_SCALE \? styles\.metricColumn : styles\.metricRow\}>/.test(st), 'tiles stack at large text');
  assert(/const COMPACT_FONT_SCALE = 1\.35;/.test(st) && /metricColumn: \{ gap: spacing\.sm, marginTop: spacing\.xs \}/.test(st), 'stacked layout');
});

// ─── P12: Phase 1 final gate (2026-12-16) ────────────────────────────────────
//
// P11e fixed the card screen; Results and Quiz still left with replace('Main'),
// which in React Navigation 7 replaces only the top route — the Main below
// stays, so every quiz → Results → Devam Et added one more Main to the stack.
// The rule is now by category: a session screen never pushes or replaces
// Main; it pops back to the one Main (whose tab state is the tab the session
// started from).  LevelSelection (first launch: no Main below it yet) and
// Settings' reset (rebuilds the whole stack) are the only other ways in.
test('P12a: no session screen pushes or replaces Main — they pop back to it', () => {
  const dir = path.join(__dirname, '..', 'src', 'screens');
  const offenders: string[] = [];
  for (const f of fs.readdirSync(dir).filter(n => n.endsWith('.tsx'))) {
    if (f === 'LevelSelectionScreen.tsx') continue;
    const s = scr(`screens/${f}`);
    if (/navigation\.(replace|push)\('Main'/.test(s)) offenders.push(`${f}: replace/push`);
    // Home is Main's own tab: its navigate('Main', …) is the no-tab-callback fallback.
    if (f !== 'HomeScreen.tsx' && /navigation\.navigate\('Main'/.test(s)) offenders.push(`${f}: navigate`);
  }
  eq(offenders.join('; '), '', 'screens that add a Main');
  eq((scr('screens/ResultsScreen.tsx').match(/navigation\.popTo\('Main'\)/g) ?? []).length, 1, 'Results: Devam Et pops back to Main');
  eq((scr('screens/QuizScreen.tsx').match(/navigation\.popTo\('Main'\)/g) ?? []).length, 1, 'Quiz: the exit dialog pops back to Main');
  // popTo keeps the existing Main and its tab, so a My Words quiz returns to
  // My Words without a param; the param it used to carry is gone everywhere.
  const nav = scr('navigation/AppNavigator.tsx') + scr('screens/MyWordsScreen.tsx') + scr('screens/QuizScreen.tsx');
  assert(!/exitTarget/.test(nav), 'no exitTarget param left');
});

test('P12b: Results ends the first session on leaving, also through popTo', () => {
  const res = scr('screens/ResultsScreen.tsx');
  // The unmount cleanup is what ends the first session: popTo unmounts Results
  // like replace did, so the cleanup must still be the only place it happens.
  assert(/return \(\) => \{ if \(resultsExitEndsFirstSession\(exitRef\.current\)\) dispatch\(\{ type: 'COMPLETE_FIRST_SESSION' \}\); \};/.test(res), 'cleanup dispatches COMPLETE_FIRST_SESSION');
  const leave = res.slice(res.indexOf('const handleNewLesson'), res.indexOf('const handleRetryWrong'));
  assert(leave.indexOf('await showInterstitial()') >= 0 && leave.indexOf('await showInterstitial()') < leave.indexOf("navigation.popTo('Main')"), 'the ad break (if any) comes before leaving');
});

// The reminder offer used to pop over Results from the second session on and
// interrupt the moment of success.  Results offers nothing now; the reminder
// stays a choice in Settings (on/off and time), with its permission request
// there — no new automatic permission flow anywhere.
test('P12c: Results makes no automatic reminder offer; Settings still manages the reminder', () => {
  const res = scr('screens/ResultsScreen.tsx');
  assert(!/shouldOfferReminderAfterSession|requestReminderPermission|Günlük hatırlatma|SET_REMINDER/.test(withText(res)), 'no reminder prompt on Results');
  const set = scr('screens/SettingsScreen.tsx');
  assert(/const permission = await requestReminderPermission\(\);/.test(set) && /type: 'SET_REMINDER', patch: \{ enabled: true, prompted: true \}/.test(set), 'Settings turns it on with the permission');
  const offenders = fs.readdirSync(path.join(__dirname, '..', 'src', 'screens'))
    .filter(f => f !== 'SettingsScreen.tsx' && /requestReminderPermission/.test(scr(`screens/${f}`)));
  eq(offenders.join(), '', 'no other screen asks for the notification permission');
  // Review nit: the screen scan alone would miss a hook or service asking on
  // its own.  The OS prompt is requested in exactly two places: the reminder
  // helper and Settings' user-tapped test notification.
  const walk = (d: string): string[] => fs.readdirSync(d, { withFileTypes: true })
    .flatMap(e => e.isDirectory() ? walk(path.join(d, e.name)) : /\.(tsx?|js)$/.test(e.name) ? [path.join(d, e.name)] : []);
  const srcDir = path.join(__dirname, '..', 'src');
  const askers = walk(srcDir).filter(f => /requestPermissionsAsync\(/.test(scr(path.relative(srcDir, f)))).map(f => path.relative(srcDir, f)).sort();
  eq(askers.join(), 'screens/SettingsScreen.tsx,services/streakNotification.ts', 'only Settings and the reminder helper request the notification permission');
});

// The XP total was "XP" on Home and "puan" on Profile, Results and in Quiz —
// one value, two names.  The product owner chose "XP" (2026-12-16).  Every
// place that shows this value says XP.  Word Hunt's "puan" is a different
// value (a puzzle score) and keeps its name; Sentence Builder is off (AI
// features off in Global) and is not part of this pass.
test('P12d: the XP value is called XP wherever Phase 1 shows it', () => {
  const files = [
    'screens/HomeScreen.tsx', 'screens/StatsScreen.tsx', 'screens/ResultsScreen.tsx', 'screens/QuizScreen.tsx',
    'screens/SettingsScreen.tsx', 'screens/FlashcardScreen.tsx', 'components/XPPopup.tsx',
    'utils/quizFeedback.ts', 'utils/progressSnapshot.ts',
  ];
  const offenders = files.filter(f => /[Pp]uan/.test(scr(f)));
  eq(offenders.join(', '), '', 'files that still call XP "puan"');
  const strings = scr('i18n/strings.ts');
  assert(/'home\.xpA11y': 'Toplam XP: \{n\}'/.test(strings) && /'home\.xpA11y': 'Total XP: \{n\}'/.test(strings), 'Home tile is read as "Toplam XP" / "Total XP"');
  assert(!/'summary\.note': '[^']*([Pp]uan|[Pp]oints)/.test(strings), 'card summary note says XP');
  const T = STR.STRING_TABLES.tr as Record<string, string>;
  eq(T['common.xpValue'], '{n} XP', 'common.xpValue is "N XP"');
  assert(/<Text style=\{\[styles\.metricValue, \{ color: theme\.text \}\]\}>\{t\('common\.xpValue', \{ n: state\.xp \}\)\}<\/Text>/.test(scr('screens/StatsScreen.tsx')), 'Profile tile: "N XP"');
  assert(/\{t\('common\.xpValue', \{ n: sessionXp \}\)\}<\/Text>/.test(scr('screens/ResultsScreen.tsx')), 'Results: "N XP"');
  assert(/\+\{amount\} XP<\/Text>/.test(scr('components/XPPopup.tsx')), 'Quiz bubble: "+N XP"');
});

// Phase 1.1 left the streak card with a three-sentence paragraph.  Same
// meaning, shorter: what counts as a study day, where XP comes from, and
// that neither measures English level.  Studied stays "çalıştığın", never
// "öğrendiğin" (glossary WM8).
test('P12e: Profile notes are short and keep their meaning', () => {
  const st = scr('screens/StatsScreen.tsx');
  usesKey(st, 'stats.note', STR.STRING_TABLES.tr['stats.note'], 'the streak note comes from the table');
  assert(/<Text style=\{\[styles\.note, \{ color: theme\.textSecondary \}\]\}>\s*\{t\('stats\.note'\)\}\s*<\/Text>/.test(st), 'the streak note is rendered');
  const streak = STR.STRING_TABLES.tr['stats.note'];
  assert(streak.length > 0 && streak.length <= 150, `streak note ≤ 150 chars (is ${streak.length}): ${streak}`);
  for (const must of ['Kart', 'Quiz', 'Eşleştir', 'XP yalnızca', 'ilk denemede', 'seviyeni']) assert(streak.includes(must), `streak note keeps "${must}"`);
  assert(!/öğren(ilen|diğin)|pekiştir/i.test(withText(st)), 'no learned/consolidated claim');
  assert(!/tekrar denemeler dahil değildir/.test(st + Object.values(STR.STRING_TABLES.tr).join('\n')), 'first-attempt note is the short one');
});

// Device/simulator QA: with the keyboard up the bottom Kaydet sat under it on
// small screens.  An always-visible header Kaydet (iOS navigation-bar save,
// as Kelimelerim's header "Ekle") runs the same handleSave — validation and
// the duplicate check included; the bottom button stays.  No field selects
// its text on focus (a tap must never prime the meaning for deletion).
test('P12f: AddWord can be saved with the keyboard up; fields never select-all on focus', () => {
  const aw = scr('screens/AddWordScreen.tsx');
  const header = aw.slice(aw.indexOf('<ScreenHeader'), aw.indexOf('<ScrollView'));
  assert(/right=\{[\s\S]*<Button[\s\S]*title=\{t\('addWord\.save'\)\}[\s\S]*onPress=\{handleSave\}/.test(header), 'header Kaydet runs handleSave');
  assert(/maxFontSizeMultiplier=\{1\.5\}/.test(header), 'header action is capped like bar chrome');
  eq((aw.match(/onPress=\{handleSave\}/g) ?? []).length, 2, 'header and bottom Kaydet');
  assert(!/selectTextOnFocus|clearTextOnFocus|selection=/.test(aw), 'no select-all / clear on focus');
  assert(/keyboardDismissMode="interactive"/.test(aw) && /submitBehavior="blurAndSubmit"/.test(aw), 'drag and Return still dismiss the keyboard');
});

// The header ✓ / ✗ count first attempts only (tallyAnswer, Policy A): a retry
// turns its option green but does not move ✓.  The pills now say so to
// VoiceOver, and the wiring that keeps a retry or a re-ask from scoring is
// pinned here (the pure rules are in quiz-test P/T/F).
test('P12g: Quiz header counts first attempts and says so; retries and re-asks are not scored', () => {
  const qz = scr('screens/QuizScreen.tsx');
  assert(/accessibilityLabel=\{t\('quiz\.firstTry', \{ correct: tally\.correct, wrong: tally\.incorrect \}\)\}/.test(qz), 'header pills read as first-attempt counts');
  usesKey(qz, 'quiz.firstTry', 'İlk denemede: {correct} doğru, {wrong} yanlış', 'first-attempt pill label');
  assert(/computeAnswerXp\(\{ isFirstAttempt: isFirstAttempt && graded,/.test(qz), 'XP and combo only for a graded first attempt');
  assert(/const graded = !q\.reask;/.test(qz), 'a re-ask is not graded');
  eq((qz.match(/commitTally\(tallyAnswer\(tallyRef\.current, \{ wordId: q\.word\.id, graded, isFirstAttempt, correct: (true|false) \}\)\)/g) ?? []).length, 2, 'both taps go through tallyAnswer');
  assert(/if \(score\.newStreak !== null\) setStreak\(score\.newStreak\);/.test(qz), 'a retry leaves the combo alone');
  assert(/valueText=\{t\('quiz\.questionOf', \{ n: currentQ \+ 1, total: questions\.length \}\)\}/.test(qz), 'progress counts questions (re-asks included), not the score');
  usesKey(qz, 'quiz.questionOf', 'Soru {n} / {total}', 'progress value text');
});

// Simulator QA (final gate): editing "bridge", the first tap on the meaning
// field selected all of "köprü" (iOS "No Replacements Found") and one typed
// letter replaced it.  No selectTextOnFocus exists: iOS spell-check had
// underlined the Turkish word, and a tap on an underlined word selects it.
// The English field (a correctly spelled word) only got a caret.  Both
// fields switch spell-check off explicitly (it did not follow autoCorrect).
test('P12h: AddWord fields have no spell-check, so a tap never selects the meaning', () => {
  const aw = scr('screens/AddWordScreen.tsx');
  // Adapted 2026-12-16 (Phase 2): the meaning label names its language
  // (t('addWord.meaning', { lang })), so the label is matched by its key.
  // Same intent: both fields have spell-check off.
  for (const key of ['addWord.en', 'addWord.meaning']) {
    const at = aw.indexOf(`accessibilityLabel={t('${key}'`);
    assert(at >= 0, `${key}: field found`);
    const field = aw.slice(aw.lastIndexOf('<TextInput', at), at);
    assert(/spellCheck=\{false\}/.test(field), `${key}: spellCheck off`);
  }
});

// Simulator QA (final gate) at accessibility-extra-large: Profile's word rows
// pushed the value ("%…") past the card edge — the label did not shrink;
// Results broke "tamamlandı" and "kazanılan" mid-word.  The label now wraps
// beside its value, and the Results heading and XP row are capped like the
// app's other bar-like text (≤ 1.6).
test('P12i: large text — Profile values stay in the card, Results words do not break mid-word', () => {
  const st = scr('screens/StatsScreen.tsx');
  assert(/  label: \{ \.\.\.typography\.body, fontSize: 15, flexShrink: 1 \},/.test(st), 'Profile row label wraps');
  const res = scr('screens/ResultsScreen.tsx');
  assert(/<Text style=\{\[styles\.heading, \{ color: theme\.text \}\]\} accessibilityRole="header" maxFontSizeMultiplier=\{1\.6\}>/.test(res), 'Results heading capped');
  assert(/<Text maxFontSizeMultiplier=\{1\.6\} style=\{\[styles\.xpLabel, \{ color: theme\.text \}\]\}>\{t\('results\.xpLabel'\)\}<\/Text>/.test(res)
    && /<Text maxFontSizeMultiplier=\{1\.6\} style=\{\[styles\.xpValue, \{ color: theme\.text \}\]\}>\{t\('common\.xpValue', \{ n: sessionXp \}\)\}<\/Text>/.test(res), 'Results XP row capped');
  usesKey(res, 'results.xpLabel', 'Bu testte kazanılan', 'Results XP label');
});

test('P11d: award recovery asks the server only for Premium with real pending attempts', () => {
  eq(Reward && require('../src/utils/sentenceAwardLedger').attemptsToRecover([], Date.now()).length, 0, 'nothing pending → nothing asked');
  const hook = scr('hooks/useSubscription.ts');
  const body = hook.slice(hook.indexOf('export function useSentenceAwardRecovery'));
  const guard = body.indexOf('if (asked.length === 0) return;');
  assert(guard > 0 && guard < body.indexOf('recoverSentenceAwards('), 'no request without pending attempts');
  assert(body.indexOf('if (!s.isPremium') < guard, 'Premium only');
});

// ─── WS: WeekStrip v1 — the last seven days from streak + lastStudyDate ─────
//
// No new field (studyDays is Faz 5).  The run lastStudyDate − (streak − 1) …
// lastStudyDate was studied for sure; every other day is unknown, never
// "missed": a backup restore can move lastStudyDate back, so a gap is no proof.

function weekModule(): any {
  try { return require('../src/utils/weekStrip'); }
  catch (e) { throw new Error(`src/utils/weekStrip loads: ${String(e).slice(0, 120)}`); }
}
const studyDay = (off: number) => require('../src/utils/srs').dayString(now(), off);
const weekOf = (streak: number, last: unknown) =>
  weekModule().weekStripModel({ now: now(), streak, lastStudyDate: last });
const week = (streak: number, last: unknown) => weekOf(streak, last).days.map((d: any) => d.state[0]).join('');

test('WS1: the study run is done, today is pending or done, every other day is unknown', () => {
  setNow(T0);
  eq(week(0, null), 'uuuuuut', 'new user: six unknown days, today pending');
  eq(week(3, studyDay(-1)), 'uuudddt', '3-day run ending yesterday');
  eq(week(4, studyDay(0)), 'uuudddd', 'run of four ending today: today done');
  eq(week(0, studyDay(-3)), 'uuuduut', 'a lapsed streak: its last study day is still known');
  eq(week(12, studyDay(0)), 'ddddddd', 'a run longer than the strip fills it');
  eq(week(0, studyDay(-10)), 'uuuuuut', 'last study day before the strip: nothing known inside it');
  eq(week(2, studyDay(1)), 'uuuuudd', 'one day ahead (zone tolerance) counts as today');
  eq(week(5, 'not a date'), 'uuuuuut', 'an unreadable date claims nothing');
  eq(week(3, null), 'uuuuuut', 'a streak with no study day claims nothing');
  eq(week(NaN, studyDay(0)), 'uuuuuud', 'a broken streak number still knows today');
});

test('WS2: labels are Turkish weekdays in order, today last', () => {
  setNow(new Date(2026, 11, 13, 10).getTime()); // a Sunday
  const m = weekOf(0, null);
  eq(m.days.map((d: any) => d.label).join(' '), 'Pt Sa Ça Pe Cu Ct Pz', 'Mon … Sun');
  eq(m.days.length, 7, 'seven days');
  eq(m.days[6].isToday && m.days.filter((d: any) => d.isToday).length === 1, true, 'only the last day is today');
  setNow(T0);
});

test('WS3: VoiceOver reads one Turkish summary, not seven days', () => {
  setNow(T0);
  const a11y = (streak: number, last: unknown) => weekOf(streak, last).accessibilityValue;
  eq(a11y(3, studyDay(-1)), 'Son 7 günde 3 gün çalıştığın biliniyor. Bugün henüz çalışmadın.', 'run ending yesterday');
  eq(a11y(4, studyDay(0)), 'Son 7 günde 4 gün çalıştığın biliniyor. Bugün çalıştın.', 'run ending today');
  eq(a11y(0, null), 'Son 7 gün için çalışma kaydı yok. Bugün henüz çalışmadın.', 'nothing known');
  eq(a11y(12, studyDay(0)), 'Son 7 günün hepsinde çalıştın.', 'all seven');
});

test('WS4: fed from AppState — a finished quiz marks today, a lapsed streak keeps its last day', () => {
  setNow(T0);
  const fromState = (s: AppState) => week(s.streak, s.lastStudyDate);
  let s = run(fresh(), act({ type: 'UPDATE_STREAK' }));
  eq(fromState(s), 'uuuuuud', 'studied today');
  advance(DAY); s = run(s, act({ type: 'UPDATE_STREAK' }));
  eq(fromState(s), 'uuuuudd', 'two days in a row');
  advance(3 * DAY); s = run(s, { type: 'CHECK_NEW_DAY' });
  eq(s.streak, 0, 'the streak lapsed');
  eq(fromState(s), 'uuuduut', 'lapsed: the last study day is known, the run length is not');
  eq(fromState(reloadState(s)), 'uuuduut', 'the same after a restart');
  setNow(T0);
});

// ─── GF: goal feedback on Home — only a real, seen lesson finish animates ───
//
// In session only (no goalCelebratedDay, Faz 5).  Home remembers what it
// showed when it lost focus; QuizScreen marks a real lesson finish; on focus
// the ring animates from the shown value only if exactly that one finish
// happened, and celebrates only when it crossed the real goal.

function feedbackModule(): any {
  try { return require('../src/utils/goalFeedback'); }
  catch (e) { throw new Error(`src/utils/goalFeedback loads: ${String(e).slice(0, 120)}`); }
}
const decide = (shown: { day: string; count: number } | null, focus: { day: string; count: number; target: number }, finishedDay: string | null) => {
  const r = feedbackModule().goalFeedback({ shown, focus, finishedDay });
  return `${r.animateFrom ?? '-'}/${r.celebrate}`;
};

test('GF1: a real lesson finish animates from what Home showed; crossing the goal celebrates', () => {
  const D = 'Sun Dec 13 2026';
  eq(decide({ day: D, count: 0 }, { day: D, count: 1, target: 2 }, D), '0/false', 'free 0 → 1: a segment fills, no celebration');
  eq(decide({ day: D, count: 1 }, { day: D, count: 2, target: 2 }, D), '1/true', 'free 1 → 2: goal reached');
  eq(decide({ day: D, count: 0 }, { day: D, count: 1, target: 1 }, D), '0/true', 'Premium 0 → 1');
  eq(decide({ day: D, count: 2 }, { day: D, count: 3, target: 2 }, D), '2/false', 'bonus past the goal: no second celebration');
});

test('GF2: no fake feedback — restore, day change, first mount, stale or double changes', () => {
  const D = 'Sun Dec 13 2026', Y = 'Sat Dec 12 2026';
  eq(decide({ day: D, count: 1 }, { day: D, count: 2, target: 2 }, null), '-/false', 'count rose with no lesson finish (backup restore)');
  eq(decide({ day: D, count: 0 }, { day: D, count: 2, target: 2 }, D), '-/false', 'rose by two: not one seen finish');
  eq(decide({ day: Y, count: 1 }, { day: D, count: 1, target: 2 }, D), '-/false', 'the day changed while away');
  eq(decide({ day: D, count: 1 }, { day: D, count: 2, target: 2 }, Y), '-/false', 'a finish marked on another day');
  eq(decide(null, { day: D, count: 2, target: 2 }, D), '-/false', 'Home never showed a value');
  eq(decide({ day: D, count: 2 }, { day: D, count: 2, target: 2 }, null), '-/false', 'refocus with nothing new');
  eq(decide({ day: D, count: 1 }, { day: D, count: 2, target: 0 }, D), '1/false', 'no valid goal: the fill may move, never a celebration');
});

test('GF3: a lesson finish is taken once', () => {
  const F = feedbackModule();
  F.takeLessonFinished();
  eq(F.takeLessonFinished(), null, 'nothing pending');
  F.markLessonFinished('Sun Dec 13 2026');
  eq(F.takeLessonFinished(), 'Sun Dec 13 2026', 'taken');
  eq(F.takeLessonFinished(), null, 'gone after one take: remount or refocus cannot replay it');
});

// Results' "Devam Et" replaces the route with a new Main, so Home comes back
// as a NEW mount: what it showed must outlive the component (in memory only).
test('GF4: what Home showed survives a remount; a peek does not use up the finish', () => {
  const F = feedbackModule();
  const D = 'Sun Dec 13 2026';
  F.takeLessonFinished();
  F.rememberShownGoal({ day: D, count: 0 });
  F.markLessonFinished(D);
  const focus = { day: D, count: 1, target: 2 };
  // The new mount draws its first frame from a peek, then decides with a take.
  const first = F.goalFeedback({ shown: F.lastShownGoal(), focus, finishedDay: F.peekLessonFinished() });
  eq(String(first.animateFrom), '0', 'the new mount starts the ring at what the old Home showed');
  const taken = F.goalFeedback({ shown: F.lastShownGoal(), focus, finishedDay: F.takeLessonFinished() });
  eq(`${taken.animateFrom}/${taken.celebrate}`, '0/false', 'the peek left the finish for the decision');
  F.rememberShownGoal({ day: D, count: 1 });
  const again = F.goalFeedback({ shown: F.lastShownGoal(), focus, finishedDay: F.peekLessonFinished() });
  eq(String(again.animateFrom), 'null', 'a second remount: nothing to replay');
});

// Home's goal feedback as a pure step (homeGoalStep): focus / blur / data /
// inView (the stack's entrance fade ended).  HomeScreen only applies the
// outputs: `remember` → rememberShownGoal, `cheer` → haptic + announcement.
const GD = 'Sun Dec 13 2026', GN = 'Mon Dec 14 2026';
function homeVisit(start: any, events: any[]) {
  const F = feedbackModule();
  let state = start, cheers = 0, shown: any = null;
  for (const e of events) {
    const r = F.homeGoalStep(state, e);
    state = r.state;
    if (r.cheer) cheers++;
    if (r.remember) shown = r.remember;
  }
  return { state, cheers, shown };
}
const homeStart = (shown: any, count: number, target: number, finishedDay: string | null) =>
  feedbackModule().homeGoalInit({ shown, day: GD, count, target, finishedDay });
const homeFocus = (shown: any, count: number, target: number, finishedDay: string | null, reduceMotion = false) =>
  ({ type: 'focus', day: GD, count, target, finishedDay, shown, reduceMotion });

test('GF5: a day change while the panel shows ends the celebration', () => {
  const shown = { day: GD, count: 1 };
  const v = homeVisit(homeStart(shown, 2, 2, GD), [homeFocus(shown, 2, 2, GD), { type: 'inView', day: GD, count: 2 }]);
  eq(v.state.celebrating, true, 'precondition: the goal was just reached');
  eq(homeVisit(v.state, [{ type: 'data', day: GD, count: 2, target: 2 }]).state.celebrating, true, 'same day: the panel stays');
  const midnight = homeVisit(v.state, [{ type: 'data', day: GN, count: 0, target: 2 }]);
  eq(midnight.state.celebrating, false, 'new day at 0/2: no panel saying today\'s goal is done');
});

test('GF6: the haptic fires once, when the panel can be seen', () => {
  const shown = { day: GD, count: 1 };
  const start = homeStart(shown, 2, 2, GD);
  const atFocus = homeVisit(start, [homeFocus(shown, 2, 2, GD)]);
  eq(atFocus.cheers, 0, 'focus during the entrance fade: the panel is not visible yet');
  const seen = homeVisit(atFocus.state, [{ type: 'inView', day: GD, count: 2 }, { type: 'inView', day: GD, count: 2 }]);
  eq(seen.cheers, 1, 'fade ends (transitionEnd, then the backup timer): exactly one');
  const left = homeVisit(atFocus.state, [{ type: 'blur' }, { type: 'inView', day: GD, count: 2 }]);
  eq(left.cheers, 0, 'left before the panel was seen: no haptic for nothing');
});

test('GF7: leaving before the fill is seen keeps the next real goal crossing', () => {
  // Free 0 → 1, the user leaves during the fade; then lesson 2 finishes.
  const s0 = { day: GD, count: 0 };
  const away = homeVisit(homeStart(s0, 1, 2, GD), [homeFocus(s0, 1, 2, GD), { type: 'blur' }]);
  eq(JSON.stringify(away.shown), JSON.stringify({ day: GD, count: 1 }), 'the baseline is the real count, not the unshown 0');
  const back = homeVisit(away.state, [homeFocus(away.shown, 2, 2, GD), { type: 'inView', day: GD, count: 2 }]);
  eq(back.state.celebrating, true, 'lesson 2 crosses the goal: celebrated');
  eq(back.cheers, 1, 'one haptic');
});

test('GF8: Reduce Motion shows the reached goal at once, not 1.2 s later', () => {
  const shown = { day: GD, count: 1 };
  const v = homeVisit(homeStart(shown, 2, 2, GD), [homeFocus(shown, 2, 2, GD, true)]);
  eq(v.state.ring.count, 2, 'the ring is full next to the static panel');
  eq(v.state.celebrating, true, 'the panel shows');
  eq(v.cheers, 1, 'the panel is in place: the haptic fires now');
  eq(homeVisit(v.state, [{ type: 'inView', day: GD, count: 2 }]).cheers, 0, 'the fade ending later does not repeat it');
});

test('GF10: a goal that rises past today\'s count ends the celebration', () => {
  // Premium 0 → 1 celebrates; Premium then ends and the goal is 2 lessons.
  const shown = { day: GD, count: 0 };
  const v = homeVisit(homeStart(shown, 1, 1, GD), [homeFocus(shown, 1, 1, GD), { type: 'inView', day: GD, count: 1 }]);
  eq(v.state.celebrating, true, 'precondition: Premium goal reached');
  const risen = homeVisit(v.state, [{ type: 'data', day: GD, count: 1, target: 2 }]);
  eq(risen.state.celebrating, false, '1/2: no "Bugünkü hedefin tamam"');
  eq(risen.state.ring.count, 1, 'the ring shows the real count');
  // The same change while the cheer still waits for the fade: no late cheer.
  const waiting = homeVisit(homeStart(shown, 1, 1, GD), [homeFocus(shown, 1, 1, GD), { type: 'data', day: GD, count: 1, target: 2 }, { type: 'inView', day: GD, count: 1 }]);
  eq(`${waiting.state.celebrating}/${waiting.cheers}`, 'false/0', 'the waiting cheer is cancelled');
  // The other way (becoming Premium at 1/2 → 1/1) is a data change, not a finish.
  const s1 = { day: GD, count: 1 };
  const upgraded = homeVisit(homeStart(s1, 1, 2, null), [homeFocus(s1, 1, 2, null), { type: 'inView', day: GD, count: 1 }, { type: 'data', day: GD, count: 1, target: 1 }]);
  eq(`${upgraded.state.celebrating}/${upgraded.cheers}`, 'false/0', 'a Premium switch alone never celebrates');
});

test('GF9: a data update during the fade keeps the waiting fill', () => {
  const shown = { day: GD, count: 1 };
  const v = homeVisit(homeStart(shown, 2, 2, GD), [homeFocus(shown, 2, 2, GD), { type: 'data', day: GD, count: 2, target: 2 }]);
  eq(v.state.ring.count, 1, 'still drawing what Home showed, so the fill has somewhere to start');
  const seen = homeVisit(v.state, [{ type: 'inView', day: GD, count: 2 }]);
  eq(`${seen.state.ring.count}/${seen.state.ring.animate}`, '2/true', 'the fade ends: 1 → 2 fills');
});

// Home's plan card said "Bugünkü derslerin tamam" as soon as the gate locked,
// but the gate counts STARTED lessons: with the last free lesson paused it
// claimed a finish that had not happened.
test('HP1: today\'s free lessons are "done" only when none is left half-way', () => {
  const A = allowanceModule();
  const first = run(fresh(), startLesson('free-base', [1], 'L1'), finishLesson('L1'));
  const paused = run(first, startLesson('free-base', [2], 'L2'));
  eq(A.lessonLocked(paused), true, 'precondition: the second start locks the gate');
  eq(A.freeLessonsDone(paused), false, 'the second lesson is paused: not done');
  eq(A.freeLessonsDone(run(paused, finishLesson('L2'))), true, 'finished: done');
  eq(A.freeLessonsDone(first), false, 'one of two: not done');
  eq(A.freeLessonsDone({ ...run(paused, finishLesson('L2')), isPremium: true }), false, 'Premium has no free-lesson limit');
});

// The gate counts STARTED lessons; a discarded (unrecoverable) lesson leaves
// the right used but the lesson unfinished.  "Done" needs real finishes.
test('HP2: rights used up is not "done": a discarded lesson does not finish the day', () => {
  const A = allowanceModule();
  const first = run(fresh(), startLesson('free-base', [1], 'L1'), finishLesson('L1'));
  const discarded = run(first, startLesson('free-base', [2], 'L2'), act({ type: 'DISCARD_LESSON', id: 'L2' }));
  eq(A.lessonLocked(discarded), true, 'precondition: both rights are used');
  eq(discarded.activeLesson, null, 'precondition: nothing to resume');
  eq(A.freeLessonsDone(discarded), false, 'one lesson finished: not "Bugünkü derslerin tamam"');
  eq(discarded.dailyFreeLessonsStarted, 2, 'no right handed back');
});

// Home's Premium row appears after today's free goal is really finished.
test('HP3: the Home Premium row waits for the finished free goal', () => {
  const A = allowanceModule();
  const done1 = { ...run(fresh(), startLesson('free-base', [1], 'L1'), finishLesson('L1')), firstSessionComplete: true };
  const paused = run(done1, startLesson('free-base', [2], 'L2'));
  eq(A.homePremiumRow(paused), false, 'second lesson only started (paused): keep learning first');
  eq(A.homePremiumRow(run(paused, act({ type: 'DISCARD_LESSON', id: 'L2' }))), false, 'rights used, goal not reached');
  const done2 = run(paused, finishLesson('L2'));
  eq(A.homePremiumRow(done2), true, 'both lessons finished');
  eq(A.homePremiumRow({ ...done2, firstSessionComplete: false }), false, 'never in the first session');
  eq(A.homePremiumRow({ ...done2, isPremium: true }), false, 'never for Premium');
});

// ─── FS: the first full learning session (Sprint A, C2) ──────────────────────
//
// Until the user leaves the Results of their first lesson: no ad, no consent
// form, no Premium prompt, no reminder prompt.

const firstDone = (s: AppState) => (s as any).firstSessionComplete;

test('FS1 [C2]: off for a new user, on after the first Results, kept across restart and a progress reset', () => {
  const s0 = fresh();
  eq(firstDone(s0), false, 'new user');
  eq(firstDone(reloadState(run(s0, startLesson('free-base', [1])))), false, 'left mid-lesson → still the first session after a restart');
  const s = run(s0, startLesson('free-base', [1]), finishLesson(), act({ type: 'COMPLETE_FIRST_SESSION' }));
  eq(firstDone(s), true, 'after the first Results');
  assert(run(s, act({ type: 'COMPLETE_FIRST_SESSION' })) === s, 'again → same state (no re-render, no write)');
  eq(firstDone(reloadState(s)), true, 'kept across a restart');
  eq(firstDone(run(s, { type: 'RESET_PROGRESS' })), true, 'a progress reset is not a second ad-free first session');
});

test('FS2 [C2]: migration — a save from before the flag is done when it has any progress; a saved flag wins', () => {
  const m = (raw: object) => (Mig.migratePersistedState(raw, now()).loaded as any).firstSessionComplete;
  eq(m({ xp: 5 }), true, 'xp > 0');
  eq(m({ xp: 0, wordProgress: { 1: { ...emptyProgress(), seenCount: 1, wrongCount: 1 } } }), true, 'any word progress');
  eq(m({ learnedWordIds: [3] }), true, 'the oldest format with a learned word');
  eq(m({ xp: 0 }), false, 'nothing yet → still the first session');
  eq(m({ xp: 50, firstSessionComplete: false }), false, 'a saved flag wins');
  const once = Mig.migratePersistedState({ xp: 5 }, now()).loaded;
  sameJSON(Mig.migratePersistedState(once, now()).loaded, once, 'idempotent');
  const bad = Mig.migratePersistedState({ firstSessionComplete: 'yes' }, now());
  eq(bad.report.invalidFields.includes('firstSessionComplete'), true, 'a non-boolean is reported');
  eq(firstDone(run(fresh(), { type: 'LOAD_STATE', state: { xp: 12 } as any })), true, 'LOAD_STATE of an older save with XP');
  const done = run(fresh(), act({ type: 'COMPLETE_FIRST_SESSION' }));
  eq(firstDone(run(done, act({ type: 'RESTORE_PROGRESS', state: JSON.parse(JSON.stringify(App.persistableState(fresh()))) }))), true, 'an undo cannot bring the first session back');
});

test('NR11 [C2]: the reminder is not offered on the first Results or after a redo — from the next session on', () => {
  const R = reminderModule();
  const offer = (p: object, ctx: object) => R.shouldOfferReminderAfterSession(p, ctx);
  eq(offer(R.DEFAULT_REMINDER, { firstSessionComplete: false, redo: false }), false, 'first Results: no prompt');
  eq(offer(R.DEFAULT_REMINDER, { firstSessionComplete: true, redo: false }), true, 'the next session\'s Results');
  eq(offer(R.DEFAULT_REMINDER, { firstSessionComplete: true, redo: true }), false, 'not after a redo');
  eq(offer({ ...R.DEFAULT_REMINDER, prompted: true }, { firstSessionComplete: true, redo: false }), false, 'asked once');
  // Phase 1 final gate (2026-12-16): the product owner removed the automatic
  // offer from Results (it interrupted the quiz success); the reminder is
  // managed in Settings, P12c pins that.  The rule above stays the record of
  // when an offer would be allowed.  (Was: Results asked with
  // firstSessionAtMount.)
  const results = fs.readFileSync(path.join(__dirname, '..', 'src', 'screens', 'ResultsScreen.tsx'), 'utf8');
  assert(!/shouldOfferReminderAfterSession\(/.test(results), 'Results makes no reminder offer');
});

test('FL9 [C1, C3]: neither Stats nor Home shows a daily goal; Premium claims no daily limit', () => {
  const read = (f: string) => fs.readFileSync(path.join(__dirname, '..', 'src', 'screens', f), 'utf8');
  // WordSwipe Global (2026-12-15): Home has no goal ring and there is no daily
  // lesson limit, so Home shows no goal and Premium may not sell "no daily
  // limit".  (Was: Home and Stats both showed the goal; Premium listed two
  // free lessons a day.)
  // Phase 1.1 (2026-12-16): the product owner asked to remove "Günlük hedef
  // 2/2 ders" from Profile too — lessons are no longer the unit of study, so
  // the lesson-based goal measured nothing the user does.  (Was: Stats kept
  // the one lesson-based goal via dailyGoal(state).)
  const stats = read('StatsScreen.tsx');
  assert(!/dailyGoal\(/.test(stats), 'Stats shows no daily goal');
  assert(!/dailyProgress, goalTotal|todayProgress/.test(stats), 'Stats does not count words for a goal');
  assert(!/Günlük hedef|ders`/.test(withText(stats)), 'Stats has no lesson-goal label');
  const home = read('HomeScreen.tsx');
  assert(!/dailyGoal\(|<GoalRing/.test(home), 'Home shows no daily goal');
  const premium = read('PremiumScreen.tsx');
  assert(!/günde iki ders|günde bir ders|Günlük ders sınırı yok/.test(withText(premium)), 'Premium claims no daily lesson limit');
});

test('X8 [C4]: a wrong-words redo cannot pay a word already paid today; a missed word pays once', () => {
  let s = run(fresh(), startLesson('free-base', [1, 2, 3]), quizXp(1), learn(1), quizXp(2), learn(2), wrong(3), finishLesson());
  const afterLesson = s.xp;
  eq(afterLesson, 10, 'lesson paid words 1 and 2');
  // The redo sends the same AWARD_QUIZ_XP; whatever amount it asks, a paid word pays nothing.
  s = run(s, quizXp(1, 8), quizXp(2, 8));
  eq(s.xp, afterLesson, 'already paid today → nothing');
  s = run(s, quizXp(3), quizXp(3), quizXp(3, 8));
  eq(s.xp, afterLesson + 5, 'the missed word pays its first answer once');
  eq(freeUsed(s), 1, 'a redo uses no free lesson');
});

test('FL10 [review P3]: a reset keeps today\'s lesson rights, bonus, ad count and quiz-XP ledger — reset + undo opens no extra lesson', () => {
  const A = allowanceModule();
  const used = run(twoFreeLessons(fresh()), { type: 'CLAIM_LESSON_BONUS' }, startLesson('free-bonus', [8], 'L3'),
    finishLesson('L3'), act({ type: 'RECORD_AD_SHOWN', format: 'interstitial' }), quizXp(1));
  const snap = JSON.parse(JSON.stringify(App.persistableState(used)));
  const reset = run(used, { type: 'RESET_PROGRESS' });
  eq(reset.xp, 0, 'progress is reset');
  eq(freeUsed(reset), 2, 'free lessons used today stay used');
  eq(reset.dailyLessonBonusClaimed, true, 'the +5 claimed today stays claimed');
  eq(reset.dailyBonusSessionStarted, true, 'the bonus lesson started today stays started');
  eq(reset.dailyInterstitialsShown, used.dailyInterstitialsShown, 'today\'s ad count is kept');
  eq(reset.dailyLessonsCompleted, used.dailyLessonsCompleted, 'today\'s finished lessons are kept');
  eq(run(reset, quizXp(1)).xp, 0, 'a word paid today pays nothing after the reset');
  eq(A.lessonLocked(reset), true, 'no new free lesson after a reset');
  eq(A.lessonLocked(run(reset, act({ type: 'RESTORE_PROGRESS', state: snap }))), true, 'nor after reset + undo');
  advance(DAY);
  const nextDay = run(used, { type: 'RESET_PROGRESS' });
  eq(freeUsed(nextDay), 0, 'a reset on a later day starts that day fresh');
  eq(nextDay.dailyLessonBonusClaimed, false, 'yesterday\'s bonus does not carry over');
  eq(nextDay.quizXpWordIds.length, 0, 'yesterday\'s ledger does not carry over');
  eq(nextDay.todayDate, dayString(now()), 'the day is today');
});

test('FL11 [review P3]: discarding a paused lesson whose words are gone does not count as a finished lesson', () => {
  const s = run(fresh(), startLesson('free-base', [1, 2]), act({ type: 'DISCARD_LESSON', id: 'L1' }));
  eq(lessonOf(s), null, 'the paused lesson is gone');
  eq(s.dailyLessonsCompleted, 0, 'not counted toward the daily goal');
  eq(freeUsed(s), 1, 'the free lesson it started with stays used');
  eq(run(fresh(), startLesson('free-base', [1]), act({ type: 'DISCARD_LESSON', id: 'other' })).activeLesson?.id, 'L1', 'another id changes nothing');
  // WordSwipe Global: Home starts and resumes lessons through useLessonStart.
  const home = fs.readFileSync(path.join(__dirname, '..', 'src', 'screens', 'HomeScreen.tsx'), 'utf8');
  const starter = fs.readFileSync(path.join(__dirname, '..', 'src', 'hooks', 'useLessonStart.ts'), 'utf8');
  assert(/useLessonStart\(\)/.test(home), 'Home starts lessons through useLessonStart');
  assert(!/type: 'FINISH_LESSON'/.test(home + starter), 'Home never finishes a lesson it did not run');
  assert(/type: 'DISCARD_LESSON'/.test(starter), 'the resume path discards the unrecoverable lesson');
});

// ─── Run ─────────────────────────────────────────────────────────────────────

// ═══ CW. Editing a custom word (WordSwipe Global, Phase 1 — My Words) ═════════
//
// UPDATE_CUSTOM_WORD changes only the text of the user's own word.  The id,
// the added date and its learning record stay, so an edit never loses
// progress and a built-in word can never be edited through it.

const updateCustom = (wordId: number, patch: Record<string, unknown>) =>
  act({ type: 'UPDATE_CUSTOM_WORD', wordId, ...patch });

test('CW1: editing a custom word changes its text and keeps id, addedAt, source and progress', () => {
  const custom = word(9100, { source: 'custom', addedAt: 111, translation: 'eski' });
  let s = run(fresh(), { type: 'ADD_CUSTOM_WORD', word: custom }, learn(9100));
  const before = wp(s, 9100);
  s = run(s, updateCustom(9100, { word: 'w9100b', translation: 'yeni', example: 'An example.' }));
  const edited = s.customWords.find(w => w.id === 9100)!;
  eq(edited.word, 'w9100b', 'word');
  eq(edited.translation, 'yeni', 'meaning');
  eq(edited.example, 'An example.', 'example');
  eq(edited.addedAt, 111, 'addedAt kept');
  eq(edited.source, 'custom', 'source kept');
  eq(JSON.stringify(wp(s, 9100)), JSON.stringify(before), 'progress untouched');
});

test('CW2: an edit to an unknown or built-in id changes nothing (same state object)', () => {
  const s = run(fresh(), { type: 'ADD_CUSTOM_WORD', word: word(9101, { source: 'custom' }) });
  eq(run(s, updateCustom(1, { word: 'x', translation: 'y' })) === s, true, 'built-in id');
  eq(run(s, updateCustom(424242, { word: 'x', translation: 'y' })) === s, true, 'unknown id');
});

test('CW3: blank word or meaning is refused; the example may be cleared', () => {
  const s = run(fresh(), { type: 'ADD_CUSTOM_WORD', word: word(9102, { source: 'custom', example: 'Old.' }) });
  eq(run(s, updateCustom(9102, { word: '  ', translation: 'y' })) === s, true, 'blank word');
  eq(run(s, updateCustom(9102, { word: 'x', translation: '' })) === s, true, 'blank meaning');
  const cleared = run(s, updateCustom(9102, { word: 'x', translation: 'y', example: '' }));
  eq(cleared.customWords[0].example, '', 'example cleared');
});

test('CW4: the edit survives a save and reload', () => {
  let s = run(fresh(), { type: 'ADD_CUSTOM_WORD', word: word(9103, { source: 'custom' }) });
  s = run(s, updateCustom(9103, { word: 'saved', translation: 'kayıtlı' }));
  const back = run(fresh(), { type: 'LOAD_STATE', state: JSON.parse(JSON.stringify(App.persistableState(s))) });
  eq(back.customWords.find(w => w.id === 9103)?.translation, 'kayıtlı', 'reloaded meaning');
});

// Independent review 2026-12-15: a Word Hunt word carries a Turkish example
// translation (exampleTr); editing the example must not leave the old one
// showing on the card back.
test('CW5: changing the example drops its old translation; keeping it keeps the translation', () => {
  let s = run(fresh(), { type: 'ADD_CUSTOM_WORD', word: word(9104, { source: 'custom', example: 'Old one.', exampleTr: 'Eskisi.' }) });
  const same = run(s, updateCustom(9104, { word: 'w9104', translation: 't9104', example: 'Old one.' }));
  eq(same.customWords.find(w => w.id === 9104)?.exampleTr, 'Eskisi.', 'same example → kept');
  s = run(s, updateCustom(9104, { word: 'w9104', translation: 't9104', example: 'A new one.' }));
  eq(s.customWords.find(w => w.id === 9104)?.exampleTr, undefined, 'changed example → dropped');
});

test('CW6: My Words input — Turkish casing without engine locale, bounded fields, no stacked Main after reset', () => {
  const addWord = fs.readFileSync(path.join(__dirname, '..', 'src', 'screens', 'AddWordScreen.tsx'), 'utf8');
  assert(!/toLocaleLowerCase/.test(addWord), 'no locale-dependent lowercasing (Hermes)');
  assert(/replace\(\/I\/g, 'ı'\)\.replace\(\/İ\/g, 'i'\)/.test(addWord), 'explicit I→ı, İ→i');
  assert((addWord.match(/maxLength=\{/g) ?? []).length >= 3, 'word, meaning and example are bounded');
  const settings = fs.readFileSync(path.join(__dirname, '..', 'src', 'screens', 'SettingsScreen.tsx'), 'utf8');
  assert(!/navigation\.replace\('Main'\)/.test(settings), 'Settings is pushed over Main: replace would stack a second Main');
});

// ─── CS: card-only learners (WordSwipe Global, 2026-12-15) ───────────────────
// With no forced quiz, a user may only ever swipe cards.  Cards write no XP
// and no SRS, so before this rule the new-word pool only skipped the previous
// deck and "Yeni kartlarla devam et" alternated between two decks forever
// (independent review, 2026-12-15).  Seen cards are remembered apart from
// progress: unseen words come first, then the oldest seen ones.
const cardOnly = (s: AppState, size = 5) => {
  const deck = Queue.selectNewLessonWords(words(...range(1, 12)), {
    level: 'easy', wordProgress: s.wordProgress, lastLessonWordIds: s.lastLessonWordIds,
    cardsSeenWordIds: (s as any).cardsSeenWordIds, lessonSize: size,
  } as any);
  return { deck: deck.map(w => w.id).join(), next: run(s, act({ type: 'FINISH_CARDS', words: deck })) };
};

test('CS1: card-only lessons give new decks until the pool runs out, then the oldest seen words', () => {
  let s = fresh();
  const decks: string[] = [];
  for (let i = 0; i < 4; i++) { const r = cardOnly(s); decks.push(r.deck); s = r.next; }
  eq(decks.join(' | '), '1,2,3,4,5 | 6,7,8,9,10 | 11,12,1,2,3 | 4,5,6,7,8', 'decks');
});

test('CS2: seen cards write no XP and no grading — the words stay new for the quiz and SRS', () => {
  const s = run(fresh(), act({ type: 'FINISH_CARDS', words: words(1, 2) }));
  eq(s.xp, 0, 'xp');
  eq(Srs.isNewWord(s.wordProgress[1]), true, 'word 1 still new');
  eq(((s as any).cardsSeenWordIds ?? []).join(), '1,2', 'seen list');
});

test('CS3: the seen list survives a reload; an old save without it loads as empty', () => {
  const s = run(fresh(), act({ type: 'FINISH_CARDS', words: words(3, 4) }));
  const back = run(fresh(), { type: 'LOAD_STATE', state: JSON.parse(JSON.stringify(App.persistableState(s))) });
  eq(((back as any).cardsSeenWordIds ?? []).join(), '3,4', 'reloaded');
  const { cardsSeenWordIds: _drop, ...old } = App.persistableState(s) as any;
  const legacy = run(fresh(), { type: 'LOAD_STATE', state: JSON.parse(JSON.stringify(old)) });
  eq(Array.isArray((legacy as any).cardsSeenWordIds) && (legacy as any).cardsSeenWordIds.length === 0, true, 'legacy save → []');
});

test('CS4: a re-seen word moves to the end, and the list stays bounded', () => {
  let s = run(fresh(), act({ type: 'FINISH_CARDS', words: words(1, 2, 3) }), act({ type: 'FINISH_CARDS', words: words(1) }));
  eq(((s as any).cardsSeenWordIds).join(), '2,3,1', 'moved to the end');
  s = run(s, act({ type: 'FINISH_CARDS', words: words(...range(100, 2200)) }));
  const list: number[] = (s as any).cardsSeenWordIds;
  eq(list.length <= 2000, true, 'bounded');
  eq(list[list.length - 1], 2200, 'newest kept');
});

async function main(): Promise<void> {
  const verbose = process.argv.includes('--verbose');
  const RESET = '\x1b[0m', RED = '\x1b[31m', GREEN = '\x1b[32m', CYAN = '\x1b[36m', BOLD = '\x1b[1m', DIM = '\x1b[2m';
  console.log(`\n${BOLD}${CYAN}WordSwipe — SRS / learning engine (production code)${RESET}\n`);

  const bySection = new Map<string, { pass: number; fail: number }>();
  const failures: string[] = [];
  for (const c of cases) {
    setNow(T0);
    process.env.TZ = DEFAULT_TZ;
    const section = c.name.match(/^[A-Z]+/)?.[0] ?? '?';
    const tally = bySection.get(section) ?? { pass: 0, fail: 0 };
    bySection.set(section, tally);
    try {
      await c.fn();
      tally.pass++;
      if (verbose) console.log(`  ${GREEN}✓${RESET} ${DIM}${c.name}${RESET}`);
    } catch (e: any) {
      tally.fail++;
      failures.push(`  ${RED}✗ ${c.name}${RESET}\n    ${RED}${String(e?.message ?? e)}${RESET}`);
    }
  }
  fakeNow = null;
  process.env.TZ = DEFAULT_TZ;

  const line = [...bySection].map(([k, t]) => `${k} ${t.fail ? RED : GREEN}${t.pass}/${t.pass + t.fail}${RESET}`).join('  ');
  console.log(`  ${line}\n`);
  for (const f of failures) console.log(f);
  const failed = failures.length;
  console.log(`\n${BOLD}Total: ${cases.length}${RESET}  |  ${GREEN}Pass: ${cases.length - failed}${RESET}  |  ${failed ? RED : DIM}Fail: ${failed}${RESET}\n`);
  if (failed > 0) process.exit(1);
}

main();
