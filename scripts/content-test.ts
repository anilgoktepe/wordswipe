/**
 * Content pack pipeline — Phase 3A tests.
 * Run: npm run test:content
 *
 * Covers scripts/lib/packPipeline.ts (CSV, pack checks, build, template,
 * report), the fixture sample under content/packs/_fixture-sample/, the two
 * CLIs' exit codes, and the external-service boundaries that
 * docs/content-sources-and-licences.md § 4 relies on.  Every check code is
 * seen to fire on a minimal bad input and to stay quiet on a clean one.
 * The fixture sample is engineering test data, never a language pack.
 */

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { execFileSync, spawnSync } from 'child_process';

import * as P from './lib/packPipeline';
import { checkPackWithEngines } from './lib/packEngineCheck';
import * as B from './lib/packBatch';
import { forbiddenInProduction, productionGraph } from './lib/productionGraph';
import { createHash } from 'crypto';
import type { Issue, PackMeta, SenseRow } from './lib/packPipeline';
import { CORE } from '../src/content/core';
import * as Reg from '../src/content/registry';
import { FIXTURE_DE, FIXTURE_ES, FIXTURE_PACKS } from '../src/content/packs/fixtures';
import type { CoreContent, LanguagePack, LexemeSense } from '../src/content/types';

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
const SRC = path.join(ROOT, 'src');
const SAMPLE_DIR = path.join(ROOT, 'content', 'packs', '_fixture-sample', 'de');

// ─── A small complete core: 3 levels × 6 nouns, so a clean pack is warning-free ──

const TRIPLES: [string, string][] = [
  ['apple', 'manzana'], ['book', 'libro'], ['water', 'agua'], ['house', 'casa'], ['dog', 'perro'], ['car', 'coche'],
  ['door', 'puerta'], ['window', 'ventana'], ['school', 'escuela'], ['city', 'ciudad'], ['family', 'familia'], ['village', 'pueblo'],
  ['beach', 'playa'], ['forest', 'bosque'], ['mountain', 'montaña'], ['river', 'río'], ['lake', 'lago'], ['island', 'isla'],
];
const LEVELS = ['easy', 'medium', 'hard'] as const;
const MINI: CoreContent = {
  coreVersion: 'T1',
  source: { name: 'test core', licence: null, licenceStatus: 'unverified' },
  senses: TRIPLES.map(([lemma], i): LexemeSense => ({
    id: i + 1, senseId: `s${i + 1}`, lemma, pos: 'noun', level: LEVELS[Math.floor(i / 6)], example: `I see the ${lemma} today.`,
  })),
};
const meta = (over: Partial<PackMeta> = {}): PackMeta => ({
  format: 1, lang: 'es', packVersion: 'es-test.1', coreVersion: 'T1', status: 'draft',
  source: { name: 'Test editors', licence: 'CC0-1.0', licenceStatus: 'unverified' },
  sources: { editor: { name: 'Test editor', licence: 'CC0-1.0', licenceStatus: 'unverified', method: 'human' } },
  ...over,
});
const rows = (): SenseRow[] => MINI.senses.map((s, i) => ({
  senseId: s.senseId, wordId: String(s.id), word: s.lemma, partOfSpeech: s.pos!, example: s.example,
  meaning: TRIPLES[i][1], exampleTranslation: `Veo la ${TRIPLES[i][1]} hoy.`,
  source: 'editor', status: 'draft', reviewer: '', notes: '',
}));
const patch = (rs: SenseRow[], senseId: string, over: Partial<SenseRow>): SenseRow[] =>
  rs.map(r => (r.senseId === senseId ? { ...r, ...over } : r));
const asStatus = (rs: SenseRow[], status: string): SenseRow[] =>
  rs.map(r => ({ ...r, status, reviewer: status === 'draft' ? '' : 'Reviewer A' }));
const check = (m: PackMeta, rs: SenseRow[], core: CoreContent = MINI) => P.checkPack(m, rs, core);
const has = (list: Issue[], code: string, senseId?: string) =>
  list.some(i => i.code === code && (senseId === undefined || i.senseId === senseId));
const codes = (list: Issue[]) => [...new Set(list.map(i => i.code))].sort();

/** One-sense pack: for the per-language shape and character rules. */
function one(lang: PackMeta['lang'], pos: LexemeSense['pos'], lemma: string, meaning: string, exampleTr = '', style?: PackMeta['style']) {
  const core: CoreContent = {
    ...MINI,
    senses: [{ id: 1, senseId: 's1', lemma, pos, level: 'easy', example: `I like the ${lemma}.` }],
  };
  const r: SenseRow = {
    senseId: 's1', wordId: '1', word: lemma, partOfSpeech: pos!, example: `I like the ${lemma}.`,
    meaning, exampleTranslation: exampleTr, source: 'editor', status: 'draft', reviewer: '', notes: '',
  };
  return check(meta({ lang, ...(style ? { style } : {}) }), [r], core);
}

// ═══ A. CSV ════════════════════════════════════════════════════════════════════

test('A1 parseCsv: quoted commas, quotes, newlines, CRLF, BOM, empty fields', () => {
  eq(P.parseCsv('a,b,c\n1,2,3\n'), [['a', 'b', 'c'], ['1', '2', '3']], 'plain');
  eq(P.parseCsv('"a,b","say ""hi""","x\ny"\r\n,,\r\n'), [['a,b', 'say "hi"', 'x\ny'], ['', '', '']], 'quoted');
  eq(P.parseCsv('﻿a,b\n1,2'), [['a', 'b'], ['1', '2']], 'BOM and no trailing newline');
  eq(P.parseCsv('a,b\n\n1,2\n'), [['a', 'b'], ['1', '2']], 'blank line skipped');
  eq(P.parseCsv(' a , b \n'), [[' a ', ' b ']], 'fields are not trimmed');
});

test('A2 toCsv / parseCsv round trip, including commas, quotes, newlines, outer spaces', () => {
  const table = [
    ['id', 'text'],
    ['1', 'plain'], ['2', 'a, b'], ['3', 'she said "no"'], ['4', 'line1\nline2'], ['5', ' padded '], ['6', ''], ['7', 'tab\there'], ['8', 'é ñ ß 日本'],
  ];
  eq(P.parseCsv(P.toCsv(table)), table, 'round trip');
});

test('A3 sense rows survive serialise / parse unchanged', () => {
  const rs = patch(rows(), 's2', { notes: 'check "libro", not "tomo"\nsecond line', exampleTranslation: 'Veo el libro, hoy.' });
  const back = P.parseSenseRows(P.serializeSenseRows(rs));
  eq(back.issues, [], 'no issues');
  eq(back.rows, rs, 'same rows');
});

test('A4 parseSenseRows: wrong header and wrong column count are CSV_FORMAT errors', () => {
  const bad = P.parseSenseRows('senseId,wordId,word\ns1,1,apple\n');
  ok(has(bad.issues, 'CSV_FORMAT'), 'header');
  const good = P.serializeSenseRows(rows()).split('\n');
  good[2] = good[2] + ',extra';
  const wide = P.parseSenseRows(good.join('\n'));
  ok(has(wide.issues, 'CSV_FORMAT'), 'row width');
});

test('A5 malformed quotes are CSV_FORMAT errors: open quote at EOF, quote inside an unquoted field', () => {
  const header = P.ROW_COLUMNS.join(',');
  const good = P.serializeSenseRows(rows()).trimEnd().split('\n');
  // an open quote in the last column, with no closing quote anywhere later
  const open = P.parseSenseRows(`${header}\n${good[1]}\n${good[2].replace(/,$/, ',"never closed')}\n`);
  ok(has(open.issues, 'CSV_FORMAT'), 'open quote at EOF');
  const openLast = P.parseSenseRows(`${header}\ns1,1,apple,noun,x,m,e,editor,draft,,"notes never closed\nmore text`);
  ok(has(openLast.issues, 'CSV_FORMAT'), 'open quote in the last column of the last row');
  const inside = P.parseSenseRows(`${header}\ns1,1,apple,noun,x,ma"nzana,e,editor,draft,,\n`);
  ok(has(inside.issues, 'CSV_FORMAT'), 'quote inside an unquoted field');
  const text = P.serializeSenseRows(patch(rows(), 's3', { notes: 'x' })).replace(/,x\n/, ',"unterminated\n');
  ok(has(P.checkPackFiles(JSON.stringify(meta()), text, MINI).errors, 'CSV_FORMAT'), 'checkPackFiles reports it, so pack:validate exits 1');
  eq(P.parseSenseRows(P.serializeSenseRows(rows())).issues, [], 'a well-formed file has no issue');
  eq(P.parseCsv('a,"b ""q"" c",""\n"",x\n'), [['a', 'b "q" c', ''], ['', 'x']], 'empty and doubled-quote fields stay valid');
});

// ═══ B. clean input and stats ══════════════════════════════════════════════════

test('B1 a clean draft pack has no errors and no warnings', () => {
  const r = check(meta(), rows());
  eq(r.errors, [], 'errors');
  eq(r.warnings, [], 'warnings');
});

test('B2 a clean reviewed and a clean verified pack have no errors', () => {
  const reviewed = check(meta({ status: 'reviewed' }), asStatus(rows(), 'reviewed'));
  eq(reviewed.errors, [], 'reviewed errors');
  const v = meta({
    status: 'verified',
    source: { name: 'Test editors', licence: 'CC0-1.0', licenceStatus: 'verified' },
    sources: { editor: { name: 'Test editor', licence: 'CC0-1.0', licenceStatus: 'verified', method: 'human' } },
  });
  const verified = check(v, asStatus(rows(), 'verified'));
  eq(verified.errors, [], 'verified errors');
});

test('B3 stats: rows, translated, coverage, examples, status, source, longest, quiz ratio', () => {
  const rs = patch(patch(rows(), 's4', { meaning: '', exampleTranslation: '' }), 's5', { exampleTranslation: '', meaning: 'perro grande' });
  const { stats } = check(meta(), rs);
  eq(stats.rows, 18, 'rows');
  eq(stats.translated, 17, 'translated');
  eq(stats.coverage, 17 / 18, 'coverage');
  eq(stats.withExample, 16, 'withExample');
  eq(stats.byStatus, { draft: 18 }, 'byStatus');
  eq(stats.bySource, { editor: 17 }, 'bySource (translated rows)');
  eq(stats.longestMeaning, { senseId: 's5', chars: 'perro grande'.length }, 'longest');
  eq(stats.conflictGroups, 0, 'conflict groups');
  eq(stats.quiz.total, 34, 'quiz total = 17 senses × 2 directions');
  eq(stats.quiz.playable, 34, 'quiz playable');
  eq(stats.quiz.ratio, 1, 'ratio');
});

// ═══ C. identity and core ══════════════════════════════════════════════════════

test('C1 ID_UNKNOWN: a sense id the core does not have', () => {
  const rs = [...rows(), { ...rows()[0], senseId: 's999', wordId: '999' }];
  ok(has(check(meta(), rs).errors, 'ID_UNKNOWN', 's999'), 'fires');
});

test('C2 ID_DUP: the same sense id twice', () => {
  const rs = [...rows(), { ...rows()[0] }];
  ok(has(check(meta(), rs).errors, 'ID_DUP', 's1'), 'fires');
});

test('C3 ID_MISMATCH: wordId is not the core id of that sense', () => {
  ok(has(check(meta(), patch(rows(), 's3', { wordId: '4' })).errors, 'ID_MISMATCH', 's3'), 'fires');
});

test('C4 ID_MISSING: warning in a draft pack, error in a reviewed one', () => {
  const draft = check(meta(), rows().filter(r => r.senseId !== 's3'));
  ok(has(draft.warnings, 'ID_MISSING', 's3') && !has(draft.errors, 'ID_MISSING'), 'draft warns');
  const reviewed = check(meta({ status: 'reviewed' }), asStatus(rows(), 'reviewed').filter(r => r.senseId !== 's3'));
  ok(has(reviewed.errors, 'ID_MISSING', 's3'), 'reviewed errors');
});

test('C5 CORE_DRIFT: the read-only English copy differs from the core', () => {
  ok(has(check(meta(), patch(rows(), 's1', { word: 'apples' })).errors, 'CORE_DRIFT', 's1'), 'word');
  ok(has(check(meta(), patch(rows(), 's2', { partOfSpeech: 'verb' })).errors, 'CORE_DRIFT', 's2'), 'pos');
  ok(has(check(meta(), patch(rows(), 's3', { example: 'Edited example.' })).errors, 'CORE_DRIFT', 's3'), 'example');
});

test('C6 CORE_VERSION: pack written for another core version', () => {
  ok(has(check(meta({ coreVersion: 'T0' }), rows()).errors, 'CORE_VERSION'), 'fires');
});

