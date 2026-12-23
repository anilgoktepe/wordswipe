// ─── English core (Phase 2) ──────────────────────────────────────────────────
//
// The core is a view over src/data/vocabulary.ts — the one generated copy of
// the content (content/core/ + content/packs/tr/ → npm run vocab:generate).  It reads
// only the English fields; the Turkish fields of that file are the Turkish
// pack (packs/tr.ts).  Nothing is copied, so the two cannot drift apart.
// Phase 3 may move the Turkish columns into their own generated pack file;
// the core's shape and ids stay as they are.

import { vocabulary } from '../data/vocabulary';
import {
  CORE_EDITORIAL_LEMMAS, CORE_EXAMPLES_CLAUDE_DOCUMENTED, CORE_EXAMPLES_UNKNOWN, CORE_NGSL_LEMMAS, CORE_VERSION,
} from './coreMeta.generated';
import type { CoreContent, LexemeSense } from './types';

export const senseIdFor = (id: number) => `s${id}`;

const senses: LexemeSense[] = vocabulary.map(w => ({
  id: w.id,
  senseId: senseIdFor(w.id),
  lemma: w.word,
  level: w.level,
  example: w.example,
  ...(w.partOfSpeech ? { pos: w.partOfSpeech } : {}),
  ...(w.cefrLevel ? { cefr: w.cefrLevel } : {}),
  ...(w.topic ? { topic: w.topic } : {}),
}));

export const CORE: CoreContent = {
  coreVersion: CORE_VERSION,
  source: {
    name: `Word selection: NGSL 1.2 for ${CORE_NGSL_LEMMAS} lemmas, editorial for ${CORE_EDITORIAL_LEMMAS}; English examples: Claude Sonnet 4.6 via Claude Code, with 2026-12 revisions by Claude Opus 5.5, for ${CORE_EXAMPLES_CLAUDE_DOCUMENTED} rows, ${CORE_EXAMPLES_UNKNOWN} of undocumented origin`,
    licence: null,
    licenceStatus: 'unverified',
  },
  senses,
};
