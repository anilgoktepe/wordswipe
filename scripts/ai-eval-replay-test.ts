/**
 * scripts/ai-eval-replay-test.ts — AI evaluation regression gate.  No paid calls.
 *
 *   npm run test:ai
 *
 * Parts:
 *
 *   U — normalizer units: model-output defects seen in REAL responses
 *       (empty messageTr, a 'partial' status with no issue, the same error
 *       reported twice, a correct correction hidden by a false have + bare
 *       verb match).
 *   L — LanguageTool's 'misspelling' type read as spelling (a recorded real
 *       response), in the backend and the client service.
 *   F — a failed AI evaluation is never worded as praise.
 *   P — prompt and timeout invariants: the prompt must not teach the model
 *       to open a JSON string with a double quote (the trigger of the empty
 *       messageTr / broken JSON defects), and the server must finish before
 *       the client gives up.
 *   R — replay: real gpt-4o-mini / gpt-6-luna responses and the real
 *       LanguageTool responses recorded by scripts/ai-eval-live.ts
 *       (scripts/fixtures/ai-eval-recordings.json) are served by fake
 *       OpenAI / LanguageTool servers to the REAL server.ts, and the result
 *       goes through the real client chain.  Each recording pins the final
 *       outcome the learner sees: verdict, verified, XP, correction shown.
 *       The request sent to the model is checked too (default gpt-6-luna).
 *       LanguageTool here is RECORDED real output, never invented; a request
 *       for text that was not recorded fails the gate.
 *       Detailed analysis is Premium-only: the server stays in strict
 *       production mode and each request carries the token of its own seeded
 *       subscription (support/paidAiTestKit.ts → seededPremium), so
 *       no recording is answered from another one's duplicate-request cache.
 *
 * Needs the react-native shim (see package.json).
 */

import * as fs    from 'fs';
import * as http  from 'http';
import * as net   from 'net';
import * as os    from 'os';
import * as path  from 'path';
import { spawn, type ChildProcess } from 'child_process';
import { normalizeDetailedAnalysisResult, buildFallbackResult } from '../backend/ai/normalizeDetailedAnalysisResult';
import { SENTENCE_ANALYSIS_SYSTEM_PROMPT } from '../backend/ai/prompts/sentenceAnalysisPrompt';
import { MODEL_TIMEOUT_MS }                from '../backend/ai/analyzeSentenceWithModel';
import {
  LT_TIMEOUT_MS, callLanguageTool, isLanguageToolEnabled, resolveLanguageToolUrl, parseLanguageToolResponse,
} from '../backend/ai/languageToolService';
import {
  callLanguageTool as callLanguageToolClient, parseLanguageToolResponse as parseLanguageToolResponseClient,
} from '../src/services/languageToolService';
import type { LTResult }                   from '../backend/ai/languageToolService';
import type { LocalAnalysisSummary }       from '../backend/types';
import { decideSentenceReward }            from '../src/utils/sentenceReward';
import { prepare, finalOutcome, CLIENT_TIMEOUT_MS } from './support/ai-eval-chain';
import { seededPremium, type SeededPremium } from './support/paidAiTestKit';

const ROOT = path.resolve(__dirname, '..');
const TSX  = path.join(ROOT, 'node_modules', '.bin', 'tsx');

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail = ''): void {
  if (ok) { passed++; console.log(`  ✓ ${name}`); }
  else    { failed++; console.log(`  ✗ ${name}${detail ? `\n      ${detail}` : ''}`); }
}

// ─── U — normalizer units ─────────────────────────────────────────────────────

const CLEAN_LOCAL: LocalAnalysisSummary = {
  status: 'perfect', usedTargetWord: true, targetWordMode: 'exact', score: 100, confidence: 'high', issues: [],
};
const cleanLt = (sentence: string): LTResult => ({ matches: [], hasStructuralError: false, hasSpellingError: false, correctedSentence: sentence });

function model(over: Record<string, unknown>): Record<string, unknown> {
  return {
    status: 'perfect', usedTargetWord: true, targetWordMode: 'exact',
    score: 95, grammarScore: 100, clarityScore: 90, naturalnessScore: 90, confidence: 'high',
    shortFeedbackTr: 'Cümlen doğru.', correctedSentence: null, naturalAlternative: null,
    issues: [], tags: [], ...over,
  };
}
const norm = (raw: unknown, sentence: string, target: string, local = CLEAN_LOCAL) =>
  normalizeDetailedAnalysisResult(raw, local, target, cleanLt(sentence), sentence);

