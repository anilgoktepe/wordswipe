/**
 * src/hooks/useSubscription.ts
 *
 * React hooks that bridge subscriptionService (IAP singleton) with the
 * AppContext premium state.
 *
 * ─── useEntitlementSync (once, at the app root) ────────────────────────────────
 *
 *   • Initializes the IAP connection once
 *   • Asks the server about the subscription on launch and whenever the app
 *     returns to the foreground (at most once per REFRESH_THROTTLE_MS)
 *   • Dispatches SET_PREMIUM with every server answer — and only then
 *
 * ─── useSubscription (paywall) ─────────────────────────────────────────────────
 *
 *   const {
 *     products,           // SubscriptionProduct[] from the store
 *     isLoadingProducts,  // true while fetchProducts is in flight
 *     reloadProducts,     // () => Promise<void> — retry after a failed load
 *     purchaseStatus,     // see PurchaseStatus
 *     isRestoring,        // true while a restore is in flight
 *     purchaseError,      // string | null — last purchase error
 *     restoreMessage,     // string | null — result after restore
 *     purchase,           // (sku: string) => Promise<void>
 *     restorePurchases,   // () => Promise<void>
 *   } = useSubscription();
 *
 * ─── Thread-safety ─────────────────────────────────────────────────────────────
 *
 *   A purchase in flight or a restore blocks the other action.
 *   subscriptionService itself also guards at the module level.
 */

import { useState, useEffect, useCallback, useRef, useSyncExternalStore } from 'react';
import { AppState, Platform } from 'react-native';
import {
  initSubscriptions,
  loadSubscriptionProducts,
  purchaseSubscription,
  refreshEntitlement,
  restoreSubscriptions,
  type SubscriptionProduct,
} from '../services/subscriptionService';
import { useApp } from '../context/AppContext';
import { recoverSentenceAwards } from '../services/detailedAnalysisService';
import { paidAiSession } from '../services/entitlementService';
import { attemptsToRecover, attemptsSettledByRecovery } from '../utils/sentenceAwardLedger';

const REFRESH_THROTTLE_MS = 60_000;

// ─── First subscription answer of this launch ─────────────────────────────────
//
// Ads wait for it (hooks/useAdBootstrap.ts): after a reinstall a subscriber
// has no saved Premium flag until the server answers, and must not be asked
// for ad consent meanwhile.  Set once the first check has finished, whatever
// its outcome (also when the store cannot be reached).

let _entitlementChecked = false;
const _checkedListeners = new Set<() => void>();

function markEntitlementChecked(): void {
  if (_entitlementChecked) return;
  _entitlementChecked = true;
  for (const l of _checkedListeners) l();
}

function subscribeEntitlementChecked(listener: () => void): () => void {
  _checkedListeners.add(listener);
  return () => { _checkedListeners.delete(listener); };
}

export function useEntitlementChecked(): boolean {
  return useSyncExternalStore(subscribeEntitlementChecked, () => _entitlementChecked);
}

// ─── App-level entitlement sync ───────────────────────────────────────────────

/**
 * Call once, below AppProvider.  Waits for the persisted state to load so
 * LOAD_STATE cannot overwrite a fresher server answer.  When the server or
 * the store cannot be reached the last known isPremium stays (it only drives
 * free local perks; paid AI is gated on the server) — except when the store
 * cannot be asked and the server's last access date is more than
 * OFFLINE_PREMIUM_GRACE_MS past (subscriptionService.refreshEntitlement).
 */
export function useEntitlementSync(isLoaded: boolean): void {
  const { dispatch } = useApp();
  const lastRefreshAt = useRef(0);

  useEffect(() => {
    if (!isLoaded || Platform.OS === 'web') return;
    let active = true;

    const refresh = (): Promise<unknown> => {
      const now = Date.now();
      if (now - lastRefreshAt.current < REFRESH_THROTTLE_MS) return Promise.resolve();
      lastRefreshAt.current = now;
      return refreshEntitlement().catch(() => {});
    };

    initSubscriptions(isPremium => {
      if (active) dispatch({ type: 'SET_PREMIUM', isPremium });
    }).then(ok => {
      if (ok && active) return refresh();
    }).finally(markEntitlementChecked);

    const sub = AppState.addEventListener('change', next => {
      if (next === 'active') refresh();
    });
    return () => {
      active = false;
      sub.remove();
    };
  }, [isLoaded, dispatch]);
}

