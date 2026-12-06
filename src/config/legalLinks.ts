/**
 * src/config/legalLinks.ts
 *
 * External legal / account pages linked from the paywall and the AI consent
 * modal.  Opened with Linking.openURL.
 */

export const PRIVACY_POLICY_URL = 'https://anilgoktepe.github.io/wordswipe/privacy.html';

/** Apple's standard EULA — the app has no custom licence agreement. */
export const TERMS_OF_USE_URL = 'https://www.apple.com/legal/internet-services/itunes/dev/stdeula/';

/**
 * The app's Apple ID (App Store Connect → App Information → Apple ID), the
 * same value as eas.json submit.production.ios.ascAppId — scripts/ad-policy-test.ts
 * keeps the two equal.  Verify it in App Store Connect before release.
 */
export const APP_STORE_ID = '6773486047';

/** Opens the App Store's write-a-review sheet for this app. */
export const APP_STORE_REVIEW_URL = `https://apps.apple.com/app/id${APP_STORE_ID}?action=write-review`;

/** Fallback when the native "manage subscriptions" sheet cannot be opened. */
export const MANAGE_SUBSCRIPTIONS_URL = 'https://apps.apple.com/account/subscriptions';
