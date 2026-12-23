/**
 * quiz-test.ts
 *
 * Regression tests for quiz question generation and answer scoring.
 * Runner: tsx scripts/quiz-test.ts
 *
 * Imports the real generateQuiz from src/utils/quizGenerator.ts — no copy of
 * the algorithm lives here. That module is deliberately free of react-native
 * imports so it loads under plain Node.
 */

import {
  generateQuiz, chooseDirection, isPlayableQuestion, scheduleReask, mulberry32,
  type QuizQuestion, type QuizDirection,
} from '../src/utils/quizGenerator';
import { computeAnswerXp, wrongAnswerStreak, BASE_QUIZ_XP, tallyAnswer, EMPTY_TALLY } from '../src/utils/quizScoring';
import { vocabulary, getWordsByLevel, type Word } from '../src/data/vocabulary';
import { emptyProgress, type WordProgress } from '../src/utils/srs';
import { highlightTarget, type HighlightSegment } from '../src/utils/exampleHighlight';
import { createCrossingTracker, createDecisionLatch } from '../src/utils/flashcardGesture';

// ─── Test runner ──────────────────────────────────────────────────────────────

let passed = 0;
let failed = 0;

function expect(label: string, actual: unknown, expected: unknown) {
  const ok = actual === expected;
  if (ok) {
    console.log(`  \x1b[32m✓\x1b[0m \x1b[2m${label}\x1b[0m`);
    passed++;
  } else {
    console.log(`  \x1b[31m✗ ${label}\x1b[0m`);
    console.log(`      expected: ${JSON.stringify(expected)}`);
    console.log(`      received: ${JSON.stringify(actual)}`);
    failed++;
  }
}

// ─── Fixtures ─────────────────────────────────────────────────────────────────
//
// Minimal Word objects — generateQuiz only reads id and translation.

function w(id: number, word: string, translation: string): Word {
  return { id, word, translation, example: '', level: 'easy' } as Word;
}

const POOL_NORMAL: Word[] = [
  w(1, 'run',   'koşmak'),
  w(2, 'eat',   'yemek'),
  w(3, 'sleep', 'uyumak'),
  w(4, 'read',  'okumak'),
  w(5, 'write', 'yazmak'),
  w(6, 'jump',  'atlamak'),
];

// Mirrors the real dataset: 83 Turkish translations are shared by >1 word.
const POOL_WITH_DUPES: Word[] = [
  w(1,  'start',    'başlamak'),
  w(2,  'begin',    'başlamak'),   // duplicate
  w(3,  'commence', 'başlamak'),   // duplicate
  w(4,  'finish',   'bitirmek'),
  w(5,  'end',      'Bitirmek'),   // duplicate, case differs
  w(6,  'run',      'koşmak'),
  w(7,  'eat',      'yemek'),
  w(8,  'sleep',    ' uyumak '),   // duplicate, padded
  w(9,  'rest',     'uyumak'),
  w(10, 'write',    'yazmak'),
];

const POOL_TINY: Word[] = [
  w(1, 'run', 'koşmak'),
  w(2, 'eat', 'yemek'),
];

const norm = (s: string) => s.trim().toLowerCase();

// ─── Suite ────────────────────────────────────────────────────────────────────

console.log('\n\x1b[1m\x1b[36m══════════════════════════════════════════\x1b[0m');
console.log('\x1b[1mQuiz generation regression tests\x1b[0m');
console.log('\x1b[1m\x1b[36m══════════════════════════════════════════\x1b[0m\n');

// ── Q1: normal pool, no duplicate options ─────────────────────────────────────
{
  console.log('\x1b[1mQ1: Normal pool — options always unique\x1b[0m');
  let violations = 0;
  for (let i = 0; i < 200; i++) {
    const [q] = generateQuiz([POOL_NORMAL[0]], 'easy', POOL_NORMAL);
    if (new Set(q.options.map(norm)).size !== q.options.length) violations++;
  }
  expect('0 duplicate-option violations in 200 runs', violations, 0);
}

// ── Q2: pool containing duplicate translations ────────────────────────────────
{
  console.log('\n\x1b[1mQ2: Pool with duplicate translations — options still unique\x1b[0m');
  let violations = 0;
  for (const target of POOL_WITH_DUPES) {
    for (let i = 0; i < 50; i++) {
      const [q] = generateQuiz([target], 'easy', POOL_WITH_DUPES);
      if (new Set(q.options.map(norm)).size !== q.options.length) violations++;
    }
  }
  expect('0 violations across every word × 50 runs', violations, 0);
}

// ── Q3: correct answer appears exactly once ───────────────────────────────────
{
  console.log('\n\x1b[1mQ3: Correct answer appears exactly once\x1b[0m');
  let violations = 0;
  for (const target of POOL_WITH_DUPES) {
    for (let i = 0; i < 50; i++) {
      const [q] = generateQuiz([target], 'easy', POOL_WITH_DUPES);
      if (q.options.filter(o => norm(o) === norm(target.translation)).length !== 1) violations++;
    }
  }
  expect('0 violations across every word × 50 runs', violations, 0);
}

// ── Q4: correctIndex points at the correct translation ────────────────────────
{
  console.log('\n\x1b[1mQ4: correctIndex always points to the correct translation\x1b[0m');
  let violations = 0;
  for (const target of POOL_NORMAL) {
    for (let i = 0; i < 50; i++) {
      const [q] = generateQuiz([target], 'easy', POOL_NORMAL);
      if (q.options[q.correctIndex] !== target.translation) violations++;
    }
  }
  expect('0 violations across every word × 50 runs', violations, 0);
}

// ── Q5: correct translation never used as a distractor ────────────────────────
{
  console.log('\n\x1b[1mQ5: Correct translation never appears as a distractor\x1b[0m');
  let violations = 0;
  for (const target of POOL_WITH_DUPES) {
    for (let i = 0; i < 50; i++) {
      const [q] = generateQuiz([target], 'easy', POOL_WITH_DUPES);
      const distractors = q.options.filter((_, idx) => idx !== q.correctIndex);
      if (distractors.some(o => norm(o) === norm(target.translation))) violations++;
    }
  }
  expect('0 violations across every word × 50 runs', violations, 0);
}

// ── Q6: tiny pool degrades gracefully ─────────────────────────────────────────
{
  console.log('\n\x1b[1mQ6: Tiny pool — graceful with fewer than 4 options\x1b[0m');
  const [q] = generateQuiz([POOL_TINY[0]], 'easy', POOL_TINY);
  expect('at least 1 option', q.options.length >= 1, true);
  expect('at most 4 options', q.options.length <= 4, true);
  expect('no invented duplicates', new Set(q.options.map(norm)).size, q.options.length);
  expect('correctIndex within bounds', q.correctIndex < q.options.length, true);
  expect('correctIndex resolves correctly', q.options[q.correctIndex], POOL_TINY[0].translation);
}

// ── Q7: single-word pool — no distractors available ───────────────────────────
{
  console.log('\n\x1b[1mQ7: Single-word pool — correct answer only, no fabrication\x1b[0m');
  const solo = [w(1, 'run', 'koşmak')];
  const [q] = generateQuiz([solo[0]], 'easy', solo);
  expect('exactly 1 option', q.options.length, 1);
  expect('that option is the correct answer', q.options[0], 'koşmak');
  expect('correctIndex is 0', q.correctIndex, 0);
}

// ── Q8: multi-word quiz keeps every invariant ─────────────────────────────────
{
  console.log('\n\x1b[1mQ8: Multi-word quiz — all invariants hold per question\x1b[0m');
  let violations = 0;
  for (let i = 0; i < 100; i++) {
    const questions = generateQuiz(POOL_WITH_DUPES.slice(0, 5), 'easy', POOL_WITH_DUPES);
    if (questions.length !== 5) { violations++; continue; }
    for (const q of questions) {
      if (new Set(q.options.map(norm)).size !== q.options.length) violations++;
      if (q.options[q.correctIndex] !== q.word.translation) violations++;
    }
  }
  expect('0 violations across 100 × 5-word quizzes', violations, 0);
}

// ── Q9: a pool with enough unique translations always yields 4 options ────────
{
  console.log('\n\x1b[1mQ9: Enough unique translations — always exactly 4 options\x1b[0m');
  // POOL_WITH_DUPES has 10 words but only 6 unique translations, so every
  // target still leaves >= 3 distinct distractors available.
  let wrongCount = 0;
  for (const target of POOL_WITH_DUPES) {
    for (let i = 0; i < 50; i++) {
      const [q] = generateQuiz([target], 'easy', POOL_WITH_DUPES);
      if (q.options.length !== 4) wrongCount++;
    }
  }
  expect('every question had 4 options', wrongCount, 0);
}

