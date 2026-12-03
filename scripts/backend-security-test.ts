/**
 * scripts/backend-security-test.ts — npm run test:backend
 *
 * Security and cost-protection gate for the Express backend.  It starts the
 * REAL server.ts as a child process and talks to it over HTTP, exactly as the
 * app (or an attacker) would.  Nothing paid is ever called:
 *
 *   • OpenAI      → a fake chat-completions server on 127.0.0.1 (OPENAI_BASE_URL,
 *                   read by the official SDK), with a fake key.
 *   • LanguageTool → a fake /v2/check on 127.0.0.1 (LT_API_URL).
 *   • DeepL       → DEEPL_API_KEY is set empty; translation success paths are
 *                   not exercised (they would reach a public service).
 *   • The child runs with cwd = os.tmpdir(), so dotenv cannot pick up the
 *     developer's real .env.
 *   • Detailed analysis is Premium-only (Sprint 6).  The server stays in strict
 *     production mode; every analysis request carries the session token of its
 *     own seeded subscription (support/paidAiTestKit.ts → seededPremium),
 *     so the limits below are measured behind a real, passing paid gate.  The
 *     gate itself — anonymous, forged, expired, refunded, quota — is the subject
 *     of test:entitlement.
 *
 * The server sits behind a reverse proxy in production (trust proxy = 1 hop).
 * Requests here come from 127.0.0.1 — the "proxy" — so the X-Forwarded-For
 * value we send plays the role of the address the proxy appends.
 *
 * Sections
 *   U  unit: AiBudget (atomic reservation, day rollover), clientKey (IPv6
 *      subnet), env parsing, global error handler
 *   A  HTTP contract: 400 / 413 / 404 / 500, /health commit id, provider
 *      failures → unverified fallback earning 0 XP, AI cannot lift a structural fail
 *   B  IP rate limiting: IPv4, IPv6 /56, IPv4-mapped IPv6, spoofed headers
 *   C  daily quota under parallel requests, fake Premium / quota claims
 *   D  concurrency: per client, global, release on failure, client disconnect
 *   E  CORS: no wildcard, explicit allowlist only
 *   F  kill switch: AI_DAILY_GLOBAL_LIMIT=0 stops all model calls
 *   L  logs: no API key, no user sentence, no request body excerpt
 */

import { spawn, type ChildProcess } from 'child_process';
import http from 'http';
import net from 'net';
import os from 'os';
import path from 'path';

import { decideSentenceReward } from '../src/utils/sentenceReward';
import { seededPremium, TEST_TOKEN_SECRET, type SeededPremium } from './support/paidAiTestKit';

const ROOT = path.resolve(__dirname, '..');
const TSX  = path.join(ROOT, 'node_modules', '.bin', 'tsx');

const FAKE_KEY = 'sk-test-FAKEKEY-must-never-be-logged-0123456789abcdef';
const MARKER   = 'zebraquokka';           // appears in every test sentence; must never reach a log
const COMMIT   = 'd9d1276e97cdc9da7b91274229cf91606ddf744d';

// ─── Tiny harness ─────────────────────────────────────────────────────────────

let passed = 0;
const failures: string[] = [];

function check(name: string, ok: boolean, detail = ''): void {
  if (ok) { passed++; return; }
  failures.push(`${name}${detail ? ` — ${detail}` : ''}`);
}

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

async function waitFor(cond: () => boolean, timeoutMs = 5000): Promise<boolean> {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    if (cond()) return true;
    await sleep(20);
  }
  return cond();
}

// ─── Fake OpenAI ──────────────────────────────────────────────────────────────

type ModelMode = 'ok' | 'perfect' | 'hold' | 'error500' | 'quota429' | 'garbage';

const PERFECT_OUTPUT = {
  status: 'perfect', usedTargetWord: true, targetWordMode: 'exact',
  score: 97, grammarScore: 98, clarityScore: 96, naturalnessScore: 95, confidence: 'high',
  shortFeedbackTr: 'Doğru ve doğal bir cümle.', correctedSentence: null, naturalAlternative: null,
  issues: [], tags: [],
};

function completion(content: string) {
  return JSON.stringify({
    id: 'chatcmpl-test', object: 'chat.completion', created: 0, model: 'gpt-4o-mini',
    choices: [{ index: 0, message: { role: 'assistant', content }, finish_reason: 'stop' }],
    usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
  });
}

const fakeModel = {
  mode: 'ok' as ModelMode,
  hits: 0,
  held: [] as http.ServerResponse[],
  server: null as http.Server | null,
  port: 0,
  releaseAll(): void {
    for (const res of this.held.splice(0)) {
      if (!res.writableEnded) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(completion(JSON.stringify(PERFECT_OUTPUT)));
      }
    }
  },
};

