// ─── External source registry (Phase 3B.0) ───────────────────────────────────
//
// content/sources/sources.json: every external word list WordSwipe evaluated,
// what it is used for, under which terms, and the exact bytes it was checked
// against.  A file whose hash changes is never silently accepted.  Pure; the
// CLI (scripts/sources.ts) does the disk and network I/O.

import { createHash } from 'crypto';
import * as path from 'path';

export const STORAGES = ['repo', 'cache', 'none'] as const;
export const USES = ['selection', 'reference-only', 'not-used'] as const;
export const COMMERCIAL_USES = ['permitted-by-licence', 'conflicting', 'not-permitted', 'unknown'] as const;
export const REPO_DIR = 'content/sources/';
export const CACHE_DIR = 'content/sources/cache/';

export interface SourceEntry {
  id: string;
  name: string;
  authors: string;
  url: string;
  fileUrl: string | null;
  version: string;
  released: string | null;
  retrievedAt: string;
  storage: typeof STORAGES[number];
  file: string | null;
  sha256: string | null;
  bytes: number | null;
  licence: string;
  licenceUrl: string;
  commercialUse: typeof COMMERCIAL_USES[number];
  distribution: string;
  attribution: string;
  citation: string;
  fieldsUsed: string[];
  use: typeof USES[number];
  shippedInApp: boolean;
  /** What WordSwipe changed; required when shippedInApp (licence attribution terms). */
  changes: string | null;
  licenceStatus: 'unverified' | 'verified';
  openIssues: string[];
}

const STRING_FIELDS = ['id', 'name', 'authors', 'url', 'version', 'licence', 'licenceUrl', 'distribution', 'citation'] as const;
const NULLABLE_STRING_FIELDS = ['fileUrl', 'released', 'file', 'sha256', 'changes'] as const;
const isStr = (v: unknown): v is string => typeof v === 'string';

export function isHttpsUrl(v: string): boolean {
  try { return new URL(v).protocol === 'https:'; } catch { return false; }
}

/** A plain POSIX path strictly inside dir (which ends in '/'): no backslash, already normalised, no '..'. */
export function isPathUnder(file: string, dir: string): boolean {
  if (file.includes('\\') || file.includes('\0')) return false;
  if (path.posix.normalize(file) !== file || file.endsWith('/')) return false;
  return file.startsWith(dir) && file.length > dir.length && !file.split('/').includes('..');
}

