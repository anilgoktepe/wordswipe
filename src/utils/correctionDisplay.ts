/**
 * Sentence Builder — which corrective texts may be shown, and as what.
 *
 * Pure: used by SentenceBuilderScreen to render and by the scripts/ suites to
 * test.  Three kinds of text are kept strictly apart:
 *
 *   corrected   — the learner's OWN sentence, corrected.  Shown only when
 *                 assessCorrection accepts it (grammar, artifacts, minimal edit,
 *                 target word, meaning).  A wrong correction is worse than none.
 *   alternative — a different, more natural phrasing.  Verified AI only.
 *   examples    — sentences that show the target word used correctly.  They are
 *                 NOT corrections of the learner's sentence and are labelled so.
 *                 Offered when the sentence has an error and no safe correction
 *                 can be shown.
 */

import {
  analyzeSentenceLocal,
  assessCorrection,
  isSafeExampleSentence,
  isSpellingFixPair,
  LocalAnalysisResult,
} from '../services/sentenceAnalysisService';
import type { DetailedAnalysisResult } from '../services/detailedAnalysisService';

export interface CorrectionDisplay {
  /** Correction for the local result card (local rules). */
  localCorrected:  string | null;
  /** Correction for the analysis panel (AI if verified, otherwise LanguageTool). */
  panelCorrected:  string | null;
  /** More natural phrasing — verified AI evaluation only. */
  alternative:     string | null;
  /** Correct-usage examples; never a correction of the learner's sentence. */
  examples:        string[];
}

export function decideCorrectionDisplay(input: {
  sentence:     string;
  targetWord:   string;
  /** The vocabulary entry's own example sentence. */
  wordExample?: string;
  local:        LocalAnalysisResult;
  detailed:     Pick<DetailedAnalysisResult,
                  'verified' | 'verdict' | 'correctedSentence' | 'correctionSource' | 'naturalAlternative' | 'exampleSentences'> | null;
}): CorrectionDisplay {
  const { sentence, targetWord, wordExample, local, detailed } = input;

  const localCorrected =
    local.correctedSentence && assessCorrection(sentence, local.correctedSentence, targetWord, 'local').safe
      ? local.correctedSentence
      : null;

  const panelCorrected =
    detailed?.correctedSentence &&
    // Only a verified result whose correction the AI wrote gets the 'ai' rules;
    // a LanguageTool substitution (backend or client) gets the strict ones.
    assessCorrection(sentence, detailed.correctedSentence, targetWord,
      detailed.verified && detailed.correctionSource === 'ai' ? 'ai' : 'languagetool').safe
      ? detailed.correctedSentence
      : null;

  // The local card already shows its correction on a local fail; the panel
  // does not repeat the same sentence a second time.
  const panelShown = panelCorrected && !(local.status === 'fail' && panelCorrected === localCorrected)
    ? panelCorrected
    : null;

  const alternative =
    detailed?.verified &&
    detailed.naturalAlternative &&
    detailed.naturalAlternative !== panelCorrected &&
    assessCorrection(sentence, detailed.naturalAlternative, targetWord, 'ai').safe
      ? detailed.naturalAlternative
      : null;

  // Examples: only when something is wrong and no safe correction is on screen.
  const hasError =
    local.status === 'fail' ||
    detailed?.verdict === 'FLAWED' ||
    detailed?.verdict === 'REJECTED';
  let examples: string[] = [];
  if (hasError && !localCorrected && !panelCorrected) {
    const fromAi = detailed?.verified
      ? (detailed.exampleSentences ?? []).filter(e => isSafeExampleSentence(e, targetWord))
      : [];
    // The vocabulary example was reviewed independently and test:corpus keeps
    // every one passing the local engine, so it is trusted as long as it uses
    // the word (the stricter correction gate would hide ~3% of them for no
    // reason, e.g. "…two years ago and loves living here").
    const trustedWordExample = !!wordExample &&
      analyzeSentenceLocal({ targetWord, sentence: wordExample }).status !== 'fail';
    examples = fromAi.length > 0 ? fromAi : (trustedWordExample ? [wordExample!] : []);
  }

  return { localCorrected, panelCorrected: panelShown, alternative, examples };
}

// ─── Labels and copy ──────────────────────────────────────────────────────────

export type CorrectionEditKind = 'cosmetic' | 'spelling' | 'structural';

const _tokens = (s: string): string[] =>
  s.split(/\s+/).map(t => t.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '')).filter(Boolean);

/**
 * What kind of edit turns the learner's sentence into the shown one.
 *   cosmetic   — only capitalisation / punctuation / whitespace differ.
 *   spelling   — same tokens in the same order; every changed token is a small
 *                spelling fix (isSpellingFixPair: >= 4 letters, edit distance
 *                <= 2, not an inflection).  Capitalisation may differ as well.
 *   structural — anything else: words added, removed or reordered, inflection
 *                or agreement changes (go -> goes), words under 4 letters.
 * When in doubt the answer is 'structural', the label that claims the most.
 */
export function classifyCorrectionEdit(original: string, shown: string): CorrectionEditKind {
  const a = _tokens(original);
  const b = _tokens(shown);
  if (a.length !== b.length) return 'structural';
  let spelling = false;
  for (let i = 0; i < a.length; i++) {
    const x = a[i].toLowerCase();
    const y = b[i].toLowerCase();
    if (x === y) continue;
    if (!isSpellingFixPair(x, y)) return 'structural';
    spelling = true;
  }
  return spelling ? 'spelling' : 'cosmetic';
}

/** Label for a correction of the learner's sentence — the same on every card. */
export function correctionLabel(original: string, shown: string): string {
  switch (classifyCorrectionEdit(original, shown)) {
    case 'cosmetic':  return 'Yazım düzeni (büyük harf / noktalama):';
    case 'spelling':  return 'Yazım düzeltmesi:';
    default:          return 'Düzeltilmiş hali:';
  }
}

export const QUICK_CHECK_BADGE_TR = 'HIZLI DİLBİLGİSİ KONTROLÜ';
export const QUICK_CHECK_NO_ISSUE_TR =
  'Belirgin bir dilbilgisi hatası görmedik. Hızlı kontrol anlamı değerlendiremez; cümlenin mantıklı olup olmadığını kendin kontrol et.';

/** Free-card score line for a grammar error: a structural error never earns points. */
export const FREE_STRUCTURAL_SCORE_TR = '0 puan — önce dilbilgisi hatasını düzelt.';
