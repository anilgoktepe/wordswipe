// ─── Staging batches (Phase 3B.0) ────────────────────────────────────────────
//
// content/staging/<batchId>/ holds new senses on their way into the core:
//   batch.json   provenance and per-row review state
//   core.csv     CORE_COLUMNS + candidateKey (English; gloss/example/level filled later)
//   <lang>.csv   ROW_COLUMNS, one per active pack (meanings filled later)
//
// Nothing here is read by generate(): staged senses never reach the app until
// versioning.promoteBatch() appends them to content/core/senses.csv.  Their
// ids are reserved in content/core/id-ledger.csv as soon as the batch exists,
// so a batch can never collide with another batch or with a future id.
//
// Pure except the loaders/writers at the bottom (the only fs use);
// scripts/staging.ts is the CLI, scripts/engine-test.ts the tests.

import { createHash } from 'crypto';
import * as fs from 'fs';
import * as path from 'path';

import type { CoreContent, LexemeSense } from '../../src/content/types';
import { CORE_COLUMNS, CORE_PATHS, EDITORIAL, parseCoreRows, validateCore, type CoreRow } from './coreContent';
import { allocateForBatch, isBatchId, parseLedger, BUILTIN_ID_MAX, type LedgerRow } from './idLedger';
import { checkPack, isAiReviewer, parseMeta, parseSenseRows, ROW_COLUMNS, scanCsv, toCsv, type Issue, type SenseRow } from './packPipeline';
import { parseRegistry, type SourceEntry } from './sourceRegistry';
import { inflectionsOf, STAGING_DIR } from './vocabEngine';

export const STAGED_CORE_COLUMNS = [...CORE_COLUMNS, 'candidateKey'] as const;
export type StagedCoreRow = Record<typeof STAGED_CORE_COLUMNS[number], string>;

/**
 * pending: reserved, no content · generated: content filled, not reviewed ·
 * reviewed: a named human (reviewer, reviewedAt) signed off this exact content
 * (contentHash); AI review lives in review-ai*.json and never sets it · rejected: not
 * used; the id stays reserved for this batch (never handed to anything else) and
 * is retired at promotion.  staging:reset sends a row back to pending (same id).
 */
export const ROW_STATES = ['pending', 'generated', 'reviewed', 'rejected'] as const;
export type RowState = typeof ROW_STATES[number];
export const REVIEW_STATUSES = ['pending', 'generated', 'reviewed'] as const;

export interface BatchMeta {
  batchId: string;
  /** The core version the batch was staged against; promotion refuses any other. */
  coreVersion: string;
  createdAt: string;
  tool: string;
  /** The model that generated the content ('' until generated). */
  model: string;
  reviewStatus: typeof REVIEW_STATUSES[number];
  /** sourceId → sha256 of the registered source file at staging time. */
  sources: Record<string, string>;
  rows: Record<string, { state: RowState; contentHash: string; reviewer?: string; reviewedAt?: string }>;
  /** staging:rebase moves: the core version the batch left and the one it moved to. */
  coreHistory?: { from: string; to: string; at: string }[];
}

export interface Pick {
  candidateKey: string;
  lemma: string;
  /** '' when the source list does not say; the generator fills it. */
  pos: string;
  sourceId: string;
  sourceRank: string;
}

export const BATCH_TOOL = 'scripts/staging.ts';
const CONTENT_FIELDS = ['pos', 'gloss', 'example', 'level'] as const;

// ─── core.csv ────────────────────────────────────────────────────────────────

export function parseStagedCore(text: string): { rows: StagedCoreRow[]; issues: string[] } {
  const { table, problems } = scanCsv(text);
  const issues = [...problems];
  if (table.length === 0 || table[0].join(',') !== STAGED_CORE_COLUMNS.join(',')) {
    return { rows: [], issues: [...issues, `core.csv header must be exactly: ${STAGED_CORE_COLUMNS.join(',')}`] };
  }
  const rows: StagedCoreRow[] = [];
  table.slice(1).forEach((rec, i) => {
    if (rec.length !== STAGED_CORE_COLUMNS.length) { issues.push(`core.csv record ${i + 2} has ${rec.length} columns, expected ${STAGED_CORE_COLUMNS.length}`); return; }
    rows.push(Object.fromEntries(STAGED_CORE_COLUMNS.map((c, k) => [c, rec[k]])) as StagedCoreRow);
  });
  return { rows, issues };
}

export const serializeStagedCore = (rows: readonly StagedCoreRow[]): string =>
  toCsv([[...STAGED_CORE_COLUMNS], ...rows.map(r => STAGED_CORE_COLUMNS.map(c => r[c]))]);

export const toCoreRow = (r: StagedCoreRow): CoreRow => Object.fromEntries(CORE_COLUMNS.map(c => [c, r[c]])) as CoreRow;

