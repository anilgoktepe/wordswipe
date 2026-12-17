/**
 * scripts/ledger-check.ts
 *
 *   npm run ledger:check -- <git-ref>
 *
 * Compares content/core/id-ledger.csv at <git-ref> (CI: the PR base) with the
 * working tree: ids never vanish, states only move forward, batches never
 * change, and the result is a valid ledger (scripts/lib/idLedger.ts
 * compareLedgers).  A ref without a ledger yet is a note, exit 0; a ref that
 * does not resolve is exit 1 (the check could not run).
 */

import * as fs from 'fs';
import * as path from 'path';
import { spawnSync } from 'child_process';

import { CORE_PATHS } from './lib/coreContent';
import { compareLedgers } from './lib/idLedger';

const ROOT = path.join(__dirname, '..');

function fail(msg: string): never {
  console.error(`\n❌ ${msg}\n`);
  process.exit(1);
}

const args = process.argv.slice(2);
if (args.length !== 1 || args[0] === '' || args[0].startsWith('-')) fail('usage: npm run ledger:check -- <git-ref>');
const ref = args[0];

const git = (gitArgs: string[]) => spawnSync('git', gitArgs, { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });

const commit = git(['rev-parse', '--verify', '--quiet', '--end-of-options', `${ref}^{commit}`]);
if (commit.error || commit.status !== 0) fail(`ledger:check: ${JSON.stringify(ref)} is not a commit in this checkout (fetch it first)`);
const sha = commit.stdout.trim();

const exists = git(['cat-file', '-e', `${sha}:${CORE_PATHS.ledgerCsv}`]);
if (exists.error) fail(`ledger:check: git failed: ${exists.error.message}`);
if (exists.status !== 0) {
  console.log(`\n  note: ${CORE_PATHS.ledgerCsv} does not exist at ${ref} (${sha.slice(0, 7)}); nothing to compare.\n`);
  process.exit(0);
}
const before = git(['show', `${sha}:${CORE_PATHS.ledgerCsv}`]);
if (before.error || before.status !== 0) fail(`ledger:check: cannot read ${CORE_PATHS.ledgerCsv} at ${ref}: ${before.stderr || before.error?.message}`);

const errors = compareLedgers(before.stdout, fs.readFileSync(path.join(ROOT, CORE_PATHS.ledgerCsv), 'utf8'));
if (errors.length) {
  console.error(`\n❌ ledger:check against ${ref} (${sha.slice(0, 7)}): ${errors.length} problem(s)`);
  for (const e of errors.slice(0, 50)) console.error(`   ✗ ${e}`);
  if (errors.length > 50) console.error(`   … ${errors.length - 50} more`);
  console.error('');
  process.exit(1);
}
console.log(`\n✅ ledger:check against ${ref} (${sha.slice(0, 7)}): transitions legal, ledger valid.\n`);