function startFakeModel(): Promise<void> {
  return new Promise(resolve => {
    fakeModel.server = http.createServer((req, res) => {
      let body = '';
      req.on('data', c => { body += c; });
      req.on('end', () => {
        if (req.url !== '/v1/chat/completions') { res.writeHead(404); res.end(); return; }
        fakeModel.hits++;
        switch (fakeModel.mode) {
          case 'hold':
            fakeModel.held.push(res);
            return;
          case 'error500':
            res.writeHead(500, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: { message: 'upstream exploded', type: 'server_error' } }));
            return;
          case 'quota429':
            res.writeHead(429, { 'Content-Type': 'application/json', 'retry-after-ms': '10' });
            res.end(JSON.stringify({ error: { message: 'You exceeded your current quota', type: 'insufficient_quota', code: 'insufficient_quota' } }));
            return;
          case 'garbage':
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(completion('certainly! here is my analysis: it is perfect'));
            return;
          default:
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(completion(JSON.stringify(PERFECT_OUTPUT)));
        }
      });
    });
    fakeModel.server.listen(0, '127.0.0.1', () => {
      fakeModel.port = (fakeModel.server!.address() as net.AddressInfo).port;
      resolve();
    });
  });
}

// ─── Fake LanguageTool ────────────────────────────────────────────────────────

const fakeLt = { hits: 0, server: null as http.Server | null, port: 0 };

function startFakeLt(): Promise<void> {
  return new Promise(resolve => {
    fakeLt.server = http.createServer((req, res) => {
      req.resume();
      req.on('end', () => {
        fakeLt.hits++;
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ matches: [] }));
      });
    });
    fakeLt.server.listen(0, '127.0.0.1', () => {
      fakeLt.port = (fakeLt.server!.address() as net.AddressInfo).port;
      resolve();
    });
  });
}

// ─── Real server as a child process ───────────────────────────────────────────

interface Api { port: number; child: ChildProcess; premium: SeededPremium; logs: () => string; stop: () => Promise<void> }

function freePort(): Promise<number> {
  return new Promise(resolve => {
    const s = net.createServer();
    s.listen(0, '127.0.0.1', () => {
      const p = (s.address() as net.AddressInfo).port;
      s.close(() => resolve(p));
    });
  });
}

const allLogs: string[] = [];

async function startApi(extraEnv: Record<string, string>): Promise<Api> {
  const port = await freePort();
  const premium = seededPremium();
  const env: Record<string, string> = {
    PATH:             process.env.PATH ?? '',
    HOME:             process.env.HOME ?? '',
    NODE_ENV:         'production',
    PORT:             String(port),
    OPENAI_API_KEY:   FAKE_KEY,
    OPENAI_BASE_URL:  `http://127.0.0.1:${fakeModel.port}/v1`,
    LT_API_URL:       `http://127.0.0.1:${fakeLt.port}/v2/check`,
    DEEPL_API_KEY:    '',
    ...premium.strictEnv,
    ...extraEnv,
  };
  const child = spawn(TSX, [path.join(ROOT, 'server.ts')], { cwd: os.tmpdir(), env: env as NodeJS.ProcessEnv, stdio: ['ignore', 'pipe', 'pipe'] });
  let buf = '';
  child.stdout!.on('data', d => { buf += d; });
  child.stderr!.on('data', d => { buf += d; });

  const ready = await waitFor(() => buf.includes('API running'), 20_000);
  if (!ready) {
    child.kill('SIGKILL');
    premium.close();
    throw new Error(`server did not start:\n${buf.slice(-2000)}`);
  }
  return {
    port, child, premium,
    logs: () => buf,
    stop: () => new Promise(resolve => {
      allLogs.push(buf);
      const done = () => { premium.close(); resolve(); };
      if (child.exitCode !== null) { done(); return; }
      child.once('exit', done);
      child.kill('SIGTERM');
    }),
  };
}

// ─── HTTP client ──────────────────────────────────────────────────────────────

interface Reply { status: number; headers: http.IncomingHttpHeaders; text: string; json: any }

function request(api: Api, opts: {
  method?: string; path: string; body?: string | Buffer; headers?: Record<string, string>;
  /** Abort the socket as soon as this resolves (simulated client disconnect). */
  abortWhen?: Promise<unknown>;
}): Promise<Reply> {
  return new Promise((resolve, reject) => {
    const req = http.request({
      host: '127.0.0.1', port: api.port, method: opts.method ?? 'GET', path: opts.path,
      headers: opts.headers, agent: false,
    }, res => {
      let text = '';
      res.setEncoding('utf8');
      res.on('data', c => { text += c; });
      res.on('end', () => {
        let json: any = null;
        try { json = JSON.parse(text); } catch { /* not JSON */ }
        resolve({ status: res.statusCode ?? 0, headers: res.headers, text, json });
      });
    });
    req.on('error', err => {
      if (opts.abortWhen) resolve({ status: -1, headers: {}, text: '', json: null });
      else reject(err);
    });
    opts.abortWhen?.then(() => req.destroy());
    if (opts.body !== undefined) req.write(opts.body);
    req.end();
  });
}

