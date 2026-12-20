// ─── Canonical English core (Phase 3B.0) ─────────────────────────────────────
//
// content/core/core.json + senses.csv are the one editable source of the
// English core; content/packs/tr/ is the one editable source of the Turkish
// meanings.  generate() joins them into the two generated files the app
// imports (src/data/vocabulary.ts block, src/content/coreMeta.generated.ts),
// after checking the core, the id ledger and the Turkish rows against it.
// Pure: scripts/generate-vocabulary.ts and scripts/core-test.ts do the I/O.

import { BAD_CHARS } from '../../src/content/registry';
import { MEANING_LANGS } from '../../src/i18n/languages';
import { crossCheckCore, parseLedger, validateLedger, BUILTIN_ID_MAX } from './idLedger';
import { parseSenseRows, ROW_COLUMNS, scanCsv, toCsv, type SenseRow } from './packPipeline';
import { parseRegistry } from './sourceRegistry';

export const CORE_COLUMNS = [
  'id', 'lemma', 'pos', 'gloss', 'example', 'level', 'cefr', 'cefrBasis', 'topic', 'tags',
  'sourceId', 'sourceRank', 'exampleOrigin', 'levelOrigin',
] as const;
export type CoreRow = Record<typeof CORE_COLUMNS[number], string>;

export const CORE_PATHS = {
  coreJson: 'content/core/core.json',
  coreCsv: 'content/core/senses.csv',
  ledgerCsv: 'content/core/id-ledger.csv',
  ledgerBaselineJson: 'content/core/ledger-baseline.json',
  sourcesJson: 'content/sources/sources.json',
  trMetaJson: 'content/packs/tr/meta.json',
  trCsv: 'content/packs/tr/senses.csv',
  vocabularyTs: 'src/data/vocabulary.ts',
  coreMetaTs: 'src/content/coreMeta.generated.ts',
  attributionsTs: 'src/data/attributions.generated.ts',
} as const;

const LEVELS = ['easy', 'medium', 'hard'];
const CEFR_BAND: Record<string, string> = { A1: 'easy', A2: 'easy', B1: 'medium', B2: 'medium', C1: 'hard', C2: 'hard' };
const POS = ['noun', 'verb', 'adjective', 'adverb', 'preposition', 'phrase', 'other'];
const TOPICS = ['daily', 'academic', 'business', 'nature', 'social', 'emotions', 'travel', 'health', 'technology', 'education'];
/** ai-estimate: assigned by an AI model from the level band, not checked against a CEFR list. */
export const CEFR_BASES = ['ai-estimate', 'reference-list', 'human-reviewed'];
export const EXAMPLE_ORIGINS = ['claude-documented', 'human', 'unknown'];
export const LEVEL_ORIGINS = ['claude-documented', 'human', 'unknown-2026-03'];
export const EDITORIAL = 'editorial';

// ─── CSV ─────────────────────────────────────────────────────────────────────

export function parseCoreRows(text: string): { rows: CoreRow[]; issues: string[] } {
  const { table, problems } = scanCsv(text);
  const issues = [...problems];
  if (table.length === 0 || table[0].join(',') !== CORE_COLUMNS.join(',')) {
    return { rows: [], issues: [...issues, `core header must be exactly: ${CORE_COLUMNS.join(',')}`] };
  }
  const rows: CoreRow[] = [];
  table.slice(1).forEach((rec, i) => {
    if (rec.length !== CORE_COLUMNS.length) { issues.push(`core record ${i + 2} has ${rec.length} columns, expected ${CORE_COLUMNS.length}`); return; }
    rows.push(Object.fromEntries(CORE_COLUMNS.map((c, k) => [c, rec[k]])) as CoreRow);
  });
  return { rows, issues };
}

export const serializeCoreRows = (rows: readonly CoreRow[]): string =>
  toCsv([[...CORE_COLUMNS], ...rows.map(r => CORE_COLUMNS.map(c => r[c]))]);

// ─── Validation ──────────────────────────────────────────────────────────────

