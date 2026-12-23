/**
 * Word Match engine — pure tests (WordSwipe Global, Phase 1).
 * Run: npm run test:wordmatch
 *
 * The engine (src/games/wordmatch/engine.ts) has no React Native imports, so
 * round building, the tap state machine and the result ledger run here as
 * they run in the app.  Built-in data checks use the real vocabulary.
 */

import type { Word } from '../src/data/vocabulary';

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

function engine(): any {
  try { return require('../src/games/wordmatch/engine'); }
  catch (e) { throw new Error(`src/games/wordmatch/engine loads: ${String(e).slice(0, 160)}`); }
}

let nextId = 1;
function w(word: string, translation: string, extra: Partial<Word> = {}): Word {
  return { id: nextId++, word, translation, example: '', level: 'easy', ...extra };
}

const POOL: Word[] = [
  w('apple', 'elma'), w('house', 'ev'), w('home', 'ev'), w('water', 'su'), w('bread', 'ekmek'),
  w('tree', 'ağaç'), w('book', 'kitap'), w('city', 'şehir'), w('eye', 'göz'), w('flower', 'çiçek'),
  w('big', 'büyük'), w('large', 'büyük'), w('sea', 'deniz'), w('sun', 'güneş'), w('door', 'kapı'),
];

function ids(xs: { id: number }[]): number[] { return xs.map(x => x.id); }

// ─── R: building a round ─────────────────────────────────────────────────────

test('R1: a round has the requested number of pairs and both sides hold the same ids', () => {
  const r = engine().buildRound(POOL, { size: 4, seed: 7 });
  ok(r, 'round built');
  eq(r.pairs.length, 4, 'pairs');
  eq([...r.left].sort(), [...r.right].sort(), 'same ids on both sides');
  eq([...r.left].sort(), ids(r.pairs).sort(), 'sides = pair ids');
});

test('R2: no two pairs share a meaning (house/home → ev) or a term', () => {
  const E = engine();
  for (let seed = 1; seed <= 200; seed++) {
    const r = E.buildRound(POOL, { size: 6, seed });
    ok(r, `seed ${seed} built`);
    const means = r.pairs.map((p: any) => p.meaning.toLocaleLowerCase('tr'));
    eq(new Set(means).size, means.length, `seed ${seed} unique meanings`);
    const terms = r.pairs.map((p: any) => p.term.toLowerCase());
    eq(new Set(terms).size, terms.length, `seed ${seed} unique terms`);
  }
});

test('R3: meaning conflicts survive case, spacing and Unicode form (NFD vs NFC)', () => {
  const nfd = 'göz'.normalize('NFD');
  const pool = [w('eye', 'Göz'), w('eyes', `  ${nfd} `), w('cat', 'kedi'), w('dog', 'köpek')];
  const r = engine().buildRound(pool, { size: 3, seed: 3 });
  ok(r, 'round built from 3 distinct meanings');
  const hasBoth = ids(r.pairs).includes(pool[0].id) && ids(r.pairs).includes(pool[1].id);
  ok(!hasBoth, 'Göz and göz (NFD) never together');
});

test('R4: Turkish dotted/dotless I are told apart (ılık vs ilik are different meanings)', () => {
  const pool = [w('lukewarm', 'Ilık'), w('marrow', 'İlik'), w('cat', 'kedi')];
  const r = engine().buildRound(pool, { size: 3, seed: 1 });
  ok(r, 'all three meanings are distinct, so a 3-pair round exists');
});

test('R5: too few distinct meanings → no round (never an unplayable game)', () => {
  const E = engine();
  const pool = [w('house', 'ev'), w('home', 'ev'), w('cat', 'kedi')];
  eq(E.buildRound(pool, { size: 4, seed: 1 }), null, 'two distinct meanings only');
  eq(E.buildRound([], { size: 4, seed: 1 }), null, 'empty pool');
});

