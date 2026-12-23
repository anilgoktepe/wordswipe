/**
 * scripts/sort-pack.ts
 *
 *   npm run pack:sort -- content/packs/<lang> [--check]
 *
 * Puts the rows of <dir>/senses.csv into the English core's canonical order
 * (content/core/senses.csv).  Row order only: every field of every senseId is
 * verified unchanged, and a file that is not in canonical CSV form, has a
 * duplicate or a sense the core does not know is refused (exit 1, nothing
 * written).  --check writes nothing and exits 1 when the order is not
 * canonical.  meta.json, change logs and review sheets are never touched.
 */

import * as fs from 'fs';
import * as path from 'path';

import { CORE_SENSES_CSV, coreCsvOrder, sortPackCsv } from './lib/packPipeline';

const USAGE = 'usage: npm run pack:sort -- content/packs/<lang> [--check]';
function fail(msg: string): never {
  console.error(`\n❌ ${msg}\n`);
  process.exit(1);
}

let dir: string | null = null;
let check = false;
for (const a of process.argv.slice(2)) {
  if (a === '--check') check = true;
  else if (a.startsWith('-')) fail(`unknown argument ${a}\n${USAGE}`);
  else if (dir === null) dir = a;
  else fail(`unexpected argument ${a}\n${USAGE}`);
}
if (dir === null) fail(USAGE);

const file = path.join(path.resolve(dir), 'senses.csv');
let text: string;
try { text = fs.readFileSync(file, 'utf8'); } catch { fail(`${file} cannot be read`); }
const r = sortPackCsv(text, coreCsvOrder(fs.readFileSync(path.join(__dirname, '..', CORE_SENSES_CSV), 'utf8')));
if (r.csv === null) fail(`${dir}: not reordered\n   ${r.problems.slice(0, 20).join('\n   ')}`);
if (check) {
  if (r.changed) fail(`${dir}/senses.csv is not in core order (${r.moved} row(s) would move); run: npm run pack:sort -- ${dir}`);
  console.log(`\n✅ ${dir}/senses.csv is in core order\n`);
} else if (!r.changed) {
  console.log(`\n✅ ${dir}/senses.csv already in core order; nothing written\n`);
} else {
  fs.writeFileSync(file, r.csv);
  console.log(`\n✅ ${dir}/senses.csv: ${r.moved} row(s) moved into core order; every field of every senseId verified unchanged\n`);
}
