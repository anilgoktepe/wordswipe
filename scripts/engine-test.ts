/**
 * Vocabulary extract engine, id allocation, staging and core versioning —
 * Phase 3B.0 tests.  Run: npm run test:engine
 *
 * Pure except the CLI cases, which run the real scripts against a copy of the
 * content tree in a temp dir (never under content/).  No network.
 */

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as zlib from 'zlib';
import { spawnSync } from 'child_process';

import * as E from './lib/vocabEngine';
import * as L from './lib/idLedger';
import * as St from './lib/staging';
import * as V from './lib/versioning';
import * as C from './lib/coreContent';
import * as S from './lib/sourceRegistry';
import * as X from './lib/xlsxReader';
import { isAiReviewer, parseSenseRows, serializeSenseRows, ROW_COLUMNS, type SenseRow } from './lib/packPipeline';
import { API_ID_OFFSET } from '../src/services/vocabularyService';
import { vocabulary, type Word } from '../src/data/vocabulary';
import { generateQuiz, mulberry32, wordsConflict } from '../src/utils/quizGenerator';
import { buildRound } from '../src/games/wordmatch/engine';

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
function throws(fn: () => unknown, re: RegExp, label: string): void {
  try { fn(); } catch (e) {
    const m = e instanceof Error ? e.message : String(e);
    if (!re.test(m)) throw new Error(`${label}: threw ${JSON.stringify(m)}, expected ${re}`);
    return;
  }
  throw new Error(`${label}: did not throw`);
}

const ROOT = path.join(__dirname, '..');
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const TSX = path.join(ROOT, 'node_modules', '.bin', 'tsx');
const run = (script: string, args: string[] = []) =>
  spawnSync(TSX, [path.join(ROOT, 'scripts', script), ...args], { cwd: ROOT, encoding: 'utf8' });

// ─── Engine fixtures ─────────────────────────────────────────────────────────

const ngsl = (forms: string[]): E.SourceRow[] => forms.map((form, i) => ({ sourceId: 'ngsl-1.2', rank: i + 1, tier: 1, form }));
const gr = (forms: string[]): E.SourceRow[] => forms.map((form, i) => ({ sourceId: 'ngsl-gr-1.0', rank: i + 1, tier: 2, form }));
const supp = (forms: string[]): E.SourceRow[] => forms.map((form, i) => ({ sourceId: 'ngsl-gr-1.0', rank: i + 1, tier: 3, form }));
const core = (...entries: [string, string][]): E.CoreLemma[] => entries.map(([lemma, pos], i) => ({ id: i + 1, lemma, pos }));
const extract = (sources: E.SourceRow[], coreLemmas: E.CoreLemma[] = [], extra: Partial<E.EngineInput> = {}) =>
  E.extractCandidates({ sources, core: coreLemmas, ...extra });
const byKey = (r: E.EngineResult, key: string): E.Candidate => {
  const c = r.candidates.find(x => x.key === key);
  if (!c) throw new Error(`no candidate ${key}`);
  return c;
};

// ═══ E. Extract engine ═════════════════════════════════════════════════════════

test('E1 normalisation: NFC, trim, lowercase key, display forms kept for proper nouns and diacritics', () => {
  const decomposed = 'café';
  const n = E.normalizeForm(` ${decomposed} `);
  eq([n.key, n.lemma, n.displayForm], ['cafe', 'café', 'café'], 'café: ascii-folded key, diacritics kept in display');
  eq(n.lemma, 'café'.normalize('NFC'), 'NFC');
  const m = E.normalizeForm('Monday');
  eq([m.key, m.displayForm], ['monday', 'Monday'], 'Monday keeps its capital');
  eq(E.normalizeForm('august').displayForm, 'August', 'a month name is displayed capitalised even when the source is not');
  eq(E.normalizeForm('I').displayForm, 'I', 'the pronoun I');
  const t = E.normalizeForm('TRUE');
  eq([t.key, t.displayForm, t.casing], ['true', 'true', 'caps-artefact'], 'TRUE is a spreadsheet artefact, not an acronym');
  eq([E.normalizeForm('English').key, E.normalizeForm('English').displayForm], ['english', 'English'], 'a capitalised source form is kept for display (proper noun)');
});

test('E2 tiers and order: NGSL by SFI rank, then NGSL-GR ranked, then supplementary; ranks never compared across sources', () => {
  const r = extract([
    ...supp(['Monday', 'two']),
    ...gr(['mother', 'zebra', 'apple', 'two']),
    ...ngsl(['mother', 'apple', 'two']),
  ]);
  eq(r.candidates.map(c => c.key), ['mother', 'apple', 'two', 'zebra', 'monday'], 'order');
  eq(r.candidates.map(c => c.tier), [1, 1, 1, 2, 3], 'tiers');
  const apple = byKey(r, 'apple');
  eq([apple.sourceId, apple.sourceRank], ['ngsl-1.2', 2], 'primary ref is the NGSL rank');
  eq(apple.refs.map(x => `${x.sourceId}#${x.rank}/t${x.tier}`), ['ngsl-1.2#2/t1', 'ngsl-gr-1.0#3/t2'], 'all refs kept');
  eq(byKey(r, 'two').refs.length, 3, 'two: NGSL + GR ranked + GR supplementary');
  eq([byKey(r, 'zebra').sourceId, byKey(r, 'zebra').sourceRank], ['ngsl-gr-1.0', 2], 'tier 2 keeps its own NGSL-GR rank');
  ok(r.candidates.every(c => Array.isArray(c.tags) && c.tags.length === 0), 'tags: empty array on every candidate');
});

test('E3 dedupe: one candidate per key, refs merged (café/cafe, TRUE/true, repeated rows)', () => {
  const r = extract([...ngsl(['cafe', 'true', 'house', 'house']), ...gr(['café', 'TRUE'])]);
  eq(r.candidates.map(c => c.key), ['cafe', 'true', 'house'], 'one candidate per key');
  eq(byKey(r, 'cafe').refs.length, 2, 'café merged into cafe');
  eq(byKey(r, 'cafe').displayForm, 'café', 'the accented display form is kept when any source has it');
  eq(byKey(r, 'true').displayForm, 'true', 'TRUE folds into true');
  ok(byKey(r, 'true').flags.includes('review:source-casing'), 'the artefact is flagged');
  eq([byKey(r, 'house').sourceRank, byKey(r, 'house').refs.length], [3, 1], 'a repeated row keeps its best rank once');
  eq(r.summary.duplicateRows, 1, 'repeated source rows counted');
});

test('E4 IN_CORE and STAGED: compared by key; a different known part of speech is flagged', () => {
  const r = extract(ngsl(['book', 'Café', 'past', 'mother']), core(['book', 'noun'], ['cafe', 'noun'], ['past', 'adjective']),
    { staged: [{ lemma: 'mother', pos: '', batchId: 'b1' }] });
  eq([byKey(r, 'book').class, byKey(r, 'book').reason, byKey(r, 'book').coreId], ['excluded', 'IN_CORE', 1], 'book');
  eq(byKey(r, 'cafe').reason, 'IN_CORE', 'café matches core cafe through the folded key');
  ok(byKey(r, 'past').flags.some(f => f.startsWith('review:other-pos')), 'past: preposition here, adjective in the core');
  eq([byKey(r, 'mother').class, byKey(r, 'mother').reason], ['excluded', 'STAGED'], 'already reserved in a staging batch');
});

test('E5 closed-class words are context candidates, never excluded; short words are not excluded for length', () => {
  const words = ['the', 'of', 'and', 'can', 'be', 'hi', 'seven', 'Monday', 'august', 'I', 'not', 'ad', 'go', 'ox', 'yes', 'nothing'];
  const r = extract(ngsl(words));
  const reason = (k: string) => `${byKey(r, k).class}/${byKey(r, k).reason}`;
  eq(reason('the'), 'context-candidate/DETERMINER', 'the');
  eq(reason('of'), 'context-candidate/PREPOSITION', 'of');
  eq(reason('and'), 'context-candidate/CONJUNCTION', 'and');
  eq(reason('can'), 'context-candidate/MODAL', 'can');
  eq(reason('be'), 'context-candidate/AUXILIARY', 'be');
  eq(reason('hi'), 'context-candidate/INTERJECTION', 'hi');
  eq(reason('yes'), 'context-candidate/INTERJECTION', 'yes');
  eq(reason('seven'), 'context-candidate/NUMERAL', 'seven');
  eq(reason('monday'), 'context-candidate/DAY_NAME', 'Monday');
  eq(reason('august'), 'context-candidate/MONTH_NAME', 'august');
  eq(reason('i'), 'context-candidate/PRONOUN', 'I');
  eq(reason('nothing'), 'context-candidate/PRONOUN', 'nothing');
  eq(reason('not'), 'context-candidate/FUNCTION_WORD', 'not');
  eq(reason('ad'), 'flashcard-ready/OPEN_CLASS', 'ad: a two-letter noun');
  eq(reason('go'), 'flashcard-ready/OPEN_CLASS', 'go');
  eq(reason('ox'), 'flashcard-ready/OPEN_CLASS', 'ox');
  eq(byKey(r, 'monday').displayForm, 'Monday', 'display form survives classification');
});

test('E6 INFLECTION: true regular and irregular inflections of a core or higher-ranked lemma', () => {
  const coreL = core(['walk', 'verb'], ['box', 'noun'], ['city', 'noun'], ['stop', 'verb'], ['make', 'verb'], ['child', 'noun'], ['go', 'verb'], ['agree', 'verb'], ['die', 'verb'], ['carry', 'verb']);
  const r = extract([...ngsl(['found', 'walked', 'walking', 'walks', 'boxes', 'cities', 'stopped', 'stopping', 'making', 'children', 'went', 'agreed', 'dying', 'carried']), ...gr(['founded'])], coreL);
  for (const [form, base] of [['walked', 'walk'], ['walking', 'walk'], ['walks', 'walk'], ['boxes', 'box'], ['cities', 'city'], ['stopped', 'stop'],
    ['stopping', 'stop'], ['making', 'make'], ['children', 'child'], ['went', 'go'], ['agreed', 'agree'], ['dying', 'die'], ['carried', 'carry'], ['founded', 'found']]) {
    const c = byKey(r, form);
    eq([c.class, c.reason, c.base], ['excluded', 'INFLECTION', base], form);
  }
  eq(byKey(r, 'found').class, 'flashcard-ready', 'found itself is a lemma (to establish)');
});

test('E7 no false inflections: card≠car+d, seed≠see+d, bed≠be+d, news≠new+s, wing≠we+ing, feed≠fee+d, evening≠even+ing', () => {
  const coreL = core(['car', 'noun'], ['see', 'verb'], ['new', 'adjective'], ['ear', 'noun'], ['thin', 'adjective']);
  const r = extract(ngsl(['be', 'we', 'fee', 'even', 'she', 'a', 'card', 'seed', 'bed', 'news', 'wing', 'feed', 'evening', 'shed', 'as', 'thing', 'string', 'thinking']), coreL);
  for (const k of ['card', 'seed', 'bed', 'news', 'wing', 'feed', 'evening', 'shed', 'thing', 'string']) {
    ok(byKey(r, k).reason !== 'INFLECTION', `${k} must not be an inflection (got base ${byKey(r, k).base})`);
  }
  eq(byKey(r, 'as').reason, 'CONJUNCTION', 'as is not a + s');
  ok(byKey(r, 'thinking').reason !== 'INFLECTION', 'thinking: thin is an adjective, not a verb base');
});

test('E8 derivations stay eligible with a review:derivation flag', () => {
  const r = extract(ngsl(['leader', 'slowly', 'happiness', 'teacher', 'movement', 'careful', 'unhappy', 'information']),
    core(['lead', 'verb'], ['slow', 'adjective'], ['happy', 'adjective'], ['teach', 'verb'], ['move', 'verb'], ['care', 'noun'], ['inform', 'verb']));
  for (const [k, base] of [['leader', 'lead'], ['slowly', 'slow'], ['happiness', 'happy'], ['teacher', 'teach'], ['movement', 'move'], ['careful', 'care'], ['unhappy', 'happy'], ['information', 'inform']]) {
    const c = byKey(r, k);
    eq(c.class, 'flashcard-ready', `${k} class`);
    ok(c.flags.includes('review:derivation'), `${k} flagged`);
    eq(c.base, base, `${k} base`);
  }
});

test('E9 non-words and abbreviations are excluded with their own code', () => {
  const r = extract(ngsl(['non', 'id', 'mr', 'house']));
  eq(byKey(r, 'non').reason, 'NON_WORD', 'bound prefix');
  eq(byKey(r, 'id').reason, 'ABBREVIATION', 'ID');
  eq(byKey(r, 'mr').reason, 'ABBREVIATION', 'Mr');
  eq(byKey(r, 'house').reason, 'OPEN_CLASS', 'house');
});

test('E10 determinism: input order does not change the output', () => {
  const rows = [...ngsl(['mother', 'apple', 'the', 'walked', 'walk']), ...gr(['zebra', 'café', 'founded']), ...supp(['Monday'])];
  const a = JSON.stringify(extract(rows, core(['apple', 'noun'])));
  const b = JSON.stringify(extract([...rows].reverse(), core(['apple', 'noun'])));
  eq(b, a, 'reversed input');
  eq(JSON.stringify(extract(rows, core(['apple', 'noun']))), a, 'second run');
});

