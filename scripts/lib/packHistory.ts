// ─── Pack content history (Phase 3B.2.1) ─────────────────────────────────────
//
// ledger:check proves that an existing sense of a real language pack changes
// only through that pack's own change log, for every pack under content/packs/
// without per-language code.
//
//   content/packs/<lang>/changes.csv
//   packVersion,senseId,field,old,new,reason,method
//
// • Real packs: every folder of content/packs/ except `_…` (fixtures and test
//   samples).  `tr` is the exception kept for compatibility: its rows have been
//   logged in content/core/changes/<coreVersion>.csv since core 2 and stay
//   there (checkContentHistory); its pack log holds only `meta` records
//   (metaOnly: tr/meta.json provenance is audited like any other pack's).
// • First record: a pack that does not exist at the compared commit has no
//   history to check; it is reported as a first record.  Its log, when it has
//   one, must still be consistent with the files and carry only the current
//   packVersion (no backfilled history).
// • Later changes: rows are matched by senseId (row order is pack:validate's
//   ROW_ORDER rule, not content).  senseId / wordId / word never change;
//   partOfSpeech and example are read-only copies of the core and follow the
//   core change log.  Every other row field (meaning, exampleTranslation,
//   source, status, reviewer, notes) and the pack-level provenance in meta.json
//   (status, source.*, sources.<id>.* — logged with senseId `meta`) that
//   differs needs a chain old → new in the records appended since the compared
//   commit.  New senses and new source entries are additions, not changes;
//   a new key on an existing source entry is a change from ''.  A removed sense
//   is an error (delete + re-add would launder a meaning).  Source ids and keys
//   are plain names (no separator or dot to hide a field from the chain check).
// • The log is append-only: the compared commit's records are a prefix of the
//   current log.  Appended records carry a pack version newer than the compared
//   one (never the compared version or one already in the old log: no
//   backdating), name a reason and a method (who or what decided), and any
//   change moves meta.packVersion to the latest appended version.

import { parseSenseRows, scanCsv, ROW_COLUMNS } from './packPipeline';

export const PACK_CHANGE_LOG = 'changes.csv';
export const PACK_CHANGE_COLUMNS = ['packVersion', 'senseId', 'field', 'old', 'new', 'reason', 'method'] as const;
/** Packs whose row history lives in content/core/changes (Phase 3B.1 format). */
export const CORE_LOGGED_PACKS: readonly string[] = ['tr'];
export const META_SENSE = 'meta';

const IDENTITY = ['senseId', 'wordId', 'word'];
const CORE_COPIES = ['partOfSpeech', 'example'];
export const PACK_AUDITED_FIELDS: readonly string[] = ROW_COLUMNS.filter(c => !IDENTITY.includes(c) && !CORE_COPIES.includes(c));

/** Folder names of real packs (fixtures and samples start with `_`). */
export const isRealPackFolder = (name: string): boolean => /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/.test(name);

export interface PackFiles { metaText: string; csvText: string; logText: string | null }

interface Rec { packVersion: string; senseId: string; field: string; old: string; next: string; reason: string; method: string; line: number }

const str = (v: unknown): string => (v === null || v === undefined ? '' : typeof v === 'string' ? v : JSON.stringify(v));

/** status, source.<k>, sources.<id>.<k> as strings. */
export function metaFields(meta: Record<string, unknown>): Map<string, string> {
  const out = new Map<string, string>();
  out.set('status', str(meta.status));
  const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
  if (isObj(meta.source)) for (const [k, v] of Object.entries(meta.source)) out.set(`source.${k}`, str(v));
  if (isObj(meta.sources)) for (const [id, s] of Object.entries(meta.sources)) {
    if (isObj(s)) for (const [k, v] of Object.entries(s)) out.set(`sources.${id}.${k}`, str(v));
    else out.set(`sources.${id}`, str(s));
  }
  return out;
}

