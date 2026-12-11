/**
 * src/services/subscriptionService.ts
 *
 * Production-ready subscription service for WordSwipe.
 * Wraps react-native-iap v14 (Nitro-based) for iOS-first in-app purchases.
 *
 * ─── Architecture ──────────────────────────────────────────────────────────────
 *
 *   This module owns the IAP connection lifecycle and all purchase/restore logic.
 *   It is intentionally NOT a React component — it's a plain async module so it
 *   can be initialized early and reused across the component tree.
 *
 *   The purchase flow is event-driven (StoreKit's model):
 *     1. Set up purchaseUpdatedListener + purchaseErrorListener at init
 *     2. Call requestPurchase() — this opens the StoreKit sheet
 *     3. When the user completes/cancels, listeners fire
 *     4. A completed purchase's signed transaction (JWS) is sent to the server
 *        (entitlementService.verifyTransactions); only its answer grants Premium
 *
 * ─── Security note ────────────────────────────────────────────────────────────
 *
 *   Entitlement is decided server-side (POST /api/entitlement/verify: App Store
 *   signature, current status from the App Store Server API).  A StoreKit
 *   event, getAvailablePurchases() or any other client-side signal never sets
 *   Premium on its own.  Paid features are gated on the server regardless of
 *   what the app believes.
 *
 *   A transaction is finished only after the server answered (Premium or
 *   not).  If the server could not be reached it stays unfinished, so StoreKit
 *   delivers it again and the app re-verifies on the next launch.
 *
 * ─── iOS setup needed ─────────────────────────────────────────────────────────
 *
 *   After `npm install react-native-iap`, run:
 *     cd ios && pod install && cd ..
 *
 *   No Podfile changes required — autolinking handles it.
 */

import {
  initConnection,
  endConnection,
  fetchProducts,
  requestPurchase,
  getAvailablePurchases,
  finishTransaction,
  purchaseUpdatedListener,
  purchaseErrorListener,
  ErrorCode,
} from 'react-native-iap';
import type { Purchase, EventSubscription } from 'react-native-iap';
import { ALL_PRODUCT_IDS } from '../config/subscriptionProducts';
import { clearSession, fetchPremiumPolicy, lastKnownAccessUntil, setTransactionSource, verifyTransactions } from './entitlementService';
import { offlinePremiumLapsed, type PremiumSales } from '../config/premiumPolicy';

// ─── Public types ──────────────────────────────────────────────────────────────

/** Product metadata fetched from the store. */
export interface SubscriptionProduct {
  /** The product ID as registered in App Store Connect. */
  id: string;
  /** Localized price string from the store (e.g. "₺999.00" or "999 TL"). */
  localizedPrice: string;
  /** Localized product title from the store. */
  title: string;
  /** Numeric price from the store, for comparing plans; null when the store gave none. */
  price: number | null;
  /** ISO currency code of `price`; null when the store gave none. */
  currency: string | null;
}

export type PurchaseResult =
  /** The server verified the purchase: Premium is on. */
  | { status: 'verified' }
  /** Waiting for approval (Ask to Buy / deferred payment).  Not Premium. */
  | { status: 'pending' }
  | { status: 'cancelled' }
  /** StoreKit completed the purchase but the server could not be reached yet. */
  | { status: 'unverified' }
  /** The server answered: this purchase is not an active subscription. */
  | { status: 'not_premium'; reason: string }
  /** Not started: the server says Premium is not for sale (paid AI not configured). */
  | { status: 'not_for_sale' }
  /** Not started: the server's sales policy could not be read (temporary — retry). */
  | { status: 'sales_unavailable' }
  | { status: 'failed'; error: string };

export type RestoreResult =
  | { status: 'restored' }
  | { status: 'none' }
  | { status: 'unavailable' };

// ─── Module-level state ────────────────────────────────────────────────────────
//
// A module-level singleton is appropriate here because:
//   • The IAP connection is a single OS-level resource
//   • Multiple concurrent purchases are not supported by StoreKit
//   • React's component lifecycle (mount/unmount) does not match the connection
//     lifecycle (which should persist across navigation)

