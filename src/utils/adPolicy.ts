/**
 * src/utils/adPolicy.ts — when the app may request an ad, and which unit.
 *
 * Pure: no react-native and no ad SDK imports, so scripts/ad-policy-test.ts
 * runs it under Node.  The native wiring lives in config/adConfig.native.ts
 * (mode + unit ids) and services/adConsent.native.ts (the UMP consent gate).
 *
 * ─── Ad mode (EXPO_PUBLIC_AD_MODE, fixed at build time) ──────────────────────
 *
 *   test        Google's demo ad units.  Development, internal builds and
 *               TestFlight.  Never a production unit.
 *   production  The units in config/admobUnits.json.  A missing or invalid
 *               unit turns that format off — it never falls back to a test
 *               unit, and app.config.js fails an EAS release build instead.
 *   off         No ad is ever requested and consent is never asked.
 *
 *   Unset: test in a development build, off in a release build.  A release
 *   build therefore serves ads only when its build profile asks for them.
 *
 * ─── Request rule ────────────────────────────────────────────────────────────
 *
 *   An ad is requested only for a free user, after saved progress (and with
 *   it the Premium flag) has loaded and the first subscription check has
 *   answered (a reinstalled subscriber has no saved Premium flag yet), after
 *   the first session is complete (no consent form or ad before that), once
 *   the consent gate allows ads (UMP canRequestAds), and only for a
 *   configured unit.  A redo is never interrupted by an ad.
 */

export type AdMode = 'off' | 'test' | 'production';
export type AdPlatform = 'ios' | 'android';
export type AdFormat = 'banner' | 'interstitial' | 'rewarded';
export type AdUnits = Record<AdFormat, string | null>;
export type ProductionAdUnits = Record<AdPlatform, Record<AdFormat, string>>;

const FORMATS: readonly AdFormat[] = ['banner', 'interstitial', 'rewarded'];

/** Google's demo publisher id: every test unit and test App ID uses it. */
export const GOOGLE_TEST_PUBLISHER = 'ca-app-pub-3940256099942544';

/**
 * Google's demo ad units (fixed-size banner — the app uses BannerAdSize.BANNER).
 * https://developers.google.com/admob/ios/test-ads ·
 * https://developers.google.com/admob/android/test-ads
 */
export const GOOGLE_TEST_UNITS: Readonly<Record<AdPlatform, Readonly<Record<AdFormat, string>>>> = {
  ios: {
    banner:       `${GOOGLE_TEST_PUBLISHER}/2934735716`,
    interstitial: `${GOOGLE_TEST_PUBLISHER}/4411468910`,
    rewarded:     `${GOOGLE_TEST_PUBLISHER}/1712485313`,
  },
  android: {
    banner:       `${GOOGLE_TEST_PUBLISHER}/6300978111`,
    interstitial: `${GOOGLE_TEST_PUBLISHER}/1033173712`,
    rewarded:     `${GOOGLE_TEST_PUBLISHER}/5224354917`,
  },
};

export function resolveAdMode(raw: string | undefined, isDev: boolean): AdMode {
  const v = (raw ?? '').trim().toLowerCase();
  if (v === 'off' || v === 'test' || v === 'production') return v;
  return v === '' && isDev ? 'test' : 'off';
}

const UNIT_ID = /^ca-app-pub-\d{16}\/\d{10}$/;

/** A real AdMob unit id: the right shape and not one of Google's test units. */
export function isProductionAdUnitId(id: unknown): id is string {
  return typeof id === 'string' && UNIT_ID.test(id) && !id.startsWith(`${GOOGLE_TEST_PUBLISHER}/`);
}

export function resolveAdUnits(mode: AdMode, platform: AdPlatform, production: ProductionAdUnits): AdUnits {
  const units = {} as AdUnits;
  for (const f of FORMATS) {
    const prod = production[platform]?.[f];
    units[f] = mode === 'test' ? GOOGLE_TEST_UNITS[platform][f]
      : mode === 'production' && isProductionAdUnitId(prod) ? prod
      : null;
  }
  return units;
}

/**
 * Whether to run the consent gate (and with it any ad loading) at all.  Not
 * before the first session is complete: the UMP / ATT dialogs never stack on
 * onboarding or the first lesson's Results.
 */
