/**
 * Global language architecture — Phase 2 tests.
 * Run: npm run test:language
 *
 * Covers the contract the screens build on: language codes and device
 * fallback, the string tables, the English core and its packs, pack
 * validation and the registry, per-language normalisation and conflicts, the
 * quiz and Word Match engines with non-Turkish packs, and the saved-state
 * migration.  Fixture packs (src/content/packs/fixtures.ts) are test data,
 * not release content.
 */

import type { AppState, Action } from '../src/context/AppContext';
import type { Word } from '../src/data/vocabulary';
import * as fs from 'fs';
import * as path from 'path';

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
/** JSON with object keys sorted, so equal values compare equal whatever the key order. */
function canon(v: unknown): string {
  return JSON.stringify(v, (_k, x) => (x && typeof x === 'object' && !Array.isArray(x)
    ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1))) : x));
}

const L = require('../src/i18n/languages') as typeof import('../src/i18n/languages');
const S = require('../src/i18n/strings') as typeof import('../src/i18n/strings');
const V = require('../src/data/vocabulary') as typeof import('../src/data/vocabulary');
const Core = require('../src/content/core') as typeof import('../src/content/core');
const Reg = require('../src/content/registry') as typeof import('../src/content/registry');
const Norm = require('../src/content/normalize') as typeof import('../src/content/normalize');
const Fx = require('../src/content/packs/fixtures') as typeof import('../src/content/packs/fixtures');
const Quiz = require('../src/utils/quizGenerator') as typeof import('../src/utils/quizGenerator');
const Match = require('../src/games/wordmatch/engine') as typeof import('../src/games/wordmatch/engine');
const Lesson = require('../src/utils/activeLesson') as typeof import('../src/utils/activeLesson');
const Mig = require('../src/utils/progressMigration') as typeof import('../src/utils/progressMigration');
const App = require('../src/context/AppContext') as typeof import('../src/context/AppContext');
const MV = require('../src/utils/meaningVocab') as typeof import('../src/utils/meaningVocab');
const PQ = require('../src/utils/practiceQuiz') as typeof import('../src/utils/practiceQuiz');

const SRC = path.join(__dirname, '..', 'src');
const read = (rel: string) => fs.readFileSync(path.join(SRC, rel), 'utf8');
const run = (s: AppState, ...actions: Action[]) => actions.reduce(App.reducer, s);
const act = (a: Record<string, unknown>) => a as unknown as Action;
const fixtures = () => { for (const p of Fx.FIXTURE_PACKS) Reg.registerPack(p, { allowFixture: true }); };

// ═══ A. Language codes and device fallback ═══════════════════════════════════

test('A1 three separate ideas: UI languages ⊂ tables, meaning languages = the five planned', () => {
  eq([...L.UI_LANGS], ['tr', 'en'], 'UI languages with a table');
  eq([...L.MEANING_LANGS], ['tr', 'es', 'pt-BR', 'fr', 'de'], 'meaning languages');
  eq(L.FALLBACK_UI_LANG, 'en', 'international fallback');
  eq(Object.keys(S.STRING_TABLES).sort(), [...L.UI_LANGS].sort(), 'a table per UI language');
});

test('A2 device tags: exact, region, underscore, case; unknown → null', () => {
  const m = (t: unknown) => L.matchLang(t, L.MEANING_LANGS);
  eq(m('pt-BR'), 'pt-BR', 'pt-BR');
  eq(m('pt_br'), 'pt-BR', 'pt_br');
  eq(m('pt-PT'), 'pt-BR', 'any Portuguese → the one Portuguese pack');
  eq(m('de-AT'), 'de', 'de-AT');
  eq(m('es-419'), 'es', 'es-419');
  eq(m('FR-ca'), 'fr', 'FR-ca');
  eq(m('tr'), 'tr', 'tr');
  for (const bad of ['xx', '', '  ', 'english', 42, null, undefined, {}]) eq(m(bad), null, `bad tag ${JSON.stringify(bad)}`);
});

test('A3 UI language from the device list: first supported in the user\'s order, else English', () => {
  eq(L.uiLangFromDevice(['tr-TR']), 'tr', 'Turkish phone');
  eq(L.uiLangFromDevice(['en-TR']), 'en', 'English UI on a Turkish-region phone');
  eq(L.uiLangFromDevice(['de-DE', 'tr-TR']), 'tr', 'German first (no table) → next preference');
  eq(L.uiLangFromDevice(['de-DE', 'fr-FR']), 'en', 'no table at all → English');
  eq(L.uiLangFromDevice([]), 'en', 'empty');
  eq(L.uiLangFromDevice(undefined), 'en', 'unknown device');
  eq(L.uiLangFromDevice([42, null, 'tr']), 'tr', 'junk entries skipped');
});

test('A4 meaning language from the device: only an offered one, never a guess', () => {
  eq(L.meaningLangFromDevice(['de-DE'], ['tr']), null, 'German phone, only Turkish offered');
  eq(L.meaningLangFromDevice(['de-DE', 'tr'], ['tr']), 'tr', 'second preference');
  eq(L.meaningLangFromDevice(['de-DE'], ['tr', 'de']), 'de', 'German offered');
  eq(L.meaningLangFromDevice(undefined, ['tr']), null, 'unknown device');
});

test('A5 stored codes: valid kept, damaged → null; custom words without a code are Turkish', () => {
  eq(L.parseUiLangPref('en'), 'en', 'en');
  for (const bad of ['de', 'TR', 'tr-TR', '', 1, null, undefined]) eq(L.parseUiLangPref(bad), null, `ui ${JSON.stringify(bad)}`);
  eq(L.parseMeaningLang('pt-BR'), 'pt-BR', 'pt-BR');
  for (const bad of ['pt', 'pt_BR', 'en', 'xx', 0, null]) eq(L.parseMeaningLang(bad), null, `meaning ${JSON.stringify(bad)}`);
  eq(L.wordMeaningLang({}), 'tr', 'legacy custom word');
  eq(L.wordMeaningLang({ meaningLang: 'es' }), 'es', 'tagged');
  eq(L.wordMeaningLang({ meaningLang: 'xx' }), null, 'damaged tag stays damaged');
});

test('A6 every language has an endonym and a name in every UI language; no flags', () => {
  for (const code of [...L.UI_LANGS, ...L.MEANING_LANGS]) {
    ok(L.ENDONYMS[code]?.trim(), `endonym ${code}`);
    for (const ui of L.UI_LANGS) ok(L.LANGUAGE_NAMES[ui][code]?.trim(), `${ui} name for ${code}`);
  }
  ok(!/[\u{1F1E6}-\u{1F1FF}]/u.test(read('i18n/languages.ts')), 'no regional-indicator flags');
  eq(L.langBadge('pt-BR'), 'PT', 'badge');
});

// ═══ B. String tables ════════════════════════════════════════════════════════

test('B1 t() follows setUiLang; a missing table or key falls back to English, never Turkish', () => {
  S.setUiLang('tr');
  eq(S.t('tabs.home'), 'Ana Sayfa', 'tr');
  S.setUiLang('en');
  eq(S.t('tabs.home'), 'Home', 'en');
  eq(S.getUiLang(), 'en', 'getUiLang');
  eq(S.t('tabs.home', undefined, 'xx' as any), 'Home', 'unknown table → en');
  eq(S.t('no.such.key' as any, undefined, 'tr'), 'no.such.key', 'unknown key → the key, not another language');
  eq(S.t('home.xpA11y', { n: 5 }, 'tr'), 'Toplam XP: 5', 'placeholder');
});

test('B2 plural rules: CLDR "one" for whole numbers', () => {
  const cases: Array<[string, number, string]> = [
    ['en', 1, 'one'], ['en', 0, 'other'], ['en', 2, 'other'],
    ['tr', 1, 'one'], ['tr', 3, 'other'],
    ['de', 1, 'one'], ['es', 1, 'one'], ['es', 0, 'other'],
    ['fr', 0, 'one'], ['fr', 1, 'one'], ['fr', 2, 'other'],
    ['pt-BR', 0, 'one'], ['pt-BR', 1, 'one'], ['pt-BR', 2, 'other'],
    ['en', 1.5, 'other'], ['en', -1, 'one'],
  ];
  for (const [lang, n, want] of cases) eq(S.pluralCategory(lang, n), want, `${lang} ${n}`);
  eq(S.tn('home.streakValue', 1, undefined, 'en'), '1 day', 'en one');
  eq(S.tn('home.streakValue', 4, undefined, 'en'), '4 days', 'en other');
  eq(S.tn('home.streakValue', 1, undefined, 'tr'), '1 gün', 'tr one');
});

test('B3 plural keys come in pairs and use {n}, in every table', () => {
  for (const [lang, table] of Object.entries(S.STRING_TABLES)) {
    const keys = Object.keys(table);
    for (const k of keys) {
      const m = /^(.*)\.(one|other)$/.exec(k);
      if (!m) continue;
      ok(keys.includes(`${m[1]}.one`) && keys.includes(`${m[1]}.other`), `${lang}: ${m[1]} has .one and .other`);
      ok((table as Record<string, string>)[k].includes('{n}'), `${lang}: ${k} shows {n}`);
    }
  }
});

test('B4 tables: same keys, same placeholders, no empty text, no stray whitespace', () => {
  const ph = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join();
  const tr = S.STRING_TABLES.tr as Record<string, string>, en = S.STRING_TABLES.en as Record<string, string>;
  eq(Object.keys(tr).sort(), Object.keys(en).sort(), 'same keys');
  const bad = Object.keys(tr).filter(k => ph(tr[k]) !== ph(en[k]) || !tr[k].trim() || !en[k].trim()
    || tr[k] !== tr[k].trim() || en[k] !== en[k].trim());
  eq(bad, [], 'keys with mismatched placeholders or blank / padded text');
});

// ═══ C. English core and the Turkish pack: nothing lost ══════════════════════

function fingerprint(words: readonly Word[]): string {
  let h = 2166136261 >>> 0;
  for (const w of words) {
    const line = [w.id, w.word, w.translation, w.example, w.exampleTr ?? '', w.level, w.cefrLevel ?? '', w.partOfSpeech ?? '', w.topic ?? ''].join('|') + '\n';
    for (const c of line) { h ^= c.codePointAt(0)!; h = Math.imul(h, 16777619) >>> 0; }
  }
  return h.toString(16);
}

test('C1 the content at Phase 2 start is intact (count, ids, every field) — baseline 6de339e', () => {
  // Measured on 6de339e before any Phase 2 change.  A content edit must
  // update these on purpose (and bump CORE.coreVersion if English changed).
  //
  // Fingerprint history (count, id sum and levels have never changed):
  //   d78e4653  6de339e .. 9ca85df  core 1
  //   9b443adb  2b512cd (local only, never pushed): first cut of core 2 —
  //             299 Word field values on 194 ids
  //   334dd7ed  cc971e9: a second independent language check fixed s831 example,
  //             s213 and s123 exampleTr (pushed in cf08750; CI red on test:corpus)
  //   e06fe455  Phase 3B.1, core 2: intentional edits of 300 Word field values on
  //             195 ids vs core 1 — example 128, exampleTr 164, translation 7,
  //             partOfSpeech 1 (s486 stream).  The step from 334dd7ed: s252 and
  //             s755 example + exampleTr reworded because the earlier wording hit
  //             Sentence Builder local-rule false positives (test:corpus).
  //             Rationale: docs/content-standards.md
  //             (taught sense kept, American English, no proper nouns, fixed
  //             translations).  Every value is logged in content/core/changes/2.csv,
  //             which test:core checks against the files; ids, levels, CEFR and
  //             topics are unchanged.
  //   aca61995  Phase 3B.2, core 3: intentional edits of 77 Word field values on
  //             56 ids — 10 Turkish meaning decisions (product-owner suggestions,
  //             AI-adjudicated), TDK circumflex spelling across the pack (dükkân,
  //             hâl, hükûmet, resmî …; verified at sozluk.gov.tr), 7 near-duplicate
  //             or misaligned examples replaced (s108 s353 s630 s380 s802 s815 s707),
  //             s107 punctuation, s876 throughout pos adverb → preposition.  Every
  //             value is logged in content/core/changes/3.csv; ids, levels, CEFR and
  //             topics are unchanged.
  eq(V.vocabulary.length, 1000, 'word count');
  eq(V.vocabulary.reduce((a, w) => a + w.id, 0), 501879, 'id sum');
  const lv = { easy: 0, medium: 0, hard: 0 };
  V.vocabulary.forEach(w => { lv[w.level]++; });
  eq(lv, { easy: 347, medium: 492, hard: 161 }, 'levels');
  eq(fingerprint(V.vocabulary), 'aca61995', 'content fingerprint');
});

