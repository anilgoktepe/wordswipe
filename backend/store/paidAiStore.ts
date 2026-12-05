/**
 * backend/store/paidAiStore.ts
 *
 * Durable state for paid features: verified subscriptions, registered
 * devices, per-subscription daily usage, global spend, in-flight / completed
 * requests (idempotency) and processed App Store notifications.
 *
 * ─── Why SQLite on a volume ────────────────────────────────────────────────────
 *
 *   Quota and budget must survive a restart (an in-memory counter resets on
 *   every deploy, i.e. hands out a fresh daily budget) and must never be
 *   overshot by parallel requests.  `node:sqlite` is built into Node ≥ 22.13 —
 *   no new dependency — and a Railway service with a volume always runs as a
 *   single instance (volumes cannot be attached to replicas).  Every
 *   check-then-write happens inside one BEGIN IMMEDIATE transaction, which
 *   SQLite serialises across connections and processes, so two requests cannot
 *   both take the last unit of quota.
 *
 *   The file MUST live on persistent storage (a Railway volume).  A container's
 *   own filesystem is wiped on redeploy; env.ts refuses such a path on Railway.
 *   Scaling to several instances means moving this interface to Postgres; the
 *   callers only see the interface below.
 *
 * ─── Money is counted in micro-USD (integers) ─────────────────────────────────
 *
 *   A reservation adds its worst-case estimate to the day's and month's spend
 *   before the provider is called; settlement replaces the estimate with the
 *   actual cost.  A call that never happened (cancel) removes the estimate.
 *
 * ─── Sentence Builder XP ledger (Sprint 8.5, A3) ─────────────────────────────
 *
 *   A verified Sentence Builder evaluation earns 10 (PERFECT) or 5
 *   (ACCEPTABLE) XP, at most 10 per target word per UTC day per subscription.
 *   The ledger keeps the day's best reward per word; an award pays the part of
 *   its reward above that best.  Each award has an id derived from the
 *   evaluation's duplicate key and is stored once: the same id again (replay,
 *   double tap, a retry after a lost response) returns the stored award.
 *   The XP itself lives on the device — this is the server's record of what
 *   each evaluation may add, not an XP account.
 *
 * `node:sqlite` is loaded on first use, not at import: on a runtime without it
 * the paid features turn off and the rest of the API keeps working.
 */

import { randomUUID } from 'crypto';
import fs from 'fs';
import path from 'path';
import type { DatabaseSync } from 'node:sqlite';
import type { EntitlementRecord } from '../entitlement/entitlementPolicy';

// ─── Interface ────────────────────────────────────────────────────────────────

export interface ReserveInput {
  /** Quota subject, e.g. "sub:<originalTransactionId>:sentence-analysis". */
  subject:               string;
  /** UTC day, YYYY-MM-DD. */
  day:                   string;
  /** Units allowed per subject per day. */
  limit:                 number;
  /** "d:YYYY-MM-DD" */
  dailyPeriod:           string;
  /** "m:YYYY-MM" */
  monthlyPeriod:         string;
  estimateMicroUsd:      number;
  dailyBudgetMicroUsd:   number;
  monthlyBudgetMicroUsd: number;
  /** Same key while one is running → in_progress; after it completed → its stored result. */
  dedupeKey:             string | null;
  now:                   number;
}

export type ReserveOutcome =
  | { kind: 'reserved';    id: string; used: number }
  | { kind: 'quota';       used: number }
  | { kind: 'budget' }
  | { kind: 'in_progress' }
  | { kind: 'cached';      result: string };

export interface SettleInput {
  /** false → the unit of quota is given back (the user got no paid result). */
  userCharged:    boolean;
  /** What the provider call actually cost. */
  actualMicroUsd: number;
  /** Stored for duplicates when the reservation had a dedupe key; null → not stored. */
  result:         string | null;
}

/** At most this much Sentence Builder XP per target word per UTC day per subscription. */
export const SENTENCE_WORD_DAILY_XP_CAP = 10;

