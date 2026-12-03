/**
 * scripts/support/paidAiTestKit.ts
 *
 * Shared by every suite that has to reach the paid AI endpoints of the REAL
 * server.ts: a test certificate chain, a fake App Store Server API on
 * 127.0.0.1, the environment that puts the server into its test mode, and a
 * helper that obtains a Premium session token the way the app does —
 * POST /api/entitlement/verify with an App Store-signed transaction.
 *
 * Nothing here weakens the server: the test root, the fake Apple API base URL
 * and the database path are honoured only in the server's test mode, which a
 * Railway deployment can never enter (backend/env.ts).
 */

import http from 'http';
import net from 'net';
import os from 'os';
import path from 'path';
import fs from 'fs';
import { verify as cryptoVerify, type KeyObject } from 'crypto';

import { createTestPki, signJws, txPayload, renewalPayload, makeApiKey, MONTHLY, type TestPki } from './testApplePki';
import { openPaidAiStore } from '../../backend/store/paidAiStore';
import { issueSessionToken } from '../../backend/entitlement/sessionToken';
import { MAX_DEVICES_PER_SUBSCRIPTION } from '../../backend/paidAi/runtime';

export const TEST_APP_APPLE_ID = '1234567890';
export const TEST_TOKEN_SECRET = 'test-entitlement-secret-0123456789abcdef-NEVER-PROD';

export interface AppleSub {
  status: number;                         // App Store status: 1 active, 2 expired, 3 retry, 4 grace, 5 revoked
  tx: Record<string, unknown>;
  renewal: Record<string, unknown>;
}

export interface Kit {
  pki: TestPki;
  apiKey: { privatePem: string; publicKey: KeyObject };
  apple: FakeApple;
  /** Environment for a test-mode server.ts with a fresh database file. */
  env(extra?: Record<string, string>): Record<string, string>;
  dbPath: string;
}

export class FakeApple {
  readonly subs = new Map<string, AppleSub>();   // key: any transaction id of the subscription
  hits = 0;
  down = false;
  /** Answers that a correct server must refuse to trust. */
  tamper: null | 'wrongBundle' | 'wrongEnvironment' | 'untrustedTransaction' | 'untrustedRenewal' = null;
  jwtProblems: string[] = [];
  port = 0;
  private server: http.Server | null = null;

  constructor(private readonly pki: TestPki, private readonly publicKey: KeyObject) {}

  /** Registers (or replaces) a subscription under its original and latest transaction ids. */
  set(sub: AppleSub): void {
    this.subs.set(String(sub.tx.originalTransactionId), sub);
    this.subs.set(String(sub.tx.transactionId), sub);
  }

