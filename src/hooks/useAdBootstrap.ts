/**
 * useAdBootstrap — starts ads for a free user, and only then.
 *
 * Once saved progress (and with it the Premium flag) has loaded and the first
 * subscription check of this launch has answered, a free user
 * in an ad-serving build (AD_MODE test/production) goes through the consent
 * gate (Google UMP — once per launch).  Rewarded ads preload only while the
 * gate allows ads; Premium or a withdrawn consent stops them.  Banner and
 * interstitial read the same gate (useAdsAllowed / adConsent.allowed).
 *
 * Premium users are never asked for ad consent and never request an ad.
 * Rules: utils/adPolicy.ts.
 */

import { useEffect } from 'react';
import { AD_MODE, REWARDED_UNIT_ID } from '../config/adConfig';
import { adConsent } from '../services/adConsent';
import { shouldStartAds } from '../utils/adPolicy';
import { startRewardedPreload, stopRewardedAds } from '../utils/monetization';

export function useAdBootstrap(isLoaded: boolean, isPremium: boolean, entitlementChecked: boolean): void {
  useEffect(() => {
    if (!shouldStartAds({ mode: AD_MODE, isLoaded, isPremium, entitlementChecked })) {
      stopRewardedAds();
      return;
    }
    const sync = () => {
      if (adConsent.allowed()) startRewardedPreload(REWARDED_UNIT_ID);
      else stopRewardedAds();
    };
    const unsubscribe = adConsent.subscribe(sync);
    void adConsent.ensure();
    sync();
    return unsubscribe;
  }, [isLoaded, isPremium, entitlementChecked]);
}
