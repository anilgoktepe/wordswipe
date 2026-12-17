// ─── Built-in word id ledger (Phase 3B.0) ────────────────────────────────────
//
// content/core/id-ledger.csv records every built-in id ever handed out, so an
// id is never reused: progress is keyed by Word.id, and a reused id would hand
// one word's history to another.  Pure; the CLIs and tests do the file I/O.
//
// Id spaces (must never meet):
//   built-in words   1 .. BUILTIN_ID_MAX              (this ledger)
//   legacy API words API_ID_OFFSET + index            (src/services/vocabularyService.ts)
//   custom words     Date.now() at creation, ~1.7e12  (AddWordScreen, WordHuntScreen)

import { createHash } from 'crypto';

import { scanCsv, toCsv } from './packPipeline';

export const BUILTIN_ID_MAX = 99_999;

/** reserved: handed to a staging batch (content/staging/<batch>/), not in the active core yet. */
export type LedgerState = 'reserved' | 'active' | 'retired';
export const LEDGER_STATES: readonly LedgerState[] = ['reserved', 'active', 'retired'];
export const LEDGER_COLUMNS = ['id', 'senseId', 'state', 'batch', 'note'] as const;

export interface LedgerRow { id: number; senseId: string; state: LedgerState; batch: string; note: string }

const LEGAL: Record<LedgerState, readonly LedgerState[]> = {
  reserved: ['reserved', 'active', 'retired'],
  active: ['active', 'retired'],
  retired: ['retired'],
};

export function parseLedger(text: string): { rows: LedgerRow[]; issues: string[] } {
  const { table, problems } = scanCsv(text);
  const issues = problems.map(m => `ledger: ${m}`);
  if (table.length === 0 || table[0].join(',') !== LEDGER_COLUMNS.join(',')) {
    return { rows: [], issues: [...issues, `ledger header must be exactly: ${LEDGER_COLUMNS.join(',')}`] };
  }
  const rows: LedgerRow[] = [];
  table.slice(1).forEach((rec, i) => {
    if (rec.length !== LEDGER_COLUMNS.length) { issues.push(`ledger record ${i + 2} has ${rec.length} columns, expected ${LEDGER_COLUMNS.length}`); return; }
    if (!/^[1-9]\d*$/.test(rec[0])) { issues.push(`ledger record ${i + 2}: id ${JSON.stringify(rec[0])} is not a canonical positive integer`); return; }
    rows.push({ id: Number(rec[0]), senseId: rec[1], state: rec[2] as LedgerState, batch: rec[3], note: rec[4] });
  });
  return { rows, issues };
}

export const serializeLedger = (rows: readonly LedgerRow[]): string =>
  toCsv([[...LEDGER_COLUMNS], ...rows.map(r => [String(r.id), r.senseId, r.state, r.batch, r.note])]);

export function validateLedger(rows: readonly LedgerRow[]): string[] {
  const errors: string[] = [];
  const seen = new Set<number>();
  for (const r of rows) {
    const ctx = `ledger id ${r.id}`;
    if (!Number.isInteger(r.id) || r.id < 1 || r.id > BUILTIN_ID_MAX) errors.push(`${ctx}: must be an integer in 1..${BUILTIN_ID_MAX}`);
    if (seen.has(r.id)) errors.push(`${ctx}: duplicate id`);
    seen.add(r.id);
    if (r.senseId !== `s${r.id}`) errors.push(`${ctx}: senseId ${JSON.stringify(r.senseId)} must be "s${r.id}"`);
    if (!LEDGER_STATES.includes(r.state)) errors.push(`${ctx}: unknown state ${JSON.stringify(r.state)}`);
    if (r.batch.trim() === '') errors.push(`${ctx}: batch is empty`);
  }
  return errors;
}

/** before → after of the same ledger: rows never vanish, new ids enter reserved, states only move forward, batch never changes. */
export function checkTransitions(before: readonly LedgerRow[], after: readonly LedgerRow[]): string[] {
  const errors: string[] = [];
  const next = new Map(after.map(r => [r.id, r]));
  const prev = new Map(before.map(r => [r.id, r]));
  for (const b of before) {
    const a = next.get(b.id);
    if (!a) { errors.push(`ledger id ${b.id} was removed; ids are never removed (it could be reused)`); continue; }
    if (!LEGAL[b.state]?.includes(a.state)) errors.push(`ledger id ${b.id}: ${b.state} → ${a.state} is not allowed`);
    if (a.batch !== b.batch) errors.push(`ledger id ${b.id}: batch changed from ${JSON.stringify(b.batch)} to ${JSON.stringify(a.batch)}`);
  }
  for (const a of after) {
    if (!prev.has(a.id) && a.state !== 'reserved') errors.push(`ledger id ${a.id} is new and must enter as reserved, not ${a.state}`);
  }
  return errors;
}