function parseLog(text: string | null, where: string, errors: string[]): Rec[] {
  if (text === null) return [];
  const { table, problems } = scanCsv(text);
  errors.push(...problems.map(p => `${where}: ${p}`));
  if (table.length === 0 || table[0].join(',') !== PACK_CHANGE_COLUMNS.join(',')) { errors.push(`${where}: header must be exactly ${PACK_CHANGE_COLUMNS.join(',')}`); return []; }
  const recs: Rec[] = [];
  table.slice(1).forEach((r, i) => {
    if (r.length !== PACK_CHANGE_COLUMNS.length) { errors.push(`${where} record ${i + 2} has ${r.length} columns, expected ${PACK_CHANGE_COLUMNS.length}`); return; }
    const [packVersion, senseId, field, old, next, reason, method] = r;
    recs.push({ packVersion, senseId, field, old, next, reason, method, line: i + 2 });
  });
  return recs;
}

function parseMetaObj(text: string, where: string, errors: string[]): Record<string, unknown> | null {
  try {
    const v = JSON.parse(text);
    if (v && typeof v === 'object' && !Array.isArray(v)) return v as Record<string, unknown>;
  } catch { /* below */ }
  errors.push(`${where}: meta.json cannot be read`);
  return null;
}

/** The numeric suffix of `<name>.<number>` (es-draft.10 → 10), or null. */
export const versionNumber = (v: string): number | null => {
  const m = /^[A-Za-z0-9][A-Za-z0-9-]*\.(\d{1,9})$/.exec(v);
  return m ? Number(m[1]) : null;
};

const SEP = '\u0000';
const key = (senseId: string, field: string) => `${senseId}${SEP}${field}`;
const recKey = (r: Rec) => [r.packVersion, r.senseId, r.field, r.old, r.next, r.reason, r.method].join('\u0000');

/** Source ids and keys are plain names: a separator or a dot in them could hide a field from the chain check. */
const SOURCE_ID = /^[A-Za-z0-9][A-Za-z0-9-]*$/;
const META_KEY = /^[A-Za-z][A-Za-z0-9]*$/;
function metaNameProblems(meta: Record<string, unknown>, where: string): string[] {
  const out: string[] = [];
  const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
  if (isObj(meta.source)) for (const k of Object.keys(meta.source)) if (!META_KEY.test(k)) out.push(`${where}: source key ${JSON.stringify(k)} is not a plain name`);
  if (isObj(meta.sources)) for (const [id, s] of Object.entries(meta.sources)) {
    if (!SOURCE_ID.test(id)) out.push(`${where}: source id ${JSON.stringify(id)} must match ${SOURCE_ID}`);
    if (isObj(s)) for (const k of Object.keys(s)) if (!META_KEY.test(k)) out.push(`${where}: source ${id} key ${JSON.stringify(k)} is not a plain name`);
  }
  return out;
}

export interface PackHistoryOptions {
  /** tr: rows are logged in content/core/changes; only meta.json is audited here. */
  metaOnly?: boolean;
  /** `before` is the commit that introduced the pack: its own log is a first record (3B.2.2). */
  introduced?: boolean;
}