function unitTests(): void {
  console.log('\nU — normalizer: real model-output defects');

  // U1 — d08 / d15 in the baseline: an error with an empty explanation was
  // dropped, the issue list ended up empty and the verdict PERFECT (10 XP).
  {
    const s = 'Yesterday my friends and me goes to the cinema and watch a film.';
    const r = norm(model({
      status: 'partial', grammarScore: 40, score: 60,
      issues: [{ type: 'grammar', subtype: 'subject-verb-agreement', severity: 'error', span: 'me goes', messageTr: '' }],
    }), s, 'film');
    check('U1 error issue with an empty messageTr still makes the sentence FLAWED', r.verdict === 'FLAWED', `verdict=${r.verdict}`);
    check('U1 the kept issue carries a Turkish explanation naming the span',
      r.issues.some(i => i.severity === 'error' && i.messageTr.includes('me goes')), JSON.stringify(r.issues));
    check('U1 no XP', decideSentenceReward({ status: 'perfect' }, r).xp === 0);
  }

  // U2 — a typo with an empty explanation stays a surface issue (ACCEPTABLE).
  {
    const s = 'We had a wonderfull time.';
    const r = norm(model({
      status: 'partial', grammarScore: 50,
      issues: [{ type: 'spelling', subtype: 'spelling-error', severity: 'error', span: 'wonderfull', messageTr: '' }],
    }), s, 'time');
    check('U2 empty-message typo → ACCEPTABLE, not FLAWED or PERFECT', r.verdict === 'ACCEPTABLE', `verdict=${r.verdict}`);
  }

  // U3 — the model says something is wrong but names nothing.  Neither a
  // success nor an explainable error: an unverified result, no XP.
  {
    const s = 'Every morning I read a cup of coffee before work.';
    const r = norm(model({ status: 'partial', grammarScore: 50, score: 62, issues: [] }), s, 'coffee');
    check("U3 status 'partial' with no issue → unverified, never PERFECT", r.verified === false && decideSentenceReward({ status: 'perfect' }, r).xp === 0,
      `verdict=${r.verdict} verified=${r.verified}`);
  }
  {
    // A correct but unnatural sentence: the prompt asks for a suggestion, and
    // 'partial' + suggestion-only is how the model marks it.  Still a success.
    const s = 'My brother is a person who is very kind to everyone.';
    const r = norm(model({ status: 'partial', grammarScore: 90, issues: [
      { type: 'style', subtype: 'naturalness', severity: 'suggestion', span: 'a person who is', messageTr: "'is a person who is very kind' yerine 'is very kind' daha doğal olabilir." },
    ] }), s, 'kind');
    check("U3 control: 'partial' + naturalness suggestion only stays a verified PERFECT", r.verdict === 'PERFECT' && r.verified === true, `verdict=${r.verdict} verified=${r.verified}`);
  }
  {
    const s = 'She chose the red dress.';
    const r = norm(model({}), s, 'choose');
    check('U3 control: a consistent perfect response stays a verified PERFECT', r.verdict === 'PERFECT' && r.verified === true);
    const t = norm(model({ status: 'partial', grammarScore: 50,
      issues: [{ type: 'spelling', severity: 'error', span: 'chosee', messageTr: "'chosee' yanlış yazılmış — doğrusu 'chose'." }] }), 'She chosee the dress.', 'choose');
    check('U3 control: partial with a typo issue stays a verified ACCEPTABLE', t.verdict === 'ACCEPTABLE' && t.verified === true, `verdict=${t.verdict}`);
  }

  // U4 — the same error reported twice with nested spans is shown once.
  {
    const s = 'Yesterday my friends and me goes to the cinema.';
    const r = norm(model({ status: 'partial', grammarScore: 40, issues: [
      { type: 'grammar', subtype: 'subject-verb-agreement', severity: 'error', span: 'me goes', messageTr: "'me goes' hatalı — doğrusu 'I went'." },
      { type: 'grammar', subtype: 'subject-verb-agreement', severity: 'error', span: 'goes',    messageTr: "'goes' hatalı — özne çoğul." },
    ] }), s, 'cinema');
    check('U4 nested-span duplicates of one error → one issue', r.issues.filter(i => i.subtype === 'subject-verb-agreement').length === 1, JSON.stringify(r.issues));
    const t = norm(model({ status: 'partial', grammarScore: 40, issues: [
      { type: 'grammar', subtype: 'pronoun-case',           severity: 'error', span: 'me',   messageTr: "'me' hatalı — özne olarak 'I' kullanılır." },
      { type: 'grammar', subtype: 'subject-verb-agreement', severity: 'error', span: 'goes', messageTr: "'goes' hatalı — doğrusu 'went'." },
    ] }), s, 'cinema');
    check('U4 control: two different errors stay two issues', t.issues.length === 2, JSON.stringify(t.issues));
  }

  // U5 — "had a wonderful time" is not have + bare verb (d05: the AI's correct
  // fix was hidden).  The real have + bare verb pattern is still refused.
  {
    const s = 'We visited our grandparents last weekend and had a wonderfull time.';
    const c = 'We visited our grandparents last weekend and had a wonderful time.';
    const r = norm(model({ status: 'partial', grammarScore: 50, correctedSentence: c,
      issues: [{ type: 'spelling', severity: 'error', span: 'wonderfull', messageTr: "'wonderfull' yanlış yazılmış — doğrusu 'wonderful'." }] }), s, 'weekend');
    check('U5 have + determiner is not have + bare verb: the correct fix is kept', r.correctedSentence === c, `corrected=${r.correctedSentence}`);
    const bad = norm(model({ status: 'partial', grammarScore: 40, correctedSentence: 'I have increase the budget.',
      issues: [{ type: 'grammar', severity: 'error', span: 'increased', messageTr: "'increased' hatalı." }] }), 'I have increased budget.', 'budget');
    check('U5 control: a correction with have + bare verb is still refused', bad.correctedSentence === null);
  }

  // U6 — the trust-gate softener understands the single-quote style the
  // prompt now asks for.
  {
    const s = 'I am tired from waiting all day.';
    const local: LocalAnalysisSummary = { ...CLEAN_LOCAL };
    const r = normalizeDetailedAnalysisResult(model({ grammarScore: 80, issues: [
      { type: 'preposition', severity: 'error', span: 'tired from', messageTr: "'tired from' hatalı — doğrusu 'tired of'." },
    ] }), local, 'tired', cleanLt(s), s);
    check('U6 downgraded single-quoted message is softened', r.issues.some(i => i.severity === 'suggestion' && i.messageTr.includes('daha doğal olabilir')),
      JSON.stringify(r.issues));
  }

  // U7 — d08 (post-tuning run): a FLAWED sentence came back with a
  // naturalAlternative wrapped in Turkish ("'…' daha doğal olabilir.").  An
  // alternative skips the correction gates, so on an erroneous sentence it is
  // an unchecked correction; and it must be an English sentence.
  {
    const s = 'Every morning I read a cup of coffee before work.';
    const r = norm(model({ status: 'partial', grammarScore: 50,
      naturalAlternative: "'Every morning I drink a cup of coffee before work.' daha doğal olabilir.",
      issues: [{ type: 'vocabulary', subtype: 'word-choice', severity: 'error', span: 'read', messageTr: "'read' yerine 'drink' kullanılmalı — kahve içilir." }] }), s, 'coffee');
    check('U7 no naturalAlternative on a FLAWED sentence', r.verdict === 'FLAWED' && r.naturalAlternative === null, `alt=${r.naturalAlternative}`);
    const t = norm(model({ naturalAlternative: "'My brother is very kind to everyone.' daha doğal olabilir.",
      issues: [{ type: 'style', severity: 'suggestion', span: 'a person who is', messageTr: "'a person who is' gereksiz olabilir." }] }),
      'My brother is a person who is very kind to everyone.', 'kind');
    check('U7 an alternative that is not plain English is dropped', t.naturalAlternative === null, `alt=${t.naturalAlternative}`);
    const u = norm(model({ naturalAlternative: 'My brother is very kind to everyone.',
      issues: [{ type: 'style', severity: 'suggestion', span: 'a person who is', messageTr: "'a person who is' gereksiz olabilir." }] }),
      'My brother is a person who is very kind to everyone.', 'kind');
    check('U7 control: a plain English alternative on a correct sentence is kept', u.naturalAlternative === 'My brother is very kind to everyone.');
  }

  // U8 / U9 — d13, d14: LanguageTool's GENERIC message ("Dilbilgisi hatası
  // tespit edildi.") replaced the model's specific heading and was listed as a
  // second issue next to the model's explanation of the same span.
  {
    const s = 'Our plans for tomorrow depend of the weather.';
    const lt: LTResult = {
      matches: [{ ruleId: 'DEPEND_ON', categoryId: 'GRAMMAR', issueType: 'grammar', offset: 23, length: 9,
                  suggestions: ['depend on'], feedbackTr: 'Dilbilgisi hatası tespit edildi.', isStructural: true }],
      hasStructuralError: true, hasSpellingError: false, correctedSentence: 'Our plans for tomorrow depend on the weather.',
    };
    const ai = model({ status: 'partial', grammarScore: 50, shortFeedbackTr: "'depend of' hatalı — doğrusu 'depend on'.",
      issues: [{ type: 'preposition', subtype: 'wrong-preposition', severity: 'error', span: 'depend of', messageTr: "'depend of' hatalı — doğrusu 'depend on'." }] });
    const r = normalizeDetailedAnalysisResult(ai, CLEAN_LOCAL, 'weather', lt, s);
    check('U8 a generic LanguageTool message does not replace the specific heading', r.shortFeedbackTr === "'depend of' hatalı — doğrusu 'depend on'.", r.shortFeedbackTr);
    check('U9 the generic LanguageTool duplicate of the same span is not listed', r.issues.length === 1 && r.verdict === 'FLAWED', JSON.stringify(r.issues));
    const alone = normalizeDetailedAnalysisResult(model({ status: 'partial', grammarScore: 50, issues: [] }), CLEAN_LOCAL, 'weather', lt, s);
    check('U9 control: with no model issue on that span, LanguageTool\'s finding is still listed',
      alone.issues.some(i => i.messageTr === 'Dilbilgisi hatası tespit edildi.') && alone.verdict === 'FLAWED', JSON.stringify(alone.issues));
    const specific: LTResult = { ...lt, matches: [{ ...lt.matches[0], ruleId: 'HE_VERB_AGR', feedbackTr: "'he/she/it' ile fiil arasında uyumsuzluk." }] };
    const sp = normalizeDetailedAnalysisResult(ai, CLEAN_LOCAL, 'weather', specific, s);
    check('U8 control: a specific LanguageTool message still leads the heading', sp.shortFeedbackTr === "'he/she/it' ile fiil arasında uyumsuzluk.", sp.shortFeedbackTr);
  }

  // U10 — h05 (holdout, both models): the local engine and the model both
  // reported the same typo, in different quote styles and wording, and the
  // learner saw it twice.
  {
    const s = 'My father bought a new car becuase the old one was very slow.';
    const local: LocalAnalysisSummary = { ...CLEAN_LOCAL, status: 'partial', score: 80,
      issues: [{ type: 'spelling', severity: 'error', messageTr: '"becuase" yazım hatası — doğrusu "because".' }] };
    const r = normalizeDetailedAnalysisResult(model({ status: 'partial', grammarScore: 90,
      issues: [{ type: 'spelling', subtype: 'spelling-error', severity: 'error', span: 'becuase', messageTr: "'becuase' yanlış yazım — doğrusu 'because'." }] }),
      local, 'car', cleanLt(s), s);
    check('U10 one typo reported by two sources is listed once', r.issues.length === 1 && r.verdict === 'ACCEPTABLE', JSON.stringify(r.issues));
    const two = normalizeDetailedAnalysisResult(model({ status: 'partial', grammarScore: 90,
      issues: [{ type: 'spelling', severity: 'error', span: 'olde', messageTr: "'olde' yanlış yazım — doğrusu 'old'." }] }),
      local, 'car', cleanLt(s), s);
    check('U10 control: two different typos stay two issues', two.issues.length === 2, JSON.stringify(two.issues));
  }

  // U11 — review S1: nested-span dedup must compare whole words.  "he go"
  // is inside "she go" as text, but they are two different errors.
  {
    const s = 'Every day he go to work and she go to school.';
    const r = norm(model({ status: 'partial', grammarScore: 30, correctedSentence: 'Every day he goes to work and she goes to school.', issues: [
      { type: 'grammar', subtype: 'subject-verb-agreement', severity: 'error', span: 'she go', messageTr: "'she go' hatalı — doğrusu 'she goes'." },
      { type: 'grammar', subtype: 'subject-verb-agreement', severity: 'error', span: 'he go',  messageTr: "'he go' hatalı — doğrusu 'he goes'." },
    ] }), s, 'work');
    check('U11 two errors whose spans only share letters stay two issues', r.issues.length === 2, JSON.stringify(r.issues));
    check('U11 …so the 2+ errors gate still suppresses the correction', r.correctedSentence === null, `corrected=${r.correctedSentence}`);
  }

  // U12 — review S2: a typo note must not hide a structural LanguageTool
  // finding on the same span.
  {
    const s = 'He go to school every day.';
    const lt: LTResult = { matches: [{ ruleId: 'SOME_RULE', categoryId: 'GRAMMAR', issueType: 'grammar', offset: 3, length: 2,
      suggestions: ['goes'], feedbackTr: 'Dilbilgisi hatası tespit edildi.', isStructural: true }],
      hasStructuralError: true, hasSpellingError: false, correctedSentence: 'He goes to school every day.' };
    const r = normalizeDetailedAnalysisResult(model({ status: 'partial', grammarScore: 60,
      issues: [{ type: 'spelling', severity: 'error', span: 'go', messageTr: "'go' yanlış yazılmış." }] }), CLEAN_LOCAL, 'school', lt, s);
    check('U12 a structural LT finding is still listed next to an AI typo note', r.issues.some(i => i.type === 'grammar' && i.severity === 'error'), JSON.stringify(r.issues));
  }

  // U13 — review S3: when the model names no error, LanguageTool's message —
  // even the generic one — replaces the model's praise on a FLAWED result.
  {
    const s = 'He go to school every day.';
    const lt: LTResult = { matches: [{ ruleId: 'SOME_RULE', categoryId: 'GRAMMAR', issueType: 'grammar', offset: 3, length: 2,
      suggestions: ['goes'], feedbackTr: 'Dilbilgisi hatası tespit edildi.', isStructural: true }],
      hasStructuralError: true, hasSpellingError: false, correctedSentence: 'He goes to school every day.' };
    const r = normalizeDetailedAnalysisResult(model({ shortFeedbackTr: 'Harika! Cümlen doğru ve doğal.' }), CLEAN_LOCAL, 'school', lt, s);
    check('U13 no praise heading on a FLAWED verdict', r.verdict === 'FLAWED' && r.shortFeedbackTr === 'Dilbilgisi hatası tespit edildi.', `${r.verdict} / ${r.shortFeedbackTr}`);
  }

  // U14 — review N4: have + adverb / quantifier + bare verb is still have +
  // bare verb.
  {
    const s = 'She has never finish her homework.';
    const issue = [{ type: 'grammar', severity: 'error', span: 'finish', messageTr: "'finish' hatalı — doğrusu 'finished'." }];
    const bad = norm(model({ status: 'partial', grammarScore: 40, correctedSentence: 'She has never finish her homework on time.', issues: issue }), s, 'homework');
    check('U14 a correction with have + never + bare verb is refused', bad.correctedSentence === null, `corrected=${bad.correctedSentence}`);
    const good = norm(model({ status: 'partial', grammarScore: 40, correctedSentence: 'She has never finished her homework.', issues: issue }), s, 'homework');
    check('U14 control: have + never + participle is a valid correction', good.correctedSentence === 'She has never finished her homework.', `corrected=${good.correctedSentence}`);
  }

  // U15 — review N6: an issue with no content at all is not a finding.
  {
    const r = norm(model({ issues: [{}] }), 'She chose the red dress.', 'choose');
    check('U15 an empty {} issue is ignored', r.verdict === 'PERFECT' && r.issues.length === 0, JSON.stringify(r.issues));
  }

  // U16 — review N8: 'partial' with no AI issue but a local typo is a real,
  // explained surface finding: verified ACCEPTABLE, not the fallback.
  {
    const s = 'My father bought a new car becuase the old one was slow.';
    const local: LocalAnalysisSummary = { ...CLEAN_LOCAL, status: 'partial', score: 80,
      issues: [{ type: 'spelling', severity: 'error', messageTr: '"becuase" yazım hatası — doğrusu "because".' }] };
    const r = normalizeDetailedAnalysisResult(model({ status: 'partial', grammarScore: 90, issues: [] }), local, 'car', cleanLt(s), s);
    check("U16 'partial' + no AI issue + local typo → verified ACCEPTABLE", r.verdict === 'ACCEPTABLE' && r.verified === true, `${r.verdict} verified=${r.verified}`);
  }
}

