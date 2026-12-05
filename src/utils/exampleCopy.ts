/**
 * A11 (Sprint 8.5) — is a Sentence Builder sentence a copy of an example?
 *
 * Pure (no react-native imports): the Sentence Builder screen and the backend
 * share it.  A copy is EXACT after normalisation — case, spacing,
 * punctuation and apostrophe style are ignored, nothing else.  No fuzzy match
 * and no "looks AI-written" guess: a learner's own simple sentence is never
 * called a copy.  Only the sentences the app itself showed count as
 * references: the word's example and, in the Sentence Builder, the
 * alternatives and examples shown on the same card (cardCopyReferences).
 *
 * A copy earns no XP, no use evidence and no paid evaluation.
 */

const APOSTROPHES = /['‘’ʼ`´]/g;

/** Lower case, apostrophes removed, every other non-letter/digit run → one space. */
export function normalizeForCopy(text: string): string {
  return text
    .normalize('NFKC')
    .toLowerCase()
    .replace(APOSTROPHES, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

/** true only when `sentence` equals one of `references` after normalizeForCopy. */
export function isExampleCopy(sentence: string, references: ReadonlyArray<string | null | undefined>): boolean {
  const s = normalizeForCopy(sentence);
  if (!s) return false;
  return references.some(r => typeof r === 'string' && normalizeForCopy(r) === s);
}

/** What one Sentence Builder card showed (utils/correctionDisplay). */
export interface ShownOnCard {
  localCorrected: string | null;
  panelCorrected: string | null;
  alternative:    string | null;
  examples:       readonly string[];
}

/**
 * The texts of one card kept as copy references for later submissions on it:
 * the alternative phrasing and the examples — sentences the learner did not
 * write.  Corrections are not references: a shown correction is the
 * learner's OWN sentence, minimally edited (assessCorrection), so typing it
 * is fixing that sentence, which the result card invites ("düzeltirsen +5
 * puan daha", "yapısal hata düzeltilmeli").  A text equal to the learner's
 * own sentence once normalised is not a reference either.
 */
export function cardCopyReferences(shown: ShownOnCard, ownSentence: string): string[] {
  const own = normalizeForCopy(ownSentence);
  return [shown.alternative, ...shown.examples]
    .filter((t): t is string => !!t && normalizeForCopy(t) !== own);
}