/** ledger:check — the ledger at a base ref → the working ledger: both parse cleanly, the transition is legal, the result is valid. */
export function compareLedgers(beforeCsv: string, afterCsv: string): string[] {
  const before = parseLedger(beforeCsv);
  const after = parseLedger(afterCsv);
  const errors = [...before.issues.map(m => `base: ${m}`), ...after.issues.map(m => `head: ${m}`)];
  if (errors.length) return errors;
  return [...checkTransitions(before.rows, after.rows), ...validateLedger(after.rows)];
}

export const sha256Text = (text: string): string => createHash('sha256').update(text, 'utf8').digest('hex');

/**
 * content/core/ledger-baseline.json pins one commit and the sha256 of the
 * ledger at that commit.  ledger:check always compares the working ledger
 * against it, so the check never degrades to a skip when the base branch has
 * no ledger yet; the base branch is compared as well when it has one.
 */
export interface LedgerBaseline { commit: string; ledgerSha256: string }

export function parseLedgerBaseline(text: string | null): { baseline: LedgerBaseline | null; errors: string[] } {
  if (text === null) return { baseline: null, errors: ['ledger-baseline.json does not exist'] };
  let raw: unknown;
  try { raw = JSON.parse(text); } catch (e) { return { baseline: null, errors: [`ledger-baseline.json is not valid JSON: ${e instanceof Error ? e.message : String(e)}`] }; }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { baseline: null, errors: ['ledger-baseline.json must be an object'] };
  const o = raw as Record<string, unknown>;
  const errors: string[] = [];
  const extra = Object.keys(o).filter(k => k !== 'commit' && k !== 'ledgerSha256');
  if (extra.length) errors.push(`ledger-baseline.json has extra key(s) ${extra.join(', ')}`);
  if (typeof o.commit !== 'string' || !/^[0-9a-f]{40}$/.test(o.commit)) errors.push('ledger-baseline.json: commit must be a full 40-character lowercase hex sha');
  if (typeof o.ledgerSha256 !== 'string' || !/^[0-9a-f]{64}$/.test(o.ledgerSha256)) errors.push('ledger-baseline.json: ledgerSha256 must be a 64-character lowercase hex sha256');
  return errors.length ? { baseline: null, errors } : { baseline: { commit: o.commit as string, ledgerSha256: o.ledgerSha256 as string }, errors: [] };
}

export interface LedgerCheckInput {
  headLedgerCsv: string;
  /** The working tree's ledger-baseline.json; null when it does not exist. */
  headBaselineJson: string | null;
  /** The ledger at the pinned baseline commit; null when that commit is not reachable. */
  baselineLedgerCsv: string | null;
  base: null | {
    ref: string;
    /** The ledger at the base ref; null when the base has none. */
    ledgerCsv: string | null;
    /** The base ref's ledger-baseline.json; null when the base has none. */
    baselineJson: string | null;
    /** The ledger at the base's pinned commit, only needed when it differs from the head's; null when not reachable. */
    baselineLedgerCsv: string | null;
  };
}

const fetchHint = (commit: string) => `git fetch --no-tags --depth=1 origin ${commit}`;

function pinnedLedger(label: string, b: LedgerBaseline, csv: string | null): { csv: string | null; errors: string[] } {
  if (csv === null) return { csv: null, errors: [`${label} commit ${b.commit} is not reachable in this checkout (fetch it: ${fetchHint(b.commit)})`] };
  const got = sha256Text(csv);
  if (got !== b.ledgerSha256) return { csv: null, errors: [`${label} ledger at ${b.commit.slice(0, 7)} has sha256 ${got}, ledger-baseline.json pins ${b.ledgerSha256}`] };
  return { csv, errors: [] };
}

/** ledger:check's decision: pinned baseline → head always; base → head when the base has a ledger; old baseline → new baseline when the base pinned another one. */
export function checkLedgerHistory(input: LedgerCheckInput): { errors: string[]; notes: string[] } {
  const errors: string[] = [];
  const notes: string[] = [];
  const head = parseLedgerBaseline(input.headBaselineJson);
  errors.push(...head.errors);
  let pinned: string | null = null;
  if (head.baseline) {
    const p = pinnedLedger('pinned baseline', head.baseline, input.baselineLedgerCsv);
    errors.push(...p.errors);
    pinned = p.csv;
    if (pinned !== null) {
      errors.push(...compareLedgers(pinned, input.headLedgerCsv).map(m => `against pinned baseline ${head.baseline!.commit.slice(0, 7)}: ${m}`));
      notes.push(`compared against the pinned baseline ${head.baseline.commit.slice(0, 7)}`);
    }
  }
  const base = input.base;
  if (!base) return { errors, notes };

  if (base.ledgerCsv === null) {
    notes.push(`${base.ref} has no id-ledger.csv; the pinned baseline${head.baseline ? ` ${head.baseline.commit.slice(0, 7)}` : ''} was used instead`);
  } else {
    errors.push(...compareLedgers(base.ledgerCsv, input.headLedgerCsv).map(m => `against ${base.ref}: ${m}`));
    notes.push(`compared against ${base.ref}`);
  }

  if (base.baselineJson !== null && head.baseline) {
    const old = parseLedgerBaseline(base.baselineJson);
    if (!old.baseline) errors.push(...old.errors.map(m => `${base.ref}: ${m}`));
    else if (old.baseline.commit !== head.baseline.commit || old.baseline.ledgerSha256 !== head.baseline.ledgerSha256) {
      const o = pinnedLedger(`${base.ref}'s baseline`, old.baseline, base.baselineLedgerCsv);
      errors.push(...o.errors);
      if (o.csv !== null && pinned !== null) {
        errors.push(...compareLedgers(o.csv, pinned).map(m => `baseline moved ${old.baseline!.commit.slice(0, 7)} → ${head.baseline!.commit.slice(0, 7)}: ${m}`));
        notes.push(`baseline moved ${old.baseline.commit.slice(0, 7)} → ${head.baseline.commit.slice(0, 7)} (forward only)`);
      }
    }
  }
  return { errors, notes };
}

