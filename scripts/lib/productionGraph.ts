// ─── Production import graph (Phase 3B.2.1) ──────────────────────────────────
//
// The files the shipped app can load: everything reachable through relative
// imports from package.json "main" (index.js → App.js → src/…).  test:content
// R4 uses it to prove that no draft or fixture pack module is part of the
// production bundle.  A plain scan of src/ missed the root entry files.
//
// Resolution is deliberately a superset of Metro's: every platform variant that
// exists (.ios / .android / .native / .web and the plain file) and index files
// are followed, and any import-looking text counts (a commented-out import is
// an edge too).  Bare package imports are not followed; assets and JSON files
// are listed but not parsed.  require.context is not followed (not used here).

import * as fs from 'fs';
import * as path from 'path';

const CODE_EXT = ['.tsx', '.ts', '.jsx', '.js', '.mjs', '.cjs'];
const PLATFORMS = ['', '.ios', '.android', '.native', '.web'];

const IMPORT_RES = [
  /\b(?:import|export)\s[^'"`;]*?\bfrom\s*['"]([^'"]+)['"]/g,
  /\bimport\s*['"]([^'"]+)['"]/g,
  /\brequire\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
  /\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
  // a template literal without substitutions is a static path to Metro
  /\b(?:require|import)\s*\(\s*`([^`$]+)`\s*\)/g,
];

export function importSpecifiers(text: string): string[] {
  const out = new Set<string>();
  for (const re of IMPORT_RES) for (const m of text.matchAll(re)) out.add(m[1]);
  return [...out];
}

const ASSET_RE = /\.(png|jpe?g|gif|wav|mp3|m4a|ttf|otf|json|svg|webp)$/i;
const isFile = (p: string) => { try { return fs.statSync(p).isFile(); } catch { return false; } };

/** Every existing code file a relative specifier can resolve to (all platform variants). */
export function resolveAll(fromFile: string, spec: string): string[] {
  const base = path.resolve(path.dirname(fromFile), spec);
  const found = new Set<string>();
  if (CODE_EXT.includes(path.extname(base)) && isFile(base)) found.add(base);
  for (const stem of [base, path.join(base, 'index')]) {
    for (const p of PLATFORMS) for (const e of CODE_EXT) if (isFile(stem + p + e)) found.add(stem + p + e);
  }
  return [...found];
}

export interface ProductionGraph {
  /** Repo-relative paths, sorted. */
  files: string[];
  /** Relative imports that resolved to no code file and are not assets. */
  unresolved: string[];
  errors: string[];
}

export function productionGraph(root: string): ProductionGraph {
  const errors: string[] = [];
  let main = 'index.js';
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
    if (typeof pkg.main === 'string' && pkg.main.trim()) main = pkg.main;
  } catch (e) { errors.push(`package.json cannot be read: ${e instanceof Error ? e.message : String(e)}`); }
  const entries = resolveAll(path.join(root, 'package.json'), `./${main}`);
  if (entries.length === 0) errors.push(`package.json main ${JSON.stringify(main)} does not resolve to a code file`);
  const seen = new Set<string>();
  const unresolved: string[] = [];
  const assets = new Set<string>();
  const stack = [...entries];
  while (stack.length) {
    const f = stack.pop()!;
    if (seen.has(f)) continue;
    seen.add(f);
    for (const spec of importSpecifiers(fs.readFileSync(f, 'utf8'))) {
      if (!spec.startsWith('.')) continue;
      const hits = resolveAll(f, spec);
      // assets and JSON are bundled too: listed (so FORBIDDEN_IN_PRODUCTION sees content/… files), not parsed
      const asset = ASSET_RE.test(spec) ? path.resolve(path.dirname(f), spec) : null;
      if (asset && isFile(asset)) assets.add(asset);
      else if (hits.length === 0 && !asset) unresolved.push(`${path.relative(root, f)} → ${spec}`);
      stack.push(...hits);
    }
  }
  const rel = (p: string) => path.relative(root, p).split(path.sep).join('/');
  return { files: [...seen, ...assets].map(rel).sort(), unresolved: unresolved.sort(), errors };
}

/** Modules that must never be in the production graph: generated packs (draft until released through a reviewed path) and test fixtures. */
export const FORBIDDEN_IN_PRODUCTION: readonly { re: RegExp; why: string }[] = [
  { re: /^src\/content\/packs\/[^/]+\.generated\.[jt]sx?$/, why: 'a pack:generate module (draft/unreleased pack)' },
  { re: /^src\/content\/packs\/fixtures(\/|\.|$)/, why: 'test fixture packs' },
  { re: /^content\//, why: 'authoring files under content/' },
  { re: /^scripts\//, why: 'build/test scripts' },
  { re: /^\.[^/]*lab\//, why: 'a QA lab entry' },
];

export function forbiddenInProduction(files: readonly string[]): string[] {
  const out: string[] = [];
  for (const f of files) for (const { re, why } of FORBIDDEN_IN_PRODUCTION) if (re.test(f)) out.push(`${f}: ${why}`);
  return out;
}
