/**
 * server.ts
 *
 * Express application entry point.
 *
 * ─── Startup sequence ──────────────────────────────────────────────────────────
 *
 *   1. Load .env
 *   2. Validate environment (exit immediately if production env is broken)
 *   3. Register global middleware
 *   4. Register routes
 *   5. Listen
 */

import express  from 'express';
import cors     from 'cors';
import dotenv   from 'dotenv';

import { validateEnv }          from './backend/env';
import { log }                  from './backend/logger';
import { requestIdMiddleware }  from './backend/middleware/requestId';
import { errorHandler }         from './backend/middleware/errorHandler';
import { AiBudget }             from './backend/aiBudget';
import { createAnalyzeSentenceRouter } from './backend/analyzeSentence';
import { createSentenceAwardsRouter } from './backend/sentenceAwardsRoute';
import { createTranslateRouter }  from './backend/translateRoute';
import { createPaidAiRuntime }    from './backend/paidAi/runtime';
import { createEntitlementRouter } from './backend/entitlement/entitlementRoutes';
import { createAppleNotificationsRouter } from './backend/apple/notificationsRoute';

// ─── 1. Load .env ──────────────────────────────────────────────────────────────

dotenv.config();

// ─── 2. Validate environment ───────────────────────────────────────────────────
// This call exits the process if critical variables are absent in production.

const config = validateEnv();

// ─── 3. Build app ─────────────────────────────────────────────────────────────

const app = express();

// Reverse proxy.  Trust exactly TRUST_PROXY_HOPS (default 1 = Railway's edge):
// req.ip becomes the address that hop appended to X-Forwarded-For, i.e. the
// rightmost entry.  Entries a client writes itself sit further left and are
// ignored, so they cannot move a request into a fresh rate-limit bucket.
// Never use `true` here: it would trust the leftmost, client-controlled entry.
app.set('trust proxy', config.trustProxyHops);

// ── Global middleware ─────────────────────────────────────────────────────────

// CORS — exact-origin allowlist (CORS_ALLOWED_ORIGINS; empty in production).
// The mobile app's native fetch sends no Origin and is unaffected.  CORS only
// stops other websites' scripts from calling the API from a visitor's browser;
// it is NOT access control — non-browser clients ignore it entirely.
app.use(cors({ origin: config.corsOrigins }));

// Attach a unique request ID to every request and return it as X-Request-Id.
app.use(requestIdMiddleware);

// ── Minimal request access log ────────────────────────────────────────────────
//
// Logs method, path, and status for every request.  Does NOT log request bodies.
// Switch off by setting REQUEST_LOG=false.
//
if (process.env.REQUEST_LOG !== 'false') {
  app.use((req, res, next) => {
    const start = Date.now();
    res.on('finish', () => {
      log.info('http_request', null, {
        method:     req.method,
        path:       req.path,
        status:     res.statusCode,
        durationMs: Date.now() - start,
        ip:         req.ip ?? 'unknown',
      });
    });
    next();
  });
}

// Body parser with hard size limit — rejects payloads > 32 KB before any route
// handler runs.  A valid detailed-analysis request is well under 4 KB.
// Registered after the request ID and access log so that its 400 / 413
// rejections are traceable like any other response.
// App Store Server Notifications nest two signed JWS in one signed payload;
// that route alone gets room for MAX_NOTIFICATION_JWS_LENGTH.  Registered
// first: the general parser below then skips the already-parsed body.
app.use('/api/apple/notifications', express.json({ limit: '80kb' }));
app.use(express.json({ limit: '32kb' }));

// ─── 4. Routes ─────────────────────────────────────────────────────────────────

// ── Health check ─────────────────────────────────────────────────────────────
// `commit` lets a deploy be verified against git (public repo; hex-validated
// in env.ts, null when unknown).  No budget or config internals are exposed.
app.get('/health', (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json({
    ok:     true,
    ts:     new Date().toISOString(),
    env:    config.nodeEnv,
    commit: config.commitSha,
  });
});

// ── Premium (Sprint 6) ───────────────────────────────────────────────────────
//
//   Paid providers (OpenAI, DeepL) are Premium-only.  Premium is decided here
//   from App Store-signed data — never from the client's word — and every
//   paid call passes backend/paidAi/paidAiGate.ts.  Misconfiguration turns
//   paid features off (503); Free features are unaffected.
//   Contract and setup: docs/subscription-architecture.md
//
//   POST /api/entitlement/verify     signed transaction → Premium session
//   GET  /api/entitlement/status     session → entitlement + quota
//   POST /api/apple/notifications    App Store Server Notifications V2
//
const paidAi = createPaidAiRuntime(config.paidAi, config.openaiModel);
app.use('/api/entitlement', createEntitlementRouter(paidAi, {
  modelConfigured:  (process.env.OPENAI_API_KEY ?? '').trim() !== '',
  dailyGlobalLimit: config.aiBudget.dailyGlobal,
}));
app.use('/api/apple/notifications', createAppleNotificationsRouter(paidAi));

// ── Detailed sentence analysis (Premium) ─────────────────────────────────────
//
//   POST /api/sentence-analysis/detailed
//
//   Full request/response contract: backend/types.ts
//   Pipeline: rate-limit → validate → Premium gate (session, entitlement,
//   quota, budget, dedupe) → AI concurrency → AI model → normalize → respond
//
const aiBudget = new AiBudget(config.aiBudget);
app.use('/api/sentence-analysis/detailed', createAnalyzeSentenceRouter(aiBudget, paidAi));

//   POST /api/sentence-analysis/awards — recovery of Sentence Builder awards
//   whose response was lost (same session check, no quota, no paid call).
app.use('/api/sentence-analysis/awards', createSentenceAwardsRouter(paidAi));

// ── Word translation proxy ────────────────────────────────────────────────────
//
//   POST /api/translate
//
//   MyMemory for everyone; DeepL only for a Premium session through the paid
//   gate.  Keys stay on the server — never exposed to the client.
//
app.use('/api/translate', createTranslateRouter(paidAi));

// ── 404 catch-all ─────────────────────────────────────────────────────────────
app.use((_req, res) => {
  res.status(404).json({ error: 'Not found' });
});

// ── Global error handler ──────────────────────────────────────────────────────
// Body-parser rejections → their own 400 / 413; anything else → generic 500.
app.use(errorHandler);

// ─── 5. Listen ─────────────────────────────────────────────────────────────────

app.listen(config.port, () => {
  log.info('server_started', null, {
    port:             config.port,
    env:              config.nodeEnv,
    model:            config.openaiModel,
    commit:           config.commitSha,
    // Operator check for M2: node:sqlite (paid features) needs Node ≥ 22.13.
    node:             process.versions.node,
    trustProxyHops:   config.trustProxyHops,
    corsOrigins:      config.corsOrigins.length,
    aiDailyGlobal:    config.aiBudget.dailyGlobal,
    aiDailyPerClient: config.aiBudget.dailyPerClient,
    aiMaxConcurrent:  config.aiBudget.maxConcurrent,
  });
  process.stdout.write(
    `\n🚀  API running on http://localhost:${config.port}\n` +
    `   POST /api/sentence-analysis/detailed\n` +
    `   POST /api/sentence-analysis/awards\n` +
    `   POST /api/translate\n` +
    `   POST /api/entitlement/verify · GET /api/entitlement/status\n` +
    `   POST /api/apple/notifications\n` +
    `   GET  /health\n\n`,
  );
});
