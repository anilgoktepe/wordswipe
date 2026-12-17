/**
 * scripts/staging.ts
 *
 * Staging batches for new core senses (Phase 3B.0).  Logic:
 * scripts/lib/staging.ts.  A batch lives in content/staging/<batchId>/ and is
 * never read by the app; promotion into content/core/ is a separate,
 * reviewed step (scripts/lib/versioning.ts).  No network, no AI.
 *
 *   npm run staging:new -- <batchId> --from-candidates N
 *       the next N flashcard-ready candidates from a selection source
 *       (npm run select:candidates shows them); reserves N ids in the ledger
 *   npm run staging:new -- <batchId> --lemmas mother,light:verb
 *       an explicit list; lemma:pos for a second sense of an active word
 *   npm run staging:validate [-- <batchId>]
 *       one batch, or every batch under content/staging/
 *
 * staging:new refuses an existing batch folder and never overwrites a file.
 * The ledger is written first.  If the batch folder was never created, running
 * the same command again reuses the same ids (allocation is idempotent per
 * batch and candidate set).  If the folder was created but a file write failed,
 * the rerun is refused because the folder exists: remove the partial folder by
 * hand, then rerun.
 */

import * as fs from 'fs';
import * as path from 'path';

import { CORE_PATHS, EDITORIAL } from './lib/coreContent';
import { isBatchId, serializeLedger } from './lib/idLedger';
import {
  activePackLangs, batchDir, loadRepo, newBatch, readBatch, validateBatch, writeBatch, type Pick,
} from './lib/staging';
import { candidateKeyOf, extractCandidates, loadEngineInput, STAGING_DIR } from './lib/vocabEngine';

const ROOT = path.join(__dirname, '..');

function fail(msg: string): never {
  console.error(`\n❌ ${msg}\n`);
  process.exit(1);
}

function parseArgs(argv: string[]) {
  const [cmd, ...rest] = argv;
  const opts = { cmd, batchId: null as string | null, from: null as number | null, lemmas: null as string | null, root: ROOT };
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i];
    const value = () => { const v = rest[++i]; if (v === undefined) fail(`${a} needs a value`); return v; };
    if (a === '--from-candidates') { const n = Number(value()); if (!Number.isInteger(n) || n < 1) fail('--from-candidates must be a positive integer'); opts.from = n; }
    else if (a === '--lemmas') opts.lemmas = value();
    else if (a === '--root') opts.root = path.resolve(value());
    else if (a.startsWith('--')) fail(`unknown argument ${a}`);
    else if (opts.batchId === null) opts.batchId = a;
    else fail(`unexpected argument ${a}`);
  }
  return opts;
}

function picksFromCandidates(root: string, n: number, selection: ReadonlySet<string>): Pick[] {
  const loaded = loadEngineInput(root);
  if (loaded.errors.length) fail(`cannot read the sources:\n   ${loaded.errors.join('\n   ')}`);
  return extractCandidates(loaded.input).candidates
    .filter(c => c.class === 'flashcard-ready' && selection.has(c.sourceId))
    .slice(0, n)
    .map(c => ({ candidateKey: candidateKeyOf(c), lemma: c.displayForm, pos: '', sourceId: c.sourceId, sourceRank: String(c.sourceRank) }));
}

/** A lemma found in a selection source keeps that source and rank; anything else is editorial. */
function picksFromLemmas(root: string, list: string, selection: ReadonlySet<string>): Pick[] {
  const loaded = loadEngineInput(root);
  if (loaded.errors.length) fail(`cannot read the sources:\n   ${loaded.errors.join('\n   ')}`);
  const cands = extractCandidates(loaded.input).candidates;
  return list.split(',').map(s => s.trim()).filter(Boolean).map(item => {
    const [lemma, pos = ''] = item.split(':');
    const c = cands.find(x => x.lemma === lemma.toLowerCase() && selection.has(x.sourceId));
    return c
      ? { candidateKey: `${candidateKeyOf(c)}${pos ? `:${pos}` : ''}`, lemma, pos, sourceId: c.sourceId, sourceRank: String(c.sourceRank) }
      : { candidateKey: `${EDITORIAL}:${lemma.toLowerCase()}${pos ? `:${pos}` : ''}`, lemma, pos, sourceId: EDITORIAL, sourceRank: '' };
  });
}

