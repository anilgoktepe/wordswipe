/**
 * scripts/entitlement-security-test.ts — npm run test:entitlement
 *
 * Gate for Sprint 6A: paid AI is Premium-only, Premium is decided on the
 * server from App Store-signed data, and every paid call passes one policy:
 *
 *   validation → authentication → verified entitlement → user quota
 *     → global budget → provider
 *
 * It starts the REAL server.ts as a child process and talks to it over HTTP.
 * Nothing paid or external is reached: OpenAI, LanguageTool, DeepL, MyMemory
 * and the App Store Server API are fakes on 127.0.0.1, and Apple's signatures
 * come from a throwaway test PKI (scripts/support/testApplePki.ts) that the
 * server trusts only in its test mode.  Sections P prove the production mode
 * trusts none of it.
 *
 * K1–K19 are the Sprint 6 acceptance criteria (K20 — free learning flows and
 * XP/SRS — is covered by the quiz, SRS, grammar, corpus and AI replay gates).
 *
 * This is a mock / local verification.  It is NOT a real App Store Sandbox or
 * production payment verification.
 */

import { spawn, type ChildProcess } from 'child_process';
import fs from 'fs';
import http from 'http';
import net from 'net';
import os from 'os';
import path from 'path';

import { signJws, txPayload, renewalPayload, TEST_BUNDLE_ID, MONTHLY, YEARLY } from './support/testApplePki';
import {
  createKit, activeSub, verifyEntitlement, premiumToken, postJson, TEST_TOKEN_SECRET,
  type Kit,
} from './support/paidAiTestKit';

const ROOT = path.resolve(__dirname, '..');
const TSX  = path.join(ROOT, 'node_modules', '.bin', 'tsx');
const FAKE_OPENAI_KEY = 'sk-test-FAKEKEY-entitlement-0123456789abcdef';
const MARKER = 'zebraquokka';           // in every test sentence; must never reach a log

// ─── Tiny harness ─────────────────────────────────────────────────────────────

let passed = 0;
const failures: string[] = [];
function check(name: string, ok: boolean, detail = ''): void {
  if (ok) { passed++; console.log(`  ✓ ${name}`); return; }
  failures.push(`${name}${detail ? ` — ${detail}` : ''}`);
  console.log(`  ✗ ${name}${detail ? ` — ${detail}` : ''}`);
}
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
async function waitFor(cond: () => boolean, ms = 5000): Promise<boolean> {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (cond()) return true; await sleep(20); }
  return cond();
}

// ─── Fake providers ───────────────────────────────────────────────────────────

const PERFECT = {
  status: 'perfect', usedTargetWord: true, targetWordMode: 'exact',
  score: 97, grammarScore: 98, clarityScore: 96, naturalnessScore: 95, confidence: 'high',
  shortFeedbackTr: 'Doğru ve doğal bir cümle.', correctedSentence: null, naturalAlternative: null,
  issues: [], tags: [],
};
function completion(content: string = JSON.stringify(PERFECT)): string {
  return JSON.stringify({
    id: 'chatcmpl-test', object: 'chat.completion', created: 0, model: 'gpt-6-luna',
    choices: [{ index: 0, message: { role: 'assistant', content }, finish_reason: 'stop' }],
    usage: { prompt_tokens: 7400, completion_tokens: 350, total_tokens: 7750, prompt_tokens_details: { cached_tokens: 7000 } },
  });
}

type Fake = { hits: number; port: number; server: http.Server | null; held: http.ServerResponse[]; mode: 'ok' | 'hold' | 'error500' | 'error500once' | 'unusable' | 'acceptable' | 'flawed'; lastBody?: string };
const model: Fake = { hits: 0, port: 0, server: null, held: [], mode: 'ok' };
const lt:    Fake = { hits: 0, port: 0, server: null, held: [], mode: 'ok' };
const deepl: Fake = { hits: 0, port: 0, server: null, held: [], mode: 'ok' };
const mymem: Fake = { hits: 0, port: 0, server: null, held: [], mode: 'ok' };

function startFake(f: Fake, handler: (req: http.IncomingMessage, res: http.ServerResponse) => void): Promise<void> {
  return new Promise(resolve => {
    f.server = http.createServer((req, res) => {
      let body = '';
      req.on('data', d => { body += d; });
      req.on('end', () => { f.hits++; f.lastBody = body; handler(req, res); });
    });
    f.server.listen(0, '127.0.0.1', () => { f.port = (f.server!.address() as net.AddressInfo).port; resolve(); });
  });
}
function releaseModel(): void {
  for (const res of model.held.splice(0)) {
    if (!res.writableEnded) { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(completion()); }
  }
}

// ─── Real server ──────────────────────────────────────────────────────────────

interface Api { port: number; child: ChildProcess; logs: () => string; stop: () => Promise<void> }
const allLogs: string[] = [];

function freePort(): Promise<number> {
  return new Promise(resolve => {
    const s = net.createServer();
    s.listen(0, '127.0.0.1', () => { const p = (s.address() as net.AddressInfo).port; s.close(() => resolve(p)); });
  });
}

/** The environment the test server runs with (fake providers, no rate limit), plus `env`. */
function serverEnv(port: number, env: Record<string, string>): Record<string, string> {
  return {
    PATH: process.env.PATH ?? '', HOME: process.env.HOME ?? '',
    PORT: String(port),
    OPENAI_API_KEY:   FAKE_OPENAI_KEY,
    OPENAI_BASE_URL:  `http://127.0.0.1:${model.port}/v1`,
    LT_API_URL:       `http://127.0.0.1:${lt.port}/v2/check`,
    DEEPL_API_KEY:    'fake-deepl-key:fx',
    DEEPL_API_URL:    `http://127.0.0.1:${deepl.port}/v2/translate`,
    MYMEMORY_API_URL: `http://127.0.0.1:${mymem.port}/get`,
    DISABLE_RATE_LIMIT: 'true',
    ...env,
  };
}

async function startApi(env: Record<string, string>): Promise<Api> {
  const port = await freePort();
  const full = serverEnv(port, env);
  const child = spawn(TSX, [path.join(ROOT, 'server.ts')], { cwd: os.tmpdir(), env: full as NodeJS.ProcessEnv, stdio: ['ignore', 'pipe', 'pipe'] });
  let buf = '';
  child.stdout!.on('data', d => { buf += d; });
  child.stderr!.on('data', d => { buf += d; });
  if (!(await waitFor(() => buf.includes('API running') || child.exitCode !== null, 20_000)) || child.exitCode !== null) {
    child.kill('SIGKILL');
    throw new Error(`server did not start:\n${buf.slice(-2000)}`);
  }
  return {
    port, child, logs: () => buf,
    stop: () => new Promise(resolve => {
      allLogs.push(buf);
      if (child.exitCode !== null) { resolve(); return; }
      child.once('exit', () => resolve());
      child.kill('SIGTERM');
    }),
  };
}

function analysisBody(sentence: string, extra: Record<string, unknown> = {}) {
  return {
    targetWord: 'decide', sentence,
    localAnalysis: { status: 'perfect', usedTargetWord: true, targetWordMode: 'family', score: 100, confidence: 'high', issues: [] },
    ...extra,
  };
}
let sentenceN = 0;
const freshSentence = () => `She decided to adopt a ${MARKER} number ${++sentenceN} yesterday.`;

function analyze(api: Api, token: string | null, body: unknown = analysisBody(freshSentence()), headers: Record<string, string> = {}) {
  return postJson(api.port, '/api/sentence-analysis/detailed', body,
    { ...(token ? { authorization: `Bearer ${token}` } : {}), ...headers });
}

async function getJson(port: number, p: string, headers: Record<string, string> = {}) {
  const r = await fetch(`http://127.0.0.1:${port}${p}`, { headers });
  let json: any = null;
  try { json = await r.json(); } catch { /* not JSON */ }
  return { status: r.status, json, headers: r.headers };
}

// ─── U: unit tests of the new backend modules ─────────────────────────────────

