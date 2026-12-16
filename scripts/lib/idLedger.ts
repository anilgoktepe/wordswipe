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

import { parseCsv, toCsv } from './packPipeline';

export const BUILTIN_ID_MAX = 99_999;

export type LedgerState = 'staged' | 'active' | 'retired';
export const LEDGER_STATES: readonly LedgerState[] = ['staged', 'active', 'retired'];
export const LEDGER_COLUMNS = ['id', 'senseId', 'state', 'batch', 'note'] as const;

export interface LedgerRow { id: number; senseId: string; state: LedgerState; batch: string; note: string }

const LEGAL: Record<LedgerState, readonly LedgerState[]> = {
  staged: ['staged', 'active', 'retired'],
  active: ['active', 'retired'],
  retired: ['retired'],
};

export function parseLedger(text: string): { rows: LedgerRow[]; issues: string[] } {
  const table = parseCsv(text);
  const issues: string[] = [];
  if (table.length === 0 || table[0].join(',') !== LEDGER_COLUMNS.join(',')) {
    return { rows: [], issues: [`ledger header must be exactly: ${LEDGER_COLUMNS.join(',')}`] };
  }
  const rows: LedgerRow[] = [];
  table.slice(1).forEach((rec, i) => {
    if (rec.length !== LEDGER_COLUMNS.length) { issues.push(`ledger record ${i + 2} has ${rec.length} columns, expected ${LEDGER_COLUMNS.length}`); return; }
    if (!/^\d+$/.test(rec[0])) { issues.push(`ledger record ${i + 2}: id ${JSON.stringify(rec[0])} is not a positive integer`); return; }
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

/** before → after of the same ledger: rows never vanish, new ids enter staged, states only move forward, batch never changes. */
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
    if (!prev.has(a.id) && a.state !== 'staged') errors.push(`ledger id ${a.id} is new and must enter as staged, not ${a.state}`);
  }
  return errors;
}

/** n contiguous staged ids after the highest id ever recorded (retired included), so nothing is reused. */
export function allocate(rows: readonly LedgerRow[], n: number, batch: string): { ids: number[]; rows: LedgerRow[] } {
  if (!Number.isInteger(n) || n < 1) throw new Error(`allocate: n must be a positive integer, got ${n}`);
  if (batch.trim() === '') throw new Error('allocate: batch is required');
  const start = rows.reduce((m, r) => Math.max(m, r.id), 0) + 1;
  if (start + n - 1 > BUILTIN_ID_MAX) throw new Error(`allocate: ${n} id(s) from ${start} would pass BUILTIN_ID_MAX ${BUILTIN_ID_MAX}`);
  const ids = Array.from({ length: n }, (_, i) => start + i);
  return { ids, rows: [...rows, ...ids.map(id => ({ id, senseId: `s${id}`, state: 'staged' as const, batch, note: '' }))] };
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
