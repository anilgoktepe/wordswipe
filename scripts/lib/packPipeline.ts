// ─── Content pack pipeline (Phase 3A) ────────────────────────────────────────
//
// Authoring side of a language pack: content/packs/<lang>/meta.json + senses.csv
// (translators work in the CSV) → checked here → built into the runtime
// LanguagePack (src/content/types.ts).  Pure, except the explicit loaders at
// the bottom (loadPackDir, writeTemplate), which are the only code that
// touches the disk.  Imported by scripts/validate-pack.ts,
// scripts/export-pack-template.ts, scripts/export-fixture-sample.ts and
// scripts/content-test.ts.
//
// What this proves: structure, identity, hygiene, playability, provenance.
// What it cannot prove: that a translation is right.  Every language needs an
// independent human review (HUMAN_REVIEW_NOTICE).

import { createHash } from 'crypto';
import * as fs from 'fs';
import * as path from 'path';

import { CORE } from '../../src/content/core';
import { BAD_CHARS, MAX_EXAMPLE_TRANSLATION_CHARS, MAX_MEANING_CHARS, validatePack, wordsFromPack } from '../../src/content/registry';
import { normalizeMeaning, normalizeTerm } from '../../src/content/normalize';
import type { ContentSource, CoreContent, LanguagePack } from '../../src/content/types';
import type { Word } from '../../src/data/vocabulary';
import { MEANING_LANGS, parseMeaningLang, type MeaningLang } from '../../src/i18n/languages';
import { generateQuiz, isPlayableQuestion, mulberry32, wordsConflict, type QuizDirection } from '../../src/utils/quizGenerator';

export const HUMAN_REVIEW_NOTICE =
  'Automated checks do not prove translation quality; every language needs an independent human language review.';

// ─── Types ───────────────────────────────────────────────────────────────────

/** prototype: pack-level only — content shipped before review (the Turkish pack); its rows are draft and it ranks like draft. */
export type AuthorStatus = 'fixture' | 'prototype' | 'draft' | 'reviewed' | 'verified';
export const AUTHOR_STATUSES: readonly AuthorStatus[] = ['fixture', 'prototype', 'draft', 'reviewed', 'verified'];
/** unknown: origin not documented; may back draft rows only (UNKNOWN_ORIGIN). */
export const SOURCE_METHODS = ['human', 'ai-assisted', 'licensed-dataset', 'fixture', 'unknown'] as const;

export interface SourceMeta {
  name: string;
  licence: string;
  licenceStatus: 'unverified' | 'verified';
  method: typeof SOURCE_METHODS[number];
  tool?: string;
  url?: string;
}

export interface PackMeta {
  format: 1;
  lang: MeaningLang;
  packVersion: string;
  coreVersion: string;
  status: AuthorStatus;
  /** Becomes LanguagePack.source. */
  source: ContentSource;
  /** Authoring-only provenance: where each row's text came from. */
  sources: Record<string, SourceMeta>;
  style?: { nounArticles?: 'forbid' | 'allow' | 'require' };
}

export const ROW_COLUMNS = [
  'senseId', 'wordId', 'word', 'partOfSpeech', 'example',
  'meaning', 'exampleTranslation', 'source', 'status', 'reviewer', 'notes',
] as const;

/** One CSV row.  word / partOfSpeech / example are read-only copies of the English core. */
export type SenseRow = Record<typeof ROW_COLUMNS[number], string>;

export interface Issue { code: string; senseId?: string; message: string }

export interface PackStats {
  lang: string;
  packStatus: string;
  coreSenses: number;
  rows: number;
  translated: number;
  coverage: number;
  withExample: number;
  byStatus: Record<string, number>;
  bySource: Record<string, number>;
  longestMeaning: { senseId: string; chars: number } | null;
  conflictGroups: number;
  quiz: { total: number; playable: number; ratio: number };
}

export interface CheckResult { errors: Issue[]; warnings: Issue[]; stats: PackStats }

/** Word Match card: a longer meaning wraps to a third line. */
export const LONG_UI_CHARS = 28;
/** A full Word Match round. */
export const MATCH_ROUND = 5;

// ─── CSV ─────────────────────────────────────────────────────────────────────

/**
 * RFC 4180 style, UTF-8: quoted fields may hold commas, doubled quotes and
 * newlines; CRLF or LF; a leading BOM (Excel) is dropped; blank lines are
 * skipped.  Fields are never trimmed — outer spaces are a finding, not noise.
 */
export function parseCsv(text: string): string[][] {
  return scanCsv(text).table;
}

/** parseCsv plus what it found wrong: an unterminated quote, or a quote inside an unquoted field. */
export function scanCsv(text: string): { table: string[][]; problems: string[] } {
  const src = text.charCodeAt(0) === 0xFEFF ? text.slice(1) : text;
  const out: string[][] = [];
  const problems: string[] = [];
  let rec: string[] = [];
  let field = '';
  let quoted = false;
  let fieldStart = true;
  const endRecord = () => {
    rec.push(field);
    if (!(rec.length === 1 && rec[0] === '')) out.push(rec);
    rec = [];
    field = '';
  };
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    const atStart = fieldStart;
    fieldStart = false;
    if (quoted) {
      if (ch !== '"') field += ch;
      else if (src[i + 1] === '"') { field += '"'; i++; }
      else quoted = false;
    } else if (ch === '"') {
      if (atStart) quoted = true;
      else { problems.push(`record ${out.length + 1} has a quote inside an unquoted field`); field += ch; }
    } else if (ch === ',') { rec.push(field); field = ''; fieldStart = true; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && src[i + 1] === '\n') i++; endRecord(); fieldStart = true; }
    else field += ch;
  }
  if (quoted) problems.push(`record ${out.length + 1} ends inside an open quote (no closing quote before the end of the file)`);
  if (field !== '' || rec.length > 0) endRecord();
  return { table: out, problems };
}