// ─── F — a failed AI evaluation is not praised ────────────────────────────────

async function fallbackWordingTests(): Promise<void> {
  console.log('\nF — fallback wording when the AI evaluation fails');
  const praise = /mükemmel|harika|doğru ve doğal|perfect/i;
  const input  = { targetWord: 'library', sentence: 'The book that I borrowed from the library was really interesting.' };
  const prepared = prepare(input);
  // Backend: the model failed (timeout, provider error, unusable output).
  const b = buildFallbackResult(prepared.request.localAnalysis, input.targetWord, 'model-error', cleanLt(input.sentence));
  check('F1 backend fallback for a locally clean sentence does not praise it', !praise.test(b.shortFeedbackTr) && b.verified === false, b.shortFeedbackTr);
  // Client: the backend could not be reached at all.
  const c = await finalOutcome(input, prepared, null, null);
  check('F2 client offline fallback for a locally clean sentence does not praise it', !praise.test(c.shortFeedbackTr) && c.verified === false && c.xp === 0, c.shortFeedbackTr);
  // Control: a verified evaluation keeps its own positive wording.
  const v = norm(model({ shortFeedbackTr: '' }), input.sentence, input.targetWord);
  check('F3 control: a verified PERFECT with no heading still gets the positive default', v.verified === true && /mükemmel/i.test(v.shortFeedbackTr), v.shortFeedbackTr);
}