function validBody(extra: Record<string, unknown> = {}, sentence = `She decided to adopt a ${MARKER} yesterday.`) {
  return JSON.stringify({
    targetWord: 'decide',
    sentence,
    localAnalysis: { status: 'perfect', usedTargetWord: true, targetWordMode: 'family', score: 100, confidence: 'high', issues: [] },
    ...extra,
  });
}

const INVALID_BODY = JSON.stringify({ sentence: `missing target ${MARKER}` });

/** A detailed-analysis request from a Premium subscriber (a new subscription per call). */
function analyze(api: Api, ip: string, body = validBody(), headers: Record<string, string> = {}, abortWhen?: Promise<unknown>) {
  return request(api, {
    method: 'POST', path: '/api/sentence-analysis/detailed', body, abortWhen,
    headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': ip, Authorization: `Bearer ${api.premium.token()}`, ...headers },
  });
}

// ─── U: unit tests of the new modules ─────────────────────────────────────────

async function unitTests(): Promise<void> {
  // U1 — AiBudget
  let budgetMod: any = null;
  try { budgetMod = await import('../backend/aiBudget'); } catch (e) { check('U1 backend/aiBudget module exists', false, String(e).slice(0, 120)); }
  if (budgetMod) {
    let t = Date.UTC(2026, 10, 30, 23, 59, 0);
    const b = new budgetMod.AiBudget({ dailyGlobal: 4, dailyPerClient: 2, maxConcurrent: 2, maxConcurrentPerClient: 1 }, () => t);
    const a1 = b.tryAcquire('a');
    const a2 = b.tryAcquire('a');
    check('U1 per-client concurrency refuses a second in-flight call', a1.ok && !a2.ok && a2.reason === 'client-concurrency');
    const c1 = b.tryAcquire('c');
    const d1 = b.tryAcquire('d');
    check('U1 global concurrency refuses past the cap', c1.ok && !d1.ok && d1.reason === 'global-concurrency');
    a1.release(); a1.release();          // idempotent
    c1.release();
    const a3 = b.tryAcquire('a');
    check('U1 per-client daily limit counts started calls', a3.ok);
    a3.release();
    const a4 = b.tryAcquire('a');
    check('U1 per-client daily limit refuses the 3rd call', !a4.ok && a4.reason === 'client-daily' && a4.retryAfterSeconds === 60);
    const e1 = b.tryAcquire('e');
    e1.ok && e1.release();
    const e2 = b.tryAcquire('e');
    check('U1 global daily limit refuses after 4 started calls', e1.ok && !e2.ok && e2.reason === 'global-daily', JSON.stringify(e2));
    check('U1 double release did not free an extra slot', b.snapshot().inFlight === 0);
    t += 61_000;                          // next UTC day
    const a5 = b.tryAcquire('a');
    check('U1 counters reset at the UTC day boundary', a5.ok);
    a5.release();
    const z = new budgetMod.AiBudget({ dailyGlobal: 0, dailyPerClient: 5, maxConcurrent: 5, maxConcurrentPerClient: 5 }, () => t);
    check('U1 dailyGlobal 0 is a kill switch', !z.tryAcquire('x').ok);
  }

  // U2 — clientKey
  let rl: any = null;
  try { rl = await import('../backend/middleware/rateLimiter'); } catch (e) { check('U2 rateLimiter imports', false, String(e).slice(0, 120)); }
  if (rl && typeof rl.clientKey === 'function') {
    const k = (ip?: string) => rl.clientKey({ ip });
    check('U2 two addresses in one IPv6 /56 share a key', k('2001:db8:abcd:1200::1') === k('2001:db8:abcd:12ff:ffff::9'));
    check('U2 different IPv6 /56 networks get different keys', k('2001:db8:abcd:1200::1') !== k('2001:db8:abcd:1300::1'));
    check('U2 IPv4-mapped IPv6 equals the IPv4 key', k('::ffff:203.0.113.5') === k('203.0.113.5'));
    check('U2 IPv4 addresses stay distinct', k('203.0.113.5') !== k('203.0.113.6'));
    check('U2 missing ip has a stable key', k(undefined) === 'unknown');
    check('U2 a non-IP value cannot mint its own bucket', k('not-an-ip-1') === 'unknown' && k('not-an-ip-2') === 'unknown');
  } else if (rl) {
    check('U2 rateLimiter exports clientKey', false);
  }

  // U3 — env parsing
  let envMod: any = null;
  try { envMod = await import('../backend/env'); } catch (e) { check('U3 env imports', false, String(e).slice(0, 120)); }
  if (envMod) {
    const saved = { ...process.env };
    const realErr = process.stderr.write.bind(process.stderr);
    let envLog = '';
    (process.stderr as any).write = (c: any) => { envLog += String(c); return true; };   // [env] warnings: kept, not printed
    try {
      const run = (vars: Record<string, string | undefined>) => {
        for (const k of ['AI_DAILY_GLOBAL_LIMIT', 'AI_DAILY_CLIENT_LIMIT', 'AI_MAX_CONCURRENT', 'AI_MAX_CONCURRENT_PER_CLIENT',
          'CORS_ALLOWED_ORIGINS', 'RAILWAY_GIT_COMMIT_SHA', 'TRUST_PROXY_HOPS']) delete process.env[k];
        Object.assign(process.env, { NODE_ENV: 'production', OPENAI_API_KEY: FAKE_KEY }, vars);
        return envMod.validateEnv();
      };
      const d = run({});
      check('U3 defaults: budget present and positive',
        d.aiBudget?.dailyGlobal > 0 && d.aiBudget?.dailyPerClient > 0 && d.aiBudget?.maxConcurrent > 0 && d.aiBudget?.maxConcurrentPerClient > 0,
        JSON.stringify(d.aiBudget));
      check('U3 production default CORS allowlist is empty', Array.isArray(d.corsOrigins) && d.corsOrigins.length === 0);
      check('U3 default trust proxy is 1 hop', d.trustProxyHops === 1);
      const bad = run({ AI_DAILY_CLIENT_LIMIT: 'abc', AI_MAX_CONCURRENT: '-3', TRUST_PROXY_HOPS: 'true' });
      check('U3 invalid numbers fall back to defaults', bad.aiBudget?.dailyPerClient === d.aiBudget?.dailyPerClient &&
        bad.aiBudget?.maxConcurrent === d.aiBudget?.maxConcurrent && bad.trustProxyHops === 1);
      check('U3 AI_DAILY_GLOBAL_LIMIT=0 is accepted (kill switch)', run({ AI_DAILY_GLOBAL_LIMIT: '0' }).aiBudget?.dailyGlobal === 0);
      check('U3 an invalid AI_DAILY_GLOBAL_LIMIT fails closed (0), not open',
        run({ AI_DAILY_GLOBAL_LIMIT: 'off' }).aiBudget?.dailyGlobal === 0 && run({ AI_DAILY_GLOBAL_LIMIT: '-1' }).aiBudget?.dailyGlobal === 0);
      const cors = run({ CORS_ALLOWED_ORIGINS: 'https://app.example, *, javascript:alert(1), https://b.example/path' });
      check('U3 CORS allowlist keeps only exact origins (no *)', JSON.stringify(cors.corsOrigins) === JSON.stringify(['https://app.example']), JSON.stringify(cors.corsOrigins));
      check('U3 commit id accepted when hex', run({ RAILWAY_GIT_COMMIT_SHA: COMMIT.toUpperCase() }).commitSha === COMMIT);
      check('U3 commit id rejected when not hex', run({ RAILWAY_GIT_COMMIT_SHA: 'main; cat .env' }).commitSha === null);
      // Not even a masked tail: the last characters of a key are what a
      // leaked-key scanner and an attacker both match on.
      const deeplKey = 'deepl-FAKE-must-never-be-logged-9f8e7d6c:fx';
      envLog = '';
      run({ DEEPL_API_KEY: deeplKey });
      check('U3 startup log confirms both keys are set', /OPENAI_API_KEY/.test(envLog) && /DEEPL_API_KEY/.test(envLog), envLog.slice(0, 200));
      check('U3 startup log shows no character of either key', ![FAKE_KEY, deeplKey].some(k => envLog.includes(k.slice(-4))),
        envLog.split('\n').filter(l => /API_KEY/.test(l)).join(' | ').replace(/[A-Za-z0-9]{4}\)/g, '****)'));
    } finally {
      (process.stderr as any).write = realErr;
      for (const k of Object.keys(process.env)) if (!(k in saved)) delete process.env[k];
      Object.assign(process.env, saved);
    }
  }

  // U4 — global error handler (the only way to observe a genuine 500)
  let eh: any = null;
  try { eh = await import('../backend/middleware/errorHandler'); } catch (e) { check('U4 backend/middleware/errorHandler module exists', false, String(e).slice(0, 120)); }
  if (eh) {
    const express = (await import('express')).default;
    const app = express();
    app.get('/boom', () => { throw new Error(`database said ${MARKER} ${FAKE_KEY}`); });
    app.use(eh.errorHandler);
    const srv = app.listen(0, '127.0.0.1');
    await new Promise(r => srv.once('listening', r));
    const port = (srv.address() as net.AddressInfo).port;
    let out = '';
    const realOut = process.stdout.write.bind(process.stdout);
    (process.stdout as any).write = (c: any) => { out += c; return true; };
    try {
      const r = await request({ port } as Api, { path: '/boom' });
      check('U4 unexpected error → 500', r.status === 500);
      check('U4 500 body is generic', r.json?.error === 'Internal server error' && !r.text.includes(MARKER));
      check('U4 500 log redacts the API key', !out.includes(FAKE_KEY), out.slice(0, 200));
    } finally {
      (process.stdout as any).write = realOut;
      srv.close();
    }
  }
}

