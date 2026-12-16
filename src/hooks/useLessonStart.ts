/**
 * Starting a flashcard lesson (WordSwipe Global, Phase 1) — one path for the
 * Home "Kartlar" card and the "new cards" button at the end of a deck.
 *
 * There is no daily lesson limit any more (decision 2026-12-15): every user
 * can start as many lessons as they like.  A free lesson still holds
 * FREE_SESSION_CAP words (a short session, not a quota).  A paused lesson
 * resumes where it stopped instead of starting a new one.
 */

import { useApp } from '../context/AppContext';
import { newLessonId } from '../utils/activeLesson';
import { FREE_SESSION_CAP } from '../utils/monetization';

export type LessonStart = 'resumed' | 'started' | 'empty';

export function useLessonStart() {
  const { state, dispatch, getDailyWords, getActiveLessonWords } = useApp();

  /** Puts a paused lesson back on the session; false when there is none to resume. */
  const resume = (navigate: (route: 'Flashcard' | 'Quiz', params?: object) => void): boolean => {
    const lesson = state.activeLesson;
    if (!lesson) return false;
    const words = getActiveLessonWords();
    if (words.length === 0) {
      // Every word of it is gone (deleted custom words): nothing to resume.
      dispatch({ type: 'DISCARD_LESSON', id: lesson.id });
      return false;
    }
    dispatch({ type: 'SET_SESSION_WORDS', words });
    if (lesson.quiz) navigate('Quiz', { source: 'lesson', kind: lesson.kind });
    else navigate('Flashcard');
    return true;
  };

  /** Words of the next new lesson (no lesson is started). */
  const nextWords = () => {
    const words = getDailyWords();
    return state.isPremium ? words : words.slice(0, FREE_SESSION_CAP);
  };

  /**
   * Starts a new lesson and opens the cards.  Pass `afterFinish` when the
   * caller has just finished the active lesson in the same tap: the state in
   * this render still shows it, and it must not be resumed.
   */
  const start = (
    navigate: (route: 'Flashcard' | 'Quiz', params?: object) => void,
    opts: { afterFinish?: boolean } = {},
  ): LessonStart => {
    if (!opts.afterFinish && resume(navigate)) return 'resumed';
    const words = nextWords();
    if (words.length === 0) return 'empty';
    dispatch({ type: 'START_LESSON', id: newLessonId(), kind: state.isPremium ? 'premium' : 'free-base', words });
    navigate('Flashcard');
    return 'started';
  };

  return { start, resume, nextWords };
}
