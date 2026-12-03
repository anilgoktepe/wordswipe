/**
 * scripts/support/storeRaceWorker.ts
 *
 * One competitor in the cross-process quota race of
 * scripts/entitlement-security-test.ts (U4b).  Opens the shared database and
 * tries `attempts` reservations against `limit` as fast as it can; prints
 * `{"reserved":n,"refused":n,"errors":n}`.
 *
 *   tsx scripts/support/storeRaceWorker.ts <dbFile> <attempts> <limit> <startAtMs>
 *
 * Every worker spins until `startAtMs`, so the processes really overlap
 * instead of finishing one after another while the next one boots.
 */

import { openPaidAiStore } from '../../backend/store/paidAiStore';

const [dbFile, attempts, limit, startAt] = [process.argv[2], Number(process.argv[3]), Number(process.argv[4]), Number(process.argv[5])];
const store = openPaidAiStore(dbFile);
while (Date.now() < startAt) { /* barrier */ }
const out = { reserved: 0, refused: 0, errors: 0 };
for (let i = 0; i < attempts; i++) {
  try {
    const r = store.reserve({
      subject: 'sub:race:sentence-analysis', day: '2026-12-02', limit,
      dailyPeriod: 'd:2026-12-02', monthlyPeriod: 'm:2026-12',
      estimateMicroUsd: 1, dailyBudgetMicroUsd: 1e12, monthlyBudgetMicroUsd: 1e12,
      dedupeKey: null, now: Date.now(),
    });
    if (r.kind === 'reserved') out.reserved++; else out.refused++;
  } catch {
    out.errors++;
  }
}
store.close();
process.stdout.write(JSON.stringify(out));
