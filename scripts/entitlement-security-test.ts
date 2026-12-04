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

import { signJws, txPayload, renewalPayload, TEST_BUNDLE_ID, MONTHLY } from './support/testApplePki';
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

type Fake = { hits: number; port: number; server: http.Server | null; held: http.ServerResponse[]; mode: 'ok' | 'hold' | 'error500' | 'error500once' | 'unusable'; lastBody?: string };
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

async function startApi(env: Record<string, string>): Promise<Api> {
  const port = await freePort();
  const full: Record<string, string> = {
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
  const store = require('./support/store-fakes.cjs') as { calls: { requestPurchase: number; getAvailablePurchases: number }; state: any };
  let svc: any = null;
  try { svc = require('../src/services/subscriptionService'); } catch (e) { check('S62 subscriptionService loads under the store fakes', false, String(e).slice(0, 200)); return; }
  const realFetch = globalThis.fetch;
  let target: number | null = null;
  const requested: string[] = [];
  globalThis.fetch = (async (input: unknown, init?: RequestInit) => {
    const url = String(input);
    requested.push(url.replace('http://localhost:8787', ''));
    if (target === null) throw new TypeError('network request failed');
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

async function main(): Promise<void> {
  await startFake(model, (_req, res) => {
    if (model.mode === 'hold') { model.held.push(res); return; }
    if (model.mode === 'error500') { res.writeHead(500, { 'Content-Type': 'application/json' }); res.end('{"error":{"message":"x"}}'); return; }
    // One failed attempt, then success: the OpenAI SDK retries once by itself.
    if (model.mode === 'error500once') { model.mode = 'ok'; res.writeHead(500, { 'Content-Type': 'application/json' }); res.end('{"error":{"message":"x"}}'); return; }
    // A billed completion whose content is unusable — what a prompt-steered
    // model returns to force the fallback path.
    if (model.mode === 'unusable') { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(completion('{"status":"partial","issues":[]}')); return; }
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
