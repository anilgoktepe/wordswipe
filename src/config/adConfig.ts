/**
 * adConfig.ts  (web fallback)
 *
 * Metro picks adConfig.native.ts for iOS/Android (real AdMob constants).
 * This file is used by the web bundle where react-native-google-mobile-ads
 * is unavailable.
 *
 * The unit ids are null here — they are
 * never called on web (AdBanner.native.tsx and useInterstitialAd.native.ts
 * are both excluded from the web bundle by Metro's platform extension rules).
 * They are exported only so TypeScript is satisfied when type-checking
 * files that import from this module path.
 */

import type { AdMode } from '../utils/adPolicy';

/** No ads on web. */
export const AD_MODE: AdMode = 'off';

/** Never used on web; exists for TypeScript type parity with adConfig.native.ts. */
export const BANNER_UNIT_ID: string | null = null;

/** Never used on web; exists for TypeScript type parity with adConfig.native.ts. */
export const INTERSTITIAL_UNIT_ID: string | null = null;

/** Never used on web; exists for TypeScript type parity with adConfig.native.ts. */
export const REWARDED_UNIT_ID: string | null = null;

/** Total ads (banner + interstitial combined) shown per calendar day per free user. */
export const MAX_DAILY_ADS = 2;

/** Maximum interstitial ads shown per app session. */
export const MAX_SESSION_INTERSTITIALS = 1;
