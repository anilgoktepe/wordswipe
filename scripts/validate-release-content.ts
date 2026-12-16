/**
 * Is the content registry shippable commercially?
 * Run: npm run validate:release-content
 *
 * Prints every meaning language with its offer and release state, then the
 * blockers.  Exit 1 while any blocker exists (today: the core and Turkish
 * licences are unverified and Turkish is a prototype), 0 when none.  Not part
 * of CI.  The EAS production gate (scripts/eas-release-gate.cjs, npm hook
 * eas-build-post-install) runs this script for every non-allowlisted profile.
 */

import { listMeaningLanguages, offeredPacks } from '../src/content/registry';
import { CORE } from '../src/content/core';
import { evaluateRelease } from './lib/releaseContent';

const rows = listMeaningLanguages();
const pad = (v: unknown, n: number) => String(v).padEnd(n);

console.log(`${pad('lang', 7)}${pad('status', 11)}${pad('offered', 9)}${pad('releaseReady', 14)}${pad('coverage', 10)}licence`);
for (const r of rows) {
  console.log(`${pad(r.lang, 7)}${pad(r.status ?? '-', 11)}${pad(r.offered, 9)}${pad(r.releaseReady, 14)}${pad(r.coverage.toFixed(2), 10)}${r.licenceStatus ?? '-'}`);
}

const { ok, blockers } = evaluateRelease(offeredPacks(), CORE);
if (ok) {
  console.log('\nNo release blockers.');
} else {
  console.log(`\nRelease blockers (${blockers.length}):`);
  for (const b of blockers) console.log(`  - ${b}`);
  process.exitCode = 1;
}
