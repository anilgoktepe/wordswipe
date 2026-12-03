/**
 * backend/env.ts
 *
 * Environment validation and typed config.
 *
 * Call `validateEnv()` once at server startup — before any route is registered.
 * It will throw if required variables are absent, printing a clear operational
 * error message that does NOT expose secret values.
 *
 * All other backend modules should import `config` from here instead of reading
 * process.env directly.  This makes it easy to audit what environment state the
 * backend actually depends on.
 */

import fs   from 'fs';
import os   from 'os';
import path from 'path';
import type { AiBudgetLimits } from './aiBudget';
import type { AppStoreEnvironment } from './entitlement/entitlementPolicy';
import { PREMIUM_DAILY_AI_ANALYSES_DEFAULT } from '../src/config/premiumPolicy';
import { resolveLanguageToolUrl } from './ai/languageToolService';

// ─── Validated config shape ────────────────────────────────────────────────────

export interface AppConfig {
  /** Server port (default 8787). */
  port: number;
  /** Current NODE_ENV ('development' | 'production' | 'test'). */
  nodeEnv: string;
  /** Whether running in production mode. */
  isProduction: boolean;
  /** OpenAI model (OPENAI_MODEL, default DEFAULT_OPENAI_MODEL). */
  openaiModel: string;
  /** Reverse-proxy hops in front of the server (Express `trust proxy`). */
  trustProxyHops: number;
  /** Exact browser origins allowed by CORS.  Native apps send no Origin. */
  corsOrigins: string[];
  /** Server-side AI budget — see backend/aiBudget.ts. */
  aiBudget: AiBudgetLimits;
  /** Commit the running build was deployed from (hex), or null. */
  commitSha: string | null;
  /** Premium verification, quota and budget — see PaidAiConfig. */
  paidAi: PaidAiConfig;
  /**
   * The raw API key is intentionally NOT included here.
   * It is read directly by analyzeSentenceWithModel to keep it out of
   * any accidental serialisation / logging of this config object.
   */
}

/**
 * Paid features (GPT analysis, DeepL) are Premium-only and decided on the
 * server.  Secrets (App Store Server API key, token secret) are NOT in this
 * object: backend/paidAi/runtime.ts reads them from process.env once.
 */
export interface PaidAiConfig {
  /**
   * Production rules: NODE_ENV=production, or running on Railway (any
   * RAILWAY_ENVIRONMENT_NAME / RAILWAY_PROJECT_ID) whatever NODE_ENV says.
   */
  strict: boolean;
  /** NODE_ENV=test and not deployed: the test-only knobs below are honoured. */
  testMode: boolean;
  /** Empty → paid features may run.  Otherwise they answer 503.  Never secret. */
  disabledReasons: string[];
  bundleId: string;
  /** App Store app id (Apple ID of the app); required in strict mode. */
  appAppleId: number | null;
  /** App Store environments whose purchases grant Premium here. */
  allowedEnvironments: AppStoreEnvironment[];
  /** Test mode only: an extra trusted root for signed App Store data. */
  testRootCaFile: string | null;
  /** Test mode only: a loopback stand-in for the App Store Server API. */
  appleApiBaseUrl: string | null;
  /** Test mode only: loopback stand-ins for the translation providers. */
  deeplApiUrl: string | null;
  myMemoryApiUrl: string | null;
  /** APPLE_IAP_KEY_ID, APPLE_IAP_ISSUER_ID and APPLE_IAP_PRIVATE_KEY are all set. */
  appleApiConfigured: boolean;
  /** ENTITLEMENT_TOKEN_SECRET is set (≥ 32 characters). */
  tokenSecretConfigured: boolean;
  /** SQLite file for quota, budget, subscriptions (must be persistent storage). */
  dbPath: string | null;
  premiumDailyAnalyses: number;
  premiumDailyTranslations: number;
  dailyBudgetMicroUsd: number;
  monthlyBudgetMicroUsd: number;
  /**
   * Sandbox purchases (TestFlight, App Review — free for the buyer) when
   * allowedEnvironments includes Sandbox: their own per-subscription quota and
   * their own USD budget, so test traffic never spends the Production budget.
   */
  sandboxDailyAnalyses: number;
  sandboxDailyBudgetMicroUsd: number;
  sandboxMonthlyBudgetMicroUsd: number;
}

// ─── Defaults ──────────────────────────────────────────────────────────────────

