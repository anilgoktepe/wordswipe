/**
 * Local similarity check for English glosses and example sentences (Phase 3B.1).
 *
 *   npm run content:similarity                 # core + every staging batch
 *   npm run content:similarity -- --out <file> # also write the full JSON report (not into content/)
 *
 * Compares WordSwipe's English text with ONE legally usable corpus: Open
 * English WordNet 2026 (CC BY 4.0, registry id oewn-2026), kept in the
 * gitignored cache (npm run sources:fetch -- oewn-2026).  It never downloads
 * anything and never writes into content/.
 *
 * What a result means — and does not mean:
 *   • A flag is a lead for review, not proof of copying.  Short definitions
 *     share wording by chance ("a large animal that …").
 *   • No flag is NOT proof of originality.  Commercial learner dictionaries
 *     (Oxford, Cambridge, Longman, Collins, Merriam-Webster) are not in the
 *     corpus and are deliberately not downloaded.
 *   • Without the corpus the script exits 2 and says the check did not run.
 *
 * Checks:
 *   1. gloss vs OEWN definitions of the same lemma: longest shared run of
 *      words and word-set overlap (Jaccard).
 *   2. gloss vs every OEWN definition: shared runs of SHINGLE words with at
 *      least MIN_CONTENT non-function words.
 *   3. example vs every OEWN example sentence: same rule.
 *   4. internal: identical glosses, and examples sharing a long run of words.
 */

import { createHash } from 'crypto';
import { existsSync, readdirSync, readFileSync, realpathSync, writeFileSync } from 'fs';
import { basename, dirname, isAbsolute, join, relative, resolve } from 'path';
import { gunzipSync } from 'zlib';
import { parseCsv } from './lib/packPipeline';

const ROOT = join(__dirname, '..');
const CORPUS = 'content/sources/cache/english-wordnet-2026.xml.gz';
const CORPUS_SHA256 = '4be64823834af267cb311995bcd46fca7a64f1c7d5b5f21c3fd747f78b861c5c';
const SHINGLE = 5;            // shared run of words that is worth a look
const SAME_LEMMA_RUN = 4;     // shorter runs count when the lemma is the same
const SAME_LEMMA_JACCARD = 0.6;

interface Row { senseId: string; lemma: string; gloss: string; example: string; where: string }

