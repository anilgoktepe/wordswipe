// ─── Vocabulary extract engine (Phase 3B.0) ──────────────────────────────────
//
// Source lemma lists → one explained candidate per word, for staging new core
// senses.  Pure and deterministic (extractCandidates and the parsers); the
// loader at the bottom is the only code that reads files.
//
// Rules:
//   • Tiers: 1 NGSL 1.2 by SFI rank; 2 NGSL-GR ranked rows not in NGSL, by
//     NGSL-GR rank; 3 NGSL-GR supplementary rows (days, months, numbers).
//     Only ranks inside one source are compared, never frequencies across
//     sources.  Every candidate keeps every source row it came from (refs).
//   • One candidate per key: NFC, trimmed, lowercased, ascii-folded (café and
//     cafe meet).  displayForm keeps proper-noun capitals and diacritics.
//   • One reason per candidate:
//       flashcard-ready   OPEN_CLASS
//       context-candidate a closed-class word (pronoun, determiner, …, day or
//                         month name): taught in a sentence, not as a bare card.
//                         Never excluded, never filtered for being short.
//       excluded          IN_CORE, STAGED, NON_WORD, ABBREVIATION, INFLECTION
//     plus review flags (review:derivation, review:inflection-form,
//     review:other-pos, review:source-casing) that never change the class.
//   • INFLECTION needs a base that exists (core or a higher-ranked candidate),
//     a morphologically valid rule, and positive evidence: the base's part of
//     speech fits the rule (core POS), or an unambiguous verbal -ed/-ing on a
//     base of 4+ letters.  Otherwise the word stays eligible with
//     review:inflection-form.  Closed-class bases and irregular verbs never
//     take regular endings (we+ing ≠ wing, see+d ≠ seed, car+d ≠ card).
//   • CEFR-J (cache-only, reference-only) is attached as cefrRef when present
//     and never changes order or class.

import * as fs from 'fs';
import * as path from 'path';

import { parseCsv } from './packPipeline';
import { CORE_PATHS, parseCoreRows } from './coreContent';
import { parseRegistry, verifyEntry } from './sourceRegistry';
import { readXlsxSheet, unzipEntries } from './xlsxReader';

export type Tier = 1 | 2 | 3;
export interface SourceRow { sourceId: string; rank: number; tier: Tier; form: string }
export interface CefrEntry { headword: string; pos: string; cefr: string }
export interface CoreLemma { id: number; lemma: string; pos: string }
export interface StagedLemma { lemma: string; pos: string; batchId: string }

export interface EngineInput {
  sources: readonly SourceRow[];
  core: readonly CoreLemma[];
  /** Lemmas already reserved in a staging batch. */
  staged?: readonly StagedLemma[];
  /** null / absent: the CEFR-J cache file is not available. */
  cefrj?: readonly CefrEntry[] | null;
}

export const CLASSES = ['flashcard-ready', 'context-candidate', 'excluded'] as const;
export type CandidateClass = typeof CLASSES[number];
export const CONTEXT_REASONS = [
  'AUXILIARY', 'MODAL', 'PRONOUN', 'DETERMINER', 'PREPOSITION', 'CONJUNCTION',
  'INTERJECTION', 'NUMERAL', 'DAY_NAME', 'MONTH_NAME', 'FUNCTION_WORD',
] as const;
export type ContextReason = typeof CONTEXT_REASONS[number];
export const EXCLUDE_REASONS = ['IN_CORE', 'STAGED', 'NON_WORD', 'ABBREVIATION', 'INFLECTION'] as const;
export type ExcludeReason = typeof EXCLUDE_REASONS[number];
export type Reason = 'OPEN_CLASS' | ContextReason | ExcludeReason;

export interface Candidate {
  /** Dedupe key: lowercase, NFC, ascii-folded. */
  key: string;
  /** Lowercase, NFC, diacritics kept. */
  lemma: string;
  /** What a card shows: Monday, I, café. */
  displayForm: string;
  sourceId: string;
  sourceRank: number;
  tier: Tier;
  /** Every source row merged into this candidate, best first (the first is the primary). */
  refs: SourceRow[];
  class: CandidateClass;
  reason: Reason;
  detail: string;
  /** INFLECTION base, or the base behind a review:derivation / review:inflection-form flag. */
  base?: string;
  coreId?: number;
  flags: string[];
  /** CEFR-J reference levels (reference only); null when CEFR-J is not available. */
  cefrRef: { pos: string; cefr: string }[] | null;
  /** Theme tags; empty until themes exist. */
  tags: string[];
}