export function shouldStartAds(s: {
  mode: AdMode; isLoaded: boolean; isPremium: boolean; entitlementChecked: boolean; firstSessionComplete: boolean;
}): boolean {
  return s.mode !== 'off' && s.isLoaded && s.entitlementChecked && !s.isPremium && s.firstSessionComplete;
}

/**
 * The ad bootstrap effect (hooks/useAdBootstrap.ts): with start false,
 * rewarded ads stop and the consent gate is not asked.  Otherwise the gate
 * runs once per launch and rewarded ads preload only while it allows ads.
 * Returns the effect's cleanup.
 */
export function startAds(
  start: boolean,
  gate: Pick<ConsentGate, 'ensure' | 'allowed' | 'subscribe'>,
  rewarded: { preload(): void; stop(): void },
): (() => void) | undefined {
  if (!start) {
    rewarded.stop();
    return undefined;
  }
  const sync = () => {
    if (gate.allowed()) rewarded.preload();
    else rewarded.stop();
  };
  const unsubscribe = gate.subscribe(sync);
  void gate.ensure();
  sync();
  return unsubscribe;
}

/**
 * A natural break that may carry an ad (the Results banner, the interstitial
 * when Results is left): a free user, after the first session, never in a
 * wrong-words or lesson redo.  Consent, unit and caps are checked as well.
 */
/**
 * A session with no ad at all (owner decision 2026-12-11): a redo (wrong words
 * or the full lesson) and Zorlu Kelimeler — the Home test or the "Zorlu"
 * practice in Kelime Havuzu — whichever screen starts it.  The entry marks the
 * session with `focus: 'difficult'`; Flashcard and Quiz pass it on to Results.
 * Ads only: XP, SRS and the redo rules do not read it.
 */
export type SessionFocus = 'difficult';
export function adFreeSession(p: { kind?: string; focus?: SessionFocus } | undefined): boolean {
  return p?.kind === 'redo' || p?.focus === 'difficult';
}

export function adBreakAllowed(s: { isPremium: boolean; firstSessionComplete: boolean; redo: boolean }): boolean {
  return !s.isPremium && s.firstSessionComplete && !s.redo;
}

// ─── Frequency: each format its own cap ──────────────────────────────────────
//
// Banner and interstitial are counted apart (owner decision 2026-12-11): a
// Results banner must never use up the day's interstitial.  A rewarded ad is
// asked for by the user and keeps its own limits (one +5 bonus a day, the full
// redo per tap); it counts against neither cap.  Every full-screen ad —
// interstitial or rewarded — starts a gap in which no interstitial follows,
// so two full-screen ads never come back to back.  Both are recorded as the ad
// is shown, not when it closes.  The counts and the time are
// saved (AppContext), so a restart opens no new quota and ends no gap.

export const AD_FREQUENCY = {
  /** Results banners a day, one per eligible Results visit. */
  bannersPerDay: 2,
  /** Interstitials a day, only when an eligible Results is left for Home. */
  interstitialsPerDay: 2,
  /** No interstitial within this time of the last full-screen ad. */
  minFullScreenGapMs: 5 * 60_000,
} as const;

export function bannerAllowed(s: { adBreak: boolean; bannersShownToday: number }): boolean {
  return s.adBreak && s.bannersShownToday < AD_FREQUENCY.bannersPerDay;
}

/**
 * The gap counts both ways around the saved time: a clock set back a little
 * cannot cut it short.  A jump of more than the gap (the clock set by hours)
 * ends it, so nobody is locked out — the daily cap still holds.
 */
export function interstitialAllowed(s: {
  adBreak: boolean; interstitialsShownToday: number; lastFullScreenAdAt: number | null; now: number;
}): boolean {
  if (!s.adBreak || s.interstitialsShownToday >= AD_FREQUENCY.interstitialsPerDay) return false;
  const last = s.lastFullScreenAdAt;
  if (typeof last !== 'number' || !Number.isFinite(last)) return true;
  return Math.abs(s.now - last) >= AD_FREQUENCY.minFullScreenGapMs;
}

/**
 * Leaving Results ends the first session (and with it starts the consent
 * gate, shouldStartAds) — except when it is left into a redo: UMP / ATT must
 * not open on top of the redo's flashcards.  The redo's own Results ends the
 * first session when it is left for Home.
 */
