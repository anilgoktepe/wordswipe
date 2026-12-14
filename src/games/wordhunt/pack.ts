// ─── Word Hunt content packs ─────────────────────────────────────────────────
//
// Built from the app's own vocabulary (no new dictionary): an English pack
// hunts the English word, a Turkish pack hunts the first Turkish sense of the
// same entry.  The other side is the meaning shown on tap.  The player's
// collection (Kelimelerim) is preferred at every level.  Pure, no React Native.

import type { Word } from '../../data/vocabulary';
import { GameLang, packWord } from './engine';

export interface HuntEntry {
  /** The word as it appears in the grid (upper case, game alphabet). */
  word: string;
  en: string;
  tr: string;
  example?: string;
  exampleTr?: string;
  vocabId: number;
  level: Word['level'];
  custom: boolean;
}

export interface HuntPack { pool: string[]; prefer: string[]; entries: Record<string, HuntEntry> }

/** Built-in tiers per game level: harder levels add harder words. */
const TIERS: Record<number, Word['level'][]> = {
  1: ['easy'],
  2: ['easy', 'medium'],
  3: ['easy', 'medium', 'hard'],
};

/** "kalem, kurşun kalem" → "kalem": the first of the alternates the data lists. */
export const firstSense = (s: string): string => s.split(/[,;/]/)[0].trim();

function entryOf(w: Word, lang: GameLang): HuntEntry | null {
  const en = firstSense(w.word), tr = firstSense(w.translation);
  const word = packWord(lang === 'en' ? en : tr, lang);
  if (!word) return null;
  return { word, en, tr, example: w.example || undefined, exampleTr: w.exampleTr, vocabId: w.id, level: w.level, custom: w.source === 'custom' };
}

export function buildPack(lang: GameLang, level: number, vocab: Word[], custom: Word[]): HuntPack {
  const entries: Record<string, HuntEntry> = {};
  const prefer: string[] = [];
  for (const w of custom) {
    const e = entryOf({ ...w, source: 'custom' }, lang);
    if (e && !entries[e.word]) { entries[e.word] = e; prefer.push(e.word); }
  }
  const tiers = TIERS[level] ?? TIERS[1];
  const pool: string[] = [];
  for (const w of vocab) {
    if (!tiers.includes(w.level)) continue;
    const e = entryOf(w, lang);
    if (!e || entries[e.word]) continue;
    entries[e.word] = e;
    pool.push(e.word);
  }
  return { pool, prefer, entries };
}

/** Same key Add Word uses for its duplicate check (trim + lower case of the English word). */
export function inCollection(en: string, custom: Word[]): boolean {
  const key = en.toLowerCase().trim();
  return custom.some(w => w.word.toLowerCase().trim() === key);
}

/**
 * What "Add to my words" may do for an entry.  A built-in word that already
 * has a progress record (seeded by a lesson, met, learned or difficult) is
 * never copied into the collection: getEffectiveVocab would then hide the
 * built-in entry and, with it, that progress.
 */
export function collectionStatus(
  e: HuntEntry, custom: Word[], progress: Record<number, unknown>,
): 'mine' | 'studying' | 'add' {
  if (e.custom || inCollection(e.en, custom)) return 'mine';
  if (progress[e.vocabId] !== undefined) return 'studying';
  return 'add';
}
