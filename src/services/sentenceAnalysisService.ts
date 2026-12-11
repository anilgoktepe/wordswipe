/**
 * sentenceAnalysisService.ts
 *
 * Modular AI sentence analysis layer for the Sentence Builder feature.
 *
 * Architecture:
 *   - `analyzeSentence()` is the single public entry point.
 *   - It runs a LOCAL rule-based analyser with 10 ordered grammar-rule categories:
 *       1.  Modal + "to" + infinitive          ("I can to go")
 *       2.  Transitive verb + wrong preposition ("discuss about", "protect to",
 *                                               "considered about")
 *           — all inflected forms caught, not just the base form
 *       3.  3rd-person singular agreement      ("he support", "this system help",
 *                                               "the support team help")
 *           — Pattern B now covers 3-word subjects (det + modifier + noun)
 *       4.  be-verb subject agreement           ("I is", "they is", "he are")
 *       5.  do/does subject-auxiliary agreement ("he don't", "they doesn't",
 *                                               "this decision don't")
 *       6.  Modal + past-participle/-ed form    ("should considered")
 *       7.  Double negation                     ("don't…nobody", "doesn't…nothing")
 *       8.  1st/2nd/plural + 3rd-singular verb  ("I goes", "they makes")
 *       9.  a/an article mismatch               ("a apple", "an book")
 *          — now also catches "A apple" when capitalised at sentence start
 *      10.  Irregular past after "to"/negatives ("to went", "didn't came")
 *      11.  Wrong preposition after "different"  ("different culture with her")
 *      17.  Function-word / auxiliary typos       ("I con support you" → "can")
 *           Two tiers: unambiguous misspellings (Tier 1, plain word-boundary) and
 *           contextually constrained modal-slot typos (Tier 2, subject+typo+verb).
 *   - Fuzzy target-word detection: if the user wrote a near-misspelling of the
 *     target word, a "Bunu mu demek istedin?" hint is returned instead of a
 *     generic "word not found" message.
 *      18.  Double comparative / superlative  ("more better", "most best")
 *      19.  Stative verb + progressive        ("I am knowing", "she is believing")
 *      20.  Uncountable noun pluralization    ("informations", "advices", "furnitures")
 *
 * Isolation contract:
 *   - ZERO knowledge of AppContext, wordProgress, SRS, XP, or app state.
 *   - Pure function: same input → same class of output.
 *   - Does NOT modify any app state.
 *
 * Upgrading to real AI:
 *   Replace the body of `analyzeSentence()` with an API call.
 *   The AnalysisInput / AnalysisResult contract and all call-sites stay unchanged.
 */

import { Word, getLocalWords } from './vocabularyService';

// ─── Public types ──────────────────────────────────────────────────────────────

export interface AnalysisInput {
  /** The target word(s) shown to the user for this exercise. */
  selectedWords: Word[];
  /** The sentence the user typed. */
  sentence: string;
}

export interface AnalysisResult {
  /** True when the sentence is grammatically acceptable AND uses at least one target word. */
  isValid: boolean;
  /** Human-readable Turkish feedback shown to the user. */
  feedback: string;
  /**
   * A corrected version of the sentence.
   * Populated for high-confidence grammar fixes and for cosmetic issues
   * (capitalisation / punctuation).  Omitted when correction confidence is low.
   */
  correctedSentence?: string;
  /** Subset of selectedWords detected in the sentence. */
  usedWords: Word[];
}

// ─── Layer-1 (local) public types ─────────────────────────────────────────────

export interface LocalAnalysisInput {
  /** The single target word the user is practising. */
  targetWord: string;
  /** The sentence the user typed. */
  sentence: string;
}

export interface LocalAnalysisIssue {
  /** Turkish-language description of the issue. */
  messageTr: string;
  /** 'error' blocks XP; 'suggestion' is advisory only. */
  severity: 'error' | 'suggestion';
  /**
   * 'spelling' marks a surface error (misspelling / missing apostrophe).
   * It is never structural: it cannot make the sentence 'fail' and must not be
   * forwarded as a grammar error.  Absent = structural grammar issue.
   */
  type?: 'spelling';
}

export interface LocalAnalysisResult {
  /**
   * 'perfect' = word used, no error, nothing suspicious.
   * 'partial' = no confident structural error, but either a surface (spelling)
   *             error or an unconfirmed structural suspicion.  The local engine
   *             cannot award success on its own: the detailed (backend) verdict
   *             decides, and without it no XP is granted.
   * 'fail'    = target word missing or a high-precision structural rule fired.
   */
  status: 'perfect' | 'partial' | 'fail';
  /** Whether the target word (or a derived form) was detected in the sentence. */
  usedTargetWord: boolean;
  /**
   * How the target word was matched:
   *   'exact'           — token === targetWord
   *   'family'          — token starts with targetWord (e.g. "increases" ← "increase")
   *   'missing'         — not found
   *   'typo_suspected'  — near-miss (Levenshtein ≤ threshold)
   */
  targetWordMode: 'exact' | 'family' | 'missing' | 'typo_suspected';
  /** 0–100 quality estimate based on local rules. */
  score: number;
  /** Primary Turkish-language feedback shown to the user. */
  feedbackTr: string;
  /** Ordered list of issues (empty = none detected). */
  issues: LocalAnalysisIssue[];
  /** Grammar- and cosmetic-corrected sentence, when available. */
  correctedSentence?: string;
  /** 0–1 confidence in the result. */
  confidence: number;
  /**
   * Low-precision structural signals that fired without a confident rule.
   * They are a reason to defer to the detailed analysis, never an error the
   * user is shown or that is merged into the final issue list.
   */
  suspicions: string[];
}

// ─── Rule 1 — modal / neg-aux + "to" + infinitive ────────────────────────────

/**
 * Modal verbs OR negated do-support followed by "to + infinitive" — incorrect.
 *
 *   Modal:   "I can to go"        → "I can go"
 *   Neg-aux: "I didn't to explain"  → "I didn't explain"
 *            "She doesn't to provide" → "She doesn't provide"
 *            "We don't to discuss"    → "We don't discuss"
 *
 * Negated do-support + "to" is always wrong: the negative auxiliary already
 * heads the verb phrase; a bare infinitive follows directly, never "to".
 */
const MODAL_TO_INFINITIVE =
  /\b(can|could|will|would|shall|should|may|might|must|didn't|don't|doesn't|won't|wouldn't|couldn't|shouldn't|can't)\s+to\s+([a-z]+)\b/gi;

// ─── Rule 2 — transitive verb + wrong preposition ─────────────────────────────

/**
 * Verbs that take a DIRECT object — no preposition between verb and object.
 *
 * Patterns match ALL inflected forms (base / -s / -ed / -ing) so that
 * "discussed about" is caught as reliably as "discuss about".
 * `replacement` uses '$1' to re-insert the captured verb form, preserving tense.
 */
interface WrongPrepRule {
  pattern:     RegExp;
  replacement: string;
  feedback:    string;
}

const WRONG_PREP_RULES: WrongPrepRule[] = [
  {
    pattern:     /\b(protect(?:s|ed|ing)?)\s+to\b/gi,
    replacement: '$1',
    feedback:    '"protect to" hatalı bir kullanım. "Protect" doğrudan nesne alır — araya "to" girmez. Doğru örnek: "I can protect them."',
  },
  {
    pattern:     /\b(contact(?:s|ed|ing)?)\s+to\b/gi,
    replacement: '$1',
    feedback:    '"contact to" hatalı. "Contact" doğrudan nesne alır. Doğru örnek: "I will contact him."',
  },
  {
    pattern:     /\b(discuss(?:es|ed|ing)?)\s+about\b/gi,
    replacement: '$1',
    feedback:    '"discuss(ed) about" hatalı. "Discuss" doğrudan nesne alır, "about" eklenmez. Doğru örnek: "We discussed the problem."',
  },
  {
    pattern:     /\b(consider(?:s|ed|ing)?)\s+about\b/gi,
    replacement: '$1',
    feedback:    '"consider about" hatalı. "Consider" doğrudan nesne alır, "about" eklenmez. Doğru örnek: "We considered the options." veya "We thought about the options."',
  },
  {
    pattern:     /\b(mention(?:s|ed|ing)?)\s+about\b/gi,
    replacement: '$1',
    feedback:    '"mention about" hatalı. "Mention" doğrudan nesne alır. Doğru örnek: "She mentioned it."',
  },
  {
    pattern:     /\b(marr(?:y|ies|ied|ying))\s+with\b/gi,
    replacement: '$1',
    feedback:    '"marry with" hatalı. "Marry" doğrudan nesne alır. Doğru örnek: "He married her."',
  },
  {
    pattern:     /\b(resembl(?:e|es|ed|ing))\s+to\b/gi,
    replacement: '$1',
    feedback:    '"resemble to" hatalı. "Resemble" doğrudan nesne alır. Doğru örnek: "She resembles her mother."',
  },
  {
    pattern:     /\b(approach(?:es|ed|ing)?)\s+to\b/gi,
    replacement: '$1',
    feedback:    '"approach to" hatalı. "Approach" doğrudan nesne alır. Doğru örnek: "He approached the door."',
  },
  {
    pattern:     /\b(reach(?:es|ed|ing)?)\s+to\b/gi,
    replacement: '$1',
    feedback:    '"reach to" hatalı. "Reach" doğrudan nesne alır. Doğru örnek: "We reached the station."',
  },
  {
    pattern:     /\b(enter(?:s|ed|ing)?)\s+to\b/gi,
    replacement: '$1',
    feedback:    '"enter to" hatalı. "Enter" doğrudan nesne alır. Doğru örnek: "She entered the room."',
  },
  {
    pattern:     /\b(discover(?:s|ed|ing)?)\s+to\b/gi,
    replacement: '$1',
    feedback:    '"discover" fiilinden sonra "to" kullanılmamalı — "discover" doğrudan nesne alır. Doğru örnek: "I discovered new places."',
  },
  {
    pattern:     /\b(explain(?:s|ed|ing)?)\s+about\b/gi,
    replacement: '$1',
    feedback:    '"explain about" hatalı. "Explain" doğrudan nesne alır. Doğru örnek: "He explained the rule."',
  },
  {
    pattern:     /\b(await(?:s|ed|ing)?)\s+for\b/gi,
    replacement: '$1',
    feedback:    '"await for" hatalı. "Await" doğrudan nesne alır. Doğru örnek: "We await your reply."',
  },
  {
    pattern:     /\b(lack(?:s|ed|ing)?)\s+of\b/gi,
    replacement: '$1',
    feedback:    '"lack of" bu bağlamda hatalı. "Lack" doğrudan nesne alır. Doğru örnek: "She lacks confidence."',
  },
  {
    pattern:     /\b(affect(?:s|ed|ing)?)\s+on\b/gi,
    replacement: '$1',
    feedback:    '"affect on" hatalı. "Affect" doğrudan nesne alır — araya "on" girmez. Doğru örnek: "This decision affects everyone."',
  },
  // ── Preposition errors where a specific preposition is always required ────
  {
    // "arrive to the station" → "arrive at the station"
    // "arrive in" (city/country) is also correct but much harder to misuse; we
    // only rewrite "arrive to" which is never standard.
    pattern:     /\b(arriv(?:e|es|ed|ing))\s+to\b/gi,
    replacement: '$1 at',
    feedback:    '"arrive to" hatalı — "arrive" preposition olarak "to" değil "at" (belirli yer için) veya "in" (şehir/ülke için) alır. Doğru örnek: "She arrived at the station."',
  },
  {
    // "interested about science" → "interested in science"
    // Only the adjective form "interested" is flagged; "interesting about" is a valid phrase.
    pattern:     /\binterested\s+about\b/gi,
    replacement: 'interested in',
    feedback:    '"interested about" hatalı — "interested" preposition olarak "in" alır. Doğru örnek: "She is interested in science."',
  },
  {
    // "congratulate you for your success" → "congratulate you on your success"
    pattern:     /\b(congratulat(?:e|es|ed|ing))\s+for\b/gi,
    replacement: '$1 on',
    feedback:    '"congratulate for" hatalı — "congratulate" preposition olarak "on" alır. Doğru örnek: "I congratulate you on your achievement."',
  },
  {
    // "provide/give/offer support on users" → "support for users"
    // Restricts to the multi-word phrase to avoid flagging e.g. "the support on the shelf"
    pattern:     /\b((?:provide|give|offer)(?:s|d|ing)?)\s+support\s+on\b/gi,
    replacement: '$1 support for',
    feedback:    '"support on" hatalı — "provide/give/offer support" sonrasında "on" değil "for" kullanılır. Doğru örnek: "provide support for new users."',
  },
  {
    // "insist for doing it" → "insist on doing it"
    pattern:     /\b(insist(?:s|ed|ing)?)\s+for\b/gi,
    replacement: '$1 on',
    feedback:    '"insist for" hatalı — "insist" preposition olarak "on" alır. Doğru örnek: "She insisted on leaving early."',
  },
  {
    // "consist from/with parts" → "consist of parts"
    pattern:     /\b(consist(?:s|ed|ing)?)\s+(?:from|with|in)\b/gi,
    replacement: '$1 of',
    feedback:    '"consist from/with/in" hatalı — "consist" preposition olarak "of" alır. Doğru örnek: "The team consists of five people."',
  },
  {
    // "cope with" is CORRECT; "cope about/from/for" is not
    pattern:     /\b(cop(?:e|es|ed|ing))\s+(?:about|from|for)\b/gi,
    replacement: '$1 with',
    feedback:    '"cope about/from/for" hatalı — "cope" preposition olarak "with" alır. Doğru örnek: "She coped with the difficulty."',
  },
  {
    // "graduate from university" is correct; "graduate of/in/to" is not
    // Note: "graduate in [subject]" can be valid in British English; we only flag "graduate to"
    pattern:     /\b(graduat(?:e|es|ed|ing))\s+to\b/gi,
    replacement: '$1 from',
    feedback:    '"graduate to" hatalı — "graduate" preposition olarak "from" alır. Doğru örnek: "She graduated from university."',
  },
  {
    // "describe about X" → "describe X"
    pattern:     /\b(describ(?:e|es|ed|ing))\s+about\b/gi,
    replacement: '$1',
    feedback:    '"describe about" hatalı — "describe" doğrudan nesne alır, "about" eklenmez. Doğru: "describe the situation".',
  },
  {
    // "emphasize on/about X" → "emphasize X"
    pattern:     /\b(emphasiz(?:e|es|ed|ing))\s+(?:on|about)\b/gi,
    replacement: '$1',
    feedback:    '"emphasize on/about" hatalı — "emphasize" doğrudan nesne alır. Doğru: "emphasize the importance".',
  },
  {
    // "support(s|ed|ing) about X" → "support X"
    // "support" is transitive; "about" is never the correct preposition here.
    // NOTE: "talked about support", "about support for…" are NOT matched (wrong order).
    pattern:     /\b(support(?:s|ed|ing)?)\s+about\b/gi,
    replacement: '$1',
    feedback:    '"support about" hatalı — "support" doğrudan nesne alır, "about" eklenmez. Doğru örnek: "He supported the team."',
  },
];

// ─── Rule 4 support — singular noun be-agreement sets ────────────────────────
//
// Collective nouns, semantic plurals, and irregular plurals that are correct
// with "are" in some contexts and must never be flagged.
const _SING_NOUN_EXCEPTIONS = new Set([
  'people', 'children', 'men', 'women', 'cattle', 'police', 'fish',
  'team', 'family', 'staff', 'government', 'committee', 'board',
  'jury', 'crew', 'public', 'majority', 'minority', 'media', 'data',
  // invariant nouns: identical singular and plural form
  'species', 'series', 'means', 'sheep', 'deer', 'aircraft', 'offspring',
]);

// All app-vocabulary nouns that are unambiguously singular.
// Built once at module load (~252 entries); zero runtime cost per grammar call.
const VOCAB_SINGULAR_NOUNS: Set<string> = new Set(
  getLocalWords()
    .filter(w => w.partOfSpeech === 'noun' && !_SING_NOUN_EXCEPTIONS.has(w.word.toLowerCase()))
    .map(w => w.word.toLowerCase()),
);

// Words that can follow "a / an" and still correctly take "are".
// e.g. "a few are here", "a couple are coming".
const _ARTICLE_ARE_SKIP = new Set([
  'few', 'lot', 'couple', 'number', 'variety', 'range', 'series',
  'kind', 'sort', 'pair', 'bit', 'group', 'set', 'team', 'majority',
  'minority', 'handful', 'bunch',
]);

// ─── Rule 3 — 3rd-person singular subject–verb agreement ──────────────────────

/**
 * Common English verb base forms checked for 3rd-person singular agreement.
 *
 * Word-boundary matching (`\b…\b`) ensures "support" never accidentally
 * matches inside "supports", "supported", or "supporting".
 *
 * Irregular 3rd-person forms: have → has, do → does, be → is.
 */
const THIRD_PERSON_VERBS: readonly string[] = [
  // core high-frequency
  'have', 'do', 'say', 'get', 'make', 'go', 'know', 'take', 'see', 'come',
  'think', 'want', 'give', 'use', 'find', 'tell', 'ask', 'seem', 'feel',
  'try', 'leave', 'call', 'keep', 'let', 'begin', 'show', 'hear', 'play',
  'run', 'move', 'live', 'hold', 'bring', 'write', 'mean', 'read', 'spend',
  'grow', 'open', 'walk', 'win', 'sit', 'stand', 'lose', 'pay', 'meet',
  'fall', 'send', 'build', 'stay', 'cut', 'put', 'draw', 'eat', 'choose',
  'lead', 'set', 'look',
  // academic / learner vocabulary
  'support', 'help', 'work', 'need', 'provide', 'include', 'continue',
  'learn', 'change', 'follow', 'stop', 'create', 'speak', 'buy', 'wait',
  'serve', 'expect', 'reach', 'remain', 'suggest', 'raise', 'sell',
  'require', 'report', 'decide', 'pull', 'break', 'wish', 'improve',
  'describe', 'act', 'develop', 'produce', 'add', 'involve', 'enter',
  'count', 'allow', 'start', 'turn', 'cover', 'reduce', 'push', 'operate',
  'check', 'contain', 'achieve', 'record', 'accept', 'control', 'place',
  'receive', 'explain', 'appear', 'become', 'happen', 'cause', 'represent',
  'affect', 'enable', 'protect', 'connect', 'handle', 'manage', 'store',
  'belong', 'depend', 'exist', 'fail', 'form', 'matter', 'perform', 'relate',
  'replace', 'result', 'return', 'reveal', 'solve', 'spread', 'succeed',
  'suffer', 'tend', 'treat', 'understand', 'vary', 'like', 'love', 'consider',
  'remember',
  // common words absent from previous list
  'increase', 'decrease', 'rise', 'drop', 'earn', 'study', 'close', 'apply',
  'complete', 'focus', 'join', 'pass', 'practice', 'refuse', 'save', 'share',
  'teach', 'watch', 'compare', 'damage', 'engage', 'evaluate', 'explore',
  'ignore', 'maintain', 'mention', 'modify', 'obtain', 'predict', 'promote',
  'prove', 'realize', 'recognize', 'reflect', 'remove', 'research', 'respond',
  'review', 'select', 'submit', 'transform', 'verify', 'view', 'combine',
  'measure', 'monitor', 'observe', 'prefer', 'purchase', 'attempt', 'define',
  'demonstrate', 'determine', 'discover', 'confirm', 'test', 'visit', 'warn',
  'claim', 'argue', 'assume', 'note', 'notice', 'propose', 'prepare', 'plan',
  'finish', 'request', 'examine', 'identify', 'extend', 'limit', 'indicate',
  'introduce', 'employ', 'establish',
  // additional verbs for Pass 5 (-ed past tense detection)
  'talk',
  // common vocabulary target words
  'express', 'discover',
];

/** Converts a verb base form to its 3rd-person singular present simple form. */
function toThirdPersonSingular(verb: string): string {
  const v = verb.toLowerCase();
  if (v === 'have') return 'has';
  if (v === 'do')   return 'does';
  if (v === 'be')   return 'is';
  if (/(?:s|sh|ch|x|o)$/.test(v)) return v + 'es';
  if (/[^aeiou]y$/.test(v))        return v.slice(0, -1) + 'ies';
  return v + 's';
}

/**
 * Converts a regular past/participle -ed form back to an approximate base form.
 *
 *   tried      → try        (remove -ied, add -y)
 *   stopped    → stop       (doubled final consonant + ed)
 *   considered → consider   (remove -ed)
 *   helped     → help       (remove -ed)
 */
function edToBase(verb: string): string {
  const v = verb.toLowerCase();
  if (v.endsWith('ied'))                         return v.slice(0, -3) + 'y';
  if (/([bcdfghjklmnpqrstvwxz])\1ed$/.test(v))   return v.slice(0, -3);
  if (v.endsWith('ed') && v.length >= 4)          return v.slice(0, -2);
  return v;
}

// ── Rule 3 precision data ─────────────────────────────────────────────────────
//
// Rule 3's patterns are deliberately broad.  Measured on the app's own 1 000
// correct example sentences they fired on ~110 of them: "a pencil TO write"
// (infinitive), "the city AND move" (coordination), "the birds like" (plural
// subject), "going for a long walk" (adjective + noun object), "She put" (past
// tense identical to the base form), "recommended that he check" (subjunctive).
// Each candidate is therefore classified:
//   'error'      → confident agreement error: blocks success, may be corrected
//   'suspicion'  → plausible but ambiguous: defers to the detailed analysis
//   null         → a known valid construction: ignored

/** Verbs whose simple past is identical to the base form ("She put…", "The fire spread…"). */
const _PAST_EQUALS_BASE = new Set([
  'put', 'cut', 'set', 'let', 'hit', 'hurt', 'shut', 'spread', 'cost', 'read',
  'quit', 'bet', 'burst', 'cast', 'split', 'broadcast', 'upset',
]);

/** Closed-class words that can never be the head noun of a subject phrase. */
const _NON_NOUN_FUNCTION_WORDS = new Set([
  'to', 'and', 'or', 'but', 'nor', 'so', 'of', 'for', 'in', 'on', 'at', 'with',
  'from', 'by', 'as', 'than', 'into', 'onto', 'about', 'over', 'under', 'after',
  'before', 'through', 'during', 'without', 'within', 'between', 'near', 'off',
  'up', 'down', 'out', 'who', 'whom', 'whose', 'which', 'that', 'what', 'where',
  'when', 'why', 'how', 'i', 'you', 'he', 'she', 'it', 'we', 'they', 'me', 'him',
  'us', 'them', 'not', 'very', 'too', 'also', 'if', 'because', 'while',
]);

/** Irregular / invariant plurals that legitimately take a base-form verb. */
const _IRREGULAR_PLURAL_NOUNS = new Set([
  'children', 'people', 'men', 'women', 'feet', 'teeth', 'mice', 'geese',
  'police', 'cattle', 'data', 'media', 'criteria', 'phenomena',
]);

/** Words that open a new clause, so a determiner right after them starts a subject. */
const _CLAUSE_OPENERS = new Set([
  'and', 'but', 'or', 'so', 'because', 'when', 'while', 'if', 'although',
  'though', 'since', 'after', 'before', 'until', 'unless', 'whereas', 'that',
  'where', 'once', 'whenever',
]);

/** Sentence-initial adverbials that may precede a subject ("Every day my brother …"). */
const _FRONTED_ADVERBIAL_RE =
  /^\s*(?:(?:every|each)\s+(?:day|morning|afternoon|evening|night|week|weekend|month|year|summer|winter|spring|autumn|time)|today|now|usually|often|sometimes|always|nowadays|generally|normally|then|also)\s*,?\s*$/i;

/** "that"-clauses after these words use the base-form subjunctive ("recommended that he check"). */
const _MANDATIVE_THAT_RE =
  /\b(?:suggest|suggests|suggested|recommend|recommends|recommended|insist|insists|insisted|demand|demands|demanded|require|requires|required|propose|proposes|proposed|request|requests|requested|ask|asks|asked|urge|urges|urged|important|essential|necessary|vital|crucial)\b[^.!?]*\bthat\s*$/i;

/** "it" after these verbs is an object followed by a bare infinitive ("made it happen"). */
const _BARE_INFINITIVE_OBJECT_VERB_RE =
  /\b(?:make|makes|made|making|let|lets|letting|help|helps|helped|helping|have|has|had|having|see|sees|saw|watch|watches|watched|hear|hears|heard|feel|feels|felt)\s*$/i;

/** Finite forms that show the preceding word is a noun, not a verb ("The bus stop IS…"). */
const _FINITE_AFTER_NOUN_RE =
  /^(?:am|is|are|was|were|has|had|have|does|did|do|can|could|will|would|shall|should|may|might|must)$/i;

const _TRAILING_ADVERB_RE =
  /\s*\b(?:[a-z]+ly|always|usually|often|never|sometimes|also|then|now|still|just|soon|later|today|tonight)\s*$/i;