// ── Q10: distractors vary between runs (shuffle actually applied) ─────────────
{
  console.log('\n\x1b[1mQ10: Distractor set varies across runs\x1b[0m');
  const target = POOL_NORMAL[0];
  const distinctSets = new Set<string>();
  for (let i = 0; i < 100; i++) {
    const [q] = generateQuiz([target], 'easy', POOL_NORMAL);
    const distractors = q.options.filter((_, idx) => idx !== q.correctIndex);
    distinctSets.add([...distractors].map(norm).sort().join('|'));
  }
  // 5 candidate distractors choose 3 => 10 possible sets; a working shuffle
  // should surface several of them over 100 runs.
  expect('more than one distinct distractor set observed', distinctSets.size > 1, true);
}

// ─── G: option quality (Sprint 7) ─────────────────────────────────────────────
//
// The oracle below is a definition, not a copy of the generator: an option is
// "also correct" when some word in the pool really pairs it with the prompt.

const trNorm = (s: string) => s.replace(/I/g, 'ı').replace(/İ/g, 'i').toLowerCase().replace(/\s+/g, ' ').trim();
const enNorm = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim();
const answerOf = (q: QuizQuestion) => (q.direction === 'meaning-term' ? q.word.word : q.word.translation);
const optNorm = (q: QuizQuestion) => (q.direction === 'meaning-term' ? enNorm : trNorm);
const seeded = (seed: number) => ({ rng: mulberry32(seed) });
const both = (dir: QuizDirection) => ({ directionFor: () => dir });

function pw(id: number, word: string, translation: string, partOfSpeech: Word['partOfSpeech'], level: Word['level'] = 'easy'): Word {
  return { id, word, translation, example: '', level, partOfSpeech } as Word;
}

// ── G1: Turkish casing — İ/I never yield two "different" options ──────────────
{
  console.log('\n\x1b[1mG1: Turkish dotted/dotless I — no normalisation duplicates (criterion 9)\x1b[0m');
  const pool = [
    w(1, 'light', 'ışık'), w(2, 'beam', 'IŞIK'),
    w(3, 'good', 'iyi'),   w(4, 'fine', 'İyi'),
    w(5, 'run', 'koşmak'), w(6, 'eat', 'yemek'), w(7, 'sleep', 'uyumak'),
  ];
  let dupes = 0, twoCorrect = 0;
  for (const target of pool) {
    for (let i = 0; i < 40; i++) {
      const [q] = generateQuiz([target], 'easy', pool);
      if (new Set(q.options.map(trNorm)).size !== q.options.length) dupes++;
      if (q.options.filter(o => trNorm(o) === trNorm(target.translation)).length !== 1) twoCorrect++;
    }
  }
  expect('G1 0 options equal under Turkish casing', dupes, 0);
  expect('G1 the correct meaning appears exactly once', twoCorrect, 0);
}

// ── G2: several meanings — no second correct option (criterion 8) ─────────────
{
  console.log('\n\x1b[1mG2: Multi-meaning and shared-English words — exactly one correct option (criterion 8)\x1b[0m');
  const pool = [
    w(1, 'run', 'koşmak, kaçmak'),       // custom word with two meanings
    w(2, 'flee', 'kaçmak'),
    w(3, 'jog', 'koşmak'),
    w(4, 'face', 'yüz (surat)'),
    w(5, 'hundred', 'yüz'),
    w(6, 'manage', 'yönetmek; idare etmek'),
    w(7, 'administer', 'idare etmek'),
    w(8, 'eat', 'yemek'), w(9, 'write', 'yazmak'), w(10, 'read', 'okumak'), w(11, 'sing', 'şarkı söylemek'),
  ];
  const conflicts: Record<number, number[]> = { 1: [2, 3], 2: [1], 3: [1], 4: [5], 5: [4], 6: [7], 7: [6] };
  let bad = 0;
  for (const dir of ['term-meaning', 'meaning-term'] as const) {
    for (const target of pool) {
      for (let i = 0; i < 30; i++) {
        const [q] = generateQuiz([target], 'easy', pool, both(dir));
        const shown = new Set(q.options.map(optNorm(q)));
        for (const other of conflicts[target.id] ?? []) {
          const o = pool.find(p => p.id === other)!;
          if (shown.has(optNorm(q)(dir === 'meaning-term' ? o.word : o.translation))) bad++;
        }
      }
    }
  }
  expect('G2 a word sharing a meaning with the target is never an option (both directions)', bad, 0);

  // Same English word, different meaning (a custom word next to a built-in).
  const twin = [w(1, 'run', 'işletmek'), w(2, 'run', 'koşmak'), w(3, 'eat', 'yemek'), w(4, 'read', 'okumak'), w(5, 'write', 'yazmak')];
  let twinBad = 0;
  for (const dir of ['term-meaning', 'meaning-term'] as const) {
    for (let i = 0; i < 30; i++) {
      const [q] = generateQuiz([twin[0]], 'easy', twin, both(dir));
      if (dir === 'term-meaning' && q.options.some(o => trNorm(o) === 'koşmak')) twinBad++;
      if (dir === 'meaning-term' && q.options.filter(o => enNorm(o) === 'run').length !== 1) twinBad++;
    }
  }
  expect('G2 a second word spelled the same is never an option', twinBad, 0);
}

// ── G3: invalid candidates are never offered ─────────────────────────────────
{
  console.log('\n\x1b[1mG3: Blank words/translations are never options\x1b[0m');
  const pool = [w(1, 'run', 'koşmak'), w(2, 'blank', ''), w(3, '  ', 'boşluk'), w(4, 'pad', '   '),
    w(5, 'eat', 'yemek'), w(6, 'read', 'okumak'), w(7, 'write', 'yazmak')];
  let bad = 0;
  for (const dir of ['term-meaning', 'meaning-term'] as const) {
    for (let i = 0; i < 50; i++) {
      const [q] = generateQuiz([pool[0]], 'easy', pool, both(dir));
      if (q.options.some(o => o.trim() === '')) bad++;
    }
  }
  expect('G3 0 blank options', bad, 0);
}

// ── G4: TR→EN — prompt is the meaning, options are English words ──────────────
{
  console.log('\n\x1b[1mG4: TR→EN direction\x1b[0m');
  const [q] = generateQuiz([POOL_WITH_DUPES[0]], 'easy', POOL_WITH_DUPES, { ...both('meaning-term'), ...seeded(7) });
  expect('G4 direction is tr-en', q.direction, 'meaning-term');
  expect('G4 prompt is the Turkish meaning', q.prompt, 'başlamak');
  expect('G4 correct option is the English word', q.options[q.correctIndex], 'start');
  expect('G4 begin/commence (also "başlamak") are not options',
    q.options.some(o => o === 'begin' || o === 'commence'), false);
  expect('G4 every option is an English word from the pool',
    q.options.every(o => POOL_WITH_DUPES.some(p => p.word === o)), true);
  const [e] = generateQuiz([POOL_WITH_DUPES[0]], 'easy', POOL_WITH_DUPES, seeded(7));
  expect('G4 default direction stays en-tr', e.direction, 'term-meaning');
  expect('G4 en-tr prompt is the English word', e.prompt, 'start');
}

// ── G5: part of speech — distractors match the target when possible ──────────
{
  console.log('\n\x1b[1mG5: Distractors share the target part of speech\x1b[0m');
  const pool = [
    pw(1, 'run', 'koşmak', 'verb'), pw(2, 'eat', 'yemek', 'verb'), pw(3, 'read', 'okumak', 'verb'), pw(4, 'write', 'yazmak', 'verb'),
    pw(5, 'table', 'masa', 'noun'), pw(6, 'happy', 'mutlu', 'adjective'), pw(7, 'quickly', 'hızlıca', 'adverb'),
    pw(8, 'door', 'kapı', 'noun'), pw(9, 'red', 'kırmızı', 'adjective'),
  ];
  let mismatched = 0;
  for (let i = 0; i < 100; i++) {
    const [q] = generateQuiz([pool[0]], 'easy', pool);
    mismatched += q.options.filter(o => pool.find(p => p.translation === o)!.partOfSpeech !== 'verb').length;
  }
  expect('G5 3 same-POS candidates exist → 0 off-POS distractors', mismatched, 0);

  // Too few same-POS words at the level: the fallback pool's same-POS words
  // come before any off-POS word, and nothing is fabricated.
  const level = [pw(1, 'slowly', 'yavaşça', 'adverb', 'hard'), pw(2, 'loud', 'gürültülü', 'adjective', 'hard'),
    pw(3, 'river', 'nehir', 'noun', 'hard'), pw(4, 'think', 'düşünmek', 'verb', 'hard')];
  const fallback = [pw(10, 'quickly', 'hızlıca', 'adverb'), pw(11, 'often', 'sık sık', 'adverb'), pw(12, 'blue', 'mavi', 'adjective')];
  let tierBad = 0;
  for (let i = 0; i < 60; i++) {
    const [q] = generateQuiz([level[0]], 'hard', level, { fallbackPool: fallback });
    const ds = q.options.filter((_, k) => k !== q.correctIndex);
    if (!ds.includes('hızlıca') || !ds.includes('sık sık')) tierBad++;
    if (q.options.length !== 4) tierBad++;
    if (ds.includes('mavi')) tierBad++;   // a level word must fill the last slot first
  }
  expect('G5 same-POS fallback before off-POS level words; level before off-POS fallback', tierBad, 0);
}