export interface Summary {
  sourceRows: Record<string, number>;
  duplicateRows: number;
  candidates: number;
  byTier: Record<'1' | '2' | '3', { total: number } & Record<CandidateClass, number>>;
  byClass: Record<CandidateClass, number>;
  byReason: Record<string, number>;
  flags: Record<string, number>;
  coreLemmas: number;
  /** Core lemmas found in no source (editorial words). */
  coreNotInSources: number;
  /** flashcard-ready candidates: the real number of new card words available. */
  eligibleNew: number;
  totalWithEligible: number;
  cefrjAvailable: boolean;
}

export interface EngineResult { candidates: Candidate[]; summary: Summary; cefrjAvailable: boolean }

export const candidateKeyOf = (c: Pick<Candidate, 'sourceId' | 'key'>): string => `${c.sourceId}:${c.key}`;

// ─── Closed classes ──────────────────────────────────────────────────────────
// Finite grammatical classes, so a list is the honest tool.  Order matters:
// the first class that lists a word wins (may → MODAL, not MONTH_NAME).

const words = (s: string) => s.trim().split(/\s+/);
const DAYS = words('monday tuesday wednesday thursday friday saturday sunday');
const MONTHS = words('january february march april may june july august september october november december');
const CLOSED: readonly [ContextReason, string, readonly string[]][] = [
  ['AUXILIARY', 'verb', words('be am is are was were been being do does did have has had')],
  ['MODAL', 'verb', words('can could may might must shall should will would ought')],
  ['PRONOUN', 'pronoun', words(`i me you he him she her it we us they them mine yours hers ours theirs myself yourself himself
    herself itself ourselves yourselves themselves oneself someone somebody something anyone anybody anything everyone
    everybody everything nobody nothing none who whom whose whoever whomever what whatever which whichever`)],
  ['DETERMINER', 'determiner', words(`the a an this that these those my your his its our their some any no every each either
    neither all both few many much more most less least several enough such another other`)],
  ['PREPOSITION', 'preposition', words(`of to in on at by for with from about into onto over after before between through during
    without under within along across behind beyond upon against among amongst around above below beneath beside besides
    despite except inside outside near off out up down past since toward towards until till via per throughout underneath
    unlike plus minus amid versus`)],
  ['CONJUNCTION', 'conjunction', words('and or but nor if because although though while whilst whereas unless whether as than so lest')],
  ['INTERJECTION', 'interjection', words('yes yeah yep hi hello hey bye goodbye ok okay oh ah wow please thanks oops ouch alas hmm um uh')],
  ['NUMERAL', 'numeral', words(`zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen
    sixteen seventeen eighteen nineteen twenty thirty forty fifty sixty seventy eighty ninety hundred thousand million
    billion trillion quadrillion`)],
  ['DAY_NAME', 'noun', DAYS],
  ['MONTH_NAME', 'noun', MONTHS],
  ['FUNCTION_WORD', 'adverb', words('not how why when where whenever wherever however very too quite rather just even else ever')],
];
const CLOSED_BY_KEY = new Map<string, { reason: ContextReason; pos: string }>();
for (const [reason, pos, list] of CLOSED) for (const w of list) if (!CLOSED_BY_KEY.has(w)) CLOSED_BY_KEY.set(w, { reason, pos });

export const closedClassOf = (key: string) => CLOSED_BY_KEY.get(key) ?? null;

/** Bound morphemes listed as words; a form with a digit or other non-letter is a non-word too. */
const NON_WORDS = new Set(words('non pre anti semi multi inter co'));
const ABBREVIATIONS = new Set(words('mr mrs ms dr etc vs eg ie id'));

// ─── Morphology ──────────────────────────────────────────────────────────────

