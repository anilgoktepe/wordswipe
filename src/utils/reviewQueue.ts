// ─── Lesson and review selection ──────────────────────────────────────────────
//
// Pure: which words a session uses.  AppContext (new lesson words, difficult
// words) and HomeScreen (review queue) call these; scripts/srs-test.ts tests
// them directly.  Capping a queue never changes progress: words left out stay
// due and come back in the next session.

import type { Word } from '../data/vocabulary';
import { isDue, isNewWord, overdueRatio, masteryOf, MS_PER_DAY, type Mastery, type WordProgress } from './srs';
import { isMet } from './progressStats';

type Progress = Record<number, WordProgress>;

/** First occurrence of each id wins (custom words already shadow built-ins). */
function uniqueById(words: Word[]): Word[] {
  const seen = new Set<number>();
  return words.filter(w => (seen.has(w.id) ? false : (seen.add(w.id), true)));
}

/**
 * New-words-only lesson pool: words at the level the user has never answered,
 * excluding the previous lesson (an abandoned lesson leaves its words seeded
 * but unanswered — they should not be the very next lesson again).
 * Hard level: C1 before C2, id order within each tier.
 * Words already shown as cards (cardsSeenWordIds, oldest first) go after the
 * unseen ones, oldest first — cards are not progress, but a card-only learner
 * must still get new decks (WordSwipe Global, 2026-12-15).
 */
export function selectNewLessonWords(
  vocab: Word[],
  opts: { level: Word['level'] | null; wordProgress: Progress; lastLessonWordIds: number[]; lessonSize: number; cardsSeenWordIds?: number[] },
): Word[] {
  if (!opts.level) return [];
  const lastLesson = new Set(opts.lastLessonWordIds);
  const newWords = uniqueById(vocab).filter(w =>
    w.level === opts.level &&
    isNewWord(opts.wordProgress[w.id]) &&
    !lastLesson.has(w.id),
  );
  if (opts.level === 'hard') {
    newWords.sort((a, b) => {
      const aIsC2 = a.cefrLevel === 'C2' ? 1 : 0;
      const bIsC2 = b.cefrLevel === 'C2' ? 1 : 0;
      if (aIsC2 !== bIsC2) return aIsC2 - bIsC2;
      return a.id - b.id;
    });
  }
  const seenAt = new Map((opts.cardsSeenWordIds ?? []).map((id, i) => [id, i] as const));
  const unseen = newWords.filter(w => !seenAt.has(w.id));
  const seen = newWords.filter(w => seenAt.has(w.id)).sort((a, b) => seenAt.get(a.id)! - seenAt.get(b.id)!);
  return [...unseen, ...seen].slice(0, opts.lessonSize);
}

/** Zorlandıklarım: difficult words, due ones first (most overdue first). */
export function selectDifficultWords(vocab: Word[], wp: Progress, now: number): Word[] {
  const words = uniqueById(vocab).filter(w => wp[w.id]?.isDifficult === true);
  const due = words.filter(w => isDue(wp[w.id], now))
    .sort((a, b) => overdueRatio(wp[b.id], now) - overdueRatio(wp[a.id], now));
  const later = words.filter(w => !isDue(wp[w.id], now));
  return [...due, ...later];
}

/** At most this share of a capped due session may be difficult words. */
export const MAX_DIFFICULT_SHARE = 0.6;

export interface ReviewQueue {
  words: Word[];
  /** 'due' = scheduled reviews; 'practice' = nothing due, optional extra
   *  practice (a success does not move the schedule; a wrong answer still
   *  does — it is evidence of forgetting); 'none' = nothing to review. */
  mode: 'due' | 'practice' | 'none';
  /** All due words, before the session cap. */
  dueCount: number;
  /** Due words at least a day late. */
  overdueCount: number;
  /** Words answered at least once — everything Tekrar Et can ever offer. */
  poolSize: number;
}

/**
 * Tekrar Et.  Due words first, most at risk (overdue relative to their
 * interval) first; difficult words capped at MAX_DIFFICULT_SHARE of a capped
 * session and never placed back to back when another word can go between.
 * Nothing due → extra practice with the words closest to due, skipping the
 * last review session.
 */
