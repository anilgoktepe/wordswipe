/**
 * Word Hunt engine — pure tests (Global 3.0, Stage C).
 * Run: npm run test:wordhunt
 *
 * The engine (src/games/wordhunt/engine.ts) has no React Native imports, so
 * the real generator, selection, matching, Turkish casing and save parsing run
 * here as they run in the app.
 */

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
  try { return require('../src/games/wordhunt/engine'); }
  catch (e) { throw new Error(`src/games/wordhunt/engine loads: ${String(e).slice(0, 160)}`); }
}

const EN_POOL = ['apple', 'house', 'water', 'green', 'happy', 'river', 'music', 'bread', 'chair', 'light',
  'dog', 'cat', 'sun', 'book', 'tree', 'friend', 'school', 'window', 'garden', 'yellow'];
const TR_POOL = ['elma', 'ışık', 'istanbul', 'çiçek', 'göz', 'şehir', 'ağaç', 'kitap', 'deniz', 'güneş',
  'ekmek', 'su', 'okul', 'pencere', 'bahçe', 'iş', 'kapı', 'öğretmen', 'yıldız', 'müzik'];

const ALPHA = { en: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', tr: 'ABCÇDEFGĞHIİJKLMNOÖPRSŞTUÜVYZ' };

// ─── N: Turkish and English text handling ────────────────────────────────────

test('N1: Turkish uppercasing keeps dotted and dotless i apart', () => {
  const E = engine();
  eq(E.norm('istanbul', 'tr'), 'İSTANBUL', 'i → İ');
  eq(E.norm('ışık', 'tr'), 'IŞIK', 'ı → I');
  eq(E.norm('iş', 'en'), 'IŞ', 'English never gets the Turkish dotted İ');
  ok(E.norm('i', 'tr') !== E.norm('ı', 'tr'), 'İ and I stay different letters');
});

test('N2: NFD input normalises to the same letters as NFC', () => {
  const E = engine();
  eq(E.norm('şehir', 'tr'), E.norm('şehir', 'tr'), 'S + combining cedilla = Ş');
  eq(E.letters(E.norm('çağ', 'tr')).length, 3, 'three letters');
});

test('N3: pack words are checked against the game alphabet and length', () => {
  const E = engine();
  eq(E.packWord('ağaç', 'tr'), 'AĞAÇ', 'Turkish word kept');
  eq(E.packWord('ice cream', 'en'), null, 'space rejected');
  eq(E.packWord('x-ray', 'en'), null, 'hyphen rejected');
  eq(E.packWord('su', 'tr'), null, 'shorter than 3');
  eq(E.packWord('öğretmenler', 'tr'), null, 'longer than 8');
  eq(E.packWord('wifi', 'tr'), null, 'W is not in the Turkish alphabet');
  eq(E.packWord('çay', 'en'), null, 'Ç is not in the English alphabet');
});

// ─── G: generator ────────────────────────────────────────────────────────────

const lineOf = (cells: number[][]) => {
  if (cells.length < 2) return true;
  const dr = cells[1][0] - cells[0][0], dc = cells[1][1] - cells[0][1];
  return cells.every((c, i) => c[0] === cells[0][0] + dr * i && c[1] === cells[0][1] + dc * i);
};

test('G1: the same seed gives the same puzzle; another seed a different one', () => {
  const E = engine();
  const a = E.generate({ lang: 'en', level: 2, seed: 42, pool: EN_POOL });
  const b = E.generate({ lang: 'en', level: 2, seed: 42, pool: EN_POOL });
  const c = E.generate({ lang: 'en', level: 2, seed: 43, pool: EN_POOL });
  eq(a, b, 'deterministic');
  ok(JSON.stringify(a.grid) !== JSON.stringify(c.grid), 'seed changes the grid');
});

test('G2: every placed word spells itself on a straight line and is found exactly once', () => {
  const E = engine();
  for (const lang of ['en', 'tr'] as const) {
    for (const level of [1, 2, 3]) {
      for (let seed = 1; seed <= 30; seed++) {
        const p = E.generate({ lang, level, seed, pool: lang === 'en' ? EN_POOL : TR_POOL });
        ok(p.words.length >= 3, `${lang} L${level} s${seed}: at least 3 words (${p.words.length})`);
        const v = E.validate(p);
        ok(v.ok, `${lang} L${level} s${seed}: ${v.reason}`);
        for (const w of p.words) ok(lineOf(w.cells), `${w.word} on a straight line`);
      }
    }
  }
});

test('G3: level sets grid size, word count and directions', () => {
  const E = engine();
  for (let seed = 1; seed <= 20; seed++) {
    const l1 = E.generate({ lang: 'en', level: 1, seed, pool: EN_POOL });
    eq(l1.size, 6, 'level 1 is 6×6');
    ok(l1.words.length <= 5, 'level 1 has at most 5 words');
    for (const w of l1.words) {
      const [r0, c0] = w.cells[0], [r1, c1] = w.cells[1];
      ok((r1 - r0 === 0 && c1 - c0 === 1) || (r1 - r0 === 1 && c1 - c0 === 0), `L1 ${w.word} reads right or down`);
    }
    eq(E.generate({ lang: 'en', level: 3, seed, pool: EN_POOL }).size, 8, 'level 3 is 8×8');
  }
});

test('G4: filler letters come from the game alphabet only', () => {
  const E = engine();
  for (const lang of ['en', 'tr'] as const) {
    for (let seed = 1; seed <= 15; seed++) {
      const p = E.generate({ lang, level: 3, seed, pool: lang === 'en' ? EN_POOL : TR_POOL });
      for (const row of p.grid) for (const ch of row) ok(ALPHA[lang].includes(ch), `${lang}: ${ch} in alphabet`);
    }
  }
});

test('G5: tiny or impossible pools still end, with what fits', () => {
  const E = engine();
  const tiny = E.generate({ lang: 'en', level: 1, seed: 7, pool: ['cat', 'dog'] });
  ok(tiny.words.length <= 2, 'never more words than the pool has');
  ok(E.validate(tiny).ok, 'still valid');
  const huge = E.generate({ lang: 'en', level: 1, seed: 7, pool: ['elephant', 'question', 'mountain'] });
  ok(Array.isArray(huge.words), 'impossible pool terminates');
  const none = E.generate({ lang: 'en', level: 1, seed: 7, pool: [] });
  eq(none.words.length, 0, 'empty pool: an empty puzzle, no hang');
});

test('G6: a word inside another word is never chosen with it', () => {
  const E = engine();
  for (let seed = 1; seed <= 30; seed++) {
    const p = E.generate({ lang: 'en', level: 3, seed, pool: ['cat', 'catalog', 'dog', 'house', 'mouse', 'river', 'green', 'apple'] });
    const ws = p.words.map((w: any) => w.word);
    ok(!(ws.includes('CAT') && ws.includes('CATALOG')), 'CAT and CATALOG not together');
  }
});

test('G7: preferred words (the player\'s collection) are placed first when they fit', () => {
  const E = engine();
  for (let seed = 1; seed <= 20; seed++) {
    const p = E.generate({ lang: 'en', level: 2, seed, pool: EN_POOL, prefer: ['kettle', 'pillow'] });
    const ws = p.words.map((w: any) => w.word);
    ok(ws.includes('KETTLE') && ws.includes('PILLOW'), `seed ${seed}: both preferred words placed (${ws})`);
    ok(E.validate(p).ok, 'valid');
  }
  const big = E.generate({ lang: 'en', level: 1, seed: 3, pool: EN_POOL, prefer: ['elephant'] });
  ok(!big.words.some((w: any) => w.word === 'ELEPHANT'), 'a preferred word too long for the level is skipped');
});

// ─── S: selection ────────────────────────────────────────────────────────────

test('S1: a touch point maps to its cell; outside the grid is null', () => {
  const E = engine();
  eq(E.pointToCell(0, 0, 300, 6), [0, 0], 'top-left');
  eq(E.pointToCell(299, 299, 300, 6), [5, 5], 'bottom-right');
  eq(E.pointToCell(125, 60, 300, 6), [1, 2], 'row 1, col 2');
  eq(E.pointToCell(300, 10, 300, 6), null, 'right edge is out');
  eq(E.pointToCell(-1, 10, 300, 6), null, 'left of the grid');
});

test('S2: a drag snaps to one of 8 directions and stays inside the grid', () => {
  const E = engine();
  eq(E.lineCells([2, 2], [2, 5], 8), [[2, 2], [2, 3], [2, 4], [2, 5]], 'right');
  eq(E.lineCells([2, 2], [5, 5], 8), [[2, 2], [3, 3], [4, 4], [5, 5]], 'diagonal');
  eq(E.lineCells([2, 2], [5, 3], 8), [[2, 2], [3, 2], [4, 2], [5, 2]], 'mostly down snaps down');
  eq(E.lineCells([4, 4], [1, 1], 8), [[4, 4], [3, 3], [2, 2], [1, 1]], 'up-left');
  eq(E.lineCells([3, 3], [3, 3], 8), [[3, 3]], 'one cell');
  eq(E.lineCells([6, 6], [9, 9], 8), [[6, 6], [7, 7]], 'past the edge clamps to the last cell');
});

test('S3: a line matches a remaining word forward or backward', () => {
  const E = engine();
  const p = E.generate({ lang: 'en', level: 3, seed: 5, pool: EN_POOL });
  const w = p.words[0];
  const first = w.cells[0], last = w.cells[w.cells.length - 1];
  eq(E.matchLine(p, E.lineCells(first, last, p.size), []), w.word, 'forward');
  eq(E.matchLine(p, E.lineCells(last, first, p.size), []), w.word, 'backward');
  eq(E.matchLine(p, E.lineCells(first, last, p.size), [w.word]), null, 'already found: no match');
  eq(E.matchLine(p, [first], []), null, 'a single cell is never a word');
});

// ─── P: score and save ───────────────────────────────────────────────────────

test('P1: score is letters × 10 with a mild combo cap; not learning XP', () => {
  const E = engine();
  eq(E.wordPoints('HOUSE', 1), 50, 'no combo');
  eq(E.wordPoints('HOUSE', 2), 63, 'combo 2 → ×1.25, rounded');
  eq(E.wordPoints('HOUSE', 9), 88, 'capped at ×1.75');
});

test('P2: a saved game keeps its own puzzle and round-trips; anything broken starts fresh', () => {
  const E = engine();
  const puzzle = E.generate({ lang: 'tr', level: 2, seed: 12345, pool: TR_POOL });
  const good = { v: 1, puzzle, found: [puzzle.words[0].word], score: 40, startedAt: 1700000000000 };
  eq(E.parseSave(JSON.stringify(good)), good, 'valid save');
  eq(E.parseSave(JSON.stringify({ ...good, extra: 1 })), good, 'unknown fields dropped');
  eq(E.parseSave(JSON.stringify({ ...good, found: [puzzle.words[0].word, 'YOK', puzzle.words[0].word] })), good,
    'found words not in the puzzle, or repeated, are dropped');
  const bent = JSON.parse(JSON.stringify(puzzle));
  bent.words[0].cells[1] = [bent.words[0].cells[1][0] + 1, bent.words[0].cells[1][1] + 1];
  const foreign = JSON.parse(JSON.stringify(puzzle));
  foreign.grid[0][0] = 'W';
  const ragged = JSON.parse(JSON.stringify(puzzle));
  ragged.grid[1] = ragged.grid[1].slice(1);
  for (const [label, raw] of [
    ['null', null], ['empty', ''], ['broken JSON', '{'], ['array', '[]'],
    ['wrong version', JSON.stringify({ ...good, v: 2 })],
    ['unknown language', JSON.stringify({ ...good, puzzle: { ...puzzle, lang: 'de' } })],
    ['level 9', JSON.stringify({ ...good, puzzle: { ...puzzle, level: 9 } })],
    ['size does not match the level', JSON.stringify({ ...good, puzzle: { ...puzzle, size: 6 } })],
    ['ragged grid', JSON.stringify({ ...good, puzzle: ragged })],
    ['letter outside the alphabet', JSON.stringify({ ...good, puzzle: foreign })],
    ['word cells do not spell it', JSON.stringify({ ...good, puzzle: bent })],
    ['words not an array', JSON.stringify({ ...good, puzzle: { ...puzzle, words: {} } })],
    ['the same word twice', JSON.stringify({ ...good, puzzle: { ...puzzle, words: [...puzzle.words, puzzle.words[0]] } })],
    ['found not strings', JSON.stringify({ ...good, found: [1] })],
    ['negative score', JSON.stringify({ ...good, score: -1 })],
  ] as const) eq(E.parseSave(raw), null, label);
});

test('P3: resume keeps only words that are in the regenerated puzzle', () => {
  const E = engine();
  const p = E.generate({ lang: 'en', level: 2, seed: 99, pool: EN_POOL });
  eq(E.resumeFound(p, [p.words[0].word, 'NOTAWORD', p.words[0].word]), [p.words[0].word], 'unknown and duplicate dropped');
});

// ─── K: content packs from the app's own vocabulary ──────────────────────────

function pack(): any {
  try { return require('../src/games/wordhunt/pack'); }
  catch (e) { throw new Error(`src/games/wordhunt/pack loads: ${String(e).slice(0, 160)}`); }
}
function vocab(): any[] { return require('../src/data/vocabulary').vocabulary; }

const custom = (id: number, word: string, translation: string) =>
  ({ id, word, translation, example: '', level: 'medium', source: 'custom', addedAt: id });

test('K1: an English pack uses the English word, level 1 only easy words, all playable', () => {
  const E = engine(), K = pack();
  const v = vocab();
  const pk = K.buildPack('en', 1, v, []);
  ok(pk.pool.length >= 30, `enough words (${pk.pool.length})`);
  for (const w of pk.pool) {
    eq(E.packWord(w, 'en'), w, `${w} is a playable English word`);
    const e = pk.entries[w];
    ok(e && !e.custom, `${w} has a built-in entry`);
    const src = v.find((x: any) => x.id === e.vocabId);
    eq(src.level, 'easy', `${w} is an easy word`);
    eq(E.norm(K.firstSense(src.word), 'en'), w, `${w} comes from the English field`);
  }
});

test('K2: a Turkish pack uses the first Turkish sense, with its English word as meaning', () => {
  const E = engine(), K = pack();
  eq(K.firstSense('kalem, kurşun kalem'), 'kalem', 'comma');
  eq(K.firstSense(' ev; konut '), 'ev', 'semicolon and spaces');
  eq(K.firstSense('a/b'), 'a', 'slash');
  const pk = K.buildPack('tr', 3, vocab(), []);
  ok(pk.pool.length >= 30, `enough Turkish words (${pk.pool.length})`);
  // Core 3 (Phase 3B.2) changed s1 pencil to "kurşun kalem", a two-word meaning that
  // Word Hunt cannot place, so the single-word s2 book = kitap carries this check.
  const e = pk.entries[E.norm('kitap', 'tr')];
  ok(e, 'KİTAP is in the Turkish pack');
  eq(e.en, 'book', 'meaning is the English word');
  ok(!pk.entries[E.norm('kurşun kalem', 'tr')], 'a two-word meaning is not a Word Hunt entry');
  // Core 3 writes TDK circumflexes (dükkân, kâğıt, hükûmet, resmî).  The grid has no
  // Â/Î/Û, so Word Hunt ignores the circumflex, as Turkish word puzzles do; other
  // diacritics (ğ ş ç ü ö) stay letters of their own.
  eq(E.packWord('dükkân', 'tr'), 'DÜKKAN', 'circumflex â is played as A');
  eq(E.packWord('resmî', 'tr'), 'RESMİ', 'circumflex î is played as İ');
  eq(E.packWord('hükûmet', 'tr'), 'HÜKUMET', 'circumflex û is played as U');
  eq(E.norm('kâğıt', 'tr'), E.norm('kağıt', 'tr'), 'a typed word without the circumflex matches');
  ok(pk.entries[E.norm('kağıt', 'tr')]?.en === 'paper', 'kâğıt (paper) is in the Turkish pack');
  for (const w of pk.pool) eq(E.packWord(w, 'tr'), w, `${w} is a playable Turkish word`);
});

test('K3: collection words are preferred at any level and their entry wins', () => {
  const E = engine(), K = pack();
  const mine = [custom(9000000000001, 'pencil', 'kalemim'), custom(9000000000002, 'kettle', 'çaydanlık')];
  const en = K.buildPack('en', 1, vocab(), mine);
  eq(en.prefer, ['PENCIL', 'KETTLE'], 'both English collection words preferred, in order');
  eq(en.entries.PENCIL.custom, true, 'the collection entry wins over the built-in one');
  eq(en.entries.PENCIL.tr, 'kalemim', 'with the player\'s own meaning');
  const tr = K.buildPack('tr', 1, vocab(), mine);
  eq(tr.prefer, [E.norm('kalemim', 'tr')], 'ÇAYDANLIK (9 letters) is not playable; KALEMİM is');
});

test('K4: real vocabulary makes valid, full-enough puzzles in both languages at every level', () => {
  const E = engine(), K = pack();
  const v = vocab();
  for (const lang of ['en', 'tr'] as const) for (const level of [1, 2, 3]) {
    const pk = K.buildPack(lang, level, v, []);
    for (let seed = 1; seed <= 25; seed++) {
      const p = E.generate({ lang, level, seed, pool: pk.pool, prefer: pk.prefer });
      const want = E.LEVELS[level].words;
      ok(p.words.length >= want - 1, `${lang} L${level} s${seed}: ${p.words.length}/${want} words`);
      const r = E.validate(p);
      ok(r.ok, `${lang} L${level} s${seed}: ${r.reason}`);
      for (const w of p.words) ok(pk.entries[w.word], `${w.word} has a meaning entry`);
    }
  }
});

test('K5: "in my collection" matches the English word the way Add Word does', () => {
  const K = pack();
  const mine = [custom(9000000000003, 'Pencil ', 'kalem')];
  eq(K.inCollection('pencil', mine), true, 'trim + lower case');
  eq(K.inCollection('pen', mine), false, 'different word');
});

test('K6: Add is offered only for words that are not yet in the collection or in study', () => {
  const K = pack();
  const pk = K.buildPack('en', 1, vocab(), [custom(9000000000004, 'kettle', 'çaydanlık')]);
  const builtin = Object.values(pk.entries).find((e: any) => !e.custom) as any;
  const mine = pk.entries.KETTLE;
  const customs = [custom(9000000000004, 'kettle', 'çaydanlık')];
  eq(K.collectionStatus(mine, customs, {}), 'mine', 'a collection word is already mine');
  eq(K.collectionStatus(builtin, customs, {}), 'add', 'an unseen built-in word can be added');
  eq(K.collectionStatus(builtin, customs, { [builtin.vocabId]: { correctCount: 0, wrongCount: 0 } }), 'studying',
    'a built-in word with any progress record (seeded, met, learned) is never copied: the copy would hide its progress');
  eq(K.collectionStatus(builtin, [custom(9000000000005, builtin.en.toUpperCase() + ' ', 'x')], {}), 'mine',
    'a built-in word already added by hand counts as mine');
});

test('L1: the UI language follows the first preferred device language, not the app locale', () => {
  let S: any;
  try { S = require('../src/games/wordhunt/strings'); }
  catch (e) { throw new Error(`src/games/wordhunt/strings loads: ${String(e).slice(0, 160)}`); }
  ok(typeof S.pickUiLang === 'function', 'strings exports pickUiLang');
  eq(S.pickUiLang(['tr-TR', 'en-US']), 'tr', 'Turkish device');
  eq(S.pickUiLang(['tr']), 'tr', 'bare tr');
  eq(S.pickUiLang(['TR-tr']), 'tr', 'any casing');
  eq(S.pickUiLang(['en-TR']), 'en', 'English speaker in Turkey (what Intl reports on a Turkish phone too, so it cannot be the source)');
  eq(S.pickUiLang(['de-DE', 'tr-TR']), 'en', 'only the first choice counts');
  eq(S.pickUiLang([]), 'tr', 'unknown → Turkish, like the rest of the app');
  eq(S.pickUiLang(undefined), 'tr', 'unreadable → Turkish');
});

// ─── Summary ─────────────────────────────────────────────────────────────────

console.log('\nWordSwipe — Word Hunt engine + packs (production code)\n');
for (const f of failures) console.log(`  ✗ ${f}`);
console.log(`\nTotal: ${passed + failed}  |  Pass: ${passed}  |  Fail: ${failed}`);
process.exit(failed === 0 ? 0 : 1);
