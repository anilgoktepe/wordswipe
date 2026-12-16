/**
 * curiosityNotification.ts
 *
 * Daily "do you know this word?" challenge notification.
 *
 * Responsibilities:
 *  - Pick the most useful word based on the user's state (unseen → difficult → review-due)
 *  - Build a randomised notification text for that word
 *
 * Since Sprint 8.5 the 09:00 challenge is no longer scheduled (one daily
 * reminder, utils/reminderPlan.ts); Settings' "Test Bildirimi" still uses
 * these two.  A challenge delivered before the update still opens its quiz
 * (AppNavigator tap handler).
 */

import { Word, getWordsByLevel } from '../data/vocabulary';
import { AppState } from '../context/AppContext';
import { t } from '../i18n/strings';

// ── Notification text templates ────────────────────────────────────────────────
// Each template is a function that receives the English word and returns
// title + body strings in the UI language at the moment it is built.
const TEMPLATES: Array<(word: string) => { title: string; body: string }> = [
  w => ({ title: t('curiosity.1.title'), body: t('curiosity.1.body', { word: w }) }),
  w => ({ title: t('curiosity.2.title'), body: t('curiosity.2.body', { word: w }) }),
  w => ({ title: t('curiosity.3.title'), body: t('curiosity.3.body', { word: w }) }),
  w => ({ title: t('curiosity.4.title'), body: t('curiosity.4.body', { word: w }) }),
  w => ({ title: t('curiosity.5.title'), body: t('curiosity.5.body', { word: w }) }),
];

// ── Word selection ─────────────────────────────────────────────────────────────
/**
 * Pick the most pedagogically useful word to challenge the user with.
 *
 * Priority (highest → lowest):
 *  1. Unseen words   — words the user has never encountered
 *  2. Difficult words due for review (isDifficult + nextReviewAt ≤ now)
 *  3. Any word whose SRS interval has expired (nextReviewAt ≤ now)
 *  4. Random word from the level pool (all reviews still in the future)
 */
export function pickChallengeWord(state: AppState): Word | null {
  if (!state.level) return null;

  const now        = Date.now();
  const wp         = state.wordProgress;
  const levelWords = getWordsByLevel(state.level);

  if (levelWords.length === 0) return null;

  // Priority 1 — never-seen words (not present in wordProgress at all)
  const unseen = levelWords.filter(w => !wp[w.id]);
  if (unseen.length > 0) {
    return unseen[Math.floor(Math.random() * unseen.length)];
  }

  // Priority 2 — difficult words whose review is overdue
  const difficultDue = levelWords.filter(
    w => wp[w.id]?.isDifficult && wp[w.id].nextReviewAt <= now,
  );
  if (difficultDue.length > 0) {
    return difficultDue[Math.floor(Math.random() * difficultDue.length)];
  }

  // Priority 3 — any word scheduled for review today
  const reviewDue = levelWords.filter(
    w => wp[w.id] && wp[w.id].nextReviewAt <= now,
  );
  if (reviewDue.length > 0) {
    return reviewDue[Math.floor(Math.random() * reviewDue.length)];
  }

  // Priority 4 — fallback: random word from the level (all SRS intervals in the future)
  return levelWords[Math.floor(Math.random() * levelWords.length)];
}

// ── Notification content ───────────────────────────────────────────────────────
export function buildChallengeContent(word: Word): { title: string; body: string } {
  const template = TEMPLATES[Math.floor(Math.random() * TEMPLATES.length)];
  return template(word.word);
}