// ═══ D. empty rows ═════════════════════════════════════════════════════════════

test('D1 EMPTY_MEANING: warning in draft and fixture packs, error in reviewed', () => {
  const draft = check(meta(), patch(rows(), 's1', { meaning: '', exampleTranslation: '' }));
  ok(has(draft.warnings, 'EMPTY_MEANING', 's1') && !has(draft.errors, 'EMPTY_MEANING'), 'draft warns');
  const rs = patch(asStatus(rows(), 'reviewed'), 's1', { meaning: '', exampleTranslation: '', status: 'draft', reviewer: '' });
  ok(has(check(meta({ status: 'reviewed' }), rs).errors, 'EMPTY_MEANING', 's1'), 'reviewed errors');
});

test('D2 EMPTY_ROW_REVIEWED: a reviewed or verified row without a meaning, whatever the pack status', () => {
  const rs = patch(rows(), 's2', { meaning: '', exampleTranslation: '', status: 'reviewed', reviewer: 'Reviewer A' });
  ok(has(check(meta(), rs).errors, 'EMPTY_ROW_REVIEWED', 's2'), 'draft pack still errors');
});

// ═══ E. text hygiene and length ════════════════════════════════════════════════

test('E1 UNICODE: not NFC, invisible or control characters, outer and double spaces', () => {
  const bad = (over: Partial<SenseRow>) => has(check(meta(), patch(rows(), 's1', over)).errors, 'UNICODE', 's1');
  ok(bad({ meaning: 'manzana'.replace('n', 'ñ') }), 'decomposed');
  ok(bad({ meaning: 'manz​ana' }), 'zero width space');
  ok(bad({ meaning: 'man‮zana' }), 'bidi override');
  ok(bad({ meaning: 'man\u0007zana' }), 'control');
  ok(bad({ meaning: ' manzana' }), 'leading space');
  ok(bad({ meaning: 'manzana ' }), 'trailing space');
  ok(bad({ meaning: 'manzana  roja' }), 'double space');
  ok(bad({ exampleTranslation: 'Veo  la manzana hoy.' }), 'double space in example');
  ok(bad({ exampleTranslation: 'Veo la\nmanzana hoy.' }), 'newline in example');
  ok(!has(check(meta(), patch(rows(), 's1', { meaning: 'mañana roja'.normalize('NFC') })).errors, 'UNICODE'), 'NFC accents are fine');
});

test('E2 TOO_LONG is an error; LONG_UI is only a warning', () => {
  const long = patch(rows(), 's1', { meaning: 'a'.repeat(61) });
  ok(has(check(meta(), long).errors, 'TOO_LONG', 's1'), 'meaning > 60');
  const longEx = patch(rows(), 's1', { exampleTranslation: `Veo la manzana ${'x'.repeat(290)}` });
  ok(has(check(meta(), longEx).errors, 'TOO_LONG', 's1'), 'example > 300');
  const exact = patch(rows(), 's1', { meaning: 'manzana'.padEnd(60, 'a') });
  ok(!has(check(meta(), exact).errors, 'TOO_LONG'), '60 is allowed');
  const ui = check(meta(), patch(rows(), 's1', { meaning: 'manzana'.padEnd(29, 'a') }));
  ok(has(ui.warnings, 'LONG_UI', 's1') && !has(ui.errors, 'LONG_UI'), '29 chars warns');
  ok(!has(check(meta(), patch(rows(), 's1', { meaning: 'manzana'.padEnd(28, 'a') })).warnings, 'LONG_UI'), '28 chars is fine');
});

// ═══ F. wrong language ═════════════════════════════════════════════════════════

test('F1 WRONG_LANG: a character that cannot occur in that language is an error', () => {
  const err = (lang: PackMeta['lang'], meaning: string) => has(one(lang, 'noun', 'thing', meaning).errors, 'WRONG_LANG');
  for (const lang of ['es', 'pt-BR', 'fr', 'de'] as const) {
    ok(err(lang, 'kapı ğ'), `Turkish ğ in ${lang}`);
    ok(err(lang, 'şey'), `Turkish ş in ${lang}`);
    ok(err(lang, 'kız ı'), `Turkish ı in ${lang}`);
    ok(err(lang, 'İzmir'), `Turkish İ in ${lang}`);
  }
  ok(err('es', 'Straße'), 'ß in es');
  ok(err('fr', 'Straße'), 'ß in fr');
  ok(err('fr', 'año'), 'ñ in fr');
  ok(err('de', 'año'), 'ñ in de');
  ok(err('pt-BR', 'año'), 'ñ in pt-BR');
  ok(err('es', 'coração'), 'ã in es');
  ok(err('de', 'canções'), 'õ in de');
  ok(err('es', 'œuf'), 'œ in es');
  ok(err('pt-BR', 'cœur'), 'œ in pt-BR');
});

test('F2 WRONG_LANG: the characters of that language itself are fine', () => {
  const clean = (lang: PackMeta['lang'], meaning: string) => !has(one(lang, 'noun', 'thing', meaning).errors, 'WRONG_LANG');
  ok(clean('de', 'Straße'), 'ß in de');
  ok(clean('es', 'año'), 'ñ in es');
  ok(clean('pt-BR', 'coração'), 'ã in pt-BR');
  ok(clean('pt-BR', 'canções'), 'õ in pt-BR');
  ok(clean('fr', 'cœur'), 'œ in fr');
  ok(clean('fr', 'garçon'), 'ç in fr');
});

test('F3 WRONG_LANG: an example translation identical to the English example is an error', () => {
  const r = one('es', 'noun', 'thing', 'cosa', 'I like the thing.');
  ok(has(r.errors, 'WRONG_LANG'), 'identical');
  ok(has(one('es', 'noun', 'thing', 'cosa', 'i like  the THING.').errors, 'WRONG_LANG'), 'case and spacing do not hide it');
});

test('F4 WRONG_LANG: meaning identical to the English word is only a warning (UNTRANSLATED?)', () => {
  const r = one('es', 'noun', 'hotel', 'hotel');
  ok(has(r.warnings, 'WRONG_LANG') && !has(r.errors, 'WRONG_LANG'), 'warning, not error');
  ok(r.warnings.some(w => w.message.includes('UNTRANSLATED?')), 'message tag');
});

// ═══ G. part-of-speech shape and articles ═════════════════════════════════════

test('G1 POS_SHAPE de: nouns capitalised, verbs lowercase and ending in -n', () => {
  const w = (pos: LexemeSense['pos'], m: string) => has(one('de', pos, 'thing', m).warnings, 'POS_SHAPE');
  ok(w('noun', 'hund'), 'lowercase noun');
  ok(!w('noun', 'Hund'), 'capital noun');
  ok(!w('noun', 'öffentliche Meinung'), 'noun phrase: the head noun is capitalised');
  ok(w('verb', 'Gehen'), 'capitalised verb');
  ok(w('verb', 'gehe'), 'verb not ending in -n');
  ok(!w('verb', 'gehen'), 'infinitive');
  ok(!w('verb', 'sich erinnern'), 'reflexive');
});

test('G2 POS_SHAPE es / pt-BR / fr verbs', () => {
  const w = (lang: PackMeta['lang'], m: string) => has(one(lang, 'verb', 'thing', m).warnings, 'POS_SHAPE');
  ok(w('es', 'come'), 'es finite form');
  ok(!w('es', 'comer'), 'es -er');
  ok(!w('es', 'levantarse'), 'es reflexive');
  ok(w('pt-BR', 'come'), 'pt finite form');
  ok(!w('pt-BR', 'pôr'), 'pt -ôr');
  ok(!w('pt-BR', 'vir'), 'pt -ir');
  ok(w('fr', 'mange'), 'fr finite form');
  for (const m of ['manger', 'finir', 'prendre', 'devoir', 'se laver']) ok(!w('fr', m), `fr ${m}`);
});

test('G3 POS_SHAPE: nounArticles style forbid / require / allow', () => {
  const w = (lang: PackMeta['lang'], m: string, style?: PackMeta['style']) => has(one(lang, 'noun', 'thing', m, '', style).warnings, 'POS_SHAPE');
  ok(w('es', 'el libro', { nounArticles: 'forbid' }), 'es forbid');
  ok(!w('es', 'libro', { nounArticles: 'forbid' }), 'es forbid, bare noun');
  ok(w('fr', "l'homme", { nounArticles: 'forbid' }), "fr l'");
  ok(w('de', 'Hund', { nounArticles: 'require' }), 'de require');
  ok(!w('de', 'der Hund', { nounArticles: 'require' }), 'de require, with article');
  ok(w('pt-BR', 'livro', { nounArticles: 'require' }), 'pt require');
  ok(!w('pt-BR', 'o livro', { nounArticles: 'require' }), 'pt require, with article');
  ok(!w('es', 'el libro', { nounArticles: 'allow' }) && !w('es', 'libro', { nounArticles: 'allow' }), 'allow');
  ok(!w('es', 'el libro'), 'no style, no rule');
});

// ═══ H. example and meaning ═══════════════════════════════════════════════════

test('H1 EXAMPLE_MEANING: the translation shares no word stem with the meaning', () => {
  const rs = patch(rows(), 's1', { exampleTranslation: 'Hoy hace mucho calor en la ciudad.' });
  ok(has(check(meta(), rs).warnings, 'EXAMPLE_MEANING', 's1'), 'fires');
  ok(!has(check(meta(), patch(rows(), 's1', { exampleTranslation: 'Veo las manzanas rojas.' })).warnings, 'EXAMPLE_MEANING'), 'plural still matches');
  ok(!has(check(meta(), patch(rows(), 's1', { exampleTranslation: 'Veo la MANZANA hoy.' })).warnings, 'EXAMPLE_MEANING'), 'case-insensitive');
  ok(!has(check(meta(), patch(rows(), 's16', { exampleTranslation: 'Veo el rio hoy.', meaning: 'río' })).warnings, 'EXAMPLE_MEANING'), 'accent-insensitive');
  ok(!has(check(meta(), patch(rows(), 's1', { exampleTranslation: '' })).warnings, 'EXAMPLE_MEANING'), 'no example, no check');
});

// ═══ I. conflicts and playability ═════════════════════════════════════════════

test('I1 CONFLICT: two senses sharing a meaning are one reported group', () => {
  const rs = patch(rows(), 's2', { meaning: 'casa', exampleTranslation: '' });
  const r = check(meta(), rs);
  ok(r.warnings.some(w => w.code === 'CONFLICT' && /s2/.test(w.message) && /s4/.test(w.message)), 'group names both senses');
  eq(r.stats.conflictGroups, 1, 'one group');
});

test('I2 CONFLICT follows the language: time/weather conflict in es, not in de', () => {
  const es = P.packToAuthoring(FIXTURE_ES, CORE);
  const de = P.packToAuthoring(FIXTURE_DE, CORE);
  ok(check(es.meta, es.rows, CORE).warnings.some(w => w.code === 'CONFLICT' && /s52/.test(w.message) && /s504/.test(w.message)), 'es');
  ok(!check(de.meta, de.rows, CORE).warnings.some(w => w.code === 'CONFLICT'), 'de');
});

test('I3 QUIZ_UNPLAYABLE: warning in draft, error in reviewed; MATCH_POOL warns', () => {
  const small: CoreContent = { ...MINI, senses: MINI.senses.slice(0, 3) };
  const three = rows().slice(0, 3);
  const draft = check(meta(), three, small);
  ok(has(draft.warnings, 'QUIZ_UNPLAYABLE') && !has(draft.errors, 'QUIZ_UNPLAYABLE'), 'draft warns');
  ok(has(draft.warnings, 'MATCH_POOL'), 'match pool warns');
  ok(draft.stats.quiz.ratio < 1, 'ratio below 1');
  const reviewed = check(meta({ status: 'reviewed' }), asStatus(three, 'reviewed'), small);
  ok(has(reviewed.errors, 'QUIZ_UNPLAYABLE'), 'reviewed errors');
  ok(!has(reviewed.errors, 'MATCH_POOL') && has(reviewed.warnings, 'MATCH_POOL'), 'MATCH_POOL stays a warning');
});

test('I4 a level with 5+ mutually non-conflicting meanings has no MATCH_POOL warning; 4 conflicting-down to <5 warns', () => {
  ok(!has(check(meta(), rows()).warnings, 'MATCH_POOL'), 'clean');
  const rs = patch(patch(rows(), 's2', { meaning: 'manzana', exampleTranslation: '' }), 's3', { meaning: 'manzana', exampleTranslation: '' });
  ok(has(check(meta(), rs).warnings, 'MATCH_POOL'), 'easy level has only 4 distinct meanings left');
});