/** Tags are content categories (daily, travel, phrasal-verb …): never a CEFR level or a meaning language. */
function tagProblem(tags: string): string | null {
  if (tags === '') return null;
  const list = tags.split(';');
  const langs = new Set<string>((MEANING_LANGS as readonly string[]).map(l => l.toLowerCase()));
  for (const t of list) {
    if (!/^[a-z][a-z0-9-]*$/.test(t)) return `tag ${JSON.stringify(t)} must be a lowercase slug (a-z, 0-9, -)`;
    if (/^[abc][12]$/.test(t)) return `tag ${JSON.stringify(t)} is a CEFR level; CEFR lives in the cefr column`;
    if (langs.has(t)) return `tag ${JSON.stringify(t)} is a meaning language; tags are content categories`;
  }
  if (new Set(list).size !== list.length) return 'duplicate tag';
  return null;
}

const glossKey = (g: string) => g.toLowerCase().replace(/\s+/g, ' ').trim();

export function validateCore(rows: readonly CoreRow[], sourceIds: ReadonlySet<string>): string[] {
  const errors: string[] = [];
  const ids = new Set<string>();
  const lemmas = new Map<string, CoreRow[]>();
  for (const r of rows) {
    const ctx = `core id ${r.id || '?'} (${JSON.stringify(r.lemma)})`;
    const bad = (m: string) => errors.push(`${ctx}: ${m}`);
    for (const c of CORE_COLUMNS) {
      const v = r[c];
      if (v !== v.trim()) bad(`${c} has leading or trailing spaces`);
      else if (v !== v.normalize('NFC')) bad(`${c} is not NFC-normalised`);
      else if (BAD_CHARS.test(v)) bad(`${c} contains a control, invisible or bidi character`);
    }
    if (!/^[1-9]\d*$/.test(r.id) || Number(r.id) > BUILTIN_ID_MAX) bad(`id must be an integer in 1..${BUILTIN_ID_MAX}`);
    else if (ids.has(r.id)) bad('duplicate id');
    ids.add(r.id);
    if (r.lemma.trim() === '') bad('lemma is empty');
    else {
      // A lemma may have several senses (docs/content-standards.md §1): each with
      // its own id and a non-empty gloss, no two glosses alike.
      const key = r.lemma.toLowerCase();
      const siblings = lemmas.get(key) ?? [];
      const gloss = glossKey(r.gloss);
      if (siblings.length) {
        const first = siblings[0];
        if (gloss === '' || siblings.some(s => glossKey(s.gloss) === '')) bad(`duplicate lemma (also id ${first.id}): every sense of a repeated lemma needs a gloss`);
        else {
          const same = siblings.find(s => glossKey(s.gloss) === gloss);
          if (same) bad(`duplicate sense (also id ${same.id}): same lemma and gloss${same.pos === r.pos ? ' and pos' : ''}`);
        }
      }
      lemmas.set(key, [...siblings, r]);
    }
    if (r.pos !== '' && !POS.includes(r.pos)) bad(`pos ${JSON.stringify(r.pos)} is not one of ${POS.join(' | ')}`);
    if (r.example.trim().length < 8) bad('example must be at least 8 characters');
    if (!LEVELS.includes(r.level)) bad(`level ${JSON.stringify(r.level)} is not one of ${LEVELS.join(' | ')}`);
    if (r.cefr !== '') {
      if (!CEFR_BAND[r.cefr]) bad(`cefr ${JSON.stringify(r.cefr)} is not A1..C2`);
      else if (LEVELS.includes(r.level) && CEFR_BAND[r.cefr] !== r.level) bad(`cefr ${r.cefr} is outside the ${r.level} band`);
      if (!CEFR_BASES.includes(r.cefrBasis)) bad(`cefrBasis ${JSON.stringify(r.cefrBasis)} is not one of ${CEFR_BASES.join(' | ')}`);
    } else if (r.cefrBasis !== '') bad('cefrBasis is set but cefr is empty');
    if (r.topic !== '' && !TOPICS.includes(r.topic)) bad(`topic ${JSON.stringify(r.topic)} is not one of ${TOPICS.join(' | ')}`);
    const tag = tagProblem(r.tags);
    if (tag) bad(tag);
    if (r.sourceId === EDITORIAL) {
      if (r.sourceRank !== '') bad('sourceRank must be empty for an editorial word');
    } else if (!sourceIds.has(r.sourceId)) bad(`sourceId ${JSON.stringify(r.sourceId)} is neither "${EDITORIAL}" nor a selection source in sources.json`);
    else if (!/^[1-9]\d*$/.test(r.sourceRank)) bad(`sourceRank must be the rank in ${r.sourceId}`);
    if (!EXAMPLE_ORIGINS.includes(r.exampleOrigin)) bad(`exampleOrigin ${JSON.stringify(r.exampleOrigin)} is not one of ${EXAMPLE_ORIGINS.join(' | ')}`);
    if (!LEVEL_ORIGINS.includes(r.levelOrigin)) bad(`levelOrigin ${JSON.stringify(r.levelOrigin)} is not one of ${LEVEL_ORIGINS.join(' | ')}`);
  }
  return errors;
}