/** n contiguous reserved ids after the highest id ever recorded (retired included), so nothing is reused. */
export function allocate(rows: readonly LedgerRow[], n: number, batch: string): { ids: number[]; rows: LedgerRow[] } {
  if (!Number.isInteger(n) || n < 1) throw new Error(`allocate: n must be a positive integer, got ${n}`);
  if (batch.trim() === '') throw new Error('allocate: batch is required');
  const start = rows.reduce((m, r) => Math.max(m, r.id), 0) + 1;
  if (start + n - 1 > BUILTIN_ID_MAX) throw new Error(`allocate: ${n} id(s) from ${start} would pass BUILTIN_ID_MAX ${BUILTIN_ID_MAX}`);
  const ids = Array.from({ length: n }, (_, i) => start + i);
  return { ids, rows: [...rows, ...ids.map(id => ({ id, senseId: `s${id}`, state: 'reserved' as const, batch, note: '' }))] };
}

export function crossCheckCore(rows: readonly LedgerRow[], coreIds: readonly number[]): string[] {
  const errors: string[] = [];
  const byId = new Map(rows.map(r => [r.id, r]));
  const core = new Set(coreIds);
  for (const id of coreIds) {
    const r = byId.get(id);
    if (!r) errors.push(`core id ${id} is not in the ledger`);
    else if (r.state !== 'active') errors.push(`core id ${id} is ${r.state} in the ledger, must be active`);
  }
  for (const r of rows) if (r.state === 'active' && !core.has(r.id)) errors.push(`ledger id ${r.id} is active but not in the core`);
  return errors;
}


export const CANDIDATE_NOTE = 'candidate:';
export const isBatchId = (s: string): boolean => /^[a-z0-9][a-z0-9._-]{0,63}$/.test(s);

/**
 * Ids for one staging batch, one per candidate key (e.g. "ngsl-1.2:mother").
 * The key is recorded in the note of the reserved row, so asking again for the
 * same batch and the same keys returns the same ids and appends nothing.  Ids
 * come from the ledger only (max ever used + 1), never from a rank or the text.
 */
export function allocateForBatch(rows: readonly LedgerRow[], batch: string, keys: readonly string[]): { ids: number[]; rows: LedgerRow[]; reused: boolean } {
  if (!isBatchId(batch)) throw new Error(`allocateForBatch: batch id ${JSON.stringify(batch)} must match [a-z0-9][a-z0-9._-]*`);
  if (keys.length === 0) throw new Error('allocateForBatch: at least one candidate key is required');
  if (new Set(keys).size !== keys.length) throw new Error('allocateForBatch: duplicate candidate key');
  if (keys.some(k => k.trim() === '' || /[\r\n,]/.test(k))) throw new Error('allocateForBatch: a candidate key is empty or contains a comma or newline');
  const keyOf = (r: LedgerRow) => (r.note.startsWith(CANDIDATE_NOTE) ? r.note.slice(CANDIDATE_NOTE.length) : null);

  const mine = rows.filter(r => r.batch === batch);
  if (mine.length > 0) {
    const byKey = new Map(mine.map(r => [keyOf(r), r.id]));
    const same = mine.length === keys.length && keys.every(k => byKey.has(k));
    if (!same) throw new Error(`allocateForBatch: batch ${batch} already holds ${mine.length} id(s) for other candidates; use a new batch id`);
    const retired = mine.filter(r => r.state !== 'reserved');
    if (retired.length) throw new Error(`allocateForBatch: batch ${batch} has ${retired.map(r => `id ${r.id} ${r.state}`).join(', ')}; only reserved ids are handed back (retired ids are never reused) — use a new batch id`);
    return { ids: keys.map(k => byKey.get(k)!), rows: [...rows], reused: true };
  }
  for (const r of rows) {
    const k = keyOf(r);
    if (k !== null && keys.includes(k) && r.state !== 'retired') throw new Error(`allocateForBatch: ${k} is already reserved or active as id ${r.id} (batch ${r.batch})`);
  }
  const { ids, rows: next } = allocate(rows, keys.length, batch);
  const fresh = new Map(ids.map((id, i) => [id, keys[i]]));
  return { ids, rows: next.map(r => (fresh.has(r.id) ? { ...r, note: `${CANDIDATE_NOTE}${fresh.get(r.id)}` } : r)), reused: false };
}
