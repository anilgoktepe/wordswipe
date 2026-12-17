/**
 * scripts/ledger-check.ts
 *
 *   npm run ledger:check [-- <git-ref>] [--root <dir>]
 *
 * Compares content/core/id-ledger.csv in the working tree with
 *   • the ledger at the commit pinned in content/core/ledger-baseline.json
 *     (always; its sha256 must equal the pinned value),
 *   • the ledger at <git-ref> (CI: the PR base) when that ref has one; when it
 *     has none, an explicit line says the pinned baseline was used instead,
 *   • and, when <git-ref> pins another baseline, old baseline → new baseline
 *     (the baseline only moves forward).
 * Rules: ids never vanish, states only move forward, batches never change, the
 * result is a valid ledger (scripts/lib/idLedger.ts checkLedgerHistory).  A
 * baseline commit that is not in this checkout, a hash mismatch or a ref that
 * does not resolve is exit 1.  git runs with an argument array, no shell.
 */

import * as fs from 'fs';
import * as path from 'path';
import { spawnSync } from 'child_process';

import { CORE_PATHS } from './lib/coreContent';
import { checkLedgerHistory, parseLedgerBaseline, type LedgerCheckInput } from './lib/idLedger';

function fail(msg: string): never {
  console.error(`\n❌ ${msg}\n`);
  process.exit(1);
}

let root = path.join(__dirname, '..');
let ref: string | null = null;
const args = process.argv.slice(2);
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (a === '--root') { const v = args[++i]; if (!v) fail('--root needs a value'); root = path.resolve(v); }
  else if (a === '' || a.startsWith('-') || ref !== null) fail('usage: npm run ledger:check [-- <git-ref>] [--root <dir>]');
  else ref = a;
}

const git = (gitArgs: string[]) => spawnSync('git', gitArgs, { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });

/** The file at a commit, or null when the commit or the file is not there. */
function showAt(commit: string, file: string): string | null {
  const r = git(['cat-file', '-e', `${commit}:${file}`]);
  if (r.error) fail(`ledger:check: git failed: ${r.error.message}`);
  if (r.status !== 0) return null;
  const s = git(['show', `${commit}:${file}`]);
  if (s.error || s.status !== 0) fail(`ledger:check: cannot read ${file} at ${commit}: ${s.stderr || s.error?.message}`);
  return s.stdout;
}

/** Only a validated 40-hex sha ever reaches git as a revision. */
const ledgerAtPinned = (json: string | null): string | null => {
  const b = parseLedgerBaseline(json).baseline;
  return b ? showAt(b.commit, CORE_PATHS.ledgerCsv) : null;
};

const headBaselineFile = path.join(root, CORE_PATHS.ledgerBaselineJson);
const headBaselineJson = fs.existsSync(headBaselineFile) ? fs.readFileSync(headBaselineFile, 'utf8') : null;
const input: LedgerCheckInput = {
  headLedgerCsv: fs.readFileSync(path.join(root, CORE_PATHS.ledgerCsv), 'utf8'),
  headBaselineJson,
  baselineLedgerCsv: ledgerAtPinned(headBaselineJson),
  base: null,
};

let label = 'the pinned baseline';
if (ref !== null) {
  const commit = git(['rev-parse', '--verify', '--quiet', '--end-of-options', `${ref}^{commit}`]);
  if (commit.error || commit.status !== 0) fail(`ledger:check: ${JSON.stringify(ref)} is not a commit in this checkout (fetch it first)`);
  const sha = commit.stdout.trim();
  const baseBaselineJson = showAt(sha, CORE_PATHS.ledgerBaselineJson);
  const differs = baseBaselineJson !== null && baseBaselineJson.trim() !== (headBaselineJson ?? '').trim();
  input.base = {
    ref: `${ref} (${sha.slice(0, 7)})`,
    ledgerCsv: showAt(sha, CORE_PATHS.ledgerCsv),
    baselineJson: baseBaselineJson,
    baselineLedgerCsv: differs ? ledgerAtPinned(baseBaselineJson) : null,
  };
  label = `${ref} (${sha.slice(0, 7)}) and the pinned baseline`;
} else {
  console.log('\n  note: no base ref given; checking against the pinned baseline only.');
}

const { errors, notes } = checkLedgerHistory(input);
for (const n of notes) console.log(`  note: ${n}`);
if (errors.length) {
  console.error(`\n❌ ledger:check against ${label}: ${errors.length} problem(s)`);
  for (const e of errors.slice(0, 50)) console.error(`   ✗ ${e}`);
  if (errors.length > 50) console.error(`   … ${errors.length - 50} more`);
  console.error('');
  process.exit(1);
}
console.log(`\n✅ ledger:check against ${label}: transitions legal, ledger valid.\n`);