/** Forms with no lemma reading of their own (left, found, felt, saw, rose … are left out: they are lemmas too). */
const IRREGULAR_FORMS: Record<string, string> = {
  is: 'be', am: 'be', are: 'be', was: 'be', were: 'be', been: 'be',
  has: 'have', had: 'have', does: 'do', did: 'do', done: 'do',
  went: 'go', gone: 'go', took: 'take', taken: 'take', gave: 'give', given: 'give', came: 'come', made: 'make',
  said: 'say', told: 'tell', thought: 'think', brought: 'bring', bought: 'buy', caught: 'catch', taught: 'teach',
  kept: 'keep', slept: 'sleep', met: 'meet', sent: 'send', spent: 'spend', built: 'build', lost: 'lose', paid: 'pay',
  sold: 'sell', held: 'hold', stood: 'stand', understood: 'understand', wore: 'wear', worn: 'wear', chose: 'choose',
  chosen: 'choose', spoke: 'speak', spoken: 'speak', stole: 'steal', stolen: 'steal', woke: 'wake', woken: 'wake',
  forgot: 'forget', forgotten: 'forget', got: 'get', gotten: 'get', ate: 'eat', eaten: 'eat', fallen: 'fall',
  drove: 'drive', driven: 'drive', rode: 'ride', ridden: 'ride', wrote: 'write', written: 'write', risen: 'rise',
  hid: 'hide', bitten: 'bite', began: 'begin', begun: 'begin', drank: 'drink', sang: 'sing', sung: 'sing', swam: 'swim',
  swum: 'swim', rang: 'ring', ran: 'run', knew: 'know', known: 'know', grew: 'grow', grown: 'grow', threw: 'throw',
  thrown: 'throw', flew: 'fly', flown: 'fly', drew: 'draw', drawn: 'draw', shook: 'shake', shaken: 'shake', fled: 'flee',
  sought: 'seek', fought: 'fight', struck: 'strike', dug: 'dig', swung: 'swing', heard: 'hear', meant: 'mean',
  dealt: 'deal', fed: 'feed', slid: 'slide', spun: 'spin', wept: 'weep', swept: 'sweep', crept: 'creep', knelt: 'kneel',
  shone: 'shine', sat: 'sit', lit: 'light', hung: 'hang', laid: 'lay', lain: 'lie',
  children: 'child', men: 'man', women: 'woman', feet: 'foot', teeth: 'tooth', mice: 'mouse', geese: 'goose',
  wives: 'wife', knives: 'knife', wolves: 'wolf', halves: 'half', shelves: 'shelf', thieves: 'thief',
};
const IRREGULAR_NOUNS = new Set(words('child man woman foot tooth mouse goose wife knife wolf half shelf thief'));
/** Verbs that also take -ed (lighted, hanged, kneeled) stay out. */
const ALSO_REGULAR = new Set(words('light hang kneel'));
/** Verbs whose past is irregular: never base+ed / base+d (see → seed is not a past). */
const IRREGULAR_VERBS = new Set([
  ...Object.values(IRREGULAR_FORMS).filter(v => !IRREGULAR_NOUNS.has(v) && !ALSO_REGULAR.has(v)),
  ...words('see cut put set let hit shut cost hurt beat bet bid burst cast quit spread split upset'),
]);

const VOWEL = /[aeiou]/;
const isConsonant = (c: string | undefined) => !!c && /[a-z]/.test(c) && !VOWEL.test(c);
/** stop, plan, admit: consonant-vowel-consonant at the end, the last not w/x/y. */
const endsCvc = (b: string) => b.length >= 3 && isConsonant(b[b.length - 3]) && VOWEL.test(b[b.length - 2]) && isConsonant(b[b.length - 1]) && !/[wxy]$/.test(b);
const doubled = (b: string) => b.length >= 2 && b[b.length - 1] === b[b.length - 2] && endsCvc(b.slice(0, -1));

type InflRule = 's' | 'es' | 'ies' | 'ed' | 'd' | 'ied' | 'Ced' | 'ing' | 'e-ing' | 'Cing' | 'ying';
const PAST: ReadonlySet<InflRule> = new Set(['ed', 'd', 'ied', 'Ced']);
const VERBAL: ReadonlySet<InflRule> = new Set([...PAST, 'ing', 'e-ing', 'Cing', 'ying']);

/** Every (base, rule) the English spelling rules allow for this form; whether the base exists is the caller's check. */
function inflectionBases(f: string): { base: string; rule: InflRule }[] {
  const out: { base: string; rule: InflRule }[] = [];
  const add = (base: string, rule: InflRule) => { if (base.length >= 2) out.push({ base, rule }); };
  if (f.endsWith('ies') && isConsonant(f[f.length - 4])) add(`${f.slice(0, -3)}y`, 'ies');
  if (f.endsWith('es') && /(s|x|z|ch|sh|o)$/.test(f.slice(0, -2))) add(f.slice(0, -2), 'es');
  if (f.endsWith('s') && !f.endsWith('ss')) {
    const b = f.slice(0, -1);
    if (!/(s|x|z|ch|sh)$/.test(b) && !(b.endsWith('y') && isConsonant(b[b.length - 2]))) add(b, 's');
  }
  if (f.endsWith('ied') && isConsonant(f[f.length - 4])) add(`${f.slice(0, -3)}y`, 'ied');
  if (f.endsWith('ed')) {
    const b = f.slice(0, -2);
    if (!b.endsWith('e') && !(b.endsWith('y') && isConsonant(b[b.length - 2])) && !doubled(b)) add(b, 'ed');
    if (doubled(b)) add(b.slice(0, -1), 'Ced');
    add(f.slice(0, -1), 'd');
  }
  if (f.endsWith('ing')) {
    const b = f.slice(0, -3);
    if (f.endsWith('ying')) add(`${f.slice(0, -4)}ie`, 'ying');
    if ((!b.endsWith('e') || /(ee|ye|oe)$/.test(b)) && !doubled(b)) add(b, 'ing');
    if (!b.endsWith('e')) add(`${b}e`, 'e-ing');
    if (doubled(b)) add(b.slice(0, -1), 'Cing');
  }
  return out;
}