export interface SentenceAwardInput {
  /** 32 hex characters, derived from the evaluation's duplicate key. */
  awardId:   string;
  /** Account subject: "sub:<otid>" or "sbx:<otid>" (not per feature). */
  subject:   string;
  installId: string;
  /** The client's attempt id (one word card); null for clients that send none. */
  attemptId: string | null;
  /** UTC day, YYYY-MM-DD. */
  day:       string;
  /** Normalised target word. */
  wordKey:   string;
  /** What the verdict is worth before the daily cap: 10, 5 or 0. */
  verdictXp: number;
  /** The evaluation counts as verified use of the word (SRS). */
  evidence:  boolean;
  now:       number;
}

export interface SentenceAward {
  awardId:   string;
  attemptId: string | null;
  day:       string;
  wordKey:   string;
  /** XP this award adds — the verdict's worth above the day's best for the word. */
  xp:        number;
  verdictXp: number;
  evidence:  boolean;
}

export interface PaidAiStore {
  reserve(input: ReserveInput): ReserveOutcome;
  settle(id: string, outcome: SettleInput): void;
  cancel(id: string): void;
  usage(subject: string, day: string): number;
  spend(period: string): number;

  getEntitlement(originalTransactionId: string): EntitlementRecord | null;
  /**
   * Applies `rec` unless the stored record was built from newer App Store
   * data, or belongs to the other App Store environment (a Sandbox record
   * never replaces a Production one, nor the reverse).
   */
  upsertEntitlement(rec: EntitlementRecord): boolean;

  /** Records a verification from `installId`; keeps the `maxDevices` most recent. */
  registerDevice(originalTransactionId: string, installId: string, now: number, maxDevices: number): void;
  hasDevice(originalTransactionId: string, installId: string): boolean;

  /** true the first time `uuid` is seen. */
  markNotification(uuid: string, now: number): boolean;
  /**
   * Marks `uuid` and runs `apply` in one transaction (L4): false, without
   * running `apply`, when the uuid was seen before.  If `apply` throws — or
   * the process dies before the commit — the mark goes with it, so Apple's
   * retry applies the notification.
   */
  applyNotificationOnce(uuid: string, now: number, apply: () => void): boolean;

  /**
   * Records a Sentence Builder award in one transaction and returns it.  An
   * award id seen before returns the stored award unchanged (nothing is paid
   * twice); otherwise the award pays max(0, verdictXp − the day's best for
   * the word), the best rises, and the award is stored.
   */
  recordSentenceAward(input: SentenceAwardInput): SentenceAward;
  /** The awards of these attempts made by this subscription on this device. */
  findSentenceAwards(subject: string, installId: string, attemptIds: readonly string[]): SentenceAward[];

  /**
   * Deletes stored results past their hour, old usage rows and old
   * notification ids.  Runs on its own schedule (runtime.ts) as well as
   * during reservations, so expired results do not wait for new traffic.
   */
  prune(now: number): void;

  close(): void;
}

// ─── Timing ───────────────────────────────────────────────────────────────────

/** A completed result answers duplicates for this long. */
const DEDUPE_TTL_MS = 60 * 60 * 1000;
/**
 * A reservation still "pending" after this long belongs to a request that
 * died (crash, kill) — the model call is capped at 12 s and the whole pipeline
 * well under a minute.  A duplicate may then take it over.
 */
const STALE_PENDING_MS = 2 * 60 * 1000;
const PRUNE_EVERY_MS   = 10 * 60 * 1000;
const KEEP_USAGE_DAYS  = 40;
const KEEP_NOTIFICATIONS_MS = 60 * 24 * 60 * 60 * 1000;
/** Long enough for a device that lost a response to recover the award on a later launch. */
const KEEP_AWARDS_MS = 3 * 24 * 60 * 60 * 1000;
/** The ledger only answers "today"; yesterday is kept for a request that straddled midnight. */
const KEEP_LEDGER_DAYS = 2;