// ── G5b: a part of speech with too few words — same-POS first, then still playable ──
{
  console.log('\n\x1b[1mG5b: Lone / scarce part of speech falls back to other POS, same POS first\x1b[0m');
  const others = [
    pw(2, 'table', 'masa', 'noun', 'hard'), pw(3, 'river', 'nehir', 'noun', 'hard'), pw(4, 'garden', 'bahçe', 'noun', 'hard'),
    pw(5, 'think', 'düşünmek', 'verb', 'hard'), pw(6, 'loud', 'gürültülü', 'adjective', 'hard'), pw(7, 'slowly', 'yavaşça', 'adverb', 'hard'),
  ];
  const sameOf = (q: QuizQuestion, pool: Word[]) =>
    q.options.filter((_, k) => k !== q.correctIndex).filter(o => pool.find(p => (q.direction === 'meaning-term' ? p.word : p.translation) === o)?.partOfSpeech === 'preposition').length;
  for (const dir of ['term-meaning', 'meaning-term'] as const) {
    for (const lonely of [0, 1, 2]) {
      const mates = [pw(8, 'during', 'boyunca', 'preposition', 'hard'), pw(9, 'beneath', 'altında', 'preposition', 'hard')].slice(0, lonely);
      const target = pw(1, 'throughout', 'her yerinde', 'preposition', 'hard');
      const level = [target, ...others, ...mates];
      let notPlayable = 0, samePosShort = 0, multi = 0;
      for (let i = 0; i < 150; i++) {
        const [q] = generateQuiz([target], 'hard', level, { rng: mulberry32(i), fallbackPool: level, ...both(dir) });
        if (!isPlayableQuestion(q) || q.options.length !== 4) notPlayable++;
        if (new Set(q.options.map(optNorm(q))).size !== 4) notPlayable++;
        if (q.options.filter(o => optNorm(q)(o) === optNorm(q)(answerOf(q))).length !== 1) multi++;
        if (sameOf(q, level) !== mates.length) samePosShort++;   // every same-POS word that exists is used, before any off-POS word
      }
      expect(`G5b ${dir}, ${lonely} same-POS mate(s): 4 distinct options, playable`, notPlayable, 0);
      expect(`G5b ${dir}, ${lonely} same-POS mate(s): exactly one correct option`, multi, 0);
      expect(`G5b ${dir}, ${lonely} same-POS mate(s): all of them are used first`, samePosShort, 0);
    }
  }
}

// ── G6: the real vocabulary, both directions ──────────────────────────────────
{
  console.log('\n\x1b[1mG6: Real vocabulary sweep — every word, both directions\x1b[0m');
  const enToTr = new Map<string, Set<string>>();
  const trToEn = new Map<string, Set<string>>();
  for (const v of vocabulary) {
    (enToTr.get(enNorm(v.word)) ?? enToTr.set(enNorm(v.word), new Set()).get(enNorm(v.word))!).add(trNorm(v.translation));
    (trToEn.get(trNorm(v.translation)) ?? trToEn.set(trNorm(v.translation), new Set()).get(trNorm(v.translation))!).add(enNorm(v.word));
  }
  let questions = 0, multiCorrect = 0, dupes = 0, notFour = 0, wrongIndex = 0, offPos = 0, distractors = 0, scarce = 0;
  const scarceLemmas = new Set<string>();
  const rng = mulberry32(2026);
  for (const dir of ['term-meaning', 'meaning-term'] as const) {
    for (const lvl of ['easy', 'medium', 'hard'] as const) {
      const lvlPool = getWordsByLevel(lvl);
      for (const target of lvlPool) {
        const [q] = generateQuiz([target], lvl, lvlPool, { ...both(dir), rng, fallbackPool: vocabulary });
        questions++;
        const n = optNorm(q);
        const valid = dir === 'term-meaning' ? enToTr.get(enNorm(target.word))! : trToEn.get(trNorm(target.translation))!;
        if (q.options.filter(o => valid.has(n(o))).length !== 1) multiCorrect++;
        if (new Set(q.options.map(n)).size !== q.options.length) dupes++;
        if (q.options.length !== 4) notFour++;
        if (q.options[q.correctIndex] !== answerOf(q)) wrongIndex++;
        const pos = target.partOfSpeech;
        const candidates = new Set([...lvlPool, ...vocabulary].filter(v => v.id !== target.id && v.partOfSpeech === pos).map(v => v.id));
        const strict = pos !== undefined && candidates.size >= 3;   // a scarce POS may fall back to others (G5b)
        if (!strict) { scarce++; scarceLemmas.add(target.word); }
        for (const [k, o] of q.options.entries()) {
          if (k === q.correctIndex) continue;
          distractors++;
          const samePos = vocabulary.some(v =>
            (dir === 'term-meaning' ? v.translation : v.word) === o && v.partOfSpeech === target.partOfSpeech);
          if (strict && !samePos) offPos++;
        }
      }
    }
  }
  console.log(`      ${questions} questions, ${distractors} distractors, ${offPos} off-POS, ${scarce} with a scarce part of speech`);
  // The exemption is not open-ended: only these targets may use off-POS distractors.
  // A data change that leaves another POS with < 3 candidates must update this list on purpose.
  expect('G6 only the known scarce-POS targets are exempt (core 3: throughout, preposition)', [...scarceLemmas].sort().join(','), 'throughout');
  expect('G6 exactly one correct option in every question', multiCorrect, 0);
  expect('G6 0 normalisation duplicates', dupes, 0);
  expect('G6 every question has 4 options', notFour, 0);
  expect('G6 correctIndex always points at the answer', wrongIndex, 0);
  expect('G6 0 off-POS distractors for every target whose POS has ≥ 3 same-POS candidates', offPos, 0);
}

// ── G7: seeded RNG — deterministic in tests, varied in production ─────────────
{
  console.log('\n\x1b[1mG7: Seeded RNG\x1b[0m');
  const pool = getWordsByLevel('medium');
  const run = (seed: number) => JSON.stringify(generateQuiz(pool.slice(0, 10), 'medium', pool, seeded(seed)));
  expect('G7 same seed → identical quiz', run(42) === run(42), true);
  expect('G7 different seed → different quiz', run(42) === run(43), false);

  // Correct position is uniform over 4 slots (no anti-repeat: forbidding a
  // repeat position would make the answer guessable from the previous one).
  const counts = [0, 0, 0, 0];
  const rng = mulberry32(99);
  for (let i = 0; i < 8000; i++) counts[generateQuiz([pool[i % pool.length]], 'medium', pool, { rng })[0].correctIndex]++;
  console.log(`      correctIndex counts: ${counts.join(' / ')}`);
  expect('G7 every slot within ±10% of 2000', counts.every(c => c >= 1800 && c <= 2200), true);
}

// ── G8: question direction by learning stage ──────────────────────────────────
{
  console.log('\n\x1b[1mG8: chooseDirection — recognition first, then active recall\x1b[0m');
  const p = (over: Partial<WordProgress>): WordProgress => ({ ...emptyProgress(), ...over });
  expect('G8 never answered → en-tr', chooseDirection(undefined), 'term-meaning');
  expect('G8 seen, never correct → en-tr', chooseDirection(p({ seenCount: 1, wrongCount: 1 })), 'term-meaning');
  expect('G8 one EN→TR success → tr-en next', chooseDirection(p({ correctCount: 1 })), 'meaning-term');
  expect('G8 balanced → en-tr', chooseDirection(p({ correctCount: 2, recallCorrect: 1 })), 'term-meaning');
  expect('G8 recall lagging → tr-en', chooseDirection(p({ correctCount: 3, recallCorrect: 1 })), 'meaning-term');
  expect('G8 difficult → en-tr (recognition scaffold)', chooseDirection(p({ correctCount: 1, isDifficult: true })), 'term-meaning');
}

// ── G9: in-session re-ask of a missed word ────────────────────────────────────
{
  console.log('\n\x1b[1mG9: scheduleReask — spaced, once per word, never back to back\x1b[0m');
  const qs = generateQuiz(POOL_NORMAL, 'easy', POOL_NORMAL, seeded(1));   // 6 questions
  const fresh = (k: number) => generateQuiz([qs[k].word], 'easy', POOL_NORMAL, seeded(5))[0];
  const a = scheduleReask(qs, 0, fresh(0));
  expect('G9 inserted after two other questions', a.length === 7 && a[3].word.id === qs[0].word.id, true);
  expect('G9 inserted copy is marked reask', a[3].reask, true);
  expect('G9 original order otherwise kept', a.filter(q => !q.reask).map(q => q.word.id).join(), qs.map(q => q.word.id).join());
  expect('G9 at most once per word', scheduleReask(a, 3, fresh(0)).length, 7);
  const b = scheduleReask(qs, 4, fresh(4));
  expect('G9 one question left → goes to the end (one in between)', b.length === 7 && b[6].word.id === qs[4].word.id, true);
  expect('G9 last question → no re-ask (it would be back to back)', scheduleReask(qs, 5, fresh(5)).length, 6);
  expect('G9 keeps the direction it was missed in',
    scheduleReask(qs, 0, { ...fresh(0), direction: 'meaning-term' })[3].direction, 'meaning-term');
}