const needsQuotes = (f: string) => /[",\r\n]/.test(f) || f !== f.trim();

export function toCsv(table: readonly (readonly string[])[]): string {
  return table.map(r => r.map(f => (needsQuotes(f) ? `"${f.replace(/"/g, '""')}"` : f)).join(',')).join('\n') + '\n';
}

/** Rows of a review sheet CSV where a person has written a decision, reviewer or notes (review:sheet never overwrites those). */
export function filledReviewRows(text: string): number {
  const [head = [], ...body] = parseCsv(text);
  const human = ['decision', 'reviewer', 'notes'].map(c => head.indexOf(c)).filter(i => i >= 0);
  return body.filter(r => human.some(i => (r[i] ?? '').trim() !== '')).length;
}

export const serializeSenseRows = (rows: readonly SenseRow[]): string =>
  toCsv([[...ROW_COLUMNS], ...rows.map(r => ROW_COLUMNS.map(c => r[c]))]);

export function parseSenseRows(text: string): { rows: SenseRow[]; issues: Issue[] } {
  const { table, problems } = scanCsv(text);
  const issues: Issue[] = problems.map(message => ({ code: 'CSV_FORMAT', message }));
  if (table.length === 0 || table[0].join(',') !== ROW_COLUMNS.join(',')) {
    issues.push({ code: 'CSV_FORMAT', message: `header must be exactly: ${ROW_COLUMNS.join(',')}` });
    return { rows: [], issues };
  }
  const rows: SenseRow[] = [];
  table.slice(1).forEach((rec, i) => {
    if (rec.length !== ROW_COLUMNS.length) {
      issues.push({ code: 'CSV_FORMAT', message: `record ${i + 2} has ${rec.length} columns, expected ${ROW_COLUMNS.length}` });
      return;
    }
    rows.push(Object.fromEntries(ROW_COLUMNS.map((c, k) => [c, rec[k]])) as SenseRow);
  });
  return { rows, issues };
}

// ─── meta.json ───────────────────────────────────────────────────────────────

// ─── Canonical row order (Phase 3B.2.1) ──────────────────────────────────────
//
// A pack's senses.csv lists its rows in the English core's authoring order:
// the row order of content/core/senses.csv (not CORE.senses, which follows
// vocabulary.ts).  pack:sort moves rows only: the
// file must already be in serializeSenseRows form so the reorder is byte-exact
// per row, and the result is checked field by field against the input.

/** True when both lists hold the same senseIds with identical fields. */
export function sameRowsBySenseId(a: readonly SenseRow[], b: readonly SenseRow[]): boolean {
  if (a.length !== b.length) return false;
  const byId = new Map(a.map(r => [r.senseId, r]));
  if (byId.size !== a.length) return false;
  return b.every(r => { const o = byId.get(r.senseId); return !!o && ROW_COLUMNS.every(c => o[c] === r[c]); });
}

export const CORE_SENSES_CSV = 'content/core/senses.csv';

/** The repo's content/core/senses.csv order (the order CORE's authoring file has). */
export const repoCoreOrder = (): string[] => coreCsvOrder(fs.readFileSync(path.join(__dirname, '..', '..', CORE_SENSES_CSV), 'utf8'));

/** senseIds in the row order of content/core/senses.csv (first column = id). */
export function coreCsvOrder(coreCsvText: string): string[] {
  return scanCsv(coreCsvText).table.slice(1).map(r => `s${r[0]}`);
}

/** The first pair of rows out of core order, or null. Rows the core does not have are ignored here (checkPack reports them). */
export function rowOrderProblem(rows: readonly SenseRow[], coreOrder: readonly string[]): string | null {
  const order = new Map(coreOrder.map((id, i) => [id, i]));
  let prev: SenseRow | null = null;
  for (const r of rows) {
    if (!order.has(r.senseId)) continue;
    if (prev && order.get(r.senseId)! < order.get(prev.senseId)!) return `${r.senseId} comes after ${prev.senseId}, but the core lists it earlier; run: npm run pack:sort -- <pack dir>`;
    prev = r;
  }
  return null;
}

export interface SortResult { csv: string | null; changed: boolean; moved: number; problems: string[] }

export function sortPackCsv(csvText: string, coreOrder: readonly string[]): SortResult {
  const refuse = (problems: string[]): SortResult => ({ csv: null, changed: false, moved: 0, problems });
  const parsed = parseSenseRows(csvText);
  if (parsed.issues.length) return refuse(parsed.issues.map(i => i.message));
  if (serializeSenseRows(parsed.rows) !== csvText) return refuse(['the file is not in canonical CSV form (serializeSenseRows would change quoting or line endings), so a row-only reorder cannot be guaranteed; fix the file first']);
  const order = new Map(coreOrder.map((id, i) => [id, i]));
  const seen = new Set<string>();
  const problems: string[] = [];
  for (const r of parsed.rows) {
    if (seen.has(r.senseId)) problems.push(`duplicate senseId ${r.senseId}`);
    seen.add(r.senseId);
    if (!order.has(r.senseId)) problems.push(`${r.senseId} is not a core sense (${CORE_SENSES_CSV})`);
  }
  if (problems.length) return refuse(problems);
  const sorted = [...parsed.rows].sort((a, b) => order.get(a.senseId)! - order.get(b.senseId)!);
  const csv = serializeSenseRows(sorted);
  if (!sameRowsBySenseId(parsed.rows, parseSenseRows(csv).rows)) return refuse(['internal: the sorted rows differ from the input']);
  const moved = sorted.filter((r, i) => parsed.rows[i].senseId !== r.senseId).length;
  return { csv, changed: csv !== csvText, moved, problems: [] };
}

export const serializeMeta = (meta: PackMeta): string => JSON.stringify(meta, null, 2) + '\n';

/** Shape check only; content rules are checkPack's. */
export function parseMeta(raw: unknown): { meta: PackMeta | null; issues: Issue[] } {
  const issues: Issue[] = [];
  const bad = (m: string) => issues.push({ code: 'META', message: m });
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    bad('meta.json is not an object');
    return { meta: null, issues };
  }
  const m = raw as Record<string, unknown>;
  if (m.format !== 1) bad(`format must be 1, got ${JSON.stringify(m.format)}`);
  for (const k of ['lang', 'packVersion', 'coreVersion'] as const) {
    if (typeof m[k] !== 'string') bad(`${k} must be a string`);
  }
  if (!AUTHOR_STATUSES.includes(m.status as AuthorStatus)) {
    bad(`status must be one of ${AUTHOR_STATUSES.join(' | ')}, got ${JSON.stringify(m.status)}`);
  }
  if (!m.source || typeof m.source !== 'object' || Array.isArray(m.source)) bad('source must be an object');
  if (!m.sources || typeof m.sources !== 'object' || Array.isArray(m.sources)) bad('sources must be an object keyed by source id');
  if (m.style !== undefined) {
    const s = m.style as Record<string, unknown> | null;
    if (!s || typeof s !== 'object' || Array.isArray(s)) bad('style must be an object');
    else if (s.nounArticles !== undefined && !['forbid', 'allow', 'require'].includes(s.nounArticles as string)) bad('style.nounArticles must be forbid | allow | require');
  }
  return { meta: issues.length ? null : (raw as PackMeta), issues };
}