export function resultsExitEndsFirstSession(exit: 'home' | 'redo'): boolean {
  return exit !== 'redo';
}

/**
 * The card summary (FlashcardScreen) ends the first session when it is left —
 * unless it is left into its own optional quiz, whose Results end it then, or
 * into another deck ("more cards"), whose own summary ends it then.  Ending it
 * on "more cards" would let the ad bootstrap (consent form) start while the
 * user is on the first card of the next deck.
 */
export function cardsSummaryExitEndsFirstSession(exit: 'home' | 'more' | 'quiz'): boolean {
  return exit === 'home';
}

/** Word Match ends the first session when it is left after a finished round. */
export function matchExitEndsFirstSession(roundsDone: number): boolean {
  return roundsDone > 0;
}

/** How long Results waits for an interstitial's CLOSED / ERROR before going on. */
export const INTERSTITIAL_TIMEOUT_MS = 60_000;

/**
 * One interstitial show at a time (hooks/useInterstitialAd.native.ts).
 * `show(done)` starts the ad and calls `done` on CLOSED or ERROR.  A call while
 * one is in flight gets the same promise and shows nothing; with no `done`
 * within INTERSTITIAL_TIMEOUT_MS the promise resolves anyway, so a lost event
 * cannot keep the user on Results.
 */
export function createAdShowGate(
  timers: { setTimeout(fn: () => void, ms: number): unknown; clearTimeout(t: unknown): void } =
    { setTimeout: (fn, ms) => setTimeout(fn, ms), clearTimeout: t => clearTimeout(t as ReturnType<typeof setTimeout>) },
): (show: (done: () => void) => void) => Promise<void> {
  let pending: Promise<void> | null = null;
  return show => {
    if (pending) return pending;
    const p = new Promise<void>(resolve => {
      let settled = false;
      let timer: unknown = null;
      const finish = () => {
        if (settled) return;
        settled = true;
        if (timer !== null) timers.clearTimeout(timer);
        resolve();
      };
      timer = timers.setTimeout(finish, INTERSTITIAL_TIMEOUT_MS);
      try { show(finish); } catch { finish(); }
    });
    pending = p;
    void p.then(() => { if (pending === p) pending = null; });
    return p;
  };
}

/**
 * What Settings' privacy row opens: Google's UMP form where it requires an
 * entry point (EEA/UK), otherwise the app's page in iOS Settings (the
 * Tracking toggle).  null: no row — the build serves no ads, or Premium.
 */
export function privacyEntry(s: { mode: AdMode; isPremium: boolean; privacyOptionsRequired: boolean }): 'ump-form' | 'app-settings' | null {
  if (s.mode === 'off' || s.isPremium) return null;
  return s.privacyOptionsRequired ? 'ump-form' : 'app-settings';
}

export function canRequestAd(s: { unitId: string | null; isPremium: boolean; adsAllowed: boolean }): boolean {
  return !!s.unitId && !s.isPremium && s.adsAllowed;
}

// ─── Rewarded ads: temporary vs. permanent ───────────────────────────────────

/** pending = the gate has not decided yet in this launch. */
export type ConsentStatus = 'pending' | 'allowed' | 'denied';

/**
 *   ready        an ad is loaded and can be shown now
 *   loading      temporary: consent not decided yet, the ad is loading, or a
 *                failed load is being retried
 *   unavailable  no ad will come in this launch: ads off in this build, no
 *                rewarded unit, or the consent gate decided against ads
 */
export type RewardedAvailability = 'ready' | 'loading' | 'unavailable';

export function rewardedAvailability(s: { unitId: string | null; consent: ConsentStatus; ready: boolean }): RewardedAvailability {
  if (!s.unitId || s.consent === 'denied') return 'unavailable';
  if (s.consent === 'pending') return 'loading';
  return s.ready ? 'ready' : 'loading';
}

/**
 * What a tap on an ad-funded entry (+5 bonus, full lesson redo) does.  With no
 * ad coming it is not offered — never granted for free.  The wrong-words redo
 * is not ad-funded and does not come here.
 */
export type RewardedChoice = 'grant' | 'show_ad' | 'wait' | 'unavailable';

export function rewardedChoice(s: { isPremium: boolean; availability: RewardedAvailability }): RewardedChoice {
  if (s.isPremium) return 'grant';
  if (s.availability === 'ready') return 'show_ad';
  if (s.availability === 'loading') return 'wait';
  return 'unavailable';
}