export function parseRegistry(text: string): { entries: SourceEntry[]; errors: string[] } {
  let raw: unknown;
  try { raw = JSON.parse(text); } catch (e) { return { entries: [], errors: [`sources.json is not valid JSON: ${e instanceof Error ? e.message : String(e)}`] }; }
  const r = raw as { format?: unknown; sources?: unknown };
  if (!r || typeof r !== 'object' || r.format !== 1 || !Array.isArray(r.sources)) {
    return { entries: [], errors: ['sources.json must be {"format": 1, "sources": [...]}'] };
  }
  const errors: string[] = [];
  const seen = new Set<string>();
  r.sources.forEach((e: Record<string, unknown>, i: number) => {
    const ctx = `sources[${i}] (${isStr(e?.id) ? e.id : '?'})`;
    const bad = (m: string) => errors.push(`${ctx}: ${m}`);
    if (!e || typeof e !== 'object') { bad('is not an object'); return; }
    for (const k of STRING_FIELDS) if (!isStr(e[k]) || !e[k].trim()) bad(`${k} must be a non-empty string`);
    for (const k of NULLABLE_STRING_FIELDS) if (e[k] !== null && !isStr(e[k])) bad(`${k} must be a string or null`);
    if (!isStr(e.attribution)) bad('attribution must be a string');
    for (const k of ['url', 'licenceUrl'] as const) if (isStr(e[k]) && e[k].trim() && !isHttpsUrl(e[k])) bad(`${k} must be an https: URL`);
    if (isStr(e.fileUrl) && !isHttpsUrl(e.fileUrl)) bad('fileUrl must be an https: URL or null');
    if (isStr(e.id)) { if (seen.has(e.id)) bad('duplicate id'); seen.add(e.id); }
    if (!isStr(e.retrievedAt) || !/^\d{4}-\d{2}-\d{2}$/.test(e.retrievedAt)) bad('retrievedAt must be YYYY-MM-DD');
    if (!STORAGES.includes(e.storage as never)) bad(`storage must be ${STORAGES.join(' | ')}`);
    if (!USES.includes(e.use as never)) bad(`use must be ${USES.join(' | ')}`);
    if (!COMMERCIAL_USES.includes(e.commercialUse as never)) bad(`commercialUse must be ${COMMERCIAL_USES.join(' | ')}`);
    if (e.licenceStatus !== 'unverified' && e.licenceStatus !== 'verified') bad('licenceStatus must be unverified | verified');
    if (typeof e.shippedInApp !== 'boolean') bad('shippedInApp must be a boolean');
    if (!Array.isArray(e.fieldsUsed) || !e.fieldsUsed.every(isStr)) bad('fieldsUsed must be an array of strings');
    if (!Array.isArray(e.openIssues) || !e.openIssues.every(isStr)) bad('openIssues must be an array of strings');

    const file = e.file;
    if (e.storage === 'none') {
      if (file !== null) bad('file must be null when storage is none');
    } else if (e.storage === 'repo' || e.storage === 'cache') {
      const dir = e.storage === 'repo' ? REPO_DIR : CACHE_DIR;
      if (!isStr(file) || !isPathUnder(file, dir)) bad(`file must be a normalised POSIX path under ${dir}`);
      else if (e.storage === 'repo' && file.startsWith(CACHE_DIR)) bad(`file of a repo source cannot be in ${CACHE_DIR}`);
      if (!isStr(e.sha256) || !/^[0-9a-f]{64}$/.test(e.sha256)) bad('sha256 must be 64 lowercase hex characters');
      if (!Number.isInteger(e.bytes) || (e.bytes as number) < 1) bad('bytes must be a positive integer');
    }

    if (e.shippedInApp === true) {
      if (e.use !== 'selection') bad(`shippedInApp needs use "selection", not ${JSON.stringify(e.use)}`);
      if (e.commercialUse !== 'permitted-by-licence') bad(`shippedInApp needs commercialUse "permitted-by-licence", not ${JSON.stringify(e.commercialUse)}`);
      if (!isStr(e.attribution) || !e.attribution.trim()) bad('shippedInApp needs an attribution text');
      if (!isStr(e.changes) || !e.changes.trim()) bad('shippedInApp needs changes (what WordSwipe modified)');
    }
  });
  return { entries: errors.length ? [] : (r.sources as SourceEntry[]), errors };
}

export const sha256Hex = (buf: Buffer): string => createHash('sha256').update(buf).digest('hex');

/** null when buf is exactly the registered file; otherwise what differs. */
export function checkBytes(entry: SourceEntry, buf: Buffer): string | null {
  const problems: string[] = [];
  if (buf.length !== entry.bytes) problems.push(`size ${buf.length} bytes, registered ${entry.bytes}`);
  const got = sha256Hex(buf);
  if (got !== entry.sha256) problems.push(`sha256 ${got}, registered ${entry.sha256}`);
  return problems.length ? problems.join('; ') : null;
}

export type VerifyLevel = 'ok' | 'info' | 'error';

