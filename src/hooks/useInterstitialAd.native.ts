/**
 * useInterstitialAd.native.ts  (iOS + Android)
 *
 * Hook that loads and shows an interstitial ad in a controlled way:
 *   - respects the shared daily cap (MAX_DAILY_ADS)
 *   - caps at MAX_SESSION_INTERSTITIALS per app session
 *   - never shown to premium users
 *   - only at an ad break (utils/adPolicy adBreakAllowed): not in the first
 *     session, never in a redo — the caller passes that as `eligible`
 *   - never requested before the consent gate allows ads
 *   - dispatches RECORD_AD_SHOWN so the daily counter stays accurate
 *   - silently no-ops if the ad fails to load
 *
 * Usage (inside any screen component):
 *   const { showInterstitial } = useInterstitialAd(eligible);
 *   // await showInterstitial() at a natural break point (leaving Results):
 *   // it resolves when the ad is closed, or at once when none is shown
 *
 * Metro picks this file on native; useInterstitialAd.ts is the web no-op.
 */

import { useEffect, useRef } from 'react';
// Guard: react-native-google-mobile-ads is unavailable in Expo Go.
let InterstitialAd: any = null;
let AdEventType: any = null;
try {
  ({ InterstitialAd, AdEventType } = require('react-native-google-mobile-ads'));
} catch { /* Expo Go — native module not available */ }
import { useApp } from '../context/AppContext';
import {
  INTERSTITIAL_UNIT_ID,
  MAX_DAILY_ADS,
  MAX_SESSION_INTERSTITIALS,
} from '../config/adConfig';
import { adConsent, useAdsAllowed } from '../services/adConsent';
import { canRequestAd, createAdShowGate } from '../utils/adPolicy';

// Module-level counter — resets to 0 each time the JS bundle is loaded
// (i.e. each cold start), which is exactly the "per session" scope we want.
let sessionInterstitialsShown = 0;

export function useInterstitialAd(eligible: boolean) {
  const { state, dispatch } = useApp();
  const adRef = useRef<any>(null);
  const loadedRef = useRef(false);
  const closedRef = useRef<(() => void) | null>(null);
  const showGateRef = useRef(createAdShowGate());
  const adsAllowed = useAdsAllowed();

  // Pre-load the interstitial as soon as the hook mounts, but only if it
  // will potentially be eligible to show (skip the network request for
  // premium users or when both caps are already reached).
  useEffect(() => {
    if (!InterstitialAd) return; // Expo Go: native module unavailable
    if (!eligible) return;
    if (!canRequestAd({ unitId: INTERSTITIAL_UNIT_ID, isPremium: state.isPremium, adsAllowed })) return;
    const dailyCapReached = state.dailyAdsShown >= MAX_DAILY_ADS;
    const sessionCapReached = sessionInterstitialsShown >= MAX_SESSION_INTERSTITIALS;

    if (dailyCapReached || sessionCapReached) return;

    const ad = InterstitialAd.createForAdRequest(INTERSTITIAL_UNIT_ID!, {
      requestNonPersonalizedAdsOnly: true,
    });

    const unsubLoaded = ad.addAdEventListener(AdEventType.LOADED, () => {
      loadedRef.current = true;
    });

    const unsubClosed = ad.addAdEventListener(AdEventType.CLOSED, () => {
      // Count the impression only after the user dismisses — this matches
      // when the user has actually seen the ad.
      sessionInterstitialsShown += 1;
      dispatch({ type: 'RECORD_AD_SHOWN' });
      loadedRef.current = false;
      closedRef.current?.();
    });

    // A failed load or show must not leave the caller waiting for a close.
    const unsubError = ad.addAdEventListener(AdEventType.ERROR, () => {
      loadedRef.current = false;
      closedRef.current?.();
    });

    ad.load();
    adRef.current = ad;

    return () => {
      unsubLoaded();
      unsubClosed();
      unsubError();
      // A consent change re-creates the ad: never show one that has not loaded.
      adRef.current = null;
      loadedRef.current = false;
    };
  }, [adsAllowed]); // eslint-disable-line react-hooks/exhaustive-deps

  /**
   * Call this at a natural break point (leaving Results).  Resolves when the
   * ad is closed — so the screen that shows it stays mounted and counts the
   * impression — or at once when no ad is shown (not loaded, not eligible),
   * or after INTERSTITIAL_TIMEOUT_MS.  A second call while the ad is up
   * shows nothing and gets the same wait.
   */
  function showInterstitial(): Promise<void> {
    if (!eligible) return Promise.resolve();
    if (!canRequestAd({ unitId: INTERSTITIAL_UNIT_ID, isPremium: state.isPremium, adsAllowed: adConsent.allowed() })) return Promise.resolve();
    if (state.dailyAdsShown >= MAX_DAILY_ADS) return Promise.resolve();
    if (sessionInterstitialsShown >= MAX_SESSION_INTERSTITIALS) return Promise.resolve();
    if (!loadedRef.current || !adRef.current) return Promise.resolve();

    const ad = adRef.current;
    return showGateRef.current(done => {
      closedRef.current = () => { closedRef.current = null; done(); };
      Promise.resolve(ad.show()).catch(() => closedRef.current?.());
    });
  }

  return { showInterstitial };
}
