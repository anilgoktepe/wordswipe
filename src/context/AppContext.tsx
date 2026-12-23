import React, { createContext, useContext, useReducer, useEffect, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { AppState as RNAppState, useColorScheme } from 'react-native';
import { Word, getWords, WordSource } from '../services/vocabularyService';
import { DEBUG_FORCE_PREMIUM } from '../utils/monetization';
import {
  type WordProgress, type Evidence,
  emptyProgress, applySuccess, applyFailure, pullReviewForward, dayString, msUntilNextDay,
} from '../utils/srs';
import { migratePersistedState, SCHEMA_VERSION } from '../utils/progressMigration';
import { selectNewLessonWords, selectDifficultWords, buildReviewQueue, type ReviewQueue } from '../utils/reviewQueue';
import { type ActiveLesson, type SavedLessonKind, type LessonQuizState } from '../utils/activeLesson';
import {
  withAppliedAward, withPendingAttempt, withoutPendingAttempts, type PendingSentenceAttempt,
} from '../utils/sentenceAwardLedger';
import { startQuizStats, countQuizFirstAnswer, isKnownCorrect, type QuizStats } from '../utils/progressStats';
import { DEFAULT_REMINDER, isReminderPrefs, type ReminderPrefs } from '../utils/reminderPlan';
import { isThemePreference, resolveDarkMode, type ThemePreference } from '../utils/theme';
import { type AdFormat } from '../utils/adPolicy';
import { parseMeaningLang, parseUiLangPref, wordMeaningLang, type MeaningLang, type UiLang } from '../i18n/languages';
import { isMeaningLangOffered } from '../content/registry';
import { activeLessonWords, effectiveMeaningLang, newLessonPool, progressPool } from '../utils/meaningVocab';

export type Level = 'easy' | 'medium' | 'hard';

// Spaced repetition lives in utils/srs.ts (scheduler, mastery) — the reducer
// only delegates.  Re-exported for the screens that import it from here.
export type { WordProgress } from '../utils/srs';
export { emptyProgress } from '../utils/srs';

// ─── App state ───────────────────────────────────────────────────────────────
export interface AppState {
  level: Level | null;
  xp: number;
  streak: number;
  lastStudyDate: string | null;

  /** Source-of-truth learning engine */
  wordProgress: Record<number, WordProgress>;

  /**
   * Derived from wordProgress for UI-screen compatibility.
   * Never write to these directly — they are always recomputed by the reducer.
   */
  difficultWords: number[];
  learnedWordIds: number[];

  /**
   * The effective appearance every screen reads: themePreference resolved
   * against the device setting.  Derived — set only through
   * SET_THEME_PREFERENCE / SET_SYSTEM_DARK / LOAD_STATE.
   */
  darkMode: boolean;
  /** Sistem / Açık / Koyu (Settings).  A setting, kept across a progress reset. */
  themePreference: ThemePreference;
  /** The device appearance (useColorScheme); not persisted. */
  systemDark: boolean;
  sessionWords: Word[];
  sessionResults: {
    correct: number;
    incorrect: number;
    wrongWordIds: number[];
    /** Total XP when the quiz started; Results shows the XP actually earned. */
    xpBefore?: number;
  } | null;
  lastLessonWordIds: number[];
  /** Words shown as cards, oldest first (bounded).  Not progress: no XP, no
   *  SRS.  Lets a card-only learner get new decks (selectNewLessonWords). */
  cardsSeenWordIds: number[];
  /** My Words sessions started, oldest first (bounded, Phase 1.1): free
   *  sessions walk the collection instead of always taking the newest words
   *  (utils/practiceQuiz pickCustomSession).  Not progress. */
  customRotation: number[];
  lastReviewWordIds: number[];
  lessonSize: number;

  /** Daily progress tracking — resets every new calendar day */
  dailyProgress: number;
  /** ISO date string (toDateString) of the last day dailyProgress was updated */
  todayDate: string;
  /** Word IDs already counted toward dailyProgress today (prevents double-counting) */
  dailyLearnedIds: number[];

  // ── Ad system ──────────────────────────────────────────────────────────────
  /** Premium users see no ads */
  isPremium: boolean;
  /** Results banners shown today (own daily cap, utils/adPolicy AD_FREQUENCY) */
  dailyBannersShown: number;
  /** Interstitials shown today (own daily cap, utils/adPolicy AD_FREQUENCY) */
  dailyInterstitialsShown: number;
  /** Day of both counts above — they reset on a new day */
  adsDate: string;
  /** When the last full-screen ad (interstitial or rewarded) closed; not day-bound */
  lastFullScreenAdAt: number | null;

  /**
   * Words manually added by the user via "Kelime Ekle".
   * Stored here so they are immediately available to getDailyWords and quiz
   * flows without a separate async load.  Persisted alongside main state.
   */
  customWords: Word[];

  /**
   * True once the user has made a deliberate choice in the first-time
   * "Biliyorum" hint modal (either "Evet" or "Öğrenmeye başla").
   * Physical right-swipe also marks it as seen silently.
   * Resets to false on RESET_PROGRESS.
   */
  hasSeenKnowHint: boolean;

  /**
   * True once the swipe-direction overlay has been shown and dismissed
   * (auto-timeout or user interaction) for the first time.
   * Never resets on new day, level change, or premium change.
   * Only resets on RESET_PROGRESS (full app data reset).
   */
  hasSeenSwipeHint: boolean;

  /** User's chosen display name. Empty string = not set; UI shows fallback "Kelime Öğrencisi". */
  profileName: string;

  // ── Word Management practice cycle ─────────────────────────────────────────
  /**
   * IDs of words already practiced in the current Word Management cycle.
   * New practice sessions draw from words NOT in this set, producing a
   * non-repeating cycle through the full pool.  Resets when the pool is
   * exhausted.  Persisted so the cycle survives navigation and app restarts.
   */
  practiceSeenIds: number[];

  // ── Free-tier lesson bonus ─────────────────────────────────────────────────
  /**
   * Free lessons started today (START_LESSON 'free-base'), the gate for the
   * daily allowance (utils/dailyAllowance.ts, FREE_DAILY_LESSONS).  Counted at
   * the start, not from dailyProgress: that only counts first-attempt-correct
   * answers, so a lesson with a wrong answer would never use its right.
   * Shared by every level (SET_LEVEL leaves it alone).  Resets every calendar
   * day.  Replaces the one-lesson flag dailyBaseSessionStarted (migrated).
   */
  dailyFreeLessonsStarted: number;
  /** Saved lessons finished today (FINISH_LESSON) — the daily goal.  Resets every calendar day. */
  dailyLessonsCompleted: number;
  /**
   * False until the user leaves the Results of their first session: until
   * then no ad, no consent form, no Premium prompt and no reminder prompt.
   * Kept across a progress reset; an older save with any progress counts as
   * done (utils/progressMigration.ts).
   */
  firstSessionComplete: boolean;

  /**
   * True once a free user has watched the rewarded ad to claim the +5 lesson
   * extension today.  Resets every calendar day alongside dailyProgress.
   */
  dailyLessonBonusClaimed: boolean;

  /**
   * True once the bonus session has actually been dispatched (SET_SESSION_WORDS
   * fired from handleStartLesson while bonusWordsActive was true).
   *
   * Guards against repeated bonus session re-entry when dailyProgress
   * stalls below FREE_SESSION_CAP+5 due to deduplication in dailyLearnedIds.
   *
   * Resets every calendar day alongside dailyProgress.
   */
  dailyBonusSessionStarted: boolean;

  /** Persisted-data schema; see utils/progressMigration.ts. */
  schemaVersion: number;

  /**
   * Words that already earned quiz XP today.  Quiz Policy A pays a word's
   * quiz XP at most once per day, so a double tap, a re-answer, the Results
   * retry or a reopened app cannot pay it twice.  Resets every calendar day.
   */
  quizXpWordIds: number[];

  /**
   * The lesson in progress, saved so it resumes after the user leaves it or
   * the app is killed (utils/activeLesson.ts).  null when none.  Not a daily
   * counter: yesterday's lesson can still be finished today.
   */
  activeLesson: ActiveLesson | null;

  /**
   * Sentence Builder awards already added to xp (server award ids, most
   * recent last, bounded).  An award id is added once: a replay, a double
   * tap or a recovered award adds nothing (utils/sentenceAwardLedger.ts).
   */
  appliedSentenceAwards: string[];
  /** Attempts sent for a paid evaluation whose award may not have arrived — asked again on launch. */
  pendingSentenceAttempts: PendingSentenceAttempt[];
  /**
   * Graded first quiz answers since counting began (A9) — the only source of
   * Stats' first-attempt rate.  Earlier counts in wordProgress may be made up
   * by the pre-Sprint 7 migration (utils/progressStats.ts).
   */
  quizStats: QuizStats;
  /** Daily reminder setting (§5) — a setting, kept across a progress reset. */
  reminder: ReminderPrefs;
  /**
   * UI language picked in Settings; null = follow the device (Phase 2).  A
   * setting: kept across a progress reset and an undo.  Saves from before
   * Phase 2 load as 'tr' (utils/progressMigration).
   */
  uiLang: UiLang | null;
  /**
   * Language meanings are shown in; null = not chosen yet (a new user whose
   * device language has no offered pack picks one first).  A setting, like
   * uiLang.  Never changes the meaning of a custom word (Word.meaningLang).
   */
  meaningLang: MeaningLang | null;
}

// ─── Actions (unchanged surface API so all screens keep working) ─────────────
export type Action =
  | { type: 'SET_LEVEL'; level: Level }
  | { type: 'UPDATE_STREAK' }
  | { type: 'ADD_DIFFICULT_WORD'; wordId: number }
  | { type: 'REMOVE_DIFFICULT_WORD'; wordId: number }
  | { type: 'MARK_WORD_LEARNED'; wordId: number; evidence?: Evidence }
  | { type: 'AWARD_QUIZ_XP'; wordId: number; amount: number }
  | { type: 'SET_THEME_PREFERENCE'; preference: ThemePreference }
  | { type: 'SET_SYSTEM_DARK'; dark: boolean }
  | { type: 'SET_SESSION_WORDS'; words: Word[] }
  | { type: 'SET_SESSION_RESULTS'; results: AppState['sessionResults'] }
  | { type: 'SET_LAST_REVIEW_WORDS'; wordIds: number[] }
  | { type: 'SET_LESSON_SIZE'; size: number }
  | { type: 'LOAD_STATE'; state: Partial<AppState> }
  | { type: 'RESET_PROGRESS' }
  /** A copy from utils/progressSnapshot.ts (undo of a reset). */
  | { type: 'RESTORE_PROGRESS'; state: unknown }
  | { type: 'RECORD_AD_SHOWN'; format: AdFormat }
  | { type: 'SET_PREMIUM'; isPremium: boolean }
  | { type: 'SET_PRACTICE_SEEN_IDS'; ids: number[] }
  | { type: 'CLAIM_LESSON_BONUS' }
  | { type: 'MARK_BONUS_SESSION_STARTED' }
  | { type: 'MARK_BASE_SESSION_STARTED' }
  | { type: 'ADD_CUSTOM_WORD'; word: Word }
  | { type: 'CHECK_NEW_DAY' }
  | { type: 'DELETE_CUSTOM_WORD'; wordId: number }
  /** Edit the text of a user's own word (My Words); id, addedAt and progress stay. */
  | { type: 'UPDATE_CUSTOM_WORD'; wordId: number; word: string; translation: string; example?: string }
  | { type: 'MARK_CUSTOM_PRACTICED'; wordIds: number[] }
  | { type: 'SCHEDULE_WORD_REVIEW'; wordId: number }
  | { type: 'MARK_KNOW_HINT_SEEN' }
  | { type: 'MARK_SWIPE_HINT_SEEN' }
  | { type: 'SET_PROFILE_NAME'; name: string }
  | { type: 'START_LESSON'; id: string; kind: SavedLessonKind; words: Word[] }
  | { type: 'LESSON_CARD'; id: string; index: number }
  | { type: 'LESSON_QUIZ_START'; id: string; quiz: LessonQuizState }
  | { type: 'LESSON_QUIZ_PROGRESS'; id: string; patch: Partial<LessonQuizState> }
  | { type: 'FINISH_LESSON'; id: string }
  | { type: 'FINISH_CARDS'; id?: string; words: Word[] }
  | { type: 'DISCARD_LESSON'; id: string }
  | { type: 'COMPLETE_FIRST_SESSION' }
  // Sentence Builder awards (Sprint 8.5, A3)
  | { type: 'APPLY_SENTENCE_AWARD'; awardId: string; xp: number }
  | { type: 'SENTENCE_ATTEMPT_PENDING'; attemptId: string }
  | { type: 'SENTENCE_ATTEMPTS_RESOLVED'; attemptIds: string[] }
  // Stats first-answer counter (Sprint 8.5, A9)
  | { type: 'COUNT_QUIZ_ANSWER'; correct: boolean }
  | { type: 'SET_REMINDER'; patch: Partial<ReminderPrefs> }
  | { type: 'SET_UI_LANG'; lang: UiLang | null }
  | { type: 'SET_MEANING_LANG'; lang: MeaningLang };

// ─── Helpers ─────────────────────────────────────────────────────────────────

export const initialState: AppState = {
  level: null,
  xp: 0,
  streak: 0,
  lastStudyDate: null,
  wordProgress: {},
  difficultWords: [],
  learnedWordIds: [],
  darkMode: false,
  themePreference: 'system',
  systemDark: false,
  sessionWords: [],
  sessionResults: null,
  lastLessonWordIds: [],
  cardsSeenWordIds: [],
  customRotation: [],
  lastReviewWordIds: [],
  lessonSize: 20,
  dailyProgress: 0,
  todayDate: new Date().toDateString(),
  dailyLearnedIds: [],
  isPremium: DEBUG_FORCE_PREMIUM,
  dailyBannersShown: 0,
  dailyInterstitialsShown: 0,
  adsDate: new Date().toDateString(),
  lastFullScreenAdAt: null,
  practiceSeenIds: [],
  dailyFreeLessonsStarted: 0,
  dailyLessonsCompleted: 0,
  firstSessionComplete: false,
  dailyLessonBonusClaimed: false,
  dailyBonusSessionStarted: false,
  customWords: [],
  hasSeenKnowHint: false,
  hasSeenSwipeHint: false,
  profileName: '',
  schemaVersion: SCHEMA_VERSION,
  quizXpWordIds: [],
  activeLesson: null,
  appliedSentenceAwards: [],
  pendingSentenceAttempts: [],
  quizStats: { answered: 0, correct: 0, since: null },
  reminder: DEFAULT_REMINDER,
  uiLang: null,
  meaningLang: null,
};

/**
 * Recompute the derived arrays that UI screens read directly from state.
 * Call this after every mutation to wordProgress.
 */
function deriveFromProgress(
  wp: Record<number, WordProgress>,
): Pick<AppState, 'learnedWordIds' | 'difficultWords'> {
  const learnedWordIds: number[] = [];
  const difficultWords: number[] = [];
  for (const key of Object.keys(wp)) {
    const id = Number(key);
    if (isKnownCorrect(wp[id])) learnedWordIds.push(id);
    if (wp[id].isDifficult) difficultWords.push(id);
  }
  return { learnedWordIds, difficultWords };
}

/**
 * Daily counters belong to one local calendar day.  Every action that reads
 * or writes them rolls the day first, so crossing midnight with the app open
 * resets them exactly like a cold start does.
 *
 * The day never moves backwards: a stored day one ahead of the clock (flying
 * west, a small clock correction) still counts as today, so a zone change
 * cannot open a second daily quota, streak step or round of quiz XP.  A
 * bigger jump back (the clock set back days) counts as a new day, so nobody
 * is locked out.
 */
function isCurrentDay(stored: unknown, now: number): boolean {
  return stored === dayString(now) || stored === dayString(now, 1);
}

/**
 * A streak is alive while the last study day is today or yesterday (or one
 * ahead, see isCurrentDay); otherwise it is over.  Cold start (LOAD_STATE)
 * and warm resume / midnight (CHECK_NEW_DAY) share this rule.
 */
function liveStreak(streak: number, lastStudyDate: unknown, now: number): number {
  const alive = isCurrentDay(lastStudyDate, now) || lastStudyDate === dayString(now, -1);
  return alive ? streak : 0;
}

function rollDay(state: AppState, now: number): AppState {
  if (isCurrentDay(state.todayDate, now)) return state;
  const today = dayString(now);
  return {
    ...state,
    todayDate:                today,
    dailyProgress:            0,
    dailyLearnedIds:          [],
    dailyFreeLessonsStarted:  0,
    dailyLessonsCompleted:    0,
    dailyLessonBonusClaimed:  false,
    dailyBonusSessionStarted: false,
    dailyBannersShown:        0,
    dailyInterstitialsShown:  0,
    adsDate:                  today,
    lastReviewWordIds:        [],
    quizXpWordIds:            [],
  };
}

// ─── Reducer ─────────────────────────────────────────────────────────────────
export function reducer(state: AppState, action: Action): AppState {
  switch (action.type) {
    // ── Simple non-progress actions ──────────────────────────────────────────
    // The daily allowance is shared by every level: a level change opens no
    // extra free or bonus lesson (P2-2).
    case 'SET_LEVEL':
      if (action.level === state.level) return state;
      return { ...state, level: action.level, lastLessonWordIds: [] };

    case 'UPDATE_STREAK': {
      // Calendar days, not now − 24 h (wrong on DST nights); see isCurrentDay.
      const now = Date.now();
      if (isCurrentDay(state.lastStudyDate, now)) return state;
      const newStreak = state.lastStudyDate === dayString(now, -1) ? state.streak + 1 : 1;
      return { ...state, streak: newStreak, lastStudyDate: dayString(now) };
    }

    // ── Quiz XP (Quiz Policy A) ──────────────────────────────────────────────
    // QuizScreen decides the amount (first attempt only); this makes it
    // idempotent: a word pays quiz XP at most once per day.
    case 'AWARD_QUIZ_XP': {
      const day = rollDay(state, Date.now());
      if (day.quizXpWordIds.includes(action.wordId)) return day;
      return { ...day, xp: day.xp + action.amount, quizXpWordIds: [...day.quizXpWordIds, action.wordId] };
    }

    case 'SET_THEME_PREFERENCE':
      if (!isThemePreference(action.preference)) return state;
      return { ...state, themePreference: action.preference, darkMode: resolveDarkMode(action.preference, state.systemDark) };

    case 'SET_SYSTEM_DARK':
      if (action.dark === state.systemDark) return state;
      return { ...state, systemDark: action.dark, darkMode: resolveDarkMode(state.themePreference, action.dark) };

    case 'SET_SESSION_WORDS': {
      // Seed every lesson word into wordProgress if not already present.
      // This ensures that seenCount (= Object.keys(wordProgress).length on the
      // Home screen) reflects words as soon as a session begins — even before
      // the user answers any card.  Existing entries are never overwritten, so
      // SRS intervals, correctCount, wrongCount, and all other fields are safe.
      const seededProgress = { ...state.wordProgress };
      let anyNew = false;
      for (const word of action.words) {
        if (!(word.id in seededProgress)) {
          seededProgress[word.id] = emptyProgress();
          anyNew = true;
        }
      }
      const wordProgress = anyNew ? seededProgress : state.wordProgress;
      return {
        ...state,
        sessionWords: action.words,
        wordProgress,
        ...(anyNew ? deriveFromProgress(wordProgress) : {}),
      };
    }

    case 'SET_SESSION_RESULTS':
      return { ...state, sessionResults: action.results };

    case 'SET_LAST_REVIEW_WORDS':
      return { ...state, lastReviewWordIds: action.wordIds };

    case 'SET_LESSON_SIZE':
      return { ...state, lessonSize: action.size };

    // ── Quiz evaluation: wrong answer ────────────────────────────────────────
    // Relearn tomorrow; a graduated word lapses (utils/srs applyFailure).
    case 'ADD_DIFFICULT_WORD': {
      const existing = state.wordProgress[action.wordId] ?? emptyProgress();
      const wordProgress = { ...state.wordProgress, [action.wordId]: applyFailure(existing, Date.now()) };
      return { ...state, wordProgress, ...deriveFromProgress(wordProgress) };
    }

    // ── Quiz evaluation: first-attempt correct ───────────────────────────────
    // Also a verified Sentence Builder success (evidence 'use').  Only a
    // success on a due word moves the schedule (utils/srs applySuccess).
    case 'MARK_WORD_LEARNED': {
      const now = Date.now();
      const existing = state.wordProgress[action.wordId] ?? emptyProgress();
      const updated = applySuccess(existing, now, action.evidence ?? 'recognition');
      const wordProgress = { ...state.wordProgress, [action.wordId]: updated };

      // Daily progress counts each word once per calendar day; rollDay starts
      // a new day's counters if the app ran past midnight.
      const day = rollDay(state, now);
      const alreadyCountedToday = day.dailyLearnedIds.includes(action.wordId);

      return {
        ...day,
        wordProgress,
        ...deriveFromProgress(wordProgress),
        dailyProgress:   alreadyCountedToday ? day.dailyProgress : day.dailyProgress + 1,
        dailyLearnedIds: alreadyCountedToday ? day.dailyLearnedIds : [...day.dailyLearnedIds, action.wordId],
      };
    }

    // ── Manual difficult removal (DifficultWordsScreen) ─────────────────────
    case 'REMOVE_DIFFICULT_WORD': {
      const existing = state.wordProgress[action.wordId];
      if (!existing) return state;
      const updated: WordProgress = { ...existing, isDifficult: false };
      const wordProgress = { ...state.wordProgress, [action.wordId]: updated };
      return { ...state, wordProgress, ...deriveFromProgress(wordProgress) };
    }

    // ── State hydration + migration ──────────────────────────────────────────
    case 'LOAD_STATE': {
      const now = Date.now();
      // Validates and upgrades whatever was stored (utils/progressMigration):
      // never throws, never invents history, drops only unusable entries.
      const loaded = migratePersistedState(action.state, now).loaded as Partial<AppState>;
      const wordProgress = loaded.wordProgress ?? {};

      const derived = deriveFromProgress(wordProgress);

      // ── Daily progress: reset if the saved day is over (see isCurrentDay) ────
      const today = dayString(now);
      const isNewDay     = !isCurrentDay(loaded.todayDate, now);
      const savedAdsDate = loaded.adsDate ?? '';
      const isNewAdsDay  = !isCurrentDay(savedAdsDate, now);

      // ── Streak validation on load ────────────────────────────────────────────
      // If the user hasn't studied yesterday or today, the streak is broken.
      const savedLastStudy = loaded.lastStudyDate ?? null;
      const validatedStreak = liveStreak(loaded.streak ?? 0, savedLastStudy, now);
      // The migration maps an older save's darkMode to a preference.
      const themePreference = loaded.themePreference ?? 'system';

      return {
        ...state,
        level:             loaded.level             ?? state.level,
        xp:                loaded.xp                ?? state.xp,
        streak:            validatedStreak,
        lastStudyDate:     savedLastStudy,
        themePreference,
        darkMode:          resolveDarkMode(themePreference, state.systemDark),
        lastLessonWordIds: loaded.lastLessonWordIds ?? state.lastLessonWordIds,
        cardsSeenWordIds:  loaded.cardsSeenWordIds ?? state.cardsSeenWordIds, // validated by migratePersistedState
        customRotation:    loaded.customRotation ?? state.customRotation,     // validated by migratePersistedState
        lessonSize:        loaded.lessonSize        ?? state.lessonSize,
        wordProgress,
        ...derived,
        // Reset daily counters on a new day; otherwise restore saved values
        dailyProgress:   isNewDay    ? 0  : (loaded.dailyProgress   ?? 0),
        todayDate:       isNewDay    ? today : loaded.todayDate!,
        dailyLearnedIds: isNewDay    ? [] : (loaded.dailyLearnedIds ?? []),
        // Same-day only: the last review rotation and the quiz-XP ledger
        lastReviewWordIds: isNewDay  ? [] : (loaded.lastReviewWordIds ?? []),
        quizXpWordIds:     isNewDay  ? [] : (loaded.quizXpWordIds ?? []),
        schemaVersion:     SCHEMA_VERSION,
        // Ad state
        isPremium:             DEBUG_FORCE_PREMIUM || (loaded.isPremium ?? false),
        dailyBannersShown:       isNewAdsDay ? 0 : (loaded.dailyBannersShown       ?? 0),
        dailyInterstitialsShown: isNewAdsDay ? 0 : (loaded.dailyInterstitialsShown ?? 0),
        adsDate:               isNewAdsDay ? today : savedAdsDate,
        lastFullScreenAdAt:    loaded.lastFullScreenAdAt ?? null,
        // Practice cycle — persisted across restarts; never day-reset
        practiceSeenIds:       loaded.practiceSeenIds ?? [],
        // Lesson bonus + session-started flags all reset every calendar day
        dailyFreeLessonsStarted:   isNewDay ? 0 : (loaded.dailyFreeLessonsStarted   ?? 0),
        dailyLessonsCompleted:     isNewDay ? 0 : (loaded.dailyLessonsCompleted     ?? 0),
        dailyLessonBonusClaimed:   isNewDay ? false : (loaded.dailyLessonBonusClaimed   ?? false),
        dailyBonusSessionStarted:  isNewDay ? false : (loaded.dailyBonusSessionStarted  ?? false),
        // The migration sets it for a save from before the flag (any progress → done).
        firstSessionComplete: loaded.firstSessionComplete ?? false,
        // Custom words — always restored as-is
        customWords: loaded.customWords ?? [],
        // Know hint — persisted; new installs/missing field defaults to false
        hasSeenKnowHint: loaded.hasSeenKnowHint ?? false,
        // Swipe hint — persisted; shown exactly once, never day-reset
        hasSeenSwipeHint: loaded.hasSeenSwipeHint ?? false,
        // Profile name — persisted; never reset on RESET_PROGRESS
        profileName: loaded.profileName ?? '',
        // Paused lesson — not day-reset: yesterday's lesson can be finished today
        activeLesson: loaded.activeLesson ?? null,
        // Sentence Builder awards — not day-reset: an award id must never pay twice
        appliedSentenceAwards: loaded.appliedSentenceAwards ?? [],
        pendingSentenceAttempts: loaded.pendingSentenceAttempts ?? [],
        // First-answer counter — a save from before it starts it today when
        // it already has quiz answers (those cannot be told apart, A9).
        quizStats: loaded.quizStats ?? startQuizStats(Object.values(wordProgress), today),
        // A save from before the setting (or a malformed one, dropped by the
        // migration): reminders off until the user turns them on.
        reminder: loaded.reminder ?? DEFAULT_REMINDER,
        // Languages: the migration fills both ('tr' for a pre-Phase 2 save).
        uiLang:      loaded.uiLang !== undefined ? loaded.uiLang : state.uiLang,
        meaningLang: loaded.meaningLang !== undefined ? loaded.meaningLang : state.meaningLang,
      };
    }

    // ── Ad impression tracking ────────────────────────────────────────────────
    // Each format its own count (utils/adPolicy AD_FREQUENCY): a banner counts
    // only as a banner, an interstitial only as an interstitial, a rewarded ad
    // in neither.  A full-screen ad (interstitial, rewarded) starts the gap.
    case 'RECORD_AD_SHOWN': {
      // rollDay first: past midnight on a stale state the next answer would
      // otherwise roll the day and wipe this count.  Same day rule as rollDay
      // (isCurrentDay), so a zone change cannot open a second daily ad quota.
      const now = Date.now();
      const day = rollDay(state, now);
      const sameDay = isCurrentDay(day.adsDate, now);
      const banners = sameDay ? day.dailyBannersShown : 0;
      const interstitials = sameDay ? day.dailyInterstitialsShown : 0;
      return {
        ...day,
        adsDate:                 sameDay ? day.adsDate : dayString(now),
        dailyBannersShown:       banners + (action.format === 'banner' ? 1 : 0),
        dailyInterstitialsShown: interstitials + (action.format === 'interstitial' ? 1 : 0),
        lastFullScreenAdAt:      action.format === 'banner' ? day.lastFullScreenAdAt : now,
      };
    }

    // ── Subscription entitlement ─────────────────────────────────────────────
    // Dispatched only with a server answer (useEntitlementSync, purchase,
    // restore, a paid-AI refusal).  Persisted as the last known state.
    case 'SET_PREMIUM':
      return { ...state, isPremium: DEBUG_FORCE_PREMIUM || action.isPremium };

    // ── Word Management practice cycle ────────────────────────────────────────
    // Tracks which words have been seen in the current cycle so practice
    // sessions cycle through the full pool before repeating.
    case 'SET_PRACTICE_SEEN_IDS':
      return { ...state, practiceSeenIds: action.ids };

    // ── Free-tier daily lesson bonus ──────────────────────────────────────────
    // Marks that the user has claimed the +5 rewarded extension for today.
    // Flipping this to true is the only way it changes — the reset happens
    // every calendar day via LOAD_STATE (piggybacks on the isNewDay check).
    // (rollDay first, like every daily-gate setter: a flag set after midnight
    // on a stale state must survive the next answer's day roll.)
    case 'CLAIM_LESSON_BONUS':
      return { ...rollDay(state, Date.now()), dailyLessonBonusClaimed: true };

    // ── Bonus session started ─────────────────────────────────────────────────
    // Fired by handleStartLesson the moment the bonus session is dispatched.
    // Once true, the gate treats the bonus path as exhausted for the rest of
    // the day, regardless of where dailyProgress has landed.
    case 'MARK_BONUS_SESSION_STARTED':
      return { ...rollDay(state, Date.now()), dailyBonusSessionStarted: true };

    // ── Base session started ──────────────────────────────────────────────────
    // Uses one of today's free lessons (START_LESSON does the same for a
    // lesson started from Home).
    case 'MARK_BASE_SESSION_STARTED': {
      const day = rollDay(state, Date.now());
      return { ...day, dailyFreeLessonsStarted: day.dailyFreeLessonsStarted + 1 };
    }

    // ── Paused lesson (A10, utils/activeLesson.ts) ───────────────────────────
    // Starting a lesson from Home records it and uses the day's free right in
    // one step, so a restart can never see one without the other.  A free
    // lesson never replaces an unfinished one (its right would be lost); a
    // Premium lesson may.
    case 'START_LESSON': {
      const day = rollDay(state, Date.now());
      if (day.activeLesson && action.kind !== 'premium') return day;
      const seeded = reducer(day, { type: 'SET_SESSION_WORDS', words: action.words });
      return {
        ...seeded,
        ...(action.kind === 'free-base' ? { dailyFreeLessonsStarted: day.dailyFreeLessonsStarted + 1 } : {}),
        ...(action.kind === 'free-bonus' ? { dailyBonusSessionStarted: true } : {}),
        activeLesson: {
          id: action.id,
          kind: action.kind,
          day: day.todayDate,
          // The words' own language (sessions never mix languages); the
          // setting only if no word carries a readable one.
          meaningLang: action.words.map(wordMeaningLang).find(l => l !== null) ?? day.meaningLang ?? 'tr',
          wordIds: action.words.map(w => w.id),
          cardIndex: 0,
          quiz: null,
        },
      };
    }

    // Updates for another lesson (or none) change nothing.
    case 'LESSON_CARD': {
      const l = state.activeLesson;
      if (!l || l.id !== action.id || l.quiz) return state;
      return { ...state, activeLesson: { ...l, cardIndex: action.index } };
    }

    // The quiz starts once: a resumed quiz keeps its saved questions.
    case 'LESSON_QUIZ_START': {
      const l = state.activeLesson;
      if (!l || l.id !== action.id || l.quiz) return state;
      return { ...state, activeLesson: { ...l, quiz: action.quiz } };
    }

    // QuizScreen sends this from the same handler as the answer's XP / SRS
    // actions, so the saved state never holds one without the other.
    case 'LESSON_QUIZ_PROGRESS': {
      const l = state.activeLesson;
      if (!l || l.id !== action.id || !l.quiz) return state;
      return { ...state, activeLesson: { ...l, quiz: { ...l.quiz, ...action.patch } } };
    }

    // The flashcards end (last card or "Teste geç"): the quiz, the last-lesson
    // list and the saved lesson all hold the cards the user met (cardsSeen,
    // utils/activeLesson.ts), in one step so a restart never sees a mix.  The
    // unseen words are left untouched — still new for later lessons.  A lesson
    // whose quiz already runs keeps its words (its questions are saved).
    case 'FINISH_CARDS': {
      if (action.words.length === 0) return state;
      const seen = reducer(state, { type: 'SET_SESSION_WORDS', words: action.words });
      const wordIds = action.words.map(w => w.id);
      const l = state.activeLesson;
      return {
        ...seen,
        lastLessonWordIds: wordIds,
        cardsSeenWordIds: rememberSeenCards(state.cardsSeenWordIds, wordIds),
        ...(l && l.id === action.id && !l.quiz
          ? { activeLesson: { ...l, wordIds, cardIndex: Math.min(l.cardIndex, wordIds.length - 1) } }
          : {}),
      };
    }

    // A finished lesson counts toward today's goal (utils/dailyAllowance dailyGoal).
    case 'FINISH_LESSON': {
      if (state.activeLesson?.id !== action.id) return state;
      const day = rollDay(state, Date.now());
      return { ...day, activeLesson: null, dailyLessonsCompleted: day.dailyLessonsCompleted + 1 };
    }

    // A paused lesson that can no longer run (all its words deleted) is
    // dropped: it finished nothing, so the daily goal does not move.  The free
    // lesson it started with stays used.
    case 'DISCARD_LESSON':
      if (state.activeLesson?.id !== action.id) return state;
      return { ...state, activeLesson: null };

    // Results of the first session left (ResultsScreen).
    case 'COMPLETE_FIRST_SESSION':
      return state.firstSessionComplete ? state : { ...state, firstSessionComplete: true };

    // ── Sentence Builder awards (A3, utils/sentenceAwardLedger.ts) ───────────
    // The server decided the amount; the app adds each award id once.
    case 'APPLY_SENTENCE_AWARD': {
      const applied = withAppliedAward(state.appliedSentenceAwards, action.awardId);
      if (!applied) return state;
      const xp = Number.isFinite(action.xp) ? Math.max(0, Math.floor(action.xp)) : 0;
      return { ...state, xp: state.xp + xp, appliedSentenceAwards: applied };
    }

    case 'SENTENCE_ATTEMPT_PENDING':
      return { ...state, pendingSentenceAttempts: withPendingAttempt(state.pendingSentenceAttempts, action.attemptId, Date.now()) };

    case 'SENTENCE_ATTEMPTS_RESOLVED':
      return { ...state, pendingSentenceAttempts: withoutPendingAttempts(state.pendingSentenceAttempts, action.attemptIds, Date.now()) };

    // ── A graded first quiz answer (A9, Stats only — no XP, no SRS) ─────────
    case 'COUNT_QUIZ_ANSWER':
      return { ...state, quizStats: countQuizFirstAnswer(state.quizStats, action.correct) };

    // An invalid time (or field) leaves the setting as it was.
    // Languages (Phase 2).  Settings only: a lesson in progress keeps its own
    // meaning language (ActiveLesson.meaningLang).  A meaning language whose
    // pack is not offered is refused, so the state never names one the app
    // cannot show.
    case 'SET_UI_LANG': {
      const lang = action.lang === null ? null : parseUiLangPref(action.lang);
      return lang === null && action.lang !== null ? state : { ...state, uiLang: lang };
    }
    case 'SET_MEANING_LANG': {
      const lang = parseMeaningLang(action.lang);
      return lang && isMeaningLangOffered(lang) ? { ...state, meaningLang: lang } : state;
    }

    case 'SET_REMINDER': {
      const reminder = { ...state.reminder, ...action.patch };
      return isReminderPrefs(reminder) ? { ...state, reminder } : state;
    }

    case 'CHECK_NEW_DAY': {
      // Same day rules as a cold start: roll the daily counters, and end a
      // streak whose last study day is before yesterday.  Nothing changed →
      // the same object, so no re-render and no storage write.
      const now = Date.now();
      const rolled = rollDay(state, now);
      const streak = liveStreak(rolled.streak, rolled.lastStudyDate, now);
      return streak === rolled.streak ? rolled : { ...rolled, streak };
    }

    // ── User-added custom words ───────────────────────────────────────────────
    case 'ADD_CUSTOM_WORD':
      return { ...state, customWords: [...state.customWords, action.word] };

    // Only the text changes: the id (and with it the learning record), the
    // added date and the source stay, so an edit never loses progress.  Blank
    // word or meaning, or an id that is not a custom word → no change.
    case 'UPDATE_CUSTOM_WORD': {
      const word = action.word.trim();
      const translation = action.translation.trim();
      if (!word || !translation) return state;
      const i = state.customWords.findIndex(w => w.id === action.wordId);
      if (i < 0) return state;
      const prev = state.customWords[i];
      const example = (action.example ?? prev.example).trim();
      const next = { ...prev, word, translation, example };
      // A translation of the old example would now describe a different sentence.
      if (example !== prev.example.trim()) delete next.exampleTr;
      const customWords = [...state.customWords];
      customWords[i] = next;
      return { ...state, customWords };
    }

    // A My Words session started with these words: they go to the back of the
    // rotation.  Ids of deleted words are ignored by the pick and age out at the
    // MAX_CARDS_SEEN cap.
    case 'MARK_CUSTOM_PRACTICED':
      if (action.wordIds.length === 0) return state;
      return { ...state, customRotation: rememberSeenCards(state.customRotation, action.wordIds) };

    case 'DELETE_CUSTOM_WORD': {
      const { [action.wordId]: _removed, ...remainingProgress } = state.wordProgress;
      const wordProgress = remainingProgress as Record<number, WordProgress>;
      return {
        ...state,
        customWords: state.customWords.filter(w => w.id !== action.wordId),
        wordProgress,
        ...deriveFromProgress(wordProgress),
      };
    }

    // ── First-time "Biliyorum" hint ───────────────────────────────────────────
    case 'MARK_KNOW_HINT_SEEN':
      return { ...state, hasSeenKnowHint: true };

    // ── First-time swipe-direction overlay ───────────────────────────────────
    case 'MARK_SWIPE_HINT_SEEN':
      return { ...state, hasSeenSwipeHint: true };

    // ── Profile name ──────────────────────────────────────────────────────────
    case 'SET_PROFILE_NAME':
      return { ...state, profileName: action.name.trim() };

    // ── Sentence Builder review signal ───────────────────────────────────────
    // Dispatched when a Sentence Builder attempt produces FLAWED or REJECTED,
    // and by the quiz for a retry that was right after a wrong first attempt.
    // Lighter than ADD_DIFFICULT_WORD: does NOT touch wrongCount, isDifficult,
    // isLearned, consecutiveCorrect, interval or ease.  Brings the next review
    // to at most 1 day away; a word that is already due stays due.
    case 'SCHEDULE_WORD_REVIEW': {
      const existing = state.wordProgress[action.wordId] ?? emptyProgress();
      const updated = pullReviewForward(existing, Date.now());
      if (updated === existing) return state;
      const wordProgress = { ...state.wordProgress, [action.wordId]: updated };
      return { ...state, wordProgress, ...deriveFromProgress(wordProgress) };
    }

    // ── Full reset (keeps level + dark mode + premium status) ────────────────
    // Today's lesson rights, bonus, ad counts, ad gap and quiz-XP ledger are not
    // progress: a reset (or reset + undo) must not open another free lesson
    // or pay a word twice today.  Kept for the same day only, as in
    // RESTORE_PROGRESS.
    case 'RESET_PROGRESS': {
      const now = Date.now();
      const day = rollDay(state, now);
      const adsToday = isCurrentDay(day.adsDate, now);
      return {
        ...initialState,
        level:       state.level,
        darkMode:    state.darkMode,
        themePreference: state.themePreference,
        systemDark:  state.systemDark,
        isPremium:   state.isPremium,   // preserve subscription across resets
        customWords: state.customWords, // preserve user's own word list across resets
        profileName: state.profileName, // preserve display name across learning resets
        reminder:    state.reminder,    // a setting, like dark mode
        uiLang:      state.uiLang,      // settings, like dark mode
        meaningLang: state.meaningLang,
        // The first-session experience (no ads, no consent form) is not repeated.
        firstSessionComplete: state.firstSessionComplete,
        // An award applied before the reset must not pay again into the new start.
        appliedSentenceAwards: state.appliedSentenceAwards,
        // initialState.todayDate is computed once at module load and can be
        // stale if the app runs past midnight; rollDay gives the real day.
        todayDate:               day.todayDate,
        adsDate:                 adsToday ? day.adsDate : dayString(now),
        dailyBannersShown:       adsToday ? day.dailyBannersShown : 0,
        dailyInterstitialsShown: adsToday ? day.dailyInterstitialsShown : 0,
        lastFullScreenAdAt:      day.lastFullScreenAdAt,
        dailyFreeLessonsStarted: day.dailyFreeLessonsStarted,
        dailyLessonsCompleted:   day.dailyLessonsCompleted,
        dailyLessonBonusClaimed: day.dailyLessonBonusClaimed,
        dailyBonusSessionStarted: day.dailyBonusSessionStarted,
        quizXpWordIds:           day.quizXpWordIds,
      };
    }

    // ── Undo a reset (Settings, utils/progressSnapshot.ts) ───────────────────
    // The copy goes through LOAD_STATE (the cold-start migration), so it is
    // never trusted raw.  What RESET_PROGRESS keeps stays as it is now, and
    // today's quiz-XP ledger and free-lesson gates stay used: an undo must not
    // pay a word twice in a day or hand out a second free lesson.
    case 'RESTORE_PROGRESS': {
      const snap = action.state;
      if (!snap || typeof snap !== 'object' || Array.isArray(snap)) return state;
      const now = Date.now();
      const cur = rollDay(state, now);
      const restored = reducer(cur, { type: 'LOAD_STATE', state: snap as Partial<AppState> });
      const keptCustomIds = new Set(cur.customWords.map(w => w.id));
      const goneCustomIds = new Set(restored.customWords.map(w => w.id).filter(id => !keptCustomIds.has(id)));
      const wordProgress = goneCustomIds.size === 0
        ? restored.wordProgress
        : Object.fromEntries(Object.entries(restored.wordProgress).filter(([id]) => !goneCustomIds.has(Number(id))));
      return {
        ...restored,
        wordProgress,
        ...deriveFromProgress(wordProgress),
        level:                 cur.level,
        themePreference:       cur.themePreference,
        darkMode:              cur.darkMode,
        isPremium:             cur.isPremium,
        customWords:           cur.customWords,
        profileName:           cur.profileName,
        reminder:              cur.reminder,
        uiLang:                cur.uiLang,
        meaningLang:           cur.meaningLang,
        appliedSentenceAwards: cur.appliedSentenceAwards,
        pendingSentenceAttempts: cur.pendingSentenceAttempts,
        activeLesson:          cur.activeLesson ?? restored.activeLesson,
        quizXpWordIds:         [...new Set([...restored.quizXpWordIds, ...cur.quizXpWordIds])],
        dailyFreeLessonsStarted:  Math.max(restored.dailyFreeLessonsStarted, cur.dailyFreeLessonsStarted),
        dailyLessonsCompleted:    Math.max(restored.dailyLessonsCompleted, cur.dailyLessonsCompleted),
        firstSessionComplete:     restored.firstSessionComplete || cur.firstSessionComplete,
        dailyLessonBonusClaimed:  restored.dailyLessonBonusClaimed  || cur.dailyLessonBonusClaimed,
        dailyBonusSessionStarted: restored.dailyBonusSessionStarted || cur.dailyBonusSessionStarted,
        dailyBannersShown:       Math.max(restored.dailyBannersShown, cur.dailyBannersShown),
        dailyInterstitialsShown: Math.max(restored.dailyInterstitialsShown, cur.dailyInterstitialsShown),
        lastFullScreenAdAt:      Math.max(restored.lastFullScreenAdAt ?? 0, cur.lastFullScreenAdAt ?? 0) || null,
      };
    }

    default:
      return state;
  }
}

// ─── Context ─────────────────────────────────────────────────────────────────
interface AppContextValue {
  state: AppState;
  dispatch: React.Dispatch<Action>;
  isLoaded: boolean;
  vocabularySource: WordSource;
  setVocabularySource: (source: WordSource) => void;
  getDailyWords: () => Word[];
  getDifficultWordObjects: () => Word[];
  getReviewQueue: (cap: number) => ReviewQueue;
  getLastLessonWords: () => Word[];
  /** The paused lesson's words that still exist, in lesson order. */
  getActiveLessonWords: () => Word[];
  getSupplementaryApiWords: () => Promise<Word[]>;
}

const AppContext = createContext<AppContextValue | null>(null);

export const STORAGE_KEY = '@wordswipe_state';
/** One-time copy of the raw save, taken before it is first upgraded or repaired. */
export const BACKUP_KEY = '@wordswipe_state_backup';
/** A save that is not valid JSON while BACKUP_KEY is taken is kept under this prefix + load time. */
export const CORRUPT_KEY_PREFIX = '@wordswipe_state_corrupt_';

/**
 * What is persisted: everything except transient session data
 * (sessionWords / sessionResults) and the arrays derived from wordProgress
 * (learnedWordIds / difficultWords), which LOAD_STATE recomputes.
 */
/** Seen-cards memory (also the My Words rotation): a re-seen word moves to the end; the oldest drop off. */
export const MAX_CARDS_SEEN = 2000;
function rememberSeenCards(prev: number[] | undefined, ids: number[]): number[] {
  const fresh = new Set(ids);
  return [...(prev ?? []).filter(id => !fresh.has(id)), ...fresh].slice(-MAX_CARDS_SEEN);
}

export function persistableState(state: AppState) {
  const { sessionWords, sessionResults, learnedWordIds, difficultWords, systemDark, ...persistable } = state;
  return persistable;
}

/**
 * Reads the saved state for LOAD_STATE.  When the save is not valid JSON, is
 * from an older schema, or holds entries the migration must drop, the raw
 * text is first copied to BACKUP_KEY — once; an existing backup is never
 * overwritten — so an upgrade or a repair can never destroy the only copy.
 * A save that is not valid JSON when that backup is already taken goes to its
 * own CORRUPT_KEY_PREFIX key, because the app starts fresh and the next
 * persist overwrites STORAGE_KEY.
 * A failed backup write does not block loading.  Resolves to null when
 * nothing usable is saved.
 */
export async function readSavedState(now: number): Promise<unknown> {
  const raw = await AsyncStorage.getItem(STORAGE_KEY);
  if (!raw) return null;
  let saved: unknown = null;
  let parsed = false;
  let needsBackup = true;
  try {
    saved = JSON.parse(raw);
    parsed = true;
    const { report } = migratePersistedState(saved, now);
    needsBackup = report.fromSchema < SCHEMA_VERSION || report.droppedEntries > 0 || report.invalidFields.length > 0;
  } catch {}
  if (needsBackup) {
    try {
      if (!(await AsyncStorage.getItem(BACKUP_KEY))) await AsyncStorage.setItem(BACKUP_KEY, raw);
      else if (!parsed) await AsyncStorage.setItem(`${CORRUPT_KEY_PREFIX}${now}`, raw);
    } catch {}
  }
  return saved;
}

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  // The first render already has the device appearance, so a system-dark
  // phone never flashes the light theme.
  const systemDark = useColorScheme() === 'dark';
  const [state, dispatch] = useReducer(reducer, initialState, s => reducer(s, { type: 'SET_SYSTEM_DARK', dark: systemDark }));
  const [isLoaded, setIsLoaded] = useState(false);

  useEffect(() => {
    dispatch({ type: 'SET_SYSTEM_DARK', dark: systemDark });
  }, [systemDark]);

  // ── Vocabulary source ──────────────────────────────────────────────────────
  // Preserved for future use. Does NOT affect the main lesson/quiz/progress
  // engine — all core flows always use the authoritative local word list.
  const [vocabularySource, setVocabularySource] = useState<WordSource>('local');

  // The authoritative word lists for the core learning engine, both of the
  // current meaning language (Phase 2, utils/meaningVocab).  Never replaced or
  // supplemented by API data — guarantees lesson and SRS stability.  Empty
  // until a meaning language is chosen (the gate in AppNavigator asks).
  //   new normal lessons   built-in words only (Phase 3C.1: custom words are
  //                        taught through My Words, not added to Kartlar)
  //   progress lookups     built-in and custom words, nothing shadowed, so a
  //                        word with progress is never orphaned
  const meaningLang = effectiveMeaningLang(state.meaningLang);
  const progress = progressPool(meaningLang, state.customWords);

  // Load persisted state once on mount
  useEffect(() => {
    readSavedState(Date.now()).then(saved => {
      if (saved !== null) dispatch({ type: 'LOAD_STATE', state: saved as Partial<AppState> });
      setIsLoaded(true);
    });
  }, []);

  // Roll the day when it changes while the app is running.  LOAD_STATE only
  // fires on cold start; coming back to the foreground is one trigger, and a
  // timer at the next local midnight is the other — an app left open on Home
  // gets no AppState change at midnight and would keep showing yesterday's
  // goal and streak.  JS timers stop while the app is suspended, so the timer
  // is re-armed on every return to the foreground.
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const armMidnightTimer = () => {
      if (timer) clearTimeout(timer);
      // +1 s lands safely inside the new day.
      timer = setTimeout(() => {
        dispatch({ type: 'CHECK_NEW_DAY' });
        armMidnightTimer();
      }, msUntilNextDay(Date.now()) + 1000);
    };
    armMidnightTimer();
    const sub = RNAppState.addEventListener('change', nextState => {
      if (nextState === 'active') {
        dispatch({ type: 'CHECK_NEW_DAY' });
        armMidnightTimer();
      }
    });
    return () => {
      if (timer) clearTimeout(timer);
      sub.remove();
    };
  }, []);

  // Persist on every change (skip until first load to avoid clobbering saved data).
  useEffect(() => {
    if (!isLoaded) return;
    AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(persistableState(state)));
  }, [state, isLoaded]);

  // ─── getDailyWords — new-words-only lesson pool ──────────────────────────
  //
  // Built-in words at the current level the user has never answered (and not
  // the previous lesson); custom words are not added (newLessonPool).  Answered words are routed through Tekrar Et (SRS
  // schedule) and Zorlandıklarım — the pools never overlap.  Selection rules
  // live in utils/reviewQueue.ts (selectNewLessonWords).
  const getDailyWords = (): Word[] =>
    selectNewLessonWords(newLessonPool(meaningLang), {
      level:             state.level,
      wordProgress:      state.wordProgress,
      lastLessonWordIds: state.lastLessonWordIds,
      cardsSeenWordIds:  state.cardsSeenWordIds,
      lessonSize:        state.lessonSize ?? 20,
    });

  // ─── Helper accessors ─────────────────────────────────────────────────────
  // Read from wordProgress (source of truth), not the derived cache arrays.
  // This guarantees freshness even when a screen is re-focused after being
  // frozen by react-freeze while another screen was active.
  const getDifficultWordObjects = (): Word[] =>
    selectDifficultWords(progress, state.wordProgress, Date.now());

  /** Tekrar Et: due reviews first (custom words included), capped; see buildReviewQueue. */
  const getReviewQueue = (cap: number): ReviewQueue =>
    buildReviewQueue(progress, state.wordProgress, {
      now: Date.now(),
      cap,
      lastReviewWordIds: state.lastReviewWordIds,
    });

  const getLastLessonWords = (): Word[] =>
    progress.filter(w => state.lastLessonWordIds.includes(w.id));

  // A paused lesson keeps the meaning language it started in, whatever the
  // setting says now; if that language is no longer offered its words are
  // gone and the lesson is discarded (useLessonStart) — progress stays.
  const getActiveLessonWords = (): Word[] =>
    activeLessonWords(state.activeLesson, state.customWords);

  // ─── Supplementary API words ───────────────────────────────────────────────
  // Isolated from the core learning engine. API words returned here:
  //   - are NOT tracked in wordProgress
  //   - do NOT affect learnedWordIds, difficultWords, or seen counts
  //   - are NOT used by getDailyWords, getDifficultWordObjects, or getLastLessonWords
  // Safe to display alongside local content (e.g. explore/browse screens).
  const getSupplementaryApiWords = (): Promise<Word[]> =>
    getWords({ source: 'api' });

  return (
    <AppContext.Provider
      value={{ state, dispatch, isLoaded, vocabularySource, setVocabularySource, getDailyWords, getDifficultWordObjects, getReviewQueue, getLastLessonWords, getActiveLessonWords, getSupplementaryApiWords }}
    >
      {children}
    </AppContext.Provider>
  );
};

export const useApp = (): AppContextValue => {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
};