/**
 * What a reviewer signed off: every core column plus, per language, the
 * meaning, the example translation and their source.  Row status, reviewer
 * and notes are bookkeeping, not content, and do not change the hash.
 */
export function contentHash(row: CoreRow | StagedCoreRow, packs: Record<string, SenseRow | undefined>): string {
  const core = CORE_COLUMNS.map(c => row[c]);
  const langs = Object.keys(packs).sort().map(l => [l, packs[l]?.meaning ?? null, packs[l]?.exampleTranslation ?? null, packs[l]?.source ?? null]);
  return createHash('sha256').update(JSON.stringify({ core, langs })).digest('hex');
}

// ─── New batch ───────────────────────────────────────────────────────────────

export interface NewBatchInput {
  batchId: string;
  createdAt: string;
  coreVersion: string;
  registry: readonly SourceEntry[];
  ledger: readonly LedgerRow[];
  activeCoreRows: readonly CoreRow[];
  picks: readonly Pick[];
  langs: readonly string[];
}

export interface NewBatch { meta: BatchMeta; coreRows: StagedCoreRow[]; packRows: Record<string, SenseRow[]>; ledger: LedgerRow[] }

const senseKey = (lemma: string, pos: string) => `${lemma.toLowerCase()}|${pos}`;
/** Same lemma and the same part of speech — or a part of speech still unknown on either side. */
const sameSense = (a: { lemma: string; pos: string }, b: { lemma: string; pos: string }) =>
  a.lemma.toLowerCase() === b.lemma.toLowerCase() && (a.pos === b.pos || a.pos === '' || b.pos === '');

export function newBatch(input: NewBatchInput): NewBatch {
  const { batchId, picks } = input;
  if (!isBatchId(batchId)) throw new Error(`newBatch: batch id ${JSON.stringify(batchId)} must match [a-z0-9][a-z0-9._-]*`);
  if (picks.length === 0) throw new Error('newBatch: nothing to stage');
  const sources: Record<string, string> = {};
  const seen = new Set<string>();
  for (const p of picks) {
    if (p.lemma.trim() === '' || p.lemma !== p.lemma.trim()) throw new Error(`newBatch: bad lemma ${JSON.stringify(p.lemma)}`);
    const active = input.activeCoreRows.find(r => sameSense(r, p));
    if (active) throw new Error(`newBatch: ${p.lemma}${p.pos ? ` (${p.pos})` : ''} is already in the active core as id ${active.id} (${active.pos}); a second sense needs its part of speech`);
    const k = senseKey(p.lemma, p.pos);
    if (seen.has(k)) throw new Error(`newBatch: ${p.lemma} (${p.pos || 'pos unknown'}) is picked twice`);
    seen.add(k);
    if (p.sourceId === EDITORIAL) continue;
    const e = input.registry.find(x => x.id === p.sourceId);
    if (!e) throw new Error(`newBatch: source ${JSON.stringify(p.sourceId)} of ${p.lemma} is not in sources.json`);
    if (e.use !== 'selection') throw new Error(`newBatch: source ${p.sourceId} of ${p.lemma} is ${e.use}; only a selection source (or "${EDITORIAL}") can back a core sense`);
    if (!e.sha256) throw new Error(`newBatch: source ${p.sourceId} has no registered sha256`);
    sources[p.sourceId] = e.sha256;
  }

  const alloc = allocateForBatch(input.ledger, batchId, picks.map(p => p.candidateKey));
  const coreRows: StagedCoreRow[] = picks.map((p, i) => ({
    id: String(alloc.ids[i]), lemma: p.lemma, pos: p.pos, gloss: '', example: '', level: '', cefr: '', cefrBasis: '', topic: '', tags: '',
    sourceId: p.sourceId, sourceRank: p.sourceRank, exampleOrigin: '', levelOrigin: '', candidateKey: p.candidateKey,
  }));
  const packRows: Record<string, SenseRow[]> = {};
  for (const lang of input.langs) {
    packRows[lang] = coreRows.map(c => ({
      senseId: `s${c.id}`, wordId: c.id, word: c.lemma, partOfSpeech: c.pos, example: c.example,
      meaning: '', exampleTranslation: '', source: '', status: 'draft', reviewer: '', notes: '',
    }));
  }
  const meta: BatchMeta = {
    batchId,
    coreVersion: input.coreVersion,
    createdAt: input.createdAt,
    tool: BATCH_TOOL,
    model: '',
    reviewStatus: 'pending',
    sources,
    rows: Object.fromEntries(coreRows.map(c => [`s${c.id}`, { state: 'pending' as RowState, contentHash: '' }])),
  };
  return { meta, coreRows, packRows, ledger: alloc.rows };
}

// ─── Validation ──────────────────────────────────────────────────────────────

