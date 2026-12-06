/**
 * app.config.js
 *
 * Dynamic Expo config that merges with app.json.
 * Injects secrets from environment variables so production IDs are never
 * committed to source control.
 *
 * ─── How to obtain each value ─────────────────────────────────────────────────
 *
 * EXPO_PROJECT_ID
 *   1. Run `eas init` in the project root — EAS CLI creates the project on
 *      expo.dev and writes the ID here automatically, OR
 *   2. Go to https://expo.dev → your account → Projects → WordSwipe →
 *      copy the UUID shown in the project URL or dashboard.
 *
 * ADMOB_APP_ID_IOS / ADMOB_APP_ID_ANDROID
 *   https://apps.admob.com → Apps → your app → App settings → App ID
 *   Format: ca-app-pub-XXXXXXXXXXXXXXXX~XXXXXXXXXX  (note the tilde ~)
 *
 * ─── Where to set them ────────────────────────────────────────────────────────
 *
 * EAS builds (recommended):
 *   expo.dev → Project → Environment variables → add each key to the
 *   environment the profile uses (eas.json "environment")
 *
 * Check a release config locally (prints the problems, builds nothing):
 *   EAS_BUILD=true EAS_BUILD_PROFILE=production EAS_BUILD_PLATFORM=ios \
 *     EXPO_PUBLIC_AD_MODE=production npx expo config --type public
 *
 * Development (no env vars needed):
 *   Google's test App IDs; the app serves Google's demo ad units.
 *
 * EXPO_PUBLIC_AD_MODE / EXPO_PUBLIC_API_URL
 *   Set per build profile (eas.json env, EAS environment variables).  An EAS
 *   build of the production or testflight profile fails here when one is
 *   missing or wrong — see releaseConfigProblems below.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 */

// ─── EAS / Expo project ───────────────────────────────────────────────────────
// Set EXPO_PROJECT_ID via env var or EAS secret.
// Leaving it undefined is fine for local development; EAS builds require it.
const projectId = process.env.EXPO_PROJECT_ID ?? undefined;

// ─── AdMob App IDs and release checks ─────────────────────────────────────────
// EXPO_PUBLIC_AD_MODE (eas.json build profile env) — test | production | off;
// rules in src/utils/adPolicy.ts.
//   production  the real App IDs only; never falls back to Google's test App ID.
//   test        the real App ID when one is set (EAS env), else Google's test
//               App ID.  Ad units are always Google's demo units in test mode;
//               the real App ID is what lets UMP load OUR consent / IDFA
//               messages (they are created per App ID in AdMob), so a
//               TestFlight build can show the real consent and ATT flow.
//   off         Google's test App ID (the SDK needs one in Info.plist; it is
//               never initialised) and no ATT usage description.
// ATT: the usage description (app.json plugin entry) ships whenever ads can
// run.  UMP shows the AdMob IDFA explainer message and then Apple's ATT alert
// before any ad request; the app itself never reads the ATT status.
const TEST_APP_ID_IOS     = 'ca-app-pub-3940256099942544~1458002511';
const TEST_APP_ID_ANDROID = 'ca-app-pub-3940256099942544~3347511713';
const GOOGLE_TEST_PUBLISHER = 'ca-app-pub-3940256099942544';
const AD_MODES = ['off', 'test', 'production'];
const APP_ID_RE  = /^ca-app-pub-\d{16}~\d{10}$/;
const UNIT_ID_RE = /^ca-app-pub-\d{16}\/\d{10}$/;
const PRODUCTION_AD_UNITS = require('./src/config/admobUnits.json');

/** EAS build profiles that produce App Store Connect builds. */
const RELEASE_PROFILES = ['production', 'testflight'];

const adModeOf = env => (env.EXPO_PUBLIC_AD_MODE ?? '').trim().toLowerCase();
const isRealAppId  = id => APP_ID_RE.test(id ?? '') && !id.startsWith(GOOGLE_TEST_PUBLISHER);
const isRealUnitId = id => UNIT_ID_RE.test(id ?? '') && !id.startsWith(GOOGLE_TEST_PUBLISHER);

function resolveAdMobAppIds(env) {
  const mode = adModeOf(env);
  if (mode === 'test' || mode === '') {
    const ios = (env.ADMOB_APP_ID_IOS ?? '').trim();
    const android = (env.ADMOB_APP_ID_ANDROID ?? '').trim();
    return {
      iosAppId:     isRealAppId(ios) ? ios : TEST_APP_ID_IOS,
      androidAppId: isRealAppId(android) ? android : TEST_APP_ID_ANDROID,
    };
  }
  if (mode !== 'production') {
    return { iosAppId: TEST_APP_ID_IOS, androidAppId: TEST_APP_ID_ANDROID };
  }
  // Missing → empty, never the test App ID; releaseConfigProblems names it.
  return {
    iosAppId:     (env.ADMOB_APP_ID_IOS ?? '').trim(),
    androidAppId: (env.ADMOB_APP_ID_ANDROID ?? '').trim(),
  };
}