// gpt-4o-mini, the previous default, shuts down on 2027-01-14 (OpenAI
// deprecations page); gpt-6-luna is its announced replacement.  Chosen after a
// side-by-side run on unseen sentences (scripts/ai-eval-live.ts, Sprint 5.1).
export const DEFAULT_OPENAI_MODEL = 'gpt-6-luna';

// AI budget.  One detailed analysis is one model request (at most one SDK
// retry, see analyzeSentenceWithModel.ts — failed attempts are not normally
// billed): a ~28 K-character
// system prompt, a user message capped by request validation at ~8 K characters,
// and a 2,000-token completion cap (reasoning included) — about 9 K input + 2 K
// output tokens in the worst case.
// The daily global cap is therefore also a daily spend cap.  Size it from your
// budget, not from traffic:  max daily spend ≈ AI_DAILY_GLOBAL_LIMIT × worst-case
// cost per call (check current pricing for the configured model).

const DEFAULT_AI_BUDGET: AiBudgetLimits = {
  dailyGlobal:            1000,  // all clients together, per UTC day
  dailyPerClient:         100,   // per IP (IPv6: per /56), per UTC day
  maxConcurrent:          10,    // model calls in flight, server-wide
  maxConcurrentPerClient: 3,     // model calls in flight, per IP
};

// Railway's edge proxy is the one hop in front of the container.
const DEFAULT_TRUST_PROXY_HOPS = 1;

// Expo web dev servers.  Production has no browser client: the iOS/Android
// app's native fetch sends no Origin, so CORS does not apply to it.
const DEV_CORS_ORIGINS = ['http://localhost:8081', 'http://localhost:19006'];

const ORIGIN_RE     = /^https?:\/\/[a-z0-9.-]+(:\d{1,5})?$/i;

const DEFAULT_APPLE_BUNDLE_ID = 'com.anilgoktepe.wordswipe';
const DEFAULT_PREMIUM_DAILY_TRANSLATIONS = 200;
// Global spend caps for every paid provider together (OpenAI + DeepL), booked
// at worst case before each call and corrected to the reported cost after it
// (backend/paidAi/pricing.ts).  Launch values — size them from your budget.
const DEFAULT_AI_DAILY_BUDGET_USD   = 2;
const DEFAULT_AI_MONTHLY_BUDGET_USD = 30;
// Sandbox (TestFlight / App Review) — its own, deliberately small USD budget:
// anyone with a TestFlight build buys Premium there for free.  The per-
// subscription daily analysis limit defaults to the Production one, because
// the paywall quotes that number (GET /api/entitlement/policy) and App Review
// must get what the screen promised.
const DEFAULT_SANDBOX_DAILY_BUDGET_USD   = 0.25;
const DEFAULT_SANDBOX_MONTHLY_BUDGET_USD = 3;
const MIN_TOKEN_SECRET_LENGTH = 32;
const LOOPBACK_URL_RE = /^http:\/\/(127\.0\.0\.1|localhost)(:\d{1,5})?$/;
/** A loopback URL with a path (the translation providers' full endpoint). */
const LOOPBACK_ENDPOINT_RE = /^http:\/\/(127\.0\.0\.1|localhost)(:\d{1,5})?(\/[A-Za-z0-9._~\/-]*)?$/;
const APP_STORE_ENVIRONMENTS: readonly AppStoreEnvironment[] = ['Production', 'Sandbox'];
const COMMIT_SHA_RE = /^[0-9a-f]{7,40}$/i;

/**
 * Parses an integer env var ≥ min.  Unset → `fallback`; set but invalid →
 * `onInvalid` + warning (the value itself is not echoed: a secret pasted into
 * the wrong variable must not reach the logs).
 */
function _intEnv(name: string, fallback: number, min: number, warnings: string[], onInvalid = fallback): number {
  const raw = (process.env[name] ?? '').trim();
  if (!raw) return fallback;
  if (!/^\d+$/.test(raw) || Number(raw) < min) {
    warnings.push(`${name} is not an integer ≥ ${min} — using ${onInvalid}.`);
    return onInvalid;
  }
  return Number(raw);
}