export interface ValidateInput {
  batchId: string;
  batchJson: string;
  coreCsv: string;
  /** lang → <lang>.csv text. */
  packCsv: Record<string, string>;
  activeCoreRows: readonly CoreRow[];
  /** content/core/core.json coreVersion. */
  coreVersion: string;
  ledger: readonly LedgerRow[];
  registry: readonly SourceEntry[];
  /** lang → the active pack's meta.json and senses.csv text. */
  activePacks: Record<string, { metaText: string; csvText: string }>;
  /**
   * lang → the batch's own <lang>.meta.json, for a language that has no active
   * pack yet (a pilot translation).  Draft only; it never shadows an active pack
   * and is never loaded by the app.
   */
  stagedPackMeta?: Record<string, string>;
}

export interface ValidateResult {
  errors: Issue[];
  warnings: Issue[];
  stats: { rows: number; byState: Record<string, number>; coverage: Record<string, number> };
  /** What was validated ('' when the files could not be parsed): promoteBatch refuses other content or another core. */
  validated: { batch: string; coreVersion: string; core: string };
}

// ─── Fingerprints ────────────────────────────────────────────────────────────

const sha256 = (s: string) => createHash('sha256').update(s, 'utf8').digest('hex');

/** Key order and whitespace never change a fingerprint; objects become sorted [key, value] lists (no prototype keys). */
function canonical(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(canonical);
  if (v && typeof v === 'object') {
    return ['{}', ...Object.keys(v).sort().filter(k => (v as Record<string, unknown>)[k] !== undefined).map(k => [k, canonical((v as Record<string, unknown>)[k])])];
  }
  return v;
}

export interface BatchContent {
  /** batch.json, parsed. */
  meta: unknown;
  rows: readonly StagedCoreRow[];
  packRows: Record<string, readonly SenseRow[]>;
  /** lang → <lang>.meta.json text. */
  stagedPackMeta: Record<string, string>;
}

export function batchFingerprint(b: BatchContent): string {
  const metaText = (t: string): unknown => { try { return ['json', canonical(JSON.parse(t))]; } catch { return ['text', t]; } };
  return sha256(JSON.stringify({
    meta: canonical(b.meta),
    core: b.rows.map(r => STAGED_CORE_COLUMNS.map(c => r[c])),
    packs: Object.keys(b.packRows).sort().map(l => [l, b.packRows[l].map(r => ROW_COLUMNS.map(c => r[c]))]),
    stagedMeta: Object.keys(b.stagedPackMeta).sort().map(l => [l, metaText(b.stagedPackMeta[l])]),
  }));
}

export const coreFingerprint = (coreVersion: string, rows: readonly CoreRow[]): string =>
  sha256(JSON.stringify({ coreVersion, rows: rows.map(r => CORE_COLUMNS.map(c => r[c])) }));

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

function batchJsonProblems(raw: unknown, batchId: string): string[] {
  if (!isObj(raw)) return ['batch.json is not an object'];
  const p: string[] = [];
  if (raw.batchId !== batchId) p.push(`batchId ${JSON.stringify(raw.batchId)} is not the folder name ${JSON.stringify(batchId)}`);
  for (const k of ['coreVersion', 'createdAt', 'tool', 'model'] as const) if (typeof raw[k] !== 'string') p.push(`${k} must be a string`);
  if (!(REVIEW_STATUSES as readonly unknown[]).includes(raw.reviewStatus)) p.push(`reviewStatus must be one of ${REVIEW_STATUSES.join(' | ')}`);
  if (!isObj(raw.sources) || Object.values(raw.sources).some(h => typeof h !== 'string' || !/^[0-9a-f]{64}$/.test(h))) p.push('sources must map source id → sha256');
  if (raw.coreHistory !== undefined && (!Array.isArray(raw.coreHistory) || raw.coreHistory.some(h => !isObj(h) || typeof h.from !== 'string' || typeof h.to !== 'string' || typeof h.at !== 'string'))) {
    p.push('coreHistory must be a list of { from, to, at } strings');
  }
  if (!isObj(raw.rows)) p.push('rows must be an object keyed by senseId');
  else {
    for (const [id, r] of Object.entries(raw.rows)) {
      if (!isObj(r) || !(ROW_STATES as readonly unknown[]).includes(r.state) || typeof r.contentHash !== 'string') {
        p.push(`rows.${id} must be { state: ${ROW_STATES.join(' | ')}, contentHash: string }`);
      } else if (['reviewer', 'reviewedAt'].some(k => r[k] !== undefined && typeof r[k] !== 'string')) {
        p.push(`rows.${id}: reviewer and reviewedAt must be strings`);
      }
    }
  }
  return p;
}

const coreSense = (r: CoreRow): LexemeSense => ({
  id: Number(r.id),
  senseId: `s${r.id}`,
  lemma: r.lemma,
  level: r.level as LexemeSense['level'],
  example: r.example,
  ...(r.pos ? { pos: r.pos as LexemeSense['pos'] } : {}),
  ...(r.cefr ? { cefr: r.cefr as LexemeSense['cefr'] } : {}),
  ...(r.topic ? { topic: r.topic as LexemeSense['topic'] } : {}),
});