async function units(kit: Kit): Promise<void> {
  console.log('\nU — units: JWS verifier, session token, entitlement policy, store, pricing');
  // Each module loads on its own, so one missing module fails only its group.
  const load = async (name: string, loader: () => Promise<any>) => {
    try { return await loader(); } catch (e) { check(`U0 module ${name} loads`, false, String(e).slice(0, 160)); return null; }
  };
  const V  = await load('apple/jwsVerifier',             () => import('../backend/apple/jwsVerifier'));
  const T  = await load('entitlement/sessionToken',      () => import('../backend/entitlement/sessionToken'));
  const P  = await load('entitlement/entitlementPolicy', () => import('../backend/entitlement/entitlementPolicy'));
  const S  = await load('store/paidAiStore',             () => import('../backend/store/paidAiStore'));
  const PR = await load('paidAi/pricing',                () => import('../backend/paidAi/pricing'));
  const G  = await load('paidAi/paidAiGate',             () => import('../backend/paidAi/paidAiGate'));
  const now = Date.now();
  const claims = { sub: '9001', dev: 'device-aaaaaaaa', env: 'Sandbox', exp: Math.floor(now / 1000) + 600 };

  // ── U1 JWS verifier ──────────────────────────────────────────────────────────
  if (V) {
    const verifier = new V.AppleJwsVerifier([kit.pki.rootDer]);
    const prodVerifier = new V.AppleJwsVerifier([V.appleRootCaDer()]);
    const tx = txPayload({ otid: '9001', expiresDate: now + 86_400_000 });
    const good = signJws(kit.pki.good, tx);
    const code = (fn: () => unknown) => { try { fn(); return 'ok'; } catch (e: any) { return e?.code ?? 'threw'; } };

    check('U1 a correctly signed transaction verifies', code(() => verifier.verify(good, now)) === 'ok');
    check('U1 the payload comes back decoded', verifier.verify(good, now).originalTransactionId === '9001');
    const [h, p, s] = good.split('.');
    const tampered = `${h}.${Buffer.from(JSON.stringify({ ...tx, expiresDate: now + 9e12 })).toString('base64url')}.${s}`;
    check('U1 K4 an edited payload is rejected (bad_signature)', code(() => verifier.verify(tampered, now)) === 'bad_signature');
    const sigBytes = Buffer.from(s, 'base64url'); sigBytes[10] ^= 0xff;
    check('U1 K4 an edited signature is rejected', code(() => verifier.verify(`${h}.${p}.${sigBytes.toString('base64url')}`, now)) === 'bad_signature');
    check('U1 K4 a chain under an untrusted root is rejected', code(() => verifier.verify(signJws(kit.pki.evil, tx), now)) === 'untrusted_root');
    check('U1 K4 the PRODUCTION verifier rejects the test chain (Apple root only)', code(() => prodVerifier.verify(good, now)) === 'untrusted_root');
    check('U1 K4 a leaf without the App Store OID is rejected', code(() => verifier.verify(signJws(kit.pki.noLeafOid, tx), now)) === 'missing_apple_oid');
    check('U1 K4 an intermediate that only claims the trusted root as issuer is rejected',
      code(() => verifier.verify(signJws(kit.pki.forgedIntermediate, tx), now)) === 'bad_chain');
    check('U1 K4 a leaf that only claims the trusted intermediate as issuer is rejected',
      code(() => verifier.verify(signJws(kit.pki.forgedLeaf, tx), now)) === 'bad_chain');
    check('U1 K4 an intermediate that is not a CA is rejected',
      code(() => verifier.verify(signJws(kit.pki.nonCaIntermediate, tx), now)) === 'bad_chain');
    check('U1 K4 a leaf that is itself a CA is rejected',
      code(() => verifier.verify(signJws(kit.pki.caLeaf, tx), now)) === 'bad_chain');
    check('U1 K4 alg "none" is rejected', code(() => verifier.verify(signJws(kit.pki.good, tx, { alg: 'none' }), now)) === 'unsupported_alg');
    check('U1 K4 alg HS256 is rejected', code(() => verifier.verify(signJws(kit.pki.good, tx, { alg: 'HS256' }), now)) === 'unsupported_alg');
    check('U1 K4 a two-certificate chain is rejected', code(() => verifier.verify(signJws(kit.pki.good, tx, { x5c: kit.pki.good.x5c.slice(0, 2) }), now)) === 'bad_chain');
    check('U1 K4 a self-supplied root in place of the intermediate is rejected',
      code(() => verifier.verify(signJws(kit.pki.good, tx, { x5c: [kit.pki.good.x5c[0], kit.pki.good.x5c[2], kit.pki.good.x5c[2]] }), now)) === 'bad_chain');
    check('U1 K4 a signedDate in the future is rejected',
      code(() => verifier.verify(signJws(kit.pki.good, { ...tx, signedDate: now + 3_600_000 }), now)) === 'malformed');
    check('U1 K4 a signedDate before the certificates existed is rejected',
      code(() => verifier.verify(signJws(kit.pki.good, { ...tx, signedDate: now - 5 * 365 * 86_400_000 }), now)) === 'cert_not_valid_at_signed_date');
    check('U1 K4 garbage is rejected', ['x', '', 'a.b', 'a.b.c', null, 42].every(j => code(() => verifier.verify(j, now)) === 'malformed'));
    check('U1 the embedded Apple root matches its pinned fingerprint', code(() => V.appleRootCaDer()) === 'ok');
  }

  // ── U2 session token ─────────────────────────────────────────────────────────
  if (T) {
    const tok = T.issueSessionToken(TEST_TOKEN_SECRET, claims, now);
    check('U2 a session token round-trips', T.verifySessionToken(TEST_TOKEN_SECRET, tok, now)?.sub === '9001');
    check('U2 K3 another secret rejects it', T.verifySessionToken('another-secret-0123456789-0123456789-xx', tok, now) === null);
    const [tp, tpay, tsig] = tok.split('.');
    const forged = `${tp}.${Buffer.from(JSON.stringify({ ...claims, sub: '9002' })).toString('base64url')}.${tsig}`;
    check('U2 K3 a token re-pointed at another subscription is rejected', T.verifySessionToken(TEST_TOKEN_SECRET, forged, now) === null);
    check('U2 an expired token is rejected', T.verifySessionToken(TEST_TOKEN_SECRET, tok, now + 601_000) === null);
    check('U2 garbage tokens are rejected', ['', 'ws1', 'ws1.x.y', `${tp}.${tpay}`, 'Bearer x'].every(t => T.verifySessionToken(TEST_TOKEN_SECRET, t, now) === null));
    // A 32-byte HMAC is 43 base64url characters; the last one carries 2 unused
    // bits.  A lenient decoder maps four spellings to the same bytes, so a
    // token would have four valid string forms.  Only the canonical one counts.
    const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
    const variants = [1, 2, 3].map(x => `${tp}.${tpay}.${tsig.slice(0, -1)}${B64[B64.indexOf(tsig.slice(-1)) ^ x]}`);
    check('U2 a non-canonical spelling of a valid signature is rejected',
      variants.every(t => T.verifySessionToken(TEST_TOKEN_SECRET, t, now) === null),
      variants.map(t => T.verifySessionToken(TEST_TOKEN_SECRET, t, now) === null).join(','));
  }

  // ── U3 entitlement policy ────────────────────────────────────────────────────
  if (P) {
    const rec = (o: any) => ({ originalTransactionId: '1', environment: 'Production', productId: MONTHLY,
      expiresAt: now + 1000, graceExpiresAt: null, revokedAt: null, autoRenew: true, status: 1, source: 'api', signedAt: now, updatedAt: now, ...o });
    const ev = (o: any, envs = ['Production']) => P.evaluateEntitlement(rec(o), now, envs);
    check('U3 K10 active subscription → active', ev({}).active === true);
    check('U3 K9 auto-renew off but paid period running → active', ev({ autoRenew: false }).active === true);
    check('U3 K7 period ended → expired', ev({ expiresAt: now - 1 }).reason === 'expired' && ev({ expiresAt: now - 1 }).active === false);
    check('U3 K7 Apple status 2 → expired even with a later expiresAt', ev({ status: 2 }).active === false);
    check('U3 K8 revoked (refund) → inactive', ev({ revokedAt: now - 5 }).reason === 'revoked');
    check('U3 K8 Apple status 5 → inactive', ev({ status: 5 }).active === false);
    check('U3 grace period (status 4) before its end → active', ev({ status: 4, expiresAt: now - 10, graceExpiresAt: now + 1000 }).active === true);
    check('U3 grace period after its end → inactive', ev({ status: 4, expiresAt: now - 10, graceExpiresAt: now - 1 }).active === false);
    check('U3 billing retry without grace (status 3) → inactive', ev({ status: 3, expiresAt: now - 10 }).active === false);
    check('U3 K19 Sandbox entitlement where only Production is allowed → inactive', ev({ environment: 'Sandbox' }).reason === 'environment_not_allowed');
    const H = 3600_000;
    check('U3 Apple outage: a record Apple confirmed 71 h ago may still be used', P.usableDuringAppleOutage(rec({ updatedAt: now - 71 * H }), now) === true);
    check('U3 Apple outage: a record older than 72 h may not', P.usableDuringAppleOutage(rec({ updatedAt: now - 73 * H }), now) === false);
    check('U3 Apple outage: a record from the device\'s JWS alone may not', P.usableDuringAppleOutage(rec({ source: 'jws' }), now) === false);
    check('U3 Apple outage: no record → no', P.usableDuringAppleOutage(null, now) === false);
  }

  // ── U4 persistent store ──────────────────────────────────────────────────────
  if (S) {
    const dbFile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ws-store-unit-')), 'u.db');
    const a = S.openPaidAiStore(dbFile);
    const b = S.openPaidAiStore(dbFile);           // a second connection = a second process
    const base = { subject: 'sub:1:sentence-analysis', day: '2026-12-02', limit: 3, dailyPeriod: 'd:2026-12-02', monthlyPeriod: 'm:2026-12',
      estimateMicroUsd: 4000, dailyBudgetMicroUsd: 1_000_000, monthlyBudgetMicroUsd: 10_000_000, dedupeKey: null, now };
    const kinds = [a, b, a, b, a].map(st => st.reserve(base).kind);
    check('U4 K12 two connections never admit more than the limit', JSON.stringify(kinds) === JSON.stringify(['reserved', 'reserved', 'reserved', 'quota', 'quota']), JSON.stringify(kinds));
    check('U4 usage counts the admitted calls', a.usage(base.subject, base.day) === 3);
    const r1 = a.reserve({ ...base, subject: 'sub:2:sentence-analysis' });
    a.settle(r1.id, { userCharged: false, actualMicroUsd: 2500, result: null });
    check('U4 a failed call refunds the user', a.usage('sub:2:sentence-analysis', base.day) === 0);
    check('U4 …but keeps the provider cost in the global spend', a.spend('d:2026-12-02') === 3 * 4000 + 2500, String(a.spend('d:2026-12-02')));
    const r2 = a.reserve({ ...base, subject: 'sub:3:sentence-analysis' });
    a.cancel(r2.id);
    check('U4 a cancelled reservation (no call made) refunds user and budget', a.usage('sub:3:sentence-analysis', base.day) === 0 && a.spend('d:2026-12-02') === 3 * 4000 + 2500);
    const tight = { ...base, subject: 'sub:4:sentence-analysis', dailyBudgetMicroUsd: a.spend('d:2026-12-02') + 3999 };
    check('U4 K15 the daily USD budget refuses the call that would cross it', a.reserve(tight).kind === 'budget');
    check('U4 K15 a zero budget refuses everything', a.reserve({ ...base, subject: 'sub:5:x', dailyBudgetMicroUsd: 0 }).kind === 'budget');
    check('U4 the monthly budget is enforced too', a.reserve({ ...base, subject: 'sub:6:x', monthlyBudgetMicroUsd: 1 }).kind === 'budget');
    const d1 = a.reserve({ ...base, subject: 'sub:7:x', dedupeKey: 'k1' });
    check('U4 K16 a duplicate while the first is running is "in progress"', a.reserve({ ...base, subject: 'sub:7:x', dedupeKey: 'k1' }).kind === 'in_progress');
    a.settle(d1.id, { userCharged: true, actualMicroUsd: 300, result: '{"ok":1}' });
    const dup = a.reserve({ ...base, subject: 'sub:7:x', dedupeKey: 'k1' });
    check('U4 K16 a completed duplicate returns the stored result without charging', dup.kind === 'cached' && dup.result === '{"ok":1}' && a.usage('sub:7:x', base.day) === 1);
    const stale = a.reserve({ ...base, subject: 'sub:8:x', dedupeKey: 'k2' });
    void stale;
    check('U4 a stale "in progress" record (crashed request) is taken over after its timeout',
      a.reserve({ ...base, subject: 'sub:8:x', dedupeKey: 'k2', now: now + 5 * 60_000 }).kind === 'reserved');
    const ent = (o: any) => ({ originalTransactionId: '777', environment: 'Production', productId: MONTHLY, expiresAt: now + 9e6,
      graceExpiresAt: null, revokedAt: null, autoRenew: true, status: 1, source: 'api', signedAt: now, updatedAt: now, ...o });
    a.upsertEntitlement(ent({ revokedAt: now, status: 5, source: 'notification', signedAt: now + 10 }));
    const olderApplied = a.upsertEntitlement(ent({ signedAt: now + 5 }));
    check('U4 K8 older App Store data arriving late cannot undo a newer refund', olderApplied === false && a.getEntitlement('777')?.revokedAt === now);
    check('U4 newer App Store data replaces older', a.upsertEntitlement(ent({ signedAt: now + 20 })) === true && a.getEntitlement('777')?.revokedAt === null);
    a.close(); b.close();
    const c = S.openPaidAiStore(dbFile);
    check('U4 K13 counters survive closing and reopening the database', c.usage(base.subject, base.day) === 3 && c.spend('d:2026-12-02') > 0);
    check('U4 notification ids are processed once', c.markNotification('n-1', now) === true && c.markNotification('n-1', now) === false);
    let threw = false;
    try {
      c.applyNotificationOnce('n-2', now, () => {
        c.upsertEntitlement(ent({ originalTransactionId: '778' }));
        throw new Error('apply failed');
      });
    } catch { threw = true; }
    check('U4 L4 a failing apply rolls back its mark and its writes together', threw && c.getEntitlement('778') === null &&
      c.applyNotificationOnce('n-2', now, () => { c.upsertEntitlement(ent({ originalTransactionId: '778' })); }) === true &&
      c.getEntitlement('778') !== null);
    let ranAgain = false;
    check('U4 L4 a notification already applied does not run again', c.applyNotificationOnce('n-2', now, () => { ranAgain = true; }) === false && !ranAgain);
    // Privacy: a stored analysis result may outlive its hour only until the
    // next prune — and a prune must not need a new paid request to happen.
    const storedResults = () => {
      const { DatabaseSync } = require('node:sqlite');
      const db = new DatabaseSync(dbFile);
      const n = Number((db.prepare('SELECT COUNT(*) AS n FROM reservations WHERE result IS NOT NULL').get() as any).n);
      db.close();
      return n;
    };
    const resultsBefore = storedResults();
    c.prune(now + 61 * 60_000);
    const resultsAfter = storedResults();
    check('U4 a stored analysis result older than an hour is deleted by a prune on its own (no new request needed)',
      resultsBefore === 1 && resultsAfter === 0, `${resultsBefore} → ${resultsAfter}`);
    c.close();
    let opened = false;
    try { S.openPaidAiStore(path.join(os.tmpdir(), 'ws-no-such-dir-' + Date.now(), 'x', 'y.db')); opened = true; } catch { /* expected */ }
    check('U4 K14 an unopenable database path throws (caller fails closed)', !opened);
  }

  // ── U4b quota race between processes ─────────────────────────────────────────
  // In one Node process every reservation is synchronous, so only separate
  // processes really contend for the SQLite lock (BEGIN IMMEDIATE).
  if (S) {
    const raceDb = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ws-race-')), 'race.db');
    S.openPaidAiStore(raceDb).close();                       // schema first
    const worker = path.join(ROOT, 'scripts', 'support', 'storeRaceWorker.ts');
    const startAt = String(Date.now() + 3000);          // all four start together
    const runs = await Promise.all(Array.from({ length: 4 }, () => new Promise<any>(resolve => {
      const c = spawn(TSX, [worker, raceDb, '1500', '3000', startAt], { stdio: ['ignore', 'pipe', 'ignore'] });
      let out = '';
      c.stdout!.on('data', d => { out += d; });
      c.on('exit', () => { try { resolve(JSON.parse(out)); } catch { resolve({ reserved: 0, refused: 0, errors: -1 }); } });
    })));
    const total = runs.reduce((acc, r) => ({ reserved: acc.reserved + r.reserved, refused: acc.refused + r.refused, errors: acc.errors + Math.abs(r.errors) }),
      { reserved: 0, refused: 0, errors: 0 });
    const db = S.openPaidAiStore(raceDb);
    const used = db.usage('sub:race:sentence-analysis', '2026-12-02');
    db.close();
    check('U4b K12 4 processes × 1500 simultaneous attempts on a limit of 3000 → exactly 3000 admitted, no errors',
      total.reserved === 3000 && total.refused === 3000 && total.errors === 0 && used === 3000, `${JSON.stringify(total)} used=${used}`);
  }

  // ── U5 pricing ───────────────────────────────────────────────────────────────
  if (PR) {
    check('U5 a worst-case estimate exists for gpt-6-luna and covers one retry', (PR.worstCaseMicroUsd('gpt-6-luna') ?? 0) >= 3000);
    check('U5 an unknown model has no price (paid calls refused)', PR.worstCaseMicroUsd('gpt-unknown-9') === null);
    // A different (pricier) variant must not inherit a cheaper model's price
    // by prefix — that would under-book the global budget.
    check('U5 a model variant is not priced by prefix (gpt-6-luna-pro, gpt-4o-mini-tts)',
      PR.worstCaseMicroUsd('gpt-6-luna-pro') === null && PR.worstCaseMicroUsd('gpt-4o-mini-tts') === null);
    check('U5 a dated snapshot of a priced model is priced', PR.worstCaseMicroUsd('gpt-6-luna-2026-11-20') !== null &&
      PR.worstCaseMicroUsd('gpt-4o-mini-2024-07-18') !== null);
    const act = PR.actualMicroUsd('gpt-6-luna', { prompt_tokens: 7400, completion_tokens: 350, prompt_tokens_details: { cached_tokens: 7000 } });
    check('U5 actual cost uses cached/uncached input and output prices', act === Math.ceil(400 * 0.10 + 7000 * 0.01 + 350 * 0.50), String(act));
  }

  // ── U6 the gate fails closed when the store throws ───────────────────────────
  if (G && T) {
    const throwing = new Proxy({}, { get: () => () => { throw new Error('disk gone'); } });
    const deps = (store: unknown) => ({
      store, tokenSecret: TEST_TOKEN_SECRET, now: () => now, allowedEnvironments: ['Production', 'Sandbox'],
      limits: { 'sentence-analysis': 50, translation: 200 }, dailyBudgetMicroUsd: 1_000_000, monthlyBudgetMicroUsd: 10_000_000,
      sandboxLimits: { 'sentence-analysis': 10, translation: 200 }, sandboxDailyBudgetMicroUsd: 250_000, sandboxMonthlyBudgetMicroUsd: 3_000_000,
      unavailableReason: null,
    });
    const tok6 = T.issueSessionToken(TEST_TOKEN_SECRET, claims, now);
    const call = (store: unknown, authorization: string) => G.authorizePaidCall(deps(store),
      { authorization, feature: G.FEATURES.sentenceAnalysis, dedupeMaterial: 'x', estimateMicroUsd: 4000 });
    const out = call(throwing, `Bearer ${tok6}`);
    check('U6 K14 a store failure at request time refuses the call (503 store_unavailable)',
      out.ok === false && out.status === 503 && out.body?.code === 'store_unavailable', JSON.stringify(out));
    const noStore = call(null, `Bearer ${tok6}`);
    check('U6 K14 no store at all refuses the call (503)', noStore.ok === false && noStore.status === 503);
    const unpriced = G.authorizePaidCall(deps(throwing), { authorization: `Bearer ${tok6}`, feature: G.FEATURES.sentenceAnalysis, dedupeMaterial: 'x', estimateMicroUsd: null });
    check('U6 an unpriced call is refused before the store is touched (503)', unpriced.ok === false && unpriced.status === 503 && unpriced.body?.code === 'paid_ai_unavailable');
    const okStore = S ? S.openPaidAiStore(path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ws-gate-')), 'g.db')) : null;
    const off = G.authorizePaidCall({ ...deps(okStore), unavailableReason: 'APPLE_APP_APPLE_ID is not set.' },
      { authorization: `Bearer ${tok6}`, feature: G.FEATURES.sentenceAnalysis, dedupeMaterial: 'x', estimateMicroUsd: 4000 });
    check('U6 K14 paid features configured off → 503 even with a working store', off.ok === false && off.status === 503 && off.body?.code === 'paid_ai_unavailable');
    okStore?.close();
    const anon = call(throwing, '');
    check('U6 K2 no credential → 401 before anything else', anon.ok === false && anon.status === 401 && anon.body?.code === 'auth_required');
  }
}

// ─── S80: the paywall's yearly saving comes only from real store prices ────────

async function savingsUnits(): Promise<void> {
  console.log('\nS80 — yearly saving is computed only from real store prices');
  let P: any;
  try { P = await import('../src/utils/planSavings'); } catch (e) { check('S80 planSavings loads', false, String(e).slice(0, 160)); return; }
  const f = P.yearlySavingsPercent as (m: unknown, y: unknown) => number | null;
  const TRY = (price: number | null) => ({ price, currency: 'TRY' });
  check('S80a real prices in one currency → floor of the saving', f(TRY(39.99), TRY(299.99)) === 37, String(f(TRY(39.99), TRY(299.99))));
  check('S80b rounds down, never up (15.8 % → 15)', f(TRY(10), TRY(101)) === 15, String(f(TRY(10), TRY(101))));
  check('S80c different currencies → no claim', f(TRY(39.99), { price: 9.99, currency: 'USD' }) === null);
  check('S80d a missing numeric price → no claim', f(TRY(null), TRY(299.99)) === null && f(TRY(39.99), TRY(null)) === null);
  check('S80e a missing product or currency → no claim', f(undefined, TRY(299.99)) === null && f({ price: 39.99, currency: null }, { price: 299.99, currency: null }) === null);
  check('S80f yearly not cheaper than 12 × monthly → no claim', f(TRY(39.99), TRY(479.88)) === null && f(TRY(10), TRY(130)) === null);
  check('S80g a saving under 1 % → no claim', f(TRY(10), TRY(119.5)) === null);
}

// ─── U7: environment rules (strict vs test mode) ───────────────────────────────

async function envUnits(): Promise<void> {
  console.log('\nU7 — environment rules');
  let E: any;
  try { E = await import('../backend/env'); } catch (e) { check('U7 env module loads', false, String(e).slice(0, 160)); return; }
  const keys = ['NODE_ENV', 'RAILWAY_ENVIRONMENT_NAME', 'RAILWAY_PROJECT_ID', 'RAILWAY_VOLUME_MOUNT_PATH', 'APPLE_ALLOWED_ENVIRONMENTS',
    'APPLE_TEST_ROOT_CA_FILE', 'APPLE_API_BASE_URL', 'PAID_AI_DB_PATH', 'APPLE_APP_APPLE_ID', 'ENTITLEMENT_TOKEN_SECRET',
    'APPLE_IAP_KEY_ID', 'APPLE_IAP_ISSUER_ID', 'APPLE_IAP_PRIVATE_KEY', 'AI_DAILY_BUDGET_USD', 'PREMIUM_DAILY_AI_ANALYSES',
    'DEEPL_API_URL', 'MYMEMORY_API_URL'];
  const saved = Object.fromEntries(keys.map(k => [k, process.env[k]]));
  const cfg = (vars: Record<string, string>, nodeEnv: string) => {
    for (const k of keys) delete process.env[k];
    Object.assign(process.env, vars);
    try { return E.readPaidAiConfig(nodeEnv, nodeEnv === 'production', []); }
    finally { for (const k of keys) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; } }
  };
  const prod = cfg({}, 'production');
  check('U7 K19 production: only Production purchases grant Premium by default', JSON.stringify(prod.allowedEnvironments) === '["Production"]');
  check('U7 production without Apple credentials / secret / database → paid features off',
    prod.disabledReasons.length >= 3 && prod.strict === true, JSON.stringify(prod.disabledReasons));
  // Single cause: everything else is set, so only the missing credentials can turn it off.
  const onlyCreds = cfg({ APPLE_APP_APPLE_ID: '1234567890', ENTITLEMENT_TOKEN_SECRET: 'u7-secret-'.repeat(5),
    PAID_AI_DB_PATH: path.join(os.tmpdir(), 'ws-u7-creds.db') }, 'production');
  check('U7 production with everything but the App Store Server API credentials → off for exactly that reason',
    onlyCreds.disabledReasons.length === 1 && /APPLE_IAP_KEY_ID/.test(onlyCreds.disabledReasons[0]), JSON.stringify(onlyCreds.disabledReasons));
  const rail = cfg({ RAILWAY_PROJECT_ID: 'p', APPLE_TEST_ROOT_CA_FILE: '/tmp/x.pem', APPLE_API_BASE_URL: 'http://127.0.0.1:1' }, 'test');
  check('U7 on Railway NODE_ENV=test is still strict and not test mode', rail.strict === true && rail.testMode === false);
  check('U7 on Railway the test knobs are dropped', rail.testRootCaFile === null && rail.appleApiBaseUrl === null);
  check('U7 on Railway Sandbox is not allowed by default', JSON.stringify(rail.allowedEnvironments) === '["Production"]');
  const noVol = cfg({ RAILWAY_ENVIRONMENT_NAME: 'production' }, 'production');
  check('U7 on Railway without a volume → paid features off (no ephemeral database)', noVol.dbPath === null && noVol.disabledReasons.some((r: string) => /volume/i.test(r)));
  const local = cfg({ APPLE_API_BASE_URL: 'https://evil.example.com' }, 'test');
  check('U7 test mode: a non-loopback Apple API override is refused', local.testMode === true && local.appleApiBaseUrl === null);
  // Translation provider overrides: a copied .env must not send the DeepL key
  // to another host in production.
  const trVars = { DEEPL_API_URL: 'http://127.0.0.1:9/v2/translate', MYMEMORY_API_URL: 'http://127.0.0.1:9/get' };
  const trProd = cfg(trVars, 'production');
  check('U7 production ignores the translation provider URL overrides', trProd.deeplApiUrl === null && trProd.myMemoryApiUrl === null,
    `${trProd.deeplApiUrl} ${trProd.myMemoryApiUrl}`);
  const trRail = cfg({ ...trVars, RAILWAY_PROJECT_ID: 'p' }, 'test');
  check('U7 on Railway the translation provider URL overrides are dropped', trRail.deeplApiUrl === null && trRail.myMemoryApiUrl === null);
  const trTest = cfg(trVars, 'test');
  check('U7 test mode honours loopback translation provider URLs', trTest.deeplApiUrl === trVars.DEEPL_API_URL && trTest.myMemoryApiUrl === trVars.MYMEMORY_API_URL,
    `${trTest.deeplApiUrl} ${trTest.myMemoryApiUrl}`);
  check('U7 test mode refuses a non-loopback translation provider URL',
    cfg({ DEEPL_API_URL: 'https://evil.example.com/v2/translate' }, 'test').deeplApiUrl === null);
  check('U7 an invalid USD budget fails closed (0)', cfg({ AI_DAILY_BUDGET_USD: 'off' }, 'test').dailyBudgetMicroUsd === 0);
  check('U7 an invalid Premium quota fails closed (0)', cfg({ PREMIUM_DAILY_AI_ANALYSES: 'lots' }, 'test').premiumDailyAnalyses === 0);
  check('U7 the Premium quota defaults to 50', cfg({}, 'test').premiumDailyAnalyses === 50);
}

// ─── H: HTTP scenarios against the real server (test mode) ───────────────────

