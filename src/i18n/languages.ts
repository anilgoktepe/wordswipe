// ─── Languages (Phase 2) ──────────────────────────────────────────────────────
//
// Pure (no react-native imports): the reducer, the migration and the test
// suites share it.  Three separate ideas, never mixed:
//
//   UI language       menus, buttons, alerts, accessibility text   → UiLang
//   meaning language  what an English word's meaning is shown in   → MeaningLang
//   target language   what is learned: always English (no type; there is one)
//
// Codes are BCP-47 tags exactly as written here ('pt-BR', never 'pt_BR').

/** UI languages with a complete string table (src/i18n/strings.ts). */
export const UI_LANGS = ['tr', 'en'] as const;
export type UiLang = typeof UI_LANGS[number];

/** The international fallback when the device language has no table. */
export const FALLBACK_UI_LANG: UiLang = 'en';

/**
 * Meaning languages the architecture supports.  Supporting a code is not the
 * same as offering it: a user can only pick one whose pack is selectable
 * (src/content/registry.ts).
 */
export const MEANING_LANGS = ['tr', 'es', 'pt-BR', 'fr', 'de'] as const;
export type MeaningLang = typeof MEANING_LANGS[number];

/** Every language by its own name (endonym).  No flags: a flag is a country. */
export const ENDONYMS: Record<UiLang | MeaningLang, string> = {
  tr: 'Türkçe',
  en: 'English',
  es: 'Español',
  'pt-BR': 'Português do Brasil',
  fr: 'Français',
  de: 'Deutsch',
};

/** Language names as read inside a UI language ("Almanca" in a Turkish UI). */
export const LANGUAGE_NAMES: Record<UiLang, Record<UiLang | MeaningLang, string>> = {
  tr: { tr: 'Türkçe', en: 'İngilizce', es: 'İspanyolca', 'pt-BR': 'Brezilya Portekizcesi', fr: 'Fransızca', de: 'Almanca' },
  en: { tr: 'Turkish', en: 'English', es: 'Spanish', 'pt-BR': 'Brazilian Portuguese', fr: 'French', de: 'German' },
};

/**
 * A language as a picker shows it: its own name, then its name in the UI
 * language when that differs — "Türkçe (Turkish)" in English, "Türkçe" in
 * Turkish.  Text, never a flag.
 */
export function langLabel(lang: UiLang | MeaningLang, ui: UiLang): string {
  const own = ENDONYMS[lang];
  const read = LANGUAGE_NAMES[ui][lang];
  return own === read ? own : `${own} (${read})`;
}

/** Short code shown on a quiz badge: 'TR', 'ES', 'PT', 'FR', 'DE', 'EN'. */
export function langBadge(lang: UiLang | MeaningLang): string {
  return lang.slice(0, 2).toUpperCase();
}

const canon = (tag: string) => tag.trim().replace(/_/g, '-').toLowerCase();

/**
 * The supported code a device tag stands for, or null.  Exact match first
 * ('pt-BR', 'pt_br'), then the base language ('de-AT' → 'de', 'es-419' →
 * 'es').  Portuguese of any region maps to 'pt-BR', the one Portuguese pack
 * we plan: closer for a reader in Portugal than an English fallback.
 */
export function matchLang<T extends string>(tag: unknown, supported: readonly T[]): T | null {
  if (typeof tag !== 'string' || !tag.trim()) return null;
  const want = canon(tag);
  const exact = supported.find(s => canon(s) === want);
  if (exact) return exact;
  const base = want.split('-')[0];
  return supported.find(s => canon(s).split('-')[0] === base) ?? null;
}

/**
 * The UI language for a device's preferred-language list: the first entry we
 * have a table for, in the user's own order (as iOS does), else English.
 * Pass the preference list (iOS AppleLanguages), not Intl: on iOS the app
 * locale is clamped to the bundle's only localization, so a Turkish phone
 * reports 'en-TR' there.
 */
export function uiLangFromDevice(tags: readonly unknown[] | undefined): UiLang {
  for (const tag of tags ?? []) {
    const hit = matchLang(tag, UI_LANGS);
    if (hit) return hit;
  }
  return FALLBACK_UI_LANG;
}

/** The first device language that is also an offered meaning language, or null. */
export function meaningLangFromDevice(
  tags: readonly unknown[] | undefined,
  offered: readonly MeaningLang[],
): MeaningLang | null {
  for (const tag of tags ?? []) {
    const hit = matchLang(tag, offered);
    if (hit) return hit;
  }
  return null;
}

/** A stored UI preference: a UiLang, or null for "follow the device".  Anything else → null. */
export function parseUiLangPref(v: unknown): UiLang | null {
  return typeof v === 'string' && (UI_LANGS as readonly string[]).includes(v) ? (v as UiLang) : null;
}

/** A stored meaning language, or null (unknown or damaged code). */
export function parseMeaningLang(v: unknown): MeaningLang | null {
  return typeof v === 'string' && (MEANING_LANGS as readonly string[]).includes(v) ? (v as MeaningLang) : null;
}

/**
 * The meaning language of a word.  Built-in words carry it from their pack;
 * custom words saved before Phase 2 have none and are Turkish (the only
 * meaning language there was).  A damaged code stays damaged (null): such a
 * word joins no session instead of being guessed into one.
 */
export function wordMeaningLang(w: { meaningLang?: string }): MeaningLang | null {
  return w.meaningLang === undefined ? 'tr' : parseMeaningLang(w.meaningLang);
}
