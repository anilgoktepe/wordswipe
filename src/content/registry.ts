// ─── Language pack registry (Phase 2) ────────────────────────────────────────
//
// Pure (no react-native imports).  The one place that turns the English core
// plus a meaning-language pack into the Word[] the screens and engines use.
//
//   validatePack     schema, version and content checks; never throws
//   registerPack     adds a pack only if it validates and users could be
//                    offered it (tests and the QA lab add fixtures and
//                    unreleased packs; app code never registers anything)
//   getVocabulary    Word[] for a language, or null when it has no usable
//                    pack — never another language's words instead
//   listMeaningLanguages   every supported code with its offer/release state
//   isReleaseReady / releaseBlockers   what stops the current registry shipping
//
// Release policy — what users may be offered:
//   built-in prototype   the Turkish pack installed by resetRegistry()
//   verified             only when release-ready: verified status, verified
//                        pack licence, verified core licence, full coverage
//   fixture              only registered with allowFixture
//   anything else        only registered with allowUnreleased (tests, QA lab)
//
// The Turkish pack is built in.  Built Word lists are cached per
// lang + packVersion + coreVersion, so a language switch can never be served
// another language's list, and a replaced pack is rebuilt.

import type { Word } from '../data/vocabulary';
import { MEANING_LANGS, parseMeaningLang, type MeaningLang } from '../i18n/languages';
import { CORE } from './core';
import { TR_PACK } from './packs/tr';
import type { CoreContent, LanguagePack, PackStatus } from './types';

/** Longest meaning a pack may carry.  Cards and options wrap; this bounds the worst case. */
export const MAX_MEANING_CHARS = 60;
export const MAX_EXAMPLE_TRANSLATION_CHARS = 300;

const STATUSES: readonly PackStatus[] = ['fixture', 'prototype', 'draft', 'reviewed', 'verified'];
// Control characters (C0 incl. NUL and newlines, DEL, C1), line/paragraph
// separators, and invisible formatting marks — zero-width space/joiners,
// LRM/RLM/ALM, the bidi embeddings, overrides and isolates, BOM.  They can
// disguise text ("ev\u200B" looks like "ev" but compares unequal), so a
// meaning is one line of visible text.
export const BAD_CHARS = /[\u0000-\u001F\u007F-\u009F\u061C\u200B-\u200F\u2028-\u202E\u2060-\u2069\uFEFF]/;

export interface PackReport {
  ok: boolean;
  lang: MeaningLang | null;
  /** Up to 20 problems, most specific first. */
  errors: string[];
  /** Share of core senses with a meaning, 0–1. */
  coverage: number;
  translated: number;
  withExample: number;
  longestMeaning: { senseId: string; chars: number } | null;
}

const MAX_ERRORS = 20;

