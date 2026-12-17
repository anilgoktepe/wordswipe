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
// batch was staged against the current core, every row is reviewed or
// rejected, every required pack (each active built-in pack on disk) is in the
// readiness list, marked for the new coreVersion, covers every sense and has
// a new packVersion, the resulting core passes validateCore, and the ledger
// moves legally.  Rejected rows are not appended; their ids are retired
// (note rejected:<batchId>), never handed out again.
// Content hashes are not re-checked here: that is staging:validate's job.  The
// caller passes validateBatch's result, and promotion recomputes the batch and
// core fingerprints from what it is given: a result for other content or
// another core is STALE_VALIDATION.
//
// Rollback (the ledger only moves forward: reserved → active → retired)
//   • A promotion not yet on the base branch may be reverted locally (git
//     revert / reset of the unmerged commit): ledger:check compares against
//     the base and the pinned baseline, where those ids are still reserved.
//   • Once the promotion is on the base branch: rollbackBatch only.  It removes
//     the batch's senses from the core, returns which pack senseIds to drop,
//     moves their ledger rows active → retired (note rollback:<batchId>) and
//     bumps coreVersion again.  Ids are never reused.  A git revert there
//     would move active → reserved, which ledger:check refuses.  Saved progress
//     for a retired id no longer matches a word (how the app treats it is
//     unverified here; check before retiring a released sense).
//   • coreDelta(old, new) lists what a promotion or a rollback changes, so the
//     pack owners know which rows to add, re-review or drop.

import { CORE_COLUMNS, validateCore, type CoreRow } from './coreContent';
import { checkTransitions, crossCheckCore, validateLedger, type LedgerRow } from './idLedger';
import type { SenseRow } from './packPipeline';
import { batchFingerprint, coreFingerprint, toCoreRow, type BatchMeta, type StagedCoreRow, type ValidateResult } from './staging';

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
  /** meta.packVersion as it would be committed with the promotion; must differ from currentPackVersion. */
  packVersion: string;
  /** meta.packVersion of the pack today. */
  currentPackVersion: string;
}

export interface StagedBatch {
  meta: BatchMeta;
  rows: readonly StagedCoreRow[];
  /** lang → the batch's <lang>.csv rows. */
  packRows: Record<string, readonly SenseRow[]>;
  /** lang → the batch's <lang>.meta.json text. */
  stagedPackMeta?: Record<string, string>;
}

/** ok false: errors says why, and coreVersion / rows / ledger are empty. */
export interface PromoteResult { ok: boolean; errors: string[]; coreVersion: string; rows: CoreRow[]; ledger: LedgerRow[] }

