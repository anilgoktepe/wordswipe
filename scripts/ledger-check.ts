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
 *
 * Then, once the ledger is clean: the pinned baseline commit must be an
 * ancestor of HEAD (a shallow checkout that cannot decide is exit 1), and
 * content/core/senses.csv, core.json and content/packs/tr/senses.csv are
 * compared with the same files at <git-ref> (when it has a core) or at the
 * pinned baseline: an existing sense changes only through
 * content/core/changes/ (scripts/lib/coreContent.ts checkContentHistory).
 * Files that cannot be read at the comparison commit are exit 1, not a skip.
 *
 * Then every real language pack (content/packs/<lang>/, not `_…` fixtures) is
 * compared with the same pack at the first of these commits that has it:
 * <git-ref>, the pack history baseline pinned in
 * content/core/pack-history-baseline.json, the ledger baseline.  A pack none of
 * them has is compared with the commit in HEAD's history that first added it
 * (so it is a first record once, in that commit; an uncommitted new pack is a
 * first record); any later change goes through
 * content/packs/<lang>/changes.csv (scripts/lib/packHistory.ts).  tr rows are
 * covered above through content/core/changes; its meta.json is audited here.
 * The pack baseline is an ancestor of HEAD and, once <git-ref> pins one, only
 * moves forward to a commit that <git-ref> already contains (so a PR cannot
 * pin its own unlogged change).  Pack folders that are symlinks or do not look
 * like a language (and do not start with `_`) are errors, not skipped.
 */

import * as fs from 'fs';
import * as path from 'path';
import { spawnSync } from 'child_process';

import { CHANGE_LOG_DIR, CORE_PATHS, checkContentHistory, parseCoreRows, type ChangeLog } from './lib/coreContent';
import { checkLedgerHistory, parseLedgerBaseline, type LedgerCheckInput } from './lib/idLedger';
import { parseSenseRows } from './lib/packPipeline';
import { CORE_LOGGED_PACKS, PACK_CHANGE_LOG, checkPackHistory, isRealPackFolder, type PackFiles } from './lib/packHistory';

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

const pinnedCommit = parseLedgerBaseline(headBaselineJson).baseline?.commit ?? null;
let historyCommit = pinnedCommit;
let refSha: string | null = null;
let label = 'the pinned baseline';
if (ref !== null) {
  const commit = git(['rev-parse', '--verify', '--quiet', '--end-of-options', `${ref}^{commit}`]);
  if (commit.error || commit.status !== 0) fail(`ledger:check: ${JSON.stringify(ref)} is not a commit in this checkout (fetch it first)`);
  const sha = commit.stdout.trim();
  refSha = sha;
  const baseBaselineJson = showAt(sha, CORE_PATHS.ledgerBaselineJson);
  const differs = baseBaselineJson !== null && baseBaselineJson.trim() !== (headBaselineJson ?? '').trim();
  input.base = {
    ref: `${ref} (${sha.slice(0, 7)})`,
    ledgerCsv: showAt(sha, CORE_PATHS.ledgerCsv),
    baselineJson: baseBaselineJson,
    baselineLedgerCsv: differs ? ledgerAtPinned(baseBaselineJson) : null,
  };
  label = `${ref} (${sha.slice(0, 7)}) and the pinned baseline`;
  if (showAt(sha, CORE_PATHS.coreCsv) !== null) historyCommit = sha;
} else {
  console.log('\n  note: no base ref given; checking against the pinned baseline only.');
}

const { errors, notes } = checkLedgerHistory(input);
for (const n of notes) console.log(`  note: ${n}`);

/** null when the pinned commit is proven to be an ancestor of HEAD. */
function ancestorProblem(commit: string): string | null {
  const r = git(['merge-base', '--is-ancestor', commit, 'HEAD']);
  if (r.error) fail(`ledger:check: git failed: ${r.error.message}`);
  if (r.status === 0) return null;
  if (r.status !== 1) return `ledger-baseline.json: cannot check that ${commit.slice(0, 7)} is an ancestor of HEAD: ${r.stderr.trim()}`;
  const shallow = git(['rev-parse', '--is-shallow-repository']).stdout.trim() === 'true';
  return shallow
    ? `this checkout is shallow, so it cannot be decided whether the pinned baseline ${commit.slice(0, 7)} is an ancestor of HEAD; fetch the full history`
    : `the pinned baseline ${commit.slice(0, 7)} is not an ancestor of HEAD`;
}