// ─── SQLite implementation ────────────────────────────────────────────────────

const SCHEMA = `
CREATE TABLE IF NOT EXISTS entitlements (
  otid             TEXT PRIMARY KEY,
  environment      TEXT NOT NULL,
  product_id       TEXT NOT NULL,
  expires_at       INTEGER NOT NULL,
  grace_expires_at INTEGER,
  revoked_at       INTEGER,
  auto_renew       INTEGER NOT NULL,
  status           INTEGER,
  source           TEXT NOT NULL,
  signed_at        INTEGER NOT NULL,
  updated_at       INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS devices (
  otid          TEXT NOT NULL,
  install_id    TEXT NOT NULL,
  last_verified INTEGER NOT NULL,
  PRIMARY KEY (otid, install_id)
);
CREATE TABLE IF NOT EXISTS usage (
  subject TEXT NOT NULL,
  day     TEXT NOT NULL,
  used    INTEGER NOT NULL,
  PRIMARY KEY (subject, day)
);
CREATE TABLE IF NOT EXISTS spend (
  period    TEXT PRIMARY KEY,
  micro_usd INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS reservations (
  id             TEXT PRIMARY KEY,
  subject        TEXT NOT NULL,
  day            TEXT NOT NULL,
  daily_period   TEXT NOT NULL,
  monthly_period TEXT NOT NULL,
  estimate       INTEGER NOT NULL,
  dedupe_key     TEXT UNIQUE,
  state          TEXT NOT NULL,
  result         TEXT,
  created_at     INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS reservations_created ON reservations (state, created_at);
CREATE TABLE IF NOT EXISTS notifications (
  uuid        TEXT PRIMARY KEY,
  received_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS sb_awards (
  award_id   TEXT PRIMARY KEY,
  subject    TEXT NOT NULL,
  install_id TEXT NOT NULL,
  attempt_id TEXT,
  day        TEXT NOT NULL,
  word_key   TEXT NOT NULL,
  verdict_xp INTEGER NOT NULL,
  xp_granted INTEGER NOT NULL,
  evidence   INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS sb_awards_attempt ON sb_awards (subject, install_id, attempt_id);
CREATE INDEX IF NOT EXISTS sb_awards_created ON sb_awards (created_at);
CREATE TABLE IF NOT EXISTS sb_xp_ledger (
  subject  TEXT NOT NULL,
  day      TEXT NOT NULL,
  word_key TEXT NOT NULL,
  best_xp  INTEGER NOT NULL,
  PRIMARY KEY (subject, day, word_key)
);
`;

interface AwardRow {
  award_id: string; attempt_id: string | null; day: string; word_key: string;
  verdict_xp: number; xp_granted: number; evidence: number;
}

const toAward = (r: AwardRow): SentenceAward => ({
  awardId: r.award_id, attemptId: r.attempt_id ?? null, day: r.day, wordKey: r.word_key,
  xp: r.xp_granted, verdictXp: r.verdict_xp, evidence: r.evidence === 1,
});

interface ReservationRow {
  id: string; subject: string; day: string; daily_period: string; monthly_period: string;
  estimate: number; dedupe_key: string | null; state: string; result: string | null; created_at: number;
}

class SqlitePaidAiStore implements PaidAiStore {
  private lastPrune = 0;

  constructor(private readonly db: DatabaseSync) {}

  /** Depth of tx() calls: a nested call joins the outer transaction. */
  private txDepth = 0;

  private tx<T>(fn: () => T): T {
    if (this.txDepth > 0) return fn();
    this.txDepth++;
    try {
      return this.txOnce(fn);
    } finally {
      this.txDepth--;
    }
  }