async function httpScenarios(kit: Kit): Promise<void> {
  console.log('\nH — HTTP, server.ts in test mode (fake Apple API, test PKI)');
  const api = await startApi(kit.env({ PREMIUM_DAILY_AI_ANALYSES: '3', APPLE_ALLOWED_ENVIRONMENTS: 'Production,Sandbox' }));
  try {
    // K1/K2 anonymous and Free
    model.hits = 0;
    const anon = await analyze(api, null);
    check('K2 anonymous analysis → 401', anon.status === 401, `${anon.status}`);
    const freeVerify = await verifyEntitlement(api.port, 'install-free', []);
    check('K1 verify with no transactions (Free user) → 400, no token', freeVerify.status === 400 && !freeVerify.json?.token);
    const expiredSub = { status: 2, tx: txPayload({ otid: '2001', expiresDate: Date.now() - 1000 }), renewal: renewalPayload({ otid: '2001', autoRenewStatus: 0 }) };
    kit.apple.set(expiredSub);
    const freeV = await verifyEntitlement(api.port, 'install-free', [signJws(kit.pki.good, expiredSub.tx)]);
    check('K1/K7 a lapsed subscriber is Free: premium false, no token', freeV.status === 200 && freeV.json?.premium === false && !freeV.json?.token, JSON.stringify(freeV.json));
    check('K1/K2 no model call for anonymous or Free', model.hits === 0, `${model.hits}`);

    // K3 fake Premium state
    const fakes: Array<[string, Record<string, string>, unknown]> = [
      ['body isPremium:true', {}, analysisBody(freshSentence(), { isPremium: true, premium: true, entitlement: 'premium' })],
      ['X-Premium header', { 'x-premium': 'true', 'x-is-premium': '1' }, undefined],
      ['random bearer', { authorization: 'Bearer ' + 'a'.repeat(80) }, undefined],
      ['forged token (wrong secret)', { authorization: 'Bearer ws1.eyJzdWIiOiIxIn0.c2ln' }, undefined],
      ['bare transaction id as bearer', { authorization: 'Bearer 2000000123456789' }, undefined],
    ];
    model.hits = 0;
    for (const [name, headers, body] of fakes) {
      const r = await analyze(api, null, body ?? analysisBody(freshSentence()), headers);
      check(`K3 ${name} → 401`, r.status === 401, `${r.status}`);
    }
    check('K3 no model call for any fake Premium claim', model.hits === 0, `${model.hits}`);

    // K4/K5 signature and claims.  Apple reports an ACTIVE subscription for
    // these ids, so the only thing that can refuse them is the check under test.
    activeSub(kit, '3001');
    const t = (o: any) => txPayload({ otid: '3001', expiresDate: Date.now() + 86_400_000, ...o });
    const v4 = async (name: string, jws: string) => {
      const r = await verifyEntitlement(api.port, 'install-k4', [jws]);
      check(name, r.status === 200 && r.json?.premium === false && r.json?.reason === 'invalid_transaction' && !r.json?.token,
        `${r.status} ${JSON.stringify(r.json)}`);
    };
    const control = await verifyEntitlement(api.port, 'install-k4', [signJws(kit.pki.good, t({}))]);
    check('K4/K5 control: the same transaction, untampered → premium', control.json?.premium === true, JSON.stringify(control.json));
    await v4('K4 untrusted chain → premium false', signJws(kit.pki.evil, t({})));
    const goodK4 = signJws(kit.pki.good, t({}));
    const [hh, , ss] = goodK4.split('.');
    await v4('K4 edited payload → premium false', `${hh}.${Buffer.from(JSON.stringify(t({ expiresDate: 9e12 }))).toString('base64url')}.${ss}`);
    await v4('K4 leaf without App Store OID → premium false', signJws(kit.pki.noLeafOid, t({})));
    await v4('K5 wrong product id → premium false', signJws(kit.pki.good, t({ productId: 'com.other.app.gold' })));
    await v4('K5 wrong bundle id → premium false', signJws(kit.pki.good, t({ bundleId: 'com.attacker.app' })));
    await v4('K5 non-subscription purchase type → premium false', signJws(kit.pki.good, t({ type: 'Consumable' })));
    await v4('K5 unknown environment → premium false', signJws(kit.pki.good, t({ environment: 'Xcode' })));

    // K10 valid Premium within quota
    model.hits = 0;
    const tokA = await premiumToken(kit, api.port, '4001', 'install-A1');
    const ok = await analyze(api, tokA);
    check('K10 Premium analysis → 200, verified, one model call', ok.status === 200 && ok.json?.verified === true && model.hits === 1, `${ok.status} hits=${model.hits}`);
    const st = await getJson(api.port, '/api/entitlement/status', { authorization: `Bearer ${tokA}` });
    check('K10 status shows remaining quota and reset time', st.status === 200 && st.json?.premium === true &&
      st.json?.quota?.sentenceAnalysis?.used === 1 && st.json.quota.sentenceAnalysis.limit === 3 && typeof st.json.quota.sentenceAnalysis.resetAt === 'string',
      JSON.stringify(st.json));

    // K16 duplicate
    model.hits = 0;
    const dupBody = analysisBody(freshSentence());
    const d1 = await analyze(api, tokA, dupBody);
    const d2 = await analyze(api, tokA, dupBody);
    check('K16 the same request twice → one model call, same result', d1.status === 200 && d2.status === 200 && model.hits === 1 &&
      JSON.stringify(d1.json) === JSON.stringify(d2.json), `hits=${model.hits}`);
    const st2 = await getJson(api.port, '/api/entitlement/status', { authorization: `Bearer ${tokA}` });
    check('K16 the duplicate used no quota', st2.json?.quota?.sentenceAnalysis?.used === 2, JSON.stringify(st2.json?.quota));

    // K11 quota exhausted
    model.hits = 0;
    const q3 = await analyze(api, tokA);
    const q4 = await analyze(api, tokA);
    check('K11 the third analysis is admitted, the fourth refused with 429 quota_exhausted', q3.status === 200 && q4.status === 429 && q4.json?.code === 'quota_exhausted' &&
      typeof q4.json?.resetAt === 'string', `${q3.status} ${q4.status} ${JSON.stringify(q4.json)}`);
    check('K11 no model call once the quota is spent', model.hits === 1, `${model.hits}`);

    // K12 parallel requests
    model.hits = 0; model.mode = 'hold';
    const tokP = await premiumToken(kit, api.port, '4002', 'install-P');
    const par = Array.from({ length: 8 }, () => analyze(api, tokP));
    await waitFor(() => model.hits >= 3, 5000);
    await sleep(300);
    const hitsWhileHeld = model.hits;
    model.mode = 'ok'; releaseModel();
    const parRes = await Promise.all(par);
    const admitted = parRes.filter(r => r.status === 200).length;
    check('K12 8 parallel requests on a quota of 3 → exactly 3 model calls', hitsWhileHeld === 3 && model.hits === 3 && admitted === 3,
      `held=${hitsWhileHeld} hits=${model.hits} admitted=${admitted} statuses=${parRes.map(r => r.status).join(',')}`);

    // K16 a duplicate while the first is still running → 409, still one call
    model.hits = 0; model.mode = 'hold';
    const tokD = await premiumToken(kit, api.port, '4003', 'install-D');
    const sameBody = analysisBody(freshSentence());
    const first = analyze(api, tokD, sameBody);
    await waitFor(() => model.hits >= 1, 5000);
    const second = await analyze(api, tokD, sameBody);
    model.mode = 'ok'; releaseModel();
    const firstRes = await first;
    check('K16 a duplicate sent while the first is running → 409 analysis_in_progress, one model call',
      second.status === 409 && second.json?.code === 'analysis_in_progress' && firstRes.status === 200 && model.hits === 1,
      `${second.status} ${JSON.stringify(second.json)} first=${firstRes.status} hits=${model.hits}`);

    // A provider failure gives the learner a fallback and the quota unit back
    model.mode = 'error500';
    const fb = await analyze(api, tokD);
    model.mode = 'ok';
    const stD = await getJson(api.port, '/api/entitlement/status', { authorization: `Bearer ${tokD}` });
    check('Provider failure → fallback (verified false) and the quota unit is given back',
      fb.status === 200 && fb.json?.verified === false && stD.json?.quota?.sentenceAnalysis?.used === 1,
      `${fb.status} verified=${fb.json?.verified} used=${stD.json?.quota?.sentenceAnalysis?.used}`);

    // ...but a completion the provider billed is charged even when its content
    // is unusable: otherwise steering the model into the fallback spends the
    // shared global budget without ever using up a subscription's quota.
    model.mode = 'unusable';
    const fbU = await analyze(api, tokD);
    model.mode = 'ok';
    const stU = await getJson(api.port, '/api/entitlement/status', { authorization: `Bearer ${tokD}` });
    check('A billed but unusable completion → fallback (verified false) and the quota unit is charged',
      fbU.status === 200 && fbU.json?.verified === false && stU.json?.quota?.sentenceAnalysis?.used === 2,
      `${fbU.status} verified=${fbU.json?.verified} used=${stU.json?.quota?.sentenceAnalysis?.used}`);

    // K6 ownership: device binding, bare ids
    const sigAt = tokA.lastIndexOf('.') + 1;   // first signature character: all 6 bits significant
    const reuse = await analyze(api, tokA.slice(0, sigAt) + (tokA[sigAt] === 'A' ? 'B' : 'A') + tokA.slice(sigAt + 1));
    check('K6 a token with a flipped byte → 401', reuse.status === 401);
    const bare = await postJson(api.port, '/api/entitlement/verify', { installId: 'install-x', transactions: ['2000000123456789'] });
    check('K6 a bare transaction id is not proof of purchase → premium false', bare.status === 200 && bare.json?.premium === false, JSON.stringify(bare.json));
    const bodyClaim = await postJson(api.port, '/api/entitlement/verify', { installId: 'install-x', transactions: [], originalTransactionId: '4001' });
    check('K6 a claimed originalTransactionId without signed data → no token', !bodyClaim.json?.token);

    // K18 restore: second device, expired + active transactions
    const exp2 = txPayload({ otid: '4001', tid: '40010', expiresDate: Date.now() - 40 * 86_400_000 });
    const subA = activeSub(kit, '4001');
    const restore = await verifyEntitlement(api.port, 'install-A2', [signJws(kit.pki.good, exp2), signJws(kit.pki.good, subA.tx)]);
    check('K18 restore on a second device with old + current transactions → premium', restore.json?.premium === true && typeof restore.json?.token === 'string', JSON.stringify(restore.json));
    const sA1 = await getJson(api.port, '/api/entitlement/status', { authorization: `Bearer ${tokA}` });
    check('K18 the first device keeps working (same subscription, same quota)', sA1.status === 200 && sA1.json?.quota?.sentenceAnalysis?.used === 3, `${sA1.status} ${JSON.stringify(sA1.json?.quota)}`);

    // K6 device cap: a 6th..7th device evicts the oldest, never blocks the new one
    for (let i = 3; i <= 7; i++) {
      const r = await verifyEntitlement(api.port, `install-A${i}`, [signJws(kit.pki.good, subA.tx)]);
      if (r.json?.premium !== true) check(`K6 device ${i} is admitted`, false, JSON.stringify(r.json));
    }
    const evicted = await getJson(api.port, '/api/entitlement/status', { authorization: `Bearer ${tokA}` });
    check('K6 beyond 5 devices the least recently verified one is signed out (401)', evicted.status === 401 && evicted.json?.code === 'device_not_registered', `${evicted.status} ${JSON.stringify(evicted.json)}`);

    // K9 auto-renew off within the paid period
    const off = activeSub(kit, '5001', { autoRenew: 0 });
    const vOff = await verifyEntitlement(api.port, 'install-5001', [signJws(kit.pki.good, off.tx)]);
    check('K9 auto-renew off, period running → premium, autoRenew false', vOff.json?.premium === true && vOff.json?.entitlement?.autoRenew === false, JSON.stringify(vOff.json));

    // Grace period
    const grace = { status: 4, tx: txPayload({ otid: '5002', expiresDate: Date.now() - 3600_000 }), renewal: renewalPayload({ otid: '5002', gracePeriodExpiresDate: Date.now() + 3 * 86_400_000 }) };
    kit.apple.set(grace);
    const vG = await verifyEntitlement(api.port, 'install-5002', [signJws(kit.pki.good, grace.tx)]);
    check('Grace period recognised by Apple → premium, inGracePeriod', vG.json?.premium === true && vG.json?.entitlement?.inGracePeriod === true, JSON.stringify(vG.json));
    const retry = { status: 3, tx: txPayload({ otid: '5003', expiresDate: Date.now() - 3600_000 }), renewal: renewalPayload({ otid: '5003' }) };
    kit.apple.set(retry);
    const vR = await verifyEntitlement(api.port, 'install-5003', [signJws(kit.pki.good, retry.tx)]);
    check('Billing retry without grace → premium false', vR.json?.premium === false, JSON.stringify(vR.json));

    // K7 expiry after a token was issued: the server, not the token, decides
    model.hits = 0;
    const tokE = await premiumToken(kit, api.port, '6001', 'install-E');
    const expired = { status: 2, tx: txPayload({ otid: '6001', expiresDate: Date.now() - 1000 }), renewal: renewalPayload({ otid: '6001', autoRenewStatus: 0 }) };
    kit.apple.set(expired);
    // Apple's answer changes with no newer transaction on the device: seen once
    // the M3 reuse window (60 s) has passed since Apple's previous answer.
    writeDb(kit.dbPath, `UPDATE entitlements SET updated_at = updated_at - 61000 WHERE otid = '6001'`);
    const reV = await verifyEntitlement(api.port, 'install-E', [signJws(kit.pki.good, expired.tx)]);
    const aE = await analyze(api, tokE);
    check('K7 expiry seen on re-verify → the old token is refused (402), no model call', reV.json?.premium === false && aE.status === 402 &&
      aE.json?.code === 'entitlement_inactive' && model.hits === 0, `${aE.status} ${JSON.stringify(aE.json)} hits=${model.hits}`);

    // K8 refund via App Store Server Notification
    model.hits = 0;
    const tokR = await premiumToken(kit, api.port, '7001', 'install-R');
    const refundTx = txPayload({ otid: '7001', expiresDate: Date.now() + 20 * 86_400_000, revocationDate: Date.now() - 1000 });
    const note = (uuid: string, type: string, txp: any) => signJws(kit.pki.good, {
      notificationType: type, notificationUUID: uuid, version: '2.0', signedDate: Date.now(),
      data: { bundleId: TEST_BUNDLE_ID, environment: 'Production', signedTransactionInfo: signJws(kit.pki.good, txp),
        signedRenewalInfo: signJws(kit.pki.good, renewalPayload({ otid: '7001' })), status: 5 },
    });
    const n1 = await postJson(api.port, '/api/apple/notifications', { signedPayload: note('uuid-refund-1', 'REFUND', refundTx) });
    const aR = await analyze(api, tokR);
    check('K8 REFUND notification → access removed at once (402), no model call', n1.status === 200 && aR.status === 402 && model.hits === 0, `${n1.status} ${aR.status}`);
    const nBad = await postJson(api.port, '/api/apple/notifications', { signedPayload: signJws(kit.pki.evil, { notificationType: 'REFUND_REVERSED', notificationUUID: 'u2', signedDate: Date.now(), data: {} }) });
    check('K8 a notification not signed by the App Store is refused (400)', nBad.status === 400, `${nBad.status}`);
    const aR2 = await analyze(api, tokR);
    check('K8 …and changes nothing', aR2.status === 402);
    kit.apple.set({ status: 5, tx: refundTx, renewal: renewalPayload({ otid: '7001' }) });
    const vRef = await verifyEntitlement(api.port, 'install-R', [signJws(kit.pki.good, refundTx)]);
    check('K8 re-verifying a refunded subscription → premium false', vRef.json?.premium === false, JSON.stringify(vRef.json));

    // A refund removes access from the revocation itself, even without a status field
    const tokR2 = await premiumToken(kit, api.port, '7002', 'install-R2');
    const refund2 = txPayload({ otid: '7002', expiresDate: Date.now() + 20 * 86_400_000, revocationDate: Date.now() - 1000 });
    const plainNote = (uuid: string, type: string, txp: any) => signJws(kit.pki.good, {
      notificationType: type, notificationUUID: uuid, version: '2.0', signedDate: Date.now(),
      data: { bundleId: TEST_BUNDLE_ID, environment: 'production', signedTransactionInfo: signJws(kit.pki.good, txp) },
    });
    await postJson(api.port, '/api/apple/notifications', { signedPayload: plainNote('uuid-refund-2', 'REFUND', refund2) });
    const aR3 = await analyze(api, tokR2);
    check('K8 REFUND without a status field (lower-case environment) → access removed', aR3.status === 402, `${aR3.status}`);
    await sleep(5);
    const restored = txPayload({ otid: '7002', expiresDate: Date.now() + 20 * 86_400_000 });
    await postJson(api.port, '/api/apple/notifications', { signedPayload: plainNote('uuid-reversed-2', 'REFUND_REVERSED', restored) });
    const aR4 = await analyze(api, tokR2);
    check('REFUND_REVERSED → access restored', aR4.status === 200, `${aR4.status}`);
    const dupN = await postJson(api.port, '/api/apple/notifications', { signedPayload: plainNote('uuid-refund-2', 'REFUND', refund2) });
    const aR5 = await analyze(api, tokR2);
    check('A replayed (same UUID) REFUND notification is not applied twice', dupN.status === 200 && aR5.status === 200, `${dupN.status} ${aR5.status}`);

    // REVOKE / REFUND remove access from the notification type even when the
    // signed transaction carries no revocationDate.
    const tokR3 = await premiumToken(kit, api.port, '7003', 'install-R3');
    const noDate = txPayload({ otid: '7003', expiresDate: Date.now() + 20 * 86_400_000 });
    await postJson(api.port, '/api/apple/notifications', { signedPayload: plainNote('uuid-revoke-3', 'REVOKE', noDate) });
    const aR6 = await analyze(api, tokR3);
    check('K8 REVOKE whose transaction has no revocationDate → access removed', aR6.status === 402, `${aR6.status}`);

    // The notification's own bundleId must be ours, not only the nested transaction's.
    const tokR4 = await premiumToken(kit, api.port, '7004', 'install-R4');
    const refund4 = txPayload({ otid: '7004', expiresDate: Date.now() + 20 * 86_400_000, revocationDate: Date.now() - 1000 });
    const foreign = await postJson(api.port, '/api/apple/notifications', { signedPayload: signJws(kit.pki.good, {
      notificationType: 'REFUND', notificationUUID: 'uuid-foreign-4', version: '2.0', signedDate: Date.now(),
      data: { bundleId: 'com.attacker.app', environment: 'Production', signedTransactionInfo: signJws(kit.pki.good, refund4) },
    }) });
    const aR7 = await analyze(api, tokR4);
    check('A notification for another bundle id is refused (400) and applies nothing', foreign.status === 400 && aR7.status === 200, `${foreign.status} ${aR7.status}`);

    // A real V2 notification nests two signed JWS, each with three certificates
    // (~22 KB measured from Apple-sized certificates).  Headroom matters: one
    // refused for its size is a REFUND silently lost.
    const tokR5 = await premiumToken(kit, api.port, '7005', 'install-R5');
    const refund5 = txPayload({ otid: '7005', expiresDate: Date.now() + 20 * 86_400_000, revocationDate: Date.now() - 1000 });
    const bigNote = (uuid: string, pad: number) => signJws(kit.pki.good, {
      notificationType: 'REFUND', notificationUUID: uuid, version: '2.0', signedDate: Date.now(), futureField: 'x'.repeat(pad),
      data: { bundleId: TEST_BUNDLE_ID, environment: 'Production', signedTransactionInfo: signJws(kit.pki.good, refund5) },
    });
    const big = await postJson(api.port, '/api/apple/notifications', { signedPayload: bigNote('uuid-big-5', 30_000) });
    const aR8 = await analyze(api, tokR5);
    check('A large (~45 KB) REFUND notification is still applied', big.status === 200 && aR8.status === 402, `${big.status} ${aR8.status}`);
    const huge = await postJson(api.port, '/api/apple/notifications', { signedPayload: bigNote('uuid-huge-5', 200_000) });
    check('An oversized (~270 KB) notification is refused before verification', huge.status === 413 || huge.status === 400, `${huge.status}`);

    // Apple API unreachable: fail closed unless a recent Apple answer is on record
    kit.apple.down = true;
    const fresh = txPayload({ otid: '8001', expiresDate: Date.now() + 86_400_000 });
    const vDown = await verifyEntitlement(api.port, 'install-8001', [signJws(kit.pki.good, fresh)]);
    check('Apple API down, nothing on record → 503, no token', vDown.status === 503 && !vDown.json?.token, `${vDown.status}`);
    const vDownKnown = await verifyEntitlement(api.port, 'install-A1', [signJws(kit.pki.good, subA.tx)]);
    check('Apple API down, active subscription verified recently → premium from the record', vDownKnown.json?.premium === true, JSON.stringify(vDownKnown.json));
    kit.apple.down = false;

    // Answers from the App Store Server API are checked like any other input
    for (const tamper of ['wrongBundle', 'wrongEnvironment', 'untrustedTransaction', 'untrustedRenewal'] as const) {
      kit.apple.tamper = tamper;
      const fresh2 = activeSub(kit, `81${tamper.length}1`);
      const r = await verifyEntitlement(api.port, `install-t-${tamper}`, [signJws(kit.pki.good, fresh2.tx)]);
      check(`Apple API answer with ${tamper} is not trusted → 503, no token`, r.status === 503 && !r.json?.token, `${r.status} ${JSON.stringify(r.json)}`);
    }
    kit.apple.tamper = null;
    check('The App Store Server API request JWT follows Apple\'s rules (ES256, kid, aud, bid, ≤60 min)', kit.apple.jwtProblems.length === 0, kit.apple.jwtProblems.join('; '));

    // Translation: Free never reaches DeepL
    deepl.hits = 0; mymem.hits = 0;
    const trFree = await postJson(api.port, '/api/translate', { text: 'calm', from: 'en', to: 'tr' });
    check('K1 Free translation uses only the free provider (0 DeepL calls)', trFree.status === 200 && deepl.hits === 0 && mymem.hits === 1, `${trFree.status} deepl=${deepl.hits} mym=${mymem.hits}`);
    const trFake = await postJson(api.port, '/api/translate', { text: 'brave', from: 'en', to: 'tr' }, { authorization: 'Bearer forged.token.value' });
    check('K3 a forged token on translate gets the free provider, not DeepL', trFake.status === 200 && deepl.hits === 0, `deepl=${deepl.hits}`);
    const tokT = await premiumToken(kit, api.port, '9101', 'install-T');
    const trPrem = await postJson(api.port, '/api/translate', { text: 'quiet', from: 'en', to: 'tr' }, { authorization: `Bearer ${tokT}` });
    check('Premium translation uses DeepL', trPrem.status === 200 && deepl.hits === 1, `${trPrem.status} deepl=${deepl.hits}`);
  } finally {
    model.mode = 'ok'; releaseModel();
    await api.stop();
  }
}

