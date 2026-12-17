// The release decision behind `npm run validate:release-content` and the EAS
// production gate (scripts/eas-release-gate.cjs): pure, so tests can feed it
// fixtures instead of depending on the real content's blockers.

import { isReleaseReady, validatePack } from '../../src/content/registry';
import type { CoreContent, LanguagePack } from '../../src/content/types';

export interface ReleaseResult {
  ok: boolean;
  /** One reason per missing condition; empty exactly when ok. */
  blockers: string[];
}

/**
 * Can these packs (the ones users would be offered) ship commercially with
 * this core?  Same conditions and wording as the registry's releaseBlockers(),
 * which release-gate-test.ts checks for drift.  A pack that does not validate
 * is named, not skipped.
 */
export function evaluateRelease(packs: readonly LanguagePack[], core: CoreContent): ReleaseResult {
  const blockers: string[] = [];
  if (core.source.licenceStatus !== 'verified') blockers.push('core (NGSL) licence not verified');
  if (packs.length === 0) blockers.push('no meaning language is offered');
  for (const pack of packs) {
    const report = validatePack(pack, core);
    if (isReleaseReady(pack, report, core.source.licenceStatus)) continue;
    if (pack.status !== 'verified') blockers.push(`${pack.lang}: status ${pack.status} (needs verified)`);
    if (pack.source.licenceStatus !== 'verified') blockers.push(`${pack.lang}: pack licence not verified`);
    if (!report.ok) blockers.push(`${pack.lang}: pack does not validate`);
    if (report.coverage !== 1) blockers.push(`${pack.lang}: coverage ${report.coverage} (needs 1)`);
  }
  return { ok: blockers.length === 0, blockers };
}