// ═══ J. provenance and status ═════════════════════════════════════════════════

test('J1 SOURCE_UNKNOWN: a row source that is not in meta.sources', () => {
  ok(has(check(meta(), patch(rows(), 's1', { source: 'ghost' })).errors, 'SOURCE_UNKNOWN', 's1'), 'unknown');
  ok(has(check(meta(), patch(rows(), 's1', { source: '' })).errors, 'SOURCE_UNKNOWN', 's1'), 'empty on a translated row');
});

test('J2 SOURCE_META: a meta source missing name / licence / licenceStatus / method', () => {
  const full = { name: 'x', licence: 'CC0-1.0', licenceStatus: 'unverified', method: 'human' } as const;
  for (const k of ['name', 'licence', 'licenceStatus', 'method'] as const) {
    const src: Record<string, unknown> = { ...full };
    delete src[k];
    ok(has(check(meta({ sources: { editor: src as never } }), rows()).errors, 'SOURCE_META'), `missing ${k}`);
  }
  ok(has(check(meta({ sources: { editor: { ...full, method: 'telepathy' as never } } }), rows()).errors, 'SOURCE_META'), 'unknown method');
});

test('J3 STATUS_RANK: a pack cannot rank above its lowest row; fixture packs hold fixture rows only', () => {
  const rs = patch(asStatus(rows(), 'reviewed'), 's1', { status: 'draft', reviewer: '' });
  ok(has(check(meta({ status: 'reviewed' }), rs).errors, 'STATUS_RANK'), 'reviewed pack, draft row');
  const v = patch(asStatus(rows(), 'verified'), 's1', { status: 'reviewed' });
  ok(has(check(meta({ status: 'verified' }), v).errors, 'STATUS_RANK'), 'verified pack, reviewed row');
  ok(has(check(meta({ status: 'fixture' }), rows()).errors, 'STATUS_RANK'), 'fixture pack, draft rows');
  ok(has(check(meta(), patch(rows(), 's1', { status: 'fixture' })).errors, 'STATUS_RANK'), 'fixture row in a draft pack');
  ok(has(check(meta(), patch(rows(), 's1', { status: 'bogus' })).errors, 'STATUS_RANK'), 'unknown row status');
  ok(!has(check(meta({ status: 'draft' }), asStatus(rows(), 'verified')).errors, 'STATUS_RANK'), 'a pack may rank below its rows');
});

test('J4 REVIEWER_MISSING: reviewed and verified rows name their reviewer', () => {
  const rs = patch(asStatus(rows(), 'reviewed'), 's1', { reviewer: '  ' });
  ok(has(check(meta({ status: 'reviewed' }), rs).errors, 'REVIEWER_MISSING', 's1'), 'reviewed');
  ok(!has(check(meta(), rows()).errors, 'REVIEWER_MISSING'), 'draft rows need none');
});

test('J4b REVIEWER_AI: a reviewed or verified row cannot name an AI as its reviewer; a person passes', () => {
  for (const status of ['reviewed', 'verified'] as const) {
    for (const name of ['Claude', 'Claude Sonnet 4', 'gpt-4o', 'OpenAI', 'Gemini', 'AI', 'Fable', 'Haiku', 'Opus']) {
      const rs = patch(asStatus(rows(), status), 's1', { reviewer: name });
      ok(has(check(meta({ status }), rs).errors, 'REVIEWER_AI', 's1'), `${status} row reviewed by ${name}`);
    }
    ok(!has(check(meta({ status }), asStatus(rows(), status)).errors, 'REVIEWER_AI'), `${status} row, human reviewer`);
  }
  ok(!has(check(meta(), patch(rows(), 's1', { reviewer: 'Claude' })).errors, 'REVIEWER_AI'), 'draft rows are not signed off, so the name is not judged');
});

test('J5 VERIFIED_LICENCE: verified packs and rows need verified licences', () => {
  const unverified = meta({ status: 'verified' });
  ok(has(check(unverified, asStatus(rows(), 'verified')).errors, 'VERIFIED_LICENCE'), 'verified pack, unverified licences');
  const onlyPack = meta({
    status: 'verified',
    source: { name: 'Test editors', licence: 'CC0-1.0', licenceStatus: 'unverified' },
    sources: { editor: { name: 'e', licence: 'CC0-1.0', licenceStatus: 'verified', method: 'human' } },
  });
  ok(has(check(onlyPack, asStatus(rows(), 'verified')).errors, 'VERIFIED_LICENCE'), 'pack source unverified');
  const rowOnly = meta({
    status: 'reviewed',
    source: { name: 'Test editors', licence: 'CC0-1.0', licenceStatus: 'verified' },
  });
  const rs = patch(asStatus(rows(), 'reviewed'), 's1', { status: 'verified' });
  ok(has(check(rowOnly, rs).errors, 'VERIFIED_LICENCE', 's1'), 'verified row, unverified row source');
  ok(!has(check(meta({ status: 'reviewed' }), asStatus(rows(), 'reviewed')).errors, 'VERIFIED_LICENCE'), 'reviewed needs no verified licence');
});

test('J6 SOURCE_FIXTURE: a fixture-method source never backs a draft / reviewed / verified pack, and a fixture pack uses only fixture sources', () => {
  const fixtureSrc = { name: 'fixture', licence: 'CC0-1.0', licenceStatus: 'verified', method: 'fixture' } as const;
  const humanSrc = { name: 'editor', licence: 'CC0-1.0', licenceStatus: 'verified', method: 'human' } as const;
  const verifiedSource = { name: 'Test editors', licence: 'CC0-1.0', licenceStatus: 'verified' } as const;
  for (const status of ['draft', 'reviewed', 'verified'] as const) {
    const m = meta({ status, source: verifiedSource, sources: { editor: fixtureSrc } });
    ok(has(check(m, asStatus(rows(), status)).errors, 'SOURCE_FIXTURE'), `${status} pack with a fixture source`);
  }
  const unused = meta({ sources: { editor: humanSrc, spare: fixtureSrc } });
  ok(has(check(unused, rows()).errors, 'SOURCE_FIXTURE'), 'a fixture source in meta.sources is an error even when no row uses it');
  ok(!has(check(meta({ sources: { editor: humanSrc } }), rows()).errors, 'SOURCE_FIXTURE'), 'human source in a draft pack is fine');
  const fx = (sources: PackMeta['sources']) => meta({ status: 'fixture', sources });
  const fxRows = rows().map(r => ({ ...r, source: 'fixture', status: 'fixture' }));
  ok(!has(check(fx({ fixture: fixtureSrc }), fxRows).errors, 'SOURCE_FIXTURE'), 'fixture pack with a fixture source');
  ok(has(check(fx({ fixture: humanSrc }), fxRows).errors, 'SOURCE_FIXTURE'), 'fixture pack with a human source');
  ok(has(check(fx({ fixture: fixtureSrc, editor: humanSrc }), fxRows).errors, 'SOURCE_FIXTURE'), 'fixture pack with an extra human source');
});

test('J7 the committed fixture sample cannot be promoted to verified by editing its status', () => {
  const a = P.packToAuthoring(FIXTURE_DE, CORE);
  const promoted: PackMeta = {
    ...a.meta, status: 'verified',
    source: { ...a.meta.source, licence: 'CC0-1.0', licenceStatus: 'verified' },
    sources: { fixture: { ...a.meta.sources.fixture, licence: 'CC0-1.0', licenceStatus: 'verified' } },
  };
  const promotedRows = a.rows.map(r => ({ ...r, status: 'verified', reviewer: 'Reviewer A' }));
  const r = P.checkPack(promoted, promotedRows, CORE);
  ok(has(r.errors, 'SOURCE_FIXTURE'), `laundered sample is rejected: ${JSON.stringify(codes(r.errors))}`);
  eq(P.checkPack(a.meta, a.rows, CORE).errors, [], 'the real sample stays clean');
});

// ═══ K. registry and file-level problems ══════════════════════════════════════

test('J8 prototype packs: accepted by parseMeta, rank like draft, never strict', () => {
  ok(P.parseMeta({ ...meta({ status: 'prototype' }) }).meta !== null, 'parseMeta accepts prototype');
  const clean = check(meta({ status: 'prototype' }), rows());
  eq(codes(clean.errors), [], 'clean prototype pack has no errors');
  const gaps = check(meta({ status: 'prototype' }), patch(rows().slice(1), 's2', { meaning: '' }));
  ok(has(gaps.warnings, 'ID_MISSING') && !has(gaps.errors, 'ID_MISSING'), 'ID_MISSING is a warning, as in draft');
  ok(has(gaps.warnings, 'EMPTY_MEANING') && !has(gaps.errors, 'EMPTY_MEANING'), 'EMPTY_MEANING is a warning, as in draft');
  ok(has(check(meta({ status: 'prototype' }), patch(rows(), 's1', { status: 'prototype' })).errors, 'STATUS_RANK', 's1'), 'prototype is not a row status');
  ok(has(check(meta({ status: 'prototype' }), patch(rows(), 's1', { status: 'fixture' })).errors, 'STATUS_RANK', 's1'), 'no fixture rows in a prototype pack');
  const fxSrc = { name: 'f', licence: 'CC0-1.0', licenceStatus: 'unverified', method: 'fixture' } as const;
  ok(has(check(meta({ status: 'prototype', sources: { editor: fxSrc } }), rows()).errors, 'SOURCE_FIXTURE'), 'no fixture source in a prototype pack');
});

test('J9 UNKNOWN_ORIGIN: a source of unknown method backs draft / prototype rows only', () => {
  const unknownSrc = { name: 'legacy', licence: 'unknown', licenceStatus: 'unverified', method: 'unknown' } as const;
  const withUnknown = (status: PackMeta['status']) => meta({ status, sources: { editor: { name: 'e', licence: 'CC0-1.0', licenceStatus: 'unverified', method: 'human' }, legacy: unknownSrc } });
  ok(!has(check(withUnknown('draft'), rows()).errors, 'SOURCE_META'), 'unknown is a valid method');
  for (const status of ['draft', 'prototype'] as const) {
    const r = check(withUnknown(status), patch(rows(), 's1', { source: 'legacy' }));
    ok(!has(r.errors, 'UNKNOWN_ORIGIN'), `${status} row of unknown origin is allowed`);
  }
  const reviewedRow = patch(rows(), 's1', { source: 'legacy', status: 'reviewed', reviewer: 'Reviewer A' });
  ok(has(check(withUnknown('draft'), reviewedRow).errors, 'UNKNOWN_ORIGIN', 's1'), 'reviewed row of unknown origin');
  const verifiedRow = patch(rows(), 's1', { source: 'legacy', status: 'verified', reviewer: 'Reviewer A' });
  ok(has(check(withUnknown('draft'), verifiedRow).errors, 'UNKNOWN_ORIGIN', 's1'), 'verified row of unknown origin');
  const reviewedPack = patch(asStatus(rows(), 'reviewed'), 's2', { source: 'legacy' });
  ok(has(check(withUnknown('reviewed'), reviewedPack).errors, 'UNKNOWN_ORIGIN', 's2'), 'reviewed pack using an unknown-origin source');
  ok(!has(check(withUnknown('reviewed'), asStatus(rows(), 'reviewed')).errors, 'UNKNOWN_ORIGIN'), 'declared but unused is not an error');
  const fx = meta({ status: 'fixture', sources: { fixture: unknownSrc } });
  ok(has(check(fx, rows().map(r => ({ ...r, source: 'fixture', status: 'fixture' }))).errors, 'SOURCE_FIXTURE'), 'a fixture pack may not use an unknown-method source');
});

test('K1 REGISTRY: the registry\'s own validatePack errors are surfaced', () => {
  ok(has(check(meta({ packVersion: '' }), rows()).errors, 'REGISTRY'), 'empty packVersion');
  ok(has(check(meta({ lang: 'xx' as never }), rows()).errors, 'REGISTRY'), 'unsupported lang');
  ok(!has(check(meta(), rows()).errors, 'REGISTRY'), 'clean');
});

test('K2 checkPackFiles: bad JSON, bad meta, bad CSV become errors, never exceptions', () => {
  const csv = P.serializeSenseRows(rows());
  const good = P.checkPackFiles(JSON.stringify(meta()), csv, MINI);
  eq(good.errors, [], 'good');
  ok(has(P.checkPackFiles('{nope', csv, MINI).errors, 'META'), 'invalid JSON');
  ok(has(P.checkPackFiles('[]', csv, MINI).errors, 'META'), 'not an object');
  ok(has(P.checkPackFiles(JSON.stringify({ ...meta(), status: 'published' }), csv, MINI).errors, 'META'), 'status not authorable');
  ok(!has(P.checkPackFiles(JSON.stringify({ ...meta(), status: 'prototype' }), csv, MINI).errors, 'META'), 'prototype is authorable since Phase 3B.0');
  ok(has(P.checkPackFiles(JSON.stringify({ ...meta(), sources: undefined }), csv, MINI).errors, 'META'), 'no sources');
  ok(has(P.checkPackFiles(JSON.stringify(meta()), 'a,b\n1,2\n', MINI).errors, 'CSV_FORMAT'), 'bad csv');
});

