/**
 * adConfig.native.ts  (iOS + Android)
 *
 * Central source of truth for the ad mode, the active AdMob unit ids and the
 * ad frequency limits.  Metro picks this file over adConfig.ts on native.
 *
 * ─── Mode and ids ────────────────────────────────────────────────────────────
 *
 * EXPO_PUBLIC_AD_MODE (set per build profile in eas.json) chooses test,
 * production or off — rules in utils/adPolicy.ts.  Unset: test in development,
 * off in a release build.
 *
 * Production unit ids → src/config/admobUnits.json (an empty string = that
 *   format is off).  Get them from https://apps.admob.com → Apps → Ad units.
 * App ids → ADMOB_APP_ID_IOS / ADMOB_APP_ID_ANDROID build env vars, read by
 *   app.config.js, which fails an EAS release build when one is missing.
 *
 * A null unit id means: never request that format.
 */

import { Platform } from 'react-native';
import { resolveAdMode, resolveAdUnits, type AdMode } from '../utils/adPolicy';
import PRODUCTION_AD_UNITS from './admobUnits.json';

export const AD_MODE: AdMode = resolveAdMode(process.env.EXPO_PUBLIC_AD_MODE, __DEV__);

const units = resolveAdUnits(AD_MODE, Platform.OS === 'ios' ? 'ios' : 'android', PRODUCTION_AD_UNITS);

export const BANNER_UNIT_ID: string | null       = units.banner;
export const INTERSTITIAL_UNIT_ID: string | null = units.interstitial;
export const REWARDED_UNIT_ID: string | null     = units.rewarded;

// ─── Frequency caps ───────────────────────────────────────────────────────────

/** Total ads (banner + interstitial combined) shown per calendar day per free user. */
export const MAX_DAILY_ADS = 2;

/**
 * Maximum interstitial ads shown per app session.
 * Prevents the interstitial from firing on every lesson completion
 * even when the daily cap hasn't been reached yet.
 */
export const MAX_SESSION_INTERSTITIALS = 1;
