/**
 * src/services/adConsent.ts  (web)
 *
 * No ads on web: the gate has no SDK and never allows ads.
 * Native: adConsent.native.ts.
 */

import { createConsentGate } from '../utils/adPolicy';

export const adConsent = createConsentGate(null);

export function useAdsAllowed(): boolean {
  return false;
}

export function usePrivacyOptionsRequired(): boolean {
  return false;
}
