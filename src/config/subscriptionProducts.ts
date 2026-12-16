/**
 * src/config/subscriptionProducts.ts
 *
 * Single source of truth for subscription product IDs and plan metadata.
 *
 * ─── Replacing product IDs ─────────────────────────────────────────────────────
 *
 *   1. Open App Store Connect → Your App → Subscriptions
 *   2. Create a subscription group (e.g. "WordSwipe Premium")
 *   3. Add two products with the IDs below (or change the IDs to match what
 *      you registered in App Store Connect)
 *   4. Replace the strings here — no other file needs to change
 *
 * ─── Android (future) ─────────────────────────────────────────────────────────
 *
 *   When adding Android, register the same IDs in Google Play Console →
 *   Subscriptions, then add the platform-specific offer tokens to each entry.
 */

import { t } from '../i18n/strings';

// ─── Product IDs ───────────────────────────────────────────────────────────────

export const PRODUCT_IDS = {
  /** Monthly rolling subscription. */
  MONTHLY: 'com.wordswipe.premium.monthly',
  /** Annual subscription. */
  YEARLY:  'com.wordswipe.premium.yearly',
} as const;

export type ProductId = typeof PRODUCT_IDS[keyof typeof PRODUCT_IDS];

/** All active product IDs as a flat array — passed to fetchProducts(). */
export const ALL_PRODUCT_IDS: readonly ProductId[] = Object.values(PRODUCT_IDS);

// ─── Plan metadata ─────────────────────────────────────────────────────────────
//
// Prices are NEVER hard-coded: the paywall shows only the store's localized
// price, and offers no purchase when it could not be loaded.

export interface PlanMeta {
  /** Matches one of the PRODUCT_IDS values. */
  productId: ProductId;
  /** Key used internally and for the plan selector. */
  key: 'monthly' | 'yearly';
  /** Display name shown in the plan card, in the UI language. */
  displayName: string;
  /** Subscription length, shown next to the price (required disclosure). */
  periodLabel: string;
}

export const PLAN_META: Record<ProductId, PlanMeta> = {
  [PRODUCT_IDS.YEARLY]: {
    productId:   PRODUCT_IDS.YEARLY,
    key:         'yearly',
    // Getters: read at render, so they follow the UI language.
    get displayName() { return t('plan.yearly.name'); },
    get periodLabel() { return t('plan.yearly.period'); },
  },
  [PRODUCT_IDS.MONTHLY]: {
    productId:   PRODUCT_IDS.MONTHLY,
    key:         'monthly',
    get displayName() { return t('plan.monthly.name'); },
    get periodLabel() { return t('plan.monthly.period'); },
  },
};

/** Ordered list for UI rendering: yearly first, then monthly. */
export const ORDERED_PLANS: PlanMeta[] = [
  PLAN_META[PRODUCT_IDS.YEARLY],
  PLAN_META[PRODUCT_IDS.MONTHLY],
];
