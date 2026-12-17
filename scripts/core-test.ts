/**
 * Scalable vocabulary engine — Phase 3B.0 tests.
 * Run: npm run test:core
 *
 * Covers the canonical English core (content/core/), the id ledger, the source
 * registry (content/sources/sources.json), the generated files, the Turkish
 * authoring pack and the retired legacy CSV flow.  Pure except the CLI cases,
 * which run the real scripts; nothing here touches the network.
 */

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { spawnSync } from 'child_process';

import * as C from './lib/coreContent';
import * as L from './lib/idLedger';
import * as S from './lib/sourceRegistry';
import { checkPackFiles, loadPackDir, parseCsv, parseSenseRows, serializeSenseRows, type SenseRow } from './lib/packPipeline';
import { CORE } from '../src/content/core';
import * as Meta from '../src/content/coreMeta.generated';
import { TR_PACK } from '../src/content/packs/tr';
import { API_ID_OFFSET } from '../src/services/vocabularyService';

let passed = 0;
let failed = 0;
const failures: string[] = [];

function test(name: string, fn: () => void): void {
  try { fn(); passed++; }
  catch (e) { failed++; failures.push(`${name}\n    ${e instanceof Error ? e.message : String(e)}`); }
}
function eq<T>(actual: T, expected: T, label: string): void {
  const a = JSON.stringify(actual), b = JSON.stringify(expected);
  if (a !== b) throw new Error(`${label}: expected ${b}, got ${a}`);
}
function ok(cond: unknown, label: string): void {
  if (!cond) throw new Error(label);
}

const ROOT = path.join(__dirname, '..');
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const TSX = path.join(ROOT, 'node_modules', '.bin', 'tsx');
const run = (script: string, args: string[] = []) =>
  spawnSync(TSX, [path.join(ROOT, 'scripts', script), ...args], { cwd: ROOT, encoding: 'utf8' });

const committedFiles = (): C.GenerateInput => ({
  coreJson: read(C.CORE_PATHS.coreJson),
  coreCsv: read(C.CORE_PATHS.coreCsv),
  ledgerCsv: read(C.CORE_PATHS.ledgerCsv),
  sourcesJson: read(C.CORE_PATHS.sourcesJson),
  trMetaJson: read(C.CORE_PATHS.trMetaJson),
  trCsv: read(C.CORE_PATHS.trCsv),
  vocabularyTs: read(C.CORE_PATHS.vocabularyTs),
});
const coreRows = (): C.CoreRow[] => C.parseCoreRows(read(C.CORE_PATHS.coreCsv)).rows;
const ledgerRows = (): L.LedgerRow[] => L.parseLedger(read(C.CORE_PATHS.ledgerCsv)).rows;
const registry = (): S.SourceEntry[] => S.parseRegistry(read(C.CORE_PATHS.sourcesJson)).entries;
/** The 1002 ids of the legacy set (ledger batch "legacy"; 1000 active, 164/460 retired).  Snapshot assertions about the
 *  legacy content are scoped to these, so a promoted batch growing the core does not break them by construction. */
const legacyIds = (): Set<number> => new Set(ledgerRows().filter(r => r.batch === 'legacy').map(r => r.id));
const legacyCoreRows = (): C.CoreRow[] => { const ids = legacyIds(); return coreRows().filter(r => ids.has(Number(r.id))); };
const SOURCE_IDS = new Set(['ngsl-1.2', 'ngsl-gr-1.0', 'cefrj-1.6', 'oewn-2026']);

const row = (over: Partial<C.CoreRow> = {}): C.CoreRow => ({
  id: '1', lemma: 'pencil', pos: 'noun', gloss: '', example: 'I write with a pencil.', level: 'easy', cefr: 'A1',
  cefrBasis: 'ai-estimate', topic: 'daily', tags: '', sourceId: 'editorial', sourceRank: '', exampleOrigin: 'claude-documented',
  levelOrigin: 'claude-documented', ...over,
});
const coreErrors = (rows: C.CoreRow[]) => C.validateCore(rows, SOURCE_IDS);
const hasMsg = (list: string[], re: RegExp) => list.some(m => re.test(m));

// ═══ C. Canonical English core ═════════════════════════════════════════════════

test('C1 core CSV: exact header, round trip, committed file is in canonical form', () => {
  const text = read(C.CORE_PATHS.coreCsv);
  eq(text.split('\n')[0], 'id,lemma,pos,gloss,example,level,cefr,cefrBasis,topic,tags,sourceId,sourceRank,exampleOrigin,levelOrigin', 'header');
  const parsed = C.parseCoreRows(text);
  eq(parsed.issues, [], 'no parse issues');
  eq(parsed.rows.filter(r => legacyIds().has(Number(r.id))).length, 1000, 'legacy rows');
  eq(C.serializeCoreRows(parsed.rows), text, 'serialise(parse(file)) is the file');
  ok(C.parseCoreRows('id,word\n1,x\n').issues.length > 0, 'wrong header is an issue');
  ok(C.parseCoreRows(`${C.CORE_COLUMNS.join(',')}\n1,x\n`).issues.length > 0, 'wrong column count is an issue');
});

