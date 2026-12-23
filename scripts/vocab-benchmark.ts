/**
 * scripts/vocab-benchmark.ts — npm run bench:vocab
 *
 * How the content pipeline and the game engines scale with the core size
 * (Phase 3B.0).  Synthetic cores of 3k / 5k / 10k senses plus one Turkish-
 * shaped pack, built in memory only: nothing is read from or written to
 * content/.  Wall time of one run per step on this machine, and the
 * heapUsed delta around the step (after a GC when node runs with
 * --expose-gc; without it the delta is noise).  A trend, not a device
 * measurement: the app runs on Hermes on a phone, not on node.
 *
 *   npm run bench:vocab                 3000, 5000, 10000
 *   npm run bench:vocab -- 3000 20000   custom sizes
 */

import { performance } from 'perf_hooks';

import { validatePack, wordsFromPack } from '../src/content/registry';
import type { CoreContent } from '../src/content/types';
import type { Word } from '../src/data/vocabulary';
import { buildRound } from '../src/games/wordmatch/engine';
import { generateQuiz, mulberry32, type QuizDirection } from '../src/utils/quizGenerator';
import { parseCoreRows, serializeCoreRows, type CoreRow } from './lib/coreContent';
import { allocateForBatch, type LedgerRow } from './lib/idLedger';
import { buildLanguagePack, checkPack, parseSenseRows, serializeSenseRows, type PackMeta, type SenseRow } from './lib/packPipeline';
import { extractCandidates, type SourceRow } from './lib/vocabEngine';

const SIZES = process.argv.slice(2).map(Number).filter(n => Number.isInteger(n) && n > 0);
const sizes = SIZES.length ? SIZES : [3000, 5000, 10000];
const gc = (globalThis as { gc?: () => void }).gc;

const LEVELS = ['easy', 'medium', 'hard'] as const;
const POS = ['noun', 'verb', 'adjective', 'adverb'];
const SYL = ['ba', 'ke', 'li', 'mo', 'nu', 'ra', 'se', 'ti', 'vo', 'za', 'dor', 'fen', 'gal', 'hut', 'pim', 'rek', 'sol', 'tam', 'vin', 'yer'];

/** n distinct pseudo-words from a seeded generator (deterministic). */
function words(n: number, seed: number): string[] {
  const rng = mulberry32(seed);
  const out = new Set<string>();
  while (out.size < n) {
    const k = 2 + Math.floor(rng() * 3);
    out.add(Array.from({ length: k }, () => SYL[Math.floor(rng() * SYL.length)]).join(''));
  }
  return [...out];
}

function synthetic(n: number) {
  const lemmas = words(n, 1);
  const meanings = words(n, 2);
  const core: CoreRow[] = lemmas.map((lemma, i) => ({
    id: String(i + 1), lemma, pos: POS[i % POS.length], gloss: `gloss of ${lemma}`, example: `The ${lemma} is here today.`,
    level: LEVELS[i % 3], cefr: '', cefrBasis: '', topic: 'daily', tags: '', sourceId: 'editorial', sourceRank: '',
    exampleOrigin: 'claude-documented', levelOrigin: 'claude-documented',
  }));
  const pack: SenseRow[] = core.map((c, i) => ({
    senseId: `s${c.id}`, wordId: c.id, word: c.lemma, partOfSpeech: c.pos, example: c.example,
    meaning: meanings[i], exampleTranslation: `Bu ${meanings[i]} bugün burada.`, source: 'claude-code-2026', status: 'draft', reviewer: '', notes: '',
  }));
  const content: CoreContent = {
    coreVersion: 'bench',
    source: { name: 'synthetic', licence: null, licenceStatus: 'unverified' },
    senses: core.map(c => ({ id: Number(c.id), senseId: `s${c.id}`, lemma: c.lemma, level: c.level as 'easy', example: c.example, pos: c.pos as 'noun', topic: 'daily' })),
  };
  // a source list 1.5× the core: the core, new words, and 10 % repeated rows
  const extra = words(Math.floor(n * 0.5), 3).filter(w => !lemmas.includes(w));
  const forms = [...lemmas, ...extra];
  const sources: SourceRow[] = [...forms, ...forms.slice(0, Math.floor(forms.length / 10))]
    .map((form, i) => ({ sourceId: 'ngsl-1.2', rank: i + 1, tier: 1, form }));
  const ledger: LedgerRow[] = core.map(c => ({ id: Number(c.id), senseId: `s${c.id}`, state: 'active', batch: 'bench', note: '' }));
  return { core, pack, content, sources, ledger };
}

