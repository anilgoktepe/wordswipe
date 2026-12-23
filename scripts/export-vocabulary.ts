/**
 * scripts/export-vocabulary.ts — RETIRED (Phase 3B.0)
 *
 * This used to write src/data/vocabulary.ts back out to content/vocabulary.csv.
 * The flow now runs one way only: the authoring files are the editable source
 * and vocabulary.ts is generated from them, so exporting would create a second
 * editable copy.  The old implementation is in git history (fc441ee).
 */

console.error([
  '',
  '❌ vocab:export is retired: src/data/vocabulary.ts is generated, not a source.',
  '',
  '   Edit the authoring files instead:',
  '     content/core/senses.csv        English core (lemma, pos, example, level, CEFR, provenance)',
  '     content/packs/tr/senses.csv    Turkish meanings and example translations',
  '   then: npm run vocab:generate -- --write && npm run validate:vocab',
  '',
].join('\n'));
process.exit(1);