function historyProblems(commit: string): string[] {
  const at = (file: string) => {
    const text = showAt(commit, file);
    if (text === null) fail(`ledger:check: ${file} is not readable at ${commit.slice(0, 7)}; the content history cannot be checked (fetch it first)`);
    return text;
  };
  const here = (file: string) => {
    try { return fs.readFileSync(path.join(root, file), 'utf8'); }
    catch { return fail(`ledger:check: cannot read ${file} in the working tree; the content history cannot be checked`); }
  };
  const version = (json: string, where: string) => {
    let v: unknown;
    try { v = JSON.parse(json)?.coreVersion; } catch { /* reported below */ }
    if (typeof v !== 'string' || !/^[A-Za-z0-9._-]+$/.test(v)) fail(`ledger:check: ${CORE_PATHS.coreJson} ${where} has no valid coreVersion`);
    return v;
  };
  const core = (text: string, where: string) => {
    const r = parseCoreRows(text);
    if (r.issues.length) fail(`ledger:check: ${CORE_PATHS.coreCsv} ${where}: ${r.issues[0]}`);
    return r.rows;
  };
  const tr = (text: string, where: string) => {
    const r = parseSenseRows(text);
    if (r.issues.length) fail(`ledger:check: ${CORE_PATHS.trCsv} ${where}: ${r.issues[0].message}`);
    return r.rows;
  };
  const logDir = path.join(root, CHANGE_LOG_DIR);
  const logs: ChangeLog[] = fs.existsSync(logDir)
    ? fs.readdirSync(logDir).filter(f => f.endsWith('.csv')).sort().map(f => ({ coreVersion: f.slice(0, -4), text: fs.readFileSync(path.join(logDir, f), 'utf8') }))
    : [];
  return checkContentHistory(
    { oldCore: core(at(CORE_PATHS.coreCsv), `at ${commit.slice(0, 7)}`), oldTr: tr(at(CORE_PATHS.trCsv), `at ${commit.slice(0, 7)}`), oldVersion: version(at(CORE_PATHS.coreJson), `at ${commit.slice(0, 7)}`) },
    { newCore: core(here(CORE_PATHS.coreCsv), 'in the working tree'), newTr: tr(here(CORE_PATHS.trCsv), 'in the working tree'), newVersion: version(here(CORE_PATHS.coreJson), 'in the working tree') },
    logs,
  );
}

const PACKS_DIR = 'content/packs';
const PACK_BASELINE = 'content/core/pack-history-baseline.json';

/** Real pack folders at a commit (git ls-tree), or in the working tree.  Anything that is neither a pack, a `_…` fixture folder nor a plain file is a problem. */
function packFoldersAt(commit: string | null, problems: string[]): string[] {
  const keep = (name: string, kind: 'dir' | 'file' | 'other') => {
    if (kind === 'file' || name.startsWith('_')) return false;
    if (kind === 'dir' && isRealPackFolder(name)) return true;
    problems.push(`${PACKS_DIR}/${name}${commit ? ` at ${commit.slice(0, 7)}` : ''}: ${kind === 'dir' ? 'not a language folder name' : 'not a plain folder (symlink?)'}; rename it, or start it with _ for a fixture`);
    return false;
  };
  if (commit === null) {
    const abs = path.join(root, PACKS_DIR);
    if (!fs.existsSync(abs)) return [];
    return fs.readdirSync(abs, { withFileTypes: true })
      .filter(e => keep(e.name, e.isDirectory() ? 'dir' : e.isFile() ? 'file' : 'other')).map(e => e.name).sort();
  }
  const r = git(['ls-tree', `${commit}:${PACKS_DIR}`]);
  if (r.error) fail(`ledger:check: git failed: ${r.error.message}`);
  if (r.status !== 0) {
    if (git(['cat-file', '-e', `${commit}:${PACKS_DIR}`]).status === 0) fail(`ledger:check: cannot list ${PACKS_DIR} at ${commit.slice(0, 7)}: ${r.stderr.trim()}`);
    return [];
  }
  return r.stdout.split('\n').filter(Boolean).filter(line => {
    const m = /^(\d+) (\w+) \S+\t(.*)$/.exec(line);
    if (!m) { problems.push(`${PACKS_DIR} at ${commit.slice(0, 7)}: unreadable entry ${JSON.stringify(line)}`); return false; }
    return keep(m[3], m[2] === 'tree' ? 'dir' : m[1] === '120000' ? 'other' : 'file');
  }).map(line => line.split('\t')[1]).sort();
}

