// ─── Sentence Builder awards on the device (Sprint 8.5, A3) ──────────────────
//
// Pure (no react-native imports): the reducer, the migration, the recovery
// hook and the test suites share it.
//
// The server decides what a verified evaluation pays (backend/paidAi/
// sentenceAwards.ts) and records it under an award id.  The app adds an award
// id's XP once: a replay, a double tap or a recovered award that already
// arrived adds nothing.  An attempt whose response may have been lost stays
// pending until the server has been asked for its awards.

export interface SentenceAwardView {
  awardId:   string;
  attemptId: string | null;
  /** UTC day of the server's ledger. */
  day:       string;
  wordKey:   string;
  /** XP this award adds. */
  xp:        number;
  /** What the verdict is worth before the daily cap. */
  verdictXp: number;
  /** Counts as verified use of the word (SRS). */
  evidence:  boolean;
}

export interface PendingSentenceAttempt { attemptId: string; at: number }

/** The server keeps awards three days; 50 analyses a day fit three times over. */
export const MAX_APPLIED_AWARDS = 300;
export const MAX_PENDING_ATTEMPTS = 40;
/** The server keeps awards three days; an older attempt can no longer be recovered. */
export const PENDING_ATTEMPT_TTL_MS = 3 * 24 * 60 * 60 * 1000;
/** A younger attempt may still be in flight: "no award yet" does not settle it. */
export const RECOVERY_MIN_AGE_MS = 2 * 60 * 1000;
/** The server's limit per recovery request. */
export const MAX_RECOVERY_IDS = 20;

const AWARD_ID   = /^[0-9a-f]{32}$/;
const ATTEMPT_ID = /^[A-Za-z0-9_-]{8,64}$/;
const isXp = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0 && (v as number) <= 10;

/** An award as the server sent it, or null when it is not a well-formed award. */
export function parseSentenceAward(raw: unknown): SentenceAwardView | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.awardId !== 'string' || !AWARD_ID.test(r.awardId)) return null;
  if (!(r.attemptId === null || (typeof r.attemptId === 'string' && ATTEMPT_ID.test(r.attemptId)))) return null;
  if (typeof r.day !== 'string' || typeof r.wordKey !== 'string') return null;
  if (!isXp(r.xp) || !isXp(r.verdictXp) || typeof r.evidence !== 'boolean') return null;
  return { awardId: r.awardId, attemptId: r.attemptId as string | null, day: r.day, wordKey: r.wordKey,
    xp: r.xp, verdictXp: r.verdictXp, evidence: r.evidence };
}

/**
 * XP to add for an award that came with an analysis: the server's grant, but
 * never more than the app's own reading of the result is worth.  (Both apply
 * the same floors; if they ever disagree, the stricter one wins.)
 */
export function awardXpToApply(award: SentenceAwardView, verdictWorth: number): number {
  return Math.max(0, Math.min(award.xp, verdictWorth));
}

/** The applied list with `awardId` added, or null when it was applied before. */
export function withAppliedAward(applied: readonly string[], awardId: string): string[] | null {
  if (applied.includes(awardId)) return null;
  return [...applied, awardId].slice(-MAX_APPLIED_AWARDS);
}

const live = (list: readonly PendingSentenceAttempt[], now: number) =>
  list.filter(p => now - p.at < PENDING_ATTEMPT_TTL_MS && p.at <= now + RECOVERY_MIN_AGE_MS);

/** `attemptId` marked as sent now (its earlier mark replaced); expired marks dropped. */
export function withPendingAttempt(list: readonly PendingSentenceAttempt[], attemptId: string, now: number): PendingSentenceAttempt[] {
  return [...live(list, now).filter(p => p.attemptId !== attemptId), { attemptId, at: now }].slice(-MAX_PENDING_ATTEMPTS);
}

/** The list without `attemptIds` and without expired marks. */
export function withoutPendingAttempts(list: readonly PendingSentenceAttempt[], attemptIds: readonly string[], now: number): PendingSentenceAttempt[] {
  const done = new Set(attemptIds);
  return live(list, now).filter(p => !done.has(p.attemptId));
}

/** The attempts to ask the server about (most recent first, at most one request's worth). */
export function attemptsToRecover(list: readonly PendingSentenceAttempt[], now: number): string[] {
  return live(list, now).slice(-MAX_RECOVERY_IDS).reverse().map(p => p.attemptId);
}

/**
 * Which asked attempts the server's answer settles: those it returned awards
 * for, and those old enough that no request for them can still be running.
 */
export function attemptsSettledByRecovery(
  list: readonly PendingSentenceAttempt[], asked: readonly string[], awards: readonly SentenceAwardView[], now: number,
): string[] {
  const found = new Set(awards.map(a => a.attemptId));
  const askedSet = new Set(asked);
  return list.filter(p => askedSet.has(p.attemptId) && (found.has(p.attemptId) || now - p.at >= RECOVERY_MIN_AGE_MS))
    .map(p => p.attemptId);
}

// ─── Validation (migration) ──────────────────────────────────────────────────

export function isAppliedAwardList(v: unknown): v is string[] {
  return Array.isArray(v) && v.length <= MAX_APPLIED_AWARDS && v.every(id => typeof id === 'string' && AWARD_ID.test(id));
}

export function isPendingAttemptList(v: unknown): v is PendingSentenceAttempt[] {
  return Array.isArray(v) && v.length <= MAX_PENDING_ATTEMPTS && v.every(p =>
    !!p && typeof p === 'object' && typeof (p as PendingSentenceAttempt).attemptId === 'string'
    && ATTEMPT_ID.test((p as PendingSentenceAttempt).attemptId)
    && Number.isFinite((p as PendingSentenceAttempt).at));
}
