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

import type { AiBudgetLimits } from './aiBudget';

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
  /**
   * The raw API key is intentionally NOT included here.
   * It is read directly by analyzeSentenceWithModel to keep it out of
   * any accidental serialisation / logging of this config object.
   */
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

  // ── DEEPL_API_KEY ───────────────────────────────────────────────────────────
  // Translation is a UX enhancement — missing key degrades to manual-entry
  // fallback, not a server crash.  Warn in all environments, never hard-fail.
  const deeplKey = (process.env.DEEPL_API_KEY ?? '').trim();
  if (!deeplKey) {
    warnings.push('DEEPL_API_KEY is not set. The /api/translate endpoint will return 503.');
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
  };
}
