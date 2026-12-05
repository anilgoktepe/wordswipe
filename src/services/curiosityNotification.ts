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

// ── Notification text templates ────────────────────────────────────────────────
// Each template is a function that receives the English word and returns
// title + body strings (all in Turkish, the app's UI language).
const TEMPLATES: Array<(word: string) => { title: string; body: string }> = [
  w => ({
    title: '🤔 Bu kelimeyi biliyor musun?',
    body: `"${w}" ne anlama geliyor? Test etmek için dokun!`,
  }),
  w => ({
    title: '📚 Günün Kelimesi',
    body: `"${w}" kelimesinin Türkçe karşılığını biliyor musun?`,
  }),
  w => ({
    title: '🧠 Hızlı Kelime Testi',
    body: `"${w}" — anlamını tahmin edebilir misin?`,
  }),
  w => ({
    title: '✨ Bugünün Meydan Okuması',
    body: `"${w}" kelimesini cümlede kullanabilir misin?`,
  }),
  w => ({
    title: '🎯 Hızlı Soru',
    body: `"${w}" Türkçede ne demek? Hemen öğren!`,
  }),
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
