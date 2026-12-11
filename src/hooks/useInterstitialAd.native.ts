/**
 * useInterstitialAd.native.ts  (iOS + Android)
 *
 * Hook that loads and shows an interstitial ad in a controlled way:
 *   - its own daily cap, apart from the banner's (utils/adPolicy AD_FREQUENCY)
 *   - never within the gap after another full-screen ad (interstitial or
 *     rewarded); the cap and the gap are saved, so a restart resets neither
 *   - never shown to premium users
 *   - only at an ad break (utils/adPolicy adBreakAllowed): not in the first
 *     session, never in a redo — the caller passes that as `eligible`
 *   - never requested before the consent gate allows ads
 *   - dispatches RECORD_AD_SHOWN (interstitial) as the ad is shown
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
import { INTERSTITIAL_UNIT_ID } from '../config/adConfig';
import { adConsent, useAdsAllowed } from '../services/adConsent';
import { AD_FREQUENCY, canRequestAd, createAdShowGate, interstitialAllowed } from '../utils/adPolicy';

export function useInterstitialAd(eligible: boolean) {
  const { state, dispatch } = useApp();
  const adRef = useRef<any>(null);
  const loadedRef = useRef(false);
  const closedRef = useRef<(() => void) | null>(null);
  const showGateRef = useRef(createAdShowGate());
  const adsAllowed = useAdsAllowed();

  // Pre-load the interstitial as soon as the hook mounts, but only if it
  // will potentially be eligible to show (skip the network request for
  // premium users or when today's interstitials are used up).  The gap is
  // checked at show time: it may end while Results is open.
  useEffect(() => {
    if (!InterstitialAd) return; // Expo Go: native module unavailable
    if (!eligible) return;
    if (!canRequestAd({ unitId: INTERSTITIAL_UNIT_ID, isPremium: state.isPremium, adsAllowed })) return;
    if (state.dailyInterstitialsShown >= AD_FREQUENCY.interstitialsPerDay) return;

    const ad = InterstitialAd.createForAdRequest(INTERSTITIAL_UNIT_ID!, {
      requestNonPersonalizedAdsOnly: true,
    });

    const unsubLoaded = ad.addAdEventListener(AdEventType.LOADED, () => {
      loadedRef.current = true;
    });

    const unsubClosed = ad.addAdEventListener(AdEventType.CLOSED, () => {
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
    if (!interstitialAllowed({ adBreak: eligible, interstitialsShownToday: state.dailyInterstitialsShown, lastFullScreenAdAt: state.lastFullScreenAdAt, now: Date.now() })) return Promise.resolve();
    if (!loadedRef.current || !adRef.current) return Promise.resolve();

    const ad = adRef.current;
    return showGateRef.current(done => {
      closedRef.current = () => { closedRef.current = null; done(); };
      // Counted (and the gap started) as it is shown, not on CLOSED: an ad
      // left open past the 60 s wait — Results gone, listener removed — or a
      // killed app still counts.  A show that fails uses up one: the safe side.
      dispatch({ type: 'RECORD_AD_SHOWN', format: 'interstitial' });
      Promise.resolve(ad.show()).catch(() => closedRef.current?.());
    });
  }

  return { showInterstitial };
}