// ── P: answer scoring — Policy A (CLAUDE.md, decided 2026-11-28) ─────────────
//
// First-attempt correct earns XP and streak; first-attempt wrong resets the
// streak (QuizScreen does that on the wrong tap); a retry-correct earns
// neither XP nor streak.
{
  console.log('\n\x1b[1mP: Answer scoring — Policy A\x1b[0m');
  const lesson = (isFirstAttempt: boolean, streak: number) =>
    computeAnswerXp({ isFirstAttempt, streak, streakBonusEnabled: true });

  const first = lesson(true, 0);
  expect('P1 first-attempt correct → +5 base XP', first.baseXp, BASE_QUIZ_XP);
  expect('P1 BASE_QUIZ_XP is 5 (approved economy)', BASE_QUIZ_XP, 5);
  expect('P1 first-attempt correct → streak 0 → 1', first.newStreak, 1);

  const retry = lesson(false, 0);
  expect('P2 retry-correct → 0 base XP', retry.baseXp, 0);
  expect('P2 retry-correct → 0 bonus XP', retry.bonusXp, 0);
  expect('P2 retry-correct does not write the streak (null = leave it)', retry.newStreak, null);
  expect('P2 retry with a live streak still earns nothing', lesson(false, 2).baseXp + lesson(false, 2).bonusXp, 0);

  expect('P3 third first-attempt correct in a row → +3 bonus', lesson(true, 2).bonusXp, 3);
  expect('P3 no bonus on the second', lesson(true, 1).bonusXp, 0);
  expect('P3 ninth in a row is still the small bonus (+3)', lesson(true, 8).bonusXp, 3);
  expect('P3 from 10 on, every third → +5 bonus', lesson(true, 11).bonusXp, 5);
  expect('P3 bonus disabled outside lessons', computeAnswerXp({ isFirstAttempt: true, streak: 2, streakBonusEnabled: false }).bonusXp, 0);

  // The leak documented in § 7d Pilot 2: wrong → retry-correct → correct →
  // correct.  The retry used to lift the streak to 1, so the bonus landed one
  // question early.  Replays QuizScreen's sequence: wrong tap sets streak 0.
  let streak = 0, xp = 0;
  const answer = (isFirstAttempt: boolean) => {
    const s = lesson(isFirstAttempt, streak);
    if (s.newStreak !== null) streak = s.newStreak;
    xp += s.baseXp + s.bonusXp;
  };
  streak = 0;              // wrong tap
  answer(false);           // retry-correct
  answer(true);
  answer(true);
  expect('P4 wrong → retry → 2 correct: streak is 2, not 3', streak, 2);
  expect('P4 … earns exactly 2 × 5 XP, no early bonus', xp, 10);
  answer(true);
  expect('P4 the bonus arrives on the third first-attempt correct', xp, 10 + 5 + 3);

  // A wrong and a right tap inside one render share the handler's closure:
  // the wrong tap has already reset the streak, but the retry still sees the
  // old value.  Whatever that stale value is, a retry must not write it back.
  expect('P5 retry with a stale streak of 2 does not restore it', lesson(false, 2).newStreak, null);
  expect('P5 a re-ask (ungraded) does not write the streak either', lesson(false, 5).newStreak, null);

  // A6 (Sprint 8.5): a re-ask is practice.  Missing it earns nothing and must
  // not cost the streak either; a normal (graded) wrong answer still resets.
  expect('P6 a graded wrong tap resets the streak', wrongAnswerStreak({ graded: true }), 0);
  expect('P6 a wrong tap on a re-ask leaves the streak alone', wrongAnswerStreak({ graded: false }), null);
  // Replay: two first-attempt corrects, a missed re-ask, then a correct —
  // the third first-attempt correct in a row still earns the bonus.
  streak = 0; xp = 0;
  answer(true);
  answer(true);
  const afterReask = wrongAnswerStreak({ graded: false });
  if (afterReask !== null) streak = afterReask;
  answer(true);
  expect('P6 correct, correct, missed re-ask, correct → streak 3', streak, 3);
  expect('P6 … and the third earns the +3 bonus', xp, 5 + 5 + 5 + 3);

  // A1 (Sprint 8.5): the streak bonus belongs to new-word lessons.  A redo
  // session (Results "Tekrar Et" / "Yanlış Kelimeleri Tekrar Et") and a
  // Zorlandıklarım practice pay the plain +5 a word may still earn today.
  let Lesson: any = null;
  try { Lesson = require('../src/utils/activeLesson'); } catch {}
  const bonus = (kind: string | undefined) => (Lesson ? Lesson.lessonEarnsStreakBonus(kind) : 'module missing');
  expect('P7 free lesson earns the streak bonus', bonus('free-base'), true);
  expect('P7 free bonus lesson earns the streak bonus', bonus('free-bonus'), true);
  expect('P7 Premium lesson earns the streak bonus', bonus('premium'), true);
  expect('P7 redo session earns no streak bonus', bonus('redo'), false);
  expect('P7 Zorlandıklarım practice earns no streak bonus', bonus('practice'), false);
  expect('P7 no lesson kind → no streak bonus', bonus(undefined), false);

  // C4 (Sprint A): a wrong-words redo pays at most the plain first-answer XP
  // per word — never a streak bonus, nothing for a retry.  The reducer then
  // pays a word once per day (srs X8), so an already paid word gets 0.
  const redoBonus = Lesson ? Lesson.lessonEarnsStreakBonus('redo') : true;
  const redoPay = (streak: number) => {
    const s = computeAnswerXp({ isFirstAttempt: true, streak, streakBonusEnabled: redoBonus });
    return s.baseXp + s.bonusXp;
  };
  expect('P8 a redo answer never pays more than the plain first-answer XP',
    Math.max(...[0, 1, 2, 5, 8, 9, 11].map(redoPay)), BASE_QUIZ_XP);
  expect('P8 a redo retry pays nothing', computeAnswerXp({ isFirstAttempt: false, streak: 2, streakBonusEnabled: redoBonus }).baseXp, 0);
}

// ── T: session tally — what Results shows (Sprint 8) ──────────────────────────
//
// QuizScreen used to hand Results the counts from its render closure, so a
// wrong and a right tap on the last question inside one render passed the
// pre-wrong counts (and skipped the re-ask).  The tally is now applied in tap
// order to one synchronous value; these cases pin what that value must be.
// (The render race itself needs a component test runner — RNTL is not installed.)
{
  console.log('\n\x1b[1mT: Session tally (Results)\x1b[0m');
  type A = { wordId: number; graded: boolean; isFirstAttempt: boolean; correct: boolean };
  const play = (...answers: A[]) => answers.reduce(tallyAnswer, EMPTY_TALLY);
  const first = (wordId: number, correct: boolean): A => ({ wordId, graded: true, isFirstAttempt: true, correct });
  const retry = (wordId: number): A => ({ wordId, graded: true, isFirstAttempt: false, correct: true });
  const reask = (wordId: number, correct: boolean): A => ({ wordId, graded: false, isFirstAttempt: true, correct });

  const lastWrongThenRight = play(first(1, true), first(2, false), retry(2));
  expect('T1 wrong → right on the last question: 1 wrong', lastWrongThenRight.incorrect, 1);
  expect('T1 … the retry is not a correct answer', lastWrongThenRight.correct, 1);
  expect('T1 … the word is offered in "Yanlış Kelimeleri Tekrar Et"', lastWrongThenRight.wrongWordIds.join(), '2');

  const withReask = play(first(1, false), retry(1), first(2, true), reask(1, true));
  expect('T2 a re-ask (practice) does not change the score', withReask.correct, 1);
  expect('T2 … nor the wrong count', withReask.incorrect, 1);

  const wrongReask = play(first(1, true), reask(1, false));
  expect('T3 a missed re-ask is not a second wrong answer', wrongReask.incorrect, 0);

  const twoWrongTaps = play(first(3, false), { wordId: 3, graded: true, isFirstAttempt: false, correct: false }, retry(3));
  expect('T4 two wrong taps on one question count once', twoWrongTaps.incorrect, 1);
  expect('T4 … and list the word once', twoWrongTaps.wrongWordIds.length, 1);

  expect('T5 the tally is never mutated in place', EMPTY_TALLY.incorrect + EMPTY_TALLY.correct + EMPTY_TALLY.wrongWordIds.length, 0);
}