function cmdNew(opts: ReturnType<typeof parseArgs>): void {
  const { batchId, root } = opts;
  if (!batchId) fail('usage: staging:new -- <batchId> --from-candidates N | --lemmas a,b:pos');
  if (!isBatchId(batchId)) fail(`batch id ${JSON.stringify(batchId)} must match [a-z0-9][a-z0-9._-]*`);
  if ((opts.from === null) === (opts.lemmas === null)) fail('give exactly one of --from-candidates N / --lemmas a,b:pos');
  if (fs.existsSync(batchDir(root, batchId))) fail(`${STAGING_DIR}/${batchId} already exists; a batch is never overwritten — use a new batch id`);
  const repo = loadRepo(root);
  if (repo.errors.length) fail(repo.errors.join('\n   '));
  const selection = new Set(repo.registry.filter(e => e.use === 'selection').map(e => e.id));
  const picks = opts.from !== null ? picksFromCandidates(root, opts.from, selection) : picksFromLemmas(root, opts.lemmas!, selection);
  if (picks.length === 0) fail('no candidates left to stage');
  if (opts.from !== null && picks.length < opts.from) console.log(`  note: only ${picks.length} candidate(s) left`);

  let batch;
  try {
    batch = newBatch({
      batchId, createdAt: new Date().toISOString(), coreVersion: repo.coreVersion, registry: repo.registry, ledger: repo.ledger,
      activeCoreRows: repo.activeCoreRows, picks, langs: activePackLangs(root),
    });
  } catch (e) { fail(e instanceof Error ? e.message : String(e)); }

  fs.writeFileSync(path.join(root, CORE_PATHS.ledgerCsv), serializeLedger(batch.ledger));
  const files = writeBatch(root, batch);
  const ids = batch.coreRows.map(r => Number(r.id));
  console.log(`\n✅ ${batchId}: reserved ids ${ids[0]}..${ids[ids.length - 1]} (${ids.length}) in ${CORE_PATHS.ledgerCsv}`);
  for (const r of batch.coreRows) console.log(`   s${r.id}  ${r.lemma}${r.pos ? ` (${r.pos})` : ''}  ${r.sourceId}${r.sourceRank ? `#${r.sourceRank}` : ''}`);
  for (const f of files) console.log(`   wrote ${path.relative(root, f)}`);
  console.log(`\n   Next: fill content, set rows to generated, then npm run staging:validate -- ${batchId}\n`);
}

function cmdValidate(opts: ReturnType<typeof parseArgs>): void {
  const { root } = opts;
  const dir = path.join(root, STAGING_DIR);
  const ids = opts.batchId ? [opts.batchId] : fs.existsSync(dir) ? fs.readdirSync(dir).filter(d => fs.statSync(path.join(dir, d)).isDirectory()).sort() : [];
  if (ids.length === 0) { console.log(`\n  No batches under ${STAGING_DIR}/.\n`); return; }
  for (const batchId of ids) if (!isBatchId(batchId)) fail(`batch id ${JSON.stringify(batchId)} must match [a-z0-9][a-z0-9._-]*`);
  const repo = loadRepo(root);
  if (repo.errors.length) fail(repo.errors.join('\n   '));
  let failed = 0;
  for (const batchId of ids) {
    if (!fs.existsSync(batchDir(root, batchId))) fail(`${STAGING_DIR}/${batchId} does not exist`);
    const r = validateBatch({ batchId, ...readBatch(root, batchId), ...repo });
    const states = Object.entries(r.stats.byState).map(([k, v]) => `${k} ${v}`).join(', ') || '-';
    const coverage = Object.entries(r.stats.coverage).map(([k, v]) => `${k} ${(v * 100).toFixed(0)}%`).join(', ') || '-';
    console.log(`\n${r.errors.length ? '❌' : '✅'} ${batchId}: ${r.stats.rows} row(s) [${states}], meanings ${coverage}, ${r.errors.length} error(s), ${r.warnings.length} warning(s)`);
    for (const [mark, list] of [['✗', r.errors], ['⚠', r.warnings]] as const) {
      const shown = new Map<string, number>();
      for (const i of list) {
        const n = (shown.get(i.code) ?? 0) + 1;
        shown.set(i.code, n);
        if (n <= 10) console.log(`   ${mark} ${i.code}${i.senseId ? ` ${i.senseId}` : ''}: ${i.message}`);
        else if (n === 11) console.log(`   ${mark} ${i.code}: … more`);
      }
    }
    if (r.errors.length) failed++;
  }
  console.log('');
  if (failed) process.exit(1);
}

const opts = parseArgs(process.argv.slice(2));
if (opts.cmd === 'new') cmdNew(opts);
else if (opts.cmd === 'validate') cmdValidate(opts);
else fail('usage: staging.ts new <batchId> --from-candidates N | --lemmas a,b:pos  ·  staging.ts validate [batchId]');