test('R6: a pool with fewer than the requested pairs gives a smaller round (≥ MIN_PAIRS)', () => {
  const E = engine();
  const pool = [w('cat', 'kedi'), w('dog', 'köpek'), w('bird', 'kuş')];
  const r = E.buildRound(pool, { size: 5, seed: 2 });
  ok(r, 'round built');
  eq(r.pairs.length, 3, 'shrinks to what is available');
  ok(E.MIN_PAIRS <= 3, 'MIN_PAIRS allows three');
});

test('R7: blank terms or meanings are skipped', () => {
  const pool = [w('', 'boş'), w('ghost', '   '), w('cat', 'kedi'), w('dog', 'köpek'), w('bird', 'kuş')];
  const r = engine().buildRound(pool, { size: 4, seed: 2 });
  ok(r, 'round built');
  eq(r.pairs.length, 3, 'only the three valid words');
});

test('R8: same seed → same round; right column is not left in the same order', () => {
  const E = engine();
  const a = E.buildRound(POOL, { size: 5, seed: 42 });
  const b = E.buildRound(POOL, { size: 5, seed: 42 });
  eq(a, b, 'deterministic');
  for (let seed = 1; seed <= 100; seed++) {
    const r = E.buildRound(POOL, { size: 4, seed });
    ok(JSON.stringify(r.left) !== JSON.stringify(r.right), `seed ${seed}: right is shuffled`);
  }
});

test('R9: avoid ids are left out when the pool allows it', () => {
  const E = engine();
  const avoid = POOL.slice(0, 5).map(x => x.id);
  const r = E.buildRound(POOL, { size: 4, seed: 9, avoid });
  ok(r.pairs.every((p: any) => !avoid.includes(p.id)), 'no avoided id');
  const small = [w('cat', 'kedi'), w('dog', 'köpek'), w('bird', 'kuş')];
  const r2 = E.buildRound(small, { size: 3, seed: 1, avoid: small.map(x => x.id) });
  ok(r2 && r2.pairs.length === 3, 'avoid is a preference, not a reason to fail');
});

test('R10: pair ids are the stable word ids — display text is never the identity', () => {
  const pool = [w('cat', 'kedi'), w('dog', 'köpek'), w('bird', 'kuş')];
  const r = engine().buildRound(pool, { size: 3, seed: 5 });
  eq([...ids(r.pairs)].sort((a, b) => a - b), ids(pool).sort((a, b) => a - b), 'ids from words');
});

// ─── T: the tap state machine ────────────────────────────────────────────────

function fixedRound(): any {
  return engine().buildRound([w('cat', 'kedi'), w('dog', 'köpek'), w('bird', 'kuş'), w('fish', 'balık')], { size: 4, seed: 11 });
}

test('T1: left then matching right → match; both stay matched', () => {
  const E = engine();
  const r = fixedRound();
  let s = E.initMatch(r);
  const id = r.left[0];
  let res = E.tap(s, 'left', id); s = res.state;
  eq(res.outcome, 'select', 'first tap selects');
  res = E.tap(s, 'right', id); s = res.state;
  eq(res.outcome, 'match', 'second tap matches');
  eq(s.matched, [id], 'matched');
  eq(s.selected, null, 'selection cleared');
  eq(s.mistakes, 0, 'no mistake');
});

test('T2: a selection can start from the right column too', () => {
  const E = engine();
  const r = fixedRound();
  let s = E.initMatch(r);
  s = E.tap(s, 'right', r.right[1]).state;
  const res = E.tap(s, 'left', r.right[1]);
  eq(res.outcome, 'match', 'right → left matches');
});

test('T3: a wrong pair counts one mistake, clears the selection, matches nothing', () => {
  const E = engine();
  const r = fixedRound();
  let s = E.initMatch(r);
  s = E.tap(s, 'left', r.left[0]).state;
  const wrongId = r.right.find((x: number) => x !== r.left[0]);
  const res = E.tap(s, 'right', wrongId);
  eq(res.outcome, 'mismatch', 'mismatch');
  eq(res.wrong, { left: r.left[0], right: wrongId }, 'reports both cards');
  eq(res.state.mistakes, 1, 'one mistake');
  eq(res.state.matched, [], 'nothing matched');
  eq(res.state.selected, null, 'selection cleared');
});

