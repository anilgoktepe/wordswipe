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
import { TR_MEANINGS_CLAUDE, TR_MEANINGS_LEGACY } from '../coreMeta.generated';
import type { LanguagePack } from '../types';

export const TR_PACK: LanguagePack = {
  format: 1,
  lang: 'tr',
  packVersion: 'tr-legacy.1',
  coreVersion: CORE.coreVersion,
  status: 'prototype',
  source: {
    name: `Turkish meanings and example translations: Claude Sonnet 4.6 via Claude Code (${TR_MEANINGS_CLAUDE} meanings, all example translations); ${TR_MEANINGS_LEGACY} meanings of undocumented origin from the March 2026 set`,
    licence: null,
    licenceStatus: 'unverified',
  },
  translations: vocabulary.map(w => ({
    senseId: senseIdFor(w.id),
    meaning: w.translation,
    ...(w.exampleTr ? { exampleTranslation: w.exampleTr } : {}),
  })),
};