/** A form of the lemma occurs as a word of the example (a phrase: as a substring). */
export function exampleUsesLemma(lemma: string, example: string): boolean {
  const l = lemma.toLowerCase();
  const ex = example.toLowerCase();
  if (/\s/.test(l)) return ex.includes(l);
  const forms = inflectionsOf(l);
  const tokens: string[] = ex.match(/\p{L}+(?:['’]\p{L}+)*/gu) ?? [];
  return tokens.some(t => forms.has(t) || forms.has(t.replace(/['’]s$/, '')));
}

const isIsoDate = (v: unknown): boolean =>
  typeof v === 'string' && /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2}))?$/.test(v) && !Number.isNaN(Date.parse(v));

/** The hash of a core.csv row against the <lang>.csv rows of the same sense. */
const rowHash = (r: StagedCoreRow, packs: Record<string, SenseRow[]>): string =>
  contentHash(r, Object.fromEntries(Object.keys(packs).map(lang => [lang, packs[lang].find(p => p.senseId === `s${r.id}`)])));

export function validateBatch(input: ValidateInput): ValidateResult {
  const errors: Issue[] = [];
  const warnings: Issue[] = [];
  const stats: ValidateResult['stats'] = { rows: 0, byState: {}, coverage: {} };
  const validated: ValidateResult['validated'] = { batch: '', coreVersion: '', core: '' };
  const E = (code: string, message: string, senseId?: string) => errors.push({ code, message, ...(senseId ? { senseId } : {}) });
  const W = (code: string, message: string, senseId?: string) => warnings.push({ code, message, ...(senseId ? { senseId } : {}) });
  const done = (): ValidateResult => ({ errors, warnings, stats, validated });

  let raw: unknown = null;
  try { raw = JSON.parse(input.batchJson); } catch (e) { E('BATCH_JSON', `batch.json is not valid JSON: ${e instanceof Error ? e.message : String(e)}`); return done(); }
  for (const m of batchJsonProblems(raw, input.batchId)) E('BATCH_JSON', m);
  const parsed = parseStagedCore(input.coreCsv);
  for (const m of parsed.issues) E('CSV_FORMAT', m);
  const packs: Record<string, SenseRow[]> = Object.create(null);
  for (const [lang, text] of Object.entries(input.packCsv)) {
    const p = parseSenseRows(text);
    for (const i of p.issues) E('CSV_FORMAT', `${lang}.csv: ${i.message}`);
    packs[lang] = p.rows;
  }
  if (errors.length) return done();
  const meta = raw as BatchMeta;
  const rows = parsed.rows;
  stats.rows = rows.length;
  validated.batch = batchFingerprint({ meta: raw, rows, packRows: packs, stagedPackMeta: input.stagedPackMeta ?? {} });
  validated.coreVersion = input.coreVersion;
  validated.core = coreFingerprint(input.coreVersion, input.activeCoreRows);

  if (meta.coreVersion !== input.coreVersion) E('STALE_CORE', `batch was staged against core ${JSON.stringify(meta.coreVersion)}, the core is ${JSON.stringify(input.coreVersion)}; re-stage it`);

  // the sources the selection came from must still be the registered bytes
  for (const [id, sha] of Object.entries(meta.sources)) {
    const e = input.registry.find(x => x.id === id);
    if (!e) E('SOURCE_CHANGED', `source ${id} is no longer in sources.json`);
    else if (e.sha256 !== sha) E('SOURCE_CHANGED', `source ${id} changed since staging (sha256 ${sha} → ${e.sha256}); re-check the selection`);
  }

  // batch.json rows ↔ core.csv rows
  const senseIds = rows.map(r => `s${r.id}`);
  const missing = senseIds.filter(id => !(id in meta.rows));
  const extra = Object.keys(meta.rows).filter(id => !senseIds.includes(id));
  if (missing.length || extra.length) E('ROWS_MISMATCH', `batch.json rows and core.csv differ (only in core.csv: ${missing.join(' ') || '-'}; only in batch.json: ${extra.join(' ') || '-'})`);
  const stateOf = (r: StagedCoreRow): RowState => meta.rows[`s${r.id}`]?.state ?? 'pending';
  for (const r of rows) stats.byState[stateOf(r)] = (stats.byState[stateOf(r)] ?? 0) + 1;

  const ledgerById = new Map(input.ledger.map(l => [l.id, l]));
  const selectionIds = new Set(input.registry.filter(e => e.use === 'selection').map(e => e.id));
  const activeIds = new Set(input.activeCoreRows.map(r => r.id));
  const seenSense = new Map<string, string>();
  const seenId = new Set<string>();
  const filled: StagedCoreRow[] = [];
  const rejected = new Set<string>();

  for (const r of rows) {
    const sid = `s${r.id}`;
    if (!/^[1-9]\d*$/.test(r.id) || Number(r.id) > BUILTIN_ID_MAX) { E('ID_RANGE', `id ${JSON.stringify(r.id)} must be an integer in 1..${BUILTIN_ID_MAX}`, sid); continue; }
    if (seenId.has(r.id)) E('DUPLICATE_SENSE', `id ${r.id} appears twice`, sid);
    seenId.add(r.id);
    const l = ledgerById.get(Number(r.id));
    if (!l || l.state !== 'reserved' || l.batch !== input.batchId) {
      E('LEDGER_NOT_RESERVED', `id ${r.id} must be reserved for batch ${input.batchId} in the ledger (is ${l ? `${l.state}, batch ${l.batch}` : 'absent'})`, sid);
    }
    if (activeIds.has(r.id)) E('ACTIVE_OVERLAP', `id ${r.id} is an active core id`, sid);
    if (stateOf(r) === 'rejected') { rejected.add(sid); continue; }
    const active = input.activeCoreRows.find(a => sameSense(a, r));
    if (active) E('ACTIVE_OVERLAP', `${r.lemma} (${r.pos || 'pos unknown'}) is already active as id ${active.id} (${active.pos})`, sid);
    else {
      const other = input.activeCoreRows.find(a => a.lemma.toLowerCase() === r.lemma.toLowerCase());
      if (other) W('MULTI_SENSE', `${r.lemma} (${r.pos}) would be a second sense next to active id ${other.id} (${other.pos}); discouraged, and promotion needs a non-empty gloss on every sense of the lemma, no two glosses alike`, sid);
    }
    const k = senseKey(r.lemma, r.pos);
    if (seenSense.has(k)) E('DUPLICATE_SENSE', `${r.lemma} (${r.pos || 'pos unknown'}) is staged twice (also ${seenSense.get(k)})`, sid);
    else {
      const sibling = [...seenSense.entries()].find(([kk]) => kk.split('|')[0] === r.lemma.toLowerCase());
      if (sibling) W('MULTI_SENSE', `${r.lemma} is staged with two parts of speech (also ${sibling[1]})`, sid);
      seenSense.set(k, sid);
    }

    if (r.candidateKey.trim() === '') E('SCHEMA', 'candidateKey is empty', sid);
    if (r.sourceId !== EDITORIAL && !selectionIds.has(r.sourceId)) E('SCHEMA', `sourceId ${JSON.stringify(r.sourceId)} is neither "${EDITORIAL}" nor a selection source`, sid);
    if (r.sourceId !== EDITORIAL && !(r.sourceId in meta.sources)) E('SCHEMA', `sourceId ${r.sourceId} has no hash in batch.json sources`, sid);

    if (stateOf(r) === 'pending') {
      const early = CORE_COLUMNS.filter(c => !['id', 'lemma', 'pos', 'sourceId', 'sourceRank'].includes(c) && r[c] !== '');
      if (early.length) W('PENDING_CONTENT', `pending row already has ${early.join(', ')}; set its state to generated`, sid);
      continue;
    }
    const empty = CONTENT_FIELDS.filter(c => r[c].trim() === '');
    if (empty.length) E('EMPTY_CONTENT', `${stateOf(r)} row has no ${empty.join(', ')}`, sid);
    for (const m of validateCore([toCoreRow(r)], selectionIds)) E('SCHEMA', m, sid);
    if (r.example.trim() !== '' && !exampleUsesLemma(r.lemma, r.example)) E('EXAMPLE_LACKS_LEMMA', `example does not use ${JSON.stringify(r.lemma)} or a regular/irregular form of it`, sid);
    filled.push(r);
  }

  // packs: one file per active pack, rows only for this batch
  const byId = new Map(rows.map(r => [`s${r.id}`, r]));
  const filledIds = new Set(filled.map(r => `s${r.id}`));
  for (const lang of Object.keys(input.activePacks)) if (!Object.hasOwn(packs, lang)) E('PACK_FILE_MISSING', `${lang}.csv is missing; every active pack needs a staged file`);
  const staged = input.stagedPackMeta ?? {};
  for (const [lang, text] of Object.entries(staged)) {
    if (Object.hasOwn(input.activePacks, lang)) { E('PACK_STAGED_META', `${lang}.meta.json: ${lang} has an active pack; the batch must use content/packs/${lang}/meta.json`); continue; }
    if (!Object.hasOwn(packs, lang)) { E('PACK_STAGED_META', `${lang}.meta.json has no ${lang}.csv`); continue; }
    let m: unknown = null;
    try { m = JSON.parse(text); } catch { /* reported below */ }
    const pm = parseMeta(m).meta;
    if (!pm) E('PACK_STAGED_META', `${lang}.meta.json cannot be read as a pack meta`);
    else if (pm.lang !== lang) E('PACK_STAGED_META', `${lang}.meta.json declares lang ${JSON.stringify(pm.lang)}`);
    else if (pm.status !== 'draft') E('PACK_STAGED_META', `${lang}.meta.json status must be "draft" for a staged language (is ${JSON.stringify(pm.status)})`);
  }
  if (errors.some(e => e.code === 'PACK_STAGED_META')) return done();
  for (const [lang, prow] of Object.entries(packs)) {
    const active = Object.hasOwn(input.activePacks, lang)
      ? input.activePacks[lang]
      : Object.hasOwn(staged, lang) ? { metaText: staged[lang], csvText: ROW_COLUMNS.join(',') + '\n' } : undefined;
    if (!active) { E('PACK_UNKNOWN_LANG', `${lang}.csv has no active pack content/packs/${lang}/ and no ${lang}.meta.json in the batch`); continue; }
    const mine = new Map<string, SenseRow>();
    for (const p of prow) {
      const c = byId.get(p.senseId);
      if (!c) { E('PACK_ROW_UNKNOWN', `${lang}: row ${p.senseId} is not a sense of this batch`, p.senseId); continue; }
      if (mine.has(p.senseId)) { E('PACK_ROW_UNKNOWN', `${lang}: duplicate row ${p.senseId}`, p.senseId); continue; }
      mine.set(p.senseId, p);
      if (rejected.has(p.senseId)) continue;
      const copy = { wordId: c.id, word: c.lemma, partOfSpeech: c.pos, example: c.example };
      const drift = (Object.keys(copy) as (keyof typeof copy)[]).filter(f => p[f] !== copy[f]);
      if (drift.length) E('PACK_CORE_DRIFT', `${lang}: read-only English copy differs from core.csv (${drift.join(', ')})`, p.senseId);
    }
    let translated = 0;
    for (const sid of byId.keys()) {
      if (rejected.has(sid)) continue;
      const p = mine.get(sid);
      if (!p) E('PACK_MISSING_MEANING', `${lang}: no row for ${sid}`, sid);
      else if (p.meaning.trim() !== '') translated++;
      else if (filledIds.has(sid)) E('PACK_MISSING_MEANING', `${lang}: ${stateOf(byId.get(sid)!)} row has no meaning`, sid);
    }
    const counted = rows.length - rejected.size;
    stats.coverage[lang] = counted ? translated / counted : 0;

    // the pack pipeline over active + filled batch senses; findings kept for the batch senses only
    let metaRaw: unknown = null;
    try { metaRaw = JSON.parse(active.metaText); } catch { /* reported below */ }
    const packMeta = parseMeta(metaRaw).meta;
    if (!packMeta) { E('PACK_ACTIVE_INVALID', `content/packs/${lang}/meta.json cannot be read`); continue; }
    if (filled.length === 0) continue;
    const core: CoreContent = {
      coreVersion: packMeta.coreVersion,
      source: { name: 'staging', licence: null, licenceStatus: 'unverified' },
      senses: [...input.activeCoreRows, ...filled.map(toCoreRow)].map(coreSense),
    };
    const batchRows = filled.map(r => mine.get(`s${r.id}`)).filter((x): x is SenseRow => !!x);
    const result = checkPack(packMeta, [...parseSenseRows(active.csvText).rows, ...batchRows], core);
    const ours = (i: Issue) => (i.senseId ? filledIds.has(i.senseId) : false) || [...filledIds].some(id => new RegExp(`\\b${id}\\b`).test(i.message));
    const have = new Set(errors.map(e => `${e.code}|${e.senseId}`));
    for (const i of result.errors.filter(ours)) {
      const code = `PACK_${i.code}`;
      if (!have.has(`${code}|${i.senseId}`)) E(code, `${lang}: ${i.message}`, i.senseId);
    }
    for (const i of result.warnings.filter(ours)) W(`PACK_${i.code}`, `${lang}: ${i.message}`, i.senseId);
  }

  // reviewed content is frozen: any change sends the row back to review
  for (const r of rows) {
    const sid = `s${r.id}`;
    const rs = meta.rows[sid];
    if (rs?.state !== 'reviewed') continue;
    const unsigned = [
      ...(rs.reviewer?.trim() ? [] : ['reviewer']),
      ...(isIsoDate(rs.reviewedAt) ? [] : ['reviewedAt (ISO date)']),
      ...(rs.contentHash ? [] : ['contentHash']),
    ];
    if (unsigned.length) { E('REVIEW_UNSIGNED', `reviewed row has no ${unsigned.join(', no ')}; sign it with staging:review`, sid); continue; }
    if (isAiReviewer(rs.reviewer!)) { E('REVIEW_UNSIGNED', `reviewer ${JSON.stringify(rs.reviewer)} is an AI; only a person signs a row off`, sid); continue; }
    const now = rowHash(r, packs);
    if (rs.contentHash !== now) E('CHANGED_AFTER_REVIEW', `content changed after review (hash ${rs.contentHash || 'none'} → ${now}); set the row back to generated and review it again`, sid);
  }
  return done();
}

// ─── Row state changes and rebase ────────────────────────────────────────────

/**
 * reset: generated / reviewed / rejected → pending, contentHash cleared (the
 * content files are kept; the caller regenerates the row, same id).
 * reject: pending / generated / reviewed → rejected.
 */
export function setRowState(meta: BatchMeta, senseId: string, action: 'reset' | 'reject'): BatchMeta {
  const row = Object.hasOwn(meta.rows, senseId) ? meta.rows[senseId] : undefined;
  if (!row) throw new Error(`${senseId} is not a row of batch ${meta.batchId}`);
  if (action === 'reset' && row.state === 'pending') throw new Error(`${senseId} is already pending`);
  if (action === 'reject' && row.state === 'rejected') throw new Error(`${senseId} is already rejected`);
  const state: RowState = action === 'reset' ? 'pending' : 'rejected';
  return { ...meta, rows: { ...meta.rows, [senseId]: { state, contentHash: '' } } };
}

/**
 * generated → reviewed: records who signed off (a person, never an AI name) and
 * when, with the hash of the content as it is now.  Refuses a row that is not
 * generated or that does not validate.  batch.json only; content files untouched.
 *
 * Blocking errors: the row's own, every batch-level error (no senseId: a broken
 * batch.json or CSV, a stale core, a changed source, a missing pack file …),
 * and another row's error whose message names this row (a duplicate or a
 * conflict involves both).  Another row's independent error does not block.
 */
export function markReviewed(input: ValidateInput, senseId: string, reviewer: string, at: string): BatchMeta {
  const names = new RegExp(`\\b${senseId.replace(/[^A-Za-z0-9]/g, '\\$&')}\\b`);
  const blocking = (errors: readonly Issue[]) => errors.filter(e => e.senseId === undefined || e.senseId === senseId || names.test(e.message));
  const result = validateBatch(input);
  const early = blocking(result.errors).filter(e => e.senseId === undefined);
  if (early.some(e => e.code === 'BATCH_JSON' || e.code === 'CSV_FORMAT')) throw new Error(`batch ${input.batchId} does not validate: ${early.map(e => `${e.code} ${e.message}`).join('; ')}`);
  const meta = JSON.parse(input.batchJson) as BatchMeta;
  const row = Object.hasOwn(meta.rows, senseId) ? meta.rows[senseId] : undefined;
  if (!row) throw new Error(`${senseId} is not a row of batch ${meta.batchId}`);
  const name = reviewer.trim();
  if (!name) throw new Error('reviewer is required: a person signs a row off');
  if (isAiReviewer(name)) throw new Error(`reviewer ${JSON.stringify(name)} is an AI; AI review stays in review-ai*.json and never sets reviewed`);
  if (row.state === 'reviewed') throw new Error(`${senseId} is already reviewed (by ${row.reviewer ?? 'unknown'}); staging:reset it first to review again`);
  if (row.state !== 'generated') throw new Error(`${senseId} is ${row.state}; only a generated row can be reviewed`);
  const own = blocking(result.errors);
  if (own.length) throw new Error(`${senseId} does not validate: ${own.map(e => `${e.code} ${e.message}`).join('; ')}`);
  const packs: Record<string, SenseRow[]> = Object.create(null);
  for (const [lang, text] of Object.entries(input.packCsv)) packs[lang] = parseSenseRows(text).rows;
  const core = parseStagedCore(input.coreCsv).rows.find(r => `s${r.id}` === senseId)!;
  return { ...meta, rows: { ...meta.rows, [senseId]: { state: 'reviewed', contentHash: rowHash(core, packs), reviewer: name, reviewedAt: at } } };
}

export type RebaseResult = { ok: true; errors: Issue[]; meta: BatchMeta } | { ok: false; errors: Issue[] };

/**
 * Moves a batch to input.coreVersion (the current core) after validating it
 * against the current core; only the core version mismatch is ignored.  A
 * reviewed row keeps its review only while its contentHash still matches;
 * otherwise it goes back to generated.
 */
export function rebaseBatch(input: ValidateInput, at: string): RebaseResult {
  const r = validateBatch(input);
  const blocking = r.errors.filter(e => e.code !== 'STALE_CORE' && e.code !== 'CHANGED_AFTER_REVIEW');
  if (blocking.length) return { ok: false, errors: blocking };
  const meta = JSON.parse(input.batchJson) as BatchMeta;
  if (meta.coreVersion === input.coreVersion) return { ok: false, errors: [{ code: 'REBASE', message: `batch ${meta.batchId} is already staged against core ${input.coreVersion}` }] };
  const changed = new Set(r.errors.filter(e => e.code === 'CHANGED_AFTER_REVIEW').map(e => e.senseId));
  const rows = Object.fromEntries(Object.entries(meta.rows).map(([id, row]) => [id, changed.has(id) ? { state: 'generated' as RowState, contentHash: '' } : row]));
  return {
    ok: true,
    errors: [],
    meta: { ...meta, coreVersion: input.coreVersion, rows, coreHistory: [...(meta.coreHistory ?? []), { from: meta.coreVersion, to: input.coreVersion, at }] },
  };
}

// ─── Loaders and writers (the only fs use) ───────────────────────────────────

export const batchDir = (root: string, batchId: string) => path.join(root, STAGING_DIR, batchId);

/** content/packs/<lang>/ folders with a meta.json; _-prefixed folders (the fixture sample) are not packs. */
export function activePackLangs(root: string): string[] {
  const dir = path.join(root, 'content', 'packs');
  return fs.readdirSync(dir).filter(d => !d.startsWith('_') && fs.existsSync(path.join(dir, d, 'meta.json'))).sort();
}

export interface Repo {
  coreVersion: string;
  activeCoreRows: CoreRow[];
  ledger: LedgerRow[];
  registry: SourceEntry[];
  activePacks: Record<string, { metaText: string; csvText: string }>;
  errors: string[];
}

export function loadRepo(root: string): Repo {
  const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');
  const errors: string[] = [];
  let coreVersion = '';
  try { coreVersion = String(JSON.parse(read(CORE_PATHS.coreJson)).coreVersion ?? ''); } catch (e) { errors.push(`core.json: ${e instanceof Error ? e.message : String(e)}`); }
  const core = parseCoreRows(read(CORE_PATHS.coreCsv));
  errors.push(...core.issues.map(i => `senses.csv: ${i}`));
  const ledger = parseLedger(read(CORE_PATHS.ledgerCsv));
  errors.push(...ledger.issues);
  const registry = parseRegistry(read(CORE_PATHS.sourcesJson));
  errors.push(...registry.errors.map(e => `sources.json: ${e}`));
  const activePacks: Repo['activePacks'] = Object.create(null);
  for (const lang of activePackLangs(root)) {
    activePacks[lang] = { metaText: read(`content/packs/${lang}/meta.json`), csvText: read(`content/packs/${lang}/senses.csv`) };
  }
  return { coreVersion, activeCoreRows: core.rows, ledger: ledger.rows, registry: registry.entries, activePacks, errors };
}

export function readBatch(root: string, batchId: string): { batchJson: string; coreCsv: string; packCsv: Record<string, string>; stagedPackMeta: Record<string, string> } {
  const dir = batchDir(root, batchId);
  const packCsv: Record<string, string> = Object.create(null);
  const stagedPackMeta: Record<string, string> = Object.create(null);
  for (const f of fs.readdirSync(dir).sort()) {
    if (f.endsWith('.csv') && f !== 'core.csv') packCsv[f.slice(0, -4)] = fs.readFileSync(path.join(dir, f), 'utf8');
    else if (f.endsWith('.meta.json')) stagedPackMeta[f.slice(0, -'.meta.json'.length)] = fs.readFileSync(path.join(dir, f), 'utf8');
  }
  const opt = (f: string) => (fs.existsSync(path.join(dir, f)) ? fs.readFileSync(path.join(dir, f), 'utf8') : '');
  return { batchJson: opt('batch.json'), coreCsv: opt('core.csv'), packCsv, stagedPackMeta };
}

/** Rewrites batch.json only (state changes, rebase); the content files are never touched here. */
export function writeBatchMeta(root: string, meta: BatchMeta): void {
  fs.writeFileSync(path.join(batchDir(root, meta.batchId), 'batch.json'), JSON.stringify(meta, null, 2) + '\n');
}

/** Creates the batch folder; refuses (throws) if it exists, never overwrites a file. */
export function writeBatch(root: string, b: NewBatch): string[] {
  const dir = batchDir(root, b.meta.batchId);
  fs.mkdirSync(path.dirname(dir), { recursive: true });
  fs.mkdirSync(dir);
  const files: [string, string][] = [
    ['batch.json', JSON.stringify(b.meta, null, 2) + '\n'],
    ['core.csv', serializeStagedCore(b.coreRows)],
    ...Object.entries(b.packRows).map(([lang, rows]): [string, string] => [`${lang}.csv`, toCsv([[...ROW_COLUMNS], ...rows.map(r => ROW_COLUMNS.map(c => r[c]))])]),
  ];
  for (const [name, text] of files) fs.writeFileSync(path.join(dir, name), text, { flag: 'wx' });
  return files.map(([name]) => path.join(dir, name));
}