/** A USD amount → micro-USD.  Unset → fallback; invalid → 0 (fails closed). */
function _usdEnv(name: string, fallbackUsd: number, warnings: string[]): number {
  const raw = (process.env[name] ?? '').trim();
  if (!raw) return Math.round(fallbackUsd * 1e6);
  if (!/^\d+(\.\d{1,6})?$/.test(raw)) {
    warnings.push(`${name} is not a USD amount like "2" or "0.50" — using 0 (paid calls refused).`);
    return 0;
  }
  return Math.round(Number(raw) * 1e6);
}

/**
 * Premium verification, quota and budget settings from process.env.  See
 * PaidAiConfig.  Exported for scripts/entitlement-security-test.ts.
 */
export function readPaidAiConfig(nodeEnv: string, isProduction: boolean, warnings: string[]): PaidAiConfig {
  const env = (n: string) => (process.env[n] ?? '').trim();
  const deployed = !!(env('RAILWAY_ENVIRONMENT_NAME') || env('RAILWAY_PROJECT_ID'));
  const strict   = isProduction || deployed;
  const testMode = nodeEnv === 'test' && !deployed;
  const off: string[] = [];

  // ── Test-only knobs ─────────────────────────────────────────────────────────
  // Honoured only in test mode.  Anywhere else they are ignored — loudly — so
  // a copied .env cannot make production trust a test certificate or talk to a
  // fake App Store.
  let testRootCaFile: string | null = null;
  let appleApiBaseUrl: string | null = null;
  for (const name of ['APPLE_TEST_ROOT_CA_FILE', 'APPLE_API_BASE_URL', 'DEEPL_API_URL', 'MYMEMORY_API_URL']) {
    if (env(name) && !testMode) warnings.push(`${name} is ignored outside test mode (NODE_ENV=test, not deployed).`);
  }
  if (testMode && env('APPLE_TEST_ROOT_CA_FILE')) {
    testRootCaFile = env('APPLE_TEST_ROOT_CA_FILE');
    if (!fs.existsSync(testRootCaFile)) off.push('APPLE_TEST_ROOT_CA_FILE does not exist.');
  }
  if (testMode && env('APPLE_API_BASE_URL')) {
    if (LOOPBACK_URL_RE.test(env('APPLE_API_BASE_URL'))) appleApiBaseUrl = env('APPLE_API_BASE_URL');
    else warnings.push('APPLE_API_BASE_URL must be a loopback http URL — ignored.');
  }
  // A copied .env must not send the DeepL key to another host in production.
  const loopbackEndpoint = (name: string): string | null => {
    if (!testMode || !env(name)) return null;
    if (LOOPBACK_ENDPOINT_RE.test(env(name))) return env(name);
    warnings.push(`${name} must be a loopback http URL — ignored.`);
    return null;
  };
  const deeplApiUrl    = loopbackEndpoint('DEEPL_API_URL');
  const myMemoryApiUrl = loopbackEndpoint('MYMEMORY_API_URL');

  // ── App identity ────────────────────────────────────────────────────────────
  const bundleId = env('APPLE_BUNDLE_ID') || DEFAULT_APPLE_BUNDLE_ID;
  const rawAppId = env('APPLE_APP_APPLE_ID');
  const appAppleId = /^\d{1,15}$/.test(rawAppId) ? Number(rawAppId) : null;
  if (rawAppId && appAppleId === null) warnings.push('APPLE_APP_APPLE_ID is not a numeric App Store app id — ignored.');
  if (strict && appAppleId === null) off.push('APPLE_APP_APPLE_ID is not set.');

  // ── Which App Store environments grant Premium ──────────────────────────────
  let allowedEnvironments: AppStoreEnvironment[] = strict ? ['Production'] : ['Production', 'Sandbox'];
  if (env('APPLE_ALLOWED_ENVIRONMENTS')) {
    const parsed: AppStoreEnvironment[] = [];
    for (const raw of env('APPLE_ALLOWED_ENVIRONMENTS').split(',').map(x => x.trim()).filter(Boolean)) {
      const match = APP_STORE_ENVIRONMENTS.find(e => e.toLowerCase() === raw.toLowerCase());
      if (match) { if (!parsed.includes(match)) parsed.push(match); }
      else warnings.push(`APPLE_ALLOWED_ENVIRONMENTS entry "${raw.slice(0, 20)}" is not Production or Sandbox — ignored.`);
    }
    allowedEnvironments = parsed;
    if (parsed.length === 0) off.push('APPLE_ALLOWED_ENVIRONMENTS names no valid environment.');
  }
  if (strict && allowedEnvironments.includes('Sandbox')) {
    warnings.push('APPLE_ALLOWED_ENVIRONMENTS includes Sandbox — sandbox (free test) purchases grant Premium on this server, within the separate SANDBOX_* quota and budget.');
  }

  // ── App Store Server API credentials (values never read here) ──────────────
  const apiParts = ['APPLE_IAP_KEY_ID', 'APPLE_IAP_ISSUER_ID', 'APPLE_IAP_PRIVATE_KEY'].filter(n => env(n));
  const appleApiConfigured = apiParts.length === 3;
  if (apiParts.length > 0 && !appleApiConfigured) {
    warnings.push('APPLE_IAP_KEY_ID, APPLE_IAP_ISSUER_ID and APPLE_IAP_PRIVATE_KEY must be set together — App Store Server API disabled.');
  }
  if (!appleApiConfigured) {
    if (strict) off.push('App Store Server API credentials (APPLE_IAP_KEY_ID, APPLE_IAP_ISSUER_ID, APPLE_IAP_PRIVATE_KEY) are not set.');
    else warnings.push('App Store Server API not configured — development only: Premium is decided from the signed transaction alone (no refund / renewal status).');
  }

  // ── Session token secret ────────────────────────────────────────────────────
  const secretLen = env('ENTITLEMENT_TOKEN_SECRET').length;
  const tokenSecretConfigured = secretLen >= MIN_TOKEN_SECRET_LENGTH;
  if (!tokenSecretConfigured) {
    const what = secretLen ? `ENTITLEMENT_TOKEN_SECRET is shorter than ${MIN_TOKEN_SECRET_LENGTH} characters` : 'ENTITLEMENT_TOKEN_SECRET is not set';
    if (strict) off.push(`${what}.`);
    else warnings.push(`${what} — using a random per-process secret (sessions end on restart).`);
  }

  // ── Persistent store ────────────────────────────────────────────────────────
  // Quota and spend must survive restarts and redeploys: on Railway only a
  // volume does (the container filesystem is replaced on every deploy).
  const volume = env('RAILWAY_VOLUME_MOUNT_PATH');
  let dbPath: string | null = env('PAID_AI_DB_PATH') || null;
  if (deployed) {
    if (!volume) {
      off.push('No Railway volume is attached (RAILWAY_VOLUME_MOUNT_PATH) — quota and spend would reset on every deploy.');
      dbPath = null;
    } else if (!dbPath) {
      dbPath = path.join(volume, 'paid-ai.db');
    } else if (!path.resolve(dbPath).startsWith(path.resolve(volume) + path.sep)) {
      off.push('PAID_AI_DB_PATH is not on the Railway volume (RAILWAY_VOLUME_MOUNT_PATH).');
      dbPath = null;
    }
  } else if (!dbPath) {
    if (strict) off.push('PAID_AI_DB_PATH is not set.');
    else {
      dbPath = path.join(os.tmpdir(), 'wordswipe-paid-ai-dev.db');
      warnings.push('PAID_AI_DB_PATH is not set — development database in the temp directory.');
    }
  }

  // ── Quota and budget ────────────────────────────────────────────────────────
  // 0 is allowed and refuses every call; an invalid value fails closed (0).
  const premiumDailyAnalyses     = _intEnv('PREMIUM_DAILY_AI_ANALYSES',  PREMIUM_DAILY_AI_ANALYSES_DEFAULT,  0, warnings, 0);
  const premiumDailyTranslations = _intEnv('PREMIUM_DAILY_TRANSLATIONS', DEFAULT_PREMIUM_DAILY_TRANSLATIONS, 0, warnings, 0);
  const dailyBudgetMicroUsd   = _usdEnv('AI_DAILY_BUDGET_USD',   DEFAULT_AI_DAILY_BUDGET_USD,   warnings);
  const monthlyBudgetMicroUsd = _usdEnv('AI_MONTHLY_BUDGET_USD', DEFAULT_AI_MONTHLY_BUDGET_USD, warnings);
  if (dailyBudgetMicroUsd === 0 || monthlyBudgetMicroUsd === 0) {
    warnings.push('A paid-AI USD budget is 0 — every paid call will be refused (kill switch).');
  }
  const sandboxDailyAnalyses         = _intEnv('SANDBOX_DAILY_AI_ANALYSES', premiumDailyAnalyses, 0, warnings, 0);
  const sandboxDailyBudgetMicroUsd   = _usdEnv('SANDBOX_AI_DAILY_BUDGET_USD',   DEFAULT_SANDBOX_DAILY_BUDGET_USD,   warnings);
  const sandboxMonthlyBudgetMicroUsd = _usdEnv('SANDBOX_AI_MONTHLY_BUDGET_USD', DEFAULT_SANDBOX_MONTHLY_BUDGET_USD, warnings);

  return {
    strict, testMode, disabledReasons: off, bundleId, appAppleId, allowedEnvironments,
    testRootCaFile, appleApiBaseUrl, deeplApiUrl, myMemoryApiUrl, appleApiConfigured, tokenSecretConfigured, dbPath,
    premiumDailyAnalyses, premiumDailyTranslations, dailyBudgetMicroUsd, monthlyBudgetMicroUsd,
    sandboxDailyAnalyses, sandboxDailyBudgetMicroUsd, sandboxMonthlyBudgetMicroUsd,
  };
}

