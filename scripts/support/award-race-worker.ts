/**
 * scripts/support/award-race-worker.ts
 *
 * One competitor in the cross-process Sentence Builder ledger race of
 * scripts/entitlement-security-test.ts (SB4).  Opens the shared database,
 * waits for `startAtMs` so the processes really overlap, then records `count`
 * PERFECT awards for the same subscription, day and word.  Prints the XP
 * granted in total.
 *
 *   tsx scripts/support/award-race-worker.ts <dbFile> <tag> <count> <startAtMs>
 */

import { openPaidAiStore } from '../../backend/store/paidAiStore';

const [file, tag, count, startAt] = [process.argv[2], process.argv[3], Number(process.argv[4]), Number(process.argv[5])];
const store = openPaidAiStore(file);
while (Date.now() < startAt) { /* barrier */ }
let granted = 0;
for (let i = 0; i < count; i++) {
  granted += store.recordSentenceAward({
    awardId: `${tag}-${String(i).padStart(4, '0')}`.padEnd(32, '0'), subject: 'sub:race', installId: `install-${tag}`,
    attemptId: `attempt-${tag}-${i}`, day: '2026-12-05', wordKey: 'decide', verdictXp: 10, evidence: true, now: Date.now(),
  }).xp;
}
store.close();
process.stdout.write(String(granted));
