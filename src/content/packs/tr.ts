// ─── Turkish pack (Phase 2) ──────────────────────────────────────────────────
//
// The meanings and example translations every user has studied with so far,
// read from src/data/vocabulary.ts (translation, exampleTr) — not a copy.
// Status 'prototype': offered so existing users keep working, but its source
// and licence are not documented (docs/content-inventory.md), so it is never
// release-ready.  Do not mark it verified without that evidence.

import { vocabulary } from '../../data/vocabulary';
import { CORE, senseIdFor } from '../core';
import type { LanguagePack } from '../types';

export const TR_PACK: LanguagePack = {
  format: 1,
  lang: 'tr',
  packVersion: 'tr-legacy.1',
  coreVersion: CORE.coreVersion,
  status: 'prototype',
  source: {
    name: 'Turkish meanings and example translations: origin not documented',
    licence: null,
    licenceStatus: 'unverified',
  },
  translations: vocabulary.map(w => ({
    senseId: senseIdFor(w.id),
    meaning: w.translation,
    ...(w.exampleTr ? { exampleTranslation: w.exampleTr } : {}),
  })),
};
