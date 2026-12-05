/**
 * A11 (Sprint 8.5) — is a Sentence Builder sentence a copy of an example?
 *
 * Pure (no react-native imports): the Sentence Builder screen and the backend
 * share it.  A copy is EXACT after normalisation — case, spacing,
 * punctuation and apostrophe style are ignored, nothing else.  No fuzzy match
 * and no "looks AI-written" guess: a learner's own simple sentence is never
 * called a copy.  Only the sentences the app itself showed count as
 * references: the word's example and, in the Sentence Builder, the
 * corrections, alternatives and examples shown on the same card.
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
