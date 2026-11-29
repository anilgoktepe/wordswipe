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