// ── F: answer feedback — what the screen shows, says and plays (UI 2.0 Faz 2) ─
//
// QuizScreen asks utils/quizFeedback what a correct tap may claim.  The
// feedback is fed by the real computeAnswerXp result, so a retry or a re-ask
// can never be celebrated or announced as points (Policy A), and a word the
// reducer already paid today never shows "+N puan".  The render itself needs
// a component runner (RNTL is not installed); these cases pin the decisions.
{
  console.log('\n\x1b[1mF: Answer feedback (Faz 2)\x1b[0m');
  require('../src/i18n/strings').setUiLang('tr');
  let Fb: any = null;
  try { Fb = require('../src/utils/quizFeedback'); } catch {}
  const missing = 'module missing';
  const fb = (score: ReturnType<typeof computeAnswerXp>, alreadyPaidToday = false) =>
    (Fb ? Fb.correctAnswerFeedback({ score, alreadyPaidToday }) : { shownXp: missing, rewardFlash: missing, haptic: missing, announcement: missing, streakMilestone: missing });

  // Contract (Faz 2 follow-up): every correct answer gets the ✓; the "+N
  // puan" bubble, the points announcement and the full-screen reward flash
  // only come with XP this tap really earned; a real streak milestone gets
  // the Kor pill pulse on its own, whether or not XP was paid.

  // Phase 1 final gate (2026-12-16): the XP value is called "XP" everywhere
  // (product owner); the announcement says "N XP".  (Was: "N puan".)
  const first = fb(computeAnswerXp({ isFirstAttempt: true, streak: 0, streakBonusEnabled: true }));
  expect('F1 first-try correct shows the XP it earns', first.shownXp, BASE_QUIZ_XP);
  expect('F1 … announces it once', first.announcement, `Doğru, ${BASE_QUIZ_XP} XP`);
  expect('F1 … with the reward flash', first.rewardFlash, true);
  expect('F1 … with the success haptic', first.haptic, 'success');

  const third = fb(computeAnswerXp({ isFirstAttempt: true, streak: 2, streakBonusEnabled: true }));
  expect('F2 the third in a row shows base + streak bonus', third.shownXp, BASE_QUIZ_XP + 3);
  expect('F2 … and announces that amount', third.announcement, `Doğru, ${BASE_QUIZ_XP + 3} XP`);

  // QuizScreen scores a retry and a re-ask as not-first (isFirstAttempt && graded).
  const retry = fb(computeAnswerXp({ isFirstAttempt: false, streak: 2, streakBonusEnabled: true }));
  expect('F3 a retry correct shows no XP', retry.shownXp, 0);
  expect('F3 … says no points', retry.announcement, 'Doğru');
  expect('F3 … gets no reward flash', retry.rewardFlash, false);
  expect('F3 … gets a light haptic, not success', retry.haptic, 'light');
  expect('F3 … is no streak milestone even at a milestone count', retry.streakMilestone, false);

  const paid = fb(computeAnswerXp({ isFirstAttempt: true, streak: 0, streakBonusEnabled: true }), true);
  expect('F4 a word already paid today shows no XP', paid.shownXp, 0);
  expect('F4 … announces no points', paid.announcement, 'Doğru');
  expect('F4 … gets no reward flash (no XP was earned)', paid.rewardFlash, false);
  expect('F4 … and only the confirming light haptic', paid.haptic, 'light');
  expect('F4 … and no streak milestone at streak 1 (F4b covers a milestone)', paid.streakMilestone, false);

  // Already paid today, yet a real first-try correct that reaches 3 in a row:
  // the streak is celebrated by its own Kor pill, the XP is not.
  const paidMilestone = fb(computeAnswerXp({ isFirstAttempt: true, streak: 2, streakBonusEnabled: true }), true);
  expect('F4b paid word at a streak milestone shows no XP', paidMilestone.shownXp, 0);
  expect('F4b … no reward flash', paidMilestone.rewardFlash, false);
  expect('F4b … says no points', paidMilestone.announcement, 'Doğru');
  expect('F4b … pulses the streak pill', paidMilestone.streakMilestone, true);
  expect('F4b … with the success haptic for the milestone', paidMilestone.haptic, 'success');

  const at = (streakBefore: number) => fb(computeAnswerXp({ isFirstAttempt: true, streak: streakBefore, streakBonusEnabled: false })).streakMilestone;
  expect('F5 streak milestones are 3, 5 and 10', [2, 4, 9].map(at).join(), 'true,true,true');
  expect('F5 … and nothing in between', [0, 1, 3, 5, 6, 8, 10, 11].map(at).join(), 'false,false,false,false,false,false,false,false');

  expect('F6 a wrong tap is announced with what to do next', Fb ? Fb.wrongAnswerAnnouncement() : missing, 'Yanlış. Doğru cevabı seçmeye devam et.');

  // The "+N puan" bubble belongs to the question that earned it: it must be
  // gone before the 700 ms move to the next question.
  expect('F7 the move to the next question stays 700 ms', Fb ? Fb.ANSWER_ADVANCE_MS : missing, 700);
  const t = Fb ? Fb.XP_POPUP_TIMING : null;
  expect('F7 … and the XP bubble has faded out before it', t ? t.in + t.hold + t.out < Fb.ANSWER_ADVANCE_MS : missing, true);

  // Anchor: the tapped option's onLayout frame, in the options container's
  // own coordinates (the bubble renders in the same container, so scroll and
  // header height never enter the maths).  Anything unusable → null, and the
  // bubble falls back to its legacy position.
  const anchor = (l: unknown) => (Fb ? Fb.xpPopupAnchor(l) : missing);
  expect('F8 an option frame becomes the bubble anchor',
    JSON.stringify(anchor({ x: 24, y: 140, width: 354, height: 62 })), JSON.stringify({ left: 24, top: 140, width: 354 }));
  expect('F8 no frame yet → fallback', anchor(undefined), null);
  expect('F8 a zero-width frame → fallback', anchor({ x: 0, y: 0, width: 0, height: 62 }), null);
  expect('F8 a NaN frame → fallback', anchor({ x: NaN, y: 10, width: 100, height: 62 }), null);

  // Hint after a wrong tap: above the options only when it fits in the free
  // space between card and options; otherwise below them, as before Faz 2.
  // Measured on the simulator at AX5: the 286 pt hint in a 16 pt gap pushed
  // all four options 307 pt down, three of them off-screen.
  const above = (room: number, hint: number) => (Fb && Fb.hintFitsAbove ? Fb.hintFitsAbove({ room, hintHeight: hint }) : missing);
  expect('F9 the hint fits in the gap → above the options', above(210, 66), true);
  expect('F9 exactly fits → above', above(66, 66), true);
  expect('F9 AX5: 286 pt hint in a 16 pt gap → below, options stay put', above(16, 286), false);
  expect('F9 gap a little too small → below', above(65, 66), false);
  expect('F9 hint not measured yet → below (never pushes options down)', above(210, 0), false);
  expect('F9 gap not measured yet → below', above(NaN, 66), false);
}

// ── G: the 700 ms advance after a correct answer — lifecycle ────────────────
//
// The answer is saved at the tap (answered: true; a resumed lesson continues
// from the next question or finishes), so the delayed step only moves the
// screen on.  It must never run for a screen that is gone (exit, unmount),
// never move to Results under the open exit dialog, and must come back when
// the dialog is cancelled.  A fake clock drives utils/quizFeedback's timer.
{
  console.log('\n\x1b[1mG: Answer advance lifecycle (Faz 2)\x1b[0m');
  let Fb: any = null;
  try { Fb = require('../src/utils/quizFeedback'); } catch {}
  let now = 0;
  let timers: { id: number; at: number; fn: () => void }[] = [];
  let nextId = 1;
  const clock = {
    set: (fn: () => void, ms: number) => { const id = nextId++; timers.push({ id, at: now + ms, fn }); return id; },
    clear: (id: unknown) => { timers = timers.filter(t => t.id !== id); },
  };
  const tick = (ms: number) => {
    now += ms;
    for (const t of timers.filter(x => x.at <= now)) { timers = timers.filter(x => x !== t); t.fn(); }
  };
  const fresh = () => {
    now = 0; timers = []; nextId = 1;
    return Fb && Fb.createAnswerAdvance ? Fb.createAnswerAdvance(700, clock) : null;
  };
  const runs: string[] = [];
  const step = (name: string) => () => { runs.push(name); };
  const scenario = (body: (a: any) => void) => {
    runs.length = 0;
    const a = fresh();
    if (!a) return 'module missing';
    body(a);
    return runs.join() || 'none';
  };

  expect('G1 a scheduled step runs once, after 700 ms',
    scenario(a => { a.schedule(step('next')); tick(699); runs.push('|'); tick(1); tick(5000); }), '|,next');
  expect('G2 exit (cancel) within 700 ms: the old step never runs',
    scenario(a => { a.schedule(step('finish')); tick(300); a.cancel(); tick(5000); }), 'none');
  expect('G3 exit dialog open (pause): nothing runs, however long it stays open',
    scenario(a => { a.schedule(step('finish')); tick(300); a.pause(); tick(10000); }), 'none');
  expect('G4 dialog cancelled (resume): the step runs after a full 700 ms, once',
    scenario(a => { a.schedule(step('next')); tick(300); a.pause(); tick(10000); a.resume(); tick(699); runs.push('|'); tick(1); tick(5000); }), '|,next');
  expect('G5 confirmed exit after the dialog (pause → cancel): never runs',
    scenario(a => { a.schedule(step('finish')); a.pause(); a.cancel(); a.resume(); tick(5000); }), 'none');
  expect('G6 resume with nothing pending does nothing',
    scenario(a => { a.resume(); tick(5000); a.schedule(step('next')); tick(700); a.resume(); tick(5000); }), 'next');
  expect('G7 a second schedule replaces the first (no double advance)',
    scenario(a => { a.schedule(step('old')); tick(100); a.schedule(step('new')); tick(5000); }), 'new');
  expect('G8 pause twice / resume twice still runs once',
    scenario(a => { a.schedule(step('next')); a.pause(); a.pause(); a.resume(); a.resume(); tick(5000); }), 'next');
}