// ─── Sentence Builder award recovery (Sprint 8.5, A3) ─────────────────────────

/**
 * Call once, below AppProvider.  On launch and on return to the foreground,
 * asks the server for the awards of Sentence Builder attempts whose response
 * may have been lost (network cut, app killed) and adds each award id's XP
 * once.  Runs only while Premium and only when something is pending; no
 * quota, no paid call.  A failed request leaves the attempts pending.
 */
export function useSentenceAwardRecovery(isLoaded: boolean): void {
  const { state, dispatch } = useApp();
  const stateRef = useRef(state);
  stateRef.current = state;
  const runningRef = useRef(false);

  useEffect(() => {
    if (!isLoaded || Platform.OS === 'web') return;
    let active = true;

    const recover = () => {
      const s = stateRef.current;
      if (!s.isPremium || runningRef.current) return;
      const asked = attemptsToRecover(s.pendingSentenceAttempts, Date.now());
      if (asked.length === 0) return;
      runningRef.current = true;
      recoverSentenceAwards(asked, paidAiSession)
        .then(awards => {
          if (!active || awards === null) return;
          for (const a of awards) dispatch({ type: 'APPLY_SENTENCE_AWARD', awardId: a.awardId, xp: a.xp });
          const settled = attemptsSettledByRecovery(stateRef.current.pendingSentenceAttempts, asked, awards, Date.now());
          if (settled.length > 0) dispatch({ type: 'SENTENCE_ATTEMPTS_RESOLVED', attemptIds: settled });
        })
        .catch(() => {})
        .finally(() => { runningRef.current = false; });
    };

    recover();
    const sub = AppState.addEventListener('change', next => {
      if (next === 'active') recover();
    });
    return () => {
      active = false;
      sub.remove();
    };
  }, [isLoaded, dispatch]);
}

// ─── Hook return type ──────────────────────────────────────────────────────────

/**
 *   idle        — nothing in flight
 *   purchasing  — StoreKit sheet open
 *   verifying   — StoreKit completed, waiting for the server
 *   verified    — the server confirmed: Premium is on
 *   pending     — waiting for approval (Ask to Buy); not Premium
 *   unverified  — purchase received, server not reachable yet; not Premium
 *   not_premium — the server says this purchase is not an active subscription
 *   not_for_sale      — not started: the server says Premium is not for sale
 *   sales_unavailable — not started: the sales policy could not be read (retry)
 *   failed      — StoreKit error (purchaseError has the message)
 * A cancelled purchase goes back to idle without a message.
 */
export type PurchaseStatus =
  | 'idle' | 'purchasing' | 'verifying' | 'verified'
  | 'pending' | 'unverified' | 'not_premium' | 'not_for_sale' | 'sales_unavailable' | 'failed';

export interface UseSubscriptionReturn {
  /** Store-localized product metadata.  Empty array while loading or on error. */
  products: SubscriptionProduct[];
  /** True while a fetchProducts call is in flight. */
  isLoadingProducts: boolean;
  /** Loads the products again (the paywall's retry after a failed load). */
  reloadProducts: () => Promise<void>;
  purchaseStatus: PurchaseStatus;
  /**
   * True while restorePurchases() is in flight.
   * Disable the restore button when true.
   */
  isRestoring: boolean;
  /** Non-null when the most recent purchase failed (not on cancellation). */
  purchaseError: string | null;
  /**
   * Non-null after restorePurchases() completes.
   * Contains a success or "not found" message for display in a toast/alert.
   * Cleared automatically when a new purchase or restore is started.
   */
  restoreMessage: string | null;
  /** Initiate a purchase for the given SKU; Premium only from the server's answer. */
  purchase: (sku: string) => Promise<void>;
  /** Restore: ask the server about this Apple ID's subscriptions. */
  restorePurchases: () => Promise<void>;
}