export function promoteBatch(
  core: { coreVersion: string; rows: readonly CoreRow[] },
  ledger: readonly LedgerRow[],
  batch: StagedBatch,
  packs: readonly PackReadiness[],
  /** Every active built-in pack (staging.activePackLangs); each must be in `packs`. */
  requiredPackLangs: readonly string[],
  selectionSourceIds: ReadonlySet<string>,
  validation: ValidateResult,
): PromoteResult {
  const errors: string[] = [];
  const { meta } = batch;
  if (!validation || !Array.isArray(validation.errors)) errors.push(`VALIDATION: no staging:validate result for batch ${meta.batchId}; run validateBatch first`);
  else {
    if (validation.errors.length) errors.push(`VALIDATION: staging:validate found ${validation.errors.length} error(s) in batch ${meta.batchId} (${[...new Set(validation.errors.map(e => e.code))].join(', ')})`);
    const v = validation.validated;
    if (!v || typeof v.batch !== 'string' || v.batch === '') errors.push(`STALE_VALIDATION: the staging:validate result for ${meta.batchId} does not say what it validated; validate again`);
    else {
      const now = batchFingerprint({ meta, rows: batch.rows, packRows: batch.packRows ?? {}, stagedPackMeta: batch.stagedPackMeta ?? {} });
      if (v.batch !== now) errors.push(`STALE_VALIDATION: batch ${meta.batchId} changed after it was validated (fingerprint ${v.batch.slice(0, 12)} → ${now.slice(0, 12)}); validate again`);
      if (v.coreVersion !== core.coreVersion) errors.push(`STALE_VALIDATION: batch ${meta.batchId} was validated against core ${v.coreVersion}, the core is ${core.coreVersion}`);
      else if (v.core !== coreFingerprint(core.coreVersion, core.rows)) errors.push(`STALE_VALIDATION: batch ${meta.batchId} was validated against other core rows than the ones given`);
    }
  }
  if (meta.coreVersion !== core.coreVersion) errors.push(`STALE_CORE: batch ${meta.batchId} was staged against core ${meta.coreVersion}, the core is ${core.coreVersion}`);
  const stateOf = (r: StagedCoreRow) => (Object.hasOwn(meta.rows, `s${r.id}`) ? meta.rows[`s${r.id}`].state : undefined);
  const kept = batch.rows.filter(r => stateOf(r) !== 'rejected');
  const rejectedIds = new Set(batch.rows.filter(r => stateOf(r) === 'rejected').map(r => Number(r.id)));
  if (kept.length === 0) errors.push(`EMPTY: batch ${meta.batchId} has no rows to promote${rejectedIds.size ? ' (all rejected)' : ''}`);
  for (const r of kept) {
    const state = stateOf(r);
    if (state !== 'reviewed') errors.push(`NOT_REVIEWED: s${r.id} (${r.lemma}) is ${state ?? 'not in batch.json'}`);
  }

  let next = '';
  try { next = bumpCoreVersion(core.coreVersion); } catch (e) { errors.push(`CORE: ${e instanceof Error ? e.message : String(e)}`); }
  const added = [...kept].sort((a, b) => Number(a.id) - Number(b.id)).map(toCoreRow);
  const rows = [...core.rows, ...added];
  const allSenses = rows.map(r => `s${r.id}`);

  if (requiredPackLangs.length === 0) errors.push('PACK_NOT_READY: no required pack languages given; pass every active built-in pack');
  if (packs.length === 0) errors.push('PACK_NOT_READY: no pack given; every built-in pack must cover the new core');
  for (const lang of requiredPackLangs) if (!packs.some(p => p.lang === lang)) errors.push(`PACK_MISSING: required pack ${lang} is not ready for core ${next}`);
  const seenLang = new Set<string>();
  for (const p of packs) {
    if (seenLang.has(p.lang)) errors.push(`PACK_DUPLICATE: pack ${p.lang} is listed twice`);
    seenLang.add(p.lang);
    if (p.coreVersion !== next) errors.push(`PACK_NOT_READY: pack ${p.lang} is marked for core ${p.coreVersion}, the promoted core is ${next}`);
    if (!p.packVersion || p.packVersion === p.currentPackVersion) errors.push(`PACK_VERSION: pack ${p.lang} packVersion ${JSON.stringify(p.packVersion)} must be new (current ${JSON.stringify(p.currentPackVersion)})`);
    const have = new Set(p.senseIds);
    const gaps = allSenses.filter(s => !have.has(s));
    if (gaps.length) errors.push(`PACK_COVERAGE: pack ${p.lang} has no meaning for ${gaps.join(' ')}`);
  }

  const reserved = new Set(ledger.filter(l => l.state === 'reserved' && l.batch === meta.batchId).map(l => l.id));
  for (const r of added) if (!reserved.has(Number(r.id))) errors.push(`LEDGER: id ${r.id} is not reserved for batch ${meta.batchId}`);
  for (const id of rejectedIds) if (!reserved.has(id)) errors.push(`LEDGER: rejected id ${id} is not reserved for batch ${meta.batchId}`);
  const ids = new Set(added.map(r => Number(r.id)));
  const nextLedger = ledger.map(l => {
    if (l.state !== 'reserved' || l.batch !== meta.batchId) return l;
    if (ids.has(l.id)) return { ...l, state: 'active' as const };
    if (rejectedIds.has(l.id)) return { ...l, state: 'retired' as const, note: `rejected:${meta.batchId}` };
    return l;
  });
  errors.push(...[...validateLedger(nextLedger), ...checkTransitions(ledger, nextLedger), ...crossCheckCore(nextLedger, rows.map(r => Number(r.id)))].map(m => `LEDGER: ${m}`));
  errors.push(...validateCore(rows, selectionSourceIds).map(m => `CORE: ${m}`));

  return errors.length
    ? { ok: false, errors, coreVersion: '', rows: [], ledger: [] }
    : { ok: true, errors: [], coreVersion: next, rows, ledger: nextLedger };
}

/** ok false: errors says why, and the rest is empty. */
export interface RollbackResult { ok: boolean; errors: string[]; coreVersion: string; rows: CoreRow[]; ledger: LedgerRow[]; dropFromPacks: Record<string, string[]> }

/** Takes a promoted batch back out of the core without reusing or un-retiring an id (see the header). */
export function rollbackBatch(
  core: { coreVersion: string; rows: readonly CoreRow[] },
  ledger: readonly LedgerRow[],
  batchId: string,
  packs: readonly { lang: string; senseIds: readonly string[] }[],
): RollbackResult {
  const errors: string[] = [];
  const ids = new Set(ledger.filter(l => l.batch === batchId && l.state === 'active').map(l => l.id));
  if (ids.size === 0) errors.push(`ROLLBACK: batch ${batchId} has no active ids to roll back`);
  const present = new Set(core.rows.map(r => Number(r.id)));
  for (const id of ids) if (!present.has(id)) errors.push(`ROLLBACK: active id ${id} of batch ${batchId} is not in the core`);
  let next = '';
  try { next = bumpCoreVersion(core.coreVersion); } catch (e) { errors.push(`CORE: ${e instanceof Error ? e.message : String(e)}`); }
  const rows = core.rows.filter(r => !ids.has(Number(r.id)));
  const nextLedger = ledger.map(l => (ids.has(l.id) && l.state === 'active' ? { ...l, state: 'retired' as const, note: `rollback:${batchId}` } : l));
  errors.push(...[...validateLedger(nextLedger), ...checkTransitions(ledger, nextLedger), ...crossCheckCore(nextLedger, rows.map(r => Number(r.id)))].map(m => `LEDGER: ${m}`));
  const senseIds = new Set([...ids].map(id => `s${id}`));
  const dropFromPacks = Object.fromEntries(packs.map(p => [p.lang, p.senseIds.filter(s => senseIds.has(s)).sort((a, b) => Number(a.slice(1)) - Number(b.slice(1)))]));
  return errors.length
    ? { ok: false, errors, coreVersion: '', rows: [], ledger: [], dropFromPacks: {} }
    : { ok: true, errors: [], coreVersion: next, rows, ledger: nextLedger, dropFromPacks };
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