// ─── Build the runtime pack ──────────────────────────────────────────────────

/**
 * The runtime LanguagePack: package-level metadata plus, per row with a
 * meaning, senseId / meaning / exampleTranslation.  Rows without a meaning are
 * left out; `sources`, `style` and row provenance stay on the authoring side.
 * Text is passed through untouched, so validatePack still sees what was written.
 */
export function buildLanguagePack(meta: PackMeta, rows: readonly SenseRow[]): LanguagePack {
  const translations = rows
    .filter(r => r.meaning.trim() !== '')
    .map(r => (r.exampleTranslation.trim() !== ''
      ? { senseId: r.senseId, meaning: r.meaning, exampleTranslation: r.exampleTranslation }
      : { senseId: r.senseId, meaning: r.meaning }));
  return {
    format: 1,
    lang: meta.lang,
    packVersion: meta.packVersion,
    coreVersion: meta.coreVersion,
    status: meta.status,
    source: meta.source,
    translations,
  };
}

// ─── Checks ──────────────────────────────────────────────────────────────────

/**
 * WRONG_LANG: characters that cannot occur in a language.  Deliberately small —
 * a false alarm on a legitimate word is worse than a missed one here.  Turkish
 * letters are the realistic leak (the first pack was Turkish); the rest catch
 * a pack pasted under the wrong language code.
 */
const ONLY_IN: readonly { chars: string; langs: readonly MeaningLang[] }[] = [
  { chars: 'ğışİĞŞ', langs: ['tr'] },
  { chars: 'ßẞ', langs: ['de'] },
  { chars: 'ñÑ', langs: ['es'] },
  { chars: 'ãõÃÕ', langs: ['pt-BR'] },
  { chars: 'œŒ', langs: ['fr'] },
];

const ARTICLES: Partial<Record<MeaningLang, readonly string[]>> = {
  es: ['el', 'la', 'los', 'las'],
  'pt-BR': ['o', 'a', 'os', 'as'],
  fr: ['le', 'la', 'les'],
  de: ['der', 'die', 'das'],
};
const ALL_ARTICLES = new Set<string>(Object.values(ARTICLES).flat() as string[]);

/** A meaning field is a list: , ; / separate parts, a parenthesised qualifier is not part of the meaning. */
const partsOf = (meaning: string): string[] =>
  meaning.split(/[,;/]/).map(p => p.replace(/\([^)]*\)/g, '').trim()).filter(Boolean);
const tokensOf = (s: string): string[] => s.split(/\s+/).filter(Boolean);
const isUpper = (c: string) => c.toLowerCase() !== c && c.toUpperCase() === c;
const isLower = (c: string) => c.toUpperCase() !== c && c.toLowerCase() === c;

