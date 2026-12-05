/**
 * streakNotification.ts
 *
 * The app's one daily reminder (Sprint 8.5B, §5) — the expo-notifications
 * side only.  What is scheduled, when and with which words is decided by
 * utils/reminderPlan.ts (pure, tested in scripts/srs-test.ts NR).
 *
 * Before Sprint 8.5 this file scheduled three reminders a day (11:00, 14:00,
 * 20:00) next to the 09:00 challenge, only on a cold start, with streak-loss
 * copy.  Their identifiers are cancelled by every sync
 * (reminderPlan LEGACY_REMINDER_IDS).
 */

import { Platform } from 'react-native';
import { createReminderSync, type ReminderNotificationApi } from '../utils/reminderPlan';

async function loadReminderApi(): Promise<ReminderNotificationApi | null> {
  if (Platform.OS === 'web') return null;
  const Notif = await import('expo-notifications');
  return {
    getPermissionsAsync: () => Notif.getPermissionsAsync(),
    getAllScheduledNotificationsAsync: () => Notif.getAllScheduledNotificationsAsync(),
    cancelScheduledNotificationAsync: id => Notif.cancelScheduledNotificationAsync(id),
    scheduleNotificationAsync: r =>
      Notif.scheduleNotificationAsync({
        identifier: r.identifier,
        content: { title: r.title, body: r.body, sound: true, data: r.data },
        trigger: { type: Notif.SchedulableTriggerInputTypes.DATE, date: r.fireAt },
      }),
  };
}

/** Makes the pending reminders exactly the given plan (serialized; the last plan wins). */
export const syncReminders = createReminderSync(loadReminderApi);

export type ReminderPermission = 'granted' | 'denied' | 'unavailable';

/**
 * The notification permission for the reminder.  The system dialog is shown
 * only when iOS can still show it; after an earlier "Don't Allow" the answer
 * is 'denied' and the user is pointed to the system settings instead.
 */
export async function requestReminderPermission(): Promise<ReminderPermission> {
  if (Platform.OS === 'web') return 'unavailable';
  try {
    const Notif = await import('expo-notifications');
    const current = await Notif.getPermissionsAsync();
    if (current.status === 'granted') return 'granted';
    if (!current.canAskAgain) return 'denied';
    const asked = await Notif.requestPermissionsAsync();
    return asked.status === 'granted' ? 'granted' : 'denied';
  } catch (_) {
    return 'unavailable';
  }
}