/** The pinned pack history baseline (a validated 40-hex sha), or null when there is no file. */
function packBaselineOf(json: string | null, where: string, problems: string[]): string | null {
  if (json === null) return null;
  let c: unknown;
  try { c = JSON.parse(json)?.commit; } catch { /* below */ }
  if (typeof c !== 'string' || !/^[0-9a-f]{40}$/.test(c)) { problems.push(`${PACK_BASELINE} ${where}: commit must be a 40-hex sha`); return null; }
  return c;
}

const isAncestor = (a: string, b: string): boolean | null => {
  const r = git(['merge-base', '--is-ancestor', a, b]);
  if (r.error) fail(`ledger:check: git failed: ${r.error.message}`);
  return r.status === 0 ? true : r.status === 1 ? false : null;
};

/**
 * The oldest commit in HEAD's history that added content/packs/<lang>/meta.json, or null (not committed yet).
 * -m: a merge commit that adds the pack itself counts as its introduction.
 */
function introducedAt(lang: string): string | null {
  const r = git(['log', '-m', '--format=%H', '--diff-filter=A', 'HEAD', '--', `${PACKS_DIR}/${lang}/meta.json`]);
  if (r.error || r.status !== 0) fail(`ledger:check: cannot read the history of ${PACKS_DIR}/${lang}: ${r.stderr || r.error?.message}`);
  const shas = r.stdout.split('\n').filter(l => /^[0-9a-f]{40}$/.test(l));
  return shas.length ? shas[shas.length - 1] : null;
}

