/**
 * Is the content registry shippable commercially?
 * Run: npm run validate:release-content
 *
 * Prints every meaning language with its offer and release state, then the
 * blockers.  Exit 1 while any blocker exists (today: the core and Turkish
 * licences are unverified and Turkish is a prototype), 0 when none.  A
 * pre-release check — not part of CI or the EAS hooks.
 */

import { listMeaningLanguages, releaseBlockers } from '../src/content/registry';

const rows = listMeaningLanguages();
const pad = (v: unknown, n: number) => String(v).padEnd(n);

console.log(`${pad('lang', 7)}${pad('status', 11)}${pad('offered', 9)}${pad('releaseReady', 14)}${pad('coverage', 10)}licence`);
for (const r of rows) {
  console.log(`${pad(r.lang, 7)}${pad(r.status ?? '-', 11)}${pad(r.offered, 9)}${pad(r.releaseReady, 14)}${pad(r.coverage.toFixed(2), 10)}${r.licenceStatus ?? '-'}`);
}

const blockers = releaseBlockers();
if (blockers.length === 0) {
  console.log('\nNo release blockers.');
} else {
  console.log(`\nRelease blockers (${blockers.length}):`);
  for (const b of blockers) console.log(`  - ${b}`);
  process.exitCode = 1;
}