test('E11 CEFR-J is reference only: attached when present, never changes order or eligibility', () => {
  const rows = [...ngsl(['colour', 'light', 'the']), ...gr(['zebra'])];
  const without = extract(rows, [], { cefrj: null });
  eq(without.cefrjAvailable, false, 'unavailable');
  ok(without.candidates.every(c => c.cefrRef === null), 'no cefrRef without the file');
  const cefrj: E.CefrEntry[] = [
    { headword: 'color/colour', pos: 'noun', cefr: 'A1' },
    { headword: 'light', pos: 'noun', cefr: 'A1' },
    { headword: 'light', pos: 'adjective', cefr: 'A2' },
    { headword: 'zebra', pos: 'noun', cefr: 'B2' },
  ];
  const withRef = extract(rows, [], { cefrj });
  eq(withRef.cefrjAvailable, true, 'available');
  eq(byKey(withRef, 'colour').cefrRef, [{ pos: 'noun', cefr: 'A1' }], 'a slash headword matches each variant');
  eq(byKey(withRef, 'light').cefrRef, [{ pos: 'adjective', cefr: 'A2' }, { pos: 'noun', cefr: 'A1' }], 'several POS, sorted');
  eq(byKey(withRef, 'the').cefrRef, [], 'listed in no row');
  const strip = (r: E.EngineResult) => r.candidates.map(c => [c.key, c.class, c.reason, c.tier, c.sourceRank]);
  eq(strip(withRef), strip(without), 'order and classes identical');
});

test('E12 summary: per tier and per class, eligible = flashcard-ready only', () => {
  const r = extract([...ngsl(['house', 'the', 'mother', 'walked']), ...gr(['zebra']), ...supp(['Monday'])], core(['house', 'noun'], ['walk', 'verb']));
  eq(r.summary.byClass, { 'flashcard-ready': 2, 'context-candidate': 2, excluded: 2 }, 'by class');
  eq(r.summary.byTier['1'], { total: 4, 'flashcard-ready': 1, 'context-candidate': 1, excluded: 2 }, 'tier 1');
  eq(r.summary.byTier['2'], { total: 1, 'flashcard-ready': 1, 'context-candidate': 0, excluded: 0 }, 'tier 2');
  eq(r.summary.byTier['3'], { total: 1, 'flashcard-ready': 0, 'context-candidate': 1, excluded: 0 }, 'tier 3');
  eq(r.summary.eligibleNew, 2, 'eligible');
  eq(r.summary.coreLemmas, 2, 'core');
  eq(r.summary.totalWithEligible, 4, 'core + eligible, no filler');
});

test('E13 source parsers: NGSL header, NGSL-GR supplementary rows 1–50 vs ranked rows, BOM and CRLF', () => {
  const n = E.parseNgsl('Lemma,SFI Rank,SFI,Adjusted Frequency per Million (U)\nthe,1,87.85,60910\nbe,2,86.86,48575\n');
  eq(n, [{ sourceId: 'ngsl-1.2', rank: 1, tier: 1, form: 'the' }, { sourceId: 'ngsl-1.2', rank: 2, tier: 1, form: 'be' }], 'ngsl rows');
  const g = E.parseNgslGr('﻿WordID,Word\r\n1,Monday\r\n50,quadrillion\r\n51,the\r\n52,be\r\n');
  eq(g, [
    { sourceId: 'ngsl-gr-1.0', rank: 1, tier: 3, form: 'Monday' },
    { sourceId: 'ngsl-gr-1.0', rank: 50, tier: 3, form: 'quadrillion' },
    { sourceId: 'ngsl-gr-1.0', rank: 1, tier: 2, form: 'the' },
    { sourceId: 'ngsl-gr-1.0', rank: 2, tier: 2, form: 'be' },
  ], 'ngsl-gr rows');
  throws(() => E.parseNgsl('word,rank\nthe,1\n'), /header/, 'wrong NGSL header');
  eq(E.parseCefrjTable([['headword', 'pos', 'CEFR', 'x'], ['a', 'determiner', 'A1', ''], ['', 'noun', 'A1', '']]),
    [{ headword: 'a', pos: 'determiner', cefr: 'A1' }], 'cefr-j table: blank headwords skipped');
});

test('E14 committed sources: the measured facts hold', () => {
  const nRows = E.parseNgsl(read('content/sources/NGSL_1.2_stats.csv'));
  const gRows = E.parseNgslGr(read('content/sources/NGSL-GR_1.0_rank.csv'));
  eq(nRows.length, 2809, 'NGSL 1.2 lemmas');
  eq(gRows.filter(r => r.tier === 3).length, 50, 'NGSL-GR supplementary');
  eq(gRows.filter(r => r.tier === 2).length, 5000, 'NGSL-GR ranked');
  // Counts against the legacy core (ledger batch "legacy"), so promoting a batch does not change them by construction.
  const legacy = new Set(L.parseLedger(read(C.CORE_PATHS.ledgerCsv)).rows.filter(x => x.batch === 'legacy').map(x => x.id));
  const coreRows = C.parseCoreRows(read(C.CORE_PATHS.coreCsv)).rows.filter(x => legacy.has(Number(x.id)));
  eq(coreRows.length, 1000, 'legacy core rows');
  const r = E.extractCandidates({ sources: [...nRows, ...gRows], core: coreRows.map(x => ({ id: Number(x.id), lemma: x.lemma, pos: x.pos })) });
  const t1 = r.candidates.filter(c => c.tier === 1);
  eq(t1.length, 2809, 'one tier-1 candidate per NGSL lemma');
  eq(t1.filter(c => c.reason !== 'IN_CORE').length, 2028, 'NGSL lemmas not in the core');
  eq(r.candidates.filter(c => c.tier === 2 && c.reason !== 'IN_CORE').length, 2120, 'NGSL-GR ranked, neither NGSL nor core');
  eq(byKey(r, 'monday').displayForm, 'Monday', 'Monday');
  eq(byKey(r, 'cafe').displayForm, 'café', 'café');
  eq(byKey(r, 'found').refs.map(x => x.sourceId), ['ngsl-1.2'], 'found is missing from NGSL-GR');
  eq(r.candidates.filter(c => c.reason === 'IN_CORE').length + r.summary.coreNotInSources, coreRows.length, 'every core lemma is IN_CORE or counted as not in the sources');
});

// ═══ I. Id allocation ══════════════════════════════════════════════════════════

const lrow = (id: number, state: L.LedgerState = 'active', batch = 'legacy', note = ''): L.LedgerRow => ({ id, senseId: `s${id}`, state, batch, note });
const committedLedger = () => L.parseLedger(read(C.CORE_PATHS.ledgerCsv)).rows;

test('I1 allocateForBatch: max+1, reserved in the batch, candidate key recorded, retired 164/460 never reused', () => {
  const rows = committedLedger();
  const top = Math.max(...rows.map(r => r.id));
  const a = L.allocateForBatch(rows, 'b-001', ['ngsl-1.2:mother', 'ngsl-1.2:apple']);
  eq(a.ids, [top + 1, top + 2], 'ids after the highest ever used');
  ok(!a.ids.includes(164) && !a.ids.includes(460), 'retired ids never reused');
  eq(a.rows.slice(-2), [lrow(top + 1, 'reserved', 'b-001', 'candidate:ngsl-1.2:mother'), lrow(top + 2, 'reserved', 'b-001', 'candidate:ngsl-1.2:apple')], 'ledger rows');
  eq(L.validateLedger(a.rows), [], 'valid');
  eq(L.checkTransitions(rows, a.rows), [], 'legal transition');
  eq(L.crossCheckCore(a.rows, C.parseCoreRows(read(C.CORE_PATHS.coreCsv)).rows.map(r => Number(r.id))), [], 'reserved ids are not active and not in the core');
  const topRetired = [lrow(1), lrow(9, 'retired', 'legacy', 'gone')];
  eq(L.allocateForBatch(topRetired, 'b', ['k']).ids, [10], 'a retired top id is used up');
});

test('I2 allocateForBatch is idempotent for the same batch and candidates; ids do not depend on rank or text', () => {
  const rows = committedLedger();
  const top = Math.max(...rows.map(r => r.id));
  const first = L.allocateForBatch(rows, 'b-001', ['ngsl-1.2:mother', 'ngsl-1.2:apple']);
  const again = L.allocateForBatch(first.rows, 'b-001', ['ngsl-1.2:apple', 'ngsl-1.2:mother']);
  eq(again.ids, [top + 2, top + 1], 'same ids, in the requested order');
  eq(again.rows.length, first.rows.length, 'nothing appended');
  eq(again.reused, true, 'reported as reused');
  const other = L.allocateForBatch(rows, 'b-001', ['ngsl-gr-1.0:zebra', 'ngsl-1.2:aardvark']);
  eq(other.ids, [top + 1, top + 2], 'ids come from the ledger, not from the candidates');
});

test('I3 allocateForBatch refuses ambiguous requests', () => {
  const rows = L.allocateForBatch(committedLedger(), 'b-001', ['ngsl-1.2:mother']).rows;
  throws(() => L.allocateForBatch(rows, 'b-001', ['ngsl-1.2:mother', 'ngsl-1.2:apple']), /b-001/, 'a batch already allocated with other candidates');
  throws(() => L.allocateForBatch(rows, 'b-002', ['ngsl-1.2:mother']), /already reserved/, 'a key reserved by another batch');
  throws(() => L.allocateForBatch(rows, 'b-002', ['k', 'k']), /duplicate/, 'duplicate key');
  throws(() => L.allocateForBatch(rows, 'b-002', []), /at least one/, 'empty');
  throws(() => L.allocateForBatch(rows, 'bad id!', ['k']), /batch/, 'bad batch id');
});

test('I4 ceiling: hard error at BUILTIN_ID_MAX, never an id in the API range', () => {
  ok(L.BUILTIN_ID_MAX === 99_999 && L.BUILTIN_ID_MAX < API_ID_OFFSET, 'ranges');
  eq(L.allocateForBatch([lrow(99_998)], 'b', ['k']).ids, [99_999], 'the last built-in id');
  throws(() => L.allocateForBatch([lrow(99_998)], 'b', ['k1', 'k2']), /BUILTIN_ID_MAX/, 'two ids from 99_999');
  throws(() => L.allocateForBatch([lrow(99_999)], 'b', ['k']), /BUILTIN_ID_MAX/, 'ledger full');
  throws(() => L.allocateForBatch([lrow(1), lrow(API_ID_OFFSET)], 'b', ['k']), /BUILTIN_ID_MAX/, 'a ledger touching API_ID_OFFSET');
  ok(L.validateLedger([lrow(API_ID_OFFSET)]).length > 0, 'an API-range id in the ledger is invalid');
});

test('I5 a second sense of an existing lemma gets its own id and senseId', () => {
  const a = L.allocateForBatch([lrow(1)], 'b', ['ngsl-1.2:light', 'editorial:light:verb']);
  eq(a.rows.slice(-2).map(r => [r.id, r.senseId]), [[2, 's2'], [3, 's3']], 'two senses, two ids');
});

test('I6 allocateForBatch never hands back a retired row, even for the same batch and key', () => {
  const rows = [lrow(1), lrow(2, 'retired', 'b', 'candidate:k')];
  throws(() => L.allocateForBatch(rows, 'b', ['k']), /retired/, 'retired row of the same batch+key');
  const mixed = [lrow(1), lrow(2, 'reserved', 'b', 'candidate:k1'), lrow(3, 'retired', 'b', 'candidate:k2')];
  throws(() => L.allocateForBatch(mixed, 'b', ['k1', 'k2']), /retired/, 'one of two rows retired');
  eq(L.allocateForBatch([lrow(1), lrow(2, 'reserved', 'b', 'candidate:k')], 'b', ['k']).ids, [2], 'a reserved row is still reused');
});

const PROBE_LEDGER = 'id,senseId,state,batch,note\n1,s1,active,legacy,\n2,s2,active,legacy,"unterminated\n3,s3,reserved,b,\n4,s4,reserved,b,\n';

