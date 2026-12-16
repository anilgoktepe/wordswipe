/**
 * The vocabulary of the current meaning language (Phase 2) — the one hook
 * active screens read words through.  `meaningLang` is null when the saved
 * choice is missing or its pack is no longer offered; then every list is
 * empty and the meaning-language gate (AppNavigator) asks the user to pick.
 */

import { useMemo } from 'react';
import { useApp } from '../context/AppContext';
import { effectiveMeaningLang, sessionPool, vocabularyFor } from '../utils/meaningVocab';

export function useVocabulary() {
  const { state } = useApp();
  const meaningLang = effectiveMeaningLang(state.meaningLang);
  const vocabulary = vocabularyFor(meaningLang);
  const pool = useMemo(() => sessionPool(meaningLang, state.customWords), [meaningLang, vocabulary, state.customWords]);
  return { meaningLang, vocabulary, pool };
}