// ─── Integration scenarios ────────────────────────────────────────────────────

async function scenarioHttp(): Promise<void> {
  const api = await startApi({ RAILWAY_GIT_COMMIT_SHA: COMMIT });
  try {
    // A1 /health
    const h = await request(api, { path: '/health' });
    check('A1 /health 200', h.status === 200);
    check('A1 /health reports the deployed commit', h.json?.commit === COMMIT, h.text);
    check('A1 /health is not cacheable', /no-store/.test(String(h.headers['cache-control'] ?? '')));
    check('A1 /health exposes no budget or config internals', !/limit|budget|key|openai/i.test(h.text), h.text);

    // A2 malformed JSON → 400
    const bad = await request(api, { method: 'POST', path: '/api/sentence-analysis/detailed',
      headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '198.51.100.10' },
      body: `{"targetWord":"decide","sentence":"I secretly love ${MARKER}" ,,}` });
    check('A2 malformed JSON → 400', bad.status === 400, `got ${bad.status}`);
    check('A2 malformed JSON body echoes nothing', !bad.text.includes(MARKER));
    check('A2 body-parser rejections still carry X-Request-Id', typeof bad.headers['x-request-id'] === 'string');
    // Non-JSON text and a truncated document: body-parser quotes the start of
    // the body in its error message, so these are the ones that could leak.
    for (const [i, raw] of [`${MARKER} is my secret sentence`, `{"sentence": "my ${MARKER}`].entries()) {
      const r = await request(api, { method: 'POST', path: '/api/sentence-analysis/detailed',
        headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': `198.51.100.1${i}` }, body: raw });
      check(`A2 malformed JSON variant ${i + 1} → 400`, r.status === 400 && !r.text.includes(MARKER), `got ${r.status}`);
    }

    // A3 oversized → 413
    const big = await request(api, { method: 'POST', path: '/api/sentence-analysis/detailed',
      headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '198.51.100.11' },
      body: validBody({}, `${MARKER} ` + 'a'.repeat(40 * 1024)) });
    check('A3 body over 32 KB → 413', big.status === 413, `got ${big.status}`);

    // A4 schema / content-type errors → 400, no model call
    const before = fakeModel.hits;
    const missing = await analyze(api, '198.51.100.12', INVALID_BODY);
    check('A4 missing fields → 400', missing.status === 400);
    const plain = await request(api, { method: 'POST', path: '/api/sentence-analysis/detailed',
      headers: { 'Content-Type': 'text/plain', 'X-Forwarded-For': '198.51.100.12' }, body: validBody() });
    check('A4 non-JSON content type → 400', plain.status === 400, `got ${plain.status}`);
    check('A4 rejected requests never reach the model', fakeModel.hits === before);

    // A5 unknown route → 404
    check('A5 unknown route → 404', (await request(api, { path: '/api/nope' })).status === 404);

    // A0 the production server really runs the paid gate: no token, no model
    fakeModel.mode = 'ok';
    const hitsA0 = fakeModel.hits;
    const anon = await request(api, { method: 'POST', path: '/api/sentence-analysis/detailed',
      headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '198.51.100.19' }, body: validBody() });
    check('A0 analysis without a Premium session → 401, no model call', anon.status === 401 && fakeModel.hits === hitsA0, `${anon.status}`);

    // A6 verified path works end to end through the real SDK
    const ok = await analyze(api, '198.51.100.20');
    check('A6 model answer is served as verified', ok.status === 200 && ok.json?.verified === true && ok.json?.verdict === 'PERFECT',
      `${ok.status} verified=${ok.json?.verified} verdict=${ok.json?.verdict}`);

    // A7 the model cannot lift a structural local fail
    const failBody = JSON.stringify({
      targetWord: 'decide', sentence: `He can decides to adopt a ${MARKER}.`,
      localAnalysis: { status: 'fail', usedTargetWord: true, targetWordMode: 'family', score: 30, confidence: 'high',
        issues: [{ type: 'grammar', severity: 'error', messageTr: 'Modal fiilden sonra yalın fiil gelir.' }] },
    });
    const lifted = await analyze(api, '198.51.100.21', failBody);
    check('A7 AI "perfect" cannot override a local structural fail',
      lifted.status === 200 && !['PERFECT', 'ACCEPTABLE'].includes(lifted.json?.verdict), `verdict=${lifted.json?.verdict}`);

    // A8 provider failures → 200 safe fallback, never verified
    for (const [mode, ip] of [['error500', '198.51.100.30'], ['quota429', '198.51.100.31'], ['garbage', '198.51.100.32']] as const) {
      fakeModel.mode = mode;
      const hitsBefore = fakeModel.hits;
      const r = await analyze(api, ip);
      const attempts = fakeModel.hits - hitsBefore;
      check(`A8 provider ${mode} → 200`, r.status === 200, `got ${r.status}`);
      // Sprint 2 policy: the backend fallback may carry the local verdict, but it
      // is never `verified`, is tagged, and therefore earns nothing.
      const reward = decideSentenceReward({ status: 'perfect' }, { verdict: r.json?.verdict, verified: r.json?.verified === true });
      check(`A8 provider ${mode} → unverified fallback, 0 XP, no SRS`,
        r.json?.verified === false && (r.json?.tags ?? []).includes('fallback-response') && reward.xp === 0 && reward.srs === 'none',
        `verified=${r.json?.verified} tags=${r.json?.tags} xp=${reward.xp}`);
      // One budget unit may cost at most one retry upstream.
      check(`A8 provider ${mode} → at most 2 upstream attempts per budget unit`, attempts >= 1 && attempts <= 2, `attempts=${attempts}`);
      if (mode === 'error500') console.log(`  (info) provider 500: ${attempts} upstream attempt(s) per request (OpenAI SDK retries)`);
    }
    fakeModel.mode = 'ok';

    // B1 IPv4: 30 / 15 min per address
    for (let i = 0; i < 30; i++) await analyze(api, '203.0.113.5', INVALID_BODY);
    const v4 = await analyze(api, '203.0.113.5', INVALID_BODY);
    check('B1 IPv4 31st request → 429', v4.status === 429, `got ${v4.status}`);
    check('B1 429 carries Retry-After', Number(v4.headers['retry-after']) > 0, String(v4.headers['retry-after']));
    check('B1 neighbour IPv4 unaffected', (await analyze(api, '203.0.113.6', INVALID_BODY)).status === 400);

    // B2 spoofing: client-supplied forwarding headers do not move the bucket
    const spoof = await analyze(api, '198.51.100.99, 203.0.113.5', INVALID_BODY, { 'X-Real-IP': '9.9.9.9' });
    check('B2 spoofed leftmost X-Forwarded-For / X-Real-IP ignored', spoof.status === 429, `got ${spoof.status}`);

    // B3 IPv4-mapped IPv6 is the same client
    check('B3 ::ffff:203.0.113.5 shares the IPv4 bucket', (await analyze(api, '::ffff:203.0.113.5', INVALID_BODY)).status === 429);

    // B4 IPv6: one /56 is one client, whatever the host bits
    for (let i = 1; i <= 30; i++) await analyze(api, `2001:db8:abcd:1200::${i.toString(16)}`, INVALID_BODY);
    const v6 = await analyze(api, '2001:db8:abcd:12ff:1:2:3:4', INVALID_BODY);
    check('B4 rotating IPv6 host bits inside a /56 → 429', v6.status === 429, `got ${v6.status}`);
    check('B4 a different /56 is unaffected', (await analyze(api, '2001:db8:abcd:1300::1', INVALID_BODY)).status === 400);

    // E1 CORS: no wildcard, nothing for unknown origins
    const pre = await request(api, { method: 'OPTIONS', path: '/api/sentence-analysis/detailed',
      headers: { Origin: 'https://evil.example', 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'content-type' } });
    check('E1 preflight from unknown origin gets no Allow-Origin', pre.headers['access-control-allow-origin'] === undefined,
      String(pre.headers['access-control-allow-origin']));
    const post = await analyze(api, '198.51.100.40', INVALID_BODY, { Origin: 'https://evil.example' });
    check('E1 POST from unknown origin gets no Allow-Origin', post.headers['access-control-allow-origin'] === undefined);
    check('E1 native client (no Origin) still served', post.status === 400);

    check('L1 no express-rate-limit IPv6 key validation error', !api.logs().includes('ERR_ERL_KEY_GEN_IPV6'));
  } finally {
    await api.stop();
  }
}

