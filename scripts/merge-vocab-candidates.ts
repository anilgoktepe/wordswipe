/**
 * scripts/merge-vocab-candidates.ts — RETIRED (Phase 3B.0)
 *
 * This used to append a legacy candidate batch (English and Turkish fields
 * inline) to content/vocabulary.csv.  That file is gone: the English core and
 * each language's meanings now have one editable source each, and ids come
 * from the id ledger so a retired id is never reused.  The old implementation
 * is in git history (fc441ee).
 *
 * New words go through staging instead:
 *   1. allocate ids in content/core/id-ledger.csv (state staged;
 *      scripts/lib/idLedger.ts allocate)
 *   2. add the English rows to content/core/senses.csv
 *   3. add meanings to content/packs/<lang>/senses.csv
 *   4. npm run vocab:generate -- --write && npm run validate:vocab
 *
 * content/candidates/*.csv stay as historical records.
 */

console.error([
  '',
  '❌ merge:candidates is retired: content/vocabulary.csv and the legacy batch format',
  '   (Turkish fields inline) no longer exist.',
  '',
  '   New words use the staging workflow:',
  '     1. allocate ids in content/core/id-ledger.csv (state staged; scripts/lib/idLedger.ts allocate)',
  '     2. add English rows to content/core/senses.csv',
  '     3. add meanings to content/packs/<lang>/senses.csv',
  '     4. npm run vocab:generate -- --write && npm run validate:vocab',
  '',
].join('\n'));
process.exit(1);