// ─── Hook ─────────────────────────────────────────────────────────────────────

export function useSubscription(): UseSubscriptionReturn {
  const { dispatch } = useApp();

  const [products,          setProducts]          = useState<SubscriptionProduct[]>([]);
  const [isLoadingProducts, setIsLoadingProducts] = useState(true);
  const [purchaseStatus,    setPurchaseStatus]    = useState<PurchaseStatus>('idle');
  const [isRestoring,       setIsRestoring]       = useState(false);
  const [purchaseError,     setPurchaseError]     = useState<string | null>(null);
  const [restoreMessage,    setRestoreMessage]    = useState<string | null>(null);

  // Guard against state updates after unmount (navigating away mid-purchase)
  const _mounted = useRef(true);

  useEffect(() => {
    _mounted.current = true;
    return () => { _mounted.current = false; };
  }, []);

  // ── Initialize IAP + load products ─────────────────────────────────────────

  // Each load has a number; only the latest one's answer is applied.
  const _productLoad = useRef(0);

  const reloadProducts = useCallback(async () => {
    const load = ++_productLoad.current;
    setIsLoadingProducts(true);
    // Already connected by useEntitlementSync in the normal case; the
    // entitlement callback registered there stays in place.  After a failed
    // connection this tries again.
    const ok = await initSubscriptions();
    const storeProducts = ok ? await loadSubscriptionProducts() : [];
    if (load !== _productLoad.current || !_mounted.current) return;
    setProducts(storeProducts);
    setIsLoadingProducts(false);
  }, []);

  useEffect(() => { reloadProducts(); }, [reloadProducts]);

  const isPurchaseInFlight = purchaseStatus === 'purchasing' || purchaseStatus === 'verifying';

  // ── purchase ────────────────────────────────────────────────────────────────

  const purchase = useCallback(async (sku: string) => {
    if (isPurchaseInFlight || isRestoring) return;

    setPurchaseError(null);
    setRestoreMessage(null);
    setPurchaseStatus('purchasing');

    const result = await purchaseSubscription(sku, () => {
      if (_mounted.current) setPurchaseStatus('verifying');
    });

    // The service already reported a verified purchase through the app-level
    // callback; dispatching again is idempotent and covers an early unmount.
    if (result.status === 'verified') dispatch({ type: 'SET_PREMIUM', isPremium: true });

    if (!_mounted.current) return;

    if (result.status === 'cancelled') {
      setPurchaseStatus('idle');
    } else if (result.status === 'failed') {
      setPurchaseError(result.error);
      setPurchaseStatus('failed');
    } else {
      setPurchaseStatus(result.status);
    }
  }, [isPurchaseInFlight, isRestoring, dispatch]);

  // ── restorePurchases ────────────────────────────────────────────────────────

  const restorePurchases = useCallback(async () => {
    if (isPurchaseInFlight || isRestoring) return;

    setPurchaseError(null);
    setRestoreMessage(null);
    setIsRestoring(true);

    try {
      // SET_PREMIUM is dispatched by the app-level callback with the answer.
      const result = await restoreSubscriptions();

      if (!_mounted.current) return;

      if (result.status === 'restored') {
        setRestoreMessage('Aboneliğiniz başarıyla geri yüklendi!');
      } else if (result.status === 'none') {
        setRestoreMessage('Aktif abonelik bulunamadı.');
      } else {
        setRestoreMessage('Abonelik şu anda doğrulanamıyor. Lütfen biraz sonra tekrar dene.');
      }
    } finally {
      if (_mounted.current) {
        setIsRestoring(false);
      }
    }
  }, [isPurchaseInFlight, isRestoring]);

  return {
    products,
    isLoadingProducts,
    reloadProducts,
    purchaseStatus,
    isRestoring,
    purchaseError,
    restoreMessage,
    purchase,
    restorePurchases,
  };
}