/**
 * validate:vocab's word-text check over the generated Word[] (which has no
 * gloss): the same word with the same meaning is a duplicate; the same word
 * with another meaning is a second sense (validateCore checks its gloss).
 */
export function duplicateWords(words: readonly { id: number; word: string; translation: string }[]): {
  duplicates: { id: number; word: string; conflictsWithId: number }[];
  secondSenses: { id: number; word: string; firstId: number }[];
} {
  const duplicates: { id: number; word: string; conflictsWithId: number }[] = [];
  const secondSenses: { id: number; word: string; firstId: number }[] = [];
  const seen = new Map<string, { id: number; meaning: string }[]>();
  for (const w of words) {
    const key = w.word.toLowerCase().trim();
    const meaning = w.translation.trim().toLocaleLowerCase('tr');
    const prev = seen.get(key) ?? [];
    const same = prev.find(p => p.meaning === meaning);
    if (same) duplicates.push({ id: w.id, word: w.word, conflictsWithId: same.id });
    else if (prev.length) secondSenses.push({ id: w.id, word: w.word, firstId: prev[0].id });
    seen.set(key, [...prev, { id: w.id, meaning }]);
  }
  return { duplicates, secondSenses };
}

// ─── Change log of existing senses ───────────────────────────────────────────
//
// Every edit to an existing sense is recorded in content/core/changes/<coreVersion>.csv
// (file = core → content/core/senses.csv, tr → content/packs/tr/senses.csv).
// The log must agree with the files: for each (senseId, file, field) the latest
// entry's `new` is the current value.

export const CHANGE_LOG_DIR = 'content/core/changes';
export const CHANGE_LOG_COLUMNS = ['coreVersion', 'senseId', 'file', 'field', 'old', 'new', 'reason', 'method'] as const;
export interface ChangeLog { coreVersion: string; text: string }

/** '2' < '10'; '2026.3' < '2026.10'; numeric parts compare as numbers. */
export function compareCoreVersions(a: string, b: string): number {
  const pa = a.split('.'), pb = b.split('.');
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const x = pa[i] ?? '', y = pb[i] ?? '';
    const d = /^\d+$/.test(x) && /^\d+$/.test(y) ? Number(x) - Number(y) : x.localeCompare(y);
    if (d !== 0) return d;
  }
  return 0;
}