function packProblems(refSha: string | null, pinned: string): string[] {
  const out: string[] = [];
  const here = packFoldersAt(null, out);
  const headPin = packBaselineOf(fs.existsSync(path.join(root, PACK_BASELINE)) ? fs.readFileSync(path.join(root, PACK_BASELINE), 'utf8') : null, 'in the working tree', out);
  if (headPin !== null) {
    if (git(['cat-file', '-e', `${headPin}^{commit}`]).status !== 0) out.push(`${PACK_BASELINE}: ${headPin.slice(0, 7)} is not a commit in this checkout (fetch the full history)`);
    else if (isAncestor(headPin, 'HEAD') !== true) out.push(`${PACK_BASELINE}: ${headPin.slice(0, 7)} is not an ancestor of HEAD`);
    if (refSha !== null) {
      const basePin = packBaselineOf(showAt(refSha, PACK_BASELINE), `at ${refSha.slice(0, 7)}`, out);
      if (basePin !== null && basePin !== headPin) {
        if (isAncestor(basePin, headPin) !== true) out.push(`${PACK_BASELINE}: moves from ${basePin.slice(0, 7)} to ${headPin.slice(0, 7)}, which is not forward`);
        else if (isAncestor(headPin, refSha) !== true) out.push(`${PACK_BASELINE}: ${headPin.slice(0, 7)} is not in ${ref}; the pack baseline only moves to a commit the base already has`);
      }
    }
  }
  if (out.length) return out;
  const candidates: { sha: string; where: string; langs: string[] }[] = [];
  const add = (sha: string | null, where: string) => { if (sha !== null && !candidates.some(c => c.sha === sha)) candidates.push({ sha, where, langs: packFoldersAt(sha, out) }); };
  add(refSha, `${ref} (${refSha?.slice(0, 7)})`);
  add(headPin, `the pack history baseline (${headPin?.slice(0, 7)})`);
  add(pinned, `the pinned baseline (${pinned.slice(0, 7)})`);
  for (const c of candidates) for (const lang of c.langs) if (!here.includes(lang)) out.push(`pack ${lang} exists at ${c.where} but was removed from the working tree`);
  for (const lang of here) {
    const rel = (f: string) => `${PACKS_DIR}/${lang}/${f}`;
    const read = (f: string) => { try { return fs.readFileSync(path.join(root, rel(f)), 'utf8'); } catch { return null; } };
    const metaText = read('meta.json'), csvText = read('senses.csv');
    const metaOnly = CORE_LOGGED_PACKS.includes(lang);
    let at: { sha: string; where: string } | undefined = candidates.find(c => c.langs.includes(lang));
    // none of them has it: the commit in HEAD's history that first added it is
    // its first record, and everything since is a change (3B.2.2)
    let introduced = false;
    if (!at) {
      const intro = introducedAt(lang);
      if (intro) { at = { sha: intro, where: `the commit that introduced it (${intro.slice(0, 7)})` }; introduced = true; }
      // committed but no introduction found: fail closed instead of a first record forever
      else if (showAt('HEAD', rel('meta.json')) !== null) { out.push(`${PACKS_DIR}/${lang}: committed at HEAD, but no commit in its history adds meta.json; cannot tell where its history starts`); continue; }
    }
    // tr without meta.json here and at the compared commit: rows are checked above, there is no meta to audit
    if (metaOnly && metaText === null && (!at || showAt(at.sha, rel('meta.json')) === null)) continue;
    if (metaText === null || csvText === null) { out.push(`${PACKS_DIR}/${lang}: meta.json or senses.csv is missing in the working tree`); continue; }
    const after: PackFiles = { metaText, csvText, logText: read(PACK_CHANGE_LOG) };
    let before: PackFiles | null = null;
    const where = at ? at.where : candidates.map(c => c.where).join(', ');
    if (at) {
      const bm = showAt(at.sha, rel('meta.json')), bc = showAt(at.sha, rel('senses.csv'));
      if (bm === null || bc === null) { out.push(`${PACKS_DIR}/${lang}: meta.json or senses.csv is not readable at ${where}`); continue; }
      before = { metaText: bm, csvText: bc, logText: showAt(at.sha, rel(PACK_CHANGE_LOG)) };
    }
    if (at) console.log(`  note: ${lang} pack history compared against ${where}`);
    const r = checkPackHistory(lang, before, after, where, { metaOnly, introduced });
    for (const n of r.notes) console.log(`  note: ${n}`);
    out.push(...r.errors);
  }
  return out;
}

if (!errors.length) {
  if (pinnedCommit === null || historyCommit === null) errors.push('no pinned baseline commit to compare the content with');
  else {
    const anc = ancestorProblem(pinnedCommit);
    if (anc) errors.push(anc);
    else {
      const where = historyCommit === pinnedCommit ? `the pinned baseline (${historyCommit.slice(0, 7)})` : `${ref} (${historyCommit.slice(0, 7)})`;
      errors.push(...historyProblems(historyCommit));
      errors.push(...packProblems(refSha, pinnedCommit));
      console.log(`  note: content history compared against ${where}`);
    }
  }
}
if (errors.length) {
  console.error(`\n❌ ledger:check against ${label}: ${errors.length} problem(s)`);
  for (const e of errors.slice(0, 50)) console.error(`   ✗ ${e}`);
  if (errors.length > 50) console.error(`   … ${errors.length - 50} more`);
  console.error('');
  process.exit(1);
}
console.log(`\n✅ ledger:check against ${label}: transitions legal, ledger valid, core and pack content history logged.\n`);