test('C2 validateCore: clean rows pass, every rule fires on a minimal bad row', () => {
  eq(coreErrors([row(), row({ id: '2', lemma: 'book', sourceId: 'ngsl-1.2', sourceRank: '410' })]), [], 'clean');
  eq(coreErrors(coreRows()), [], 'committed core is clean');
  const bad: [string, C.CoreRow[], RegExp][] = [
    ['duplicate id', [row(), row({ lemma: 'book' })], /duplicate id/],
    ['id 0', [row({ id: '0' })], /id/],
    ['id not an integer', [row({ id: '1.5' })], /id/],
    ['id above the built-in range', [row({ id: String(L.BUILTIN_ID_MAX + 1) })], /id/],
    ['duplicate lemma (case-insensitive)', [row(), row({ id: '2', lemma: 'Pencil' })], /duplicate lemma/],
    ['empty lemma', [row({ lemma: '' })], /lemma/],
    ['bad pos', [row({ pos: 'nounish' })], /pos/],
    ['short example', [row({ example: 'Short' })], /example/],
    ['bad level', [row({ level: 'expert' })], /level/],
    ['cefr outside the level band', [row({ cefr: 'C1' })], /cefr/],
    ['cefr without a basis', [row({ cefrBasis: '' })], /cefrBasis/],
    ['basis without a cefr', [row({ cefr: '', cefrBasis: 'ai-estimate' })], /cefrBasis/],
    ['unknown cefrBasis', [row({ cefrBasis: 'vibes' })], /cefrBasis/],
    ['bad topic', [row({ topic: 'space' })], /topic/],
    ['tag that is a CEFR level', [row({ tags: 'daily;A1' })], /tag/],
    ['tag that is a lowercase CEFR level', [row({ tags: 'b2' })], /tag/],
    ['tag that is a meaning language', [row({ tags: 'tr' })], /tag/],
    ['duplicate tag', [row({ tags: 'travel;travel' })], /tag/],
    ['empty tag', [row({ tags: 'travel;' })], /tag/],
    ['unknown sourceId', [row({ sourceId: 'wiktionary' })], /sourceId/],
    ['editorial with a rank', [row({ sourceRank: '12' })], /sourceRank/],
    ['list source without a rank', [row({ sourceId: 'ngsl-1.2' })], /sourceRank/],
    ['bad exampleOrigin', [row({ exampleOrigin: 'chatgpt' })], /exampleOrigin/],
    ['bad levelOrigin', [row({ levelOrigin: '' })], /levelOrigin/],
    ['outer spaces', [row({ example: ' I write with a pencil.' })], /space/],
    ['not NFC', [row({ example: 'I write with a café pencil.' })], /NFC/],
  ];
  for (const [label, rows, re] of bad) ok(hasMsg(coreErrors(rows), re), `${label}: ${JSON.stringify(coreErrors(rows))}`);
  eq(coreErrors([row({ tags: 'daily;travel;phrasal-verb;idiom' })]), [], 'several category tags are fine');
});

test('C3 core provenance of the legacy rows: example, level, CEFR basis and NGSL rank as documented', () => {
  const rows = legacyCoreRows();
  eq(Math.max(...rows.map(r => Number(r.id))) <= 1002, true, 'legacy ids are 1..1002');
  eq(rows.filter(r => r.exampleOrigin === 'unknown').map(r => r.id).sort(), ['1', '441', '7'], 'unknown example origin: ids 1, 7, 441 only');
  eq(rows.filter(r => r.exampleOrigin !== 'unknown').every(r => r.exampleOrigin === 'claude-documented'), true, 'other examples claude-documented');
  const march = rows.filter(r => r.levelOrigin === 'unknown-2026-03');
  eq(march.length, 299, 'March 2026 levels');
  ok(march.every(r => Number(r.id) <= 300), 'March levels are the initial-commit ids');
  ok(rows.every(r => r.levelOrigin === 'unknown-2026-03' || r.levelOrigin === 'claude-documented'), 'level origins');
  ok(rows.every(r => r.cefrBasis === 'ai-estimate'), 'every CEFR value is an AI estimate');
  ok(rows.every(r => r.gloss === '' && r.tags === ''), 'gloss and tags empty for legacy rows');
  const ngsl = parseCsv(read('content/sources/NGSL_1.2_stats.csv'));
  eq(ngsl[0].slice(0, 2), ['Lemma', 'SFI Rank'], 'NGSL columns');
  const rank = new Map(ngsl.slice(1).map(r => [r[0].toLowerCase(), r[1]]));
  for (const r of rows) {
    const want = rank.get(r.lemma.toLowerCase());
    if (want) eq([r.sourceId, r.sourceRank], ['ngsl-1.2', want], `${r.lemma} rank`);
    else eq([r.sourceId, r.sourceRank], ['editorial', ''], `${r.lemma} editorial`);
  }
  eq(rows.filter(r => r.sourceId === 'ngsl-1.2').length, 781, 'NGSL headwords in the legacy core');
});

test('C4 lossless generation: committed authoring files produce the committed vocabulary.ts and core meta', () => {
  const out = C.generate(committedFiles());
  eq(out.errors, [], 'no errors');
  ok(out.vocabularyTs === read(C.CORE_PATHS.vocabularyTs), 'vocabulary.ts is byte-identical to a fresh generation');
  ok(out.coreMetaTs === read(C.CORE_PATHS.coreMetaTs), 'coreMeta.generated.ts is byte-identical to a fresh generation');
  ok(out.coreMetaTs.startsWith('// GENERATED — do not edit'), 'generated header');
  eq(CORE.coreVersion, JSON.parse(read(C.CORE_PATHS.coreJson)).coreVersion, 'CORE.coreVersion comes from core.json');
  eq(CORE.senses.length, coreRows().length, 'senses');
});

