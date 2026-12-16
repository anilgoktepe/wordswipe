// ─── Vocabulary for a meaning language (Phase 2) ─────────────────────────────
//
// Pure (no react-native imports): AppContext, hooks/useVocabulary and the
// test suites share it.  Every session pool — lessons, quizzes, Word Match,
// reviews — comes from here, so a session never mixes meaning languages:
//
//   built-in words  the registry's pack for that language (src/content)
//   custom words    only those whose meaning is in that language; untagged
//                   ones are Turkish, a damaged tag joins no session
//
// A language whose pack is not offered gives no words at all — not Turkish
// ones, and not its custom words either: a session pinned to it cannot run.

import type { Word } from '../data/vocabulary';
import { wordMeaningLang, type MeaningLang } from '../i18n/languages';
import { getVocabulary, isMeaningLangOffered } from '../content/registry';
import { getEffectiveVocab } from '../services/vocabularyService';

const NONE: Word[] = [];

/** The language a choice stands for now: itself if offered, else null (pick again). */
export function effectiveMeaningLang(lang: MeaningLang | null | undefined): MeaningLang | null {
  return lang && isMeaningLangOffered(lang) ? lang : null;
}

/** The built-in words with meanings in `lang`; none when it is not offered. */
export function vocabularyFor(lang: MeaningLang | null | undefined): Word[] {
  const l = effectiveMeaningLang(lang);
  return (l && getVocabulary(l)) || NONE;
}

/** The user's words whose meaning is in `lang` (untagged = Turkish; damaged = none). */
export function customWordsIn(customWords: Word[], lang: MeaningLang | null | undefined): Word[] {
  if (!lang) return NONE;
  return customWords.filter(w => wordMeaningLang(w) === lang);
}

/**
 * The pool sessions draw from: built-in and custom words of one offered
 * meaning language, a custom word replacing the built-in word it duplicates
 * (getEffectiveVocab).
 */
export function sessionPool(lang: MeaningLang | null | undefined, customWords: Word[]): Word[] {
  const l = effectiveMeaningLang(lang);
  if (!l) return NONE;
  return getEffectiveVocab(vocabularyFor(l), customWordsIn(customWords, l));
}

/**
 * The words of a paused lesson, in the lesson's own meaning language (not the
 * current setting), in lesson order.  None if that language is no longer
 * offered — the lesson is then discarded; progress stays (keyed by word id).
 */
export function activeLessonWords(
  lesson: { wordIds: number[]; meaningLang: MeaningLang } | null | undefined,
  customWords: Word[],
): Word[] {
  if (!lesson || lesson.wordIds.length === 0) return NONE;
  const byId = new Map(sessionPool(lesson.meaningLang, customWords).map(w => [w.id, w]));
  return lesson.wordIds.map(id => byId.get(id)).filter((w): w is Word => !!w);
}