// ─── H: Flashcard example highlight (UI/UX 2.0 Faz 3) ────────────────────────
//
// The flashcard back marks the target word inside the example sentence.  The
// helper may only split the sentence: the segments must rebuild it exactly,
// and a doubtful match must stay plain (a wrong highlight teaches the wrong
// word).

/** Target segments as one string, '|'-joined; '' when nothing is marked. */
function marked(segs: HighlightSegment[]): string {
  return segs.filter(s => s.target).map(s => s.text).join('|');
}

{
  console.log('\n\x1b[1mH: Flashcard example highlight\x1b[0m');

  // H1 — every vocabulary example: rebuilt exactly, and the word is found.
  let rebuiltBad = 0;
  let unmatched: string[] = [];
  let badMark: string[] = [];
  for (const v of vocabulary) {
    const segs = highlightTarget(v.example, v.word, v.partOfSpeech);
    if (segs.map(s => s.text).join('') !== v.example) rebuiltBad++;
    const hits = segs.filter(s => s.target);
    if (hits.length === 0) unmatched.push(v.word);
    // A marked span must start with the word's stem (no "pen" inside "pencil",
    // no unrelated word): its first letters equal the word minus a final e/y.
    const stem = v.word.toLowerCase().replace(/[ey]$/, '');
    if (hits.some(h => !h.text.toLowerCase().startsWith(stem))) badMark.push(v.word);
  }
  expect(`H1a all ${vocabulary.length} examples rebuild exactly from the segments`, rebuiltBad, 0);
  expect('H1b every vocabulary word is marked in its own example', unmatched.slice(0, 5).join(','), '');
  expect('H1c every marked span starts with the word stem', badMark.slice(0, 5).join(','), '');

  const h = (sentence: string, target: string, pos?: Word['partOfSpeech']) => marked(highlightTarget(sentence, target, pos));

  expect('H2 case-insensitive, sentence-initial capital kept',
    h('Pencil first. A pencil is enough.', 'pencil', 'noun'), 'Pencil|pencil');
  expect('H3 punctuation around the word is not part of the mark',
    h('Take the pencil, please. (pencil)', 'pencil', 'noun'), 'pencil|pencil');
  expect('H4 no substring match ("pen" in "pencil")',
    h('I use a pencil.', 'pen', 'noun'), '');
  expect('H5 "new" does not mark "news"',
    h('The news was new to me.', 'new', 'adjective'), 'new');
  expect('H6 irregular past is not guessed ("go" vs "went") → plain',
    h('She went home early.', 'go', 'verb'), '');
  expect('H7 no match returns exactly one plain segment',
    JSON.stringify(highlightTarget('She went home early.', 'go', 'verb')),
    JSON.stringify([{ text: 'She went home early.', target: false }]));
  expect('H8 multi-word target, case and spacing tolerant',
    h('Look  forward to the trip, we look forward to it.', 'look forward to', 'phrase'), 'Look  forward to|look forward to');
  expect('H9 phrases are exact only ("looking forward to" stays plain)',
    h('I am looking forward to it.', 'look forward to', 'phrase'), '');
  expect('H10 every occurrence is marked',
    h('This method is better than the old method.', 'method', 'noun'), 'method|method');
  expect('H11 regular noun plural (-s, -es, consonant+y → -ies)',
    h('Two boxes, three cities and four cats.', 'box', 'noun') + '/' +
    h('Two boxes, three cities and four cats.', 'city', 'noun') + '/' +
    h('Two boxes, three cities and four cats.', 'cat', 'noun'), 'boxes/cities/cats');
  expect('H12 regular verb forms (-ed, doubled consonant, -ied, -ing, e-drop)',
    [h('He regretted it.', 'regret', 'verb'),
     h('She envied him.', 'envy', 'verb'),
     h('They are contemplating it.', 'contemplate', 'verb'),
     h('He avoided it.', 'avoid', 'verb'),
     h('She is avoiding it.', 'avoid', 'verb'),
     h('It arrived late.', 'arrive', 'verb')].join('/'),
    'regretted/envied/contemplating/avoided/avoiding/arrived');
  expect('H12b a short CVC verb only takes its doubled forms ("hoping" is hope, "scared" is scare)',
    [h('She is hoping to win.', 'hop', 'verb'),
     h('He was scared of it.', 'scar', 'verb'),
     h('She was pining for home.', 'pin', 'verb'),
     h('They dined late.', 'din', 'verb'),
     h('He hopped and stopped.', 'hop', 'verb')].join('/'),
    '////hopped');
  expect('H12c a two-syllable verb keeps its plain -ed/-ing ("opened", "visiting")',
    [h('She opened the door.', 'open', 'verb'),
     h('We are visiting Rome.', 'visit', 'verb')].join('/'),
    'opened/visiting');
  expect('H13 nouns are not given verb endings ("farmed" for farm → plain)',
    h('They farmed the land.', 'farm', 'noun'), '');
  expect('H14 no -er/-est/-ly derivation ("farmer" is not "farm")',
    h('The farmer is kind.', 'farm', 'noun') + '/' + h('She spoke kindly.', 'kind', 'adjective'), '/');
  expect('H15 exact form wins over an inflection in the same sentence',
    h('She regrets it, but regret is natural.', 'regret', 'verb'), 'regret');
  expect('H16 adjectives / adverbs / unknown POS are exact only',
    h('The kinds of help.', 'kind', 'adjective') + '/' + h('Two pencils.', 'pencil', undefined), '/');
  expect('H17 a hyphenated compound is not a match ("self-control")',
    h('It takes self-control.', 'control', 'noun'), '');
  expect('H18 possessive keeps the word marked, not the ending',
    h("My friend's car.", 'friend', 'noun'), 'friend');
  expect('H19 regex characters in a custom word are literal',
    h('I code in C++ and C.', 'C++', undefined) + '/' + h('a.b and axb', 'a.b', undefined), 'C++/a.b');
  expect('H20 empty or blank target → plain sentence',
    marked(highlightTarget('Some text.', '  ', 'noun')) + '/' + highlightTarget('Some text.', '', 'noun').length, '/1');
  expect('H21 accented letters are word letters ("café" not inside "cafés"-like joins)',
    h('The café opens. Cafébar too.', 'café', 'noun'), 'café');
}

// ─── I: Flashcard swipe threshold and decision latch (UI/UX 2.0 Faz 3) ───────
//
// These cover the two pure primitives only — createCrossingTracker and
// createDecisionLatch — not their wiring inside FlashcardScreen. Crossing the
// threshold reports once per crossing (jitter on the line stays silent, backing
// off and crossing again reports again); the latch grants one claim until it is
// released. Whether the screen claims it on every decision path (buttons, swipe
// release, VoiceOver actions, "Teste geç", the first-time "Biliyorum" modal) is
// verified on the simulator, not here.

{
  console.log('\n\x1b[1mI: Flashcard threshold crossing and decision latch\x1b[0m');
  const T = 100;
  const run = (xs: number[]) => {
    const t = createCrossingTracker(T, 8);
    return xs.map(x => t.update(x) ?? '-').join(' ');
  };
  expect('I1 at the threshold nothing (release needs dx > T too); past it one "right"; beyond it nothing more',
    run([10, 60, 100, 101, 140, 200]), '- - - right - -');
  expect('I2 jitter on the line (within hysteresis) does not fire again',
    run([0, 101, 95, 102, 94, 101]), '- right - - - -');
  expect('I3 backing off past the hysteresis and crossing again fires again',
    run([0, 101, 91, 101]), '- right - right');
  expect('I4 left side mirrors the right side',
    run([0, -50, -101, -95, -120, -80, -101]), '- - left - - - left');
  expect('I5 a jump from the right zone straight into the left zone fires "left"',
    run([0, 120, -120]), '- right left');
  {
    const t = createCrossingTracker(T, 8);
    const a = [t.update(0), t.update(120)];
    t.reset();
    const b = t.update(120);
    expect('I6 reset() (a new gesture) re-arms even if the finger starts beyond the line',
      `${a.map(String).join(',')}|${b}`, 'null,right|right');
  }
  {
    const l = createDecisionLatch();
    const first = l.claim();
    const second = l.claim();
    expect('I7 the first decision claims the card, a second claim is refused',
      `${first},${second},${l.held}`, 'true,false,true');
    l.release();
    expect('I8 the next card (release) can be decided again',
      `${l.held},${l.claim()}`, 'false,true');
  }
}

// ─── Summary ──────────────────────────────────────────────────────────────────