// K19 — Sandbox under a Production-only policy, K13 restart, K14/K15 config
async function httpPolicyScenarios(kit: Kit): Promise<void> {
  console.log('\nH2 — Sandbox policy, restart persistence, store outage, kill switch, rate limits');

  // Every other server here runs with DISABLE_RATE_LIMIT=true; this one does
  // not, so the limiters on the unauthenticated entitlement and notification
  // endpoints are exercised for real.
  const limited = await startApi(kit.env({ DISABLE_RATE_LIMIT: 'false' }));
  try {
    const notes: number[] = [];
    for (let i = 0; i < 121; i++) {
      notes.push((await postJson(limited.port, '/api/apple/notifications', { signedPayload: 'not.a.jws' })).status);
    }
    check('M1 the notification endpoint is rate limited (121st request in a minute → 429)',
      notes.slice(0, 120).every(st => st === 400) && notes[120] === 429, `${notes.slice(118).join(',')}`);
    const ver: number[] = [];
    for (let i = 0; i < 21; i++) {
      ver.push((await postJson(limited.port, '/api/entitlement/verify', { installId: 'install-rl', transactions: ['x'] })).status);
    }
    check('The verify endpoint is rate limited (21st request in 15 minutes → 429)', ver[19] !== 429 && ver[20] === 429, ver.slice(18).join(','));
  } finally {
    await limited.stop();
  }

  // K19
  const prodOnly = await startApi(kit.env({ APPLE_ALLOWED_ENVIRONMENTS: 'Production' }));
  try {
    const sb = activeSub(kit, '10001', { environment: 'Sandbox' });
    const r = await verifyEntitlement(prodOnly.port, 'install-sb', [signJws(kit.pki.good, sb.tx)]);
    check('K19 a Sandbox purchase under a Production-only policy → premium false', r.json?.premium === false && !r.json?.token, JSON.stringify(r.json));
    const pr = activeSub(kit, '10002', { environment: 'Production' });
    const r2 = await verifyEntitlement(prodOnly.port, 'install-pr', [signJws(kit.pki.good, pr.tx)]);
    check('K19 …while a Production purchase is accepted', r2.json?.premium === true, JSON.stringify(r2.json));
  } finally { await prodOnly.stop(); }

  // K13 restart: the same database and secret keep quota and sign-in
  const dbFile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ws-restart-')), 'r.db');
  const env = kit.env({ PAID_AI_DB_PATH: dbFile, PREMIUM_DAILY_AI_ANALYSES: '2' });
  let api = await startApi(env);
  let tok: string;
  try {
    tok = await premiumToken(kit, api.port, '11001', 'install-restart');
    await analyze(api, tok);
  } finally { await api.stop(); }
  // Privacy: age the stored result past its hour while the server is down; the
  // restarted server must delete it before (and without) any new request.
  const sql = (q: string) => {
    const { DatabaseSync } = require('node:sqlite');
    const db = new DatabaseSync(dbFile);
    const r = db.prepare(q).all();
    db.close();
    return r as any[];
  };
  sql(`UPDATE reservations SET created_at = created_at - ${2 * 60 * 60_000} WHERE result IS NOT NULL`);
  const agedResults = Number(sql('SELECT COUNT(*) AS n FROM reservations WHERE result IS NOT NULL')[0].n);
  api = await startApi(env);
  try {
    const leftResults = Number(sql('SELECT COUNT(*) AS n FROM reservations WHERE result IS NOT NULL')[0].n);
    check('A stored analysis result older than an hour is deleted when the server starts, with no new request',
      agedResults === 1 && leftResults === 0, `${agedResults} → ${leftResults}`);
    model.hits = 0;
    const a = await analyze(api, tok!);
    const b = await analyze(api, tok!);
    check('K13 after a restart the token still works and the quota continues (1 left, then 429)', a.status === 200 && b.status === 429 && model.hits === 1,
      `${a.status} ${b.status} hits=${model.hits}`);
  } finally { await api.stop(); }

  // K14 store outage at startup: paid AI off, server up
  const badDb = fs.mkdtempSync(path.join(os.tmpdir(), 'ws-baddb-'));   // a directory, not a database file
  const down = await startApi(kit.env({ PAID_AI_DB_PATH: badDb }));
  try {
    model.hits = 0;
    const h = await getJson(down.port, '/health');
    const v = await verifyEntitlement(down.port, 'install-x', [signJws(kit.pki.good, activeSub(kit, '12001').tx)]);
    const a = await analyze(down, 'ws1.x.y');
    check('K14 store unavailable → server up, verify 503, analysis refused, no model call', h.status === 200 && v.status === 503 && a.status === 503 && model.hits === 0,
      `${h.status} ${v.status} ${a.status} hits=${model.hits}`);
  } finally { await down.stop(); }

  // K15 kill switches
  for (const [name, extra] of [['AI_DAILY_GLOBAL_LIMIT=0', { AI_DAILY_GLOBAL_LIMIT: '0' }], ['AI_DAILY_BUDGET_USD=0', { AI_DAILY_BUDGET_USD: '0' }]] as const) {
    const k = await startApi(kit.env({ ...extra, PAID_AI_DB_PATH: path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ws-kill-')), 'k.db') }));
    try {
      model.hits = 0;
      const tk = await premiumToken(kit, k.port, `13${name.length}01`, 'install-kill');
      const r = await analyze(k, tk);
      const st = await getJson(k.port, '/api/entitlement/status', { authorization: `Bearer ${tk}` });
      check(`K15 ${name} → Premium analysis refused (503), no model call, no quota used`,
        r.status === 503 && model.hits === 0 && st.json?.quota?.sentenceAnalysis?.used === 0,
        `${r.status} hits=${model.hits} used=${st.json?.quota?.sentenceAnalysis?.used}`);
    } finally { await k.stop(); }
  }
}

// ─── S61: Sprint 6.1 hardening ────────────────────────────────────────────────
//
//   Sandbox isolation — TestFlight and App Review buy in the App Store sandbox
//     (Apple: "Apps that you download from TestFlight always run in the sandbox
//     environment"; review uses the test environment).  Sandbox purchases cost
//     nobody anything, so they get their own quota and their own USD budget and
//     can never touch a Production record.
//   Attempt identity — a cached result answers only a retry of the SAME
//     attempt; a new attempt with the same sentence is a new evaluation.
//   Unknown-billing cost — a provider call whose billing is unknown keeps its
//     worst-case booking.
//   Public policy — the paywall shows the server's daily limit, not a constant.

function readDb(file: string, q: string): any[] {
  const { DatabaseSync } = require('node:sqlite');
  const db = new DatabaseSync(file);
  try { return db.prepare(q).all() as any[]; } finally { db.close(); }
}
/** Test-only write to a running server's store (simulates what time would do, e.g. a pruned result). */
function writeDb(file: string, q: string): void {
  const { DatabaseSync } = require('node:sqlite');
  const db = new DatabaseSync(file);
  try { db.exec('PRAGMA busy_timeout = 5000'); db.exec(q); } finally { db.close(); }
}
// The server answers before it settles the reservation (settle runs in the
// route's finally), so a spend read right after a response can still see the
// worst-case booking.  Wait until no reservation is pending.
async function settledDb(file: string): Promise<void> {
  for (let i = 0; i < 100; i++) {
    if (Number(readDb(file, `SELECT COUNT(*) AS n FROM reservations WHERE state = 'pending'`)[0]?.n ?? 0) === 0) return;
    await new Promise(r => setTimeout(r, 30));
  }
  throw new Error('reservations still pending after 3 s');
}
const freshDb = (tag: string) => path.join(fs.mkdtempSync(path.join(os.tmpdir(), `ws-${tag}-`)), 'p.db');

async function analyzeRaw(api: Api, token: string, body: unknown) {
  const r = await fetch(`http://127.0.0.1:${api.port}/api/sentence-analysis/detailed`, {
    method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: JSON.stringify(body),
  });
  let json: any = null;
  try { json = await r.json(); } catch { /* not JSON */ }
  return { status: r.status, json, replay: r.headers.get('x-idempotent-replay') };
}

async function hardeningScenarios(kit: Kit): Promise<void> {
  console.log('\nS61 — sandbox isolation, attempt identity, unknown-billing cost, public quota policy');
  const PR = await import('../backend/paidAi/pricing');
  const M  = await import('../backend/ai/analyzeSentenceWithModel');

  // ── Sandbox: own quota, own budget, never a Production record ─────────────
  const sbDb = freshDb('sandbox');
  const sb = await startApi(kit.env({
    PAID_AI_DB_PATH: sbDb, APPLE_ALLOWED_ENVIRONMENTS: 'Production,Sandbox',
    PREMIUM_DAILY_AI_ANALYSES: '3', SANDBOX_DAILY_AI_ANALYSES: '1',
  }));
  try {
    const sbSub = activeSub(kit, '16001', { environment: 'Sandbox' });
    const vSb = await verifyEntitlement(sb.port, 'install-sbx', [signJws(kit.pki.good, sbSub.tx)]);
    check('S61 a Sandbox purchase is Premium where Sandbox is allowed', vSb.json?.premium === true && typeof vSb.json?.token === 'string', JSON.stringify(vSb.json));
    check('S61 the Sandbox answer reports the Sandbox quota (1), not the Production one (3)',
      vSb.json?.quota?.sentenceAnalysis?.limit === 1, JSON.stringify(vSb.json?.quota));
    const tokPr = await premiumToken(kit, sb.port, '16002', 'install-prd');
    model.hits = 0;
    const s1 = await analyze(sb, vSb.json?.token);
    const s2 = await analyze(sb, vSb.json?.token);
    const p1 = await analyze(sb, tokPr);
    check('S61 the Sandbox subscription stops at its own daily quota (1) → 429', s1.status === 200 && s2.status === 429 && s2.json?.code === 'quota_exhausted',
      `${s1.status} ${s2.status} ${JSON.stringify(s2.json)}`);
    check('S61 …while a Production subscription on the same server is unaffected', p1.status === 200 && model.hits === 2, `${p1.status} hits=${model.hits}`);
    await settledDb(sbDb);
    const periods = readDb(sbDb, `SELECT period, micro_usd FROM spend`);
    const prodDay = periods.filter(r => /^d:/.test(r.period)).reduce((a, r) => a + r.micro_usd, 0);
    const sbxDay  = periods.filter(r => /^sbx:d:/.test(r.period)).reduce((a, r) => a + r.micro_usd, 0);
    check('S61 Sandbox spend is booked to the Sandbox budget, Production spend to the Production budget',
      prodDay > 0 && sbxDay > 0 && prodDay === sbxDay, JSON.stringify(periods));

    // A Sandbox transaction that carries the id of a Production subscription
    // (ids are not documented as unique across environments) must neither
    // overwrite the Production record nor get a Production session.
    const clash = activeSub(kit, '16002', { environment: 'Sandbox' });
    const vClash = await verifyEntitlement(sb.port, 'install-clash', [signJws(kit.pki.good, clash.tx)]);
    const envNow = readDb(sbDb, `SELECT environment FROM entitlements WHERE otid = '16002'`)[0]?.environment;
    check('S61 a Sandbox transaction with a Production subscription\'s id gets no session', vClash.json?.premium !== true && !vClash.json?.token, JSON.stringify(vClash.json));
    check('S61 …and does not overwrite the Production record', envNow === 'Production', String(envNow));
    activeSub(kit, '16002');                             // restore Apple's Production answer
  } finally { await sb.stop(); }

  const sbOff = await startApi(kit.env({
    PAID_AI_DB_PATH: freshDb('sbxoff'), APPLE_ALLOWED_ENVIRONMENTS: 'Production,Sandbox', SANDBOX_AI_DAILY_BUDGET_USD: '0',
  }));
  try {
    model.hits = 0;
    const sbSub = activeSub(kit, '16101', { environment: 'Sandbox' });
    const vSb = await verifyEntitlement(sbOff.port, 'install-sbx0', [signJws(kit.pki.good, sbSub.tx)]);
    // The paywall quotes the Production limit (GET /policy).  Without an
    // explicit SANDBOX_DAILY_AI_ANALYSES a reviewer must get that same limit,
    // not a smaller one than the screen promised; cost stays capped by the
    // separate Sandbox budget.
    const pol = await getJson(sbOff.port, '/api/entitlement/policy');
    check('S61 without SANDBOX_DAILY_AI_ANALYSES the Sandbox quota equals the limit the paywall quotes',
      vSb.json?.quota?.sentenceAnalysis?.limit === pol.json?.sentenceAnalysisDailyLimit,
      `sandbox=${vSb.json?.quota?.sentenceAnalysis?.limit} policy=${pol.json?.sentenceAnalysisDailyLimit}`);
    const tokPr = await premiumToken(kit, sbOff.port, '16102', 'install-prd0');
    const s = await analyze(sbOff, vSb.json?.token);
    const p = await analyze(sbOff, tokPr);
    check('S61 a Sandbox budget of 0 refuses Sandbox analyses (503) — and only them', s.status === 503 && p.status === 200 && model.hits === 1,
      `${s.status} ${p.status} hits=${model.hits}`);
  } finally { await sbOff.stop(); }

  // ── Attempt identity, unknown-billing cost, public policy ─────────────────
  const db = freshDb('hard');
  const api = await startApi(kit.env({ PAID_AI_DB_PATH: db, PREMIUM_DAILY_AI_ANALYSES: '7' }));
  try {
    const pol = await getJson(api.port, '/api/entitlement/policy');
    check('S61 public policy endpoint reports the server\'s daily analysis limit', pol.status === 200 && pol.json?.sentenceAnalysisDailyLimit === 7 && pol.json?.paidAiAvailable === true,
      `${pol.status} ${JSON.stringify(pol.json)}`);
    check('S61 the policy endpoint needs no credential and reveals nothing else', pol.json && Object.keys(pol.json).sort().join(',') === 'paidAiAvailable,sentenceAnalysisDailyLimit',
      JSON.stringify(pol.json));

    const tok = await premiumToken(kit, api.port, '17001', 'install-att');
    const sentence = freshSentence();
    model.hits = 0;
    const a1 = await analyzeRaw(api, tok, analysisBody(sentence, { attemptId: 'attempt-aaaaaaaa' }));
    const a1r = await analyzeRaw(api, tok, analysisBody(sentence, { attemptId: 'attempt-aaaaaaaa' }));
    const a2 = await analyzeRaw(api, tok, analysisBody(sentence, { attemptId: 'attempt-bbbbbbbb' }));
    check('S61 a retry of the same attempt is a replay (one model call, marked as replay)',
      a1.status === 200 && a1r.status === 200 && a1r.replay === 'true' && a1.replay !== 'true', `${a1.status} ${a1r.status} replay=${a1r.replay}`);
    check('S61 a NEW attempt with the same sentence is a new evaluation, not a cached replay (no XP from a replay)',
      a2.status === 200 && a2.replay !== 'true' && model.hits === 2, `replay=${a2.replay} hits=${model.hits}`);
    const badAttempt = await analyze(api, tok, analysisBody(freshSentence(), { attemptId: 'x' }));
    check('S61 a malformed attemptId is rejected before any paid call', badAttempt.status === 400 && model.hits === 2, `${badAttempt.status} hits=${model.hits}`);
    const sentToModel = model.lastBody ?? '';
    check('S61 the attempt id never reaches the model prompt', !sentToModel.includes('attempt-bbbbbbbb'));

    // Cross-subscription isolation: the stored result belongs to the
    // subscription that paid for it — a byte-identical request from another
    // subscription is evaluated on its own, never served from that cache.
    const tokOther = await premiumToken(kit, api.port, '17002', 'install-att2');
    const hitsBefore = model.hits;
    const other = await analyzeRaw(api, tokOther, analysisBody(sentence, { attemptId: 'attempt-aaaaaaaa' }));
    check('S61 another subscription sending the identical request is not served the first one\'s cached result',
      other.status === 200 && other.replay !== 'true' && model.hits === hitsBefore + 1, `replay=${other.replay} hits=${model.hits - hitsBefore}`);

    // SDK retry: the failed first attempt may have been billed; the booking
    // must keep one worst-case attempt for it.
    const usage = { prompt_tokens: 7400, completion_tokens: 350, prompt_tokens_details: { cached_tokens: 7000 } };
    const actual = PR.actualMicroUsd('gpt-6-luna', usage)!;
    const perAttempt = Math.floor(PR.worstCaseMicroUsd('gpt-6-luna')! / (1 + M.MAX_RETRIES));
    const day = async () => { await settledDb(db); return Number(readDb(db, `SELECT micro_usd FROM spend WHERE period LIKE 'd:%'`)[0]?.micro_usd ?? 0); };
    const before = await day();
    model.hits = 0; model.mode = 'error500once';
    const rr = await analyze(api, tok);
    const booked = await day() - before;
    check('S61 an SDK retry happened (two model requests, one answer)', rr.status === 200 && model.hits === 2, `${rr.status} hits=${model.hits}`);
    check('S61 after an SDK retry the budget keeps a worst-case booking for the failed attempt',
      booked >= actual + perAttempt, `booked=${booked} actual=${actual} perAttempt=${perAttempt}`);
    model.mode = 'ok';

    // DeepL: an answer that never arrives may still have been billed.
    deepl.hits = 0; deepl.mode = 'hold';
    const before2 = await day();
    const text = 'patience';
    const tr = await postJson(api.port, '/api/translate', { text, from: 'en', to: 'tr' }, { authorization: `Bearer ${tok}` });
    const bookedTr = await day() - before2;
    check('S61 a DeepL request that timed out falls back to the free provider', tr.status === 200 && deepl.hits === 1, `${tr.status} deepl=${deepl.hits}`);
    check('S61 …and keeps its cost booked (billing unknown), not 0', bookedTr === PR.deeplMicroUsd(text.length), `booked=${bookedTr} expected=${PR.deeplMicroUsd(text.length)}`);
    deepl.mode = 'ok';
    for (const r of deepl.held.splice(0)) r.destroy();

    // Grace period: the client needs the date access really ends.
    const grace = { status: 4, tx: txPayload({ otid: '17002', expiresDate: Date.now() - 3600_000 }), renewal: renewalPayload({ otid: '17002', gracePeriodExpiresDate: Date.now() + 3 * 86_400_000 }) };
    kit.apple.set(grace);
    // 17002 was verified above; Apple's new answer is seen after the M3 reuse window.
    writeDb(db, `UPDATE entitlements SET updated_at = updated_at - 61000 WHERE otid = '17002'`);
    const vG = await verifyEntitlement(api.port, 'install-17002', [signJws(kit.pki.good, grace.tx)]);
    const until = Date.parse(vG.json?.entitlement?.accessUntil ?? '');
    check('S61 verify reports accessUntil = the grace period end while in grace', vG.json?.premium === true && Math.abs(until - (Date.now() + 3 * 86_400_000)) < 120_000,
      JSON.stringify(vG.json?.entitlement));
  } finally {
    model.mode = 'ok'; deepl.mode = 'ok';
    await api.stop();
  }

  // ── Offline Premium on the device: last server answer + bounded grace ─────
  let OP: any = null;
  try { OP = await import('../src/config/premiumPolicy'); } catch (e) { check('S61 premiumPolicy loads', false, String(e).slice(0, 160)); }
  const lapsed = OP?.offlinePremiumLapsed as ((accessUntilMs: number | null, now: number) => boolean) | undefined;
  const now = Date.now();
  const g = OP?.OFFLINE_PREMIUM_GRACE_MS as number | undefined;
  check('S61 offline: paid period still running → keep local Premium', typeof lapsed === 'function' && lapsed(now + 86_400_000, now) === false);
  check('S61 offline: just past the period, inside the offline grace → keep (renewal may be unknown offline)',
    typeof lapsed === 'function' && typeof g === 'number' && g > 0 && lapsed(now - 1000, now) === false);
  check('S61 offline: past the period by more than the grace → local Premium ends',
    typeof lapsed === 'function' && typeof g === 'number' && lapsed(now - g - 1000, now) === true);
  check('S61 offline: no server date known → undecided, keep the last answer', typeof lapsed === 'function' && lapsed(null, now) === false);
}

// ─── S62: Premium sales follow the server's policy ────────────────────────────
//
//   paidAiAvailable (GET /api/entitlement/policy) says whether the server can
//   sell Premium: entitlement verification, the model and non-zero budgets are
//   configured.  Without it a new purchase cannot start.  It is configuration
//   only: today's budget spent or a provider outage is temporary and does not
//   stop sales, and a server the app cannot reach is "unknown" — told apart
//   from "not for sale".  Restore and subscription management never ask it.

async function salesScenarios(kit: Kit): Promise<void> {
  console.log('\nS62 — Premium sales follow the server policy');
  const db = (tag: string) => path.join(fs.mkdtempSync(path.join(os.tmpdir(), `ws-s62-${tag}-`)), 'p.db');

  // ── Server: not configured → not for sale; an existing subscriber still verifies
  const offCases: Array<[string, Record<string, string>]> = [
    ['no OPENAI_API_KEY',       { OPENAI_API_KEY: '' }],
    ['AI_DAILY_BUDGET_USD=0',   { AI_DAILY_BUDGET_USD: '0' }],
    ['AI_MONTHLY_BUDGET_USD=0', { AI_MONTHLY_BUDGET_USD: '0' }],
    ['AI_DAILY_GLOBAL_LIMIT=0', { AI_DAILY_GLOBAL_LIMIT: '0' }],
  ];
  for (const [i, [name, extra]] of offCases.entries()) {
    const s = await startApi(kit.env({ ...extra, PAID_AI_DB_PATH: db('off') }));
    try {
      const pol = await getJson(s.port, '/api/entitlement/policy');
      check(`S62 ${name} → policy: not for sale`, pol.status === 200 && pol.json?.paidAiAvailable === false, `${pol.status} ${JSON.stringify(pol.json)}`);
      const v = await verifyEntitlement(s.port, `install-s62-off-${i}`, [signJws(kit.pki.good, activeSub(kit, `1810${i}`).tx)]);
      check(`S62 ${name} → an existing subscriber still verifies (restore works)`, v.status === 200 && v.json?.premium === true, `${v.status} ${JSON.stringify(v.json)?.slice(0, 120)}`);
    } finally { await s.stop(); }
  }

  // ── Server: today's budget spent is temporary — analyses wait, sales do not stop
  const spentDb = db('spent');
  const sp = await startApi(kit.env({ PAID_AI_DB_PATH: spentDb }));
  try {
    const tok = await premiumToken(kit, sp.port, '18201', 'install-s62-spent');
    const { DatabaseSync } = require('node:sqlite');
    const d = new DatabaseSync(spentDb);
    d.prepare(`INSERT INTO spend (period, micro_usd) VALUES (?, ?) ON CONFLICT(period) DO UPDATE SET micro_usd = excluded.micro_usd`)
      .run(`d:${new Date().toISOString().slice(0, 10)}`, 1_000_000_000_000);
    d.close();
    model.hits = 0;
    const a = await analyze(sp, tok);
    const pol = await getJson(sp.port, '/api/entitlement/policy');
    check('S62 today\'s USD budget spent → the analysis is refused for now (503), no model call', a.status === 503 && model.hits === 0, `${a.status} hits=${model.hits}`);
    check('S62 …and Premium stays for sale (temporary, not a sales decision)', pol.status === 200 && pol.json?.paidAiAvailable === true, JSON.stringify(pol.json));
    // The purchase re-check must reach the server: iOS's URL cache honours
    // max-age and answered a stale policy with the backend down (simulator).
    check('S62 the sales policy answer is never cached', pol.headers.get('cache-control') === 'no-store', String(pol.headers.get('cache-control')));
  } finally { await sp.stop(); }

  // ── Pure decision (src/config/premiumPolicy.ts)
  let OP: any = null;
  try { OP = await import('../src/config/premiumPolicy'); } catch (e) { check('S62 premiumPolicy loads', false, String(e).slice(0, 160)); }
  const read = OP?.readPremiumPolicy as ((status: number | null, body: unknown) => { sales: string; dailyLimit: number | null }) | undefined;
  const r = (status: number | null, body: unknown) => (typeof read === 'function' ? read(status, body) : { sales: 'missing', dailyLimit: null });
  check('S62 policy true → for sale, with the server\'s limit', JSON.stringify(r(200, { paidAiAvailable: true, sentenceAnalysisDailyLimit: 50 })) === '{"sales":"for_sale","dailyLimit":50}');
  check('S62 policy false → not for sale', r(200, { paidAiAvailable: false, sentenceAnalysisDailyLimit: 50 }).sales === 'not_for_sale');
  check('S62 no answer (offline, timeout) → unknown, not "not for sale"', r(null, null).sales === 'unknown');
  check('S62 a server error or a malformed answer → unknown', ['unknown', 'unknown', 'unknown'].join() ===
    [r(503, { paidAiAvailable: false }).sales, r(200, {}).sales, r(200, { paidAiAvailable: 'true' }).sales].join());

  // ── Client purchase / restore flow against the real server (StoreKit faked)
  const store = require('./support/store-fakes.cjs') as {
    calls: { requestPurchase: number; getAvailablePurchases: number };
    state: any;
    listeners: { purchase: ((p: Record<string, unknown>) => Promise<void>) | null };
  };
  let svc: any = null;
  require('../src/i18n/strings').setUiLang('tr');
  try { svc = require('../src/services/subscriptionService'); } catch (e) { check('S62 subscriptionService loads under the store fakes', false, String(e).slice(0, 200)); return; }
  const realFetch = globalThis.fetch;
  let target: number | null = null;
  /** A verify request carrying this JWS is answered 3 s late (a slow server). */
  let slowJws: string | null = null;
  const requested: string[] = [];
  globalThis.fetch = (async (input: unknown, init?: RequestInit) => {
    const url = String(input);
    requested.push(url.replace('http://localhost:8787', ''));
    if (target === null) throw new TypeError('network request failed');
    if (slowJws && url.endsWith('/api/entitlement/verify') && String(init?.body ?? '').includes(slowJws)) {
      await new Promise(r => setTimeout(r, 3_000));
    }
    return realFetch(url.replace('http://localhost:8787', `http://127.0.0.1:${target}`), init);
  }) as typeof fetch;
  try {
    await svc.initSubscriptions();
    const cancelled = async () => { throw Object.assign(new Error('cancelled'), { code: 'user-cancelled' }); };
    store.state.requestPurchase = cancelled;

    const off = await startApi(kit.env({ AI_DAILY_BUDGET_USD: '0', PAID_AI_DB_PATH: db('cl-off') }));
    try {
      target = off.port;
      const before = store.calls.requestPurchase;
      const p = await svc.purchaseSubscription(MONTHLY);
      check('S62 client: not for sale → the purchase does not start (no StoreKit sheet)', p.status === 'not_for_sale' && store.calls.requestPurchase === before, JSON.stringify(p));

      // Restore by an existing subscriber while Premium is not for sale.
      store.state.purchases = [{ productId: MONTHLY, transactionDate: Date.now(), purchaseToken: signJws(kit.pki.good, activeSub(kit, '18301').tx) }];
      requested.length = 0;
      const rr = await svc.restoreSubscriptions();
      check('S62 client: restore works while Premium is not for sale', rr.status === 'restored', JSON.stringify(rr));
      check('S62 client: restore does not ask the sales policy', !requested.some(u => u.endsWith('/api/entitlement/policy')), requested.join(' '));
      // Settings and the paywall show the same restore result (Sprint A, P1-10).
      const msg = svc.restoreResultMessage as undefined | ((r: { status: string }) => string);
      check('S62 client: one restore message per result, shared by Settings and the paywall',
        msg?.(rr) === 'Aboneliğiniz başarıyla geri yüklendi!'
        && msg?.({ status: 'none' }) === 'Aktif abonelik bulunamadı.'
        && msg?.({ status: 'unavailable' }) === 'Abonelik şu anda doğrulanamıyor. Lütfen biraz sonra tekrar dene.',
        typeof msg);
      // A reinstalled subscriber is free until restored: Settings offers the
      // restore to everyone, not only inside the Premium branch.
      const settingsSrc = fs.readFileSync(path.join(ROOT, 'src', 'screens', 'SettingsScreen.tsx'), 'utf8');
      // Phase 2: the texts moved into src/i18n/strings.ts; the assertion keeps its
      // shape and pins each key to the original Turkish literal.
      const STR = require('../src/i18n/strings');
      const subAt = settingsSrc.indexOf("title={tUpper('settings.sec.subscription')}");
      const subGroup = settingsSrc.slice(subAt, settingsSrc.indexOf('</SettingsGroup>', subAt));
      check('S62 client: Settings shows "Satın Alımları Geri Yükle" to free users too (outside the isPremium branch)',
        subAt >= 0
        && STR.tUpper('settings.sec.subscription') === 'ABONELİK'
        && STR.STRING_TABLES.tr['settings.restorePurchases'] === 'Satın Alımları Geri Yükle'
        && STR.STRING_TABLES.tr['premium.name'] === 'WordSwipe Premium'
        && !!STR.STRING_TABLES.en['settings.restorePurchases']
        && /\{isPremium \? \([\s\S]*?\) : \([\s\S]*?\)\}\s*<Divider theme=\{theme\} \/>\s*<SettingRow[\s\S]{0,200}?title=\{t\('settings\.restorePurchases'\)\}[\s\S]{0,160}?onPress=\{handleRestorePurchases\}/.test(subGroup)
        && (subGroup.match(/settings\.restorePurchases/g) ?? []).length === 1
        && /title=\{t\('premium\.name'\)\}/.test(subGroup));
      store.state.purchases = [];
    } finally { await off.stop(); }

    target = null;
    const before = store.calls.requestPurchase;
    const down = await svc.purchaseSubscription(MONTHLY);
    check('S62 client: server unreachable → the purchase does not start, reported as temporary (not "not for sale")',
      down.status === 'sales_unavailable' && store.calls.requestPurchase === before, JSON.stringify(down));

    const on = await startApi(kit.env({ PAID_AI_DB_PATH: db('cl-on') }));
    try {
      target = on.port;
      const b2 = store.calls.requestPurchase;
      const p = await svc.purchaseSubscription(MONTHLY);
      check('S62 client control: for sale → the StoreKit sheet opens', store.calls.requestPurchase === b2 + 1 && p.status === 'cancelled', JSON.stringify(p));

      // ── C-L1: StoreKit delivers another transaction while a purchase is in
      // flight (an unfinished one from an earlier session, a renewal, another
      // product).  Its answer must not become this purchase's answer; and the
      // purchase must never hang.
      const DAY = 86_400_000;
      const deliver = (p: Record<string, unknown>) => {
        if (!store.listeners.purchase) throw new Error('no purchase listener attached');
        return store.listeners.purchase(p);
      };
      const txOf = (productId: string, otid: string, sub: { tx: Record<string, unknown> }, at: number) =>
        ({ id: `${otid}1`, productId, transactionDate: at, purchaseState: 'purchased', purchaseToken: signJws(kit.pki.good, sub.tx) });
      const lapsed = (otid: string, productId: string) => {
        const sub = { status: 2, tx: txPayload({ otid, productId, expiresDate: Date.now() - DAY }), renewal: renewalPayload({ otid, autoRenewStatus: 0 }) };
        kit.apple.set(sub);
        return sub;
      };
      const startPurchase = async (sku: string, onVerifying?: () => void) => {
        let endFlow: (() => void) | null = null;
        let failFlow: ((e: unknown) => void) | null = null;
        store.state.requestPurchase = () => new Promise<void>((r, f) => { endFlow = r; failFlow = f; });
        const result = svc.purchaseSubscription(sku, onVerifying) as Promise<any>;
        for (let i = 0; i < 300 && !endFlow; i++) await new Promise(r => setTimeout(r, 10));
        return { result, endFlow: () => endFlow?.(), failFlow: (e: unknown) => failFlow?.(e) };
      };
      const within = (p: Promise<unknown>, ms: number) =>
        Promise.race([p, new Promise(r => setTimeout(() => r('still in flight'), ms))]) as Promise<any>;

      {
        const f = await startPurchase(MONTHLY);
        await deliver(txOf(YEARLY, '19101', lapsed('19101', YEARLY), Date.now() - 3 * DAY));
        const early = await within(f.result, 100);
        check('C-L1 a lapsed transaction of another product does not end the purchase in flight', early === 'still in flight', JSON.stringify(early));
        await deliver(txOf(MONTHLY, '19102', activeSub(kit, '19102'), Date.now()));
        f.endFlow();
        const r = await within(f.result, 5_000);
        check('C-L1 …the purchase ends with its own transaction: verified', r?.status === 'verified', JSON.stringify(r));
      }
      {
        const f = await startPurchase(MONTHLY);
        await deliver(txOf(MONTHLY, '19111', lapsed('19111', MONTHLY), Date.now() - 2 * DAY));
        const early = await within(f.result, 100);
        check('C-L1 an earlier transaction of the same product (redelivered, lapsed) does not end the purchase', early === 'still in flight', JSON.stringify(early));
        await deliver(txOf(MONTHLY, '19112', activeSub(kit, '19112'), Date.now()));
        f.endFlow();
        const r = await within(f.result, 5_000);
        check('C-L1 …the new transaction answers it: verified', r?.status === 'verified', JSON.stringify(r));
      }
      {
        const f = await startPurchase(MONTHLY);
        await deliver({ id: '191211', productId: YEARLY, transactionDate: Date.now() - DAY, purchaseState: 'purchased', purchaseToken: '191211' });
        const early = await within(f.result, 100);
        check('C-L1 another transaction without a signed form does not end the purchase as "unverified"', early === 'still in flight', JSON.stringify(early));
        await deliver(txOf(MONTHLY, '19122', activeSub(kit, '19122'), Date.now()));
        f.endFlow();
        const r = await within(f.result, 5_000);
        check('C-L1 …its own transaction answers it: verified', r?.status === 'verified', JSON.stringify(r));
      }
      {
        // The purchase's own transaction, misread as another (this device's
        // clock an hour ahead of Apple's).  Premium applies at once; the
        // purchase ends when StoreKit's flow ends.
        const seen: boolean[] = [];
        await svc.initSubscriptions((v: boolean) => { seen.push(v); });
        const f = await startPurchase(MONTHLY);
        await deliver(txOf(MONTHLY, '19131', activeSub(kit, '19131'), Date.now() - 60 * 60_000));
        check('C-L1 a Premium answer from a transaction not recognised as this purchase still applies at once', seen.includes(true), JSON.stringify(seen));
        f.endFlow();
        const r = await within(f.result, 5_000);
        check('C-L1 no hang: without a transaction of its own, the purchase ends when StoreKit\'s flow ends, with the answer it got', r?.status === 'verified', JSON.stringify(r));
      }
      {
        const f = await startPurchase(MONTHLY);
        f.endFlow();
        await new Promise(r => setTimeout(r, 2_000));
        await deliver(txOf(YEARLY, '19141', lapsed('19141', YEARLY), Date.now() - DAY));
        const r = await within(f.result, 1_000);
        check('C-L1 no hang: an answer arriving after StoreKit\'s flow ended still ends the purchase', r?.status === 'not_premium', JSON.stringify(r));
      }
      {
        const f = await startPurchase(MONTHLY);
        await deliver(txOf(YEARLY, '19151', lapsed('19151', YEARLY), Date.now() - DAY));
        const ownTx = txOf(MONTHLY, '19152', activeSub(kit, '19152'), Date.now());
        slowJws = ownTx.purchaseToken;
        const own = deliver(ownTx);
        f.endFlow();
        const r = await within(f.result, 6_000);
        slowJws = null;
        await own;
        check('C-L1 a slow verification of its own transaction is waited for; another transaction\'s answer does not win', r?.status === 'verified', JSON.stringify(r));
      }
      {
        // …also when the other answer arrives after StoreKit's flow ended.
        const f = await startPurchase(MONTHLY);
        const ownTx = txOf(MONTHLY, '19153', activeSub(kit, '19153'), Date.now());
        slowJws = ownTx.purchaseToken;
        const own = deliver(ownTx);
        f.endFlow();
        await new Promise(r => setTimeout(r, 2_000));
        await deliver(txOf(YEARLY, '19154', lapsed('19154', YEARLY), Date.now() - DAY));
        const r = await within(f.result, 3_000);
        slowJws = null;
        await own;
        check('C-L1 an answer arriving after the flow ended does not beat its own transaction still being verified', r?.status === 'verified', JSON.stringify(r));
      }
      {
        // Without an own transaction, a Premium answer outranks a later "not Premium":
        // the user is Premium (another active subscription of ours).
        const f = await startPurchase(MONTHLY);
        const active = { status: 1, tx: txPayload({ otid: '19161', productId: YEARLY, expiresDate: Date.now() + 20 * DAY }), renewal: renewalPayload({ otid: '19161' }) };
        kit.apple.set(active);
        await deliver(txOf(YEARLY, '19161', active, Date.now() - DAY));
        await deliver(txOf(YEARLY, '19162', lapsed('19162', YEARLY), Date.now() - 2 * DAY));
        f.endFlow();
        const r = await within(f.result, 5_000);
        check('C-L1 of the other transactions\' answers a Premium one is kept, not the last one', r?.status === 'verified', JSON.stringify(r));
      }
      {
        // A purchase that already ended (cancelled) is not answered again by
        // its transaction's late verification — and neither is the next one.
        const a = await startPurchase(MONTHLY);
        const lateTx = txOf(MONTHLY, '19171', activeSub(kit, '19171'), Date.now());
        slowJws = lateTx.purchaseToken;
        const late = deliver(lateTx);
        a.failFlow(Object.assign(new Error('cancelled'), { code: 'user-cancelled' }));
        const ra = await within(a.result, 1_000);
        const b = await startPurchase(MONTHLY);
        await late;
        slowJws = null;
        const early = await within(b.result, 100);
        check('C-L1 an earlier purchase\'s late answer does not end the next purchase', ra?.status === 'cancelled' && early === 'still in flight', `${JSON.stringify(ra)} ${JSON.stringify(early)}`);
        await deliver(txOf(MONTHLY, '19172', lapsed('19172', MONTHLY), Date.now()));
        b.endFlow();
        const rb = await within(b.result, 5_000);
        check('C-L1 …the next purchase ends with its own answer', rb?.status === 'not_premium', JSON.stringify(rb));
      }
      {
        let verifying = 0;
        const f = await startPurchase(MONTHLY, () => { verifying++; });
        await deliver(txOf(YEARLY, '19181', lapsed('19181', YEARLY), Date.now() - DAY));
        check('C-L1 another transaction does not switch the paywall to "verifying"', verifying === 0, `${verifying}`);
        await deliver(txOf(MONTHLY, '19182', activeSub(kit, '19182'), Date.now()));
        f.endFlow();
        const r = await within(f.result, 5_000);
        check('C-L1 …its own transaction does', verifying === 1 && r?.status === 'verified', `${verifying} ${JSON.stringify(r)}`);
      }
      {
        const f = await startPurchase(MONTHLY);
        await deliver({ id: '', productId: YEARLY, transactionDate: 0, purchaseState: 'pending', purchaseToken: '' });
        const early = await within(f.result, 100);
        check('C-L1 another product\'s pending transaction does not end the purchase', early === 'still in flight', JSON.stringify(early));
        await deliver({ id: '', productId: MONTHLY, transactionDate: 0, purchaseState: 'pending', purchaseToken: '' });
        const r = await within(f.result, 1_000);
        check('C-L1 …its own pending transaction (Ask to Buy) ends it as pending', r?.status === 'pending', JSON.stringify(r));
        f.endFlow();
      }
      store.state.requestPurchase = cancelled;
    } finally { await on.stop(); }
  } finally {
    globalThis.fetch = realFetch;
    svc?.destroySubscriptions?.();
  }
}

// P — production mode trusts nothing test-shaped
async function productionScenarios(kit: Kit): Promise<void> {
  console.log('\nP — production mode');
  const testOnly = kit.env();
  // Production without Apple credentials, with every test knob still set.
  const prod = await startApi({
    NODE_ENV: 'production',
    APPLE_TEST_ROOT_CA_FILE: testOnly.APPLE_TEST_ROOT_CA_FILE,
    APPLE_API_BASE_URL:      testOnly.APPLE_API_BASE_URL,
    APPLE_APP_APPLE_ID:      testOnly.APPLE_APP_APPLE_ID,   // so the missing credentials are the only cause
    ENTITLEMENT_TOKEN_SECRET: TEST_TOKEN_SECRET,
    PAID_AI_DB_PATH: path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ws-prod-')), 'p.db'),
  });
  try {
    model.hits = 0;
    const sub = activeSub(kit, '14001', { environment: 'Production' });
    const v = await verifyEntitlement(prod.port, 'install-p', [signJws(kit.pki.good, sub.tx)]);
    check('P production without App Store Server API credentials → verify 503 (fail closed)', v.status === 503 && !v.json?.token, `${v.status} ${JSON.stringify(v.json)}`);
    const a = await analyze(prod, null);
    check('P production anonymous analysis → 401, no model call', a.status === 401 && model.hits === 0, `${a.status}`);
    check('P the test root is ignored outside test mode (and says so)', /APPLE_TEST_ROOT_CA_FILE.*ignored/i.test(prod.logs()), prod.logs().slice(-600));
  } finally { await prod.stop(); }

  // Production WITH (fake) credentials: the test-signed JWS must still fail —
  // production trusts Apple's root only.
  const prod2 = await startApi({ ...kit.env(), NODE_ENV: 'production', PAID_AI_DB_PATH: path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ws-prod2-')), 'p.db') });
  const appleHitsBefore = kit.apple.hits;
  try {
    const sub = activeSub(kit, '14002', { environment: 'Production' });
    const v = await verifyEntitlement(prod2.port, 'install-p2', [signJws(kit.pki.good, sub.tx)]);
    check('P production rejects a JWS signed by the test chain', v.json?.premium === false && !v.json?.token, `${v.status} ${JSON.stringify(v.json)}`);
    check('P …refused at the signature, before any App Store Server API call', v.json?.reason === 'invalid_transaction' && kit.apple.hits === appleHitsBefore,
      `${JSON.stringify(v.json)} fakeAppleHits=${kit.apple.hits - appleHitsBefore}`);
  } finally { await prod2.stop(); }

  // A Railway deployment is strict even if NODE_ENV says "test".
  const volume = fs.mkdtempSync(path.join(os.tmpdir(), 'ws-rail-'));
  const rail = await startApi({ ...kit.env(), RAILWAY_ENVIRONMENT_NAME: 'production', RAILWAY_VOLUME_MOUNT_PATH: volume, PAID_AI_DB_PATH: path.join(volume, 'p.db') });
  try {
    const sub = activeSub(kit, '14003', { environment: 'Production' });
    const v = await verifyEntitlement(rail.port, 'install-rail', [signJws(kit.pki.good, sub.tx)]);
    check('P on Railway NODE_ENV=test does not enable test trust (signature refused)', v.status === 200 && v.json?.reason === 'invalid_transaction' && !v.json?.token,
      `${v.status} ${JSON.stringify(v.json)}`);
  } finally { await rail.stop(); }

  // On Railway a database outside the volume is refused (it would reset on deploy).
  const rail2 = await startApi({ ...kit.env(), RAILWAY_ENVIRONMENT_NAME: 'production', RAILWAY_VOLUME_MOUNT_PATH: volume,
    PAID_AI_DB_PATH: path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ws-ephemeral-')), 'p.db') });
  try {
    const v = await verifyEntitlement(rail2.port, 'install-rail2', [signJws(kit.pki.good, activeSub(kit, '14004', { environment: 'Production' }).tx)]);
    check('P on Railway a database off the volume → paid features off (503)', v.status === 503, `${v.status}`);
    check('P …and the reason is logged without secrets', /PAID_AI_DB_PATH is not on the Railway volume/.test(rail2.logs()));
  } finally { await rail2.stop(); }
}

// L — log hygiene across every server started above
function logHygiene(kit: Kit): void {
  console.log('\nL — logs');
  const logs = allLogs.join('\n');
  check('L no user sentence in any log', !logs.includes(MARKER));
  check('L no OpenAI key in any log', !logs.includes(FAKE_OPENAI_KEY) && !logs.includes(FAKE_OPENAI_KEY.slice(-8)));
  check('L no session token secret in any log', !logs.includes(TEST_TOKEN_SECRET));
  check('L no App Store JWS or certificate in any log', !logs.includes(kit.pki.good.x5c[0].slice(0, 40)) && !/eyJhbGciOiJFUzI1NiIs/.test(logs));
  check('L no In-App Purchase private key in any log', !logs.includes('PRIVATE KEY') && !logs.includes(kit.apiKey.privatePem.split('\n')[1]));
  check('L no session token in any log', !/ws1\.[A-Za-z0-9_-]{20,}\./.test(logs));
}

// ─── SB: Sentence Builder XP ledger and example copies (Sprint 8.5, A3 / A11) ──
//
//   A3 — XP for a sentence is decided on the server: PERFECT 10, ACCEPTABLE 5,
//   everything else 0, and at most 10 per target word per day per
//   subscription (the day's best reward, paid as the difference).  The award
//   has an id derived from the evaluation's duplicate key, so a replay returns
//   the same award and the client applies it once.  The ledger survives a
//   restart and serialises parallel writers.
//   A11 — an exact copy of the word's example (or of a sentence the app showed
//   on this card) earns nothing and costs no paid call.

// ─── M3: verify does not turn into one Apple API call per replay ─────────────
// A valid signed transaction replayed from many IPs used to cost one App Store
// Server API call each (Apple's quota is the app's, a 429 blocks new buyers).
// Apple's answer is reused for APPLE_RECHECK_REUSE_MS unless the device brings
// a newer transaction; concurrent verifies of one subscription share one call.

async function appleRecheckScenarios(kit: Kit): Promise<void> {
  console.log('\nM3 — Apple re-check reuse and single flight');
  const P = require('../backend/entitlement/entitlementPolicy');
  const t = 1_800_000_000_000;
  const rec = (o: Record<string, unknown> = {}) => ({ originalTransactionId: '1', environment: 'Production', productId: MONTHLY,
    expiresAt: t + 9e6, graceExpiresAt: null, revokedAt: null, autoRenew: true, status: 1, source: 'api', signedAt: t, updatedAt: t, ...o });
  const txOf = (o: Record<string, unknown> = {}) => ({ environment: 'Production', expiresAt: t + 9e6, revokedAt: null, ...o });
  check('M3 the reuse window is 60 s', P.APPLE_RECHECK_REUSE_MS === 60_000, String(P.APPLE_RECHECK_REUSE_MS));
  check('M3 Apple\'s answer seconds ago, same transaction → reused', P.reusableAppleCheck(rec(), txOf(), t + 59_000) === true);
  check('M3 …a signed notification counts as Apple\'s answer', P.reusableAppleCheck(rec({ source: 'notification' }), txOf(), t + 1000) === true);
  check('M3 60 s or older → asked again', P.reusableAppleCheck(rec(), txOf(), t + 60_000) === false);
  check('M3 a newer transaction (renewal, new purchase) → asked at once', P.reusableAppleCheck(rec(), txOf({ expiresAt: t + 9e6 + 1 }), t + 1000) === false);
  check('M3 a record from the device\'s copy alone (development) → asked', P.reusableAppleCheck(rec({ source: 'jws' }), txOf(), t + 1000) === false);
  check('M3 another App Store environment → asked', P.reusableAppleCheck(rec(), txOf({ environment: 'Sandbox' }), t + 1000) === false);
  check('M3 a record stamped in the future (clock moved back) → asked', P.reusableAppleCheck(rec(), txOf(), t - 1000) === false);
  check('M3 no record → asked', P.reusableAppleCheck(null, txOf(), t) === false);
  // The device's own signed copy says the transaction was revoked (refund): never answered from the
  // active record, even inside the window — Apple is asked.
  check('M3 a transaction carrying a revocation date → asked, never reused',
    P.reusableAppleCheck(rec(), txOf({ revokedAt: t + 500 }), t + 1000) === false);
  // At a billing transition the device brings no newer transaction, but Apple's answer may have changed
  // (renewed, grace period): an expiry passed since that answer → asked, never answered from the old record.
  check('M3 the paid period ended since Apple\'s answer → asked (renewal or grace may have started)',
    P.reusableAppleCheck(rec({ expiresAt: t + 30_000 }), txOf({ expiresAt: t + 30_000 }), t + 40_000) === false);
  check('M3 the grace period ended since Apple\'s answer → asked',
    P.reusableAppleCheck(rec({ status: 4, expiresAt: t - 9e6, graceExpiresAt: t + 30_000 }), txOf({ expiresAt: t - 9e6 }), t + 40_000) === false);
  check('M3 …an expiry already past at Apple\'s answer is no transition → reused',
    P.reusableAppleCheck(rec({ status: 2, expiresAt: t - 9e6 }), txOf({ expiresAt: t - 9e6 }), t + 40_000) === true);

  const dbFile = freshDb('m3');
  const api = await startApi(kit.env({ PAID_AI_DB_PATH: dbFile }));
  try {
    const sub = activeSub(kit, '8001');
    const jws = signJws(kit.pki.good, sub.tx);
    let hits = kit.apple.hits;
    const first = await verifyEntitlement(api.port, 'install-M3-0', [jws]);
    check('M3 the first verify asks Apple', first.json?.premium === true && kit.apple.hits === hits + 1, `${kit.apple.hits - hits}`);
    hits = kit.apple.hits;
    const replays = [];
    for (let i = 1; i <= 6; i++) replays.push(await verifyEntitlement(api.port, `install-M3-${i}`, [jws]));
    check('M3 the same transaction replayed from six devices within 60 s → no further Apple call, still Premium',
      kit.apple.hits === hits && replays.every(r => r.json?.premium === true), `apple=${kit.apple.hits - hits}`);

    const sub2 = activeSub(kit, '8002');
    const jws2 = signJws(kit.pki.good, sub2.tx);
    hits = kit.apple.hits;
    const burst = await Promise.all(Array.from({ length: 8 }, (_, i) => verifyEntitlement(api.port, `install-M3-b${i}`, [jws2])));
    check('M3 eight concurrent verifies of a new subscription → one Apple call', kit.apple.hits === hits + 1 &&
      burst.every(r => r.json?.premium === true), `apple=${kit.apple.hits - hits}`);

    // A refund inside the window: the device brings its revoked copy of 8002 seconds after Apple's
    // answer.  Apple is asked again (not answered from the active record) and the revocation applies.
    kit.apple.set({ ...sub2, status: 5, tx: { ...sub2.tx, revocationDate: Date.now() - 500, revocationReason: 0 } });
    hits = kit.apple.hits;
    const refunded = await verifyEntitlement(api.port, 'install-M3-b0',
      [signJws(kit.pki.good, { ...sub2.tx, revocationDate: Date.now() - 500, revocationReason: 0 })]);
    check('M3 a revoked transaction inside the window → Apple asked, revoked, no session', kit.apple.hits === hits + 1 &&
      refunded.json?.premium === false && refunded.json?.reason === 'revoked' && !refunded.json?.token,
      `apple=${kit.apple.hits - hits} ${JSON.stringify(refunded.json)}`);

    // A renewal: a newer transaction of the same subscription is checked with Apple at once.
    const renewed = { ...sub, tx: txPayload({ otid: '8001', tid: '80012', expiresDate: Date.now() + 50 * 86_400_000 }) };
    kit.apple.set(renewed);
    hits = kit.apple.hits;
    const r = await verifyEntitlement(api.port, 'install-M3-0', [signJws(kit.pki.good, renewed.tx)]);
    check('M3 a newer transaction is checked with Apple at once and its new expiry applies', kit.apple.hits === hits + 1 &&
      r.json?.premium === true && Date.parse(r.json?.entitlement?.expiresAt) === renewed.tx.expiresDate, `apple=${kit.apple.hits - hits} ${r.json?.entitlement?.expiresAt}`);

    // 61 s later (aged in the store): Apple is asked again and its change is seen.
    kit.apple.set({ ...renewed, status: 5, tx: { ...renewed.tx, revocationDate: Date.now() - 1000, revocationReason: 0 } });
    writeDb(dbFile, `UPDATE entitlements SET updated_at = updated_at - 61000 WHERE otid = '8001'`);
    hits = kit.apple.hits;
    const later = await verifyEntitlement(api.port, 'install-M3-0', [signJws(kit.pki.good, renewed.tx)]);
    check('M3 after the window Apple is asked again and a revocation it reports applies', kit.apple.hits === hits + 1 &&
      later.json?.premium === false && later.json?.reason === 'revoked', `apple=${kit.apple.hits - hits} ${JSON.stringify(later.json)}`);
  } finally {
    await api.stop();
  }
}

// ─── L4: a crash between "notification seen" and "applied" ───────────────────
// Before Sprint 8.5 the route marked the notificationUUID in its own write and
// applied the entitlement in a later one: a SIGKILL in between left the UUID
// marked, so Apple's retry was answered "duplicate" and a REFUND was lost.
// The worker runs the real route on the same database and dies (SIGKILL) as
// it writes the entitlement.

async function notificationCrashScenario(kit: Kit): Promise<void> {
  const dbFile = freshDb('l4');
  const api = await startApi(kit.env({ PAID_AI_DB_PATH: dbFile }));
  let worker: ChildProcess | null = null;
  try {
    const tok = await premiumToken(kit, api.port, '7101', 'install-L4');
    const refundTx = txPayload({ otid: '7101', expiresDate: Date.now() + 20 * 86_400_000, revocationDate: Date.now() - 1000 });
    const payload = signJws(kit.pki.good, {
      notificationType: 'REFUND', notificationUUID: 'uuid-l4-crash', version: '2.0', signedDate: Date.now(),
      data: { bundleId: TEST_BUNDLE_ID, environment: 'Production', signedTransactionInfo: signJws(kit.pki.good, refundTx) },
    });

    const port = await freePort();
    const w = spawn(TSX, [path.join(ROOT, 'scripts', 'support', 'notification-crash-worker.ts')], {
      cwd: os.tmpdir(), env: serverEnv(port, kit.env({ PAID_AI_DB_PATH: dbFile })) as NodeJS.ProcessEnv, stdio: ['ignore', 'pipe', 'pipe'],
    });
    worker = w;
    let out = '';
    w.stdout!.on('data', d => { out += d; });
    w.stderr!.on('data', d => { out += d; });
    if (!(await waitFor(() => out.includes('ready') || w.exitCode !== null, 20_000)) || w.exitCode !== null) {
      throw new Error(`crash worker did not start:\n${out.slice(-1500)}`);
    }
    const crashed = await postJson(port, '/api/apple/notifications', { signedPayload: payload }).catch(() => null);
    await waitFor(() => w.signalCode !== null || w.exitCode !== null, 5000);
    // tsx runs the worker in a child node process and reports its SIGKILL as exit 137.
    check('L4 the worker died (SIGKILL) while applying the REFUND, without answering',
      (w.signalCode === 'SIGKILL' || w.exitCode === 137) && crashed === null,
      `signal=${w.signalCode} exit=${w.exitCode} reply=${JSON.stringify(crashed)}`);

    const before = await analyze(api, tok);
    check('L4 …the crash applied nothing: Premium still on', before.status === 200, `${before.status}`);
    const retry = await postJson(api.port, '/api/apple/notifications', { signedPayload: payload });
    const after = await analyze(api, tok);
    check("L4 Apple's retry of the same notification is applied — the crash did not leave it marked as handled",
      retry.status === 200 && after.status === 402, `${retry.status} ${after.status}`);
    const marks = Number(readDb(dbFile, `SELECT COUNT(*) AS n FROM notifications WHERE uuid = 'uuid-l4-crash'`)[0]?.n ?? -1);
    check('L4 the notification is recorded once, with the refund', marks === 1, `marks=${marks}`);
  } finally {
    if (worker && worker.exitCode === null && worker.signalCode === null) worker.kill('SIGKILL');
    await api.stop();
  }
}

async function sentenceAwardUnits(): Promise<void> {
  console.log('\nSB — units: example-copy check, Sentence Builder XP ledger');
  let C: any = null, S: any = null, A: any = null;
  try { C = await import('../src/utils/exampleCopy'); } catch (e) { check('SB0 module utils/exampleCopy loads', false, String(e).slice(0, 160)); }
  try { A = await import('../backend/paidAi/sentenceAwards'); } catch (e) { check('SB0 module paidAi/sentenceAwards loads', false, String(e).slice(0, 160)); }
  S = await import('../backend/store/paidAiStore');

  if (C) {
    const ex = 'The company decided to open a new branch in a different city.';
    check('SB1 an exact copy is a copy (case, spaces, punctuation ignored)',
      C.isExampleCopy('  the company decided to open a new branch in a different city ', [ex]) === true);
    check('SB1 curly and straight apostrophes are the same', C.isExampleCopy('If you don’t hurry, you’ll miss it!', ["If you don't hurry, you'll miss it."]) === true);
    check('SB1 one changed word is NOT a copy (exact match only, no fuzzy rejection)',
      C.isExampleCopy('The company decided to open a new office in a different city.', [ex]) === false);
    check('SB1 an added word is NOT a copy', C.isExampleCopy('The big company decided to open a new branch in a different city.', [ex]) === false);
    check('SB1 an apostrophe typed or left out is punctuation ("dont" copies "don\'t")',
      C.isExampleCopy('If you dont hurry, youll miss it', ["If you don't hurry, you'll miss it."]) === true);
    check('SB1 any of several references can match', C.isExampleCopy('I decided.', ['She decided.', null, 'I decided!']) === true);
    check('SB1 nothing to compare with → not a copy', C.isExampleCopy('I decided.', []) === false && C.isExampleCopy('I decided.', [null, '', '  ']) === false);
    check('SB1 an empty / punctuation-only sentence never matches an empty reference', C.isExampleCopy('...', ['!!']) === false);

    // Which texts a Sentence Builder card keeps as copy references.  A
    // correction is the learner's OWN sentence, minimally edited: typing it
    // is fixing that sentence, which the result card invites ("düzeltirsen
    // +5 puan daha", "yapısal hata düzeltilmeli") — not copying a model.
    const refsOf = (shown: unknown, own: string): string[] | null =>
      typeof C.cardCopyReferences === 'function' ? C.cardCopyReferences(shown, own) : null;
    const typoCard = { localCorrected: 'She decided to leave early.', panelCorrected: 'She decided to leave early.', alternative: null, examples: [] };
    const typoRefs = refsOf(typoCard, 'She decidd to leave early.');
    check('SB1c a correction of the learner\'s own sentence (typo fix) is not a copy reference',
      typoRefs !== null && typoRefs.length === 0 && !C.isExampleCopy('She decided to leave early.', typoRefs), JSON.stringify(typoRefs));
    const structRefs = refsOf({ localCorrected: null, panelCorrected: 'She goes to school every day.', alternative: null, examples: [] }, 'She go to school every day.');
    check('SB1c a structural correction of the learner\'s sentence is not a copy reference either',
      structRefs !== null && structRefs.length === 0, JSON.stringify(structRefs));
    const otherCard = { localCorrected: null, panelCorrected: 'I decided to stay.', alternative: 'I made up my mind to stay.', examples: ['The company decided to open a new branch.', 'We decided to wait.'] };
    const otherRefs = refsOf(otherCard, 'I decide to stay.');
    check('SB1c an alternative phrasing and the examples stay copy references',
      otherRefs !== null && otherRefs.join('|') === 'I made up my mind to stay.|The company decided to open a new branch.|We decided to wait.', JSON.stringify(otherRefs));
    const sameRefs = refsOf({ localCorrected: null, panelCorrected: null, alternative: 'i decided to stay', examples: ['We decided to wait.'] }, 'I decided to stay!');
    check('SB1c a shown text equal to the learner\'s own sentence (case/punctuation) is not a reference',
      sameRefs !== null && sameRefs.join('|') === 'We decided to wait.', JSON.stringify(sameRefs));
  }

  if (A) {
    check('SB2 the target word key is trimmed, lower-cased and NFKC-normalised', A.sentenceWordKey('  Decide ') === 'decide' && A.sentenceWordKey('ＤＥＣＩＤＥ') === 'decide');
    check('SB2 the award id is a 32-hex hash of the evaluation key, never the key itself',
      /^[0-9a-f]{32}$/.test(A.awardIdFor('k'.repeat(64))) && A.awardIdFor('a') !== A.awardIdFor('b') && !A.awardIdFor('abc').includes('abc'));
    check('SB2 the award id is stable: the same evaluation key always gives the same id', A.awardIdFor('k'.repeat(64)) === A.awardIdFor('k'.repeat(64)));
    check('SB2 the built-in examples of a word are found (case-insensitive)', A.builtInExamplesFor('Decide').some((e: string) => e.startsWith('The company decided')));
    check('SB2 an unknown word has no built-in example', A.builtInExamplesFor('zebraquokka').length === 0);
    const r = (verdict: string, verified = true, local = 'perfect') => A.verdictReward({ verdict, verified }, { status: local });
    check('SB2 verdict rewards: PERFECT 10 + evidence, ACCEPTABLE 5 + evidence, FLAWED / REJECTED 0, unverified 0',
      JSON.stringify([r('PERFECT'), r('ACCEPTABLE'), r('FLAWED'), r('REJECTED'), r('PERFECT', false)]) ===
      JSON.stringify([{ verdictXp: 10, evidence: true }, { verdictXp: 5, evidence: true }, { verdictXp: 0, evidence: false }, { verdictXp: 0, evidence: false }, { verdictXp: 0, evidence: false }]));
  }

  // ── Ledger arithmetic, idempotency, restart ─────────────────────────────────
  const file = freshDb('sbledger');
  let st = S.openPaidAiStore(file);
  const rec = (o: Record<string, unknown>) => {
    try {
      return st.recordSentenceAward({ subject: 'sub:5001', installId: 'install-a', attemptId: 'attempt-00000001', day: '2026-12-05', wordKey: 'decide', verdictXp: 10, evidence: true, now: Date.now(), ...o });
    } catch (e) { return { error: String(e).slice(0, 120) }; }
  };
  const id = (n: number) => n.toString(16).padStart(32, '0');
  const p1 = rec({ awardId: id(1) });
  check('SB3 first PERFECT of the day for a word → +10', p1.xp === 10 && p1.verdictXp === 10 && p1.evidence === true && p1.awardId === id(1), JSON.stringify(p1));
  const p2 = rec({ awardId: id(2), attemptId: 'attempt-00000002' });
  check('SB3 PERFECT then PERFECT → the second pays 0 (evidence still recorded)', p2.xp === 0 && p2.evidence === true, JSON.stringify(p2));
  const p1again = rec({ awardId: id(1), verdictXp: 5 });
  check('SB3 the same award id again returns the stored award, unchanged (replay, double tap)',
    p1again.xp === 10 && p1again.verdictXp === 10, JSON.stringify(p1again));
  const a1 = rec({ awardId: id(3), wordKey: 'adopt', verdictXp: 5 });
  const a2 = rec({ awardId: id(4), wordKey: 'adopt', verdictXp: 10 });
  const a3 = rec({ awardId: id(5), wordKey: 'adopt', verdictXp: 10 });
  check('SB3 ACCEPTABLE → +5, then PERFECT → +5, then PERFECT → 0', a1.xp === 5 && a2.xp === 5 && a3.xp === 0, `${a1.xp} ${a2.xp} ${a3.xp}`);
  const f1 = rec({ awardId: id(6), wordKey: 'number', verdictXp: 0, evidence: false });
  const f2 = rec({ awardId: id(7), wordKey: 'number', verdictXp: 10 });
  check('SB3 FLAWED → 0 (no evidence), then PERFECT → +10', f1.xp === 0 && f1.evidence === false && f2.xp === 10, `${f1.xp} ${f2.xp}`);
  const down = rec({ awardId: id(8), wordKey: 'number', verdictXp: 5 });
  check('SB3 ACCEPTABLE after PERFECT → 0 (the best of the day stays 10)', down.xp === 0, `${down.xp}`);
  const nextDay = rec({ awardId: id(9), day: '2026-12-06' });
  check('SB3 the next UTC day the word can earn again', nextDay.xp === 10, `${nextDay.xp}`);
  const otherSub = rec({ awardId: id(10), subject: 'sub:5002' });
  const sandbox  = rec({ awardId: id(11), subject: 'sbx:5001' });
  check('SB3 another subscription and the Sandbox subject have their own ledgers', otherSub.xp === 10 && sandbox.xp === 10, `${otherSub.xp} ${sandbox.xp}`);
  st.close();
  st = S.openPaidAiStore(file);
  const afterRestart = rec({ awardId: id(1) });
  const newAfterRestart = rec({ awardId: id(12), attemptId: 'attempt-00000003' });
  check('SB3 after a restart a replay returns the same award, and the day\'s cap still holds',
    afterRestart.xp === 10 && afterRestart.awardId === id(1) && newAfterRestart.xp === 0, `${afterRestart.xp} ${newAfterRestart.xp}`);
  const rows = readDb(file, `SELECT COUNT(*) AS n FROM sb_awards WHERE award_id = '${id(1)}'`)[0]?.n;
  check('SB3 one stored row per award id', Number(rows) === 1, String(rows));

  // ── Recovery lookup: only the caller's own subscription and device ─────────
  const ids = (list: any[]) => list.map(a => a.awardId).sort().join(',');
  const mine = st.findSentenceAwards('sub:5001', 'install-a', ['attempt-00000001', 'attempt-00000002']);
  const expectMine = readDb(file, `SELECT award_id AS awardId FROM sb_awards WHERE subject = 'sub:5001' AND install_id = 'install-a'
    AND attempt_id IN ('attempt-00000001', 'attempt-00000002')`);
  check('SB5 the caller\'s attempts are found (every award of each attempt, and only those)',
    mine.length >= 2 && ids(mine) === ids(expectMine) && mine.some((a: any) => a.attemptId === 'attempt-00000002') &&
    !mine.some((a: any) => a.awardId === id(10) || a.awardId === id(11)), `${ids(mine)} vs ${ids(expectMine)}`);
  check('SB5 another device of the same subscription gets nothing', st.findSentenceAwards('sub:5001', 'install-b', ['attempt-00000001']).length === 0);
  const theirs = st.findSentenceAwards('sub:5002', 'install-a', ['attempt-00000001', 'attempt-00000002']);
  check('SB5 another subscription gets only its own award, never the caller\'s', ids(theirs) === id(10), ids(theirs));
  check('SB5 the Sandbox subject is a different subscription', ids(st.findSentenceAwards('sbx:5001', 'install-a', ['attempt-00000001'])) === id(11));
  check('SB5 no attempt ids → nothing', st.findSentenceAwards('sub:5001', 'install-a', []).length === 0);
  const capped = rec({ awardId: id(14), wordKey: 'cap', verdictXp: 50 });
  check('SB3 the store never grants more than the daily cap, whatever it is asked', capped.xp === 10 && capped.verdictXp === 10, JSON.stringify(capped));

  // ── Pruning ─────────────────────────────────────────────────────────────────
  const old = Date.UTC(2026, 11, 1);
  rec({ awardId: id(13), day: '2026-12-01', wordKey: 'old', now: old });
  st.prune(Date.UTC(2026, 11, 5, 12));
  check('SB6 awards older than three days and their ledger days are pruned',
    Number(readDb(file, `SELECT COUNT(*) AS n FROM sb_awards WHERE award_id = '${id(13)}'`)[0]?.n) === 0 &&
    Number(readDb(file, `SELECT COUNT(*) AS n FROM sb_xp_ledger WHERE day = '2026-12-01'`)[0]?.n) === 0);
  check('SB6 …today\'s ledger stays', Number(readDb(file, `SELECT COUNT(*) AS n FROM sb_xp_ledger WHERE day = '2026-12-05'`)[0]?.n) > 0);
  st.close();

  // ── Opening while another process holds the file ──────────────────────────
  //   The busy timeout must be set before the first statement that touches
  //   the file: otherwise a second process opening the store at the same
  //   moment fails at once with "database is locked" instead of waiting.
  const lockFile = freshDb('sblock');
  S.openPaidAiStore(lockFile).close();
  const holder = spawn(process.execPath, ['--no-warnings', '-e', `
    const { DatabaseSync } = require('node:sqlite');
    const db = new DatabaseSync(${JSON.stringify(lockFile)});
    db.exec('PRAGMA locking_mode = EXCLUSIVE');
    db.exec('BEGIN EXCLUSIVE'); db.exec('COMMIT');
    process.stdout.write('locked\\n');
    const until = Date.now() + 1200; while (Date.now() < until) {}
    db.exec('PRAGMA locking_mode = NORMAL'); db.prepare('SELECT 1').get();
    db.close();
  `], { stdio: ['ignore', 'pipe', 'ignore'] });
  await new Promise(resolve => holder.stdout!.once('data', resolve));
  let lockErr = '';
  const lockT0 = Date.now();
  try { S.openPaidAiStore(lockFile).close(); } catch (e) { lockErr = String(e).slice(0, 120); }
  check('SB4 opening the store while another process briefly holds the file waits for it instead of failing',
    lockErr === '' && Date.now() - lockT0 >= 500, lockErr || `${Date.now() - lockT0} ms`);
  await new Promise(resolve => { if (holder.exitCode !== null) resolve(null); else holder.once('exit', resolve); });

  // ── Two processes racing on one file ───────────────────────────────────────
  const raceFile = freshDb('sbrace');
  S.openPaidAiStore(raceFile).close();
  const worker = path.join(ROOT, 'scripts', 'support', 'award-race-worker.ts');
  const startAt = Date.now() + 3000;                  // both start together (as U4b)
  const runWorker = (tag: string) => new Promise<string>(resolve => {
    const c = spawn(TSX, [worker, raceFile, tag, '25', String(startAt)], { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    c.stdout!.on('data', d => { out += d; });
    c.stderr!.on('data', d => { err += d; });
    c.on('exit', code => resolve(code === 0 ? out.trim() : `exit ${code}: ${err.slice(-200)}`));
  });
  const [ra, rb] = await Promise.all([runWorker('a'), runWorker('b')]);
  const total = Number(ra) + Number(rb);
  check('SB4 two processes recording 50 PERFECT awards for one word together pay exactly 10', total === 10, `a=${ra} b=${rb}`);
  check('SB4 …and every award was stored', Number(readDb(raceFile, `SELECT COUNT(*) AS n FROM sb_awards`)[0]?.n) === 50);
}

async function sentenceAwardScenarios(kit: Kit): Promise<void> {
  console.log('\nSB — HTTP: rewards in the analysis response, recovery, example copies');
  const db = freshDb('sbhttp');
  const env = kit.env({ PAID_AI_DB_PATH: db, PREMIUM_DAILY_AI_ANALYSES: '30' });
  let api = await startApi(env);
  const awards = (token: string | null, body: unknown) =>
    postJson(api.port, '/api/sentence-analysis/awards', body, token ? { authorization: `Bearer ${token}` } : {});
  const used = () => Number(readDb(db, `SELECT COALESCE(SUM(used), 0) AS n FROM usage`)[0]?.n ?? 0);
  try {
    const tok = await premiumToken(kit, api.port, '18001', 'install-sb1');
    const s1 = freshSentence();
    model.hits = 0; model.mode = 'ok';
    const r1 = await analyzeRaw(api, tok, analysisBody(s1, { attemptId: 'attempt-sb000001' }));
    const w1 = r1.json?.reward;
    check('SB7 a PERFECT evaluation carries its reward: +10, use evidence, award id, attempt, word',
      r1.status === 200 && w1?.xp === 10 && w1?.verdictXp === 10 && w1?.evidence === true && /^[0-9a-f]{32}$/.test(w1?.awardId ?? '') &&
      w1?.attemptId === 'attempt-sb000001' && w1?.wordKey === 'decide', JSON.stringify(w1));
    const r2 = await analyzeRaw(api, tok, analysisBody(freshSentence(), { attemptId: 'attempt-sb000002' }));
    check('SB8 a second PERFECT for the same word the same day pays 0 — the analysis still runs (cap never blocks practice)',
      r2.status === 200 && r2.json?.verdict === 'PERFECT' && r2.json?.reward?.xp === 0 && r2.json?.reward?.evidence === true &&
      r2.json?.reward?.awardId !== w1?.awardId && model.hits === 2, JSON.stringify(r2.json?.reward));
    await settledDb(db);
    const r1again = await analyzeRaw(api, tok, analysisBody(s1, { attemptId: 'attempt-sb000001' }));
    check('SB9 a replay of the same attempt returns the SAME award (the client applies it once)',
      r1again.replay === 'true' && r1again.json?.reward?.awardId === w1?.awardId && r1again.json?.reward?.xp === 10 && model.hits === 2,
      `replay=${r1again.replay} ${JSON.stringify(r1again.json?.reward)}`);
    check('SB9 …and no second award row', Number(readDb(db, `SELECT COUNT(*) AS n FROM sb_awards WHERE award_id = '${w1?.awardId}'`)[0]?.n) === 1);
    // shown[] is reference material for the copy check, not part of the
    // evaluation: the same attempt sent with what the card showed since is
    // still the same request.
    const r1shown = await analyzeRaw(api, tok, analysisBody(s1, { attemptId: 'attempt-sb000001', shown: ['A sentence the card showed after the first answer.'] }));
    check('SB9 the same attempt with a different shown[] is still a replay (same award, no model call)',
      r1shown.replay === 'true' && r1shown.json?.reward?.awardId === w1?.awardId && model.hits === 2,
      `replay=${r1shown.replay} hits=${model.hits} ${JSON.stringify(r1shown.json?.reward)}`);
    // The stored result lives an hour; after that the same request is evaluated
    // again.  It is the same evaluation, so it must be the same award.
    await settledDb(db);
    writeDb(db, `DELETE FROM reservations WHERE state = 'done'`);
    const r1late = await analyzeRaw(api, tok, analysisBody(s1, { attemptId: 'attempt-sb000001' }));
    check('SB9 after the stored result expired, the same attempt is evaluated again but keeps its award id and pays nothing new',
      r1late.status === 200 && r1late.replay !== 'true' && model.hits === 3 && r1late.json?.reward?.awardId === w1?.awardId && r1late.json?.reward?.xp === 10 &&
      Number(readDb(db, `SELECT COUNT(*) AS n FROM sb_awards WHERE award_id = '${w1?.awardId}'`)[0]?.n) === 1,
      `replay=${r1late.replay} hits=${model.hits} ${JSON.stringify(r1late.json?.reward)}`);

    model.mode = 'acceptable';
    const acc = await analyzeRaw(api, tok, analysisBody(freshSentence(), { attemptId: 'attempt-sb000003', targetWord: 'adopt' }));
    model.mode = 'ok';
    const per = await analyzeRaw(api, tok, analysisBody(freshSentence(), { attemptId: 'attempt-sb000004', targetWord: 'adopt' }));
    check('SB10 ACCEPTABLE → +5, then PERFECT → +5 (the day\'s total equals the best reward)',
      acc.json?.verdict === 'ACCEPTABLE' && acc.json?.reward?.xp === 5 && per.json?.reward?.xp === 5,
      `${acc.json?.verdict} ${acc.json?.reward?.xp} ${per.json?.reward?.xp}`);
    model.mode = 'flawed';
    const fl = await analyzeRaw(api, tok, analysisBody(freshSentence(), { attemptId: 'attempt-sb000005', targetWord: 'number' }));
    model.mode = 'ok';
    const fp = await analyzeRaw(api, tok, analysisBody(freshSentence(), { attemptId: 'attempt-sb000006', targetWord: 'number' }));
    check('SB11 FLAWED → 0 and no evidence, then PERFECT → +10',
      fl.json?.verdict === 'FLAWED' && fl.json?.reward?.xp === 0 && fl.json?.reward?.evidence === false && fp.json?.reward?.xp === 10,
      `${fl.json?.verdict} ${JSON.stringify(fl.json?.reward)} ${fp.json?.reward?.xp}`);

    model.mode = 'error500';
    const fb = await analyzeRaw(api, tok, analysisBody(freshSentence(), { attemptId: 'attempt-sb000007', targetWord: 'yesterday' }));
    model.mode = 'ok';
    model.mode = 'unusable';
    const un = await analyzeRaw(api, tok, analysisBody(freshSentence(), { attemptId: 'attempt-sb000008', targetWord: 'yesterday' }));
    model.mode = 'ok';
    check('SB12 an unusable model answer (unverified) carries no reward and stores no award',
      un.status === 200 && un.json?.verified !== true && (un.json?.reward ?? null) === null &&
      Number(readDb(db, `SELECT COUNT(*) AS n FROM sb_awards WHERE attempt_id = 'attempt-sb000008'`)[0]?.n) === 0,
      `${un.json?.verified} ${JSON.stringify(un.json?.reward)}`);
    check('SB12 a fallback (model unavailable) carries no reward and stores no award',
      fb.status === 200 && fb.json?.verified === false && (fb.json?.reward ?? null) === null &&
      Number(readDb(db, `SELECT COUNT(*) AS n FROM sb_awards WHERE attempt_id = 'attempt-sb000007'`)[0]?.n) === 0,
      JSON.stringify(fb.json?.reward));

    // ── Recovery ──────────────────────────────────────────────────────────────
    const hitsBefore = model.hits;
    const rec = await awards(tok, { attemptIds: ['attempt-sb000001', 'attempt-sb000002', 'attempt-sb000007'] });
    const got = (rec.json?.awards ?? []) as any[];
    check('SB13 the recovery endpoint returns this device\'s awards for its attempt ids',
      rec.status === 200 && got.length === 2 && got.some(a => a.awardId === w1?.awardId && a.xp === 10) && got.some(a => a.attemptId === 'attempt-sb000002' && a.xp === 0),
      `${rec.status} ${JSON.stringify(rec.json)}`);
    const tokOtherDevice = await premiumToken(kit, api.port, '18001', 'install-sb2');
    const recOther = await awards(tokOtherDevice, { attemptIds: ['attempt-sb000001'] });
    const tokOtherSub = await premiumToken(kit, api.port, '18002', 'install-sb3');
    const recOtherSub = await awards(tokOtherSub, { attemptIds: ['attempt-sb000001'] });
    check('SB13 another device or another subscription recovers nothing',
      recOther.status === 200 && (recOther.json?.awards ?? []).length === 0 && recOtherSub.status === 200 && (recOtherSub.json?.awards ?? []).length === 0,
      `${JSON.stringify(recOther.json)} ${JSON.stringify(recOtherSub.json)}`);
    const recAnon = await awards(null, { attemptIds: ['attempt-sb000001'] });
    const recBad = await awards(tok, { attemptIds: ['x'] });
    const recMany = await awards(tok, { attemptIds: Array.from({ length: 21 }, (_, i) => `attempt-many${String(i).padStart(4, '0')}`) });
    check('SB13 anonymous → 401; malformed or oversized → 400', recAnon.status === 401 && recBad.status === 400 && recMany.status === 400,
      `${recAnon.status} ${recBad.status} ${recMany.status}`);
    check('SB13 recovery never calls the model', model.hits === hitsBefore, `${model.hits - hitsBefore}`);

    // ── Example copies (A11) ──────────────────────────────────────────────────
    await settledDb(db);
    const usedBefore = used();
    const hitsCopy = model.hits;
    const copy = await analyzeRaw(api, tok, analysisBody('the company decided to open a new branch in a different city', { attemptId: 'attempt-sbcopy01' }));
    check('SB14 an exact copy of the word\'s built-in example → 422 example_copy',
      copy.status === 422 && copy.json?.code === 'example_copy', `${copy.status} ${JSON.stringify(copy.json)}`);
    const shownCopy = await analyzeRaw(api, tok, analysisBody(`I decided to keep the ${MARKER} at home.`, {
      attemptId: 'attempt-sbcopy02', shown: [`I decided to keep the ${MARKER} at home!`, 'Another shown sentence.'],
    }));
    check('SB14 an exact copy of a sentence the app showed on this card (shown[]) → 422 example_copy',
      shownCopy.status === 422 && shownCopy.json?.code === 'example_copy', `${shownCopy.status} ${JSON.stringify(shownCopy.json)}`);
    await settledDb(db);
    check('SB14 a copy makes no model call and uses no quota', model.hits === hitsCopy && used() === usedBefore, `hits=${model.hits - hitsCopy} used=${used() - usedBefore}`);
    const near = await analyzeRaw(api, tok, analysisBody('The company decided to open a new office in a different city.', { attemptId: 'attempt-sbcopy03' }));
    check('SB14 a sentence one word away from the example is evaluated normally (no fuzzy rejection)',
      near.status === 200 && near.json?.verified === true && model.hits === hitsCopy + 1, `${near.status} hits=${model.hits - hitsCopy}`);
    const anonCopy = await analyze(api, null, analysisBody('The company decided to open a new branch in a different city.'));
    check('SB14 the copy check does not bypass the Premium gate (anonymous → 401)', anonCopy.status === 401, `${anonCopy.status}`);
    const tooMany = await analyze(api, tok, analysisBody(freshSentence(), { shown: Array.from({ length: 9 }, (_, i) => `Shown ${i}.`) }));
    const tooLong = await analyze(api, tok, analysisBody(freshSentence(), { shown: ['a'.repeat(801)] }));
    check('SB15 shown[] is bounded (≤ 8 entries, ≤ 800 characters each) → 400 otherwise',
      tooMany.status === 400 && tooLong.status === 400, `${tooMany.status} ${tooLong.status}`);

    // ── Parallel requests for one word ────────────────────────────────────────
    const par = await Promise.all([1, 2, 3].map(i =>
      analyzeRaw(api, tok, analysisBody(freshSentence(), { attemptId: `attempt-sbpar00${i}`, targetWord: 'yesterday' }))));
    const parXp = par.reduce((a, r) => a + (r.json?.reward?.xp ?? 0), 0);
    check('SB17 three parallel PERFECT evaluations of one word pay 10 in total', par.every(r => r.status === 200) && parXp === 10,
      par.map(r => `${r.status}:${r.json?.reward?.xp}`).join(' '));
  } finally { await api.stop(); }

  // ── Restart ───────────────────────────────────────────────────────────────
  api = await startApi(env);
  try {
    const tok = await premiumToken(kit, api.port, '18001', 'install-sb1');
    const again = await postJson(api.port, '/api/sentence-analysis/awards', { attemptIds: ['attempt-sb000001'] }, { authorization: `Bearer ${tok}` });
    const fresh = await analyzeRaw(api, tok, analysisBody(freshSentence(), { attemptId: 'attempt-sb000009' }));
    check('SB16 after a server restart the award is still recoverable and the day\'s cap still holds',
      (again.json?.awards ?? []).some((a: any) => a.xp === 10) && fresh.status === 200 && fresh.json?.reward?.xp === 0,
      `${JSON.stringify(again.json)} ${JSON.stringify(fresh.json?.reward)}`);
  } finally { await api.stop(); }
}

// ─── SC: the app's Sentence Builder service against the real server ──────────
//
// src/services/detailedAnalysisService.ts as the app runs it (react-native
// faked to Platform only), its requests redirected to a real server with the
// fake model.  The award the screen applies is the one this service parses.
async function sentenceAwardClientScenarios(kit: Kit): Promise<void> {
  console.log('\nSC — the app\'s Sentence Builder service against the real server');
  require('./support/store-fakes.cjs');
  let svc: any = null;
  let base = '';
  try {
    svc = require('../src/services/detailedAnalysisService');
    base = require('../src/config/apiConfig').API_BASE_URL;
  } catch (e) { check('SC0 detailedAnalysisService loads under the fakes', false, String(e).slice(0, 200)); return; }
  const db = freshDb('sbclient');
  const api = await startApi(kit.env({ PAID_AI_DB_PATH: db, PREMIUM_DAILY_AI_ANALYSES: '30' }));
  const realFetch = globalThis.fetch;
  const sent: Array<{ path: string; body: any; auth: string | null }> = [];
  globalThis.fetch = (async (input: unknown, init?: RequestInit) => {
    const url = String(input);
    // Only the app's requests are redirected; the test kit's own go as they are.
    if (!url.startsWith(base)) return realFetch(input as string, init);
    const path = url.slice(base.length);
    const headers = (init?.headers ?? {}) as Record<string, string>;
    sent.push({ path, body: init?.body ? JSON.parse(String(init.body)) : null, auth: headers.Authorization ?? null });
    return realFetch(`http://127.0.0.1:${api.port}${path}`, init);
  }) as typeof fetch;
  const session = (otid: string, install: string, first?: string) => {
    const calls = { fresh: 0, renew: 0 };
    return {
      calls,
      async getToken(renew: boolean) {
        if (renew) calls.renew++; else calls.fresh++;
        if (!renew && first) return { kind: 'token', token: first };
        return { kind: 'token', token: await premiumToken(kit, api.port, otid, install) };
      },
    };
  };
  const input = (sentence: string, extra: Record<string, unknown> = {}) =>
    ({ ...analysisBody(sentence), userLevel: 'medium', ...extra });
  const refusal = async (p: Promise<unknown>) => {
    try { await p; return 'resolved'; } catch (e: any) { return e?.name === 'PaidAiDeniedError' ? e.denial?.kind : `threw ${String(e).slice(0, 80)}`; }
  };
  try {
    const me = session('18501', 'install-sc1');
    model.hits = 0; model.mode = 'ok';
    const s1 = freshSentence();
    const r1 = await svc.analyzeSentenceDetailed(input(s1, { attemptId: 'attempt-sc000001' }), me);
    check('SC1 a verified PERFECT carries the server\'s award, parsed: +10, use evidence, this attempt',
      r1.verified === true && r1.verdict === 'PERFECT' && r1.reward?.xp === 10 && r1.reward?.evidence === true &&
      /^[0-9a-f]{32}$/.test(r1.reward?.awardId ?? '') && r1.reward?.attemptId === 'attempt-sc000001',
      `${r1.verified} ${r1.verdict} ${JSON.stringify(r1.reward)}`);
    const req1 = sent.find(r => r.path === '/api/sentence-analysis/detailed');
    check('SC1 the request carries the attempt id and the session token', req1?.body?.attemptId === 'attempt-sc000001' && /^Bearer /.test(req1?.auth ?? ''));
    const r1again = await svc.analyzeSentenceDetailed(input(s1, { attemptId: 'attempt-sc000001' }), me);
    check('SC2 the same attempt again → the same award id (the app applies it once)', r1again.reward?.awardId === r1.reward?.awardId && model.hits === 1,
      `${r1again.reward?.awardId} hits=${model.hits}`);
    const r2 = await svc.analyzeSentenceDetailed(input(freshSentence(), { attemptId: 'attempt-sc000002' }), me);
    check('SC2 another PERFECT for the word the same day → a new award worth 0, still use evidence',
      r2.reward?.xp === 0 && r2.reward?.evidence === true && r2.reward?.awardId !== r1.reward?.awardId, JSON.stringify(r2.reward));

    const hitsCopy = model.hits;
    sent.length = 0;
    const shownSentence = `We decided to bring the ${MARKER} along.`;
    const copied = await refusal(svc.analyzeSentenceDetailed(
      input(`we decided to bring the ${MARKER} along`, { attemptId: 'attempt-sc000003', shown: ['Something else.', shownSentence] }), me));
    check('SC3 copying a sentence the card showed → refused as example_copy (no fallback analysis)', copied === 'example_copy', String(copied));
    check('SC3 the shown sentences travel with the request', JSON.stringify(sent[0]?.body?.shown) === JSON.stringify(['Something else.', shownSentence]));
    const builtIn = await refusal(svc.analyzeSentenceDetailed(
      input('The company decided to open a new branch in a different city.', { attemptId: 'attempt-sc000004' }), me));
    check('SC4 copying the word\'s built-in example → example_copy, even with no shown list', builtIn === 'example_copy', String(builtIn));
    check('SC4 a copy makes no model call', model.hits === hitsCopy, `${model.hits - hitsCopy}`);

    model.mode = 'error500';
    const fb = await svc.analyzeSentenceDetailed(input(freshSentence(), { attemptId: 'attempt-sc000005', targetWord: 'adopt' }), me);
    model.mode = 'unusable';
    const un = await svc.analyzeSentenceDetailed(input(freshSentence(), { attemptId: 'attempt-sc000006', targetWord: 'adopt' }), me);
    model.mode = 'ok';
    check('SC5 a fallback or an unusable model answer is unverified and carries no award (the app never makes AI XP)',
      fb.verified !== true && fb.reward === undefined && un.verified !== true && un.reward === undefined,
      `${fb.verified} ${JSON.stringify(fb.reward)} ${un.verified} ${JSON.stringify(un.reward)}`);

    const hitsRec = model.hits;
    const rec = await svc.recoverSentenceAwards(['attempt-sc000001', 'attempt-sc000002', 'attempt-sc000005', 'attempt-unknown1'], me);
    check('SC6 recovery returns this device\'s awards, parsed, for the attempts that have one',
      Array.isArray(rec) && rec.length === 2 && rec.some((a: any) => a.awardId === r1.reward?.awardId && a.xp === 10) &&
      rec.some((a: any) => a.awardId === r2.reward?.awardId && a.xp === 0), JSON.stringify(rec));
    const other = await svc.recoverSentenceAwards(['attempt-sc000001'], session('18501', 'install-sc2'));
    check('SC6 another device of the subscription recovers nothing', Array.isArray(other) && other.length === 0, JSON.stringify(other));
    const stale = session('18501', 'install-sc1', 'not-a-valid-token');
    const renewed = await svc.recoverSentenceAwards(['attempt-sc000001'], stale);
    check('SC7 a refused token is renewed once and the recovery succeeds',
      Array.isArray(renewed) && renewed.length === 1 && renewed[0].awardId === r1.reward?.awardId && stale.calls.renew === 1,
      `${JSON.stringify(renewed)} renew=${stale.calls.renew}`);
    const many = ['attempt-sc000001', ...Array.from({ length: 24 }, (_, i) => `attempt-scmany${String(i).padStart(3, '0')}`)];
    const capped = await svc.recoverSentenceAwards(many, me);
    check('SC9 more pending attempts than the server takes → the app asks for at most 20 (no 400)',
      Array.isArray(capped) && capped.length === 1 && capped[0].awardId === r1.reward?.awardId, JSON.stringify(capped));
    sent.length = 0;
    const notPremium = await svc.recoverSentenceAwards(['attempt-sc000001'], { getToken: async () => ({ kind: 'not_premium', reason: 'expired' }) });
    check('SC8 without Premium the recovery is not attempted (null, no request)', notPremium === null && sent.length === 0, `${JSON.stringify(notPremium)} ${sent.length}`);
    check('SC8 recovery never calls the model', model.hits === hitsRec, `${model.hits - hitsRec}`);
  } finally {
    globalThis.fetch = realFetch;
    model.mode = 'ok';
    await api.stop();
  }
}

async function main(): Promise<void> {
  await startFake(model, (_req, res) => {
    if (model.mode === 'hold') { model.held.push(res); return; }
    if (model.mode === 'error500') { res.writeHead(500, { 'Content-Type': 'application/json' }); res.end('{"error":{"message":"x"}}'); return; }
    // One failed attempt, then success: the OpenAI SDK retries once by itself.
    if (model.mode === 'error500once') { model.mode = 'ok'; res.writeHead(500, { 'Content-Type': 'application/json' }); res.end('{"error":{"message":"x"}}'); return; }
    // A billed completion whose content is unusable — what a prompt-steered
    // model returns to force the fallback path.
    if (model.mode === 'unusable') { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(completion('{"status":"partial","issues":[]}')); return; }
    // Sentence Builder rewards (SB): a surface-only issue → ACCEPTABLE, a tense error → FLAWED.
    if (model.mode === 'acceptable') { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(completion(JSON.stringify({ ...PERFECT, issues: [{ type: 'capitalization', severity: 'warning', span: 'She', messageTr: 'Büyük harf kullanımını kontrol et.' }] }))); return; }
    if (model.mode === 'flawed') { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(completion(JSON.stringify({ ...PERFECT, status: 'partial', score: 55, grammarScore: 50, shortFeedbackTr: 'Fiil zamanı hatalı.', issues: [{ type: 'tense', severity: 'error', span: 'decided', messageTr: '"decided" zaman hatası.' }] }))); return; }
    res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(completion());
  });
  await startFake(lt, (_req, res) => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end('{"matches":[]}'); });
  await startFake(deepl, (_req, res) => {
    // 'hold' never answers: the server's own timeout must decide.
    if (deepl.mode === 'hold') { deepl.held.push(res); return; }
    res.writeHead(200, { 'Content-Type': 'application/json' }); res.end('{"translations":[{"text":"sakin"}]}');
  });
  await startFake(mymem, (_req, res) => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end('{"responseData":{"translatedText":"cesur","match":1},"responseStatus":200}'); });
  const kit = await createKit();

  try {
    await units(kit);
    await envUnits();
    await savingsUnits();
    await httpScenarios(kit);
    await httpPolicyScenarios(kit);
    await hardeningScenarios(kit);
    await notificationCrashScenario(kit);
    await appleRecheckScenarios(kit);
    await sentenceAwardUnits();
    await sentenceAwardScenarios(kit);
    await sentenceAwardClientScenarios(kit);
    await salesScenarios(kit);
    await productionScenarios(kit);
    logHygiene(kit);
  } catch (e) {
    check('suite ran to completion', false, String((e as Error)?.stack ?? e).slice(0, 600));
  } finally {
    for (const f of [model, lt, deepl, mymem]) { f.server?.closeAllConnections(); f.server?.close(); }
    kit.apple.close();
  }

  console.log(`\nentitlement security: ${passed} passed, ${failures.length} failed`);
  if (failures.length) {
    console.log('\nFailures:');
    for (const f of failures) console.log(`  ✗ ${f}`);
    process.exit(1);
  }
}

main();
