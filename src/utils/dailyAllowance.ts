// ─── Free daily allowance and Home's next step (Sprint A, C1–C3) ─────────────
//
// Pure (no react-native imports): HomeScreen, StatsScreen and
// scripts/srs-test.ts share it.  Inputs use AppState's own field names, so a
// screen passes its state as is.
//
//   - A free user gets FREE_DAILY_LESSONS new-word lessons a day
//     (FREE_SESSION_CAP words each), shared by every level.  A lesson uses its
//     right when it starts (START_LESSON), so a paused lesson still holds it.
//   - The rewarded +5 is offered only after both free lessons are used, and
//     never during the first full session.
//   - The daily goal counts finished lessons, not first-attempt-correct words:
//     a lesson with a mistake still completes it.
//   - Home's main button is always a learning action; Premium is a separate,
//     quiet link and is not shown during the first session.

export const FREE_DAILY_LESSONS = 2;

export interface AllowanceState {
  isPremium: boolean;
  dailyFreeLessonsStarted: number;
  dailyLessonBonusClaimed: boolean;
  dailyBonusSessionStarted: boolean;
}

/** The +5 was claimed today and its lesson has not started yet. */
export function bonusWordsActive(s: AllowanceState): boolean {
  return !s.isPremium && s.dailyLessonBonusClaimed && !s.dailyBonusSessionStarted;
}

/** No new lesson can start today (free lessons and any claimed bonus lesson used). */
export function lessonLocked(s: AllowanceState): boolean {
  return !s.isPremium && s.dailyFreeLessonsStarted >= FREE_DAILY_LESSONS && !bonusWordsActive(s);
}

/**
 * Today's free lessons are finished, not just started: lessonLocked counts
 * starts, so a paused last lesson locks the gate before it is done, and a
 * discarded lesson uses its right without finishing.  Home says "Bugünkü
 * derslerin tamam" only on this.
 */
export function freeLessonsDone(s: AllowanceState & { activeLesson: unknown; dailyLessonsCompleted: number }): boolean {
  return lessonLocked(s) && !s.activeLesson && s.dailyLessonsCompleted >= FREE_DAILY_LESSONS;
}

export function canOfferLessonBonus(s: AllowanceState & { firstSessionComplete: boolean }): boolean {
  return !s.isPremium
    && s.firstSessionComplete
    && !s.dailyLessonBonusClaimed
    && s.dailyFreeLessonsStarted >= FREE_DAILY_LESSONS;
}

/** Premium links, rows and paywall modals: not for Premium, not during the first session. */
export function premiumPromptsAllowed(s: { isPremium: boolean; firstSessionComplete: boolean }): boolean {
  return !s.isPremium && s.firstSessionComplete;
}

/** Home's quiet Premium row: only after today's free goal is really finished. */
export function homePremiumRow(s: AllowanceState & {
  activeLesson: unknown; dailyLessonsCompleted: number; firstSessionComplete: boolean;
}): boolean {
  return freeLessonsDone(s) && premiumPromptsAllowed(s);
}

export interface DailyGoal { done: number; target: number; complete: boolean }

export function dailyGoal(s: { isPremium: boolean; dailyLessonsCompleted: number }): DailyGoal {
  const target = s.isPremium ? 1 : FREE_DAILY_LESSONS;
  const done = Math.min(s.dailyLessonsCompleted, target);
  return { done, target, complete: done >= target };
}

export type HomePrimary = 'resume' | 'review' | 'lesson' | 'practice' | 'difficult' | 'sentence' | 'none';

export function homePrimary(s: {
  hasActiveLesson: boolean;
  reviewMode: 'due' | 'practice' | 'none';
  canStartLesson: boolean;
  difficultCount: number;
  learnedCount: number;
}): HomePrimary {
  if (s.hasActiveLesson) return 'resume';
  if (s.reviewMode === 'due') return 'review';
  if (s.canStartLesson) return 'lesson';
  if (s.reviewMode === 'practice') return 'practice';
  if (s.difficultCount > 0) return 'difficult';
  if (s.learnedCount > 0) return 'sentence';
  return 'none';
}