async function scenarioDailyQuota(): Promise<void> {
  const api = await startApi({
    AI_DAILY_CLIENT_LIMIT: '3', AI_DAILY_GLOBAL_LIMIT: '6',
    AI_MAX_CONCURRENT: '50', AI_MAX_CONCURRENT_PER_CLIENT: '50',
  });
  try {
    fakeModel.mode = 'hold';
    fakeModel.hits = 0;

    // C1 ten parallel requests from one client, each claiming Premium and a
    // fresh quota, each with a different spoofed leftmost X-Forwarded-For.
    const claims = { isPremium: true, tier: 'premium', plan: 'premium', dailyAiAnalysesUsed: 0, remainingQuota: 9999 };
    const pending = Array.from({ length: 10 }, (_, i) =>
      analyze(api, `10.9.8.${i}, 203.0.113.20`, validBody(claims),
        { 'X-Premium': 'true', 'X-User-Tier': 'premium', 'X-Real-IP': `10.0.0.${i}` }));
    const settled: Reply[] = [];
    pending.forEach(p => p.then(r => settled.push(r)));
    await waitFor(() => fakeModel.hits >= 3 && settled.length >= 7);
    await sleep(200);
    check('C1 parallel burst: exactly the daily limit reaches the model', fakeModel.hits === 3, `hits=${fakeModel.hits}`);
    const refused = settled.filter(r => r.status === 429);
    check('C1 the other 7 → 429', refused.length === 7, `statuses=${settled.map(r => r.status).join(',')}`);
    check('C1 429 has Retry-After until the UTC day ends', refused.every(r => Number(r.headers['retry-after']) > 0));
    fakeModel.releaseAll();
    const all = await Promise.all(pending);
    check('C1 admitted requests complete normally', all.filter(r => r.status === 200).length === 3);

    // C2 global daily cap under parallel load from distinct clients
    const ips = ['203.0.113.30', '203.0.113.31', '203.0.113.32', '203.0.113.33', '203.0.113.34'];
    const g = ips.map(ip => analyze(api, ip));
    const gs: Reply[] = [];
    g.forEach(p => p.then(r => gs.push(r)));
    await waitFor(() => fakeModel.hits >= 6 && gs.length >= 2);
    await sleep(200);
    check('C2 global daily cap holds under parallel load', fakeModel.hits === 6, `hits=${fakeModel.hits}`);
    check('C2 over-cap requests → 503 with Retry-After', gs.length === 2 && gs.every(r => r.status === 503 && Number(r.headers['retry-after']) > 0),
      `statuses=${gs.map(r => r.status).join(',')}`);
    fakeModel.releaseAll();
    await Promise.all(g);

    // C3 once the day's budget is spent, nobody reaches the model or LT
    const ltBefore = fakeLt.hits;
    const late = await analyze(api, '203.0.113.99');
    check('C3 exhausted budget → 503, no model call', late.status === 503 && fakeModel.hits === 6);
    check('C3 exhausted budget → no LanguageTool call either', fakeLt.hits === ltBefore);
    check('C3 503 body is generic', typeof late.json?.error === 'string' && !/limit|budget|\d{2,}/i.test(late.json?.message ?? ''), late.text);
  } finally {
    fakeModel.releaseAll();
    await api.stop();
  }
}