function leadingArticle(lang: MeaningLang, part: string): boolean {
  if (lang === 'fr' && /^l['’]/i.test(part)) return true;
  const first = tokensOf(part)[0]?.toLowerCase();
  return !!first && (ARTICLES[lang]?.includes(first) ?? false);
}

/** POS_SHAPE: does this part look like the part of speech it is meant to be?  Light heuristics, warnings only. */
function posShapeProblem(lang: MeaningLang, pos: string | undefined, part: string): string | null {
  const toks = tokensOf(part);
  if (toks.length === 0) return null;
  if (pos === 'noun' && lang === 'de') {
    const last = toks[toks.length - 1];
    return isUpper(last[0]) || !isLower(last[0]) ? null : 'German nouns are capitalised';
  }
  if (pos !== 'verb') return null;
  if (lang === 'de') {
    const last = toks[toks.length - 1];
    return isLower(last[0]) && /n$/.test(last) ? null : 'a German infinitive is lowercase and ends in -n';
  }
  if (lang === 'fr') {
    const head = tokensOf(part.replace(/^(?:se\s+|s['’])/i, ''))[0] ?? '';
    return /(?:er|ir|re)$/i.test(head) ? null : 'a French infinitive ends in -er, -ir, -re or -oir';
  }
  if (lang === 'es') return /(?:[aei]r|ír)(?:se)?$/i.test(toks[0]) ? null : 'a Spanish infinitive ends in -ar, -er or -ir';
  if (lang === 'pt-BR') return /(?:[aei]r|[oô]r)(?:-?se)?$/i.test(toks[0]) ? null : 'a Portuguese infinitive ends in -ar, -er, -ir, -or or -ôr';
  return null;
}

const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const lettersOf = (s: string): string[] => fold(s).match(/\p{L}+/gu) ?? [];
function commonPrefix(a: string, b: string): number {
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  return i;
}

/**
 * EXAMPLE_MEANING: does the example translation use some form of the meaning?
 * A word of the translation and a word of the meaning share a prefix of 4
 * letters (the whole word when the meaning word is shorter), case and accent
 * folded for this comparison only.  Meaning words under 3 letters and articles
 * carry no signal and are skipped.  Inflection-tolerant, not a proof.
 */
function exampleUsesMeaning(meaning: string, example: string): boolean | null {
  const mts = lettersOf(meaning).filter(t => t.length >= 3 && !ALL_ARTICLES.has(t));
  if (mts.length === 0) return null;
  const ets = lettersOf(example);
  return mts.some(mt => ets.some(et => commonPrefix(et, mt) >= Math.min(4, mt.length)));
}

function unicodeProblem(s: string): string | null {
  if (s !== s.normalize('NFC')) return 'not NFC-normalised';
  if (BAD_CHARS.test(s)) return 'contains a control, invisible or bidi character';
  if (s !== s.trim()) return 'has leading or trailing spaces';
  if (/ {2,}/.test(s)) return 'has double spaces';
  return null;
}

const RANK: Record<string, number> = { prototype: 0, draft: 0, reviewed: 1, verified: 2 };
const isStrict = (status: string) => status === 'reviewed' || status === 'verified';

const AI_NAMES = ['claude', 'sonnet', 'opus', 'haiku', 'fable', 'anthropic', 'gpt', 'chatgpt', 'openai', 'gemini', 'copilot',
  'mistral', 'llama', 'grok', 'deepseek', 'qwen', 'llm', 'assistant', 'ai'];
/** Look-alike letters (Cyrillic, Greek) and digits folded to the Latin letter they imitate: Сlaude, C1aude. */
const LOOKALIKE: Record<string, string> = {
  'а': 'a', 'в': 'b', 'е': 'e', 'ё': 'e', 'і': 'i', 'ї': 'i', 'ј': 'j', 'к': 'k', 'м': 'm', 'н': 'h', 'о': 'o', 'р': 'p', 'с': 'c',
  'т': 't', 'у': 'y', 'х': 'x', 'ӏ': 'l', 'α': 'a', 'ε': 'e', 'ι': 'i', 'κ': 'k', 'ο': 'o', 'ρ': 'p', 'τ': 't', 'υ': 'u', 'ν': 'v',
  '0': 'o', '1': 'l', '3': 'e', '4': 'a', '5': 's', '7': 't', '@': 'a', '$': 's',
};
/**
 * A reviewer name that identifies an AI: a word of it is an AI name (longer names also as a prefix: ClaudeBot),
 * after folding accents, full-width forms and look-alike letters. AI review never signs a row off.
 * This is a guard against honest mistakes, not proof of identity: the name is a claim, and git authorship is the audit trail.
 * It errs towards refusing: a person whose name is a word on the list (Ai Weiwei) must sign with a longer form.
 */
export function isAiReviewer(name: string): boolean {
  const folded = name.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/./gu, c => LOOKALIKE[c] ?? c);
  const words: string[] = folded.match(/\p{L}+/gu) ?? [];
  return words.some(w => AI_NAMES.some(n => w === n || (n.length >= 5 && w.startsWith(n))));
}
const hasOwn = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k);

export function checkPack(meta: PackMeta, rows: readonly SenseRow[], core: CoreContent = CORE): CheckResult {
  const errors: Issue[] = [];
  const warnings: Issue[] = [];
  const E = (code: string, message: string, senseId?: string) => errors.push({ code, message, ...(senseId ? { senseId } : {}) });
  const W = (code: string, message: string, senseId?: string) => warnings.push({ code, message, ...(senseId ? { senseId } : {}) });
  const strictPack = isStrict(meta.status);
  const fixturePack = meta.status === 'fixture';
  const lang = parseMeaningLang(meta.lang);
  const sources: Record<string, SourceMeta> = meta.sources && typeof meta.sources === 'object' ? meta.sources : {};
  const coreById = new Map(core.senses.map(s => [s.senseId, s]));

  if (meta.coreVersion !== core.coreVersion) E('CORE_VERSION', `pack written for core ${JSON.stringify(meta.coreVersion)}, this core is ${core.coreVersion}`);

  // provenance of the pack itself
  for (const [id, s] of Object.entries(sources)) {
    const missing: string[] = [];
    if (!s || typeof s.name !== 'string' || !s.name.trim()) missing.push('name');
    if (!s || typeof s.licence !== 'string' || !s.licence.trim()) missing.push('licence');
    if (!s || (s.licenceStatus !== 'unverified' && s.licenceStatus !== 'verified')) missing.push('licenceStatus');
    if (!s || !SOURCE_METHODS.includes(s.method)) missing.push('method');
    if (missing.length) E('SOURCE_META', `sources.${id} is missing or has an invalid ${missing.join(', ')}`);
    else if (!fixturePack && s.method === 'fixture') E('SOURCE_FIXTURE', `sources.${id} is a fixture source, which a ${meta.status} pack cannot claim`);
    else if (fixturePack && s.method !== 'fixture') E('SOURCE_FIXTURE', `sources.${id} has method ${JSON.stringify(s.method)}; a fixture pack may only use fixture sources`);
  }

  // rows
  const seen = new Set<string>();
  const stats: PackStats = {
    lang: String(meta.lang), packStatus: String(meta.status), coreSenses: core.senses.length,
    rows: rows.length, translated: 0, coverage: 0, withExample: 0,
    byStatus: {}, bySource: {}, longestMeaning: null, conflictGroups: 0,
    quiz: { total: 0, playable: 0, ratio: 0 },
  };
  const validRowStatuses = fixturePack ? ['fixture'] : ['draft', 'reviewed', 'verified'];
  const rowRanks: { rank: number; senseId: string; status: string }[] = [];
  const verifiedSources = new Map<string, { first: string; count: number }>();

  for (const row of rows) {
    const id = row.senseId;
    stats.byStatus[row.status] = (stats.byStatus[row.status] ?? 0) + 1;
    const sense = coreById.get(id);
    if (!sense) { E('ID_UNKNOWN', `sense id ${JSON.stringify(id)} is not in the core`, id); continue; }
    if (seen.has(id)) { E('ID_DUP', 'duplicate row for this sense', id); continue; }
    seen.add(id);

    if (row.wordId !== String(sense.id)) E('ID_MISMATCH', `wordId ${JSON.stringify(row.wordId)} is not ${sense.id}`, id);
    const drift: string[] = [];
    if (row.word !== sense.lemma) drift.push(`word ${JSON.stringify(row.word)} (core: ${JSON.stringify(sense.lemma)})`);
    if (row.partOfSpeech !== (sense.pos ?? '')) drift.push(`partOfSpeech ${JSON.stringify(row.partOfSpeech)} (core: ${JSON.stringify(sense.pos ?? '')})`);
    if (row.example !== sense.example) drift.push('example');
    if (drift.length) E('CORE_DRIFT', `read-only English copy differs from the core: ${drift.join('; ')}`, id);

    const rowStrict = isStrict(row.status);
    if (!validRowStatuses.includes(row.status)) {
      E('STATUS_RANK', `row status ${JSON.stringify(row.status)} is not allowed in a ${meta.status} pack (${validRowStatuses.join(' | ')})`, id);
    } else if (!fixturePack) rowRanks.push({ rank: RANK[row.status], senseId: id, status: row.status });
    if (rowStrict && !row.reviewer.trim()) E('REVIEWER_MISSING', `${row.status} row has no reviewer`, id);
    else if (rowStrict && isAiReviewer(row.reviewer)) E('REVIEWER_AI', `${row.status} row names an AI as its reviewer (${JSON.stringify(row.reviewer)}); only a person signs a row off`, id);

    const meaning = row.meaning;
    if (meaning.trim() === '') {
      if (rowStrict) E('EMPTY_ROW_REVIEWED', `${row.status} row has no meaning`, id);
      else (strictPack ? E : W)('EMPTY_MEANING', 'no meaning yet', id);
      continue;
    }

    stats.translated++;
    stats.bySource[row.source] = (stats.bySource[row.source] ?? 0) + 1;
    if (row.source.trim() === '' || !hasOwn(sources, row.source)) E('SOURCE_UNKNOWN', `source ${JSON.stringify(row.source)} is not a key of meta.sources`, id);
    else if ((rowStrict || strictPack) && sources[row.source]?.method === 'unknown') {
      E('UNKNOWN_ORIGIN', `source ${JSON.stringify(row.source)} has an undocumented origin and cannot back a ${rowStrict ? row.status : meta.status} ${rowStrict ? 'row' : 'pack'}`, id);
    }
    if (row.status === 'verified' || (meta.status === 'verified')) {
      const v = verifiedSources.get(row.source);
      if (v) v.count++; else verifiedSources.set(row.source, { first: id, count: 1 });
    }
    if (!stats.longestMeaning || meaning.length > stats.longestMeaning.chars) stats.longestMeaning = { senseId: id, chars: meaning.length };

    const example = row.exampleTranslation.trim() === '' ? '' : row.exampleTranslation;
    if (example) stats.withExample++;

    for (const [label, text] of [['meaning', meaning], ['exampleTranslation', example]] as const) {
      if (!text) continue;
      const u = unicodeProblem(text);
      if (u) E('UNICODE', `${label} ${u}`, id);
    }
    if (meaning.length > MAX_MEANING_CHARS) E('TOO_LONG', `meaning is ${meaning.length} chars (max ${MAX_MEANING_CHARS})`, id);
    else if (meaning.length > LONG_UI_CHARS) W('LONG_UI', `meaning is ${meaning.length} chars; over ${LONG_UI_CHARS} wraps on a Word Match card`, id);
    if (example.length > MAX_EXAMPLE_TRANSLATION_CHARS) E('TOO_LONG', `exampleTranslation is ${example.length} chars (max ${MAX_EXAMPLE_TRANSLATION_CHARS})`, id);

    if (lang) {
      for (const [label, text] of [['meaning', meaning], ['exampleTranslation', example]] as const) {
        const t = text.normalize('NFC');
        for (const rule of ONLY_IN) {
          if (rule.langs.includes(lang)) continue;
          const hit = [...rule.chars].find(c => t.includes(c));
          if (hit) { E('WRONG_LANG', `${label} contains "${hit}", which does not occur in ${lang} (only ${rule.langs.join('/')})`, id); break; }
        }
      }
      if (example && normalizeTerm(example) === normalizeTerm(sense.example)) E('WRONG_LANG', 'exampleTranslation is identical to the English example', id);
      if (normalizeMeaning(meaning, lang) === normalizeTerm(sense.lemma)) W('WRONG_LANG', `UNTRANSLATED? meaning equals the English word ${JSON.stringify(sense.lemma)} (fine for a cognate)`, id);

      const pos = sense.pos ?? row.partOfSpeech;
      for (const part of partsOf(meaning)) {
        const shape = posShapeProblem(lang, pos, part);
        if (shape) { W('POS_SHAPE', `${JSON.stringify(part)}: ${shape}`, id); break; }
      }
      const rule = meta.style?.nounArticles;
      if (pos === 'noun' && ARTICLES[lang] && (rule === 'forbid' || rule === 'require')) {
        const bad = partsOf(meaning).find(p => leadingArticle(lang, p) === (rule === 'forbid'));
        if (bad) W('POS_SHAPE', `${JSON.stringify(bad)}: style nounArticles=${rule}`, id);
      }
    }
    if (example && exampleUsesMeaning(meaning, example) === false) {
      W('EXAMPLE_MEANING', 'the example translation shares no word stem with the meaning', id);
    }
  }
  stats.coverage = core.senses.length ? stats.translated / core.senses.length : 0;

  for (const s of core.senses) {
    if (!seen.has(s.senseId)) (strictPack ? E : W)('ID_MISSING', `core sense ${s.senseId} (${s.lemma}) has no row`, s.senseId);
  }

  // status rank: a pack never claims more than its weakest row
  if (!fixturePack && hasOwn(RANK, meta.status) && rowRanks.length) {
    const low = rowRanks.reduce((a, b) => (b.rank < a.rank ? b : a));
    if (RANK[meta.status] > low.rank) {
      E('STATUS_RANK', `pack is ${meta.status} but row ${low.senseId} is ${low.status}`, low.senseId);
    }
  }

  // licences: verified claims need verified licences
  if (meta.status === 'verified' && meta.source?.licenceStatus !== 'verified') E('VERIFIED_LICENCE', 'verified pack, but its source licence is not verified');
  for (const [id, v] of verifiedSources) {
    if (hasOwn(sources, id) && sources[id]?.licenceStatus !== 'verified') {
      E('VERIFIED_LICENCE', `source ${JSON.stringify(id)} licence is not verified but backs ${v.count} verified row(s)`, v.first);
    }
  }

  // the registry's own verdict on what would be built
  const pack = buildLanguagePack(meta, rows);
  for (const m of validatePack(pack, core).errors) E('REGISTRY', m);

  // per-language conflicts, quiz and Word Match playability (need a known language)
  if (lang) {
    const words = wordsFromPack(pack, core);
    const idToSense = new Map(core.senses.map(s => [s.id, s.senseId]));
    checkConflicts(words, idToSense, stats, W);
    checkPlayable(words, idToSense, stats, strictPack ? E : W);
    checkMatchPool(words, W);
  }
  return { errors, warnings, stats };
}

type Emit = (code: string, message: string, senseId?: string) => void;

/** Connected groups of words that cannot share a question or round (shared English or meaning sense). */
function checkConflicts(words: Word[], idToSense: Map<number, string>, stats: PackStats, W: Emit): void {
  const parent = words.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  for (let i = 0; i < words.length; i++) {
    for (let j = i + 1; j < words.length; j++) {
      if (wordsConflict(words[i], words[j])) parent[find(j)] = find(i);
    }
  }
  const groups = new Map<number, Word[]>();
  words.forEach((w, i) => { const r = find(i); groups.set(r, [...(groups.get(r) ?? []), w]); });
  for (const g of groups.values()) {
    if (g.length < 2) continue;
    stats.conflictGroups++;
    W('CONFLICT', `${g.length} senses cannot share a question or round: ${g.map(w => `${idToSense.get(w.id)} ${JSON.stringify(w.translation)}`).join(', ')}`, idToSense.get(g[0].id));
  }
}

/** Every translated sense must make a playable question in both directions over the pack's own pool. */
function checkPlayable(words: Word[], idToSense: Map<number, string>, stats: PackStats, emit: Emit): void {
  const directions: QuizDirection[] = ['term-meaning', 'meaning-term'];
  for (const level of ['easy', 'medium', 'hard'] as const) {
    const pool = words.filter(w => w.level === level);
    for (const direction of directions) {
      const questions = generateQuiz(pool, level, pool, { rng: mulberry32(1), directionFor: () => direction, fallbackPool: words });
      for (const q of questions) {
        stats.quiz.total++;
        if (isPlayableQuestion(q)) stats.quiz.playable++;
        else emit('QUIZ_UNPLAYABLE', `${direction} question has ${q.options.length} usable option(s), needs 4 different ones`, idToSense.get(q.word.id));
      }
    }
  }
  stats.quiz.ratio = stats.quiz.total ? stats.quiz.playable / stats.quiz.total : 0;
}

/** Greedy: lower-bounds the largest set of mutually non-conflicting meanings, enough to say a round cannot fill. */
function checkMatchPool(words: Word[], W: Emit): void {
  for (const level of ['easy', 'medium', 'hard'] as const) {
    const chosen: Word[] = [];
    for (const w of words) if (w.level === level && !chosen.some(c => wordsConflict(c, w))) chosen.push(w);
    if (chosen.length < MATCH_ROUND) W('MATCH_POOL', `level ${level}: ${chosen.length} mutually non-conflicting meaning(s); a Word Match round needs ${MATCH_ROUND}`);
  }
}

/** meta.json text + senses.csv text → everything checkPack finds, plus the file-level problems (and, given `folder`, a folder name that is not meta.lang). Never throws. */
/**
 * coreOrder (senseIds in content/core/senses.csv order; the CLIs pass it): a
 * real pack whose rows are out of that order is ROW_ORDER.  Fixture packs keep
 * their own order, except in a real pack location (content/packs/<lang>): a
 * real pack cannot leave the order by declaring status fixture.
 */
/** A real pack location: a folder directly in a `packs` directory whose name does not start with `_`. */
export const isRealPackLocation = (folder: string): boolean => {
  const abs = path.resolve(folder);
  return path.basename(path.dirname(abs)) === 'packs' && !path.basename(abs).startsWith('_');
};

export function checkPackFiles(metaText: string, csvText: string, core: CoreContent = CORE, folder?: string, coreOrder?: readonly string[]): CheckResult {
  const issues: Issue[] = [];
  let raw: unknown = null;
  try { raw = JSON.parse(metaText); } catch (e) { issues.push({ code: 'META', message: `meta.json is not valid JSON: ${e instanceof Error ? e.message : String(e)}` }); }
  const parsedMeta = raw === null && issues.length ? { meta: null, issues: [] } : parseMeta(raw);
  const parsedRows = parseSenseRows(csvText);
  issues.push(...parsedMeta.issues, ...parsedRows.issues);
  if (!parsedMeta.meta) {
    return {
      errors: issues,
      warnings: [],
      stats: {
        lang: '?', packStatus: '?', coreSenses: core.senses.length, rows: parsedRows.rows.length, translated: 0, coverage: 0,
        withExample: 0, byStatus: {}, bySource: {}, longestMeaning: null, conflictGroups: 0, quiz: { total: 0, playable: 0, ratio: 0 },
      },
    };
  }
  if (folder !== undefined && path.basename(folder) !== parsedMeta.meta.lang) {
    issues.push({ code: 'LANG_FOLDER', message: `folder ${JSON.stringify(path.basename(folder))} does not match meta.lang ${JSON.stringify(parsedMeta.meta.lang)}` });
  }
  const exempt = parsedMeta.meta.status === 'fixture' && !(folder !== undefined && isRealPackLocation(folder));
  if (coreOrder && !exempt) {
    const order = rowOrderProblem(parsedRows.rows, coreOrder);
    if (order) issues.push({ code: 'ROW_ORDER', message: order });
  }
  const result = checkPack(parsedMeta.meta, parsedRows.rows, core);
  return { ...result, errors: [...issues, ...result.errors] };
}

// ─── Report ──────────────────────────────────────────────────────────────────

const pct = (x: number) => `${(x * 100).toFixed(1)}%`;

export function formatReport(result: CheckResult, opts: { maxPerCode?: number } = {}): string[] {
  const max = opts.maxPerCode ?? 8;
  const { stats: s } = result;
  const lines: string[] = [
    `Pack: ${s.lang}   status: ${s.packStatus}`,
    `Rows ${s.rows}   translated ${s.translated}/${s.coreSenses} (coverage ${pct(s.coverage)})   with example translation ${s.withExample}`,
    `By status: ${Object.entries(s.byStatus).map(([k, n]) => `${k} ${n}`).join(', ') || 'none'}`,
    `By source (translated rows): ${Object.entries(s.bySource).map(([k, n]) => `${k || '(none)'} ${n}`).join(', ') || 'none'}`,
    `Longest meaning: ${s.longestMeaning ? `${s.longestMeaning.senseId}, ${s.longestMeaning.chars} chars` : 'none'}`,
    `Conflict groups: ${s.conflictGroups}`,
    `Quiz playable: ${s.quiz.playable}/${s.quiz.total}${s.quiz.total ? ` (${pct(s.quiz.ratio)})` : ''}`,
    '',
  ];
  const section = (label: string, issues: Issue[]) => {
    lines.push(`${label}: ${issues.length}`);
    const byCode = new Map<string, Issue[]>();
    for (const i of issues) byCode.set(i.code, [...(byCode.get(i.code) ?? []), i]);
    for (const code of [...byCode.keys()].sort()) {
      const list = byCode.get(code)!;
      lines.push(`  ${label === 'Errors' ? 'ERROR' : 'WARN '} ${code} x${list.length}`);
      for (const i of list.slice(0, max)) lines.push(`      ${i.senseId ? `${i.senseId}  ` : ''}${i.message}`);
      if (list.length > max) lines.push(`      ... and ${list.length - max} more`);
    }
  };
  section('Errors', result.errors);
  section('Warnings', result.warnings);
  lines.push('', HUMAN_REVIEW_NOTICE);
  return lines;
}

// ─── Authoring files from engineering fixtures and the template ─────────────

/**
 * A fixture LanguagePack as authoring files, mechanically: same senses, same
 * text, status stays 'fixture'.  Refuses any other status, so real content can
 * never pass through here with a fixture's provenance.
 */
export function packToAuthoring(pack: LanguagePack, core: CoreContent = CORE): { meta: PackMeta; rows: SenseRow[] } {
  if (pack.status !== 'fixture') throw new Error(`packToAuthoring converts fixture packs only (got ${pack.status})`);
  const byId = new Map(pack.translations.map(t => [t.senseId, t]));
  for (const id of byId.keys()) if (!core.senses.some(s => s.senseId === id)) throw new Error(`fixture sense ${id} is not in the core`);
  const rows: SenseRow[] = core.senses.filter(s => byId.has(s.senseId)).map(s => {
    const t = byId.get(s.senseId)!;
    return {
      senseId: s.senseId, wordId: String(s.id), word: s.lemma, partOfSpeech: s.pos ?? '', example: s.example,
      meaning: t.meaning, exampleTranslation: t.exampleTranslation ?? '', source: 'fixture', status: 'fixture', reviewer: '', notes: '',
    };
  });
  const meta: PackMeta = {
    format: 1, lang: pack.lang, packVersion: pack.packVersion, coreVersion: pack.coreVersion, status: 'fixture',
    source: pack.source,
    sources: { fixture: { name: pack.source.name, licence: pack.source.licence ?? '', licenceStatus: pack.source.licenceStatus, method: 'fixture' } },
  };
  return { meta, rows };
}

/** An empty draft for one language: every core sense, English filled, translations empty.  The skeleton must be filled in before it validates. */
/** Rows of a new pack in canonical row order (content/core/senses.csv); senses that file does not list keep their order at the end. */
export function templateFor(lang: MeaningLang, core: CoreContent = CORE, coreOrder: readonly string[] = repoCoreOrder()): { meta: PackMeta; rows: SenseRow[]; metaJson: string; csv: string } {
  const rank = new Map(coreOrder.map((id, i) => [id, i]));
  const at = (id: string) => rank.get(id) ?? Number.MAX_SAFE_INTEGER;
  const rows: SenseRow[] = core.senses.map(s => ({
    senseId: s.senseId, wordId: String(s.id), word: s.lemma, partOfSpeech: s.pos ?? '', example: s.example,
    meaning: '', exampleTranslation: '', source: '', status: 'draft', reviewer: '', notes: '',
  })).sort((a, b) => at(a.senseId) - at(b.senseId));
  const meta: PackMeta = {
    format: 1, lang, packVersion: `${lang}-draft.0`, coreVersion: core.coreVersion, status: 'draft',
    source: { name: '', licence: null, licenceStatus: 'unverified' },
    sources: { editor: { name: '', licence: '', licenceStatus: 'unverified', method: 'human' } },
  };
  return { meta, rows, metaJson: serializeMeta(meta), csv: serializeSenseRows(rows) };
}

// ─── Generated pack module ───────────────────────────────────────────────────

/** ok: `source` is the module text for `file`.  Otherwise `errors` says why nothing was generated (file, constName and source are empty). */
export interface GeneratedPack { ok: boolean; errors: Issue[]; file: string; constName: string; source: string }

export function generatePackModule(metaText: string, csvText: string, sourceDir: string, core: CoreContent = CORE, folder?: string, coreOrder?: readonly string[]): GeneratedPack {
  const checked = checkPackFiles(metaText, csvText, core, folder, coreOrder);
  const errors = [...checked.errors];
  let raw: unknown = null;
  try { raw = JSON.parse(metaText); } catch { /* checkPackFiles reported it */ }
  const meta = parseMeta(raw).meta;
  const rows = parseSenseRows(csvText).rows;
  if (meta) {
    if (meta.status === 'fixture') errors.push({ code: 'GENERATE_FIXTURE', message: 'a fixture pack is for tests and the QA lab; it is not generated' });
    const translated = new Set(rows.filter(r => r.meaning.trim() !== '').map(r => r.senseId));
    const missing = core.senses.filter(s => !translated.has(s.senseId)).map(s => s.senseId);
    if (missing.length) errors.push({ code: 'GENERATE_INCOMPLETE', message: `${missing.length} of ${core.senses.length} core senses have no meaning (${missing.slice(0, 10).join(', ')}${missing.length > 10 ? ', …' : ''}); every core sense needs one` });
  }
  // sourceDir is written into the header comment; a line break would end the comment and inject code.
  if (/[\u0000-\u001f\u007f\u2028\u2029]/.test(sourceDir)) errors.push({ code: 'GENERATE_SOURCE_DIR', message: `source dir ${JSON.stringify(sourceDir)} contains a control or line-break character` });
  if (!meta || errors.length) return { ok: false, errors, file: '', constName: '', source: '' };

  const order = new Map(core.senses.map((s, i) => [s.senseId, i]));
  const pack = buildLanguagePack(meta, [...rows].sort((a, b) => order.get(a.senseId)! - order.get(b.senseId)!));
  const q = JSON.stringify;
  const sha = (t: string) => createHash('sha256').update(t, 'utf8').digest('hex');
  const constName = `${pack.lang.replace(/[^A-Za-z0-9]/g, '_').toUpperCase()}_PACK`;
  const source = [
    '// ─── GENERATED FILE — do not edit ────────────────────────────────────────────',
    '//',
    `// Generated by scripts/generate-pack.ts: npm run pack:generate -- ${sourceDir}`,
    '// Change the authoring files and run it again; --check fails when this file drifts.',
    '//',
    `//   source dir   ${sourceDir}`,
    `//   meta.json    sha256 ${sha(metaText)}`,
    `//   senses.csv   sha256 ${sha(csvText)}`,
    `//   packVersion  ${pack.packVersion}`,
    `//   coreVersion  ${pack.coreVersion}`,
    `//   status       ${pack.status}`,
    '//',
    '// This file is not imported by app code: only tests and the QA lab register it,',
    "// through the registry's unreleased-pack test door.",
    '',
    "import type { LanguagePack } from '../types';",
    '',
    `export const ${constName}: LanguagePack = {`,
    '  format: 1,',
    `  lang: ${q(pack.lang)},`,
    `  packVersion: ${q(pack.packVersion)},`,
    `  coreVersion: ${q(pack.coreVersion)},`,
    `  status: ${q(pack.status)},`,
    '  source: {',
    `    name: ${q(pack.source.name)},`,
    `    licence: ${q(pack.source.licence)},`,
    `    licenceStatus: ${q(pack.source.licenceStatus)},`,
    ...(pack.source.attribution !== undefined ? [`    attribution: ${q(pack.source.attribution)},`] : []),
    '  },',
    '  translations: [',
    ...pack.translations.map(t => `    { senseId: ${q(t.senseId)}, meaning: ${q(t.meaning)}${t.exampleTranslation !== undefined ? `, exampleTranslation: ${q(t.exampleTranslation)}` : ''} },`),
    '  ],',
    '};',
    '',
  ].join('\n');
  return { ok: true, errors: [], file: `${pack.lang}.generated.ts`, constName, source };
}

// ─── Disk (explicit loaders; the only fs use) ────────────────────────────────

export function loadPackDir(dir: string): { metaText: string; csvText: string } {
  const read = (f: string) => {
    const p = path.join(dir, f);
    if (!fs.existsSync(p)) throw new Error(`${p} not found`);
    return fs.readFileSync(p, 'utf8');
  };
  return { metaText: read('meta.json'), csvText: read('senses.csv') };
}

/** Writes <root>/<lang>/{meta.json,senses.csv}; throws before writing anything if either file exists. */
export function writeTemplate(root: string, lang: string, core: CoreContent = CORE): string[] {
  if (!(MEANING_LANGS as readonly string[]).includes(lang)) throw new Error(`unsupported language ${JSON.stringify(lang)} (${MEANING_LANGS.join(', ')})`);
  const t = templateFor(lang as MeaningLang, core);
  const dir = path.join(root, lang);
  const files: [string, string][] = [[path.join(dir, 'meta.json'), t.metaJson], [path.join(dir, 'senses.csv'), t.csv]];
  for (const [p] of files) if (fs.existsSync(p)) throw new Error(`${p} already exists; refusing to overwrite`);
  fs.mkdirSync(dir, { recursive: true });
  for (const [p, text] of files) fs.writeFileSync(p, text, { flag: 'wx' });
  return files.map(([p]) => p);
}