// ─── Standalone Quiz word picker (WordSwipe Global, Phase 1) ─────────────────
//
// Home's Quiz card starts a quiz without a lesson: utils/practiceQuiz picks
// up to QUIZ_SIZE words of the user's level — words already met first, then
// new ones — and never pads a short pool with repeats.
console.log('\n\x1b[1mStandalone Quiz picker\x1b[0m');
{
  const PQ = (() => { try { return require('../src/utils/practiceQuiz'); } catch (e) { return null; } })();
  expect('PQ0 utils/practiceQuiz loads', PQ !== null, true);
  if (PQ) {
    const lvl = (id: number, level: Word['level'], extra: Partial<Word> = {}) =>
      ({ id, word: `w${id}`, translation: `t${id}`, example: '', level, ...extra } as Word);
    const pool: Word[] = [
      ...Array.from({ length: 30 }, (_, i) => lvl(i + 1, 'easy')),
      ...Array.from({ length: 10 }, (_, i) => lvl(100 + i, 'medium')),
      lvl(500, 'easy', { source: 'custom' }),
    ];
    const met: Record<number, WordProgress> = {};
    for (const id of [2, 4, 6, 8, 10, 12, 14, 16, 18, 20, 22, 24]) met[id] = { ...emptyProgress(), correctCount: 1 };

    const none = PQ.pickPracticeWords(pool, { level: 'easy', wordProgress: {}, rng: mulberry32(1) });
    expect('PQ1 no history: QUIZ_SIZE words', none.length, PQ.QUIZ_SIZE);
    expect('PQ1 QUIZ_SIZE is 10', PQ.QUIZ_SIZE, 10);
    expect('PQ2 no repeats', new Set(none.map((x: Word) => x.id)).size, none.length);
    expect('PQ3 only the user level, never custom words', none.every((x: Word) => x.level === 'easy' && x.source !== 'custom'), true);

    const mixed = PQ.pickPracticeWords(pool, { level: 'easy', wordProgress: met, rng: mulberry32(2) });
    const metCount = mixed.filter((x: Word) => met[x.id]).length;
    expect('PQ4 met words take at least half of the quiz when there are enough', metCount >= 5, true);
    expect('PQ4 new words are mixed in too', metCount < mixed.length, true);

    const tiny = PQ.pickPracticeWords([lvl(1, 'hard'), lvl(2, 'hard'), lvl(3, 'hard')], { level: 'hard', wordProgress: {}, rng: mulberry32(3) });
    expect('PQ5 a short pool gives a short quiz — never padded', tiny.length, 3);
    expect('PQ6 no level yet → easy words', PQ.pickPracticeWords(pool, { level: null, wordProgress: {}, rng: mulberry32(4) }).every((x: Word) => x.level === 'easy'), true);
    expect('PQ7 blank words are skipped', PQ.pickPracticeWords([lvl(1, 'easy', { translation: ' ' }), lvl(2, 'easy')], { level: 'easy', wordProgress: {}, rng: mulberry32(5) }).length, 1);

    // Real data: every question of a picked quiz has 4 different options and one right answer.
    let bad = 0;
    for (const level of ['easy', 'medium', 'hard'] as const) {
      for (let seed = 1; seed <= 30; seed++) {
        const picked = PQ.pickPracticeWords(vocabulary, { level, wordProgress: {}, rng: mulberry32(seed) });
        const qs = generateQuiz(picked, level, getWordsByLevel(level), { rng: mulberry32(seed + 1000), fallbackPool: vocabulary });
        for (const q of qs) {
          const norm = q.options.map(o => o.normalize('NFC').toLocaleLowerCase('tr').trim());
          if (q.options.length !== 4 || new Set(norm).size !== 4) bad++;
        }
      }
    }
    expect('PQ8 real vocabulary: 4 distinct options in every picked question (90 quizzes)', bad, 0);
  }
}

// ── R: one whole quiz — wrong → re-ask → correct → Results (Phase 1 final gate) ─
//
// P/T/F pin each rule alone.  This plays one five-word quiz through the same
// decisions QuizScreen.handleSelect makes, tap by tap, with the real helpers:
// graded = !reask, XP and combo from computeAnswerXp(isFirstAttempt && graded),
// a graded wrong first tap resets the combo and schedules one re-ask, and the
// header ✓ / ✗ and Results come from tallyAnswer.  srs-test P12g pins that the
// screen still calls these helpers with these arguments.
{
  console.log('\n\x1b[1mR: Whole quiz — wrong → re-ask → correct → Results\x1b[0m');
  const words = getWordsByLevel('easy').slice(0, 5);
  let questions = generateQuiz(words, 'easy', undefined, { rng: mulberry32(7) });
  let streak = 0;
  let xp = 0;
  let tally = EMPTY_TALLY;
  const streaks: number[] = [];
  const progress: string[] = [];
  const header: string[] = [];
  // taps per question: 'c' = the correct option, 'w' = a wrong one
  const play = (i: number, taps: ('c' | 'w')[]) => {
    const q = questions[i];
    const graded = !q.reask;
    let tried = 0;
    progress.push(`${i + 1}/${questions.length}`);
    for (const tap of taps) {
      const isFirstAttempt = tried === 0;
      if (tap === 'c') {
        const score = computeAnswerXp({ isFirstAttempt: isFirstAttempt && graded, streak, streakBonusEnabled: true });
        if (score.newStreak !== null) streak = score.newStreak;
        xp += score.baseXp + score.bonusXp;
        tally = tallyAnswer(tally, { wordId: q.word.id, graded, isFirstAttempt, correct: true });
      } else {
        tried++;
        const ws = wrongAnswerStreak({ graded });
        if (ws !== null) streak = ws;
        tally = tallyAnswer(tally, { wordId: q.word.id, graded, isFirstAttempt, correct: false });
        if (graded && isFirstAttempt) {
          const fresh = generateQuiz([q.word], 'easy', undefined, { rng: mulberry32(99), directionFor: () => q.direction })[0];
          questions = scheduleReask(questions, i, fresh);
        }
      }
      header.push(`${tally.correct}✓${tally.incorrect}✗`);
    }
    streaks.push(streak);
  };
  play(0, ['c']);            // word A right
  play(1, ['w', 'c']);       // word B wrong, then right (retry) → re-ask scheduled
  play(2, ['c']);            // word C right
  play(3, ['c']);            // word D right
  const reaskAt = questions.findIndex(q => q.reask);
  expect('R1 one re-ask was added for the missed word', questions.filter(q => q.reask).map(q => q.word.id).join(), String(words[1].id));
  expect('R1 … spaced, not right after the miss', reaskAt > 2, true);
  for (let i = 4; i < questions.length; i++) play(i, i === reaskAt ? ['w', 'c'] : ['c']);

  expect('R2 the header ✓ / ✗ moves only on first attempts (retry and re-ask do not)',
    header.join(' '), '1✓0✗ 1✓1✗ 1✓1✗ 2✓1✗ 3✓1✗ ' + (reaskAt === 4 ? '3✓1✗ 3✓1✗ 4✓1✗' : '4✓1✗ 4✓1✗ 4✓1✗'));
  expect('R3 Results: 4 first-try correct, 1 wrong, the missed word listed once',
    `${tally.correct}/${tally.incorrect}/${tally.wrongWordIds.join()}`, `4/1/${words[1].id}`);
  expect('R4 progress counts questions, re-ask included (6), separate from the score (5 graded)',
    `${questions.length}|${tally.correct + tally.incorrect}`, '6|5');
  expect('R4 … and the denominator grows when the re-ask is added', progress.slice(0, 3).join(), '1/5,2/5,3/6');
  // Combo: A=1, B wrong → 0 (retry leaves it), C=1, D=2, then the re-ask
  // (missed once, then right) never touches it, and the last word makes 3.
  expect('R5 the combo: retry and the re-ask (even missed) never move it',
    streaks.join(), reaskAt === 4 ? '1,0,1,2,2,3' : '1,0,1,2,3,3');
  // XP: four first-try corrects at +5, plus the +3 streak bonus on the third
  // in a row.  The retry and the re-ask pay nothing.
  expect('R6 XP: only the four first-try corrects (+ one streak bonus)', xp, 4 * BASE_QUIZ_XP + 3);
}