let _connected = false;
let _purchaseSub:  EventSubscription | null = null;
let _errorSub:     EventSubscription | null = null;

/**
 * Resolve callback for the currently in-flight purchase.
 * Only one purchase can be pending at a time.
 */
let _pendingResolve: ((result: PurchaseResult) => void) | null = null;
/** Told when StoreKit has completed and the server verification starts. */
let _onVerifying: (() => void) | null = null;
/** True while a purchase asks the server's sales policy (before StoreKit opens). */
let _checkingSales = false;

/**
 * The purchase in flight (C-L1).  While the sheet is open StoreKit can
 * deliver other transactions of ours: an unfinished one from an earlier
 * session, a renewal, an Ask to Buy approval, another product.  Only a
 * transaction of the requested product dated from the purchase on is its
 * own; any other is still verified, finished and reported as usual, but its
 * answer is only kept — it ends the purchase only if StoreKit's flow ends
 * without an answer of its own (so a device clock far ahead of Apple's,
 * which makes the own transaction look old, cannot leave the purchase
 * hanging).
 */
interface PurchaseFlight {
  sku: string;
  startedAt: number;
  /** An own transaction is being verified: its answer ends the purchase. */
  ownSeen: boolean;
  /** StoreKit's flow has ended (and FLOW_END_GRACE_MS passed). */
  flowEnded: boolean;
  /** Another transaction's answer, a Premium one preferred. */
  held: PurchaseResult | null;
}
let _flight: PurchaseFlight | null = null;

/** Apple's transaction date may trail this device's clock by this much. */
const PURCHASE_CLOCK_SKEW_MS = 5 * 60_000;
/**
 * requestPurchase settles when StoreKit's flow ends; the purchase event is
 * emitted just before, but the two reach JS separately.
 */
const FLOW_END_GRACE_MS = 1_500;

/**
 * Called with the server's answer whenever one arrives (purchase, restore,
 * refresh, a transaction redelivered by StoreKit).  Wired to
 * `dispatch({ type: 'SET_PREMIUM', isPremium })` by useEntitlementSync.
 */
let _onEntitlementChanged: ((isPremium: boolean) => void) | null = null;

/** Set of our product IDs as strings for fast membership checks. */
const _ourProductIds = new Set<string>(ALL_PRODUCT_IDS as string[]);

// ─── Internal: signed transactions ────────────────────────────────────────────

const _JWS_SHAPE = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;

/** The App Store signed transaction (JWS) of a purchase, if it has one. */
function _jwsOf(purchase: Purchase): string | null {
  const token = purchase.purchaseToken;
  // On iOS v14 puts the JWS in purchaseToken, falling back to the bare
  // transaction id when there is none — which the server cannot verify.
  return typeof token === 'string' && _JWS_SHAPE.test(token) ? token : null;
}

/** Our active purchases on this Apple ID, newest first; null if the store failed. */
async function _ourActivePurchases(): Promise<Purchase[] | null> {
  if (!_connected) return null;
  try {
    const purchases = await getAvailablePurchases({ onlyIncludeActiveItemsIOS: true });
    return purchases
      .filter(p => _ourProductIds.has(p.productId))
      .sort((a, b) => b.transactionDate - a.transactionDate);
  } catch {
    return null;
  }
}

function _newestJws(purchases: Purchase[]): string[] {
  const out: string[] = [];
  for (const p of purchases) {
    const jws = _jwsOf(p);
    if (jws && !out.includes(jws)) out.push(jws);
    if (out.length === 3) break;
  }
  return out;
}

async function _collectOurTransactions(): Promise<string[] | null> {
  const purchases = await _ourActivePurchases();
  return purchases === null ? null : _newestJws(purchases);
}

async function _finish(purchases: Purchase[]): Promise<void> {
  for (const purchase of purchases) {
    try {
      await finishTransaction({ purchase, isConsumable: false });
    } catch {
      // Non-fatal: StoreKit redelivers an unfinished transaction later.
    }
  }
}