/** buf: the file's bytes, or null when it does not exist. */
export function verifyEntry(entry: SourceEntry, buf: Buffer | null, opts: { requireCache?: boolean } = {}): { level: VerifyLevel; message: string } {
  if (entry.storage === 'none') return { level: 'info', message: `${entry.id}: not stored (use: ${entry.use})` };
  if (buf === null) {
    if (entry.storage === 'cache' && !opts.requireCache) return { level: 'info', message: `${entry.id}: not fetched (${entry.file}); npm run sources:fetch -- ${entry.id}` };
    return { level: 'error', message: `${entry.id}: ${entry.file} is missing` };
  }
  const diff = checkBytes(entry, buf);
  return diff
    ? { level: 'error', message: `${entry.id}: ${entry.file} does not match the registry (${diff}); a changed source is never accepted silently` }
    : { level: 'ok', message: `${entry.id}: ${entry.file} ok (${entry.bytes} bytes, sha256 ${entry.sha256})` };
}

/** existing: the current cache file's bytes, or null when absent. */
export function planFetch(entry: SourceEntry, existing: Buffer | null): { action: 'download' | 'present' | 'refuse'; message: string } {
  if (entry.storage !== 'cache') return { action: 'refuse', message: `${entry.id}: storage is ${entry.storage}; only cache sources are fetched` };
  if (!entry.fileUrl) return { action: 'refuse', message: `${entry.id}: no fileUrl` };
  if (existing === null) return { action: 'download', message: `${entry.id}: downloading ${entry.fileUrl}` };
  const diff = checkBytes(entry, existing);
  return diff
    ? { action: 'refuse', message: `${entry.id}: ${entry.file} exists and does not match the registry (${diff}); refusing to overwrite it` }
    : { action: 'present', message: `${entry.id}: ${entry.file} already present and verified` };
}

/** The absolute URL a redirect Location points to; throws unless it is https. */
export function redirectTarget(from: string, location: string | null): string {
  if (!location) throw new Error(`redirect from ${from} has no Location`);
  const to = new URL(location, from);
  if (to.protocol !== 'https:') throw new Error(`refusing a redirect from ${from} to a non-https URL (${to.protocol})`);
  return to.href;
}

/** null when a Content-Length header (or none) fits entry.bytes. */
export function contentLengthProblem(entry: SourceEntry, header: string | null): string | null {
  if (header === null) return null;
  if (!/^\d+$/.test(header.trim())) return `Content-Length ${JSON.stringify(header)} is not a byte count`;
  const n = Number(header.trim());
  return entry.bytes !== null && n > entry.bytes ? `Content-Length ${n} exceeds the registered ${entry.bytes} bytes` : null;
}

/** Accumulates a response body and throws as soon as it passes max bytes. */
export class BodyCap {
  private chunks: Uint8Array[] = [];
  private size = 0;
  constructor(private readonly max: number) {}
  push(chunk: Uint8Array): void {
    if (this.size + chunk.byteLength > this.max) throw new Error(`response body exceeds the registered ${this.max} bytes`);
    this.chunks.push(chunk);
    this.size += chunk.byteLength;
  }
  buffer(): Buffer {
    return Buffer.concat(this.chunks.map(c => Buffer.from(c.buffer, c.byteOffset, c.byteLength)));
  }
}

const ATTRIBUTION_FIELDS = ['id', 'name', 'authors', 'licence', 'licenceUrl', 'url', 'attribution', 'changes'] as const;

/** src/data/attributions.generated.ts (not src/content/: language-test H2 keeps that tree URL-free): shipped sources only, deterministic. */
export function renderAttributions(entries: readonly SourceEntry[]): string {
  const shipped = entries.filter(e => e.shippedInApp);
  const body = shipped.map(e => `  {\n${ATTRIBUTION_FIELDS.map(k => `    ${k}: ${JSON.stringify(e[k])},`).join('\n')}\n  },`).join('\n');
  return [
    '// GENERATED — do not edit.  Source: content/sources/sources.json (entries with shippedInApp: true).',
    '// Regenerate: npm run sources:attributions',
    '',
    'export interface SourceAttribution {',
    ...ATTRIBUTION_FIELDS.map(k => `  readonly ${k}: string;`),
    '}',
    '',
    'export const ATTRIBUTIONS: readonly SourceAttribution[] = [',
    ...(body ? [body] : []),
    '];',
    '',
  ].join('\n');
}
