/**
 * scripts/select-vocab-candidates.ts
 *
 * Candidate report over the registered source lists (Phase 3B.0).  Logic:
 * scripts/lib/vocabEngine.ts.  Reads content/sources/ (hash-checked against
 * sources.json), content/core/senses.csv and content/staging/<batch>/core.csv;
 * the optional CEFR-J cache is attached as a reference only.  Writes nothing
 * unless --out is given.  No network, no AI.
 *
 *   npm run select:candidates                         summary + next 50 flashcard-ready
 *   npm run select:candidates -- --limit 200          summary + next 200
 *   npm run select:candidates -- --class context-candidate --limit 40
 *   npm run select:candidates -- --csv  --out /tmp/candidates.csv   every candidate
 *   npm run select:candidates -- --json --out /tmp/candidates.json  every candidate + summary
 *
 * Next step: npm run staging:new -- <batchId> --from-candidates N
 */

import * as fs from 'fs';
import * as path from 'path';

import { CLASSES, CSV_COLUMNS, candidatesToRecords, extractCandidates, formatSummary, loadEngineInput, type CandidateClass } from './lib/vocabEngine';
import { CORE_PATHS } from './lib/coreContent';
import { toCsv } from './lib/packPipeline';
import { parseRegistry } from './lib/sourceRegistry';

const ROOT = path.join(__dirname, '..');

function fail(msg: string): never {
  console.error(`\n❌ ${msg}\n`);
  process.exit(1);
}

function parseArgs(argv: string[]) {
  const opts = { limit: 50, format: null as 'json' | 'csv' | null, out: null as string | null, cls: 'flashcard-ready' as CandidateClass, root: ROOT };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const value = () => { const v = argv[++i]; if (v === undefined) fail(`${a} needs a value`); return v; };
    if (a === '--limit') { const n = Number(value()); if (!Number.isInteger(n) || n < 0) fail('--limit must be a non-negative integer'); opts.limit = n; }
    else if (a === '--json' || a === '--csv') { if (opts.format) fail('use one of --json / --csv'); opts.format = a === '--json' ? 'json' : 'csv'; }
    else if (a === '--out') opts.out = value();
    else if (a === '--class') { const c = value(); if (!(CLASSES as readonly string[]).includes(c)) fail(`--class must be one of ${CLASSES.join(' | ')}`); opts.cls = c as CandidateClass; }
    else if (a === '--root') opts.root = path.resolve(value());
    else fail(`unknown argument ${a} (the source lists now come from content/sources/sources.json)`);
  }
  if (opts.format && !opts.out) fail(`--${opts.format} needs --out <path>`);
  if (opts.out && !opts.format) fail('--out needs --json or --csv');
  return opts;
}

const opts = parseArgs(process.argv.slice(2));
const loaded = loadEngineInput(opts.root);
if (loaded.errors.length) fail(`cannot read the sources:\n   ${loaded.errors.join('\n   ')}`);
const result = extractCandidates(loaded.input);

const hr = '─'.repeat(72);
console.log(`\n${hr}\n  WordSwipe — Vocabulary candidates (deterministic, no AI)\n${hr}`);
for (const n of loaded.notes) console.log(`  note: ${n}`);
console.log('');
for (const l of formatSummary(result)) console.log(`  ${l}`);

// staging:new takes only words from a selection source; reference-only lists (NGSL-GR today) wait for licence review
const selection = parseRegistry(fs.readFileSync(path.join(opts.root, CORE_PATHS.sourcesJson), 'utf8')).entries.filter(e => e.use === 'selection').map(e => e.id);
const stageable = result.candidates.filter(c => c.class === 'flashcard-ready' && selection.includes(c.sourceId)).length;
const withStageable = result.summary.coreLemmas + stageable;
console.log(`  Stageable now (selection sources: ${selection.join(', ') || 'none'}): ${stageable} → core + stageable ${withStageable} ${withStageable >= 3000 ? '(reaches 3000)' : `(${3000 - withStageable} short of 3000)`}`);

const shown = result.candidates.filter(c => c.class === opts.cls).slice(0, opts.limit);
if (shown.length) {
  console.log(`\n${hr}\n  Next ${shown.length} ${opts.cls} (source order)\n${hr}`);
  for (const c of shown) {
    const extra = [c.flags.join(','), c.base ? `base ${c.base}` : '', c.cefrRef?.length ? `CEFR-J ref ${c.cefrRef.map(x => `${x.pos}:${x.cefr}`).join(' ')}` : ''].filter(Boolean).join('  ');
    console.log(`  ${c.displayForm.padEnd(18)} ${`${c.sourceId}#${c.sourceRank}`.padEnd(18)} ${c.reason.padEnd(14)} ${extra}`);
  }
}

if (opts.out && opts.format) {
  const text = opts.format === 'json'
    ? `${JSON.stringify({ summary: result.summary, notes: loaded.notes, candidates: result.candidates }, null, 2)}\n`
    : toCsv([[...CSV_COLUMNS], ...candidatesToRecords(result.candidates)]);
  fs.writeFileSync(opts.out, text);
  console.log(`\n  wrote ${result.candidates.length} candidates to ${opts.out}`);
}
console.log('');