test('T4: tapping the selected card again deselects it; same side switches', () => {
  const E = engine();
  const r = fixedRound();
  let s = E.initMatch(r);
  s = E.tap(s, 'left', r.left[0]).state;
  let res = E.tap(s, 'left', r.left[0]);
  eq(res.outcome, 'deselect', 'same card → deselect');
  eq(res.state.selected, null, 'cleared');
  s = E.tap(res.state, 'left', r.left[0]).state;
  res = E.tap(s, 'left', r.left[1]);
  eq(res.outcome, 'switch', 'other card same side → switch');
  eq(res.state.selected, { side: 'left', id: r.left[1] }, 'new selection');
  eq(res.state.mistakes, 0, 'switching is not a mistake');
});

test('T5: matched cards cannot be selected again; repeated taps never double-count', () => {
  const E = engine();
  const r = fixedRound();
  let s = E.initMatch(r);
  const id = r.left[0];
  s = E.tap(s, 'left', id).state;
  s = E.tap(s, 'right', id).state;
  for (const side of ['left', 'right']) {
    const res = E.tap(s, side, id);
    eq(res.outcome, 'ignored', `${side} matched card ignored`);
    ok(res.state === s, 'same state object (no change)');
  }
  // A held selection then a tap on a matched card keeps the selection.
  s = E.tap(s, 'left', r.left[1]).state;
  const res = E.tap(s, 'right', id);
  eq(res.outcome, 'ignored', 'matched target ignored');
  eq(res.state.selected, { side: 'left', id: r.left[1] }, 'selection kept');
  eq(res.state.matched.length, 1, 'still one match');
});

test('T6: unknown ids are ignored', () => {
  const E = engine();
  const s = E.initMatch(fixedRound());
  eq(E.tap(s, 'left', -5).outcome, 'ignored', 'unknown id');
});

test('T7: the round completes exactly when the last pair matches; later taps are ignored', () => {
  const E = engine();
  const r = fixedRound();
  let s = E.initMatch(r);
  r.left.forEach((id: number, i: number) => {
    eq(s.completed, false, `not complete before pair ${i + 1}`);
    s = E.tap(s, 'left', id).state;
    s = E.tap(s, 'right', id).state;
  });
  eq(s.completed, true, 'complete');
  eq(s.matched.length, 4, 'all matched');
  eq(E.tap(s, 'left', r.left[0]).outcome, 'ignored', 'nothing after the end');
});

test('T8: the input state is never mutated', () => {
  const E = engine();
  const r = fixedRound();
  const s0 = E.initMatch(r);
  const snap = JSON.stringify(s0);
  E.tap(s0, 'left', r.left[0]);
  const s1 = E.tap(s0, 'left', r.left[0]).state;
  E.tap(s1, 'right', r.right.find((x: number) => x !== r.left[0]));
  eq(JSON.stringify(s0), snap, 's0 unchanged');
});

// ─── L: result ledger (each round counted once) ──────────────────────────────

test('L1: a completed round is recorded once, even if reported twice', () => {
  const E = engine();
  let rec = E.EMPTY_RECORD;
  const result = { roundId: 'r-1', pairs: 4, mistakes: 1 };
  rec = E.recordRound(rec, result);
  const again = E.recordRound(rec, result);
  ok(again === rec, 'second report changes nothing');
  eq(rec.roundsCompleted, 1, 'one round');
  eq(rec.pairsMatched, 4, 'four pairs');
  eq(rec.perfectRounds, 0, 'one mistake → not perfect');
});

test('L2: a perfect round counts as perfect; rounds and pairs are summed', () => {
  const E = engine();
  let rec = E.EMPTY_RECORD;
  rec = E.recordRound(rec, { roundId: 'a', pairs: 4, mistakes: 0 });
  rec = E.recordRound(rec, { roundId: 'b', pairs: 4, mistakes: 0 });
  rec = E.recordRound(rec, { roundId: 'c', pairs: 5, mistakes: 2 });
  eq(rec.perfectRounds, 2, 'two perfect');
  eq(rec.roundsCompleted, 3, 'three rounds');
  eq(rec.pairsMatched, 13, 'pairs summed');
});