/** Checks a pack against a core.  Never throws, whatever `raw` is. */
export function validatePack(raw: unknown, core: CoreContent = CORE): PackReport {
  const errors: string[] = [];
  const err = (m: string) => { if (errors.length < MAX_ERRORS) errors.push(m); };
  const report = (lang: MeaningLang | null, translated = 0, withExample = 0,
    longest: PackReport['longestMeaning'] = null): PackReport => ({
    ok: errors.length === 0,
    lang,
    errors,
    coverage: core.senses.length ? translated / core.senses.length : 0,
    translated,
    withExample,
    longestMeaning: longest,
  });

  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    err('pack is not an object');
    return report(null);
  }
  const p = raw as Record<string, unknown>;
  const lang = parseMeaningLang(p.lang);
  if (p.format !== 1) err(`unknown format ${String(p.format)}`);
  if (!lang) err(`unsupported lang ${JSON.stringify(p.lang)}`);
  if (typeof p.packVersion !== 'string' || !p.packVersion.trim() || p.packVersion.length > 40 || BAD_CHARS.test(p.packVersion)) err('bad packVersion');
  if (p.coreVersion !== core.coreVersion) {
    err(`incompatible: pack written for core ${JSON.stringify(p.coreVersion)}, app has ${core.coreVersion}`);
  }
  if (!STATUSES.includes(p.status as PackStatus)) err(`unknown status ${JSON.stringify(p.status)}`);
  const src = p.source as Record<string, unknown> | undefined;
  if (!src || typeof src !== 'object'
    || typeof src.name !== 'string' || !src.name.trim() || BAD_CHARS.test(src.name)
    || !(src.licence === null || typeof src.licence === 'string')
    || (src.licenceStatus !== 'unverified' && src.licenceStatus !== 'verified')) {
    err('bad source');
  } else if (src.licenceStatus === 'verified' && !(typeof src.licence === 'string' && src.licence.trim())) {
    err('licence marked verified but not named');
  }
  if (!Array.isArray(p.translations)) {
    err('translations is not an array');
    return report(lang);
  }

  const known = new Set(core.senses.map(s => s.senseId));
  const seen = new Set<string>();
  let withExample = 0;
  let longest: PackReport['longestMeaning'] = null;
  p.translations.forEach((t: unknown, i: number) => {
    if (!t || typeof t !== 'object') { err(`translations[${i}] is not an object`); return; }
    const e = t as Record<string, unknown>;
    const id = e.senseId;
    if (typeof id !== 'string' || !known.has(id)) { err(`translations[${i}]: unknown senseId ${JSON.stringify(id)}`); return; }
    if (seen.has(id)) { err(`${id}: duplicate`); return; }
    seen.add(id);
    const m = e.meaning;
    if (typeof m !== 'string' || !m.trim()) err(`${id}: empty meaning`);
    else if (m !== m.trim()) err(`${id}: meaning has outer spaces`);
    else if (BAD_CHARS.test(m)) err(`${id}: meaning has control characters`);
    else if (m.length > MAX_MEANING_CHARS) err(`${id}: meaning longer than ${MAX_MEANING_CHARS}`);
    else if (!longest || m.length > longest.chars) longest = { senseId: id, chars: m.length };
    const x = e.exampleTranslation;
    if (x !== undefined) {
      if (typeof x !== 'string' || !x.trim()) err(`${id}: empty exampleTranslation`);
      else if (BAD_CHARS.test(x)) err(`${id}: exampleTranslation has control characters`);
      else if (x.length > MAX_EXAMPLE_TRANSLATION_CHARS) err(`${id}: exampleTranslation too long`);
      else withExample++;
    }
  });
  return report(lang, seen.size, withExample, longest);
}

interface Entry {
  pack: LanguagePack;
  report: PackReport;
  allowFixture: boolean;
  allowUnreleased: boolean;
  /** Installed by resetRegistry(), not through registerPack. */
  builtIn: boolean;
}

const entries = new Map<MeaningLang, Entry>();
const cache = new Map<string, Word[]>();

function install(pack: LanguagePack, report: PackReport, flags: Pick<Entry, 'allowFixture' | 'allowUnreleased' | 'builtIn'>) {
  entries.set(pack.lang, { pack, report: frozenCopy<PackReport>(report), ...flags });
  for (const key of [...cache.keys()]) if (key.startsWith(`${pack.lang}@`)) cache.delete(key);
}

/** Back to the built-in packs only.  Tests and the QA lab use this. */
export function resetRegistry(): void {
  entries.clear();
  cache.clear();
  const report = validatePack(TR_PACK);
  if (report.ok) install(TR_PACK, report, { allowFixture: false, allowUnreleased: false, builtIn: true });
}
resetRegistry();

/** A validated pack or report is plain JSON data: store a frozen copy, so later edits to the caller's object skip nothing. */
function frozenCopy<T = LanguagePack>(raw: unknown): T {
  const freeze = (v: unknown): unknown => {
    if (v && typeof v === 'object') { Object.values(v).forEach(freeze); Object.freeze(v); }
    return v;
  };
  return freeze(JSON.parse(JSON.stringify(raw))) as T;
}