// ═══ L. buildLanguagePack ═════════════════════════════════════════════════════

test('L1 buildLanguagePack: runtime fields only, empty meanings omitted, empty example omitted', () => {
  const rs = patch(patch(rows(), 's1', { meaning: '', exampleTranslation: '' }), 's2', { exampleTranslation: '' });
  const pack = P.buildLanguagePack(meta({ style: { nounArticles: 'forbid' } }), rs);
  eq(pack.translations.length, 17, 'translations');
  ok(!pack.translations.some(t => t.senseId === 's1'), 'empty row omitted');
  eq(pack.translations.find(t => t.senseId === 's2'), { senseId: 's2', meaning: 'libro' }, 'no empty exampleTranslation key');
  eq(pack.translations.find(t => t.senseId === 's3'), { senseId: 's3', meaning: 'agua', exampleTranslation: 'Veo la agua hoy.' }, 'full');
  eq(Object.keys(pack).sort(), ['coreVersion', 'format', 'lang', 'packVersion', 'source', 'status', 'translations'], 'no authoring-only keys');
  eq(pack.source, meta().source, 'source carried');
});

test('L2 a built pack passes the registry; fixtures are offered only with allowFixture', () => {
  const { meta: m, rows: rs } = P.packToAuthoring(FIXTURE_DE, CORE);
  const pack = P.buildLanguagePack(m, rs);
  const report = Reg.validatePack(pack);
  eq(report.errors, [], 'validatePack');
  Reg.resetRegistry();
  try {
    const refused = Reg.registerPack(pack);
    ok(!refused.ok && !Reg.isMeaningLangOffered('de'), 'refused without allowFixture');
    const accepted = Reg.registerPack(pack, { allowFixture: true });
    ok(accepted.ok && Reg.isMeaningLangOffered('de'), 'offered with allowFixture');
    eq(Reg.getVocabulary('de')?.length, 36, 'vocabulary');
  } finally { Reg.resetRegistry(); }
});

test('L3 wordsFromPack is the mapping getVocabulary uses', () => {
  Reg.resetRegistry();
  try {
    Reg.registerPack(FIXTURE_DE, { allowFixture: true });
    eq(Reg.wordsFromPack(FIXTURE_DE, CORE), Reg.getVocabulary('de'), 'same words');
  } finally { Reg.resetRegistry(); }
});

// ═══ M. fixture sample ════════════════════════════════════════════════════════

test('M1 packToAuthoring is lossless: every fixture pack builds back to itself', () => {
  const sorted = (p: LanguagePack) => JSON.stringify({ ...p, translations: [...p.translations].sort((a, b) => (a.senseId < b.senseId ? -1 : 1)) });
  for (const fx of FIXTURE_PACKS) {
    const a = P.packToAuthoring(fx, CORE);
    eq(sorted(P.buildLanguagePack(a.meta, a.rows)), sorted(fx), `${fx.lang} round trip`);
    eq(a.meta.status, 'fixture', `${fx.lang} keeps fixture status`);
    ok(a.rows.every(r => r.status === 'fixture' && r.source === 'fixture'), `${fx.lang} rows`);
    eq(check(a.meta, a.rows, CORE).errors, [], `${fx.lang} validates with no errors`);
  }
});

test('M2 the committed sample is exactly what the exporter produces, and validates', () => {
  const a = P.packToAuthoring(FIXTURE_DE, CORE);
  const metaText = fs.readFileSync(path.join(SAMPLE_DIR, 'meta.json'), 'utf8');
  const csvText = fs.readFileSync(path.join(SAMPLE_DIR, 'senses.csv'), 'utf8');
  eq(metaText, P.serializeMeta(a.meta), 'meta.json matches the exporter');
  eq(csvText, P.serializeSenseRows(a.rows), 'senses.csv matches the exporter');
  const r = P.checkPackFiles(metaText, csvText, CORE);
  eq(r.errors, [], 'no errors');
  eq(JSON.parse(metaText).status, 'fixture', 'fixture status');
  eq(r.stats.rows, 36, 'rows');
  eq(r.stats.coverage, 36 / CORE.senses.length, 'coverage');
  ok(r.warnings.some(w => w.code === 'ID_MISSING'), 'missing senses are reported as warnings, not hidden');
});

test('M3 the sample is not presented as a pack: nothing under src/content/packs, nothing registered', () => {
  ok(!fs.existsSync(path.join(SRC, 'content', 'packs', 'de.ts')), 'no de pack in src');
  const packFiles = fs.readdirSync(path.join(SRC, 'content', 'packs')).sort();
  eq(packFiles.filter(f => !f.endsWith('.generated.ts')), ['fixtures.ts', 'tr.ts'], 'src/content/packs: only pack:generate output besides the fixtures and tr');
  ok(/engineering test fixture/i.test(JSON.parse(fs.readFileSync(path.join(SAMPLE_DIR, 'meta.json'), 'utf8')).source.name), 'source name says fixture');
});

// ═══ N. template ═══════════════════════════════════════════════════════════════

test('N1 templateFor: one row per core sense, English filled, translation empty, draft', () => {
  const t = P.templateFor('de', CORE);
  eq(t.rows.length, CORE.senses.length, 'row count');
  eq(CORE.senses.length, 1000, 'the core has 1000 senses');
  // Phase 3B.2.1: rows come in the canonical order of content/core/senses.csv (not CORE.senses' app order)
  eq(t.rows.map(r => r.senseId), P.repoCoreOrder(), 'canonical core row order');
  const rowOf = new Map(t.rows.map(r => [r.senseId, r]));
  CORE.senses.forEach((s, i) => {
    const r = rowOf.get(s.senseId);
    if (!r) throw new Error(`row for ${s.senseId} is missing`);
    if (r.senseId !== s.senseId || r.wordId !== String(s.id) || r.word !== s.lemma
      || r.partOfSpeech !== (s.pos ?? '') || r.example !== s.example) throw new Error(`row ${i} differs from the core`);
    if (r.meaning !== '' || r.exampleTranslation !== '' || r.status !== 'draft' || r.reviewer !== '') throw new Error(`row ${i} is not empty draft`);
  });
  eq(t.meta.status, 'draft', 'draft');
  eq(t.meta.lang, 'de', 'lang');
  eq(t.meta.coreVersion, CORE.coreVersion, 'core version');
  eq(t.meta.source.licenceStatus, 'unverified', 'licence unverified');
  eq(P.parseSenseRows(t.csv).rows, t.rows, 'csv round trip');
  const r = check(t.meta, t.rows, CORE);
  ok(!codes(r.errors).some(c => c.startsWith('ID_') || c.startsWith('CORE_')), 'template matches the core');
  ok(has(r.warnings, 'EMPTY_MEANING'), 'empty meanings are warnings in a draft');
  ok(has(r.errors, 'SOURCE_META'), 'the skeleton must be filled in before it validates');
});

test('N2 writeTemplate writes both files into a fresh directory and refuses to overwrite', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pack-tpl-'));
  try {
    const written = P.writeTemplate(tmp, 'fr', CORE);
    eq(written.map(p => path.basename(p)).sort(), ['meta.json', 'senses.csv'], 'files');
    eq(P.parseSenseRows(fs.readFileSync(path.join(tmp, 'fr', 'senses.csv'), 'utf8')).rows.length, 1000, 'csv rows');
    let threw = false;
    try { P.writeTemplate(tmp, 'fr', CORE); } catch { threw = true; }
    ok(threw, 'second write refuses');
    fs.writeFileSync(path.join(tmp, 'fr', 'meta.json'), 'hand edited');
    eq(fs.readFileSync(path.join(tmp, 'fr', 'meta.json'), 'utf8'), 'hand edited', 'existing file untouched');
    fs.mkdirSync(path.join(tmp, 'es'));
    fs.writeFileSync(path.join(tmp, 'es', 'senses.csv'), 'x');
    let half = false;
    try { P.writeTemplate(tmp, 'es', CORE); } catch { half = true; }
    ok(half && !fs.existsSync(path.join(tmp, 'es', 'meta.json')), 'refuses before writing anything when either file exists');
    let badLang = false;
    try { P.writeTemplate(tmp, 'xx', CORE); } catch { badLang = true; }
    ok(badLang, 'unsupported language refused');
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
});

// ═══ O. report and CLIs ═══════════════════════════════════════════════════════

test('O1 formatReport: stats, issues grouped by code, and the human-review notice', () => {
  const r = check(meta(), patch(patch(rows(), 's1', { meaning: '' }), 's2', { meaning: 'x'.repeat(61) }));
  const text = P.formatReport(r).join('\n');
  ok(/coverage/i.test(text) && /translated/i.test(text), 'stats');
  ok(text.includes('EMPTY_MEANING') && text.includes('TOO_LONG'), 'codes');
  ok(text.includes('Automated checks do not prove translation quality; every language needs an independent human language review.'), 'notice');
  const many = P.formatReport(check(meta(), []), { maxPerCode: 3 }).filter(l => l.includes('ID_MISSING'));
  ok(many.length <= 5, 'long groups are truncated');
});