async function scenarioConcurrency(): Promise<void> {
  const api = await startApi({
    AI_DAILY_CLIENT_LIMIT: '1000', AI_DAILY_GLOBAL_LIMIT: '1000',
    AI_MAX_CONCURRENT: '3', AI_MAX_CONCURRENT_PER_CLIENT: '2',
    CORS_ALLOWED_ORIGINS: 'https://app.example',
  });
  try {
    fakeModel.mode = 'hold';
    fakeModel.hits = 0;

    // D1 per-client concurrency
    const p = Array.from({ length: 4 }, () => analyze(api, '203.0.113.50'));
    const ps: Reply[] = [];
    p.forEach(x => x.then(r => ps.push(r)));
    await waitFor(() => fakeModel.hits >= 2 && ps.length >= 2);
    await sleep(150);
    check('D1 one client: at most 2 calls in flight', fakeModel.hits === 2, `hits=${fakeModel.hits}`);
    check('D1 extra parallel calls → 429', ps.length === 2 && ps.every(r => r.status === 429), ps.map(r => r.status).join(','));
    fakeModel.releaseAll();
    await Promise.all(p);

    // D2 global concurrency
    fakeModel.hits = 0;
    const q = ['203.0.113.60', '203.0.113.61', '203.0.113.62', '203.0.113.63', '203.0.113.64'].map(ip => analyze(api, ip));
    const qs: Reply[] = [];
    q.forEach(x => x.then(r => qs.push(r)));
    await waitFor(() => fakeModel.hits >= 3 && qs.length >= 2);
    await sleep(150);
    check('D2 at most 3 model calls in flight server-wide', fakeModel.hits === 3, `hits=${fakeModel.hits}`);
    check('D2 over-capacity requests → 503', qs.length === 2 && qs.every(r => r.status === 503), qs.map(r => r.status).join(','));
    fakeModel.releaseAll();
    await Promise.all(q);
    fakeModel.mode = 'ok';
    check('D2 slots are released after completion', (await analyze(api, '203.0.113.65')).status === 200);

    // D3 slots are released on the failure paths too
    fakeModel.mode = 'garbage';
    const seq: number[] = [];
    for (let i = 0; i < 5; i++) seq.push((await analyze(api, '203.0.113.70')).status);
    check('D3 failed model calls release their slot', seq.every(s => s === 200), seq.join(','));

    // D4 a client that disconnects does not free the slot while the model is still working
    fakeModel.mode = 'hold';
    fakeModel.hits = 0;
    const held3 = waitFor(() => fakeModel.hits >= 3);
    const ghosts = ['203.0.113.80', '203.0.113.81', '203.0.113.82'].map(ip => analyze(api, ip, validBody(), {}, held3));
    await Promise.all(ghosts);
    await sleep(150);
    const blocked = await analyze(api, '203.0.113.83');
    check('D4 disconnecting clients cannot exceed the concurrency cap', blocked.status === 503 && fakeModel.hits === 3,
      `status=${blocked.status} hits=${fakeModel.hits}`);
    fakeModel.releaseAll();
    await sleep(300);
    fakeModel.mode = 'ok';
    check('D4 slots return once the abandoned calls finish', (await analyze(api, '203.0.113.84')).status === 200);

    // E2 explicit allowlist
    const pre = await request(api, { method: 'OPTIONS', path: '/api/sentence-analysis/detailed',
      headers: { Origin: 'https://app.example', 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'content-type' } });
    check('E2 allowlisted origin is echoed exactly', pre.headers['access-control-allow-origin'] === 'https://app.example',
      String(pre.headers['access-control-allow-origin']));
    const evil = await request(api, { method: 'OPTIONS', path: '/api/sentence-analysis/detailed',
      headers: { Origin: 'https://app.example.evil.test', 'Access-Control-Request-Method': 'POST' } });
    check('E2 look-alike origin rejected', evil.headers['access-control-allow-origin'] === undefined);
  } finally {
    fakeModel.releaseAll();
    await api.stop();
  }
}

