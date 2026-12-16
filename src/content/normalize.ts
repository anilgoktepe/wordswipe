// ─── Text normalisation for comparisons (Phase 2) ────────────────────────────
//
// Used only to decide whether two texts are the SAME meaning (quiz options,
// Word Match pairs, duplicate checks).  Never used to display text.
//
// Kept deliberately small — a wrong "same" merges two meanings, which is
// worse than a missed duplicate:
//   • Unicode NFC (é typed as e + ◌́ equals é)
//   • case, with Turkish I/İ mapped explicitly (Hermes has no reliable
//     locale-aware toLocaleLowerCase); German ẞ → ß via toLowerCase
//   • runs of whitespace → one space, trimmed
// NOT done, on purpose: stripping accents (es "año" ≠ "ano", pt "avó" ≠
// "avô"), ß → ss, œ → oe, or any stemming.

import type { MeaningLang } from '../i18n/languages';

const collapse = (s: string) => s.replace(/\s+/g, ' ').trim();

/** An English word or phrase, ready to compare. */
export function normalizeTerm(s: string): string {
  return collapse(s.normalize('NFC').toLowerCase());
}

/** A meaning in its own language, ready to compare. */
export function normalizeMeaning(s: string, lang: MeaningLang): string {
  let out = s.normalize('NFC');
  if (lang === 'tr') out = out.replace(/I/g, 'ı').replace(/İ/g, 'i');
  return collapse(out.toLowerCase());
}