const META: PackMeta = {
  format: 1, lang: 'tr', packVersion: 'bench.1', coreVersion: 'bench', status: 'prototype',
  source: { name: 'synthetic', licence: null, licenceStatus: 'unverified' },
  sources: { 'claude-code-2026': { name: 'synthetic', licence: 'n/a', licenceStatus: 'unverified', method: 'ai-assisted' } },
};

interface Cell { ms: number; mb: number; note: string }

function step<T>(fn: () => T, note: (r: T) => string = () => ''): { cell: Cell; value: T } {
  gc?.();
  const h0 = process.memoryUsage().heapUsed;
  const t0 = performance.now();
  const value = fn();
  const ms = performance.now() - t0;
  const mb = (process.memoryUsage().heapUsed - h0) / 1048576;
  return { cell: { ms, mb, note: note(value) }, value };
}

const results = new Map<string, Map<number, Cell>>();
const put = (name: string, n: number, c: Cell) => { if (!results.has(name)) results.set(name, new Map()); results.get(name)!.set(n, c); };

for (const n of sizes) {
  const s = synthetic(n);
  const coreText = serializeCoreRows(s.core);
  const packText = serializeSenseRows(s.pack);

  put('parse core + pack CSV', n, step(() => [parseCoreRows(coreText).rows.length, parseSenseRows(packText).rows.length], r => `${r[0]}+${r[1]} rows`).cell);
  put('candidates: normalise + dedupe + classify', n, step(() => extractCandidates({ sources: s.sources, core: s.core.map(c => ({ id: Number(c.id), lemma: c.lemma, pos: c.pos })) }), r => `${s.sources.length} rows → ${r.candidates.length}`).cell);
  put('id allocation (500 for one batch)', n, step(() => allocateForBatch(s.ledger, 'bench-batch', Array.from({ length: 500 }, (_, i) => `bench:${i}`)), r => `ids ${r.ids[0]}..${r.ids[r.ids.length - 1]}`).cell);
  const built = step(() => buildLanguagePack(META, s.pack), r => `${r.translations.length} translations`);
  put('buildLanguagePack', n, built.cell);
  put('checkPack (incl. checkConflicts O(n²), quiz per sense)', n, step(() => checkPack(META, s.pack, s.content), r => `${r.errors.length} err, ${r.warnings.length} warn, ${r.stats.conflictGroups} conflict groups`).cell);
  put('app load: validatePack (registry install)', n, step(() => validatePack(built.value, s.content), r => (r.ok ? 'ok' : `${r.errors.length} errors`)).cell);
  const loaded = step(() => wordsFromPack(built.value, s.content), r => `${r.length} words`);
  put('app load: wordsFromPack (getVocabulary, cold)', n, loaded.cell);
  const all: Word[] = loaded.value;
  const easy = all.filter(w => w.level === 'easy');
  const directionFor = (w: Word): QuizDirection => (w.id % 2 ? 'term-meaning' : 'meaning-term');
  put('quiz options: one round of 10 (QuizScreen call)', n, step(() => generateQuiz(easy.slice(0, 10), 'easy', all.filter(w => w.level === 'easy'), { directionFor, fallbackPool: all, rng: mulberry32(7) }), r => `${r.length} questions`).cell);
  put('Word Match pool: one round of 5 (WordMatchScreen call)', n, step(() => buildRound(all.filter(w => w.level === 'easy'), { size: 5, seed: 7 }), r => `${r ? r.pairs.length : 0} pairs`).cell);
}

const fmtMs = (ms: number) => (ms >= 1000 ? `${(ms / 1000).toFixed(2)} s` : `${ms.toFixed(ms < 10 ? 2 : 0)} ms`);
const pad = (s: string, w: number) => s + ' '.repeat(Math.max(0, w - [...s].length));
const nameW = Math.max(...[...results.keys()].map(k => k.length)) + 2;
console.log(`\nVocabulary pipeline benchmark — synthetic, in memory, node ${process.version}${gc ? ', GC before each step' : ', no --expose-gc (heap deltas are noisy)'}\n`);
console.log(pad('step', nameW) + sizes.map(n => pad(`${n} senses`, 24)).join(''));
console.log('─'.repeat(nameW + 24 * sizes.length));
for (const [name, row] of results) {
  console.log(pad(name, nameW) + sizes.map(n => { const c = row.get(n)!; return pad(`${fmtMs(c.ms)} (${c.mb >= 0 ? '+' : ''}${c.mb.toFixed(1)} MB)`, 24); }).join(''));
}
console.log('\nnotes (largest size):');
for (const [name, row] of results) console.log(`  ${name}: ${row.get(sizes[sizes.length - 1])!.note}`);
console.log('');
