/**
 * Generate the runtime pack module from one authoring directory.
 *
 *   npm run pack:generate -- content/packs/<lang>            writes src/content/packs/<lang>.generated.ts
 *   npm run pack:generate -- content/packs/<lang> --check    exits 1 if that file differs or is missing; never writes
 *   npm run pack:generate -- --all [--check]                  every generatable real pack (CI)
 *
 * --all finds the packs itself: every folder of content/packs/ except `_…`
 * fixtures and the built-in tr (its runtime module is the hand-kept
 * src/content/packs/tr.ts).  A folder that is not a language name, a symlink
 * or a folder without meta.json is an error, and so is a
 * src/content/packs/*.generated.ts with no authoring folder (an orphan).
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
import { isRealPackFolder } from './lib/packHistory';

const USAGE = 'usage: npm run pack:generate -- content/packs/<lang> [--check]  |  npm run pack:generate -- --all [--check]';
/** Packs with a hand-kept runtime module instead of a generated one. */
const BUILT_IN_PACKS: readonly string[] = ['tr'];

function fail(msg: string): never {
  console.error(`\n❌ ${msg}\n`);
  process.exit(1);
}

let dir: string | null = null;
let check = false;
let all = false;
let root = path.join(__dirname, '..');
const args = process.argv.slice(2);
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (a === '--check') check = true;
  else if (a === '--all') all = true;
  else if (a === '--root') { const v = args[++i]; if (v === undefined) fail('--root needs a value'); root = path.resolve(v); }
  else if (a.startsWith('--')) fail(`unknown argument ${a}\n${USAGE}`);
  else if (dir === null) dir = a;
  else fail(`unexpected argument ${a}\n${USAGE}`);
}
if (all === (dir !== null)) fail(USAGE);

const coreOrder = coreCsvOrder(fs.readFileSync(path.join(__dirname, '..', CORE_SENSES_CSV), 'utf8'));
const packsOut = path.join(root, 'src', 'content', 'packs');

/** Generates or checks one pack; returns the module file name, or an error message. */
function one(absDir: string): { file?: string; error?: string } {
  let files: ReturnType<typeof loadPackDir>;
  try { files = loadPackDir(absDir); } catch (e) { return { error: e instanceof Error ? e.message : String(e) }; }
  const sourceDir = path.relative(root, absDir).split(path.sep).join('/');
  const result = generatePackModule(files.metaText, files.csvText, sourceDir, undefined, absDir, coreOrder);
  if (!result.ok) {
    const lines = result.errors.slice(0, 30).map(i => `   ✗ ${i.code}${i.senseId ? ` ${i.senseId}` : ''}: ${i.message}`);
    if (result.errors.length > 30) lines.push(`   … ${result.errors.length - 30} more`);
    return { error: `${sourceDir}: not generated; ${result.errors.length} error(s)\n${lines.join('\n')}` };
  }
  const out = path.join(packsOut, result.file);
  const rel = path.relative(root, out).split(path.sep).join('/');
  if (check) {
    if (!fs.existsSync(out)) return { error: `${rel} is missing; run: npm run pack:generate -- ${sourceDir}` };
    if (fs.readFileSync(out, 'utf8') !== result.source) return { error: `${rel} differs from what ${sourceDir} generates; run: npm run pack:generate -- ${sourceDir}` };
    console.log(`✅ ${rel} is up to date with ${sourceDir}`);
  } else {
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, result.source);
    console.log(`✅ wrote ${rel} (${result.constName}) from ${sourceDir}`);
  }
  return { file: result.file };
}

if (dir !== null) {
  const r = one(path.resolve(dir));
  if (r.error) fail(r.error);
  process.exit(0);
}

// --all
const errors: string[] = [];
const packsDir = path.join(root, 'content', 'packs');
const langs: string[] = [];
for (const e of fs.existsSync(packsDir) ? fs.readdirSync(packsDir, { withFileTypes: true }) : []) {
  if (e.isFile() || e.name.startsWith('_')) continue;
  if (!e.isDirectory() || !isRealPackFolder(e.name)) { errors.push(`content/packs/${e.name}: not a language folder (symlink or name); rename it, or start it with _ for a fixture`); continue; }
  if (BUILT_IN_PACKS.includes(e.name)) continue;
  if (!fs.existsSync(path.join(packsDir, e.name, 'meta.json'))) { errors.push(`content/packs/${e.name}: no meta.json`); continue; }
  langs.push(e.name);
}
const made = new Set<string>();
for (const lang of langs.sort()) {
  const r = one(path.join(packsDir, lang));
  if (r.error) errors.push(r.error);
  if (r.file) made.add(r.file);
}
const expected = new Set(langs.map(l => `${l}.generated.ts`));
for (const f of fs.existsSync(packsOut) ? fs.readdirSync(packsOut).filter(f => f.endsWith('.generated.ts')).sort() : []) {
  if (!expected.has(f)) errors.push(`src/content/packs/${f} has no authoring pack in content/packs/ (an orphan module); delete it or restore its pack`);
}
if (errors.length) {
  console.error(`\n❌ pack:generate --all${check ? ' --check' : ''}: ${errors.length} problem(s)`);
  for (const e of errors) console.error(`   ✗ ${e}`);
  console.error('');
  process.exit(1);
}
console.log(`\n✅ pack:generate --all${check ? ' --check' : ''}: ${langs.length} pack(s) (${langs.join(', ') || 'none'})\n`);
