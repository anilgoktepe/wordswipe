/**
 * External source registry CLI (content/sources/sources.json).
 *
 *   npm run sources:verify [-- --require-cache] [-- --registry <file>]
 *       repo files must exist and match sha256 + size; cache files are checked
 *       when present ("not fetched" otherwise, an error with --require-cache).
 *       Exit 1 on any schema error or mismatch.
 *   npm run sources:fetch -- <id>
 *       cache sources only: download to a temp file, verify, then rename into
 *       place.  Refuses a mismatch and never overwrites a different file.
 *       https only (redirects too); the body is capped at the registered size.
 *   npm run sources:attributions
 *       writes src/data/attributions.generated.ts from shipped entries.
 *
 * Logic lives in scripts/lib/sourceRegistry.ts; this file does the I/O.
 */

import * as fs from 'fs';
import * as path from 'path';
import {
  checkBytes, contentLengthProblem, parseRegistry, planFetch, redirectTarget, renderAttributions, verifyEntry, BodyCap, CACHE_DIR, type SourceEntry,
} from './lib/sourceRegistry';

const MAX_REDIRECTS = 5;

const ROOT = path.join(__dirname, '..');
const args = process.argv.slice(2);
const command = args[0];
const flag = (name: string) => args.includes(name);
const option = (name: string) => { const i = args.indexOf(name); return i === -1 ? undefined : args[i + 1]; };

function load(): SourceEntry[] {
  const file = option('--registry') ?? path.join(ROOT, 'content', 'sources', 'sources.json');
  const { entries, errors } = parseRegistry(fs.readFileSync(file, 'utf8'));
  if (errors.length) {
    console.error(`❌ ${path.relative(ROOT, file) || file}: ${errors.length} schema error(s)`);
    for (const e of errors) console.error(`   ${e}`);
    process.exit(1);
  }
  return entries;
}

const readIfExists = (rel: string): Buffer | null => {
  const p = path.join(ROOT, rel);
  return fs.existsSync(p) ? fs.readFileSync(p) : null;
};

function verify(): void {
  let failed = 0;
  for (const e of load()) {
    const r = verifyEntry(e, e.file ? readIfExists(e.file) : null, { requireCache: flag('--require-cache') });
    console.log(`${r.level === 'ok' ? '✅' : r.level === 'info' ? 'ℹ️ ' : '❌'} ${r.message}`);
    if (r.level === 'error') failed++;
  }
  console.log(failed ? `\n❌ ${failed} source(s) failed verification.` : '\n✅ Source registry verified.');
  process.exit(failed ? 1 : 0);
}

async function fetchSource(id: string | undefined): Promise<void> {
  const entry = load().find(e => e.id === id);
  if (!entry) { console.error(`❌ unknown source id ${JSON.stringify(id)}`); process.exit(1); }
  const target = path.resolve(ROOT, entry.file ?? '');
  if (!target.startsWith(path.resolve(ROOT, CACHE_DIR) + path.sep)) { console.error(`❌ ${entry.id}: ${entry.file} is not under ${CACHE_DIR}`); process.exit(1); }
  const plan = planFetch(entry, entry.file ? readIfExists(entry.file) : null);
  console.log(plan.message);
  if (plan.action === 'refuse') process.exit(1);
  if (plan.action === 'present') process.exit(0);

  fs.mkdirSync(path.dirname(target), { recursive: true });
  const tmp = `${target}.tmp-${process.pid}`;
  try {
    const abort = new AbortController();
    let url = redirectTarget(entry.fileUrl!, entry.fileUrl!);
    let res = await fetch(url, { redirect: 'manual', signal: abort.signal });
    for (let hops = 0; res.status >= 300 && res.status < 400; hops++) {
      if (hops >= MAX_REDIRECTS) throw new Error(`more than ${MAX_REDIRECTS} redirects`);
      url = redirectTarget(url, res.headers.get('location'));
      res = await fetch(url, { redirect: 'manual', signal: abort.signal });
    }
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const tooBig = contentLengthProblem(entry, res.headers.get('content-length'));
    if (tooBig) { abort.abort(); throw new Error(tooBig); }
    const cap = new BodyCap(entry.bytes!);
    try {
      if (res.body) for await (const chunk of res.body) cap.push(chunk);
    } catch (e) { abort.abort(); throw e; }
    const buf = cap.buffer();
    fs.writeFileSync(tmp, buf, { flag: 'wx' });
    const diff = checkBytes(entry, buf);
    if (diff) throw new Error(`downloaded file does not match the registry (${diff})`);
    if (fs.existsSync(target)) throw new Error(`${entry.file} appeared during the download; refusing to overwrite it`);
    fs.renameSync(tmp, target);
    console.log(`✅ ${entry.id}: ${entry.file} fetched and verified (${buf.length} bytes)`);
  } catch (err) {
    fs.rmSync(tmp, { force: true });
    console.error(`❌ ${entry.id}: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  }
}

function attributions(): void {
  const out = path.join(ROOT, 'src', 'data', 'attributions.generated.ts');
  fs.writeFileSync(out, renderAttributions(load()));
  console.log(`✅ wrote ${path.relative(ROOT, out)}`);
}

if (command === 'verify') verify();
else if (command === 'fetch') void fetchSource(args[1]);
else if (command === 'attributions') attributions();
else {
  console.error('usage: tsx scripts/sources.ts verify [--require-cache] [--registry <file>] | fetch <id> | attributions');
  process.exit(1);
}