export function checkChangeLogs(logs: readonly ChangeLog[], core: readonly CoreRow[], tr: readonly SenseRow[]): string[] {
  const errors: string[] = [];
  const coreById = new Map(core.map(r => [`s${r.id}`, r]));
  const trById = new Map(tr.map(r => [r.senseId, r]));
  const latest = new Map<string, { value: string; where: string }>();
  for (const log of [...logs].sort((a, b) => compareCoreVersions(a.coreVersion, b.coreVersion))) {
    const name = `${CHANGE_LOG_DIR}/${log.coreVersion}.csv`;
    const { table, problems } = scanCsv(log.text);
    errors.push(...problems.map(m => `${name}: ${m}`));
    if (table.length === 0 || table[0].join(',') !== CHANGE_LOG_COLUMNS.join(',')) { errors.push(`${name}: header must be exactly ${CHANGE_LOG_COLUMNS.join(',')}`); continue; }
    table.slice(1).forEach((rec, i) => {
      const where = `${name} record ${i + 2}`;
      if (rec.length !== CHANGE_LOG_COLUMNS.length) { errors.push(`${where} has ${rec.length} columns, expected ${CHANGE_LOG_COLUMNS.length}`); return; }
      const [coreVersion, senseId, file, field, old, next] = rec;
      if (coreVersion !== log.coreVersion) errors.push(`${where}: coreVersion ${JSON.stringify(coreVersion)} is not the file's ${JSON.stringify(log.coreVersion)}`);
      if (old === next) errors.push(`${where}: ${senseId} ${file}.${field} old and new are the same`);
      if (file !== 'core' && file !== 'tr') { errors.push(`${where}: file ${JSON.stringify(file)} must be core or tr`); return; }
      const columns: readonly string[] = file === 'core' ? CORE_COLUMNS : ROW_COLUMNS;
      if (!columns.includes(field)) { errors.push(`${where}: ${JSON.stringify(field)} is not a ${file} column`); return; }
      if (!(file === 'core' ? coreById : trById).has(senseId)) { errors.push(`${where}: ${senseId} is not a ${file} sense`); return; }
      latest.set(`${senseId}|${file}|${field}`, { value: next, where });
    });
  }
  for (const [key, { value, where }] of latest) {
    const [senseId, file, field] = key.split('|');
    const current = file === 'core' ? coreById.get(senseId)![field as keyof CoreRow] : trById.get(senseId)![field as keyof SenseRow];
    if (current !== value) errors.push(`${where}: latest logged ${senseId} ${file}.${field} is ${JSON.stringify(value)}, the file has ${JSON.stringify(current)}`);
  }
  return errors;
}

// ─── History of existing senses against an earlier commit ─────────────────────
//
// checkChangeLogs only proves the log agrees with the files; it cannot see an
// edit that was never logged.  This compares the files with the same files at an
// earlier commit (ledger:check passes the PR base or the pinned baseline): the
// identity of a sense never changes, and every other field that differs is
// covered by a chain of change-log rows from the old value to the current one,
// in versions old+1 … new.  Appended (promoted) and removed (rolled back)
// senses are the ledger's business, not this check's.

export interface ContentSnapshotOld { oldCore: readonly CoreRow[]; oldTr: readonly SenseRow[]; oldVersion: string }
export interface ContentSnapshotNew { newCore: readonly CoreRow[]; newTr: readonly SenseRow[]; newVersion: string }