export function checkPackHistory(lang: string, before: PackFiles | null, after: PackFiles, compared: string, opts: PackHistoryOptions = {}): { errors: string[]; notes: string[] } {
  const errors: string[] = [];
  const notes: string[] = [];
  const name = `content/packs/${lang}/${PACK_CHANGE_LOG}`;
  const meta = parseMetaObj(after.metaText, `${lang} (working tree)`, errors);
  const parsed = parseSenseRows(after.csvText);
  errors.push(...parsed.issues.map(i => `${lang} senses.csv (working tree): ${i.message}`));
  const log = parseLog(after.logText, name, errors);
  if (meta) errors.push(...metaNameProblems(meta, `${lang} meta.json (working tree)`));
  if (!meta || errors.length) return { errors, notes };
  const rows = new Map(parsed.rows.map(r => [r.senseId, r]));
  const fields = metaFields(meta);
  const current = (senseId: string, field: string): string | undefined =>
    senseId === META_SENSE ? fields.get(field) ?? '' : (rows.get(senseId) as Record<string, string> | undefined)?.[field];

  // every record: a known target, a real change, a reason and a method
  for (const r of log) {
    const at = `${name} record ${r.line}`;
    if (!r.packVersion.trim()) errors.push(`${at}: packVersion is empty`);
    if (r.senseId === META_SENSE) {
      if (!/^(status|source\.[^.]+|sources\.[^.]+(\.[^.]+)?)$/.test(r.field)) errors.push(`${at}: ${JSON.stringify(r.field)} is not an audited meta field (status, source.<k>, sources.<id>.<k>)`);
    } else if (opts.metaOnly) {
      errors.push(`${at}: ${lang} rows are logged in content/core/changes/<coreVersion>.csv; ${name} holds only meta records`);
    } else {
      if (!PACK_AUDITED_FIELDS.includes(r.field)) errors.push(`${at}: ${JSON.stringify(r.field)} is not an audited pack field (${PACK_AUDITED_FIELDS.join(', ')})`);
      if (!rows.has(r.senseId)) errors.push(`${at}: ${r.senseId} is not a sense of the ${lang} pack`);
    }
    if (r.old === r.next) errors.push(`${at}: ${r.senseId} ${r.field} old and new are the same`);
    if (!r.reason.trim() || !r.method.trim()) errors.push(`${at}: every record names a reason and a method (who or what decided)`);
  }
  // the latest record of each key is the current value
  const latest = new Map<string, Rec>();
  for (const r of log) latest.set(key(r.senseId, r.field), r);
  for (const [k, r] of latest) {
    const [senseId, field] = k.split(SEP);
    const cur = current(senseId, field);
    if (cur !== undefined && cur !== r.next) errors.push(`${name} record ${r.line}: latest logged ${lang} ${senseId} ${field} is ${JSON.stringify(r.next)}, the files have ${JSON.stringify(cur)}`);
  }

  if (before === null) {
    // nothing earlier to compare with, so nothing earlier may be claimed either
    const v = str(meta.packVersion);
    for (const r of log) if (r.packVersion !== v) errors.push(`${name} record ${r.line}: ${lang} is a first record at ${compared}, so every record carries the current packVersion ${v}, not ${r.packVersion} (no backfilled history)`);
    notes.push(`${lang}: first record (the pack does not exist at ${compared}); no earlier history to check`);
    return { errors, notes };
  }

  const bErrors: string[] = [];
  const bMeta = parseMetaObj(before.metaText, `${lang} at ${compared}`, bErrors);
  const bParsed = parseSenseRows(before.csvText);
  bErrors.push(...bParsed.issues.map(i => `${lang} senses.csv at ${compared}: ${i.message}`));
  const bLog = parseLog(before.logText, `${name} at ${compared}`, bErrors);
  if (!bMeta || bErrors.length) return { errors: [...errors, ...bErrors], notes };

  // append-only
  const prefixOk = bLog.length <= log.length && bLog.every((r, i) => recKey(r) === recKey(log[i]));
  if (!prefixOk) {
    errors.push(`${name} is append-only: the ${bLog.length} record(s) at ${compared} were rewritten or removed`);
    return { errors, notes };
  }
  const appended = log.slice(bLog.length);
  const oldVersion = str(bMeta.packVersion);
  const newVersion = str(meta.packVersion);
  // the commit that introduced the pack is its first record: its log claims no earlier version
  if (opts.introduced) for (const r of bLog) if (r.packVersion !== oldVersion) errors.push(`${name} record ${r.line} at ${compared}: ${lang} was introduced there at packVersion ${oldVersion}, so its log carries ${oldVersion}, not ${r.packVersion} (no backfilled history)`);
  const usedBefore = new Set([oldVersion, ...bLog.map(r => r.packVersion)]);
  for (const r of appended) {
    if (usedBefore.has(r.packVersion)) errors.push(`${name} record ${r.line}: version ${r.packVersion} is not newer than ${compared} (pack ${oldVersion}); records are never backdated`);
  }
  // versions move forward by their numeric suffix (.10 is after .9), never by text order,
  // past the highest version used so far (the old packVersion or any old record)
  let oldNum = versionNumber(oldVersion);
  let oldMax = oldVersion;
  for (const r of bLog) { const n = versionNumber(r.packVersion); if (n !== null && (oldNum === null || n > oldNum)) { oldNum = n; oldMax = r.packVersion; } }
  let prev: { v: string; n: number } | null = null;
  for (const r of appended) {
    const n = versionNumber(r.packVersion);
    if (n === null) { errors.push(`${name} record ${r.line}: version ${JSON.stringify(r.packVersion)} must be <name>.<number>`); continue; }
    if (oldNum !== null && n <= oldNum) errors.push(`${name} record ${r.line}: version ${r.packVersion} is not after ${oldMax} (${compared}); versions only move forward`);
    else if (prev && n < prev.n) errors.push(`${name} record ${r.line}: version ${r.packVersion} is not after ${prev.v} (the record before it); versions only move forward`);
    prev = { v: r.packVersion, n };
  }

  // what changed
  const changed = new Set<string>();
  const oldRows = new Map(bParsed.rows.map(r => [r.senseId, r]));
  if (!opts.metaOnly) for (const [id, o] of oldRows) {
    const n = rows.get(id) as Record<string, string> | undefined;
    if (!n) { errors.push(`${lang} ${id} was removed since ${compared}; a sense is never deleted from a pack (a re-added id would read as new)`); continue; }
    const old = o as Record<string, string>;
    for (const c of IDENTITY) if (old[c] !== n[c]) errors.push(`${lang} ${id} ${c} is an identity field and changed from ${JSON.stringify(old[c])} to ${JSON.stringify(n[c])}`);
    for (const c of PACK_AUDITED_FIELDS) if (old[c] !== n[c]) changed.add(key(id, c));
  }
  if (str(bMeta.lang) !== str(meta.lang)) errors.push(`${lang} meta lang changed from ${JSON.stringify(bMeta.lang)} to ${JSON.stringify(meta.lang)}`);
  const oldFields = metaFields(bMeta);
  for (const k of new Set([...oldFields.keys(), ...fields.keys()])) if ((fields.get(k) ?? '') !== (oldFields.get(k) ?? '')) changed.add(key(META_SENSE, k));
  const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
  /** undefined only for an addition: a new sense or a new source entry.  A new key on an existing entry was ''. */
  const oldMeta = (field: string): string | undefined => {
    if (oldFields.has(field)) return oldFields.get(field)!;
    if (field.startsWith('source.')) return isObj(bMeta.source) ? '' : undefined;
    const m = /^sources\.([^.]+)\./.exec(field);
    return m && isObj(bMeta.sources) && isObj(bMeta.sources[m[1]]) ? '' : undefined;
  };
  const oldValue = (senseId: string, field: string): string | undefined =>
    senseId === META_SENSE ? oldMeta(field) : (oldRows.get(senseId) as Record<string, string> | undefined)?.[field];

  const chains = new Map<string, Rec[]>();
  for (const r of appended) chains.set(key(r.senseId, r.field), [...(chains.get(key(r.senseId, r.field)) ?? []), r]);
  for (const k of new Set([...changed, ...chains.keys()])) {
    const [senseId, field] = k.split(SEP);
    const was = oldValue(senseId, field);
    if (was === undefined) continue; // an added sense or source entry
    const now = current(senseId, field) ?? '';
    const chain = chains.get(k) ?? [];
    const label = `${lang} ${senseId} ${field}`;
    if (chain.length === 0) { errors.push(`${label} changed from ${JSON.stringify(was)} to ${JSON.stringify(now)} with no change-log entry in ${name} since ${compared}`); continue; }
    if (chain[0].old !== was) errors.push(`${label}: the first appended old value ${JSON.stringify(chain[0].old)} is not the value at ${compared} ${JSON.stringify(was)}`);
    for (let i = 1; i < chain.length; i++) if (chain[i - 1].next !== chain[i].old) { errors.push(`${label}: change-log chain is broken after ${JSON.stringify(chain[i - 1].next)}`); break; }
    if (chain[chain.length - 1].next !== now) errors.push(`${label}: change-log chain ends at ${JSON.stringify(chain[chain.length - 1].next)}, the files have ${JSON.stringify(now)}`);
  }

  if (appended.length || changed.size) {
    const last = appended.length ? appended[appended.length - 1].packVersion : null;
    if (newVersion === oldVersion) errors.push(`${lang}: content changed but packVersion ${newVersion} is the version at ${compared}; move it to a new version`);
    else if (last !== null && last !== newVersion) errors.push(`${lang}: packVersion ${newVersion} is not the version of the latest change-log record (${last})`);
  }
  // a new packVersion moves forward even when nothing else changed
  if (newVersion !== oldVersion) {
    const nv = versionNumber(newVersion);
    if (nv === null) errors.push(`${lang}: packVersion ${JSON.stringify(newVersion)} must be <name>.<number>`);
    else if (oldNum !== null && nv <= oldNum) errors.push(`${lang}: packVersion ${newVersion} is not after ${oldMax} (${compared}); versions only move forward`);
  }
  return { errors, notes };
}