function _resolvePurchase(result: PurchaseResult): void {
  const resolve = _pendingResolve;
  _pendingResolve = null;
  _onVerifying = null;
  _flight = null;
  resolve?.(result);
}

function _isOwnTransaction(flight: PurchaseFlight, purchase: Purchase): boolean {
  if (purchase.productId !== flight.sku) return false;
  // A pending transaction carries no meaningful date.
  return purchase.purchaseState === 'pending'
    || purchase.transactionDate >= flight.startedAt - PURCHASE_CLOCK_SKEW_MS;
}

/** A transaction's answer, for the purchase that was in flight when it arrived. */
function _answerPurchase(flight: PurchaseFlight | null, own: boolean, result: PurchaseResult): void {
  if (!flight || flight !== _flight) return; // no purchase in flight, or a later one
  if (own || (flight.flowEnded && !flight.ownSeen)) {
    _resolvePurchase(result);
  } else if (flight.held?.status !== 'verified') {
    flight.held = result;
  }
}

function _purchaseFlowEnded(flight: PurchaseFlight): void {
  setTimeout(() => {
    if (flight !== _flight) return;
    flight.flowEnded = true;
    if (!flight.ownSeen && flight.held) _resolvePurchase(flight.held);
  }, FLOW_END_GRACE_MS);
}

// ─── Internal: listeners ──────────────────────────────────────────────────────

function _attachListeners(): void {
  // Remove any existing listeners first (guards against double-attach).
  _purchaseSub?.remove();
  _errorSub?.remove();

  // ── Purchase update listener ───────────────────────────────────────────────
  //
  // Fires on:
  //   • A new purchase (or one waiting for approval: purchaseState 'pending')
  //   • Unfinished transactions from a previous session, renewals and
  //     approved Ask to Buy requests — with or without a purchase in flight
  //     (only the purchase's own transaction answers it, see PurchaseFlight)
  //
  _purchaseSub = purchaseUpdatedListener(async (purchase: Purchase) => {
    if (!_ourProductIds.has(purchase.productId)) return; // ignore unrelated products

    const flight = _flight;
    const own = flight !== null && _isOwnTransaction(flight, purchase);

    if (purchase.purchaseState === 'pending') {
      _answerPurchase(flight, own, { status: 'pending' });
      return; // not Premium, not finished
    }

    const jws = _jwsOf(purchase);
    if (!jws) {
      _answerPurchase(flight, own, { status: 'unverified' });
      return;
    }

    if (own) {
      flight.ownSeen = true;
      _onVerifying?.();
    }
    const answer = await verifyTransactions([jws]);

    if (answer.kind === 'premium') {
      _onEntitlementChanged?.(true);
      await _finish([purchase]);
      _answerPurchase(flight, own, { status: 'verified' });
    } else if (answer.kind === 'not_premium') {
      // The server answered: acknowledge the transaction, grant nothing.
      await _finish([purchase]);
      _answerPurchase(flight, own, { status: 'not_premium', reason: answer.reason });
    } else {
      // Server unreachable: leave the transaction unfinished so StoreKit
      // redelivers it and the next launch verifies again.
      _answerPurchase(flight, own, { status: 'unverified' });
    }
  });

  // ── Purchase error listener ────────────────────────────────────────────────
  //
  // Fires when the user cancels, payment is declined or deferred, or an IAP
  // error occurs.
  //
  _errorSub = purchaseErrorListener((error) => {
    if (!_pendingResolve) return; // no purchase in flight — discard

    if (error.code === ErrorCode.UserCancelled) {
      _resolvePurchase({ status: 'cancelled' });
    } else if (error.code === ErrorCode.DeferredPayment || error.code === ErrorCode.Pending) {
      _resolvePurchase({ status: 'pending' });
    } else {
      _resolvePurchase({ status: 'failed', error: error.message ?? 'Purchase failed' });
    }
  });
}

// ─── Public API ────────────────────────────────────────────────────────────────