/** The lemma and its regular and irregular inflected forms (for "does the example use the word?"). */
export function inflectionsOf(lemma: string): Set<string> {
  const l = lemma.toLowerCase();
  const out = new Set([l, `${l}s`, `${l}es`, `${l}ed`, `${l}d`, `${l}ing`]);
  if (l.endsWith('y') && isConsonant(l[l.length - 2])) { out.add(`${l.slice(0, -1)}ies`); out.add(`${l.slice(0, -1)}ied`); }
  if (l.endsWith('e')) out.add(`${l.slice(0, -1)}ing`);
  if (l.endsWith('ie')) out.add(`${l.slice(0, -2)}ying`);
  if (endsCvc(l)) { out.add(`${l}${l[l.length - 1]}ed`); out.add(`${l}${l[l.length - 1]}ing`); }
  for (const [form, base] of Object.entries(IRREGULAR_FORMS)) if (base === l) out.add(form);
  return out;
}

type DerivPos = 'noun' | 'verb' | 'adjective';
/** Suffix → base spellings and the base POS the suffix attaches to.  Flags only; never excludes. */
const DERIVATIONS: readonly { test: RegExp; bases: (f: string) => string[]; pos: readonly DerivPos[] }[] = [
  { test: /ly$/, bases: f => [f.slice(0, -2), `${f.slice(0, -3)}y`, `${f.slice(0, -1)}e`, f.endsWith('ically') ? f.slice(0, -4) : ''], pos: ['adjective', 'noun'] },
  { test: /ness$/, bases: f => [f.slice(0, -4), `${f.slice(0, -5)}y`], pos: ['adjective'] },
  { test: /(er|or)$/, bases: f => [f.slice(0, -2), f.slice(0, -1), f.length > 4 && f[f.length - 3] === f[f.length - 4] ? f.slice(0, -3) : ''], pos: ['verb'] },
  { test: /ment$/, bases: f => [f.slice(0, -4)], pos: ['verb'] },
  { test: /ion$/, bases: f => [...(f.endsWith('ation') ? [f.slice(0, -5), `${f.slice(0, -5)}e`] : []), f.slice(0, -3), `${f.slice(0, -3)}e`], pos: ['verb'] },
  { test: /ful$/, bases: f => [f.slice(0, -3), `${f.slice(0, -4)}y`], pos: ['noun', 'verb'] },
  { test: /less$/, bases: f => [f.slice(0, -4)], pos: ['noun', 'verb'] },
  { test: /[ai]ble$/, bases: f => [f.slice(0, -4), `${f.slice(0, -4)}e`], pos: ['verb'] },
  { test: /ity$/, bases: f => [f.slice(0, -3), `${f.slice(0, -3)}e`], pos: ['adjective'] },
  { test: /al$/, bases: f => [f.slice(0, -2), `${f.slice(0, -2)}e`], pos: ['noun'] },
  { test: /i[sz]e$/, bases: f => [f.slice(0, -3)], pos: ['noun', 'adjective'] },
  { test: /^un/, bases: f => [f.slice(2).length >= 4 ? f.slice(2) : ''], pos: ['adjective', 'verb'] },
];

// ─── Normalisation ───────────────────────────────────────────────────────────

const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').normalize('NFC');
const title = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export type Casing = 'lower' | 'proper' | 'caps-artefact';

export function normalizeForm(form: string): { key: string; lemma: string; displayForm: string; casing: Casing } {
  const nfc = form.normalize('NFC').trim();
  const lemma = nfc.toLowerCase();
  const key = fold(lemma);
  const closed = closedClassOf(key);
  if (closed && (closed.reason === 'DAY_NAME' || closed.reason === 'MONTH_NAME')) return { key, lemma, displayForm: title(lemma), casing: 'proper' };
  if (nfc === lemma) return { key, lemma, displayForm: lemma, casing: 'lower' };
  if ([...nfc].length > 1 && nfc === nfc.toUpperCase()) return { key, lemma, displayForm: lemma, casing: 'caps-artefact' };
  return { key, lemma, displayForm: nfc, casing: 'proper' };
}

