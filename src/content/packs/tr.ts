// ─── Turkish pack (Phase 2) ──────────────────────────────────────────────────
//
// The meanings and example translations every user has studied with so far,
// read from src/data/vocabulary.ts (translation, exampleTr) — not a copy.
// Status 'prototype': offered so existing users keep working, but its licence
// is unverified and TR_MEANINGS_LEGACY meanings have no documented origin
// (content/packs/tr/meta.json), so it is never release-ready.  Do not mark it
// verified without that evidence.

import { vocabulary } from '../../data/vocabulary';
import { CORE, senseIdFor } from '../core';
import { TR_MEANINGS_BLIND_MATCHED, TR_MEANINGS_CLAUDE, TR_MEANINGS_CLAUDE_3B1, TR_MEANINGS_LEGACY, TR_MEANINGS_REVIEW_3B2 } from '../coreMeta.generated';
import type { LanguagePack } from '../types';

export const TR_PACK: LanguagePack = {
  format: 1,
  lang: 'tr',
  packVersion: 'tr-legacy.4',
  coreVersion: CORE.coreVersion,
  status: 'prototype',
  source: {
    name: `Turkish meanings and example translations: Claude via Claude Code. Meanings: ${TR_MEANINGS_CLAUDE} by Claude Sonnet 4.6 (2026-04..05), ${TR_MEANINGS_CLAUDE_3B1} corrected by Claude Opus 5.5 (2026-12), ${TR_MEANINGS_REVIEW_3B2} decided by Claude Opus 5.5 from product-owner suggestions (2026-12), ${TR_MEANINGS_BLIND_MATCHED} from the March 2026 set whose origin is not proven but which an independent blind AI derivation reproduced, ${TR_MEANINGS_LEGACY} of undocumented origin from the March 2026 set. Example translations: Claude Sonnet 4.6, with 2026-12 revisions by Claude Opus 5.5. AI-reviewed only, not human-reviewed`,
    licence: null,
    licenceStatus: 'unverified',
  },
  translations: vocabulary.map(w => ({
    senseId: senseIdFor(w.id),
    meaning: w.translation,
    ...(w.exampleTr ? { exampleTranslation: w.exampleTr } : {}),
  })),
};