/**
 * What would make this build wrong.  On an EAS build worker (EAS_BUILD=true)
 * any problem fails the build; elsewhere it is printed as a warning, because
 * EAS secrets are not loaded when the CLI reads the config locally.
 */
function releaseConfigProblems(env) {
  const problems = [];
  const mode = adModeOf(env);
  const profile = env.EAS_BUILD_PROFILE ?? '';
  const isRelease = env.EAS_BUILD === 'true' && RELEASE_PROFILES.includes(profile);
  const platforms = env.EAS_BUILD_PLATFORM === 'ios' || env.EAS_BUILD_PLATFORM === 'android'
    ? [env.EAS_BUILD_PLATFORM]
    : ['ios', 'android'];

  if (mode !== '' && !AD_MODES.includes(mode)) {
    problems.push(`EXPO_PUBLIC_AD_MODE="${env.EXPO_PUBLIC_AD_MODE}" is not one of ${AD_MODES.join(' | ')}`);
  }
  if (isRelease) {
    if (mode === '') problems.push(`EXPO_PUBLIC_AD_MODE is not set for the "${profile}" build profile (test | production | off)`);
    if (profile === 'production' && mode === 'test') problems.push('the production build profile must not ship test ads (EXPO_PUBLIC_AD_MODE=test)');
    if (profile === 'testflight' && mode === 'production') problems.push('the testflight build profile must use test ads, not production (EXPO_PUBLIC_AD_MODE=production)');
    if (!isPublicHttpsUrl((env.EXPO_PUBLIC_API_URL ?? '').trim())) {
      problems.push('EXPO_PUBLIC_API_URL must be the public https URL of the backend (not localhost or a private network)');
    }
  }
  if (mode === 'production') {
    for (const p of platforms) {
      const key = p === 'ios' ? 'ADMOB_APP_ID_IOS' : 'ADMOB_APP_ID_ANDROID';
      if (!isRealAppId((env[key] ?? '').trim())) problems.push(`${key} is missing or not a real AdMob App ID`);
      const missing = ['banner', 'interstitial', 'rewarded'].filter(f => !isRealUnitId(PRODUCTION_AD_UNITS[p]?.[f]));
      if (missing.length) problems.push(`src/config/admobUnits.json: ${p} ${missing.join(', ')} unit id missing`);
    }
  }
  return problems;
}

/** https, and not a loopback, private-network, CGNAT or local-only host. */
function isPublicHttpsUrl(raw) {
  let url;
  try { url = new URL(raw); } catch { return false; }
  if (url.protocol !== 'https:') return false;
  const host = url.hostname.toLowerCase().replace(/\.$/, '');
  const localName = host === 'localhost' || !host.includes('.')
    || ['.local', '.localhost', '.internal', '.lan', '.home.arpa'].some(s => host.endsWith(s));
  return !(localName
    || /^127\./.test(host) || /^10\./.test(host) || /^192\.168\./.test(host)
    || /^172\.(1[6-9]|2\d|3[01])\./.test(host) || /^169\.254\./.test(host)
    || /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(host)
    || /^0\./.test(host) || host.startsWith('['));
}

// ─────────────────────────────────────────────────────────────────────────────

/** @param {{ config: import('@expo/config-types').ExpoConfig }} ctx */
module.exports = ({ config }) => {
  // Inject the EAS project ID into extra.eas.projectId.
  // This overrides the placeholder in app.json without modifying that file.
  const extra = {
    ...config.extra,
    eas: {
      ...config.extra?.eas,
      ...(projectId ? { projectId } : {}),
    },
  };

  // Replace only the react-native-google-mobile-ads plugin entry with
  // environment-driven App IDs; all other plugins stay as defined in app.json.
  const problems = releaseConfigProblems(process.env);
  if (problems.length && process.env.EAS_BUILD === 'true') {
    throw new Error(`WordSwipe release config:\n  - ${problems.join('\n  - ')}`);
  }
  if (problems.length) {
    console.warn(`WordSwipe release config:\n  - ${problems.join('\n  - ')}`);
  }
  const { iosAppId, androidAppId } = resolveAdMobAppIds(process.env);

  const adsOff = adModeOf(process.env) === 'off';
  const plugins = (config.plugins ?? []).map(plugin => {
    if (Array.isArray(plugin) && plugin[0] === 'react-native-google-mobile-ads') {
      const { userTrackingUsageDescription, ...rest } = plugin[1] ?? {};
      return ['react-native-google-mobile-ads', {
        ...rest,
        androidAppId,
        iosAppId,
        // No ads → no tracking prompt, so no ATT usage description either.
        ...(adsOff ? {} : { userTrackingUsageDescription }),
      }];
    }
    return plugin;
  });

  return { ...config, extra, plugins };
};

module.exports.resolveAdMobAppIds = resolveAdMobAppIds;
module.exports.releaseConfigProblems = releaseConfigProblems;