// ─── Parsers (pure) ──────────────────────────────────────────────────────────

export const NGSL_ID = 'ngsl-1.2';
export const NGSL_GR_ID = 'ngsl-gr-1.0';
export const CEFRJ_ID = 'cefrj-1.6';
/** NGSL-GR rows 1..50 are supplementary (days, months, numbers), not ranked words. */
export const NGSL_GR_SUPPLEMENTARY = 50;

export function parseNgsl(text: string, sourceId = NGSL_ID): SourceRow[] {
  const table = parseCsv(text);
  const head = table[0] ?? [];
  const li = head.indexOf('Lemma');
  const ri = head.indexOf('SFI Rank');
  if (li === -1 || ri === -1) throw new Error(`${sourceId}: header must have "Lemma" and "SFI Rank", got ${JSON.stringify(head.join(','))}`);
  return table.slice(1).map((r, i) => {
    const rank = Number(r[ri]);
    if (!Number.isInteger(rank) || rank < 1) throw new Error(`${sourceId}: row ${i + 2} has no integer SFI Rank`);
    return { sourceId, rank, tier: 1 as Tier, form: r[li] };
  });
}

export function parseNgslGr(text: string, sourceId = NGSL_GR_ID): SourceRow[] {
  const table = parseCsv(text);
  const head = table[0] ?? [];
  const ii = head.indexOf('WordID');
  const wi = head.indexOf('Word');
  if (ii === -1 || wi === -1) throw new Error(`${sourceId}: header must have "WordID" and "Word", got ${JSON.stringify(head.join(','))}`);
  return table.slice(1).map((r, i) => {
    const id = Number(r[ii]);
    if (!Number.isInteger(id) || id < 1) throw new Error(`${sourceId}: row ${i + 2} has no integer WordID`);
    return id <= NGSL_GR_SUPPLEMENTARY
      ? { sourceId, rank: id, tier: 3 as Tier, form: r[wi] }
      : { sourceId, rank: id - NGSL_GR_SUPPLEMENTARY, tier: 2 as Tier, form: r[wi] };
  });
}

/** CEFR-J "ALL" sheet rows: the header row names headword, pos and CEFR; blank headwords are skipped. */
export function parseCefrjTable(table: readonly (readonly string[])[]): CefrEntry[] {
  const hi = table.findIndex(r => r.includes('headword') && r.includes('pos') && r.includes('CEFR'));
  if (hi === -1) throw new Error('CEFR-J: no header row with headword, pos, CEFR');
  const [h, p, c] = ['headword', 'pos', 'CEFR'].map(k => table[hi].indexOf(k));
  return table.slice(hi + 1)
    .map(r => ({ headword: (r[h] ?? '').trim(), pos: (r[p] ?? '').trim(), cefr: (r[c] ?? '').trim() }))
    .filter(e => e.headword !== '');
}

// ─── Engine ──────────────────────────────────────────────────────────────────

const TIER_KEYS = ['1', '2', '3'] as const;
const cmpStr = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const cmpRow = (a: SourceRow, b: SourceRow) => a.tier - b.tier || a.rank - b.rank || cmpStr(a.sourceId, b.sourceId) || cmpStr(a.form, b.form);
const hasDiacritics = (s: string) => fold(s) !== s;