test('O2 validate-pack CLI: exit 0 on the sample, exit 1 on a broken copy', () => {
  const tsx = path.join(ROOT, 'node_modules', '.bin', 'tsx');
  const script = path.join(ROOT, 'scripts', 'validate-pack.ts');
  const out = execFileSync(tsx, [script, SAMPLE_DIR], { cwd: ROOT, encoding: 'utf8' });
  ok(out.includes('Automated checks do not prove translation quality'), 'notice printed');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pack-bad-'));
  try {
    fs.copyFileSync(path.join(SAMPLE_DIR, 'meta.json'), path.join(tmp, 'meta.json'));
    fs.writeFileSync(path.join(tmp, 'senses.csv'), fs.readFileSync(path.join(SAMPLE_DIR, 'senses.csv'), 'utf8').replace('Buch', 'Buş'));
    const bad = spawnSync(tsx, [script, tmp], { cwd: ROOT, encoding: 'utf8' });
    eq(bad.status, 1, 'exit code on a broken pack');
    ok(`${bad.stdout}`.includes('WRONG_LANG'), 'the error is named');
    const missing = spawnSync(tsx, [script, path.join(tmp, 'nope')], { cwd: ROOT, encoding: 'utf8' });
    eq(missing.status, 1, 'exit code on a missing directory');
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
});

test('O3 export-pack-template CLI without --write prints a plan and writes nothing', () => {
  const tsx = path.join(ROOT, 'node_modules', '.bin', 'tsx');
  const script = path.join(ROOT, 'scripts', 'export-pack-template.ts');
  const before = fs.existsSync(path.join(ROOT, 'content', 'packs', 'de'));
  const out = execFileSync(tsx, [script, 'de'], { cwd: ROOT, encoding: 'utf8' });
  ok(/dry run|--write/i.test(out), 'says it is a dry run');
  eq(fs.existsSync(path.join(ROOT, 'content', 'packs', 'de')), before, 'nothing written');
  eq(spawnSync(tsx, [script, 'xx'], { cwd: ROOT, encoding: 'utf8' }).status, 1, 'unknown language exits 1');
});

test('O4 pack:validate: the folder name must equal meta.lang (checkPackFiles and the CLI)', () => {
  const metaText = fs.readFileSync(path.join(SAMPLE_DIR, 'meta.json'), 'utf8');
  const csvText = fs.readFileSync(path.join(SAMPLE_DIR, 'senses.csv'), 'utf8');
  ok(has(P.checkPackFiles(metaText, csvText, CORE, '/x/content/packs/fr').errors, 'LANG_FOLDER'), 'de pack in an fr folder');
  eq(P.checkPackFiles(metaText, csvText, CORE, '/x/content/packs/_fixture-sample/de').errors, [], 'the sample layout is fine');
  eq(P.checkPackFiles(metaText, csvText, CORE).errors, [], 'no folder given, nothing to compare');
  const tsx = path.join(ROOT, 'node_modules', '.bin', 'tsx');
  const script = path.join(ROOT, 'scripts', 'validate-pack.ts');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pack-lang-'));
  try {
    for (const name of ['fr', 'de']) {
      fs.mkdirSync(path.join(tmp, name));
      fs.copyFileSync(path.join(SAMPLE_DIR, 'meta.json'), path.join(tmp, name, 'meta.json'));
      fs.copyFileSync(path.join(SAMPLE_DIR, 'senses.csv'), path.join(tmp, name, 'senses.csv'));
    }
    const wrong = spawnSync(tsx, [script, path.join(tmp, 'fr')], { cwd: ROOT, encoding: 'utf8' });
    eq(wrong.status, 1, 'exit code when the folder is fr but meta.lang is de');
    ok(`${wrong.stdout}`.includes('LANG_FOLDER'), 'the error is named');
    const right = spawnSync(tsx, [script, path.join(tmp, 'de') + path.sep], { cwd: ROOT, encoding: 'utf8' });
    eq(right.status, 0, `exit code when the folder is de (stdout: ${right.stdout.slice(0, 300)})`);
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
});

// ═══ P. external-service boundaries (docs/content-sources-and-licences.md § 4) ═══

function stripComments(s: string): string {
  return s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`\\])\/\/.*$/gm, '$1');
}
interface Imp { spec: string; clause: string }
function importsOf(source: string): Imp[] {
  const out: Imp[] = [];
  const code = stripComments(source);
  for (const m of code.matchAll(/(?:import|export)\s+(?:type\s+)?(?:([\w*{}\s,$]+?)\s+from\s+)?['"]([^'"]+)['"]/g)) out.push({ spec: m[2], clause: (m[1] ?? '').replace(/\s+/g, ' ').trim() });
  for (const m of code.matchAll(/(?:require|import)\(\s*['"]([^'"]+)['"]\s*\)/g)) out.push({ spec: m[1], clause: '' });
  return out;
}
const baseOf = (spec: string) => spec.replace(/\/index$/, '').split('/').pop()!.replace(/\.(tsx?|js)$/, '');
const mentions = (source: string, id: string) => new RegExp(`\\b${id}\\b`).test(stripComments(source));

/** `files` maps a path relative to src/ (forward slashes) to its source text. */
function boundaryViolations(files: Record<string, string>): string[] {
  const v: string[] = [];
  for (const [file, text] of Object.entries(files)) {
    if (file.startsWith('navigation/')) {
      if (importsOf(text).some(i => baseOf(i.spec) === 'DiscoverWordsScreen') || mentions(text, 'DiscoverWordsScreen') || /\bDiscoverWords\b/.test(stripComments(text))) {
        v.push(`${file}: navigation registers or imports DiscoverWordsScreen`);
      }
    }
    for (const i of importsOf(text)) {
      const b = baseOf(i.spec);
      if (b === 'useWordEnrichment' && file !== 'hooks/useWordEnrichment.ts') v.push(`${file}: imports useWordEnrichment`);
      if (b === 'translationService' && file !== 'services/translationService.ts') v.push(`${file}: imports translationService`);
      if (b === 'vocabularyService' && file !== 'context/AppContext.tsx' && file !== 'services/vocabularyService.ts'
        && (/\b(?:getWords|getApiWord|_fetchApiWords)\b/.test(i.clause) || i.clause === '' || i.clause.startsWith('*'))) {
        v.push(`${file}: imports the API vocabulary from vocabularyService (${i.clause || 'bare'})`);
      }
      if (b === 'wordEnrichment' && file !== 'hooks/useWordEnrichment.ts' && file !== 'screens/SettingsScreen.tsx' && file !== 'services/wordEnrichment.ts') {
        v.push(`${file}: imports wordEnrichment`);
      }
      if (b === 'wordEnrichment' && file === 'screens/SettingsScreen.tsx' && i.clause !== '{ clearEnrichmentCache }') {
        v.push(`${file}: imports more than clearEnrichmentCache from wordEnrichment (${i.clause || 'bare'})`);
      }
    }
    if (mentions(text, 'getSupplementaryApiWords') && file !== 'context/AppContext.tsx' && file !== 'screens/DiscoverWordsScreen.tsx') {
      v.push(`${file}: references getSupplementaryApiWords`);
    }
    // Unregistered today and referenced by no src file: a NEW import or rendering site fails here.
    if (!file.startsWith('navigation/') && file !== 'screens/DiscoverWordsScreen.tsx' && mentions(text, 'DiscoverWordsScreen')) {
      v.push(`${file}: references DiscoverWordsScreen`);
    }
    // The API vocabulary reaches the app only through AppContext's getSupplementaryApiWords (read-only, no progress).
    if (file === 'context/AppContext.tsx' && /\bgetSupplementaryApiWords\s*(?:\?\.)?\(/.test(stripComments(text))) {
      v.push(`${file}: calls getSupplementaryApiWords`);
    }
  }
  return v;
}
function readSrc(dir = SRC, rel = ''): Record<string, string> {
  const out: Record<string, string> = {};
  for (const e of fs.readdirSync(path.join(dir, rel), { withFileTypes: true })) {
    const r = rel ? `${rel}/${e.name}` : e.name;
    if (e.isDirectory()) Object.assign(out, readSrc(dir, r));
    else if (/\.(ts|tsx)$/.test(e.name)) out[r] = fs.readFileSync(path.join(dir, r), 'utf8');
  }
  return out;
}

test('P1 the real src tree keeps every external-service boundary', () => {
  const files = readSrc();
  ok(Object.keys(files).length > 50, 'read the src tree');
  ok('screens/DiscoverWordsScreen.tsx' in files && 'services/translationService.ts' in files, 'the guarded files exist');
  eq(boundaryViolations(files), [], 'violations');
});

test('P2 boundary rules fire on synthetic violations and stay quiet on legitimate use', () => {
  const v = (files: Record<string, string>) => boundaryViolations(files);
  ok(v({ 'navigation/AppNavigator.tsx': "import { DiscoverWordsScreen } from '../screens/DiscoverWordsScreen';" }).length === 1, 'navigation import');
  ok(v({ 'navigation/TabNavigator.tsx': '<Stack.Screen name="DiscoverWords" component={X} />' }).length === 1, 'navigation route name');
  ok(v({ 'navigation/AppNavigator.tsx': '// DiscoverWordsScreen is not registered' }).length === 0, 'a comment is not registration');
  ok(v({ 'screens/AddWordScreen.tsx': "import { translateWord } from '../services/translationService';" }).length === 1, 'translationService import');
  ok(v({ 'screens/X.tsx': "const t = require('../services/translationService');" }).length === 1, 'translationService require');
  ok(v({ 'screens/X.tsx': "const m = await import('../hooks/useWordEnrichment');" }).length === 1, 'dynamic import');
  ok(v({ 'screens/FlashcardScreen.tsx': "import { useWordEnrichment } from '../hooks/useWordEnrichment';" }).length === 1, 'useWordEnrichment import');
  ok(v({ 'screens/AddWordScreen.tsx': '// services/translationService is kept but no longer called here' }).length === 0, 'comments mention freely');
  ok(v({ 'screens/QuizScreen.tsx': 'const w = await getSupplementaryApiWords();' }).length === 1, 'getSupplementaryApiWords elsewhere');
  ok(v({ 'context/AppContext.tsx': 'const getSupplementaryApiWords = () => 1;', 'screens/DiscoverWordsScreen.tsx': 'getSupplementaryApiWords()' }).length === 0, 'the two allowed files');
  ok(v({ 'screens/QuizScreen.tsx': "import { getWordEnrichment } from '../services/wordEnrichment';" }).length === 1, 'wordEnrichment elsewhere');
  ok(v({ 'hooks/useWordEnrichment.ts': "import { getWordEnrichment } from '../services/wordEnrichment';" }).length === 0, 'the hook may import it');
  ok(v({ 'screens/SettingsScreen.tsx': "import { clearEnrichmentCache } from '../services/wordEnrichment';" }).length === 0, 'Settings: clearEnrichmentCache only');
  ok(v({ 'screens/SettingsScreen.tsx': "import { clearEnrichmentCache, getWordEnrichment } from '../services/wordEnrichment';" }).length === 1, 'Settings importing more');
  ok(v({ 'screens/SettingsScreen.tsx': "import * as WE from '../services/wordEnrichment';" }).length === 1, 'Settings namespace import');
  ok(v({ 'screens/FlashcardScreen.tsx': "import { getWords } from '../services/vocabularyService';" }).length === 1, 'getWords outside AppContext');
  ok(v({ 'utils/x.ts': "import { Word, getApiWord as api } from '../services/vocabularyService';" }).length === 1, 'getApiWord, aliased');
  ok(v({ 'hooks/x.ts': "import { getLocalWords, _fetchApiWords } from '../services/vocabularyService';" }).length === 1, '_fetchApiWords');
  ok(v({ 'screens/X.tsx': "import * as VS from '../services/vocabularyService';" }).length === 1, 'namespace import cannot be checked, so it is refused');
  ok(v({ 'screens/X.tsx': "const VS = require('../services/vocabularyService');" }).length === 1, 'require cannot be checked, so it is refused');
  ok(v({ 'screens/X.tsx': "export { getWords } from '../services/vocabularyService';" }).length === 1, 're-export of getWords');
  ok(v({ 'screens/X.tsx': "// import { getWords } from '../services/vocabularyService';" }).length === 0, 'commented import');
  ok(v({ 'context/AppContext.tsx': "import { Word, getWords, WordSource } from '../services/vocabularyService';" }).length === 0, 'AppContext may import getWords');
  ok(v({ 'screens/X.tsx': "import { getLocalWords, getEffectiveVocab, Word, normalizeWordKey } from '../services/vocabularyService';" }).length === 0, 'the local-vocabulary helpers are fine anywhere');
  ok(v({ 'context/AppContext.tsx': 'useEffect(() => { getSupplementaryApiWords().then(setX); }, []);' }).length === 1, 'AppContext calling getSupplementaryApiWords');
  ok(v({ 'context/AppContext.tsx': 'getSupplementaryApiWords?.()' }).length === 1, 'optional call');
  ok(v({ 'context/AppContext.tsx': 'const getSupplementaryApiWords = (): Promise<Word[]> =>\n    getWords({ source: \'api\' });\n<P value={{ getSupplementaryApiWords }} />\n  getSupplementaryApiWords: () => Promise<Word[]>;' }).length === 0, 'definition, interface and context value are not calls');
  ok(v({ 'screens/HomeScreen.tsx': "import { DiscoverWordsScreen } from './DiscoverWordsScreen';" }).length === 1, 'DiscoverWordsScreen imported outside navigation');
  ok(v({ 'components/X.tsx': 'return <DiscoverWordsScreen />;' }).length === 1, 'DiscoverWordsScreen rendered');
  ok(v({ 'screens/DiscoverWordsScreen.tsx': 'export default function DiscoverWordsScreen() {}' }).length === 0, 'its own file');
  ok(v({ 'screens/HomeScreen.tsx': '// DiscoverWordsScreen is unregistered' }).length === 0, 'a comment is not a rendering site');
});

// ═══ R. pack:generate ═══════════════════════════════════════════════════════════

const sha = (text: string) => createHash('sha256').update(text, 'utf8').digest('hex');
const mini = () => ({ metaText: P.serializeMeta(meta()), csvText: P.serializeSenseRows(rows()) });
const gen = (m = mini(), core: CoreContent = MINI, dir = 'content/packs/es') => P.generatePackModule(m.metaText, m.csvText, dir, core, dir);
const errorCodes = (g: P.GeneratedPack) => [...new Set(g.errors.map(e => e.code))].sort();

test('R1 generatePackModule: deterministic, header says what it is, body is buildLanguagePack in core order', () => {
  const a = gen();
  const b = gen();
  ok(a.ok && b.ok, `generated: ${JSON.stringify(a.ok ? '' : a.errors)}`);
  if (!a.ok || !b.ok) return;
  eq(a.source, b.source, 'two runs, same bytes');
  eq([a.file, a.constName], ['es.generated.ts', 'ES_PACK'], 'file and export name');
  const m = mini();
  for (const needle of [
    'GENERATED', 'do not edit', 'content/packs/es', sha(m.metaText), sha(m.csvText), 'packVersion', 'es-test.1', 'coreVersion', 'T1', 'status', 'draft',
    'not imported by app code', 'unreleased-pack test door',
  ]) ok(a.source.includes(needle), `header mentions ${JSON.stringify(needle)}`);
  // language-test M11 forbids the option name anywhere under src/, generated files included.
  ok(!/allowUnreleased/.test(a.source), 'header does not name the registry option (M11)');
  ok(a.source.endsWith('\n') && !a.source.endsWith('\n\n'), 'one trailing newline');
  ok(a.source.includes('export const ES_PACK: LanguagePack = {'), 'typed export');
  const reversed = gen({ ...m, csvText: P.serializeSenseRows([...rows()].reverse()) });
  ok(reversed.ok, 'reversed rows generate');
  if (reversed.ok) eq(reversed.source.slice(reversed.source.indexOf('export const')), a.source.slice(a.source.indexOf('export const')), 'translations follow the core order, not the CSV order');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pack-gen-mod-'));
  try {
    const f = path.join(tmp, a.file);
    fs.writeFileSync(f, a.source);
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const loaded = require(f).ES_PACK;
    eq(loaded, P.buildLanguagePack(meta(), rows()), 'the module evaluates to buildLanguagePack(meta, rows)');
    eq(Object.keys(loaded), ['format', 'lang', 'packVersion', 'coreVersion', 'status', 'source', 'translations'], 'stable key order');
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
  const pt = gen({ metaText: P.serializeMeta(meta({ lang: 'pt-BR' })), csvText: P.serializeSenseRows(patch(rows(), 's15', { meaning: 'montanha', exampleTranslation: 'Veo la montanha hoy.' })) }, MINI, 'content/packs/pt-BR');
  ok(pt.ok && pt.file === 'pt-BR.generated.ts' && pt.constName === 'PT_BR_PACK', `pt-BR: ${JSON.stringify(pt.ok ? [pt.file, pt.constName] : pt.errors)}`);
});

test('R2 generatePackModule refuses: check errors, stale coreVersion, incomplete coverage, fixture status; nothing is produced', () => {
  const m = mini();
  const withRows = (rs: SenseRow[], metaOver: Partial<PackMeta> = {}) => ({ metaText: P.serializeMeta(meta(metaOver)), csvText: P.serializeSenseRows(rs) });
  ok(gen(m).ok, 'baseline generates');
  const bad = gen(withRows(patch(rows(), 's1', { meaning: '  manzana ' })));
  ok(!bad.ok && errorCodes(bad).length > 0, 'a check error refuses');
  const stale = gen(withRows(rows(), { coreVersion: 'OLD' }));
  ok(!stale.ok && errorCodes(stale).includes('CORE_VERSION') && stale.errors.some(e => /OLD/.test(e.message)), `stale coreVersion: ${JSON.stringify(errorCodes(stale))}`);
  const incomplete = gen(withRows(patch(rows(), 's3', { meaning: '', exampleTranslation: '' })));
  ok(!incomplete.ok && errorCodes(incomplete).includes('GENERATE_INCOMPLETE'), `incomplete: ${JSON.stringify(errorCodes(incomplete))}`);
  ok(!incomplete.ok && incomplete.errors.some(e => /s3/.test(e.message)), 'names the missing sense');
  const fixture = gen(withRows(rows().map(r => ({ ...r, status: 'fixture', source: 'editor' })), { status: 'fixture' }));
  ok(!fixture.ok && errorCodes(fixture).includes('GENERATE_FIXTURE'), `fixture: ${JSON.stringify(errorCodes(fixture))}`);
  const wrongFolder = gen(m, MINI, 'content/packs/de');
  ok(!wrongFolder.ok && errorCodes(wrongFolder).includes('LANG_FOLDER'), 'folder must be meta.lang');
  const notJson = P.generatePackModule('{', m.csvText, 'content/packs/es', MINI);
  ok(!notJson.ok, 'unreadable meta.json refuses, never throws');
  // The source dir is written into the header comment: a line break would end the comment and inject code.
  for (const dir of ['content/packs/es\nexport const X = 1;', 'content/packs/es\r', 'content/packs/es\u2028x', 'content/packs/\u0000es']) {
    const r = P.generatePackModule(m.metaText, m.csvText, dir, MINI);
    ok(!r.ok && errorCodes(r).includes('GENERATE_SOURCE_DIR') && r.source === '', `control character in source dir ${JSON.stringify(dir)} refuses`);
  }
});

/** A complete Spanish pack over the real core: every sense a distinct meaning. */
function fullEs(): { metaText: string; csvText: string } {
  const t = P.templateFor('es');
  const m: PackMeta = {
    ...t.meta,
    source: { name: 'Test editors', licence: 'CC0-1.0', licenceStatus: 'unverified' },
    sources: { editor: { name: 'Test editor', licence: 'CC0-1.0', licenceStatus: 'unverified', method: 'human' } },
  };
  return { metaText: P.serializeMeta(m), csvText: P.serializeSenseRows(t.rows.map(r => ({ ...r, meaning: `palabra ${r.wordId}`, source: 'editor' }))) };
}

test('R3 pack:generate CLI: writes src/content/packs/<lang>.generated.ts, is byte-stable, --check never writes, refusals write nothing', () => {
  const tsx = path.join(ROOT, 'node_modules', '.bin', 'tsx');
  const script = path.join(ROOT, 'scripts', 'generate-pack.ts');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pack-gen-cli-'));
  const dir = path.join(root, 'content', 'packs', 'es');
  const out = path.join(root, 'src', 'content', 'packs', 'es.generated.ts');
  const run = (args: string[]) => spawnSync(tsx, [script, ...args, '--root', root], { cwd: ROOT, encoding: 'utf8' });
  const authoring = () => [fs.readFileSync(path.join(dir, 'meta.json'), 'utf8'), fs.readFileSync(path.join(dir, 'senses.csv'), 'utf8')];
  try {
    const f = fullEs();
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'meta.json'), f.metaText);
    fs.writeFileSync(path.join(dir, 'senses.csv'), f.csvText);

    const missing = run([dir, '--check']);
    eq(missing.status, 1, `--check with no file: ${missing.stdout}${missing.stderr}`);
    ok(!fs.existsSync(out), '--check never writes');

    const first = run([dir]);
    eq(first.status, 0, `generate: ${first.stdout}${first.stderr}`);
    ok(fs.existsSync(out), 'file written under src/content/packs');
    const bytes = fs.readFileSync(out, 'utf8');
    eq(authoring(), [f.metaText, f.csvText], 'the authoring files are untouched');
    ok(bytes.includes(sha(f.metaText)) && bytes.includes(sha(f.csvText)), 'header carries the sha256 of both authoring files');

    eq(run([dir]).status, 0, 'second run');
    ok(fs.readFileSync(out, 'utf8') === bytes, 'byte-identical on a second run');
    eq(run([dir, '--check']).status, 0, '--check on an up-to-date file');

    fs.writeFileSync(out, bytes + '// edited by hand\n');
    const drift = run([dir, '--check']);
    eq(drift.status, 1, `--check on a hand-edited file: ${drift.stdout}${drift.stderr}`);
    ok(fs.readFileSync(out, 'utf8') === bytes + '// edited by hand\n', '--check does not repair the file');
    fs.writeFileSync(out, bytes);

    fs.writeFileSync(path.join(dir, 'senses.csv'), f.csvText.replace('palabra 1,', 'palabra uno,'));
    eq(run([dir, '--check']).status, 1, '--check after the authoring CSV changed');
    ok(fs.readFileSync(out, 'utf8') === bytes, 'still not written');
    fs.writeFileSync(path.join(dir, 'senses.csv'), f.csvText);

    fs.rmSync(out);
    const stale = JSON.parse(f.metaText); stale.coreVersion = '1';
    fs.writeFileSync(path.join(dir, 'meta.json'), JSON.stringify(stale, null, 2));
    const refusedStale = run([dir]);
    eq(refusedStale.status, 1, `stale coreVersion: ${refusedStale.stdout}${refusedStale.stderr}`);
    ok(!fs.existsSync(out), 'no file for a stale pack');
    fs.writeFileSync(path.join(dir, 'meta.json'), f.metaText);

    fs.writeFileSync(path.join(dir, 'senses.csv'), f.csvText.replace('palabra 1,', ','));
    const refusedIncomplete = run([dir]);
    eq(refusedIncomplete.status, 1, `incomplete coverage: ${refusedIncomplete.stdout}${refusedIncomplete.stderr}`);
    ok(!fs.existsSync(out), 'no file for an incomplete pack');
    fs.writeFileSync(path.join(dir, 'senses.csv'), f.csvText);

    eq(run([path.join(root, 'content', 'packs', 'nope')]).status, 1, 'missing directory');
    eq(run([]).status, 1, 'no directory given');
    eq(run([dir, '--bogus']).status, 1, 'unknown flag');
    ok(!fs.existsSync(out), 'nothing written by any refusal');

    // the generated module is a valid pack that only tests and the QA lab can register
    eq(run([dir]).status, 0, 'regenerate');
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const pack = require(out).ES_PACK as LanguagePack;
    ok(Reg.validatePack(pack).ok, `validatePack: ${JSON.stringify(Reg.validatePack(pack).errors.slice(0, 3))}`);
    eq(Reg.validatePack(pack).coverage, 1, 'complete');
    try {
      const refused = Reg.registerPack(pack);
      ok(!refused.ok && /allowUnreleased/.test(refused.errors.join(' ')), `refused without allowUnreleased: ${JSON.stringify(refused.errors)}`);
      ok(!Reg.offeredMeaningLangs().includes('es'), 'not offered after the refusal');
      const accepted = Reg.registerPack(pack, { allowUnreleased: true });
      ok(accepted.ok, `accepted with allowUnreleased: ${JSON.stringify(accepted.errors)}`);
      eq(checkPackWithEngines(pack), [], 'the real quiz and Word Match engines accept the generated pack');
    } finally { Reg.resetRegistry(); }
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('O1 sortPackCsv (pack:sort): rows move into the core order, every field of every senseId unchanged; refuses what it cannot reorder byte-exactly', () => {
  const trText = fs.readFileSync(path.join(ROOT, 'content/packs/tr/senses.csv'), 'utf8');
  const ORDER = P.coreCsvOrder(fs.readFileSync(path.join(ROOT, P.CORE_SENSES_CSV), 'utf8'));
  eq(ORDER.length, 1000, 'core order: 1,000 senses');
  const body = P.parseSenseRows(trText).rows;
  const csvOf = (rows: SenseRow[]) => P.serializeSenseRows(rows);
  eq(csvOf(body), trText, 'fixture: the committed tr pack is in serializer form');
  // the committed tr pack is in core order: swap two blocks the way es was
  const shuffled = csvOf([...body.slice(100, 200), ...body.slice(0, 100), ...body.slice(200)]);
  const sorted = P.sortPackCsv(shuffled, ORDER);
  eq(sorted.problems, [], 'no problems');
  ok(sorted.changed, 'changed');
  eq(sorted.csv, trText, 'back to the canonical file, byte for byte');
  eq(sorted.moved, 200, 'rows whose position changed');
  const again = P.sortPackCsv(sorted.csv, ORDER);
  ok(!again.changed && again.csv === sorted.csv, 'idempotent');
  // what it refuses (and never returns a csv for)
  const refuse = (text: string, re: RegExp, label: string) => { const r = P.sortPackCsv(text, ORDER); ok(r.csv === null && r.problems.some(p => re.test(p)), `${label}: ${JSON.stringify(r.problems.slice(0, 2))}`); };
  refuse(csvOf([body[1], body[0], body[0]]), /duplicate/, 'a duplicate senseId');
  refuse(csvOf([body[0], { ...body[1], senseId: 's999999' }]), /not a core sense/, 'a sense the core does not have');
  refuse(csvOf([body[1], body[0]]).replace(',noun,', ',"noun",'), /canonical/, 'a file that is not in the serializer\'s form (quoting would change)');
  refuse('senseId,meaning\ns1,x\n', /header/, 'a broken header');
  // the check the CLI runs on its own output
  ok(P.sameRowsBySenseId(P.parseSenseRows(shuffled).rows, P.parseSenseRows(sorted.csv!).rows), 'same rows by senseId');
  const tampered = P.parseSenseRows(sorted.csv!).rows.map((r, i) => (i === 3 ? { ...r, notes: 'x' } : r));
  ok(!P.sameRowsBySenseId(P.parseSenseRows(shuffled).rows, tampered), 'a changed field is detected');
});

test('O3 ROW_ORDER: pack:validate and pack:generate refuse a real pack out of core order; fixtures are exempt; every committed real pack is in order', () => {
  const ORDER = P.coreCsvOrder(fs.readFileSync(path.join(ROOT, P.CORE_SENSES_CSV), 'utf8'));
  const trDir = path.join(ROOT, 'content/packs/tr');
  const tr = P.loadPackDir(trDir);
  const rows = P.parseSenseRows(tr.csvText).rows;
  const swapped = P.serializeSenseRows([rows[1], rows[0], ...rows.slice(2)]);
  const codesOf = (r: { errors: Issue[] }) => r.errors.map(e => e.code);
  ok(codesOf(P.checkPackFiles(tr.metaText, swapped, CORE, trDir, ORDER)).includes('ROW_ORDER'), 'tr with two rows swapped');
  ok(!codesOf(P.checkPackFiles(tr.metaText, tr.csvText, CORE, trDir, ORDER)).includes('ROW_ORDER'), 'tr as committed');
  ok(!codesOf(P.checkPackFiles(tr.metaText, swapped, CORE, trDir)).includes('ROW_ORDER'), 'no order given, no order rule (library callers that pass none)');
  // a real pack location (content/packs/<lang>) cannot opt out of the order by
  // declaring itself a fixture (3B.2.2); the fixture sample folder can
  const fixtureMeta = JSON.stringify({ ...JSON.parse(tr.metaText), status: 'fixture' });
  ok(codesOf(P.checkPackFiles(fixtureMeta, swapped, CORE, trDir, ORDER)).includes('ROW_ORDER'), 'a real folder whose meta says fixture is still ordered');
  const deDir = path.join(ROOT, 'content/packs/_fixture-sample/de');
  const de = P.loadPackDir(deDir);
  const deRows = P.parseSenseRows(de.csvText).rows;
  const deSwapped = P.serializeSenseRows([deRows[1], deRows[0], ...deRows.slice(2)]);
  ok(!codesOf(P.checkPackFiles(de.metaText, deSwapped, CORE, deDir, ORDER)).includes('ROW_ORDER'), 'a fixture folder (_fixture-sample) keeps its own order');
  ok(!codesOf(P.checkPackFiles(fixtureMeta, swapped, CORE, undefined, ORDER)).includes('ROW_ORDER'), 'no folder given: a fixture meta keeps its own order (in-memory callers)');
  const gen = P.generatePackModule(tr.metaText, swapped, 'content/packs/tr', CORE, trDir, ORDER);
  ok(!gen.ok && gen.errors.some(e => e.code === 'ROW_ORDER'), 'pack:generate refuses it too');
  // every real pack committed today
  const real = fs.readdirSync(path.join(ROOT, 'content/packs'), { withFileTypes: true }).filter(e => e.isDirectory() && !e.name.startsWith('_')).map(e => e.name);
  ok(real.includes('es') && real.includes('tr'), `real packs: ${real.join(', ')}`);
  for (const lang of real) eq(P.rowOrderProblem(P.parseSenseRows(P.loadPackDir(path.join(ROOT, 'content/packs', lang)).csvText).rows, ORDER), null, `${lang} is in core order`);
  // the CLI wires the order in
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wordswipe-order-'));
  try {
    fs.mkdirSync(path.join(tmp, 'tr'));
    fs.writeFileSync(path.join(tmp, 'tr', 'meta.json'), tr.metaText);
    fs.writeFileSync(path.join(tmp, 'tr', 'senses.csv'), swapped);
    const tsx = path.join(ROOT, 'node_modules', '.bin', 'tsx');
    const v = spawnSync(tsx, [path.join(ROOT, 'scripts/validate-pack.ts'), path.join(tmp, 'tr')], { cwd: ROOT, encoding: 'utf8' });
    ok(v.status === 1 && /ROW_ORDER/.test(v.stdout + v.stderr), `pack:validate CLI: ${v.status}`);
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
});

test('O5 pack:generate --all: every generatable real pack is found and checked; missing, stale and orphan modules fail; tr and fixtures are not generated', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wordswipe-genall-'));
  const tsx = path.join(ROOT, 'node_modules', '.bin', 'tsx');
  const cli = (args: string[]) => spawnSync(tsx, [path.join(ROOT, 'scripts/generate-pack.ts'), '--root', root, ...args], { cwd: ROOT, encoding: 'utf8' });
  const outOf = (r: ReturnType<typeof cli>) => `${r.stdout}${r.stderr}`;
  const copy = (from: string, to: string) => { fs.mkdirSync(path.dirname(path.join(root, to)), { recursive: true }); fs.copyFileSync(path.join(ROOT, from), path.join(root, to)); };
  try {
    for (const f of ['meta.json', 'senses.csv']) {
      copy(`content/packs/es/${f}`, `content/packs/es/${f}`);
      copy(`content/packs/tr/${f}`, `content/packs/tr/${f}`);
      copy(`content/packs/_fixture-sample/de/${f}`, `content/packs/_fixture-sample/de/${f}`);
    }
    copy('src/content/packs/es.generated.ts', 'src/content/packs/es.generated.ts');
    const clean = cli(['--all', '--check']);
    eq(clean.status, 0, `es in sync: ${outOf(clean)}`);
    ok(/es\.generated\.ts/.test(clean.stdout) && !/tr\.generated|de\.generated/.test(clean.stdout), `checks es only (tr is built in, _fixture-sample is a fixture): ${clean.stdout}`);
    // a second real pack with no module yet
    const ptMeta = { ...JSON.parse(fs.readFileSync(path.join(ROOT, 'content/packs/es/meta.json'), 'utf8')), lang: 'pt-BR', packVersion: 'pt-BR-draft.0' };
    fs.mkdirSync(path.join(root, 'content/packs/pt-BR'));
    fs.writeFileSync(path.join(root, 'content/packs/pt-BR/meta.json'), JSON.stringify(ptMeta, null, 2) + '\n');
    // es rows stand in for a Portuguese pack; drop the letters only Spanish has (WRONG_LANG)
    fs.writeFileSync(path.join(root, 'content/packs/pt-BR/senses.csv'), fs.readFileSync(path.join(ROOT, 'content/packs/es/senses.csv'), 'utf8').replace(/ñ/g, 'n').replace(/[¿¡]/g, ''));
    const missing = cli(['--all', '--check']);
    ok(missing.status === 1 && /pt-BR\.generated\.ts is missing/.test(outOf(missing)), `a new pack without its module: ${outOf(missing)}`);
    eq(cli(['--all']).status, 0, 'generate all');
    ok(fs.existsSync(path.join(root, 'src/content/packs/pt-BR.generated.ts')) && !fs.existsSync(path.join(root, 'src/content/packs/tr.generated.ts')), 'writes pt-BR, never tr');
    eq(cli(['--all', '--check']).status, 0, 'all in sync');
    fs.appendFileSync(path.join(root, 'src/content/packs/pt-BR.generated.ts'), '// edited\n');
    ok(cli(['--all', '--check']).status === 1, 'a stale module');
    eq(cli(['--all']).status, 0, 'regenerated');
    fs.writeFileSync(path.join(root, 'src/content/packs/fr.generated.ts'), 'export {};\n');
    const orphan = cli(['--all', '--check']);
    ok(orphan.status === 1 && /fr\.generated\.ts/.test(outOf(orphan)), `a module with no authoring pack: ${outOf(orphan)}`);
    fs.rmSync(path.join(root, 'src/content/packs/fr.generated.ts'));
    fs.mkdirSync(path.join(root, 'content/packs/fr'));
    fs.writeFileSync(path.join(root, 'content/packs/fr/senses.csv'), 'x\n');
    const noMeta = cli(['--all', '--check']);
    ok(noMeta.status === 1 && /content\/packs\/fr/.test(outOf(noMeta)), `a pack folder without meta.json fails closed: ${outOf(noMeta)}`);
    fs.rmSync(path.join(root, 'content/packs/fr'), { recursive: true });
    ok(cli(['--all', 'content/packs/es']).status === 1, '--all takes no directory');
    // determinism: two runs give the same bytes
    const first = fs.readFileSync(path.join(root, 'src/content/packs/pt-BR.generated.ts'), 'utf8');
    eq(cli(['--all']).status, 0, 'regenerate');
    eq(fs.readFileSync(path.join(root, 'src/content/packs/pt-BR.generated.ts'), 'utf8'), first, 'same input, same module');
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('O2 pack:sort CLI: --check reports the order, writing touches senses.csv only', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wordswipe-sort-'));
  try {
    const dir = path.join(root, 'tr');
    fs.mkdirSync(dir);
    const trText = fs.readFileSync(path.join(ROOT, 'content/packs/tr/senses.csv'), 'utf8');
    const meta = fs.readFileSync(path.join(ROOT, 'content/packs/tr/meta.json'), 'utf8');
    const rows = P.parseSenseRows(trText).rows;
    fs.writeFileSync(path.join(dir, 'meta.json'), meta);
    fs.writeFileSync(path.join(dir, 'senses.csv'), P.serializeSenseRows([rows[1], rows[0], ...rows.slice(2)]));
    const tsx = path.join(ROOT, 'node_modules', '.bin', 'tsx');
    const cli = (args: string[]) => spawnSync(tsx, [path.join(ROOT, 'scripts/sort-pack.ts'), ...args], { cwd: ROOT, encoding: 'utf8' });
    const check = cli([dir, '--check']);
    eq(check.status, 1, `--check on an unsorted pack: ${check.stdout}${check.stderr}`);
    eq(cli([dir]).status, 0, 'sort');
    eq(fs.readFileSync(path.join(dir, 'senses.csv'), 'utf8'), trText, 'sorted file');
    eq(fs.readFileSync(path.join(dir, 'meta.json'), 'utf8'), meta, 'meta.json untouched');
    eq(cli([dir, '--check']).status, 0, '--check on a sorted pack');
    eq(cli([]).status, 1, 'no directory');
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('R4 pack:generate output is never imported by app code; the registry built-ins stay Turkish only', () => {
  const generated = fs.readdirSync(path.join(SRC, 'content', 'packs')).filter(f => f.endsWith('.generated.ts')).map(f => f.replace(/\.ts$/, ''));
  const files = readSrc();
  for (const base of generated) {
    const users = Object.entries(files).filter(([f, text]) => !f.endsWith(`${base}.ts`) && new RegExp(`['"][^'"]*\\b${base.replace(/[.-]/g, '\\$&')}['"]`).test(text)).map(([f]) => f);
    eq(users, [], `${base} is imported by app code`);
  }
  Reg.resetRegistry();
  eq(Reg.offeredMeaningLangs(), ['tr'], 'built-ins: Turkish only');
  eq(Reg.listMeaningLanguages().filter(l => l.offered).map(l => l.lang), ['tr'], 'offered languages');
  // every committed generated pack passes the real engines (none exist until a pack is generated)
  for (const base of generated) {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require(path.join(SRC, 'content', 'packs', base)) as Record<string, LanguagePack>;
    for (const [name, pack] of Object.entries(mod)) eq(checkPackWithEngines(pack), [], `${base} ${name}`);
  }
});

test('R4b the production graph from package.json main (index.js → App.js → src) never reaches a generated or fixture pack', () => {
  const g = productionGraph(ROOT);
  eq(g.errors, [], 'graph errors');
  ok(g.files.includes('index.js') && g.files.includes('App.js'), `the root entry files are in the graph: ${g.files.slice(0, 5).join(', ')}`);
  ok(g.files.filter(f => f.startsWith('src/')).length > 50, `the graph reaches the app sources (${g.files.length} files)`);
  ok(g.files.includes('src/content/registry.ts') && g.files.includes('src/content/packs/tr.ts'), 'the registry and the built-in Turkish pack are reached');
  eq(g.unresolved, [], 'every relative import resolves (an unresolved edge could hide a module)');
  eq(forbiddenInProduction(g.files), [], 'forbidden modules reachable from the app entry');

  // regression: the root entry files are part of the check, not only src/
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wordswipe-r4b-'));
  try {
    const put = (rel: string, text: string) => { fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true }); fs.writeFileSync(path.join(root, rel), text); };
    put('package.json', JSON.stringify({ main: 'index.js' }));
    put('src/content/packs/es.generated.ts', 'export const ES_PACK = {};\n');
    put('src/content/packs/fixtures.ts', 'export const FIXTURE_PACKS = [];\n');
    put('src/content/registry.ts', 'export const x = 1;\n');
    put('src/screens/Home.native.tsx', "import { x } from '../content/registry';\n");
    put('src/screens/Home.tsx', 'export {};\n');
    const leakFrom = (indexJs: string, appJs: string) => { put('index.js', indexJs); put('App.js', appJs); return forbiddenInProduction(productionGraph(root).files); };
    eq(leakFrom("import App from './App';\n", "import Home from './src/screens/Home';\n"), [], 'clean temp app');
    ok(leakFrom("import App from './App';\n", "import { ES_PACK } from './src/content/packs/es.generated';\n").some(m => /es\.generated/.test(m)), 'App.js importing the draft pack is caught');
    ok(leakFrom("import './src/content/packs/fixtures';\nimport App from './App';\n", 'export default 1;\n').some(m => /fixtures/.test(m)), 'index.js importing the fixtures is caught');
    ok(leakFrom("const App = require('./App');\n", "export default import('./src/content/packs/es.generated');\n").some(m => /es\.generated/.test(m)), 'require() and dynamic import() are followed');
    put('src/screens/Home.native.tsx', "import { ES_PACK } from '../content/packs/es.generated';\n");
    ok(leakFrom("import App from './App';\n", "import Home from './src/screens/Home';\n").some(m => /es\.generated/.test(m)), 'a platform variant (.native.tsx) is followed too');
    put('src/screens/Home.native.tsx', 'export {};\n');
    put('content/packs/es/meta.json', '{}\n');
    ok(leakFrom("import App from './App';\n", "import meta from './content/packs/es/meta.json';\n").some(m => /content\/packs\/es\/meta\.json/.test(m)), 'a JSON authoring file is in the graph (security review 3B.2.1)');
    ok(leakFrom("import App from './App';\n", 'const p = require(`./src/content/packs/es.generated`);\n').some(m => /es\.generated/.test(m)), 'a template-literal require() is followed');
    put('package.json', JSON.stringify({ main: 'missing.js' }));
    ok(productionGraph(root).errors.some(e => /main/.test(e)), 'a main that does not resolve is an error, not an empty (clean) graph');
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('R5 checkPackWithEngines: the fixture packs are fine; a pool that cannot make 4 options, a conflict or an unregistrable pack is reported', () => {
  for (const pack of FIXTURE_PACKS) eq(checkPackWithEngines(pack), [], `fixture ${pack.lang}`);
  const wrong = (patchOf: (p: LanguagePack) => LanguagePack) => checkPackWithEngines(patchOf(FIXTURE_ES));
  const tiny = wrong(p => ({ ...p, translations: p.translations.slice(0, 3) }));
  ok(tiny.some(m => /options/.test(m)), `3 senses cannot fill a four-option question: ${JSON.stringify(tiny.slice(0, 3))}`);
  ok(tiny.some(m => /Word Match/.test(m)), `nor a Word Match round: ${JSON.stringify(tiny.slice(0, 3))}`);
  const same = wrong(p => ({ ...p, translations: p.translations.map((t, i) => (i < 2 ? { ...t, meaning: 'igual' } : t)) }));
  eq(same, [], 'two senses with one meaning are kept out of each other\'s questions and rounds by the engines');
  const unregistrable = wrong(p => ({ ...p, coreVersion: 'OLD' }));
  ok(unregistrable.length === 1 && /register/i.test(unregistrable[0]), `stale pack: ${JSON.stringify(unregistrable)}`);
  eq(Reg.offeredMeaningLangs(), ['tr'], 'the helper leaves the registry as it found it');
});

// ═══ S. pack:batch — batch production tools (Phase 3B.2.4) ═══════════════════════

const CORE_CSV_TEXT = fs.readFileSync(path.join(ROOT, 'content', 'core', 'senses.csv'), 'utf8');
const throwsLike = (fn: () => unknown, re: RegExp, label: string) => {
  try { fn(); } catch (e) { ok(re.test(String((e as Error).message)), `${label}: wrong error ${(e as Error).message}`); return; }
  throw new Error(`${label}: did not throw`);
};

test('S1 pack:batch split: canonical pack order in batches of 200, English sense only (id, lemma, POS, core gloss, example)', () => {
  const tpl = P.templateFor('de');
  const batches = B.splitBatches(tpl.csv, CORE_CSV_TEXT, 200);
  eq(batches.length, 5, 'five batches');
  const lines = batches.map(b => b.trimEnd().split('\n'));
  eq(lines.map(l => l.length), [200, 200, 200, 200, 200], 'two hundred each');
  eq(lines.flat().map(l => l.split('\t')[0]), tpl.rows.map(r => r.senseId), 'pack order, nothing lost or repeated');
  const gloss = new Map(P.parseCsv(CORE_CSV_TEXT).slice(1).map(r => [`s${r[0]}`, r[3]]));
  for (const l of lines.flat()) {
    const c = l.split('\t');
    eq(c.length, 5, `${c[0]} columns`);
    eq(c[3], gloss.get(c[0]), `${c[0]} gloss from core`);
  }
  ok(!lines.flat().some(l => /\t(ev|casa|maison)\b/.test(l)), 'no meaning of another pack leaks into the input');
});

function miniPack(n = 3): { csv: string; ids: string[]; inTsv: string } {
  const tpl = P.templateFor('de');
  const table = P.parseCsv(tpl.csv).slice(0, n + 1);
  const inTsv = B.splitBatches(P.toCsv(table), CORE_CSV_TEXT, 200)[0];
  return { csv: P.toCsv(table), ids: table.slice(1).map(r => r[0]), inTsv };
}
const col = (csv: string, id: string, name: string) => { const t = P.parseCsv(csv); return t.find(r => r[0] === id)![t[0].indexOf(name)]; };

test('S2 pack:batch apply: fills meaning, example and source; rejects wrong order, missing, extra, duplicate, column count and spacing', () => {
  const m = miniPack();
  const out = m.ids.map((id, i) => `${id}\tWort${i}\tDas ist Satz ${i}.`).join('\n');
  const r = B.applyBatch(m.csv, m.inTsv, out, { lang: 'de', source: 'claude-de-2026-12' });
  eq([r.applied, r.filled, r.total], [3, 3, 3], 'counts');
  eq([col(r.csv, m.ids[1], 'meaning'), col(r.csv, m.ids[1], 'exampleTranslation'), col(r.csv, m.ids[1], 'source')], ['Wort1', 'Das ist Satz 1.', 'claude-de-2026-12'], 'row filled');
  const lines = out.split('\n');
  throwsLike(() => B.applyBatch(m.csv, m.inTsv, [lines[1], lines[0], lines[2]].join('\n'), { lang: 'de', source: 'x' }), /want/, 'order');
  throwsLike(() => B.applyBatch(m.csv, m.inTsv, lines.slice(0, 2).join('\n'), { lang: 'de', source: 'x' }), /rows/, 'missing');
  throwsLike(() => B.applyBatch(m.csv, m.inTsv, [...lines, lines[0]].join('\n'), { lang: 'de', source: 'x' }), /rows/, 'extra');
  throwsLike(() => B.applyBatch(m.csv, m.inTsv, [lines[0], lines[0], lines[2]].join('\n'), { lang: 'de', source: 'x' }), /want|duplicate/, 'duplicate');
  throwsLike(() => B.applyBatch(m.csv, m.inTsv, [lines[0], `${m.ids[1]}\tWort`, lines[2]].join('\n'), { lang: 'de', source: 'x' }), /columns/, 'columns');
  throwsLike(() => B.applyBatch(m.csv, m.inTsv, [lines[0], `${m.ids[1]}\tWort  eins\tSatz.`, lines[2]].join('\n'), { lang: 'de', source: 'x' }), /spacing/, 'double space');
  throwsLike(() => B.applyBatch(m.csv, m.inTsv, [lines[0], `${m.ids[1]}\t\tSatz.`, lines[2]].join('\n'), { lang: 'de', source: 'x' }), /empty/, 'empty');
  eq(col(m.csv, m.ids[1], 'meaning'), '', 'a rejected batch changes nothing');
});

test('S3 pack:batch typography: NFC for every language; U+202F before ? ! ; : only in fr; German ß, ẞ and umlauts kept', () => {
  eq(B.typography('de', 'Gru\u0308n'), 'Grün', 'NFD umlaut → NFC');
  eq(B.typography('de', 'Wie geht\u2019s?'), "Wie geht's?", 'curly apostrophe → ASCII, no space before ?');
  eq(B.typography('de', 'Straße GROẞ'), 'Straße GROẞ', 'ß and ẞ kept');
  eq(B.typography('fr', 'Vraiment ?'), 'Vraiment\u202F?', 'fr narrow no-break space');
  eq(B.typography('es', '¿Qué ?'), '¿Qué ?', 'no French rule outside fr');
});

test('S4 pack:batch fix: a meaning fix moves the source to the review id; an example fix records its source in notes once; bad lines are refused', () => {
  const m = miniPack();
  const filled = B.applyBatch(m.csv, m.inTsv, m.ids.map((id, i) => `${id}\tWort${i}\tSatz ${i}.`).join('\n'), { lang: 'de', source: 'claude-de-2026-12' }).csv;
  const fix = [`${m.ids[0]}\tmeaning\tBegriff\treview FIX: wrong sense`, `${m.ids[1]}\texample\tNeuer Satz.\treview MINOR: word order`].join('\n');
  const r = B.applyFixes(filled, fix, { lang: 'de', reviewSource: 'review-de-2026-12' });
  eq(r.applied, 2, 'two fixes');
  eq([col(r.csv, m.ids[0], 'meaning'), col(r.csv, m.ids[0], 'source')], ['Begriff', 'review-de-2026-12'], 'meaning fix');
  eq([col(r.csv, m.ids[1], 'exampleTranslation'), col(r.csv, m.ids[1], 'source')], ['Neuer Satz.', 'claude-de-2026-12'], 'example fix keeps the row source');
  eq(col(r.csv, m.ids[1], 'notes'), 'exampleTranslation source: review-de-2026-12; review MINOR: word order', 'example provenance');
  eq(col(B.applyFixes(r.csv, fix, { lang: 'de', reviewSource: 'review-de-2026-12' }).csv, m.ids[1], 'notes'), col(r.csv, m.ids[1], 'notes'), 'note not repeated');
  throwsLike(() => B.applyFixes(filled, 's99999\tmeaning\tX\tn', { lang: 'de', reviewSource: 'r' }), /unknown/, 'unknown id');
  throwsLike(() => B.applyFixes(filled, `${m.ids[0]}\tsource\tX\tn`, { lang: 'de', reviewSource: 'r' }), /field/, 'bad field');
});

test('S5 pack:batch sheet: priorities fixed > open > shared > false friend > routine; case-folded shared groups; AI verdicts counted; never claims human review', () => {
  const m = miniPack(5);
  const out = m.ids.map((id, i) => `${id}\t${['Haus', 'haus', 'Zeit', 'also', 'Weg'][i]}\tSatz ${i}.`).join('\n');
  const pack = B.applyBatch(m.csv, m.inTsv, out, { lang: 'de', source: 'g' }).csv;
  const sheet = B.buildReviewSheet({
    lang: 'de', langName: 'German', packVersion: 'de-draft.0', styleFile: 'de-style.md', phase: 'Phase 3B.2.4', date: '2026-12-23',
    packCsv: pack, coreCsv: CORE_CSV_TEXT,
    reviews: [`${m.ids[2]}\tMINOR\texample\tx\tstiff`],
    fixes: [`${m.ids[4]}\texample\tNeu.\tFIX`],
    human: { [m.ids[3]]: 'also = so/therefore, not "also"' },
    falseFriends: [m.ids[3], m.ids[4]],
  });
  const rows = P.parseCsv(sheet.csv);
  const pr = new Map(rows.slice(1).map(r => [r[rows[0].indexOf('senseId')], r[0]]));
  eq([m.ids[4], m.ids[2], m.ids[3], m.ids[0], m.ids[1]].map(id => pr.get(id)), ['1-fixed', '2-open', '2-open', '3-shared-meaning', '3-shared-meaning'], 'priorities');
  eq(rows.slice(1).map(r => r[0]), [...rows.slice(1).map(r => r[0])].sort(), 'sorted by priority');
  ok(sheet.md.includes('No row has human review'), 'no human-review claim');
  ok(/ok 4, minor 1, fix 0, reject 0/.test(sheet.md), `verdict counts: ${sheet.md.match(/AI review verdicts[^\n]*/)?.[0]}`);
  ok(/\| haus \| s\d+, s\d+ \|/.test(sheet.md), 'shared group is case-folded');
});

test('S6 pack:batch CLI: usage, unknown command, bad language code and a missing pack exit 1 without writing', () => {
  const before = fs.readFileSync(path.join(ROOT, 'content', 'packs', 'fr', 'senses.csv'), 'utf8');
  for (const args of [[], ['nope', 'fr'], ['split', '../fr', '/tmp/x'], ['split', 'xx', '/tmp/x'], ['apply', 'fr', '/nonexistent/in', '/nonexistent/out', '--source', 's']]) {
    const r = spawnSync('npx', ['tsx', path.join(ROOT, 'scripts', 'pack-batch.ts'), ...args], { cwd: ROOT, encoding: 'utf8' });
    eq(r.status, 1, `exit for ${JSON.stringify(args)}`);
  }
  eq(fs.readFileSync(path.join(ROOT, 'content', 'packs', 'fr', 'senses.csv'), 'utf8'), before, 'fr pack untouched');
});

// ═══ Summary ═══════════════════════════════════════════════════════════════════

console.log(`\nContent pack pipeline tests: ${passed} passed, ${failed} failed`);
if (failed > 0) {
  console.log('\nFailures:');
  for (const f of failures) console.log(`  ✗ ${f}`);
  process.exit(1);
}
