/**
 * grammar-corpus-test.ts
 *
 * Accuracy and safety gate for the Sentence Builder local grammar engine,
 * measured on real sentences rather than hand-picked rule cases.
 *
 * Production modules are imported, never copied:
 *   analyzeSentenceLocal / toLocalAnalysisSummary / assessCorrection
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
 * Section E — correction safety (P0-3: no wrong correction is ever shown)
 *   E1b the sentence set (Section B): its authors' own fix in each note
 *   E1  gold set (scripts/fixtures/grammar-correction-set.json — 292 sentences
 *       with teacher-written minimal corrections, written blind to the rules):
 *       every correction the screen would show must be a gold correction; a
 *       correct sentence is never changed; at least MIN_GOLD_CORRECTIONS valid
 *       corrections are still offered (the gate may not pass by hiding all)
 *   E2  the audit's reproduced wrong corrections ("to buys", "doesn't knowing",
 *       "let it goes"…), the independent review's counter-examples (past
 *       narrative, questions, embedded questions, "avoided to answer"…), and
 *       the exact corrections expected instead; wrong "Doğrusu" fix hints too
 *   E3  panel display: AI / LanguageTool corrections, the natural alternative
 *       and example sentences, from verified and unverified results
 *   E4  the real client chain, backend down: LanguageTool is off (Sprint 6.2) —
 *       no LanguageTool request even when one would answer, no LT correction
 *   E5  backend normalisation: an AI correction that drops the target word
 *   F   display copy (Sprint A package B): correction label by edit kind,
 *       quick-check wording, structural score line
 *
 * Exit code 1 on any violation.
 */