// ─── L — LanguageTool issue types (a recorded real response) ──────────────────

async function languageToolTypeTests(): Promise<void> {
  console.log('\nL — LanguageTool: a real misspelling match');
  // LanguageTool names spelling with the ITS issue type 'misspelling'; the
  // chain's own word is 'spelling'.  Both services read the same response.
  // (LanguageTool is off by default — N — so the parsers are read directly.)
  const rec = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures/lt-misspelling-response.json'), 'utf8'));
  const server: LTResult | null = parseLanguageToolResponse(rec.response, rec.text);
  const client = parseLanguageToolResponseClient(rec.response, rec.text);
  const sm = server?.matches.find(m => m.ruleId === 'EN_CONTRACTION_SPELLING');
  check('L1 backend: a misspelling is a spelling issue', sm?.issueType === 'spelling' && server?.hasSpellingError === true && sm?.isStructural === false,
    JSON.stringify({ issueType: sm?.issueType, hasSpellingError: server?.hasSpellingError }));
  check('L1 backend: it reads as a spelling note, not a style remark', sm?.feedbackTr === 'Yazım hatası olabilir.', sm?.feedbackTr);
  const cm = client?.matches.find(m => m.ruleId === 'EN_CONTRACTION_SPELLING');
  check('L2 client: a misspelling is a spelling issue', cm?.issueType === 'spelling' && client?.hasSpellingError === true && cm?.feedbackTr === 'Yazım hatası olabilir.',
    JSON.stringify({ issueType: cm?.issueType, hasSpellingError: client?.hasSpellingError, feedbackTr: cm?.feedbackTr }));
  if (server) {
    const s = rec.text;
    const r = normalizeDetailedAnalysisResult(model({}), CLEAN_LOCAL, 'time', server, s);
    check('L3 the merged issue list labels it spelling', r.issues.some(i => i.type === 'spelling' && i.messageTr === 'Yazım hatası olabilir.'), JSON.stringify(r.issues));
    check('L3 a typo is never a structural error', r.verdict !== 'FLAWED' && r.verdict !== 'REJECTED', r.verdict);
  }
}

