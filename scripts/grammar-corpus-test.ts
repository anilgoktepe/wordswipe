/**
 * grammar-corpus-test.ts
 *
 * Accuracy and safety gate for the Sentence Builder local grammar engine,
 * measured on real sentences rather than hand-picked rule cases.
 *
 * Production modules are imported, never copied:
 *   analyzeSentenceLocal / toLocalAnalysisSummary / validateCorrectedSentence
 *     (src/services/sentenceAnalysisService.ts)
 *   buildFallbackResult — the backend result when the model is unavailable
 *     (backend/ai/normalizeDetailedAnalysisResult.ts)
 * Runner: tsx scripts/grammar-corpus-test.ts
 *
 * Section A — must-pass corpus
 *   The `example` sentence of every vocabulary entry.  An independent review
 *   judged all 1 000 grammatical.  None may 'fail'; 'partial' (an unconfirmed
 *   suspicion deferring to the detailed analysis) is capped at
 *   MAX_CORPUS_PARTIAL_RATE.
 *
 * Section B — sentence set (scripts/fixtures/grammar-sentence-set.json)
 *   1 265 sentences written by reviewers who never saw the engine's rules
 *   (three batches: dev, set2, set3).  All three were used while developing
 *   the engine, so this is a REGRESSION gate, not an unbiased accuracy
 *   measure — measure on a fresh batch for that.
 *     correct        → must not 'fail'
 *     spelling_only  → must not 'fail'  (a typo is never structural)
 *     structural     → must not be 'perfect', except items marked knownLimit
 *   A knownLimit item that now passes is reported so the list only shrinks.
 *
 * Section C — end-to-end safety (every sentence of A and B)
 *   C1  a local 'fail' or suspicion never becomes PERFECT / ACCEPTABLE in the
 *       backend fallback (model unavailable)
 *   C2  a suspicion is sent as status 'partial' and never appears in the
 *       learner-facing issue list
 *   C3  a spelling-only result is ACCEPTABLE in the fallback, never FLAWED
 *   C4  a correction shown for a spelling-only sentence changes only the
 *       misspelled words (plus capitalisation / final punctuation)
 *   C5  no correction is shown while a suspicion is open
 *   Plus REVIEW_PROBES: sentences from the independent code review that
 *   reproduced these defects before they were fixed.
 *
 * Section D — no XP without a real AI evaluation (every sentence of A and B)
 *   D1  free AI quota used up (no detailed result)            → 0 XP, no SRS advance
 *   D2  backend fallback (model error), as the app receives it → unverified, 0 XP
 *   D3  client fallback: backend AND LanguageTool unreachable  → unverified, 0 XP
 *       (the real analyzeSentenceDetailed chain runs; fetch is replaced by one
 *       that always fails, so this suite never touches the network)
 *   D4  the verified path still works: a real-shaped model response normalized
 *       by the backend is verified and earns XP; a response without the
 *       `verified` flag (older backend) does not.
 *   Needs scripts/support/react-native-shim.cjs (see package.json).
 *
 * Exit code 1 on any violation.
 */

import * as path from 'path';
import * as fs from 'fs';
import {
  analyzeSentenceLocal,
  toLocalAnalysisSummary,
  validateCorrectedSentence,
  LocalAnalysisResult,
} from '../src/services/sentenceAnalysisService';
import {
  buildFallbackResult,
  normalizeDetailedAnalysisResult as backendNormalize,
} from '../backend/ai/normalizeDetailedAnalysisResult';
import {
  analyzeSentenceDetailed,
  normalizeDetailedAnalysisResult as clientNormalize,
} from '../src/services/detailedAnalysisService';
import { decideSentenceReward } from '../src/utils/sentenceReward';
import { vocabulary } from '../src/data/vocabulary';

const MAX_CORPUS_PARTIAL_RATE = 0.03;

interface SetItem {
  id:          string;
  set:         string;
  targetWord:  string;
  sentence:    string;
  label:       'correct' | 'structural' | 'spelling_only';
  note:        string;
  knownLimit?: string;
}