  start(): Promise<void> {
    return new Promise(resolve => {
      this.server = http.createServer((req, res) => {
        req.resume();
        req.on('end', () => {
          this.hits++;
          this._checkJwt(req.headers.authorization);
          if (this.down) { res.writeHead(503); res.end(); return; }
          const m = /^\/inApps\/v1\/subscriptions\/([0-9]+)$/.exec(req.url ?? '');
          const sub = m ? this.subs.get(m[1]) : undefined;
          if (!sub) {
            res.writeHead(404, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ errorCode: 4040010, errorMessage: 'Transaction id not found.' }));
            return;
          }
          const txSigner      = this.tamper === 'untrustedTransaction' ? this.pki.evil : this.pki.good;
          const renewalSigner = this.tamper === 'untrustedRenewal'     ? this.pki.evil : this.pki.good;
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({
            environment: this.tamper === 'wrongEnvironment' ? (sub.tx.environment === 'Sandbox' ? 'Production' : 'Sandbox') : sub.tx.environment,
            bundleId:    this.tamper === 'wrongBundle' ? 'com.attacker.app' : sub.tx.bundleId,
            appAppleId:  Number(TEST_APP_APPLE_ID),
            data: [{
              subscriptionGroupIdentifier: '21000000',
              lastTransactions: [{
                status:                sub.status,
                originalTransactionId: sub.tx.originalTransactionId,
                signedTransactionInfo: signJws(txSigner, sub.tx),
                signedRenewalInfo:     signJws(renewalSigner, sub.renewal),
              }],
            }],
          }));
        });
      });
      this.server.listen(0, '127.0.0.1', () => {
        this.port = (this.server!.address() as net.AddressInfo).port;
        resolve();
      });
    });
  }

  close(): void {
    this.server?.closeAllConnections();
    this.server?.close();
  }

  // Apple's rules for the request JWT: ES256, kid, typ JWT; iss, iat, exp
  // (≤ 60 min after iat), aud "appstoreconnect-v1", bid.
  private _checkJwt(auth: string | undefined): void {
    const problem = (p: string) => { if (!this.jwtProblems.includes(p)) this.jwtProblems.push(p); };
    const m = /^Bearer ([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]+)$/.exec(auth ?? '');
    if (!m) { problem('no bearer JWT'); return; }
    const h = JSON.parse(Buffer.from(m[1], 'base64url').toString());
    const p = JSON.parse(Buffer.from(m[2], 'base64url').toString());
    if (h.alg !== 'ES256' || h.typ !== 'JWT' || h.kid !== 'TESTKEY123') problem(`header ${JSON.stringify(h)}`);
    if (p.aud !== 'appstoreconnect-v1' || p.iss !== 'test-issuer-uuid' || p.bid !== 'com.anilgoktepe.wordswipe') problem(`claims ${JSON.stringify(p)}`);
    if (!(p.exp > p.iat) || p.exp - p.iat > 3600) problem('exp not within 60 minutes of iat');
    const ok = cryptoVerify('sha256', Buffer.from(`${m[1]}.${m[2]}`), { key: this.publicKey, dsaEncoding: 'ieee-p1363' }, Buffer.from(m[3], 'base64url'));
    if (!ok) problem('signature does not verify');
  }
}

export async function createKit(): Promise<Kit> {
  const pki = createTestPki();
  const apiKey = makeApiKey();
  const apple = new FakeApple(pki, apiKey.publicKey);
  await apple.start();
  const dbDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ws-paid-ai-db-'));
  const kit: Kit = {
    pki, apiKey, apple,
    dbPath: path.join(dbDir, 'paid-ai.db'),
    env: (extra = {}) => ({
      NODE_ENV:                 'test',
      APPLE_TEST_ROOT_CA_FILE:  pki.rootPemFile,
      APPLE_API_BASE_URL:       `http://127.0.0.1:${apple.port}`,
      APPLE_IAP_KEY_ID:         'TESTKEY123',
      APPLE_IAP_ISSUER_ID:      'test-issuer-uuid',
      APPLE_IAP_PRIVATE_KEY:    apiKey.privatePem,
      APPLE_APP_APPLE_ID:       TEST_APP_APPLE_ID,
      ENTITLEMENT_TOKEN_SECRET: TEST_TOKEN_SECRET,
      PAID_AI_DB_PATH:          kit.dbPath,
      ...extra,
    }),
  };
  return kit;
}

/** An active monthly subscription, registered with the fake Apple API. */
export function activeSub(kit: Kit, otid: string, o: { expiresInMs?: number; environment?: string; autoRenew?: 0 | 1 } = {}): AppleSub {
  const sub: AppleSub = {
    status:  1,
    tx:      txPayload({ otid, expiresDate: Date.now() + (o.expiresInMs ?? 20 * 86_400_000), environment: o.environment }),
    renewal: renewalPayload({ otid, environment: o.environment, autoRenewStatus: o.autoRenew ?? 1 }),
  };
  kit.apple.set(sub);
  return sub;
}

export interface VerifyReply { status: number; json: any }