test('C2 the core: one sense per word, same ids and order, stable sense ids, English only', () => {
  eq(Core.CORE.senses.length, V.vocabulary.length, 'one sense per word');
  eq(Core.CORE.senses.map(s => s.id), V.vocabulary.map(w => w.id), 'same ids, same order');
  eq(new Set(Core.CORE.senses.map(s => s.senseId)).size, Core.CORE.senses.length, 'unique sense ids');
  ok(Core.CORE.senses.every(s => s.senseId === `s${s.id}`), 'senseId = s<id>');
  const allowed = new Set(['id', 'senseId', 'lemma', 'pos', 'level', 'cefr', 'example', 'topic']);
  const extra = [...new Set(Core.CORE.senses.flatMap(s => Object.keys(s)))].filter(k => !allowed.has(k));
  eq(extra, [], 'fields outside the English core');
  eq(Core.CORE.source.licenceStatus, 'unverified', 'core licence still a release blocker');
});

test('C3 Turkish through the registry = the original Word list, field by field', () => {
  const tr = Reg.getVocabulary('tr')!;
  ok(tr, 'Turkish offered');
  eq(tr.length, V.vocabulary.length, 'same length');
  const strip = ({ meaningLang: _m, ...rest }: Word) => rest;
  const diff = tr.filter((w, i) => JSON.stringify(Object.entries(strip(w)).sort()) !== JSON.stringify(Object.entries(V.vocabulary[i]).sort()));
  eq(diff.map(w => w.id), [], 'words that differ from the original');
  ok(tr.every(w => w.meaningLang === 'tr'), 'every built-in word carries its meaning language');
  eq(fingerprint(tr), 'aca61995', 'same fingerprint');
  ok(Reg.getVocabulary('tr') === tr, 'cached: the same list on the next call');
});

test('C4 Turkish pack: valid, offered, prototype — never release-ready', () => {
  const r = Reg.packReport('tr')!;
  eq(r.ok, true, 'valid');
  eq(r.errors, [], 'no errors');
  eq(r.coverage, 1, 'full coverage');
  const info = Reg.listMeaningLanguages().find(l => l.lang === 'tr')!;
  eq([info.offered, info.status, info.releaseReady], [true, 'prototype', false], 'offered, prototype, not release-ready');
});

test('C5 only Turkish is offered in the app; the other four give no words (not Turkish ones)', () => {
  Reg.resetRegistry();
  eq(Reg.offeredMeaningLangs(), ['tr'], 'offered');
  for (const lang of ['es', 'pt-BR', 'fr', 'de'] as const) {
    eq(Reg.getVocabulary(lang), null, `${lang} vocabulary`);
    eq(Reg.isMeaningLangOffered(lang), false, `${lang} offered`);
  }
  eq(Reg.listMeaningLanguages().map(l => l.lang), [...L.MEANING_LANGS], 'every supported code listed');
});

// ═══ D. Pack validation ══════════════════════════════════════════════════════

const goodPack = () => JSON.parse(JSON.stringify(Fx.FIXTURE_ES));

test('D1 every fixture pack validates against the core', () => {
  for (const p of Fx.FIXTURE_PACKS) {
    const r = Reg.validatePack(p);
    eq([p.lang, r.ok, r.errors], [p.lang, true, []], `${p.lang} valid`);
    eq(r.translated, 36, `${p.lang} senses`);
    eq(r.withExample, 3, `${p.lang} example translations`);
  }
});

test('D2 broken, incompatible and hostile packs are refused with a reason; validation never throws', () => {
  const cases: Array<[string, (p: any) => any, RegExp]> = [
    ['not an object', () => null, /not an object/],
    ['array', () => [], /not an object/],
    ['string', () => 'es', /not an object/],
    ['format', p => ({ ...p, format: 2 }), /format/],
    ['unsupported lang', p => ({ ...p, lang: 'xx' }), /unsupported lang/],
    ['non-exact code', p => ({ ...p, lang: 'pt' }), /unsupported lang/],
    ['incompatible core', p => ({ ...p, coreVersion: '0' }), /incompatible/],
    ['status', p => ({ ...p, status: 'live' }), /status/],
    ['no source', p => ({ ...p, source: undefined }), /bad source/],
    ['verified but unnamed licence', p => ({ ...p, source: { ...p.source, licence: null, licenceStatus: 'verified' } }), /not named/],
    ['translations not array', p => ({ ...p, translations: {} }), /not an array/],
    ['unknown sense', p => ({ ...p, translations: [{ senseId: 's999999', meaning: 'x' }] }), /unknown senseId/],
    ['numeric sense id', p => ({ ...p, translations: [{ senseId: 6, meaning: 'casa' }] }), /unknown senseId/],
    ['duplicate', p => ({ ...p, translations: [p.translations[0], p.translations[0]] }), /duplicate/],
    ['empty meaning', p => ({ ...p, translations: [{ senseId: 's6', meaning: '  ' }] }), /empty meaning/],
    ['padded meaning', p => ({ ...p, translations: [{ senseId: 's6', meaning: ' casa' }] }), /outer spaces/],
    ['newline', p => ({ ...p, translations: [{ senseId: 's6', meaning: 'ca\nsa' }] }), /control/],
    ['bidi override', p => ({ ...p, translations: [{ senseId: 's6', meaning: 'ca‮sa' }] }), /control/],
    ['too long', p => ({ ...p, translations: [{ senseId: 's6', meaning: 'a'.repeat(61) }] }), /longer than 60/],
    ['empty example', p => ({ ...p, translations: [{ senseId: 's6', meaning: 'casa', exampleTranslation: '' }] }), /empty exampleTranslation/],
    // Invisible or formatting characters: "ev\u200B" looks like "ev" but compares unequal.
    ...([['zero-width space', '\u200B'], ['LRM', '\u200E'], ['RLM', '\u200F'], ['Arabic letter mark', '\u061C'],
      ['line separator', '\u2028'], ['paragraph separator', '\u2029'], ['C1 NEL', '\u0085'], ['BOM', '\uFEFF'],
      ['zero-width joiner', '\u200D']] as const).map(([name, ch]): [string, (p: any) => any, RegExp] =>
      [name, p => ({ ...p, translations: [{ senseId: 's6', meaning: `ca${ch}sa` }] }), /control/]),
    ['invisible in example', p => ({ ...p, translations: [{ senseId: 's6', meaning: 'casa', exampleTranslation: 'La casa\u200B.' }] }), /control/],
    ['control in packVersion', p => ({ ...p, packVersion: 'es\u202E1' }), /packVersion/],
    ['control in source name', p => ({ ...p, source: { ...p.source, name: 'x\u0000y' } }), /bad source/],
  ];
  for (const [name, make, want] of cases) {
    let r: ReturnType<typeof Reg.validatePack> | undefined;
    try { r = Reg.validatePack(make(goodPack())); } catch (e) { throw new Error(`${name}: threw ${String(e)}`); }
    eq(r.ok, false, `${name} refused`);
    ok(r.errors.some(e => want.test(e)), `${name}: reason ${want} in ${JSON.stringify(r.errors)}`);
  }
});

test('D3 registry: fixtures need allowFixture; a bad pack never replaces a good one', () => {
  Reg.resetRegistry();
  const refused = Reg.registerPack(Fx.FIXTURE_ES);
  eq(refused.ok, false, 'fixture refused without allowFixture');
  eq(Reg.isMeaningLangOffered('es'), false, 'still not offered');
  eq(Reg.registerPack(Fx.FIXTURE_ES, { allowFixture: true }).ok, true, 'accepted in the lab');
  eq(Reg.isMeaningLangOffered('es'), true, 'offered with fixtures enabled');
  const before = Reg.getVocabulary('es');
  eq(Reg.registerPack({ ...goodPack(), coreVersion: '9' }, { allowFixture: true }).ok, false, 'incompatible refused');
  ok(Reg.getVocabulary('es') === before, 'previous pack still in use');
  Reg.resetRegistry();
  eq(Reg.getVocabulary('es'), null, 'reset drops fixtures');
});

test('D3b a valid pack that could not be offered never replaces one that is; a registered pack cannot be changed afterwards', () => {
  Reg.resetRegistry();
  const trFull = Reg.getVocabulary('tr')!.length;
  const trPack = (over: Record<string, unknown>) => ({
    format: 1, lang: 'tr', packVersion: 'tr-next', coreVersion: Core.CORE.coreVersion, status: 'prototype',
    source: { name: 'test', licence: null, licenceStatus: 'unverified' },
    translations: [{ senseId: 's6', meaning: 'konut' }], ...over,
  });
  for (const status of ['draft', 'reviewed'] as const) {
    eq(Reg.registerPack(trPack({ status, translations: Core.CORE.senses.map(c => ({ senseId: c.senseId, meaning: 'x' + c.id })) })).ok, false, `a ${status} pack does not replace the offered one`);
    eq(Reg.isMeaningLangOffered('tr'), true, `Turkish still offered after a ${status} pack`);
  }
  const partial = Reg.registerPack(trPack({}));
  eq(partial.ok, false, 'a pack with lower coverage does not replace the offered one');
  ok(partial.errors.some(e => /coverage/.test(e)), `reason given: ${JSON.stringify(partial.errors)}`);
  eq(Reg.getVocabulary('tr')!.length, trFull, 'Turkish list intact');
  // Phase 3A: a pack users could not be offered is refused outright, even where nothing is offered yet.
  const draft = Reg.registerPack({ ...goodPack(), status: 'draft' });
  eq(draft.ok, false, 'draft es refused');
  ok(draft.errors.some(e => /draft/.test(e)), `reason given: ${JSON.stringify(draft.errors)}`);
  eq(Reg.isMeaningLangOffered('es'), false, 'and not offered');
  // Registered packs are copies: changing the caller's object afterwards changes nothing.
  const mine = goodPack();
  eq(Reg.registerPack(mine, { allowFixture: true }).ok, true, 'es fixture');
  mine.translations[0].meaning = 'ca\u202Esa';
  mine.translations.push({ senseId: 's999999', meaning: 'bad' });
  ok(Reg.getVocabulary('es')!.every(w => !/\u202E/.test(w.translation)), 'later edits do not reach the registry');
  eq(Reg.getVocabulary('es')!.length, 36, 'same size');
  Reg.resetRegistry();
});

test('D4 cache: a replaced pack is rebuilt; languages never share a list', () => {
  Reg.resetRegistry();
  fixtures();
  const es1 = Reg.getVocabulary('es')!;
  const de = Reg.getVocabulary('de')!;
  ok(es1 !== de && es1.every(w => w.meaningLang === 'es') && de.every(w => w.meaningLang === 'de'), 'separate lists');
  const v2 = goodPack();
  v2.packVersion = 'es-fixture.2';
  v2.translations = v2.translations.map((t: any) => (t.senseId === 's6' ? { ...t, meaning: 'vivienda' } : t));
  Reg.registerPack(v2, { allowFixture: true });
  const es2 = Reg.getVocabulary('es')!;
  eq(es2.find(w => w.id === 6)!.translation, 'vivienda', 'new pack served');
  eq(Reg.getVocabulary('tr')!.find(w => w.id === 6)!.translation, 'ev', 'Turkish untouched');
  Reg.resetRegistry();
});

test('D5 a partial pack: only translated senses, example translations never filled from another language', () => {
  Reg.resetRegistry();
  fixtures();
  const tr = new Map(Reg.getVocabulary('tr')!.map(w => [w.id, w]));
  for (const lang of ['es', 'pt-BR', 'fr', 'de'] as const) {
    const words = Reg.getVocabulary(lang)!;
    eq(words.length, 36, `${lang} size`);
    eq(words.filter(w => w.exampleTr).map(w => w.id).sort((a, b) => a - b), [2, 6, 8], `${lang} example translations`);
    const leaked = words.filter(w => w.translation === tr.get(w.id)!.translation || (w.exampleTr && w.exampleTr === tr.get(w.id)!.exampleTr));
    eq(leaked.map(w => w.id), [], `${lang}: no Turkish text`);
    ok(words.every(w => w.word === tr.get(w.id)!.word && w.example === tr.get(w.id)!.example), `${lang}: English core shared`);
  }
  Reg.resetRegistry();
});

// ═══ E. Normalisation and per-language conflicts ═════════════════════════════

