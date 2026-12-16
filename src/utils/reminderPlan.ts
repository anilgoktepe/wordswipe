// ─── Daily reminder (Sprint 8.5B, §5) ────────────────────────────────────────
//
// Pure (no react-native or expo imports): the reducer, the migration, the
// notification service and the test suites share it.
//
// Rules:
//   - Off until the user turns it on: Results asks once, from the second
//     session on (never on the first lesson's Results or after a redo), or in
//     Settings.  The permission is never requested at launch.
//   - At most one reminder a day, at the chosen local time, for the next
//     REMINDER_DAYS days.  Each day has its own identifier, so a day can never
//     hold two, and re-planning replaces instead of adding.
//   - No reminder on a day already studied (the same "today" rule as the
//     streak, see AppContext isCurrentDay).  The plan is applied again after
//     study, on launch and on return to the foreground, so today's reminder
//     is cancelled as soon as the day counts.
//   - Review words first: the count is the number of graded words whose
//     review time has come at the moment the reminder fires — the same number
//     Tekrar Et would show then.  With nothing due, a plain study reminder.
//   - No urgency, shaming, streak-loss claim or AI promise in the copy.
//
// The app plans a few days ahead because a reminder can only be scheduled
// while the app runs; a user who does not open it for REMINDER_DAYS days
// gets no further reminders until the next launch.

import type { Word } from '../data/vocabulary';
import { dayString, isNewWord, type WordProgress } from './srs';
import { t, tn } from '../i18n/strings';

export interface ReminderPrefs {
  enabled: boolean;
  /** Local time, 0–23 / 0–59. */
  hour: number;
  minute: number;
  /** The first-lesson offer was shown (accepted or declined); never shown again. */
  prompted: boolean;
}

export const DEFAULT_REMINDER: ReminderPrefs = { enabled: false, hour: 20, minute: 0, prompted: false };

/** The times Settings offers. */
export const REMINDER_HOURS = [9, 12, 18, 19, 20, 21];

export const REMINDER_DAYS = 3;
export const REMINDER_ID_PREFIX = 'ws_reminder_';
/** Channels before Sprint 8.5: cancelled wherever they are still pending. */
export const LEGACY_REMINDER_IDS = [
  'ws_daily_challenge',
  'ws_streak_reminder',
  'ws_add_word_reminder',
  'ws_sentence_reminder',
];

/** Closer than this, a reminder is not scheduled (it would fire while planning). */
const MIN_LEAD_MS = 60_000;

export interface PlannedReminder {
  /** ws_reminder_YYYY-MM-DD (local day). */
  id: string;
  fireAt: number;
  kind: 'review' | 'study';
  dueCount: number;
  title: string;
  body: string;
}

const isInt = (v: unknown, min: number, max: number): v is number =>
  Number.isInteger(v) && (v as number) >= min && (v as number) <= max;

export function isReminderPrefs(v: unknown): v is ReminderPrefs {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return false;
  const r = v as Record<string, unknown>;
  return typeof r.enabled === 'boolean'
    && typeof r.prompted === 'boolean'
    && isInt(r.hour, 0, 23)
    && isInt(r.minute, 0, 59);
}

/** Results offers the reminder once: never after an answer, never when already on. */
export function shouldOfferReminder(prefs: ReminderPrefs): boolean {
  return !prefs.prompted && !prefs.enabled;
}

/** Results: not on the first session's Results (nothing stacks on a new user's first lesson), not after a redo. */
export function shouldOfferReminderAfterSession(
  prefs: ReminderPrefs,
  s: { firstSessionComplete: boolean; redo: boolean },
): boolean {
  return s.firstSessionComplete && !s.redo && shouldOfferReminder(prefs);
}

/** Review times of the graded words still in the vocabulary (a deleted custom word's progress is ignored). */
export function reviewTimes(vocab: readonly Word[], wp: Readonly<Record<number, WordProgress>>): number[] {
  const seen = new Set<number>();
  const times: number[] = [];
  for (const w of vocab) {
    if (seen.has(w.id)) continue;
    seen.add(w.id);
    const p = wp[w.id];
    if (!isNewWord(p)) times.push(p.nextReviewAt);
  }
  return times;
}