test('C4b provenance counts: generated from the authoring CSVs, cover every row, and name the runtime sources', () => {
  const rows = coreRows();
  const tr = parseSenseRows(read(C.CORE_PATHS.trCsv)).rows;
  const counts = {
    CORE_NGSL_LEMMAS: rows.filter(r => r.sourceId === 'ngsl-1.2').length,
    CORE_EDITORIAL_LEMMAS: rows.filter(r => r.sourceId === C.EDITORIAL).length,
    CORE_EXAMPLES_CLAUDE_DOCUMENTED: rows.filter(r => r.exampleOrigin === 'claude-documented').length,
    CORE_EXAMPLES_UNKNOWN: rows.filter(r => r.exampleOrigin === 'unknown').length,
    TR_MEANINGS_CLAUDE: tr.filter(r => r.source === 'claude-code-2026').length,
    TR_MEANINGS_LEGACY: tr.filter(r => r.source === 'legacy-2026-03').length,
  };
  const generated = Object.fromEntries(Object.keys(counts).map(k => [k, (Meta as Record<string, unknown>)[k]]));
  eq(generated, counts, 'coreMeta.generated.ts constants = counts from the CSVs');
  eq(counts.CORE_NGSL_LEMMAS + counts.CORE_EDITORIAL_LEMMAS, rows.length, 'word selection covers every core row (else the runtime text is incomplete)');
  eq(counts.CORE_EXAMPLES_CLAUDE_DOCUMENTED + counts.CORE_EXAMPLES_UNKNOWN, rows.length, 'example origin covers every core row (else the runtime text is incomplete)');
  eq(counts.TR_MEANINGS_CLAUDE + counts.TR_MEANINGS_LEGACY, tr.length, 'Turkish sources cover every row (else the runtime text is incomplete)');
  const n = CORE.source.name;
  for (const k of ['CORE_NGSL_LEMMAS', 'CORE_EDITORIAL_LEMMAS', 'CORE_EXAMPLES_CLAUDE_DOCUMENTED', 'CORE_EXAMPLES_UNKNOWN'] as const) ok(n.includes(String(counts[k])), `core source names ${k}=${counts[k]}: ${n}`);
  for (const k of ['TR_MEANINGS_CLAUDE', 'TR_MEANINGS_LEGACY'] as const) ok(TR_PACK.source.name.includes(String(counts[k])), `tr source names ${k}=${counts[k]}: ${TR_PACK.source.name}`);
  ok(C.generate(committedFiles()).coreMetaTs === read(C.CORE_PATHS.coreMetaTs), 'in sync (C4)');
});

