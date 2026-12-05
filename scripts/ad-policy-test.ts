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
M._resolveFilename = function (request: string, ...rest: unknown[]) {
  return request === 'react-native-google-mobile-ads' ? FAKE_SDK_ID : origResolve.call(this, request, ...rest);
};
require.cache[FAKE_SDK_ID] = { id: FAKE_SDK_ID, filename: FAKE_SDK_ID, loaded: true, exports: fakeSdk } as NodeJS.Module;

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
    !P.shouldStartAds({ mode: 'production', isLoaded: true, isPremium: true, entitlementChecked: true })
    && !P.canRequestAd({ unitId: REAL_UNIT, isPremium: true, adsAllowed: true }));
  check('B2 nothing starts before saved progress (and Premium) is loaded',
    !P.shouldStartAds({ mode: 'test', isLoaded: false, isPremium: false, entitlementChecked: true }));
  check('B3 mode off → consent is not even asked', !P.shouldStartAds({ mode: 'off', isLoaded: true, isPremium: false, entitlementChecked: true }));
  check('B4 free + loaded + ads on → start', P.shouldStartAds({ mode: 'test', isLoaded: true, isPremium: false, entitlementChecked: true }));
  check('B8 nothing starts before the first subscription answer (a reinstalled Premium user is never asked)',
    !P.shouldStartAds({ mode: 'test', isLoaded: true, isPremium: false, entitlementChecked: false }));
  check('B5 no request before consent allows it', !P.canRequestAd({ unitId: REAL_UNIT, isPremium: false, adsAllowed: false }));
  check('B6 no request for a missing unit', !P.canRequestAd({ unitId: null, isPremium: false, adsAllowed: true }));
  check('B7 free + unit + consent → request', P.canRequestAd({ unitId: REAL_UNIT, isPremium: false, adsAllowed: true }));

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
  check('F7 EAS testflight profile: store build with test ads',
    eas.build?.testflight?.env?.EXPO_PUBLIC_AD_MODE === 'test' && eas.build?.testflight?.distribution === 'store');
  check('F8 EAS preview profile: test ads', eas.build?.preview?.env?.EXPO_PUBLIC_AD_MODE === 'test');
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
  check('F16 privacy policy does not promise deletion when the subscription ends (entitlements are not pruned)',
    !/kept while the subscription is in use/.test(readText('privacy.html')));

  // ── G  where ads are actually requested (static wiring) ────────────────────
  const src = (f: string) => readText(f).replace(/\/\/.*$/gm, '');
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
    && /useAdBootstrap\(isLoaded,\s*state\.isPremium,\s*useEntitlementChecked\(\)\)/.test(src('App.js')));
  check('G6 the first subscription answer (or no store) is signalled',
    /\.finally\(markEntitlementChecked\)/.test(src('src/hooks/useSubscription.ts')));
  check('G7 the ad privacy row is never shown to Premium',
    /!state\.isPremium\s*&&\s*adPrivacyOptionsRequired\s*&&/.test(src('src/screens/SettingsScreen.tsx')));

  console.log(`\nads and launch config: ${passed} passed, ${failures.length} failed`);
  for (const f of failures) console.log(`  ✗ ${f}`);
  process.exit(failures.length ? 1 : 0);
}

main().catch(e => { console.error(e); process.exit(1); });
