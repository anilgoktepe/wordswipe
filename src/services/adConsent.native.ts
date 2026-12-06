/**
 * src/services/adConsent.native.ts  (iOS + Android)
 *
 * The app's single consent gate for ads, backed by Google's User Messaging
 * Platform (bundled with react-native-google-mobile-ads — no extra package).
 * Rules and tests: utils/adPolicy.ts (createConsentGate).
 *
 * Started by hooks/useAdBootstrap.ts for free users only.  Ad code checks
 * adConsent.allowed() / useAdsAllowed() before every request.
 */

import { useSyncExternalStore } from 'react';
import { createConsentGate, type ConsentDeps, type ConsentStatus } from '../utils/adPolicy';

// Guard: react-native-google-mobile-ads is unavailable in Expo Go.
let deps: ConsentDeps | null = null;
try {
  const { AdsConsent, default: mobileAds } = require('react-native-google-mobile-ads');
  deps = {
    gatherConsent:          () => AdsConsent.gatherConsent(),
    getConsentInfo:         () => AdsConsent.getConsentInfo(),
    initialize:             () => mobileAds().initialize(),
    showPrivacyOptionsForm: () => AdsConsent.showPrivacyOptionsForm(),
  };
} catch { /* Expo Go — native module not available: the gate never allows ads */ }

export const adConsent = createConsentGate(deps);

/** Re-renders when consent allows or stops ads. */
export function useAdsAllowed(): boolean {
  return useSyncExternalStore(adConsent.subscribe, adConsent.allowed);
}

/** pending until this launch's first consent decision, then allowed / denied. */
export function useConsentStatus(): ConsentStatus {
  return useSyncExternalStore(adConsent.subscribe, adConsent.status);
}

/** True when UMP requires a privacy options entry point (e.g. EEA/UK). */
export function usePrivacyOptionsRequired(): boolean {
  return useSyncExternalStore(adConsent.subscribe, adConsent.privacyOptionsRequired);
}