/**
 * Initialize the IAP connection and attach purchase listeners.
 *
 * Called once at app start (useEntitlementSync) and again, as a no-op, by the
 * Premium screen.  Safe to call multiple times.
 *
 * @param onEntitlementChanged - Receives every server answer.  Only the
 *   app-level caller passes it; a later call without it keeps the existing one.
 *
 * @returns true on success, false if the store is unavailable.
 */
export async function initSubscriptions(
  onEntitlementChanged?: (isPremium: boolean) => void,
): Promise<boolean> {
  if (onEntitlementChanged) _onEntitlementChanged = onEntitlementChanged;

  if (_connected) return true;

  try {
    // Listeners must be attached BEFORE initConnection, because iOS can deliver
    // pending transactions immediately during the connection setup call.
    _attachListeners();
    await initConnection();
    _connected = true;
    setTransactionSource(_collectOurTransactions);
    return true;
  } catch (err) {
    console.warn('[subscriptionService] initConnection failed:', err);
    _purchaseSub?.remove();
    _errorSub?.remove();
    return false;
  }
}

/**
 * Fetch subscription product metadata from the store.
 *
 * Returns store-localized prices and titles, so the paywall always shows the
 * correct currency/amount for the user's region.
 *
 * Falls back to an empty array if the store is unreachable — the paywall then
 * says the price could not be loaded and does not offer the purchase.
 */
export async function loadSubscriptionProducts(): Promise<SubscriptionProduct[]> {
  try {
    const raw = await fetchProducts({
      skus:  [...ALL_PRODUCT_IDS],
      type:  'subs',
    });

    return raw.map(p => {
      const product = p as Record<string, unknown>; // v14 uses discriminated unions
      return {
        id:             String(product.id ?? ''),
        localizedPrice: String(product.displayPrice ?? product.localizedPrice ?? ''),
        title:          String(product.displayNameIOS ?? product.title ?? product.id ?? ''),
        price:          typeof product.price === 'number' && Number.isFinite(product.price) && product.price > 0 ? product.price : null,
        currency:       typeof product.currency === 'string' && product.currency.length > 0 ? product.currency : null,
      };
    }).filter(p => p.localizedPrice.length > 0);
  } catch (err) {
    console.warn('[subscriptionService] fetchProducts failed:', err);
    return [];
  }
}

/**
 * Initiate a subscription purchase.
 *
 * Opens the native StoreKit purchase sheet for the given product ID.
 * Resolves once the server has answered about the purchase, or the purchase
 * was cancelled, deferred or failed.  `onVerifying` is called when StoreKit
 * has completed and the server verification starts.
 *
 * Only one purchase can be in flight at a time — concurrent calls return an
 * error immediately.
 *
 * A new purchase starts only when the server says Premium is for sale
 * (GET /api/entitlement/policy): never sell what the server cannot deliver.
 * Restore and renewals do not pass here.
 */
export async function purchaseSubscription(
  sku: string,
  onVerifying?: () => void,
): Promise<PurchaseResult> {
  if (_pendingResolve || _checkingSales) {
    return { status: 'failed', error: 'A purchase is already in progress.' };
  }

  if (!_connected) {
    return { status: 'failed', error: 'Store connection not available.' };
  }

  _checkingSales = true;
  let sales: PremiumSales;
  try {
    sales = (await fetchPremiumPolicy()).sales;
  } finally {
    _checkingSales = false;
  }
  if (sales === 'not_for_sale') return { status: 'not_for_sale' };
  if (sales !== 'for_sale') return { status: 'sales_unavailable' };

  return new Promise<PurchaseResult>((resolve) => {
    _pendingResolve = resolve;
    _onVerifying = onVerifying ?? null;
    const flight: PurchaseFlight = { sku, startedAt: Date.now(), ownSeen: false, flowEnded: false, held: null };
    _flight = flight;

    // requestPurchase opens the StoreKit sheet.  On iOS, the actual result
    // (success or error) arrives asynchronously via the listeners registered
    // above, NOT through this promise's resolution — which only says that
    // StoreKit's flow has ended.
    requestPurchase({
      request: { apple: { sku } },
      type: 'subs',
    }).then(() => _purchaseFlowEnded(flight), (err: unknown) => {
      // This catch fires on immediate/synchronous failures (e.g. invalid SKU,
      // store not available) — NOT on user cancellation via the StoreKit sheet.
      if (_pendingResolve !== resolve) return; // already resolved by listener

      const errorCode = (err as { code?: string })?.code;
      if (errorCode === ErrorCode.UserCancelled) {
        _resolvePurchase({ status: 'cancelled' });
      } else {
        const msg = (err as { message?: string })?.message ?? 'Purchase failed';
        _resolvePurchase({ status: 'failed', error: msg });
      }
    });
  });
}

