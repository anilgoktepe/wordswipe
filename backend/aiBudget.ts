/**
 * backend/aiBudget.ts
 *
 * Server-side cap on AI model calls — the real spend stop.
 *
 * The app's Free/Premium quota lives on the device and the endpoint is
 * anonymous, so nothing the client sends (isPremium, a usage counter, a
 * header) can be trusted.  This module bounds what ANY caller can spend:
 *
 *   dailyGlobal            model calls per UTC day, all callers together.
 *                          0 = kill switch.  This is the spend ceiling.
 *   dailyPerClient         model calls per UTC day per client key (IP; IPv6 /56).
 *   maxConcurrent          model calls in flight, server-wide.
 *   maxConcurrentPerClient model calls in flight per client key.
 *
 * ─── Atomicity ─────────────────────────────────────────────────────────────────
 *
 *   tryAcquire() checks and reserves in one synchronous block — no await between
 *   the check and the increment — so parallel requests cannot overshoot a limit
 *   on Node's single-threaded event loop.  A call is counted when it is admitted,
 *   whatever its outcome (a timed-out call may still be billed).
 *
 *   release() frees only the concurrency slot.  The route calls it in `finally`,
 *   after the whole pipeline, NOT on client disconnect: a client that hangs up
 *   does not stop the model call it started.
 *
 * ─── Scope and limits ──────────────────────────────────────────────────────────
 *
 *   In-memory, per process.  A restart (deploy) resets the day's counters, and
 *   N replicas would allow N × the limits.  WordSwipe runs one Railway instance;
 *   a shared store (e.g. Redis) is needed before scaling out.
 *
 *   Memory is bounded: a client entry is created only when a call is admitted,
 *   so there are at most dailyGlobal entries per day.
 */

export interface AiBudgetLimits {
  dailyGlobal:            number;
  dailyPerClient:         number;
  maxConcurrent:          number;
  maxConcurrentPerClient: number;
}

/** Client-scoped refusals map to HTTP 429; server-scoped ones to 503. */
export type AiBudgetRefusal =
  | 'global-daily'
  | 'client-daily'
  | 'global-concurrency'
  | 'client-concurrency';

export type AiBudgetDecision =
  | { ok: true;  release: () => void }
  | { ok: false; reason: AiBudgetRefusal; retryAfterSeconds: number };

/** Suggested wait when every slot is busy — model calls take seconds. */
const CONCURRENCY_RETRY_AFTER_S = 5;

const DAY_MS = 24 * 60 * 60 * 1000;

export class AiBudget {
  private day         = -1;
  private usedToday   = 0;
  private usedBy      = new Map<string, number>();
  private inFlight    = 0;
  private inFlightBy  = new Map<string, number>();

  constructor(
    private readonly limits: AiBudgetLimits,
    private readonly now: () => number = Date.now,
  ) {}

  tryAcquire(clientKey: string): AiBudgetDecision {
    const t = this.now();
    const day = Math.floor(t / DAY_MS);
    if (day !== this.day) {
      this.day       = day;
      this.usedToday = 0;
      this.usedBy.clear();
    }
    const untilTomorrow = Math.max(1, Math.ceil(((day + 1) * DAY_MS - t) / 1000));

    if (this.usedToday >= this.limits.dailyGlobal) {
      return { ok: false, reason: 'global-daily', retryAfterSeconds: untilTomorrow };
    }
    if ((this.usedBy.get(clientKey) ?? 0) >= this.limits.dailyPerClient) {
      return { ok: false, reason: 'client-daily', retryAfterSeconds: untilTomorrow };
    }
    if (this.inFlight >= this.limits.maxConcurrent) {
      return { ok: false, reason: 'global-concurrency', retryAfterSeconds: CONCURRENCY_RETRY_AFTER_S };
    }
    if ((this.inFlightBy.get(clientKey) ?? 0) >= this.limits.maxConcurrentPerClient) {
      return { ok: false, reason: 'client-concurrency', retryAfterSeconds: CONCURRENCY_RETRY_AFTER_S };
    }

    this.usedToday++;
    this.usedBy.set(clientKey, (this.usedBy.get(clientKey) ?? 0) + 1);
    this.inFlight++;
    this.inFlightBy.set(clientKey, (this.inFlightBy.get(clientKey) ?? 0) + 1);

    let released = false;
    return {
      ok: true,
      release: () => {
        if (released) return;
        released = true;
        this.inFlight--;
        const n = (this.inFlightBy.get(clientKey) ?? 1) - 1;
        if (n > 0) this.inFlightBy.set(clientKey, n);
        else this.inFlightBy.delete(clientKey);
      },
    };
  }

  /** Counters for tests and operational logging. */
  snapshot(): { usedToday: number; inFlight: number } {
    return { usedToday: this.usedToday, inFlight: this.inFlight };
  }
}