export async function postJson(port: number, p: string, body: unknown, headers: Record<string, string> = {}): Promise<VerifyReply> {
  const r = await fetch(`http://127.0.0.1:${port}${p}`, {
    method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body),
  });
  let json: any = null;
  try { json = await r.json(); } catch { /* not JSON */ }
  return { status: r.status, json };
}

/** Verifies `transactions` for `installId`; returns the reply. */
export function verifyEntitlement(port: number, installId: string, transactions: string[]): Promise<VerifyReply> {
  return postJson(port, '/api/entitlement/verify', { installId, transactions });
}

/** Registers an active subscription and returns a Premium session token for it. */
export async function premiumToken(kit: Kit, port: number, otid: string, installId = `install-${otid}`): Promise<string> {
  const sub = activeSub(kit, otid);
  const r = await verifyEntitlement(port, installId, [signJws(kit.pki.good, sub.tx)]);
  if (r.status !== 200 || r.json?.premium !== true || typeof r.json.token !== 'string') {
    throw new Error(`premiumToken: verify failed ${r.status} ${JSON.stringify(r.json)}`);
  }
  return r.json.token;
}

// ─── Production-mode Premium for suites that test what lies BEHIND the gate ──

export interface SeededPremium {
  /** The session secret and database file — all a non-strict server needs. */
  env: Record<string, string>;
  /** `env` plus the App Store credentials strict production mode requires. */
  strictEnv: Record<string, string>;
  /** A session token for a NEW active subscription on every call. */
  token(): string;
  close(): void;
}

/**
 * For suites whose subject is what happens after the paid gate — the per-IP
 * budget, concurrency limits, the verdict chain — and which run the server
 * outside its test mode (strict production, or development for the live
 * harness).  There the test PKI is refused, so a token cannot be obtained
 * through /api/entitlement/verify.
 *
 * Instead the suite plays the part of a verify that already succeeded: it owns
 * the database file and the session secret, writes the record and device a
 * verified purchase would leave behind, and signs the matching token.  The
 * server's own checks all still run on every call.  No HTTP path leads here —
 * an attacker has neither the file nor the secret.
 *
 * Every token belongs to its own subscription, so the gate's per-subscription
 * quota and duplicate-request cache never interfere with what these suites
 * measure (that behaviour is covered by test:entitlement).
 *
 * `strictEnv`'s App Store Server API credentials are well-formed but unusable,
 * and the API base URL cannot be overridden outside test mode: a server given
 * `strictEnv` must not be sent to /api/entitlement/verify.
 */
export function seededPremium(): SeededPremium {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ws-paid-ai-seed-'));
  const dbPath = path.join(dir, 'paid-ai.db');
  const store = openPaidAiStore(dbPath);
  let n = 0;
  const env = { ENTITLEMENT_TOKEN_SECRET: TEST_TOKEN_SECRET, PAID_AI_DB_PATH: dbPath };
  return {
    env,
    strictEnv: {
      ...env,
      APPLE_IAP_KEY_ID:      'TESTKEY123',
      APPLE_IAP_ISSUER_ID:   'test-issuer-uuid',
      APPLE_IAP_PRIVATE_KEY: makeApiKey().privatePem,
      APPLE_APP_APPLE_ID:    TEST_APP_APPLE_ID,
    },
    token() {
      const now = Date.now();
      const otid = String(9_000_000_000 + ++n);
      const installId = `seeded-install-${n}`;
      store.upsertEntitlement({
        originalTransactionId: otid, environment: 'Production', productId: MONTHLY,
        expiresAt: now + 30 * 86_400_000, graceExpiresAt: null, revokedAt: null, autoRenew: true,
        status: 1, source: 'api', signedAt: now, updatedAt: now,
      });
      store.registerDevice(otid, installId, now, MAX_DEVICES_PER_SUBSCRIPTION);
      return issueSessionToken(TEST_TOKEN_SECRET, { sub: otid, dev: installId, env: 'Production', exp: Math.floor(now / 1000) + 3600 }, now);
    },
    close() {
      store.close();
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
}