/**
 * Adds or replaces a language's pack — only if it validates.  A fixture is
 * refused unless `allowFixture`; any other pack users could not be offered
 * (see the release policy above) is refused unless `allowUnreleased` — both
 * for tests and the QA lab only.  A pack users can choose
 * now is never replaced by one they could not (draft / reviewed) or by one
 * with fewer meanings — that would empty every session in that language at
 * once.  On refusal the current pack for that language stays.
 */
export function registerPack(raw: unknown, opts: { allowFixture?: boolean; allowUnreleased?: boolean } = {}): PackReport {
  const report = validatePack(raw);
  if (!report.ok) return report;
  const pack = frozenCopy(raw);
  const flags = { allowFixture: !!opts.allowFixture, allowUnreleased: !!opts.allowUnreleased, builtIn: false };
  const refuse = (why: string) => { report.ok = false; report.errors.push(why); return report; };
  if (pack.status === 'fixture' && !flags.allowFixture) return refuse('fixture packs are for tests and the QA lab only');
  const current = entries.get(pack.lang);
  if (selectable(current) && report.coverage < current!.report.coverage) {
    return refuse(`coverage ${report.coverage} is below the current pack's ${current!.report.coverage}`);
  }
  if (!selectable({ pack, report, ...flags })) {
    const gaps = releaseGaps(pack, report).join('; ') || 'not offerable';
    return refuse(selectable(current)
      ? `status ${pack.status} cannot replace the ${current!.pack.status} pack users have now (${gaps})`
      : `${pack.status} pack is not release content: ${gaps} (tests and the QA lab pass allowUnreleased)`);
  }
  install(pack, report, flags);
  return report;
}

/**
 * Can a pack ship to users?  A verified status alone is not enough: the pack
 * and the core both need a confirmed licence, and every sense a meaning.
 */
export function isReleaseReady(pack: LanguagePack, report: PackReport, coreLicenceStatus: 'unverified' | 'verified'): boolean {
  return pack.status === 'verified'
    && pack.source.licenceStatus === 'verified'
    && coreLicenceStatus === 'verified'
    && report.ok
    && report.coverage === 1;
}

/** Why a pack is not release-ready, one reason per missing condition (the core licence is reported once, by releaseBlockers). */
function releaseGaps(pack: LanguagePack, report: PackReport): string[] {
  const gaps: string[] = [];
  if (pack.status !== 'verified') gaps.push(`status ${pack.status} (needs verified)`);
  if (pack.source.licenceStatus !== 'verified') gaps.push('pack licence not verified');
  if (CORE.source.licenceStatus !== 'verified') gaps.push('core licence not verified');
  if (!report.ok) gaps.push('pack does not validate');
  if (report.coverage !== 1) gaps.push(`coverage ${report.coverage} (needs 1)`);
  return gaps;
}

function selectable(e: Entry | undefined): boolean {
  if (!e || !e.report.ok || e.report.translated === 0) return false;
  const s = e.pack.status;
  if (s === 'fixture') return e.allowFixture;
  if (e.allowUnreleased) return true;
  if (s === 'prototype') return e.builtIn;
  if (s === 'verified') return isReleaseReady(e.pack, e.report, CORE.source.licenceStatus);
  return false;
}

/**
 * Every reason the current registry cannot ship commercially; empty = it can.
 * Today: the core and Turkish licences are unverified and Turkish is a prototype.
 */