test('C5 generate refuses inconsistent inputs', () => {
  const f = committedFiles();
  const trRows = parseSenseRows(f.trCsv).rows;
  const withTr = (rows: SenseRow[]) => ({ ...f, trCsv: serializeSenseRows(rows) });
  ok(hasMsg(C.generate(withTr(trRows.slice(1))).errors, /no Turkish meaning|s1/), 'core sense without a Turkish row');
  ok(hasMsg(C.generate(withTr(trRows.map((r, i) => (i === 0 ? { ...r, meaning: '' } : r)))).errors, /meaning/), 'empty Turkish meaning');
  ok(hasMsg(C.generate(withTr([...trRows, { ...trRows[0], senseId: 's99999', wordId: '99999' }])).errors, /s99999/), 'Turkish row for an unknown sense');
  ok(hasMsg(C.generate(withTr(trRows.map((r, i) => (i === 0 ? { ...r, example: 'Changed example text.' } : r)))).errors, /differs|drift/), 'drifted English copy');
  ok(hasMsg(C.generate({ ...f, trMetaJson: f.trMetaJson.replace(/"coreVersion": "[^"]*"/, '"coreVersion": "not-the-core"') }).errors, /coreVersion/), 'pack for another core version');
  ok(hasMsg(C.generate({ ...f, coreJson: '{"format":1}' }).errors, /coreVersion/), 'core.json without coreVersion');
  ok(hasMsg(C.generate({ ...f, vocabularyTs: 'export const x = 1;\n' }).errors, /VOCABULARY DATA/), 'vocabulary.ts without markers');
  const ledgerWithoutActive = f.ledgerCsv.split('\n').filter(l => !l.startsWith('1002,')).join('\n');
  ok(C.generate({ ...f, ledgerCsv: ledgerWithoutActive }).errors.length > 0, 'core id missing from the ledger');
});

// ═══ L. ID ledger ══════════════════════════════════════════════════════════════

const lrow = (id: number, state: L.LedgerState = 'active', batch = 'legacy', note = ''): L.LedgerRow => ({ id, senseId: `s${id}`, state, batch, note });

test('L1 ledger: header, round trip, committed ledger shape', () => {
  const text = read(C.CORE_PATHS.ledgerCsv);
  eq(text.split('\n')[0], 'id,senseId,state,batch,note', 'header');
  const { rows, issues } = L.parseLedger(text);
  eq(issues, [], 'no issues');
  eq(L.serializeLedger(rows), text, 'canonical');
  eq(rows.filter(r => r.batch === 'legacy').length, 1002, 'legacy rows (staging batches append reserved rows after them)');
  eq(rows.filter(r => r.state === 'active' && r.batch === 'legacy').length, 1000, 'active legacy');
  eq(rows.filter(r => r.state === 'retired' && r.batch === 'legacy').map(r => r.id), [164, 460], 'retired legacy');
  ok(rows.filter(r => r.state === 'retired').every(r => r.note.trim() !== ''), 'every retired row carries a note');
  eq(L.validateLedger(rows), [], 'committed ledger is valid');
});

test('L2 validateLedger: unique ids, senseId, positive integer ids in the built-in range, known states', () => {
  eq(L.validateLedger([lrow(1), lrow(2, 'reserved', 'b1')]), [], 'clean');
  ok(L.validateLedger([lrow(1), lrow(1)]).length > 0, 'duplicate id');
  ok(L.validateLedger([{ ...lrow(1), senseId: 's2' }]).length > 0, 'senseId mismatch');
  ok(L.validateLedger([lrow(0)]).length > 0, 'id 0');
  ok(L.validateLedger([lrow(-3)]).length > 0, 'negative id');
  ok(L.validateLedger([lrow(1.5)]).length > 0, 'fractional id');
  ok(L.validateLedger([lrow(L.BUILTIN_ID_MAX + 1)]).length > 0, 'above BUILTIN_ID_MAX');
  ok(L.validateLedger([lrow(1, 'deleted' as L.LedgerState)]).length > 0, 'unknown state');
  ok(L.validateLedger([lrow(1, 'active', '')]).length > 0, 'empty batch');
  ok(L.parseLedger('id,senseId,state,batch,note\nx,sx,active,legacy,\n').issues.length > 0, 'non-numeric id is a parse issue');
  for (const id of ['01', '+1', ' 1', '1 ', '0', '1.0', '1e3']) {
    ok(L.parseLedger(`id,senseId,state,batch,note\n${id},s1,active,legacy,\n`).issues.length > 0, `non-canonical id ${JSON.stringify(id)} is a parse issue`);
  }
});

test('L3 transitions: reserved→active, reserved→retired, active→retired; retired never returns; rows never vanish', () => {
  const before = [lrow(1), lrow(2, 'reserved', 'b1'), lrow(3, 'retired', 'legacy', 'gone')];
  eq(L.checkTransitions(before, before), [], 'unchanged');
  eq(L.checkTransitions(before, [lrow(1, 'retired', 'legacy', 'dup'), lrow(2, 'active', 'b1'), lrow(3, 'retired', 'legacy', 'gone')]), [], 'active→retired, reserved→active');
  eq(L.checkTransitions(before, [lrow(1), lrow(2, 'retired', 'b1', 'dropped'), lrow(3, 'retired', 'legacy', 'gone')]), [], 'reserved→retired');
  ok(L.checkTransitions(before, [lrow(1, 'reserved'), before[1], before[2]]).length > 0, 'active→reserved');
  ok(L.checkTransitions(before, [before[0], before[1], lrow(3, 'active')]).length > 0, 'retired→active');
  ok(L.checkTransitions(before, [before[0], before[1], lrow(3, 'reserved')]).length > 0, 'retired→reserved');
  ok(L.checkTransitions(before, [before[0], before[1]]).length > 0, 'a row removed (its id could be reused)');
  ok(L.checkTransitions(before, [...before, lrow(4, 'active', 'b2')]).length > 0, 'a new id must enter as reserved');
  eq(L.checkTransitions(before, [...before, lrow(4, 'reserved', 'b2')]), [], 'a new reserved id');
  ok(L.checkTransitions(before, [before[0], { ...before[1], batch: 'other' }, before[2]]).length > 0, 'batch is immutable');
});

test('L4 allocate: contiguous ids after the highest ever used, never reusing a retired or existing id', () => {
  const rows = ledgerRows();
  const top = Math.max(...rows.map(r => r.id));
  const { ids, rows: next } = L.allocate(rows, 3, 'batch-001');
  eq(ids, [top + 1, top + 2, top + 3], 'next ids');
  ok(!ids.includes(164) && !ids.includes(460), 'retired ids are never reused');
  ok(ids.every(id => !rows.some(r => r.id === id)), 'no existing id reused');
  eq(next.slice(-3), ids.map(id => lrow(id, 'reserved', 'batch-001')), 'appended as reserved in the batch');
  eq(L.validateLedger(next), [], 'still valid');
  eq(L.checkTransitions(rows, next), [], 'a legal transition');
  const topRetired = [lrow(1), lrow(9, 'retired', 'legacy', 'gone')];
  eq(L.allocate(topRetired, 1, 'b').ids, [10], 'a retired top id is still used up');
  let threw = 0;
  for (const fn of [() => L.allocate(rows, 0, 'b'), () => L.allocate(rows, 1, ''), () => L.allocate([lrow(L.BUILTIN_ID_MAX - 1)], 2, 'b')]) {
    try { fn(); } catch { threw++; }
  }
  eq(threw, 3, 'n < 1, empty batch and overflow past BUILTIN_ID_MAX throw');
  eq(L.allocate([lrow(L.BUILTIN_ID_MAX - 1)], 1, 'b').ids, [L.BUILTIN_ID_MAX], 'the last built-in id is allocatable');
});

test('L5 core ↔ ledger: every core id active in the ledger and every active id in the core', () => {
  const ids = coreRows().map(r => Number(r.id));
  eq(L.crossCheckCore(ledgerRows(), ids), [], 'committed');
  const base = [lrow(1), lrow(2), lrow(3, 'reserved', 'b'), lrow(4, 'retired', 'legacy', 'x')];
  eq(L.crossCheckCore(base, [1, 2]), [], 'clean');
  ok(L.crossCheckCore(base, [1]).length > 0, 'active id missing from the core');
  ok(L.crossCheckCore(base, [1, 2, 3]).length > 0, 'reserved id in the core');
  ok(L.crossCheckCore(base, [1, 2, 4]).length > 0, 'retired id in the core');
  ok(L.crossCheckCore(base, [1, 2, 5]).length > 0, 'core id not in the ledger');
});

test('L6 id spaces: built-in, API and custom-word ids can never meet', () => {
  ok(L.BUILTIN_ID_MAX === 99_999, 'BUILTIN_ID_MAX');
  ok(L.BUILTIN_ID_MAX < API_ID_OFFSET, 'built-in range ends below API_ID_OFFSET');
  // Custom words get id = Date.now() (AddWordScreen, WordHuntScreen); any date since 2001 is above 1e12.
  const earliestCustom = Date.parse('2026-01-01T00:00:00Z');
  ok(earliestCustom > API_ID_OFFSET + 1_000_000 && Date.now() > earliestCustom, 'custom ids are far above the API range');
  ok(earliestCustom > L.BUILTIN_ID_MAX, 'custom ids are above the built-in range');
  ok(ledgerRows().every(r => r.id <= L.BUILTIN_ID_MAX), 'every ledger id is built-in');
  ok(coreRows().every(r => Number(r.id) < API_ID_OFFSET), 'every core id is below the API range');
});

test('L7 compareLedgers (ledger:check): base → head text, transitions and validity, CSV problems on either side', () => {
  const csv = (rows: L.LedgerRow[]) => L.serializeLedger(rows);
  const before = [lrow(1), lrow(2, 'reserved', 'b1', 'candidate:k'), lrow(3, 'retired', 'legacy', 'gone')];
  eq(L.compareLedgers(csv(before), csv(before)), [], 'unchanged');
  eq(L.compareLedgers(csv(before), csv([...before, lrow(4, 'reserved', 'b2')])), [], 'a new reserved id');
  ok(hasMsg(L.compareLedgers(csv(before), csv([before[0], before[2]])), /removed/), 'a vanished row');
  ok(hasMsg(L.compareLedgers(csv(before), csv([before[0], before[1], lrow(3, 'active')])), /retired → active/), 'retired → active');
  ok(hasMsg(L.compareLedgers(csv(before), csv([before[0], { ...before[1], batch: 'b9' }, before[2]])), /batch changed/), 'batch changed');
  ok(hasMsg(L.compareLedgers(csv(before), csv([...before, lrow(3, 'reserved', 'b2')])), /duplicate/), 'head ledger invalid (duplicate id)');
  ok(L.compareLedgers(csv(before), csv(before) + '5,s5,reserved,b2,"open\n').length > 0, 'head CSV problem');
  ok(L.compareLedgers('id,senseId,state,batch,note\n1,s1,active,legacy,"open\n', csv(before)).length > 0, 'base CSV problem');
  eq(L.compareLedgers(read(C.CORE_PATHS.ledgerCsv), read(C.CORE_PATHS.ledgerCsv)), [], 'committed ledger against itself');
});

// ═══ S. Source registry ════════════════════════════════════════════════════════

const NGSL_BYTES = fs.readFileSync(path.join(ROOT, 'content/sources/NGSL_1.2_stats.csv'));
const entry = (id: string) => registry().find(e => e.id === id)!;
const regErrors = (mutate: (e: Record<string, unknown>[]) => void) => {
  const raw = JSON.parse(read(C.CORE_PATHS.sourcesJson));
  mutate(raw.sources);
  return S.parseRegistry(JSON.stringify(raw)).errors;
};

// S1 is a deliberate snapshot of the registry decisions (ids, hashes, storage, use); update it with any registry change.
test('S1 registry: committed file is valid and records what was decided', () => {
  const { entries, errors } = S.parseRegistry(read(C.CORE_PATHS.sourcesJson));
  eq(errors, [], 'no errors');
  eq(entries.map(e => e.id), ['ngsl-1.2', 'ngsl-gr-1.0', 'cefrj-1.6', 'oewn-2026'], 'entries');
  eq(entries.filter(e => e.shippedInApp).map(e => e.id), ['ngsl-1.2'], 'only NGSL 1.2 ships');
  ok(entries.every(e => e.licenceStatus === 'unverified' && e.retrievedAt === '2026-12-17'), 'unverified, retrieved today');
  const cefrj = entry('cefrj-1.6');
  eq([cefrj.storage, cefrj.use, cefrj.commercialUse, cefrj.shippedInApp], ['cache', 'reference-only', 'conflicting', false], 'CEFR-J');
  ok(cefrj.file!.startsWith('content/sources/cache/'), 'CEFR-J lives in the cache');
  eq([entry('oewn-2026').use, entry('oewn-2026').storage], ['not-used', 'none'], 'OEWN');
  eq(entry('ngsl-1.2').sha256, '2098bab8955a120a9766c6282a51d7d578c6cb0a7d946600d2ffb73ba25a0b44', 'NGSL hash');
  eq(entry('ngsl-gr-1.0').sha256, '5c4f7bb84b5d74d7481d43483b811f1591bd667b86a6131f1566fdf07cade91e', 'NGSL-GR hash');
  ok(entries.some(e => e.openIssues.some(i => /ShareAlike/i.test(i))), 'ShareAlike scope is an open issue');
  ok(cefrj.openIssues.some(i => /commercial/i.test(i)), 'CEFR-J commercial terms are an open issue');
  ok(/^content\/sources\/cache\/$/m.test(read('.gitignore')), 'the cache directory is gitignored');
});

test('S2 registry schema: every rule fires on a minimal bad entry', () => {
  const cases: [string, (e: Record<string, unknown>[]) => void, RegExp][] = [
    ['missing name', e => { delete e[0].name; }, /name/],
    ['bad storage', e => { e[0].storage = 'cloud'; }, /storage/],
    ['sha256 not hex', e => { e[0].sha256 = 'abc'; }, /sha256/],
    ['bytes not a positive integer', e => { e[0].bytes = -1; }, /bytes/],
    ['repo path escapes the repo', e => { e[0].file = '../NGSL_1.2_stats.csv'; }, /file/],
    ['repo file outside content/sources', e => { e[0].file = 'src/x.csv'; }, /file/],
    ['cache file outside the cache dir', e => { e[2].file = 'content/sources/CEFRJ.zip'; }, /file/],
    ['none storage with a file', e => { e[3].file = 'content/sources/x'; }, /file/],
    ['duplicate id', e => { e[1].id = 'ngsl-1.2'; }, /duplicate/],
    ['bad use', e => { e[0].use = 'everything'; }, /use/],
    ['bad commercialUse', e => { e[0].commercialUse = 'sure'; }, /commercialUse/],
    ['shipped with conflicting commercial terms', e => { e[2].shippedInApp = true; e[2].use = 'selection'; e[2].changes = 'x'; }, /commercial/],
    ['shipped but reference-only', e => { e[1].shippedInApp = true; e[1].changes = 'x'; }, /use/],
    ['shipped without changes', e => { e[0].changes = ''; }, /changes/],
    ['shipped without attribution', e => { e[0].attribution = ''; }, /attribution/],
    ['shippedInApp not boolean', e => { e[0].shippedInApp = 'yes'; }, /shippedInApp/],
    ['openIssues not strings', e => { e[0].openIssues = [1]; }, /openIssues/],
    ['bad retrievedAt', e => { e[0].retrievedAt = '17/12/26'; }, /retrievedAt/],
    ['bad licenceStatus', e => { e[0].licenceStatus = 'fine'; }, /licenceStatus/],
  ];
  for (const [label, mutate, re] of cases) {
    const errs = regErrors(mutate);
    ok(hasMsg(errs, re), `${label}: ${JSON.stringify(errs)}`);
  }
  ok(S.parseRegistry('{nope').errors.length > 0, 'bad JSON');
  ok(S.parseRegistry('{"format":2,"sources":[]}').errors.length > 0, 'bad format');
});

test('S2b registry: https only for url / licenceUrl / fileUrl; repo and cache paths are normalised POSIX paths', () => {
  const cases: [string, (e: Record<string, unknown>[]) => void, RegExp][] = [
    ['http url', e => { e[0].url = 'http://www.newgeneralservicelist.com/'; }, /url/],
    ['http licenceUrl', e => { e[0].licenceUrl = 'http://creativecommons.org/licenses/by-sa/4.0/'; }, /licenceUrl/],
    ['http fileUrl', e => { e[0].fileUrl = 'http://www.newgeneralservicelist.com/s/NGSL_12_stats.csv'; }, /fileUrl/],
    ['file: fileUrl', e => { e[2].fileUrl = 'file:///etc/passwd'; }, /fileUrl/],
    ['javascript: url', e => { e[0].url = 'javascript:alert(1)'; }, /url/],
    ['not a URL', e => { e[0].licenceUrl = 'creativecommons.org'; }, /licenceUrl/],
    ['backslash in a repo path', e => { e[0].file = 'content/sources/..\\..\\x.csv'; }, /file/],
    ['backslash in a cache path', e => { e[2].file = 'content\\sources\\cache\\x.zip'; }, /file/],
    ['dot segment', e => { e[0].file = 'content/sources/./NGSL_1.2_stats.csv'; }, /file/],
    ['double slash', e => { e[0].file = 'content/sources//NGSL_1.2_stats.csv'; }, /file/],
    ['escape after normalise', e => { e[2].file = 'content/sources/cache/../../../x.zip'; }, /file/],
    ['the directory itself', e => { e[2].file = 'content/sources/cache'; }, /file/],
  ];
  for (const [label, mutate, re] of cases) {
    const errs = regErrors(mutate);
    ok(hasMsg(errs, re), `${label}: ${JSON.stringify(errs)}`);
  }
  eq(regErrors(e => { e[3].fileUrl = null; }), [], 'a null fileUrl is fine');
});

test('S2c fetch guards: https-only redirects, Content-Length and a body capped at the registered size', () => {
  const cefrj = entry('cefrj-1.6');
  const from = 'https://cefr-j.org/data/a.zip';
  eq(S.redirectTarget(from, 'https://cdn.example.org/a.zip'), 'https://cdn.example.org/a.zip', 'https → https');
  eq(S.redirectTarget(from, '/b.zip'), 'https://cefr-j.org/b.zip', 'relative stays https');
  eq(S.redirectTarget(from, '//cdn.example.org/x'), 'https://cdn.example.org/x', 'protocol-relative inherits https');
  for (const bad of ['http://cefr-j.org/a.zip', 'file:///etc/passwd', 'ftp://x/y', 'data:text/plain,x', '']) {
    let threw = false;
    try { S.redirectTarget(from, bad); } catch { threw = true; }
    ok(threw, `redirect to ${JSON.stringify(bad)} refused`);
  }
  eq(S.contentLengthProblem(cefrj, null), null, 'no header is allowed (the body is still capped)');
  eq(S.contentLengthProblem(cefrj, String(cefrj.bytes)), null, 'exact size');
  ok(S.contentLengthProblem(cefrj, String(cefrj.bytes! + 1)) !== null, 'one byte too many');
  ok(S.contentLengthProblem(cefrj, 'abc') !== null, 'not a number');
  const cap = new S.BodyCap(5);
  cap.push(new Uint8Array([1, 2, 3]));
  cap.push(new Uint8Array([4, 5]));
  eq([...cap.buffer()], [1, 2, 3, 4, 5], 'exactly the cap is accepted');
  let threw = false;
  try { cap.push(new Uint8Array([6])); } catch { threw = true; }
  ok(threw, 'one byte past the cap throws');
  let big = false;
  try { new S.BodyCap(3).push(new Uint8Array(4)); } catch { big = true; }
  ok(big, 'a single oversized chunk throws');
});

test('S3 verify: hash and size must match; a changed file is never accepted', () => {
  const ngsl = entry('ngsl-1.2');
  eq(S.verifyEntry(ngsl, NGSL_BYTES).level, 'ok', 'committed NGSL matches');
  const changed = Buffer.from(NGSL_BYTES); changed[100] ^= 1;
  const v = S.verifyEntry(ngsl, changed);
  eq(v.level, 'error', 'one flipped bit is an error');
  ok(/sha256/.test(v.message), 'reports the hash');
  eq(S.verifyEntry(ngsl, Buffer.concat([NGSL_BYTES, Buffer.from('\n')])).level, 'error', 'an extra byte is an error');
  eq(S.verifyEntry(ngsl, null).level, 'error', 'a missing repo file is an error');
  const cefrj = entry('cefrj-1.6');
  const absent = S.verifyEntry(cefrj, null);
  eq(absent.level, 'info', 'an absent cache file is only reported');
  ok(/not fetched/.test(absent.message), 'says not fetched');
  eq(S.verifyEntry(cefrj, null, { requireCache: true }).level, 'error', '--require-cache makes it an error');
  eq(S.verifyEntry(cefrj, Buffer.from('not the zip')).level, 'error', 'a present cache file that does not match');
  eq(S.verifyEntry(entry('oewn-2026'), null).level, 'info', 'storage none is skipped');
  eq(S.verifyEntry(entry('ngsl-gr-1.0'), fs.readFileSync(path.join(ROOT, entry('ngsl-gr-1.0').file!))).level, 'ok', 'the NGSL-GR copy matches');
});

test('S4 fetch plan: cache only, verify before rename, never overwrite a different file', () => {
  const cefrj = entry('cefrj-1.6');
  const fake = Buffer.from('payload');
  const fakeEntry = { ...cefrj, sha256: S.sha256Hex(fake), bytes: fake.length };
  eq(S.planFetch(fakeEntry, null).action, 'download', 'absent → download');
  eq(S.planFetch(fakeEntry, fake).action, 'present', 'same file → nothing to do');
  eq(S.planFetch(fakeEntry, Buffer.from('other')).action, 'refuse', 'different file → refuse to overwrite');
  eq(S.planFetch(entry('ngsl-1.2'), null).action, 'refuse', 'repo storage is never fetched');
  eq(S.planFetch(entry('oewn-2026'), null).action, 'refuse', 'storage none is never fetched');
  eq(S.checkBytes(fakeEntry, fake), null, 'matching download accepted');
  ok(S.checkBytes(fakeEntry, Buffer.from('payloaD')) !== null, 'same size, different hash refused');
  ok(S.checkBytes(fakeEntry, Buffer.from('payload!')) !== null, 'different size refused');
});

const NGSL_CHANGES = 'WordSwipe uses this list only to select words. Definitions, example sentences and translations in WordSwipe do not come from the NGSL.';

test('S5 attributions: committed file equals a fresh generation from shipped entries only', () => {
  const text = S.renderAttributions(registry());
  ok(text === read(C.CORE_PATHS.attributionsTs), 'src/data/attributions.generated.ts is in sync with sources.json');
  ok(text.startsWith('// GENERATED — do not edit'), 'generated header');
  ok(text.includes('ngsl-1.2') && !text.includes('cefrj') && !text.includes('ngsl-gr') && !text.includes('oewn'), 'shipped entries only');
  ok(text.includes(entry('ngsl-1.2').attribution) && text.includes(entry('ngsl-1.2').changes!), 'attribution and changes');
  eq(entry('ngsl-1.2').changes, NGSL_CHANGES, 'NGSL changes text matches the documented provenance');
  ok(!/WordSwipe's own/.test(text), 'no claim that examples and translations are all WordSwipe\'s own');
  const { ATTRIBUTIONS } = require('../src/data/attributions.generated');
  eq(ATTRIBUTIONS.map((a: { id: string }) => a.id), ['ngsl-1.2'], 'module exports the shipped entries');
  eq(Object.keys(ATTRIBUTIONS[0]).sort(), ['attribution', 'authors', 'changes', 'id', 'licence', 'licenceUrl', 'name', 'url'], 'fields');
});

test('S8 the committed source CSVs are byte-exact in git (-text: no EOL conversion can change their sha256)', () => {
  for (const e of registry().filter(x => x.storage === 'repo' && x.file!.endsWith('.csv'))) {
    const r = spawnSync('git', ['check-attr', 'text', '--', e.file!], { cwd: ROOT, encoding: 'utf8' });
    eq(r.status, 0, `git check-attr ${e.file}`);
    ok(/: text: unset$/m.test(r.stdout), `${e.file}: ${r.stdout.trim()}`);
  }
});

test('S6 sources CLI: verify exits 0 on the committed registry and 1 on a changed hash', () => {
  const good = run('sources.ts', ['verify']);
  eq(good.status, 0, `verify ok: ${good.stdout}${good.stderr}`);
  const cached = fs.existsSync(path.join(ROOT, entry('cefrj-1.6').file!));
  ok(cached ? /cefrj-1\.6: \S+ ok/.test(good.stdout) : /cefrj-1\.6: not fetched/.test(good.stdout), 'cache file verified when present, reported as not fetched when absent');
  eq(run('sources.ts', ['verify', '--require-cache']).status, cached ? 0 : 1, '--require-cache');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sources-bad-'));
  try {
    const raw = JSON.parse(read(C.CORE_PATHS.sourcesJson));
    raw.sources[0].sha256 = '0'.repeat(64);
    const p = path.join(tmp, 'sources.json');
    fs.writeFileSync(p, JSON.stringify(raw));
    const bad = run('sources.ts', ['verify', '--registry', p]);
    eq(bad.status, 1, 'changed hash exits 1');
    fs.writeFileSync(p, '{"format":1,"sources":[{"id":"x"}]}');
    eq(run('sources.ts', ['verify', '--registry', p]).status, 1, 'schema error exits 1');
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
  eq(run('sources.ts', ['fetch', 'ngsl-1.2']).status, 1, 'fetch refuses a repo source');
  eq(run('sources.ts', ['fetch', 'nope']).status, 1, 'fetch refuses an unknown id');
});

// ═══ T. Turkish authoring pack ═════════════════════════════════════════════════

test('T1 the Turkish authoring pack validates and records its provenance honestly', () => {
  const dir = path.join(ROOT, 'content', 'packs', 'tr');
  const files = loadPackDir(dir);
  const result = checkPackFiles(files.metaText, files.csvText, undefined, dir);
  eq(result.errors, [], 'no errors');
  const meta = JSON.parse(files.metaText);
  eq([meta.status, meta.lang, meta.coreVersion, meta.packVersion], ['prototype', 'tr', JSON.parse(read(C.CORE_PATHS.coreJson)).coreVersion, 'tr-legacy.1'], 'meta (coreVersion follows core.json)');
  eq(meta.sources['claude-code-2026'].method, 'ai-assisted', 'Claude source');
  eq(meta.sources['claude-code-2026'].tool, 'Claude Sonnet 4.6 via Claude Code', 'tool');
  eq(meta.sources['legacy-2026-03'].method, 'unknown', 'legacy source');
  ok(/91920b9/.test(meta.sources['legacy-2026-03'].name), 'legacy source names the initial commit');
  ok(Object.values(meta.sources).every((s: any) => s.licenceStatus === 'unverified'), 'licences unverified');
  const ids = legacyIds();
  const rows = parseSenseRows(files.csvText).rows.filter(r => ids.has(Number(r.wordId)));
  eq(rows.length, 1000, 'legacy rows');
  ok(rows.every(r => r.status === 'draft' && r.reviewer === ''), 'all legacy rows draft, no reviewer invented');
  const legacy = rows.filter(r => r.source === 'legacy-2026-03');
  eq(legacy.length, 183, 'legacy meanings');
  ok(legacy.every(r => /claude-code-2026/.test(r.notes)), 'legacy rows note the example translation source');
  ok(rows.filter(r => r.source !== 'legacy-2026-03').every(r => r.source === 'claude-code-2026' && r.notes === ''), 'other legacy rows');
  ok(legacy.every(r => Number(r.wordId) <= 300), 'legacy meanings are initial-commit words');
});

test('T2 runtime Turkish pack equals the authoring rows', () => {
  const rows = parseSenseRows(read(C.CORE_PATHS.trCsv)).rows;
  const runtime = new Map(TR_PACK.translations.map(t => [t.senseId, [t.meaning, t.exampleTranslation ?? '']]));
  eq(runtime.size, rows.length, 'same number of senses');
  const differ = rows.filter(r => JSON.stringify(runtime.get(r.senseId)) !== JSON.stringify([r.meaning, r.exampleTranslation])).map(r => r.senseId);
  eq(differ, [], 'senses whose runtime meaning or example translation differs from the authoring row');
  eq(TR_PACK.coreVersion, CORE.coreVersion, 'core version');
});

// ═══ G. Legacy flow retired ════════════════════════════════════════════════════

test('G1 one editable source: the legacy CSV is gone and no script reads it', () => {
  ok(!fs.existsSync(path.join(ROOT, 'content', 'vocabulary.csv')), 'content/vocabulary.csv removed');
  const offenders = fs.readdirSync(path.join(ROOT, 'scripts')).filter(f => f.endsWith('.ts') && f !== 'core-test.ts')
    .filter(f => /'vocabulary\.csv'|content\/vocabulary\.csv['"`]/.test(read(`scripts/${f}`).replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')));
  eq(offenders, [], 'scripts referring to content/vocabulary.csv in code');
});

test('G2 CLIs: generate dry-run passes, merge and export refuse with a pointer to the new flow', () => {
  const gen = run('generate-vocabulary.ts');
  eq(gen.status, 0, `generate dry-run: ${gen.stderr}`);
  ok(/in sync/.test(gen.stdout), 'dry-run reports that the generated files are in sync');
  const merge = run('merge-vocab-candidates.ts', ['content/candidates/vocab_batch_010.csv']);
  eq(merge.status, 1, 'merge refuses');
  ok(/staging/i.test(merge.stdout + merge.stderr), 'merge points to the staging workflow');
  const exp = run('export-vocabulary.ts');
  eq(exp.status, 1, 'export refuses');
  ok(/content\/core\/senses\.csv/.test(exp.stdout + exp.stderr), 'export names the new source');
  ok(!fs.existsSync(path.join(ROOT, 'content', 'vocabulary.csv')), 'export recreated nothing');
});

// ═══ Summary ═══════════════════════════════════════════════════════════════════

console.log(`\nCore vocabulary tests: ${passed} passed, ${failed} failed`);
if (failed > 0) {
  console.log('\nFailures:');
  for (const f of failures) console.log(`  ✗ ${f}`);
  process.exit(1);
}