const pad = (n: number) => String(n).padStart(2, '0');

function reminderCopy(dueCount: number): { kind: PlannedReminder['kind']; title: string; body: string } {
  if (dueCount > 0) {
    return { kind: 'review', title: t('reminder.review.title'), body: tn('reminder.review.body', dueCount) };
  }
  return { kind: 'study', title: t('reminder.study.title'), body: t('reminder.study.body') };
}

export function planReminders(input: {
  now: number;
  prefs: ReminderPrefs;
  lastStudyDate: string | null;
  reviewTimes: readonly number[];
}): PlannedReminder[] {
  const { now, prefs, lastStudyDate } = input;
  if (!prefs.enabled) return [];
  // A study day one ahead of the clock (flying west) still counts as today.
  const studiedToday = lastStudyDate === dayString(now) || lastStudyDate === dayString(now, 1);
  const plan: PlannedReminder[] = [];
  for (let d = 0; d < REMINDER_DAYS; d++) {
    // Calendar arithmetic from local noon: exact on 23- and 25-hour days.
    const at = new Date(now);
    at.setHours(12, 0, 0, 0);
    at.setDate(at.getDate() + d);
    at.setHours(prefs.hour, prefs.minute, 0, 0);
    const fireAt = at.getTime();
    if (fireAt - now < MIN_LEAD_MS) continue;
    if ((d === 0 && studiedToday) || lastStudyDate === at.toDateString()) continue;
    const dueCount = input.reviewTimes.filter(t => t <= fireAt).length;
    plan.push({
      id: `${REMINDER_ID_PREFIX}${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}`,
      fireAt,
      dueCount,
      ...reminderCopy(dueCount),
    });
  }
  return plan;
}

// ─── Applying a plan ─────────────────────────────────────────────────────────

/** The expo-notifications calls the reminder needs, adapted by the service. */
export interface ReminderNotificationApi {
  getPermissionsAsync(): Promise<{ status: string }>;
  getAllScheduledNotificationsAsync(): Promise<Array<{ identifier: string }>>;
  cancelScheduledNotificationAsync(identifier: string): Promise<void>;
  scheduleNotificationAsync(request: {
    identifier: string;
    title: string;
    body: string;
    fireAt: number;
    data: Record<string, string>;
  }): Promise<string>;
}

const isOurs = (id: string) => id.startsWith(REMINDER_ID_PREFIX) || LEGACY_REMINDER_IDS.includes(id);

/**
 * Makes the pending reminders exactly `plan`: every reminder of ours not in
 * it is cancelled (legacy channels included), every planned one is scheduled
 * under its day's identifier, which replaces a pending one with the same id.
 * Without the permission nothing is scheduled.  Other notifications are left
 * alone.
 */
export async function applyReminderPlan(plan: readonly PlannedReminder[], api: ReminderNotificationApi): Promise<void> {
  const granted = plan.length > 0 && (await api.getPermissionsAsync()).status === 'granted';
  const keep = new Set(granted ? plan.map(p => p.id) : []);
  for (const { identifier } of await api.getAllScheduledNotificationsAsync()) {
    if (isOurs(identifier) && !keep.has(identifier)) await api.cancelScheduledNotificationAsync(identifier);
  }
  if (!granted) return;
  for (const p of plan) {
    await api.scheduleNotificationAsync({
      identifier: p.id,
      title: p.title,
      body: p.body,
      fireAt: p.fireAt,
      data: { type: 'daily_reminder', kind: p.kind },
    });
  }
}

/**
 * Applies plans one at a time, in call order, so two quick re-plans cannot
 * interleave; the last plan wins.  A failure (no notification module, a
 * native error) is dropped and does not block the next call.
 */
export function createReminderSync(
  getApi: () => Promise<ReminderNotificationApi | null>,
): (plan: readonly PlannedReminder[]) => Promise<void> {
  let chain: Promise<void> = Promise.resolve();
  return plan => {
    chain = chain
      .then(async () => {
        const api = await getApi();
        if (api) await applyReminderPlan(plan, api);
      })
      .catch(() => {});
    return chain;
  };
}