// ── PL: a question is only shown when it can be played ───────────────────────
//
// generateQuiz degrades gracefully (Q6/Q7: a tiny pool yields fewer than four
// options).  isPlayableQuestion is the screen's gate: exactly four different
// options, one of them the word's own text, at correctIndex.
{
  console.log('\n\x1b[1mPL: isPlayableQuestion / playableQuestions\x1b[0m');
  try {
    const QG = require('../src/utils/quizGenerator');
    const { isPlayableQuestion, playableQuestions } = QG;
    const ok4 = generateQuiz(POOL_NORMAL.slice(0, 1), 'easy', POOL_NORMAL, { rng: mulberry32(7) })[0];
    expect('PL1 a four-option question from a normal pool is playable', isPlayableQuestion(ok4), true);

    // The whole Turkish vocabulary, every word, both directions.
    let bad = 0, total = 0;
    for (const direction of ['term-meaning', 'meaning-term'] as const) {
      for (const level of ['easy', 'medium', 'hard'] as const) {
        const words = vocabulary.filter(x => x.level === level);
        const qs = generateQuiz(words, level, getWordsByLevel(level), { rng: mulberry32(11), directionFor: () => direction, fallbackPool: vocabulary });
        for (const q of qs) { total++; if (!isPlayableQuestion(q)) bad++; }
      }
    }
    expect('PL2 every question generated from the full Turkish vocabulary (both directions) is playable', `${bad}/${total}`, `0/${vocabulary.length * 2}`);

    const TINY3: Word[] = [...POOL_TINY, w(3, 'sleep', 'uyumak')];
    for (const n of [1, 2, 3]) {
      const pool = TINY3.slice(0, n);
      const [q] = generateQuiz([pool[0]], 'easy', pool);
      expect(`PL3 a tiny pool of ${n} gives ${n} option(s) and is not playable`, `${q.options.length}|${isPlayableQuestion(q)}`, `${n}|false`);
    }

    const withOptions = (q: QuizQuestion, options: string[], correctIndex = q.correctIndex): QuizQuestion => ({ ...q, options, correctIndex });
    expect('PL4 duplicate options after normalising (case, spaces) → not playable',
      isPlayableQuestion(withOptions(ok4, ok4.options.map((o, i) => (i === (ok4.correctIndex + 1) % 4 ? ok4.options[ok4.correctIndex].toUpperCase() + ' ' : o)))), false);
    const termQ = generateQuiz(POOL_NORMAL.slice(0, 1), 'easy', POOL_NORMAL, { rng: mulberry32(7), directionFor: () => 'meaning-term' })[0];
    expect('PL4 … also for meaning-term (English words compared as terms)',
      isPlayableQuestion(withOptions(termQ, termQ.options.map((o, i) => (i === (termQ.correctIndex + 1) % 4 ? termQ.options[termQ.correctIndex].toUpperCase() : o)))), false);
    for (const bad of [-1, 4, 1.5, NaN, null as unknown as number]) {
      expect(`PL5 correctIndex ${String(bad)} → not playable`, isPlayableQuestion(withOptions(ok4, ok4.options, bad)), false);
    }
    expect('PL6 the option at correctIndex is not the word\'s own text → not playable',
      isPlayableQuestion(withOptions(ok4, ok4.options, (ok4.correctIndex + 1) % 4)), false);
    expect('PL7 a blank option → not playable', isPlayableQuestion(withOptions(ok4, ok4.options.map((o, i) => (i === (ok4.correctIndex + 1) % 4 ? '  ' : o)))), false);
    expect('PL8 five options → not playable', isPlayableQuestion(withOptions(ok4, [...ok4.options, 'extra'])), false);
    expect('PL8 a word with a blank own text → not playable', isPlayableQuestion({ ...ok4, word: { ...ok4.word, translation: ' ' } }), false);

    const mixed = [ok4, generateQuiz([POOL_TINY[0]], 'easy', POOL_TINY.slice(0, 2))[0], withOptions(ok4, ok4.options, 9)];
    expect('PL9 playableQuestions keeps only the playable ones, in order', playableQuestions(mixed).length === 1 && playableQuestions(mixed)[0] === ok4, true);
    expect('PL9 … and an empty list stays empty', playableQuestions([]).length, 0);
  } catch (e) {
    expect('PL section ran', e instanceof Error ? e.message : String(e), null);
  }
}

// ─── TF: one shared option size per question (Phase 3C.1) ──────────────────
//
// Simulator QA (Phase 3B.2.4): each option shrank on its own
// (adjustsFontSizeToFit), so only a long correct answer such as de
// "Fremdenfeindlichkeit" turned small next to large distractors — the size gave
// the answer away.  QuizScreen now asks utils/textFit for ONE scale from the
// measured width of every option's widest unbreakable run.  Widths here are
// synthetic (n characters ≈ n × 0.55 em); real Inter metrics are in theme-test.
{
  console.log('\n\x1b[1mTF: Quiz options share one size\x1b[0m');
  try {
    const F = require('../src/utils/textFit');
    const SE = 375 - 2 * 24;      // options row: screen minus the 24 pt side padding
    const PRO_MAX = 440 - 2 * 24;
    const natural = (fs: number) => 16 * Math.min(fs, 2);
    const wide = (chars: number, fs: number) => chars * 0.55 * natural(fs);
    const fitOf = (chars: number[], row: number, fs: number) => F.quizOptionFit(chars.map(c => wide(c, fs)), row, fs);
    const permutations = <T,>(xs: T[]): T[][] => xs.length <= 1 ? [xs]
      : xs.flatMap((x, i) => permutations([...xs.slice(0, i), ...xs.slice(i + 1)]).map(p => [x, ...p]));

    const short = fitOf([5, 4, 6, 5], SE, 1);
    expect('TF1 short options at the default size keep the full size (scale 1, regular layout)', `${short.scale}|${short.layout}|${short.fits}`, '1|0|true');

    // One long answer among short ones, at the largest size the options allow.
    const chars = [20, 5, 6, 4];
    const reference = JSON.stringify(fitOf(chars, SE, 2));
    const all = permutations(chars).map(p => JSON.stringify(fitOf(p, SE, 2)));
    expect('TF2 the fit is the same for all 24 orders — so for every position of the correct answer', all.every(x => x === reference), true);
    expect('TF2 … and it takes no correct-answer input at all (widths, row, fontScale)', F.quizOptionFit.length, 3);
    const long = JSON.parse(reference);
    expect('TF3 the long answer forces a shrink (scale < 1) that applies to all four alike', long.scale < 1, true);
    const room = F.quizOptionLayouts(SE)[long.layout] * F.FIT_MARGIN;
    expect('TF3 at that one scale the widest word fits its line (no mid-word break)', wide(20, 2) * long.scale <= room + 1e-9, true);
    expect('TF4 never below the standard 16 pt while a layout can avoid it', natural(2) * long.scale >= 16 - 1e-9, true);

    // A shorter word only shrinks as far as it must.
    const mid = fitOf([12, 5, 6, 4], SE, 2);
    expect('TF5 the scale is the largest that fits, not a fixed shrink', Math.abs(wide(12, 2) * mid.scale - F.quizOptionLayouts(SE)[mid.layout] * F.FIT_MARGIN) < 1e-6 || mid.scale === 1, true);

    // A word that does not fit at 16 pt in the regular row: the compact row
    // (smaller padding and gaps) takes it, still at 16 pt.
    const regular = F.quizOptionLayouts(SE);
    const compactOnly = (regular[0] / F.FIT_MARGIN + 6) / (0.55 * 16);
    const c = fitOf([compactOnly, 5, 6, 4], SE, 1);
    expect('TF6 the compact layout has more room than the regular one', regular[1] > regular[0], true);
    expect('TF6 a word too wide for the regular row at 16 pt moves to the compact layout', c.layout, 1);
    expect('TF6 … and keeps the 16 pt floor there', natural(1) * c.scale >= 16 - 1e-9 && c.fits, true);

    // Beyond the compact row: one shared size down to the hard minimum.
    const huge = fitOf([60, 5, 6, 4], SE, 1);
    expect('TF7 a 60-letter custom word: compact layout, shared hard minimum, reported as not fitting', `${huge.layout}|${natural(1) * huge.scale}|${huge.fits}`, '1|12|false');

    // A user who chose a smaller text size is never enlarged to 16 pt.
    const small = fitOf([20, 5, 6, 4], SE, 0.823);
    expect('TF8 at a smaller-than-default text size nothing is enlarged (scale ≤ 1)', small.scale <= 1, true);

    expect('TF9 a wider screen never gets a smaller size', fitOf([20, 5, 6, 4], PRO_MAX, 2).scale >= long.scale, true);

    // The unbreakable runs a measuring <Text> renders, one per line.
    expect('TF10 a phrase is measured by its words, one per line', F.measureLines('  sich   konzentrieren '), 'sich\nkonzentrieren');
    expect('TF10 a no-break space keeps its words together (iOS does not break there)', F.measureLines('100\u00A0km et\u202F?'), '100\u00A0km\net\u202F?');
    expect('TF10 a one-word option is one line', F.measureLines('Fremdenfeindlichkeit'), 'Fremdenfeindlichkeit');

    // Empty measurement (no option measured yet) never divides by zero.
    const none = F.quizOptionFit([], SE, 1);
    expect('TF11 nothing measured → full size', `${none.scale}|${none.layout}`, '1|0');
  } catch (e) {
    expect('TF section ran', e instanceof Error ? e.message : String(e), null);
  }
}

console.log(`\n\x1b[1m\x1b[36m══════════════════════════════════════════\x1b[0m`);
console.log(`\x1b[1mTotal: ${passed + failed}\x1b[0m  |  \x1b[32mPass: ${passed}\x1b[0m  |  \x1b[31mFail: ${failed}\x1b[0m`);
console.log(`\x1b[1m\x1b[36m══════════════════════════════════════════\x1b[0m\n`);

if (failed > 0) process.exit(1);
