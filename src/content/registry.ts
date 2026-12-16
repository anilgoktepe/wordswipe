// ─── Language pack registry (Phase 2) ────────────────────────────────────────
//
// Pure (no react-native imports).  The one place that turns the English core
// plus a meaning-language pack into the Word[] the screens and engines use.
//
//   validatePack     schema, version and content checks; never throws
//   registerPack     adds a pack only if it validates (tests and the QA lab
//                    add fixtures; app code never registers anything)
//   getVocabulary    Word[] for a language, or null when it has no usable
//                    pack — never another language's words instead
//   listMeaningLanguages   every supported code with its offer/release state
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
// Control characters (incl. NUL, newlines, DEL) and the bidi overrides that
// can disguise text.  A meaning is one line of visible text.
const BAD_CHARS = /[\u0000-\u001F\u007F‪-‮⁦-⁩]/;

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
  if (typeof p.packVersion !== 'string' || !p.packVersion.trim() || p.packVersion.length > 40) err('bad packVersion');
  if (p.coreVersion !== core.coreVersion) {
    err(`incompatible: pack written for core ${JSON.stringify(p.coreVersion)}, app has ${core.coreVersion}`);
  }
  if (!STATUSES.includes(p.status as PackStatus)) err(`unknown status ${JSON.stringify(p.status)}`);
  const src = p.source as Record<string, unknown> | undefined;
  if (!src || typeof src !== 'object'
    || typeof src.name !== 'string' || !src.name.trim()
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

interface Entry { pack: LanguagePack; report: PackReport; allowFixture: boolean }

const entries = new Map<MeaningLang, Entry>();
const cache = new Map<string, Word[]>();

function install(pack: LanguagePack, report: PackReport, allowFixture: boolean) {
  entries.set(pack.lang, { pack, report, allowFixture });
  for (const key of [...cache.keys()]) if (key.startsWith(`${pack.lang}@`)) cache.delete(key);
}

/** Back to the built-in packs only.  Tests and the QA lab use this. */
export function resetRegistry(): void {
  entries.clear();
  cache.clear();
  const report = validatePack(TR_PACK);
  if (report.ok) install(TR_PACK, report, false);
}
resetRegistry();

/**
 * Adds or replaces a language's pack — only if it validates.  A fixture is
 * refused unless `allowFixture` (tests, the QA lab).  On refusal the current
 * pack for that language stays.
 */
export function registerPack(raw: unknown, opts: { allowFixture?: boolean } = {}): PackReport {
  const report = validatePack(raw);
  const pack = raw as LanguagePack;
  if (report.ok && pack.status === 'fixture' && !opts.allowFixture) {
    report.ok = false;
    report.errors.push('fixture packs are for tests and the QA lab only');
  }
  if (report.ok) install(pack, report, !!opts.allowFixture);
  return report;
}

function selectable(e: Entry | undefined): boolean {
  if (!e || !e.report.ok || e.report.translated === 0) return false;
  const s = e.pack.status;
  return s === 'prototype' || s === 'verified' || (s === 'fixture' && e.allowFixture);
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
      releaseReady: !!e && offered && e.pack.status === 'verified'
        && e.pack.source.licenceStatus === 'verified'
        && CORE.source.licenceStatus === 'verified'
        && e.report.coverage === 1,
      coverage: e?.report.coverage ?? 0,
      packVersion: e?.pack.packVersion ?? null,
    };
  });
}

export const offeredMeaningLangs = (): MeaningLang[] =>
  listMeaningLanguages().filter(l => l.offered).map(l => l.lang);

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
  const byId = new Map(e!.pack.translations.map(t => [t.senseId, t]));
  const words: Word[] = [];
  for (const s of CORE.senses) {
    const t = byId.get(s.senseId);
    if (!t) continue;
    words.push({
      id: s.id,
      word: s.lemma,
      translation: t.meaning,
      example: s.example,
      level: s.level,
      meaningLang: lang,
      ...(t.exampleTranslation ? { exampleTr: t.exampleTranslation } : {}),
      ...(s.cefr ? { cefrLevel: s.cefr } : {}),
      ...(s.pos ? { partOfSpeech: s.pos } : {}),
      ...(s.topic ? { topic: s.topic } : {}),
    });
  }
  cache.set(key, words);
  return words;
}

/** The report of the pack in use for `lang`, if any (diagnostics, tests). */
export function packReport(lang: MeaningLang): PackReport | null {
  return entries.get(lang)?.report ?? null;
}
