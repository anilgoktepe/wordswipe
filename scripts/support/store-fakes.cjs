/**
 * Test-only module fakes so src/services/subscriptionService.ts (and the
 * entitlementService it uses) can run under Node in scripts/ suites.
 * Require this file BEFORE requiring the service.
 *
 *   react-native                               → Platform only
 *   react-native-iap                           → a StoreKit stand-in that
 *                                                counts requestPurchase calls
 *                                                and keeps the purchase
 *                                                listener (a test delivers
 *                                                transactions through it)
 *   @react-native-async-storage/async-storage  → in-memory map
 *
 * Nothing here can be reached from the app: it is loaded only by a test.
 */
const Module = require('module');

const calls = { requestPurchase: 0, getAvailablePurchases: 0 };
const state = {
  /** What getAvailablePurchases returns. */
  purchases: [],
  /** requestPurchase behaviour; default: resolves without an event. */
  requestPurchase: async () => undefined,
};
/** The listener the service attached last (null once removed). */
const listeners = { purchase: null };
const memory = new Map();

const fakes = {
  'react-native': { Platform: { OS: 'ios', select: (o) => (o.ios !== undefined ? o.ios : o.default) } },
  'react-native-iap': {
    initConnection:          async () => true,
    endConnection:           async () => undefined,
    fetchProducts:           async () => [],
    requestPurchase:         (...args) => { calls.requestPurchase++; return state.requestPurchase(...args); },
    getAvailablePurchases:   async () => { calls.getAvailablePurchases++; return state.purchases; },
    finishTransaction:       async () => undefined,
    purchaseUpdatedListener: (cb) => {
      listeners.purchase = cb;
      return { remove() { if (listeners.purchase === cb) listeners.purchase = null; } };
    },
    purchaseErrorListener:   () => ({ remove() {} }),
    ErrorCode:               { UserCancelled: 'user-cancelled' },
  },
  '@react-native-async-storage/async-storage': {
    __esModule: true,
    default: {
      getItem:     async (k) => (memory.has(k) ? memory.get(k) : null),
      setItem:     async (k, v) => { memory.set(k, String(v)); },
      removeItem:  async (k) => { memory.delete(k); },
      multiRemove: async (ks) => { for (const k of ks) memory.delete(k); },
    },
  },
};

const ids = {};
for (const name of Object.keys(fakes)) {
  const id = `${__filename}#${name}`;
  ids[name] = id;
  require.cache[id] = { id, filename: id, loaded: true, exports: fakes[name] };
}
const resolve = Module._resolveFilename;
Module._resolveFilename = function (request, ...rest) {
  return ids[request] ?? resolve.call(this, request, ...rest);
};

module.exports = { calls, state, listeners };
