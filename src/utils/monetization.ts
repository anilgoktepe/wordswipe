// ─── WordSwipe Monetization Utilities ────────────────────────────────────────
// Single source of truth for all free-tier caps and rewarded-ad entry points.
//
// Rewarded ad implementation: src/services/rewardedAdService{.native}.ts
//   • Native (iOS/Android) → real AdMob RewardedAd via react-native-google-mobile-ads
//   • Web                  → safe no-op stub (always returns false)
//
// Callers (HomeScreen, ResultsScreen) import showRewardedAd and
// isRewardedAdReady from here — the platform split is invisible to them.

import { t } from '../i18n/strings';

// ─── Free-tier caps ──────────────────────────────────────────────────────────

/** Lesson sizes available without a subscription. Only 5 for free users; 8+ require Premium. */
export const FREE_LESSON_SIZES: readonly number[] = [5];

/** Full set of lesson sizes shown in the picker (all but 5 are premium-gated for free users). */
export const ALL_LESSON_SIZES: readonly number[] = [5, 8, 10, 15, 20];

/** Max words dispatched per session for free users (lesson / review / word-mgmt).
 *  Free users get 5-word lessons. The rewarded +5 bonus raises this to 10 for one session. */
export const FREE_SESSION_CAP = 5;

/** The Premium-only lesson sizes as copy in the UI language ("8, 10, 15 ve 20" / "8, 10, 15 and 20"), so no
 *  screen repeats the numbers by hand (Phase 1.1). */
export function premiumLessonSizesText(): string {
  const sizes = ALL_LESSON_SIZES.filter(n => n > FREE_SESSION_CAP).map(String);
  return sizes.length > 1 ? `${sizes.slice(0, -1).join(', ')} ${t('common.and')} ${sizes[sizes.length - 1]}` : sizes.join('');
}

/** Max words in a Sentence Builder queue for free users. */
export const FREE_SENTENCE_SESSION_CAP = 5;

// ─── Feature flags ────────────────────────────────────────────────────────────

/**
 * When true, forces isPremium = true throughout the entire app, bypassing all
 * free-tier session caps, lesson-size locks, ad gates, and retry gates.
 * Cascades automatically — no per-screen changes needed.
 * INTERNAL TESTFLIGHT QA ONLY — MUST be false before App Store public release.
 */
export const DEBUG_FORCE_PREMIUM = false;

/**
 * When true, bypasses the "daily base session already started" gate in
 * HomeScreen so free users can press "Derse Başla" unlimited times per day.
 * Keep false in all non-debug builds.
 * INTERNAL TESTING ONLY — must be set back to false before external beta / TestFlight.
 */
export const DEBUG_BYPASS_DAILY_LESSON_GATE = false;

// ─── Rewarded Ad ─────────────────────────────────────────────────────────────
//
// The implementation lives in src/services/rewardedAdService:
//   • rewardedAdService.native.ts  — real AdMob rewarded ad (iOS + Android)
//   • rewardedAdService.ts         — web stub (always returns false, no-op)
//
// Metro automatically selects the correct file for each platform.
// All callers import from this module — no ad SDK code scattered elsewhere.

export type {
  RewardedAdCallback,
} from '../services/rewardedAdService';

export {
  showRewardedAd,
  isRewardedAdReady,
  startRewardedPreload,
  stopRewardedAds,
} from '../services/rewardedAdService';