export function extractCandidates(input: EngineInput): EngineResult {
  const rows = [...input.sources].sort(cmpRow);
  const sourceRows: Record<string, number> = {};
  const groups = new Map<string, SourceRow[]>();
  let duplicateRows = 0;
  for (const r of rows) {
    sourceRows[r.sourceId] = (sourceRows[r.sourceId] ?? 0) + 1;
    const { key } = normalizeForm(r.form);
    if (key === '') continue;
    const g = groups.get(key) ?? [];
    if (g.some(x => x.sourceId === r.sourceId && x.tier === r.tier)) { duplicateRows++; continue; }
    g.push(r);
    groups.set(key, g);
  }

  const corePos = new Map<string, { id: number; pos: string }>();
  for (const c of [...input.core].sort((a, b) => a.id - b.id)) {
    const k = normalizeForm(c.lemma).key;
    if (!corePos.has(k)) corePos.set(k, { id: c.id, pos: c.pos });
  }
  const staged = new Map<string, string>();
  for (const s of [...(input.staged ?? [])].sort((a, b) => cmpStr(a.batchId, b.batchId))) {
    const k = normalizeForm(s.lemma).key;
    if (!staged.has(k)) staged.set(k, s.batchId);
  }

  const cefrjAvailable = Array.isArray(input.cefrj);
  const cefr = new Map<string, Set<string>>();
  for (const e of input.cefrj ?? []) {
    for (const variant of e.headword.split('/')) {
      const k = normalizeForm(variant).key;
      if (!k) continue;
      const set = cefr.get(k) ?? new Set<string>();
      set.add(`${e.pos}\u0000${e.cefr}`);
      cefr.set(k, set);
    }
  }

  const ordered = [...groups.entries()].sort(([ka, a], [kb, b]) => cmpRow(a[0], b[0]) || cmpStr(ka, kb));
  const earlier = new Set<string>();
  const posOf = (k: string): string | undefined => corePos.get(k)?.pos || closedClassOf(k)?.pos;
  const knownBase = (k: string) => corePos.has(k) || earlier.has(k);
  const candidates: Candidate[] = [];

  for (const [key, refs] of ordered) {
    const forms = refs.map(r => normalizeForm(r.form));
    const proper = forms.find(f => f.casing === 'proper');
    const accented = forms.find(f => hasDiacritics(f.lemma));
    const primary = forms[0];
    const flags: string[] = [];
    if (forms.some(f => f.casing === 'caps-artefact')) flags.push('review:source-casing');

    const c: Candidate = {
      key,
      lemma: accented?.lemma ?? primary.lemma,
      displayForm: proper?.displayForm ?? accented?.displayForm ?? primary.displayForm,
      sourceId: refs[0].sourceId, sourceRank: refs[0].rank, tier: refs[0].tier,
      refs: refs.map(r => ({ ...r })),
      class: 'flashcard-ready', reason: 'OPEN_CLASS', detail: 'open-class word',
      flags,
      cefrRef: cefrjAvailable ? [...(cefr.get(key) ?? [])].sort().map(s => { const [pos, level] = s.split('\u0000'); return { pos, cefr: level }; }) : null,
      tags: [],
    };
    const closed = closedClassOf(key);
    const set = (cls: CandidateClass, reason: Reason, detail: string) => { c.class = cls; c.reason = reason; c.detail = detail; };

    const inCore = corePos.get(key);
    if (inCore) {
      set('excluded', 'IN_CORE', `already core id ${inCore.id}${inCore.pos ? ` (${inCore.pos})` : ''}`);
      c.coreId = inCore.id;
      if (closed && inCore.pos && closed.pos !== inCore.pos) flags.push(`review:other-pos:${closed.pos}`);
    } else if (staged.has(key)) {
      set('excluded', 'STAGED', `reserved in staging batch ${staged.get(key)}`);
    } else if (NON_WORDS.has(key) || !/^\p{L}[\p{L}'’-]*$/u.test(key)) {
      set('excluded', 'NON_WORD', 'not a free-standing word');
    } else if (ABBREVIATIONS.has(key)) {
      set('excluded', 'ABBREVIATION', 'abbreviation');
    } else {
      const infl = findInflection(key, knownBase, posOf);
      if (infl?.exclude) {
        set('excluded', 'INFLECTION', `${infl.rule} form of ${infl.base}`);
        c.base = infl.base;
      } else {
        if (infl) { flags.push('review:inflection-form'); c.base = infl.base; }
        if (closed) set('context-candidate', closed.reason, `closed class: ${closed.reason.toLowerCase().replace('_', ' ')}`);
        const der = infl ? null : findDerivation(key, knownBase, posOf);
        if (der) { flags.push('review:derivation'); c.base = der; }
      }
    }
    if (c.reason !== 'NON_WORD' && c.reason !== 'ABBREVIATION') earlier.add(key);
    candidates.push(c);
  }

  return { candidates, summary: summarize(candidates, input, sourceRows, duplicateRows, corePos, cefrjAvailable), cefrjAvailable };
}

function findInflection(key: string, known: (k: string) => boolean, posOf: (k: string) => string | undefined):
  { base: string; rule: string; exclude: boolean } | null {
  const irregular = IRREGULAR_FORMS[key];
  if (irregular && known(irregular)) return { base: irregular, rule: 'irregular', exclude: true };
  let weak: { base: string; rule: string; exclude: boolean } | null = null;
  for (const { base, rule } of inflectionBases(key)) {
    if (base === key || !known(base) || closedClassOf(base)) continue;
    if (PAST.has(rule) && IRREGULAR_VERBS.has(base)) continue;
    const pos = posOf(base);
    if (pos) {
      const fits = VERBAL.has(rule) ? pos === 'verb' : pos === 'noun' || pos === 'verb';
      if (fits && !(rule === 'd' && base.endsWith('ee') && pos !== 'verb')) return { base, rule, exclude: true };
      continue;
    }
    const strong = VERBAL.has(rule) && base.length >= 4 && !(rule === 'd' && base.endsWith('ee'));
    if (strong) return { base, rule, exclude: true };
    weak ??= { base, rule, exclude: false };
  }
  return weak;
}

function findDerivation(key: string, known: (k: string) => boolean, posOf: (k: string) => string | undefined): string | null {
  for (const d of DERIVATIONS) {
    if (!d.test.test(key)) continue;
    for (const base of d.bases(key)) {
      if (base.length < 3 || base === key || !known(base) || closedClassOf(base)) continue;
      const pos = posOf(base);
      if (pos && !(d.pos as readonly string[]).includes(pos)) continue;
      return base;
    }
  }
  return null;
}

function summarize(candidates: Candidate[], input: EngineInput, sourceRows: Record<string, number>, duplicateRows: number,
  corePos: Map<string, unknown>, cefrjAvailable: boolean): Summary {
  const zero = () => ({ total: 0, 'flashcard-ready': 0, 'context-candidate': 0, excluded: 0 });
  const byTier = { '1': zero(), '2': zero(), '3': zero() };
  const byClass = { 'flashcard-ready': 0, 'context-candidate': 0, excluded: 0 };
  const byReason: Record<string, number> = {};
  const flags: Record<string, number> = {};
  for (const c of candidates) {
    const t = byTier[String(c.tier) as typeof TIER_KEYS[number]];
    t.total++;
    t[c.class]++;
    byClass[c.class]++;
    byReason[c.reason] = (byReason[c.reason] ?? 0) + 1;
    for (const f of c.flags) {
      const k = f.startsWith('review:other-pos') ? 'review:other-pos' : f;
      flags[k] = (flags[k] ?? 0) + 1;
    }
  }
  const candidateKeys = new Set(candidates.map(c => c.key));
  return {
    sourceRows, duplicateRows, candidates: candidates.length, byTier, byClass, byReason, flags,
    coreLemmas: input.core.length,
    coreNotInSources: [...corePos.keys()].filter(k => !candidateKeys.has(k)).length,
    eligibleNew: byClass['flashcard-ready'],
    totalWithEligible: input.core.length + byClass['flashcard-ready'],
    cefrjAvailable,
  };
}

// ─── Output ──────────────────────────────────────────────────────────────────

export function formatSummary(r: EngineResult, target = 3000): string[] {
  const s = r.summary;
  const pad = (x: string | number, n: number) => String(x).padStart(n);
  const sorted = (o: Record<string, number>) => Object.entries(o).sort(([a], [b]) => cmpStr(a, b)).map(([k, n]) => `${k} ${n}`).join(', ');
  return [
    `Source rows: ${Object.entries(s.sourceRows).map(([k, n]) => `${k} ${n}`).join(', ')}   (repeated rows merged: ${s.duplicateRows})`,
    `Candidates (one per word): ${s.candidates}`,
    '',
    `Tier                             total   ready  context  excluded`,
    ...TIER_KEYS.map(t => {
      const x = s.byTier[t];
      const label = t === '1' ? '1 NGSL 1.2 (SFI rank)' : t === '2' ? '2 NGSL-GR ranked, not in NGSL' : '3 NGSL-GR supplementary';
      return `${label.padEnd(31)}${pad(x.total, 7)}${pad(x['flashcard-ready'], 8)}${pad(x['context-candidate'], 9)}${pad(x.excluded, 10)}`;
    }),
    '',
    `By reason: ${sorted(s.byReason)}`,
    `Review flags: ${sorted(s.flags) || 'none'}`,
    '',
    `Core lemmas: ${s.coreLemmas} (${s.coreNotInSources} in no source: editorial)`,
    `Eligible new card words (flashcard-ready): ${s.eligibleNew}`,
    `Core + eligible: ${s.totalWithEligible} ${s.totalWithEligible >= target ? `(reaches ${target})` : `(${target - s.totalWithEligible} short of ${target}; context candidates are not counted)`}`,
    `CEFR-J reference: ${s.cefrjAvailable ? 'available (attached as cefrRef, reference only; order and classes do not use it)' : 'not available (cache file absent or unverified); cefrRef is null'}`,
  ];
}

export const CSV_COLUMNS = ['order', 'key', 'lemma', 'displayForm', 'tier', 'sourceId', 'sourceRank', 'class', 'reason', 'detail', 'base', 'flags', 'refs', 'cefrRef', 'tags'] as const;

export function candidatesToRecords(cands: readonly Candidate[]): string[][] {
  return cands.map((c, i) => [
    String(i + 1), c.key, c.lemma, c.displayForm, String(c.tier), c.sourceId, String(c.sourceRank), c.class, c.reason, c.detail,
    c.base ?? '', c.flags.join(';'), c.refs.map(r => `${r.sourceId}#${r.rank}/t${r.tier}`).join(';'),
    c.cefrRef === null ? '' : c.cefrRef.map(x => `${x.pos}:${x.cefr}`).join(';'), c.tags.join(';'),
  ]);
}

// ─── Loader (the only fs use) ────────────────────────────────────────────────

export const STAGING_DIR = 'content/staging';

/** Lemmas (and POS) in every content/staging/<batch>/core.csv under root. */
export function loadStagedLemmas(root: string): StagedLemma[] {
  const dir = path.join(root, STAGING_DIR);
  if (!fs.existsSync(dir)) return [];
  const out: StagedLemma[] = [];
  for (const batchId of fs.readdirSync(dir).sort()) {
    const file = path.join(dir, batchId, 'core.csv');
    if (!fs.existsSync(file)) continue;
    const table = parseCsv(fs.readFileSync(file, 'utf8'));
    const li = table[0]?.indexOf('lemma') ?? -1;
    const pi = table[0]?.indexOf('pos') ?? -1;
    if (li === -1) continue;
    for (const r of table.slice(1)) out.push({ lemma: r[li], pos: pi === -1 ? '' : r[pi], batchId });
  }
  return out;
}

export interface LoadedEngineInput { input: EngineInput; notes: string[]; errors: string[] }

/** Sources are hash-checked against sources.json: a changed list is an error, a missing CEFR-J cache only a note. */
export function loadEngineInput(root: string): LoadedEngineInput {
  const notes: string[] = [];
  const errors: string[] = [];
  const read = (rel: string) => fs.readFileSync(path.join(root, rel));
  const registry = parseRegistry(read(CORE_PATHS.sourcesJson).toString('utf8'));
  errors.push(...registry.errors.map(e => `sources.json: ${e}`));
  const entry = (id: string) => registry.entries.find(e => e.id === id);
  const sources: SourceRow[] = [];
  for (const [id, parse] of [[NGSL_ID, parseNgsl], [NGSL_GR_ID, parseNgslGr]] as const) {
    const e = entry(id);
    if (!e || !e.file) { errors.push(`${id}: not in sources.json`); continue; }
    const p = path.join(root, e.file);
    const buf = fs.existsSync(p) ? fs.readFileSync(p) : null;
    const v = verifyEntry(e, buf);
    if (v.level === 'error' || !buf) { errors.push(v.message); continue; }
    sources.push(...parse(buf.toString('utf8'), id));
  }

  let cefrj: CefrEntry[] | null = null;
  const ce = entry(CEFRJ_ID);
  if (ce?.file) {
    const p = path.join(root, ce.file);
    if (!fs.existsSync(p)) notes.push(`${CEFRJ_ID}: cache file absent (${ce.file}); CEFR-J reference not attached`);
    else {
      const buf = fs.readFileSync(p);
      const v = verifyEntry(ce, buf);
      if (v.level === 'error') notes.push(`${v.message}; CEFR-J reference not attached`);
      else {
        try {
          const inner = [...unzipEntries(buf).entries()].find(([name]) => name.toLowerCase().endsWith('.xlsx'));
          if (!inner) throw new Error('no .xlsx inside the zip');
          cefrj = parseCefrjTable(readXlsxSheet(inner[1], 'ALL'));
          notes.push(`${CEFRJ_ID}: ${cefrj.length} rows read from sheet ALL (reference only)`);
        } catch (err) {
          notes.push(`${CEFRJ_ID}: could not be read (${err instanceof Error ? err.message : String(err)}); CEFR-J reference not attached`);
        }
      }
    }
  }

  const core = parseCoreRows(read(CORE_PATHS.coreCsv).toString('utf8'));
  errors.push(...core.issues.map(i => `senses.csv: ${i}`));
  return {
    input: {
      sources,
      core: core.rows.map(r => ({ id: Number(r.id), lemma: r.lemma, pos: r.pos })),
      staged: loadStagedLemmas(root),
      cefrj,
    },
    notes,
    errors,
  };
}