test('L3: pair count grows with completed rounds: 4 → 5 → 6, capped by the screen', () => {
  const E = engine();
  eq(E.pairsForRound(0, 6), 4, 'start with four');
  eq(E.pairsForRound(2, 6), 4, 'still four early');
  eq(E.pairsForRound(3, 6), 5, 'then five');
  eq(E.pairsForRound(8, 6), 6, 'then six');
  eq(E.pairsForRound(50, 6), 6, 'never above six');
  eq(E.pairsForRound(50, 4), 4, 'screen cap wins');
  eq(E.pairsForRound(0, 2), E.MIN_PAIRS, 'never below MIN_PAIRS');
});

test('L4: saved record parsing rejects junk and keeps valid numbers', () => {
  const E = engine();
  eq(E.parseRecord(null), E.EMPTY_RECORD, 'null');
  eq(E.parseRecord('{bad json'), E.EMPTY_RECORD, 'bad json');
  eq(E.parseRecord(JSON.stringify({ v: 99 })), E.EMPTY_RECORD, 'unknown version');
  const good = { v: 1, roundsCompleted: 3, pairsMatched: 12, perfectRounds: 1, lastRoundId: 'x' };
  eq(E.parseRecord(JSON.stringify(good)), good, 'round trip');
  eq(E.parseRecord(JSON.stringify({ ...good, roundsCompleted: -1 })), E.EMPTY_RECORD, 'negative rejected');
});

// ─── D: real built-in vocabulary ─────────────────────────────────────────────

test('D1: every level of the built-in vocabulary yields valid 6-pair rounds (300 seeds)', () => {
  const E = engine();
  const { vocabulary } = require('../src/data/vocabulary');
  const { wordsConflict } = require('../src/utils/quizGenerator');
  for (const level of ['easy', 'medium', 'hard']) {
    const pool = vocabulary.filter((v: Word) => v.level === level);
    for (let seed = 1; seed <= 100; seed++) {
      const r = E.buildRound(pool, { size: 6, seed });
      ok(r && r.pairs.length === 6, `${level}/${seed}: six pairs`);
      const words = r.pairs.map((p: any) => pool.find((v: Word) => v.id === p.id));
      for (let i = 0; i < words.length; i++)
        for (let j = i + 1; j < words.length; j++)
          ok(!wordsConflict(words[i], words[j]), `${level}/${seed}: ${words[i].word} vs ${words[j].word}`);
    }
  }
});

test('D2: meaning collisions in the built-in data are detected (house/home → ev)', () => {
  const { vocabulary } = require('../src/data/vocabulary');
  const { wordsConflict } = require('../src/utils/quizGenerator');
  const house = vocabulary.find((v: Word) => v.word === 'house');
  const home = vocabulary.find((v: Word) => v.word === 'home');
  ok(house && home, 'house and home exist');
  ok(wordsConflict(house, home), 'house conflicts with home');
});

// ═══ I. String table (src/i18n/strings.ts) ═══════════════════════════════════
//
// The Global screens read their text through t().  Both tables must carry the
// same keys (the compiler checks that) and the same {placeholders} (it does
// not), and the new screens must hold no hard-coded Turkish.
const strings = () => require('../src/i18n/strings');
const placeholders = (v: string) => (v.match(/\{[a-zA-Z]+\}/g) ?? []).sort().join(',');

test('I1: tr and en have the same keys, no empty text and the same placeholders', () => {
  const { STRING_TABLES } = strings();
  const trKeys = Object.keys(STRING_TABLES.tr).sort();
  const enKeys = Object.keys(STRING_TABLES.en).sort();
  eq(enKeys.join('|'), trKeys.join('|'), 'same keys');
  const bad = trKeys.filter((k: string) =>
    !STRING_TABLES.tr[k].trim() || !STRING_TABLES.en[k].trim()
    || placeholders(STRING_TABLES.tr[k]) !== placeholders(STRING_TABLES.en[k]));
  eq(bad.join(','), '', 'keys with empty text or different placeholders');
});