import * as path from 'path';
import * as fs from 'fs';
import {
  analyzeSentenceLocal,
  toLocalAnalysisSummary,
  assessCorrection,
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
import {
  decideCorrectionDisplay,
  classifyCorrectionEdit,
  correctionLabel,
  QUICK_CHECK_BADGE_TR,
  QUICK_CHECK_NO_ISSUE_TR,
  FREE_STRUCTURAL_SCORE_TR,
} from '../src/utils/correctionDisplay';
import { vocabulary } from '../src/data/vocabulary';

const MAX_CORPUS_PARTIAL_RATE = 0.03;
/** Valid corrections offered on the gold set when this gate was written (33). */
const MIN_GOLD_CORRECTIONS = 33;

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
  const shown = (c: string | undefined) => !!c && assessCorrection(sentence, c, targetWord, 'local').safe;
  if (r.suspicions.length > 0 && shown(r.correctedSentence)) {
    violations.push(`C5 ${tag} correction shown with an open suspicion: "${sentence}" → "${r.correctedSentence}"`);
  }
  if (spellingOnly && shown(r.correctedSentence) && r.correctedSentence) {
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

// ─── Section E — correction safety ────────────────────────────────────────────

interface GoldItem { id: string; targetWord: string; sentence: string; kind: 'single_error' | 'multi_error' | 'correct'; gold: string[] }
const normalize = (s: string) => s.toLowerCase().replace(/[‘’]/g, "'").replace(/[.!?]+\s*$/, '').replace(/\s+/g, ' ').trim();

async function sectionE(): Promise<void> {
  const before = violations.length;
  const local = (targetWord: string, sentence: string) => analyzeSentenceLocal({ targetWord, sentence });

  // E1 — gold set
  const gold: GoldItem[] = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'grammar-correction-set.json'), 'utf8'));
  let goldShown = 0;
  for (const g of gold) {
    const r = local(g.targetWord, g.sentence);
    const shown = decideCorrectionDisplay({ sentence: g.sentence, targetWord: g.targetWord, local: r, detailed: null }).localCorrected;
    if (!shown) continue;
    if (g.kind === 'correct') {
      if (normalize(shown) !== normalize(g.sentence)) violations.push(`E1 [${g.id}] correct sentence changed: "${g.sentence}" → "${shown}"`);
    } else if (g.gold.some(x => normalize(x) === normalize(shown))) {
      goldShown++;
    } else {
      violations.push(`E1 [${g.id}] wrong correction shown: "${g.sentence}" → "${shown}"`);
    }
  }
  if (goldShown < MIN_GOLD_CORRECTIONS) violations.push(`E1 only ${goldShown} valid corrections offered (minimum ${MIN_GOLD_CORRECTIONS}) — gate too strict`);

  // E1b — sentence set: its authors wrote the expected fix in the note
  // ("Corrected: …" or "'live' -> 'lives'").  A shown correction must match it;
  // a correct sentence is never changed.
  for (const it of items) {
    const r = local(it.targetWord, it.sentence);
    const shown = decideCorrectionDisplay({ sentence: it.sentence, targetWord: it.targetWord, local: r, detailed: null }).localCorrected;
    if (!shown || it.label === 'spelling_only') continue;            // spelling corrections: checked by C4
    if (it.label === 'correct') {
      if (normalize(shown) !== normalize(it.sentence)) violations.push(`E1b [${it.id}] correct sentence changed: "${it.sentence}" → "${shown}"`);
      continue;
    }
    const full  = /Corrected:\s*(.+?)\s*(?:$|\()/.exec(it.note);
    const arrow = /['"]([^'"]+)['"]\s*(?:->|→)\s*['"]([^'"]+)['"]/.exec(it.note);
    if (full ? normalize(shown) !== normalize(full[1])
             : arrow && !arrow[2].includes('...') && !arrow[2].includes('…') && !shown.toLowerCase().includes(arrow[2].toLowerCase())) {
      violations.push(`E1b [${it.id}] correction differs from the author's fix: "${it.sentence}" → "${shown}" (note: ${it.note.slice(0, 90)})`);
    }
  }

  // E2 — audit repros: [target, sentence, expected correction | null = none, forbidden substring]
  const repros: Array<[string, string, string | null | undefined, string | null]> = [
    ['technology', 'Yesterday I go to the shop to buy new technology for my office.', null,                                         'to buys'],
    ['technology', 'Yesterday my brother buy a technology and he don\'t knowing use it.', null,                                     'knowing'],
    ['work',       'She want to make it work again.',                                  'She wants to make it work again.',           'it works'],
    ['go',         'He want to let it go.',                                            'He wants to let it go.',                     'it goes'],
    ['break',      'She say she heard it break last night.',                           undefined,                                    'it breaks'],
    ['phone',      'He use his phone to call her every day.',                          'He uses his phone to call her every day.',   'to calls'],
    ['work',       'She take the bus to work every morning.',                          'She takes the bus to work every morning.',   'to works'],
    ['buy',        'My sister want to buy a new car.',                                 'My sister wants to buy a new car.',          'to buys'],
    ['provide',    'What she provide for the team?',                                   null,                                         'provides'],
    ['hotel',      'My sister and her husband run a small hotel.',                     null,                                         'runs'],
    // Independent review (adversarial): no whole-sentence fix, no wrong hint.
    ['avoid',      'She avoided to answer my question.',                               null,                                         'avoided answer'],
    ['affect',     'The new law had a big affect on small businesses.',                null,                                         'affect small'],
    ['train',      'The train leave ten minutes late this morning.',                   null,                                         'leaves'],
    ['music',      'What kind of music she like?',                                     null,                                         'likes'],
    ['money',      'How much money he want?',                                          null,                                         'wants'],
    ['know',       'Do you know what he want?',                                        null,                                         'does he'],
    ['happen',     'What it happen?',                                                  null,                                         'does it'],
    ['party',      'Why she leave the party early that night?',                        null,                                         'does she'],
    ['doctor',     'Yesterday she go to the doctor because she felt sick.',            null,                                         'goes'],
    ['cinema',     'Last weekend my friends and I goes to the cinema and watch a film.', null,                                       'Doğrusu'],
    ['call',       'She call me last night and asked about you.',                      null,                                         'calls'],
    ['live',       'Do you know where she live?',                                      null,                                         'does she'],
    ['technology', 'Yesterday my brother buy a technology and he don\'t knowing use it.', null,                                    'Doğrusu'],
    ['coffee',     'She never drink coffee after six in the evening.',                 'She never drinks coffee after six in the evening.', null],
    ['swim',       'He enjoys to swim in the sea.',                                    'He enjoys swimming in the sea.',             null],
    ['book',       'Wich book do you like?',                                           'Which book do you like?',                    null],
    ['homework',   'My teacher gave us many homeworks this week.',                     null,                                         'many homework'],
    ['doctor',     'She is married with a doctor.',                                    null,                                         'married a'],
  ];
  for (const [w, sentence, expected, forbidden] of repros) {
    const r = local(w, sentence);
    const shown = decideCorrectionDisplay({ sentence, targetWord: w, local: r, detailed: null }).localCorrected;
    if (expected !== undefined && shown !== expected) violations.push(`E2 "${sentence}" → shown ${JSON.stringify(shown)}, expected ${JSON.stringify(expected)}`);
    const text = `${shown ?? ''} ${r.feedbackTr}`;
    if (forbidden && text.includes(forbidden)) violations.push(`E2 "${sentence}" → wrong form "${forbidden}" offered: ${text}`);
  }
  if (local('hotel', 'My sister and her husband run a small hotel.').status === 'fail') {
    violations.push('E2 compound subject "My sister and her husband run" rejected');
  }
  if (local('report', 'My boss or his assistant want the report.').status !== 'fail') {
    violations.push('E2 "My boss or his assistant want" no longer rejected (with "or" the verb agrees with the nearest subject)');
  }

  // E3 — panel display from detailed results
  const base = {
    verdict: 'FLAWED' as const, correctedSentence: null, naturalAlternative: null, exampleSentences: null,
    correctionSource: null as 'ai' | 'languagetool' | null,
  };
  const s3 = 'She take the bus to work every morning.';
  const l3 = local('work', s3);
  const panel = (d: Partial<typeof base> & { verified: boolean }) =>
    decideCorrectionDisplay({ sentence: s3, targetWord: 'work', wordExample: 'I walk to work every day.', local: l3, detailed: { ...base, ...d } as never });
  const ai = { verified: true, correctionSource: 'ai' as const };
  const e3: Array<[string, boolean]> = [
    ['panel does not repeat the local card',     panel({ ...ai, correctedSentence: 'She takes the bus to work every morning.' }).panelCorrected === null],
    ['AI "to works" hidden',                     panel({ ...ai, correctedSentence: 'She takes the bus to works every morning.' }).panelCorrected === null],
    ['AI correction dropping the target hidden', panel({ ...ai, correctedSentence: 'She takes the bus to school every morning.' }).panelCorrected === null],
    ['AI correction flipping negation hidden',   panel({ ...ai, correctedSentence: "She doesn't take the bus to work every morning." }).panelCorrected === null],

    ['unverified LT rewrite hidden',             panel({ verified: false, correctedSentence: 'Every morning she rides a bus to work.' }).panelCorrected === null],
    ['verified LT-sourced rewrite gets strict rules', panel({ verified: true, correctionSource: 'languagetool', correctedSentence: 'Every morning she takes a bus to work.' }).panelCorrected === null],
    ['source missing → strict rules',            panel({ verified: true, correctedSentence: 'Every morning she takes a bus to work.' }).panelCorrected === null],
    ['alternative hidden when unverified',       panel({ verified: false, naturalAlternative: 'Every morning she takes the bus to work.' }).alternative === null],
    ['alternative shown when verified',          panel({ verified: true,  naturalAlternative: 'Every morning she takes the bus to work.' }).alternative !== null],
    ['broken alternative hidden',                panel({ verified: true,  naturalAlternative: 'Every morning she take the bus to works.' }).alternative === null],
    ['no example next to a correction',          panel({ verified: true, correctedSentence: 'She takes the bus to work every morning.' }).examples.length === 0],
  ];
  // Panel corrections where the local card shows none (local passed the sentence).
  const s3c = 'He can borrows my bike tomorrow.';
  const l3c = local('bike', s3c);
  const panelC = (d: Partial<typeof base> & { verified: boolean }) =>
    decideCorrectionDisplay({ sentence: s3c, targetWord: 'bike', local: l3c, detailed: { ...base, ...d } as never });
  e3.push(
    ['verified AI correction shown',             panelC({ ...ai, correctedSentence: 'He can borrow my bike tomorrow.' }).panelCorrected === 'He can borrow my bike tomorrow.'],
    ['unverified LT minimal fix shown',          panelC({ verified: false, correctedSentence: 'He can borrow my bike tomorrow.' }).panelCorrected === 'He can borrow my bike tomorrow.'],
  );
  // Examples: a multi-clause sentence has no safe local correction.
  const s3b = 'She take the bus to work and she love it.';
  const l3b = local('work', s3b);
  const panelB = (d: Partial<typeof base> & { verified: boolean }) =>
    decideCorrectionDisplay({ sentence: s3b, targetWord: 'work', wordExample: 'I walk to work every day.', local: l3b, detailed: { ...base, ...d } as never });
  e3.push(
    ['no local correction for a multi-clause sentence', decideCorrectionDisplay({ sentence: s3b, targetWord: 'work', local: l3b, detailed: null }).localCorrected === null],
    ['broken AI example filtered',               JSON.stringify(panelB({ ...ai, exampleSentences: ['He go to work by bus.', 'We drive to work together.'] }).examples) === JSON.stringify(['We drive to work together.'])],
    ['vocabulary example when nothing safe',     JSON.stringify(panelB({ verified: false }).examples) === JSON.stringify(['I walk to work every day.'])],
    ['unverified AI examples ignored',           JSON.stringify(panelB({ verified: false, exampleSentences: ['We drive to work together.'] }).examples) === JSON.stringify(['I walk to work every day.'])],
  );
  for (const [name, ok] of e3) if (!ok) violations.push(`E3 ${name}`);

  // E4 — real client chain: backend down.  Until Sprint 6.2 the client then
  // asked the public LanguageTool API and offered its fix; LanguageTool is now
  // off, so a canned LanguageTool answer must never be requested or offered.
  const realFetch = globalThis.fetch;
  let ltRequests = 0;
  const ltReply = (sentence: string, from: string, to: string) => ({
    matches: [{ rule: { id: 'TEST_RULE', issueType: 'grammar', category: { id: 'GRAMMAR' } },
                offset: sentence.indexOf(from), length: from.length, replacements: [{ value: to }] }],
  });
  const runChain = async (sentence: string, w: string, from: string, to: string) => {
    globalThis.fetch = (async (url: unknown) => {
      if (String(url).includes('languagetool')) { ltRequests++; return { ok: true, json: async () => ltReply(sentence, from, to) } as unknown as Response; }
      throw new TypeError('offline (test)');
    }) as typeof fetch;
    try {
      const r = local(w, sentence);
      return await analyzeSentenceDetailed({ targetWord: w, sentence, localAnalysis: toLocalAnalysisSummary(r) });
    } finally {
      globalThis.fetch = realFetch;
    }
  };
  const good = await runChain('She take the bus to work every morning.', 'work', 'take', 'takes');
  if (good.correctedSentence !== null) violations.push(`E4 a LanguageTool fix was offered although LanguageTool is off: ${good.correctedSentence}`);
  const bad = await runChain('She take the bus to work every morning.', 'work', 'work', 'works');
  if (bad.correctedSentence !== null) violations.push(`E4 LanguageTool "to works" offered: ${bad.correctedSentence}`);
  if (ltRequests !== 0) violations.push(`E4 the offline client chain sent ${ltRequests} LanguageTool request(s)`);

  // E5 — backend: a high-confidence AI correction that drops the target word.
  const s5 = 'My sister want to buy a new car.';
  const model = (corrected: string) => JSON.stringify({
    status: 'partial', usedTargetWord: true, targetWordMode: 'exact', score: 60, grammarScore: 50,
    clarityScore: 80, naturalnessScore: 80, confidence: 'high', shortFeedbackTr: 'Özne-fiil uyumu hatası.',
    correctedSentence: corrected, naturalAlternative: null,
    issues: [{ type: 'grammar', severity: 'error', messageTr: '"want" → "wants"' }], tags: [],
  });
  const summary5 = toLocalAnalysisSummary(local('buy', s5)) as Parameters<typeof backendNormalize>[1];
  if (backendNormalize(model('My sister wants to purchase a new car.'), summary5, 'buy', null).correctedSentence !== null) {
    violations.push('E5 backend kept an AI correction that drops the target word');
  }
  if (backendNormalize(model('My sister wants to buy a new car.'), summary5, 'buy', null).correctedSentence !== 'My sister wants to buy a new car.') {
    violations.push('E5 backend dropped a valid high-confidence AI correction');
  }

  // LanguageTool flagged a second span the AI correction leaves unchanged → suppressed.
  const s5b = 'I am agree with you on the plan for tomorow.';
  const lt5 = {
    matches: [{ ruleId: 'TEST', categoryId: 'GRAMMAR', issueType: 'grammar', offset: s5b.indexOf('on the plan'), length: 'on the plan'.length,
                suggestions: ['about the plan'], feedbackTr: 'Edat hatası.', isStructural: true }],
    hasStructuralError: true, hasSpellingError: false, correctedSentence: null,
  } as unknown as Parameters<typeof backendNormalize>[3];
  const model5b = JSON.stringify({
    status: 'partial', usedTargetWord: true, targetWordMode: 'exact', score: 60, grammarScore: 50,
    clarityScore: 80, naturalnessScore: 80, confidence: 'high', shortFeedbackTr: 'be + agree hatası.',
    correctedSentence: 'I agree with you on the plan for tomorrow.', naturalAlternative: null,
    issues: [{ type: 'grammar', severity: 'error', messageTr: '"am agree" → "agree"' }], tags: [],
  });
  const summary5b = toLocalAnalysisSummary(local('agree', s5b)) as Parameters<typeof backendNormalize>[1];
  if (backendNormalize(model5b, summary5b, 'agree', lt5, s5b).correctedSentence !== null) {
    violations.push('E5 backend kept an AI correction that leaves a LanguageTool-flagged span unfixed');
  }
  const served5 = backendNormalize(model('My sister wants to buy a new car.'), summary5, 'buy', null, s5);
  if (served5.correctionSource !== 'ai') violations.push(`E5 backend correctionSource ${served5.correctionSource}, expected 'ai'`);

  const eCount = violations.length - before;
  console.log(`\n${BOLD}E. Correction safety (gold set ${gold.length}, audit repros, panel, client LT chain, backend)${RESET}`);
  console.log(`   valid corrections offered on the gold set: ${goldShown}`);
  console.log(`   ${eCount === 0 ? GREEN + 'no wrong correction shown' : RED + eCount + ' violation(s)'}${RESET}`);
}