export function buildReviewQueue(
  vocab: Word[],
  wp: Progress,
  opts: { now: number; cap: number; lastReviewWordIds?: number[] },
): ReviewQueue {
  const { now } = opts;
  const cap = Math.max(0, Math.floor(opts.cap));
  const graded = uniqueById(vocab).filter(w => !isNewWord(wp[w.id]));
  const due = graded.filter(w => isDue(wp[w.id], now));
  const overdueCount = due.filter(w => now - wp[w.id].nextReviewAt >= MS_PER_DAY).length;

  if (due.length > 0) {
    const ranked = [...due].sort((a, b) => {
      const pa = wp[a.id], pb = wp[b.id];
      const r = overdueRatio(pb, now) - overdueRatio(pa, now);
      if (r !== 0) return r;
      if (pa.isDifficult !== pb.isDifficult) return pa.isDifficult ? -1 : 1;
      if (pa.nextReviewAt !== pb.nextReviewAt) return pa.nextReviewAt - pb.nextReviewAt;
      return a.id - b.id;
    });

    // Fill the session: difficult words up to their share, then the rest by
    // urgency; top up with whatever remains if one kind runs out.
    const difficultCap = Math.ceil(cap * MAX_DIFFICULT_SHARE);
    const picked: Word[] = [];
    let difficultTaken = 0;
    for (const w of ranked) {
      if (picked.length >= cap) break;
      if (wp[w.id].isDifficult) {
        if (difficultTaken >= difficultCap) continue;
        difficultTaken++;
      }
      picked.push(w);
    }
    for (const w of ranked) {
      if (picked.length >= cap) break;
      if (!picked.includes(w)) picked.push(w);
    }

    // Keep urgency order but avoid two difficult words in a row.
    const order = new Map(ranked.map((w, i) => [w.id, i]));
    const hard = picked.filter(w => wp[w.id].isDifficult).sort((a, b) => order.get(a.id)! - order.get(b.id)!);
    const easy = picked.filter(w => !wp[w.id].isDifficult).sort((a, b) => order.get(a.id)! - order.get(b.id)!);
    const words: Word[] = [];
    let lastHard = false;
    while (hard.length || easy.length) {
      const takeEasy = easy.length > 0 && (lastHard || hard.length === 0 ||
        order.get(easy[0].id)! < order.get(hard[0].id)!);
      const w = takeEasy ? easy.shift()! : hard.shift()!;
      lastHard = !takeEasy;
      words.push(w);
    }
    return { words, mode: 'due', dueCount: due.length, overdueCount, poolSize: graded.length };
  }

  const last = new Set(opts.lastReviewWordIds ?? []);
  const practice = graded
    .filter(w => !last.has(w.id))
    .sort((a, b) => wp[a.id].nextReviewAt - wp[b.id].nextReviewAt || a.id - b.id)
    .slice(0, cap);
  return {
    words: practice,
    mode: practice.length > 0 ? 'practice' : 'none',
    dueCount: 0,
    overdueCount: 0,
    poolSize: graded.length,
  };
}

/**
 * Tekrar Et card subtitle — the review line of the daily plan.  Due reviews
 * are named as due, and a capped session still shows the full due count, so
 * nothing due is hidden; with nothing due the card is plainly extra practice.
 */
export function reviewSubtitle(q: ReviewQueue): string {
  if (q.mode === 'due') {
    return q.dueCount > q.words.length
      ? `${q.dueCount} kelimenin tekrar zamanı geldi (bu oturumda ${q.words.length})`
      : `${q.dueCount} kelimenin tekrar zamanı geldi`;
  }
  if (q.mode === 'practice') return 'Tekrar zamanı gelen yok · ekstra pratik';
  return q.poolSize > 0 ? 'Bu kelimeleri az önce tekrar ettin' : 'Önce birkaç kelime öğren';
}

/**
 * The word library's stage view: every word the learner has met (graded in a
 * quiz at least once — progressStats isMet), grouped by masteryOf.  Words only
 * seeded by a lesson, or never shown, are left out.
 * Derived on every call, so a word past its review shows its current stage.
 */
export function groupByStage(words: Word[], wp: Progress, now: number): Record<Mastery, Word[]> {
  const groups: Record<Mastery, Word[]> = { new: [], learning: [], reviewing: [], difficult: [], mastered: [] };
  for (const w of uniqueById(words)) {
    const p = wp[w.id];
    if (p && isMet(p)) groups[masteryOf(p, now)].push(w);
  }
  return groups;
}