test('I2: t() fills placeholders and falls back to the key text of the language asked', () => {
  const { t } = strings();
  eq(t('feature.myWords.count', { n: 7 }, 'tr'), '7 kelime', 'tr interpolation');
  eq(t('feature.myWords.count', { n: 7 }, 'en'), 'Words: 7', 'en interpolation');
  eq(t('home.tagline', undefined, 'en'), 'Swipe. Match. Learn.', 'en tagline');
});

test('I3: the new Global screens hold no hard-coded Turkish (code, not comments)', () => {
  const fs = require('fs');
  const path = require('path');
  const turkish = /[çğıöşüÇĞİÖŞÜ]/;
  const offenders = ['HomeScreen.tsx', 'WordMatchScreen.tsx'].filter(f => {
    const code = fs.readFileSync(path.join(__dirname, '..', 'src', 'screens', f), 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '').replace(/\{\/\*[\s\S]*?\*\/\}/g, '').replace(/\/\/.*$/gm, '');
    return turkish.test(code);
  });
  eq(offenders.join(), '', 'screens with Turkish literals');
});

// Simulator QA 2026-12-15: Word Match's column head read "İNGILIZCE" —
// textTransform 'uppercase' does not know Turkish (i → I, not İ).
test('I4: upper-case labels follow the UI language (İngilizce → İNGİLİZCE)', () => {
  const fs = require('fs');
  const path = require('path');
  const s = strings();
  eq(s.tUpper('match.left', 'tr'), 'İNGİLİZCE', 'tr upper');
  eq(s.tUpper('match.left', 'en'), 'ENGLISH', 'en upper');
  const offenders = ['HomeScreen.tsx', 'WordMatchScreen.tsx'].filter(f =>
    /textTransform:\s*'uppercase'/.test(fs.readFileSync(path.join(__dirname, '..', 'src', 'screens', f), 'utf8')));
  eq(offenders.join(), '', 'screens with locale-blind uppercase');
});

// Simulator QA 2026-12-15: a Home quiz ended on "Dersi Yeniden Çalış" (there
// was no lesson) and on a note sending the user to Zorlu Kelimeler, which is no
// longer in the app.
test('Q1: Results offers "Dersi Yeniden Çalış" only after a lesson quiz', () => {
  const fs = require('fs');
  const path = require('path');
  const results = fs.readFileSync(path.join(__dirname, '..', 'src', 'screens', 'ResultsScreen.tsx'), 'utf8');
  ok(!/title="Dersi Yeniden Çalış"/.test(results), 'the lesson label is not unconditional');
  ok(/isSavedLessonKind\(route\?\.params\?\.kind\)/.test(results), 'the label follows the lesson kind');
  ok(/t\('results\.studyCards'\)/.test(results), 'other quizzes offer the words as cards');
  ok(/^[^{}]+$/.test(strings().t('results.studyCards')), 'studyCards text exists');
});

test('Q2: Results copy does not point to removed modes', () => {
  const fs = require('fs');
  const path = require('path');
  const results = fs.readFileSync(path.join(__dirname, '..', 'src', 'screens', 'ResultsScreen.tsx'), 'utf8');
  // Case-insensitive: simulator QA (2026-12-15) found "Zorlu kelimeler …" in a
  // headline that the capitalised pattern let through.
  const trText = Object.entries(strings().STRING_TABLES.tr as Record<string, string>)
    .filter(([k]) => results.includes(`'${k}'`)).map(([, v]) => v).join('\n');
  ok(!/zorlu kelime|Kelime Havuzu|Akıllı Tekrar|Cümle Kur/i.test(results.replace(/\/\/.*$/gm, '') + '\n' + trText), 'no removed-mode copy');
});