test('E1 normalisation keeps meaning: Turkish I/İ, NFC, no accent or ß folding', () => {
  eq(Norm.normalizeMeaning('IŞIK', 'tr'), 'ışık', 'tr dotless I');
  eq(Norm.normalizeMeaning('İstanbul', 'tr'), 'istanbul', 'tr dotted İ');
  eq(Norm.normalizeMeaning('İstanbul', 'tr'), 'istanbul', 'tr decomposed İ');
  eq(Norm.normalizeMeaning('India', 'de'), 'india', 'non-Turkish I');
  eq(Norm.normalizeMeaning('école', 'fr'), Norm.normalizeMeaning('école', 'fr'), 'NFD = NFC');
  ok(Norm.normalizeMeaning('Año', 'es') !== Norm.normalizeMeaning('ano', 'es'), 'ñ kept');
  ok(Norm.normalizeMeaning('avó', 'pt-BR') !== Norm.normalizeMeaning('avô', 'pt-BR'), 'accents kept');
  eq(Norm.normalizeMeaning('STRAẞE', 'de'), 'straße', 'capital ẞ');
  ok(Norm.normalizeMeaning('Straße', 'de') !== Norm.normalizeMeaning('Strasse', 'de'), 'ß not folded');
  eq(Norm.normalizeMeaning('  Cœur   de  ', 'fr'), 'cœur de', 'spaces, œ kept');
  // Phase 3B.2.4 German: umlauts are letters, not accents; hyphen and space are not folded.
  eq(Norm.normalizeMeaning('Gru\u0308n', 'de'), Norm.normalizeMeaning('Grün', 'de'), 'de NFD umlaut = NFC');
  ok(Norm.normalizeMeaning('Bär', 'de') !== Norm.normalizeMeaning('Bar', 'de'), 'ä not folded to a');
  ok(Norm.normalizeMeaning('schwül', 'de') !== Norm.normalizeMeaning('schwuel', 'de'), 'ü not folded to ue');
  ok(Norm.normalizeMeaning('Maße', 'de') !== Norm.normalizeMeaning('Masse', 'de'), 'Maße ≠ Masse');
  ok(Norm.normalizeMeaning('E-Mail', 'de') !== Norm.normalizeMeaning('E Mail', 'de'), 'hyphen ≠ space');
  ok(Norm.normalizeMeaning('weit verbreitet', 'de') !== Norm.normalizeMeaning('weitverbreitet', 'de'), 'spaced ≠ compound');
  eq(Norm.normalizeMeaning('Morgen', 'de'), Norm.normalizeMeaning('morgen', 'de'), 'case is the only German fold (noun/adverb pair = one conflict group)');
});

test('E2 conflicts are per language: house/home clash in Turkish only; time/weather in es/pt/fr only', () => {
  Reg.resetRegistry();
  fixtures();
  const get = (lang: any, id: number) => Reg.getVocabulary(lang)!.find(w => w.id === id)!;
  eq(Quiz.wordsConflict(get('tr', 6), get('tr', 100)), true, 'tr ev/ev');
  for (const lang of ['es', 'pt-BR', 'fr', 'de']) eq(Quiz.wordsConflict(get(lang, 6), get(lang, 100)), false, `${lang} house/home`);
  for (const lang of ['es', 'pt-BR', 'fr']) eq(Quiz.wordsConflict(get(lang, 52), get(lang, 504)), true, `${lang} time/weather`);
  eq(Quiz.wordsConflict(get('de', 52), get('de', 504)), false, 'de Zeit/Wetter');
  eq(Quiz.wordsConflict(get('tr', 24), get('tr', 54)), true, 'tr ay/ay');
  eq(Quiz.wordsConflict(get('de', 24), get('de', 54)), false, 'de Mond/Monat');
  eq(Quiz.wordsConflict(get('tr', 3), get('es', 8)), true, 'different meaning languages never share a round');
  const custom = (meaningLang?: string): Word => ({ id: 900001, word: 'abode', translation: 'ev', example: '', level: 'easy', source: 'custom', ...(meaningLang ? { meaningLang } : {}) });
  eq(Quiz.wordsConflict(custom(), get('tr', 6)), true, 'untagged custom word is Turkish');
  eq(Quiz.wordsConflict({ ...custom('es'), translation: 'morada' }, get('es', 6)), false, 'Spanish custom word vs casa');
  eq(Quiz.wordsConflict(custom('xx'), get('tr', 3)), false, 'damaged tag: conflicts with nothing…');
  Reg.resetRegistry();
});

// ═══ F. Engines with every pack ══════════════════════════════════════════════

test('F1 quiz in every language: 4 options, exactly one correct, all distinct, all from that language', () => {
  Reg.resetRegistry();
  fixtures();
  for (const lang of ['tr', 'es', 'pt-BR', 'fr', 'de'] as const) {
    const vocab = lang === 'tr' ? Reg.getVocabulary('tr')!.slice(0, 60) : Reg.getVocabulary(lang)!;
    const easy = vocab.filter(w => w.level === 'easy');
    for (const direction of ['term-meaning', 'meaning-term'] as const) {
      for (let seed = 1; seed <= 6; seed++) {
        const qs = Quiz.generateQuiz(easy.slice(0, 10), 'easy', easy, { rng: Quiz.mulberry32(seed), directionFor: () => direction, fallbackPool: vocab });
        for (const q of qs) {
          const label = `${lang} ${direction} seed ${seed} word ${q.word.id}`;
          eq(q.options.length, 4, `${label}: four options`);
          const norm = (s: string) => (direction === 'term-meaning' ? Norm.normalizeMeaning(s, lang) : Norm.normalizeTerm(s));
          eq(new Set(q.options.map(norm)).size, 4, `${label}: distinct`);
          const answers = q.options.filter(o => vocab.some(v => (direction === 'term-meaning'
            ? norm(v.translation) === norm(o) && Quiz.wordsConflict(v, q.word)
            : norm(v.word) === norm(o) && Quiz.wordsConflict(v, q.word))));
          eq(answers.length, 1, `${label}: exactly one acceptable answer`);
          const shown = direction === 'term-meaning' ? q.word.translation : q.word.word;
          eq(q.options[q.correctIndex], shown, `${label}: correct index`);
          const pool = new Set(vocab.map(v => (direction === 'term-meaning' ? v.translation : v.word)));
          ok(q.options.every(o => pool.has(o)), `${label}: options from this language`);
        }
      }
    }
  }
  Reg.resetRegistry();
});

test('F2 a non-Turkish word never gets Turkish options, even from the default Turkish pool', () => {
  Reg.resetRegistry();
  fixtures();
  const es = Reg.getVocabulary('es')!;
  const trMeanings = new Set(Reg.getVocabulary('tr')!.map(w => w.translation));
  const [q] = Quiz.generateQuiz([es[0]], 'easy', undefined, { rng: Quiz.mulberry32(3) });
  eq(q.options.filter(o => trMeanings.has(o) && o !== es[0].translation), [], 'no Turkish distractors');
  Reg.resetRegistry();
});

test('F3 Word Match in every language: pairs from one language, no two equal meanings', () => {
  Reg.resetRegistry();
  fixtures();
  for (const lang of ['es', 'pt-BR', 'fr', 'de'] as const) {
    const vocab = Reg.getVocabulary(lang)!;
    for (let seed = 1; seed <= 25; seed++) {
      const round = Match.buildRound(vocab, { size: 6, seed })!;
      ok(round, `${lang} seed ${seed}: a round`);
      const words = round.pairs.map(p => vocab.find(v => v.id === p.id)!);
      ok(round.pairs.every((p, i) => p.meaning === words[i].translation && p.term === words[i].word), `${lang}: pair = its own word`);
      const meanings = round.pairs.map(p => Norm.normalizeMeaning(p.meaning, lang));
      eq(new Set(meanings).size, meanings.length, `${lang} seed ${seed}: distinct meanings`);
      for (let i = 0; i < words.length; i++) for (let j = i + 1; j < words.length; j++) {
        eq(Quiz.wordsConflict(words[i], words[j]), false, `${lang} seed ${seed}: ${words[i].word}/${words[j].word}`);
      }
    }
  }
  const mixed = [...Reg.getVocabulary('es')!.slice(0, 3), ...Reg.getVocabulary('de')!.slice(3, 6)];
  const round = Match.buildRound(mixed, { size: 6, seed: 1 });
  ok(!round || new Set(round.pairs.map(p => mixed.find(m => m.id === p.id && m.translation === p.meaning)!.meaningLang)).size === 1,
    'a mixed pool never yields a mixed round');
  Reg.resetRegistry();
});

// ═══ G. Saved state ══════════════════════════════════════════════════════════

const legacySave = () => ({
  schemaVersion: 2, xp: 422, streak: 5, lastStudyDate: null, level: 'easy',
  wordProgress: {}, customWords: [{ id: 2000001, word: 'abode', translation: 'ev', example: '', level: 'easy', source: 'custom', addedAt: 1 }],
  activeLesson: {
    id: 'L1', kind: 'free-base', day: 'x', wordIds: [6, 7], cardIndex: 1,
    quiz: {
      questions: [
        { wordId: 6, direction: 'en-tr', prompt: 'house', options: ['ev', 'a', 'b', 'c'], correctIndex: 0 },
        { wordId: 7, direction: 'tr-en', prompt: 'araba', options: ['car', 'x', 'y', 'z'], correctIndex: 0 },
      ],
      currentQ: 0, tried: [], answered: false, tally: { correct: 0, incorrect: 0, wrongWordIds: [] }, streak: 0, xpBefore: 0,
    },
  },
});

test('G1 a save from before Phase 2 is a Turkish user: Turkish UI and meanings, lesson kept and read as Turkish', () => {
  const { loaded, report } = Mig.migratePersistedState(legacySave(), Date.now());
  eq([loaded.uiLang, loaded.meaningLang], ['tr', 'tr'], 'languages');
  // The first Phase 2 load rewrites the lesson (direction names, language), which
  // an older build cannot read back: the schema moves on so readSavedState keeps
  // the untouched save in BACKUP_KEY first (fromSchema < SCHEMA_VERSION).
  eq(Mig.SCHEMA_VERSION, 3, 'schema version');
  ok(report.fromSchema < Mig.SCHEMA_VERSION, 'a Phase 1 save is older → backed up before it is rewritten');
  eq(loaded.schemaVersion, 3, 'stored with the new version');
  eq(Mig.migratePersistedState(loaded, Date.now()).report.fromSchema, Mig.SCHEMA_VERSION, 'a Phase 2 save is current → no new backup');
  eq(report.invalidFields, [], 'nothing reported');
  const l = loaded.activeLesson as any;
  eq(l.meaningLang, 'tr', 'lesson language');
  eq(l.quiz.questions.map((q: any) => q.direction), ['term-meaning', 'meaning-term'], 'old direction names read');
  eq(l.quiz.questions.map((q: any) => q.options), [['ev', 'a', 'b', 'c'], ['car', 'x', 'y', 'z']], 'saved options untouched');
  eq((loaded.customWords as any[])[0], legacySave().customWords[0], 'custom word untouched (no code added)');
  const again = Mig.migratePersistedState(loaded, Date.now()).loaded;
  eq(canon(again), canon(loaded), 'idempotent (key order aside)');
});

test('G2 Phase 2 saves: null kept (device / not chosen), damaged codes → null and reported', () => {
  const base = { ...legacySave(), activeLesson: null };
  const a = Mig.migratePersistedState({ ...base, uiLang: null, meaningLang: null }, Date.now());
  eq([a.loaded.uiLang, a.loaded.meaningLang, a.report.invalidFields], [null, null, []], 'nulls');
  const b = Mig.migratePersistedState({ ...base, uiLang: 'en', meaningLang: 'de' }, Date.now());
  eq([b.loaded.uiLang, b.loaded.meaningLang], ['en', 'de'], 'valid codes kept even if de is not offered now');
  const c = Mig.migratePersistedState({ ...base, uiLang: 'klingon', meaningLang: 7 }, Date.now());
  eq([c.loaded.uiLang, c.loaded.meaningLang], [null, null], 'damaged → null');
  eq(c.report.invalidFields.sort(), ['meaningLang', 'uiLang'], 'reported');
  eq(c.loaded.xp, 422, 'the rest loads');
  const d = Mig.migratePersistedState({ ...legacySave(), activeLesson: { ...legacySave().activeLesson, meaningLang: 'xx' } }, Date.now());
  eq('activeLesson' in d.loaded, false, 'lesson with a damaged language dropped whole');
});

function loadedState(save: object): AppState {
  return App.reducer(App.initialState, act({ type: 'LOAD_STATE', state: JSON.parse(JSON.stringify(save)) }));
}
/** Everything that is saved, except the two language settings. */
const progressView = (s: AppState) => {
  const { uiLang: _u, meaningLang: _m, ...rest } = App.persistableState(s) as Record<string, unknown>;
  return canon(rest);
};
/** A save with real, non-default progress in every area (built with the reducer). */
function studiedState(): AppState {
  const words = Reg.getVocabulary('tr')!.slice(0, 6);
  let s = run(loadedState({ ...legacySave(), activeLesson: null }),
    act({ type: 'SET_THEME_PREFERENCE', preference: 'dark' }), act({ type: 'SET_PREMIUM', isPremium: true }),
    act({ type: 'START_LESSON', id: 'S1', kind: 'premium', words: words.slice(0, 4) }),
    act({ type: 'FINISH_CARDS', id: 'S1', words: words.slice(0, 4) }));
  words.slice(0, 4).forEach((w, i) => {
    s = run(s, act({ type: 'COUNT_QUIZ_ANSWER', correct: i > 0 }),
      i > 0 ? act({ type: 'MARK_WORD_LEARNED', wordId: w.id }) : act({ type: 'ADD_DIFFICULT_WORD', wordId: w.id }),
      ...(i > 0 ? [act({ type: 'AWARD_QUIZ_XP', wordId: w.id, amount: 10 })] : []));
  });
  s = run(s, act({ type: 'FINISH_LESSON', id: 'S1' }), act({ type: 'UPDATE_STREAK' }),
    act({ type: 'START_LESSON', id: 'S2', kind: 'premium', words: words.slice(4) }), act({ type: 'LESSON_CARD', id: 'S2', index: 1 }));
  return s;
}

