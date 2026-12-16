// ─── Persisted state migration ────────────────────────────────────────────────
//
// Pure: turns whatever AsyncStorage returned (already JSON.parsed) into a
// shape LOAD_STATE can trust.  It never throws, never invents history and
// never drops a valid value:
//
//   • schema < 2 (pre-Sprint 7): each wordProgress entry gains the scheduler
//     fields — intervalDays from the old engine's own ladder, everything the
//     old engine never recorded left at 0 / unknown (see sanitizeWordProgress);
//   • the oldest format (learnedWordIds / difficultWords arrays, no
//     wordProgress) is converted as before;
//   • a field of the wrong type is reported and left out, so LOAD_STATE falls
//     back to its default; a wordProgress entry that is not an object, or is
//     keyed by a non-integer id, is reported and dropped.
//
// Running it again on its own output changes nothing (idempotent).

import { sanitizeWordProgress, emptyProgress, legacyIntervalDays, MS_PER_DAY, type WordProgress } from './srs';
import { normalizeActiveLesson } from './activeLesson';
import { parseMeaningLang, parseUiLangPref } from '../i18n/languages';
import { isAppliedAwardList, isPendingAttemptList } from './sentenceAwardLedger';
import { isQuizStats } from './progressStats';
import { isReminderPrefs } from './reminderPlan';
import { isThemePreference } from './theme';

// 3 (Phase 2): language settings and lesson language added, quiz directions
// renamed.  Older builds cannot read a rewritten lesson, so the bump makes
// readSavedState keep the untouched save in BACKUP_KEY on the first load.
export const SCHEMA_VERSION = 3;

export interface MigrationReport {
  fromSchema: number;
  /** wordProgress / customWords entries that could not be used. */
  droppedEntries: number;
  /** Top-level fields present with an unusable type. */
  invalidFields: string[];
}

const LEVELS = new Set(['easy', 'medium', 'hard']);

const isCount = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0;

/** Pre-wordProgress saves kept only two id arrays. */
function migrateFromLegacy(learned: number[], difficult: number[], now: number): Record<number, WordProgress> {
  const wp: Record<number, WordProgress> = {};
  for (const id of new Set([...learned, ...difficult])) {
    const isLearned = learned.includes(id);
    const isDifficult = difficult.includes(id);
    const correctCount = isLearned ? 1 : 0;
    const intervalDays = isDifficult ? 0 : legacyIntervalDays(correctCount);
    wp[id] = {
      ...emptyProgress(),
      seenCount: 1,
      correctCount,
      wrongCount: isDifficult ? 1 : 0,
      firstAttemptWrong: isDifficult,
      isLearned,
      isDifficult,
      intervalDays,
      // Difficult words are due immediately; learned-only words get their
      // 1-day interval so they don't all flood the very next lesson.
      nextReviewAt: isDifficult ? now : now + intervalDays * MS_PER_DAY,
    };
  }
  return wp;
}