test('Q3: My Words stays readable at the largest text sizes', () => {
  // Simulator QA 2026-12-15 (AX3): the three practice buttons kept a 96 pt
  // basis and broke letter by letter; the header "Ekle" outgrew the header.
  const fs = require('fs');
  const path = require('path');
  const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'screens', 'MyWordsScreen.tsx'), 'utf8');
  // Phase 3C.1: the row/stack choice follows the measured labels (F4), not fontScale alone.
  ok(/rowFits\(/.test(src) && /useTextWidths\(/.test(src), 'the practice buttons stack when their measured labels do not fit a third of the row');
  // Simulator 2026-12-24 (Pro Max, default size): the buttons mount stacked
  // while the labels are measured; switching their style to the row basis
  // afterwards left all three at full width (playInRow was true on screen).
  // The row remounts with the decision instead of restyling in place.
  ok(/style=\{\[styles\.playRow[^\]]*\]\}[\s\S]{0,240}key=\{playInRow \? 'row' : 'stack'\}|key=\{playInRow \? 'row' : 'stack'\}[\s\S]{0,240}style=\{\[styles\.playRow/.test(src),
    'the practice row remounts when the row/stack decision changes');
  ok(/title=\{t\('myWords\.add'\)\}[\s\S]{0,200}maxFontSizeMultiplier=\{1\.5\}/.test(src), 'header Ekle is capped like the header title');
  eq(strings().STRING_TABLES.tr['myWords.add'], 'Ekle', 'the header button reads Ekle');
  ok(!!strings().STRING_TABLES.en['myWords.add'], 'the header button has an English text');
  ok(/styles\.playTitle[^>]*maxFontSizeMultiplier=\{1\.6\}/.test(src), '"Kelimelerinle çalış" does not break mid-word');
});

test('S1: Word Match scrolls the finished-round panel into view', () => {
  // Simulator QA 2026-12-16 (iPhone, 874 pt): after the last match the result
  // panel sat below the fold and "Ana sayfaya dön" ignored taps.  Source-level
  // check — a weak proxy; the real check is the simulator.
  const fs = require('fs');
  const path = require('path');
  const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'screens', 'WordMatchScreen.tsx'), 'utf8');
  const scrollView = src.match(/<ScrollView\b(?:[^>]|=>)*>/);
  ok(!!scrollView, 'ScrollView found');
  ok(/\bref=\{scrollRef\}/.test(scrollView![0]), 'the ScrollView has a ref');
  ok(/onContentSizeChange=/.test(scrollView![0]), 'the ScrollView reacts to its content growing');
  ok(/scrollRef\.current\?\.scrollToEnd\(\{\s*animated:\s*!reduceMotion\s*\}\)/.test(src), 'scrollToEnd respects Reduce Motion');
  const handler = src.match(/onContentSizeChange=\{([\s\S]*?)\}\s*>/);
  ok(!!handler && /game\.completed/.test(handler[1]) && /scrollToEnd/.test(handler[1]), 'the scroll is gated on game.completed');
});

// ─── F: one text size per board, words never broken (Phase 3C.1) ───────────
//
// Simulator QA (Phase 3B.2.4): every tile shrank on its own, so shrunk German
// tiles looked much smaller than the English column, and a phrase whose word
// was wider than the tile broke mid-word ("sich konzentri/eren") at the
// largest text size.  The board now takes ONE scale (utils/textFit) from the
// widest word of every label in both columns.  Synthetic widths: n chars ≈ n × 0.55 em.

function textFit(): any {
  try { return require('../src/utils/textFit'); }
  catch (e) { throw new Error(`src/utils/textFit loads: ${String(e).slice(0, 160)}`); }
}
const BOARD_SE = 375 - 2 * 24;
const naturalMatch = (fs: number) => 16 * Math.min(fs, 1.8);
const wideMatch = (word: string, fs: number) => [...word].length * 0.55 * naturalMatch(fs);
const tokenWidth = (label: string, fs: number) => Math.max(0, ...textFit().wordsOf(label).map((x: string) => wideMatch(x, fs)));