/**
 * Results' full lesson redo: not offered in the first session; Premium (no
 * ad) always; a free user not inside a redo (a redo is ad-free) and only
 * when an ad can come.
 */
export function fullRedoOffer(s: {
  isPremium: boolean; firstSessionComplete: boolean; redo: boolean; availability: RewardedAvailability;
}): boolean {
  if (!s.firstSessionComplete) return false;
  if (s.isPremium) return true;
  return !s.redo && s.availability !== 'unavailable';
}

/** A rewarded entry says it shows an ad (AdMob policy); Premium is granted without one. */
export function rewardedLabel(title: string, isPremium: boolean): string {
  return isPremium ? title : `${title} · Reklam izle`;
}

// ─── Consent gate (Google UMP) ───────────────────────────────────────────────

export interface ConsentInfo {
  canRequestAds: boolean;
  privacyOptionsRequirementStatus: string;
}

/** The slice of react-native-google-mobile-ads the gate needs. */
export interface ConsentDeps {
  /** requestInfoUpdate + loadAndShowConsentFormIfRequired. */
  gatherConsent(): Promise<unknown>;
  getConsentInfo(): Promise<ConsentInfo>;
  /** mobileAds().initialize() — only after consent allows ads. */
  initialize(): Promise<unknown>;
  showPrivacyOptionsForm(): Promise<unknown>;
}

export interface ConsentGate {
  /** Gathers consent once per launch; true when ads may be requested. */
  ensure(): Promise<boolean>;
  allowed(): boolean;
  /** pending until the first decision of this launch, then allowed / denied. */
  status(): ConsentStatus;
  /** True when UMP requires a privacy options entry point (e.g. EEA/UK). */
  privacyOptionsRequired(): boolean;
  /** Opens the UMP privacy options form and applies the new choice. */
  showPrivacyOptions(): Promise<void>;
  /** Called on the first decision and when allowed() or privacyOptionsRequired() changes. */
  subscribe(listener: (allowed: boolean) => void): () => void;
}

/**
 * Google asks for a consent info update at every launch and for
 * canRequestAds before any ad request.  Every failure answers "no ads": a
 * consent that cannot be read is not a consent.  A failed form still honours
 * a choice saved in an earlier launch (getConsentInfo is read regardless).
 * When two decisions overlap (launch and privacy options), the SDK is
 * initialised once and the one that read the consent last wins.
 */
export function createConsentGate(deps: ConsentDeps | null): ConsentGate {
  let allowed = false;
  let settled = false;
  let optionsRequired = false;
  let initializing: Promise<void> | null = null;
  let latest = 0;
  let flight: Promise<boolean> | null = null;
  const listeners = new Set<(allowed: boolean) => void>();

  /** Reads the consent, initialises the SDK if ads are allowed, applies it. */
  async function decide(): Promise<boolean> {
    const mine = ++latest;
    let ok = false;
    let options = optionsRequired;
    try {
      const info = await deps!.getConsentInfo();
      options = info.privacyOptionsRequirementStatus === 'REQUIRED';
      if (info.canRequestAds) {
        initializing ??= (async () => { await deps!.initialize(); })()
          .catch(e => { initializing = null; throw e; });
        await initializing;
        ok = true;
      }
    } catch { ok = false; }
    if (mine === latest) settle(ok, options);
    return allowed;
  }

  // Listeners hear the first decision and any later change of either answer.
  function settle(ok: boolean, options: boolean): void {
    if (settled && ok === allowed && options === optionsRequired) return;
    settled = true;
    allowed = ok;
    optionsRequired = options;
    for (const l of listeners) l(ok);
  }

  async function run(): Promise<boolean> {
    if (!deps) { settle(false, false); return false; }
    try { await deps.gatherConsent(); } catch { /* fall through to the saved choice */ }
    return decide();
  }

  return {
    ensure() {
      flight ??= run();
      return flight;
    },
    allowed: () => allowed,
    status: () => (!settled ? 'pending' : allowed ? 'allowed' : 'denied'),
    privacyOptionsRequired: () => optionsRequired,
    async showPrivacyOptions() {
      if (!deps) return;
      try { await deps.showPrivacyOptionsForm(); } catch { /* the stored choice still decides */ }
      await decide();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
  };
}