function _isClauseInitial(prefix: string): boolean {
  let trimmed = prefix.trim();
  // "…, and finally our manager say": adverbs between the clause opener and
  // the subject do not stop it being clause-initial.
  for (let k = 0; k < 2 && _TRAILING_ADVERB_RE.test(trimmed); k++) {
    trimmed = trimmed.replace(_TRAILING_ADVERB_RE, '').trim();
  }
  if (trimmed === '') return true;
  if (/[,;:]$/.test(trimmed)) return true;
  const last = trimmed.split(/\s+/).pop()!.toLowerCase().replace(/[^a-z']/g, '');
  if (_CLAUSE_OPENERS.has(last)) return true;
  return _FRONTED_ADVERBIAL_RE.test(trimmed);
}

function _isPluralNounForm(word: string): boolean {
  const w = word.toLowerCase();
  if (_IRREGULAR_PLURAL_NOUNS.has(w)) return true;
  return w.length > 3 && w.endsWith('s') && !/(?:ss|us|is|ics)$/.test(w);
}

type _Rule3Class = 'error' | 'suspicion';

interface _Rule3Candidate {
  cls: _Rule3Class;
  feedback: string;
  /** Sentence with only this verb inflected. */
  corrected: string;
}

/**
 * Enumerates every Rule 3 candidate (broad match) and classifies it.
 * Candidates that are known valid constructions are not returned.
 */
function _thirdPersonCandidates(sentence: string): { candidates: _Rule3Candidate[] } {
  const verbAlt = [...new Set(THIRD_PERSON_VERBS)].join('|');
  const candidates: _Rule3Candidate[] = [];

  const inflectAt = (verbStart: number, verb: string): string => {
    const fixed = sentence.slice(0, verbStart) + toThirdPersonSingular(verb) + sentence.slice(verbStart + verb.length);
    return cosmeticFix(fixed) ?? fixed;
  };

  // ── Pattern A: pronoun (he / she / it) + base-form verb ─────────────────
  // Up to two frequency adverbs may sit between subject and verb ("He always forget").
  const gap = '(?:(?:always|usually|often|never|sometimes|also|really|just|still|only|rarely|seldom|generally|normally)\\s+){0,2}';
  const pronounRe = new RegExp(`\\b(he|she|it)\\s+${gap}(${_allVerbAlt()})\\b`, 'gi');
  let mA: RegExpExecArray | null;
  while ((mA = pronounRe.exec(sentence)) !== null) {
    // Skip when the pronoun is preceded by an auxiliary or modal — this means
    // the sentence is in inverted question form (did/does/can/will/how does …)
    // and the base verb after the subject is required, not an agreement error.
    //   "Did she provide enough?"  → "did" precedes "she" → skip ✓
    //   "How does she manage?"     → "does" precedes "she" → skip ✓
    //   "She provide support."     → no aux before "she" → fire ✓
    const prefix = sentence.slice(0, mA.index);
    const before = prefix.trim().split(/\s+/).pop()?.toLowerCase() ?? '';
    const isInvertedQ = /^(did|do|does|can|could|will|would|shall|should|may|might|must|has|have|had)$/.test(before);
    if (isInvertedQ) continue;
    // A wh-word directly before the pronoun ("What she provide…?", "How he
    // manage…?") is NOT an inversion: the do-support is missing, so the base
    // form is wrong either way and the candidate is classified below.
    const subj = mA[1];
    const verb = mA[2];
    if (_MANDATIVE_THAT_RE.test(prefix)) continue;                                   // subjunctive
    if (subj.toLowerCase() === 'it' && _BARE_INFINITIVE_OBJECT_VERB_RE.test(prefix)) continue; // "made it happen"
    const verbStart = mA.index + mA[0].length - verb.length;
    const cls: _Rule3Class = _PAST_EQUALS_BASE.has(verb.toLowerCase()) ? 'suspicion' : 'error';
    // Direct question without do-support: "What she provide…?" → the fix is
    // "What does she provide…?", NOT "provides" (which would still be wrong).
    // Only a sentence-initial wh-word: "Do you know what he want?" is an
    // embedded question — no inversion, the fix there is "wants".
    const whMatch = /^\s*(what|where|when|why|how|which)\s*$/i.exec(prefix);
    if (whMatch && /\?\s*$/.test(sentence)) {
      const fixed = sentence.slice(0, mA.index) + `does ${subj} ${verb}` + sentence.slice(mA.index + mA[0].length);
      candidates.push({
        cls,
        feedback:  `"${whMatch[1]} ${subj} ${verb}" hatalı — soru cümlesinde özneden önce yardımcı fiil gelir. Doğrusu: "${whMatch[1]} does ${subj} ${verb}".`,
        corrected: cosmeticFix(fixed) ?? fixed,
      });
      continue;
    }
    candidates.push({
      cls,
      feedback:  `"${subj} … ${verb}" hatalı — "${subj}" öznesinden sonra fiil 3. tekil şahıs eki almalı. Doğrusu: "${toThirdPersonSingular(verb)}".`,
      corrected: inflectAt(verbStart, verb),
    });
  }

  // ── Pattern B: determiner + (optional modifier) + noun + base-form verb ──
  //
  // The optional middle word `(?:\\w+\\s+)?` extends coverage from 2-word
  // subjects ("this system help") to 3-word subjects ("the support team help",
  // "the customer service fail").  The negative lookahead on compound-noun
  // head words still prevents false positives like "the program support team".
  const compoundNounHeads =
    'team|group|system|center|centre|service|staff|network|manager|handler|' +
    'worker|agent|officer|coordinator|specialist|provider|unit|department|' +
    'committee|board|council|operation|process|structure|function|program|' +
    'programme|framework|platform|tool|approach|method|strategy|policy|' +
    'type|level|rate|role|plan|task|mode|phase|stage|step|base|side|line|point';

  const nounPhraseRe = new RegExp(
    `\\b((?:this|that|the|a|an|my|your|his|her|its|our|their|every|each)\\s+(?:\\w+\\s+)?\\w+)` +
    `\\s+(${verbAlt})\\b(?=\\s+(?!(?:${compoundNounHeads})\\b)\\S)`,
    'gi',
  );
  let mB: RegExpExecArray | null;
  while ((mB = nounPhraseRe.exec(sentence)) !== null) {
    // If the captured subject phrase already contains a modal (e.g. "the school
    // can provide"), the sentence is grammatically valid — the modal takes the
    // base-form verb, not the subject.  Don't treat it as a sv-agreement error.
    if (/\b(?:can|could|will|would|shall|should|may|might|must|need|dare)\b/i.test(mB[1])) continue;
    // If the captured subject phrase already contains a finite be-verb (is/are/
    // was/were/am), the sentence already has its main predicate and the word
    // matched as "verb" is actually a noun in a prepositional phrase.
    // e.g. "This is about support for the community." → "This is about" is
    // incorrectly captured as subject phrase; "support" is the noun, not the verb.
    if (/\b(?:is|are|was|were|am)\b/i.test(mB[1])) continue;
    // If the candidate verb is immediately followed by "of", this is almost
    // certainly a noun-slot misuse ("A clear describe of…", "The consider of…")
    // rather than a subject-verb agreement error.  Producing "describes" would
    // be a misleading correction; suppress Pattern B for this case.
    const afterMatch = sentence.slice(mB.index + mB[0].length).trimStart();
    if (/^of\b/i.test(afterMatch)) continue;

    const subjectPhrase = mB[1];
    const verb = mB[2];
    const phraseWords = subjectPhrase.toLowerCase().split(/\s+/).slice(1);
    // A frequency adverb may sit between subject and verb: "Our teacher always give".
    while (phraseWords.length > 1 && (_GAP_ADVERBS.has(phraseWords[phraseWords.length - 1]) || /ly$/.test(phraseWords[phraseWords.length - 1]))) {
      phraseWords.pop();
    }
    const head = phraseWords[phraseWords.length - 1];
    const prefix = sentence.slice(0, mB.index);
    // "One of my colleagues work…": the subject is "one", whatever the noun.
    const ofMatch = /\b(?:one|each|either|neither)\s+of\s*$/i.exec(prefix);
    const singularOf = !!ofMatch && _isClauseInitial(prefix.slice(0, ofMatch.index));
    const nextWord = (afterMatch.split(/\s+/)[0] ?? '').toLowerCase().replace(/[^a-z']/g, '');

    if (phraseWords.some(w => _NON_NOUN_FUNCTION_WORDS.has(w) || _GAP_ADVERBS.has(w))) continue; // "a pencil to write"
    if (!singularOf && phraseWords.some(w => _isPluralNounForm(w))) continue; // "the birds like", "My colleagues often work"
    // Adjective / participle head: the matched "verb" is the noun ("his planned move").
    if (/ed$/.test(head) || _VOCAB_ADJECTIVES.has(head)) continue;
    // "-ing" head is ambiguous: "the rising cost" (participle) vs "The building
    // give…" / "The king rule…" (noun subject) → suspicion, never ignored.
    const ingHead = /ing$/.test(head);
    if (_FINITE_AFTER_NOUN_RE.test(nextWord)) continue;                      // "The bus stop is"
    if (!singularOf && !_isClauseInitial(prefix)) continue;                  // object NP: "for a long walk"
    // "My sister and her husband run…": "and" joining two noun phrases forms a
    // plural subject, unless a finite verb precedes it in the same clause.
    // ("…or…" is excluded: the verb agrees with the nearest subject, so "My
    // boss or his assistant want" is still an error; "I came home and my
    // brother help me" keeps its error because "came" precedes the "and".)
    const coord = /^(.*?)\band\s*$/i.exec(prefix);
    if (coord) {
      const leftClause = coord[1].split(/[,;:]|\b(?:because|when|while|if|although|though|since|after|before|until|unless|that|who|which)\b/i).pop() ?? '';
      if (leftClause.trim() !== '' && !_localHasFiniteVerb(leftClause) && !_hasFiniteVerbLexicon(leftClause)) continue;
    }

    const ambiguous = ingHead || _PAST_EQUALS_BASE.has(verb.toLowerCase()) || _SING_NOUN_EXCEPTIONS.has(head);
    const verbStart = mB.index + mB[0].length - verb.length;
    candidates.push({
      cls:       ambiguous ? 'suspicion' : 'error',
      feedback:  `"${subjectPhrase} ${verb}" hatalı — tekil özne kullandığında fiil 3. tekil şahıs eki almalı. Doğrusu: "${subjectPhrase} ${toThirdPersonSingular(verb)}".`,
      corrected: inflectAt(verbStart, verb),
    });
  }

  return { candidates };
}

/**
 * Checks for 3rd-person singular subject–verb agreement errors.
 *
 *   Pattern A — pronoun subject:    "he/she/it" immediately + base-form verb
 *   Pattern B — noun-phrase subject: clause-initial det + singular noun + base-form verb
 *
 * Returns only confident errors; ambiguous candidates surface as suspicions.
 */
function _checkThirdPersonSingular(
  sentence: string,
): { feedback: string; corrected: string } | null {
  const hit = _thirdPersonCandidates(sentence).candidates.find(c => c.cls === 'error');
  return hit ? { feedback: hit.feedback, corrected: hit.corrected } : null;
}


// ─── Rule 3 support — noun-slot detection for verb-pattern rules ────────────
//
// Rules 2 and 15 match a verb followed by a wrong preposition / "to"
// ("approach to", "lack of", "practice to").  The same words are common nouns:
// "a pragmatic approach to solving", "Lack of sleep", "years of practice to
// speak".  A match whose first word sits in a noun slot is not a verb-pattern
// error and must not fire.

const _NOUN_SLOT_DETERMINERS = new Set([
  'a', 'an', 'the', 'this', 'that', 'these', 'those', 'my', 'your', 'his', 'her',
  'its', 'our', 'their', 'some', 'any', 'no', 'every', 'each', 'much', 'more',
  'less', 'little', 'enough', 'such',
]);
const _NOUN_SLOT_PREPOSITIONS = new Set([
  'of', 'for', 'in', 'on', 'with', 'without', 'about', 'by', 'from', 'through',
]);

/** Verb-pattern words that are also common nouns ("an approach to", "lack of"). */
const _VERB_PATTERN_NOUN_HOMOGRAPHS = new Set([
  'approach', 'lack', 'practice', 'increase', 'decrease', 'change', 'need',
  'answer', 'request', 'demand', 'search', 'focus', 'access', 'contact', 'visit',
  'return', 'support', 'help', 'promise', 'attempt', 'plan', 'study', 'review',
]);
const _ADJECTIVE_SUFFIX_RE = /(?:al|ic|ive|ous|ful|less|ent|ant|ble|ar|ary|ory|ish)$/;

/** True when the word starting at `offset` is grammatically in a noun position. */
function _isNounSlot(sentence: string, offset: number, matchText: string): boolean {
  const word = matchText.trim().split(/\s+/)[0].toLowerCase();
  // Only a bare (uninflected) word that is also a common noun can be a noun:
  // "suggested to", "a big affect on" stay verb-pattern errors.
  if (!_VERB_PATTERN_NOUN_HOMOGRAPHS.has(word) && !VOCAB_SINGULAR_NOUNS.has(word)) return false;
  const prevTokens = sentence.slice(0, offset).toLowerCase().replace(/[^a-z'\s]/g, ' ').split(/\s+/).filter(Boolean);
  // Sentence-initial "X of …" is a noun-phrase subject ("Lack of sleep…").
  if (prevTokens.length === 0) return /\sof$/i.test(matchText.trim());
  const prev = prevTokens[prevTokens.length - 1];
  if (_NOUN_SLOT_DETERMINERS.has(prev) || _NOUN_SLOT_PREPOSITIONS.has(prev)) return true;
  // det + adjective + X ("a pragmatic approach").
  const prev2 = prevTokens[prevTokens.length - 2];
  return !!prev2 && _NOUN_SLOT_DETERMINERS.has(prev2) && (_VOCAB_ADJECTIVES.has(prev) || _ADJECTIVE_SUFFIX_RE.test(prev));
}

/** Like `pattern.test`, but ignores matches whose verb sits in a noun slot. */
function _testVerbSlot(pattern: RegExp, sentence: string): boolean {
  const re = new RegExp(pattern.source, pattern.flags.includes('g') ? pattern.flags : pattern.flags + 'g');
  let m: RegExpExecArray | null;
  while ((m = re.exec(sentence)) !== null) {
    if (!_isNounSlot(sentence, m.index, m[0])) return true;
    if (m[0] === '') re.lastIndex++;
  }
  return false;
}

/** Like `sentence.replace(pattern, replacement)`, but leaves noun-slot matches untouched. */
function _replaceVerbSlots(pattern: RegExp, sentence: string, replacement: string): string {
  const single = new RegExp(pattern.source, pattern.flags.replace('g', ''));
  const global = new RegExp(pattern.source, pattern.flags.includes('g') ? pattern.flags : pattern.flags + 'g');
  return sentence.replace(global, (match: string, ...args: unknown[]) => {
    const offset = args[args.length - 2] as number;
    return _isNounSlot(sentence, offset, match) ? match : match.replace(single, replacement);
  });
}

// ─── Rule 4 — be-verb subject agreement ───────────────────────────────────────

/**
 * Returns true when a candidate corrected sentence ends with "be-verb + bare
 * base-form verb" — a signal that the agreement fix is structurally incomplete.
 *
 * e.g. "I am support"  → true   (should be "I support …" or "I am a support")
 *      "I am happy"    → false  ("happy" is not a verb base form in the list)
 *      "he is going"   → false  (gerund — not in THIRD_PERSON_VERBS)
 *
 * When true, `_checkBeAgreement` omits `corrected` so the UI falls back to
 * the word's example sentence instead of showing a still-wrong correction.
 */
function _isAmbiguousBeCorrection(sentence: string): boolean {
  const m = /\b(?:am|is|are|was|were)\s+([a-z]+)[.!?]?\s*$/i.exec(sentence);
  if (!m) return false;
  return (THIRD_PERSON_VERBS as readonly string[]).includes(m[1].toLowerCase());
}

/**
 * Catches mismatches between the subject pronoun and the form of "be".
 *
 *   I is / I are             → I am
 *   he/she/it am / are       → he/she/it is
 *   we/they/you is / am      → we/they/you are
 *   we/they/you was          → we/they/you were  (past tense)
 *
 * "I were" is intentionally not flagged — valid in the English subjunctive
 * ("If I were you…").
 *
 * `corrected` is omitted when the fix would leave an ambiguous "be + bare verb"
 * structure (e.g. "I am support") — see `_isAmbiguousBeCorrection`.
 */
function _checkBeAgreement(
  sentence: string,
): { feedback: string; corrected?: string } | null {
  // I + is/are → am
  // "My sister and I are…" is a plural subject — not an "I are" error.
  if (/\bI\s+(?:is|are)\b/i.test(sentence) && !/\band\s+I\s+are\b/i.test(sentence)) {
    const m = /\bI\s+(is|are)\b/i.exec(sentence)!;
    const fixed = sentence.replace(/\bI\s+(?:is|are)\b/gi, 'I am');
    const corrected = cosmeticFix(fixed) ?? fixed;
    return {
      feedback:  `"I ${m[1]}" hatalı — "I" öznesinden sonra "am" kullanılır. Doğrusu: "I am".`,
      ...(_isAmbiguousBeCorrection(corrected) ? {} : { corrected }),
    };
  }
  // he/she/it + am/are → is
  {
    const m = /\b(he|she|it)\s+(am|are)\b/i.exec(sentence);
    if (m) {
      const fixed = sentence.replace(/\b(he|she|it)\s+(?:am|are)\b/gi, (_, s) => `${s} is`);
      const corrected = cosmeticFix(fixed) ?? fixed;
      return {
        feedback:  `"${m[1]} ${m[2]}" hatalı — "he/she/it" öznesinden sonra "is" kullanılır. Doğrusu: "${m[1]} is".`,
        ...(_isAmbiguousBeCorrection(corrected) ? {} : { corrected }),
      };
    }
  }
  // we/they/you + is/am → are
  {
    const m = /\b(we|they|you)\s+(is|am)\b/i.exec(sentence);
    if (m) {
      const fixed = sentence.replace(/\b(we|they|you)\s+(?:is|am)\b/gi, (_, s) => `${s} are`);
      const corrected = cosmeticFix(fixed) ?? fixed;
      return {
        feedback:  `"${m[1]} ${m[2]}" hatalı — "we/they/you" öznesinden sonra "are" kullanılır. Doğrusu: "${m[1]} are".`,
        ...(_isAmbiguousBeCorrection(corrected) ? {} : { corrected }),
      };
    }
  }
  // we/they/you + was → were (past)
  {
    const m = /\b(we|they|you)\s+was\b/i.exec(sentence);
    if (m) {
      const fixed = sentence.replace(/\b(we|they|you)\s+was\b/gi, (_, s) => `${s} were`);
      const corrected = cosmeticFix(fixed) ?? fixed;
      return {
        feedback:  `"${m[1]} was" hatalı — "we/they/you" geçmiş zamanda "were" alır. Doğrusu: "${m[1]} were".`,
        ...(_isAmbiguousBeCorrection(corrected) ? {} : { corrected }),
      };
    }
  }

  // ── Tier 1: vocabulary singular noun + "are" ──────────────────────────────
  // Scan all occurrences of "word are" and return the first one that is a
  // known unambiguous singular vocabulary noun (not collective / irregular plural).
  {
    const re = /\b(\w+)\s+are\b/gi;
    let m: RegExpExecArray | null;
    while ((m = re.exec(sentence)) !== null) {
      const candidate = m[1].toLowerCase();
      if (!VOCAB_SINGULAR_NOUNS.has(candidate)) continue;
      // Compound-subject guard: "society and culture are" → skip this match.
      const before = sentence.slice(0, m.index).trimEnd();
      if (/\band\s*$/i.test(before)) continue;
      // "The reviews of this hotel are…": the noun sits inside a prepositional
      // phrase after a plural head — the head, not this noun, is the subject.
      const pp = /\b(?:of|in|on|at|for|with|from|near|about|by|to|under|behind|around|across|between)\s+(?:(?:the|a|an|this|that|my|your|his|her|our|their|its)\s+)?(?:[a-z]+\s+)?$/i.exec(before + ' ');
      if (pp && before.slice(0, pp.index).split(/\s+/).some(w => _isPluralNounForm(w.replace(/[^a-z]/gi, '')))) continue;
      const fixed = sentence.replace(
        new RegExp(`\\b${m[1]}\\s+are\\b`, 'gi'),
        `${m[1]} is`,
      );
      return {
        feedback:  `"${m[1]} are" hatalı — "${m[1]}" tekil isim, "are" yerine "is" kullanılmalı. Doğrusu: "${m[1]} is".`,
        corrected: cosmeticFix(fixed) ?? fixed,
      };
    }
  }

  // ── Tier 2: a/an + (singular noun) + "are" ───────────────────────────────
  // "a/an" always precedes singular nouns in standard English, so this
  // construction is wrong regardless of whether the noun is in the vocabulary.
  // Guard: skip quantifiers that legitimately introduce plural meaning ("a few are").
  {
    const re = /\b(a|an)\s+(\w+)\s+are\b/gi;
    let m: RegExpExecArray | null;
    while ((m = re.exec(sentence)) !== null) {
      const noun = m[2].toLowerCase();
      if (_ARTICLE_ARE_SKIP.has(noun)) continue;
      const art  = m[1];
      const fixed = sentence.replace(
        new RegExp(`\\b${art}\\s+${m[2]}\\s+are\\b`, 'gi'),
        `${art} ${m[2]} is`,
      );
      return {
        feedback:  `"${art} ${m[2]} are" hatalı — "${art}" belirleyicisi tekil isimlerle kullanılır, "is" olmalı. Doğrusu: "${art} ${m[2]} is".`,
        corrected: cosmeticFix(fixed) ?? fixed,
      };
    }
  }

  return null;
}

// ─── Rule 5 — do/does subject-auxiliary agreement ─────────────────────────────

/**
 * Catches wrong "do/does" auxiliary form for the grammatical subject.
 *
 *   he/she/it + don't                        → he/she/it + doesn't
 *   I / we / they / you + doesn't            → ... + don't
 *   (this|that|every|each) + noun + don't    → ... + doesn't
 *     e.g. "This decision don't affect anybody."
 */
function _checkDoDoesAgreement(
  sentence: string,
): { feedback: string; corrected: string } | null {
  // he/she/it + don't → doesn't
  {
    const m = /\b(he|she|it)\s+don't\b/i.exec(sentence);
    if (m) {
      const fixed = sentence.replace(/\b(he|she|it)\s+don't\b/gi, (_, s) => `${s} doesn't`);
      return {
        feedback:  `"${m[1]} don't" hatalı — "he/she/it" ile "doesn't" kullanılır. Doğrusu: "${m[1]} doesn't".`,
        corrected: cosmeticFix(fixed) ?? fixed,
      };
    }
  }
  // I/we/they/you + doesn't → don't
  {
    const m = /\b(I|we|they|you)\s+doesn't\b/i.exec(sentence);
    if (m) {
      const fixed = sentence.replace(/\b(I|we|they|you)\s+doesn't\b/gi, (_, s) => `${s} don't`);
      return {
        feedback:  `"${m[1]} doesn't" hatalı — "I/we/they/you" ile "don't" kullanılır. Doğrusu: "${m[1]} don't".`,
        corrected: cosmeticFix(fixed) ?? fixed,
      };
    }
  }
  // (this|that|every|each) + noun + don't → doesn't
  {
    const m = /\b(this|that|every|each)\s+\w+\s+don't\b/i.exec(sentence);
    if (m) {
      const fixed = sentence.replace(
        /\b(this|that|every|each)(\s+\w+\s+)don't\b/gi,
        (_, det, mid) => `${det}${mid}doesn't`,
      );
      return {
        feedback:  `Tekil özne kullandıktan sonra "don't" yerine "doesn't" kullanılmalı. Doğrusu: "doesn't".`,
        corrected: cosmeticFix(fixed) ?? fixed,
      };
    }
  }
  return null;
}

// ─── Rule 6 — modal + past-participle / -ed form ──────────────────────────────

/**
 * After a modal verb (can, could, will, would, shall, should, may, might,
 * must) the main verb must be in its base (infinitive) form.
 * Using a regular past/participle -ed form is a common learner error.
 *
 *   "We should considered other options" → "We should consider other options"
 *   "You must completed this task"       → "You must complete this task"
 *
 * Safety notes:
 *   – "should have considered" is correct (perfect modal): "have" sits between
 *     modal and -ed form, breaking the direct-adjacency match.
 *   – "must be noted" is correct (passive): "be" breaks the match similarly.
 *   – `edToBase()` correction is approximate; feedback is the authoritative guide.
 */
function _checkModalWithParticipleForm(
  sentence: string,
): { feedback: string; corrected?: string } | null {
  const modals = 'can|could|will|would|shall|should|may|might|must';
  const re     = new RegExp(`\\b(${modals})\\s+(\\w+ed)\\b`, 'gi');
  re.lastIndex = 0;
  const m      = re.exec(sentence);
  if (!m) return null;

  const modal  = m[1];
  const edForm = m[2];
  const base   = edToBase(edForm);
  if (base === edForm) return null;

  const fixed = sentence.replace(
    new RegExp(`\\b(${modals})\\s+(${edForm})\\b`, 'gi'),
    (_, mod, v) => `${mod} ${edToBase(v)}`,
  );
  return {
    feedback:  `"${modal} ${edForm}" hatalı — modal fiillerden (can, could, should, will…) sonra fiilin sade hali kullanılmalı, geçmiş zaman/ortaç formu değil. Doğrusu: "${modal} ${base}".`,
    corrected: cosmeticFix(fixed) ?? fixed,
  };
}

// ─── Rule 6b — modal + 3rd-person-singular inflected verb ────────────────────
//
// "can discovers", "should provides", "will manages" are structural errors.
// After a modal the verb MUST be in base form.  Rule 6 catches the -ed case;
// this rule catches the -s/-es/-ies/-has/-does case.
//
// The inflected-form list is derived at module load from THIRD_PERSON_VERBS +
// toThirdPersonSingular(), so it stays in sync automatically.

const _MODAL_INFLECTED_PAIRS: ReadonlyArray<{ inflected: string; base: string }> =
  [...new Set(THIRD_PERSON_VERBS)].map(base => ({
    base,
    inflected: toThirdPersonSingular(base),
  })).filter(({ inflected, base }) => inflected !== base);  // exclude no-change entries

const _MODAL_INFLECTED_RE: RegExp = (() => {
  const modals   = 'can|could|will|would|shall|should|may|might|must';
  const inflectedAlt = _MODAL_INFLECTED_PAIRS.map(p => p.inflected).join('|');
  return new RegExp(`\\b(${modals})\\s+(${inflectedAlt})\\b`, 'gi');
})();

/**
 * Detects modal + 3rd-person-singular inflected verb.
 *
 *   "He can discovers new places"   → "He can discover new places"
 *   "She should provides an example" → "She should provide an example"
 *   "This app will manages tasks"   → "This app will manage tasks"
 *
 * Safety notes:
 *   – "can does" is caught (does → do) ✓
 *   – "could has" is caught (has → have) ✓
 *   – "should have" never fires: "have" is the base, not an inflected form ✓
 *   – inverted questions ("Can she discover?") have base verb → never fire ✓
 */
function _checkModalWithInflectedVerb(
  sentence: string,
): { feedback: string; corrected: string } | null {
  _MODAL_INFLECTED_RE.lastIndex = 0;
  const m = _MODAL_INFLECTED_RE.exec(sentence);
  if (!m) return null;

  const modal    = m[1];
  const inflected = m[2].toLowerCase();
  const pair     = _MODAL_INFLECTED_PAIRS.find(p => p.inflected === inflected);
  if (!pair) return null;

  const base = pair.base;
  const fixed = sentence.replace(
    new RegExp(`\\b(can|could|will|would|shall|should|may|might|must)\\s+(${inflected})\\b`, 'gi'),
    (_, mod) => `${mod} ${base}`,
  );
  return {
    feedback:  `"${modal} ${inflected}" hatalı — modal fiillerden (can, could, should, will…) sonra fiilin sade (yalın) hali kullanılmalı. Doğrusu: "${modal} ${base}".`,
    corrected: cosmeticFix(fixed) ?? fixed,
  };
}

// ─── Rule 7 — double negation ─────────────────────────────────────────────────

/**
 * English does not permit double negation.
 * Detects sentences that contain a negative auxiliary or adverb AND one of
 * the negative indefinite pronouns (nobody, nothing, nowhere, no one).
 *
 *   "This decision don't affect nobody" → "… doesn't affect anybody"
 *   "She didn't tell nothing"           → "… didn't tell anything"
 *
 * Only the negative pronoun is corrected here; subject-auxiliary agreement
 * (if also wrong) will be caught by Rules 4–5.
 */
function _checkDoubleNegation(
  sentence: string,
): { feedback: string; corrected: string } | null {
  const negTrigger =
    /\b(don't|doesn't|didn't|won't|wouldn't|couldn't|shouldn't|can't|mustn't|never|not)\b/i;
  if (!negTrigger.test(sentence)) return null;

  const negMap: Record<string, string> = {
    nobody:   'anybody',
    nothing:  'anything',
    nowhere:  'anywhere',
    'no one': 'anyone',
  };

  for (const [neg, pos] of Object.entries(negMap)) {
    if (new RegExp(`\\b${neg}\\b`, 'i').test(sentence)) {
      const fixed = sentence.replace(new RegExp(`\\b${neg}\\b`, 'gi'), pos);
      return {
        feedback:  `"${neg}" kullanımı çift olumsuzluk oluşturuyor — İngilizcede bir cümlede iki olumsuz ifade kullanılmaz. "${neg}" yerine "${pos}" kullanılmalı.`,
        corrected: cosmeticFix(fixed) ?? fixed,
      };
    }
  }
  return null;
}

// ─── Rule 8 — 1st / 2nd / plural subject + 3rd-singular inflected verb ────────

/**
 * Mirror of Rule 3: catches sentences where a 1st-person, 2nd-person, or
 * plural subject is paired with a 3rd-person singular verb form.
 *
 *   "I goes to school"   → "I go"
 *   "They makes dinner"  → "They make"
 *   "I has a problem"    → "I have"
 *   "They does the work" → "They do"
 */
function _checkPluralSubjectInflectedVerb(
  sentence: string,
): { feedback: string; corrected: string } | null {
  const inflectedToBase: Record<string, string> = {};
  for (const base of _ALL_VERB_BASES) {
    inflectedToBase[toThirdPersonSingular(base)] = base;
  }
  const inflectedAlt = Object.keys(inflectedToBase).join('|');

  // Up to two frequency adverbs may sit between subject and verb ("I usually walks").
  const gap = '((?:(?:always|usually|often|never|sometimes|also|really|just|still|only|rarely|seldom|generally|normally)\\s+){0,2})';
  const re = new RegExp(`\\b(I|we|they|you)\\s+${gap}(${inflectedAlt})\\b`, 'i');
  const m  = re.exec(sentence);
  if (!m) return null;

  const subj      = m[1];
  const inflected = m[3].toLowerCase();
  const base      = inflectedToBase[inflected] ?? inflected;

  const corrected = sentence.replace(
    new RegExp(`\\b(I|we|they|you)\\s+${gap}(${inflected})\\b`, 'gi'),
    (_, s, g) => `${s} ${g ?? ''}${base}`,
  );
  return {
    feedback:  `"${subj} ${inflected}" hatalı — "${subj}" öznesinden sonra fiilin sade (yalın) hali kullanılır. Doğrusu: "${subj} ${base}".`,
    corrected: cosmeticFix(corrected) ?? corrected,
  };
}

// ─── Rule 9 — a / an article mismatch ─────────────────────────────────────────

/**
 * Detects indefinite article misuse:
 *   "a apple"  → "an apple"   (vowel-initial word → "an")
 *   "an book"  → "a book"     (consonant-initial word → "a")
 *
 * Safeguards:
 *   – Only matches words ≥ 3 chars, skips all-uppercase acronyms (USB, EU…).
 *   – "h" words excluded from the "an + consonant" check to avoid flagging
 *     "an hour", "an honest person", "an historic event".
 */
function _checkArticle(
  sentence: string,
): { feedback: string; corrected: string } | null {
  // "a" before vowel-initial word
  // NOTE: `i` flag is required so that "A apple" (capitalised at sentence
  // start) is caught as reliably as lowercase "a apple".
  {
    // Vowel letters pronounced /j/ or /w/ take "a": "a university", "a useful",
    // "a European", "a one-day trip".
    const re = /\ba\s+(?!(?:uni(?!nt|nf|ns|nh|nd|mp|mag)|use|usu|uti|ure|uro|eu|ewe|one\b|once)\w*)([aeiouAEIOU][a-zA-Z]{2,})\b/gi;
    re.lastIndex = 0;
    const m = re.exec(sentence);
    if (m && m[1] !== m[1].toUpperCase()) {
      const fixed = sentence.replace(re, (_, w) => `an ${w}`);
      return {
        feedback:  `"a ${m[1]}" hatalı — sesli harfle başlayan kelimelerden önce "an" kullanılır. Doğrusu: "an ${m[1]}".`,
        corrected: cosmeticFix(fixed) ?? fixed,
      };
    }
  }
  // "an" before consonant-initial word (h excluded)
  {
    const re = /\ban\s+([bcdfgjklmnpqrstvwxyzBCDFGJKLMNPQRSTVWXYZ][a-zA-Z]{1,})\b/g;
    re.lastIndex = 0;
    const m = re.exec(sentence);
    if (m && m[1] !== m[1].toUpperCase()) {
      const fixed = sentence.replace(
        /\ban(\s+)([bcdfgjklmnpqrstvwxyzBCDFGJKLMNPQRSTVWXYZ][a-zA-Z]{1,})\b/g,
        (_, sp, w) => `a${sp}${w}`,
      );
      return {
        feedback:  `"an ${m[1]}" hatalı — ünsüz harfle başlayan kelimelerden önce "a" kullanılır. Doğrusu: "a ${m[1]}".`,
        corrected: cosmeticFix(fixed) ?? fixed,
      };
    }
  }
  return null;
}

// ─── Rule 10 — irregular past form after "to" / negative auxiliaries ──────────

/**
 * After "to" and after negative/modal auxiliaries, the verb must be in its
 * base (infinitive) form.  Using an irregular past tense form is a common
 * learner error.
 *
 *   "I want to went home"   → "I want to go home"
 *   "She didn't came back"  → "She didn't come back"
 *
 * Only pairs where past ≠ base are included, preventing false positives on
 * verbs like cut, put, let (where past = base = same spelling).
 */
const IRREGULAR_PAST_TO_BASE: Readonly<Record<string, string>> = {
  went: 'go',     ran: 'run',    came: 'come',   made: 'make',
  took: 'take',   gave: 'give',  got: 'get',     saw: 'see',
  knew: 'know',   thought: 'think', found: 'find', told: 'tell',
  kept: 'keep',   brought: 'bring', wrote: 'write', sat: 'sit',
  stood: 'stand', lost: 'lose',  paid: 'pay',    met: 'meet',
  left: 'leave',  fell: 'fall',  built: 'build', chose: 'choose',
  led: 'lead',    ate: 'eat',    meant: 'mean',  won: 'win',
  bought: 'buy',  sent: 'send',  broke: 'break', drew: 'draw',
  spoke: 'speak', spent: 'spend', grew: 'grow',   flew: 'fly',
  threw: 'throw', blew: 'blow',  wore: 'wear',   swam: 'swim',
  sang: 'sing',   rang: 'ring',  drank: 'drink', began: 'begin',
  drove: 'drive', rode: 'ride',  rose: 'rise',   froze: 'freeze',
  held: 'hold',   sold: 'sell',  said: 'say',    heard: 'hear',
  had: 'have',    did: 'do',     was: 'be',      were: 'be',
};

/**
 * Irregular past and past-participle forms → base, for target-word detection
 * ONLY: "I forgot", "had known", "was taught" all use forget / know / teach.
 * IRREGULAR_PAST_TO_BASE above stays as it is — it drives an error rule
 * (Rule 10), and widening it would change what that rule flags.  Forms that
 * are also common unrelated words are left out (born, bound, bit as in
 * "a bit", ground, wound).
 */
const _IRREGULAR_FORM_TO_BASE: Readonly<Record<string, string>> = {
  ...IRREGULAR_PAST_TO_BASE,
  // past forms missing above
  became: 'become', felt: 'feel', forgot: 'forget', understood: 'understand',
  taught: 'teach', slept: 'sleep', woke: 'wake', caught: 'catch', fought: 'fight',
  sought: 'seek', shook: 'shake', stole: 'steal', struck: 'strike', stuck: 'stick',
  hid: 'hide', forgave: 'forgive', hung: 'hang', lent: 'lend',
  bent: 'bend', dealt: 'deal', fed: 'feed', fled: 'flee', swept: 'sweep',
  swore: 'swear', tore: 'tear', shone: 'shine', shot: 'shoot', dug: 'dig',
  withdrew: 'withdraw', overcame: 'overcome', misunderstood: 'misunderstand',
  // past participles that differ from the past
  known: 'know', chosen: 'choose', taken: 'take', given: 'give', written: 'write',
  spoken: 'speak', broken: 'break', driven: 'drive', eaten: 'eat', fallen: 'fall',
  forgotten: 'forget', forgiven: 'forgive', frozen: 'freeze', gotten: 'get',
  grown: 'grow', risen: 'rise', ridden: 'ride', seen: 'see', shown: 'show',
  stolen: 'steal', thrown: 'throw', woken: 'wake', worn: 'wear', torn: 'tear',
  sworn: 'swear', drawn: 'draw', flown: 'fly', blown: 'blow', begun: 'begin',
  drunk: 'drink', sung: 'sing', rung: 'ring', swum: 'swim', sunk: 'sink',
  done: 'do', gone: 'go', been: 'be', hidden: 'hide', bitten: 'bite',
  shaken: 'shake', proven: 'prove', withdrawn: 'withdraw',
};

function _checkWrongFormAfterAuxiliary(
  sentence: string,
): { feedback: string; corrected: string } | null {
  const pastAlt  = Object.keys(IRREGULAR_PAST_TO_BASE).join('|');

  // Negated / contracted auxiliaries (original coverage):
  //   "didn't went", "doesn't came", "won't ran", etc.
  // Affirmative do-support (extended coverage):
  //   "did went", "did came", "did ran", "do went", "does came", etc.
  //   Note: "did achieved" (regular -ed) is caught by _localHasDoDidPastForm —
  //   this rule covers irregular pasts only (went, came, ran, saw…).
  const triggers =
    "to|didn't|don't|doesn't|won't|wouldn't|couldn't|shouldn't|can't|mustn't" +
    "|did|do|does";

  const re = new RegExp(`\\b(${triggers})\\s+(${pastAlt})\\b`, 'gi');
  re.lastIndex = 0;
  const m = re.exec(sentence);
  if (!m) return null;

  const trigger  = m[1];
  const pastForm = m[2].toLowerCase();
  const baseForm = IRREGULAR_PAST_TO_BASE[pastForm] ?? pastForm;
  if (baseForm === pastForm) return null;

  const fixed = sentence.replace(
    new RegExp(`\\b(${triggers})\\s+(${pastForm})\\b`, 'gi'),
    (_, trig, past) => `${trig} ${IRREGULAR_PAST_TO_BASE[past.toLowerCase()] ?? past}`,
  );
  return {
    feedback:  `"${trigger} ${pastForm}" hatalı — "${trigger}"den sonra fiilin sade (yalın) hali gelir. Doğrusu: "${trigger} ${baseForm}".`,
    corrected: cosmeticFix(fixed) ?? fixed,
  };
}

// ─── Rule 11 — wrong preposition after "different" ────────────────────────────

/**
 * "different [noun] with [personal pronoun]" is a classic learner transfer
 * error; the correct preposition is "from" in English.
 *
 *   "We have different culture with her"   → "different culture FROM her"
 *   "He has a different opinion with me"   → "different opinion FROM me"
 *
 * The pattern is restricted to sentences where the pronoun (him/her/them/us/
 * me/you/it) immediately follows "with", which keeps the rule tight enough to
 * avoid false positives on constructions like "a different approach with X
 * benefits" where "with" introduces a noun phrase, not a comparator.
 *
 * No corrected sentence is produced: the right phrasing often requires a
 * broader restructuring ("We come from different cultures"), so feedback is
 * the authoritative guide.
 */
function _checkDifferentWithPrep(
  sentence: string,
): { feedback: string; corrected?: string } | null {
  const re = /\bdifferent\s+\w+\s+with\s+(?:him|her|them|us|me|you|it)\b/gi;
  if (!re.test(sentence)) return null;
  return {
    feedback: '"different [şey] with [kişi]" hatalı — karşılaştırmalarda "with" değil "from" kullanılır. Doğru örnek: "We have a different culture from her" veya "We come from different cultures."',
  };
}

// ─── Rule 12 — common learner spelling mistakes ───────────────────────────────

/**
 * Curated table of high-confidence misspellings frequently seen in EFL/ESL writing.
 *
 * Design constraints:
 *   • Every entry must be a word whose only plausible meaning in a learner sentence
 *     is the corrected form — zero-ambiguity misspellings only.
 *   • The `replacement` field is the correct spelling (used in `_checkGrammar` output).
 *   • Patterns use `\b` word boundaries and the `gi` flags.
 *
 * This is NOT a one-off special-case per word — it is a data-driven lookup that
 * feeds into the same multi-pass correction pipeline as every other rule.
 */
const COMMON_MISSPELLINGS: readonly WrongPrepRule[] = [
  // ── High-frequency function words / connectors ───────────────────────────
  { pattern: /\bti\b/gi,          replacement: 'to',           feedback: '"ti" yazım hatası — doğrusu "to".' },
  { pattern: /\bevert\b/gi,       replacement: 'every',        feedback: '"evert" yazım hatası — doğrusu "every".' },
  { pattern: /\bevrey\b/gi,       replacement: 'every',        feedback: '"evrey" yazım hatası — doğrusu "every".' },
  { pattern: /\balot\b/gi,        replacement: 'a lot',        feedback: '"alot" tek kelime yazılmaz — doğrusu "a lot".' },
  { pattern: /\bwich\b/gi,        replacement: 'which',        feedback: '"wich" yazım hatası — doğrusu "which".' },
  { pattern: /\bthier\b/gi,       replacement: 'their',        feedback: '"thier" yazım hatası — doğrusu "their".' },
  { pattern: /\buntill\b/gi,      replacement: 'until',        feedback: '"untill" yazım hatası — doğrusu "until".' },
  // ── Conjunctions / discourse markers ─────────────────────────────────────
  { pattern: /\bbecouse\b/gi,     replacement: 'because',      feedback: '"becouse" yazım hatası — doğrusu "because".' },
  { pattern: /\bbecuase\b/gi,     replacement: 'because',      feedback: '"becuase" yazım hatası — doğrusu "because".' },
  { pattern: /\bbecasue\b/gi,     replacement: 'because',      feedback: '"becasue" yazım hatası — doğrusu "because".' },
  { pattern: /\bbeacuse\b/gi,     replacement: 'because',      feedback: '"beacuse" yazım hatası — doğrusu "because".' },
  { pattern: /\baltough\b/gi,     replacement: 'although',     feedback: '"altough" yazım hatası — doğrusu "although".' },
  { pattern: /\balthoug\b/gi,     replacement: 'although',     feedback: '"althoug" yazım hatası — doğrusu "although".' },
  // ── High-frequency content words ─────────────────────────────────────────
  { pattern: /\bpoeple\b/gi,      replacement: 'people',       feedback: '"poeple" yazım hatası — doğrusu "people".' },
  { pattern: /\bpeaple\b/gi,      replacement: 'people',       feedback: '"peaple" yazım hatası — doğrusu "people".' },
  { pattern: /\bpepole\b/gi,      replacement: 'people',       feedback: '"pepole" yazım hatası — doğrusu "people".' },
  { pattern: /\bsocity\b/gi,      replacement: 'society',      feedback: '"socity" yazım hatası — doğrusu "society".' },
  // ── Academic / essay vocabulary ───────────────────────────────────────────
  { pattern: /\bimportent\b/gi,   replacement: 'important',    feedback: '"importent" yazım hatası — doğrusu "important".' },
  { pattern: /\bimporant\b/gi,    replacement: 'important',    feedback: '"imporant" yazım hatası — doğrusu "important".' },
  { pattern: /\benviroment\b/gi,  replacement: 'environment',  feedback: '"enviroment" yazım hatası — doğrusu "environment".' },
  { pattern: /\benviorment\b/gi,  replacement: 'environment',  feedback: '"enviorment" yazım hatası — doğrusu "environment".' },
  { pattern: /\bknolwedge\b/gi,   replacement: 'knowledge',    feedback: '"knolwedge" yazım hatası — doğrusu "knowledge".' },
  { pattern: /\bknowlege\b/gi,    replacement: 'knowledge',    feedback: '"knowlege" yazım hatası — doğrusu "knowledge".' },
  { pattern: /\bseperate\b/gi,    replacement: 'separate',     feedback: '"seperate" yazım hatası — doğrusu "separate".' },
  { pattern: /\bgoverment\b/gi,   replacement: 'government',   feedback: '"goverment" yazım hatası — doğrusu "government".' },
  { pattern: /\bgovernement\b/gi, replacement: 'government',   feedback: '"governement" yazım hatası — doğrusu "government".' },
  { pattern: /\breponsible\b/gi,  replacement: 'responsible',  feedback: '"reponsible" yazım hatası — doğrusu "responsible".' },
  { pattern: /\bresponsibilty\b/gi, replacement: 'responsibility', feedback: '"responsibilty" yazım hatası — doğrusu "responsibility".' },
  { pattern: /\btechnolgy\b/gi,   replacement: 'technology',   feedback: '"technolgy" yazım hatası — doğrusu "technology".' },
  { pattern: /\boppertunity\b/gi, replacement: 'opportunity',  feedback: '"oppertunity" yazım hatası — doğrusu "opportunity".' },
  { pattern: /\bopurtunity\b/gi,  replacement: 'opportunity',  feedback: '"opurtunity" yazım hatası — doğrusu "opportunity".' },
  { pattern: /\bexperiance\b/gi,  replacement: 'experience',   feedback: '"experiance" yazım hatası — doğrusu "experience".' },
  { pattern: /\bcomunication\b/gi, replacement: 'communication', feedback: '"comunication" yazım hatası — doğrusu "communication".' },
  { pattern: /\brecieve\b/gi,     replacement: 'receive',      feedback: '"recieve" yazım hatası — doğrusu "receive".' },
  { pattern: /\bacheive\b/gi,     replacement: 'achieve',      feedback: '"acheive" yazım hatası — doğrusu "achieve".' },
  { pattern: /\bachive\b/gi,      replacement: 'achieve',      feedback: '"achive" yazım hatası — doğrusu "achieve".' },
  { pattern: /\bdefinately\b/gi,  replacement: 'definitely',   feedback: '"definately" yazım hatası — doğrusu "definitely".' },
  { pattern: /\bdefenitely\b/gi,  replacement: 'definitely',   feedback: '"defenitely" yazım hatası — doğrusu "definitely".' },
  { pattern: /\bcareer\b/gi,      replacement: 'career',       feedback: '' }, // already correct — sentinel to ensure no false positive
];

/**
 * Scans `sentence` for common high-confidence misspellings.
 * Checked AFTER all grammar rules so grammar feedback takes priority.
 * Returns the first misspelling found (multi-pass will catch the rest).
 */
function _checkCommonMisspellings(
  sentence: string,
): { feedback: string; corrected: string } | null {
  for (const rule of COMMON_MISSPELLINGS) {
    if (!rule.feedback) continue;          // sentinel entries (already-correct words)
    rule.pattern.lastIndex = 0;
    if (rule.pattern.test(sentence)) {
      rule.pattern.lastIndex = 0;
      const fixed = sentence.replace(rule.pattern, rule.replacement);
      return {
        feedback:  rule.feedback,
        corrected: cosmeticFix(fixed) ?? fixed,
      };
    }
  }
  return null;
}

// ─── Rule 13 — wrong preposition with group / membership nouns ────────────────

/**
 * In English, membership of a team or group is expressed with "in" (British)
 * or "on" (American), never "at".
 *
 *   "Everyone at the team should contribute."   → "in the team"
 *   "She is a valuable member at our group."    → "in our group"
 *
 * Safeguards:
 *   – Only fires for the two clearly unambiguous nouns: "team" and "group".
 *   – Negative lookahead excludes compounds where "team/group" modifies a
 *     following noun ("at the team meeting", "at the group level").
 *   – Excludes possessives ("at the team's expense") which are structurally
 *     different — "the team's" modifies the next noun, so "at" can be correct.
 */
function _checkGroupMembershipPrep(
  sentence: string,
): { feedback: string; corrected: string } | null {
  // Nouns where "at the X" for membership is always wrong
  const groupNouns = 'team|group';
  // If "team/group" is immediately followed by one of these, "at" may be fine
  // ("at the team meeting", "at the group level", "at the team's ...")
  const safeSuffixes =
    "meeting|level|event|practice|training|session|presentation|" +
    "building|office|room|chat|captain|leader|manager|member|'s";

  const reStr =
    `\\bat\\s+(the|a|an|my|our|your|his|her|its|their)\\s+(${groupNouns})` +
    `\\b(?!\\s+(?:${safeSuffixes})\\b)(?!'s)`;

  const re = new RegExp(reStr, 'gi');
  re.lastIndex = 0;
  const m = re.exec(sentence);
  if (!m) return null;

  const noun = m[2];
  re.lastIndex = 0;
  const fixed = sentence.replace(re, (_, det, n) => `in ${det} ${n}`);
  return {
    feedback:  `"at the ${noun}" hatalı — grup üyeliğini ifade ederken "at" değil "in" kullanılır. Doğru örnek: "She is in the ${noun}".`,
    corrected: cosmeticFix(fixed) ?? fixed,
  };
}

// ─── Private helpers ───────────────────────────────────────────────────────────

/**
 * Returns which words from `words` appear in `sentence` using word-boundary
 * matching so that "cat" does not falsely match inside "concatenate".
 */
function detectUsedWords(words: Word[], sentence: string): Word[] {
  return words.filter(w => {
    const escaped = w.word.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const pattern = new RegExp(`(?<![a-z])${escaped}(?![a-z])`, 'i');
    return pattern.test(sentence);
  });
}

/**
 * Applies minimal cosmetic fixes to an already-valid sentence:
 *   – Capitalises the first letter
 *   – Appends a full stop if no terminal punctuation is present
 *
 * Returns undefined when no fix is needed.
 */
function cosmeticFix(sentence: string): string | undefined {
  let s = sentence.trim();
  const needsCapital = s.length > 0 && s[0] !== s[0].toUpperCase();
  const needsPunct   = !/[.!?]$/.test(s);
  if (!needsCapital && !needsPunct) return undefined;
  if (needsCapital) s = s.charAt(0).toUpperCase() + s.slice(1);
  if (needsPunct)   s = s + '.';
  return s;
}

/**
 * Computes the Levenshtein edit distance between two strings.
 * Used for near-miss target-word detection.
 */
function levenshtein(a: string, b: string): number {
  const m = a.length, n = b.length;
  const dp: number[][] = Array.from({ length: m + 1 }, (_, i) =>
    Array.from({ length: n + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)),
  );
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      dp[i][j] = a[i - 1] === b[j - 1]
        ? dp[i - 1][j - 1]
        : 1 + Math.min(dp[i - 1][j], dp[i][j - 1], dp[i - 1][j - 1]);
    }
  }
  return dp[m][n];
}

/**
 * Real words learners swap for each other: changing one into another is a word
 * choice (grammar), never a spelling fix, however close the letters are.
 * Display labelling only.
 */
const _CONFUSABLE_GROUPS: ReadonlyArray<ReadonlySet<string>> = [
  ['then', 'than'], ['their', 'there', "they're"], ['your', "you're"], ['its', "it's"],
  ['whose', "who's"], ['to', 'too', 'two'], ['lose', 'loose'], ['affect', 'effect'],
  ['accept', 'except'], ['quite', 'quiet'], ['were', 'where', "we're"],
  ['weather', 'whether'], ['advice', 'advise'],
].map(g => new Set(g));

/**
 * The lexeme of a word for display labelling: irregular forms go to their base
 * first, then regular endings are cut, on BOTH sides — so "write" and "wrote"
 * (or "fall" and "fell") meet.  Unlike _stemForm, a doubled final letter is
 * folded only after an ending was cut ("stopped" → "stop"), so a doubled-letter
 * typo ("beautifull") keeps its own lexeme.
 */
function _displayLexeme(w: string): string {
  const base = _IRREGULAR_FORM_TO_BASE[w] ?? w;
  const cut = base.replace(/(?:ies|ied|ier|iest)$/, 'y').replace(/(?:es|ed|ing|er|est|s|d)$/, '');
  return (cut !== base ? cut.replace(/(.)\1$/, '$1') : cut).replace(/e$/, '');
}

/**
 * True when `r` → `x` looks like a spelling fix of one word: not an inflection,
 * irregular form, agreement, adjective/adverb change or a confusable pair.
 * Display labelling only (classifyCorrectionEdit); the correction gate keeps
 * its own test and no verdict depends on this.  When unsure it answers false,
 * which labels the edit as grammar.
 */
export function isSpellingFixPair(r: string, x: string): boolean {
  const a = r.replace(/[‘’]/g, "'");
  const b = x.replace(/[‘’]/g, "'");
  if (_CONFUSABLE_GROUPS.some(g => g.has(a) && g.has(b))) return false;
  if (a === b + 'ly' || b === a + 'ly') return false;
  return Math.min(a.length, b.length) >= 4 && levenshtein(a, b) <= 2 && !_isAgreementChange(a, b) &&
    _displayLexeme(a) !== _displayLexeme(b);
}

// ─── Grammar orchestrator ─────────────────────────────────────────────────────

// ─── Rule 14 — invalid "require + to-infinitive" argument structure ──────────

/**
 * Detects active-voice "require + to + [word]" which is invalid English.
 *
 * "require" is transitive: it takes a direct object ("require help") or a
 * "require someone to do something" structure.  Using it with a direct
 * to-infinitive ("require to go", "require to gym") is a structural error.
 *
 * Excluded (valid):
 *   - Passive: "is/are/was/were required to [verb]"   → standard usage
 *   - Passive infinitive: "requires to be [done]"     → "requires to be" skipped
 */
function _checkVerbArgumentErrors(
  sentence: string,
): { feedback: string; corrected?: string } | null {
  // Match "require/requires" + "to" + any word that is NOT "be"
  // (passive infinitive "requires to be done" is valid and excluded).
  const hasActiveRequireTo =
    /\brequires?\s+to\s+(?!be\b)[a-z]/i.test(sentence);
  const isPassive =
    /\b(?:is|are|was|were|be|been)\s+required\s+to\b/i.test(sentence);

  if (hasActiveRequireTo && !isPassive) {
    return {
      feedback:
        '"require to [eylem/nesne]" yapısı İngilizce\'de kullanılmaz. ' +
        '"require" doğrudan nesne alır ("require help", "require attention") ' +
        'ya da "require someone to do something" kalıbı kullanılır.',
      // No auto-correction: the correct restructuring depends on the
      // intended meaning and cannot be determined from the sentence alone.
    };
  }

  return null;
}

// ─── Rule 15 — verb + wrong complement structure ─────────────────────────────
//
// Three verb categories, each backed by a single list.
//
//   Category A  Transitive-direct verbs: must take a plain noun/pronoun object.
//               Inserting "to" before the object is always wrong.
//               "achieve to success" → "achieve success"
//               EXTEND: add one entry to TRANSITIVE_DIRECT_VERBS.
//
//   Category B  Gerund-only verbs: complement must be [verb]-ing.
//               "suggest to go" → "suggest going"
//               EXTEND: add one entry to GERUND_ONLY_VERBS.
//               That single addition updates BOTH error detection AND
//               correction (gerund completion) automatically.
//
//   Category C  Reflexive pronoun errors: verb takes reflexive as direct object,
//               not with "to" as a preposition.
//               "develop to myself" → "develop myself"
//               EXTEND: add one verb stem to REFLEXIVE_DIRECT_VERB_STEMS.
//
// Design principle: each category is a plain data list.
// The shared logic (pattern building, replacement, gerund completion) lives
// in code, not duplicated across entries.  Adding a new verb never requires
// touching any function body.

// ── Category A ────────────────────────────────────────────────────────────────

interface TransitiveDirectVerbConfig {
  /** Base form of the verb (inflections are inferred automatically). */
  stem: string;
  feedbackTr: string;
}

/**
 * Verbs that require a plain noun/pronoun direct object.
 * "achieve to X" is always wrong — the "to" does not belong here.
 *
 * To add a new verb: append one entry. No other change needed.
 */
const TRANSITIVE_DIRECT_VERBS: readonly TransitiveDirectVerbConfig[] = [
  { stem: 'achieve',  feedbackTr: '"achieve to …" hatalı. "Achieve" doğrudan nesne alır. Doğru: "achieve success", "achieve your goals".' },
  { stem: 'reach',    feedbackTr: '"reach to …" hatalı. "Reach" doğrudan nesne alır. Doğru: "reach the goal", "reach an agreement".' },
  { stem: 'enter',    feedbackTr: '"enter to …" hatalı. "Enter" doğrudan nesne alır. Doğru: "enter the room", "enter the competition".' },
  { stem: 'attend',   feedbackTr: '"attend to …" hatalı (when meaning "go to"). "Attend" doğrudan nesne alır. Doğru: "attend the meeting".' },
  { stem: 'resemble', feedbackTr: '"resemble to …" hatalı. "Resemble" doğrudan nesne alır. Doğru: "resemble her mother".' },
];

// Pre-compiled patterns derived from TRANSITIVE_DIRECT_VERBS.
// Each pattern captures the inflected verb so the replacement drops only "to".
const _TRANSITIVE_DIRECT_PATTERNS: ReadonlyArray<{ pattern: RegExp; config: TransitiveDirectVerbConfig }> =
  TRANSITIVE_DIRECT_VERBS.map(config => ({
    pattern: new RegExp(`\\b(${config.stem}(?:s|es|ed|ing)?)\\s+to\\b`, 'gi'),
    config,
  }));

function _checkTransitiveDirectErrors(
  sentence: string,
): { feedback: string; corrected: string } | null {
  for (const { pattern, config } of _TRANSITIVE_DIRECT_PATTERNS) {
    pattern.lastIndex = 0;
    if (_testVerbSlot(pattern, sentence)) {
      pattern.lastIndex = 0;
      const fixed = _replaceVerbSlots(pattern, sentence, '$1');
      return { feedback: config.feedbackTr, corrected: cosmeticFix(fixed) ?? fixed };
    }
  }
  return null;
}

// ── Category B ────────────────────────────────────────────────────────────────

interface GerundOnlyVerbConfig {
  /** Base form of the verb (inflections inferred automatically). */
  stem: string;
  /**
   * Words that are VALID immediately after "to" for this verb.
   * Used to exclude indirect-object constructions and other valid patterns.
   * e.g. "suggest to him" (valid), "consider to be" (valid).
   */
  excludeAfterTo?: readonly string[];
  feedbackTr: string;
}

/**
 * Verbs whose complement MUST be gerund (-ing), not "to + infinitive".
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * EXTENDING THIS LIST:
 *   Add one entry here.  That is the ONLY change required to extend Category B.
 *   Both error detection AND the gerund-completion correction update automatically.
 *   No regex changes.  No function changes.
 * ─────────────────────────────────────────────────────────────────────────────
 */
const GERUND_ONLY_VERBS: readonly GerundOnlyVerbConfig[] = [
  { stem: 'enjoy',     feedbackTr: '"enjoy to …" hatalı. "Enjoy" gerund (fiil+-ing) alır. Doğru: "enjoy swimming", "enjoy reading".' },
  { stem: 'avoid',     feedbackTr: '"avoid to …" hatalı. "Avoid" gerund alır. Doğru: "avoid making mistakes", "avoid eating junk food".' },
  { stem: 'finish',    feedbackTr: '"finish to …" hatalı. "Finish" gerund alır. Doğru: "finish working", "finish reading the book".' },
  { stem: 'miss',      feedbackTr: '"miss to …" hatalı. "Miss" gerund alır. Doğru: "miss seeing you", "miss going there".' },
  { stem: 'imagine',   excludeAfterTo: ['be'], feedbackTr: '"imagine to …" hatalı. "Imagine" gerund alır. Doğru: "imagine doing", "imagine living there".' },
  { stem: 'risk',      feedbackTr: '"risk to …" hatalı. "Risk" gerund alır. Doğru: "risk losing", "risk making a mistake".' },
  { stem: 'deny',      feedbackTr: '"deny to …" hatalı. "Deny" gerund alır. Doğru: "deny doing", "deny having taken it".' },
  { stem: 'practise',  feedbackTr: '"practise to …" hatalı. "Practise" gerund alır. Doğru: "practise speaking", "practise writing".' },
  { stem: 'practice',  feedbackTr: '"practice to …" hatalı. "Practice" gerund alır. Doğru: "practice speaking", "practice writing".' },
  { stem: 'postpone',  feedbackTr: '"postpone to …" hatalı. "Postpone" gerund alır. Doğru: "postpone doing", "postpone making the decision".' },
  { stem: 'delay',     feedbackTr: '"delay to …" hatalı. "Delay" gerund alır. Doğru: "delay doing", "delay starting".' },
  { stem: 'recommend', excludeAfterTo: ['him','her','them','us','me','you','it','the','a','an','my','your','his','our','their','this','that'], feedbackTr: '"recommend to [eylem]" hatalı. "Recommend" gerund veya "that" cümlesi alır. Doğru: "recommend doing", "recommend going".' },
  { stem: 'suggest',   excludeAfterTo: ['him','her','them','us','me','you','it','the','a','an','my','your','his','our','their','this','that'], feedbackTr: '"suggest to [eylem]" hatalı. "Suggest" gerund veya "that" cümlesi alır. Doğru: "suggest going", "suggest doing it".' },
  { stem: 'consider',  excludeAfterTo: ['be','have'], feedbackTr: '"consider to [eylem]" hatalı. "Consider" gerund alır. Doğru: "consider doing", "consider starting a new project".' },
  { stem: 'dislike',   feedbackTr: '"dislike to …" hatalı. "Dislike" gerund alır. Doğru: "dislike doing", "dislike working late".' },
  { stem: 'quit',      feedbackTr: '"quit to …" hatalı. "Quit" gerund alır. Doğru: "quit doing", "quit smoking".' },
  { stem: 'mind',      feedbackTr: '"mind to …" hatalı. "Mind" gerund alır. Doğru: "Do you mind opening the window?", "I don\'t mind helping".' },
  { stem: 'keep',      feedbackTr: '"keep to …" hatalı (when not meaning "keep to a schedule"). "Keep" + eylem için gerund alır. Doğru: "keep doing", "keep trying".' },
  { stem: 'admit',     feedbackTr: '"admit to [infinitive]" hatalı eylem kalıbı. "Admit" gerund alır. Doğru: "admit doing", "admit having taken it".' },
  { stem: 'tolerate',  feedbackTr: '"tolerate to …" hatalı. "Tolerate" gerund alır. Doğru: "tolerate waiting", "tolerate being ignored".' },
];

// Pre-compile one check pattern per verb from the list above.
// Pattern: \b(stem + inflection)\s+to\s+[optional exclusion lookahead]
const _GERUND_ONLY_PATTERNS: ReadonlyArray<{ pattern: RegExp; config: GerundOnlyVerbConfig }> =
  GERUND_ONLY_VERBS.map(config => {
    const exclusion = config.excludeAfterTo?.length
      ? `(?!${config.excludeAfterTo.map(w => `${w}\\b`).join('|')})`
      : '';
    return {
      pattern: new RegExp(`\\b(${config.stem}(?:s|es|ed|ing)?)\\s+to\\s+${exclusion}`, 'gi'),
      config,
    };
  });

/**
 * Gerund-completion pattern — derived from the SAME GERUND_ONLY_VERBS list.
 *
 * Used after the "to" has been removed to convert a bare following verb to
 * its -ing form.  Single source of truth: when a stem is added to
 * GERUND_ONLY_VERBS, it is included here automatically at module load.
 */
const _GERUND_COMPLETION_PATTERN: RegExp = (() => {
  const stems = GERUND_ONLY_VERBS.map(c => c.stem).join('|');
  return new RegExp(`\\b(${stems})(s|es|ed|ing)?\\s+([a-z]{2,})\\b`, 'gi');
})();

/**
 * After removing "to" from a gerund-only verb construction, the following
 * verb remains in bare form.  This pass converts it to gerund (-ing) when
 * the word is in GERUND_CHECK_VERBS (the recognised base-form verb set).
 *
 *   "I suggest go there"     → "I suggest going there"   ✓
 *   "She avoids take risks"  → "She avoids taking risks" ✓  (inflection kept)
 *   "I suggest the plan"     → unchanged                 ✓  (not a verb)
 *   "I suggest going there"  → unchanged                 ✓  (already gerund)
 *
 * Words not in GERUND_CHECK_VERBS are left untouched.  The correction gate
 * (assessCorrection) then suppresses the broken result ("avoided answer").
 */
function _completeBareVerbToGerund(sentence: string): string {
  _GERUND_COMPLETION_PATTERN.lastIndex = 0;
  return sentence.replace(
    _GERUND_COMPLETION_PATTERN,
    (match, gerundVerb, inflection, nextWord) => {
      const lower = nextWord.toLowerCase();
      if (lower.endsWith('ing')) return match; // already gerund — leave unchanged
      if (GERUND_CHECK_VERBS.has(lower)) {
        return `${gerundVerb}${inflection ?? ''} ${_toSimpleGerund(lower)}`;
      }
      return match;
    },
  );
}

function _checkGerundOnlyErrors(
  sentence: string,
): { feedback: string; corrected: string } | null {
  for (const { pattern, config } of _GERUND_ONLY_PATTERNS) {
    pattern.lastIndex = 0;
    if (_testVerbSlot(pattern, sentence)) {
      pattern.lastIndex = 0;
      // Remove the spurious "to " then attempt gerund completion.
      const fixed = _completeBareVerbToGerund(_replaceVerbSlots(pattern, sentence, '$1 '));
      return { feedback: config.feedbackTr, corrected: cosmeticFix(fixed) ?? fixed };
    }
  }
  return null;
}

// ── Category C ────────────────────────────────────────────────────────────────

/**
 * Verbs that take a reflexive pronoun as a DIRECT object (no preposition).
 * "develop to myself" is wrong — the correct form is "develop myself".
 *
 * Intentionally excluded: prove, talk, say, speak, admit, promise
 * (all grammatically valid with "to + reflexive").
 *
 * To add a new verb: append its base form here.  No other change needed.
 */
const REFLEXIVE_DIRECT_VERB_STEMS: readonly string[] = [
  'develop', 'improve', 'push', 'challenge', 'train', 'motivate', 'force',
  'build', 'strengthen', 'expand', 'boost', 'enhance', 'stretch', 'discipline',
  'express', 'assert', 'compose', 'prepare', 'apply', 'dedicate',
];

const _REFLEXIVE_PRONOUNS = 'myself|yourself|himself|herself|itself|ourselves|yourselves|themselves';

/** Pre-compiled from REFLEXIVE_DIRECT_VERB_STEMS at module load. */
const _REFLEXIVE_DIRECT_PATTERN: RegExp = (() => {
  const stems = REFLEXIVE_DIRECT_VERB_STEMS.join('|');
  return new RegExp(
    `\\b((?:${stems})(?:s|es|ed|ing)?)\\s+to\\s+(${_REFLEXIVE_PRONOUNS})\\b`,
    'gi',
  );
})();

function _checkReflexiveDirectErrors(
  sentence: string,
): { feedback: string; corrected: string } | null {
  _REFLEXIVE_DIRECT_PATTERN.lastIndex = 0;
  if (_REFLEXIVE_DIRECT_PATTERN.test(sentence)) {
    _REFLEXIVE_DIRECT_PATTERN.lastIndex = 0;
    const fixed = sentence.replace(_REFLEXIVE_DIRECT_PATTERN, '$1 $2');
    return {
      feedback:  '"[fiil] to [zamir]" yapısı hatalı — bu fiil doğrudan nesne alır, arasına "to" girmez. Doğru: "[fiil] [zamir]" (örn. "develop myself", "improve yourself", "push yourself").',
      corrected: cosmeticFix(fixed) ?? fixed,
    };
  }
  return null;
}

// ── Rule 15 dispatch ──────────────────────────────────────────────────────────

/**
 * Checks the sentence against all three verb-structure categories.
 * Returns the first error found, or null when no errors are detected.
 */
function _checkVerbStructure(
  sentence: string,
): { feedback: string; corrected: string } | null {
  return (
    _checkTransitiveDirectErrors(sentence) ??
    _checkGerundOnlyErrors(sentence)       ??
    _checkReflexiveDirectErrors(sentence)
  );
}

// ─── Rule 16 — gerund-requiring preposition constructions ────────────────────

/**
 * Many English adjective/verb + preposition constructions require a gerund
 * (-ing form) after the preposition.  Turkish EFL learners frequently use the
 * base verb form instead.
 *
 *   "interested in learn"    → "interested in learning"
 *   "good at swim"           → "good at swimming"
 *   "responsible for manage" → "responsible for managing"
 *   "instead of go"          → "instead of going"
 *   "without ask permission" → "without asking permission"
 *   "look forward to see"    → "look forward to seeing"
 *
 * Strategy:
 *   Each trigger is a preposition or adjective+preposition phrase.  After the
 *   trigger, if the next word is a member of GERUND_CHECK_VERBS (a curated set
 *   of unambiguously verbal base forms) AND does not already end in -ing, the
 *   rule fires and auto-corrects by converting the base form to its gerund.
 *
 *   GERUND_CHECK_VERBS deliberately excludes words that are also common nouns
 *   after these prepositions ("work", "support", "help", "care", "control") to
 *   keep the false-positive rate near zero.
 */
const GERUND_CHECK_VERBS: ReadonlySet<string> = new Set([
  // Core action verbs — unambiguously verbal after gerund-requiring prepositions
  'go', 'do', 'see', 'ask', 'try', 'pay', 'say',
  'come', 'run', 'eat', 'drink', 'sleep', 'walk', 'swim', 'fly', 'drive',
  'wait', 'read', 'write', 'speak', 'listen', 'learn', 'study', 'teach',
  'understand', 'explain', 'describe', 'discuss', 'argue', 'decide', 'choose',
  'apply', 'achieve', 'improve', 'develop', 'grow', 'build', 'create', 'solve',
  'manage', 'produce', 'perform', 'analyze', 'evaluate', 'demonstrate',
  'implement', 'organize', 'prepare', 'present', 'communicate', 'negotiate',
  'collaborate', 'participate', 'contribute', 'interact', 'engage', 'compete',
  'succeed', 'fail', 'progress', 'increase', 'decrease', 'reduce', 'maintain',
  'complete', 'finish', 'start', 'begin', 'continue', 'repeat', 'practice',
  'practise', 'explore', 'discover', 'identify', 'define', 'compare', 'connect',
  'share', 'join', 'meet', 'visit', 'lead', 'follow', 'respond', 'adapt',
  'overcome', 'handle', 'express', 'focus', 'think', 'remember', 'move',
  'travel', 'translate', 'pronounce', 'review', 'measure', 'monitor',
  'receive', 'send',
  // Commonly used verb bases after gerund-taking verbs; noun-ambiguity is very
  // low in these positions so they are safe to add.
  'make', 'take', 'get', 'leave', 'keep', 'put', 'give', 'find', 'stop',
  'buy', 'sell', 'lose', 'change', 'check',
]);

/**
 * Converts a verb base form to its simple gerund (-ing) form.
 * CVC doubling is applied only for short words (≤ 4 chars) to avoid
 * incorrectly doubling longer words like "develop" → "developping".
 */
function _toSimpleGerund(verb: string): string {
  const v = verb.toLowerCase();
  if (v.endsWith('ie'))  return v.slice(0, -2) + 'ying';
  if (v.endsWith('e') && v.length > 2 && !v.endsWith('ee') && !v.endsWith('oe'))
    return v.slice(0, -1) + 'ing';
  if (v.length <= 4 && /[^aeiou][aeiou][bcdfghjklmnpqrstvz]$/.test(v))
    return v + v.slice(-1) + 'ing';
  return v + 'ing';
}

interface PrepGerundTrigger {
  pattern:    RegExp;
  /** Called with (triggerPhrase, baseVerb) — both already lowercased. */
  feedbackFn: (triggerPhrase: string, verb: string) => string;
}

const PREP_GERUND_TRIGGERS: readonly PrepGerundTrigger[] = [
  {
    // "interested in learn" → "interested in learning"
    pattern:    /\b(interested\s+in)\s+([a-z]{2,})\b/gi,
    feedbackFn: (t, v) =>
      `"${t} ${v}" hatalı — "${t}" sonrasında gerund (-ing) gelir. Doğru: "${t} ${_toSimpleGerund(v)}".`,
  },
  {
    // "good/bad/great/terrible/skilled/talented/experienced at [verb]"
    pattern:    /\b((?:good|bad|great|terrible|skilled|talented|experienced)\s+at)\s+([a-z]{2,})\b/gi,
    feedbackFn: (t, v) =>
      `"${t} ${v}" hatalı — "at" sonrasında gerund (-ing) gelir. Doğru: "${t} ${_toSimpleGerund(v)}".`,
  },
  {
    // "responsible/famous/known/criticized/rewarded/punished/blamed for [verb]"
    pattern:    /\b((?:responsible|famous|known|criticized|rewarded|punished|blamed)\s+for)\s+([a-z]{2,})\b/gi,
    feedbackFn: (t, v) =>
      `"${t} ${v}" hatalı — "for" sonrasında gerund (-ing) gelir. Doğru: "${t} ${_toSimpleGerund(v)}".`,
  },
  {
    // "tired/sick/afraid/scared/capable/incapable/proud/ashamed/fond of [verb]"
    pattern:    /\b((?:tired|sick|afraid|scared|capable|incapable|proud|ashamed|fond)\s+of)\s+([a-z]{2,})\b/gi,
    feedbackFn: (t, v) =>
      `"${t} ${v}" hatalı — "of" sonrasında gerund (-ing) gelir. Doğru: "${t} ${_toSimpleGerund(v)}".`,
  },
  {
    // "instead of [verb]"
    pattern:    /\b(instead\s+of)\s+([a-z]{2,})\b/gi,
    feedbackFn: (t, v) =>
      `"${t} ${v}" hatalı — "instead of" sonrasında gerund (-ing) gelir. Doğru: "${t} ${_toSimpleGerund(v)}".`,
  },
  {
    // "without [verb]" — GERUND_CHECK_VERBS excludes common nouns like "help", "support"
    pattern:    /\b(without)\s+([a-z]{2,})\b/gi,
    feedbackFn: (_t, v) =>
      `"without ${v}" hatalı — "without" sonrasında gerund (-ing) gelir. Doğru: "without ${_toSimpleGerund(v)}".`,
  },
  {
    // "before/after [verb]" — GERUND_CHECK_VERBS excludes time nouns like "work", "class"
    pattern:    /\b(before|after)\s+([a-z]{2,})\b/gi,
    feedbackFn: (t, v) =>
      `"${t} ${v}" yapısında gerund (-ing) kullanılmalı. Doğru: "${t} ${_toSimpleGerund(v)}".`,
  },
  {
    // "look(ing/s/ed) forward to [verb]" — always requires gerund, never infinitive
    pattern:    /\b(look(?:ing|s|ed)?\s+forward\s+to)\s+([a-z]{2,})\b/gi,
    feedbackFn: (t, v) =>
      `"${t} ${v}" hatalı — "look forward to" sonrasında gerund (-ing) gelir. Doğru: "${t} ${_toSimpleGerund(v)}".`,
  },
  {
    // "am/is/are/was/were/be/been used to [verb]" — "be used to" requires gerund
    // (distinct from habitual-past "used to + base verb", which has no "be" preceding)
    pattern:    /\b((?:am|is|are|was|were|be|been)\s+used\s+to)\s+([a-z]{2,})\b/gi,
    feedbackFn: (t, v) =>
      `"${t} ${v}" hatalı — "be used to" sonrasında gerund (-ing) gelir. Doğru: "${t} ${_toSimpleGerund(v)}".`,
  },
];

/**
 * Checks the sentence against PREP_GERUND_TRIGGERS.
 * Fires when a known base-form verb (from GERUND_CHECK_VERBS) follows a
 * gerund-requiring preposition phrase and the verb is NOT already in -ing form.
 * Returns null when no error is found.
 */
function _checkPrepGerundErrors(
  sentence: string,
): { feedback: string; corrected: string } | null {
  for (const trigger of PREP_GERUND_TRIGGERS) {
    trigger.pattern.lastIndex = 0;
    let m: RegExpExecArray | null;
    // Use exec loop so multiple occurrences are tried; first base-verb match wins.
    while ((m = trigger.pattern.exec(sentence)) !== null) {
      const candidateWord = m[2].toLowerCase();
      if (GERUND_CHECK_VERBS.has(candidateWord) && !candidateWord.endsWith('ing')) {
        const gerund    = _toSimpleGerund(candidateWord);
        const feedback  = trigger.feedbackFn(m[1].toLowerCase(), candidateWord);
        // Replace just the base verb with its gerund, preserving everything else.
        const corrected =
          sentence.slice(0, m.index + m[0].length - m[2].length) +
          gerund +
          sentence.slice(m.index + m[0].length);
        return { feedback, corrected: cosmeticFix(corrected) ?? corrected };
      }
    }
  }
  return null;
}

/**
 * Catches "good/bad/skilled/etc. at [known-verb] [object]" — the object after
 * the base form disambiguates "support" as a verb, not a noun.
 *
 *   "good at support her team"  → "good at supporting her team"  ← fires
 *   "good at support"           → no object follows → no fire (noun possible)
 *   "good at football"          → "football" not in THIRD_PERSON_VERBS → no fire
 */
const _GOOD_AT_OBJ_RE =
  /\b((?:good|bad|great|terrible|skilled|talented|experienced)\s+at)\s+([a-z]{2,})\s+(her|him|it|me|them|you|us|my|your|his|its|their|our|the|a|an|this|that|these|those)\b/gi;

function _checkGoodAtVerbObject(
  sentence: string,
): { feedback: string; corrected: string } | null {
  _GOOD_AT_OBJ_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = _GOOD_AT_OBJ_RE.exec(sentence)) !== null) {
    const verb = m[2].toLowerCase();
    if (verb.endsWith('ing')) continue;          // already gerund
    if (!THIRD_PERSON_VERBS.includes(verb)) continue; // not a known verb
    const trigger = m[1].toLowerCase();
    const gerund  = _toSimpleGerund(verb);
    const feedback = `"${trigger} ${verb}" hatalı — "at" sonrasında gerund (-ing) gelir. Doğru: "${trigger} ${gerund}".`;
    const corrected =
      sentence.slice(0, m.index + m[0].length - m[2].length - m[3].length - 1) +
      gerund + ' ' + m[3] +
      sentence.slice(m.index + m[0].length);
    return { feedback, corrected: cosmeticFix(corrected) ?? corrected };
  }
  return null;
}

// ─── Rule 17 — function-word / auxiliary typo detection ─────────────────────
//
// Many EFL/ESL learners type near-miss spellings of high-frequency grammar words:
//   "I con support you"   (con  → can)
//   "shoud I go?"         (shoud → should)
//   "she doesnt like it"  (doesnt → doesn't)
//
// Architecture — two tiers:
//
//   Tier 1  Unambiguous misspellings: the wrong form is NOT a valid English word
//           in any context.  Safe to replace anywhere with a plain word-boundary
//           match.  Single data entry = one correction pair.  No code changes needed.
//
//   Tier 2  Context-gated modal typos: the wrong form IS a real English word
//           (e.g. "con" = swindle/disadvantage) so a bare replacement would create
//           false positives.  These are only corrected inside the canonical auxiliary
//           slot:  [subject pronoun]  [typo]  [base verb].
//           Single data entry = one correction pair.  No code changes needed.

/**
 * Tier-1 function-word misspellings — safe everywhere.
 *
 * To add a new typo pair: append one entry.  The misspelling MUST NOT be a
 * valid English word that could legitimately appear in the same position.
 */
const FUNCTION_WORD_TYPOS: readonly { pattern: RegExp; replacement: string; feedback: string }[] = [
  // ── Modal typos ──────────────────────────────────────────────────────────────
  { pattern: /\bshoud\b/gi,    replacement: 'should',    feedback: '"shoud" yazım hatası — doğrusu "should".' },
  { pattern: /\bwoud\b/gi,     replacement: 'would',     feedback: '"woud" yazım hatası — doğrusu "would".' },
  { pattern: /\bcoud\b/gi,     replacement: 'could',     feedback: '"coud" yazım hatası — doğrusu "could".' },
  { pattern: /\bmigh\b/gi,     replacement: 'might',     feedback: '"migh" yazım hatası — doğrusu "might".' },
  { pattern: /\bshal\b/gi,     replacement: 'shall',     feedback: '"shal" yazım hatası — doğrusu "shall".' },
  // ── Negated contractions (missing apostrophe — not real English words) ───────
  { pattern: /\bdont\b/gi,     replacement: "don't",     feedback: '"dont" yazım hatası — doğrusu "don\'t".' },
  { pattern: /\bdoesnt\b/gi,   replacement: "doesn't",   feedback: '"doesnt" yazım hatası — doğrusu "doesn\'t".' },
  { pattern: /\bdidnt\b/gi,    replacement: "didn't",    feedback: '"didnt" yazım hatası — doğrusu "didn\'t".' },
  { pattern: /\bwouldnt\b/gi,  replacement: "wouldn't",  feedback: '"wouldnt" yazım hatası — doğrusu "wouldn\'t".' },
  { pattern: /\bcouldnt\b/gi,  replacement: "couldn't",  feedback: '"couldnt" yazım hatası — doğrusu "couldn\'t".' },
  { pattern: /\bshouldnt\b/gi, replacement: "shouldn't", feedback: '"shouldnt" yazım hatası — doğrusu "shouldn\'t".' },
  { pattern: /\bisnt\b/gi,     replacement: "isn't",     feedback: '"isnt" yazım hatası — doğrusu "isn\'t".' },
  { pattern: /\barent\b/gi,    replacement: "aren't",    feedback: '"arent" yazım hatası — doğrusu "aren\'t".' },
  { pattern: /\bwasnt\b/gi,    replacement: "wasn't",    feedback: '"wasnt" yazım hatası — doğrusu "wasn\'t".' },
  { pattern: /\bwerent\b/gi,   replacement: "weren't",   feedback: '"werent" yazım hatası — doğrusu "weren\'t".' },
  { pattern: /\bhavent\b/gi,   replacement: "haven't",   feedback: '"havent" yazım hatası — doğrusu "haven\'t".' },
  { pattern: /\bhasnt\b/gi,    replacement: "hasn't",    feedback: '"hasnt" yazım hatası — doğrusu "hasn\'t".' },
  { pattern: /\bhadnt\b/gi,    replacement: "hadn't",    feedback: '"hadnt" yazım hatası — doğrusu "hadn\'t".' },
  // ── Be-verb typos ────────────────────────────────────────────────────────────
  // "iz" is not standard English; safe to rewrite as "is" in learner writing.
  { pattern: /\biz\b/gi,       replacement: 'is',        feedback: '"iz" yazım hatası — doğrusu "is".' },
  // "iam" (no space) is a very common mobile-keyboard typo for "I am".
  { pattern: /\biam\b/gi,      replacement: 'I am',      feedback: '"iam" yazım hatası — doğrusu "I am".' },
  // ── Have-form typos ──────────────────────────────────────────────────────────
  { pattern: /\bhav\b/gi,      replacement: 'have',      feedback: '"hav" yazım hatası — doğrusu "have".' },
];

/**
 * Tier-2 modal-position typos — context-gated.
 *
 * Applied ONLY when the typo appears in: [subject pronoun] [typo] [verb].
 * This prevents false positives where the misspelling is a real English word
 * (e.g. "con" can mean "swindle" or "disadvantage").
 *
 * To add a new entry: append { wrong, right, feedbackTr }.  No code changes.
 */
interface _ModalPositionTypo { wrong: string; right: string; feedbackTr: string; }
const _MODAL_POSITION_TYPOS: readonly _ModalPositionTypo[] = [
  {
    wrong:      'con',
    right:      'can',
    feedbackTr: '"con" yazım hatası — doğrusu "can" (modal fiil).',
  },
];

/** Subject pronouns that can precede a modal auxiliary. */
const _AUX_SUBJECT = 'I|you|he|she|it|we|they';

function _checkModalPositionTypos(
  sentence: string,
): { feedback: string; corrected: string } | null {
  for (const { wrong, right, feedbackTr } of _MODAL_POSITION_TYPOS) {
    // Match: [subject] [typo] [base-verb] — the base verb must be at least 2 chars.
    const re = new RegExp(
      `\\b(${_AUX_SUBJECT})\\s+(${wrong})\\s+([a-z]{2,})\\b`,
      'gi',
    );
    re.lastIndex = 0;
    const m = re.exec(sentence);
    if (m) {
      re.lastIndex = 0;
      const fixed = sentence.replace(re, (_, subj, _w, verb) => `${subj} ${right} ${verb}`);
      return { feedback: feedbackTr, corrected: cosmeticFix(fixed) ?? fixed };
    }
  }
  return null;
}

/**
 * Checks the sentence for high-frequency grammar-word / auxiliary typos.
 *
 * Tier 1 (unambiguous misspellings) runs first.
 * Tier 2 (context-gated modal slot) runs if Tier 1 finds nothing.
 *
 * Multi-pass correction handles cascades automatically: e.g.
 *   "he dont know"
 *   → Pass 1 (Rule 17): dont → don't  → "he don't know"
 *   → Pass 2 (Rule 5):  he don't → he doesn't  → "he doesn't know"  ✓
 */
function _checkFunctionWordTypos(
  sentence: string,
): { feedback: string; corrected: string } | null {
  for (const rule of FUNCTION_WORD_TYPOS) {
    rule.pattern.lastIndex = 0;
    if (rule.pattern.test(sentence)) {
      rule.pattern.lastIndex = 0;
      const fixed = sentence.replace(rule.pattern, rule.replacement);
      return { feedback: rule.feedback, corrected: cosmeticFix(fixed) ?? fixed };
    }
  }
  return _checkModalPositionTypos(sentence);
}

// ─── Rule 18 — double comparative / superlative ───────────────────────────────

/**
 * Adjectives that are ALREADY in comparative form.
 * Prefixing them with "more" creates a double comparative — always wrong.
 */
const _ALREADY_COMPARATIVE: readonly string[] = [
  'better', 'worse', 'bigger', 'smaller', 'faster', 'slower', 'longer', 'shorter',
  'older', 'younger', 'higher', 'lower', 'easier', 'harder', 'stronger', 'weaker',
  'richer', 'poorer', 'smarter', 'wiser', 'closer', 'wider', 'deeper', 'cleaner',
  'cheaper', 'heavier', 'lighter', 'hotter', 'colder', 'louder', 'softer',
  'thicker', 'thinner', 'nicer', 'simpler', 'braver', 'lazier', 'busier',
];

/**
 * Adjectives that are ALREADY in superlative form.
 * Prefixing them with "most" creates a double superlative — always wrong.
 */
const _ALREADY_SUPERLATIVE: readonly string[] = [
  'best', 'worst', 'biggest', 'smallest', 'fastest', 'slowest', 'longest', 'shortest',
  'oldest', 'youngest', 'highest', 'lowest', 'easiest', 'hardest', 'strongest',
  'weakest', 'richest', 'poorest', 'smartest', 'wisest', 'closest', 'widest',
  'deepest', 'cleanest', 'cheapest',
];

/**
 * Detects double comparative ("more better") and double superlative ("most best").
 * These forms are never correct in English — both "more" and the -er/-est suffix
 * express the same degree, so only one should appear.
 *
 *   "She is more smarter than me"   → "She is smarter than me"
 *   "This is the most best option"  → "This is the best option"
 */
function _checkDoubleComparative(
  sentence: string,
): { feedback: string; corrected: string } | null {
  // "more + already-comparative" (e.g. "more better")
  {
    const alt = _ALREADY_COMPARATIVE.join('|');
    const re  = new RegExp(`\\bmore\\s+(${alt})\\b`, 'gi');
    re.lastIndex = 0;
    const m = re.exec(sentence);
    if (m) {
      const word  = m[1].toLowerCase();
      const fixed = sentence.replace(new RegExp(`\\bmore\\s+${word}\\b`, 'gi'), word);
      return {
        feedback:  `"more ${word}" hatalı — "${word}" zaten karşılaştırma anlamı taşıyan bir sıfat, önüne "more" eklenmez. Doğrusu: sadece "${word}".`,
        corrected: cosmeticFix(fixed) ?? fixed,
      };
    }
  }
  // "most + already-superlative" (e.g. "most best")
  {
    const alt = _ALREADY_SUPERLATIVE.join('|');
    const re  = new RegExp(`\\bmost\\s+(${alt})\\b`, 'gi');
    re.lastIndex = 0;
    const m = re.exec(sentence);
    if (m) {
      const word  = m[1].toLowerCase();
      const fixed = sentence.replace(new RegExp(`\\bmost\\s+${word}\\b`, 'gi'), word);
      return {
        feedback:  `"most ${word}" hatalı — "${word}" zaten en üst derece anlamı taşıyan bir sıfat, önüne "most" eklenmez. Doğrusu: sadece "${word}".`,
        corrected: cosmeticFix(fixed) ?? fixed,
      };
    }
  }
  return null;
}

// ─── Rule 19 — stative verb + progressive ────────────────────────────────────

/**
 * Stative verbs that are never correct in the progressive aspect in standard
 * English.  These express permanent states (knowledge, belonging, composition)
 * rather than actions — the progressive form is a near-universal EFL error.
 *
 * Deliberately conservative: only verbs where the -ing form is essentially
 * never valid, regardless of context.  Borderline verbs like "want", "need",
 * "like", "love" are excluded because informal use ("I'm loving it") exists.
 *
 * Format: [ base form, gerund ]  — the gerund is computed directly from the
 * base form rather than hard-coded so the list stays compact.
 */
const _STATIVE_VERBS: readonly string[] = [
  'know',       // "I am knowing"    → never correct
  'need',       // "We are needing"  → "We need"
  'want',       // "He is wanting"   → "He wants"
  'prefer',     // "I am preferring" → "I prefer"
  'believe',    // "I am believing"  → never correct (in "I think" sense)
  'understand', // "I am understanding" → never correct
  'mean',       // "I am meaning"    → never correct
  'own',        // "I am owning"     → never correct
  'possess',    // "she is possessing" → never correct
  'belong',     // "it is belonging" → never correct
  'consist',    // "it is consisting" → never correct
  'contain',    // "it is containing" → never correct
];

/** Converts a verb base form to its -ing gerund form. */
function _toGerund(verb: string): string {
  if (verb.endsWith('e') && !verb.endsWith('ee') && !verb.endsWith('oe'))
    return verb.slice(0, -1) + 'ing';
  if (verb.length <= 4 && /[^aeiou][aeiou][bcdfghjklmnpqrstvz]$/.test(verb))
    return verb + verb.slice(-1) + 'ing';
  return verb + 'ing';
}

/**
 * Detects stative verb + progressive pattern.
 *
 *   "I am knowing the answer"   → wrong (stative verb, use simple present)
 *   "She is believing him"       → wrong (use simple present "she believes")
 *   "It is containing sugar"     → wrong (use "it contains")
 *
 * No auto-correction is provided: the correct form depends on whether the
 * subject is singular or plural, which the rule does not currently infer.
 */
function _checkStatativeProgressive(
  sentence: string,
): { feedback: string } | null {
  for (const verb of _STATIVE_VERBS) {
    const gerund = _toGerund(verb);
    const re = new RegExp(`\\b(?:am|is|are|was|were)\\s+${gerund}\\b`, 'gi');
    re.lastIndex = 0;
    if (re.test(sentence)) {
      return {
        feedback: `"${gerund}" şeklinde süregelen zamanda (progressive) kullanım hatalı — "${verb}" fiili bir durumu bildirir (stative verb) ve süregelen zamanda kullanılmaz. Doğrusu: basit zaman ("${verb}…" veya "knows/believes/understands…").`,
      };
    }
  }
  return null;
}

// ─── Rule 20 — uncountable noun pluralization ─────────────────────────────────

/**
 * Uncountable nouns that Turkish EFL learners frequently and incorrectly
 * pluralize.  Every entry in this list is unambiguous: the plural form is
 * NEVER valid in standard learner-level English.
 *
 * Deliberately excluded to avoid false positives:
 *   "researches"  — valid 3rd-person verb ("she researches")
 *   "progresses"  — valid 3rd-person verb ("he progresses")
 *   "evidences"   — valid 3rd-person verb ("this evidences the claim")
 *   "experiences" — countable in certain uses ("many experiences")
 */
/** Uncountable nouns (the correct forms of the plural table below). */
const _UNCOUNTABLE_NOUNS = new Set<string>();

const _UNCOUNTABLE_WRONG_PLURALS: ReadonlyArray<{
  wrong:      string;
  correct:    string;
  feedbackTr: string;
}> = [
  ...(['luggage', 'baggage', 'evidence', 'equipment', 'pollution'] as const).map(noun => ({
    wrong:      `${noun}s`,
    correct:    noun,
    feedbackTr: `"${noun}s" hatalı — "${noun}" sayılamaz isim, çoğul almaz. Doğrusu: "${noun}".`,
  })),
  {
    wrong:      'informations',
    correct:    'information',
    feedbackTr: '"informations" hatalı — "information" sayılamaz isim olduğu için çoğul kullanılmaz. Doğrusu: "information".',
  },
  {
    wrong:      'advices',
    correct:    'advice',
    feedbackTr: '"advices" hatalı — "advice" sayılamaz isim, çoğul almaz. Doğrusu: "advice" veya "pieces of advice".',
  },
  {
    wrong:      'furnitures',
    correct:    'furniture',
    feedbackTr: '"furnitures" hatalı — "furniture" sayılamaz isim, çoğul almaz. Doğrusu: "furniture".',
  },
  {
    wrong:      'knowledges',
    correct:    'knowledge',
    feedbackTr: '"knowledges" hatalı — "knowledge" sayılamaz isim, çoğul almaz. Doğrusu: "knowledge".',
  },
  {
    wrong:      'homeworks',
    correct:    'homework',
    feedbackTr: '"homeworks" hatalı — "homework" sayılamaz isim, çoğul almaz. Doğrusu: "homework" veya "homework assignments".',
  },
  {
    wrong:      'feedbacks',
    correct:    'feedback',
    feedbackTr: '"feedbacks" hatalı — "feedback" sayılamaz isim, çoğul almaz. Doğrusu: "feedback".',
  },
  {
    wrong:      'equipments',
    correct:    'equipment',
    feedbackTr: '"equipments" hatalı — "equipment" sayılamaz isim, çoğul almaz. Doğrusu: "equipment".',
  },
  {
    wrong:      'traffics',
    correct:    'traffic',
    feedbackTr: '"traffics" hatalı — "traffic" sayılamaz isim, çoğul almaz. Doğrusu: "traffic".',
  },
  {
    wrong:      'weathers',
    correct:    'weather',
    feedbackTr: '"weathers" hatalı — "weather" sayılamaz isim, çoğul almaz. Doğrusu: "the weather".',
  },
  {
    wrong:      'musics',
    correct:    'music',
    feedbackTr: '"musics" hatalı — "music" sayılamaz isim, çoğul almaz. Doğrusu: "music".',
  },
];
for (const { correct } of _UNCOUNTABLE_WRONG_PLURALS) _UNCOUNTABLE_NOUNS.add(correct.toLowerCase());

/**
 * Scans for uncountable nouns that have been incorrectly pluralized.
 * Returns the first match found.
 */
function _checkUncountablePlural(
  sentence: string,
): { feedback: string; corrected: string } | null {
  for (const { wrong, correct, feedbackTr } of _UNCOUNTABLE_WRONG_PLURALS) {
    const re = new RegExp(`\\b${wrong}\\b`, 'gi');
    re.lastIndex = 0;
    if (re.test(sentence)) {
      re.lastIndex = 0;
      const fixed = sentence.replace(re, correct);
      return { feedback: feedbackTr, corrected: cosmeticFix(fixed) ?? fixed };
    }
  }
  return null;
}

/**
 * Runs all grammar-rule checks against `sentence` in priority order.
 * Returns the first error found, or null when no errors are detected.
 *
 * `corrected` is optional: omitted when correction confidence is low (Rule 11).
 */
function _checkGrammar(
  sentence: string,
  includeSpelling = true,
): { feedback: string; corrected?: string } | null {

  // ── Rule 1: modal / neg-aux + "to" + infinitive ──────────────────────────
  MODAL_TO_INFINITIVE.lastIndex = 0;
  const modalMatch = MODAL_TO_INFINITIVE.exec(sentence);
  if (modalMatch) {
    const modal = modalMatch[1];
    const verb  = modalMatch[2];
    const isNegAux = /^(didn't|don't|doesn't|won't|wouldn't|couldn't|shouldn't|can't)$/i.test(modal);
    MODAL_TO_INFINITIVE.lastIndex = 0;
    const fixed = sentence.replace(MODAL_TO_INFINITIVE, '$1 $2');
    return {
      feedback: isNegAux
        ? `"${modal} to ${verb}" hatalı — olumsuz yardımcı fiilden (${modal}) sonra "to" gelmez, doğrudan fiil gelir. Doğrusu: "${modal} ${verb}".`
        : `"${modal} to ${verb}" hatalı — modal fiillerden (can, will, should…) sonra "to" gelmez. Doğrusu: "${modal} ${verb}".`,
      corrected: cosmeticFix(fixed) ?? fixed,
    };
  }

  // ── Rule 2: transitive verb + wrong preposition ───────────────────────────
  for (const rule of WRONG_PREP_RULES) {
    rule.pattern.lastIndex = 0;
    if (_testVerbSlot(rule.pattern, sentence)) {
      rule.pattern.lastIndex = 0;
      const fixed = _replaceVerbSlots(rule.pattern, sentence, rule.replacement);
      return {
        feedback:  rule.feedback,
        corrected: cosmeticFix(fixed) ?? fixed,
      };
    }
  }

  // ── Rule 3: 3rd-person singular subject–verb agreement ───────────────────
  const r3 = _checkThirdPersonSingular(sentence);
  if (r3) return r3;

  // ── Rule 4: be-verb subject agreement ────────────────────────────────────
  const r4 = _checkBeAgreement(sentence);
  if (r4) return r4;

  // ── Rule 5: do/does subject-auxiliary agreement ───────────────────────────
  const r5 = _checkDoDoesAgreement(sentence);
  if (r5) return r5;

  // ── Rule 6: modal + past-participle / -ed form ────────────────────────────
  const r6 = _checkModalWithParticipleForm(sentence);
  if (r6) return r6;

  // ── Rule 6b: modal + 3rd-person-singular inflected verb ──────────────────
  const r6b = _checkModalWithInflectedVerb(sentence);
  if (r6b) return r6b;

  // ── Rule 7: double negation ───────────────────────────────────────────────
  const r7 = _checkDoubleNegation(sentence);
  if (r7) return r7;

  // ── Rule 8: 1st/2nd/plural subject + 3rd-singular verb form ──────────────
  const r8 = _checkPluralSubjectInflectedVerb(sentence);
  if (r8) return r8;

  // ── Rule 9: a / an article mismatch ──────────────────────────────────────
  const r9 = _checkArticle(sentence);
  if (r9) return r9;

  // ── Rule 10: irregular past form after "to" / negative auxiliaries ────────
  const r10 = _checkWrongFormAfterAuxiliary(sentence);
  if (r10) return r10;

  // ── Rule 11: wrong preposition after "different" ──────────────────────────
  const r11 = _checkDifferentWithPrep(sentence);
  if (r11) return r11;

  // ── Rule 12: common learner misspellings ──────────────────────────────────
  const r12 = includeSpelling ? _checkCommonMisspellings(sentence) : null;
  if (r12) return r12;

  // ── Rule 13: wrong preposition with group-membership nouns ────────────────
  const r13 = _checkGroupMembershipPrep(sentence);
  if (r13) return r13;

  // ── Rule 14: invalid "require + to-infinitive" argument structure ─────────
  const r14 = _checkVerbArgumentErrors(sentence);
  if (r14) return r14;

  // ── Rule 15: verb + wrong complement structure ────────────────────────────
  const r15 = _checkVerbStructure(sentence);
  if (r15) return r15;

  // ── Rule 16: gerund-requiring preposition constructions ───────────────────
  const r16 = _checkPrepGerundErrors(sentence);
  if (r16) return r16;

  // ── Rule 16b: "good/bad/… at [known-verb] [object]" ──────────────────────
  const r16b = _checkGoodAtVerbObject(sentence);
  if (r16b) return r16b;

  // ── Rule 17: function-word / auxiliary typos ──────────────────────────────
  const r17 = includeSpelling ? _checkFunctionWordTypos(sentence) : null;
  if (r17) return r17;

  // ── Rule 18: double comparative / superlative ─────────────────────────────
  const r18 = _checkDoubleComparative(sentence);
  if (r18) return r18;

  // ── Rule 19: stative verb + progressive ──────────────────────────────────
  const r19 = _checkStatativeProgressive(sentence);
  if (r19) return r19;

  // ── Rule 20: uncountable noun pluralization ───────────────────────────────
  const r20 = _checkUncountablePlural(sentence);
  if (r20) return r20;

  return null;
}

// ─── Multi-pass correction ────────────────────────────────────────────────────

/**
 * Applies grammar corrections iteratively until no more rules fire or the
 * safety limit is reached.
 *
 * Problem this solves:
 *   `_checkGrammar` returns on the FIRST error found.  A sentence may contain
 *   more than one independent grammar error (e.g. a wrong preposition AND a
 *   subject-verb agreement error).  Running only one pass leaves the corrected
 *   sentence partially fixed.
 *
 *   Example:
 *     "This decision affect on everyone in the company"
 *     Pass 1 — Rule 2 fires: removes "on"  → "This decision affect everyone …"
 *     Pass 2 — Rule 3 fires: fixes verb    → "This decision affects everyone …"
 *     Pass 3 — no more errors               → done ✓
 *
 * Termination guarantees:
 *   • Loop exits when `_checkGrammar` returns null (no errors).
 *   • Loop exits when the rule returns no `corrected` string (Rule 11 —
 *     restructuring required, no automatic fix possible).
 *   • Loop exits when a pass produces no net change (safety against cycles).
 *   • Hard cap of `MAX_CORRECTION_PASSES` iterations.
 *
 * Returns the fully corrected sentence, or `undefined` when the original
 * sentence had no detectable errors (caller should not show a correction box).
 */
const MAX_CORRECTION_PASSES = 5;

function _applyAllCorrections(sentence: string): string | undefined {
  let current = sentence;
  let changed = false;

  for (let pass = 0; pass < MAX_CORRECTION_PASSES; pass++) {
    const error = _checkGrammar(current);
    if (!error) break;                       // no more errors — fully corrected
    if (!error.corrected) break;             // rule can't auto-fix (e.g. Rule 11)
    if (error.corrected === current) break;  // safety: fix produced no net change
    current = error.corrected;
    changed = true;
  }

  return changed ? current : undefined;
}

// ─── Public API ───────────────────────────────────────────────────────────────

// ─── Structural pattern guards ────────────────────────────────────────────────

/**
 * Returns true when the sentence contains `do/does/did + regular past (-ed)`
 * — a common Turkish-learner error where the past marker is doubled:
 *   "I did achieved"   → wrong  (did + base form required)
 *   "She does liked"   → wrong
 *   "He do explained"  → wrong
 *
 * The pattern targets words ending in a consonant + "ed" (e.g. "achieved",
 * "explained", "supported") which are unambiguously regular past tense / past
 * participle forms.  Words ending in a vowel + "ed" (e.g. "freed", "agreed",
 * "used") are excluded to avoid false positives on valid forms like "do need".
 *
 * Irregular forms ("did went", "did came") are already caught by Rule 10
 * (_checkWrongFormAfterAuxiliary). This helper fills the gap for regular verbs.
 */
function _localHasDoDidPastForm(sentence: string): boolean {
  // Matches do-support variants + word ending in consonant+ed.
  // Covers:
  //   Affirmative:  do / does / did
  //   Contracted neg: don't / doesn't / didn't
  //   Full neg:       did not / does not / do not  (optional "not" gap)
  //
  // "didn't considered", "don't explained", "did not provided" are all wrong —
  // do-support always requires the base (infinitive) form.
  const re = /\b(?:didn't|don't|doesn't|did\s+not|does\s+not|do\s+not|do|does|did)\s+([a-z]+[^aeiou\s]ed)\b/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(sentence)) !== null) {
    const word = m[1].toLowerCase();
    // Minimum length guard: avoid "I did red" or "she does bed" type noise
    if (word.length < 4) continue;
    return true;
  }
  return false;
}

/**
 * Returns true when the sentence contains two auxiliary verbs in collision —
 * a pattern that always indicates a structurally broken verb chain.
 *
 * Two distinct error families are detected:
 *
 *   Family A — "did" followed by a finite auxiliary:
 *     "did was", "did is", "did are", "did am", "did were"
 *     "did has", "did had", "did does", "did did"
 *     "did can", "did will", "did would", "did should", "did could"
 *     "did might", "did may", "did must", "did shall"
 *     Excludes "did have", "did do", "did be" — valid in emphatic constructions
 *     ("She did have it.", "I did do it.").
 *
 *   Family B — any auxiliary followed by "did":
 *     "is did", "are did", "was did", "can did", "should did", etc.
 *     ("did" in past-tense slot after another finite aux is always wrong)
 *
 * Does NOT catch every double-aux pattern — valid combinations such as
 * "should have", "will be", "has been", "would have" are untouched.
 */
function _localHasDoubleAuxiliary(sentence: string): boolean {
  // Finite auxiliaries that cannot immediately follow "did".
  // "have", "do", "be" (bare infinitives) are excluded: "did have / did do" are
  // valid emphatic constructions in English.
  const AFTER_DID =
    'is|am|are|was|were|has|had|does|did|can|could|will|would|shall|should|may|might|must';

  // All finite auxiliaries that cannot immediately precede "did".
  const BEFORE_DID =
    'am|is|are|was|were|have|has|had|do|does|can|could|will|would|shall|should|may|might|must';

  if (new RegExp(`\\bdid\\s+(?:${AFTER_DID})\\b`, 'i').test(sentence)) return true;
  if (new RegExp(`\\b(?:${BEFORE_DID})\\s+did\\b`,  'i').test(sentence)) return true;
  return false;
}

// ─── Adjacent verb–auxiliary collision guard ─────────────────────────────────

/**
 * Set of non-auxiliary verb base forms — every verb from THIRD_PERSON_VERBS
 * that is NOT itself an auxiliary or modal.
 *
 * Auxiliaries excluded (they legitimately appear before other auxiliaries):
 *   be/am/is/are/was/were  have/has/had  do/does/did
 *   can/could/will/would/shall/should/may/might/must
 */
const _NON_AUX_VERB_BASES: ReadonlySet<string> = new Set(
  THIRD_PERSON_VERBS.filter(v => !/^(?:be|have|do|can|could|will|would|shall|should|may|might|must)$/.test(v)),
);

/**
 * Finite auxiliaries / modals / be-verb conjugations that, when appearing
 * immediately AFTER a non-auxiliary verb base form, signal a broken clause.
 *
 * "provide is", "expect will", "manage was", "achieve can" — none of these
 * two-token adjacencies is grammatical English.
 *
 * Deliberately narrow: only the conjugated / modal forms are listed.
 * Bare infinitives (be, have, do) are excluded because catenative constructions
 * like "help build", "let go", "make work" are valid and common.
 */
const _FINITE_SECOND_RE =
  /^(?:am|is|are|was|were|has|had|does|did|can|could|will|would|shall|should|may|might|must)$/i;


// ─── Finite verb presence guard ──────────────────────────────────────────────
//
// Pre-compiled at module load — derived from existing lists so there is a
// single source of truth.  No new vocabulary to maintain.

/** Matches any unambiguous finite auxiliary, modal, be-verb, or common
 *  contracted form (don't, doesn't, won't, isn't, aren't, etc.). */
const _FINITE_AUX_RE =
  /\b(?:am|is|are|was|were|do|does|did|have|has|had|can|could|will|would|shall|should|may|might|must)\b|don'?t|doesn'?t|didn'?t|won'?t|wouldn'?t|can'?t|couldn'?t|shouldn'?t|isn'?t|aren'?t|wasn'?t|weren'?t|hasn'?t|haven'?t|hadn'?t/i;

/**
 * Set of 3rd-person singular inflected forms of all known verbs.
 * "supports", "helps", "requires", etc. — unambiguous finite verb tokens.
 */
const _THIRD_PERSON_VERB_FORMS: ReadonlySet<string> = new Set(
  THIRD_PERSON_VERBS.map(v => toThirdPersonSingular(v)),
);

/**
 * Regex for subject pronoun + known base-form verb.
 * Catches "I support", "they help", "we provide" — valid finite constructions
 * that contain no auxiliary and no inflected form.
 */
const _SUBJECT_BASE_VERB_RE: RegExp = (() => {
  const alt = [...new Set(THIRD_PERSON_VERBS)].join('|');
  return new RegExp(`\\b(?:I|you|we|they)\\s+(?:${alt})\\b`, 'i');
})();

/** Set of irregular past tense forms — "went", "ran", "came", "said", … */
const _IRREGULAR_PAST_FORMS: ReadonlySet<string> = new Set(
  Object.keys(IRREGULAR_PAST_TO_BASE),
);

/** Set of verb base forms for the regular-past -ed stripping pass. */
const _KNOWN_VERB_BASES: ReadonlySet<string> = new Set(THIRD_PERSON_VERBS);

/**
 * Returns true when the sentence contains at least one finite (conjugated)
 * verb form — a necessary condition for a grammatical English sentence.
 *
 * Detection strategy — four passes, each operating on pre-compiled data:
 *
 *   Pass 1 — Auxiliary / modal / be-verb (fastest, most common path):
 *             am/is/are/was/were · do/does/did · have/has/had
 *             can/could/will/would/shall/should/may/might/must
 *
 *   Pass 2 — 3rd-person singular inflected forms of known verbs:
 *             "supports", "helps", "requires", "runs", …
 *
 *   Pass 3 — Subject pronoun + base-form verb:
 *             "I support", "they help", "we provide", "you decide"
 *             (finite without any auxiliary)
 *
 *   Pass 4 — Irregular past tense forms:
 *             "went", "ran", "came", "said", "gave", "knew", …
 *
 *   Pass 5 — Regular past tense -ed forms of known verbs:
 *             "walked", "helped", "supported", "achieved"
 *             (strips -ed / consonant-doubling and checks against known base set)
 *
 * Permissive by design: errs toward returning true (sentence passes) when
 * uncertain.  The guard only fires when ALL five passes find nothing — which
 * happens exclusively for bare noun-phrase fragments:
 *   "A very important support for students."  → no finite verb → false
 *   "The achieve of my goals."                → no finite verb → false
 *   "Beautiful increase in productivity."     → no finite verb → false
 *
 * Valid sentences in all common forms pass reliably:
 *   "I support the team."       → Pass 3 ✓
 *   "She supports the team."    → Pass 2 ✓
 *   "He supported the team."    → Pass 5 ✓
 *   "They will support us."     → Pass 1 ✓
 *   "She went home."            → Pass 4 ✓
 */
function _localHasFiniteVerb(sentence: string): boolean {
  // Pass 1 — auxiliary / modal / be-verb (regex on the original string)
  if (_FINITE_AUX_RE.test(sentence)) return true;

  const tokens = sentence
    .toLowerCase()
    .replace(/[^a-z\s]/g, '')
    .split(/\s+/)
    .filter(Boolean);

  // Pass 2 — 3rd-person singular form of a known verb ("supports", "helps")
  for (const t of tokens) {
    if (_THIRD_PERSON_VERB_FORMS.has(t)) return true;
  }

  // Pass 3 — subject pronoun + base-form verb ("I support", "they improve")
  if (_SUBJECT_BASE_VERB_RE.test(sentence)) return true;

  // Pass 4 — irregular past tense ("went", "ran", "came", …)
  for (const t of tokens) {
    if (_IRREGULAR_PAST_FORMS.has(t)) return true;
  }

  // Pass 5 — regular past tense: strip -ed and check against known base set.
  // Uses `edToBase` (already defined in this module) plus a '+e' fallback for
  // verbs ending in silent-e: "achieved" → edToBase → "achiev" → +"e" → "achieve" ✓
  for (const t of tokens) {
    if (t.length < 4 || !t.endsWith('ed')) continue;
    const base = edToBase(t);
    if (base !== t && (_KNOWN_VERB_BASES.has(base) || _KNOWN_VERB_BASES.has(base + 'e'))) {
      return true;
    }
  }

  // Pass 6 — causative/imperative "let": "Let her manage", "Let me help"
  // "let" past = base (no -ed form), not in IRREGULAR_PAST_TO_BASE, but it IS
  // a finite verb in both imperative and causative constructions.
  if (/\blet\s+/i.test(sentence)) return true;

  // Pass 8 — imperative sentence: sentence begins with a known base-form verb.
  //
  // "Provide excellent service."   → tokens[0] = "provide" ∈ _KNOWN_VERB_BASES ✓
  // "Explain the problem clearly." → tokens[0] = "explain" ∈ _KNOWN_VERB_BASES ✓
  // "Consider the risks carefully." → tokens[0] = "consider" ∈ _KNOWN_VERB_BASES ✓
  //
  // Guard conditions to prevent false positives:
  //   - Token must NOT end in -ing (gerund phrase: "Providing support." = fragment)
  //   - Minimum 2 tokens required (bare single-word imperatives like "Go!" too
  //     short to be a meaningful Sentence Builder submission anyway)
  //   - Only fires when all earlier passes found nothing — so sentences that
  //     already have an explicit finite verb (auxiliary, 3rd-person form, etc.)
  //     don't rely on this pass.
  if (tokens.length >= 2 && _KNOWN_VERB_BASES.has(tokens[0]) && !tokens[0].endsWith('ing')) {
    return true;
  }

  // Pass 8b — polite imperative: "Please [verb] …"
  // "Please describe your experience." → tokens[0]="please", tokens[1]="describe" ∈ KNOWN_VERB_BASES
  if (
    tokens.length >= 3 &&
    tokens[0] === 'please' &&
    _KNOWN_VERB_BASES.has(tokens[1]) &&
    !tokens[1].endsWith('ing')
  ) {
    return true;
  }

  // Pass 7 — plural noun subject + base-form verb:
  // "Good teachers provide students with knowledge."
  // "Students learn English every day."
  // Heuristic: a token ending in -s that is NOT a known 3rd-person verb form
  // (i.e., not "provides", "helps") is likely a plural noun; if a known base
  // verb follows within 3 positions, the sentence has a finite predicate.
  for (let i = 0; i < tokens.length - 1; i++) {
    const t = tokens[i];
    if (t.length >= 4 && t.endsWith('s') && !_THIRD_PERSON_VERB_FORMS.has(t)) {
      for (let j = i + 1; j <= Math.min(i + 3, tokens.length - 1); j++) {
        if (_KNOWN_VERB_BASES.has(tokens[j])) return true;
      }
    }
  }

  return false;
}

// ─── Precision tiers for the structural guards ────────────────────────────────
//
// The Step 2b guards above were written as hard vetoes, but several of them are
// low-precision: measured on the app's 1 000 correct example sentences, the
// finite-verb guard rejected 122, be + X 95 and have + X 49 ("There is a TALL
// tree", "She has A big collection", "We had TO wait", "We usually EAT lunch").
//
// The classifiers below split each guard into:
//   'error'      — the pattern is unambiguous → the sentence fails locally
//   'suspicion'  — plausible but ambiguous → defer to the detailed analysis
//   null         — not this error

const _VOCAB_BY_POS = (pos: string): string[] =>
  getLocalWords().filter(w => w.partOfSpeech === pos).map(w => w.word.toLowerCase());

/** App vocabulary words tagged as adjectives — never a bare verb after "be". */
const _VOCAB_ADJECTIVES: ReadonlySet<string> = new Set(_VOCAB_BY_POS('adjective'));

/**
 * Every verb base form the engine knows: the rule list, the app's own verb
 * vocabulary (the target word is usually the word a learner misuses), and the
 * bases of the irregular-past table.
 */
const _ALL_VERB_BASES: ReadonlySet<string> = new Set([
  ...THIRD_PERSON_VERBS,
  ..._VOCAB_BY_POS('verb'),
  ...Object.values(IRREGULAR_PAST_TO_BASE),
]);

/** Verb bases that are also common adjectives / predicate words after "be". */
const _BE_COMPLEMENT_HOMOGRAPHS = new Set([
  'like', 'close', 'open', 'free', 'clear', 'complete', 'perfect', 'clean', 'dry',
  'empty', 'warm', 'cool', 'quiet', 'calm', 'slow', 'fast', 'light', 'right',
  'wrong', 'present', 'last', 'fit', 'better', 'well', 'upset', 'set', 'cut',
  'hurt', 'worth', 'due', 'near', 'still', 'even', 'late', 'live', 'mean', 'level',
  'content', 'secure', 'correct', 'separate', 'direct', 'narrow', 'smooth',
]);

/** Verb bases that are also uncountable nouns, valid bare after "be" / "have". */
const _MASS_NOUN_HOMOGRAPHS = new Set([
  'love', 'work', 'research', 'practice', 'help', 'change', 'control', 'damage',
  'care', 'support', 'focus', 'study', 'experience', 'respect', 'progress', 'fun',
  'time', 'trouble', 'harm', 'travel', 'exercise', 'balance', 'access', 'design',
  'demand', 'need', 'hope', 'fear', 'rest', 'sleep', 'play', 'drink', 'food',
  'water', 'interest', 'doubt', 'faith', 'trust', 'value', 'power', 'order',
  'pressure', 'permission', 'information', 'attention', 'contact', 'influence',
]);

/** Bases identical to their past participle — valid after have/has/had. */
const _BASE_EQUALS_PARTICIPLE = new Set([
  'come', 'become', 'overcome', 'run', ..._PAST_EQUALS_BASE,
]);

const _SUBJECT_PRONOUN_RE = /^(?:i|you|he|she|it|we|they)$/;
const _OBJECT_START_WORDS = new Set([
  'the', 'a', 'an', 'my', 'your', 'his', 'her', 'its', 'our', 'their', 'this',
  'these', 'those', 'me', 'him', 'us', 'them', 'some', 'any', 'every', 'each',
]);
const _NOUN_READING_FOLLOWERS = new Set([
  'that', 'to', 'for', 'of', 'in', 'on', 'at', 'with', 'about', 'from', 'and',
  'or', 'but', 'when', 'because', 'if', 'as', 'than',
]);
const _GAP_ADVERBS = new Set([
  'not', 'also', 'just', 'still', 'always', 'never', 'really', 'already', 'often',
  'usually', 'sometimes', 'even', 'only', 'ever', 'yet', 'recently', 'finally',
  'nearly', 'hardly', 'barely', 'actually', 'probably', 'certainly', 'definitely',
  'simply', 'rarely', 'seldom', 'generally', 'normally', 'all', 'both',
]);

function _guardTokens(sentence: string): string[] {
  return sentence.toLowerCase().replace(/[^a-z\s]/g, ' ').split(/\s+/).filter(Boolean);
}

/** Skips up to two gap adverbs ("not", "really", "-ly") starting at `j`. */
function _skipGapAdverbs(tokens: string[], j: number): number {
  let skipped = 0;
  while (j < tokens.length && skipped < 2 && (_GAP_ADVERBS.has(tokens[j]) || /ly$/.test(tokens[j]))) {
    j++; skipped++;
  }
  return j;
}

/** Regular comparative / superlative forms of the vocabulary adjectives. */
const _COMPARATIVE_FORMS = new Set<string>();
const _SUPERLATIVE_FORMS = new Set<string>();
for (const a of _VOCAB_ADJECTIVES) {
  if (a.length > 7) continue; // long adjectives use more/most
  const stem = /[^aeiou]y$/.test(a) ? a.slice(0, -1) + 'i'
             : /[^aeiou][aeiou][bdgmnpt]$/.test(a) ? a + a.slice(-1)
             : a.endsWith('e') ? a.slice(0, -1) : a;
  _COMPARATIVE_FORMS.add(stem + 'er');
  _SUPERLATIVE_FORMS.add(stem + 'est');
}

let _allVerbAltCache: string | null = null;
/** Regex alternation of every known verb base (longest first), built once. */
function _allVerbAlt(): string {
  return _allVerbAltCache ??= [..._ALL_VERB_BASES].sort((a, b) => b.length - a.length).join('|');
}

/**
 * "there is/was" + plural quantity, or "there are/were" + a/an + singular:
 *   "There is many people…", "There are a big problem…".
 * "There are a lot of / a few / a number of…" are valid and skipped.
 */
function _localHasThereBeAgreement(sentence: string): boolean {
  if (/\bthere\s+(?:is|was)\s+(?:many|several|both|two|three|four|five|six|seven|eight|nine|ten)\b/i.test(sentence)) return true;
  const m = /\bthere\s+(?:are|were)\s+(?:a|an)\s+([a-z]+)/i.exec(sentence);
  const next = m?.[1].toLowerCase() ?? '';
  return !!m && !_ARTICLE_ARE_SKIP.has(next) &&
    !/^(?:great|good|whole|hundred|thousand|million|billion|dozen|total|large|small)$/.test(next);
}

/**
 * A sentence-initial past-time adverbial followed by a present-tense
 * be / do / have: "Yesterday she is busy", "Last week they don't come".
 */
const _PAST_MARKER_SUBJECT_RE =
  /^\s*(?:yesterday|last\s+(?:night|week|weekend|month|year|summer|winter|spring|autumn|time|monday|tuesday|wednesday|thursday|friday|saturday|sunday)|(?:a|an|one|two|three|four|five|six|seven|eight|nine|ten|few|many)\s+(?:minutes?|hours?|days?|weeks?|months?|years?)\s+ago)\s*,?\s+(?:i|you|he|she|it|we|they)\s+([a-z']+)/i;

function _localHasPastMarkerWithPresent(sentence: string): boolean {
  const m = _PAST_MARKER_SUBJECT_RE.exec(sentence);
  if (!m) return false;
  const verb = m[1].toLowerCase();
  // "Many years ago they say…", "Yesterday, you know, I met…": present-tense
  // reporting / parenthetical verbs about a past event are valid.
  if (/^(?:say|says|know|think|believe|mean|see|guess|remember|hear|read|suppose)$/.test(verb)) return false;
  if (/^(?:am|is|are|do|does|don't|doesn't|have|has)$/.test(verb)) return true;
  // Present-tense lexical verb: "Last year we travel to Spain."
  if (_PAST_EQUALS_BASE.has(verb) || _IRREGULAR_PAST_FORMS.has(verb)) return false;
  if (_ALL_VERB_BASES.has(verb)) return true;
  return [verb.slice(0, -1), verb.slice(0, -2), verb.slice(0, -3) + 'y']
    .some(b => _ALL_VERB_BASES.has(b) && toThirdPersonSingular(b) === verb);
}

/** "was hasn't", "is can": a be-verb directly followed by another finite auxiliary. */
function _localHasBeAuxCollision(sentence: string): boolean {
  // The be-verb must follow a clause-initial subject: in "Where he is doesn't
  // matter" the auxiliary belongs to the main clause.
  const re = /\b(i|you|he|she|it|we|they)\s+(?:am|is|are|was|were)\s+(?:not\s+)?(?:has|have|had|does|do|did|can|could|will|would|shall|should|may|might|must|hasn't|haven't|hadn't|doesn't|don't|didn't|can't|won't|wouldn't|couldn't|shouldn't)\b/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(sentence)) !== null) {
    const prefix = sentence.slice(0, m.index);
    if (_isClauseInitial(prefix) && !/\b(?:where|what|when|why|how|who|whether|that|if)\s*$/i.test(prefix)) return true;
  }
  return false;
}

/** Verb bases that are also everyday nouns ("the use of", "the rise of", "the result of"). */
const _COMMON_NOUN_VERB_HOMOGRAPHS = new Set([
  'use', 'start', 'rise', 'fall', 'turn', 'cost', 'look', 'rest', 'sound', 'end',
  'result', 'record', 'report', 'view', 'form', 'place', 'test', 'process', 'cause',
  'run', 'cut', 'drop', 'walk', 'call', 'show', 'play', 'set', 'hold', 'stay',
  'break', 'move', 'pass', 'return', 'share', 'step', 'stop', 'touch', 'watch',
  'wish', 'offer', 'order', 'point', 'price', 'smell', 'taste', 'feel', 'face',
  'fight', 'guess', 'laugh', 'smile', 'dream', 'plan', 'question', 'answer',
  'judge', 'mark', 'matter', 'measure', 'name', 'note', 'notice', 'picture',
  'promise', 'reach', 'reply', 'rule', 'search', 'sign', 'surprise', 'talk',
  'trade', 'vote', 'wait', 'worry', 'issue', 'purchase', 'request', 'review',
  'claim', 'limit', 'store', 'board', 'present', 'display', 'charge', 'contact',
  'release', 'risk', 'mind', 'experience', 'project', 'study', 'increase', 'spread',
]);

function _isNounHomograph(word: string): boolean {
  return VOCAB_SINGULAR_NOUNS.has(word) || _MASS_NOUN_HOMOGRAPHS.has(word) ||
    _VERB_PATTERN_NOUN_HOMOGRAPHS.has(word) || _COMMON_NOUN_VERB_HOMOGRAPHS.has(word);
}

/**
 * Word-class errors in a fixed slot:
 *   det + pure verb + "of"         "The consider of this issue…"  (noun needed)
 *   infinitive marker + noun       "I have to decision this…"     (verb needed;
 *                                  only suffixes that rule out a verb reading —
 *                                  "-ment / -ance / -ence" do not: "to document",
 *                                  "to balance", "to experience")
 */
function _localHasWordClassError(sentence: string): boolean {
  const tokens = _guardTokens(sentence);
  for (let i = 0; i + 2 < tokens.length; i++) {
    const [a, b, c] = [tokens[i], tokens[i + 1], tokens[i + 2]];
    // det + (adjective) + pure verb + "of": "The consider of…", "A clear describe of…"
    const d = tokens[i + 3];
    const verbSlot = c === 'of' ? b : (d === 'of' && (_VOCAB_ADJECTIVES.has(b) || _ADJECTIVE_SUFFIX_RE.test(b)) ? c : null);
    if (_NOUN_SLOT_DETERMINERS.has(a) && verbSlot &&
        _ALL_VERB_BASES.has(verbSlot) && !_isNounHomograph(verbSlot) && !_VOCAB_ADJECTIVES.has(verbSlot)) return true;
    if (/^(?:have|has|had|need|needs|needed|want|wants|wanted|able|try|tries|tried|decide|decided|hope|hoped)$/.test(a) &&
        b === 'to' && /(?:tion|sion|ness|ity|ship|hood|ism)$/.test(c) && !_ALL_VERB_BASES.has(c) &&
        !/^(?:position|question|function|mention|caution|station|condition|motion|petition|ration|auction|section|partition|sanction|commission|pension|vision|envision|audition|proposition|reposition|requisition)$/.test(c)) return true;
  }
  return false;
}

const _DEGREE_ADVERBS = new Set(['very', 'so', 'too', 'quite', 'extremely', 'rather', 'pretty']);

/** True when tokens[i] is an auxiliary opening a question and tokens[i+1] is its pronoun subject. */
function _isQuestionInversion(tokens: string[], i: number): boolean {
  const opensQuestion = i === 0 || /^(?:what|where|when|why|how|who|which)$/.test(tokens[i - 1]);
  return opensQuestion && i + 1 < tokens.length && _SUBJECT_PRONOUN_RE.test(tokens[i + 1]);
}

type _GuardClass = 'error' | 'suspicion' | null;
const _worse = (a: _GuardClass, b: _GuardClass): _GuardClass =>
  a === 'error' || b === 'error' ? 'error' : (a ?? b);

/**
 * be-verb + bare verb ("I am agree", "The price is increase").
 * Only a KNOWN verb base right after the be-verb (adverbs skipped) counts;
 * adjectives, nouns after a determiner and unknown words are complements.
 */
function _classifyBeBareverb(sentence: string): _GuardClass {
  const tokens = _guardTokens(sentence);
  let result: _GuardClass = null;
  for (let i = 0; i < tokens.length; i++) {
    if (!/^(?:am|is|are|was|were)$/.test(tokens[i])) continue;
    // Inverted question: "Are you agree?", "Is she go…?" — skip the subject pronoun.
    const inverted = _isQuestionInversion(tokens, i);
    const j = _skipGapAdverbs(tokens, inverted ? i + 2 : i + 1);
    // be + degree adverb + verb/noun: "I am very worry", "It was very help".
    if (_DEGREE_ADVERBS.has(tokens[j])) {
      const d = tokens[j + 1];
      if (d && !_VOCAB_ADJECTIVES.has(d) && !_BE_COMPLEMENT_HOMOGRAPHS.has(d) && d !== 'fun' && d !== 'much' &&
          (_ALL_VERB_BASES.has(d) || VOCAB_SINGULAR_NOUNS.has(d))) return 'error';
      continue;
    }
    const w = tokens[j];
    if (!w || !_ALL_VERB_BASES.has(w)) continue;
    if (inverted && w === 'like') { result = _worse(result, 'suspicion'); continue; } // "Is it like a dream?" vs "Are you like…?"
    // Passive "is run / is put / is set" is valid; "is become" is not.
    if (_BE_COMPLEMENT_HOMOGRAPHS.has(w) || _VOCAB_ADJECTIVES.has(w) || _PAST_EQUALS_BASE.has(w) || w === 'run') continue;
    if (_MASS_NOUN_HOMOGRAPHS.has(w)) {
      // "My passion is research" (noun) vs "I am support the team" (verb + object).
      const pronounSubject = i > 0 && _SUBJECT_PRONOUN_RE.test(tokens[i - 1]);
      const next = tokens[j + 1];
      result = _worse(result, pronounSubject && !!next && _OBJECT_START_WORDS.has(next) ? 'error' : 'suspicion');
      continue;
    }
    return 'error';
  }
  return result;
}

/**
 * have/has/had + bare verb ("She has finish", "I have increase the price").
 * Possessive have + noun phrase and "have to" are valid and never flagged.
 */
function _classifyHaveBareverb(sentence: string): _GuardClass {
  const tokens = _guardTokens(sentence);
  let result: _GuardClass = null;
  for (let i = 0; i < tokens.length; i++) {
    if (!/^(?:have|has|had)$/.test(tokens[i])) continue;
    // Inverted question: "Have you ever eat sushi?" — skip the subject pronoun.
    const j = _skipGapAdverbs(tokens, _isQuestionInversion(tokens, i) ? i + 2 : i + 1);
    const w = tokens[j];
    if (!w || !_ALL_VERB_BASES.has(w) || _BASE_EQUALS_PARTICIPLE.has(w)) continue;
    const isNounHomograph = _MASS_NOUN_HOMOGRAPHS.has(w) || VOCAB_SINGULAR_NOUNS.has(w);
    if (!isNounHomograph) return 'error';
    // Homograph: "have increase the price" (verb) vs "had hope that…" (noun).
    const next = tokens[j + 1];
    if (!next || _NOUN_READING_FOLLOWERS.has(next)) continue;
    result = _worse(result, _OBJECT_START_WORDS.has(next) ? 'error' : 'suspicion');
  }
  return result;
}

/**
 * Directly adjacent [verb base] + [finite auxiliary] ("She achieve can do it").
 * The same adjacency is valid when the first word is a noun subject ("The study
 * was…", "climate change must…") or ends a relative clause ("the skills you
 * learn will help").
 */
function _classifyAdjacentVerbAux(sentence: string): _GuardClass {
  const tokens = sentence.toLowerCase().replace(/[^a-z\s]/g, '').split(/\s+/).filter(Boolean);
  let result: _GuardClass = null;
  for (let i = 1; i < tokens.length - 1; i++) {
    const t1 = tokens[i];
    if (!_NON_AUX_VERB_BASES.has(t1) || !_FINITE_SECOND_RE.test(tokens[i + 1])) continue;
    const prev = tokens[i - 1];
    if (_SUBJECT_PRONOUN_RE.test(prev) && prev !== 'it') {
      // Sentence-initial subject ("She achieve can…") or the subject of a
      // question inversion ("Can you provide is…") → broken verb chain.
      // Otherwise it may end a relative clause ("the skills you learn will…").
      const beforeSubject = tokens[i - 2];
      const definite = i - 1 === 0 || (!!beforeSubject && _FINITE_SECOND_RE.test(beforeSubject));
      result = _worse(result, definite ? 'error' : 'suspicion');
    } else if (_FINITE_SECOND_RE.test(prev)) {
      result = _worse(result, 'suspicion');
    } else if (_NOUN_SLOT_DETERMINERS.has(prev)) {
      // A pure verb used as a noun subject: "The expect will be…"; a noun
      // homograph is the normal case ("The study was…").
      if (!_isNounHomograph(t1) && !_VOCAB_ADJECTIVES.has(t1)) result = _worse(result, 'error');
    } else if (!_NON_NOUN_FUNCTION_WORDS.has(prev)) {
      // Noun subject + verb + auxiliary: "The students decide will…",
      // "My mother help can me…".  A noun homograph stays ambiguous.
      result = _worse(result, _isNounHomograph(t1) || _VOCAB_ADJECTIVES.has(t1) ? 'suspicion' : 'error');
    }
  }
  return result;
}

/**
 * Lexicon-backed finite-verb evidence, used on top of `_localHasFiniteVerb`
 * (whose closed verb list misses "called", "listens", "We usually play").
 * The no-finite-verb signal is only ever a suspicion: a closed lexicon cannot
 * prove that a sentence has no verb.
 */
/** Common irregular simple-past forms missing from IRREGULAR_PAST_TO_BASE. */
const _EXTRA_IRREGULAR_PAST = new Set([
  'felt', 'became', 'woke', 'forgot', 'understood', 'taught', 'caught', 'fought',
  'sought', 'slept', 'swept', 'wept', 'hung', 'struck', 'shook', 'hid', 'bit',
  'lit', 'slid', 'dealt', 'lent', 'bent', 'spun', 'sank', 'stuck', 'dug', 'fed',
  'fled', 'sped', 'overcame', 'withdrew', 'undertook', 'mistook', 'forgave',
  'arose', 'awoke', 'tore', 'swore', 'shone', 'sprang', 'stole', 'drove', 'rode',
  'shot', 'fit', 'quit', 'thought', 'bought', 'brought', 'built', 'sent', 'spent',
]);

function _hasFiniteVerbLexicon(sentence: string): boolean {
  const tokens = _guardTokens(sentence);
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    const prev = i > 0 ? tokens[i - 1] : '';
    if (_IRREGULAR_PAST_FORMS.has(t) || _EXTRA_IRREGULAR_PAST.has(t)) return true;
    // Any -ed word not introduced by a determiner ("She planted…", but not
    // "the planned move").  Open-class verbs are not in any closed lexicon.
    if (t.length >= 5 && t.endsWith('ed') && !_NOUN_SLOT_DETERMINERS.has(prev)) return true;
    // A subject pronoun followed by a content word fills the verb slot
    // ("She usually packs…", "They booked…"); "it" is excluded (often an object).
    if (/^(?:i|you|he|she|we|they)$/.test(t)) {
      const j = _skipGapAdverbs(tokens, i + 1);
      const next = tokens[j];
      if (next && !_NOUN_SLOT_DETERMINERS.has(next) && !_NON_NOUN_FUNCTION_WORDS.has(next)) return true;
    }
    if (t.length >= 3 && t.endsWith('s')) {
      for (const base of [t.slice(0, -1), t.slice(0, -2), t.slice(0, -3) + 'y']) {
        if (_ALL_VERB_BASES.has(base) && toThirdPersonSingular(base) === t) return true;
      }
    }
    // Subject (pronoun or plural noun) + optional adverbs + base verb.
    if (_SUBJECT_PRONOUN_RE.test(t) || _isPluralNounForm(t)) {
      const j = _skipGapAdverbs(tokens, i + 1);
      if (j < tokens.length && _ALL_VERB_BASES.has(tokens[j])) return true;
    }
  }
  // Imperative: "Wash your hands…", "Please brush…"
  const first = tokens[0] === 'please' ? tokens[1] : tokens[0];
  return tokens.length >= 2 && !!first && _ALL_VERB_BASES.has(first);
}

/**
 * Surface (spelling) errors from the curated misspelling and function-word
 * typo tables.  They are never structural; `fixed` is the sentence the learner
 * meant, which is what the structural rules evaluate — so a typo can neither
 * fail a sentence nor hide a real grammar error elsewhere in it.
 */
function _collectSpellingIssues(sentence: string): { issues: LocalAnalysisIssue[]; fixed: string } {
  let fixed = sentence;
  const issues: LocalAnalysisIssue[] = [];
  for (const rule of [...COMMON_MISSPELLINGS, ...FUNCTION_WORD_TYPOS]) {
    if (!rule.feedback) continue; // sentinel entries
    rule.pattern.lastIndex = 0;
    if (rule.pattern.test(fixed)) {
      rule.pattern.lastIndex = 0;
      fixed = fixed.replace(rule.pattern, rule.replacement);
      issues.push({ messageTr: rule.feedback, severity: 'error', type: 'spelling' });
    }
    rule.pattern.lastIndex = 0;
  }
  const modal = _checkModalPositionTypos(fixed);
  if (modal) {
    fixed = modal.corrected;
    issues.push({ messageTr: modal.feedback, severity: 'error', type: 'spelling' });
  }
  return { issues, fixed };
}

/**
 * An uninflected word the lexicon does not know, sitting in the verb slot after
 * a clause-initial "he/she" or after "Yesterday/Last … I/we…":
 *   "She borrow books every week.", "Yesterday I borrow a book."
 * Unknown open-class verbs cannot be confirmed locally (an irregular past such
 * as "She knelt" looks the same), so this is only ever a suspicion.
 */
function _hasUnknownBareVerbAfterSubject(sentence: string): boolean {
  // Apostrophes are kept: "didn't" must stay one (auxiliary) token.
  const tokens = sentence.toLowerCase().replace(/[^a-z'\s]/g, ' ').split(/\s+/).filter(Boolean);
  const isUnknownBare = (w: string | undefined): boolean =>
    !!w && w.length >= 3 && !w.includes("'") && !/(?:s|ed|ing|ly)$/.test(w) &&
    !_ALL_VERB_BASES.has(w) && !_IRREGULAR_PAST_FORMS.has(w) && !_EXTRA_IRREGULAR_PAST.has(w) &&
    !_PAST_EQUALS_BASE.has(w) && !_NON_NOUN_FUNCTION_WORDS.has(w) && !_NOUN_SLOT_DETERMINERS.has(w) &&
    !_GAP_ADVERBS.has(w) && !_DEGREE_ADVERBS.has(w) && !_VOCAB_ADJECTIVES.has(w) &&
    !/^(?:can|could|will|would|shall|should|may|might|must|himself|herself|themselves|myself|ourselves|alone|again|together|here|there|then|now)$/.test(w);
  for (let i = 0; i < tokens.length; i++) {
    if (tokens[i] !== 'he' && tokens[i] !== 'she') continue;
    const prev = tokens[i - 1];
    if (i > 0 && !_CLAUSE_OPENERS.has(prev)) continue;
    if (isUnknownBare(tokens[_skipGapAdverbs(tokens, i + 1)])) return true;
  }
  const pm = _PAST_MARKER_SUBJECT_RE.exec(sentence);
  return !!pm && isUnknownBare(pm[1].toLowerCase());
}

/** Learner-facing text for a local suspicion: honest about what is NOT yet known. */
const _SUSPICION_FEEDBACK_TR: Readonly<Record<string, string>> = {
  'no-finite-verb': 'Cümlede çekimli bir fiil bulunamadı; tam bir cümle olup olmadığını detaylı analiz belirleyecek.',
  default:          'Cümlenin yapısı yerel kontrolde kesin olarak doğrulanamadı; sonucu detaylı analiz belirleyecek.',
};

/** Collects every low-precision structural signal (see `LocalAnalysisResult.suspicions`). */
function _collectSuspicions(sentence: string): string[] {
  const out: string[] = [];
  if (_thirdPersonCandidates(sentence).candidates.some(c => c.cls === 'suspicion')) out.push('subject-verb-agreement');
  if (_classifyBeBareverb(sentence) === 'suspicion')     out.push('be-bare-verb');
  if (_classifyHaveBareverb(sentence) === 'suspicion')   out.push('have-bare-verb');
  if (_classifyAdjacentVerbAux(sentence) === 'suspicion') out.push('verb-aux-collision');
  if (_hasUnknownBareVerbAfterSubject(sentence))          out.push('unconfirmed-verb-form');
  if (!_localHasFiniteVerb(sentence) && !_hasFiniteVerbLexicon(sentence)) out.push('no-finite-verb');
  return out;
}

// ─── Extended structural checks (same categories, wider syntactic reach) ─────
//
// The correction-producing rules above (Rules 1, 3, 5, 6, 6b, 10, 15) match the
// canonical adjacency only ("could to", "did saw").  Learners produce the same
// errors across a question inversion or with a lexicon verb those rules do not
// list.  These checks extend the same categories but produce NO correction —
// a missed fix is safe, a wrong fix is not.

const _MODALS = 'can|could|will|would|shall|should|may|might|must';
const _PRONOUN = 'i|you|he|she|it|we|they';

/** Base form of a known verb for an inflected token, or null. */
function _knownBaseOf(token: string, suffix: 's' | 'ed' | 'ing'): string | null {
  const t = token.toLowerCase();
  if (_ALL_VERB_BASES.has(t)) return null; // the token itself is a base ("bring", "pass")
  if (suffix === 's') {
    for (const b of [t.slice(0, -1), t.slice(0, -2), t.slice(0, -3) + 'y']) {
      if (b && _ALL_VERB_BASES.has(b) && toThirdPersonSingular(b) === t) return b;
    }
    return null;
  }
  if (!t.endsWith(suffix)) return null;
  const stem = t.slice(0, -suffix.length);
  for (const b of [stem, stem + 'e', stem.slice(0, -1), stem.replace(/i$/, 'y')]) {
    if (b && _ALL_VERB_BASES.has(b)) return b;
  }
  return null;
}

const _EXTENDED_STRUCTURAL_CHECKS: ReadonlyArray<{ test: (s: string) => boolean; messageTr: string }> = [
  {
    // "Could you to send…?"
    test: s => new RegExp(`\\b(?:${_MODALS})\\s+(?:${_PRONOUN})\\s+to\\s+[a-z]+`, 'i').test(s),
    messageTr: 'Modal fiilden (can, could, will…) sonra "to" gelmez; soru cümlesinde de fiil doğrudan gelir: "Could you send…?".',
  },
  {
    // "Did you saw…?", "Why did they left…?", "Did she played…?"
    test: s => {
      const m = new RegExp(`\\b(?:did|didn't)\\s+(?:${_PRONOUN})\\s+([a-z]+)`, 'i').exec(s);
      if (!m) return false;
      const w = m[1].toLowerCase();
      return (_IRREGULAR_PAST_FORMS.has(w) && !_PAST_EQUALS_BASE.has(w)) || _knownBaseOf(w, 'ed') !== null;
    },
    messageTr: '"did" kullanıldığında ana fiil yalın hâlde olmalı: "Did you see…?", "did they leave…".',
  },
  {
    // "Does he knows…?", "She doesn't likes…"
    test: s => {
      // A pronoun subject or a negative contraction is required: in "Do changes
      // happen…?" the -s word is the plural subject.
      const m = new RegExp(`\\b(?:(?:do|does|did|don't|doesn't|didn't)\\s+(?:${_PRONOUN})|don't|doesn't|didn't)\\s+([a-z]+s)\\b`, 'i').exec(s);
      return !!m && _knownBaseOf(m[1], 's') !== null;
    },
    messageTr: '"do/does/did" yardımcı fiilinden sonra ana fiil ek almaz: "Does he know…?", "She doesn\'t like…".',
  },
  {
    // "He can borrows…", "she should rests…"
    test: s => {
      const m = new RegExp(`\\b(?:${_MODALS})\\s+(?:not\\s+)?([a-z]+s)\\b`, 'i').exec(s);
      return !!m && _knownBaseOf(m[1], 's') !== null;
    },
    messageTr: 'Modal fiillerden (can, may, should…) sonra fiil yalın hâlde kullanılır, "-s" eki almaz.',
  },
  {
    // "he must stopping…"
    test: s => {
      // The modal must follow its subject: in "Can reading make you…?" the
      // -ing word is a gerund subject of a question.
      const m = new RegExp(`\\b([a-z]+)\\s+(?:${_MODALS})\\s+(?:not\\s+)?([a-z]{4,}ing)\\b`, 'i').exec(s);
      return !!m && !/^(?:what|where|when|why|how|who|which)$/i.test(m[1]) && _knownBaseOf(m[2], 'ing') !== null;
    },
    messageTr: 'Modal fiillerden sonra fiil yalın hâlde kullanılır, "-ing" almaz: "must stop", "can go".',
  },
  {
    // "She made me to clean…", "let me to explain"
    test: s => /\b(?:make|makes|made|making|let|lets|letting)\s+(?:me|you|him|her|us|them|it)\s+to\s+[a-z]+/i.test(s),
    messageTr: '"make" ve "let" kalıbında nesneden sonra "to" kullanılmaz: "made me clean", "let me explain".',
  },
  {
    // "You had better to leave."  ("had better" is a modal expression)
    test: s => /\b(?:had|i'd|you'd|he'd|she'd|we'd|they'd)\s+better\s+to\s+[a-z]+/i.test(s),
    messageTr: '"had better" kalıbından sonra "to" gelmez: "You had better leave."',
  },
  {
    // "He not like vegetables.", "I no have time."  (missing do-support)
    test: s => {
      const m = /\b(?:i|you|he|she|we|they)\s+(not|no)\s+([a-z]+)/i.exec(s);
      if (!m) return false;
      // "Do you not like…?", "Why did he not tell…?": the auxiliary is there.
      if (/\b(?:do|does|did|can|could|will|would|shall|should|may|might|must|am|is|are|was|were|have|has|had)\s*$/i.test(s.slice(0, m.index))) return false;
      const w = m[2].toLowerCase();
      return _ALL_VERB_BASES.has(w) && !(m[1].toLowerCase() === 'no' && _isNounHomograph(w));
    },
    messageTr: 'Olumsuz cümlede yardımcı fiil gerekir: "He doesn\'t like…", "I don\'t have…".',
  },
  {
    // "Why you are angry with me?"  (no inversion in a direct wh-question)
    test: s => /^\s*(?:why|where|what|when|how|who)\s+(?:i|you|he|she|it|we|they)\s+(?:am|is|are|was|were)\b.*\?\s*$/i.test(s),
    messageTr: 'Soru cümlesinde yardımcı fiil özneden önce gelir: "Why are you angry…?".',
  },
  {
    // "I want that you come…"
    test: s => /\bwant(?:s|ed)?\s+that\s+(?:i|you|he|she|it|we|they|my|his|her|our|their|the)\b/i.test(s),
    messageTr: '"want" fiili "that" cümlesiyle kullanılmaz: "I want you to come…".',
  },
  {
    // "The doctor advised me take a rest."  (these verbs need object + to)
    test: s => {
      const m = /\b(?:advise[sd]?|ask(?:s|ed)?|tells?|told|want(?:s|ed)?|allow(?:s|ed)?|encourage[sd]?|expect(?:s|ed)?|invite[sd]?|remind(?:s|ed)?|warn(?:s|ed)?|force[sd]?|persuade[sd]?)\s+(?:me|you|him|her|us|them)\s+([a-z]+)/i.exec(s);
      if (!m) return false;
      const w = m[1].toLowerCase();
      return _ALL_VERB_BASES.has(w) && !_isNounHomograph(w);
    },
    messageTr: 'Bu fiil "nesne + to + fiil" kalıbıyla kullanılır: "advised me to take", "asked him to help".',
  },
  {
    // "I use to play tennis."  (used to)
    test: s => {
      // Clause-initial subject only: "the tool we use to cut…" and "What do
      // you use to remember…?" are valid infinitives of purpose.
      const m = /\b(?:i|you|we|they|he|she)\s+use\s+to\s+([a-z]+)/i.exec(s);
      return !!m && _ALL_VERB_BASES.has(m[1].toLowerCase()) && _isClauseInitial(s.slice(0, m.index)) &&
        !/\b(?:do|does|did|don't|doesn't|didn't)\s*$/i.test(s.slice(0, m.index));
    },
    messageTr: 'Geçmişteki alışkanlık "used to" ile anlatılır: "I used to play…".',
  },
  {
    // "She is a very success person.", "I very like it."
    test: s => {
      const tokens = _guardTokens(s);
      for (let i = 0; i + 1 < tokens.length; i++) {
        const deg = tokens[i];
        if (!/^(?:very|extremely|too)$/.test(deg)) continue; // "so" is also a conjunction
        if (i > 0 && /^(?:the|this|that|these|those|his|her|my|your|our|their|its)$/.test(tokens[i - 1])) continue; // "the very end"
        const w = tokens[i + 1];
        if (_VOCAB_ADJECTIVES.has(w) || _BE_COMPLEMENT_HOMOGRAPHS.has(w) || _GAP_ADVERBS.has(w)) continue;
        if (/^(?:much|many|few|little|fun|kind|lot|well|far|soon|late|often|long|bit|close)$/.test(w)) continue;
        if (VOCAB_SINGULAR_NOUNS.has(w) && !_ALL_VERB_BASES.has(w)) return true;
        if ((deg === 'very' || deg === 'extremely') && _ALL_VERB_BASES.has(w) && !_isNounHomograph(w)) return true;
      }
      return false;
    },
    messageTr: '"very / too" sıfat ya da zarfı niteler; isim veya fiille kullanılmaz: "a very successful person".',
  },
  {
    // "My city is more big than Ankara.", "the most tall student"
    test: s => {
      const short = '(?:big|small|tall|short|long|old|young|new|fast|slow|cheap|high|low|hot|cold|warm|cool|rich|poor|nice|large|hard|strong|weak|great|clean|safe|quick|quiet|close)';
      // Double comparative of a vocabulary adjective: "more happier", "the most happiest".
      const t = _guardTokens(s);
      for (let i = 0; i + 1 < t.length; i++) {
        if ((t[i] === 'more' && _COMPARATIVE_FORMS.has(t[i + 1])) || (t[i] === 'most' && _SUPERLATIVE_FORMS.has(t[i + 1]))) return true;
      }
      return new RegExp(`\\bthe\\s+most\\s+${short}\\b`, 'i').test(s) ||
             new RegExp(`\\bmore\\s+${short}\\s+than\\b`, 'i').test(s) ||
             new RegExp(`\\b(?:am|is|are|was|were|be|been|become|became|get|got|feel|felt|look|looks|seem|seems)\\s+(?:much\\s+)?more\\s+${short}\\b`, 'i').test(s);
    },
    messageTr: 'Kısa sıfatlar "-er / -est" ekiyle karşılaştırılır: "bigger than", "the tallest".',
  },
  {
    // "Is very cold today."  (missing dummy subject "it")
    test: s => {
      const m = /^\s*(?:is|was)\s+([a-z]+)\b.*[.!]\s*$/i.exec(s);
      if (!m) return false;
      const w = m[1].toLowerCase();
      return _DEGREE_ADVERBS.has(w) || _VOCAB_ADJECTIVES.has(w) || /ing$/.test(w);
    },
    messageTr: 'İngilizcede özne düşürülmez: "It is very cold today."',
  },
  {
    // "I happy because…", "I not ready…"  (missing "be": Turkish has no copula verb)
    test: s => {
      const m = /(?:^|[,;]\s*|\b(?:and|but|because|so|when|if|that)\s+)(i|you|he|she|we|they)\s+(?:not\s+|very\s+|so\s+|really\s+)?([a-z]+)\b/i.exec(s);
      if (!m) return false;
      const w = m[2].toLowerCase();
      // Adjective / verb homographs ("We separate…", "They clean…") are excluded.
      return _VOCAB_ADJECTIVES.has(w) && !_ALL_VERB_BASES.has(w) && !_BE_COMPLEMENT_HOMOGRAPHS.has(w) &&
        !/(?:ate|en|ize|ise|ify)$/.test(w) &&
        !/^(?:alone|sure|only|own|together|all|both|first|last|next|same|further|even)$/.test(w);
    },
    messageTr: 'Sıfattan önce "be" fiili gerekir: "I am happy…", "I am not ready…".',
  },
  {
    // "There are many student…", "two hour"  (plural noun after a plural quantifier)
    test: s => {
      const t = _guardTokens(s);
      for (let i = 0; i + 1 < t.length; i++) {
        if (!/^(?:many|several|few|two|three|four|five|six|seven|eight|nine|ten|both|these|those)$/.test(t[i])) continue;
        if (i > 0 && /^(?:a|an|the)$/.test(t[i - 1])) continue;          // "a few", "the two-hour…"
        let j = i + 1;
        if (_VOCAB_ADJECTIVES.has(t[j]) && j + 1 < t.length) j++;          // "many good hotel"
        const n = t[j], after = t[j + 1];
        if (!VOCAB_SINGULAR_NOUNS.has(n) || _MASS_NOUN_HOMOGRAPHS.has(n) || _isPluralNounForm(n) || _SING_NOUN_EXCEPTIONS.has(n)) continue;
        if (after && (VOCAB_SINGULAR_NOUNS.has(after) || _isPluralNounForm(after))) continue; // compound: "three bus stops"
        if (after === 'and' || after === 'or') continue;                  // "Both technology and society…"
        return true;
      }
      return false;
    },
    messageTr: 'Çoğul niceleyiciden (many, two, several…) sonra isim çoğul olmalı: "many students", "two hours".',
  },
  {
    // "One of my friend is…"
    test: s => {
      const m = /\b(?:one|each|either|neither|some|many|most|all)\s+of\s+(?:the|my|your|his|her|our|their|these|those)\s+([a-z]+)\b/i.exec(s);
      if (!m) return false;
      const n = m[1].toLowerCase();
      return VOCAB_SINGULAR_NOUNS.has(n) && !_MASS_NOUN_HOMOGRAPHS.has(n) && !_SING_NOUN_EXCEPTIONS.has(n) && !_isPluralNounForm(n);
    },
    messageTr: '"one of / some of" kalıbından sonra isim çoğul olmalı: "one of my friends".',
  },
  {
    // "My friends was…", "the children is…", "My parents lives…"
    test: s => _hasPluralSubjectSingularVerb(s),
    messageTr: 'Özne çoğul olduğu için fiil de çoğul olmalı: "My friends were…", "the children are…", "My parents live…".',
  },
];

/** Invariant / singular nouns ending in -s that the plural detector would misread. */
const _SINGULAR_S_NOUNS = new Set([
  'news', 'means', 'series', 'species', 'lens', 'bus', 'gas', 'yes', 'canvas',
  'chaos', 'diabetes', 'measles', 'billiards', 'athletics', 'gymnastics',
]);

/** Adverbs / function words ending in -s that are not plural nouns. */
const _ADVERBS_ENDING_IN_S = new Set([
  'always', 'sometimes', 'perhaps', 'afterwards', 'towards', 'nowadays',
  'besides', 'whereas', 'unless', 'less', 'thus', 'plus', 'was', 'is', 'has',
  'does', 'this', 'its', 'his', 'hers', 'ours', 'yours', 'theirs', 'across',
]);

/** Clause-initial det + (modifier) + plural noun directly followed by a singular verb. */
function _hasPluralSubjectSingularVerb(sentence: string): boolean {
  const det = '(the|my|your|his|her|our|their|these|those|some|many|both|all|most)';
  // Two parses per determiner: "the rooms was" and "the hotel rooms was".
  const parses = [
    new RegExp(`\\b${det}\\s+()([a-z]+)\\s+([a-z']+)`, 'gi'),
    new RegExp(`\\b${det}\\s+([a-z]+)\\s+([a-z]+)\\s+([a-z']+)`, 'gi'),
  ];
  for (const re of parses) {
  let m: RegExpExecArray | null;
  while ((m = re.exec(sentence)) !== null) {
    const noun = m[3].toLowerCase();
    const verb = m[4].toLowerCase();
    re.lastIndex = m.index + m[1].length; // allow overlapping candidates
    if (!_isPluralNounForm(noun) || _SINGULAR_S_NOUNS.has(noun) || _ADVERBS_ENDING_IN_S.has(noun)) continue;
    if (m[2] && (_NON_NOUN_FUNCTION_WORDS.has(m[2].toLowerCase()) || _GAP_ADVERBS.has(m[2].toLowerCase()))) continue;
    if (!_isClauseInitial(sentence.slice(0, m.index))) continue;
    if (/^(?:is|was|has|does|doesn't|isn't|wasn't|hasn't)$/.test(verb)) return true;
    if (_knownBaseOf(verb, 's') !== null) return true;
  }
  }
  return false;
}

// ─── High-precision structural checks (Step 2b) ───────────────────────────────
//
// One list, used by the verdict (`_localAnalyze`) and by the correction gate
// (`assessCorrection`), so a correction can never pass a check that would fail
// the same sentence typed by the learner.

const _PRECISE_STRUCTURAL_CHECKS: ReadonlyArray<{
  test: (s: string) => boolean; messageTr: string; score: number; confidence: number;
}> = [
  { test: s => _classifyBeBareverb(s) === 'error',  score: 30, confidence: 0.9,
    messageTr: '"be" fiilinden sonra fiil yalın hâlde kullanılamaz. "-ing" (süregelen) ya da sıfat/isim gelmelidir. Yalın fiilin başına "be" koyma.' },
  { test: s => _classifyHaveBareverb(s) === 'error', score: 30, confidence: 0.9,
    messageTr: '"have/has/had" sonrasında fiil yalın hâlde kullanılamaz. Perfect tense için geçmiş ortaç gerekir (-ed veya düzensiz form).' },
  { test: _localHasDoDidPastForm, score: 30, confidence: 0.9,
    messageTr: '"do/does/did" sonrasında fiilin yalın hâli (base form) gelmelidir. Geçmiş zaman eki (-ed) tekrar kullanılamaz.' },
  { test: s => _localHasDoubleAuxiliary(s) || _localHasBeAuxCollision(s), score: 25, confidence: 0.9,
    messageTr: 'Cümlede iki yardımcı fiil arka arkaya kullanılmış. İngilizce fiil zinciri bu yapıya izin vermez.' },
  { test: _localHasWordClassError, score: 25, confidence: 0.88,
    messageTr: 'Bu cümlede bir kelime yanlış sözcük türünde kullanılmış: fiil gereken yerde isim, ya da isim gereken yerde fiil var.' },
  { test: _localHasThereBeAgreement, score: 30, confidence: 0.9,
    messageTr: '"There is/was" tekil, "there are/were" çoğul isimle kullanılır. Örnek: "There are many people…", "There is a problem…".' },
  { test: _localHasPastMarkerWithPresent, score: 30, confidence: 0.9,
    messageTr: 'Geçmiş zaman bildiren bir ifade (yesterday, last week, … ago) varken fiil de geçmiş zamanda olmalı: "was/were", "didn\'t" ya da fiilin geçmiş hâli.' },
  ..._EXTENDED_STRUCTURAL_CHECKS.map(c => ({ ...c, score: 30, confidence: 0.88 })),
  { test: s => _classifyAdjacentVerbAux(s) === 'error', score: 25, confidence: 0.88,
    messageTr: 'Cümlede ardışık fiil/yardımcı fiil yapısı İngilizceye uygun değil.' },
];

function _firstPreciseStructuralError(sentence: string) {
  return _PRECISE_STRUCTURAL_CHECKS.find(c => c.test(sentence)) ?? null;
}

// ─── Multi-error collector ────────────────────────────────────────────────────

/**
 * Runs every structural grammar rule against the original sentence and
 * returns ALL detected issues — unlike `_checkGrammar`, which stops at the
 * first match and is designed for single-pass correction generation.
 *
 * Used only to populate the `issues` array in `LocalAnalysisResult`.
 * Does NOT generate corrections — `_checkGrammar` / `_applyAllCorrections`
 * remain the sole sources of `correctedSentence`.
 *
 * Includes:
 *   Rules 1–11 (structural grammar)
 *   Rules 13–17 (verb-argument, gerund, reflexive, structural verb patterns)
 *   Structural pattern checks: be + bare verb, have/has/had + bare verb
 *
 * Excludes Rule 12 (common misspellings) — spelling is handled by LT / AI.
 */
function _collectAllGrammarIssues(sentence: string): LocalAnalysisIssue[] {
  const issues: LocalAnalysisIssue[] = [];
  const seen  = new Set<string>();

  function add(messageTr: string): void {
    if (messageTr && !seen.has(messageTr)) {
      seen.add(messageTr);
      issues.push({ messageTr, severity: 'error' });
    }
  }

  // ── Rule 1: modal + "to" + infinitive ──────────────────────────────────────
  MODAL_TO_INFINITIVE.lastIndex = 0;
  const r1 = MODAL_TO_INFINITIVE.exec(sentence);
  MODAL_TO_INFINITIVE.lastIndex = 0;
  if (r1) {
    add(`"${r1[1]} to ${r1[2]}" hatalı — modal fiillerden (can, will, should…) sonra "to" gelmez. Doğrusu: "${r1[1]} ${r1[2]}".`);
  }

  // ── Rule 2: transitive verb + wrong preposition ────────────────────────────
  for (const rule of WRONG_PREP_RULES) {
    rule.pattern.lastIndex = 0;
    if (_testVerbSlot(rule.pattern, sentence)) add(rule.feedback);
    rule.pattern.lastIndex = 0;
  }

  // ── Rules 3–11: individual structural checkers ─────────────────────────────
  const r3  = _checkThirdPersonSingular(sentence);       if (r3)  add(r3.feedback);
  const r4  = _checkBeAgreement(sentence);               if (r4)  add(r4.feedback);
  const r5  = _checkDoDoesAgreement(sentence);           if (r5)  add(r5.feedback);
  const r6  = _checkModalWithParticipleForm(sentence);   if (r6)  add(r6.feedback);
  const r7  = _checkDoubleNegation(sentence);            if (r7)  add(r7.feedback);
  const r8  = _checkPluralSubjectInflectedVerb(sentence);if (r8)  add(r8.feedback);
  const r9  = _checkArticle(sentence);                   if (r9)  add(r9.feedback);
  const r10 = _checkWrongFormAfterAuxiliary(sentence);   if (r10) add(r10.feedback);
  const r11 = _checkDifferentWithPrep(sentence);         if (r11) add(r11.feedback);

  // ── Rules 13–17: verb-complement and structural verb patterns ──────────────
  const r13 = _checkGroupMembershipPrep(sentence);       if (r13) add(r13.feedback);
  const r14 = _checkVerbArgumentErrors(sentence);        if (r14) add(r14.feedback);
  const r15 = _checkTransitiveDirectErrors(sentence);    if (r15) add(r15.feedback);
  const r16 = _checkGerundOnlyErrors(sentence);          if (r16) add(r16.feedback);
  const r17 = _checkReflexiveDirectErrors(sentence);     if (r17) add(r17.feedback);
  const r18 = _checkVerbStructure(sentence);             if (r18) add(r18.feedback);
  const r19 = _checkPrepGerundErrors(sentence);          if (r19) add(r19.feedback);
  const r19b = _checkGoodAtVerbObject(sentence);         if (r19b) add(r19b.feedback);
  const r20 = _checkFunctionWordTypos(sentence);         if (r20) add(r20.feedback);

  // ── Rules 18–20: LT-coverage extensions (sync, zero-network) ──────────────
  const rX18 = _checkDoubleComparative(sentence);        if (rX18) add(rX18.feedback);
  const rX19 = _checkStatativeProgressive(sentence);     if (rX19) add(rX19.feedback);
  const rX20 = _checkUncountablePlural(sentence);        if (rX20) add(rX20.feedback);

  // ── Structural pattern checks (not in any rule above) ─────────────────────
  if (_classifyBeBareverb(sentence) === 'error') {
    add('"be" fiilinden sonra fiil yalın hâlde kullanamzsın. "-ing" (süregelen) ya da sıfat/isim gelmelidir. Yalın fiilin başına "be" koyma.');
  }
  if (_classifyHaveBareverb(sentence) === 'error') {
    add('"have/has/had" sonrasında fiil yalın hâlde kullanılamaz. Perfect tense için geçmiş ortaç gerekir (-ed veya düzensiz form: eaten, written, gone…).');
  }
  if (_localHasDoDidPastForm(sentence)) {
    add('"do/does/did" sonrasında fiilin yalın hâli (base form) gelmelidir. Geçmiş zaman eki (-ed) tekrar kullanılamaz.');
  }
  if (_localHasDoubleAuxiliary(sentence)) {
    add('Cümlede iki yardımcı fiil arka arkaya kullanılmış. İngilizce fiil zinciri bu yapıya izin vermez.');
  }
  if (_classifyAdjacentVerbAux(sentence) === 'error') {
    add('Cümlede ardışık fiil/yardımcı fiil yapısı İngilizceye uygun değil.');
  }

  return issues;
}

// ─── Correction safety ────────────────────────────────────────────────────────
//
// One gate for every correction the learner can see, whatever produced it:
// the local rules, LanguageTool (client fallback) or the AI.  A wrong
// correction is worse than none (CLAUDE.md), so a correction is shown only
// when all of these hold:
//   1. it still uses the target word;
//   2. it is clean for the local engine — no rule, no high-precision
//      structural check and no suspicion fires on it;
//   3. it carries none of the artifacts a mechanical corrector leaves behind
//      (inflecting the wrong verb: "to buys", "make it works", "doesn't
//      knowing", "can goes", a present verb next to "yesterday");
//   4. (local / LanguageTool only) it is a minimal edit of what the learner
//      wrote: few changed words, each an inflection, spelling fix or function
//      word, and the sentence fixed had a single detected structural error —
//      a partial fix of a multi-error sentence is never shown;
//   5. it keeps most of the learner's content words (meaning preserved).

export type CorrectionSource = 'local' | 'languagetool' | 'ai';

export interface CorrectionAssessment {
  safe:   boolean;
  /** Why it was rejected (null when safe) — for tests and logs. */
  reason: string | null;
}

const _CORRECTION_FUNCTION_WORDS = new Set([
  'a', 'an', 'the', 'to', 'of', 'in', 'on', 'at', 'for', 'with', 'from', 'by',
  'about', 'into', 'that', 'not', 'and', 'is', 'am', 'are', 'was', 'were', 'be',
  'been', 'being', 'do', 'does', 'did', "don't", "doesn't", "didn't", 'have',
  'has', 'had', 'will', 'would', 'can', 'could', 'should', 'must', 'may', 'might',
  'it', 'there', 'more', 'most', 'some', 'any', 'how',
]);

const _AUX_FAMILIES: ReadonlyArray<ReadonlySet<string>> = [
  new Set(['is', 'am', 'are', 'was', 'were', 'be', 'been', 'being', "isn't", "aren't", "wasn't", "weren't"]),
  new Set(['do', 'does', 'did', "don't", "doesn't", "didn't"]),
  new Set(['have', 'has', 'had', "haven't", "hasn't", "hadn't"]),
];

function _correctionTokens(s: string): string[] {
  return s.toLowerCase().replace(/[‘’]/g, "'").replace(/[^a-z'\s]/g, ' ').split(/\s+/).filter(Boolean);
}

function _stemForm(w: string): string {
  const base = IRREGULAR_PAST_TO_BASE[w];
  if (base) return base;
  return w.replace(/(?:ies|ied)$/, 'y').replace(/(?:es|ed|ing|er|est|s|d)$/, '').replace(/(.)\1$/, '$1').replace(/e$/, '');
}

/** Same lexeme (inflection / irregular form), same auxiliary family, or a spelling fix. */
function _relatedWords(a: string, b: string): boolean {
  if (a === b) return true;
  if (_AUX_FAMILIES.some(f => f.has(a) && f.has(b))) return true;
  if (_stemForm(a) === _stemForm(b) && _stemForm(a).length >= 2) return true;
  return Math.min(a.length, b.length) >= 4 && levenshtein(a, b) <= 2;
}

/** Tokens of `a` not matched by a longest-common-subsequence alignment with `b`. */
function _unmatchedTokens(a: string[], b: string[]): { removed: string[]; added: string[] } {
  const dp: number[][] = Array.from({ length: a.length + 1 }, () => new Array(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }
  const removed: string[] = [], added: string[] = [];
  let i = 0, j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { i++; j++; }
    else if (dp[i + 1][j] >= dp[i][j + 1]) removed.push(a[i++]);
    else added.push(b[j++]);
  }
  while (i < a.length) removed.push(a[i++]);
  while (j < b.length) added.push(b[j++]);
  return { removed, added };
}

const _PAST_TIME_MARKER_RE =
  /\b(?:yesterday|last\s+(?:night|week|weekend|month|year|summer|winter|spring|autumn|monday|tuesday|wednesday|thursday|friday|saturday|sunday)|(?:\d+|a|an|one|two|three|four|five|six|seven|eight|nine|ten|few|many)\s+(?:minutes?|hours?|days?|weeks?|months?|years?)\s+ago)\b/i;

/** Gerund-only verbs (Rule 15 B) — a bare verb right after one is a broken fix ("avoided answer"). */
const _GERUND_ONLY_STEMS: ReadonlySet<string> = new Set(GERUND_ONLY_VERBS.map(v => v.stem));

const _PAST_CONTEXT_RE =
  /\b(?:yesterday|ago|last\s+[a-z]+|this\s+(?:morning|afternoon)|that\s+(?:night|day|morning|afternoon|evening|week|year|summer|time)|on\s+(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday)|in\s+(?:19|20)\d\d|when\s+(?:i|he|she|we|they|you|it)\s+(?:was|were)|used\s+to)\b/i;

/**
 * True when an agreement fix cannot be trusted: the sentence is a question
 * (do-support / inversion, not an -s, is the fix) or its time frame is or may
 * be past ("Yesterday she go…" → "went", not "goes").  Detected from time
 * markers and from any past verb form elsewhere in the sentence.
 */
function _hasPastOrQuestionContext(sentence: string): boolean {
  if (/\?\s*$/.test(sentence)) return true;
  if (_PAST_CONTEXT_RE.test(sentence)) return true;
  const t = _correctionTokens(sentence);
  return t.some((w, i) => {
    const prev = t[i - 1] ?? '';
    if (/^(?:am|is|are|be|been|being|get|gets|got|feel|feels|seem|seems|look|looks|have|has|had|was|were)$/.test(prev)) return false; // passive / perfect / adjective
    if (_EXTRA_IRREGULAR_PAST.has(w) || (_IRREGULAR_PAST_FORMS.has(w) && !/^(?:was|were|had|did)$/.test(w))) return true;
    return w.length >= 5 && _knownBaseOf(w, 'ed') !== null;
  });
}

/** Present-tense agreement change of the same verb: go↔goes, don't↔doesn't, is↔are, has↔have. */
function _isAgreementChange(a: string, b: string): boolean {
  if (_knownBaseOf(a, 's') === b || _knownBaseOf(b, 's') === a) return true;
  return [['do', 'does'], ["don't", "doesn't"], ['is', 'are', 'am'], ["isn't", "aren't"], ['has', 'have'], ["hasn't", "haven't"]]
    .some(f => f.includes(a) && f.includes(b));
}

const _NEGATION_RE = /^(?:not|never|no|nobody|nothing|none|nowhere|[a-z]+n't)$/;

/**
 * Artifacts a mechanical corrector leaves when it inflects the wrong word.
 * Correction gate only — never a verdict rule, so a false alarm merely hides
 * a correction (the safe direction).
 */
function _correctionArtifact(sentence: string): string | null {
  const t = _correctionTokens(sentence);
  for (let i = 0; i + 1 < t.length; i++) {
    const [a, b] = [t[i], t[i + 1]];
    if (a === 'to' && _knownBaseOf(b, 's') !== null) return 'inflected-infinitive';                 // "to buys"
    if (/^(?:make|makes|made|making|let|lets|letting|help|helps|helped|helping|have|has|had|see|sees|saw|watch|watches|watched|hear|hears|heard|feel|feels|felt)$/.test(a) &&
        /^(?:me|you|him|her|it|us|them)$/.test(b) && t[i + 2] && _knownBaseOf(t[i + 2], 's') !== null) {
      return 'inflected-bare-infinitive';                                                            // "make it works"
    }
    if (/^(?:don't|doesn't|didn't)$/.test(a) && (_knownBaseOf(b, 'ing') !== null || _knownBaseOf(b, 's') !== null ||
        _IRREGULAR_PAST_FORMS.has(b) || _knownBaseOf(b, 'ed') !== null)) return 'non-base-after-do';   // "doesn't knowing"
    if (/^(?:do|does|did)$/.test(a) && _SUBJECT_PRONOUN_RE.test(b) && t[i + 2] &&
        (_knownBaseOf(t[i + 2], 'ing') !== null || _knownBaseOf(t[i + 2], 's') !== null)) return 'non-base-after-do';
    // "Does your sister works…": do + determiner + noun + inflected verb.
    if (/^(?:do|does|did)$/.test(a) && _NOUN_SLOT_DETERMINERS.has(b) && t[i + 3] &&
        (_knownBaseOf(t[i + 3], 's') !== null || _knownBaseOf(t[i + 3], 'ing') !== null)) return 'non-base-after-do';
    // "She avoided answer…": a gerund-only verb followed by a bare verb.
    const gs = _stemForm(a);
    if (_GERUND_ONLY_STEMS.has(a) || _GERUND_ONLY_STEMS.has(gs) || _GERUND_ONLY_STEMS.has(gs + 'e')) {
      if (_ALL_VERB_BASES.has(b) && !_isNounHomograph(b) && !/^(?:to|the|a|an|my|your|his|her|our|their|it|this|that)$/.test(b)) return 'bare-verb-after-gerund-verb';
    }
    // "many homework": an uncountable noun after a plural quantifier.
    if (/^(?:many|several|few|two|three|four|five|six|seven|eight|nine|ten|these|those|both)$/.test(a) && _UNCOUNTABLE_NOUNS.has(b)) {
      return 'quantifier-with-uncountable';
    }
    // "She is married a doctor": a passive / adjectival participle directly
    // followed by an object ("was given a book" — ditransitive — is fine).
    if (/^(?:am|is|are|was|were|be|been|being|get|gets|got)$/.test(a) && t[i + 2] && _NOUN_SLOT_DETERMINERS.has(t[i + 2]) &&
        (_knownBaseOf(b, 'ed') !== null || /^(?:married|born|known|made|taken|written|built|done|seen)$/.test(b)) &&
        !/^(?:given|told|offered|sent|shown|asked|taught|paid|awarded|granted|promised|lent|called|named|elected|considered)$/.test(b)) {
      return 'passive-with-object';
    }
    // "…had a big affect small businesses": a pure verb in a noun slot.
    if (_NOUN_SLOT_DETERMINERS.has(a)) {
      const v = (_VOCAB_ADJECTIVES.has(b) || _ADJECTIVE_SUFFIX_RE.test(b)) ? t[i + 2] : b;
      if (v && _ALL_VERB_BASES.has(v) && !_isNounHomograph(v) && !_VOCAB_ADJECTIVES.has(v) && !_BE_COMPLEMENT_HOMOGRAPHS.has(v)) return 'verb-in-noun-slot';
    }
    if (/^(?:can|could|will|would|shall|should|may|might|must)$/.test(a) && b !== 'be' &&
        (_knownBaseOf(b, 's') !== null || _knownBaseOf(b, 'ing') !== null || (_IRREGULAR_PAST_FORMS.has(b) && !_PAST_EQUALS_BASE.has(b)))) {
      return 'non-base-after-modal';                                                                 // "can goes"
    }
  }
  // Adjective used as a manner adverb at the end of a clause with no linking
  // verb: "She can speak English very good."  ("The food tastes good" has one.)
  if (/\b(?:very\s+|really\s+|so\s+|too\s+)?(?:good|bad|quick|slow|careful|easy|quiet|loud|fluent|clear|perfect|serious|nice)\s*[.!?]?\s*$/i.test(sentence) &&
      !t.some(w => /^(?:is|are|am|was|were|be|been|being|feel|feels|felt|look|looks|looked|seem|seems|seemed|sound|sounds|sounded|taste|tastes|tasted|smell|smells|smelled|become|becomes|became|get|gets|got|stay|stays|stayed|remain|remains|remained|find|finds|found|keep|keeps|kept|make|makes|made)$/.test(w))) {
    return 'adjective-as-adverb';
  }
  // Direct wh-question with no inversion: "What she provides…?"
  if (/\?\s*$/.test(sentence) && /^(?:what|where|when|why|how|which)$/.test(t[0] ?? '')) {
    // "What she likes?", "What kind of music she likes?", "How much money he wants?"
    const subj = t.findIndex((w, i) => i > 0 && /^(?:i|you|he|she|it|we|they)$/.test(w));
    if (subj > 0 && !t.slice(1, subj).some(w => _FINITE_AFTER_NOUN_RE.test(w) || /n't$/.test(w))) return 'uninverted-question';
  }
  if (_PAST_TIME_MARKER_RE.test(sentence) &&
      !/\b(?:than|since)\s+(?:yesterday|last)\b/i.test(sentence) &&
      t.some((w, i) => /^(?:is|are|am|don't|doesn't|has|have)$/.test(w) || (i > 0 && _knownBaseOf(w, 's') !== null && !_NOUN_SLOT_DETERMINERS.has(t[i - 1])))) {
    return 'present-with-past-marker';                                                               // "Yesterday … buys"
  }
  return null;
}

/** Grammar problem the local engine can see in a sentence offered as correct, or null. */
function _correctionGrammarProblem(sentence: string): string | null {
  if (!sentence || !sentence.trim()) return 'empty';
  if (_checkGrammar(sentence) !== null) return 'grammar-rule';           // includes spelling
  if (_firstPreciseStructuralError(sentence) !== null) return 'structural-check';
  if (_collectSuspicions(sentence).length > 0) return 'unconfirmed-structure';
  return _correctionArtifact(sentence);
}

const _CLAUSE_CONJUNCTIONS = new Set([
  'and', 'but', 'or', 'so', 'because', 'when', 'while', 'if', 'although',
  'though', 'since', 'after', 'before', 'until', 'unless', 'where',
]);

/**
 * More than one clause or sentence: a relative pronoun, a second sentence, or
 * a conjunction / comma that introduces a new subject.  "after six in the
 * evening" or "so happy" are not clauses; "and she love it" is.
 */
function _isMultiClause(sentence: string): boolean {
  if (/[.!?]\s+\S/.test(sentence.trim())) return true;
  const t = sentence.toLowerCase().replace(/[‘’]/g, "'").replace(/([,;:])/g, ' $1 ').replace(/[^a-z',;:\s]/g, ' ').split(/\s+/).filter(Boolean);
  return t.some((w, i) => {
    if (i === 0) return false;
    if (/^(?:who|which|whose|whom)$/.test(w)) return true;
    if (!_CLAUSE_CONJUNCTIONS.has(w) && !/^[,;:]$/.test(w)) return false;
    const next = t[i + 1] ?? '';
    return _SUBJECT_PRONOUN_RE.test(next) || _NOUN_SLOT_DETERMINERS.has(next) || /^(?:there|it)$/.test(next) ||
      // "…and develop", "…and decided": a second predicate in any verb form.
      (/^(?:and|but|or)$/.test(w) && (_ALL_VERB_BASES.has(next) || _IRREGULAR_PAST_FORMS.has(next) ||
        _knownBaseOf(next, 'ed') !== null || _knownBaseOf(next, 's') !== null));
  });
}

/** The suggested-fix clause at the end of a rule message ("… Doğrusu: \"wants\"."). */
const _FIX_HINT_RE = /\s*Doğrusu:.*$/s;

/** Content-word retention: share of the learner's content words still present. */
function _contentRetention(original: string[], corrected: string[]): number {
  const content = original.filter(w => !_CORRECTION_FUNCTION_WORDS.has(w));
  if (content.length === 0) return 1;
  const kept = content.filter(w => corrected.some(c => _relatedWords(w, c)));
  return kept.length / content.length;
}

/**
 * Decides whether `corrected` may be shown to the learner as the corrected
 * form of `original`.  See the section comment for the rules.
 */
export function assessCorrection(
  original:   string,
  corrected:  string | null | undefined,
  targetWord: string,
  source:     CorrectionSource,
): CorrectionAssessment {
  const no = (reason: string): CorrectionAssessment => ({ safe: false, reason });
  const c = (corrected ?? '').trim();
  if (!c) return no('empty');
  if (c === original.trim()) return no('unchanged');
  if (!_detectTargetWord(c, targetWord).usedTargetWord) return no('target-word-lost');

  const grammar = _correctionGrammarProblem(c);
  if (grammar) return no(grammar);

  const a = _correctionTokens(original), b = _correctionTokens(c);
  if (_contentRetention(a, b) < 0.7) return no('meaning-changed');
  // A correction never flips the polarity of the sentence.
  if (a.filter(w => _NEGATION_RE.test(w)).length !== b.filter(w => _NEGATION_RE.test(w)).length) return no('negation-changed');

  if (source !== 'ai') {
    // Rules can fix the error they see but cannot confirm the rest of the
    // sentence: in a sentence with several clauses an undetected error is
    // likely to survive (measured: 12 of 14 partial fixes shown were
    // multi-clause).  Whole-sentence corrections from rules are therefore
    // limited to single-clause sentences; the rule's own message still
    // names the fix for the error it found.
    if (_isMultiClause(original)) return no('multi-clause');
    const structural = _collectAllGrammarIssues(_collectSpellingIssues(original).fixed);
    if (structural.length >= 2) return no('multiple-errors');
    const { removed, added } = _unmatchedTokens(a, b);
    if (removed.length + added.length > 6) return no('too-many-edits');
    // In a question the fix (inversion / do-support / tense) cannot be
    // confirmed locally: only a pure spelling fix may be offered.
    const spellingPair = (r: string, x: string) =>
      Math.min(r.length, x.length) >= 4 && levenshtein(r, x) <= 2 && !_isAgreementChange(r, x) && _stemForm(r) !== _stemForm(x);
    if (/\?\s*$/.test(original) &&
        !(removed.length === added.length && removed.every((r, k) => spellingPair(r, added[k])))) return no('question');
    // "She avoided to answer" → "She avoided answer": the "to" was removed but
    // the verb after it was not turned into a gerund.
    for (const m of original.toLowerCase().matchAll(/\b([a-z]+)\s+to\s+([a-z]+)/g)) {
      const st = _stemForm(m[1]);
      if ((_GERUND_ONLY_STEMS.has(m[1]) || _GERUND_ONLY_STEMS.has(st) || _GERUND_ONLY_STEMS.has(st + 'e')) &&
          new RegExp(`\\b${m[1]}\\s+${m[2]}\\b`, 'i').test(c)) return no('bare-verb-after-gerund-verb');
    }
    // Agreement fixes are trusted only in a plain present-tense statement.
    if (_hasPastOrQuestionContext(original) &&
        removed.some(r => added.some(x => _isAgreementChange(r, x)))) return no('agreement-in-past-or-question');
    // Rules and LanguageTool never guess a past tense ("want" → "wanted").
    if (removed.some(r => added.some(x => x !== r && _relatedWords(r, x) &&
        (_knownBaseOf(x, 'ed') !== null || _IRREGULAR_PAST_FORMS.has(x)) &&
        !(_knownBaseOf(r, 'ed') !== null || _IRREGULAR_PAST_FORMS.has(r))))) return no('tense-changed');
    const explained = (w: string, others: string[]) => _CORRECTION_FUNCTION_WORDS.has(w) || others.some(o => _relatedWords(w, o));
    if (!removed.every(w => explained(w, added)) || !added.every(w => explained(w, removed))) return no('word-replaced');
  }
  return { safe: true, reason: null };
}

/**
 * A sentence shown as an example of correct usage (AI example sentences):
 * it must use the target word and be clean for the same grammar gate.
 */
export function isSafeExampleSentence(sentence: string, targetWord: string): boolean {
  return !!sentence && _detectTargetWord(sentence, targetWord).usedTargetWord && _correctionGrammarProblem(sentence) === null;
}

// ─── Public validation gate ────────────────────────────────────────────────────


/**
 * Wire form of a local result for the detailed-analysis request
 * (`LocalAnalysisSummary` in detailedAnalysisService / backend/types).
 *
 * Suspicions travel as explicit `type: 'suspicion'` warnings: the backend
 * shows them to the model as unconfirmed hints, never merges them into the
 * learner's issue list, and never turns an unconfirmed sentence into success
 * when the model is unavailable.  A suspicion is never disguised as 'perfect'.
 */
export function toLocalAnalysisSummary(r: LocalAnalysisResult): {
  status:         'perfect' | 'partial' | 'fail';
  usedTargetWord: boolean;
  targetWordMode: LocalAnalysisResult['targetWordMode'];
  score:          number;
  confidence:     'low' | 'medium' | 'high';
  issues:         Array<{ type: string; severity: 'error' | 'warning' | 'suggestion'; messageTr: string }>;
} {
  const suspicionMessages = [...new Set(r.suspicions.map(id => _SUSPICION_FEEDBACK_TR[id] ?? _SUSPICION_FEEDBACK_TR.default))];
  return {
    status:         r.status,
    usedTargetWord: r.usedTargetWord,
    targetWordMode: r.targetWordMode,
    score:          r.score,
    confidence:     r.confidence >= 0.7 ? 'high' : r.confidence >= 0.4 ? 'medium' : 'low',
    issues: [
      ...r.issues.map(i => ({
        type:      i.type ?? 'grammar',
        severity:  i.severity === 'error' ? ('error' as const) : ('suggestion' as const),
        messageTr: i.messageTr,
      })),
      ...suspicionMessages.map(messageTr => ({ type: 'suspicion', severity: 'warning' as const, messageTr })),
    ],
  };
}

/**
 * Analyses a user sentence against a set of target words.
 * Always resolves — never throws.
 */
export async function analyzeSentence(input: AnalysisInput): Promise<AnalysisResult> {
  try {
    return _mockAnalyze(input);
  } catch {
    return {
      isValid:  true,
      feedback: 'Cümlen kaydedildi. Devam et!',
      usedWords: [],
    };
  }
}

// ─── Rule-based implementation ────────────────────────────────────────────────

function _mockAnalyze({ selectedWords, sentence }: AnalysisInput): AnalysisResult {
  const trimmed = sentence.trim();

  // ── Guard: empty input ────────────────────────────────────────────────────
  if (!trimmed) {
    return { isValid: false, feedback: 'Bir cümle yazmalısın.', usedWords: [] };
  }

  // ── Step 1: detect target-word usage ─────────────────────────────────────
  const usedWords = detectUsedWords(selectedWords, trimmed);

  if (usedWords.length === 0) {
    // Fuzzy match: check whether any target word was nearly typed (misspelling)
    const sentenceTokens = trimmed
      .toLowerCase()
      .replace(/[^a-z\s]/g, '')
      .split(/\s+/)
      .filter(Boolean);

    for (const target of selectedWords) {
      const targetLower = target.word.toLowerCase();
      // threshold: ≤1 for short words, ≤2 for medium, ≤3 for long
      const threshold   = targetLower.length >= 8 ? 3 : targetLower.length >= 4 ? 2 : 1;
      for (const token of sentenceTokens) {
        const dist = levenshtein(targetLower, token);
        if (dist > 0 && dist <= threshold) {
          return {
            isValid:  false,
            feedback: `Bunu mu demek istedin: "${target.word}"? Hedef kelimeyi doğru yazdığından emin ol.`,
            usedWords: [],
          };
        }
      }
    }

    // No fuzzy match — target word genuinely absent
    const targets = selectedWords.map(w => `"${w.word}"`).join(', ');
    return {
      isValid:  false,
      feedback: `Hedef kelimelerden hiçbirini kullanmadın. Şu kelimelerden en az birini cümlene ekle: ${targets}.`,
      usedWords: [],
    };
  }

  // ── Step 2: minimum sentence length ──────────────────────────────────────
  const wordCount = trimmed.split(/\s+/).filter(Boolean).length;
  if (wordCount < 4) {
    return {
      isValid:  false,
      feedback: 'Cümle çok kısa. En az 4–5 kelimeden oluşan tam bir cümle yaz.',
      usedWords,
    };
  }

  // ── Step 3: grammar error detection ──────────────────────────────────────
  const grammarError = _checkGrammar(trimmed);
  if (grammarError) {
    return {
      isValid:           false,
      feedback:          grammarError.feedback,
      correctedSentence: _applyAllCorrections(trimmed) ?? grammarError.corrected,
      usedWords,
    };
  }

  // ── Step 4: positive feedback proportional to word coverage ──────────────
  const total    = selectedWords.length;
  const used     = usedWords.length;
  const coverage = `${used}/${total}`;
  let feedback: string;

  if (used >= total) {
    feedback = `Mükemmel! Tüm kelimeleri (${coverage}) başarıyla kullandın.`;
  } else if (used >= 2) {
    const names = usedWords.map(w => `"${w.word}"`).join(', ');
    feedback = `Harika! ${names} kelimelerini kullandın (${coverage}). Diğerlerini de eklemeyi dene!`;
  } else {
    feedback = `İyi başlangıç! "${usedWords[0].word}" kelimesini kullandın (${coverage}). Daha fazla kelime kullanmayı dene.`;
  }

  // ── Step 5: structural tips (capitalisation / punctuation reminders) ──────
  const hasPunctuation = /[.!?]$/.test(trimmed);
  const startsCapital  = /^[A-Z]/.test(trimmed);
  const tips: string[] = [];
  if (!hasPunctuation) tips.push('noktalama işareti (. ! ?) eklemeyi');
  if (!startsCapital)  tips.push('büyük harfle başlamayı');
  if (tips.length > 0) feedback += ` İpucu: ${tips.join(' ve ')} unutma.`;

  // ── Step 6: cosmetic correction ───────────────────────────────────────────
  const correctedSentence = cosmeticFix(trimmed);

  return { isValid: true, feedback, correctedSentence, usedWords };
}

// ─── Layer-1 public entry point ───────────────────────────────────────────────

/**
 * Synchronous local analysis for a single target word.
 *
 * Runs all 11 grammar rules + fuzzy target-word detection.
 * Returns `LocalAnalysisResult` — always returns, never throws.
 *
 * Call this from SentenceBuilderScreen instead of the legacy
 * `analyzeSentence()`.  The legacy function remains for backward compatibility.
 */
export function analyzeSentenceLocal(input: LocalAnalysisInput): LocalAnalysisResult {
  try {
    return _localAnalyze(input);
  } catch {
    return {
      status:          'perfect',
      usedTargetWord:  true,
      targetWordMode:  'exact',
      score:           50,
      feedbackTr:      'Cümlen kaydedildi. Devam et!',
      issues:          [],
      confidence:      0.5,
      suspicions:      [],
    };
  }
}

/**
 * Detects the target word (or a regular / tabled inflection of it) in a
 * sentence.  Shared by the verdict (`_localAnalyze`) and by the correction
 * safety check (`assessCorrection`): a correction must still use the word.
 */
function _detectTargetWord(
  sentence: string,
  targetWord: string,
): { usedTargetWord: boolean; targetWordMode: LocalAnalysisResult['targetWordMode'] } {
  const targetLower = targetWord.toLowerCase().trim();
  const tokens = sentence
    .toLowerCase()
    .replace(/[^a-z\s]/g, '')
    .split(/\s+/)
    .filter(Boolean);

  let usedTargetWord = false;
  let targetWordMode: LocalAnalysisResult['targetWordMode'] = 'missing';

  if (tokens.some(t => t === targetLower)) {
    usedTargetWord = true;
    targetWordMode = 'exact';
  } else if (tokens.some(t => {
    if (t === targetLower) return false;
    // Standard inflectional suffix match: "increases" / "increased" ← "increase"
    if (t.startsWith(targetLower)) {
      const suffix = t.slice(targetLower.length);
      // Only inflectional suffixes count as family match.
      // Derivational suffixes (-er, -ion, -tion, -al, -ment, -ness, -ive…)
      // produce different word classes and must NOT be treated as valid usage
      // of the target word (e.g. "provider" ≠ "provide", "provision" ≠ "provide").
      if (['s', 'es', 'd', 'ed', 'ing'].includes(suffix)) return true;
    }
    // Drop-e gerund: "improving" ← "improve", "achieving" ← "achieve",
    // "increasing" ← "increase", "providing" ← "provide".
    // The base form ends in silent-e; the gerund drops it before adding -ing.
    if (targetLower.endsWith('e') && t === targetLower.slice(0, -1) + 'ing') return true;
    // Doubled final consonant: "regretted" ← "regret", "stopping" ← "stop".
    if (/[^aeiou][aeiou][bdfgklmnprtvz]$/.test(targetLower) &&
        (t === targetLower + targetLower.slice(-1) + 'ed' || t === targetLower + targetLower.slice(-1) + 'ing')) return true;
    // Comparative / superlative of an adjective target: "colder", "later",
    // "easier", "bigger".  Only adjectives: "provider" is not a form of "provide".
    if (_VOCAB_ADJECTIVES.has(targetLower)) {
      if ([targetLower + 'er', targetLower + 'est'].includes(t)) return true;
      if (targetLower.endsWith('e') && [targetLower + 'r', targetLower + 'st'].includes(t)) return true;
      if (/[^aeiou]y$/.test(targetLower) && [targetLower.slice(0, -1) + 'ier', targetLower.slice(0, -1) + 'iest'].includes(t)) return true;
      if (/[^aeiou][aeiou][bdgmnpt]$/.test(targetLower) &&
          [targetLower + targetLower.slice(-1) + 'er', targetLower + targetLower.slice(-1) + 'est'].includes(t)) return true;
    }
    // Irregular past / past participle: "wore" ← "wear", "known" ← "know".
    if (_IRREGULAR_FORM_TO_BASE[t] === targetLower) return true;
    // Consonant + y → -ies / -ied: "envied" ← "envy", "cities" ← "city".
    if (/[^aeiou]y$/.test(targetLower) &&
        (t === targetLower.slice(0, -1) + 'ies' || t === targetLower.slice(0, -1) + 'ied')) return true;
    return false;
  })) {
    // Inflectional family match: "increases", "increased", "increasing" ← "increase"
    usedTargetWord = true;
    targetWordMode = 'family';
  } else {
    // fuzzy / typo check
    const threshold = targetLower.length >= 8 ? 3 : targetLower.length >= 4 ? 2 : 1;
    const hasClose  = tokens.some(t => {
      const d = levenshtein(targetLower, t);
      if (d === 0 || d > threshold) return false;
      // Derivational sibling guard: if the token shares nearly the entire stem
      // (LCP ≥ target.length - 2) it is a related word form, not a typo.
      // e.g. "important" vs "importance" → lcp=8, target.len-2=7 → skip.
      // e.g. "meticuluos" vs "meticulous" → lcp=7, target.len-2=8 → allow.
      let pfx = 0;
      while (pfx < targetLower.length && pfx < t.length && targetLower[pfx] === t[pfx]) pfx++;
      if (pfx >= targetLower.length - 2) return false;
      return true;
    });
    if (hasClose) targetWordMode = 'typo_suspected';
    // else stays 'missing'
  }

  return { usedTargetWord, targetWordMode };
}

function _localAnalyze({ targetWord, sentence }: LocalAnalysisInput): LocalAnalysisResult {
  // Normalize typographic/smart apostrophes (U+2018 ' and U+2019 ') to the
  // plain ASCII apostrophe (U+0027) so all downstream regex patterns that use
  // don'?t / doesn'?t / ... work regardless of the keyboard/input source.
  const trimmed = sentence.trim().replace(/[‘’]/g, "'");

  // ── Guard: empty input ────────────────────────────────────────────────────
  if (!trimmed) {
    return {
      status:         'fail',
      usedTargetWord: false,
      targetWordMode: 'missing',
      score:          0,
      feedbackTr:     'Bir cümle yazmalısın.',
      issues:         [{ messageTr: 'Cümle boş.', severity: 'error' }],
      confidence:     1,
      suspicions:     [],
    };
  }

  // ── Step 1: target-word detection ────────────────────────────────────────
  const { usedTargetWord, targetWordMode } = _detectTargetWord(trimmed, targetWord);

  if (!usedTargetWord) {
    const messageTr = targetWordMode === 'typo_suspected'
      ? `Bunu mu demek istedin: "${targetWord}"? Hedef kelimeyi doğru yazdığından emin ol.`
      : `"${targetWord}" kelimesi cümlede kullanılmamış.`;
    return {
      status:         'fail',
      usedTargetWord: false,
      targetWordMode,
      score:          15,
      feedbackTr:     messageTr,
      issues:         [{ messageTr, severity: 'error' }],
      confidence:     0.95,
      suspicions:     [],
    };
  }

  // ── Step 2: spelling (surface) pass ──────────────────────────────────────
  // Misspellings are collected first and the structural rules then run on the
  // spelling-corrected sentence (`checked`): a typo is never a structural
  // failure, and it can no longer mask a real grammar error elsewhere.
  const spelling = _collectSpellingIssues(trimmed);
  const checked  = spelling.fixed;

  // ── Step 2a: grammar error detection ─────────────────────────────────────
  // Grammar check runs before the length guard so that structurally broken
  // short sentences (e.g. "I are support") fail with the correct category
  // (be-agreement error) rather than the less informative "too short" message.
  //
  // _checkGrammar   → first error only; used for primary feedback + correction.
  // _collectAllGrammarIssues → all detectable structural errors; used for the
  //                            issues list so the user sees every problem, not
  //                            just the first one the rule engine hit.
  const grammarError = _checkGrammar(checked, false);
  if (grammarError) {
    // Apply ALL detectable corrections in multiple passes so the corrected
    // sentence reflects every rule that fires — not just the first one.
    // e.g. "affect on everyone" → (Rule 2) → "affect everyone"
    //                           → (Rule 3) → "affects everyone"  ← final
    const fullyCorrected = _applyAllCorrections(trimmed);
    const allIssues      = _collectAllGrammarIssues(checked);
    // A correction is offered only when assessCorrection accepts it: clean for
    // every local check, free of mechanical-correction artifacts, a minimal
    // edit, the target word kept, and a single detected structural error.
    // Otherwise none is shown — the screen offers a labelled example instead.
    const candidate     = fullyCorrected ?? grammarError.corrected;
    const safeCorrected = assessCorrection(trimmed, candidate, targetWord, 'local').safe ? candidate : undefined;
    // In a question or a (possibly) past-tense sentence the rule's suggested
    // fix ("Doğrusu: \"goes\"") may itself be wrong ("went", "does … go"):
    // keep the explanation, drop the suggested form.
    const hintsUnsafe = _hasPastOrQuestionContext(trimmed);
    const explain = (m: string) => (hintsUnsafe ? m.replace(_FIX_HINT_RE, '').trim() : m);
    return {
      status:            'fail',
      usedTargetWord:    true,
      targetWordMode,
      score:             35,
      feedbackTr:        explain(grammarError.feedback),
      issues:            [
                           ...(allIssues.length > 0
                             ? allIssues.map(i => ({ ...i, messageTr: explain(i.messageTr) }))
                             : [{ messageTr: explain(grammarError.feedback), severity: 'error' as const }]),
                           ...spelling.issues,
                         ],
      ...(safeCorrected !== undefined ? { correctedSentence: safeCorrected } : {}),
      confidence:        0.9,
      suspicions:        [],
    };
  }

  // ── Step 2b: structural patterns not covered by _checkGrammar rules ──────
  // Only the high-precision tier of each guard fails the sentence; the
  // ambiguous tier becomes a suspicion (Step 3b).
  const structuralFail = (msg: string, score: number, confidence: number): LocalAnalysisResult => ({
    status:         'fail',
    usedTargetWord: true,
    targetWordMode,
    score,
    feedbackTr:     msg,
    issues:         [{ messageTr: msg, severity: 'error' }, ...spelling.issues],
    confidence,
    suspicions:     [],
  });
  const precise = _firstPreciseStructuralError(checked);
  if (precise) return structuralFail(precise.messageTr, precise.score, precise.confidence);

  // ── Step 3: minimum sentence length ──────────────────────────────────────
  // Only reached when no structural grammar errors are present.
  const wordCount = trimmed.split(/\s+/).filter(Boolean).length;
  if (wordCount < 4) {
    const msg = 'Cümle çok kısa. En az 4–5 kelimeden oluşan tam bir cümle yaz.';
    return {
      status:         'fail',
      usedTargetWord: true,
      targetWordMode,
      score:          20,
      feedbackTr:     msg,
      issues:         [{ messageTr: 'Cümle çok kısa — en az 4 kelime gerekli.', severity: 'error' }],
      confidence:     1,
      suspicions:     [],
    };
  }

  // ── Step 3b: suspicions (low-precision structural signals) ────────────────
  const suspicions = _collectSuspicions(checked);

  // ── Step 4: cosmetic suggestions (non-blocking) ───────────────────────────
  const hasPunct   = /[.!?]$/.test(trimmed);
  const hasCap     = /^[A-Z]/.test(trimmed);
  const suggestions: LocalAnalysisIssue[] = [];
  if (!hasPunct) suggestions.push({ messageTr: 'Cümle sonu noktalama işareti (. ? !) eklenmeli.', severity: 'suggestion' });
  if (!hasCap)   suggestions.push({ messageTr: 'Cümle büyük harfle başlamalıdır.', severity: 'suggestion' });

  // ── Step 4b: partial — surface error or unconfirmed structure ─────────────
  // Neither a success nor a structural failure: the detailed analysis decides,
  // and without it no XP is granted (SentenceBuilderScreen fallback).
  if (spelling.issues.length > 0 || suspicions.length > 0) {
    // Only the spelling is corrected — the grammar rules are not re-run on the
    // misspelled text (they can misread it: "The poeple want" → "wants").
    // With a suspicion present no correction is offered at all.
    const spellingCandidate = spelling.issues.length > 0 && suspicions.length === 0
      ? (cosmeticFix(checked) ?? checked)
      : undefined;
    const spellingCorrected = assessCorrection(trimmed, spellingCandidate, targetWord, 'local').safe
      ? spellingCandidate
      : undefined;
    return {
      status:         'partial',
      usedTargetWord: true,
      targetWordMode,
      score:          spelling.issues.length > 0 ? 70 : 60,
      feedbackTr:     spelling.issues.length > 0
                        ? spelling.issues[0].messageTr
                        : _SUSPICION_FEEDBACK_TR[suspicions[0]] ?? _SUSPICION_FEEDBACK_TR.default,
      issues:         [...spelling.issues, ...suggestions],
      ...(spellingCorrected !== undefined ? { correctedSentence: spellingCorrected } : {}),
      confidence:     0.5,
      suspicions,
    };
  }

  // ── Step 5: score ─────────────────────────────────────────────────────────
  let score = 70;
  if (hasPunct)       score += 10;
  if (hasCap)         score += 5;
  if (wordCount >= 6) score += 8;
  if (wordCount >= 8) score += 7;
  score = Math.min(100, score);

  // ── Step 6: feedback ──────────────────────────────────────────────────────
  let feedbackTr = `Mükemmel! "${targetWord}" kelimesini başarıyla kullandın.`;
  if (suggestions.length > 0) {
    const tips: string[] = [];
    if (!hasPunct) tips.push('noktalama işareti (. ! ?) eklemeyi');
    if (!hasCap)   tips.push('büyük harfle başlamayı');
    feedbackTr += ` İpucu: ${tips.join(' ve ')} unutma.`;
  }

  return {
    status:            'perfect',
    usedTargetWord:    true,
    targetWordMode,
    score,
    feedbackTr,
    issues:            suggestions,
    correctedSentence: cosmeticFix(trimmed),
    confidence:        0.85,
    suspicions:        [],
  };
}
