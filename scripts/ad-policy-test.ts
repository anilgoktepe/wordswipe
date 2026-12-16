/**
 * scripts/ad-policy-test.ts — ads, consent and launch configuration.
 *
 *   npm run test:ads
 *
 * What it guards:
 *   A  ad mode: a release build without an explicit mode serves no ads, and a
 *      test mode never serves production units (and the reverse)
 *   B  ad requests: never for Premium, never before consent allows them,
 *      never for a missing unit
 *   C  consent gate (UMP): asked once per launch, ads only when canRequestAds,
 *      a failure means no ads, a withdrawn choice stops them
 *   D  rewarded ads: importing the service requests nothing; a preload needs a
 *      unit; stopping clears it
 *   E  release config (app.config.js): production never falls back to
 *      Google's test App ID, EAS release builds fail on missing settings
 *   F  static launch config: Info.plist keys, privacy manifest, EAS profiles,
 *      Node engines, unit-ID file, App Store review link
 *   G  where ads are requested (static wiring): consent, non-personalised
 *      requests only, no own tracking around ATT
 *   H  rewarded ads that cannot come (ads off, no consent) are not offered as
 *      "not ready yet"; redo practice is not blocked by them
 *   I  device test build without a backend: no localhost / old URL fallback
 *      in a release build, no request to the backend or a paid provider,
 *      Premium cannot be bought and the paywall says why; iOS ad units
 *   J  native iOS config reproduced by prebuild (Expo SDK 58): no push
 *      entitlement (local notifications only), Xcode 27 resource-bundle floor
 *      from Expo autolinking; the device beta's App ID, ATT text, bundle id and
 *      team reach the generated config; the launch screen keeps its splash
 *
 * Fake SDKs only — nothing here touches the network or a device.
 */

import fs from 'fs';
import Module from 'module';
import path from 'path';

const ROOT = path.resolve(__dirname, '..');

let passed = 0;
const failures: string[] = [];
function check(name: string, ok: boolean, detail = ''): void {
  if (ok) { passed++; return; }
  failures.push(detail ? `${name} — ${detail}` : name);
}

// ─── Fake react-native-google-mobile-ads (section D) ─────────────────────────
// Resolved for every import of the SDK so a module under test can never reach
// the real native module.  Records each ad it creates.

interface FakeAd { unitId: string; loads: number; listeners: Map<string, Array<(...a: unknown[]) => void>> }
const created: FakeAd[] = [];
function fakeAdClass() {
  return {
    createForAdRequest(unitId: string) {
      const ad: FakeAd & Record<string, unknown> = {
        unitId, loads: 0, listeners: new Map(),
        load() { ad.loads++; },
        show() { return Promise.resolve(); },
        addAdEventListener(type: string, fn: (...a: unknown[]) => void) {
          const list = ad.listeners.get(type) ?? [];
          list.push(fn);
          ad.listeners.set(type, list);
          return () => { ad.listeners.set(type, (ad.listeners.get(type) ?? []).filter(f => f !== fn)); };
        },
      };
      created.push(ad);
      return ad;
    },
  };
}
const fakeSdk = {
  RewardedAd: fakeAdClass(),
  InterstitialAd: fakeAdClass(),
  RewardedAdEventType: { LOADED: 'rewarded_loaded', EARNED_REWARD: 'rewarded_earned_reward' },
  AdEventType: { LOADED: 'loaded', CLOSED: 'closed', ERROR: 'error' },
  TestIds: { BANNER: 'sdk-test-banner', INTERSTITIAL: 'sdk-test-interstitial', REWARDED: 'sdk-test-rewarded' },
};
const FAKE_SDK_ID = path.join(ROOT, 'scripts', 'support', '__fake-google-mobile-ads__');
const M = Module as unknown as { _resolveFilename: (r: string, ...rest: unknown[]) => string };
const origResolve = M._resolveFilename;
// In-memory AsyncStorage for the entitlement service (section I).
const memoryStore = new Map<string, string>();
const fakeAsyncStorage = {
  getItem: async (k: string) => memoryStore.get(k) ?? null,
  setItem: async (k: string, v: string) => { memoryStore.set(k, v); },
  removeItem: async (k: string) => { memoryStore.delete(k); },
};
const FAKE_STORAGE_ID = path.join(ROOT, 'scripts', 'support', '__fake-async-storage__');
M._resolveFilename = function (request: string, ...rest: unknown[]) {
  if (request === 'react-native-google-mobile-ads') return FAKE_SDK_ID;
  if (request === '@react-native-async-storage/async-storage') return FAKE_STORAGE_ID;
  return origResolve.call(this, request, ...rest);
};
require.cache[FAKE_SDK_ID] = { id: FAKE_SDK_ID, filename: FAKE_SDK_ID, loaded: true, exports: fakeSdk } as NodeJS.Module;
require.cache[FAKE_STORAGE_ID] = { id: FAKE_STORAGE_ID, filename: FAKE_STORAGE_ID, loaded: true,
  exports: { __esModule: true, default: fakeAsyncStorage } } as NodeJS.Module;

// Google's official demo ad units, copied from the docs (not from our code):
//   https://developers.google.com/admob/ios/test-ads
//   https://developers.google.com/admob/android/test-ads
const DOC_TEST_UNITS = {
  ios:     { banner: 'ca-app-pub-3940256099942544/2934735716', interstitial: 'ca-app-pub-3940256099942544/4411468910', rewarded: 'ca-app-pub-3940256099942544/1712485313' },
  android: { banner: 'ca-app-pub-3940256099942544/6300978111', interstitial: 'ca-app-pub-3940256099942544/1033173712', rewarded: 'ca-app-pub-3940256099942544/5224354917' },
};
const DOC_TEST_APP_IDS = { ios: 'ca-app-pub-3940256099942544~1458002511', android: 'ca-app-pub-3940256099942544~3347511713' };
// Shapes only; these are not anyone's real ids.
const REAL_UNIT = 'ca-app-pub-1111222233334444/5555666677';
const REAL_APP  = 'ca-app-pub-1111222233334444~5555666677';

const readJson = (rel: string) => JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8'));
const readText = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

