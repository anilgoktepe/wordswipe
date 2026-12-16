/**
 * What counts as a study day (WordSwipe Global Phase 1.1, decision 2026-12-16).
 * Pure — tests: scripts/srs-test.ts (SA cases).
 *
 * A finished quiz, a finished Word Match round, or a card session that is
 * more than a glance: the deck was finished, or at least MIN_ACTIVITY_CARDS
 * cards were met.  Each records the day through UPDATE_STREAK, which moves
 * the streak at most once per calendar day — the week strip on Home reads
 * the same streak, so it stays consistent.
 */

export const MIN_ACTIVITY_CARDS = 5;

export function cardSessionIsStudy(seen: number, deckSize: number): boolean {
  return seen >= 1 && seen >= Math.min(deckSize, MIN_ACTIVITY_CARDS);
}