// ─── Section F — display copy ─────────────────────────────────────────────────

async function sectionF(): Promise<void> {
  const before = violations.length;
  const kinds: Array<[string, string, 'cosmetic' | 'spelling' | 'structural']> = [
    ['i like cats', 'I like cats.', 'cosmetic'],
    ['I like cats', 'I like cats.', 'cosmetic'],
    ['  I   like cats .', 'I like cats.', 'cosmetic'],
    ['Yes I do', 'Yes, I do.', 'cosmetic'],
    ['I recieve mail every day.', 'I receive mail every day.', 'spelling'],
    ['i recieve mail', 'I receive mail.', 'spelling'],
    ['She dont like it.', "She don't like it.", 'spelling'],
    ['She go to school.', 'She goes to school.', 'structural'],
    ['I walk to work.', 'I walks to work.', 'structural'],
    ['I eat apple.', 'I eat an apple.', 'structural'],
    ['I am agree with you.', 'I agree with you.', 'structural'],
    ['Cats like I.', 'I like cats.', 'structural'],
    ['she go home', 'She goes home.', 'structural'],
    ['teh cat sleeps', 'The cat sleeps.', 'structural'],
    ['I recieve mail and go.', 'I receive mail and goes.', 'structural'],
    // A tense / irregular form change is grammar, in either direction.
    ['I write a letter yesterday.', 'I wrote a letter yesterday.', 'structural'],
    ['I wrote every day.', 'I write every day.', 'structural'],
    ["She didn't came back.", "She didn't come back.", 'structural'],
    ['I make a cake yesterday.', 'I made a cake yesterday.', 'structural'],
    ['He fall down yesterday.', 'He fell down yesterday.', 'structural'],
    ['I find my keys yesterday.', 'I found my keys yesterday.', 'structural'],
    ['I have wrote it.', 'I have written it.', 'structural'],
    ['This box is heavier.', 'This box is heavy.', 'structural'],
    ['He runs quick.', 'He runs quickly.', 'structural'],
    // Confusable words are a word choice, not a spelling slip.
    ['She is taller then me.', 'She is taller than me.', 'structural'],
    ['Their is a cat.', 'There is a cat.', 'structural'],
    ['Your welcome.', "You're welcome.", 'structural'],
    ['Its raining.', "It's raining.", 'structural'],
    ['I am to tired.', 'I am too tired.', 'structural'],
    ['Dont loose your keys.', "Don't lose your keys.", 'structural'],
    // True typos stay spelling, including typos of irregular forms.
    ['The view is beautifull.', 'The view is beautiful.', 'spelling'],
    ['He is my best freind.', 'He is my best friend.', 'spelling'],
    ['See you tommorow.', 'See you tomorrow.', 'spelling'],
    ['I have writen it.', 'I have written it.', 'spelling'],
    ['She has a lovly smile.', 'She has a lovely smile.', 'spelling'],
  ];
  for (const [a, b, want] of kinds) {
    const got = classifyCorrectionEdit(a, b);
    if (got !== want) violations.push(`F1 "${a}" → "${b}" classified ${got}, expected ${want}`);
  }
  const lab = (a: string, b: string) => correctionLabel(a, b);
  if (lab('i like cats', 'I like cats.') !== 'Yazım düzeni (büyük harf / noktalama):') violations.push('F2 cosmetic label');
  if (lab('I recieve mail.', 'I receive mail.') !== 'Yazım düzeltmesi:') violations.push('F2 spelling label');
  if (lab('She go home.', 'She goes home.') !== 'Düzeltilmiş hali:') violations.push('F2 structural label');
  for (const [a, b, k] of kinds) {
    if (k !== 'structural' && /Düzeltilmiş hali/.test(lab(a, b))) violations.push(`F2 "Düzeltilmiş hali" on a ${k} edit: "${a}"`);
  }

  // An example sentence is never a correction of the learner's sentence.
  const exampleCases: Array<[string, string, string]> = [
    ['I am support the team.', 'support', 'We support our local team.'],
    ['The price is increase every year.', 'increase', 'Prices increase every year.'],
  ];
  for (const [sentence, targetWord, wordExample] of exampleCases) {
    const r = analyzeSentenceLocal({ targetWord, sentence });
    const d = decideCorrectionDisplay({ sentence, targetWord, wordExample, local: r, detailed: null });
    if (d.examples.length > 0 && (d.localCorrected || d.panelCorrected)) {
      violations.push(`F3 examples shown together with a correction: "${sentence}"`);
    }
  }

  if (!/anlamı değerlendiremez/.test(QUICK_CHECK_NO_ISSUE_TR) || !/kendin kontrol et/.test(QUICK_CHECK_NO_ISSUE_TR)) {
    violations.push('F4 quick-check body must say it cannot judge meaning');
  }
  if (QUICK_CHECK_BADGE_TR !== 'HIZLI DİLBİLGİSİ KONTROLÜ') violations.push('F4 quick-check badge');
  if (/ayrıntılı analiz/i.test(FREE_STRUCTURAL_SCORE_TR) || !/^0 puan/.test(FREE_STRUCTURAL_SCORE_TR)) {
    violations.push('F5 structural score line must be 0 points and must not point to the detailed analysis');
  }

  // The screen (react-native, not importable here) must use them.
  const screen = fs.readFileSync(path.join(__dirname, '../src/screens/SentenceBuilderScreen.tsx'), 'utf8');
  if (/Düzeltilmiş hali:|Küçük düzeltme:/.test(screen)) violations.push('F6 screen still hard-codes a correction label');
  if (!/correctionLabel\(/.test(screen)) violations.push('F6 screen does not use correctionLabel');
  if (!/QUICK_CHECK_BADGE_TR/.test(screen) || !/QUICK_CHECK_NO_ISSUE_TR/.test(screen)) violations.push('F6 screen does not use the quick-check copy');
  if (!/FREE_STRUCTURAL_SCORE_TR/.test(screen)) violations.push('F6 screen does not use the structural score line');
  if (/dilbilgisi hatası\$\{freePointsRule\}|kullanılmadı\$\{freePointsRule\}/.test(screen)) {
    violations.push('F6 a fail score line still defers to the detailed analysis');
  }

  const fCount = violations.length - before;
  console.log(`\n${BOLD}F. Display copy (edit-kind labels ${kinds.length}, quick check, score line)${RESET}`);
  console.log(`   ${fCount === 0 ? GREEN + 'no violations' : RED + fCount + ' violation(s)'}${RESET}`);
}

// ─── Verdict ──────────────────────────────────────────────────────────────────

sectionD().then(sectionE).then(sectionF).then(() => {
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
