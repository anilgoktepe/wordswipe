// Keeps the pending daily reminders equal to the current plan (§5): applied
// after the saved state loads, whenever the plan changes (study today, a
// the setting changed) and on every return to the
// foreground (a new day, a time-zone change, a permission changed in iOS
// Settings).  Bursts — a quiz answering one question after another — are
// collapsed into one apply.  Rules: utils/reminderPlan.ts.

import { useEffect, useMemo, useState } from 'react';
import { AppState as RNAppState, Platform } from 'react-native';
import { useApp } from '../context/AppContext';
import { syncReminders } from '../services/streakNotification';
import { planReminders } from '../utils/reminderPlan';

const APPLY_DELAY_MS = 1000;

export function useDailyReminder(isLoaded: boolean): void {
  const { state } = useApp();
  const [foregrounds, setForegrounds] = useState(0);

  useEffect(() => {
    const sub = RNAppState.addEventListener('change', s => {
      if (s === 'active') setForegrounds(n => n + 1);
    });
    return () => sub.remove();
  }, []);

  const plan = useMemo(
    () => planReminders({
      now: Date.now(),
      prefs: state.reminder,
      lastStudyDate: state.lastStudyDate,
      // Global 3.0: no review reminders (SRS is out of the UX) — always the
      // study copy, never "N words are due".  The schedule data stays.
      reviewTimes: [],
    }),
    [state.reminder, state.lastStudyDate, state.uiLang, foregrounds],
  );
  const planKey = plan.map(p => `${p.id}@${p.fireAt}:${p.body}`).join('|');

  useEffect(() => {
    if (!isLoaded || Platform.OS === 'web') return;
    const timer = setTimeout(() => { syncReminders(plan); }, APPLY_DELAY_MS);
    return () => clearTimeout(timer);
  }, [isLoaded, planKey, foregrounds]); // eslint-disable-line react-hooks/exhaustive-deps
  // `plan` is read through planKey: the same key is the same plan.
}
