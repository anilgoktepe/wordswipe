// ─── Content model (Phase 2) ─────────────────────────────────────────────────
//
// One English core, one pack per meaning language.  See
// docs/language-architecture.md for the rules; the short version:
//   • A sense's id is the old Word.id and never changes, whatever language a
//     meaning is shown in.  Progress is keyed by it, never by meaning text.
//   • Engines (Flashcard, Quiz, Word Match) take plain Word objects built by
//     the registry; a new language is a new pack, not new screen code.
//   • A pack that fails validation is not used.  A language with no usable
//     pack is not offered, and its words are never replaced by another
//     language's meanings.

import type { CEFRLevel, PartOfSpeech, WordTopic } from '../data/vocabulary';
import type { MeaningLang } from '../i18n/languages';

/** Where content came from and whether its licence is confirmed. */
export interface ContentSource {
  /** e.g. "NGSL 1.2 (word selection)", "WordSwipe editors". */
  name: string;
  /** SPDX id or licence text; null = not documented (a release blocker). */
  licence: string | null;
  /** 'verified' only after the licence is read and its terms are met. */
  licenceStatus: 'unverified' | 'verified';
  attribution?: string;
}

/** One sense of an English word.  English only: no meaning text here. */
export interface LexemeSense {
  /** Stable: the Word.id every saved progress record uses. */
  id: number;
  /** Stable sense key, `s<id>`.  A second sense of the same word gets a new id. */
  senseId: string;
  lemma: string;
  pos?: PartOfSpeech;
  level: 'easy' | 'medium' | 'hard';
  cefr?: CEFRLevel;
  /** English example sentence. */
  example: string;
  topic?: WordTopic;
}

export interface CoreContent {
  /** Bumped whenever a sense is added, removed or its English text changes. */
  coreVersion: string;
  source: ContentSource;
  senses: readonly LexemeSense[];
}

/** One sense's meaning in one language. */
export interface SenseTranslation {
  senseId: string;
  meaning: string;
  /** Translation of the core's English example.  Absent → none is shown. */
  exampleTranslation?: string;
}

/**
 * fixture    tests and the QA lab only; never offered to a user
 * prototype  content shipped before licensing (the Turkish pack): offered so
 *            existing users keep working, never counted as release-ready
 * draft / reviewed   work in progress (Phase 3): not offered
 * verified   language-checked: offered; release-ready only with a verified licence
 */
export type PackStatus = 'fixture' | 'prototype' | 'draft' | 'reviewed' | 'verified';

export interface LanguagePack {
  /** Pack file format; only 1 exists. */
  format: 1;
  lang: MeaningLang;
  /** e.g. "tr-legacy.1", "es-2027.01.0". */
  packVersion: string;
  /** The CoreContent.coreVersion this pack was written against. */
  coreVersion: string;
  status: PackStatus;
  source: ContentSource;
  translations: readonly SenseTranslation[];
}