test('G3 changing languages changes no progress, no custom word and no paused lesson', () => {
  Reg.resetRegistry();
  fixtures();
  const s0 = studiedState();
  eq([s0.uiLang, s0.meaningLang], ['tr', 'tr'], 'loaded languages');
  ok(s0.xp > 422 && s0.streak > 0 && Object.keys(s0.wordProgress).length >= 4 && s0.cardsSeenWordIds.length >= 4
    && s0.isPremium && s0.themePreference === 'dark' && s0.customWords.length === 1 && s0.activeLesson?.id === 'S2',
    'the fixture really has progress (not just defaults)');
  const s1 = run(s0, act({ type: 'SET_UI_LANG', lang: 'en' }), act({ type: 'SET_MEANING_LANG', lang: 'de' }), act({ type: 'SET_UI_LANG', lang: null }));
  eq([s1.uiLang, s1.meaningLang], [null, 'de'], 'changed');
  eq(progressView(s1), progressView(s0), 'progress view unchanged');
  eq(s1.activeLesson!.meaningLang, 'tr', 'paused lesson keeps its language');
  Reg.resetRegistry();
});

test('G4 the reducer refuses a meaning language that is not offered, and junk codes', () => {
  Reg.resetRegistry();
  const s0 = loadedState(legacySave());
  eq(run(s0, act({ type: 'SET_MEANING_LANG', lang: 'es' })).meaningLang, 'tr', 'es has no offered pack');
  eq(run(s0, act({ type: 'SET_MEANING_LANG', lang: 'xx' })).meaningLang, 'tr', 'junk');
  eq(run(s0, act({ type: 'SET_UI_LANG', lang: 'de' })).uiLang, 'tr', 'no German UI table');
  eq(run(s0, act({ type: 'SET_UI_LANG', lang: 'en' })).uiLang, 'en', 'English UI');
});

test('G5 a new lesson is pinned to the meaning language it starts in', () => {
  Reg.resetRegistry();
  fixtures();
  const es = Reg.getVocabulary('es')!.slice(0, 5);
  const s0 = run(loadedState({ ...legacySave(), activeLesson: null }), act({ type: 'SET_MEANING_LANG', lang: 'es' }));
  const s1 = run(s0, act({ type: 'START_LESSON', id: 'L9', kind: 'premium', words: es }));
  eq(s1.activeLesson!.meaningLang, 'es', 'pinned');
  eq(run(s1, act({ type: 'SET_MEANING_LANG', lang: 'tr' })).activeLesson!.meaningLang, 'es', 'switching meanings mid-lesson does not repin');
  const saved = JSON.parse(JSON.stringify(App.persistableState(s1)));
  eq(Mig.migratePersistedState(saved, Date.now()).loaded.activeLesson, saved.activeLesson, 'round-trips unchanged');
  // The pin follows the words, not the setting: words picked from the Spanish
  // pool just before the setting changed are still a Spanish lesson.
  const raced = run(loadedState({ ...legacySave(), activeLesson: null }), act({ type: 'START_LESSON', id: 'L10', kind: 'premium', words: es }));
  eq(raced.activeLesson!.meaningLang, 'es', 'pinned to the words\' language');
  Reg.resetRegistry();
});

test('G6 reset and undo keep the language settings', () => {
  Reg.resetRegistry();
  const s0 = run(loadedState(legacySave()), act({ type: 'SET_UI_LANG', lang: 'en' }));
  const reset = run(s0, act({ type: 'RESET_PROGRESS' }));
  eq([reset.uiLang, reset.meaningLang, reset.xp], ['en', 'tr', 0], 'reset keeps settings, clears progress');
  const snapshot = JSON.parse(JSON.stringify(App.persistableState(s0)));
  delete snapshot.uiLang; delete snapshot.meaningLang; // a pre-Phase 2 copy
  const undone = run(reset, act({ type: 'RESTORE_PROGRESS', state: snapshot }));
  eq([undone.uiLang, undone.meaningLang, undone.xp], ['en', 'tr', 422], 'undo restores progress, keeps current settings');
});

test('G7 a fresh install starts with no choice made: device UI, meaning language to pick', () => {
  eq([App.initialState.uiLang, App.initialState.meaningLang], [null, null], 'initial');
});

// ═══ I. Sessions by meaning language (screen wiring) ═════════════════════════

const custom = (id: number, word: string, translation: string, meaningLang?: string): Word => ({
  id, word, translation, example: '', level: 'medium', source: 'custom', addedAt: id,
  ...(meaningLang !== undefined ? { meaningLang } : {}),
});
const ids = (ws: Word[]) => ws.map(w => w.id);

test('I1 custom words by meaning language: untagged = Turkish, tagged = own, damaged = none', () => {
  const legacy = custom(9000001, 'abode', 'ev');
  const tr = custom(9000002, 'brook', 'dere', 'tr');
  const es = custom(9000003, 'brook', 'arroyo', 'es');
  const bad = custom(9000004, 'glade', 'açıklık', 'tr_TR');
  const all = [legacy, tr, es, bad];
  eq(ids(MV.customWordsIn(all, 'tr')), [9000001, 9000002], 'Turkish session');
  eq(ids(MV.customWordsIn(all, 'es')), [9000003], 'Spanish session');
  eq(ids(MV.customWordsIn(all, 'de')), [], 'no German words');
  eq(ids(MV.customWordsIn(all, null)), [], 'no language chosen → none');
  for (const l of L.MEANING_LANGS) ok(!MV.customWordsIn(all, l).includes(bad), `damaged tag never joins ${l}`);
});

test('I2 the session pool: one offered language only, custom words of that language replace their built-in twin', () => {
  Reg.resetRegistry();
  const trVocab = Reg.getVocabulary('tr')!;
  const house = trVocab.find(w => w.word === 'house')!;
  const mineTr = custom(9000010, 'House', 'yuva');
  const mineEs = custom(9000011, 'house', 'casa', 'es');
  const pool = MV.sessionPool('tr', [mineTr, mineEs]);
  ok(pool.includes(mineTr), 'Turkish custom word joins');
  ok(!pool.includes(mineEs), 'Spanish custom word stays out of a Turkish session');
  ok(!pool.some(w => w.id === house.id), 'the custom "House" replaces the built-in one');
  eq(pool.length, trVocab.length, 'one replaced, one added');
  ok(pool.every(w => L.wordMeaningLang(w) === 'tr'), 'every word Turkish');
  eq(MV.sessionPool('tr', []), trVocab, 'no custom words → the pack as is');
  eq(MV.sessionPool('es', [mineEs]), [], 'es not offered → nothing, not even its custom words');
  eq(MV.sessionPool(null, [mineTr]), [], 'no language → nothing');
  fixtures();
  const esPool = MV.sessionPool('es', [mineTr, mineEs]);
  ok(esPool.includes(mineEs) && !esPool.includes(mineTr), 'with the es pack: Spanish custom in, Turkish out');
  ok(esPool.every(w => L.wordMeaningLang(w) === 'es'), 'every word Spanish');
  ok(!esPool.some(w => w.word === 'house' && w !== mineEs), 'built-in "house" replaced in Spanish too');
  Reg.resetRegistry();
});

test('I3 the vocabulary selector: null or not-offered → empty, offered → the registry list', () => {
  Reg.resetRegistry();
  eq(MV.effectiveMeaningLang(null), null, 'null');
  eq(MV.effectiveMeaningLang(undefined), null, 'undefined');
  eq(MV.effectiveMeaningLang('tr'), 'tr', 'Turkish offered');
  for (const l of ['es', 'pt-BR', 'fr', 'de'] as const) {
    eq(MV.effectiveMeaningLang(l), null, `${l} not offered`);
    eq(MV.vocabularyFor(l), [], `${l} gives no words (not Turkish ones)`);
  }
  eq(MV.vocabularyFor(null), [], 'no language');
  ok(MV.vocabularyFor('tr') === Reg.getVocabulary('tr'), 'Turkish: the cached registry list');
  fixtures();
  eq(MV.effectiveMeaningLang('de'), 'de', 'fixture registered → offered');
  ok(MV.vocabularyFor('de').length > 0 && MV.vocabularyFor('de').every(w => w.meaningLang === 'de'), 'German words');
  Reg.resetRegistry();
  eq(MV.vocabularyFor('de'), [], 'pack gone → empty again');
});

test('I4 a paused lesson resolves its words in its own language, whatever the setting says now', () => {
  Reg.resetRegistry();
  fixtures();
  const s0 = loadedState({ ...legacySave(), activeLesson: null, customWords: [] });
  const trWords = Reg.getVocabulary('tr')!.filter(w => Reg.getVocabulary('es')!.some(e => e.id === w.id)).slice(0, 4);
  const s1 = run(s0, act({ type: 'START_LESSON', id: 'L1', kind: 'premium', words: trWords }));
  const s2 = run(s1, act({ type: 'SET_MEANING_LANG', lang: 'es' }));
  eq(s2.meaningLang, 'es', 'setting changed');
  // MV.activeLessonWords is what AppContext.getActiveLessonWords returns.
  const words = MV.activeLessonWords(s2.activeLesson, s2.customWords);
  eq(words.map(w => w.translation), trWords.map(w => w.translation), 'Turkish meanings, not Spanish');
  ok(/getActiveLessonWords = \(\): Word\[\] =>\s*activeLessonWords\(state\.activeLesson, state\.customWords\)/.test(read('context/AppContext.tsx')),
    'AppContext resolves paused lessons through activeLessonWords');
  const esLesson = run(s0, act({ type: 'START_LESSON', id: 'L2', kind: 'premium', words: Reg.getVocabulary('es')!.slice(0, 3) })).activeLesson;
  Reg.resetRegistry();
  eq(MV.activeLessonWords(esLesson, []), [], 'a lesson pinned to a language that is no longer offered resolves to no words (discarded, progress kept)');
  eq(MV.activeLessonWords(null, []), [], 'no lesson');
});

test('I5 language labels: endonym first, the UI-language name only when it differs; Turkish upper case', () => {
  eq(L.langLabel('tr', 'en'), 'Türkçe (Turkish)', 'English UI');
  eq(L.langLabel('tr', 'tr'), 'Türkçe', 'Turkish UI: no "Türkçe (Türkçe)"');
  eq(L.langLabel('de', 'tr'), 'Deutsch (Almanca)', 'German in a Turkish UI');
  eq(L.langLabel('en', 'en'), 'English', 'English in English');
  eq(S.toUiUpper('İspanyolca', 'tr'), 'İSPANYOLCA', 'Turkish dotted i');
  eq(S.toUiUpper('Türkçe', 'tr'), 'TÜRKÇE', 'Turkish');
  eq(S.toUiUpper('Spanish', 'en'), 'SPANISH', 'English');
  // Hermes may ignore the locale argument: simulate that and the result must not change.
  const real = String.prototype.toLocaleUpperCase;
  String.prototype.toLocaleUpperCase = function (this: string) { return this.toUpperCase(); };
  try {
    eq(S.toUiUpper('bilgi ışık', 'tr'), 'BİLGİ IŞIK', 'Turkish i/ı without locale data');
    eq(S.tUpper('settings.sec.subscription', 'tr'), 'ABONELİK', 'a Settings header without locale data');
    eq(S.toUiUpper('bilgi', 'en'), 'BILGI', 'English i');
  } finally { String.prototype.toLocaleUpperCase = real; }
});

test('I6 language-dependent strings take the language name; no table names Turkish by itself', () => {
  for (const ui of L.UI_LANGS) {
    for (const key of ['addWord.meaning', 'addWord.missingMeaning', 'quiz.pickMeaning', 'quiz.meaningA11y', 'flashcard.flipHint',
      'curiosity.2.body', 'curiosity.5.body'] as const) {
      ok(S.STRING_TABLES[ui][key].includes('{lang}'), `${ui} ${key} has {lang}`);
      ok(!/Türkçe|Turkish/.test(S.STRING_TABLES[ui][key]), `${ui} ${key} does not hard-code Turkish`);
    }
  }
  eq(S.t('quiz.pickMeaning', { lang: L.LANGUAGE_NAMES.tr.es }, 'tr'), 'İspanyolca anlamı hangisi?', 'tr');
  eq(S.t('quiz.pickMeaning', { lang: L.LANGUAGE_NAMES.en.tr }, 'en'), 'Which is the Turkish meaning?', 'en');
});

test('I7 active screens read words through the meaning-language selector, not the Turkish list', () => {
  const active = ['context/AppContext.tsx', 'screens/HomeScreen.tsx', 'screens/ResultsScreen.tsx', 'screens/StatsScreen.tsx',
    'screens/SettingsScreen.tsx', 'screens/WordMatchScreen.tsx', 'navigation/AppNavigator.tsx', 'screens/QuizScreen.tsx'];
  const strip = (c: string) => c.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  const offenders = active.filter(f => /getLocalWords\(|import\s*\{[^}]*\bvocabulary\b[^}]*\}\s*from\s*'\.\.\/data\/vocabulary'/.test(strip(read(f))));
  eq(offenders, [], 'files still on the built-in Turkish list');
  ok(/'en-US'/.test(read('screens/FlashcardScreen.tsx')), 'speech stays English');
  ok(!/'Türkçesi hangisi\?'|'TR'/.test(strip(read('screens/QuizScreen.tsx'))), 'quiz names no fixed meaning language');
});

