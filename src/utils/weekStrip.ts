// ─── WeekStrip v1: the last seven days on Home (UI/UX 2.0 Faz 4) ────────────
//
// Pure (no react-native imports): HomeScreen draws it, scripts/srs-test.ts
// tests it.  No new state: it reads the streak (AppState.streak, already
// lapsed to 0 by LOAD_STATE / CHECK_NEW_DAY) and lastStudyDate.  A study day
// is a day a quiz, a card session or a Word Match round finished
// (UPDATE_STREAK, utils/studyActivity.ts), the same definition as the streak.
//
// What is known for sure is the run lastStudyDate − (streak − 1) … lastStudyDate.
// Every other day is "unknown", never "missed": a backup restore can move
// lastStudyDate back, so a gap is no proof.  Real per-day history is the
// studyDays field of Faz 5.

import { dayString } from './srs';
import { t } from '../i18n/strings';

/** The strip's VoiceOver label; read at render, so it follows the UI language. */
export const weekStripLabel = (): string => t('home.week');

export type WeekDayState = 'done' | 'today' | 'unknown';

export interface WeekDay {
  /** dayString of the day; stable list key. */
  key: string;
  label: string;
  /** done: studied for sure · today: today, not studied yet · unknown: no record. */
  state: WeekDayState;
  isToday: boolean;
}

export interface WeekStripModel {
  /** Oldest first, today last. */
  days: WeekDay[];
  /** The VoiceOver sentence, in the UI language (read after weekStripLabel()). */
  accessibilityValue: string;
}

export function weekStripModel({ now, streak, lastStudyDate }: { now: number; streak: number; lastStudyDate: unknown }): WeekStripModel {
  // Where the last study day sits: 0 = today, -k = k days ago.  One day
  // ahead counts as today, the same tolerance the reducer's day rules use.
  let lastOffset: number | null = null;
  if (typeof lastStudyDate === 'string') {
    if (lastStudyDate === dayString(now, 1)) lastOffset = 0;
    else for (let k = 0; k <= 6; k++) if (lastStudyDate === dayString(now, -k)) { lastOffset = -k; break; }
  }
  // The last study day itself is known even when the streak lapsed to 0.
  const run = Number.isFinite(streak) && streak >= 1 ? Math.floor(streak) : 1;

  const days: WeekDay[] = [];
  for (let k = 6; k >= 0; k--) {
    const offset = -k;
    const date = new Date(now);
    date.setHours(12, 0, 0, 0);
    date.setDate(date.getDate() + offset);
    const done = lastOffset !== null && offset <= lastOffset && offset > lastOffset - run;
    days.push({
      key: dayString(now, offset),
      // Sunday-first, as Date.getDay() counts.
      label: t(`weekStrip.day.${date.getDay()}` as 'weekStrip.day.0'),
      state: done ? 'done' : offset === 0 ? 'today' : 'unknown',
      isToday: offset === 0,
    });
  }

  const known = days.filter(d => d.state === 'done').length;
  const todaySentence = t(days[6].state === 'done' ? 'weekStrip.todayDone' : 'weekStrip.todayNot');
  const accessibilityValue = known === 7
    ? t('weekStrip.all')
    : known === 0
      ? t('weekStrip.none', { today: todaySentence })
      : t('weekStrip.some', { n: known, today: todaySentence });
  return { days, accessibilityValue };
}
