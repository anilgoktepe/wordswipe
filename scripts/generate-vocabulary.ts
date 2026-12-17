/**
 * scripts/generate-vocabulary.ts
 *
 * Content pipeline (Phase 3B.0): builds the generated vocabulary files from the
 * canonical authoring sources.  Each field has exactly one editable source:
 *
 *   content/core/core.json        coreVersion
 *   content/core/senses.csv       English core (lemma, pos, example, level, CEFR, provenance)
 *   content/core/id-ledger.csv    every built-in id ever handed out (never reused)
 *   content/packs/tr/             Turkish meanings and example translations
 *     ↓  npm run vocab:generate -- --write
 *   src/data/vocabulary.ts              (VOCABULARY DATA block only)
 *   src/content/coreMeta.generated.ts   (CORE_VERSION)
 *     ↓  npm run validate:vocab
 *
 * Checks the core, the ledger (core ↔ ledger) and the Turkish rows against the
 * core before writing; exits 1 on any error, so it is safe in CI.  Without
 * --write it only reports, including whether the generated files are in sync.
 * Logic: scripts/lib/coreContent.ts.
 */

import * as fs   from 'fs';
import * as path from 'path';
import { CORE_PATHS, generate, type GeneratedWord } from './lib/coreContent';

const ROOT = path.join(__dirname, '..');
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf-8');

// ─── Report ───────────────────────────────────────────────────────────────────

function pct(n: number, total: number): string {
  if (total === 0) return '0%';
  return `${Math.round((n / total) * 100)}%`;
}

function printReport(words: GeneratedWord[], errors: string[]): void {
  const hr = '─'.repeat(60);
  console.log(`\n${hr}`);
  console.log('  WordSwipe — Vocabulary Generate Report');
  console.log(hr);

  const easy   = words.filter(w => w.level === 'easy').length;
  const medium = words.filter(w => w.level === 'medium').length;
  const hard   = words.filter(w => w.level === 'hard').length;
  console.log(`\n📦 Total words : ${words.length}`);
  console.log(`   easy        : ${easy}`);
  console.log(`   medium      : ${medium}`);
  console.log(`   hard        : ${hard}`);

  const withExTr  = words.filter(w => w.exampleTr).length;
  const withPOS   = words.filter(w => w.partOfSpeech).length;
  const withTopic = words.filter(w => w.topic).length;
  console.log(`\n📊 Metadata coverage`);
  console.log(`   exampleTr    : ${withExTr} / ${words.length} (${pct(withExTr, words.length)})`);
  console.log(`   partOfSpeech : ${withPOS} / ${words.length} (${pct(withPOS, words.length)})`);
  console.log(`   topic        : ${withTopic} / ${words.length} (${pct(withTopic, words.length)})`);

  const posCounts: Record<string, number> = {};
  for (const w of words) {
    if (w.partOfSpeech) posCounts[w.partOfSpeech] = (posCounts[w.partOfSpeech] ?? 0) + 1;
  }
  if (Object.keys(posCounts).length > 0) {
    console.log(`\n   POS breakdown:`);
    for (const [pos, count] of Object.entries(posCounts).sort((a, b) => b[1] - a[1])) {
      console.log(`     ${pos.padEnd(12)}: ${count}`);
    }
  }

  console.log(`\n${hr}`);
  if (errors.length === 0) {
    console.log('✅ No errors. Dataset is valid.');
  } else {
    console.log(`❌ Errors (${errors.length}):`);
    for (const e of errors) console.log(`   ${e}`);
  }
  console.log(`${hr}\n`);
}

// ─── Main ─────────────────────────────────────────────────────────────────────

const WRITE_MODE = process.argv.includes('--write');

let result: ReturnType<typeof generate>;
try {
  result = generate({
    coreJson:     read(CORE_PATHS.coreJson),
    coreCsv:      read(CORE_PATHS.coreCsv),
    ledgerCsv:    read(CORE_PATHS.ledgerCsv),
    sourcesJson:  read(CORE_PATHS.sourcesJson),
    trMetaJson:   read(CORE_PATHS.trMetaJson),
    trCsv:        read(CORE_PATHS.trCsv),
    vocabularyTs: read(CORE_PATHS.vocabularyTs),
  });
} catch (e) {
  console.error(`\n❌ ${e instanceof Error ? e.message : String(e)}\n`);
  process.exit(1);
}

printReport(result.words, result.errors);

if (result.errors.length > 0) {
  console.error('❌ Fix the errors above before writing the generated files\n');
  process.exit(1);
}

const targets: [string, string][] = [
  [CORE_PATHS.vocabularyTs, result.vocabularyTs],
  [CORE_PATHS.coreMetaTs, result.coreMetaTs],
];
const stale = targets.filter(([rel, text]) => !fs.existsSync(path.join(ROOT, rel)) || read(rel) !== text).map(([rel]) => rel);

if (!WRITE_MODE) {
  console.log(stale.length === 0
    ? 'ℹ️  Dry-run complete: generated files are in sync.'
    : `⚠️  Dry-run complete: out of date: ${stale.join(', ')}\n   Run: npm run vocab:generate -- --write`);
  process.exit(0);
}

for (const [rel, text] of targets) fs.writeFileSync(path.join(ROOT, rel), text, 'utf-8');

console.log(`✅ ${CORE_PATHS.vocabularyTs} and ${CORE_PATHS.coreMetaTs} written — ${result.words.length} words, core ${result.coreVersion}.`);
console.log(`   Run 'npm run validate:vocab' to verify the output.\n`);
