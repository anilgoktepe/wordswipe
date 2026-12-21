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
import { checkPackHistory, type PackFiles } from './lib/packHistory';
import { checkPackFiles, filledReviewRows, loadPackDir, parseCsv, parseSenseRows, serializeSenseRows, type SenseRow } from './lib/packPipeline';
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

test('C2b validateCore accepts every part of speech the app knows, preposition included', () => {
  for (const pos of ['noun', 'verb', 'adjective', 'adverb', 'preposition', 'phrase', 'other', '']) eq(coreErrors([row({ pos })]), [], `pos ${JSON.stringify(pos)}`);
  const typed: import('../src/data/vocabulary').PartOfSpeech = 'preposition';
  eq(typed, 'preposition', 'PartOfSpeech includes preposition');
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
  // Core 1 had three examples of undocumented origin (ids 1, 7, 441).  Core 2
  // (Phase 3B.1) replaced them with documented AI examples; the swap is in
  // content/core/changes/2.csv, which C6 checks against this file.
  eq(rows.filter(r => r.exampleOrigin === 'unknown').map(r => r.id), [], 'no example of undocumented origin left');
  eq(rows.every(r => r.exampleOrigin === 'claude-documented'), true, 'every example claude-documented');
  const swapped = fs.readFileSync(path.join(ROOT, C.CHANGE_LOG_DIR, '2.csv'), 'utf8').split('\n').filter(l => /^2,s(1|7|441),core,exampleOrigin,unknown,claude-documented,/.test(l));
  eq(swapped.length, 3, 'the three replaced examples are logged as unknown → claude-documented');
  const march = rows.filter(r => r.levelOrigin === 'unknown-2026-03');
  eq(march.length, 299, 'March 2026 levels');
  ok(march.every(r => Number(r.id) <= 300), 'March levels are the initial-commit ids');
  ok(rows.every(r => r.levelOrigin === 'unknown-2026-03' || r.levelOrigin === 'claude-documented'), 'level origins');
  ok(rows.every(r => r.cefrBasis === 'ai-estimate'), 'every CEFR value is an AI estimate');
  ok(rows.every(r => r.tags === ''), 'tags empty for legacy rows');
  // Core 2 (Phase 3B.1): every sense has an English gloss (docs/content-standards.md §2).
  const badGloss = rows.filter(r => { const n = r.gloss.split(' ').length; return r.gloss !== r.gloss.trim() || n < 4 || n > 14 || /[.]$/.test(r.gloss); }).map(r => r.id);
  eq(badGloss, [], 'every legacy row has a 4–14 word gloss without a final period');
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
    TR_MEANINGS_CLAUDE_3B1: tr.filter(r => r.source === 'claude-3b1-2026-12').length,
    TR_MEANINGS_LEGACY: tr.filter(r => r.source === 'legacy-2026-03').length,
    TR_MEANINGS_BLIND_MATCHED: tr.filter(r => r.source === 'legacy-blind-matched').length,
    TR_MEANINGS_REVIEW_3B2: tr.filter(r => r.source === 'review-3b2-2026-12').length,
  };
  const generated = Object.fromEntries(Object.keys(counts).map(k => [k, (Meta as Record<string, unknown>)[k]]));
  eq(generated, counts, 'coreMeta.generated.ts constants = counts from the CSVs');
  eq(counts.CORE_NGSL_LEMMAS + counts.CORE_EDITORIAL_LEMMAS, rows.length, 'word selection covers every core row (else the runtime text is incomplete)');
  eq(counts.CORE_EXAMPLES_CLAUDE_DOCUMENTED + counts.CORE_EXAMPLES_UNKNOWN, rows.length, 'example origin covers every core row (else the runtime text is incomplete)');
  eq(counts.TR_MEANINGS_CLAUDE + counts.TR_MEANINGS_CLAUDE_3B1 + counts.TR_MEANINGS_LEGACY + counts.TR_MEANINGS_BLIND_MATCHED + counts.TR_MEANINGS_REVIEW_3B2, tr.length, 'Turkish sources cover every row (else the runtime text is incomplete)');
  const n = CORE.source.name;
  for (const k of ['CORE_NGSL_LEMMAS', 'CORE_EDITORIAL_LEMMAS', 'CORE_EXAMPLES_CLAUDE_DOCUMENTED', 'CORE_EXAMPLES_UNKNOWN'] as const) ok(n.includes(String(counts[k])), `core source names ${k}=${counts[k]}: ${n}`);
  for (const k of ['TR_MEANINGS_CLAUDE', 'TR_MEANINGS_CLAUDE_3B1', 'TR_MEANINGS_LEGACY', 'TR_MEANINGS_BLIND_MATCHED', 'TR_MEANINGS_REVIEW_3B2'] as const) ok(TR_PACK.source.name.includes(String(counts[k])), `tr source names ${k}=${counts[k]}: ${TR_PACK.source.name}`);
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

// ─── Change log of existing senses (Phase 3B.1) ──────────────────────────────

/** content/core/changes/<coreVersion>.csv files; [] when the folder does not exist yet. */
function loadChangeLogs(root: string): C.ChangeLog[] {
  const dir = path.join(root, C.CHANGE_LOG_DIR);
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter(f => f.endsWith('.csv')).sort().map(f => ({ coreVersion: f.slice(0, -4), text: fs.readFileSync(path.join(dir, f), 'utf8') }));
}

test('C6 change log: the latest logged value of every changed field is the current value (real repo + temp fixture)', () => {
  eq(C.checkChangeLogs(loadChangeLogs(ROOT), coreRows(), parseSenseRows(read(C.CORE_PATHS.trCsv)).rows), [], 'committed change logs');
  const core = [row(), row({ id: '2', lemma: 'book', example: 'I read a good book.' })];
  const tr: SenseRow[] = core.map(c => ({ senseId: `s${c.id}`, wordId: c.id, word: c.lemma, partOfSpeech: c.pos, example: c.example, meaning: c.lemma === 'book' ? 'kitap' : 'kalem', exampleTranslation: '', source: 'claude-code-2026', status: 'draft', reviewer: '', notes: '' }));
  const header = C.CHANGE_LOG_COLUMNS.join(',');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wordswipe-changes-'));
  const logsWith = (files: Record<string, string>) => {
    fs.rmSync(path.join(dir, C.CHANGE_LOG_DIR), { recursive: true, force: true });
    fs.mkdirSync(path.join(dir, C.CHANGE_LOG_DIR), { recursive: true });
    for (const [name, body] of Object.entries(files)) fs.writeFileSync(path.join(dir, C.CHANGE_LOG_DIR, name), `${header}\n${body}`);
    return C.checkChangeLogs(loadChangeLogs(dir), core, tr);
  };
  try {
    eq(C.CHANGE_LOG_COLUMNS, ['coreVersion', 'senseId', 'file', 'field', 'old', 'new', 'reason', 'method'], 'columns');
    eq(logsWith({ '2.csv': '2,s2,core,example,I read a book.,I read a good book.,clearer,manual\n2,s1,tr,meaning,kurşun kalem,kalem,one meaning,manual\n' }), [], 'logged values match the current files');
    ok(hasMsg(logsWith({ '2.csv': '2,s2,core,example,I read a book.,I read a great book.,clearer,manual\n' }), /s2.*example/), 'logged new value is not the current value');
    ok(hasMsg(logsWith({ '2.csv': '2,s1,tr,meaning,kalemcik,kalemcik,x,manual\n' }), /old.*new|same/), 'old equals new');
    ok(hasMsg(logsWith({ '2.csv': '2,s1,core,colour,a,b,x,manual\n' }), /colour/), 'unknown core field');
    ok(hasMsg(logsWith({ '2.csv': '2,s1,tr,gloss,a,kalem,x,manual\n' }), /gloss/), 'a core column is not a tr field');
    ok(hasMsg(logsWith({ '2.csv': '2,s1,es,meaning,a,b,x,manual\n' }), /file/), 'file must be core or tr');
    ok(hasMsg(logsWith({ '2.csv': '2,s99,core,example,a,b,x,manual\n' }), /s99/), 'unknown senseId');
    ok(hasMsg(logsWith({ '2.csv': '3,s2,core,example,I read a book.,I read a good book.,x,manual\n' }), /coreVersion/), 'row coreVersion must match the file name');
    ok(hasMsg(logsWith({ '2.csv': 'garbage\n' }), /columns|header/), 'malformed rows are reported');
    eq(logsWith({
      '2.csv': '2,s2,core,example,I read a book.,I read an old book.,x,manual\n',
      '10.csv': '10,s2,core,example,I read an old book.,I read a good book.,x,manual\n',
    }), [], 'the latest version wins (10 after 2, numeric order)');
    ok(hasMsg(logsWith({
      '2.csv': '2,s2,core,example,I read a book.,I read a good book.,x,manual\n',
      '10.csv': '10,s2,core,example,I read a good book.,I read an old book.,x,manual\n',
    }), /s2/), 'an older entry that happens to match does not hide a newer mismatch');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('C7 content history: an existing sense changes only through the change log (identity fixed, chain from old value to current, version bumped)', () => {
  const trFor = (core: C.CoreRow[]): SenseRow[] => core.map(c => ({ senseId: `s${c.id}`, wordId: c.id, word: c.lemma, partOfSpeech: c.pos, example: c.example, meaning: c.lemma === 'book' ? 'kitap' : 'kalem', exampleTranslation: '', source: 'claude-code-2026', status: 'draft', reviewer: '', notes: '' }));
  const oldCore = [row(), row({ id: '2', lemma: 'book', example: 'I read a book.' })];
  const oldTr = trFor(oldCore);
  const logs = (files: Record<string, string>): C.ChangeLog[] =>
    Object.entries(files).map(([v, body]) => ({ coreVersion: v, text: `${C.CHANGE_LOG_COLUMNS.join(',')}\n${body}` }));
  const check = (over: { newCore?: C.CoreRow[]; newTr?: SenseRow[]; newVersion?: string; oldVersion?: string; logs?: C.ChangeLog[] } = {}) => {
    const newCore = over.newCore ?? oldCore;
    return C.checkContentHistory(
      { oldCore, oldTr, oldVersion: over.oldVersion ?? '1' },
      { newCore, newTr: over.newTr ?? trFor(newCore), newVersion: over.newVersion ?? '2' },
      over.logs ?? [],
    );
  };
  const NEW_EX = 'Can I borrow your pencil?';
  const edited = [row({ example: NEW_EX }), oldCore[1]];
  /** The core example edit and its read-only copy in the tr row. */
  const ex = (o: string, n: string, v = '2') => `${v},s1,core,example,${o},${n},x,manual\n${v},s1,tr,example,${o},${n},copy,manual\n`;
  const exampleLog = ex('I write with a pencil.', NEW_EX);

  eq(check(), [], 'nothing changed');
  ok(hasMsg(check({ newCore: edited }), /s1.*example/), 'an unlogged core change');
  ok(hasMsg(check({ newCore: edited, newTr: oldTr }), /s1.*example/), 'an unlogged core change even when the tr row is untouched');
  ok(hasMsg(check({ newTr: oldTr.map(r => r.senseId === 's1' ? { ...r, meaning: 'kurşun kalem' } : r) }), /s1.*meaning/), 'an unlogged tr change');
  eq(check({ newCore: edited, logs: logs({ '2': exampleLog }) }), [], 'logged and correct (core and tr copy)');

  const swapped = [row({ lemma: 'table' }), oldCore[1]];
  ok(hasMsg(check({ newCore: swapped, logs: logs({ '2': '2,s1,core,lemma,pencil,table,x,manual\n' }) }), /s1.*lemma/), 'a lemma swap is refused even when logged');
  ok(hasMsg(check({ newTr: oldTr.map(r => r.senseId === 's2' ? { ...r, word: 'table' } : r) }), /s2.*word/), 'a tr word swap');
  ok(hasMsg(check({ newTr: oldTr.map(r => r.senseId === 's2' ? { ...r, wordId: '9' } : r) }), /s2.*wordId/), 'a tr wordId swap');
  ok(hasMsg(check({ newCore: [oldCore[1], oldCore[0]] }), /order/), 'shared ids keep their relative order');

  ok(hasMsg(check({ newCore: edited, logs: logs({ '2': ex('something else', NEW_EX) }) }), /s1.*example.*old/), 'the first logged old value is not the old file value');
  ok(hasMsg(check({ newCore: edited, logs: logs({ '2': ex('I write with a pencil.', 'A') + ex('B', NEW_EX) }) }), /s1.*example.*(chain|link)/), 'a gap in the chain');
  eq(check({ newCore: edited, newVersion: '3', logs: logs({ '2': ex('I write with a pencil.', 'A'), '3': ex('A', NEW_EX, '3') }) }), [], 'a chain across two versions');
  ok(hasMsg(check({ newCore: edited, logs: logs({ '2': ex('I write with a pencil.', 'A') }) }), /s1.*example/), 'a chain that stops short of the current value');
  ok(hasMsg(check({ logs: logs({ '2': ex('I write with a pencil.', 'A') }) }), /s1.*example/), 'a logged change the file does not carry');
  eq(check({ newCore: edited, logs: logs({ '1': ex('x', 'y', '1'), '2': ex('I write with a pencil.', NEW_EX) }) }), [], 'logs of versions up to the old version are not part of the chain');

  ok(hasMsg(check({ newCore: edited, newVersion: '1', logs: logs({ '1': ex('I write with a pencil.', NEW_EX, '1') }) }), /version/), 'a change without a version bump');
  eq(check({ newVersion: '1' }), [], 'no change, no bump needed');

  const appended = [...oldCore, row({ id: '3', lemma: 'table', example: 'A table.' })];
  eq(check({ newCore: appended }), [], 'an appended (promoted) sense needs no log');
  eq(check({ newCore: [oldCore[0]] }), [], 'a removed (rolled back) sense is not this check\'s business');
});

test('C8 review sheets: a sheet with a human decision, reviewer or note is never overwritten (filledReviewRows)', () => {
  const head = 'senseId,lemma,decision,reviewer,notes\n';
  eq(filledReviewRows(head), 0, 'header only');
  eq(filledReviewRows(`${head}s1,pencil,,,\ns2,book,,,\n`), 0, 'an untouched sheet may be regenerated');
  eq(filledReviewRows(`${head}s1,pencil,approve,,\ns2,book,,,\n`), 1, 'a decision');
  eq(filledReviewRows(`${head}s1,pencil,,Ana,\n`), 1, 'only a reviewer name');
  eq(filledReviewRows(`${head}s1,pencil,,,"fix: ""kalem"""\ns2,book,,,x\n`), 2, 'quoted notes; two rows');
  eq(filledReviewRows(`${head}s1,pencil,  ,,\n`), 0, 'whitespace is not a decision');
  eq(filledReviewRows('senseId,lemma\ns1,pencil\n'), 0, 'a file without the human columns');
  eq(filledReviewRows(''), 0, 'an empty file');
  eq(filledReviewRows('section,senseId,lemma,field,old,new,reason,decision,reviewer,notes\ngloss,s1,pencil,core.gloss,,"a tool, thin",r,,,\n'), 0, 'the changes-sheet header, a quoted comma, no decision');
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

// ─── ledger:check against the pinned baseline (Phase 3B.1) ───────────────────

const BASE_COMMIT = 'a'.repeat(40);
const NEW_COMMIT = 'b'.repeat(40);
const baselineJson = (commit: string, ledgerCsv: string) => JSON.stringify({ commit, ledgerSha256: L.sha256Text(ledgerCsv) });

test('L8 checkLedgerHistory: pinned baseline always compared; base ref when it has a ledger; the baseline only moves forward', () => {
  const csv = (rows: L.LedgerRow[]) => L.serializeLedger(rows);
  const A = csv([lrow(1), lrow(2, 'reserved', 'b1', 'candidate:k')]);
  const B = csv([lrow(1), lrow(2, 'active', 'b1', 'candidate:k'), lrow(3, 'reserved', 'b2', 'candidate:m')]);
  const back = csv([lrow(1), lrow(2, 'reserved', 'b1', 'candidate:k')]);
  const check = (over: Partial<L.LedgerCheckInput>) => L.checkLedgerHistory({ headLedgerCsv: B, headBaselineJson: baselineJson(BASE_COMMIT, A), baselineLedgerCsv: A, base: null, ...over });

  const clean = check({});
  eq(clean.errors, [], 'head moves forward from the baseline');
  ok(clean.notes.some(n => /pinned baseline/.test(n) && n.includes(BASE_COMMIT.slice(0, 7))), `names the pinned baseline: ${JSON.stringify(clean.notes)}`);
  ok(hasMsg(check({ headBaselineJson: null }).errors, /ledger-baseline\.json/), 'no baseline file');
  ok(hasMsg(check({ headBaselineJson: '{"commit": "abc"}' }).errors, /commit|ledgerSha256/), 'malformed baseline');
  ok(hasMsg(check({ headBaselineJson: 'not json' }).errors, /ledger-baseline\.json/), 'baseline is not JSON');
  ok(hasMsg(check({ headBaselineJson: JSON.stringify({ commit: BASE_COMMIT, ledgerSha256: L.sha256Text(A), extra: 1 }) }).errors, /extra/), 'unknown baseline key');
  ok(hasMsg(check({ baselineLedgerCsv: null }).errors, /not reachable|fetch/), 'unreachable baseline commit');
  ok(hasMsg(check({ baselineLedgerCsv: A + '4,s4,reserved,b3,\n' }).errors, /sha256/), 'baseline ledger hash mismatch');
  ok(hasMsg(check({ headLedgerCsv: csv([lrow(1)]) }).errors, /removed/), 'head drops a baseline id');
  ok(hasMsg(check({ headLedgerCsv: back, headBaselineJson: baselineJson(BASE_COMMIT, B), baselineLedgerCsv: B }).errors, /active → reserved/), 'head moves a baseline row backwards');

  const noLedgerBase = check({ base: { ref: 'origin/main', ledgerCsv: null, baselineJson: null, baselineLedgerCsv: null } });
  eq(noLedgerBase.errors, [], 'a base without a ledger is not an error');
  ok(noLedgerBase.notes.some(n => /origin\/main/.test(n) && /no .*id-ledger\.csv/.test(n) && /pinned baseline/.test(n) && /instead/.test(n)), `says the pinned baseline was used instead: ${JSON.stringify(noLedgerBase.notes)}`);
  const withBase = check({ base: { ref: 'origin/main', ledgerCsv: A, baselineJson: baselineJson(BASE_COMMIT, A), baselineLedgerCsv: null } });
  eq(withBase.errors, [], 'base ledger with the same baseline');
  ok(withBase.notes.some(n => /origin\/main/.test(n) && /compared/.test(n)), `reports the base comparison: ${JSON.stringify(withBase.notes)}`);
  const baseAhead = csv([lrow(1), lrow(2, 'active', 'b1', 'candidate:k'), lrow(3, 'active', 'b2', 'candidate:m')]);
  ok(hasMsg(check({ base: { ref: 'origin/main', ledgerCsv: baseAhead, baselineJson: baselineJson(BASE_COMMIT, A), baselineLedgerCsv: null } }).errors, /origin\/main.*active → reserved/), 'head regresses against the base though not against the baseline');

  const moved = (oldLedger: string | null, oldJson: string) => L.checkLedgerHistory({
    headLedgerCsv: B, headBaselineJson: baselineJson(NEW_COMMIT, B), baselineLedgerCsv: B,
    base: { ref: 'origin/main', ledgerCsv: A, baselineJson: oldJson, baselineLedgerCsv: oldLedger },
  });
  eq(moved(A, baselineJson(BASE_COMMIT, A)).errors, [], 'the baseline moves forward');
  ok(moved(A, baselineJson(BASE_COMMIT, A)).notes.some(n => /baseline moved/.test(n)), 'the move is reported');
  const ahead = csv([lrow(1), lrow(2, 'active', 'b1', 'candidate:k'), lrow(3, 'active', 'b2', 'candidate:m')]);
  ok(hasMsg(moved(ahead, baselineJson(BASE_COMMIT, ahead)).errors, /baseline.*active → reserved/), 'a new baseline behind the old one is refused');
  ok(hasMsg(moved(null, baselineJson(BASE_COMMIT, A)).errors, /not reachable|fetch/), 'the old baseline commit must be readable');
  ok(hasMsg(moved(back + '9,s9,reserved,x,\n', baselineJson(BASE_COMMIT, A)).errors, /sha256/), 'the old baseline ledger must match its pinned hash');
  ok(hasMsg(moved(A, 'garbage').errors, /origin\/main.*ledger-baseline\.json/), 'a malformed baseline on the base');
});

test('L9 committed ledger-baseline.json: pinned commit and hash, and its ledger is behind the working ledger', () => {
  const raw = JSON.parse(read(C.CORE_PATHS.ledgerBaselineJson));
  eq(Object.keys(raw).sort(), ['commit', 'ledgerSha256'], 'keys');
  eq(raw.commit, '9ca85dff01d6c3ae12d0b317520b8b25dbca3c92', 'pinned commit (Phase 3B.0 docs commit)');
  eq(raw.ledgerSha256, '8cb8ad984104b0ae1f9e60864d40a119ab2f900e12d0beb4e42f421bd6062473', 'pinned ledger sha256');
  // CI checks out one commit; the ledger:check step fetches the baseline.  Locally (full clone) the commit is here.
  const shown = spawnSync('git', ['show', `${raw.commit}:${C.CORE_PATHS.ledgerCsv}`], { cwd: ROOT, encoding: 'utf8' });
  if (shown.status === 0) {
    eq(L.sha256Text(shown.stdout), raw.ledgerSha256, 'the pinned hash is the ledger at the pinned commit');
    eq(L.compareLedgers(shown.stdout, read(C.CORE_PATHS.ledgerCsv)), [], 'working ledger moves forward from the baseline');
  }
});

test('L10 ledger:check CLI in a temp git repo: baseline compared, base without a ledger reported, unreachable or mismatched baseline exit 1', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wordswipe-ledger-'));
  const git = (args: string[]) => {
    const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null', ...args], { cwd: dir, encoding: 'utf8' });
    if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr}`);
    return r.stdout.trim();
  };
  const cli = (args: string[]) => run('ledger-check.ts', [...args, '--root', dir]);
  try {
    git(['init', '-q']);
    fs.writeFileSync(path.join(dir, 'README'), 'x\n');
    git(['add', 'README']);
    git(['commit', '-q', '-m', 'no ledger yet']);
    const noLedger = git(['rev-parse', 'HEAD']);
    const ledgerPath = path.join(dir, C.CORE_PATHS.ledgerCsv);
    fs.mkdirSync(path.dirname(ledgerPath), { recursive: true });
    const before = L.serializeLedger([lrow(1), lrow(2, 'reserved', 'b1', 'candidate:k')]);
    fs.writeFileSync(ledgerPath, before);
    // ledger:check also compares the core and tr files with the baseline commit (fails closed without them)
    fs.writeFileSync(path.join(dir, C.CORE_PATHS.coreJson), JSON.stringify({ format: 1, coreVersion: '1' }));
    fs.writeFileSync(path.join(dir, C.CORE_PATHS.coreCsv), C.serializeCoreRows([]));
    fs.mkdirSync(path.join(dir, path.dirname(C.CORE_PATHS.trCsv)), { recursive: true });
    fs.writeFileSync(path.join(dir, C.CORE_PATHS.trCsv), serializeSenseRows([]));
    git(['add', '.']);
    git(['commit', '-q', '-m', 'ledger']);
    const pinned = git(['rev-parse', 'HEAD']);
    const baselinePath = path.join(dir, C.CORE_PATHS.ledgerBaselineJson);
    fs.writeFileSync(baselinePath, baselineJson(pinned, before));
    fs.writeFileSync(ledgerPath, L.serializeLedger([lrow(1), lrow(2, 'active', 'b1', 'candidate:k')]));

    const plain = cli([]);
    eq(plain.status, 0, `no base ref: ${plain.stdout}${plain.stderr}`);
    ok(/pinned baseline/.test(plain.stdout), `reports the pinned baseline: ${plain.stdout}`);
    const vsEmpty = cli([noLedger]);
    eq(vsEmpty.status, 0, `base without a ledger: ${vsEmpty.stdout}${vsEmpty.stderr}`);
    ok(/instead/.test(vsEmpty.stdout), `says the pinned baseline was used instead: ${vsEmpty.stdout}`);
    eq(cli([pinned]).status, 0, 'base with a ledger');

    fs.writeFileSync(ledgerPath, L.serializeLedger([lrow(1)]));
    const regress = cli([]);
    eq(regress.status, 1, 'a removed id fails against the baseline');
    ok(/removed/.test(regress.stderr), `names it: ${regress.stderr}`);
    fs.writeFileSync(ledgerPath, before);

    fs.writeFileSync(baselinePath, baselineJson('f'.repeat(40), before));
    const unreachable = cli([]);
    eq(unreachable.status, 1, 'unreachable baseline commit');
    ok(/not reachable|fetch/.test(unreachable.stderr), `clear message: ${unreachable.stderr}`);
    fs.writeFileSync(baselinePath, JSON.stringify({ commit: pinned, ledgerSha256: '0'.repeat(64) }));
    const mismatch = cli([]);
    eq(mismatch.status, 1, 'hash mismatch');
    ok(/sha256/.test(mismatch.stderr), `clear message: ${mismatch.stderr}`);
    fs.writeFileSync(baselinePath, JSON.stringify({ commit: '--output=x', ledgerSha256: '0'.repeat(64) }));
    eq(cli([]).status, 1, 'a commit that is not a hex sha never reaches git');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('L11 ledger:check content history in a temp git repo: unlogged edit, lemma swap, missing comparison files, non-ancestor pin and shallow clone all exit 1', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wordswipe-history-'));
  const cloneDir = `${dir}-clone`;
  const gitIn = (cwd: string, args: string[]) => {
    const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null', ...args], { cwd, encoding: 'utf8' });
    if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr}`);
    return r.stdout.trim();
  };
  const git = (args: string[]) => gitIn(dir, args);
  const put = (root: string, rel: string, text: string) => { fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true }); fs.writeFileSync(path.join(root, rel), text); };
  const ledger = L.serializeLedger([lrow(1), lrow(2)]);
  const core = [row(), row({ id: '2', lemma: 'book', example: 'I read a book.' })];
  const trOf = (rows: C.CoreRow[]): SenseRow[] => rows.map(c => ({ senseId: `s${c.id}`, wordId: c.id, word: c.lemma, partOfSpeech: c.pos, example: c.example, meaning: 'kalem', exampleTranslation: '', source: 'claude-code-2026', status: 'draft', reviewer: '', notes: '' }));
  const putContent = (rows: C.CoreRow[], version: string) => {
    put(dir, C.CORE_PATHS.coreJson, JSON.stringify({ format: 1, coreVersion: version }));
    put(dir, C.CORE_PATHS.coreCsv, C.serializeCoreRows(rows));
    put(dir, C.CORE_PATHS.trCsv, serializeSenseRows(trOf(rows)));
  };
  const pin = (commit: string) => put(dir, C.CORE_PATHS.ledgerBaselineJson, baselineJson(commit, ledger));
  const cli = (root = dir) => run('ledger-check.ts', ['--root', root]);
  try {
    git(['init', '-q', '-b', 'main']);
    put(dir, C.CORE_PATHS.ledgerCsv, ledger);
    git(['add', '.']);
    git(['commit', '-q', '-m', 'ledger only']);
    pin(git(['rev-parse', 'HEAD']));
    putContent(core, '1');
    const noFiles = cli();
    eq(noFiles.status, 1, `the comparison commit has no senses.csv: ${noFiles.stdout}${noFiles.stderr}`);
    ok(/senses\.csv/.test(noFiles.stderr), `names the missing file: ${noFiles.stderr}`);

    git(['add', '.']);
    git(['commit', '-q', '-m', 'content']);
    const pinned = git(['rev-parse', 'HEAD']);
    pin(pinned);
    const plain = cli();
    eq(plain.status, 0, `unchanged content: ${plain.stdout}${plain.stderr}`);

    const edited = [row({ example: 'Can I borrow your pencil?' }), core[1]];
    putContent(edited, '1');
    const noBump = cli();
    eq(noBump.status, 1, 'an unlogged edit without a version bump');
    ok(/s1.*example/.test(noBump.stderr), `names the sense and field: ${noBump.stderr}`);
    putContent(edited, '2');
    const unlogged = cli();
    eq(unlogged.status, 1, 'an unlogged edit with a version bump');
    ok(/s1.*example.*no change-log/.test(unlogged.stderr), `says it is not logged: ${unlogged.stderr}`);

    const logRow = (file: string, o: string, n: string) => `2,s1,${file},example,${o},${n},x,manual\n`;
    put(dir, `${C.CHANGE_LOG_DIR}/2.csv`, `${C.CHANGE_LOG_COLUMNS.join(',')}\n${logRow('core', core[0].example, edited[0].example)}${logRow('tr', core[0].example, edited[0].example)}`);
    const logged = cli();
    eq(logged.status, 0, `the same edit, logged: ${logged.stdout}${logged.stderr}`);

    fs.rmSync(path.join(dir, C.CHANGE_LOG_DIR), { recursive: true, force: true });
    putContent([row({ lemma: 'table' }), core[1]], '2');
    const swap = cli();
    eq(swap.status, 1, 'a word swapped onto an existing id');
    ok(/s1.*lemma/.test(swap.stderr), `names the identity field: ${swap.stderr}`);
    putContent(core, '1');
    eq(cli().status, 0, 'restored');

    git(['checkout', '-q', '-b', 'side']);
    put(dir, 'side.txt', 'x\n');
    git(['add', 'side.txt']);
    git(['commit', '-q', '-m', 'side']);
    const side = git(['rev-parse', 'HEAD']);
    git(['checkout', '-q', 'main']);
    pin(side);
    const notAncestor = cli();
    eq(notAncestor.status, 1, 'a pinned commit that is not an ancestor of HEAD');
    ok(/ancestor/.test(notAncestor.stderr), `says why: ${notAncestor.stderr}`);

    pin(pinned);
    put(dir, 'later.txt', 'x\n');
    git(['add', '.']);
    git(['commit', '-q', '-m', 'later']);
    git(['clone', '-q', '--depth=1', `file://${dir}`, cloneDir]);
    gitIn(cloneDir, ['fetch', '-q', '--no-tags', '--depth=1', 'origin', pinned]);
    const shallow = cli(cloneDir);
    eq(shallow.status, 1, `shallow checkout, ancestry undecidable: ${shallow.stdout}${shallow.stderr}`);
    ok(/shallow/.test(shallow.stderr), `says the checkout is shallow: ${shallow.stderr}`);
    gitIn(cloneDir, ['fetch', '-q', '--unshallow']);
    eq(cli(cloneDir).status, 0, 'full history: ancestor proven');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
    fs.rmSync(cloneDir, { recursive: true, force: true });
  }
});

test('L12 ledger:check pack history (Phase 3B.2.1): every real pack, first record vs later changes, log append-only, fixtures excluded', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wordswipe-packhist-'));
  const git = (args: string[]) => {
    const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null', ...args], { cwd: dir, encoding: 'utf8' });
    if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr}`);
    return r.stdout.trim();
  };
  const put = (rel: string, text: string) => { fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true }); fs.writeFileSync(path.join(dir, rel), text); };
  const ledger = L.serializeLedger([lrow(1), lrow(2)]);
  const core = [row(), row({ id: '2', lemma: 'book', example: 'I read a book.' })];
  const packRows = (lang: string, meanings: [string, string], over: Partial<SenseRow>[] = []): SenseRow[] => core.map((c, i) => ({
    senseId: `s${c.id}`, wordId: c.id, word: c.lemma, partOfSpeech: c.pos, example: c.example, meaning: meanings[i], exampleTranslation: '',
    source: `${lang}-src`, status: 'draft', reviewer: '', notes: '', ...over[i],
  }));
  const metaOf = (lang: string, version: string, over: Record<string, unknown> = {}) => JSON.stringify({
    format: 1, lang, packVersion: version, coreVersion: '1', status: 'draft',
    source: { name: `${lang} pack`, licence: null, licenceStatus: 'unverified' },
    sources: { [`${lang}-src`]: { name: 'AI draft', licence: 'AI output', licenceStatus: 'unverified', method: 'ai-assisted', tool: 'x' } }, ...over,
  }, null, 2);
  const putPack = (lang: string, version: string, rows: SenseRow[], meta: Record<string, unknown> = {}, folder = lang) => {
    put(`content/packs/${folder}/meta.json`, metaOf(lang, version, meta));
    put(`content/packs/${folder}/senses.csv`, serializeSenseRows(rows));
  };
  const LOG_HEAD = 'packVersion,senseId,field,old,new,reason,method\n';
  const putLog = (lang: string, body: string) => put(`content/packs/${lang}/changes.csv`, LOG_HEAD + body);
  const cli = (ref?: string) => run('ledger-check.ts', ['--root', dir, ...(ref ? [ref] : [])]);
  const out = (r: ReturnType<typeof cli>) => `${r.stdout}${r.stderr}`;
  const ES = packRows('es', ['lápiz', 'libro']);
  try {
    git(['init', '-q', '-b', 'main']);
    put(C.CORE_PATHS.ledgerCsv, ledger);
    put(C.CORE_PATHS.coreJson, JSON.stringify({ format: 1, coreVersion: '1' }));
    put(C.CORE_PATHS.coreCsv, C.serializeCoreRows(core));
    put(C.CORE_PATHS.trCsv, serializeSenseRows(packRows('tr', ['kalem', 'kitap'])));
    put('content/packs/tr/meta.json', metaOf('tr', 'tr-legacy.1'));
    putPack('de', 'fixture.1', packRows('de', ['Bleistift', 'Buch']), { status: 'fixture' }, '_fixture-sample/de');
    git(['add', '.']);
    git(['commit', '-q', '-m', 'core, tr and a fixture']);
    const pinned = git(['rev-parse', 'HEAD']);
    put(C.CORE_PATHS.ledgerBaselineJson, baselineJson(pinned, ledger));

    // a new pack is a first record: no history before it, nothing to log
    putPack('es', 'es-draft.0', ES);
    const first = cli();
    eq(first.status, 0, `first record: ${out(first)}`);
    ok(/es: first record/.test(first.stdout), `the first record is reported as such: ${first.stdout}`);
    git(['add', '.']);
    git(['commit', '-q', '-m', 'es draft 0']);
    const es0 = git(['rev-parse', 'HEAD']);
    eq(cli(es0).status, 0, 'unchanged against its own commit');

    // later changes need the pack's change log
    const edited = packRows('es', ['lápiz', 'libro'], [{ meaning: 'lapicero' }]);
    putPack('es', 'es-draft.1', edited);
    const unlogged = cli(es0);
    eq(unlogged.status, 1, 'an unlogged meaning change');
    ok(/es s1 meaning/.test(unlogged.stderr) && /no change-log/.test(unlogged.stderr), `names pack, sense and field: ${unlogged.stderr}`);
    putLog('es', 'es-draft.1,s1,meaning,lápiz,lapicero,regional fix,ai-adjudicated: x\n');
    eq(cli(es0).status, 0, `logged: ${out(cli(es0))}`);
    putPack('es', 'es-draft.0', edited);
    ok(cli(es0).status === 1 && /version/.test(cli(es0).stderr), 'a logged change without a pack version bump');
    putPack('es', 'es-draft.1', edited);
    putLog('es', 'es-draft.0,s1,meaning,lápiz,lapicero,regional fix,ai-adjudicated: x\n');
    ok(cli(es0).status === 1 && /es-draft\.0/.test(cli(es0).stderr), 'a record backdated to the compared version');
    putLog('es', 'es-draft.1,s1,meaning,lápiz,lapicero,,\n');
    ok(cli(es0).status === 1 && /reason|method/.test(cli(es0).stderr), 'a record without reason and method (actor)');
    putLog('es', 'es-draft.1,s1,meaning,lápiz,lapicero,regional fix,ai-adjudicated: x\n');

    // example translation, source and review status are audited the same way
    for (const [field, value] of [['exampleTranslation', 'Escribo con un lápiz.'], ['source', 'other-src'], ['status', 'reviewed'], ['reviewer', 'Jane Doe']] as const) {
      putPack('es', 'es-draft.1', packRows('es', ['lapicero', 'libro'], [{}, { [field]: value }]));
      const r = cli(es0);
      ok(r.status === 1 && new RegExp(`es s2 ${field}`).test(r.stderr), `an unlogged ${field} change: ${r.stderr}`);
    }
    // the read-only English copies follow the core log, identity never changes
    putPack('es', 'es-draft.1', packRows('es', ['lapicero', 'libro'], [{}, { word: 'table' }]));
    ok(cli(es0).status === 1 && /es s2 word.*identity/.test(cli(es0).stderr), 'a word swap in a pack');
    // order alone is not a content change (canonical order is pack:validate's rule)
    putPack('es', 'es-draft.1', [...edited].reverse());
    eq(cli(es0).status, 0, `reordered rows only: ${out(cli(es0))}`);
    putPack('es', 'es-draft.1', edited);

    // pack-level provenance and status in meta.json
    putPack('es', 'es-draft.1', edited, { sources: { 'es-src': { name: 'AI draft', licence: 'CC0', licenceStatus: 'verified', method: 'ai-assisted', tool: 'x' } } });
    const metaEdit = cli(es0);
    ok(metaEdit.status === 1 && /es meta sources\.es-src\.licence/.test(metaEdit.stderr) && /licenceStatus/.test(metaEdit.stderr), `an unlogged source licence claim: ${metaEdit.stderr}`);
    putPack('es', 'es-draft.1', edited, { status: 'reviewed' });
    ok(cli(es0).status === 1 && /es meta status/.test(cli(es0).stderr), 'an unlogged pack status change');
    putLog('es', 'es-draft.1,s1,meaning,lápiz,lapicero,regional fix,ai-adjudicated: x\nes-draft.1,meta,status,draft,reviewed,human review done,human: Jane Doe\n');
    eq(cli(es0).status, 0, `pack status change, logged: ${out(cli(es0))}`);
    putPack('es', 'es-draft.1', edited, { sources: { 'es-src': { name: 'AI draft', licence: 'AI output', licenceStatus: 'unverified', method: 'ai-assisted', tool: 'x' }, 'es-new': { name: 'n', licence: 'l', licenceStatus: 'unverified', method: 'human' } } });
    putLog('es', 'es-draft.1,s1,meaning,lápiz,lapicero,regional fix,ai-adjudicated: x\n');
    eq(cli(es0).status, 0, 'a new source entry is an addition, not a change');
    putPack('es', 'es-draft.1', edited);

    // the log is append-only: a committed record cannot be rewritten or dropped
    git(['add', '.']);
    git(['commit', '-q', '-m', 'es draft 1']);
    const es1 = git(['rev-parse', 'HEAD']);
    eq(cli(es1).status, 0, 'clean at es draft 1');
    putLog('es', 'es-draft.1,s1,meaning,lápiz,lapicero,REWRITTEN,ai-adjudicated: x\n');
    ok(cli(es1).status === 1 && /append-only|rewritten/.test(cli(es1).stderr), 'a rewritten record');
    fs.rmSync(path.join(dir, 'content/packs/es/changes.csv'));
    ok(cli(es1).status === 1 && /append-only|rewritten|removed/.test(cli(es1).stderr), 'a dropped log');
    putLog('es', 'es-draft.1,s1,meaning,lápiz,lapicero,regional fix,ai-adjudicated: x\n');

    // fixtures are not real packs; tr keeps its history in content/core/changes
    putPack('de', 'fixture.1', packRows('de', ['Stift', 'Buch']), { status: 'fixture' }, '_fixture-sample/de');
    eq(cli(es1).status, 0, `a fixture edit needs no log: ${out(cli(es1))}`);
    put(C.CORE_PATHS.trCsv, serializeSenseRows(packRows('tr', ['kurşun kalem', 'kitap'])));
    const trEdit = cli(es1);
    ok(trEdit.status === 1 && /s1 tr\.meaning/.test(trEdit.stderr), `tr is still checked through the core change log: ${trEdit.stderr}`);
    put(C.CORE_PATHS.trCsv, serializeSenseRows(packRows('tr', ['kalem', 'kitap'])));

    // a second real language works without new code
    putPack('pt-BR', 'pt-draft.0', packRows('pt-BR', ['lápis', 'livro']));
    { const r = cli(es1); eq(r.status, 0, `pt-BR first record: ${out(r)}`); }
    git(['add', '.']);
    git(['commit', '-q', '-m', 'pt-BR']);
    const pt0 = git(['rev-parse', 'HEAD']);
    putPack('pt-BR', 'pt-draft.0', packRows('pt-BR', ['caneta', 'livro']));
    ok(cli(pt0).status === 1 && /pt-BR s1 meaning/.test(cli(pt0).stderr), 'pt-BR later change unlogged');

    putPack('pt-BR', 'pt-draft.0', packRows('pt-BR', ['lápis', 'livro']));

    // ── security review 3B.2.1 ──
    // a removed sense is a change: delete-then-re-add would launder a meaning
    putPack('es', 'es-draft.1', edited.slice(0, 1));
    const dropped = cli(es1);
    ok(dropped.status === 1 && /es s2.*removed/.test(dropped.stderr), `a removed sense: ${out(dropped)}`);
    putPack('es', 'es-draft.1', edited);
    // a source id cannot smuggle the key separator (or a dot) past the chain check
    const esSrc = { name: 'AI draft', licence: 'AI output', licenceStatus: 'unverified', method: 'ai-assisted', tool: 'x' };
    for (const bad of ['x|y', 'x.y']) {
      putPack('es', 'es-draft.1', edited, { sources: { 'es-src': esSrc, [bad]: { ...esSrc, licenceStatus: 'verified', method: 'human' } } });
      const r = cli(es1);
      ok(r.status === 1 && /source id/.test(r.stderr), `source id ${JSON.stringify(bad)}: ${out(r)}`);
    }
    // a key added to an existing source entry is a change (old value: empty)
    putPack('es', 'es-draft.1', edited, { sources: { 'es-src': { ...esSrc, humanReviewed: 'yes' } } });
    const addedKey = cli(es1);
    ok(addedKey.status === 1 && /es meta sources\.es-src\.humanReviewed/.test(addedKey.stderr), `a new key on an existing source: ${out(addedKey)}`);
    putPack('es', 'es-draft.1', edited);
    eq(cli(es1).status, 0, 'restored');
    // a first record cannot carry history from earlier versions (no backfill)
    // (an uncommitted pack: a committed one is compared with the commit that introduced it)
    putPack('ko', 'ko-draft.0', packRows('ko', ['연필', '책'], [{ notes: 'checked' }]));
    put('content/packs/ko/changes.csv', `${LOG_HEAD}ko-old.0,s1,notes,,checked,backfill,human: J. Doe\n`);
    const backfill = cli(es1);
    ok(backfill.status === 1 && /ko.*first record.*ko-old\.0/.test(backfill.stderr), `a backdated record on a first record: ${out(backfill)}`);
    put('content/packs/ko/changes.csv', `${LOG_HEAD}ko-draft.0,s1,notes,,checked,first review note,ai-assisted: x\n`);
    eq(cli(es1).status, 0, `a first-record log at the current version: ${out(cli(es1))}`);
    fs.rmSync(path.join(dir, 'content/packs/ko'), { recursive: true });
    // folders that look like packs but are not matched fail closed
    putPack('es', 'es-draft.1', edited, {}, 'es_old');
    const upper = cli(es1);
    ok(upper.status === 1 && /content\/packs\/es_old/.test(upper.stderr), `an unmatched pack folder: ${out(upper)}`);
    fs.rmSync(path.join(dir, 'content/packs/es_old'), { recursive: true });
    fs.symlinkSync('es', path.join(dir, 'content/packs/fr'));
    const link = cli(es1);
    ok(link.status === 1 && /content\/packs\/fr/.test(link.stderr), `a symlinked pack folder: ${out(link)}`);
    fs.unlinkSync(path.join(dir, 'content/packs/fr'));
    eq(cli(es1).status, 0, 'restored');

    // tr meta.json provenance is audited too (rows stay in content/core/changes)
    const trSrc = { name: 'AI draft', licence: 'AI output', licenceStatus: 'unverified', method: 'ai-assisted', tool: 'x' };
    put('content/packs/tr/meta.json', metaOf('tr', 'tr-legacy.1', { sources: { 'tr-src': { ...trSrc, licenceStatus: 'verified' } } }));
    const trMeta = cli(es1);
    ok(trMeta.status === 1 && /tr meta sources\.tr-src\.licenceStatus/.test(trMeta.stderr), `an unlogged tr licence claim: ${out(trMeta)}`);
    put('content/packs/tr/meta.json', metaOf('tr', 'tr-legacy.2', { sources: { 'tr-src': { ...trSrc, licenceStatus: 'verified' } } }));
    putLog('tr', 'tr-legacy.2,meta,sources.tr-src.licenceStatus,unverified,verified,licence checked,human: Jane Doe\n');
    eq(cli(es1).status, 0, `tr meta change, logged: ${out(cli(es1))}`);
    putLog('tr', 'tr-legacy.2,meta,sources.tr-src.licenceStatus,unverified,verified,licence checked,human: Jane Doe\ntr-legacy.2,s1,meaning,kalem,kurşun kalem,x,y\n');
    const trRow = cli(es1);
    ok(trRow.status === 1 && /content\/core\/changes/.test(trRow.stderr), `tr row records belong in the core log: ${out(trRow)}`);
    fs.rmSync(path.join(dir, 'content/packs/tr/changes.csv'));
    put('content/packs/tr/meta.json', metaOf('tr', 'tr-legacy.1'));
    eq(cli(es1).status, 0, 'restored');

    // packs have their own pinned history baseline: a base without the pack
    // (CI's PR base) no longer turns every change into a first record
    const PB = 'content/core/pack-history-baseline.json';
    git(['branch', 'bare', pinned]);
    putPack('es', 'es-draft.1', packRows('es', ['lapicero', 'librito']));
    const noPin = cli('bare');
    ok(noPin.status === 1 && /since the commit that introduced it/.test(noPin.stderr), `without a pack baseline the change is caught against the commit that introduced es (3B.2.2; it was a first record before): ${out(noPin)}`);
    put(PB, JSON.stringify({ commit: es1 }));
    const pinnedPack = cli('bare');
    ok(pinnedPack.status === 1 && /es s2 meaning/.test(pinnedPack.stderr), `base without es, pack baseline with es: ${out(pinnedPack)}`);
    putPack('es', 'es-draft.2', packRows('es', ['lapicero', 'librito']));
    putLog('es', 'es-draft.1,s1,meaning,lápiz,lapicero,regional fix,ai-adjudicated: x\nes-draft.2,s2,meaning,libro,librito,y,ai-adjudicated: y\n');
    eq(cli('bare').status, 0, `logged against the pack baseline: ${out(cli('bare'))}`);
    putLog('es', 'es-draft.1,s1,meaning,lápiz,lapicero,regional fix,ai-adjudicated: x\n');
    putPack('es', 'es-draft.1', edited);
    put(PB, JSON.stringify({ commit: 'abc' }));
    ok(cli('bare').status === 1 && /pack-history-baseline/.test(cli('bare').stderr), 'a pack baseline that is not a 40-hex sha');
    const side2 = git(['commit-tree', `${es1}^{tree}`, '-p', pinned, '-m', 'side2']);
    put(PB, JSON.stringify({ commit: side2 }));
    ok(cli('bare').status === 1 && /pack-history-baseline.*ancestor/.test(cli('bare').stderr), 'a pack baseline that is not an ancestor of HEAD');
    // once the base pins one, it only moves to a commit already in the base
    put(PB, JSON.stringify({ commit: es0 }));
    git(['add', PB]);
    git(['commit', '-q', '-m', 'pin pack baseline']);
    git(['branch', 'pinnedbase']);
    put('later2.txt', 'x\n');
    git(['add', 'later2.txt']);
    git(['commit', '-q', '-m', 'later2']);
    const headOnly = git(['rev-parse', 'HEAD']);
    put(PB, JSON.stringify({ commit: es1 }));
    eq(cli('pinnedbase').status, 0, `moved forward to a commit in the base: ${out(cli('pinnedbase'))}`);
    put(PB, JSON.stringify({ commit: headOnly }));
    ok(cli('pinnedbase').status === 1 && /pack-history-baseline/.test(cli('pinnedbase').stderr), 'moved to a commit that is not in the base');
    put(PB, JSON.stringify({ commit: pinned }));
    ok(cli('pinnedbase').status === 1 && /pack-history-baseline/.test(cli('pinnedbase').stderr), 'moved backwards');
    put(PB, JSON.stringify({ commit: es0 }));
    eq(cli('pinnedbase').status, 0, 'unchanged pin');

    // 3B.2.2: a pack that none of the comparison commits has is compared with
    // the commit that introduced it, so it is a first record once, not forever
    putPack('pt-BR', 'pt-draft.0', packRows('pt-BR', ['caneta', 'livro']));
    const sinceIntro = cli('bare');
    ok(sinceIntro.status === 1 && /pt-BR s1 meaning/.test(sinceIntro.stderr) && new RegExp(pt0.slice(0, 7)).test(sinceIntro.stderr), `a later unlogged change to a pack the base does not have: ${out(sinceIntro)}`);
    putPack('pt-BR', 'pt-draft.1', packRows('pt-BR', ['caneta', 'livro']));
    putLog('pt-BR', 'pt-draft.1,s1,meaning,lápis,caneta,regional fix,ai-adjudicated: x\n');
    eq(cli('bare').status, 0, `logged since its introduction: ${out(cli('bare'))}`);
    fs.rmSync(path.join(dir, 'content/packs/pt-BR/changes.csv'));
    putPack('pt-BR', 'pt-draft.0', packRows('pt-BR', ['lápis', 'livro']));
    putPack('ko', 'ko-draft.0', packRows('ko', ['연필', '책']));
    ok(/ko: first record/.test(cli('bare').stdout), 'an uncommitted new pack is still a first record');
    fs.rmSync(path.join(dir, 'content/packs/ko'), { recursive: true });

    // security review 3B.2.2 (1): the introducing commit's own log obeys the
    // first-record rule — it cannot be committed with backfilled older versions
    putPack('it', 'it-draft.3', packRows('it', ['matita', 'libro']));
    putLog('it', 'it-draft.1,s1,meaning,penna,matita,native review,human: J. Doe\nit-draft.3,s2,meaning,libretto,libro,x,ai-assisted: x\n');
    git(['add', 'content/packs/it']);
    git(['commit', '-q', '-m', 'it with a backfilled log']);
    const itBack = cli('bare');
    ok(itBack.status === 1 && /it.*it-draft\.1.*backfilled/.test(itBack.stderr), `a backfilled log in the commit that introduced the pack: ${out(itBack)}`);
    putLog('it', 'it-draft.3,s1,meaning,penna,matita,first fix,ai-assisted: x\n');
    git(['add', 'content/packs/it']);
    git(['commit', '-q', '-m', 'it log rewritten']);
    ok(cli('bare').status === 1, 'rewriting the introducing log later is still caught (append-only against the introduction)');
    fs.rmSync(path.join(dir, 'content/packs/it'), { recursive: true });
    git(['add', '-A', 'content/packs/it']);
    git(['commit', '-q', '-m', 'drop it']);

    // security review 3B.2.2 (2): a pack added by a merge commit itself has an introduction too
    const mainBranch = git(['rev-parse', '--abbrev-ref', 'HEAD']);
    git(['checkout', '-q', '-b', 'side-nl']);
    put('side-nl.txt', 'x\n');
    git(['add', 'side-nl.txt']);
    git(['commit', '-q', '-m', 'side']);
    git(['checkout', '-q', mainBranch]);
    git(['merge', '-q', '--no-ff', '--no-commit', 'side-nl']);
    putPack('nl', 'nl-draft.0', packRows('nl', ['potlood', 'boek']));
    git(['add', 'content/packs/nl']);
    git(['commit', '-q', '-m', 'merge side-nl, adding nl']);
    const nlMerge = git(['rev-parse', 'HEAD']);
    putPack('nl', 'nl-draft.0', packRows('nl', ['pen', 'boek']));
    const nlLater = cli('bare');
    ok(nlLater.status === 1 && /nl s1 meaning/.test(nlLater.stderr) && new RegExp(nlMerge.slice(0, 7)).test(nlLater.stderr), `a later unlogged change to a pack introduced in a merge commit: ${out(nlLater)}`);
    fs.rmSync(path.join(dir, 'content/packs/nl'), { recursive: true });

    // a real pack that disappears is not silently accepted
    fs.rmSync(path.join(dir, 'content/packs/es'), { recursive: true });
    ok(cli(pt0).status === 1 && /es.*removed/.test(cli(pt0).stderr), 'a removed pack');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('L13 pack versions move forward numerically (.10 after .9); a regression or an out-of-order record is an error', () => {
  const rows = (meaning: string): SenseRow[] => [{ senseId: 's1', wordId: '1', word: 'pencil', partOfSpeech: 'noun', example: 'x', meaning, exampleTranslation: '', source: 'src', status: 'draft', reviewer: '', notes: '' }];
  const meta = (v: string) => JSON.stringify({ format: 1, lang: 'es', packVersion: v, coreVersion: '1', status: 'draft', source: { name: 'n', licence: null, licenceStatus: 'unverified' }, sources: { src: { name: 'n', licence: 'l', licenceStatus: 'unverified', method: 'ai-assisted', tool: 't' } } });
  const HEAD = 'packVersion,senseId,field,old,new,reason,method\n';
  const files = (v: string, meaning: string, log: string): PackFiles => ({ metaText: meta(v), csvText: serializeSenseRows(rows(meaning)), logText: HEAD + log });
  const rec = (v: string, o: string, n: string) => `${v},s1,meaning,${o},${n},r,ai-assisted: x\n`;
  const errs = (before: PackFiles, after: PackFiles) => checkPackHistory('es', before, after, 'base').errors;
  const before9 = files('es-draft.9', 'b', rec('es-draft.9', 'a', 'b'));
  eq(errs(before9, files('es-draft.10', 'c', rec('es-draft.9', 'a', 'b') + rec('es-draft.10', 'b', 'c'))), [], '.10 is after .9 (not a string comparison)');
  const back = errs(before9, files('es-draft.8', 'c', rec('es-draft.9', 'a', 'b') + rec('es-draft.8', 'b', 'c')));
  ok(back.some(e => /es-draft\.8.*not after|regress|backward/i.test(e)), `a numerically older, never-used version: ${JSON.stringify(back)}`);
  const order = errs(before9, files('es-draft.11', 'd', rec('es-draft.9', 'a', 'b') + rec('es-draft.11', 'b', 'c') + rec('es-draft.10', 'c', 'd')));
  ok(order.some(e => /es-draft\.10/.test(e)), `appended records out of version order: ${JSON.stringify(order)}`);
  const bad = errs(before9, files('es-draft.x', 'c', rec('es-draft.9', 'a', 'b') + rec('es-draft.x', 'b', 'c')));
  ok(bad.some(e => /<name>\.<number>|number/.test(e)), `a version without a numeric suffix: ${JSON.stringify(bad)}`);
  eq(errs(before9, files('es-draft.10', 'c', rec('es-draft.9', 'a', 'b') + rec('es-draft.10', 'b', 'c') + rec('es-draft.10', 'c', 'c2').replace('c,c2', 'c,c') )).filter(e => /version/.test(e)), [], 'two records in one version are fine');
  // security review 3B.2.2 (3): the version alone cannot move back, and the bound is the highest version ever used
  const onlyVersion = errs(before9, files('es-draft.2', 'b', rec('es-draft.9', 'a', 'b')));
  ok(onlyVersion.some(e => /es-draft\.2.*not after/.test(e)), `packVersion moved back with nothing else changed: ${JSON.stringify(onlyVersion)}`);
  const regressed = files('es-draft.2', 'b', rec('es-draft.9', 'a', 'b'));
  const under = errs(regressed, files('es-draft.3', 'c', rec('es-draft.9', 'a', 'b') + rec('es-draft.3', 'b', 'c')));
  ok(under.some(e => /es-draft\.3.*not after/.test(e)), `a record under a version already in the log: ${JSON.stringify(under)}`);
  eq(errs(regressed, files('es-draft.10', 'c', rec('es-draft.9', 'a', 'b') + rec('es-draft.10', 'b', 'c'))), [], 'above the highest logged version is fine');
});

// ═══ S. Source registry ════════════════════════════════════════════════════════

const NGSL_BYTES = fs.readFileSync(path.join(ROOT, 'content/sources/NGSL_1.2_stats.csv'));
const entry = (id: string) => registry().find(e => e.id === id)!;
/** A storage-none entry (no committed source has storage none any more). */
const NONE_ENTRY: S.SourceEntry = { ...entry('ngsl-gr-1.0'), id: 'fx-none', storage: 'none', file: null, sha256: null, bytes: null, use: 'not-used', shippedInApp: false };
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
  const oewn = entry('oewn-2026');
  eq([oewn.use, oewn.storage, oewn.shippedInApp], ['reference-only', 'cache', false], 'OEWN: a local comparison corpus, never shipped');
  ok(oewn.file!.startsWith('content/sources/cache/'), 'OEWN lives in the gitignored cache');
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
  eq(regErrors(e => { e.push(JSON.parse(JSON.stringify(NONE_ENTRY))); }), [], 'the storage-none fixture is a valid registry entry');
  eq(S.verifyEntry(NONE_ENTRY, null).level, 'info', 'storage none is skipped');
  ok(/not stored/.test(S.verifyEntry(NONE_ENTRY, null).message), 'reported as not stored, not as not fetched');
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
  eq(S.planFetch(NONE_ENTRY, null).action, 'refuse', 'storage none is never fetched');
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
  eq([meta.status, meta.lang, meta.coreVersion, meta.packVersion], ['prototype', 'tr', JSON.parse(read(C.CORE_PATHS.coreJson)).coreVersion, 'tr-legacy.4'], 'meta (coreVersion follows core.json)');
  eq(meta.sources['claude-code-2026'].method, 'ai-assisted', 'Claude source');
  eq(meta.sources['claude-code-2026'].tool, 'Claude Sonnet 4.6 via Claude Code', 'tool');
  eq(meta.sources['legacy-2026-03'].method, 'unknown', 'legacy source');
  ok(/91920b9/.test(meta.sources['legacy-2026-03'].name), 'legacy source names the initial commit');
  ok(Object.values(meta.sources).every((s: any) => s.licenceStatus === 'unverified'), 'licences unverified');
  const ids = legacyIds();
  const rows = parseSenseRows(files.csvText).rows.filter(r => ids.has(Number(r.wordId)));
  eq(rows.length, 1000, 'legacy rows');
  ok(rows.every(r => r.status === 'draft' && r.reviewer === ''), 'all legacy rows draft, no reviewer invented');
  // Core 1 had 183 meanings of undocumented origin.  Phase 3B.1 re-derived each
  // blind: 172 identical results and 7 same-sense corrections.  Phase 3B.2 (core 3)
  // gave the 172 their own label legacy-blind-matched (origin still unproven), plus
  // s57 whose TDK spelling "dükkân" equals its blind result; 5 legacy meanings were
  // replaced by product-owner-reviewed decisions (review-3b2-2026-12) and 5 kept.
  eq(meta.sources['claude-3b1-2026-12'].method, 'ai-assisted', '3B.1 source');
  eq(meta.sources['claude-3b1-2026-12'].tool, 'Claude Opus 5.5 via Claude Code', '3B.1 tool');
  eq(meta.sources['legacy-blind-matched'].method, 'unknown', 'blind-matched rows keep an unknown creation method');
  ok(/not proven/i.test(meta.sources['legacy-blind-matched'].name) && /blind/.test(meta.sources['legacy-blind-matched'].name) && /not human-reviewed/i.test(meta.sources['legacy-blind-matched'].name), 'blind-matched label: origin not proven, blind AI match, no human review');
  eq(meta.sources['review-3b2-2026-12'].method, 'ai-assisted', '3B.2 source');
  ok(/changes\/3\.csv/.test(meta.sources['review-3b2-2026-12'].name) && /not human review/.test(meta.sources['review-3b2-2026-12'].name), '3B.2 source names its change log and is not human review');
  const legacy = rows.filter(r => r.source === 'legacy-2026-03');
  eq(legacy.map(r => Number(r.wordId)), [46, 62, 107, 119, 121], 'legacy meanings left after 3B.2');
  ok(legacy.every(r => /blind re-derivation gave/.test(r.notes) && /3B\.2: kept/.test(r.notes) && /exampleTranslation source: (claude-(code-2026|3b1-2026-12)|review-3b2-2026-12)/.test(r.notes)), 'legacy rows note the blind result, the 3B.2 evaluation and the example translation source');
  eq(rows.filter(r => r.source === 'claude-3b1-2026-12').length, 7, '3B.1 same-sense corrections');
  eq(rows.filter(r => r.source === 'legacy-blind-matched').length, 173, 'blind-matched legacy meanings');
  ok(rows.filter(r => r.source === 'legacy-blind-matched').every(r => Number(r.wordId) <= 300), 'blind-matched meanings are initial-commit words');
  eq(rows.filter(r => r.source === 'review-3b2-2026-12').map(r => Number(r.wordId)), [1, 35, 113, 123, 125, 602, 707, 792, 915, 945], '3B.2 meaning decisions');
  const keys = ['claude-code-2026', 'claude-3b1-2026-12', 'legacy-blind-matched', 'review-3b2-2026-12'];
  ok(rows.filter(r => r.source !== 'legacy-2026-03').every(r => keys.includes(r.source)
    && (r.notes === '' || (r.notes.startsWith('exampleTranslation source: ') && keys.includes(r.notes.slice(27)) && r.notes.slice(27) !== r.source))), 'other rows: known source; notes name a different example-translation source or are empty');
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

test('G3 content:similarity CLI: --out needs a value and never points into content/ (checked before the corpus)', () => {
  const noValue = run('content-similarity.ts', ['--out']);
  eq(noValue.status, 2, `--out without a value: ${noValue.stdout}${noValue.stderr}`);
  ok(/--out needs a file/.test(noValue.stderr), `says what is wrong: ${noValue.stderr}`);
  const inContent = path.join(ROOT, 'content', 'similarity-out-test.json');
  try {
    for (const target of ['content/similarity-out-test.json', inContent, 'scripts/../content/similarity-out-test.json']) {
      const r = run('content-similarity.ts', ['--out', target]);
      eq(r.status, 2, `--out ${target}: ${r.stdout}${r.stderr}`);
      ok(/inside content\//.test(r.stderr), `refuses a path inside content/: ${r.stderr}`);
    }
    ok(!fs.existsSync(inContent), 'nothing was written into content/');
  } finally {
    fs.rmSync(inContent, { force: true });
  }
});

// ═══ Summary ═══════════════════════════════════════════════════════════════════

console.log(`\nCore vocabulary tests: ${passed} passed, ${failed} failed`);
if (failed > 0) {
  console.log('\nFailures:');
  for (const f of failures) console.log(`  ✗ ${f}`);
  process.exit(1);
}