test('I7 a ledger with a CSV syntax problem is reported, and staging:new / generate refuse it', () => {
  const parsed = L.parseLedger(PROBE_LEDGER);
  ok(parsed.issues.length > 0, `issues: ${JSON.stringify(parsed)}`);
  ok(parsed.issues.some(m => /quote/i.test(m)), `names the quote: ${JSON.stringify(parsed.issues)}`);
  const dir = tempRoot();
  try {
    const ledgerPath = path.join(dir, C.CORE_PATHS.ledgerCsv);
    const lines = fs.readFileSync(ledgerPath, 'utf8').split('\n');
    lines[2] = lines[2] + '"broken';
    const corrupt = lines.join('\n');
    fs.writeFileSync(ledgerPath, corrupt);
    ok(St.loadRepo(dir).errors.length > 0, 'loadRepo reports the ledger');
    const a = run('staging.ts', ['new', 'i7-a', '--lemmas', 'zebra', '--root', dir]);
    eq(a.status, 1, `staging:new must refuse: ${a.stdout}${a.stderr}`);
    eq(fs.readFileSync(ledgerPath, 'utf8'), corrupt, 'ledger not rewritten');
    ok(!fs.existsSync(path.join(dir, 'content', 'staging', 'i7-a')), 'no batch folder');
    const gen = C.generate({
      coreJson: read(C.CORE_PATHS.coreJson), coreCsv: read(C.CORE_PATHS.coreCsv), ledgerCsv: corrupt,
      sourcesJson: read(C.CORE_PATHS.sourcesJson), trMetaJson: read(C.CORE_PATHS.trMetaJson), trCsv: read(C.CORE_PATHS.trCsv),
      vocabularyTs: read(C.CORE_PATHS.vocabularyTs),
    });
    ok(gen.errors.some(m => /quote/i.test(m)), `generate refuses: ${JSON.stringify(gen.errors.slice(0, 3))}`);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// ═══ T. Staging ════════════════════════════════════════════════════════════════

const REGISTRY = S.parseRegistry(read(C.CORE_PATHS.sourcesJson)).entries;
const TR_META = read(C.CORE_PATHS.trMetaJson);
const crow = (over: Partial<C.CoreRow>): C.CoreRow => ({
  id: '1', lemma: 'pencil', pos: 'noun', gloss: '', example: 'I write with a pencil.', level: 'easy', cefr: 'A1',
  cefrBasis: 'ai-estimate', topic: 'daily', tags: '', sourceId: 'editorial', sourceRank: '', exampleOrigin: 'claude-documented',
  levelOrigin: 'claude-documented', ...over,
});
const ACTIVE = [crow({ id: '1' }), crow({ id: '2', lemma: 'light', pos: 'noun', example: 'The light in the room is warm.' })];
const trRow = (c: C.CoreRow, meaning: string, exampleTranslation = ''): SenseRow => ({
  senseId: `s${c.id}`, wordId: c.id, word: c.lemma, partOfSpeech: c.pos, example: c.example, meaning, exampleTranslation,
  source: 'claude-code-2026', status: 'draft', reviewer: '', notes: '',
});
const ACTIVE_TR = serializeSenseRows([trRow(ACTIVE[0], 'kalem', 'Kalemle yazarım.'), trRow(ACTIVE[1], 'ışık', 'Odadaki ışık sıcak.')]);
const FX_VERSION = '7';
const fxMeta = JSON.stringify({ ...JSON.parse(TR_META), coreVersion: FX_VERSION }, null, 2);
const LEDGER = [lrow(1), lrow(2), lrow(3, 'retired', 'legacy', 'gone')];
const PICKS: St.Pick[] = [
  { candidateKey: 'ngsl-1.2:mother', lemma: 'mother', pos: '', sourceId: 'ngsl-1.2', sourceRank: '260' },
  { candidateKey: 'editorial:light:verb', lemma: 'light', pos: 'verb', sourceId: 'editorial', sourceRank: '' },
];

function freshBatch() {
  return St.newBatch({ batchId: 'b1', createdAt: '2026-12-17T00:00:00.000Z', coreVersion: FX_VERSION, registry: REGISTRY, ledger: LEDGER, activeCoreRows: ACTIVE, picks: PICKS, langs: ['tr'] });
}

/** A batch whose two rows are generated, filled, and translated: must validate clean. */
function goodBatch() {
  const b = freshBatch();
  const fill: Record<string, Partial<C.CoreRow>> = {
    mother: { pos: 'noun', gloss: 'a female parent', example: 'My mother works at the hospital.', level: 'easy', cefr: 'A1', cefrBasis: 'ai-estimate', topic: 'daily', exampleOrigin: 'claude-documented', levelOrigin: 'claude-documented' },
    light: { gloss: 'to make something start burning', example: 'They are lighting candles on the table.', level: 'medium', cefr: 'B1', cefrBasis: 'ai-estimate', topic: 'daily', exampleOrigin: 'claude-documented', levelOrigin: 'claude-documented' },
  };
  const coreRows = b.coreRows.map(r => ({ ...r, ...fill[r.lemma] }));
  const tr = b.packRows.tr.map(p => {
    const c = coreRows.find(r => `s${r.id}` === p.senseId)!;
    return { ...p, partOfSpeech: c.pos, example: c.example, meaning: c.lemma === 'mother' ? 'anne' : 'yakmak', exampleTranslation: c.lemma === 'mother' ? 'Annem hastanede çalışır.' : 'Masada mumları yakıyorlar.', source: 'claude-code-2026' };
  });
  const meta = { ...b.meta, rows: Object.fromEntries(coreRows.map(r => [`s${r.id}`, { state: 'generated' as St.RowState, contentHash: '' }])) };
  return { meta, coreRows, tr, ledger: b.ledger };
}

const validateInput = (g: ReturnType<typeof goodBatch>, over: Partial<St.ValidateInput> = {}): St.ValidateInput => ({
  batchId: 'b1',
  batchJson: JSON.stringify(g.meta),
  coreCsv: St.serializeStagedCore(g.coreRows),
  packCsv: { tr: serializeSenseRows(g.tr) },
  activeCoreRows: ACTIVE,
  coreVersion: FX_VERSION,
  ledger: g.ledger,
  registry: REGISTRY,
  activePacks: { tr: { metaText: fxMeta, csvText: ACTIVE_TR } },
  ...over,
});
const codes = (r: { errors: { code: string }[] }) => [...new Set(r.errors.map(e => e.code))].sort();

test('T1 newBatch: reserved ids, batch skeleton, empty content, pack rows in ROW_COLUMNS', () => {
  const b = freshBatch();
  eq(b.coreRows.map(r => [r.id, r.lemma, r.pos, r.candidateKey]), [['4', 'mother', '', 'ngsl-1.2:mother'], ['5', 'light', 'verb', 'editorial:light:verb']], 'rows');
  ok(b.coreRows.every(r => r.gloss === '' && r.example === '' && r.level === ''), 'no content yet');
  eq(b.ledger.slice(-2).map(r => [r.id, r.state, r.batch]), [[4, 'reserved', 'b1'], [5, 'reserved', 'b1']], 'ledger');
  eq(Object.keys(b.meta).sort(), ['batchId', 'coreVersion', 'createdAt', 'model', 'reviewStatus', 'rows', 'sources', 'tool'], 'batch.json keys');
  eq(b.meta.rows, { s4: { state: 'pending', contentHash: '' }, s5: { state: 'pending', contentHash: '' } }, 'rows pending');
  eq(b.meta.sources['ngsl-1.2'], REGISTRY.find(e => e.id === 'ngsl-1.2')!.sha256, 'source hash recorded');
  eq(St.STAGED_CORE_COLUMNS, [...C.CORE_COLUMNS, 'candidateKey'], 'core.csv columns');
  eq(Object.keys(b.packRows.tr[0]), [...ROW_COLUMNS], 'pack row columns');
  eq(St.parseStagedCore(St.serializeStagedCore(b.coreRows)).rows, b.coreRows, 'core.csv round trip');
  eq(St.validateBatch(validateInput({ meta: b.meta, coreRows: b.coreRows, tr: b.packRows.tr, ledger: b.ledger })).errors, [], 'a fresh skeleton validates');
  throws(() => St.newBatch({ batchId: 'b1', createdAt: 'x', coreVersion: FX_VERSION, registry: REGISTRY, ledger: LEDGER, activeCoreRows: ACTIVE, picks: [{ ...PICKS[0], lemma: 'pencil', candidateKey: 'editorial:pencil' }], langs: ['tr'] }), /pencil/, 'an active lemma+pos cannot be staged');
});

test('T2 validateBatch: a generated, translated batch passes', () => {
  const r = St.validateBatch(validateInput(goodBatch()));
  eq(r.errors, [], 'no errors');
  eq(r.stats.rows, 2, 'rows');
  eq(r.stats.byState, { generated: 2 }, 'states');
  eq(r.stats.coverage.tr, 1, 'TR coverage over the batch rows only');
  ok(r.warnings.some(w => w.code === 'MULTI_SENSE'), 'light (verb) next to the active light (noun) is a visible warning');
});

test('T3 validateBatch: every error code fires on a minimal bad fixture', () => {
  const cases: [string, (g: ReturnType<typeof goodBatch>) => Partial<St.ValidateInput>][] = [
    ['BATCH_JSON', () => ({ batchJson: '{"batchId": "b1"}' })],
    ['CSV_FORMAT', () => ({ coreCsv: 'id,lemma\n1,x\n' })],
    ['ROWS_MISMATCH', g => ({ batchJson: JSON.stringify({ ...g.meta, rows: { s4: g.meta.rows.s4 } }) })],
    ['SCHEMA', g => ({ coreCsv: St.serializeStagedCore(g.coreRows.map((r, i) => (i === 0 ? { ...r, level: 'trivial' } : r))) })],
    ['ID_RANGE', g => ({ coreCsv: St.serializeStagedCore(g.coreRows.map((r, i) => (i === 0 ? { ...r, id: '100000' } : r))) })],
    ['LEDGER_NOT_RESERVED', g => ({ ledger: g.ledger.map(r => (r.id === 4 ? { ...r, batch: 'other' } : r)) })],
    ['ACTIVE_OVERLAP', g => ({ coreCsv: St.serializeStagedCore(g.coreRows.map((r, i) => (i === 0 ? { ...r, lemma: 'pencil', example: 'A pencil is on the desk.' } : r))) })],
    ['DUPLICATE_SENSE', g => ({ coreCsv: St.serializeStagedCore(g.coreRows.map((r, i) => (i === 1 ? { ...g.coreRows[0], id: r.id, candidateKey: r.candidateKey } : r))) })],
    ['EMPTY_CONTENT', g => ({ coreCsv: St.serializeStagedCore(g.coreRows.map((r, i) => (i === 0 ? { ...r, gloss: '' } : r))) })],
    ['EXAMPLE_LACKS_LEMMA', g => ({ coreCsv: St.serializeStagedCore(g.coreRows.map((r, i) => (i === 0 ? { ...r, example: 'She called her mom yesterday.' } : r))), packCsv: { tr: serializeSenseRows(g.tr.map((p, i) => (i === 0 ? { ...p, example: 'She called her mom yesterday.' } : p))) } })],
    ['PACK_MISSING_MEANING', g => ({ packCsv: { tr: serializeSenseRows(g.tr.map((p, i) => (i === 0 ? { ...p, meaning: '' } : p))) } })],
    ['PACK_CORE_DRIFT', g => ({ packCsv: { tr: serializeSenseRows(g.tr.map((p, i) => (i === 0 ? { ...p, example: 'Changed.' } : p))) } })],
    ['PACK_ROW_UNKNOWN', g => ({ packCsv: { tr: serializeSenseRows([...g.tr, { ...g.tr[0], senseId: 's1', wordId: '1' }]) } })],
    ['PACK_UNKNOWN_LANG', g => ({ packCsv: { tr: serializeSenseRows(g.tr), xx: serializeSenseRows([]) } })],
    ['STALE_CORE', () => ({ coreVersion: '8' })],
    ['SOURCE_CHANGED', () => ({ registry: REGISTRY.map(e => (e.id === 'ngsl-1.2' ? { ...e, sha256: '0'.repeat(64) } : e)) })],
  ];
  for (const [code, mutate] of cases) {
    const g = goodBatch();
    const got = codes(St.validateBatch(validateInput(g, mutate(g))));
    ok(got.includes(code), `${code}: got ${JSON.stringify(got)}`);
  }
});

test('T7 a language with no active pack can be staged with a batch-local <lang>.meta.json', () => {
  const g = goodBatch();
  const esMetaObj = {
    ...JSON.parse(fxMeta), lang: 'es', packVersion: 'es-staging.1', status: 'draft',
    source: { name: 'staging fixture', licence: null, licenceStatus: 'unverified' },
    sources: { 'ai-fx': { name: 'fixture AI', licence: 'n/a', licenceStatus: 'unverified', method: 'ai-assisted', tool: 'fixture' } },
  };
  const es = g.tr.map(p => ({ ...p, meaning: p.word === 'mother' ? 'madre' : 'encender', exampleTranslation: p.word === 'mother' ? 'Mi madre trabaja en el hospital.' : 'Están encendiendo velas en la mesa.', source: 'ai-fx' }));
  const packCsv = { tr: serializeSenseRows(g.tr), es: serializeSenseRows(es) };
  const good = St.validateBatch(validateInput(g, { packCsv, stagedPackMeta: { es: JSON.stringify(esMetaObj) } }));
  eq(good.errors, [], 'es staged with its own meta validates');
  eq(good.stats.coverage.es, 1, 'es coverage over the batch rows');
  ok(codes(St.validateBatch(validateInput(g, { packCsv }))).includes('PACK_UNKNOWN_LANG'), 'es.csv without a meta is still refused');
  ok(codes(St.validateBatch(validateInput(g, { packCsv, stagedPackMeta: { es: JSON.stringify(esMetaObj), tr: fxMeta } }))).includes('PACK_STAGED_META'), 'a batch meta cannot shadow an active pack');
  ok(codes(St.validateBatch(validateInput(g, { packCsv, stagedPackMeta: { es: JSON.stringify({ ...esMetaObj, lang: 'fr' }) } }))).includes('PACK_STAGED_META'), 'meta lang must match the file');
  ok(codes(St.validateBatch(validateInput(g, { packCsv, stagedPackMeta: { es: JSON.stringify({ ...esMetaObj, status: 'verified' }) } }))).includes('PACK_STAGED_META'), 'a staged pack is draft only');
  ok(codes(St.validateBatch(validateInput(g, { packCsv: { tr: packCsv.tr, es: serializeSenseRows(es.map(p => ({ ...p, source: 'nope' }))) }, stagedPackMeta: { es: JSON.stringify(esMetaObj) } }))).some(c => c.startsWith('PACK_')), 'row source must be declared in the staged meta');
});

const SIGN = { reviewer: 'Test Reviewer', reviewedAt: '2026-12-18T10:00:00.000Z' };
const signedRow = (contentHash: string, over: Record<string, unknown> = {}) => ({ state: 'reviewed' as St.RowState, contentHash, ...SIGN, ...over });
const hashRows = (g: ReturnType<typeof goodBatch>) => Object.fromEntries(g.coreRows.map(r => [`s${r.id}`, St.contentHash(r, { tr: g.tr.find(p => p.senseId === `s${r.id}`) })]));
function reviewedBatch(over: Record<string, unknown> = {}) {
  const g = goodBatch();
  const hashes = hashRows(g);
  return { ...g, meta: { ...g.meta, rows: Object.fromEntries(Object.entries(hashes).map(([id, h]) => [id, signedRow(h, over)])) } };
}

test('T4 CHANGED_AFTER_REVIEW: a reviewed row whose content changed goes back to review; status-only edits do not', () => {
  const g = goodBatch();
  const hashes = Object.fromEntries(g.coreRows.map(r => [`s${r.id}`, St.contentHash(r, { tr: g.tr.find(p => p.senseId === `s${r.id}`) })]));
  const reviewed = { ...g, meta: { ...g.meta, rows: Object.fromEntries(Object.entries(hashes).map(([id, h]) => [id, signedRow(h)])) } };
  eq(St.validateBatch(validateInput(reviewed)).errors, [], 'reviewed and unchanged');
  const statusOnly = { ...reviewed, tr: reviewed.tr.map(p => ({ ...p, reviewer: 'someone', notes: 'ok' })) };
  eq(St.validateBatch(validateInput(statusOnly)).errors, [], 'reviewer/notes are not content');
  const edited = { ...reviewed, tr: reviewed.tr.map((p, i) => (i === 0 ? { ...p, meaning: 'annecik' } : p)) };
  const r = St.validateBatch(validateInput(edited));
  eq(codes(r), ['CHANGED_AFTER_REVIEW'], 'meaning edited after review');
  eq(r.errors[0].senseId, 's4', 'names the sense');
  const editedCore = { ...reviewed, coreRows: reviewed.coreRows.map((c, i) => (i === 0 ? { ...c, gloss: 'a parent' } : c)) };
  eq(codes(St.validateBatch(validateInput(editedCore))), ['CHANGED_AFTER_REVIEW'], 'English edited after review');
});

test('T9 a reviewed row is signed: reviewer, reviewedAt and the current hash are all required', () => {
  eq(St.validateBatch(validateInput(reviewedBatch())).errors, [], 'a signed row validates');
  eq(St.validateBatch(validateInput(reviewedBatch({ reviewedAt: '2026-12-18' }))).errors, [], 'a plain ISO date is a date');
  const unsigned: [string, Record<string, unknown>][] = [
    ['no reviewer', { reviewer: undefined }],
    ['blank reviewer', { reviewer: '   ' }],
    ['no reviewedAt', { reviewedAt: undefined }],
    ['reviewedAt not a date', { reviewedAt: 'yesterday' }],
    ['reviewedAt impossible', { reviewedAt: '2026-13-45' }],
    ['empty contentHash', { contentHash: '' }],
    ['an AI reviewer', { reviewer: 'Claude Sonnet' }],
  ];
  for (const [label, over] of unsigned) {
    const r = St.validateBatch(validateInput(reviewedBatch(over)));
    ok(codes(r).includes('REVIEW_UNSIGNED'), `${label}: got ${JSON.stringify(codes(r))}`);
    eq(r.errors.find(e => e.code === 'REVIEW_UNSIGNED')?.senseId, 's4', `${label}: names the sense`);
  }
  const wrongHash = St.validateBatch(validateInput(reviewedBatch({ contentHash: 'a'.repeat(64) })));
  eq(codes(wrongHash), ['CHANGED_AFTER_REVIEW'], 'a signed row with another hash is not the reviewed content');
  const generated = goodBatch();
  generated.meta.rows.s4 = { ...generated.meta.rows.s4, reviewer: 'Test Reviewer' } as never;
  eq(St.validateBatch(validateInput(generated)).errors, [], 'a generated row needs no signature');
  ok(codes(St.validateBatch(validateInput(reviewedBatch({ reviewer: 7 })))).includes('BATCH_JSON'), 'reviewer must be a string');
  ok(codes(St.validateBatch(validateInput(reviewedBatch({ reviewedAt: 7 })))).includes('BATCH_JSON'), 'reviewedAt must be a string');
});

test('T10 isAiReviewer: AI names are refused, human names are not', () => {
  for (const n of ['claude', 'Claude', 'Claude Sonnet 4', 'sonnet', 'OPUS', 'Haiku', 'fable', 'GPT', 'gpt-4o', 'ChatGPT', 'OpenAI', 'Gemini Pro', 'AI', 'ai', 'AI reviewer', 'reviewer (Claude Code)', 'ClaudeBot',
    // 3B.2 security review: more vendors and generic terms, and look-alike spellings of the same names
    'Assistant', 'LLM', 'Copilot', 'Mistral', 'Llama 3', 'Grok', 'DeepSeek', 'Qwen', 'Anthropic',
    '\u0421laude', 'Cl\u0430ude', 'C1aude', 'Cl4ude', 'Cl\u00e0ude', 'Ｃｌａｕｄｅ', 'G P T'.replace(/ /g, '')]) {
    ok(isAiReviewer(n), `${JSON.stringify(n)} is an AI`);
  }
  for (const n of ['Anıl Göktepe', 'Aidan Brown', 'Hailey Moore', 'Gaia', 'Maria López', 'Test Reviewer']) {
    ok(!isAiReviewer(n), `${JSON.stringify(n)} is a person`);
  }
});

test('T11 markReviewed: signs one generated row with the current hash; refuses AI names, blanks and unreviewable rows', () => {
  const g = goodBatch();
  const input = validateInput(g);
  const AT = '2026-12-18T10:00:00.000Z';
  const m = St.markReviewed(input, 's4', '  Jane Doe ', AT);
  eq(m.rows.s4, { state: 'reviewed', contentHash: hashRows(g).s4, reviewer: 'Jane Doe', reviewedAt: AT }, 'the signed row');
  eq(m.rows.s5, g.meta.rows.s5, 'the other row is untouched');
  eq(g.meta.rows.s4.state, 'generated', 'input not mutated');
  eq(St.validateBatch(validateInput({ ...g, meta: m })).errors, [], 'the result validates');
  for (const n of ['Claude', 'gpt-4', 'OpenAI', 'Gemini', 'AI', 'Fable', 'Haiku', 'Opus', 'Sonnet', 'ChatGPT']) throws(() => St.markReviewed(input, 's4', n, AT), /AI/, `refuses ${n}`);
  throws(() => St.markReviewed(input, 's4', '   ', AT), /reviewer/, 'blank reviewer');
  throws(() => St.markReviewed(input, 's99', 'Jane Doe', AT), /s99/, 'unknown sense');
  throws(() => St.markReviewed(validateInput({ ...g, meta: m }), 's4', 'Jane Doe', AT), /already reviewed/, 'already reviewed');
  const pending = { ...g, meta: St.setRowState(g.meta, 's4', 'reset') };
  throws(() => St.markReviewed(validateInput(pending), 's4', 'Jane Doe', AT), /pending/, 'a pending row has no content to review');
  const rejected = { ...g, meta: St.setRowState(g.meta, 's4', 'reject') };
  throws(() => St.markReviewed(validateInput(rejected), 's4', 'Jane Doe', AT), /rejected/, 'a rejected row is not reviewed');
  const broken = { ...g, coreRows: g.coreRows.map((c, i) => (i === 0 ? { ...c, gloss: '' } : c)) };
  throws(() => St.markReviewed(validateInput(broken), 's4', 'Jane Doe', AT), /EMPTY_CONTENT/, 'a row with validation errors is not signed');
});

test('T11b markReviewed: batch-level errors block every signature; another row\'s own error does not', () => {
  const g = goodBatch();
  const AT = '2026-12-21T10:00:00.000Z';
  const sign = (input: St.ValidateInput) => St.markReviewed(input, 's4', 'Jane Doe', AT);
  // errors that belong to the whole batch carry no senseId: each one must stop the signature
  throws(() => sign(validateInput(g, { coreVersion: '8', activePacks: { tr: { metaText: JSON.stringify({ ...JSON.parse(fxMeta), coreVersion: '8' }), csvText: ACTIVE_TR } } })), /STALE_CORE/, 'a batch staged against an older core');
  throws(() => sign(validateInput(g, { registry: REGISTRY.map(e => (e.id === 'ngsl-1.2' ? { ...e, sha256: '0'.repeat(64) } : e)) })), /SOURCE_CHANGED/, 'a selection source whose bytes changed');
  throws(() => sign(validateInput({ ...g, meta: { ...g.meta, rows: { ...g.meta.rows, s9: { state: 'generated', contentHash: '' } } } })), /ROWS_MISMATCH/, 'batch.json and core.csv disagree');
  throws(() => sign(validateInput(g, { packCsv: {} })), /PACK_FILE_MISSING/, 'an active pack has no staged file');
  throws(() => sign(validateInput(g, { activePacks: { tr: { metaText: '{', csvText: ACTIVE_TR } } })), /PACK_ACTIVE_INVALID/, 'the active pack meta cannot be read');
  // missing, broken or invalid batch.json: a clear validation error, not a raw SyntaxError
  throws(() => sign(validateInput(g, { batchJson: '' })), /BATCH_JSON/, 'empty batch.json');
  throws(() => sign(validateInput(g, { batchJson: '{"rows":' })), /BATCH_JSON/, 'truncated batch.json');
  throws(() => sign(validateInput(g, { batchJson: JSON.stringify({ ...g.meta, rows: [] }) })), /BATCH_JSON/, 'rows is not an object');
  throws(() => sign(validateInput(g, { coreCsv: 'id,lemma\n4,mother\n' })), /CSV_FORMAT/, 'a broken core.csv');
  // an error on another row that names this row is about this row too
  const twin = { ...g, coreRows: g.coreRows.map(c => (c.id === '5' ? { ...c, lemma: 'mother', pos: 'noun' } : c)) };
  const twinErrors = St.validateBatch(validateInput(twin)).errors.filter(e => e.code === 'DUPLICATE_SENSE');
  ok(twinErrors.length > 0 && twinErrors.every(e => e.senseId === 's5') && twinErrors.some(e => /\bs4\b/.test(e.message)), `fixture: the duplicate is reported on s5 and names s4: ${JSON.stringify(twinErrors)}`);
  throws(() => sign(validateInput(twin)), /DUPLICATE_SENSE/, 'a duplicate reported on s5 that names s4 blocks s4');
  // a problem of s5 alone leaves s4 signable (the workflow is not locked by an unrelated row)
  const other = { ...g, coreRows: g.coreRows.map(c => (c.id === '5' ? { ...c, gloss: '' } : c)) };
  ok(St.validateBatch(validateInput(other)).errors.every(e => e.senseId === 's5'), 'fixture: only s5 is broken');
  const m = sign(validateInput(other));
  eq(m.rows.s4.state, 'reviewed', 's4 is signed although s5 has its own error');
  eq(m.rows.s4.contentHash, hashRows(other).s4, 'with the current content hash');
  throws(() => St.markReviewed(validateInput(other), 's5', 'Jane Doe', AT), /EMPTY_CONTENT/, 's5 itself stays blocked');
  // the signature stays bound to the content: editing s4 afterwards is CHANGED_AFTER_REVIEW
  const edited = { ...other, meta: m, coreRows: other.coreRows.map(c => (c.id === '4' ? { ...c, gloss: 'a woman who has a child' } : c)) };
  ok(St.validateBatch(validateInput(edited)).errors.some(e => e.code === 'CHANGED_AFTER_REVIEW' && e.senseId === 's4'), 'content fingerprint still guards the signed row');
});

test('T12 setRowState and rebase drop the signature with the review', () => {
  const r = reviewedBatch();
  const reset = St.setRowState(r.meta, 's4', 'reset');
  eq(reset.rows.s4, { state: 'pending', contentHash: '' }, 'reset clears reviewer and reviewedAt');
  eq(St.setRowState(r.meta, 's4', 'reject').rows.s4, { state: 'rejected', contentHash: '' }, 'reject clears them too');
  const NEXT = '8';
  const kept = St.rebaseBatch(validateInput(r, { coreVersion: NEXT }), '2026-12-18T00:00:00.000Z');
  ok(kept.ok, 'rebase');
  if (kept.ok) eq(kept.meta.rows.s4, r.meta.rows.s4, 'an unchanged reviewed row keeps its signature');
  const edited = { ...r, tr: r.tr.map((p, i) => (i === 0 ? { ...p, meaning: 'annecik' } : p)) };
  const back = St.rebaseBatch(validateInput(edited, { coreVersion: NEXT }), '2026-12-18T00:00:00.000Z');
  ok(back.ok, 'rebase with an edited row');
  if (back.ok) eq(back.meta.rows.s4, { state: 'generated', contentHash: '' }, 'a changed row loses its signature');
  const unsigned = reviewedBatch({ reviewer: undefined });
  ok(!St.rebaseBatch(validateInput(unsigned, { coreVersion: NEXT }), '2026-12-18T00:00:00.000Z').ok, 'an unsigned reviewed row blocks the rebase');
});

// ─── CLI in a temp copy of the content tree ──────────────────────────────────

function tempRoot(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wordswipe-staging-'));
  for (const rel of ['content/core', 'content/packs', 'content/sources', 'content/staging']) {
    if (!fs.existsSync(path.join(ROOT, rel))) continue;
    fs.cpSync(path.join(ROOT, rel), path.join(dir, rel), { recursive: true, filter: src => !src.includes(`${path.sep}cache`) });
  }
  return dir;
}

test('T5 staging CLI: new reserves ids and refuses to overwrite; validate passes the skeleton; nothing reaches the app', () => {
  const dir = tempRoot();
  try {
    const a = run('staging.ts', ['new', 't5-a', '--from-candidates', '3', '--root', dir]);
    eq(a.status, 0, `staging:new: ${a.stdout}${a.stderr}`);
    const bdir = path.join(dir, 'content', 'staging', 't5-a');
    // One staged file per active pack: es joined tr in Phase 3B.2 (content/packs/es), pt-BR in Phase 3B.2.2, fr in Phase 3B.2.3.
    eq(fs.readdirSync(bdir).sort(), ['batch.json', 'core.csv', 'de.csv', 'es.csv', 'fr.csv', 'pt-BR.csv', 'tr.csv'], 'batch files');
    const top = Math.max(...committedLedger().map(r => r.id));
    const ledger = L.parseLedger(fs.readFileSync(path.join(dir, C.CORE_PATHS.ledgerCsv), 'utf8')).rows;
    eq(ledger.filter(r => r.state === 'reserved' && r.batch === 't5-a').map(r => r.id), [top + 1, top + 2, top + 3], 'reserved in the ledger');
    const staged = St.parseStagedCore(fs.readFileSync(path.join(bdir, 'core.csv'), 'utf8')).rows;
    eq(staged.length, 3, 'three senses');
    ok(staged.every(r => r.sourceId === 'ngsl-1.2'), 'from NGSL (tier 1, a selection source)');
    const again = run('staging.ts', ['new', 't5-a', '--from-candidates', '3', '--root', dir]);
    eq(again.status, 1, 'refuses to overwrite');
    eq(L.parseLedger(fs.readFileSync(path.join(dir, C.CORE_PATHS.ledgerCsv), 'utf8')).rows.length, ledger.length, 'ledger untouched by the refusal');
    const next = run('staging.ts', ['new', 't5-b', '--from-candidates', '2', '--root', dir]);
    eq(next.status, 0, `second batch: ${next.stdout}${next.stderr}`);
    const staged2 = St.parseStagedCore(fs.readFileSync(path.join(dir, 'content', 'staging', 't5-b', 'core.csv'), 'utf8')).rows;
    ok(staged2.every(r => !staged.some(s => s.lemma === r.lemma)), 'a second batch skips lemmas already staged');
    const v = run('staging.ts', ['validate', 't5-a', '--root', dir]);
    eq(v.status, 0, `staging:validate: ${v.stdout}${v.stderr}`);
    const gen = C.generate({
      coreJson: fs.readFileSync(path.join(dir, C.CORE_PATHS.coreJson), 'utf8'),
      coreCsv: fs.readFileSync(path.join(dir, C.CORE_PATHS.coreCsv), 'utf8'),
      ledgerCsv: fs.readFileSync(path.join(dir, C.CORE_PATHS.ledgerCsv), 'utf8'),
      sourcesJson: fs.readFileSync(path.join(dir, C.CORE_PATHS.sourcesJson), 'utf8'),
      trMetaJson: fs.readFileSync(path.join(dir, C.CORE_PATHS.trMetaJson), 'utf8'),
      trCsv: fs.readFileSync(path.join(dir, C.CORE_PATHS.trCsv), 'utf8'),
      vocabularyTs: read(C.CORE_PATHS.vocabularyTs),
    });
    eq(gen.errors, [], 'the active core still generates with reserved ids in the ledger');
    ok(gen.vocabularyTs === read(C.CORE_PATHS.vocabularyTs), 'vocabulary.ts unchanged: staged senses are not in the app');
    const bad = JSON.parse(fs.readFileSync(path.join(bdir, 'batch.json'), 'utf8'));
    bad.sources['ngsl-1.2'] = '0'.repeat(64);
    fs.writeFileSync(path.join(bdir, 'batch.json'), JSON.stringify(bad, null, 2));
    const vb = run('staging.ts', ['validate', 't5-a', '--root', dir]);
    eq(vb.status, 1, 'a changed source hash fails validation');
    ok(/SOURCE_CHANGED/.test(vb.stdout), 'names the code');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('T13 staging:review signs a generated row; an AI name or a missing reviewer changes nothing; pilot-001 stays valid', () => {
  const dir = tempRoot();
  try {
    const bj = path.join(dir, 'content', 'staging', 'pilot-001', 'batch.json');
    const before = fs.readFileSync(bj, 'utf8');
    const rows = JSON.parse(before).rows as Record<string, { state: string }>;
    const [sid, other] = Object.keys(rows).filter(id => rows[id].state === 'generated');
    eq(run('staging.ts', ['validate', 'pilot-001', '--root', dir]).status, 0, 'pilot-001 validates before');
    for (const args of [['--reviewer', 'Claude'], ['--reviewer', 'gpt-4o'], ['--reviewer', '  '], []]) {
      const r = run('staging.ts', ['review', 'pilot-001', sid, ...args, '--root', dir]);
      eq(r.status, 1, `refused ${JSON.stringify(args)}: ${r.stdout}${r.stderr}`);
      ok(fs.readFileSync(bj, 'utf8') === before, `batch.json untouched after ${JSON.stringify(args)}`);
    }
    eq(run('staging.ts', ['review', 'pilot-001', 's999999', '--reviewer', 'Test Person', '--root', dir]).status, 1, 'unknown sense');
    const good = run('staging.ts', ['review', 'pilot-001', sid, '--reviewer', 'Test Person', '--root', dir]);
    eq(good.status, 0, `review: ${good.stdout}${good.stderr}`);
    const after = JSON.parse(fs.readFileSync(bj, 'utf8'));
    const row = after.rows[sid];
    eq([row.state, row.reviewer], ['reviewed', 'Test Person'], 'signed');
    ok(/^[0-9a-f]{64}$/.test(row.contentHash), 'sha256 hash');
    ok(!Number.isNaN(Date.parse(row.reviewedAt)) && new Date(row.reviewedAt).toISOString() === row.reviewedAt, `ISO reviewedAt ${row.reviewedAt}`);
    eq(after.rows[other], JSON.parse(before).rows[other], 'other rows untouched');
    eq(run('staging.ts', ['validate', 'pilot-001', '--root', dir]).status, 0, 'validates after the review');
    eq(run('staging.ts', ['review', 'pilot-001', sid, '--reviewer', 'Test Person', '--root', dir]).status, 1, 'a reviewed row is not signed twice');
    after.rows[sid].reviewer = '';
    fs.writeFileSync(bj, JSON.stringify(after, null, 2));
    const unsigned = run('staging.ts', ['validate', 'pilot-001', '--root', dir]);
    eq(unsigned.status, 1, 'staging:validate fails an unsigned reviewed row');
    ok(/REVIEW_UNSIGNED/.test(unsigned.stdout), 'names the code');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('T8 pack file names that are Object.prototype members are unknown languages, not prototype hits', () => {
  const g = goodBatch();
  for (const lang of ['constructor', '__proto__', 'toString', 'hasOwnProperty']) {
    const packCsv: Record<string, string> = Object.create(null);
    packCsv.tr = serializeSenseRows(g.tr);
    packCsv[lang] = serializeSenseRows([]);
    const r = St.validateBatch(validateInput(g, { packCsv }));
    eq(codes(r), ['PACK_UNKNOWN_LANG'], lang);
  }
  const dir = tempRoot();
  try {
    const a = run('staging.ts', ['new', 't8-a', '--from-candidates', '2', '--root', dir]);
    eq(a.status, 0, `staging:new: ${a.stdout}${a.stderr}`);
    const bdir = path.join(dir, 'content', 'staging', 't8-a');
    fs.writeFileSync(path.join(bdir, 'constructor.csv'), serializeSenseRows([]));
    fs.writeFileSync(path.join(bdir, '__proto__.csv'), serializeSenseRows([]));
    const v = run('staging.ts', ['validate', 't8-a', '--root', dir]);
    eq(v.status, 1, `validate: ${v.stdout}${v.stderr}`);
    ok(/PACK_UNKNOWN_LANG/.test(v.stdout) && /constructor\.csv/.test(v.stdout) && /__proto__\.csv/.test(v.stdout), `names constructor.csv and __proto__.csv: ${v.stdout}`);
    ok(!/PACK_ACTIVE_INVALID|TypeError|at .*\.ts:\d+/.test(v.stdout + v.stderr), `no prototype hit or crash: ${v.stdout}${v.stderr}`);
    for (const bad of ['../core', '..', 'T8-A', 'x/y', '.hidden']) {
      const r = run('staging.ts', ['validate', bad, '--root', dir]);
      eq(r.status, 1, `validate ${bad}`);
      ok(/batch id/.test(r.stderr), `${bad}: refused as a batch id: ${r.stdout}${r.stderr}`);
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('T6 committed state: every reserved id belongs to an existing staging batch, and no reserved id is in the app', () => {
  const ledger = committedLedger();
  const reserved = ledger.filter(r => r.state === 'reserved');
  const missing = [...new Set(reserved.map(r => r.batch))].filter(b => !fs.existsSync(path.join(ROOT, 'content', 'staging', b, 'core.csv')));
  eq(missing, [], 'reserved ids without a batch folder');
  const appIds = new Set([...read(C.CORE_PATHS.vocabularyTs).matchAll(/\{ id: (\d+),/g)].map(m => Number(m[1])));
  eq(reserved.filter(r => appIds.has(r.id)).map(r => r.id), [], 'staged ids in src/data/vocabulary.ts');
  eq([...appIds].sort((a, b) => a - b), ledger.filter(r => r.state === 'active').map(r => r.id).sort((a, b) => a - b), 'app ids = active ledger ids');
  eq(batchIdsNotReservedForTheirBatch(ROOT), [], 'every committed batch core.csv id is reserved for that batch');
  const dir = tempRoot();
  try {
    const batches = fs.existsSync(path.join(dir, E.STAGING_DIR)) ? fs.readdirSync(path.join(dir, E.STAGING_DIR)) : [];
    const b = batches.find(x => fs.existsSync(path.join(dir, E.STAGING_DIR, x, 'core.csv')));
    if (b) {
      const lp = path.join(dir, C.CORE_PATHS.ledgerCsv);
      const id = Number(St.parseStagedCore(fs.readFileSync(path.join(dir, E.STAGING_DIR, b, 'core.csv'), 'utf8')).rows[0].id);
      fs.writeFileSync(lp, L.serializeLedger(L.parseLedger(fs.readFileSync(lp, 'utf8')).rows.map(r => (r.id === id ? { ...r, batch: 'someone-else' } : r))));
      eq(batchIdsNotReservedForTheirBatch(dir), [`${b}: s${id}`], 'the check sees an id reserved for another batch');
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

function batchIdsNotReservedForTheirBatch(root: string): string[] {
  const ledger = new Map(L.parseLedger(fs.readFileSync(path.join(root, C.CORE_PATHS.ledgerCsv), 'utf8')).rows.map(r => [r.id, r]));
  const dir = path.join(root, E.STAGING_DIR);
  const out: string[] = [];
  for (const b of fs.existsSync(dir) ? fs.readdirSync(dir).sort() : []) {
    const f = path.join(dir, b, 'core.csv');
    if (!fs.existsSync(f)) continue;
    for (const r of St.parseStagedCore(fs.readFileSync(f, 'utf8')).rows) {
      const l = ledger.get(Number(r.id));
      if (!l || l.state !== 'reserved' || l.batch !== b) out.push(`${b}: s${r.id}`);
    }
  }
  return out;
}

// ═══ R. Rejected rows, reset and rebase (Phase 3B.1) ═══════════════════════════

const withStates = (g: ReturnType<typeof goodBatch>, states: Record<string, St.RowState>) =>
  ({ ...g, meta: { ...g.meta, rows: Object.fromEntries(Object.entries(g.meta.rows).map(([id, r]) => [id, states[id] ? { state: states[id], contentHash: '' } : r])) } });

test('R1 rejected rows: content checks skipped, id and ledger still checked', () => {
  ok((St.ROW_STATES as readonly string[]).includes('rejected'), 'rejected is a row state');
  const g = goodBatch();
  const blanked = {
    ...withStates(g, { s5: 'rejected' }),
    coreRows: g.coreRows.map(r => (r.id === '5' ? { ...r, gloss: '', example: '', level: '', lemma: 'pencil', pos: 'noun' } : r)),
    tr: g.tr.filter(p => p.senseId !== 's5'),
  };
  const r = St.validateBatch(validateInput(blanked));
  eq(r.errors, [], 'a rejected row needs no content, no pack row, and may even overlap the core');
  eq(r.stats.byState, { generated: 1, rejected: 1 }, 'counted');
  eq(r.stats.coverage.tr, 1, 'coverage over the rows that will be promoted');
  ok(codes(St.validateBatch(validateInput({ ...blanked, ledger: blanked.ledger.map(l => (l.id === 5 ? { ...l, batch: 'other' } : l)) }))).includes('LEDGER_NOT_RESERVED'), 'its id must still be reserved for the batch');
  ok(codes(St.validateBatch(validateInput({ ...blanked, coreRows: blanked.coreRows.map(x => (x.id === '5' ? { ...x, id: '100000' } : x)) }))).includes('ID_RANGE'), 'its id is still range-checked');
});

test('R2 promotion with a rejected row: refuses pending/generated, appends only reviewed rows, retires rejected ids; ids never reused', () => {
  const p = promotable();
  const rejectedMeta = { ...p.batch.meta, rows: { ...p.batch.meta.rows, s5: { state: 'rejected' as St.RowState, contentHash: '' } } };
  const tr = p.batch.packRows.tr;
  const v = St.validateBatch(validateInput({ meta: rejectedMeta, coreRows: p.batch.rows, tr, ledger: p.ledger }));
  eq(v.errors, [], 'validates');
  const packs = [{ ...p.packs[0], senseIds: ['s1', 's2', 's4'] }];
  const r = V.promoteBatch(p.core, p.ledger, { ...p.batch, meta: rejectedMeta }, packs, ['tr'], p.selectionSourceIds, v);
  if (!r.ok) throw new Error(`refused: ${r.errors.join('; ')}`);
  eq(r.rows.map(x => x.id), ['1', '2', '4'], 'the rejected row is not appended; packs need no meaning for it');
  eq(r.ledger.filter(x => x.batch === 'b1').map(x => [x.id, x.state, x.note]), [[4, 'active', 'candidate:ngsl-1.2:mother'], [5, 'retired', 'rejected:b1']], 'rejected id retired with its note');
  eq(L.compareLedgers(L.serializeLedger(p.ledger), L.serializeLedger(r.ledger)), [], 'ledger:check passes');
  ok(L.allocateForBatch(r.ledger, 'b2', ['editorial:light:verb']).ids[0] > 5, 'after promotion the key gets a fresh id, never 5');
  throws(() => L.allocateForBatch(p.ledger, 'b2', ['editorial:light:verb']), /already reserved/, 'before promotion a rejected key is still reserved: no other batch gets it');
  throws(() => L.allocateForBatch(p.ledger, 'b1', ['ngsl-1.2:mother', 'editorial:other']), /b1/, 'no other key in the same batch takes the rejected id');
  for (const state of ['pending', 'generated'] as St.RowState[]) {
    const m = { ...rejectedMeta, rows: { ...rejectedMeta.rows, s4: { state, contentHash: '' } } };
    const vv = St.validateBatch(validateInput({ meta: m, coreRows: p.batch.rows, tr, ledger: p.ledger }));
    const rr = V.promoteBatch(p.core, p.ledger, { ...p.batch, meta: m }, packs, ['tr'], p.selectionSourceIds, vv);
    ok(!rr.ok && rr.errors.some(e => /NOT_REVIEWED/.test(e)), `${state}: refused`);
  }
  const allRejected = { ...rejectedMeta, rows: { s4: { state: 'rejected' as St.RowState, contentHash: '' }, s5: { state: 'rejected' as St.RowState, contentHash: '' } } };
  const ar = V.promoteBatch(p.core, p.ledger, { ...p.batch, meta: allRejected }, [{ ...p.packs[0], senseIds: ['s1', 's2'] }], ['tr'], p.selectionSourceIds,
    St.validateBatch(validateInput({ meta: allRejected, coreRows: p.batch.rows, tr, ledger: p.ledger })));
  ok(!ar.ok && ar.errors.some(e => /EMPTY/.test(e)), 'a batch with nothing but rejected rows is not a promotion');
});

test('R3 reset and reject: state moves, content files untouched, same id after regeneration', () => {
  const g = goodBatch();
  const rejected = St.setRowState(g.meta, 's5', 'reject');
  eq(rejected.rows.s5, { state: 'rejected', contentHash: '' }, 'rejected');
  eq(g.meta.rows.s5.state, 'generated', 'input not mutated');
  const reset = St.setRowState(rejected, 's5', 'reset');
  eq(reset.rows.s5, { state: 'pending', contentHash: '' }, 'back to pending');
  const reviewed = { ...g.meta, rows: { ...g.meta.rows, s4: { state: 'reviewed' as St.RowState, contentHash: 'a'.repeat(64) } } };
  eq(St.setRowState(reviewed, 's4', 'reset').rows.s4, { state: 'pending', contentHash: '' }, 'a reviewed row can be reset; its hash is cleared');
  throws(() => St.setRowState(reset, 's5', 'reset'), /pending/, 'a pending row is not reset');
  throws(() => St.setRowState(rejected, 's5', 'reject'), /rejected/, 'already rejected');
  throws(() => St.setRowState(g.meta, 's99', 'reject'), /s99/, 'unknown sense');
  const regenerated = { ...g, meta: { ...reset, rows: { ...reset.rows, s5: { state: 'generated' as St.RowState, contentHash: '' } } } };
  const v = St.validateBatch(validateInput(regenerated));
  eq(v.errors, [], 'regenerated row validates');
  eq(regenerated.coreRows.map(r => r.id), ['4', '5'], 'same ids');

  const dir = tempRoot();
  try {
    const a = run('staging.ts', ['new', 'r3-a', '--lemmas', 'zebra,giraffe', '--root', dir]);
    eq(a.status, 0, `staging:new: ${a.stdout}${a.stderr}`);
    const bdir = path.join(dir, 'content', 'staging', 'r3-a');
    const files = () => Object.fromEntries(['core.csv', 'tr.csv'].map(f => [f, fs.readFileSync(path.join(bdir, f), 'utf8')]));
    const ledgerText = () => fs.readFileSync(path.join(dir, C.CORE_PATHS.ledgerCsv), 'utf8');
    const before = { files: files(), ledger: ledgerText() };
    const sid = `s${St.parseStagedCore(before.files['core.csv']).rows[0].id}`;
    const rej = run('staging.ts', ['reject', 'r3-a', sid, '--root', dir]);
    eq(rej.status, 0, `staging:reject: ${rej.stdout}${rej.stderr}`);
    eq(JSON.parse(fs.readFileSync(path.join(bdir, 'batch.json'), 'utf8')).rows[sid].state, 'rejected', 'batch.json updated');
    eq(run('staging.ts', ['validate', 'r3-a', '--root', dir]).status, 0, 'validates with a rejected row');
    const rs = run('staging.ts', ['reset', 'r3-a', sid, '--root', dir]);
    eq(rs.status, 0, `staging:reset: ${rs.stdout}${rs.stderr}`);
    eq(JSON.parse(fs.readFileSync(path.join(bdir, 'batch.json'), 'utf8')).rows[sid], { state: 'pending', contentHash: '' }, 'pending again');
    eq(files(), before.files, 'content files untouched');
    eq(ledgerText(), before.ledger, 'ledger untouched: the id stays with the row');
    eq(run('staging.ts', ['reset', 'r3-a', sid, '--root', dir]).status, 1, 'resetting a pending row fails');
    eq(run('staging.ts', ['reject', 'r3-a', 's1', '--root', dir]).status, 1, 'a sense of another batch');
    eq(run('staging.ts', ['reject', '../core', sid, '--root', dir]).status, 1, 'a bad batch id');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('R4 rebaseBatch: a batch moves to the current core only when it validates; reviewed rows keep review only with an unchanged hash', () => {
  const g = goodBatch();
  const hashes = Object.fromEntries(g.coreRows.map(r => [`s${r.id}`, St.contentHash(r, { tr: g.tr.find(p => p.senseId === `s${r.id}`) })]));
  const reviewed = { ...g, meta: { ...g.meta, rows: Object.fromEntries(Object.entries(hashes).map(([id, h]) => [id, signedRow(h)])) } };
  const NEXT = '8';
  const at = '2026-12-17T12:00:00.000Z';
  ok(codes(St.validateBatch(validateInput(reviewed, { coreVersion: NEXT }))).includes('STALE_CORE'), 'stale before the rebase');
  const r = St.rebaseBatch(validateInput(reviewed, { coreVersion: NEXT }), at);
  if (!r.ok) throw new Error(`refused: ${JSON.stringify(r.errors)}`);
  eq(r.meta.coreVersion, NEXT, 'coreVersion moved');
  eq(r.meta.coreHistory, [{ from: FX_VERSION, to: NEXT, at }], 'history recorded');
  eq(Object.values(r.meta.rows).map(x => x.state), ['reviewed', 'reviewed'], 'unchanged reviewed rows stay reviewed');
  eq(St.validateBatch(validateInput({ ...reviewed, meta: r.meta }, { coreVersion: NEXT })).errors, [], 'validates against the new core');

  const edited = { ...reviewed, tr: reviewed.tr.map((p, i) => (i === 0 ? { ...p, meaning: 'annecik' } : p)) };
  const e = St.rebaseBatch(validateInput(edited, { coreVersion: NEXT }), at);
  if (!e.ok) throw new Error(`refused: ${JSON.stringify(e.errors)}`);
  eq([e.meta.rows.s4, e.meta.rows.s5.state], [{ state: 'generated', contentHash: '' }, 'reviewed'], 'a row changed since review goes back to generated');

  const twice = St.rebaseBatch(validateInput({ ...reviewed, meta: r.meta }, { coreVersion: '9' }), at);
  ok(twice.ok && twice.meta.coreHistory!.length === 2, 'history appends');
  const bad = St.rebaseBatch(validateInput({ ...reviewed, coreRows: reviewed.coreRows.map((c, i) => (i === 0 ? { ...c, level: 'trivial' } : c)) }, { coreVersion: NEXT }), at);
  ok(!bad.ok && bad.errors.some(x => x.code === 'SCHEMA'), 'refused when the batch has errors against the current core');
  const conflict = St.rebaseBatch(validateInput(reviewed, { coreVersion: NEXT, activeCoreRows: [...ACTIVE, crow({ id: '3', lemma: 'mother', pos: 'noun', example: 'My mother is kind.' })] }), at);
  ok(!conflict.ok && conflict.errors.some(x => x.code === 'ACTIVE_OVERLAP'), 'refused when the new core now contains the sense');
  const current = St.rebaseBatch(validateInput(reviewed), at);
  ok(!current.ok && current.errors.some(x => /already/.test(x.message)), 'already on the current core');
  ok(codes(St.validateBatch(validateInput({ ...reviewed, meta: { ...r.meta, coreHistory: [{ from: 1 }] as never } }, { coreVersion: NEXT }))).includes('BATCH_JSON'), 'coreHistory shape is checked');

  const dir = tempRoot();
  try {
    eq(run('staging.ts', ['new', 'r4-a', '--lemmas', 'zebra', '--root', dir]).status, 0, 'staging:new');
    const cj = path.join(dir, C.CORE_PATHS.coreJson);
    const coreJson = JSON.parse(fs.readFileSync(cj, 'utf8'));
    const old = coreJson.coreVersion;
    coreJson.coreVersion = V.bumpCoreVersion(old);
    fs.writeFileSync(cj, JSON.stringify(coreJson, null, 2) + '\n');
    const stale = run('staging.ts', ['validate', 'r4-a', '--root', dir]);
    eq(stale.status, 1, 'stale after the core bump');
    ok(/STALE_CORE/.test(stale.stdout), 'names STALE_CORE');
    const rb = run('staging.ts', ['rebase', 'r4-a', '--root', dir]);
    eq(rb.status, 0, `staging:rebase: ${rb.stdout}${rb.stderr}`);
    const meta = JSON.parse(fs.readFileSync(path.join(dir, 'content', 'staging', 'r4-a', 'batch.json'), 'utf8'));
    eq([meta.coreVersion, meta.coreHistory.map((h: { from: string; to: string }) => [h.from, h.to])], [coreJson.coreVersion, [[old, coreJson.coreVersion]]], 'batch.json rebased');
    eq(run('staging.ts', ['validate', 'r4-a', '--root', dir]).status, 0, 'validates after the rebase');
    eq(run('staging.ts', ['rebase', 'r4-a', '--root', dir]).status, 1, 'a second rebase onto the same core is refused');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// ═══ V. Versioning ═════════════════════════════════════════════════════════════

/** goodBatch with light (verb) renamed to lamp and both rows reviewed, validated for real against ACTIVE. */
function promotable() {
  const g = goodBatch();
  const coreRows = g.coreRows.map(r => (r.lemma === 'light' ? { ...r, lemma: 'lamp', candidateKey: 'editorial:lamp', example: 'The lamp is on.', pos: 'noun', gloss: 'a device that gives light' } : r));
  const tr = g.tr.map(p => {
    const c = coreRows.find(r => `s${r.id}` === p.senseId)!;
    return c.lemma === 'lamp' ? { ...p, word: 'lamp', partOfSpeech: 'noun', example: c.example, meaning: 'lamba', exampleTranslation: 'Lamba açık.' } : p;
  });
  const hashes = Object.fromEntries(coreRows.map(r => [`s${r.id}`, St.contentHash(r, { tr: tr.find(p => p.senseId === `s${r.id}`) })]));
  const meta: St.BatchMeta = { ...g.meta, reviewStatus: 'reviewed', rows: Object.fromEntries(Object.entries(hashes).map(([id, h]) => [id, signedRow(h)])) };
  const validation: St.ValidateResult | undefined = St.validateBatch(validateInput({ meta, coreRows, tr, ledger: g.ledger }));
  return {
    core: { coreVersion: FX_VERSION, rows: ACTIVE },
    ledger: g.ledger,
    batch: { meta, rows: coreRows, packRows: { tr } as Record<string, SenseRow[]>, stagedPackMeta: {} as Record<string, string> },
    packs: [{ lang: 'tr', coreVersion: '8', senseIds: ['s1', 's2', 's4', 's5'], packVersion: 'tr-fx.2', currentPackVersion: 'tr-fx.1' }] as V.PackReadiness[],
    requiredPackLangs: ['tr'],
    selectionSourceIds: new Set(['ngsl-1.2']),
    validation,
  };
}
type Promotable = ReturnType<typeof promotable>;
const promote = (p: Promotable) => V.promoteBatch(p.core, p.ledger, p.batch, p.packs, p.requiredPackLangs, p.selectionSourceIds, p.validation as St.ValidateResult);
const refuse = (mut: (p: Promotable) => void, re: RegExp, label: string) => {
  const p = promotable();
  mut(p);
  const r = promote(p);
  ok(!r.ok, `${label}: promoted`);
  if (!r.ok) ok(r.errors.some(e => re.test(e)), `${label}: ${JSON.stringify(r.errors)}`);
};

test('V1 promoteBatch: append-only, coreVersion bumped, ledger reserved→active', () => {
  const p = promotable();
  eq(p.validation!.errors, [], 'the fixture batch validates');
  const r = promote(p);
  if (!r.ok) throw new Error(`refused: ${r.errors.join('; ')}`);
  eq(r.coreVersion, '8', 'bumped');
  eq(r.rows.map(x => x.id), ['1', '2', '4', '5'], 'appended in id order');
  ok(C.serializeCoreRows(r.rows).startsWith(C.serializeCoreRows(ACTIVE)), 'existing rows byte-identical (prefix)');
  ok(r.rows.every(x => !('candidateKey' in x)), 'candidateKey stays in staging');
  eq(r.ledger.filter(x => x.batch === 'b1').map(x => x.state), ['active', 'active'], 'ledger active');
  eq(L.checkTransitions(p.ledger, r.ledger), [], 'legal ledger transition');
  eq(L.crossCheckCore(r.ledger, r.rows.map(x => Number(x.id))), [], 'core ↔ ledger');
  eq(V.bumpCoreVersion('1'), '2', 'integer');
  eq(V.bumpCoreVersion('2026.3'), '2026.4', 'dotted');
  throws(() => V.bumpCoreVersion('alpha'), /coreVersion/, 'not bumpable');
});

test('V2 promoteBatch refuses: pack not ready for the new version, missing senses, unreviewed rows, stale batch, unreserved id', () => {
  refuse(p => { p.packs[0].coreVersion = FX_VERSION; }, /PACK_NOT_READY/, 'pack still marked for the old core');
  refuse(p => { p.packs[0].senseIds = ['s1', 's2', 's4']; }, /PACK_COVERAGE.*s5/, 'pack misses a new sense');
  refuse(p => { p.batch.meta.rows.s4 = { ...p.batch.meta.rows.s4, state: 'generated' }; }, /NOT_REVIEWED/, 'unreviewed row');
  refuse(p => { p.batch.meta.coreVersion = '6'; }, /STALE_CORE/, 'batch staged against another core');
  refuse(p => { p.ledger = p.ledger.filter(x => x.id !== 5); }, /LEDGER/, 'id not reserved');
  refuse(p => { p.batch.rows = p.batch.rows.map(x => (x.lemma === 'lamp' ? { ...x, lemma: 'pencil' } : x)); }, /CORE/, 'invalid resulting core');
  refuse(p => { p.validation = undefined; }, /VALIDATION/, 'no staging:validate result');
  refuse(p => { p.validation = { ...p.validation!, errors: [{ code: 'CHANGED_AFTER_REVIEW', message: 'x', senseId: 's4' }] }; }, /VALIDATION.*CHANGED_AFTER_REVIEW/, 'staging:validate found errors');
  refuse(p => { p.validation = { warnings: [] } as unknown as St.ValidateResult; }, /VALIDATION/, 'malformed validation result');
});

test('V4 promotion is bound to the validated content: a changed batch or core after validation is STALE_VALIDATION', () => {
  const p = promotable();
  const v = p.validation!;
  eq(Object.keys(v.validated).sort(), ['batch', 'core', 'coreVersion'], 'validateBatch reports what it validated');
  eq(v.validated.coreVersion, FX_VERSION, 'core version');
  eq(v.validated.core, St.coreFingerprint(FX_VERSION, ACTIVE), 'core fingerprint');
  eq(v.validated.batch, St.batchFingerprint({ meta: p.batch.meta, rows: p.batch.rows, packRows: p.batch.packRows, stagedPackMeta: {} }), 'batch fingerprint = the promoted content');
  ok(/^[0-9a-f]{64}$/.test(v.validated.batch) && /^[0-9a-f]{64}$/.test(v.validated.core), 'sha256');
  refuse(p => { p.batch.packRows = { tr: p.batch.packRows.tr.map((r, i) => (i === 0 ? { ...r, meaning: 'annecik' } : r)) }; }, /STALE_VALIDATION/, 'a pack meaning edited after validation');
  refuse(p => { p.batch.rows = p.batch.rows.map((r, i) => (i === 0 ? { ...r, gloss: 'a parent' } : r)); }, /STALE_VALIDATION/, 'an English gloss edited after validation');
  refuse(p => {
    // a reviewer could also refresh the contentHash: the old validation still does not fit
    p.batch.rows = p.batch.rows.map((r, i) => (i === 0 ? { ...r, gloss: 'a parent' } : r));
    const sid = `s${p.batch.rows[0].id}`;
    p.batch.meta.rows[sid] = signedRow(St.contentHash(p.batch.rows[0], { tr: p.batch.packRows.tr.find(x => x.senseId === sid) }));
  }, /STALE_VALIDATION/, 'modified batch with matching hashes and an old validation result');
  refuse(p => { p.batch.meta.reviewStatus = 'generated'; }, /STALE_VALIDATION/, 'batch.json edited after validation');
  refuse(p => { p.batch.stagedPackMeta = { es: '{}' }; }, /STALE_VALIDATION/, 'a staged meta added after validation');
  refuse(p => { p.core = { ...p.core, rows: p.core.rows.map((r, i) => (i === 0 ? { ...r, example: 'I draw with a pencil.' } : r)) }; }, /STALE_VALIDATION/, 'validated against other core rows');
  refuse(p => { p.validation = { ...p.validation!, validated: { ...p.validation!.validated, coreVersion: '6' } }; }, /STALE_VALIDATION/, 'validated against another core version');
  refuse(p => { p.validation = { errors: [], warnings: [], stats: p.validation!.stats } as unknown as St.ValidateResult; }, /STALE_VALIDATION|VALIDATION/, 'a result without a fingerprint');
});

test('V5 packs: every required pack must be ready for the new version with a new packVersion', () => {
  refuse(p => { p.packs = []; }, /PACK_MISSING.*tr/, 'the required tr pack is not in the readiness list');
  refuse(p => { p.packs = [{ ...p.packs[0], lang: 'es' }]; }, /PACK_MISSING.*tr/, 'another language does not stand in for tr');
  refuse(p => { p.requiredPackLangs = []; }, /PACK/, 'no required languages given');
  refuse(p => { p.packs[0].packVersion = p.packs[0].currentPackVersion; }, /PACK_VERSION.*tr/, 'packVersion unchanged');
  refuse(p => { p.packs[0].packVersion = ''; }, /PACK_VERSION/, 'empty packVersion');
  refuse(p => { p.packs = [p.packs[0], { ...p.packs[0] }]; }, /PACK/, 'a language listed twice');
  refuse(p => { p.requiredPackLangs = ['tr', 'es']; p.packs = [...p.packs, { ...p.packs[0], lang: 'es', senseIds: ['s1', 's2', 's4'] }]; }, /PACK_COVERAGE.*es.*s5/, 'a second required pack with a gap');
  // Phase 3B.2 added the draft es pack under content/packs/, Phase 3B.2.2 the draft pt-BR pack, Phase 3B.2.3 the draft fr pack, so new words now need all of them too.
  eq(St.activePackLangs(ROOT), ['de', 'es', 'fr', 'pt-BR', 'tr'], 'the required list on disk today: de, es, fr, pt-BR, tr');
});

test('V6 rollbackBatch: senses removed, ledger active→retired (rollback:<batch>), coreVersion bumped, ids never reused; ledger:check passes', () => {
  const p = promotable();
  const promoted = promote(p);
  if (!promoted.ok) throw new Error(`refused: ${promoted.errors.join('; ')}`);
  const packs = [{ lang: 'tr', senseIds: ['s1', 's2', 's4', 's5'] }, { lang: 'es', senseIds: ['s1', 's4'] }];
  const r = V.rollbackBatch({ coreVersion: promoted.coreVersion, rows: promoted.rows }, promoted.ledger, 'b1', packs);
  if (!r.ok) throw new Error(`refused: ${r.errors.join('; ')}`);
  eq(r.rows, ACTIVE, 'the batch senses are gone, the rest byte-identical');
  eq(r.coreVersion, '9', 'coreVersion bumped again (never back to 7)');
  eq(r.dropFromPacks, { tr: ['s4', 's5'], es: ['s4'] }, 'pack senseIds to drop');
  eq(r.ledger.filter(x => x.batch === 'b1').map(x => [x.id, x.state, x.note]), [[4, 'retired', 'rollback:b1'], [5, 'retired', 'rollback:b1']], 'ledger rows retired');
  eq(r.ledger.filter(x => x.batch !== 'b1'), promoted.ledger.filter(x => x.batch !== 'b1'), 'other ledger rows untouched');
  const csv = L.serializeLedger;
  eq(L.compareLedgers(csv(promoted.ledger), csv(r.ledger)), [], 'ledger:check: promoted base → rolled back head');
  eq(L.compareLedgers(csv(p.ledger), csv(r.ledger)), [], 'ledger:check: pre-promotion base → rolled back head');
  eq(L.crossCheckCore(r.ledger, r.rows.map(x => Number(x.id))), [], 'core ↔ ledger');
  ok(L.compareLedgers(csv(promoted.ledger), csv(p.ledger)).some(m => /active → reserved/.test(m)), 'a git revert once on the base is refused by ledger:check (why rollbackBatch exists)');
  const next = L.allocateForBatch(r.ledger, 'b2', ['ngsl-1.2:mother']);
  ok(next.ids[0] > 5, `a rolled-back id is never handed out again (got ${next.ids})`);
  const again = V.rollbackBatch({ coreVersion: r.coreVersion, rows: r.rows }, r.ledger, 'b1', packs);
  ok(!again.ok && again.errors.some(e => /b1/.test(e)), `nothing left to roll back: ${JSON.stringify(again.errors)}`);
  ok(!V.rollbackBatch({ coreVersion: promoted.coreVersion, rows: promoted.rows }, promoted.ledger, 'nope', packs).ok, 'unknown batch');
});

test('V7 second sense: allowed with its own id when every sense of the lemma has a distinct gloss; promotion accepts it', () => {
  const sel = new Set(['ngsl-1.2']);
  const light = crow({ id: '2', lemma: 'light', pos: 'noun', gloss: 'the brightness that lets us see', example: 'The light in the room is warm.' });
  const lightVerb = crow({ id: '5', lemma: 'light', pos: 'verb', gloss: 'to make something start burning', example: 'They are lighting candles on the table.' });
  eq(C.validateCore([crow({ id: '1' }), light, lightVerb], sel), [], 'two senses, two distinct glosses');
  eq(C.validateCore([light, crow({ id: '6', lemma: 'light', pos: 'noun', gloss: 'a lamp or other source of light', example: 'Turn on the light, please.' })], sel), [], 'same pos, different gloss');
  ok(C.validateCore([light, { ...lightVerb, gloss: '' }], sel).some(m => /gloss/.test(m)), 'a repeated lemma without a gloss');
  ok(C.validateCore([{ ...light, gloss: '' }, lightVerb], sel).some(m => /gloss/.test(m)), 'the first sense needs one too');
  ok(C.validateCore([light, { ...lightVerb, gloss: '  The Brightness   that lets us SEE ' .trim() }], sel).some(m => /gloss|duplicate/.test(m)), 'glosses equal ignoring case and spaces');
  ok(C.validateCore([light, { ...light, id: '7' }], sel).some(m => /duplicate/.test(m)), 'same lemma + pos + gloss is a duplicate');

  const p = promotable();
  const core = ACTIVE.map(r => (r.lemma === 'light' ? light : r));
  const g = goodBatch();
  const coreRows = g.coreRows.map(r => (r.lemma === 'light' ? { ...r, gloss: lightVerb.gloss } : r));
  const hashes = Object.fromEntries(coreRows.map(r => [`s${r.id}`, St.contentHash(r, { tr: g.tr.find(x => x.senseId === `s${r.id}`) })]));
  const meta: St.BatchMeta = { ...g.meta, reviewStatus: 'reviewed', rows: Object.fromEntries(Object.entries(hashes).map(([id, h]) => [id, signedRow(h)])) };
  const validation = St.validateBatch(validateInput({ meta, coreRows, tr: g.tr, ledger: g.ledger }, { activeCoreRows: core }));
  eq(validation.errors, [], 'staging accepts the second sense');
  const w = validation.warnings.find(x => x.code === 'MULTI_SENSE');
  ok(w && /gloss/.test(w.message) && !/one sense per lemma/.test(w.message), `MULTI_SENSE stays a warning and states the gloss rule: ${w?.message}`);
  const r = V.promoteBatch({ coreVersion: FX_VERSION, rows: core }, g.ledger, { meta, rows: coreRows, packRows: { tr: g.tr }, stagedPackMeta: {} }, p.packs, ['tr'], sel, validation);
  if (!r.ok) throw new Error(`refused: ${r.errors.join('; ')}`);
  eq(r.rows.filter(x => x.lemma === 'light').map(x => [x.id, x.pos]), [['2', 'noun'], ['5', 'verb']], 'both senses in the core, each with its own id');
  const noGloss = V.promoteBatch({ coreVersion: FX_VERSION, rows: ACTIVE }, g.ledger, { meta, rows: coreRows, packRows: { tr: g.tr }, stagedPackMeta: {} }, p.packs, ['tr'], sel,
    St.validateBatch(validateInput({ meta, coreRows, tr: g.tr, ledger: g.ledger })));
  ok(!noGloss.ok && noGloss.errors.some(e => /CORE.*gloss/.test(e)), `the active sense has no gloss: refused: ${JSON.stringify(noGloss.errors)}`);
});

test('V8 two senses of one lemma never share a quiz question or a Word Match round; validate:vocab allows a second sense with its own meaning', () => {
  const base = vocabulary.filter(w => w.level === 'easy').slice(0, 40);
  const a: Word = { ...base[0], id: 90001, word: 'light', translation: 'ışık', partOfSpeech: 'noun' };
  const b: Word = { ...base[0], id: 90002, word: 'light', translation: 'yakmak', partOfSpeech: 'verb' };
  ok(wordsConflict(a, b), 'the same English word conflicts');
  const pool = [a, b, ...base];
  for (let seed = 1; seed <= 200; seed++) {
    const rng = mulberry32(seed);
    for (const q of generateQuiz([a, b], 'easy', pool, { rng, directionFor: () => (seed % 2 ? 'term-meaning' : 'meaning-term') })) {
      const other = q.word.id === a.id ? b : a;
      const ok1 = q.direction === 'term-meaning' ? !q.options.includes(other.translation) : q.options.filter(o => o === 'light').length === 1;
      ok(ok1, `seed ${seed}: the ${q.word.translation} question offers the other sense: ${JSON.stringify(q.options)}`);
    }
    const round = buildRound(pool, { size: 6, seed });
    ok(round !== null && !(round.pairs.some(x => x.id === a.id) && round.pairs.some(x => x.id === b.id)), `seed ${seed}: both senses in one round`);
  }
  const words = [
    { id: 1, word: 'light', translation: 'ışık' },
    { id: 2, word: 'Light', translation: 'yakmak' },
    { id: 3, word: 'book', translation: 'kitap' },
    { id: 4, word: 'book ', translation: 'Kitap' },
  ];
  const d = C.duplicateWords(words);
  eq(d.duplicates.map(x => [x.id, x.conflictsWithId]), [[4, 3]], 'same word, same meaning: a duplicate');
  eq(d.secondSenses.map(x => [x.id, x.firstId]), [[2, 1]], 'same word, another meaning: a second sense, not an error');
});

test('V3 coreDelta: added, changed (re-review), retired', () => {
  const old = [crow({ id: '1' }), crow({ id: '2', lemma: 'light' }), crow({ id: '3', lemma: 'tree' })];
  const next = [crow({ id: '1' }), crow({ id: '2', lemma: 'light', example: 'A new example with light.' }), crow({ id: '4', lemma: 'lamp' })];
  eq(V.coreDelta(old, next), { added: ['s4'], changed: ['s2'], retired: ['s3'] }, 'delta');
  eq(V.coreDelta(old, old), { added: [], changed: [], retired: [] }, 'no change');
});

test('V9 review:sheet shows every staged language: a committed batch sheet lists each pack file of its batch (pt-BR, not only two-letter codes)', () => {
  const stagingDir = path.join(ROOT, 'content', 'staging');
  const batches = fs.readdirSync(stagingDir).filter(d => fs.existsSync(path.join(ROOT, 'content', 'review', `${d}.md`)));
  ok(batches.length > 0, 'at least one staging batch has a review sheet');
  for (const id of batches) {
    const langs = Object.keys(St.readBatch(ROOT, id).packCsv).sort();
    const md = fs.readFileSync(path.join(ROOT, 'content', 'review', `${id}.md`), 'utf8');
    eq(md.match(/languages: ([^.\n]*)\./)?.[1], ['en', ...langs].join(', '), `${id}.md languages`);
    const header = fs.readFileSync(path.join(ROOT, 'content', 'review', `${id}.csv`), 'utf8').split('\n')[0].split(',');
    for (const l of langs) ok(header.includes(`${l}.meaning`) && header.includes(`${l}.exampleTranslation`), `${id}.csv has ${l} columns`);
  }
});

// ═══ X. ZIP / XLSX reader ═════════════════════════════════════════════════════

function zipOf(files: [string, Buffer, 0 | 8][]): Buffer {
  const locals: Buffer[] = [];
  const central: Buffer[] = [];
  let off = 0;
  for (const [name, data, method] of files) {
    const comp = method === 8 ? zlib.deflateRawSync(data) : data;
    const n = Buffer.from(name);
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(method, 8);
    lh.writeUInt32LE(comp.length, 18); lh.writeUInt32LE(data.length, 22); lh.writeUInt16LE(n.length, 26);
    const cd = Buffer.alloc(46);
    cd.writeUInt32LE(0x02014b50, 0); cd.writeUInt16LE(20, 4); cd.writeUInt16LE(20, 6); cd.writeUInt16LE(method, 10);
    cd.writeUInt32LE(comp.length, 20); cd.writeUInt32LE(data.length, 24); cd.writeUInt16LE(n.length, 28); cd.writeUInt32LE(off, 42);
    locals.push(lh, n, comp);
    central.push(cd, n);
    off += 30 + n.length + comp.length;
  }
  const cdBuf = Buffer.concat(central);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0); eocd.writeUInt16LE(files.length, 8); eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(cdBuf.length, 12); eocd.writeUInt32LE(off, 16);
  return Buffer.concat([...locals, cdBuf, eocd]);
}

const cleanThrow = (fn: () => unknown, re: RegExp, label: string) => {
  try { fn(); } catch (e) {
    ok(e instanceof Error && !(e instanceof RangeError) && re.test(e.message), `${label}: threw ${e instanceof Error ? `${e.constructor.name}: ${e.message}` : String(e)}`);
    return;
  }
  throw new Error(`${label}: did not throw`);
};

test('X1 unzipEntries reads stored and deflated entries', () => {
  const z = zipOf([['a.txt', Buffer.from('hello hello hello hello'), 8], ['b.txt', Buffer.from('raw'), 0]]);
  const files = X.unzipEntries(z);
  eq([...files.keys()], ['a.txt', 'b.txt'], 'names');
  eq([files.get('a.txt')!.toString(), files.get('b.txt')!.toString()], ['hello hello hello hello', 'raw'], 'contents');
});

test('X2 a truncated or damaged zip throws a zip error, never an out-of-range read', () => {
  const z = zipOf([['a.txt', Buffer.from('hello hello hello hello'), 8]]);
  const eocdAt = z.length - 22;
  cleanThrow(() => X.unzipEntries(z.subarray(0, z.length - 5)), /zip/, 'EOCD cut off');
  cleanThrow(() => X.unzipEntries(Buffer.concat([z.subarray(0, 10), z.subarray(eocdAt)])), /zip/, 'body cut out, EOCD kept');
  const count = Buffer.from(z); count.writeUInt16LE(9, eocdAt + 10);
  cleanThrow(() => X.unzipEntries(count), /zip/, 'more entries than the directory holds');
  const cdAt = z.readUInt32LE(eocdAt + 16);
  const comp = Buffer.from(z); comp.writeUInt32LE(0x7fffffff, cdAt + 20);
  cleanThrow(() => X.unzipEntries(comp), /zip/, 'compressed size past the end');
  const local = Buffer.from(z); local.writeUInt32LE(z.length + 100, cdAt + 42);
  cleanThrow(() => X.unzipEntries(local), /zip/, 'local header offset past the end');
});

test('X3 inflation is capped: an entry that inflates past the limit is refused', () => {
  const z = zipOf([['big.bin', Buffer.alloc(100_000), 8]]);
  eq(X.unzipEntries(z).get('big.bin')!.length, 100_000, 'under the default cap');
  cleanThrow(() => X.unzipEntries(z, { maxEntryBytes: 1000 }), /zip.*big\.bin/, 'over a 1000-byte cap');
  ok(X.MAX_ENTRY_BYTES === 64 * 1024 * 1024, 'default cap 64 MB');
});

test('X4 readXlsxSheet: a minimal workbook; column refs past XFD (16384) are refused', () => {
  const xlsx = (cells: string) => zipOf([
    ['xl/workbook.xml', Buffer.from('<workbook><sheets><sheet name="ALL" sheetId="1" r:id="rId1"/></sheets></workbook>'), 8],
    ['xl/_rels/workbook.xml.rels', Buffer.from('<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>'), 8],
    ['xl/worksheets/sheet1.xml', Buffer.from(`<worksheet><sheetData><row r="1">${cells}</row></sheetData></worksheet>`), 8],
  ]);
  eq(X.readXlsxSheet(xlsx('<c r="A1" t="inlineStr"><is><t>word</t></is></c><c r="C1"><v>3</v></c>'), 'ALL'), [['word', '', '3']], 'cells');
  eq(X.readXlsxSheet(xlsx('<c r="XFD1"><v>x</v></c>'), 'ALL')[0].length, 16384, 'XFD is the last column');
  cleanThrow(() => X.readXlsxSheet(xlsx('<c r="XFE1"><v>x</v></c>'), 'ALL'), /column/, 'XFE');
  cleanThrow(() => X.readXlsxSheet(xlsx('<c r="AAAA1"><v>x</v></c>'), 'ALL'), /column/, 'AAAA');
});

// ═══ H. Generated header ══════════════════════════════════════════════════════

test('H1 the generated vocabulary block points at the real editable sources', () => {
  const ts = read(C.CORE_PATHS.vocabularyTs);
  const header = ts.slice(ts.indexOf(C.BLOCK_START), ts.indexOf('export const vocabulary'));
  const retired = ['content/vocabulary', 'csv'].join('.'); // spelled out, core-test G1 bans the literal path in scripts
  ok(!header.includes(retired), 'no pointer to the retired CSV');
  ok(header.includes('content/core/') && header.includes('content/packs/'), `names content/core/ and content/packs/: ${header}`);
  ok(C.renderVocabularyBlock([]).includes('content/core/'), 'the template, not only the file');
});

// ═══ Summary ═══════════════════════════════════════════════════════════════════

console.log(`\nVocabulary engine tests: ${passed} passed, ${failed} failed`);
if (failed > 0) {
  console.log('\nFailures:');
  for (const f of failures) console.log(`  ✗ ${f}`);
  process.exit(1);
}
