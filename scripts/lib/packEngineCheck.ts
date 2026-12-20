// ─── A LanguagePack against the real quiz and Word Match engines ─────────────
//
// For tests and pack review, never app code.  Registers the pack with
// allowUnreleased (and allowFixture), builds its words with the registry's
// wordsFromPack, then asks the engines the app uses: generateQuiz for every
// sense in both directions (level pool, fallbackPool = every word) and
// buildRound for every level at the sizes a player meets (4, 5, 6 pairs).
// Returns the problems found; [] means every question and round is playable.
// Resets the registry afterwards (built-ins only).

import { normalizeMeaning, normalizeTerm } from '../../src/content/normalize';
import { registerPack, resetRegistry, wordsFromPack } from '../../src/content/registry';
import type { LanguagePack } from '../../src/content/types';
import type { Word } from '../../src/data/vocabulary';
import { buildRound, pairsForRound, MAX_PAIRS } from '../../src/games/wordmatch/engine';
import { generateQuiz, mulberry32, wordsConflict, type QuizDirection } from '../../src/utils/quizGenerator';

const LEVELS = ['easy', 'medium', 'hard'] as const;
const DIRECTIONS: QuizDirection[] = ['term-meaning', 'meaning-term'];
const ROUND_SEEDS = 5;
const MAX_PROBLEMS = 50;

export function checkPackWithEngines(pack: LanguagePack): string[] {
  const problems: string[] = [];
  const add = (m: string) => { if (problems.length < MAX_PROBLEMS) problems.push(m); };
  try {
    const report = registerPack(pack, { allowFixture: true, allowUnreleased: true });
    if (!report.ok) return [`${pack.lang}: registerPack refused the pack: ${report.errors.slice(0, 3).join('; ')}`];
    const words = wordsFromPack(pack);

    for (const direction of DIRECTIONS) {
      const shown = (w: Word) => (direction === 'meaning-term' ? w.word : w.translation).trim();
      const key = (s: string) => (direction === 'meaning-term' ? normalizeTerm(s) : normalizeMeaning(s, pack.lang));
      for (const level of LEVELS) {
        const pool = words.filter(w => w.level === level);
        const rng = mulberry32(1);
        for (const target of pool) {
          const tag = `${pack.lang} ${direction} s${target.id} "${target.word}"`;
          const [q] = generateQuiz([target], level, pool, { rng, directionFor: () => direction, fallbackPool: words });
          if (q.options.length !== 4) { add(`${tag}: ${q.options.length} options, a question needs exactly 4`); continue; }
          const keys = q.options.map(key);
          if (new Set(keys).size !== 4) add(`${tag}: duplicate options ${JSON.stringify(q.options)}`);
          const answer = shown(target);
          if (q.options[q.correctIndex] !== answer) add(`${tag}: correctIndex does not point at the answer`);
          if (keys.filter(k => k === key(answer)).length !== 1) add(`${tag}: not exactly one option equals the answer ${JSON.stringify(q.options)}`);
          q.options.forEach((o, i) => {
            if (i === q.correctIndex) return;
            const rival = words.find(w => w.id !== target.id && key(shown(w)) === key(o) && wordsConflict(w, target));
            if (rival) add(`${tag}: option ${JSON.stringify(o)} is also a correct answer (s${rival.id} "${rival.word}")`);
          });
        }
      }
    }

    for (const level of LEVELS) {
      const pool = words.filter(w => w.level === level);
      if (pool.length === 0) continue;   // a level the pack does not translate at all: nothing to play (a complete pack has none)
      for (const size of new Set([0, 3, 8].map(done => pairsForRound(done, MAX_PAIRS)))) {
        for (let seed = 1; seed <= ROUND_SEEDS; seed++) {
          const round = buildRound(pool, { size, seed });
          if (!round || round.pairs.length !== size) { add(`${pack.lang} ${level}: Word Match cannot build a ${size}-pair round from ${pool.length} word(s)`); break; }
          const byId = new Map(pool.map(w => [w.id, w]));
          const picked = round.pairs.map(p => byId.get(p.id)!);
          if (picked.some((a, i) => picked.some((b, j) => i < j && wordsConflict(a, b)))) add(`${pack.lang} ${level}: Word Match round (seed ${seed}) pairs words that share a meaning`);
          if ([...round.right].sort().join() !== [...round.left].sort().join()) add(`${pack.lang} ${level}: Word Match columns are not the same words`);
        }
      }
    }
  } finally {
    resetRegistry();
  }
  return problems;
}