test('I8 a UI-language change keeps the open tab: tab choices live in the navigation state the remount restores', () => {
  const src = read('navigation/TabNavigator.tsx').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  ok(/navigation\.setParams\(\{\s*initialTab:/.test(src), 'the chosen tab is written to Main\'s params');
  eq((src.match(/setActiveTab\b/g) ?? []).length, 2, 'setActiveTab only in useState and the one selector (no bypass)');
  ok(/initialState=\{navState\.current\}/.test(read('navigation/AppNavigator.tsx')), 'the remount restores the saved navigation state');
});

// ═══ H. Boundaries ═══════════════════════════════════════════════════════════

function walk(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(e =>
    e.isDirectory() ? walk(path.join(dir, e.name)) : /\.(ts|tsx)$/.test(e.name) ? [path.join(dir, e.name)] : []);
}

test('H1 no app code imports the fixture packs (they never reach a release bundle)', () => {
  const importers = walk(SRC).filter(f => !f.endsWith(path.join('packs', 'fixtures.ts')))
    .filter(f => /from\s+['"][^'"]*packs\/fixtures['"]|(require|import)\(\s*['"][^'"]*packs\/fixtures['"]\s*\)/.test(fs.readFileSync(f, 'utf8')));
  eq(importers.map(f => path.relative(SRC, f)), [], 'importers');
});

test('H2 the content layer works offline: no network, no runtime translation', () => {
  const files = walk(path.join(SRC, 'content')).concat(path.join(SRC, 'i18n', 'languages.ts'));
  const net = files.filter(f => /\bfetch\(|https?:\/\/|XMLHttpRequest|translationService/.test(fs.readFileSync(f, 'utf8')));
  eq(net.map(f => path.relative(SRC, f)), [], 'files with network access');
});

// ═══ J. No hard-coded text on active surfaces ════════════════════════════════
// A scan of the screens, components and text-producing helpers a user sees in
// the four features.  Out of scope on purpose (they stay Turkish): Sentence
// Builder, Difficult Words, Discover Words, Word Hunt and the sentence/AI
// analysis services.

const TSC = require('typescript') as typeof import('typescript');
type TSNode = import('typescript').Node;

const ACTIVE_FILES = [
  'screens/HomeScreen.tsx', 'screens/LevelSelectionScreen.tsx', 'screens/FlashcardScreen.tsx',
  'screens/QuizScreen.tsx', 'screens/ResultsScreen.tsx', 'screens/WordMatchScreen.tsx',
  'screens/MyWordsScreen.tsx', 'screens/AddWordScreen.tsx', 'screens/StatsScreen.tsx',
  'screens/SettingsScreen.tsx', 'screens/PremiumScreen.tsx',
  'navigation/TabNavigator.tsx', 'navigation/AppNavigator.tsx',
  'components/ActionRow.tsx', 'components/AdBanner.tsx', 'components/AdBanner.native.tsx',
  'components/BrandSurface.tsx', 'components/Button.tsx', 'components/ConfettiEffect.tsx',
  'components/GoalRing.tsx', 'components/MeaningLangPicker.tsx', 'components/ModalScroll.tsx',
  'components/MonetizationModals.tsx', 'components/Notice.tsx', 'components/ProgressBar.tsx',
  'components/ScreenHeader.tsx', 'components/StageBadge.tsx', 'components/WeekStrip.tsx',
  'components/XPPopup.tsx',
  'utils/weekStrip.ts', 'utils/goalRing.ts', 'utils/quizFeedback.ts', 'utils/goalFeedback.ts',
  'utils/progressSnapshot.ts', 'utils/reviewQueue.ts', 'utils/reminderPlan.ts',
  'utils/planSavings.ts', 'utils/studyActivity.ts', 'utils/progressStats.ts', 'utils/monetization.ts',
  'services/streakNotification.ts', 'services/curiosityNotification.ts',
  'services/subscriptionService.ts', 'services/entitlementService.ts',
  'services/rewardedAdService.ts', 'services/rewardedAdService.native.ts',
  'services/adConsent.ts', 'services/adConsent.native.ts',
  'config/subscriptionProducts.ts',
];

/** file + exact literal + reason.  Keep this short: it is the list of text that is allowed to be a literal. */
const TEXT_ALLOWLIST: { file: string; literal: string; reason: string }[] = [
  { file: 'screens/WordMatchScreen.tsx', literal: 'left', reason: 'column side id, never shown' },
  { file: 'screens/WordMatchScreen.tsx', literal: 'right', reason: 'column side id, never shown' },
  { file: 'screens/AddWordScreen.tsx', literal: 'ı', reason: 'the character in the Turkish lower-casing rule (I → ı), not text' },
  { file: 'components/XPPopup.tsx', literal: 'XP', reason: 'the unit symbol is the same in every language' },
  { file: 'components/AdBanner.tsx', literal: 'SPONSORED', reason: 'web-only development placeholder; the iOS build uses AdBanner.native.tsx' },
  { file: 'components/AdBanner.tsx', literal: 'Ad placeholder — here an ad will appear.', reason: 'web-only development placeholder; the iOS build uses AdBanner.native.tsx' },
];

const TEXT_PROPS = new Set([
  'title', 'label', 'placeholder', 'subtitle', 'hint', 'message', 'body', 'caption', 'description',
  'headerTitle', 'tabBarLabel', 'accessibilityLabel', 'accessibilityHint', 'accessibilityValue', 'text',
]);
const I18N_FNS = new Set(['t', 'tn', 'tUpper']);
const HAS_LETTER = /\p{L}/u;
const TURKISH = /[çğıöşüÇĞİÖŞÜ]/;

type Finding = { rule: string; text: string; line: number };

/** Hard-coded user-facing text in one source file; comments never count (the AST has none). */
function scanHardCoded(rel: string): Finding[] {
  const src = read(rel);
  const sf = TSC.createSourceFile(rel, src, TSC.ScriptTarget.Latest, true, rel.endsWith('x') ? TSC.ScriptKind.TSX : TSC.ScriptKind.TS);
  const out: Finding[] = [];
  const seen = new Set<TSNode>();
  const line = (n: TSNode) => sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1;
  const add = (rule: string, n: TSNode, text: string) => {
    if (seen.has(n)) return;
    seen.add(n);
    const lit = text.replace(/\s+/g, ' ').trim();
    if (TEXT_ALLOWLIST.some(a => a.file === rel && a.literal === lit)) return;
    out.push({ rule, text: lit, line: line(n) });
  };
  /** A string that is (part of) the key argument of t()/tn()/tUpper(), also through ?: / as / template wrappers. */
  const isKeyArg = (n: TSNode) => {
    let c: TSNode = n;
    while (c.parent && (TSC.isConditionalExpression(c.parent) || TSC.isAsExpression(c.parent) || TSC.isParenthesizedExpression(c.parent)
        || TSC.isTemplateExpression(c.parent) || TSC.isTemplateSpan(c.parent))) c = c.parent;
    const p = c.parent;
    return !!p && TSC.isCallExpression(p) && TSC.isIdentifier(p.expression) && I18N_FNS.has(p.expression.text) && p.arguments[0] === c;
  };
  const isStyleValue = (n: TSNode) => {
    const p = n.parent;
    return !!p && TSC.isPropertyAssignment(p) && TSC.isIdentifier(p.name) && (p.name.text === 'style' || p.name.text === 'type');
  };
  /** A code used as a lookup index (`NAMES[lang ?? 'tr']`), not shown text. */
  const isIndex = (n: TSNode) => {
    for (let c: TSNode | undefined = n; c && c.parent; c = c.parent) {
      if (TSC.isElementAccessExpression(c.parent) && c.parent.argumentExpression === c) return true;
      if (TSC.isJsxAttribute(c.parent) || TSC.isJsxExpression(c.parent)) return false;
    }
    return false;
  };
  const isCallArg = (n: TSNode) => !!n.parent && TSC.isCallExpression(n.parent) && n.parent.arguments.includes(n as never);
  const isComparison = (n: TSNode) => {
    const p = n.parent;
    return !!p && TSC.isBinaryExpression(p) && [TSC.SyntaxKind.EqualsEqualsEqualsToken, TSC.SyntaxKind.ExclamationEqualsEqualsToken,
      TSC.SyntaxKind.EqualsEqualsToken, TSC.SyntaxKind.ExclamationEqualsToken].includes(p.operatorToken.kind);
  };
  /** String and template pieces inside `root` that carry letters and are not an i18n key or a comparison operand. */
  const literalsIn = (root: TSNode, rule: string, skipCallArgs = false) => {
    const visit = (n: TSNode) => {
      if (skipCallArgs && TSC.isTemplateExpression(n) && isCallArg(n)) return;
      if ((TSC.isStringLiteral(n) || TSC.isNoSubstitutionTemplateLiteral(n)) && HAS_LETTER.test(n.text)
          && !isKeyArg(n) && !isStyleValue(n) && !isComparison(n) && !isIndex(n) && !TSC.isLiteralTypeNode(n.parent)
          && !(skipCallArgs && (isCallArg(n) || TSC.isArrayLiteralExpression(n.parent)))) add(rule, n, n.text);
      else if ((TSC.isTemplateHead(n) || TSC.isTemplateMiddle(n) || TSC.isTemplateTail(n)) && HAS_LETTER.test(n.text) && !isKeyArg(n)) add(rule, n, n.text);
      // nested JSX is scanned by the main walk, with its own rules
      if (TSC.isJsxElement(n) || TSC.isJsxSelfClosingElement(n) || TSC.isJsxFragment(n)) return;
      TSC.forEachChild(n, visit);
    };
    visit(root);
  };
  const visit = (n: TSNode) => {
    // (a) JSX text children and literals inside {…} children
    if (TSC.isJsxText(n) && HAS_LETTER.test(n.text)) add('a:jsx-text', n, n.text);
    if (TSC.isJsxExpression(n) && n.expression && (TSC.isJsxElement(n.parent) || TSC.isJsxFragment(n.parent))) literalsIn(n.expression, 'a:jsx-child', true);
    // (b) user-facing props and calls
    if (TSC.isJsxAttribute(n) && TEXT_PROPS.has(n.name.getText(sf)) && n.initializer) literalsIn(n.initializer, 'b:prop');
    if (TSC.isPropertyAssignment(n) && TEXT_PROPS.has(n.name.getText(sf).replace(/['"]/g, '')) && !TSC.isObjectLiteralExpression(n.initializer)) literalsIn(n.initializer, 'b:field');
    // Alert.alert(title, message, buttons): the first two arguments and each button's `text`; handlers are code.
    if (TSC.isCallExpression(n) && /^Alert\.alert$/.test(n.expression.getText(sf))) {
      n.arguments.slice(0, 2).forEach(a => literalsIn(a, 'b:alert'));
      const buttons = n.arguments[2];
      if (buttons && TSC.isArrayLiteralExpression(buttons)) {
        for (const b of buttons.elements) {
          if (!TSC.isObjectLiteralExpression(b)) continue;
          for (const prop of b.properties) {
            if (TSC.isPropertyAssignment(prop) && prop.name.getText(sf) === 'text') literalsIn(prop.initializer, 'b:alert');
          }
        }
      }
    }
    // (c) any string with a Turkish letter
    if ((TSC.isStringLiteral(n) || TSC.isNoSubstitutionTemplateLiteral(n) || TSC.isTemplateHead(n) || TSC.isTemplateMiddle(n) || TSC.isTemplateTail(n))
        && TURKISH.test(n.text)) add('c:turkish', n, n.text);
    TSC.forEachChild(n, visit);
  };
  visit(sf);
  return out;
}

for (const rel of ACTIVE_FILES) {
  test(`J1 ${rel}: no hard-coded user-facing text`, () => {
    const found = scanHardCoded(rel);
    ok(found.length === 0, `${found.length} hard-coded literal(s):\n      ` + found.map(f => `${rel}:${f.line} [${f.rule}] ${JSON.stringify(f.text)}`).join('\n      '));
  });
}

// ═══ K. Every key a screen asks for exists ═══════════════════════════════════
// A typo in t('…') would render the raw key (the lookup falls back to it).  The
// static first-argument keys of t / tn / tUpper anywhere in src/ must exist in
// both tables; tn needs its `.one` and `.other` forms.  Keys built at run time
// are checked as explicit families below.

type KeyUse = { file: string; line: number; fn: string; key: string; prefix: boolean };

function staticKeyUses(file: string): KeyUse[] {
  const src = fs.readFileSync(file, 'utf8');
  const sf = TSC.createSourceFile(file, src, TSC.ScriptTarget.Latest, true, file.endsWith('x') ? TSC.ScriptKind.TSX : TSC.ScriptKind.TS);
  const out: KeyUse[] = [];
  const keysIn = (n: TSNode): { key: string; prefix: boolean }[] => {
    if (TSC.isStringLiteral(n) || TSC.isNoSubstitutionTemplateLiteral(n)) return [{ key: n.text, prefix: false }];
    if (TSC.isTemplateExpression(n)) return [{ key: n.head.text, prefix: true }];
    if (TSC.isConditionalExpression(n)) return [...keysIn(n.whenTrue), ...keysIn(n.whenFalse)];
    if (TSC.isAsExpression(n) || TSC.isParenthesizedExpression(n)) return keysIn(n.expression);
    return [];
  };
  const visit = (n: TSNode) => {
    if (TSC.isCallExpression(n) && TSC.isIdentifier(n.expression) && I18N_FNS.has(n.expression.text) && n.arguments.length > 0) {
      const line = sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1;
      for (const k of keysIn(n.arguments[0])) out.push({ file, line, fn: n.expression.text, ...k });
    }
    TSC.forEachChild(n, visit);
  };
  visit(sf);
  return out;
}

const KEY_FILES = walk(SRC).filter(f => f !== path.join(SRC, 'i18n', 'strings.ts'));
const KEY_USES = KEY_FILES.flatMap(staticKeyUses);

test('K1 the scan finds the t() calls it is meant to check', () => {
  ok(KEY_USES.length > 500, `only ${KEY_USES.length} static key uses found`);
  ok(KEY_USES.some(u => u.fn === 'tn') && KEY_USES.some(u => u.fn === 'tUpper'), 'tn and tUpper calls are seen');
});

test('K2 every static t() / tn() / tUpper() key exists in both tables', () => {
  const tables = S.STRING_TABLES as Record<string, Record<string, string>>;
  const missing: string[] = [];
  for (const u of KEY_USES) {
    const where = `${path.relative(SRC, u.file)}:${u.line} ${u.fn}('${u.key}${u.prefix ? '${…}' : ''}')`;
    for (const [lang, table] of Object.entries(tables)) {
      const names = u.fn === 'tn' ? [`${u.key}.one`, `${u.key}.other`] : [u.key];
      if (u.prefix) {
        if (!Object.keys(table).some(k => k.startsWith(u.key))) missing.push(`${lang}: ${where} (no key with this prefix)`);
      } else {
        for (const name of names) if (!(name in table)) missing.push(`${lang}: ${where} -> ${name}`);
      }
    }
  }
  eq(missing, [], 'keys used by the app but missing from a table');
});

test('K3 the keys built at run time exist in both tables', () => {
  const want: string[] = [];
  for (let i = 0; i < 7; i++) want.push(`weekStrip.day.${i}`);
  for (let i = 0; i < 12; i++) want.push(`month.${i}`);
  for (const pos of ['noun', 'verb', 'adjective', 'adverb', 'preposition', 'phrase']) want.push(`word.pos.${pos}`);
  for (const lvl of ['easy', 'medium', 'hard']) want.push(`word.level.${lvl}`);
  for (const [lang, table] of Object.entries(S.STRING_TABLES as Record<string, Record<string, string>>)) {
    eq(want.filter(k => !(k in table)), [], `${lang}: run-time keys missing`);
  }
});

test('K4 the stage badge, curiosity notification and results message families are complete', () => {
  const tables = S.STRING_TABLES as Record<string, Record<string, string>>;
  for (const [lang, table] of Object.entries(tables)) {
    const stages = Object.keys(table).filter(k => /^stage\.[a-z]+$/.test(k));
    ok(stages.length >= 2, `${lang}: stage names found`);
    eq(stages.filter(k => !(`${k}.hint` in table)), [], `${lang}: a stage without its hint`);
    for (let i = 1; i <= 5; i++) eq(['title', 'body'].filter(f => !(`curiosity.${i}.${f}` in table)), [], `${lang}: curiosity.${i}`);
    ok(Object.keys(table).some(k => k.startsWith('results.msg.')), `${lang}: results messages`);
  }
});

// ─── L. Simulator QA findings (Phase 2) ──────────────────────────────────────

test('L1 a language label never nests parentheses ("Português (Brasil) (Portuguese (Brazil))")', () => {
  for (const ui of L.UI_LANGS) {
    for (const lang of [...L.UI_LANGS, ...L.MEANING_LANGS]) {
      const label = L.langLabel(lang, ui);
      ok((label.match(/\(/g) ?? []).length <= 1, `${ui}: "${label}"`);
    }
  }
});

test('L2 the meaning-language gate does not promise kept progress on a first run', () => {
  const tables = S.STRING_TABLES as Record<string, Record<string, string>>;
  for (const [lang, table] of Object.entries(tables)) {
    ok(!/korunur|kept|preserved/i.test(table['meaningLang.gateBody']), `${lang}: "${table['meaningLang.gateBody']}"`);
  }
});

test('L3 the three My Words play buttons share a row: no label word longer than 8 letters', () => {
  const tables = S.STRING_TABLES as Record<string, Record<string, string>>;
  for (const [lang, table] of Object.entries(tables)) {
    for (const key of ['myWords.flashcard', 'myWords.quiz', 'myWords.match']) {
      const longest = Math.max(...table[key].split(/\s+/).map(w => [...w].length));
      ok(longest <= 8, `${lang} ${key}: "${table[key]}" breaks mid-word in a third of a 322 pt row`);
    }
  }
});

test('L4 the Word Match column headers stay on one line, so both columns start level', () => {
  const src = fs.readFileSync(path.join(__dirname, '../src/screens/WordMatchScreen.tsx'), 'utf8');
  const head = src.match(/<Text\s[^>]*styles\.colHead[^>]*>/);
  ok(!!head, 'column header Text found');
  ok(/numberOfLines=\{1\}/.test(head![0]) && /adjustsFontSizeToFit/.test(head![0]), head![0]);
});

test('L6 the Word Match tile: no per-tile shrinking — one board size from both columns\' measured words (de "Fremdenfeindlichkeit" broke mid-word on an SE; per-tile shrinking then made one column smaller)', () => {
  // Phase 3C.1: the size comes from utils/textFit matchBoardFit (wordmatch-test F1–F4: one scale
  // for the board, the widest word fits at that scale, phrases measured by their longest word;
  // theme-test X3: every built-in word fits a tile on an SE at fontScale 1 and AXXXL).
  const src = fs.readFileSync(path.join(__dirname, '../src/screens/WordMatchScreen.tsx'), 'utf8');
  const tag = src.match(/<Text\s[^>]*styles\.termText[^>]*>/);
  ok(!!tag, 'tile label Text found');
  ok(!/adjustsFontSizeToFit|minimumFontScale|numberOfLines/.test(tag![0]), `no per-tile shrink or line cap: ${tag![0]}`);
  ok(/fontSize: MATCH_TILE\.fontSize \* textScale/.test(tag![0]), `size from the board scale: ${tag![0]}`);
  ok(/matchBoardFit\(\[\.\.\.measuredTerms!, \.\.\.measuredMeanings!\]/.test(src), 'one fit over both columns');
  eq((src.match(/textScale=\{boardFit\.scale\}/g) || []).length, 1, 'every tile gets the same board scale (one Tile render site)');
});

test('L5 the flashcard back meaning: a one-word meaning stays on one line and shrinks (pt-BR "consequentemente" broke mid-word on an SE)', () => {
  const src = fs.readFileSync(path.join(__dirname, '../src/screens/FlashcardScreen.tsx'), 'utf8');
  const tag = src.match(/<Text\s[^>]*styles\.meaningText[^>]*>/);
  ok(!!tag, 'back meaning Text found');
  ok(/adjustsFontSizeToFit/.test(tag![0]) && /minimumFontScale/.test(tag![0]), `shrinks to fit: ${tag![0]}`);
  ok(/numberOfLines=\{\/\\s\/\.test\(word\.translation\.trim\(\)\) \? undefined : 1\}/.test(tag![0]), `one line for a single word, phrases wrap between words: ${tag![0]}`);
});

test('L7 the My Words card: a long word never breaks mid-word at AXXXL (en "xenop/hobia", "bridg/e" beside the three icon buttons)', () => {
  // Phase 3C.1 simulator QA.  The word is capped at 2x; a one-word label (word or meaning) keeps
  // one line and fits its own row (seen on an SE at AXXXL: "xenophobia", "Fremdenfeindlichkeit"
  // whole); phrases wrap between words, and the header may wrap the icon group below a phrase.
  const src = fs.readFileSync(path.join(__dirname, '../src/screens/MyWordsScreen.tsx'), 'utf8');
  const header = src.match(/cardHeader: \{[^}]*\}/);
  ok(!!header && /flexWrap: 'wrap'/.test(header[0]), `the card header wraps: ${header && header[0]}`);
  ok(/<View style=\{styles\.cardActions\}>/.test(src), 'the three icon buttons move as one group');
  for (const [style, field] of [['wordEn', 'word.word'], ['wordTr', 'word.translation']]) {
    const tag = src.match(new RegExp(`<Text\\s[^>]*styles\\.${style}[^>]*>`));
    ok(!!tag, `${style} Text found`);
    const t = tag ? tag[0] : '';
    ok(/maxFontSizeMultiplier=\{FIXED_COPY_MAX_SCALE\}/.test(t), `${style} capped at 2x: ${t}`);
    ok(/adjustsFontSizeToFit/.test(t) && /minimumFontScale/.test(t), `${style} shrinks to fit its own card: ${t}`);
    ok(new RegExp(`numberOfLines=\\{/\\\\s/\\.test\\(${field.replace('.', '\\.')}\\.trim\\(\\)\\) \\? undefined : 1\\}`).test(t), `${style}: one line for a single word, phrases wrap: ${t}`);
  }
});

// ═══ M. Meaning-language release policy (Phase 3A) ══════════════════════════
// A pack is offered to users only when it is built in (the Turkish prototype)
// or release-ready (verified status, verified pack and core licences, full
// coverage).  `allowUnreleased` is for tests and the QA lab, like `allowFixture`.

const fullPack = (over: Record<string, unknown> = {}) => ({
  format: 1, lang: 'es', packVersion: 'es-release-test', coreVersion: Core.CORE.coreVersion, status: 'verified',
  source: { name: 'release test', licence: 'CC0-1.0', licenceStatus: 'verified' },
  translations: Core.CORE.senses.map(c => ({ senseId: c.senseId, meaning: 'es' + c.id })), ...over,
});
const partialPack = (over: Record<string, unknown> = {}) => fullPack({ translations: fullPack().translations.slice(0, 500), ...over });
const reportOf = (p: unknown) => Reg.validatePack(p);

test('M1 verified alone is not permission to ship: an unverified pack licence is refused and not offered', () => {
  Reg.resetRegistry();
  const r = Reg.registerPack(fullPack({ source: { name: 'x', licence: null, licenceStatus: 'unverified' } }));
  eq(r.ok, false, 'refused');
  ok(r.errors.some(e => /licen[cs]e/i.test(e)), `reason names the licence: ${JSON.stringify(r.errors)}`);
  eq(Reg.isMeaningLangOffered('es'), false, 'not offered');
  eq(Reg.getVocabulary('es'), null, 'no vocabulary');
  Reg.resetRegistry();
});

test('M2 verified with coverage below 1 is refused and not offered', () => {
  Reg.resetRegistry();
  const r = Reg.registerPack(partialPack());
  eq(r.ok, false, 'refused');
  ok(r.errors.some(e => /coverage/i.test(e)), `reason names coverage: ${JSON.stringify(r.errors)}`);
  eq(Reg.isMeaningLangOffered('es'), false, 'not offered');
  Reg.resetRegistry();
});

test('M3 verified, licensed, full coverage — still not offered while the core licence is unverified', () => {
  Reg.resetRegistry();
  eq(Core.CORE.source.licenceStatus, 'unverified', 'premise: core licence unverified today');
  const r = Reg.registerPack(fullPack());
  eq(r.ok, false, 'refused');
  ok(r.errors.some(e => /core/i.test(e)), `reason names the core: ${JSON.stringify(r.errors)}`);
  eq(Reg.isMeaningLangOffered('es'), false, 'not offered');
  eq(Reg.offeredMeaningLangs(), ['tr'], 'only the built-in Turkish');
  Reg.resetRegistry();
});

test('M4 isReleaseReady: the positive case needs every condition', () => {
  const p = fullPack() as any;
  const rep = reportOf(p);
  eq(rep.ok, true, 'premise: valid');
  eq(rep.coverage, 1, 'premise: full coverage');
  eq(Reg.isReleaseReady(p, rep, 'verified'), true, 'all conditions met');
  eq(Reg.isReleaseReady(p, rep, 'unverified'), false, 'core licence unverified');
  eq(Reg.isReleaseReady({ ...p, status: 'reviewed' }, rep, 'verified'), false, 'status reviewed');
  eq(Reg.isReleaseReady({ ...p, status: 'prototype' }, rep, 'verified'), false, 'status prototype');
  eq(Reg.isReleaseReady({ ...p, source: { ...p.source, licenceStatus: 'unverified' } }, rep, 'verified'), false, 'pack licence unverified');
  eq(Reg.isReleaseReady(p, { ...rep, coverage: 0.99 }, 'verified'), false, 'coverage below 1');
  eq(Reg.isReleaseReady(p, { ...rep, ok: false }, 'verified'), false, 'report not ok');
});

test('M5 a prototype pack registered through registerPack is refused; allowUnreleased offers it', () => {
  Reg.resetRegistry();
  const r = Reg.registerPack(fullPack({ status: 'prototype' }));
  eq(r.ok, false, 'refused');
  ok(r.errors.some(e => /prototype/i.test(e)), `reason names the status: ${JSON.stringify(r.errors)}`);
  eq(Reg.isMeaningLangOffered('es'), false, 'not offered');
  eq(Reg.registerPack(fullPack({ status: 'prototype' }), { allowUnreleased: true }).ok, true, 'accepted in the lab');
  eq(Reg.isMeaningLangOffered('es'), true, 'offered with allowUnreleased');
  Reg.resetRegistry();
  eq(Reg.isMeaningLangOffered('es'), false, 'reset drops it');
});

test('M6 draft and reviewed packs are not offered; allowUnreleased offers them', () => {
  for (const status of ['draft', 'reviewed'] as const) {
    Reg.resetRegistry();
    eq(Reg.registerPack(fullPack({ status })).ok, false, `${status} refused`);
    eq(Reg.isMeaningLangOffered('es'), false, `${status} not offered`);
    eq(Reg.registerPack(fullPack({ status }), { allowUnreleased: true }).ok, true, `${status} accepted with allowUnreleased`);
    eq(Reg.isMeaningLangOffered('es'), true, `${status} offered with allowUnreleased`);
  }
  Reg.resetRegistry();
});

test('M7 allowUnreleased offers a verified pack that is not release-ready; allowFixture is still required for fixtures', () => {
  Reg.resetRegistry();
  eq(Reg.registerPack(partialPack(), { allowUnreleased: true }).ok, true, 'verified partial, lab only');
  eq(Reg.isMeaningLangOffered('es'), true, 'offered');
  eq(Reg.listMeaningLanguages().find(l => l.lang === 'es')!.releaseReady, false, 'never release-ready');
  Reg.resetRegistry();
  eq(Reg.registerPack(Fx.FIXTURE_ES, { allowUnreleased: true }).ok, false, 'allowUnreleased does not open fixtures');
  eq(Reg.isMeaningLangOffered('es'), false, 'fixture not offered');
  eq(Reg.registerPack(Fx.FIXTURE_ES, { allowFixture: true }).ok, true, 'allowFixture does');
  eq(Reg.isMeaningLangOffered('es'), true, 'fixture offered with allowFixture');
  Reg.resetRegistry();
});

test('M8 the built-in Turkish prototype stays offered in every state, never release-ready', () => {
  Reg.resetRegistry();
  eq(Reg.isMeaningLangOffered('tr'), true, 'offered after reset');
  eq(Reg.getVocabulary('tr')!.length, 1000, 'full list');
  fixtures();
  eq(Reg.isMeaningLangOffered('tr'), true, 'offered next to fixtures');
  Reg.resetRegistry();
  const tr = Reg.listMeaningLanguages().find(l => l.lang === 'tr')!;
  eq([tr.offered, tr.status, tr.releaseReady], [true, 'prototype', false], 'built-in prototype');
});

test('M9 releaseBlockers lists the core licence and the Turkish prototype; fixtures and allowUnreleased are named', () => {
  Reg.resetRegistry();
  const b = Reg.releaseBlockers();
  ok(b.some(x => /core/i.test(x) && /licen[cs]e/i.test(x)), `core licence: ${JSON.stringify(b)}`);
  ok(b.some(x => /^tr\b/.test(x) && /prototype/.test(x)), `tr prototype: ${JSON.stringify(b)}`);
  ok(b.some(x => /^tr\b/.test(x) && /licen[cs]e/i.test(x)), `tr licence: ${JSON.stringify(b)}`);
  fixtures();
  ok(Reg.releaseBlockers().some(x => /^es\b/.test(x) && /allowFixture/.test(x)), 'fixture offered only because of allowFixture');
  Reg.resetRegistry();
  Reg.registerPack(partialPack(), { allowUnreleased: true });
  const lab = Reg.releaseBlockers().filter(x => /^es\b/.test(x));
  ok(lab.some(x => /coverage/.test(x)) && lab.some(x => /allowUnreleased/.test(x)), `lab pack: ${JSON.stringify(lab)}`);
  Reg.resetRegistry();
});

test('M10 a language that is not offered gives no session language and no words (the gate asks again)', () => {
  Reg.resetRegistry();
  Reg.registerPack(partialPack());
  Reg.registerPack(fullPack({ status: 'prototype' }));
  for (const lang of ['es', 'pt-BR', 'fr', 'de'] as const) {
    eq(MV.effectiveMeaningLang(lang), null, `${lang} effective language`);
    eq(MV.vocabularyFor(lang), [], `${lang} vocabulary`);
    eq(MV.sessionPool(lang, []), [], `${lang} pool`);
  }
  eq(MV.effectiveMeaningLang('tr'), 'tr', 'Turkish still offered');
  ok(MV.sessionPool('tr', []).length === 1000, 'Turkish pool intact');
});

/** Comments do not count: only code can open the registry's test-only doors. */
function stripCodeComments(s: string): string {
  return s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`\\])\/\/.*$/gm, '$1');
}
/** `files` maps a path relative to src/ (forward slashes) to its text; the registry itself is the one allowed place. */
function registryTestDoorUsers(files: Record<string, string>): string[] {
  return Object.entries(files)
    .filter(([f, text]) => f !== 'content/registry.ts' && /\b(?:allowFixture|allowUnreleased|registerPack|resetRegistry)\b/.test(stripCodeComments(text)))
    .map(([f]) => f);
}

test('M11 only tests and the QA lab may pass allowUnreleased (no file under src/ outside the registry)', () => {
  const users = walk(SRC).filter(f => !f.endsWith(path.join('content', 'registry.ts')))
    .filter(f => /allowUnreleased/.test(fs.readFileSync(f, 'utf8')));
  eq(users.map(f => path.relative(SRC, f)), [], 'files naming allowUnreleased');
  const code = Object.fromEntries(walk(SRC).map(f => [path.relative(SRC, f).split(path.sep).join('/'), fs.readFileSync(f, 'utf8')]));
  ok('content/registry.ts' in code && 'content/packs/fixtures.ts' in code, 'read the src tree');
  eq(registryTestDoorUsers(code), [], 'src files using allowFixture / allowUnreleased / registerPack / resetRegistry in code');
  const bad = (name: string, text: string) => eq(registryTestDoorUsers({ [name]: text }), [name], `${name}: ${text}`);
  bad('screens/X.tsx', "Reg.registerPack(p, { allowFixture: true });");
  bad('context/AppContext.tsx', 'registerPack(pack, { allowUnreleased: true })');
  bad('hooks/useX.ts', 'resetRegistry();');
  bad('utils/x.ts', "import { registerPack } from '../content/registry';");
  eq(registryTestDoorUsers({ 'content/registry.ts': 'export function registerPack() {}', 'content/packs/fixtures.ts': '// registerPack(pack, { allowFixture: true })' }), [], 'the registry itself, and a comment');
});

test('M13 a PackReport handed out is a copy: changing it changes neither packReport, nor offering, nor releaseBlockers', () => {
  Reg.resetRegistry();
  fixtures();
  const snapshot = () => canon({ tr: Reg.packReport('tr'), es: Reg.packReport('es'), blockers: Reg.releaseBlockers(), langs: Reg.listMeaningLanguages(), offered: Reg.offeredMeaningLangs() });
  const before = snapshot();
  const tamper = (r: any) => {
    try { r.ok = false; r.coverage = 0; r.translated = 0; r.errors.push('tampered'); } catch { /* a frozen report refuses the write: also fine */ }
  };
  tamper(Reg.packReport('tr'));
  tamper(Reg.packReport('es'));
  eq(snapshot(), before, 'after changing what packReport returned');
  const res = Reg.registerPack(Fx.FIXTURE_PACKS[0], { allowFixture: true });
  const afterRegister = snapshot();
  tamper(res);
  eq(snapshot(), afterRegister, 'after changing what registerPack returned');
  Reg.resetRegistry();
});

test('M12 validate:release-content exits 1 today and names the blockers', () => {
  const r = require('child_process').spawnSync(path.join(__dirname, '..', 'node_modules', '.bin', 'tsx'),
    [path.join(__dirname, 'validate-release-content.ts')], { encoding: 'utf8' });
  eq(r.status, 1, `exit code (stderr: ${r.stderr})`);
  ok(/core/i.test(r.stdout) && /prototype/.test(r.stdout), r.stdout);
});

// ═══ N. Quiz question playability per meaning language (Phase 3A) ═══════════
// A small pack (the 36-sense fixtures) cannot always supply three safe
// distractors; such a question is filtered, never shown short or mixed.

test('N1 every fixture and Turkish question is playable or filtered; no playable one mixes languages', () => {
  for (const lang of ['tr', ...Fx.FIXTURE_PACKS.map(p => p.lang)] as const) {
    Reg.resetRegistry();
    fixtures();
    const vocab = Reg.getVocabulary(lang)!;
    const meanings = new Set(vocab.map(w => w.translation.trim()));
    const terms = new Set(vocab.map(w => w.word.trim()));
    let playableCount = 0;
    for (const direction of ['term-meaning', 'meaning-term'] as const) {
      const all = Quiz.generateQuiz(vocab, 'easy', vocab, { rng: Quiz.mulberry32(5), directionFor: () => direction, fallbackPool: vocab });
      const playable = Quiz.playableQuestions(all);
      ok(playable.length <= all.length && playable.every(q => all.includes(q)), `${lang} ${direction}: filter keeps a subset`);
      ok(all.every(q => Quiz.isPlayableQuestion(q) === playable.includes(q)), `${lang} ${direction}: filter = isPlayableQuestion`);
      for (const q of playable) {
        eq(q.options.length, 4, `${lang} ${direction} ${q.word.word} options`);
        eq(q.word.meaningLang, lang, `${lang} ${direction}: word language`);
        const pool = direction === 'term-meaning' ? meanings : terms;
        ok(q.options.every(o => pool.has(o)), `${lang} ${direction} ${q.word.word}: option outside the ${lang} pack: ${JSON.stringify(q.options)}`);
      }
      playableCount += playable.length;
    }
    ok(playableCount > 0, `${lang}: some question is playable`);
  }
  Reg.resetRegistry();
});

test('N2 QuizScreen shows only playable questions and keeps the re-ask when its fresh question is not playable', () => {
  const src = read('screens/QuizScreen.tsx');
  ok(/playableQuestions\(\s*questionsFor\(/.test(src), 'initial questions go through playableQuestions');
  ok(/isPlayableQuestion\(fresh\)\s*\?\s*fresh\s*:\s*q\b/.test(src), 're-ask falls back to the original question when fresh is not playable');
  ok(/const qs = [^;]*playableQuestions\(/.test(src), 'the saved lesson holds the filtered list');
});

test('N3 with no playable question QuizScreen shows an explanatory state with a way back, not the endless "preparing"', () => {
  const src = read('screens/QuizScreen.tsx');
  ok(/quiz\.unavailable\.title/.test(src) && /quiz\.unavailable\.body/.test(src) && /quiz\.unavailable\.back/.test(src), 'strings used');
  ok(/quiz\.unavailable\.back[\s\S]{0,300}popTo\('Main'\)|popTo\('Main'\)[\s\S]{0,300}quiz\.unavailable\.back|onPress=\{confirmExit\}/.test(src), 'button returns to Main');
  for (const lang of L.UI_LANGS) {
    for (const key of ['quiz.unavailable.title', 'quiz.unavailable.body', 'quiz.unavailable.back']) {
      ok(typeof (S.STRING_TABLES as any)[lang][key] === 'string' && (S.STRING_TABLES as any)[lang][key].trim(), `${lang} ${key}`);
    }
  }
});

test('N4 an unplayable new quiz of a saved lesson discards that lesson and awards nothing', () => {
  const src = read('screens/QuizScreen.tsx');
  const m = src.match(/if \(qs\.length === 0\) \{([\s\S]*?)\} else \{/);
  ok(m, 'the no-playable-question branch exists');
  const branch = m![1];
  ok(/setUnavailable\(true\)/.test(branch), 'still shows the unavailable state');
  ok(/if \(lessonId && words\.length > 0\)\s*dispatch\(\{\s*type: 'DISCARD_LESSON',\s*id: lessonId\s*\}\);?/.test(branch), 'DISCARD_LESSON with this quiz\'s lesson id, only when it belongs to a saved lesson AND it had words (an empty or not-yet-set session must never cost the saved lesson)');
  eq([...branch.matchAll(/type:\s*'([A-Z_]+)'/g)].map(x => x[1]), ['DISCARD_LESSON'], 'no XP, answer count, learned, difficult, SRS, streak or finish action there');
});

test('N5 DISCARD_LESSON clears only the paused lesson: xp, word progress, goal and streak stay; another id changes nothing', () => {
  Reg.resetRegistry();
  const s0 = studiedState();
  ok(s0.activeLesson?.id === 'S2' && s0.xp > 0 && s0.dailyLessonsCompleted >= 1, 'the studied state has a paused lesson and real progress');
  const s1 = run(s0, act({ type: 'DISCARD_LESSON', id: 'S2' }));
  eq(s1.activeLesson, null, 'lesson cleared');
  const rest = (s: AppState) => canon({ ...s, activeLesson: null });
  eq(rest(s1), rest(s0), 'everything else is untouched (xp, wordProgress, learned and difficult words, dailyLessonsCompleted, streak)');
  ok(run(s0, act({ type: 'DISCARD_LESSON', id: 'someone-else' })) === s0, 'another lesson id is a no-op');
  eq(run(s1, act({ type: 'START_LESSON', id: 'S3', kind: 'premium', words: Reg.getVocabulary('tr')!.slice(0, 3) })).activeLesson?.id, 'S3', 'a new lesson can start afterwards');
});

test('N6 custom words stay out of the built-in pools of every real pack: standalone quiz, quiz distractors, Word Match; My Words keeps them, one language each', () => {
  // The real committed packs (lab door: drafts are never registered by the app) and Turkish.
  const packs = ['de', 'es', 'fr', 'pt-BR'].map(l => require(`../src/content/packs/${l}.generated`)[`${l.replace('-', '_').toUpperCase()}_PACK`]);
  Reg.resetRegistry();
  for (const p of packs) eq(Reg.registerPack(p, { allowUnreleased: true }).ok, true, `${p.lang} registered in the lab`);
  const langs = ['tr', ...packs.map(p => p.lang)] as const;
  const levels = ['easy', 'medium', 'hard'] as const;
  // Per language: a custom word of every level, and one that duplicates a built-in English word.
  let nextId = 3000001;
  const customs: Word[] = langs.flatMap(lang => [
    ...levels.map(level => ({ id: nextId++, word: `zzcustom ${lang} ${level}`, translation: `zzmeaning ${lang} ${level}`, example: '', level, source: 'custom', addedAt: 1, meaningLang: lang } as Word)),
    { id: nextId++, word: Reg.getVocabulary(lang as never)![0].word, translation: `zzduplicate ${lang}`, example: '', level: 'easy', source: 'custom', addedAt: 1, meaningLang: lang } as Word,
  ]);
  const customIds = new Set(customs.map(w => w.id));
  const customText = (s: string) => /^zz(custom|meaning|duplicate)/.test(s);
  for (const lang of langs) {
    const builtIn = MV.vocabularyFor(lang);
    ok(builtIn.length === 1000 && builtIn.every(w => !customIds.has(w.id) && w.source !== 'custom'), `${lang}: vocabularyFor is the 1000 built-in words only`);
    const session = MV.sessionPool(lang, customs);
    ok(session.some(w => customIds.has(w.id)), `${lang}: the session pool does carry this language's custom words (precondition)`);
    for (const level of levels) {
      const levelWords = builtIn.filter(w => w.level === level);
      // Standalone quiz (Home / Results): the whole level, even when handed the mixed pool.
      for (const src of [builtIn, session]) {
        const picked = PQ.pickPracticeWords(src, { level, wordProgress: {}, rng: Quiz.mulberry32(1), size: 5000 });
        eq(picked.filter(w => customIds.has(w.id)).length, 0, `${lang} ${level}: standalone quiz picks no custom word (${src === session ? 'session' : 'built-in'} pool)`);
      }
      eq(PQ.pickPracticeWords(builtIn, { level, wordProgress: {}, rng: Quiz.mulberry32(1), size: 5000 }).length, levelWords.length, `${lang} ${level}: the whole level is reachable`);
      // Quiz distractors (QuizScreen): every built-in word of the level, both directions.
      for (const direction of ['term-meaning', 'meaning-term'] as const) {
        const qs = Quiz.generateQuiz(levelWords, level, levelWords, { rng: Quiz.mulberry32(7), directionFor: () => direction, fallbackPool: builtIn });
        eq(qs.length, levelWords.length, `${lang} ${level} ${direction}: one question per word`);
        eq(qs.filter(q => q.options.some(customText)).length, 0, `${lang} ${level} ${direction}: no custom option`);
      }
      // Word Match (normal): rounds from the built-in words of the level.
      for (let seed = 1; seed <= 50; seed++) {
        const r = Match.buildRound(levelWords, { size: 6, seed });
        ok(!!r && r.pairs.every(p => !customIds.has(p.id) && !customText(p.meaning)), `${lang} ${level} seed ${seed}: Word Match round has no custom pair`);
      }
    }
    // My Words: only this language's custom words, and a quiz started there still works.
    const mine = MV.customWordsIn(customs, lang);
    eq(mine.map(w => w.meaningLang), [lang, lang, lang, lang], `${lang}: My Words holds only its own four custom words`);
    const session2 = PQ.pickCustomSession(mine, [], 10);
    eq(session2.length, 4, `${lang}: a My Words session takes its custom words`);
    const myQs = Quiz.generateQuiz(session2, 'easy', builtIn.filter(w => w.level === 'easy'), { rng: Quiz.mulberry32(3), fallbackPool: builtIn });
    eq(myQs.map(q => q.word.id).sort(), session2.map(w => w.id).sort(), `${lang}: the My Words quiz asks every custom word`);
  }
  // The screens use those pools (the selection is inline, so the source is checked).
  ok(/pickPracticeWords\(vocabulary,/.test(read('screens/HomeScreen.tsx')) && /pickPracticeWords\(vocabulary,/.test(read('screens/ResultsScreen.tsx')), 'Home and Results start the standalone quiz from the built-in vocabulary');
  ok(/:\s*vocabulary\.filter\(w => w\.level ===/.test(read('screens/WordMatchScreen.tsx')), 'Word Match (not "mine") draws from the built-in vocabulary');
  ok(/const langPool = vocabularyFor\(sessionLang\)/.test(read('screens/QuizScreen.tsx')), 'quiz distractors come from the built-in vocabulary');
  Reg.resetRegistry();
});

test('N7 a new normal lesson takes built-in words only; customs and the built-in words they duplicate keep their resume, review, difficult and counter paths', () => {
  // Phase 3C.1 product decision: custom words are not auto-added to the normal Kartlar lesson.
  // Normal lessons, the standalone quiz and normal Word Match use the built-in pack; My Words
  // sessions use the custom words.  A custom word with the same English text as a built-in one
  // no longer hides that built-in word from a normal lesson, so both have progress of their own
  // and neither may be orphaned: resume, Tekrar Et, Zorlandıklarım and the counters see both.
  const RQ = require('../src/utils/reviewQueue') as typeof import('../src/utils/reviewQueue');
  const PS = require('../src/utils/progressStats') as typeof import('../src/utils/progressStats');
  const Srs = require('../src/utils/srs') as typeof import('../src/utils/srs');
  const packs = ['de', 'es', 'fr', 'pt-BR'].map(l => require(`../src/content/packs/${l}.generated`)[`${l.replace('-', '_').toUpperCase()}_PACK`]);
  Reg.resetRegistry();
  for (const p of packs) eq(Reg.registerPack(p, { allowUnreleased: true }).ok, true, `${p.lang} registered in the lab`);
  const langs = ['tr', ...packs.map(p => p.lang)] as import('../src/i18n/languages').MeaningLang[];
  const VS = require('../src/services/vocabularyService') as typeof import('../src/services/vocabularyService');
  const now = 1_800_000_000_000;
  const graded = (over: Partial<import('../src/utils/srs').WordProgress>) => ({ ...Srs.emptyProgress(), seenCount: 1, correctCount: 1, isLearned: true, nextReviewAt: now - 1000, ...over });
  let nextId = 4000001;
  for (const lang of langs) {
    const builtIn = MV.vocabularyFor(lang);
    const b = builtIn.find(w => w.level === 'easy')!;                 // the built-in word a custom duplicates
    const other = builtIn.find(w => w.level === 'easy' && w.id !== b.id)!;
    const otherLang = langs.find(l => l !== lang)!;
    const dup:   Word = { id: nextId++, word: ` ${b.word.toUpperCase()} `, translation: `zzdup ${lang}`, example: '', level: 'easy', source: 'custom', addedAt: 1, meaningLang: lang } as Word;
    const own:   Word = { id: nextId++, word: `zzown ${lang}`, translation: `zzown meaning ${lang}`, example: '', level: 'easy', source: 'custom', addedAt: 1, meaningLang: lang } as Word;
    const alien: Word = { id: nextId++, word: `zzalien ${lang}`, translation: `zzalien meaning`, example: '', level: 'easy', source: 'custom', addedAt: 1, meaningLang: otherLang } as Word;
    const customs = [dup, own, alien];
    ok(MV.sessionPool(lang, customs).every(w => w.id !== b.id), `${lang}: (premise) the session pool still lets the custom word shadow its built-in duplicate`);

    // New standard lesson: built-in only, the duplicated built-in word included.
    const pool = MV.newLessonPool(lang);
    const fresh = RQ.selectNewLessonWords(pool, { level: 'easy', wordProgress: {}, lastLessonWordIds: [], lessonSize: 100000 });
    eq(fresh.filter(w => w.source === 'custom').length, 0, `${lang}: a new normal lesson holds no custom word`);
    ok(fresh.some(w => w.id === b.id), `${lang}: a new normal lesson can teach the built-in word a custom word duplicates`);
    eq(fresh.length, builtIn.filter(w => w.level === 'easy').length, `${lang}: a new normal lesson draws from the whole built-in level`);
    eq(MV.newLessonPool(null).length, 0, 'no meaning language, no lesson pool');

    // Progress pool: both words of the pair, this language's customs, no other language's.
    const prog = MV.progressPool(lang, customs).map(w => w.id);
    ok(prog.includes(b.id) && prog.includes(dup.id) && prog.includes(own.id), `${lang}: the progress pool keeps the built-in word and its custom duplicate`);
    ok(!prog.includes(alien.id), `${lang}: the progress pool skips another language's custom word`);
    eq(new Set(prog).size, prog.length, `${lang}: the progress pool lists each id once`);

    // Resume: an old saved lesson with custom ids and a new one with the duplicated built-in both resume in order.
    eq(MV.activeLessonWords({ wordIds: [dup.id, b.id, own.id, other.id], meaningLang: lang }, customs).map(w => w.id), [dup.id, b.id, own.id, other.id], `${lang}: a paused lesson resumes custom ids and the duplicated built-in id, in order`);
    eq(MV.activeLessonWords({ wordIds: [alien.id, b.id], meaningLang: lang }, customs).map(w => w.id), [b.id], `${lang}: a paused lesson never resolves another language's custom word`);

    // Tekrar Et and Zorlandıklarım keep both words of the pair.
    const wp = { [b.id]: graded({ isDifficult: true }), [dup.id]: graded({ isDifficult: true }), [own.id]: graded({}) };
    const q = RQ.buildReviewQueue(MV.progressPool(lang, customs), wp, { now, cap: 50 }).words.map(w => w.id);
    ok(q.includes(b.id) && q.includes(dup.id) && q.includes(own.id), `${lang}: Tekrar Et reviews the due built-in word, its custom duplicate and the other custom word`);
    const hard = RQ.selectDifficultWords(MV.progressPool(lang, customs), wp, now).map(w => w.id);
    ok(hard.includes(b.id) && hard.includes(dup.id), `${lang}: Zorlandıklarım keeps both words of the pair`);

    // Counters: a studied duplicated built-in word still counts; nothing counts twice.
    const counted = MV.progressVocab(builtIn, customs);
    eq(PS.countStudied(counted, wp, []), 3, `${lang}: studied count includes the duplicated built-in word (and both customs it met)`);
    eq(PS.countStudied(counted, wp, []), PS.countStudied(VS.getEffectiveVocab(builtIn, MV.customWordsIn(customs, lang)), wp, []) + 1, `${lang}: the counter gains exactly the word the shadowing hid`);
    eq(new Set(counted.map(w => w.id)).size, counted.length, `${lang}: the counted list has no repeated id`);
  }
  // Wiring: the app takes each path from its pool (the call sites are inline, so the source is checked).
  const app = read('context/AppContext.tsx');
  ok(/const getDailyWords = \(\): Word\[\] =>\s*selectNewLessonWords\(newLessonPool\(/.test(app), 'AppContext getDailyWords draws a new lesson from the built-in pool');
  ok(/selectDifficultWords\(progress,/.test(app) && /buildReviewQueue\(progress,/.test(app) && /progress\.filter\(w => state\.lastLessonWordIds/.test(app), 'AppContext review, difficult and last-lesson lookups use the progress pool');
  for (const f of ['screens/HomeScreen.tsx', 'screens/StatsScreen.tsx', 'screens/SettingsScreen.tsx'])
    ok(/progressVocab\(vocabulary, state\.customWords\)/.test(read(f)) && !/getEffectiveVocab\(vocabulary, state\.customWords\)/.test(read(f)), `${f} counts progress over built-in and custom words without shadowing`);
  Reg.resetRegistry();
});

// ─── Report ──────────────────────────────────────────────────────────────────

console.log(`\nLanguage architecture: ${passed} passed, ${failed} failed`);
if (failures.length) {
  console.log('\nFailures:');
  for (const f of failures) console.log(`  ✗ ${f}`);
  process.exit(1);
}