/**
 * Ask the server about this Apple ID's current subscription.
 *
 *   true  — the server verified an active subscription (token stored)
 *   false — no subscription of ours on this Apple ID, or the server said it
 *           is not active (token dropped)
 *   null  — unknown: the store or the server could not be reached
 *
 * Every decided answer is reported through onEntitlementChanged.
 */
export async function refreshEntitlement(): Promise<boolean | null> {
  const purchases = await _ourActivePurchases();
  if (purchases === null) return _storeUnreachable();

  const jws = _newestJws(purchases);
  if (jws.length === 0) {
    clearSession();
    _onEntitlementChanged?.(false);
    return false;
  }

  // StoreKit lists an active subscription of ours: while the server cannot
  // decide, the last answer stands — a server outage must not take perks
  // from a subscriber the device itself still shows as paying.
  const answer = await verifyTransactions(jws);
  if (answer.kind === 'unavailable') return null;

  const isPremium = answer.kind === 'premium';
  _onEntitlementChanged?.(isPremium);
  // The server has answered: anything StoreKit still holds open can be finished.
  await _finish(purchases);
  return isPremium;
}

/**
 * The store could not be asked (typically offline).  The last answer stands —
 * unless the server's last access date is long past, so an expired
 * subscription does not keep local Premium perks forever offline.  Still
 * returns null (undecided) to the caller.
 */
async function _storeUnreachable(): Promise<null> {
  if (offlinePremiumLapsed(await lastKnownAccessUntil(), Date.now())) _onEntitlementChanged?.(false);
  return null;
}

/**
 * Restore previous purchases ("Satın alımları geri yükle"): the same server
 * check as refreshEntitlement, with a result for the UI.
 */
export async function restoreSubscriptions(): Promise<RestoreResult> {
  const isPremium = await refreshEntitlement();
  if (isPremium === null) return { status: 'unavailable' };
  return isPremium ? { status: 'restored' } : { status: 'none' };
}

/** The restore result as shown to the user (paywall and Settings). */
export function restoreResultMessage(result: RestoreResult): string {
  if (result.status === 'restored') return 'Aboneliğiniz başarıyla geri yüklendi!';
  if (result.status === 'none') return 'Aktif abonelik bulunamadı.';
  return 'Abonelik şu anda doğrulanamıyor. Lütfen biraz sonra tekrar dene.';
}

/**
 * Whether the store lists an active subscription of ours on this Apple ID:
 * true / false, or null when the store could not be asked.
 *
 * Store-side only — NOT an entitlement.  Premium comes from refreshEntitlement.
 */
export async function checkActiveSubscription(): Promise<boolean | null> {
  const purchases = await _ourActivePurchases();
  return purchases === null ? null : purchases.length > 0;
}

/**
 * Tear down the IAP connection and all listeners.
 *
 * Call in the root component's cleanup (useEffect return) or on logout.
 * After this, `initSubscriptions` must be called again before purchasing.
 */
export function destroySubscriptions(): void {
  _purchaseSub?.remove();
  _errorSub?.remove();
  _purchaseSub      = null;
  _errorSub         = null;
  _pendingResolve   = null;
  _onVerifying      = null;
  _flight           = null;
  _onEntitlementChanged = null;

  if (_connected) {
    _connected = false;
    endConnection().catch(() => {});
  }
}