async function main(): Promise<void> {
  // A missing module is one failure, not a crash: sections D–F still report.
  const P = await import('../src/utils/adPolicy').catch((e: Error) => {
    failures.push(`src/utils/adPolicy unavailable — ${e.message.split('\n')[0].slice(0, 100)}`);
    return null;
  });
  const isProdUnit = (id: unknown) => P ? P.isProductionAdUnitId(id)
    : typeof id === 'string' && /^ca-app-pub-\d{16}\/\d{10}$/.test(id) && !id.includes('3940256099942544');

  if (P) {
  // ── A  ad mode ─────────────────────────────────────────────────────────────
  check('A1 dev build without a mode → test ads', P.resolveAdMode(undefined, true) === 'test');
  check('A2 release build without a mode → no ads (never a silent fallback)', P.resolveAdMode(undefined, false) === 'off');
  check('A3 release build, blank mode → no ads', P.resolveAdMode('  ', false) === 'off');
  check('A4 explicit modes are honoured (trimmed, any case)',
    P.resolveAdMode(' Production ', false) === 'production' && P.resolveAdMode('TEST', false) === 'test' && P.resolveAdMode('off', true) === 'off');
  check('A5 an unknown mode → no ads, also in dev', P.resolveAdMode('prod', false) === 'off' && P.resolveAdMode('live', true) === 'off');

  const prodIds = {
    ios:     { banner: REAL_UNIT, interstitial: '', rewarded: 'ca-app-pub-XXXXXXXXXXXX/XXXXXXXX' },
    android: { banner: REAL_UNIT, interstitial: DOC_TEST_UNITS.android.interstitial, rewarded: REAL_UNIT },
  };
  const testIos = P.resolveAdUnits('test', 'ios', prodIds);
  check('A6 test mode serves Google\'s documented iOS demo units',
    JSON.stringify(testIos) === JSON.stringify(DOC_TEST_UNITS.ios), JSON.stringify(testIos));
  check('A7 test mode serves Google\'s documented Android demo units',
    JSON.stringify(P.resolveAdUnits('test', 'android', prodIds)) === JSON.stringify(DOC_TEST_UNITS.android));
  check('A8 test mode never serves a production unit',
    !Object.values(testIos).includes(REAL_UNIT));
  const prodIos = P.resolveAdUnits('production', 'ios', prodIds);
  check('A9 production keeps a real unit', prodIos.banner === REAL_UNIT);
  check('A10 production: a missing or placeholder unit is off, not a test unit',
    prodIos.interstitial === null && prodIos.rewarded === null, JSON.stringify(prodIos));
  const prodAndroid = P.resolveAdUnits('production', 'android', prodIds);
  check('A11 production refuses Google\'s test publisher id', prodAndroid.interstitial === null);
  check('A12 off → every unit off',
    Object.values(P.resolveAdUnits('off', 'ios', prodIds)).every(v => v === null));
  check('A14 the unit-id shape check',
    P.isProductionAdUnitId(REAL_UNIT) && !P.isProductionAdUnitId(REAL_APP) && !P.isProductionAdUnitId('')
    && !P.isProductionAdUnitId(DOC_TEST_UNITS.ios.banner) && !P.isProductionAdUnitId(`${REAL_UNIT} `));

  // ── B  when an ad may be requested ─────────────────────────────────────────
  check('B1 Premium is never asked for consent and never gets ads',
    !P.shouldStartAds({ mode: 'production', isLoaded: true, isPremium: true, entitlementChecked: true, firstSessionComplete: true })
    && !P.canRequestAd({ unitId: REAL_UNIT, isPremium: true, adsAllowed: true }));
  check('B2 nothing starts before saved progress (and Premium) is loaded',
    !P.shouldStartAds({ mode: 'test', isLoaded: false, isPremium: false, entitlementChecked: true, firstSessionComplete: true }));
  check('B3 mode off → consent is not even asked', !P.shouldStartAds({ mode: 'off', isLoaded: true, isPremium: false, entitlementChecked: true, firstSessionComplete: true }));
  check('B4 free + loaded + ads on → start', P.shouldStartAds({ mode: 'test', isLoaded: true, isPremium: false, entitlementChecked: true, firstSessionComplete: true }));
  check('B8 nothing starts before the first subscription answer (a reinstalled Premium user is never asked)',
    !P.shouldStartAds({ mode: 'test', isLoaded: true, isPremium: false, entitlementChecked: false, firstSessionComplete: true }));
  check('B5 no request before consent allows it', !P.canRequestAd({ unitId: REAL_UNIT, isPremium: false, adsAllowed: false }));
  check('B6 no request for a missing unit', !P.canRequestAd({ unitId: null, isPremium: false, adsAllowed: true }));
  check('B7 free + unit + consent → request', P.canRequestAd({ unitId: REAL_UNIT, isPremium: false, adsAllowed: true }));

  // Settings privacy entry (Sprint A, P1-10): every free user of an ad-serving
  // build can reach it, not only where UMP requires it (EEA/UK).
  const entry = (P as any).privacyEntry as undefined | ((s: { mode: string; isPremium: boolean; privacyOptionsRequired: boolean }) => string | null);
  check('B9 privacy entry: UMP requires options → the UMP privacy form',
    entry?.({ mode: 'production', isPremium: false, privacyOptionsRequired: true }) === 'ump-form');
  check('B10 privacy entry: not required (e.g. Turkey) → the iOS app settings (Tracking toggle)',
    entry?.({ mode: 'production', isPremium: false, privacyOptionsRequired: false }) === 'app-settings'
    && entry?.({ mode: 'test', isPremium: false, privacyOptionsRequired: false }) === 'app-settings');
  check('B11 privacy entry: no row in a build without ads or for Premium',
    entry !== undefined
    && entry({ mode: 'off', isPremium: false, privacyOptionsRequired: true }) === null
    && entry({ mode: 'production', isPremium: true, privacyOptionsRequired: true }) === null);
  check('B12 Settings decides the privacy row with the build\'s AD_MODE',
    /privacyEntry\(\{[^}]*mode:\s*AD_MODE/.test(readText('src/screens/SettingsScreen.tsx')));

  // ── C  consent gate ────────────────────────────────────────────────────────
  type Info = { canRequestAds: boolean; privacyOptionsRequirementStatus: string };
  function fakeConsent(opts: { gatherThrows?: boolean; info?: Info; infoThrows?: boolean; initThrows?: boolean; afterOptions?: Info; holdInit?: boolean }) {
    const calls = { gather: 0, info: 0, init: 0, options: 0 };
    let info = opts.info ?? { canRequestAds: true, privacyOptionsRequirementStatus: 'NOT_REQUIRED' };
    let releaseGather: () => void = () => {};
    const gatherGate = new Promise<void>(r => { releaseGather = r; });
    let releaseInit: () => void = () => {};
    const initGate = opts.holdInit ? new Promise<void>(r => { releaseInit = r; }) : Promise.resolve();
    return {
      calls, releaseGather, releaseInit,
      deps: {
        async gatherConsent() { calls.gather++; await gatherGate; if (opts.gatherThrows) throw new Error('form failed'); },
        async getConsentInfo() { calls.info++; if (opts.infoThrows) throw new Error('no info'); return info; },
        async initialize() { calls.init++; await initGate; if (opts.initThrows) throw new Error('init failed'); },
        async showPrivacyOptionsForm() { calls.options++; if (opts.afterOptions) info = opts.afterOptions; },
      },
    };
  }

  {
    const f = fakeConsent({});
    const gate = P.createConsentGate(f.deps);
    const seen: boolean[] = [];
    gate.subscribe(a => seen.push(a));
    check('C1 before the gate runs, ads are not allowed', gate.allowed() === false);
    const a = gate.ensure(); const b = gate.ensure();
    f.releaseGather();
    const [ra, rb] = await Promise.all([a, b]);
    await gate.ensure();
    check('C2 consent is gathered once per launch (single flight)', f.calls.gather === 1, `gather=${f.calls.gather}`);
    check('C3 canRequestAds → allowed, SDK initialised once', ra && rb && gate.allowed() && f.calls.init === 1, `init=${f.calls.init}`);
    check('C4 subscribers hear the change', seen.join(',') === 'true', seen.join(','));
  }
  {
    const f = fakeConsent({ info: { canRequestAds: false, privacyOptionsRequirementStatus: 'REQUIRED' } });
    const gate = P.createConsentGate(f.deps);
    f.releaseGather();
    const ok = await gate.ensure();
    check('C5 consent not given → no ads and the SDK is not initialised', !ok && !gate.allowed() && f.calls.init === 0);
    check('C6 privacy options entry point required → exposed', gate.privacyOptionsRequired() === true);
  }
  {
    const f = fakeConsent({ gatherThrows: true, info: { canRequestAds: true, privacyOptionsRequirementStatus: 'NOT_REQUIRED' } });
    const gate = P.createConsentGate(f.deps);
    f.releaseGather();
    const ok = await gate.ensure();
    check('C7 a failed form still honours a choice saved in an earlier launch', ok && f.calls.info === 1);
  }
  {
    const f = fakeConsent({ infoThrows: true });
    const gate = P.createConsentGate(f.deps);
    f.releaseGather();
    check('C8 consent info unavailable → no ads', !(await gate.ensure()) && !gate.allowed());
  }
  {
    const f = fakeConsent({ initThrows: true });
    const gate = P.createConsentGate(f.deps);
    f.releaseGather();
    check('C9 SDK initialisation fails → no ads', !(await gate.ensure()) && !gate.allowed());
  }
  {
    const gate = P.createConsentGate(null);
    check('C10 no SDK (Expo Go / web) → no ads, no throw', !(await gate.ensure()) && !gate.allowed());
  }
  {
    const f = fakeConsent({
      info: { canRequestAds: true, privacyOptionsRequirementStatus: 'REQUIRED' },
      afterOptions: { canRequestAds: false, privacyOptionsRequirementStatus: 'REQUIRED' },
    });
    const gate = P.createConsentGate(f.deps);
    const seen: boolean[] = [];
    gate.subscribe(a => seen.push(a));
    f.releaseGather();
    await gate.ensure();
    await gate.showPrivacyOptions();
    check('C11 withdrawing consent in the privacy options stops ads', !gate.allowed() && f.calls.options === 1);
    check('C12 …and subscribers hear it', seen.join(',') === 'true,false', seen.join(','));
  }
  {
    const f = fakeConsent({
      info: { canRequestAds: true, privacyOptionsRequirementStatus: 'NOT_REQUIRED' },
      afterOptions: { canRequestAds: true, privacyOptionsRequirementStatus: 'REQUIRED' },
    });
    const gate = P.createConsentGate(f.deps);
    let heard = 0;
    gate.subscribe(() => { heard++; });
    f.releaseGather();
    await gate.ensure();
    await gate.showPrivacyOptions();
    check('C13 a change of the privacy-options requirement alone is heard', gate.privacyOptionsRequired() && heard === 2, `heard=${heard}`);
  }
  {
    const f = fakeConsent({
      holdInit: true,
      info: { canRequestAds: true, privacyOptionsRequirementStatus: 'REQUIRED' },
      afterOptions: { canRequestAds: true, privacyOptionsRequirementStatus: 'REQUIRED' },
    });
    const gate = P.createConsentGate(f.deps);
    f.releaseGather();
    const flight = gate.ensure();
    for (let i = 0; i < 5; i++) await Promise.resolve();
    const options = gate.showPrivacyOptions();
    for (let i = 0; i < 5; i++) await Promise.resolve();
    f.releaseInit();
    await Promise.all([flight, options]);
    check('C14 the SDK is initialised at most once, also when two decisions overlap', f.calls.init === 1 && gate.allowed(), `init=${f.calls.init}`);
  }
  {
    // The launch flight has read "allowed" and waits on SDK init; meanwhile
    // the user withdraws consent in the privacy options.
    const f = fakeConsent({
      holdInit: true,
      info: { canRequestAds: true, privacyOptionsRequirementStatus: 'REQUIRED' },
      afterOptions: { canRequestAds: false, privacyOptionsRequirementStatus: 'REQUIRED' },
    });
    const gate = P.createConsentGate(f.deps);
    f.releaseGather();
    const flight = gate.ensure();
    for (let i = 0; i < 5; i++) await Promise.resolve();
    const options = gate.showPrivacyOptions();
    for (let i = 0; i < 5; i++) await Promise.resolve();
    f.releaseInit();
    await Promise.all([flight, options]);
    check('C15 an older decision finishing late never overrides a newer choice', !gate.allowed());
  }

  try {
    const f = fakeConsent({});
    const gate = P.createConsentGate(f.deps);
    const flight = gate.ensure();
    for (let i = 0; i < 5; i++) await Promise.resolve();
    check('C16 while the consent message is in flight the gate is pending (temporary, not denied)',
      gate.status() === 'pending' && f.calls.gather === 1);
    f.releaseGather();
    await flight;
    check('C17 consent allows ads → allowed', gate.status() === 'allowed');
    const f2 = fakeConsent({ info: { canRequestAds: false, privacyOptionsRequirementStatus: 'NOT_REQUIRED' } });
    const g3 = P.createConsentGate(f2.deps);
    let heard3 = 0;
    g3.subscribe(() => { heard3++; });
    f2.releaseGather();
    await g3.ensure();
    check('C18 consent does not allow ads → denied, and listeners hear the decision', g3.status() === 'denied' && heard3 === 1, `heard=${heard3}`);
    const g4 = P.createConsentGate(null);
    await g4.ensure();
    check('C19 no SDK → denied (not pending forever)', g4.status() === 'denied');
  } catch (e) {
    failures.push(`C16–C19 gate status — ${(e as Error).message.slice(0, 100)}`);
  }

  // ── H  rewarded ads that cannot come ───────────────────────────────────────
  try {
    const av = P.rewardedAvailability;
    check('H1 no rewarded unit (ads off / unit missing) → unavailable',
      av({ unitId: null, consent: 'allowed', ready: true }) === 'unavailable');
    check('H2 consent decided against ads → unavailable', av({ unitId: REAL_UNIT, consent: 'denied', ready: false }) === 'unavailable');
    check('H3 consent still pending → temporarily loading', av({ unitId: REAL_UNIT, consent: 'pending', ready: false }) === 'loading');
    check('H4 allowed but not loaded (loading or a failed load, retried) → loading',
      av({ unitId: REAL_UNIT, consent: 'allowed', ready: false }) === 'loading');
    check('H5 allowed and loaded → ready', av({ unitId: REAL_UNIT, consent: 'allowed', ready: true }) === 'ready');
    const ch = P.rewardedChoice;
    check('H6 Premium never watches an ad', ch({ isPremium: true, availability: 'unavailable' }) === 'grant');
    check('H7 a ready ad is shown', ch({ isPremium: false, availability: 'ready' }) === 'show_ad');
    check('H8 a temporary state asks to wait (the only "not ready yet" message)',
      ch({ isPremium: false, availability: 'loading' }) === 'wait');
    check('H9 Premium skips even a ready ad', ch({ isPremium: true, availability: 'ready' }) === 'grant');
    check('H10 ad-funded entries stay ad-funded: no ads → not offered, never granted free',
      ch({ isPremium: false, availability: 'unavailable' }) === 'unavailable');
  } catch (e) {
    failures.push(`H rewarded availability — ${(e as Error).message.slice(0, 100)}`);
  }

  // ── S  Sprint A placement: first session, redo, natural breaks ─────────────
  // The first full lesson (until its Results is left) sees no ad and no
  // consent form; a wrong-words redo never sees an ad; the interstitial comes
  // after Results, not between flashcards and the quiz.
  try {
    const Q = P as any;
    const free = { mode: 'test', isLoaded: true, isPremium: false, entitlementChecked: true };
    check('S1 the consent gate (UMP / ATT) does not start during the first session',
      Q.shouldStartAds({ ...free, firstSessionComplete: false }) === false
      && Q.shouldStartAds({ ...free, firstSessionComplete: true }) === true);

    // The bootstrap effect itself (hooks/useAdBootstrap.ts runs exactly this).
    const fakeGate = (allowNow: boolean) => {
      const calls = { ensure: 0 };
      let allowed = false;
      const listeners = new Set<(a: boolean) => void>();
      return {
        calls,
        decide() { allowed = allowNow; for (const l of listeners) l(allowed); },
        gate: {
          ensure() { calls.ensure++; return Promise.resolve(allowed); },
          allowed: () => allowed,
          subscribe(l: (a: boolean) => void) { listeners.add(l); return () => { listeners.delete(l); }; },
        },
      };
    };
    const fakeRewarded = () => {
      const r = { preloads: 0, stops: 0, preload() { r.preloads++; }, stop() { r.stops++; } };
      return r;
    };
    {
      const g = fakeGate(true); const r = fakeRewarded();
      Q.startAds(Q.shouldStartAds({ ...free, firstSessionComplete: false }), g.gate, r);
      g.decide();
      check('S2 before the first session is complete: ensure() is never called and nothing preloads',
        g.calls.ensure === 0 && r.preloads === 0 && r.stops === 1, JSON.stringify({ ...g.calls, ...r }));
    }
    {
      const g = fakeGate(false); const r = fakeRewarded();
      Q.startAds(Q.shouldStartAds({ ...free, firstSessionComplete: true }), g.gate, r);
      g.decide();
      check('S3 after it: ensure() once; consent not allowed → no rewarded preload (no ad request)',
        g.calls.ensure === 1 && r.preloads === 0, JSON.stringify({ ...g.calls, ...r }));
    }
    {
      const g = fakeGate(true); const r = fakeRewarded();
      const unsubscribe = Q.startAds(true, g.gate, r);
      check('S4 nothing preloads before the gate decides', r.preloads === 0);
      g.decide();
      check('S5 consent allows ads → rewarded preload starts; the effect cleans up its listener',
        r.preloads === 1 && typeof unsubscribe === 'function');
    }

    const brk = (p: Record<string, unknown>) => Q.adBreakAllowed({ isPremium: false, firstSessionComplete: true, redo: false, ...p });
    check('S6 ad breaks (Results banner, interstitial after Results): free user after the first session',
      brk({}) === true);
    check('S7 no ad break in the first session, in a redo, or for Premium',
      brk({ firstSessionComplete: false }) === false && brk({ redo: true }) === false && brk({ isPremium: true }) === false);

    const redo = (p: Record<string, unknown>) => Q.fullRedoOffer({ isPremium: false, firstSessionComplete: true, redo: false, availability: 'ready', ...p });
    check('S8 the ad-funded full redo is offered after the first session when an ad can come',
      redo({}) === true && redo({ availability: 'loading' }) === true);
    check('S9 …not in the first session (also not for Premium), not inside a redo, not when no ad can come',
      redo({ firstSessionComplete: false }) === false && redo({ firstSessionComplete: false, isPremium: true }) === false
      && redo({ redo: true }) === false && redo({ availability: 'unavailable' }) === false);
    check('S10 Premium (no ad) keeps the full redo, also after a redo and with ads off',
      redo({ isPremium: true, redo: true, availability: 'unavailable' }) === true);
    // Owner decision 2026-12-11: Zorlu Kelimeler and the redos carry no ad,
    // whichever screen starts them.
    check('S10b a redo or a Zorlu Kelimeler session is ad-free from any entry; lessons, review and other practice are not',
      Q.adFreeSession({ kind: 'redo' }) === true && Q.adFreeSession({ focus: 'difficult' }) === true
      && Q.adFreeSession({ kind: 'practice', focus: 'difficult' }) === true
      && Q.adFreeSession({ kind: 'practice' }) === false && Q.adFreeSession({ kind: 'free-base' }) === false
      && Q.adFreeSession({}) === false && Q.adFreeSession(undefined) === false);

    check('S11 a rewarded entry says it shows an ad (free); Premium sees the plain title',
      Q.rewardedLabel('Dersi Yeniden Çalış', false) === 'Dersi Yeniden Çalış · Reklam izle'
      && Q.rewardedLabel('Dersi Yeniden Çalış', true) === 'Dersi Yeniden Çalış');
    check('S12 leaving Results for Home ends the first session; leaving it into a redo does not (no UMP / ATT on the redo\'s flashcards)',
      Q.resultsExitEndsFirstSession('home') === true && Q.resultsExitEndsFirstSession('redo') === false);

    // The interstitial show: one at a time, and never an endless wait on Results.
    {
      const timers: Array<{ fn: () => void; ms: number; cleared: boolean }> = [];
      const fakeTimers = {
        setTimeout: (fn: () => void, ms: number) => { const t = { fn, ms, cleared: false }; timers.push(t); return t; },
        clearTimeout: (t: any) => { if (t) t.cleared = true; },
      };
      const flush = () => new Promise<void>(r => setImmediate(r));
      const gate = Q.createAdShowGate(fakeTimers);
      let shows = 0;
      let done: (() => void) | null = null;
      let resolved = 0;
      const show = (d: () => void) => { shows++; done = d; };
      const p1 = gate(show).then(() => { resolved++; });
      const p2 = gate(show).then(() => { resolved++; });
      await flush();
      check('S13 a second tap while the ad is up shows no second ad and gets the same wait',
        shows === 1 && resolved === 0 && timers.length === 1, JSON.stringify({ shows, resolved, timers: timers.length }));
      done!();
      await Promise.all([p1, p2]);
      check('S14 CLOSED / ERROR ends the wait for both taps and cancels the timeout',
        resolved === 2 && timers[0].cleared === true);
      const p4 = gate(show);
      check('S15 after it ends, the next show is a new one', shows === 2);
      done!();
      await p4;
      let late = 0;
      const p3 = gate(() => { shows++; }).then(() => { late++; });
      await flush();
      const t = timers[timers.length - 1];
      check('S16 no CLOSED / ERROR → the wait ends after INTERSTITIAL_TIMEOUT_MS (60 s)',
        late === 0 && Q.INTERSTITIAL_TIMEOUT_MS === 60_000 && t.ms === Q.INTERSTITIAL_TIMEOUT_MS);
      t.fn();
      await p3;
      check('S17 …and then it resolves', late === 1);
      await gate(() => { throw new Error('show failed'); });
      check('S18 a show that throws ends the wait at once', true);
    }
  } catch (e) {
    failures.push(`S first session / redo placement — ${(e as Error).message.slice(0, 100)}`);
  }

  // ── T  ad frequency: each format its own cap (Sprint A final, 2026-12-11) ──
  // Device QA 2026-12-10: the Results banner used up the one shared daily
  // count, so the interstitial almost never came.  Now each format has its own
  // daily cap, and a full-screen ad never follows another one within the gap.
  try {
    const F = (P as any).AD_FREQUENCY;
    check('T1 caps: banners 2 a day and interstitials 2 a day, counted apart; 5 min between full-screen ads',
      F?.bannersPerDay === 2 && F?.interstitialsPerDay === 2 && F?.minFullScreenGapMs === 5 * 60_000, JSON.stringify(F));
    const NOW = Date.parse('2026-12-11T12:00:00Z');
    const GAP = 5 * 60_000;
    const ban = (p: Record<string, unknown>) => (P as any).bannerAllowed({ adBreak: true, bannersShownToday: 0, ...p });
    check('T2 a banner needs an ad break and room under its own daily cap',
      ban({}) === true && ban({ bannersShownToday: 1 }) === true && ban({ bannersShownToday: 2 }) === false && ban({ adBreak: false }) === false);
    const int = (p: Record<string, unknown>) => (P as any).interstitialAllowed({ adBreak: true, interstitialsShownToday: 0, lastFullScreenAdAt: null, now: NOW, ...p });
    check('T3 an interstitial needs an ad break and room under its own daily cap (2 a day)',
      int({}) === true && int({ interstitialsShownToday: 1 }) === true && int({ interstitialsShownToday: 2 }) === false && int({ adBreak: false }) === false);
    check('T4 no interstitial within 5 min of the last full-screen ad (interstitial or rewarded)',
      int({ lastFullScreenAdAt: NOW - 60_000 }) === false && int({ lastFullScreenAdAt: NOW - (GAP - 1) }) === false
      && int({ lastFullScreenAdAt: NOW - GAP }) === true);
    check('T5 a clock set back a little keeps the gap; a jump of hours either way does not lock ads out (the daily cap still holds)',
      int({ lastFullScreenAdAt: NOW + 60_000 }) === false && int({ lastFullScreenAdAt: NOW + 3_600_000 }) === true
      && int({ lastFullScreenAdAt: NOW - 86_400_000 }) === true);
    check('T6 a malformed gap time is ignored, never a crash',
      int({ lastFullScreenAdAt: Number.NaN }) === true && int({ lastFullScreenAdAt: undefined }) === true);
  } catch (e) {
    failures.push(`T ad frequency — ${(e as Error).message.slice(0, 100)}`);
  }

  } // if (P)

  // ── D  rewarded ad service ─────────────────────────────────────────────────
  created.length = 0;
  try {
  const R = await import('../src/services/rewardedAdService.native');
  check('D1 importing the rewarded service requests no ad', created.length === 0, `created=${created.length}`);
  R.startRewardedPreload(null);
  check('D2 no unit → no request', created.length === 0);
  R.startRewardedPreload(DOC_TEST_UNITS.ios.rewarded);
  check('D3 a preload loads one ad for that unit',
    created.length === 1 && created[0].unitId === DOC_TEST_UNITS.ios.rewarded && created[0].loads === 1);
  R.startRewardedPreload(DOC_TEST_UNITS.ios.rewarded);
  check('D4 a second preload for the same unit does not request again', created.length === 1);
  created[0].listeners.get('rewarded_loaded')?.forEach(fn => fn());
  check('D5 a loaded ad is ready', R.isRewardedAdReady() === true);
  R.stopRewardedAds();
  check('D6 stop → not ready', R.isRewardedAdReady() === false);
  let result: boolean | null = null;
  R.showRewardedAd(r => { result = r; });
  check('D7 show after stop → no reward, no new request', result === false && created.length === 1);
  } catch (e) {
    failures.push(`D rewarded service — ${(e as Error).message.slice(0, 100)}`);
  }

  // ── E  app.config.js ───────────────────────────────────────────────────────
  const cfgPath = path.join(ROOT, 'app.config.js');
  const appConfig = require(cfgPath) as ((ctx: { config: Record<string, unknown> }) => Record<string, any>) & {
    resolveAdMobAppIds?: (env: Record<string, string | undefined>) => { iosAppId: string; androidAppId: string };
    releaseConfigProblems?: (env: Record<string, string | undefined>) => string[];
  };
  const appJson = readJson('app.json').expo;
  const adsPluginOf = (cfg: Record<string, any>) =>
    (cfg.plugins as unknown[]).find(p => Array.isArray(p) && p[0] === 'react-native-google-mobile-ads') as [string, Record<string, string>];
  const withEnv = <T>(env: Record<string, string | undefined>, fn: () => T): T => {
    const keys = ['EXPO_PUBLIC_AD_MODE', 'ADMOB_APP_ID_IOS', 'ADMOB_APP_ID_ANDROID', 'EAS_BUILD', 'EAS_BUILD_PROFILE', 'EAS_BUILD_PLATFORM', 'EXPO_PUBLIC_API_URL'];
    const saved = Object.fromEntries(keys.map(k => [k, process.env[k]]));
    for (const k of keys) { if (env[k] === undefined) delete process.env[k]; else process.env[k] = env[k]; }
    try { return fn(); } finally { for (const k of keys) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; } }
  };
  const tryConfig = (env: Record<string, string | undefined>) => withEnv(env, () => {
    try { return { cfg: appConfig({ config: structuredClone(appJson) }), error: null as string | null }; }
    catch (e) { return { cfg: null, error: (e as Error).message }; }
  });

  {
    const dev = tryConfig({});
    const plugin = dev.cfg ? adsPluginOf(dev.cfg) : null;
    check('E1 local dev config resolves, with Google\'s test App IDs',
      !!plugin && plugin[1].iosAppId === DOC_TEST_APP_IDS.ios && plugin[1].androidAppId === DOC_TEST_APP_IDS.android, dev.error ?? '');
  }
  {
    const prod = tryConfig({ EXPO_PUBLIC_AD_MODE: 'production', ADMOB_APP_ID_IOS: REAL_APP });
    const plugin = prod.cfg ? adsPluginOf(prod.cfg) : null;
    check('E2 production mode uses the real iOS App ID', !!plugin && plugin[1].iosAppId === REAL_APP, prod.error ?? '');
  }
  {
    const prod = tryConfig({ EXPO_PUBLIC_AD_MODE: 'production' });
    const plugin = prod.cfg ? adsPluginOf(prod.cfg) : null;
    check('E3 production mode without an App ID never falls back to Google\'s test App ID',
      !plugin || plugin[1].iosAppId !== DOC_TEST_APP_IDS.ios, plugin ? plugin[1].iosAppId : prod.error ?? '');
  }
  {
    const r = tryConfig({ EAS_BUILD: 'true', EAS_BUILD_PROFILE: 'production', EAS_BUILD_PLATFORM: 'ios', EXPO_PUBLIC_AD_MODE: 'production', EXPO_PUBLIC_API_URL: 'https://api.example.test' });
    check('E4 EAS production build without the iOS App ID fails, naming it',
      r.cfg === null && /ADMOB_APP_ID_IOS/.test(r.error ?? ''), r.error ?? 'built');
  }
  check('E5 release problems are exported for the check', typeof appConfig.releaseConfigProblems === 'function');
  const problems = (env: Record<string, string | undefined>) => appConfig.releaseConfigProblems?.(env) ?? ['<missing>'];
  const units = fs.existsSync(path.join(ROOT, 'src/config/admobUnits.json')) ? readJson('src/config/admobUnits.json') : { ios: {}, android: {} };
  const iosUnitsComplete = ['banner', 'interstitial', 'rewarded'].every(f => isProdUnit(units.ios?.[f]));
  {
    const p = problems({ EAS_BUILD: 'true', EAS_BUILD_PROFILE: 'production', EAS_BUILD_PLATFORM: 'ios', EXPO_PUBLIC_AD_MODE: 'production', ADMOB_APP_ID_IOS: REAL_APP, EXPO_PUBLIC_API_URL: 'https://api.example.test' });
    check('E6 production + missing iOS unit ids → listed (never silently test ads)',
      iosUnitsComplete ? p.length === 0 : p.some(x => /admobUnits\.json/.test(x) && /ios/.test(x)), p.join(' | '));
  }
  check('E7 release build with no ad mode → problem',
    problems({ EAS_BUILD: 'true', EAS_BUILD_PROFILE: 'testflight', EAS_BUILD_PLATFORM: 'ios', EXPO_PUBLIC_API_URL: 'https://api.example.test' })
      .some(x => /EXPO_PUBLIC_AD_MODE/.test(x)));
  check('E8 App Store build with test ads → problem',
    problems({ EAS_BUILD: 'true', EAS_BUILD_PROFILE: 'production', EAS_BUILD_PLATFORM: 'ios', EXPO_PUBLIC_AD_MODE: 'test', EXPO_PUBLIC_API_URL: 'https://api.example.test' })
      .some(x => /test/.test(x) && /production/.test(x)));
  check('E9 TestFlight build with production ads → problem',
    problems({ EAS_BUILD: 'true', EAS_BUILD_PROFILE: 'testflight', EAS_BUILD_PLATFORM: 'ios', EXPO_PUBLIC_AD_MODE: 'production', ADMOB_APP_ID_IOS: REAL_APP, EXPO_PUBLIC_API_URL: 'https://api.example.test' })
      .some(x => /testflight/.test(x)));
  check('E10 release build without an https backend URL → problem',
    problems({ EAS_BUILD: 'true', EAS_BUILD_PROFILE: 'testflight', EAS_BUILD_PLATFORM: 'ios', EXPO_PUBLIC_AD_MODE: 'test' }).some(x => /EXPO_PUBLIC_API_URL/.test(x))
    && problems({ EAS_BUILD: 'true', EAS_BUILD_PROFILE: 'testflight', EAS_BUILD_PLATFORM: 'ios', EXPO_PUBLIC_AD_MODE: 'test', EXPO_PUBLIC_API_URL: 'http://192.168.1.42:8787' }).some(x => /EXPO_PUBLIC_API_URL/.test(x)));
  check('E11 a complete TestFlight build has no problems',
    problems({ EAS_BUILD: 'true', EAS_BUILD_PROFILE: 'testflight', EAS_BUILD_PLATFORM: 'ios', EXPO_PUBLIC_AD_MODE: 'test', EXPO_PUBLIC_API_URL: 'https://api.example.test' }).length === 0);
  check('E12 an App Store build with ads explicitly off needs no ad ids',
    problems({ EAS_BUILD: 'true', EAS_BUILD_PROFILE: 'production', EAS_BUILD_PLATFORM: 'ios', EXPO_PUBLIC_AD_MODE: 'off', EXPO_PUBLIC_API_URL: 'https://api.example.test' }).length === 0);
  check('E13 an iOS build is not blocked by missing Android ids',
    !problems({ EAS_BUILD: 'true', EAS_BUILD_PROFILE: 'production', EAS_BUILD_PLATFORM: 'ios', EXPO_PUBLIC_AD_MODE: 'production', ADMOB_APP_ID_IOS: REAL_APP, EXPO_PUBLIC_API_URL: 'https://api.example.test' })
      .some(x => /android|ANDROID/.test(x)));
  check('E14 an unknown ad mode is a problem anywhere', problems({ EXPO_PUBLIC_AD_MODE: 'prod' }).length > 0);
  {
    const t = tryConfig({ EXPO_PUBLIC_AD_MODE: 'test', ADMOB_APP_ID_IOS: REAL_APP });
    const plugin = t.cfg ? adsPluginOf(t.cfg) : null;
    check('E15 test ads with our real App ID (so our UMP / ATT messages load), Google test App ID otherwise',
      !!plugin && plugin[1].iosAppId === REAL_APP && plugin[1].androidAppId === DOC_TEST_APP_IDS.android, t.error ?? JSON.stringify(plugin?.[1]));
  }
  {
    const t = tryConfig({ EXPO_PUBLIC_AD_MODE: 'test', ADMOB_APP_ID_IOS: 'ca-app-pub-XXXX~YYYY' });
    const plugin = t.cfg ? adsPluginOf(t.cfg) : null;
    check('E16 test ads with a malformed App ID fall back to Google\'s test App ID', !!plugin && plugin[1].iosAppId === DOC_TEST_APP_IDS.ios);
  }
  {
    const att = (env: Record<string, string | undefined>) => {
      const t = tryConfig(env);
      return t.cfg ? adsPluginOf(t.cfg)[1].userTrackingUsageDescription : '<error>';
    };
    const dev = att({}), test = att({ EXPO_PUBLIC_AD_MODE: 'test' }), prod = att({ EXPO_PUBLIC_AD_MODE: 'production', ADMOB_APP_ID_IOS: REAL_APP });
    check('E17 the ATT usage description ships whenever ads can run',
      [dev, test, prod].every(v => typeof v === 'string' && v.length > 40), JSON.stringify([dev, test, prod]).slice(0, 120));
    check('E18 ads off → no ATT usage description (no tracking prompt without ads)', att({ EXPO_PUBLIC_AD_MODE: 'off' }) === undefined);
  }
  check('E20 a public https backend passes (also with a trailing dot)',
    ['https://wordswipe-api.up.railway.app', 'https://wordswipe-api.up.railway.app.']
      .every(u => problems({ EAS_BUILD: 'true', EAS_BUILD_PROFILE: 'testflight', EAS_BUILD_PLATFORM: 'ios', EXPO_PUBLIC_AD_MODE: 'test', EXPO_PUBLIC_API_URL: u }).length === 0));
  check('E19 a release build cannot point at a local or private backend',
    ['https://localhost:8787', 'https://localhost.', 'https://127.0.0.1', 'https://192.168.1.42', 'https://10.0.0.5:8787', 'https://172.20.1.1',
     'https://100.64.1.1', 'https://169.254.1.1', 'https://0.0.0.0', 'https://backend', 'https://mac.local', 'https://api.internal', 'https://router.lan', 'https://box.home.arpa']
      .every(u => problems({ EAS_BUILD: 'true', EAS_BUILD_PROFILE: 'testflight', EAS_BUILD_PLATFORM: 'ios', EXPO_PUBLIC_AD_MODE: 'test', EXPO_PUBLIC_API_URL: u })
        .some(x => /EXPO_PUBLIC_API_URL/.test(x))));

  // ── F  static launch configuration ─────────────────────────────────────────
  const info = appJson.ios.infoPlist ?? {};
  check('F1 no NSUserNotificationsUsageDescription (not an iOS key)', !('NSUserNotificationsUsageDescription' in info));
  check('F2 no local-network usage text (the app does not use the local network)', !('NSLocalNetworkUsageDescription' in info));
  check('F3 export compliance flag kept', info.ITSAppUsesNonExemptEncryption === false);
  const pm = appJson.ios.privacyManifests ?? {};
  check('F4 the app\'s own code does not track', pm.NSPrivacyTracking !== true);
  const collected = new Map<string, any>((pm.NSPrivacyCollectedDataTypes ?? []).map((t: any) => [t.NSPrivacyCollectedDataType, t]));
  const SUFFIX = 'NSPrivacyCollectedDataType';
  for (const [type, linked] of [['OtherUserContent', true], ['PurchaseHistory', true], ['DeviceID', true], ['ProductInteraction', true]] as const) {
    const t = collected.get(SUFFIX + type);
    check(`F5 privacy manifest declares ${type} (app functionality, linked, not tracking)`,
      !!t && t.NSPrivacyCollectedDataTypeLinked === linked && t.NSPrivacyCollectedDataTypeTracking === false
      && JSON.stringify(t.NSPrivacyCollectedDataTypePurposes) === JSON.stringify(['NSPrivacyCollectedDataTypePurposeAppFunctionality']),
      t ? JSON.stringify(t) : 'missing');
  }
  const eas = readJson('eas.json');
  check('F6 EAS production profile asks for production ads', eas.build?.production?.env?.EXPO_PUBLIC_AD_MODE === 'production');
  // Global 3.0 (2026-12-14): the prototype is ad-free — every non-production
  // profile builds with ads off; production keeps its own decision (F6).
  check('F7 EAS testflight profile: store build with ads off (ad-free prototype)',
    eas.build?.testflight?.env?.EXPO_PUBLIC_AD_MODE === 'off' && eas.build?.testflight?.distribution === 'store');
  check('F8 EAS preview and development profiles: ads off (ad-free prototype)',
    eas.build?.preview?.env?.EXPO_PUBLIC_AD_MODE === 'off' && eas.build?.development?.env?.EXPO_PUBLIC_AD_MODE === 'off');
  const pkg = readJson('package.json');
  check('F9 package.json engines: Node ≥ 22.13 (node:sqlite)', pkg.engines?.node === '>=22.13.0', String(pkg.engines?.node));
  check('F10 this suite is wired as test:ads', /ad-policy-test\.ts/.test(pkg.scripts?.['test:ads'] ?? ''));
  check('F11 CI runs test:ads', /npm run test:ads/.test(readText('.github/workflows/ci.yml')));
  const unitText = JSON.stringify(units);
  check('F12 unit-id file holds no placeholder and no Google test unit',
    !/X{4}/.test(unitText) && !unitText.includes('3940256099942544'));
  check('F13 every unit id is either empty or a real id',
    ['ios', 'android'].every(p => ['banner', 'interstitial', 'rewarded'].every(f => units[p]?.[f] === '' || isProdUnit(units[p]?.[f]))));
  const legal = readText('src/config/legalLinks.ts');
  const settings = readText('src/screens/SettingsScreen.tsx');
  const storeId = /APP_STORE_ID\s*=\s*'(\d+)'/.exec(legal)?.[1];
  check('F14 App Store id matches eas.json ascAppId', !!storeId && storeId === eas.submit?.production?.ios?.ascAppId, String(storeId));
  check('F15 review link has no placeholder id', !settings.includes('id0000000000') && !legal.includes('id0000000000'));
  const att = (appJson.plugins as unknown[]).find(p => Array.isArray(p) && p[0] === 'react-native-google-mobile-ads') as [string, Record<string, string>] | undefined;
  const attText = att?.[1]?.userTrackingUsageDescription ?? '';
  check('F17 ATT usage description (Turkish) says what the identifier is used for and that ads are not personalised',
    /sıklı/i.test(attText) && /kişiselleştiril/i.test(attText), attText || 'missing');
  check('F18 EAS environments are explicit and separate: preview / testflight → preview, production → production',
    eas.build?.preview?.environment === 'preview' && eas.build?.testflight?.environment === 'preview'
    && eas.build?.production?.environment === 'production',
    JSON.stringify(['preview', 'testflight', 'production'].map(k => eas.build?.[k]?.environment)));
  const privacy = readText('privacy.html');
  check('F19 privacy policy no longer says tracking permission is never asked',
    !/does not currently ask for permission to track/.test(privacy) && !/which the App does not currently request/.test(privacy));
  check('F20 privacy policy: ATT choice is separate from ad consent, ads stay non-personalised either way',
    /App Tracking Transparency/.test(privacy) && /non-personalised/.test(privacy) && /frequency capping/.test(privacy));
  const easIgnore = fs.existsSync(path.join(ROOT, '.easignore')) ? readText('.easignore') : null;
  check('F21 EAS builds iOS as managed: ios/ is not uploaded, so app.json + app.config.js are the native inputs',
    /^\/ios$/m.test(readText('.gitignore')) && (easIgnore === null || /^\/?ios\/?$/m.test(easIgnore)));
  check('F16 privacy policy does not promise deletion when the subscription ends (entitlements are not pruned)',
    !/kept while the subscription is in use/.test(readText('privacy.html')));
  check('F22 privacy policy matches the backup scope: device backups (iCloud / computer) include the local data; no live sync; no "never leaves the device" claim',
    /iCloud/.test(privacy) && /device backup/i.test(privacy) && /no live (cloud )?sync/i.test(privacy)
    && !/does not currently offer cloud backup/.test(privacy) && !/never leaves your device/.test(privacy)
    && !/stored exclusively on your device/.test(privacy) && !/locally on your device only/.test(privacy));

  // ── G  where ads are actually requested (static wiring) ────────────────────
  const src = (f: string) => readText(f).replace(/\/\/.*$/gm, '');
  // Phase 2: screen text lives in src/i18n/strings.ts.  A source assertion on a
  // Turkish literal becomes: the source uses a t('key') whose tr text is that
  // literal, and the key has an English text.  keysOf returns the matching keys.
  const STR = require('../src/i18n/strings') as typeof import('../src/i18n/strings');
  const trT = STR.STRING_TABLES.tr as Record<string, string>;
  const enT = STR.STRING_TABLES.en as Record<string, string>;
  const keysOf = (literal: string): string[] => Object.keys(trT).filter(k => trT[k] === literal && (enT[k] ?? '').length > 0);
  // Index of the first t('key' use in code for any key whose tr text is literal; -1 if none.
  const useAt = (code: string, literal: string): number => {
    const hits = keysOf(literal).map(k => code.indexOf(`t('${k}'`)).filter(i => i >= 0);
    return hits.length ? Math.min(...hits) : -1;
  };
  check('G1 banner renders only when consent allows ads',
    /if\s*\([^)]*!adsAllowed[^)]*\)\s*return null/.test(src('src/components/AdBanner.native.tsx')));
  const inter = src('src/hooks/useInterstitialAd.native.ts');
  check('G2 interstitial preload and show both go through canRequestAd',
    (inter.match(/canRequestAd\(\{\s*unitId:\s*INTERSTITIAL_UNIT_ID/g) ?? []).length === 2
    && /canRequestAd\([^)]*adConsent\.allowed\(\)/.test(inter));
  check('G3 a re-created interstitial is never shown before it loads',
    /return\s*\(\)\s*=>\s*\{[^}]*loadedRef\.current\s*=\s*false/.test(inter));
  check('G4 the Results banner (and its daily count) needs a unit and consent',
    /canRequestAd\(\{\s*unitId:\s*BANNER_UNIT_ID,\s*isPremium:\s*state\.isPremium,\s*adsAllowed:\s*adConsent\.allowed\(\)/.test(src('src/screens/ResultsScreen.tsx')));
  check('G5 ad bootstrap waits for the first subscription answer',
    /shouldStartAds\(\{[^}]*entitlementChecked/.test(src('src/hooks/useAdBootstrap.ts'))
    && /useAdBootstrap\(isLoaded,\s*state\.isPremium,\s*useEntitlementChecked\(\)[,)]/.test(src('App.js')));
  check('G6 the first subscription answer (or no store) is signalled',
    /\.finally\(markEntitlementChecked\)/.test(src('src/hooks/useSubscription.ts')));
  const adFiles = ['src/components/AdBanner.native.tsx', 'src/hooks/useInterstitialAd.native.ts', 'src/services/rewardedAdService.native.ts'];
  check('G8 every ad request is non-personalised (also when ATT is allowed)',
    adFiles.every(f => /requestNonPersonalizedAdsOnly:\s*true/.test(src(f)))
    && adFiles.every(f => !/requestNonPersonalizedAdsOnly:\s*false/.test(src(f))));
  const adCode = [...adFiles, 'src/services/adConsent.native.ts', 'src/hooks/useAdBootstrap.ts', 'src/utils/adPolicy.ts'].map(src).join('\n');
  check('G9 ad code reads no ATT status and passes no own identifier (install id) to ads',
    !/TrackingTransparency|getTrackingPermissions|requestTrackingPermissions|react-native-permissions/.test(adCode)
    && !/installId|getInstallId|deviceId/i.test(adCode));
  const results = src('src/screens/ResultsScreen.tsx');
  const home = src('src/screens/HomeScreen.tsx');
  // WordSwipe Global (decision 2026-12-15): no rewarded ad in front of
  // learning.  G10–G12 used to require the ad-funded full redo (Results) and
  // the ad-funded +5 bonus with its daily lesson gate (Home); both are gone, so
  // they now require that no learning action waits on an ad.
  check('G10 Results: both redos are free for everyone — no rewarded ad (decisions 2026-12-06, 2026-12-15)',
    /const handleRetryWrong = (\(\) => )?_execRetryWrong(\(\))?;/.test(results)
    && /\{wrongCount > 0 && \(\s*<Button\s+title=\{t\('results\.retryWrong', \{ n: wrongCount \}\)\}/.test(results)
    && trT['results.retryWrong'] === 'Yanlışlarını Yeniden Çalış ({n})'
    && /const handleRetry = \(\) => _execRetry\(\);/.test(results)
    // The label is conditional since 2026-12-15 (only a lesson quiz says
    // "Dersi Yeniden Çalış"); the button still runs the free handleRetry.
    && /<Button\s+title=\{isSavedLessonKind\(route\?\.params\?\.kind\) \? t\('results\.redoLesson'\) : t\('results\.studyCards'\)\}\s+onPress=\{handleRetry\}/.test(results)
    && trT['results.redoLesson'] === 'Dersi Yeniden Çalış'
    && !/_withRewardedAd|showRewardedAd|rewardedChoice|rewardedLabel\(/.test(results)
    && !/freeWhenNoAds/.test(results + home + src('src/utils/adPolicy.ts')));
  check('G11 Home has no ad-funded bonus and no daily lesson gate',
    !/rewardedChoice|showRewardedAd|CLAIM_LESSON_BONUS|lessonLocked|canOfferLessonBonus|bonusWordsActive/.test(home));
  check('G12 "Reklam Hazır Değil" is gone with the rewarded entries it belonged to',
    [results, home].every(t => !/Reklam Hazır Değil/.test(t)) && !Object.values(trT).includes('Reklam Hazır Değil'));
  // Sprint A: the row's condition moved into privacyEntry (null for Premium, B11).
  check('G7 the ad privacy row is never shown to Premium',
    /privacyEntry\(\{[^}]*isPremium:\s*state\.isPremium[^}]*\}\)/.test(src('src/screens/SettingsScreen.tsx'))
    && /\{privacyRow && \(/.test(src('src/screens/SettingsScreen.tsx'))
    && !/adConsent\.showPrivacyOptions\(\)/.test(src('src/screens/SettingsScreen.tsx').replace(/\{privacyRow && \([\s\S]*?\n {12}\)\}/, '')));

  // Sprint A (C2/C4/C5/C6): the wiring around the S-section rules.
  const flash = src('src/screens/FlashcardScreen.tsx');
  const quiz = src('src/screens/QuizScreen.tsx');
  check('G13 no interstitial between flashcards and the quiz (or inside the quiz)',
    !/useInterstitialAd|showInterstitial/.test(flash + quiz));
  // Phase 1 final gate (2026-12-16): Results leaves with popTo('Main') — replace
  // left a second Main on the stack.  The rule is unchanged: the ad (if any)
  // first, then Home.  (Was: navigation.replace('Main') within 200 chars.)
  check('G14 the interstitial comes when Results is left for Home, only for an ad break, and Home waits for it to close',
    /useInterstitialAd\(\s*adBreak\s*\)/.test(results)
    && /const adBreak = useRef\(\s*adBreakAllowed\(\{[^}]*firstSessionComplete:\s*firstSessionAtMount[^}]*redo:\s*adFree/.test(results)
    && /const handleNewLesson = async \(\) => \{\s*if \(leavingRef\.current\) return;\s*leavingRef\.current = true;\s*await showInterstitial\(\);[\s\S]{0,400}navigation\.popTo\('Main'\)/.test(results));
  check('G15 the interstitial hook neither preloads nor shows outside an ad break',
    (inter.match(/if \(!eligible\) return/g) ?? []).length === 2);
  check('G16 the Results banner needs an ad break as well as consent; the ad bootstrap waits for the first session',
    /bannerAllowed\(\{\s*adBreak,\s*bannersShownToday:\s*state\.dailyBannersShown\s*\}\)\s*&&\s*canRequestAd\(/.test(results)
    && /startAds\(\s*shouldStartAds\(\{[^}]*firstSessionComplete[^}]*\}\)/.test(src('src/hooks/useAdBootstrap.ts'))
    && !/adConsent\.ensure\(\)/.test(src('src/hooks/useAdBootstrap.ts'))
    && /useAdBootstrap\(isLoaded,\s*state\.isPremium,\s*useEntitlementChecked\(\),\s*state\.firstSessionComplete\)/.test(src('App.js')));
  // 2026-12-15: no rewarded entry is left in Home or Results.  If one comes
  // back it must again say it shows an ad: any showRewardedAd in a screen
  // requires a rewardedLabel in that screen.
  check('G17 every rewarded entry says it shows an ad (none left in Home / Results)',
    [results, home].every(t => !/showRewardedAd\(/.test(t) || /rewardedLabel\(/.test(t))
    && /`\$\{title\} · Reklam izle`/.test(src('src/utils/adPolicy.ts')));
  check('G18 leaving the first Results ends the first session; Home hides Premium entries until then',
    /return \(\) => \{\s*if \(resultsExitEndsFirstSession\(exitRef\.current\)\) dispatch\(\{ type: 'COMPLETE_FIRST_SESSION' \}\)/.test(results)
    && /premiumPromptsAllowed\(state\)/.test(home)
    && !/'Premium ile Devam Et'/.test(home) && !Object.values(trT).includes('Premium ile Devam Et'));
  // Sprint A final (2026-12-11): banner and interstitial counted apart.
  const adConfigs = src('src/config/adConfig.native.ts') + src('src/config/adConfig.ts');
  check('G19 the interstitial shows only through interstitialAllowed (its own count, the full-screen gap); no shared or per-launch count is left',
    /interstitialAllowed\(\{\s*adBreak:\s*eligible,\s*interstitialsShownToday:\s*state\.dailyInterstitialsShown,\s*lastFullScreenAdAt:\s*state\.lastFullScreenAdAt,\s*now:\s*Date\.now\(\)\s*\}\)/.test(inter)
    && /state\.dailyInterstitialsShown >= AD_FREQUENCY\.interstitialsPerDay/.test(inter)
    && !/MAX_DAILY_ADS|MAX_SESSION_INTERSTITIALS|sessionInterstitialsShown|dailyAdsShown/.test(inter + results + home + adConfigs));
  const recorded = (t: string, f: string) => (t.match(new RegExp(`type: 'RECORD_AD_SHOWN', format: '${f}'`, 'g')) ?? []).length;
  check('G20 every impression names its format: Results banner, the interstitial, both rewarded entries',
    // 2026-12-15: the two rewarded entries are gone (G10/G11), so none is counted.
    recorded(results, 'banner') === 1 && recorded(inter, 'interstitial') === 1
    && recorded(results, 'rewarded') === 0 && recorded(home, 'rewarded') === 0
    && !/type: 'RECORD_AD_SHOWN' \}/.test(results + home + inter));
  // Review 2026-12-11: counted on CLOSED, an interstitial left open past the
  // 60 s wait (Results gone, listener removed) or a killed app was never
  // counted; a rewarded ad closed before its reward started no gap.
  check('G22 a full-screen ad counts (and starts the gap) as it is shown, not when it closes or pays out',
    /dispatch\(\{ type: 'RECORD_AD_SHOWN', format: 'interstitial' \}\);\s*Promise\.resolve\(ad\.show\(\)\)/.test(inter)
    && !/AdEventType\.CLOSED, \(\) => \{[^}]*RECORD_AD_SHOWN/.test(inter)
    // A screen that shows a rewarded ad counts it first; since 2026-12-15 none does.
    && [results, home].every(t => !/showRewardedAd\(/.test(t)
      || /dispatch\(\{ type: 'RECORD_AD_SHOWN', format: 'rewarded' \}\);\s*showRewardedAd\(/.test(t)));
  // Device QA 2026-12-11: Home's Zorlu Kelimeler test showed a banner on its
  // Results.  Both entries mark the session; Flashcard and Quiz pass it on.
  // 2026-12-15: Zorlu Kelimeler is no longer a Home mode and the full redo is
  // no longer ad-funded; the session that still reaches it (the DifficultWords
  // screen, kept in code) stays ad-free on Results.
  check('G23 Zorlu Kelimeler (Kelime Havuzu "Zorlu" practice) reaches Results as ad-free: no banner or interstitial; Home has no Zorlu entry',
    /const adFree = adFreeSession\(route\?\.params\);/.test(results)
    && /adBreakAllowed\(\{[^}]*redo:\s*adFree/.test(results)
    && !/source: 'difficult'/.test(home)
    && /navigation\.navigate\('Flashcard', \{ kind: 'practice', focus: activeTab === 'difficult' \? 'difficult' : undefined \}\)/.test(src('src/screens/DifficultWordsScreen.tsx'))
    && /navigation\.navigate\('Quiz', \{[^}]*focus: route\?\.params\?\.focus,?[^}]*\}\)/.test(src('src/screens/FlashcardScreen.tsx'))
    && /navigation\.replace\('Results', \{ kind: lessonKind, focus: route\?\.params\?\.focus[,} ]/.test(src('src/screens/QuizScreen.tsx')));
  check('G21 flashcards and the quiz carry no ad of any format',
    !/AdBanner|showRewardedAd|RECORD_AD_SHOWN|useInterstitialAd/.test(flash + quiz));

  // Sprint A (D2): the in-lesson confirm modals keep their buttons reachable at the
  // largest text sizes.  The title and message scroll inside ModalScroll; the action
  // buttons are its pinned `footer`, so they never sit below the fold.  (Before, the
  // buttons were scrollable content and the quiz exit dialog was reported as a dead end.)
  const pinnedFooterModal = (code: string, title: string, buttons: string[]): boolean => {
    const at = useAt(code, title);
    if (at < 0) return false;
    const opens = [...code.slice(0, at).matchAll(/<Modal\s/g)];
    const block = code.slice(opens.length ? opens[opens.length - 1].index : at, code.indexOf('</Modal>', at));
    const footerAt = block.indexOf('footer={');
    return /<ModalScroll[\s>]/.test(block) && /onRequestClose=\{/.test(block) && /accessibilityViewIsModal/.test(block)
      && footerAt >= 0 && footerAt < useAt(block, title)
      && buttons.every(b => useAt(block, b) > footerAt && useAt(block, b) < useAt(block, title))
      && (block.match(/accessibilityRole="button"/g) ?? []).length >= buttons.length;
  };
  check('G19 the quiz exit confirmation: message scrolls in ModalScroll, both buttons are its pinned footer (the prop that precedes the title), back gesture dismisses',
    pinnedFooterModal(quiz, 'Testten çıkılsın mı?', ['Teste Devam Et', 'Yine de çık']));
  check('G20 the flashcard exit confirmation and the "Biliyor musun?" hint modal use the same pinned footer',
    pinnedFooterModal(flash, 'Dersten çıkılsın mı?', ['Öğrenmeye Devam', 'Yine de çık'])
    && pinnedFooterModal(flash, 'Biliyor musun?', ['Evet, bu kelimeyi iyi biliyorum', 'Öğrenmeye başla', 'İptal']));
  check('G21 ModalScroll renders its footer outside the ScrollView, so it never scrolls away; nobody else is affected',
    /\{scroll\}\s*<View>\s*\{footer\}\s*<\/View>/.test(src('src/components/ModalScroll.tsx'))
    && /footer\?:\s*React\.ReactNode/.test(src('src/components/ModalScroll.tsx')));
  check('G23 the interstitial goes through the single-flight, time-limited gate; Results leaves for Home once',
    /createAdShowGate\(\)/.test(inter)
    && /return showGateRef\.current\(done => \{/.test(inter)
    && !/new Promise<void>\(resolve =>/.test(inter)
    && /const handleNewLesson = async \(\) => \{\s*if \(leavingRef\.current\) return;\s*leavingRef\.current = true;/.test(results));
  check('G22 both redo paths mark the exit as a redo before replacing Results; nothing else dispatches COMPLETE_FIRST_SESSION',
    (results.match(/navigation\.replace\('Flashcard'/g) ?? []).length === 2
    && (results.match(/exitRef\.current = 'redo';\s*navigation\.replace\('Flashcard', \{ kind: 'redo' \}\)/g) ?? []).length === 2
    && (results.match(/COMPLETE_FIRST_SESSION/g) ?? []).length === 1);

  // ── I  device test build without a backend ─────────────────────────────────
  {
    const B = await import('../src/utils/backendUrl').catch((e: Error) => {
      check('I0 src/utils/backendUrl loads', false, e.message.slice(0, 120)); return null;
    });
    if (B) {
      const r = B.resolveApiBaseUrl;
      check('I1 a release build without EXPO_PUBLIC_API_URL has no backend (no localhost, no old URL)',
        r({ envUrl: undefined, isDev: false, platform: 'ios' }) === '' && r({ envUrl: '   ', isDev: false, platform: 'android' }) === '');
      check('I2 a development build keeps the local backend default (Simulator / Android emulator)',
        r({ envUrl: '', isDev: true, platform: 'ios' }) === 'http://localhost:8787'
        && r({ envUrl: undefined, isDev: true, platform: 'android' }) === 'http://10.0.2.2:8787');
      check('I3 an explicit URL always wins, trimmed',
        r({ envUrl: ' https://api.example.test ', isDev: false, platform: 'ios' }) === 'https://api.example.test'
        && r({ envUrl: 'https://api.example.test', isDev: true, platform: 'ios' }) === 'https://api.example.test');
    }

    // The app's services, loaded as a release build without a backend.
    const savedUrl = process.env.EXPO_PUBLIC_API_URL;
    const g = globalThis as { __DEV__?: boolean };
    const savedDev = g.__DEV__;
    const realFetch = globalThis.fetch;
    const urls: string[] = [];
    delete process.env.EXPO_PUBLIC_API_URL;
    g.__DEV__ = false;
    globalThis.fetch = (async (input: unknown) => {
      urls.push(String(input));
      throw new Error('offline');
    }) as typeof fetch;
    try {
      const A = await import('../src/config/apiConfig');
      check('I4 the release app resolves to no backend', A.API_BASE_URL === '' && A.BACKEND_CONFIGURED === false, `"${A.API_BASE_URL}"`);
      const E = await import('../src/services/entitlementService');
      const policy = await E.fetchPremiumPolicy();
      check('I5 no backend → Premium is not for sale (a lasting state, not "retry"), no request',
        policy.sales === 'not_for_sale' && policy.dailyLimit === null && urls.length === 0, `${policy.sales} ${urls.join(' ')}`);
      const verify = await E.verifyTransactions(['header.payload.signature']);
      check('I6 no backend → a transaction is not verified (never Premium), no request',
        verify.kind === 'unavailable' && urls.length === 0, `${verify.kind} ${urls.join(' ')}`);
      const T = await import('../src/services/translationService');
      const tr = await T.translateWord('apple', 'en', 'tr');
      check('I7 no backend → translation answers nothing, no request (no DeepL)', tr === null && urls.length === 0, urls.join(' '));
      const D = await import('../src/services/detailedAnalysisService');
      const session = { getToken: async () => ({ kind: 'token' as const, token: 'fake-token' }) };
      const analysis = await D.analyzeSentenceDetailed({
        targetWord: 'apple', sentence: 'I eat an apple every morning.', userLevel: 'beginner',
        localAnalysis: { status: 'correct', usedTargetWord: true, targetWordMode: 'exact', score: 90, confidence: 'high', issues: [] } as never,
        attemptId: D.newAttemptId(),
      } as never, session as never);
      const recovered = await D.recoverSentenceAwards(['a1'], session as never);
      check('I8 no backend → no paid AI request even with a token; the answer is an unverified local result',
        urls.length === 0 && recovered === null && !!analysis && (analysis as { verified?: boolean }).verified === false,
        `${urls.join(' ')} verified=${(analysis as { verified?: boolean })?.verified}`);
    } catch (e) {
      check('I4-I8 services load as a release build', false, String(e).slice(0, 160));
    } finally {
      globalThis.fetch = realFetch;
      if (savedUrl === undefined) delete process.env.EXPO_PUBLIC_API_URL; else process.env.EXPO_PUBLIC_API_URL = savedUrl;
      if (savedDev === undefined) delete g.__DEV__; else g.__DEV__ = savedDev;
    }

    const premium = src('src/screens/PremiumScreen.tsx');
    check('I9 the paywall says purchases are unavailable in this test build when there is no backend',
      /BACKEND_CONFIGURED/.test(premium) && /BACKEND_CONFIGURED\s*\?\s*t\('premium\.notForSale'\)\s*:\s*t\('premium\.noBackend'\)/.test(premium)
      && /^Bu test sürümünde/.test(trT['premium.noBackend']) && (enT['premium.noBackend'] ?? '').length > 0);
    check('I10 purchases stay gated on the server policy (no local bypass, no forced Premium)',
      /if \(sales === 'not_for_sale'\) return \{ status: 'not_for_sale' \};/.test(src('src/services/subscriptionService.ts'))
      && /DEBUG_FORCE_PREMIUM\s*=\s*false/.test(src('src/utils/monetization.ts'))
      && !/DEBUG_FORCE_PREMIUM\s*=\s*true/.test(src('src/utils/monetization.ts')));

    const units = readJson('src/config/admobUnits.json');
    const pub = (id: string) => id.split('/')[0];
    const ios = ['banner', 'interstitial', 'rewarded'].map(f => units.ios[f] as string);
    check('I11 iOS production units are real AdMob ids of the same publisher as the Android units',
      ios.every(id => isProdUnit(id))
      && new Set([...ios, ...Object.values(units.android as Record<string, string>).filter(Boolean)].map(pub)).size === 1, ios.join(' '));
    check('I12 test mode still serves only Google demo units, whatever the unit file holds',
      !!P && (['ios', 'android'] as const).every(pl =>
        JSON.stringify(P.resolveAdUnits('test', pl, units)) === JSON.stringify(DOC_TEST_UNITS[pl])));
    check('I13 app.json carries the Apple Team ID for signing', readJson('app.json').expo?.ios?.appleTeamId === 'YYCVR2LB33');
  }

  // ── J  native iOS config is reproducible by prebuild ───────────────────────
  // SDK 58 made the local plugins/withIosNativeFixes.js redundant (measured
  // 2026-12-08): expo-notifications has an official switch for the APNs
  // entitlement, and Expo autolinking raises resource-bundle pod targets to
  // their pod's deployment target (Xcode 27 rejects anything below iOS 15.0).
  {
    const plugins = (readJson('app.json').expo?.plugins ?? []) as unknown[];
    const notif = plugins.find(p => Array.isArray(p) && p[0] === 'expo-notifications') as [string, Record<string, unknown>] | undefined;
    check('J1 expo-notifications is configured for local notifications only (enableRemoteNotifications: false)',
      notif?.[1]?.enableRemoteNotifications === false, JSON.stringify(notif?.[1] ?? null));

    const installer = path.join(ROOT, 'node_modules/expo-modules-autolinking/scripts/ios/cocoapods/installer.rb');
    const rb = fs.existsSync(installer) ? fs.readFileSync(installer, 'utf8') : '';
    check('J2 Expo autolinking raises resource-bundle pod targets (the Xcode 27 floor needs no local Podfile hook)',
      /^\s*reconcile_resource_bundle_deployment_targets\(\)/m.test(rb) && /def reconcile_resource_bundle_deployment_targets/.test(rb),
      rb ? 'reconcile call or definition missing' : `${installer} missing`);

    // SDK 58's expo-splash-screen ignores the top-level `splash` when the plugin
    // is listed without options (SDK 55 read it): the launch screen came out
    // blank white/black.  The options must carry the same image and colour, in
    // the SDK 55 full-screen layout.
    const splashTop = readJson('app.json').expo?.splash ?? {};
    const splashPlugin = plugins.find(p => Array.isArray(p) && p[0] === 'expo-splash-screen') as [string, Record<string, unknown>] | undefined;
    const sp = splashPlugin?.[1] ?? {};
    check('J7 launch screen keeps the branded splash (image, #6C63FF, full-screen layout) on SDK 58',
      !!splashTop.image && sp.image === splashTop.image && sp.backgroundColor === splashTop.backgroundColor
      && sp.resizeMode === splashTop.resizeMode && sp.enableFullScreenImage_legacy === true,
      JSON.stringify(splashPlugin ?? 'expo-splash-screen listed without options'));

    // iOS 27 SDK: the app-level status-bar API is a no-op (RN 0.88's
    // RCTStatusBarManager) and SDK 58 turns on view-controller-based appearance;
    // react-native-screens then asks the top screen, which follows the *system*
    // theme unless the navigator sets a style.  App.js's <StatusBar> alone no
    // longer follows the in-app dark mode.
    const nav = src('src/navigation/AppNavigator.tsx');
    check('J9 the status bar follows the in-app theme on iOS 27 (native-stack statusBarStyle from darkMode)',
      /screenOptions=\{\{[^}]*statusBarStyle:\s*state\.darkMode\s*\?\s*'light'\s*:\s*'dark'/.test(nav));

    // End to end: the config prebuild would apply (mods run, nothing written).
    const env: Record<string, string> = {
      PATH: process.env.PATH ?? '', HOME: process.env.HOME ?? '', EXPO_NO_DOTENV: '1', EXPO_NO_TELEMETRY: '1',
      EXPO_PUBLIC_AD_MODE: 'test', ADMOB_APP_ID_IOS: 'ca-app-pub-6314763035298663~7899037162',
    };
    const out = require('child_process').spawnSync(path.join(ROOT, 'node_modules/.bin/expo'),
      ['config', '--type', 'introspect', '--json'], { cwd: ROOT, env, encoding: 'utf8', maxBuffer: 32 << 20 });
    let intro: any = null;
    try { intro = JSON.parse(out.stdout); } catch { /* reported below */ }
    check('J3 introspect runs', !!intro, (out.stderr || out.error?.message || '').slice(0, 200));
    if (intro) {
      const plist = intro.ios?.infoPlist ?? {};
      check('J4 final entitlements carry no push capability (local notifications only)',
        !!intro.ios?.entitlements && !('aps-environment' in intro.ios.entitlements), JSON.stringify(intro.ios?.entitlements));
      check('J5 device beta: the real iOS App ID and the ATT description reach Info.plist',
        plist.GADApplicationIdentifier === 'ca-app-pub-6314763035298663~7899037162'
        && typeof plist.NSUserTrackingUsageDescription === 'string' && plist.NSUserTrackingUsageDescription.length > 40,
        String(plist.GADApplicationIdentifier));
      // expo-audio's config plugin is deliberately not listed: by default it
      // adds a microphone usage string, background audio and RECORD_AUDIO, and
      // the app only plays sound effects.
      check('J8 no microphone usage string or background modes reach Info.plist',
        !('NSMicrophoneUsageDescription' in plist) && !('UIBackgroundModes' in plist),
        JSON.stringify({ mic: plist.NSMicrophoneUsageDescription, bg: plist.UIBackgroundModes }));
      check('J6 bundle id and team are the beta ones',
        intro.ios?.bundleIdentifier === 'com.anilgoktepe.wordswipe' && intro.ios?.appleTeamId === 'YYCVR2LB33');
      // Both keys must come from the config (app.json), not from a hand-edited
      // ios/Info.plist: prebuild regenerates that file, and CI has no ios/.
      check('J10 Google measurement waits for the consent gate (GADDelayAppMeasurementInit from the ads plugin option)',
        plist.GADDelayAppMeasurementInit === true, String(plist.GADDelayAppMeasurementInit));
      // AsyncStorage excludes its directory from device backups unless this is
      // false (RNCAsyncStorage.mm).  Learning progress must survive a device
      // restore; there is no live cloud sync.
      check('J11 learning data is included in the iOS device backup (RCTAsyncStorageExcludeFromBackup = false)',
        plist.RCTAsyncStorageExcludeFromBackup === false, String(plist.RCTAsyncStorageExcludeFromBackup));
    }
  }

  // ── L  accessibility tree (device QA 2026-12-10, fixed 2026-12-11) ─────────
  // On iOS React Native gives an accessible View without a role no trait, so
  // XCUITest (and Mobile MCP's list) shows it as "Other"; a read-only summary
  // gets the StaticText trait (role text) so the tree says what it is.
  {
    // The accessibilityRole → iOS trait table (fromString(…, AccessibilityTraits &)): to its fallback.
    const rnAll = readText('node_modules/react-native/ReactCommon/react/renderer/components/view/accessibilityPropsConversions.h');
    const traitsAt = rnAll.indexOf('if (string == "button" || string == "togglebutton")');
    const rnRoles = rnAll.slice(traitsAt, rnAll.indexOf('  result = AccessibilityTraits::None;\n}', traitsAt));
    const tabs = src('src/navigation/TabNavigator.tsx');
    check('L1 the tab bar carries the iOS tab bar trait (RN maps only "tabbar" to it, "tablist" to none), each tab its selected state',
      /string == "tabbar"\)\s*\{\s*result = AccessibilityTraits::TabBar/.test(rnRoles) && !/string == "tablist"/.test(rnRoles)
      && /accessibilityRole=\{Platform\.OS === 'ios' \? 'tabbar' : 'tablist'\}/.test(tabs)
      && /accessibilityRole="tab"\s*accessibilityLabel=\{tab\.label\}\s*accessibilityState=\{\{ selected: focused \}\}/.test(tabs));
    const textGroup = (code: string, label: string) =>
      new RegExp(`accessible\\s+accessibilityRole="text"\\s+accessibilityLabel=\\{${label}`).test(code);
    const homeA = src('src/screens/HomeScreen.tsx');
    const resA = src('src/screens/ResultsScreen.tsx');
    const statsA = src('src/screens/StatsScreen.tsx');
    const sbA = src('src/screens/SentenceBuilderScreen.tsx');
    // Home 2.0 (Phase 4): the daily goal is the GoalRing, one progressbar
    // element with a label and a spoken value (utils/goalRing).
    const ringA = src('src/components/GoalRing.tsx');
    // WordSwipe Global (2026-12-15): Home shows no goal ring ("no fake goal
    // ring"); the labels come from the string table.  The ring component keeps
    // its accessible progress bar for when it returns.
    const stringsA = src('src/i18n/strings.ts');
    // Phase 1.1 (2026-12-16): the third tile counts studied words (quiz-graded
    // or shown as a card), so its label key is home.studiedA11y.  (Was:
    // home.metA11y, quiz-graded words only.)
    // Phase 1 final gate (2026-12-16): the XP value is called "XP" on Home,
    // Profile and Results (product owner).  (Was: 'Toplam puan'.)
    check('L2 Home: streak, XP and studied words are one text element each; no goal ring on Home',
      textGroup(homeA, "t\\('home\\.streakA11y'") && textGroup(homeA, "t\\('home\\.xpA11y'")
      && textGroup(homeA, "t\\('home\\.studiedA11y'")
      && trT['home.studiedA11y'] === 'Çalıştığın kelime: {n}'
      && trT['home.streakA11y'] === 'Çalışma serisi: {n} gün'
      && trT['home.xpA11y'] === 'Toplam XP: {n}'
      && !/<GoalRing/.test(homeA)
      && /accessible\s+accessibilityRole="progressbar"\s+accessibilityLabel=\{goalRingLabel\(\)\}\s+accessibilityValue=\{\{ text: model\.accessibilityValue \}\}/.test(ringA));
    check('L3 Results: the ring and the earned XP are read as text with their numbers',
      textGroup(resA, "t\\('results\\.firstTryA11y'") && textGroup(resA, "t\\('results\\.xpA11y'")
      && trT['results.firstTryA11y'].startsWith('İlk denemede doğru: yüzde') && trT['results.xpA11y'].startsWith('Bu testte kazanılan'));
    // Phase 1.1 (2026-12-16): Profile no longer shows the stage breakdown (the
    // product owner removed unverifiable progress claims).  The rule it carried
    // — a row is read once, label with its number — now applies to the two
    // word rows.  (Was: each stage row read once from its progress bar.)
    check('L4 Stats: streak and total XP tiles are text; each word row is read once — label with its number',
      textGroup(statsA, "t\\('home\\.streakA11y'") && textGroup(statsA, "t\\('home\\.xpA11y'")
      && trT['home.streakA11y'].startsWith('Çalışma serisi') && trT['home.xpA11y'].startsWith('Toplam XP')
      && /<View style=\{styles\.statRow\} accessible accessibilityRole="text" accessibilityLabel=\{t\('home\.studiedA11y', \{ n: studiedCount \}\)\}>/.test(statsA)
      && trT['home.studiedA11y'] === 'Çalıştığın kelime: {n}'
      && /<View style=\{styles\.statRow\} accessible accessibilityRole="text" accessibilityLabel=\{t\('stats\.rateA11y', \{ value: quizRateText \}\)\}>/.test(statsA)
      && trT['stats.rateA11y'] === 'İlk denemede doğru oranı: {value}');
    check('L5 Sentence Builder: the verdict card is text, and the verdict with its puan line is announced when it appears or changes',
      textGroup(sbA, 'verdictA11yLabel')
      && /AccessibilityInfo\.announceForAccessibility\(resultAnnouncement\)/.test(sbA)
      && /const resultAnnouncement = result\s*\?\s*\[verdictA11yLabel, xpNotice\?\.text\]/.test(sbA)
      && sbA.indexOf('const xpNotice') < sbA.indexOf('if (learnedIds.length === 0)'));
    // Device QA 2026-12-10: opening the keyboard folds the example button and
    // the input area moves ~40 pt; "Analiz Et" sat 4 pt above "Bu kelimeyi atla",
    // which discards the typed sentence.
    // Device QA 2026-12-11: the guard read the clock when the finger lifted
    // (onPress), so a tap that came down 346 ms after the move but lifted at
    // 462 ms skipped the word.  It is judged where the finger comes down.
    check('L7 Sentence Builder: "Bu kelimeyi atla" sits 16 pt below "Analiz Et" and ignores a tap that began while the keyboard moved the layout',
      /title="Bu kelimeyi atla"[\s\S]{0,250}style=\{\{ marginTop: spacing\.md \}\}/.test(sbA)
      && (sbA.match(/skipTapGuard\.keyboardMoved\(Date\.now\(\)\)/g) ?? []).length === 2
      && /const handleSkipPressIn = useCallback\(\(\) => \{\s*skipTapGuard\.pressIn\(Date\.now\(\)\);/.test(sbA)
      && /const handleSkipTap = useCallback\(\(\) => \{\s*if \(!skipTapGuard\.pressAllowed\(\)\) return;\s*handleSkip\(\);/.test(sbA)
      && /title="Bu kelimeyi atla"\s*onPressIn=\{handleSkipPressIn\}\s*onPress=\{handleSkipTap\}/.test(sbA)
      && !/keyboardMovedAtRef|KEYBOARD_SETTLE_MS/.test(sbA)
      && /onPressIn\?: \(\) => void;/.test(src('src/components/Button.tsx'))
      && /const handlePressIn = \(\) => \{\s*onPressIn\?\.\(\);/.test(src('src/components/Button.tsx')));
    // The same rule replayed on the SBDIAG timestamps (ms) from the device.
    const KG = await import('../src/utils/keyboardTapGuard').catch((e: Error) => {
      check('L8 the keyboard tap guard loads', false, e.message);
      return null;
    });
    if (KG) {
      const replay = (events: Array<['move' | 'in', number]>): boolean => {
        const g = KG.createKeyboardTapGuard();
        for (const [kind, at] of events) {
          if (kind === 'move') g.keyboardMoved(at); else g.pressIn(at);
        }
        return g.pressAllowed();
      };
      check('L8a a skip tap that came down 346 ms after the keyboard moved the layout is ignored (it lifted at 462 ms)',
        replay([['move', 862076], ['in', 862422]]) === false);
      check('L8b a skip tap that came down before the keyboard moved (the tap itself raised it) still skips',
        replay([['move', 719860], ['in', 720755], ['move', 720865]]) === true);
      check('L8c a skip tap on a settled layout skips',
        replay([['move', 833112], ['in', 834035]]) === true);
      check('L8d the window is 400 ms from the move to the finger coming down',
        KG.KEYBOARD_SETTLE_MS === 400
        && replay([['move', 0], ['in', 399]]) === false
        && replay([['move', 0], ['in', 400]]) === true
        && replay([['in', 5]]) === true);
      // RN's Pressability.onClick (an accessibility click, e.g. TalkBack)
      // calls onPress with no onPressIn: a press-in decides one press only.
      const g = KG.createKeyboardTapGuard();
      g.keyboardMoved(0); g.pressIn(100);
      check('L8e a blocked tap does not block a later press that had no press-in (accessibility click)',
        g.pressAllowed() === false && g.pressAllowed() === true);
    }
    check('L6 a Notice (status message, e.g. the puan line) is one text element',
      textGroup(src('src/components/Notice.tsx'), 'title \\?'));
  }

  // ── K  native modules start on this React Native ───────────────────────────
  // RN 0.88's RCTTurboModuleManager installs JSI bindings only through
  // `installJSIBindingsWithRuntime:callInvoker:`; the one-argument form was
  // removed.  react-native-nitro-modules 0.35.x implemented only that one, so
  // NitroModulesProxy was never installed, `import 'react-native-iap'` threw
  // while the bundle was evaluated and the app sat on the splash screen
  // forever (iPhone 15, 2026-12-08).  Any native module like that breaks
  // startup the same way, so every one under node_modules is checked.
  {
    const manager = readText('node_modules/react-native/ReactCommon/react/nativemodule/core/platform/ios/ReactCommon/RCTTurboModuleManager.mm');
    const callsTwoArg = /respondsToSelector:@selector\(installJSIBindingsWithRuntime:callInvoker:\)/.test(manager);
    const callsOneArg = /respondsToSelector:@selector\(installJSIBindingsWithRuntime:\)/.test(manager);
    const oneArgOnly: string[] = [];
    let implementers = 0;
    const walk = (dir: string, depth: number): void => {
      if (depth > 12) return;
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, e.name);
        if (e.isDirectory()) {
          if (e.name === 'android' || e.name === '.bin' || e.name === 'samples') continue;
          walk(p, depth + 1);
        } else if (/\.mm?$/.test(e.name)) {
          const code = fs.readFileSync(p, 'utf8');
          if (!/-\s*\(void\)\s*installJSIBindingsWithRuntime\s*:/.test(code)) continue;
          implementers++;
          const twoArg = /installJSIBindingsWithRuntime\s*:\s*\([^)]*\)\s*\w+\s*callInvoker\s*:/.test(code);
          if (!twoArg) oneArgOnly.push(path.relative(ROOT, p));
        }
      }
    };
    walk(path.join(ROOT, 'node_modules'), 0);
    check('K1 React Native installs JSI bindings only with the callInvoker form (premise of K2)',
      callsTwoArg && !callsOneArg, JSON.stringify({ callsTwoArg, callsOneArg }));
    check('K2 no native module implements only the one-argument installJSIBindingsWithRuntime: (never called on RN 0.88)',
      implementers > 0 && oneArgOnly.length === 0, JSON.stringify({ implementers, oneArgOnly }));
  }

  console.log(`\nads and launch config: ${passed} passed, ${failures.length} failed`);
  for (const f of failures) console.log(`  ✗ ${f}`);
  process.exit(failures.length ? 1 : 0);
}

main().catch(e => { console.error(e); process.exit(1); });
