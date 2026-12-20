/**
 * Generate the runtime pack module from one authoring directory.
 *
 *   npm run pack:generate -- content/packs/<lang>            writes src/content/packs/<lang>.generated.ts
 *   npm run pack:generate -- content/packs/<lang> --check    exits 1 if that file differs or is missing; never writes
 *
 * Refuses (exit 1, nothing written) on any check error, a stale coreVersion,
 * a core sense without a meaning, or a fixture pack.  The file name is
 * meta.lang as it is (es.generated.ts, pt-BR.generated.ts); the export is
 * <LANG>_PACK (ES_PACK, PT_BR_PACK).  The output is deterministic and is never
 * imported by app code: tests and the QA lab register it with allowUnreleased.
 * The authoring files are only read.  --root is for tests (a temp tree).
 * Logic: generatePackModule in scripts/lib/packPipeline.ts.
 */

import * as fs from 'fs';
import * as path from 'path';

import { CORE_SENSES_CSV, coreCsvOrder, generatePackModule, loadPackDir } from './lib/packPipeline';

const USAGE = 'usage: npm run pack:generate -- content/packs/<lang> [--check]';

function fail(msg: string): never {
  console.error(`\n❌ ${msg}\n`);
  process.exit(1);
}

let dir: string | null = null;
let check = false;
let root = path.join(__dirname, '..');
const args = process.argv.slice(2);
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (a === '--check') check = true;
  else if (a === '--root') { const v = args[++i]; if (v === undefined) fail('--root needs a value'); root = path.resolve(v); }
  else if (a.startsWith('--')) fail(`unknown argument ${a}\n${USAGE}`);
  else if (dir === null) dir = a;
  else fail(`unexpected argument ${a}\n${USAGE}`);
}
if (dir === null) fail(USAGE);

const absDir = path.resolve(dir);
let files: ReturnType<typeof loadPackDir>;
try { files = loadPackDir(absDir); } catch (e) { fail(e instanceof Error ? e.message : String(e)); }

const sourceDir = path.relative(root, absDir).split(path.sep).join('/');
const coreOrder = coreCsvOrder(fs.readFileSync(path.join(__dirname, '..', CORE_SENSES_CSV), 'utf8'));
const result = generatePackModule(files.metaText, files.csvText, sourceDir, undefined, absDir, coreOrder);
if (!result.ok) {
  console.error(`\n❌ ${sourceDir}: not generated; ${result.errors.length} error(s)`);
  for (const i of result.errors.slice(0, 30)) console.error(`   ✗ ${i.code}${i.senseId ? ` ${i.senseId}` : ''}: ${i.message}`);
  if (result.errors.length > 30) console.error(`   … ${result.errors.length - 30} more`);
  console.error('');
  process.exit(1);
}

const out = path.join(root, 'src', 'content', 'packs', result.file);
const rel = path.relative(root, out).split(path.sep).join('/');
if (check) {
  if (!fs.existsSync(out)) fail(`${rel} is missing; run: npm run pack:generate -- ${sourceDir}`);
  if (fs.readFileSync(out, 'utf8') !== result.source) fail(`${rel} differs from what ${sourceDir} generates; run: npm run pack:generate -- ${sourceDir}`);
  console.log(`\n✅ ${rel} is up to date with ${sourceDir}\n`);
} else {
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, result.source);
  console.log(`\n✅ wrote ${rel} (${result.constName}) from ${sourceDir}\n`);
}