// ─── N — no automatic request to the public LanguageTool API ──────────────────
//
// Local + model is the default architecture: LanguageTool is off unless a
// licensed or self-hosted endpoint is configured, and the public API is never
// called — not by default, not from an old deployment value, not from the
// client's fallback.  Off is the normal state, not an outage.

const PUBLIC_LT = 'https://api.languagetool.org/v2/check';
const GUARD     = path.join(__dirname, 'support/external-fetch-guard.cjs');

async function withFetchLog<T>(fn: () => Promise<T>): Promise<{ value: T; urls: string[] }> {
  const realFetch = globalThis.fetch;
  const urls: string[] = [];
  globalThis.fetch = (async (input: unknown) => {
    urls.push(input instanceof Request ? input.url : String(input));
    return new Response(JSON.stringify({ matches: [] }), { status: 200, headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;
  try { return { value: await fn(), urls }; } finally { globalThis.fetch = realFetch; }
}

async function noPublicLanguageToolTests(): Promise<void> {
  console.log('\nN — LanguageTool is off by default; the public API is never called');
  const r = resolveLanguageToolUrl;
  check('N1 unset or empty LT_API_URL → LanguageTool off', r(undefined) === null && r('') === null && r('  ') === null);
  const publicForms = [PUBLIC_LT, 'http://api.languagetool.org/v2/check', 'https://API.LanguageTool.org/v2/check',
    'https://languagetool.org/api/v2/check', 'https://api.languagetool.org./v2/check'];
  check('N1 the public API is refused even when configured explicitly', publicForms.every(u => r(u) === null),
    publicForms.filter(u => r(u) !== null).join(' '));
  check('N1 a malformed or non-HTTP value → off', r('not a url') === null && r('ftp://lt.example.com/v2/check') === null && r('file:///v2/check') === null);
  check('N1 a licensed or self-hosted endpoint is kept',
    r('http://127.0.0.1:8010/v2/check') === 'http://127.0.0.1:8010/v2/check' && r(' https://lt.example.com/v2/check ') === 'https://lt.example.com/v2/check');

  const saved = process.env.LT_API_URL;
  try {
    delete process.env.LT_API_URL;
    const off = await withFetchLog(() => callLanguageTool('She go to school.'));
    check('N2 backend default: LanguageTool off, no request', !isLanguageToolEnabled() && off.value === null && off.urls.length === 0, off.urls.join(' '));
    process.env.LT_API_URL = PUBLIC_LT;
    const pub = await withFetchLog(() => callLanguageTool('She go to school.'));
    check('N3 backend with LT_API_URL = the public API (an old deployment value): no request',
      !isLanguageToolEnabled() && pub.value === null && pub.urls.length === 0, pub.urls.join(' '));
    // Control: the same log does see the request once an endpoint is configured.
    process.env.LT_API_URL = 'http://127.0.0.1:9/v2/check';
    const lic = await withFetchLog(() => callLanguageTool('She go to school.'));
    check('N4 control: a configured self-hosted endpoint is called', isLanguageToolEnabled() && lic.urls.join(' ') === 'http://127.0.0.1:9/v2/check', lic.urls.join(' '));
  } finally {
    if (saved === undefined) delete process.env.LT_API_URL; else process.env.LT_API_URL = saved;
  }

  const cl = await withFetchLog(() => callLanguageToolClient('She go to school.'));
  check('N5 client: no LanguageTool request from the device', cl.value === null && cl.urls.length === 0, cl.urls.join(' '));

  // The client's fallback (backend unreachable or too slow) used to call
  // LanguageTool from the device.
  const input = { targetWord: 'library', sentence: 'The book that I borrowed from the library was really interesting.' };
  const prepared = prepare(input);
  const offBackend = (u: string) => !u.includes('/api/sentence-analysis/detailed');
  const unreachable = await finalOutcome(input, prepared, null, null);
  const timedOut    = await finalOutcome(input, prepared, { verified: true }, CLIENT_TIMEOUT_MS + 1);
  check('N6 client fallback, backend unreachable: no request besides the backend',
    prepared.auto && unreachable.requestedUrls.length > 0 && unreachable.requestedUrls.filter(offBackend).length === 0, unreachable.requestedUrls.join(' '));
  check('N6 client fallback, backend timed out: no request besides the backend',
    timedOut.requestedUrls.length > 0 && timedOut.requestedUrls.filter(offBackend).length === 0, timedOut.requestedUrls.join(' '));

  // The server-side guard used below must itself be able to fail.
  const probe = await new Promise<string>(resolve => {
    const c = spawn(process.execPath, ['--require', GUARD, '-e', `fetch(${JSON.stringify(PUBLIC_LT)}).catch(() => {})`], { stdio: ['ignore', 'ignore', 'pipe'] });
    let err = ''; c.stderr!.on('data', d => { err += d; }); c.on('exit', () => resolve(err));
  });
  check('N0 control: the external-fetch guard reports a public request', probe.includes('EXTERNAL_FETCH_BLOCKED api.languagetool.org'), probe.slice(0, 200));
}

// ─── P — prompt and timeout invariants ────────────────────────────────────────

function invariantTests(): void {
  console.log('\nP — prompt and timeout invariants');
  // A Turkish explanation example that opens with a double-quoted English
  // span teaches the model to start a JSON string with '"': under JSON mode
  // that closes the string at once (empty messageTr) or derails the output.
  // An example string rendered as  ""span" hatalı …"  starts with two quotes.
  const opensWithQuote = SENTENCE_ANALYSIS_SYSTEM_PROMPT.split('\n').filter(l => l.trim().startsWith('""'));
  check('P1 no Turkish example in the prompt opens with a double-quoted span', opensWithQuote.length === 0, opensWithQuote.slice(0, 3).join(' | '));
  check('P2 the prompt asks for a non-empty messageTr on every issue', /messageTr[^\n]*(never|must not) be empty/i.test(SENTENCE_ANALYSIS_SYSTEM_PROMPT));
  // Worst case on the server: the model call, then the LanguageTool check of
  // the correction.  It must fit inside the client's wait, or the learner gets
  // a fallback while the server still finishes (and pays for) the analysis.
  check(`P3 model (${MODEL_TIMEOUT_MS} ms) + LanguageTool (${LT_TIMEOUT_MS} ms) finish within the client timeout (${CLIENT_TIMEOUT_MS} ms)`,
    MODEL_TIMEOUT_MS + LT_TIMEOUT_MS + 500 <= CLIENT_TIMEOUT_MS);
}

// ─── R — replay of recorded real responses ────────────────────────────────────

interface Recording {
  caseId: string; source: string; model: string; targetWord: string; sentence: string;
  modelHttpStatus: number; modelContent: string | null; lt: Record<string, unknown>;
  /** Timing tests only: the fake model sends this Retry-After (seconds) and allows a retry. */
  retryAfter?: number;
  /** Timing tests only: the fake LanguageTool sends headers and part of the body, then stalls. */
  stallLt?: boolean;
  expectFinal: { xp: number; verdict: string | null; verified: boolean; correctionShown: string | null; alternative?: string | null; why: string };
  /** The default architecture (no LanguageTool), where its outcome differs from `expectFinal`. */
  expectFinalNoLt?: Recording['expectFinal'];
}

let current: Recording | null = null;
const unknownLt: string[] = [];

function listen(server: http.Server): Promise<number> {
  return new Promise(r => server.listen(0, '127.0.0.1', () => r((server.address() as net.AddressInfo).port)));
}
async function body(req: http.IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  return Buffer.concat(chunks).toString('utf8');
}

const modelRequests: Array<Record<string, any>> = [];
const fakeModel = http.createServer(async (req, res) => {
  try { modelRequests.push(JSON.parse(await body(req))); } catch { modelRequests.push({}); }
  const rec = current!;
  if (rec.retryAfter !== undefined) {
    res.writeHead(rec.modelHttpStatus, { 'content-type': 'application/json', 'retry-after': String(rec.retryAfter) });
    res.end(JSON.stringify({ error: { message: 'overloaded' } }));
    return;
  }
  if (rec.modelHttpStatus !== 200) {
    res.writeHead(rec.modelHttpStatus, { 'content-type': 'application/json', 'x-should-retry': 'false' });
    res.end(JSON.stringify({ error: { message: rec.modelContent ?? 'error' } }));
    return;
  }
  res.writeHead(200, { 'content-type': 'application/json' });
  res.end(JSON.stringify({
    id: 'chatcmpl-replay', object: 'chat.completion', created: 0, model: rec.model,
    choices: [{ index: 0, message: { role: 'assistant', content: rec.modelContent }, finish_reason: 'stop' }],
    usage: { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 },
  }));
});

let ltRequests = 0;
const fakeLt = http.createServer(async (req, res) => {
  ltRequests++;
  const text = new URLSearchParams(await body(req)).get('text') ?? '';
  if (current?.stallLt) {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.write('{"matches": [');   // …and never finish the body
    return;
  }
  const recorded = current?.lt[text];
  if (recorded === undefined) {
    unknownLt.push(`${current?.caseId}: ${text}`);
    res.writeHead(500).end();
    return;
  }
  res.writeHead(200, { 'content-type': 'application/json' });
  res.end(JSON.stringify(recorded));
});

interface Api { port: number; child: ChildProcess; output(): string }

/** server.ts on loopback, under the external-fetch guard; `ltUrl` undefined = the default (no LT_API_URL). */
async function startApi(modelPort: number, ltUrl: string | undefined, premium: SeededPremium): Promise<Api> {
  const port = await new Promise<number>(r => {
    const probe = net.createServer().listen(0, '127.0.0.1', () => {
      const p = (probe.address() as net.AddressInfo).port;
      probe.close(() => r(p));
    });
  });
  const env: Record<string, string> = {
    PATH: process.env.PATH ?? '', HOME: process.env.HOME ?? '',
    NODE_ENV: 'production', PORT: String(port),
    NODE_OPTIONS: `--require "${GUARD}"`,
    OPENAI_API_KEY: 'sk-replay-FAKE-not-a-key',
    OPENAI_BASE_URL: `http://127.0.0.1:${modelPort}/v1`,
    ...(ltUrl === undefined ? {} : { LT_API_URL: ltUrl }),
    DEEPL_API_KEY: '', DISABLE_RATE_LIMIT: 'true', REQUEST_LOG: 'false',
    ...premium.strictEnv,
  };
  const child = spawn(TSX, [path.join(ROOT, 'server.ts')], { cwd: os.tmpdir(), env: env as NodeJS.ProcessEnv, stdio: ['ignore', 'pipe', 'pipe'] });
  let buf = '';
  child.stdout!.on('data', d => { buf += d; });
  child.stderr!.on('data', d => { buf += d; });
  for (let i = 0; !buf.includes('API running'); i++) {
    if (i > 200 || child.exitCode !== null) throw new Error(`server did not start:\n${buf.slice(-1500)}`);
    await new Promise(r => setTimeout(r, 100));
  }
  return { port, child, output: () => buf };
}

function stopApi(api: Api): Promise<void> {
  return new Promise<void>(resolve => {
    if (api.child.exitCode !== null) { resolve(); return; }
    api.child.once('exit', () => resolve());
    api.child.kill('SIGTERM');
  });
}

type Expect = Recording['expectFinal'];
type Outcome = { xp: number; verdict: string | null; verified: boolean; correctionShown: string | null; kind: unknown; srs: unknown } | null;

/** Replays every recording through one server and the client chain. */
async function replayPass(tag: string, api: Api, premium: SeededPremium, recordings: Recording[], set: any,
                          expectOf: (rec: Recording) => Expect): Promise<Outcome[]> {
  const outcomes: Outcome[] = [];
  for (const rec of recordings) {
    outcomes.push(null);
    current = rec;
    const c = set.cases.find((x: { id: string }) => x.id === rec.caseId);
    const input = { targetWord: rec.targetWord, sentence: rec.sentence, userLevel: c?.userLevel };
    const prepared = prepare(input);
    if (!prepared.auto) { check(`${tag} ${rec.source}/${rec.caseId} reaches the AI`, false, 'local result no longer triggers the analysis'); continue; }
    const r = await fetch(`http://127.0.0.1:${api.port}/api/sentence-analysis/detailed`, {
      method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${premium.token()}` }, body: JSON.stringify(prepared.request),
    });
    const json = await r.json();
    const f = await finalOutcome(input, prepared, json, 0);
    outcomes[outcomes.length - 1] = { xp: f.xp, verdict: f.verdict, verified: f.verified, correctionShown: f.correctionShown, kind: f.kind, srs: f.srs };
    const e = expectOf(rec);
    const got = { xp: f.xp, verdict: f.verdict, verified: f.verified, correctionShown: f.correctionShown };
    const ok = got.xp === e.xp && got.verdict === e.verdict && got.verified === e.verified && got.correctionShown === e.correctionShown &&
      (e.alternative === undefined || f.alternative === e.alternative);
    check(`${tag} ${rec.source}/${rec.caseId} ${rec.model}: ${e.verdict ?? '-'} ${e.xp} XP${e.correctionShown ? ' + correction' : ''}`, ok,
      `expected ${JSON.stringify({ xp: e.xp, verdict: e.verdict, verified: e.verified, correctionShown: e.correctionShown })}\n      got      ${JSON.stringify(got)}\n      why: ${e.why}`);
    // Invariant on every recording: an expected-fail sentence never earns XP
    // unless the recording is explicitly pinned as a known model miss.
    if (c?.expect.outcome === 'fail' && f.xp > 0 && !(rec as { knownModelMiss?: boolean }).knownModelMiss) {
      check(`${tag} ${rec.source}/${rec.caseId} an erroneous sentence earns no XP`, false, `xp=${f.xp}`);
    }
  }
  return outcomes;
}

async function replayTests(): Promise<void> {
  const fixture = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures/ai-eval-recordings.json'), 'utf8'));
  const set     = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures/ai-eval-set.json'), 'utf8'));
  const recordings: Recording[] = fixture.recordings;
  check('R the fixture still holds the recorded runs (≥ 85 recordings)', recordings.length >= 85, `${recordings.length}`);

  const modelPort = await listen(fakeModel);
  const ltPort    = await listen(fakeLt);
  const ltUrl     = `http://127.0.0.1:${ltPort}/v2/check`;
  let noLt: Outcome[] = [];
  try {
    // ── R: the default architecture — local rules + the model, no LanguageTool.
    // A recording whose outcome differs from the LanguageTool-era run carries
    // `expectFinalNoLt` with the reason; everything else must be unchanged.
    console.log(`\nR — replay of ${recordings.length} recorded real responses, default (local + model, LanguageTool off)`);
    const premium = seededPremium();
    const api     = await startApi(modelPort, undefined, premium);
    const ltBefore = ltRequests;
    try {
      noLt = await replayPass('R', api, premium, recordings, set, rec => rec.expectFinalNoLt ?? rec.expectFinal);

      // N9 — without LanguageTool the server's own answer still withholds an
      // unsafe correction: a client without the client-side check (an older
      // build) shows whatever the server sends.  Control: a safe one passes.
      const viaServer = async (rec: Recording) => {
        current = rec;
        const res = await fetch(`http://127.0.0.1:${api.port}/api/sentence-analysis/detailed`, {
          method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${premium.token()}` },
          body: JSON.stringify(prepare({ targetWord: rec.targetWord, sentence: rec.sentence }).request),
        });
        return res.json() as Promise<{ verified: boolean; correctedSentence: string | null }>;
      };
      const h07 = recordings.find(x => x.source === 'holdout-luna' && x.caseId === 'h07')!;
      const safe = await viaServer(h07);
      check('N9 control: the server passes a safe model correction', safe.verified && safe.correctedSentence === 'I have been working in this company since 2019.',
        JSON.stringify(safe.correctedSentence));
      const flipped = { ...JSON.parse(h07.modelContent!), correctedSentence: 'I have not been working in this company since 2019.' };
      const unsafe = await viaServer({ ...h07, modelContent: JSON.stringify(flipped) });
      check('N9 the server withholds a model correction that flips the polarity', unsafe.verified && unsafe.correctedSentence === null,
        JSON.stringify(unsafe.correctedSentence));
      // The fake model answers whatever it is sent, so check what it was sent:
      // the real prompt, the learner's sentence, JSON mode, the default model
      // (gpt-6-luna, a reasoning model: max_completion_tokens and a reasoning
      // effort, no temperature) and the token cap.
      const first = modelRequests[0] ?? {};
      check('R the model request carries the system prompt, the sentence and JSON mode',
        first.messages?.[0]?.content === SENTENCE_ANALYSIS_SYSTEM_PROMPT &&
        String(first.messages?.[1]?.content ?? '').includes(recordings[0].sentence) &&
        first.response_format?.type === 'json_object',
        JSON.stringify({ response_format: first.response_format }));
      check('R the default model is gpt-6-luna with reasoning-model parameters',
        first.model === 'gpt-6-luna' && first.reasoning_effort === 'low' && typeof first.max_completion_tokens === 'number' &&
        first.max_tokens === undefined && first.temperature === undefined,
        JSON.stringify({ model: first.model, reasoning_effort: first.reasoning_effort, max_completion_tokens: first.max_completion_tokens, max_tokens: first.max_tokens, temperature: first.temperature }));
    } finally {
      await stopApi(api);
      premium.close();
    }
    const out = api.output();
    check('N7 default server: no request left loopback (public LanguageTool included)', !out.includes('EXTERNAL_FETCH_BLOCKED'),
      out.split('\n').filter(l => l.includes('EXTERNAL_FETCH_BLOCKED')).slice(0, 3).join(' | '));
    check('N7 default server: LanguageTool off is not logged as a failure', !/lt_call_failed|lt_http_error/.test(out));
    check('N7 default server: no request reached a LanguageTool endpoint', ltRequests === ltBefore, `${ltRequests - ltBefore}`);

    // ── N8: an old deployment that still sets LT_API_URL to the public API.
    {
      const p = seededPremium();
      const a = await startApi(modelPort, PUBLIC_LT, p);
      try {
        current = recordings[0];
        const input = { targetWord: current.targetWord, sentence: current.sentence };
        const res = await fetch(`http://127.0.0.1:${a.port}/api/sentence-analysis/detailed`, {
          method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${p.token()}` }, body: JSON.stringify(prepare(input).request),
        });
        check('N8 LT_API_URL = public API: the analysis is served', res.status === 200, `${res.status}`);
      } finally {
        await stopApi(a);
        p.close();
      }
      check('N8 LT_API_URL = public API: no request left loopback', !a.output().includes('EXTERNAL_FETCH_BLOCKED'),
        a.output().split('\n').filter(l => l.includes('EXTERNAL_FETCH_BLOCKED')).slice(0, 3).join(' | '));
    }

    // ── R-LT: the retained licensed / self-hosted LanguageTool path, on loopback,
    // against the original LanguageTool-era expectations.
    console.log(`\nR-LT — the same ${recordings.length} recordings with a licensed LanguageTool endpoint (loopback fake)`);
    const premiumLt = seededPremium();
    const apiLt     = await startApi(modelPort, ltUrl, premiumLt);
    try {
      const withLt = await replayPass('R-LT', apiLt, premiumLt, recordings, set, rec => rec.expectFinal);

      // C — the comparison itself: per recording, the same learning effect
      // (XP, verdict, verification, reward kind, SRS update) with and without
      // LanguageTool; list every shown-correction difference.
      console.log('\nC — LanguageTool off vs on, per recording');
      const name = (i: number) => `${recordings[i].source}/${recordings[i].caseId}`;
      const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
      const core = recordings.map((_, i) => i).filter(i => {
        const a = noLt[i], b = withLt[i];
        return !a || !b || a.xp !== b.xp || a.verdict !== b.verdict || a.verified !== b.verified || !same(a.kind, b.kind) || !same(a.srs, b.srs);
      });
      check(`C all ${recordings.length} recordings: same XP, verdict, verification, reward and SRS effect`, core.length === 0, core.map(name).join(' '));
      const corr = recordings.map((_, i) => i).filter(i => noLt[i] && withLt[i] && noLt[i]!.correctionShown !== withLt[i]!.correctionShown);
      const gained = corr.filter(i => noLt[i]!.correctionShown !== null);
      console.log(`  · shown correction differs in ${corr.length} of ${recordings.length}: ${corr.map(name).join(', ') || '—'}`);
      check('C LanguageTool off never shows a correction the LanguageTool run did not', gained.length === 0, gained.map(name).join(' '));

      // T — the server answers within its own budget even when a dependency
      // misbehaves (review S4, N2).  Each case is one real request.
      console.log('\nT — server timing under a slow dependency');
      const timed = async (name: string, rec: Recording, limitMs: number) => {
        current = rec;
        const input = { targetWord: 'school', sentence: 'He goes to school every day by bus.' };
        const prepared = prepare(input);
        const t0 = Date.now();
        let json: any = null;
        try {
          const r = await fetch(`http://127.0.0.1:${apiLt.port}/api/sentence-analysis/detailed`, {
            method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${premiumLt.token()}` }, body: JSON.stringify(prepared.request),
            signal: AbortSignal.timeout(40_000),
          });
          json = await r.json();
        } catch { /* timed out */ }
        const ms = Date.now() - t0;
        check(`${name} — answered in ${ms} ms (limit ${limitMs} ms), unverified`, json !== null && ms <= limitMs && json.verified === false);
      };
      const base = { caseId: 'timing', source: 'synthetic', model: 'gpt-4o-mini', targetWord: 'school',
        sentence: 'He goes to school every day by bus.', modelContent: null, lt: {}, expectFinal: { xp: 0, verdict: null, verified: false, correctionShown: null, why: '' } };
      await timed('T1 provider 503 with Retry-After: 30 s (SDK retry sleep)', { ...base, modelHttpStatus: 503, retryAfter: 30 }, MODEL_TIMEOUT_MS + 2_500);
      await timed('T2 LanguageTool sends headers, then stalls its body', { ...base, modelHttpStatus: 500, stallLt: true }, LT_TIMEOUT_MS + 2_500);
    } finally {
      await stopApi(apiLt);
      premiumLt.close();
    }
  } finally {
    fakeModel.closeAllConnections();
    fakeLt.closeAllConnections();
    fakeModel.close();
    fakeLt.close();
  }
  unknownLt.splice(0, unknownLt.length, ...unknownLt.filter(u => !u.startsWith('timing:')));
  check('R-LT every LanguageTool request was a recorded one (no invented LT output)', unknownLt.length === 0, unknownLt.join(' | '));
}

// ─── Main ─────────────────────────────────────────────────────────────────────

(async () => {
  unitTests();
  await languageToolTypeTests();
  await noPublicLanguageToolTests();
  await fallbackWordingTests();
  invariantTests();
  await replayTests();
  console.log(`\nai-eval replay: ${passed} passed, ${failed} failed`);
  process.exit(failed > 0 ? 1 : 0);
})().catch(err => {
  console.error(err);
  process.exit(1);
});