// ─── Validation ────────────────────────────────────────────────────────────────

/**
 * Validates required environment variables and returns a typed config object.
 *
 * Behaviour:
 *   - `OPENAI_API_KEY` absent → throws in production; warns in development.
 *   - `PORT` absent or non-numeric → defaults to 8787.
 *   - `NODE_ENV` absent → defaults to 'development' with a warning.
 *
 * @throws {Error} if a required variable is missing in production.
 */
export function validateEnv(): AppConfig {
  const issues: string[] = [];
  const warnings: string[] = [];

  // ── NODE_ENV ────────────────────────────────────────────────────────────────
  const nodeEnv     = (process.env.NODE_ENV ?? '').trim();
  const isProduction = nodeEnv === 'production';

  if (!nodeEnv) {
    process.env.NODE_ENV = 'development';
    warnings.push('NODE_ENV is not set — defaulting to "development".');
  }

  // ── OPENAI_API_KEY ──────────────────────────────────────────────────────────
  const apiKey = (process.env.OPENAI_API_KEY ?? '').trim();

  if (!apiKey) {
    const msg = 'OPENAI_API_KEY is not set. The /api/sentence-analysis/detailed endpoint will not function.';
    if (isProduction) {
      // Hard failure in production — do not start the server without the key.
      issues.push(msg);
    } else {
      warnings.push(msg + ' Running in mock/fallback mode.');
    }
  } else {
    // Confirm presence only — no character of the key, not even a masked tail.
    warnings.push('OPENAI_API_KEY detected.');
  }

  // ── LT_API_URL ──────────────────────────────────────────────────────────────
  // LanguageTool is off by default (local rules + the model).  Unset is the
  // normal state and says nothing; a value that is ignored is called out.
  const rawLt = (process.env.LT_API_URL ?? '').trim();
  if (rawLt) {
    warnings.push(resolveLanguageToolUrl(rawLt)
      ? 'LT_API_URL set — LanguageTool runs on the configured (licensed / self-hosted) endpoint.'
      : 'LT_API_URL is the public LanguageTool API or not an http(s) URL — ignored, LanguageTool stays off.');
  }

  // ── DEEPL_API_KEY ───────────────────────────────────────────────────────────
  // DeepL is a paid provider used for Premium only; Free translations and a
  // missing key use MyMemory (backend/translateRoute.ts).  Never hard-fail.
  const deeplKey = (process.env.DEEPL_API_KEY ?? '').trim();
  if (!deeplKey) {
    warnings.push('DEEPL_API_KEY is not set — every translation uses the free provider (MyMemory).');
  } else {
    warnings.push('DEEPL_API_KEY detected.');
  }

  // ── PORT ────────────────────────────────────────────────────────────────────
  const rawPort = process.env.PORT ?? '';
  const port    = rawPort ? parseInt(rawPort, 10) : 8787;

  if (rawPort && (isNaN(port) || port < 1 || port > 65535)) {
    warnings.push(`PORT="${rawPort}" is not a valid port number — defaulting to 8787.`);
    process.env.PORT = '8787';
  }

  // ── OPENAI_MODEL ────────────────────────────────────────────────────────────
  const openaiModel = (process.env.OPENAI_MODEL ?? DEFAULT_OPENAI_MODEL).trim();

  // ── Reverse proxy ───────────────────────────────────────────────────────────
  const trustProxyHops = _intEnv('TRUST_PROXY_HOPS', DEFAULT_TRUST_PROXY_HOPS, 0, warnings);
  if (trustProxyHops === 0 && isProduction) {
    warnings.push('TRUST_PROXY_HOPS=0 — behind a proxy every client shares the proxy address (one rate-limit / budget bucket for all users).');
  }

  // ── CORS ────────────────────────────────────────────────────────────────────
  // Exact origins only.  CORS only tells browsers which sites may read
  // responses; it is not access control — curl and scripts ignore it.
  const rawOrigins = process.env.CORS_ALLOWED_ORIGINS;
  let corsOrigins: string[];
  if (rawOrigins === undefined) {
    corsOrigins = isProduction ? [] : DEV_CORS_ORIGINS;
  } else {
    corsOrigins = [];
    for (const o of rawOrigins.split(',').map(x => x.trim()).filter(Boolean)) {
      if (ORIGIN_RE.test(o)) corsOrigins.push(o.toLowerCase());
      else warnings.push(`CORS_ALLOWED_ORIGINS entry "${o.slice(0, 40)}" is not an exact origin (scheme://host[:port]) — ignored.`);
    }
  }

  // ── AI budget ───────────────────────────────────────────────────────────────
  const aiBudget: AiBudgetLimits = {
    // 0 is allowed: it stops every model call (kill switch).  An invalid value
    // fails CLOSED (0): an operator typing "off" must not get the default.
    dailyGlobal:            _intEnv('AI_DAILY_GLOBAL_LIMIT',        DEFAULT_AI_BUDGET.dailyGlobal,            0, warnings, 0),
    dailyPerClient:         _intEnv('AI_DAILY_CLIENT_LIMIT',        DEFAULT_AI_BUDGET.dailyPerClient,         1, warnings),
    maxConcurrent:          _intEnv('AI_MAX_CONCURRENT',            DEFAULT_AI_BUDGET.maxConcurrent,          1, warnings),
    maxConcurrentPerClient: _intEnv('AI_MAX_CONCURRENT_PER_CLIENT', DEFAULT_AI_BUDGET.maxConcurrentPerClient, 1, warnings),
  };
  if (aiBudget.dailyGlobal === 0) {
    warnings.push('AI_DAILY_GLOBAL_LIMIT=0 — every AI analysis request will be refused (kill switch).');
  }

  // ── Deployed commit ─────────────────────────────────────────────────────────
  // Railway sets RAILWAY_GIT_COMMIT_SHA for GitHub-triggered deploys.  Only a
  // hex SHA is ever echoed by /health; any other value is dropped.
  const rawSha    = (process.env.RAILWAY_GIT_COMMIT_SHA ?? '').trim();
  const commitSha = COMMIT_SHA_RE.test(rawSha) ? rawSha.toLowerCase() : null;
  if (rawSha && !commitSha) warnings.push('RAILWAY_GIT_COMMIT_SHA is not a hex commit id — /health will report null.');

  // ── Premium / paid AI ───────────────────────────────────────────────────────
  // Missing Apple credentials do not stop the server: Free features keep
  // working and every paid endpoint fails closed (503) — see disabledReasons.
  const paidAi = readPaidAiConfig(process.env.NODE_ENV ?? 'development', isProduction, warnings);

  // ── Output warnings ─────────────────────────────────────────────────────────
  for (const w of warnings) {
    // Use process.stderr directly — avoids importing the logger (circular dep).
    process.stderr.write(`[env] WARN  ${w}\n`);
  }

  // ── Hard-fail on issues ─────────────────────────────────────────────────────
  if (issues.length > 0) {
    const banner = [
      '',
      '╔══════════════════════════════════════════════════════╗',
      '║          FATAL: Server startup environment error     ║',
      '╚══════════════════════════════════════════════════════╝',
      '',
      ...issues.map(i => `  ✗  ${i}`),
      '',
      '  Fix the above and restart the server.',
      '',
    ].join('\n');
    process.stderr.write(banner + '\n');
    process.exit(1);
  }

  return {
    port:         isNaN(port) ? 8787 : port,
    nodeEnv:      process.env.NODE_ENV ?? 'development',
    isProduction,
    openaiModel,
    trustProxyHops,
    corsOrigins,
    aiBudget,
    commitSha,
    paidAi,
  };
}