  private txOnce<T>(fn: () => T): T {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const out = fn();
      this.db.exec('COMMIT');
      return out;
    } catch (err) {
      try { this.db.exec('ROLLBACK'); } catch { /* already rolled back */ }
      throw err;
    }
  }

  private addUsage(subject: string, day: string, delta: number): void {
    this.db.prepare(
      `INSERT INTO usage (subject, day, used) VALUES (?, ?, MAX(?, 0))
       ON CONFLICT (subject, day) DO UPDATE SET used = MAX(used + ?, 0)`,
    ).run(subject, day, delta, delta);
  }

  private addSpend(period: string, delta: number): void {
    this.db.prepare(
      `INSERT INTO spend (period, micro_usd) VALUES (?, MAX(?, 0))
       ON CONFLICT (period) DO UPDATE SET micro_usd = MAX(micro_usd + ?, 0)`,
    ).run(period, delta, delta);
  }

  private maybePrune(now: number): void {
    if (now - this.lastPrune < PRUNE_EVERY_MS) return;
    this.prune(now);
  }

  prune(now: number): void {
    this.lastPrune = now;
    this.db.prepare(`DELETE FROM reservations WHERE state = 'done' AND created_at < ?`).run(now - DEDUPE_TTL_MS);
    const oldestDay = new Date(now - KEEP_USAGE_DAYS * 86_400_000).toISOString().slice(0, 10);
    this.db.prepare(`DELETE FROM usage WHERE day < ?`).run(oldestDay);
    this.db.prepare(`DELETE FROM notifications WHERE received_at < ?`).run(now - KEEP_NOTIFICATIONS_MS);
    this.db.prepare(`DELETE FROM sb_awards WHERE created_at < ?`).run(now - KEEP_AWARDS_MS);
    const oldestLedgerDay = new Date(now - KEEP_LEDGER_DAYS * 86_400_000).toISOString().slice(0, 10);
    this.db.prepare(`DELETE FROM sb_xp_ledger WHERE day < ?`).run(oldestLedgerDay);
  }

  reserve(i: ReserveInput): ReserveOutcome {
    return this.tx(() => {
      this.maybePrune(i.now);

      if (i.dedupeKey !== null) {
        const prior = this.db.prepare(`SELECT * FROM reservations WHERE dedupe_key = ?`).get(i.dedupeKey) as unknown as ReservationRow | undefined;
        if (prior) {
          if (prior.state === 'done' && i.now - prior.created_at < DEDUPE_TTL_MS && prior.result !== null) {
            return { kind: 'cached' as const, result: prior.result };
          }
          if (prior.state === 'pending' && i.now - prior.created_at < STALE_PENDING_MS) {
            return { kind: 'in_progress' as const };
          }
          // Expired result, or a request that died mid-call.  Its spend
          // estimate stays booked (the provider may have been called); its
          // unit of quota goes back to the user.
          if (prior.state === 'pending') this.addUsage(prior.subject, prior.day, -1);
          this.db.prepare(`DELETE FROM reservations WHERE id = ?`).run(prior.id);
        }
      }

      const used = this.usage(i.subject, i.day);
      if (used >= i.limit) return { kind: 'quota' as const, used };

      if (this.spend(i.dailyPeriod)   + i.estimateMicroUsd > i.dailyBudgetMicroUsd ||
          this.spend(i.monthlyPeriod) + i.estimateMicroUsd > i.monthlyBudgetMicroUsd) {
        return { kind: 'budget' as const };
      }

      const id = randomUUID();
      this.db.prepare(
        `INSERT INTO reservations (id, subject, day, daily_period, monthly_period, estimate, dedupe_key, state, result, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', NULL, ?)`,
      ).run(id, i.subject, i.day, i.dailyPeriod, i.monthlyPeriod, i.estimateMicroUsd, i.dedupeKey, i.now);
      this.addUsage(i.subject, i.day, 1);
      this.addSpend(i.dailyPeriod, i.estimateMicroUsd);
      this.addSpend(i.monthlyPeriod, i.estimateMicroUsd);
      return { kind: 'reserved' as const, id, used: used + 1 };
    });
  }

  settle(id: string, o: SettleInput): void {
    this.tx(() => {
      const row = this.db.prepare(`SELECT * FROM reservations WHERE id = ? AND state = 'pending'`).get(id) as unknown as ReservationRow | undefined;
      if (!row) return;                                   // already settled, cancelled or taken over
      if (!o.userCharged) this.addUsage(row.subject, row.day, -1);
      const delta = Math.max(0, Math.ceil(o.actualMicroUsd)) - row.estimate;
      this.addSpend(row.daily_period, delta);
      this.addSpend(row.monthly_period, delta);
      if (row.dedupe_key !== null && o.result !== null) {
        this.db.prepare(`UPDATE reservations SET state = 'done', result = ? WHERE id = ?`).run(o.result, id);
      } else {
        this.db.prepare(`DELETE FROM reservations WHERE id = ?`).run(id);
      }
    });
  }

  cancel(id: string): void {
    this.tx(() => {
      const row = this.db.prepare(`SELECT * FROM reservations WHERE id = ? AND state = 'pending'`).get(id) as unknown as ReservationRow | undefined;
      if (!row) return;
      this.addUsage(row.subject, row.day, -1);
      this.addSpend(row.daily_period, -row.estimate);
      this.addSpend(row.monthly_period, -row.estimate);
      this.db.prepare(`DELETE FROM reservations WHERE id = ?`).run(id);
    });
  }

  usage(subject: string, day: string): number {
    const r = this.db.prepare(`SELECT used FROM usage WHERE subject = ? AND day = ?`).get(subject, day) as { used: number } | undefined;
    return r?.used ?? 0;
  }

  spend(period: string): number {
    const r = this.db.prepare(`SELECT micro_usd FROM spend WHERE period = ?`).get(period) as { micro_usd: number } | undefined;
    return r?.micro_usd ?? 0;
  }

  getEntitlement(otid: string): EntitlementRecord | null {
    const r = this.db.prepare(`SELECT * FROM entitlements WHERE otid = ?`).get(otid) as Record<string, any> | undefined;
    if (!r) return null;
    return {
      originalTransactionId: r.otid,
      environment:    r.environment,
      productId:      r.product_id,
      expiresAt:      r.expires_at,
      graceExpiresAt: r.grace_expires_at ?? null,
      revokedAt:      r.revoked_at ?? null,
      autoRenew:      r.auto_renew === 1,
      status:         r.status ?? null,
      source:         r.source,
      signedAt:       r.signed_at,
      updatedAt:      r.updated_at,
    };
  }

  upsertEntitlement(rec: EntitlementRecord): boolean {
    return this.tx(() => {
      const r = this.db.prepare(
        `INSERT INTO entitlements (otid, environment, product_id, expires_at, grace_expires_at, revoked_at, auto_renew, status, source, signed_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (otid) DO UPDATE SET
           environment = excluded.environment, product_id = excluded.product_id, expires_at = excluded.expires_at,
           grace_expires_at = excluded.grace_expires_at, revoked_at = excluded.revoked_at, auto_renew = excluded.auto_renew,
           status = excluded.status, source = excluded.source, signed_at = excluded.signed_at, updated_at = excluded.updated_at
         WHERE excluded.signed_at >= entitlements.signed_at AND excluded.environment = entitlements.environment`,
      ).run(rec.originalTransactionId, rec.environment, rec.productId, rec.expiresAt, rec.graceExpiresAt, rec.revokedAt,
        rec.autoRenew ? 1 : 0, rec.status, rec.source, rec.signedAt, rec.updatedAt);
      return Number(r.changes) > 0;
    });
  }

  registerDevice(otid: string, installId: string, now: number, maxDevices: number): void {
    this.tx(() => {
      this.db.prepare(
        `INSERT INTO devices (otid, install_id, last_verified) VALUES (?, ?, ?)
         ON CONFLICT (otid, install_id) DO UPDATE SET last_verified = excluded.last_verified`,
      ).run(otid, installId, now);
      this.db.prepare(
        `DELETE FROM devices WHERE otid = ? AND install_id NOT IN (
           SELECT install_id FROM devices WHERE otid = ? ORDER BY last_verified DESC, install_id LIMIT ?)`,
      ).run(otid, otid, maxDevices);
    });
  }

  hasDevice(otid: string, installId: string): boolean {
    return this.db.prepare(`SELECT 1 AS ok FROM devices WHERE otid = ? AND install_id = ?`).get(otid, installId) !== undefined;
  }

  markNotification(uuid: string, now: number): boolean {
    const r = this.db.prepare(`INSERT OR IGNORE INTO notifications (uuid, received_at) VALUES (?, ?)`).run(uuid, now);
    return Number(r.changes) > 0;
  }

  applyNotificationOnce(uuid: string, now: number, apply: () => void): boolean {
    return this.tx(() => {
      if (!this.markNotification(uuid, now)) return false;
      apply();
      return true;
    });
  }

  recordSentenceAward(i: SentenceAwardInput): SentenceAward {
    return this.tx(() => {
      const prior = this.db.prepare(`SELECT * FROM sb_awards WHERE award_id = ?`).get(i.awardId) as unknown as AwardRow | undefined;
      if (prior) return toAward(prior);

      const worth = Math.min(Math.max(0, Math.floor(i.verdictXp)), SENTENCE_WORD_DAILY_XP_CAP);
      const row = this.db.prepare(`SELECT best_xp FROM sb_xp_ledger WHERE subject = ? AND day = ? AND word_key = ?`)
        .get(i.subject, i.day, i.wordKey) as { best_xp: number } | undefined;
      const best = row?.best_xp ?? 0;
      const granted = Math.max(0, worth - best);
      if (worth > best) {
        this.db.prepare(
          `INSERT INTO sb_xp_ledger (subject, day, word_key, best_xp) VALUES (?, ?, ?, ?)
           ON CONFLICT (subject, day, word_key) DO UPDATE SET best_xp = excluded.best_xp`,
        ).run(i.subject, i.day, i.wordKey, worth);
      }
      this.db.prepare(
        `INSERT INTO sb_awards (award_id, subject, install_id, attempt_id, day, word_key, verdict_xp, xp_granted, evidence, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(i.awardId, i.subject, i.installId, i.attemptId, i.day, i.wordKey, worth, granted, i.evidence ? 1 : 0, i.now);
      return { awardId: i.awardId, attemptId: i.attemptId, day: i.day, wordKey: i.wordKey, xp: granted, verdictXp: worth, evidence: i.evidence };
    });
  }

  findSentenceAwards(subject: string, installId: string, attemptIds: readonly string[]): SentenceAward[] {
    if (attemptIds.length === 0) return [];
    const rows = this.db.prepare(
      `SELECT * FROM sb_awards WHERE subject = ? AND install_id = ? AND attempt_id IN (${attemptIds.map(() => '?').join(', ')})
       ORDER BY created_at, award_id`,
    ).all(subject, installId, ...attemptIds) as unknown as AwardRow[];
    return rows.map(toAward);
  }

  close(): void {
    this.db.close();
  }
}

/**
 * Opens (creating if needed) the store at `file`.  The directory must exist.
 * @throws if the runtime has no `node:sqlite` or the file cannot be opened —
 *   callers turn that into "paid features unavailable", never into a bypass.
 */
export function openPaidAiStore(file: string): PaidAiStore {
  if (!fs.existsSync(path.dirname(file))) throw new Error('paid AI store directory does not exist');
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { DatabaseSync: Db } = require('node:sqlite') as typeof import('node:sqlite');
  const db = new Db(file);
  try {
    // The busy timeout first: it touches no file, and every later statement
    // then waits for another process's lock instead of failing at once.
    db.exec('PRAGMA busy_timeout = 5000');
    db.exec('PRAGMA journal_mode = WAL');
    db.exec('PRAGMA synchronous = FULL');
    db.exec(SCHEMA);
  } catch (err) {
    db.close();
    throw err;
  }
  return new SqlitePaidAiStore(db);
}