export function checkContentHistory(before: ContentSnapshotOld, after: ContentSnapshotNew, logs: readonly ChangeLog[]): string[] {
  type Rec = Record<string, string>;
  const errors: string[] = [];
  const tables = [
    { file: 'core', identity: ['id', 'lemma'], columns: CORE_COLUMNS as readonly string[], oldRows: before.oldCore as readonly Rec[], newRows: after.newCore as readonly Rec[], key: (r: Rec) => `s${r.id}` },
    { file: 'tr', identity: ['senseId', 'wordId', 'word'], columns: ROW_COLUMNS as readonly string[], oldRows: before.oldTr as readonly Rec[], newRows: after.newTr as readonly Rec[], key: (r: Rec) => r.senseId },
  ];

  const chains = new Map<string, { old: string; next: string }[]>();
  for (const log of [...logs].sort((a, b) => compareCoreVersions(a.coreVersion, b.coreVersion))) {
    if (compareCoreVersions(log.coreVersion, before.oldVersion) <= 0 || compareCoreVersions(log.coreVersion, after.newVersion) > 0) continue;
    const { table } = scanCsv(log.text);
    if (table.length === 0 || table[0].join(',') !== CHANGE_LOG_COLUMNS.join(',')) continue;
    for (const rec of table.slice(1)) {
      if (rec.length !== CHANGE_LOG_COLUMNS.length) continue;
      const [, senseId, file, field, old, next] = rec;
      const key = `${senseId}|${file}|${field}`;
      chains.set(key, [...(chains.get(key) ?? []), { old, next }]);
    }
  }

  let anyDiff = false;
  const keys = new Set<string>(chains.keys());
  for (const t of tables) {
    const oldBy = new Map(t.oldRows.map(r => [t.key(r), r]));
    const newBy = new Map(t.newRows.map(r => [t.key(r), r]));
    const sharedOld = t.oldRows.map(t.key).filter(k => newBy.has(k));
    const sharedNew = t.newRows.map(t.key).filter(k => oldBy.has(k));
    if (sharedOld.join(',') !== sharedNew.join(',')) errors.push(`${t.file}: the relative order of existing senses changed`);
    for (const id of sharedNew) {
      const o = oldBy.get(id)!, n = newBy.get(id)!;
      for (const c of t.columns) {
        if (o[c] === n[c]) continue;
        if (t.identity.includes(c)) { errors.push(`${id} ${t.file}.${c} is an identity field and changed from ${JSON.stringify(o[c])} to ${JSON.stringify(n[c])}`); continue; }
        anyDiff = true;
        keys.add(`${id}|${t.file}|${c}`);
      }
    }
  }

  for (const key of keys) {
    const [senseId, file, field] = key.split('|');
    const t = tables.find(x => x.file === file);
    if (!t) continue;
    const cur = t.newRows.find(r => t.key(r) === senseId);
    if (!cur) continue;
    const old = t.oldRows.find(r => t.key(r) === senseId);
    const chain = chains.get(key) ?? [];
    const label = `${senseId} ${file}.${field}`;
    if (chain.length === 0) { errors.push(`${label} changed from ${JSON.stringify(old?.[field])} to ${JSON.stringify(cur[field])} with no change-log entry in versions ${before.oldVersion}+ … ${after.newVersion}`); continue; }
    if (old && chain[0].old !== old[field]) errors.push(`${label}: the first logged old value ${JSON.stringify(chain[0].old)} is not the old file value ${JSON.stringify(old[field])}`);
    for (let i = 1; i < chain.length; i++) {
      if (chain[i - 1].next !== chain[i].old) { errors.push(`${label}: change-log chain is broken, ${JSON.stringify(chain[i - 1].next)} is not followed by an entry starting from it`); break; }
    }
    const last = chain[chain.length - 1].next;
    if (last !== cur[field]) errors.push(`${label}: change-log chain ends at ${JSON.stringify(last)}, the file has ${JSON.stringify(cur[field])}`);
  }

  if (anyDiff && compareCoreVersions(after.newVersion, before.oldVersion) <= 0) {
    errors.push(`existing senses changed but core version ${after.newVersion} is not above the compared version ${before.oldVersion}`);
  }
  return errors;
}

// ─── Generation ──────────────────────────────────────────────────────────────

export interface GeneratedWord {
  id: number;
  word: string;
  translation: string;
  example: string;
  exampleTr?: string;
  level: string;
  cefrLevel?: string;
  partOfSpeech?: string;
  topic?: string;
}

export interface GenerateInput {
  coreJson: string;
  coreCsv: string;
  ledgerCsv: string;
  sourcesJson: string;
  trMetaJson: string;
  trCsv: string;
  /** Current src/data/vocabulary.ts; only its data block is replaced. */
  vocabularyTs: string;
}

export interface GenerateOutput {
  vocabularyTs: string;
  coreMetaTs: string;
  coreVersion: string;
  words: GeneratedWord[];
  errors: string[];
}

export const BLOCK_START = '// ─── VOCABULARY DATA START';
export const BLOCK_END = '// ─── VOCABULARY DATA END';