export function releaseBlockers(): string[] {
  const out: string[] = [];
  if (CORE.source.licenceStatus !== 'verified') out.push('core (NGSL) licence not verified');
  let offered = 0;
  for (const lang of MEANING_LANGS) {
    const e = entries.get(lang);
    if (!e || !selectable(e)) continue;
    offered++;
    for (const gap of releaseGaps(e.pack, e.report)) {
      if (gap !== 'core licence not verified') out.push(`${lang}: ${gap}`);
    }
    if (e.pack.status === 'fixture') out.push(`${lang}: offered only because of allowFixture`);
    else if (e.allowUnreleased && !isReleaseReady(e.pack, e.report, CORE.source.licenceStatus)) {
      out.push(`${lang}: offered only because of allowUnreleased`);
    }
  }
  if (offered === 0) out.push('no meaning language is offered');
  return out;
}

/** The packs users can choose now, in MEANING_LANGS order (the release gate checks exactly these). */
export function offeredPacks(): LanguagePack[] {
  return MEANING_LANGS.flatMap(lang => {
    const e = entries.get(lang);
    return e && selectable(e) ? [e.pack] : [];
  });
}

/** Can a user choose this meaning language now? */
export function isMeaningLangOffered(lang: MeaningLang): boolean {
  return selectable(entries.get(lang));
}

export interface MeaningLangInfo {
  lang: MeaningLang;
  offered: boolean;
  status: PackStatus | null;
  /** Verified pack and core, both with confirmed licences, full coverage. */
  releaseReady: boolean;
  coverage: number;
  licenceStatus: 'unverified' | 'verified' | null;
  packVersion: string | null;
}

/** Every supported meaning language, in MEANING_LANGS order. */
export function listMeaningLanguages(): MeaningLangInfo[] {
  return MEANING_LANGS.map(lang => {
    const e = entries.get(lang);
    const offered = selectable(e);
    return {
      lang,
      offered,
      status: e?.pack.status ?? null,
      releaseReady: !!e && offered && isReleaseReady(e.pack, e.report, CORE.source.licenceStatus),
      coverage: e?.report.coverage ?? 0,
      licenceStatus: e?.pack.source.licenceStatus ?? null,
      packVersion: e?.pack.packVersion ?? null,
    };
  });
}

export const offeredMeaningLangs = (): MeaningLang[] =>
  listMeaningLanguages().filter(l => l.offered).map(l => l.lang);

/**
 * The Word[] a pack gives, in core order: the one mapping getVocabulary and the
 * content pipeline (scripts/lib/packPipeline.ts) share.  No validation here.
 */
export function wordsFromPack(pack: LanguagePack, core: CoreContent = CORE): Word[] {
  const byId = new Map(pack.translations.map(t => [t.senseId, t]));
  const words: Word[] = [];
  for (const s of core.senses) {
    const t = byId.get(s.senseId);
    if (!t) continue;
    words.push({
      id: s.id,
      word: s.lemma,
      translation: t.meaning,
      example: s.example,
      level: s.level,
      meaningLang: pack.lang,
      ...(t.exampleTranslation ? { exampleTr: t.exampleTranslation } : {}),
      ...(s.cefr ? { cefrLevel: s.cefr } : {}),
      ...(s.pos ? { partOfSpeech: s.pos } : {}),
      ...(s.topic ? { topic: s.topic } : {}),
    });
  }
  return words;
}

/**
 * The built-in vocabulary with meanings in `lang`, or null when that language
 * has no usable pack.  Senses the pack does not translate are left out (a
 * partial pack gives a smaller vocabulary, never English or Turkish fill-ins).
 * `exampleTr` holds the example translation in `lang` (legacy field name).
 */
export function getVocabulary(lang: MeaningLang): Word[] | null {
  const e = entries.get(lang);
  if (!selectable(e)) return null;
  const key = `${lang}@${e!.pack.packVersion}@${CORE.coreVersion}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const words = wordsFromPack(e!.pack);
  cache.set(key, words);
  return words;
}

/** The report of the pack in use for `lang`, if any (diagnostics, tests). */
export function packReport(lang: MeaningLang): PackReport | null {
  const report = entries.get(lang)?.report;
  return report ? JSON.parse(JSON.stringify(report)) as PackReport : null;
}