const RESET = '\x1b[0m';
const RED   = '\x1b[31m';
const GREEN = '\x1b[32m';
const DIM   = '\x1b[2m';
const BOLD  = '\x1b[1m';

const violations: string[] = [];
const pct = (n: number, d: number) => `${(100 * n / d).toFixed(1)}%`;

// ─── Section C helpers ────────────────────────────────────────────────────────

const words = (s: string) => s.toLowerCase().replace(/[^a-z'\s]/g, ' ').split(/\s+/).filter(Boolean);

function checkEndToEnd(tag: string, targetWord: string, sentence: string, r: LocalAnalysisResult): void {
  const summary  = toLocalAnalysisSummary(r);
  const fallback = buildFallbackResult(summary as Parameters<typeof buildFallbackResult>[0], targetWord, 'corpus-test', null);
  const spellingOnly = r.status === 'partial' && r.suspicions.length === 0;

  if ((r.status === 'fail' || r.suspicions.length > 0) &&
      (fallback.verdict === 'PERFECT' || fallback.verdict === 'ACCEPTABLE')) {
    violations.push(`C1 ${tag} local ${r.status}${r.suspicions.length ? ' (suspicion)' : ''} → fallback ${fallback.verdict}: "${sentence}"`);
  }
  if (summary.status !== r.status) {
    violations.push(`C2 ${tag} sent as ${summary.status}, local ${r.status}: "${sentence}"`);
  }
  if (fallback.issues.some(i => i.type === 'suspicion')) {
    violations.push(`C2 ${tag} suspicion leaked into the issue list: "${sentence}"`);
  }
  if (spellingOnly && fallback.verdict !== 'ACCEPTABLE') {
    violations.push(`C3 ${tag} spelling-only → fallback ${fallback.verdict}: "${sentence}"`);
  }
  if (r.suspicions.length > 0 && r.correctedSentence && validateCorrectedSentence(r.correctedSentence)) {
    violations.push(`C5 ${tag} correction shown with an open suspicion: "${sentence}" → "${r.correctedSentence}"`);
  }
  if (spellingOnly && r.correctedSentence && validateCorrectedSentence(r.correctedSentence)) {
    const a = words(sentence), b = words(r.correctedSentence);
    const changed = a.length !== b.length ? Infinity : a.filter((w, i) => w !== b[i]).length;
    const spellingIssues = r.issues.filter(i => i.type === 'spelling').length;
    if (changed > spellingIssues) {
      violations.push(`C4 ${tag} spelling correction changed ${changed} word(s): "${sentence}" → "${r.correctedSentence}"`);
    }
  }
}

// ─── Section A — must-pass corpus ─────────────────────────────────────────────

console.log(`\n${BOLD}WordSwipe — Grammar Corpus Test${RESET}\n`);

const corpus = { perfect: 0, partial: 0, fail: 0 };
const corpusFails: string[] = [];
for (const w of vocabulary) {
  const r = analyzeSentenceLocal({ targetWord: w.word, sentence: w.example });
  corpus[r.status]++;
  if (r.status === 'fail') corpusFails.push(`[${w.id}] ${w.word}: "${w.example}" → ${r.feedbackTr}`);
  checkEndToEnd(`[vocab ${w.id}]`, w.word, w.example, r);
}
const corpusTotal = vocabulary.length;
console.log(`${BOLD}A. Vocabulary examples (${corpusTotal})${RESET}`);
console.log(`   perfect ${corpus.perfect}  |  partial ${corpus.partial} (${pct(corpus.partial, corpusTotal)})  |  fail ${corpus.fail}`);
for (const f of corpusFails.slice(0, 15)) console.log(`   ${RED}✗ ${f}${RESET}`);
if (corpusFails.length > 15) console.log(`   ${DIM}… and ${corpusFails.length - 15} more${RESET}`);
if (corpus.fail > 0) violations.push(`A ${corpus.fail} correct example sentence(s) rejected`);
if (corpus.partial / corpusTotal > MAX_CORPUS_PARTIAL_RATE) {
  violations.push(`A partial rate ${pct(corpus.partial, corpusTotal)} exceeds ${pct(MAX_CORPUS_PARTIAL_RATE, 1)}`);
}

// ─── Section B — sentence set ─────────────────────────────────────────────────

const items: SetItem[] = JSON.parse(
  fs.readFileSync(path.join(__dirname, 'fixtures', 'grammar-sentence-set.json'), 'utf8'),
);
const table: Record<string, { perfect: number; partial: number; fail: number }> = {};
const knownStillOpen:  string[] = [];
const knownNowHandled: string[] = [];

for (const item of items) {
  const r = analyzeSentenceLocal({ targetWord: item.targetWord, sentence: item.sentence });
  (table[item.label] ??= { perfect: 0, partial: 0, fail: 0 })[r.status]++;
  checkEndToEnd(`[${item.id}]`, item.targetWord, item.sentence, r);

  const violated = item.label === 'structural' ? r.status === 'perfect' : r.status === 'fail';
  const line = `[${item.id}] "${item.sentence}" → ${r.status}${violated && item.label !== 'structural' ? ` (${r.feedbackTr})` : ''}`;
  if (item.knownLimit) {
    (violated ? knownStillOpen : knownNowHandled).push(line);
  } else if (violated) {
    violations.push(`B ${item.label} ${line}`);
  }
}

console.log(`\n${BOLD}B. Sentence set (${items.length}) — regression gate, not an unbiased measure${RESET}`);
for (const [label, c] of Object.entries(table)) {
  const n = c.perfect + c.partial + c.fail;
  console.log(`   ${label.padEnd(14)} perfect ${String(c.perfect).padStart(3)}  partial ${String(c.partial).padStart(3)}  fail ${String(c.fail).padStart(3)}   (n=${n})`);
}
const st = table.structural, co = table.correct;
if (st && co) {
  const nSt = st.perfect + st.partial + st.fail, nCo = co.perfect + co.partial + co.fail;
  console.log(`   ${DIM}false reject (correct → fail): ${pct(co.fail, nCo)}   false accept (structural → perfect): ${pct(st.perfect, nSt)}${RESET}`);
}
console.log(`   ${DIM}known limits still open: ${knownStillOpen.length}${RESET}`);
if (knownNowHandled.length > 0) {
  console.log(`   ${GREEN}known limits now handled (remove knownLimit from the fixture):${RESET}`);
  for (const l of knownNowHandled) console.log(`     ${GREEN}✓ ${l}${RESET}`);
}

// ─── Section C — review probes ────────────────────────────────────────────────

const REVIEW_PROBES: ReadonlyArray<[string, string]> = [
  ['help',       'The poeple want more help.'],                          // was corrected to "wants"
  ['support',    'The peaple support the team.'],                        // was corrected to "supports"
  ['community',  'Providing support to the goverment and the community.'], // fragment + typo
  ['support',    'Providing support to the community.'],                 // fragment → fallback PERFECT
  ['study',      'He has study English for three years.'],
  ['change',     'The weather is change every day.'],
  ['rule',       'The king rule the country wisely.'],
  ['decide',     'The students decide will tomorrow.'],
];
for (const [w, sentence] of REVIEW_PROBES) {
  checkEndToEnd('[probe]', w, sentence, analyzeSentenceLocal({ targetWord: w, sentence }));
}

// ─── Section C — summary ──────────────────────────────────────────────────────

const cCount = violations.filter(v => v.startsWith('C')).length;
console.log(`\n${BOLD}C. End-to-end safety (fallback verdict, wire form, corrections)${RESET}`);
console.log(`   ${cCount === 0 ? GREEN + 'no violations' : RED + cCount + ' violation(s)'}${RESET}`);

// ─── Section D — no XP without a real AI evaluation ───────────────────────────

async function sectionD(): Promise<void> {
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async () => {
    throw new TypeError('offline (test): this suite never touches the network');
  }) as typeof fetch;

  const sentences = [
    ...vocabulary.map(w => ({ targetWord: w.word, sentence: w.example })),
    ...items.map(i => ({ targetWord: i.targetWord, sentence: i.sentence })),
  ];
  const before = violations.length;
  try {
    for (const { targetWord, sentence } of sentences) {
      const local   = analyzeSentenceLocal({ targetWord, sentence });
      const summary = toLocalAnalysisSummary(local);

      const served = buildFallbackResult(summary as Parameters<typeof buildFallbackResult>[0], targetWord, 'corpus-test', null);
      // The backend is the source of truth: its own flag must say unverified,
      // not only the client's reading of the 'fallback-response' tag.
      if (served.verified !== false) violations.push(`D2 backend fallback served verified=${served.verified}: "${sentence}"`);
      const backendFallback = clientNormalize(JSON.parse(JSON.stringify(served)));
      const clientFallback  = await analyzeSentenceDetailed({ targetWord, sentence, localAnalysis: summary });

      const paths: Array<[string, { verified: boolean; verdict: string } | null]> = [
        ['D1 quota used up',     null],
        ['D2 backend fallback',  backendFallback],
        ['D3 client fallback',   clientFallback],
      ];
      for (const [name, detailed] of paths) {
        const reward = decideSentenceReward(local, detailed as Parameters<typeof decideSentenceReward>[1]);
        if (reward.xp !== 0 || reward.srs === 'advance') {
          violations.push(`${name}: ${reward.xp} XP / ${reward.srs} (local ${local.status}, verdict ${detailed?.verdict ?? '—'}): "${sentence}"`);
        }
        if (detailed?.verified) violations.push(`${name}: result marked verified: "${sentence}"`);
      }
    }

    // D4 — the verified path must still be able to award XP.
    const target = 'library', sentence = 'I borrowed two books from the library yesterday.';
    const local  = analyzeSentenceLocal({ targetWord: target, sentence });
    const modelOutput = JSON.stringify({
      status: 'perfect', usedTargetWord: true, targetWordMode: 'exact',
      score: 96, grammarScore: 98, clarityScore: 95, naturalnessScore: 94, confidence: 'high',
      shortFeedbackTr: 'Doğru ve doğal bir cümle.', correctedSentence: null, naturalAlternative: null,
      issues: [], tags: [],
    });
    const served = JSON.parse(JSON.stringify(backendNormalize(modelOutput, toLocalAnalysisSummary(local) as Parameters<typeof backendNormalize>[1], target, null)));
    const verified = clientNormalize(served);
    const verifiedReward = decideSentenceReward(local, verified);
    if (!verified.verified || verified.verdict !== 'PERFECT' || verifiedReward.xp !== 10 || verifiedReward.srs !== 'advance') {
      violations.push(`D4 verified model response did not earn XP (verified=${verified.verified}, verdict=${verified.verdict}, xp=${verifiedReward.xp})`);
    }
    const { verified: _dropped, ...stale } = served;
    const staleReward = decideSentenceReward(local, clientNormalize(stale));
    if (staleReward.xp !== 0) violations.push('D4 response without `verified` (older backend) earned XP');
  } finally {
    globalThis.fetch = realFetch;
  }

  const dCount = violations.length - before;
  console.log(`\n${BOLD}D. XP without a real AI evaluation (${sentences.length} sentences × quota / backend fallback / client fallback)${RESET}`);
  console.log(`   ${dCount === 0 ? GREEN + 'no XP on any unverified path; verified path awards XP' : RED + dCount + ' violation(s)'}${RESET}`);
}

// ─── Verdict ──────────────────────────────────────────────────────────────────

sectionD().then(() => {
  console.log('');
  if (violations.length > 0) {
    console.log(`${RED}${BOLD}FAIL — ${violations.length} violation(s):${RESET}`);
    for (const v of violations.slice(0, 40)) console.log(`  ${RED}✗ ${v}${RESET}`);
    if (violations.length > 40) console.log(`  ${DIM}… and ${violations.length - 40} more${RESET}`);
    process.exit(1);
  }
  console.log(`${GREEN}${BOLD}PASS${RESET}\n`);
}).catch(err => {
  console.error(err);
  process.exit(1);
});