const escapeStr = (s: string) => s.replace(/\\/g, '\\\\').replace(/'/g, "\\'");

function wordToLine(w: GeneratedWord): string {
  const parts: string[] = [
    `id: ${w.id}`,
    `word: '${escapeStr(w.word)}'`,
    `translation: '${escapeStr(w.translation)}'`,
    `example: '${escapeStr(w.example)}'`,
    `level: '${w.level}'`,
  ];
  if (w.exampleTr) parts.push(`exampleTr: '${escapeStr(w.exampleTr)}'`);
  if (w.cefrLevel) parts.push(`cefrLevel: '${w.cefrLevel}'`);
  if (w.partOfSpeech) parts.push(`partOfSpeech: '${w.partOfSpeech}'`);
  if (w.topic) parts.push(`topic: '${w.topic}'`);
  return `  { ${parts.join(', ')} },`;
}

// Only the header comment changed after the lossless 3B.0 migration (it named
// the retired content/vocabulary.csv); the data lines are unchanged.
export function renderVocabularyBlock(words: readonly GeneratedWord[]): string {
  const of = (level: string) => words.filter(w => w.level === level).map(wordToLine);
  return [
    `// ─── VOCABULARY DATA START ────────────────────────────────────────────────────`,
    `// This block is managed by scripts/generate-vocabulary.ts.`,
    `// Edit content/core/ (English) and content/packs/tr/ (Turkish), then run: npm run vocab:generate -- --write`,
    `// Do not edit this section by hand — your changes will be overwritten.`,
    `// ──────────────────────────────────────────────────────────────────────────────`,
    `export const vocabulary: Word[] = [`,
    `  // ===== EASY WORDS (A1-A2) =====`,
    ...of('easy'),
    ``,
    `  // ===== MEDIUM WORDS (B1-B2) =====`,
    ...of('medium'),
    ``,
    `  // ===== HARD WORDS (C1-C2) =====`,
    ...of('hard'),
    `];`,
    `// ─── VOCABULARY DATA END ──────────────────────────────────────────────────────`,
  ].join('\n');
}

/** Replaces the guarded block (START line through the END line); throws if the markers are missing. */
export function spliceVocabularyBlock(existing: string, block: string): string {
  const startIdx = existing.indexOf(BLOCK_START);
  const endIdx = existing.indexOf(BLOCK_END);
  if (startIdx === -1 || endIdx === -1) throw new Error('vocabulary.ts has no VOCABULARY DATA START/END markers');
  const endLineEnd = existing.indexOf('\n', endIdx);
  return existing.slice(0, startIdx) + block + (endLineEnd === -1 ? '' : existing.slice(endLineEnd));
}

/** Counts behind the runtime provenance text (src/content/core.ts, packs/tr.ts), so it cannot go stale. */
export interface ProvenanceCounts {
  CORE_NGSL_LEMMAS: number;
  CORE_EDITORIAL_LEMMAS: number;
  CORE_EXAMPLES_CLAUDE_DOCUMENTED: number;
  CORE_EXAMPLES_UNKNOWN: number;
  TR_MEANINGS_CLAUDE: number;
  TR_MEANINGS_CLAUDE_3B1: number;
  TR_MEANINGS_LEGACY: number;
  TR_MEANINGS_BLIND_MATCHED: number;
  TR_MEANINGS_REVIEW_3B2: number;
}

export function provenanceCounts(core: readonly CoreRow[], tr: readonly SenseRow[]): ProvenanceCounts {
  return {
    CORE_NGSL_LEMMAS: core.filter(r => r.sourceId === 'ngsl-1.2').length,
    CORE_EDITORIAL_LEMMAS: core.filter(r => r.sourceId === EDITORIAL).length,
    CORE_EXAMPLES_CLAUDE_DOCUMENTED: core.filter(r => r.exampleOrigin === 'claude-documented').length,
    CORE_EXAMPLES_UNKNOWN: core.filter(r => r.exampleOrigin === 'unknown').length,
    TR_MEANINGS_CLAUDE: tr.filter(r => r.source === 'claude-code-2026').length,
    TR_MEANINGS_CLAUDE_3B1: tr.filter(r => r.source === 'claude-3b1-2026-12').length,
    TR_MEANINGS_LEGACY: tr.filter(r => r.source === 'legacy-2026-03').length,
    TR_MEANINGS_BLIND_MATCHED: tr.filter(r => r.source === 'legacy-blind-matched').length,
    TR_MEANINGS_REVIEW_3B2: tr.filter(r => r.source === 'review-3b2-2026-12').length,
  };
}

export const renderCoreMeta = (coreVersion: string, counts: ProvenanceCounts): string => [
  '// GENERATED — do not edit.  Source: content/core/core.json, content/core/senses.csv,',
  '// content/packs/tr/senses.csv.  Regenerate: npm run vocab:generate -- --write',
  '',
  `export const CORE_VERSION = '${coreVersion}';`,
  '',
  '// Provenance counts for the runtime source text (src/content/core.ts, src/content/packs/tr.ts).',
  ...Object.entries(counts).map(([k, v]) => `export const ${k} = ${v};`),
  '',
].join('\n');

export function generate(input: GenerateInput): GenerateOutput {
  const errors: string[] = [];
  const out: GenerateOutput = { vocabularyTs: '', coreMetaTs: '', coreVersion: '', words: [], errors };

  let coreVersion = '';
  try {
    const cj = JSON.parse(input.coreJson);
    if (cj?.format !== 1) errors.push('core.json: format must be 1');
    if (typeof cj?.coreVersion !== 'string' || !/^[A-Za-z0-9._-]+$/.test(cj.coreVersion)) errors.push('core.json: coreVersion must be a non-empty string of [A-Za-z0-9._-]');
    else coreVersion = cj.coreVersion;
  } catch (e) { errors.push(`core.json is not valid JSON: ${e instanceof Error ? e.message : String(e)}`); }

  const registry = parseRegistry(input.sourcesJson);
  errors.push(...registry.errors.map(m => `sources.json: ${m}`));
  const selectionIds = new Set(registry.entries.filter(e => e.use === 'selection').map(e => e.id));

  const core = parseCoreRows(input.coreCsv);
  errors.push(...core.issues.map(m => `senses.csv: ${m}`));
  errors.push(...validateCore(core.rows, selectionIds));

  const ledger = parseLedger(input.ledgerCsv);
  errors.push(...ledger.issues, ...validateLedger(ledger.rows));
  if (ledger.issues.length === 0) errors.push(...crossCheckCore(ledger.rows, core.rows.map(r => Number(r.id))));

  try {
    const tm = JSON.parse(input.trMetaJson);
    if (tm?.lang !== 'tr') errors.push('packs/tr/meta.json: lang must be "tr"');
    if (tm?.coreVersion !== coreVersion) errors.push(`packs/tr/meta.json: coreVersion ${JSON.stringify(tm?.coreVersion)} is not the core's ${JSON.stringify(coreVersion)}`);
  } catch (e) { errors.push(`packs/tr/meta.json is not valid JSON: ${e instanceof Error ? e.message : String(e)}`); }

  const tr = parseSenseRows(input.trCsv);
  errors.push(...tr.issues.map(i => `packs/tr/senses.csv: ${i.message}`));
  const trById = new Map<string, SenseRow>();
  for (const r of tr.rows) {
    if (trById.has(r.senseId)) errors.push(`packs/tr: duplicate row ${r.senseId}`);
    trById.set(r.senseId, r);
  }
  const coreSenseIds = new Set(core.rows.map(r => `s${r.id}`));
  for (const id of trById.keys()) if (!coreSenseIds.has(id)) errors.push(`packs/tr: row ${id} is not a core sense`);

  for (const c of core.rows) {
    const senseId = `s${c.id}`;
    const t = trById.get(senseId);
    if (!t || t.meaning.trim() === '') { errors.push(`${senseId} (${c.lemma}) has no Turkish meaning; the built-in vocabulary needs one for every core sense`); continue; }
    const drift: string[] = [];
    if (t.wordId !== c.id) drift.push('wordId');
    if (t.word !== c.lemma) drift.push('word');
    if (t.partOfSpeech !== c.pos) drift.push('partOfSpeech');
    if (t.example !== c.example) drift.push('example');
    if (drift.length) errors.push(`packs/tr ${senseId}: read-only English copy differs from the core (${drift.join(', ')})`);
    out.words.push({
      id: Number(c.id),
      word: c.lemma,
      translation: t.meaning,
      example: c.example,
      ...(t.exampleTranslation ? { exampleTr: t.exampleTranslation } : {}),
      level: c.level,
      ...(c.cefr ? { cefrLevel: c.cefr } : {}),
      ...(c.pos ? { partOfSpeech: c.pos } : {}),
      ...(c.topic ? { topic: c.topic } : {}),
    });
  }

  try { out.vocabularyTs = spliceVocabularyBlock(input.vocabularyTs, renderVocabularyBlock(out.words)); }
  catch (e) { errors.push(e instanceof Error ? e.message : String(e)); }
  out.coreVersion = coreVersion;
  out.coreMetaTs = coreVersion ? renderCoreMeta(coreVersion, provenanceCounts(core.rows, tr.rows)) : '';
  return out;
}