test('F1: one scale for the whole board — moving the long word to the other column changes nothing', () => {
  const F = textFit();
  const left = ['xenophobia', 'disembark', 'go', 'cat'];
  const right = ['Fremdenfeindlichkeit', 'von Bord gehen', 'gehen', 'Katze'];
  const fs = 3.571; // AXXXL
  const a = F.matchBoardFit([...left, ...right].map(l => tokenWidth(l, fs)), BOARD_SE, fs);
  const b = F.matchBoardFit([...right, ...left].map(l => tokenWidth(l, fs)), BOARD_SE, fs);
  eq(a, b, 'same fit whichever column holds which label');
  ok(a.scale < 1, 'the long German word shrinks the board');
  const room = F.matchTileLayouts(BOARD_SE)[a.layout] * F.FIT_MARGIN;
  ok(tokenWidth('Fremdenfeindlichkeit', fs) * a.scale <= room + 1e-9, 'at the shared scale the widest word fits its tile');
});

test('F2: a phrase is measured by its longest word, so it wraps between words instead of shrinking to one line', () => {
  const F = textFit();
  const fs = 3.571;
  const phrase = F.matchBoardFit([tokenWidth('sich konzentrieren', fs)], BOARD_SE, fs);
  const word = F.matchBoardFit([tokenWidth('konzentrieren', fs)], BOARD_SE, fs);
  eq(phrase, word, '"sich konzentrieren" fits exactly like "konzentrieren"');
  eq(F.measureLines('sich konzentrieren'), 'sich\nkonzentrieren', 'measured one word per line');
});

test('F3: short boards keep the full size; the floor holds until no layout can keep it', () => {
  const F = textFit();
  const plain = F.matchBoardFit(['apple', 'elma', 'house', 'ev'].map(l => tokenWidth(l, 1)), BOARD_SE, 1);
  eq([plain.scale, plain.layout, plain.fits], [1, 0, true], 'short words at the default size');
  const layouts = F.matchTileLayouts(BOARD_SE);
  ok(layouts[1] > layouts[0], 'the compact tile layout (smaller padding and gap) has more room');
  // A word just too wide for the regular tile at 16 pt fits the compact one at 16 pt.
  const w = layouts[0] / F.FIT_MARGIN + 2;
  const c = F.matchBoardFit([w], BOARD_SE, 1);
  eq([c.layout, c.scale, c.fits], [1, 1, true], 'compact layout before any shrink');
  const huge = F.matchBoardFit([2000], BOARD_SE, 1);
  eq([huge.layout, 16 * huge.scale, huge.fits], [1, 12, false], 'an absurd custom word stops at the shared 12 pt minimum');
});

test('F4: My Words practice buttons share a row only when every measured label fits a third of it', () => {
  const F = textFit();
  // Measured Inter SemiBold 16 widths (theme-test computes them from the font).
  const kartlar = 52.9, quiz = 35.8, esles = 57.9;
  const chrome = F.MY_WORDS_BUTTON_CHROME;
  ok(!F.rowFits([kartlar, quiz, esles], BOARD_SE, 3, 8, chrome), 'iPhone SE at the default size: stacked (the row broke "Kartla/r")');
  ok(F.rowFits([kartlar, quiz, esles], 440 - 48, 3, 8, chrome), 'Pro Max at the default size: one row');
  // A 402 pt phone at xxLarge (fontScale 1.235): the old fontScale ≥ 1.35 rule kept the row and "Eşleştir" broke.
  ok(F.rowFits([kartlar, quiz, esles], 402 - 48, 3, 8, chrome), '402 pt phone at the default size: one row');
  ok(!F.rowFits([kartlar * 1.235, quiz * 1.235, esles * 1.235], 402 - 48, 3, 8, chrome), '402 pt phone at xxLarge: stacked, although fontScale is below the old 1.35 switch');
  ok(F.rowFits([], BOARD_SE, 3, 8, chrome), 'no label → nothing to break');
});

console.log(`\nWord Match: ${passed} passed, ${failed} failed`);
if (failures.length) {
  console.log('\nFailures:');
  for (const f of failures) console.log(`  ✗ ${f}`);
  process.exit(1);
}
