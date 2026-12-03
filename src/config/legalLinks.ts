/**
 * src/config/legalLinks.ts
 *
 * External legal / account pages linked from the paywall and the AI consent
 * modal.  Opened with Linking.openURL.
 */

export const PRIVACY_POLICY_URL = 'https://anilgoktepe.github.io/wordswipe/privacy.html';

/** Apple's standard EULA — the app has no custom licence agreement. */
export const TERMS_OF_USE_URL = 'https://www.apple.com/legal/internet-services/itunes/dev/stdeula/';

/** Fallback when the native "manage subscriptions" sheet cannot be opened. */
export const MANAGE_SUBSCRIPTIONS_URL = 'https://apps.apple.com/account/subscriptions';