async function scenarioKillSwitch(): Promise<void> {
  const api = await startApi({ AI_DAILY_GLOBAL_LIMIT: '0' });
  try {
    fakeModel.mode = 'ok';
    fakeModel.hits = 0;
    const r = await analyze(api, '203.0.113.90');
    check('F1 AI_DAILY_GLOBAL_LIMIT=0 → 503 and no model call', r.status === 503 && fakeModel.hits === 0, `status=${r.status} hits=${fakeModel.hits}`);
    const h = await request(api, { path: '/health' });
    check('F1 /health still 200 (deploy health is not AI budget)', h.status === 200 && h.json?.commit === null, h.text);
  } finally {
    await api.stop();
  }
}

// ─── Main ─────────────────────────────────────────────────────────────────────

async function main(): Promise<void> {
  await startFakeModel();
  await startFakeLt();
  try {
    await unitTests();
    for (const s of [scenarioHttp, scenarioDailyQuota, scenarioConcurrency, scenarioKillSwitch]) {
      try { await s(); } catch (e) { check(`${s.name} ran to completion`, false, String(e).slice(0, 300)); }
    }
    // L — log hygiene over every server run
    const logs = allLogs.join('\n');
    check('L2 logs never contain the API key', !logs.includes(FAKE_KEY));
    check('L2 logs never contain the session secret or a session token',
      !logs.includes(TEST_TOKEN_SECRET) && !/ws1\.[A-Za-z0-9_-]{16,}/.test(logs));
    check('L3 logs never contain user sentence text', !logs.includes(MARKER),
      logs.split('\n').find(l => l.includes(MARKER))?.slice(0, 160) ?? '');
  } finally {
    fakeModel.releaseAll();
    fakeModel.server?.close();
    fakeLt.server?.close();
  }

  console.log(`\nbackend security: ${passed} passed, ${failures.length} failed`);
  for (const f of failures) console.log(`  ✗ ${f}`);
  process.exit(failures.length ? 1 : 0);
}

main().catch(e => { console.error(e); process.exit(1); });