const decode = (s: string) => s
  .replace(/&apos;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const words = (s: string) => s.toLowerCase().replace(/[’‘]/g, "'").replace(/[^a-z0-9' ]+/g, ' ').split(/\s+/).filter(Boolean);
// Function words: a shared run only counts when it carries CONTENT words
// ("in the middle of the" is everyone's English, not a copy).
const STOP = new Set(('a an the of to in on at for from by with and or but if as is are was were be been being it its this that these those ' +
  'he she they we you i me him her them us my your his our their there here who whom which what when where how not no do does did ' +
  'have has had can could will would should may might must so than then too very just all any some each one up out into over after before about').split(' '));
const MIN_CONTENT = 3;
const shingles = (w: string[], n: number) => {
  const out: string[] = [];
  for (let i = 0; i + n <= w.length; i++) {
    const run = w.slice(i, i + n);
    if (run.filter(x => !STOP.has(x)).length >= MIN_CONTENT) out.push(run.join(' '));
  }
  return out;
};
function longestRun(a: string[], b: string[]): number {
  let best = 0;
  const prev = new Array(b.length + 1).fill(0);
  for (let i = 1; i <= a.length; i++) {
    let diag = 0;
    for (let j = 1; j <= b.length; j++) {
      const tmp = prev[j];
      prev[j] = a[i - 1] === b[j - 1] ? diag + 1 : 0;
      if (prev[j] > best) best = prev[j];
      diag = tmp;
    }
  }
  return best;
}
const jaccard = (a: string[], b: string[]) => {
  const A = new Set(a), B = new Set(b);
  const inter = [...A].filter(x => B.has(x)).length;
  return A.size + B.size === 0 ? 0 : inter / (A.size + B.size - inter);
};

function readRows(): Row[] {
  const rows: Row[] = [];
  const add = (file: string, where: string) => {
    const [head, ...recs] = parseCsv(readFileSync(join(ROOT, file), 'utf8'));
    const col = (n: string) => head.indexOf(n);
    for (const r of recs) {
      if (r.length < head.length) continue;
      rows.push({ senseId: `s${r[col('id')]}`, lemma: r[col('lemma')], gloss: r[col('gloss')], example: r[col('example')], where });
    }
  };
  add('content/core/senses.csv', 'core');
  const staging = join(ROOT, 'content/staging');
  if (existsSync(staging)) {
    for (const b of readdirSync(staging).sort()) {
      if (existsSync(join(staging, b, 'core.csv'))) add(`content/staging/${b}/core.csv`, `staging:${b}`);
    }
  }
  return rows;
}

function readCorpus(): { byLemma: Map<string, string[]>; defs: string[]; examples: string[] } | null {
  const path = join(ROOT, CORPUS);
  if (!existsSync(path)) return null;
  const gz = readFileSync(path);
  const sha = createHash('sha256').update(gz).digest('hex');
  if (sha !== CORPUS_SHA256) throw new Error(`${CORPUS}: sha256 ${sha} is not the registered ${CORPUS_SHA256}`);
  const xml = gunzipSync(gz, { maxOutputLength: 512 * 1024 * 1024 }).toString('utf8');
  const entryLemma = new Map<string, string>();
  for (const m of xml.matchAll(/<LexicalEntry id="([^"]+)"[^>]*>\s*<Lemma writtenForm="([^"]+)"/g)) entryLemma.set(m[1], decode(m[2]).toLowerCase());
  const byLemma = new Map<string, string[]>();
  const defs: string[] = [];
  const examples: string[] = [];
  for (const m of xml.matchAll(/<Synset id="[^"]+"[^>]*members="([^"]*)"[^>]*>([\s\S]*?)<\/Synset>/g)) {
    const body = m[2];
    const synDefs = [...body.matchAll(/<Definition>([\s\S]*?)<\/Definition>/g)].map(x => decode(x[1]));
    for (const x of body.matchAll(/<Example>([\s\S]*?)<\/Example>/g)) examples.push(decode(x[1]));
    defs.push(...synDefs);
    for (const member of m[1].split(/\s+/)) {
      const lemma = entryLemma.get(member);
      if (!lemma) continue;
      const list = byLemma.get(lemma) ?? [];
      list.push(...synDefs);
      byLemma.set(lemma, list);
    }
  }
  return { byLemma, defs, examples };
}

interface Flag { senseId: string; lemma: string; where: string; check: string; text: string; match: string; run: number; jaccard?: number }

function main() {
  const outIdx = process.argv.indexOf('--out');
  const out = outIdx > 0 ? process.argv[outIdx + 1] : null;
  if (outIdx > 0) {
    if (!out || out.startsWith('--')) { console.error('❌ --out needs a file path'); process.exit(2); }
    // The parent directory is resolved through symlinks so a link cannot lead into content/.
    const dir = resolve(dirname(out));
    const target = join(existsSync(dir) ? realpathSync(dir) : dir, basename(out));
    const rel = relative(join(realpathSync(ROOT), 'content'), target);
    if (rel === '' || (!rel.startsWith('..') && !isAbsolute(rel))) { console.error(`❌ --out ${out} is inside content/; this script never writes there`); process.exit(2); }
  }
  const corpus = readCorpus();
  if (!corpus) {
    console.error(`❌ NOT RUN: ${CORPUS} is missing (npm run sources:fetch -- oewn-2026). No originality claim can be made.`);
    process.exit(2);
  }
  const rows = readRows();
  const flags: Flag[] = [];

  const index = (texts: string[]) => {
    const map = new Map<string, number>();
    texts.forEach((t, i) => { for (const s of shingles(words(t), SHINGLE)) if (!map.has(s)) map.set(s, i); });
    return map;
  };
  const defIndex = index(corpus.defs);
  const exIndex = index(corpus.examples);

  for (const r of rows) {
    const g = words(r.gloss);
    if (g.length) {
      let best: { run: number; j: number; def: string } | null = null;
      for (const d of corpus.byLemma.get(r.lemma.toLowerCase()) ?? []) {
        const dw = words(d);
        const run = longestRun(g, dw), j = jaccard(g, dw);
        if (!best || run > best.run || (run === best.run && j > best.j)) best = { run, j, def: d };
      }
      if (best && (best.run >= SAME_LEMMA_RUN || best.j >= SAME_LEMMA_JACCARD)) {
        flags.push({ senseId: r.senseId, lemma: r.lemma, where: r.where, check: 'gloss~same-lemma-definition', text: r.gloss, match: best.def, run: best.run, jaccard: Number(best.j.toFixed(2)) });
      } else {
        const hit = shingles(g, SHINGLE).find(s => defIndex.has(s));
        if (hit) {
          const d = corpus.defs[defIndex.get(hit)!];
          flags.push({ senseId: r.senseId, lemma: r.lemma, where: r.where, check: 'gloss~any-definition', text: r.gloss, match: d, run: longestRun(g, words(d)) });
        }
      }
    }
    const e = words(r.example);
    const hit = shingles(e, SHINGLE).find(s => exIndex.has(s));
    if (hit) {
      const x = corpus.examples[exIndex.get(hit)!];
      flags.push({ senseId: r.senseId, lemma: r.lemma, where: r.where, check: 'example~oewn-example', text: r.example, match: x, run: longestRun(e, words(x)) });
    }
  }

  // Internal duplicates
  const byGloss = new Map<string, Row[]>();
  for (const r of rows) if (r.gloss.trim()) {
    const k = words(r.gloss).join(' ');
    byGloss.set(k, [...(byGloss.get(k) ?? []), r]);
  }
  for (const group of byGloss.values()) if (group.length > 1) {
    for (const r of group) flags.push({ senseId: r.senseId, lemma: r.lemma, where: r.where, check: 'internal:same-gloss', text: r.gloss, match: group.filter(x => x !== r).map(x => `${x.senseId} ${x.lemma}`).join('; '), run: 0 });
  }
  const seen = new Map<string, Row>();
  for (const r of rows) {
    for (const s of shingles(words(r.example), 6)) {
      const other = seen.get(s);
      if (other && other.senseId !== r.senseId) {
        flags.push({ senseId: r.senseId, lemma: r.lemma, where: r.where, check: 'internal:example-overlap', text: r.example, match: `${other.senseId} ${other.lemma}: ${other.example}`, run: longestRun(words(r.example), words(other.example)) });
        break;
      }
      if (!other) seen.set(s, r);
    }
  }

  const counts: Record<string, number> = {};
  for (const f of flags) counts[f.check] = (counts[f.check] ?? 0) + 1;
  const glossed = rows.filter(r => r.gloss.trim()).length;
  console.log(`Corpus: OEWN 2026 (${corpus.defs.length} definitions, ${corpus.examples.length} examples, ${corpus.byLemma.size} lemmas)`);
  console.log(`Checked: ${rows.length} rows (${glossed} with a gloss)`);
  console.log(`Flags (leads for review, not verdicts): ${JSON.stringify(counts)}`);
  for (const f of flags.slice(0, 60)) console.log(`  ${f.senseId} ${f.lemma} [${f.where}] ${f.check} run=${f.run}${f.jaccard !== undefined ? ` j=${f.jaccard}` : ''}\n      ours:  ${f.text}\n      match: ${f.match}`);
  if (flags.length > 60) console.log(`  … ${flags.length - 60} more (use --out)`);
  console.log('\nLimits: OEWN only. Commercial learner dictionaries are not compared; no flag ≠ original.');
  if (out) writeFileSync(out, JSON.stringify({ corpus: 'oewn-2026', sha256: CORPUS_SHA256, rows: rows.length, glossed, counts, flags }, null, 2) + '\n');
}

main();