export function migratePersistedState(
  raw: unknown,
  now: number,
): { loaded: Record<string, unknown>; report: MigrationReport } {
  const report: MigrationReport = { fromSchema: 1, droppedEntries: 0, invalidFields: [] };
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    report.invalidFields.push('(root)');
    return { loaded: {}, report };
  }
  const src = raw as Record<string, unknown>;
  const fromSchema = isCount(src.schemaVersion) ? Math.floor(src.schemaVersion) : 1;
  report.fromSchema = fromSchema;
  const out: Record<string, unknown> = {};

  const keep = (key: string, ok: (v: unknown) => boolean) => {
    if (!(key in src) || src[key] === undefined) return;
    if (ok(src[key])) out[key] = src[key];
    else report.invalidFields.push(key);
  };
  const idArray = (key: string) => {
    if (!(key in src) || src[key] === undefined) return;
    const v = src[key];
    if (!Array.isArray(v)) { report.invalidFields.push(key); return; }
    out[key] = v.filter(id => Number.isInteger(id));
  };

  keep('level', v => v === null || (typeof v === 'string' && LEVELS.has(v)));
  keep('xp', isCount);
  keep('streak', isCount);
  keep('lastStudyDate', v => v === null || typeof v === 'string');
  keep('darkMode', v => typeof v === 'boolean');
  keep('themePreference', isThemePreference);
  // Before the theme preference existed darkMode defaulted to false, so a
  // saved true can only be the user's own choice; false or missing → system.
  if (!('themePreference' in src) && src.darkMode === true) out.themePreference = 'dark';
  keep('lessonSize', v => isCount(v) && v >= 1);
  keep('dailyProgress', isCount);
  keep('todayDate', v => typeof v === 'string');
  keep('isPremium', v => typeof v === 'boolean');
  keep('dailyBannersShown', isCount);
  keep('dailyInterstitialsShown', isCount);
  keep('adsDate', v => typeof v === 'string');
  keep('lastFullScreenAdAt', v => v === null || (typeof v === 'number' && Number.isFinite(v)));
  // Before 2026-12-11 banner, interstitial and rewarded shared one count.  It
  // fills both new caps (conservative: each format starts the upgrade day at
  // least as used as the shared count).
  // Kept as read (never drop a valid value); LOAD_STATE no longer uses it.
  keep('dailyAdsShown', isCount);
  if (isCount(src.dailyAdsShown)) {
    if (!('dailyBannersShown' in src)) out.dailyBannersShown = src.dailyAdsShown;
    if (!('dailyInterstitialsShown' in src)) out.dailyInterstitialsShown = src.dailyAdsShown;
  }
  keep('hasSeenKnowHint', v => typeof v === 'boolean');
  keep('hasSeenSwipeHint', v => typeof v === 'boolean');
  keep('profileName', v => typeof v === 'string');
  keep('dailyBaseSessionStarted', v => typeof v === 'boolean');
  keep('dailyFreeLessonsStarted', isCount);
  keep('dailyLessonsCompleted', isCount);
  // Sprint A: two free lessons a day.  The old one-lesson flag becomes a
  // count; LOAD_STATE drops it with the other daily counters on a new day.
  if (!('dailyFreeLessonsStarted' in out) && out.dailyBaseSessionStarted === true) out.dailyFreeLessonsStarted = 1;
  keep('firstSessionComplete', v => typeof v === 'boolean');
  keep('dailyLessonBonusClaimed', v => typeof v === 'boolean');
  keep('dailyBonusSessionStarted', v => typeof v === 'boolean');
  // A paused lesson (Sprint 8.5): kept whole or dropped whole — a half-valid
  // lesson could resume on the wrong question.  Phase 2: read in the current
  // shape (meaning language, direction names).
  if ('activeLesson' in src && src.activeLesson !== undefined) {
    const lesson = normalizeActiveLesson(src.activeLesson);
    if (lesson === undefined) report.invalidFields.push('activeLesson');
    else out.activeLesson = lesson;
  }
  // Languages (Phase 2).  A save from before them is a Turkish user: Turkish
  // UI and Turkish meanings, exactly as before the update — never switched to
  // the device language behind their back.  null is a real value: UI "follow
  // the device", meaning "not chosen yet".  A damaged code becomes null.
  for (const [key, parse] of [['uiLang', parseUiLangPref], ['meaningLang', parseMeaningLang]] as const) {
    if (!(key in src) || src[key] === undefined) out[key] = 'tr';
    else {
      out[key] = parse(src[key]);
      if (src[key] !== null && out[key] === null) report.invalidFields.push(key);
    }
  }
  // Sentence Builder awards (Sprint 8.5): an invalid list is dropped whole.
  // Dropping the applied list can at worst let an award that is still
  // replayable pay again — never lose XP already added.
  keep('appliedSentenceAwards', isAppliedAwardList);
  keep('pendingSentenceAttempts', isPendingAttemptList);
  // First-answer counter (Sprint 8.5, A9): a malformed one is dropped and
  // LOAD_STATE starts it as for a save from before it existed.
  keep('quizStats', isQuizStats);
  // Daily reminder setting (§5): a malformed one is dropped → reminders off.
  keep('reminder', isReminderPrefs);
  for (const key of ['lastLessonWordIds', 'cardsSeenWordIds', 'customRotation', 'lastReviewWordIds', 'dailyLearnedIds', 'practiceSeenIds', 'quizXpWordIds']) {
    idArray(key);
  }

  // Custom words: the user's own list — keep every entry the app can render.
  if ('customWords' in src && src.customWords !== undefined) {
    if (!Array.isArray(src.customWords)) {
      report.invalidFields.push('customWords');
    } else {
      const words = src.customWords.filter(w => {
        const ok = !!w && typeof w === 'object' &&
          Number.isInteger((w as any).id) &&
          typeof (w as any).word === 'string' && (w as any).word.trim() !== '' &&
          typeof (w as any).translation === 'string' && (w as any).translation.trim() !== '' &&
          LEVELS.has((w as any).level);
        if (!ok) report.droppedEntries++;
        return ok;
      });
      out.customWords = words;
    }
  }

  // Word progress — the learning history.
  const rawWp = src.wordProgress;
  const wpIsObject = !!rawWp && typeof rawWp === 'object' && !Array.isArray(rawWp);
  if (rawWp !== undefined && !wpIsObject) report.invalidFields.push('wordProgress');
  if (wpIsObject && Object.keys(rawWp as object).length > 0) {
    const wp: Record<number, WordProgress> = {};
    for (const [key, entry] of Object.entries(rawWp as Record<string, unknown>)) {
      const id = Number(key);
      const clean = Number.isInteger(id) ? sanitizeWordProgress(entry, fromSchema) : null;
      if (clean) wp[id] = clean;
      else report.droppedEntries++;
    }
    out.wordProgress = wp;
  } else {
    const learned = Array.isArray(src.learnedWordIds) ? src.learnedWordIds.filter(Number.isInteger) : [];
    const difficult = Array.isArray(src.difficultWords) ? src.difficultWords.filter(Number.isInteger) : [];
    out.wordProgress = migrateFromLegacy(learned as number[], difficult as number[], now);
  }

  // A save from before the first-session flag: any progress means the user
  // is past their first session (no ad-free first lesson again).
  if (!('firstSessionComplete' in out)) {
    out.firstSessionComplete = (isCount(src.xp) && src.xp > 0)
      || Object.keys(out.wordProgress as object).length > 0;
  }

  out.schemaVersion = SCHEMA_VERSION;
  return { loaded: out, report };
}
