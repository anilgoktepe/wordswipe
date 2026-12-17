// ─── Core versioning (Phase 3B.0) ────────────────────────────────────────────
//
// Pure functions only; nothing here touches the disk and nothing has been run
// on the real content yet.  A promotion is meant to land as ONE commit that
// changes, together: content/core/senses.csv (rows appended), core.json
// (coreVersion bumped), id-ledger.csv (the batch's ids reserved → active),
// every content/packs/<lang>/ (rows for the new senses, meta.coreVersion set
// to the new version), and the regenerated src/data/vocabulary.ts and
// src/content/coreMeta.generated.ts.
//
// promoteBatch is append-only: existing rows keep their bytes and their ids,
// so saved progress (keyed by Word.id) is untouched.  It refuses unless the
// batch was staged against the current core, every row is reviewed, every
// pack is already marked for the new coreVersion and has a row for every
// sense, the resulting core passes validateCore, and the ledger moves legally.
// Content hashes are not re-checked here: that is staging:validate's job, so
// the caller passes validateBatch's result for this batch and promotion
// refuses when it is missing or has errors.
//
// Rollback
//   • Not yet released: `git revert` the promotion commit.  The ledger rows go
//     back to reserved, so the ids stay burnt and are never handed out again
//     (allocation is max-ever + 1, retired and reserved included).
//   • Already in a released build: do not revert.  Users may hold progress for
//     the new ids.  Retire the bad senses instead (ledger active → retired,
//     rows removed from senses.csv and the packs, coreVersion bumped again);
//     saved progress for a retired id no longer matches a word (how the
//     app treats it is unverified here; check before retiring).
//   • coreDelta(old, new) lists what a promotion or a rollback changes, so the
//     pack owners know which rows to add, re-review or drop.

import { CORE_COLUMNS, validateCore, type CoreRow } from './coreContent';
import { checkTransitions, crossCheckCore, validateLedger, type LedgerRow } from './idLedger';
import { toCoreRow, type BatchMeta, type StagedCoreRow, type ValidateResult } from './staging';

/** The next core version: '1' → '2', '2026.3' → '2026.4'.  The last dot-separated part must be an integer. */
export function bumpCoreVersion(v: string): string {
  const m = /^(.*?)(\d+)$/.exec(v);
  if (!m || (m[1] !== '' && !m[1].endsWith('.'))) throw new Error(`bumpCoreVersion: coreVersion ${JSON.stringify(v)} does not end in an integer part`);
  return `${m[1]}${Number(m[2]) + 1}`;
}

export interface PackReadiness {
  lang: string;
  /** meta.coreVersion of the pack as it would be committed with the promotion. */
  coreVersion: string;
  /** senseIds that have a meaning in that pack. */
  senseIds: readonly string[];
}

/** ok false: errors says why, and coreVersion / rows / ledger are empty. */
export interface PromoteResult { ok: boolean; errors: string[]; coreVersion: string; rows: CoreRow[]; ledger: LedgerRow[] }

export function promoteBatch(
  core: { coreVersion: string; rows: readonly CoreRow[] },
  ledger: readonly LedgerRow[],
  batch: { meta: BatchMeta; rows: readonly StagedCoreRow[] },
  packs: readonly PackReadiness[],
  selectionSourceIds: ReadonlySet<string>,
  validation: ValidateResult,
): PromoteResult {
  const errors: string[] = [];
  const { meta } = batch;
  if (!validation || !Array.isArray(validation.errors)) errors.push(`VALIDATION: no staging:validate result for batch ${meta.batchId}; run validateBatch first`);
  else if (validation.errors.length) errors.push(`VALIDATION: staging:validate found ${validation.errors.length} error(s) in batch ${meta.batchId} (${[...new Set(validation.errors.map(e => e.code))].join(', ')})`);
  if (meta.coreVersion !== core.coreVersion) errors.push(`STALE_CORE: batch ${meta.batchId} was staged against core ${meta.coreVersion}, the core is ${core.coreVersion}`);
  if (batch.rows.length === 0) errors.push(`EMPTY: batch ${meta.batchId} has no rows`);
  for (const r of batch.rows) {
    const state = meta.rows[`s${r.id}`]?.state;
    if (state !== 'reviewed') errors.push(`NOT_REVIEWED: s${r.id} (${r.lemma}) is ${state ?? 'not in batch.json'}`);
  }

  let next = '';
  try { next = bumpCoreVersion(core.coreVersion); } catch (e) { errors.push(`CORE: ${e instanceof Error ? e.message : String(e)}`); }
  const added = [...batch.rows].sort((a, b) => Number(a.id) - Number(b.id)).map(toCoreRow);
  const rows = [...core.rows, ...added];
  const allSenses = rows.map(r => `s${r.id}`);

  if (packs.length === 0) errors.push('PACK_NOT_READY: no pack given; every built-in pack must cover the new core');
  for (const p of packs) {
    if (p.coreVersion !== next) errors.push(`PACK_NOT_READY: pack ${p.lang} is marked for core ${p.coreVersion}, the promoted core is ${next}`);
    const have = new Set(p.senseIds);
    const gaps = allSenses.filter(s => !have.has(s));
    if (gaps.length) errors.push(`PACK_COVERAGE: pack ${p.lang} has no meaning for ${gaps.join(' ')}`);
  }

  const reserved = new Set(ledger.filter(l => l.state === 'reserved' && l.batch === meta.batchId).map(l => l.id));
  for (const r of added) if (!reserved.has(Number(r.id))) errors.push(`LEDGER: id ${r.id} is not reserved for batch ${meta.batchId}`);
  const ids = new Set(added.map(r => Number(r.id)));
  const nextLedger = ledger.map(l => (ids.has(l.id) && l.state === 'reserved' ? { ...l, state: 'active' as const } : l));
  errors.push(...[...validateLedger(nextLedger), ...checkTransitions(ledger, nextLedger), ...crossCheckCore(nextLedger, rows.map(r => Number(r.id)))].map(m => `LEDGER: ${m}`));
  errors.push(...validateCore(rows, selectionSourceIds).map(m => `CORE: ${m}`));

  return errors.length
    ? { ok: false, errors, coreVersion: '', rows: [], ledger: [] }
    : { ok: true, errors: [], coreVersion: next, rows, ledger: nextLedger };
}

/** What changed between two cores, as senseIds: packs add rows for `added`, re-review `changed`, drop `retired`. */
export function coreDelta(before: readonly CoreRow[], after: readonly CoreRow[]): { added: string[]; changed: string[]; retired: string[] } {
  const old = new Map(before.map(r => [r.id, r]));
  const now = new Map(after.map(r => [r.id, r]));
  const order = (ids: string[]) => ids.sort((a, b) => Number(a) - Number(b)).map(id => `s${id}`);
  return {
    added: order([...now.keys()].filter(id => !old.has(id))),
    changed: order([...now.keys()].filter(id => old.has(id) && CORE_COLUMNS.some(c => old.get(id)![c] !== now.get(id)![c]))),
    retired: order([...old.keys()].filter(id => !now.has(id))),
  };
}
