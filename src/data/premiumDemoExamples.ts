/**
 * src/data/premiumDemoExamples.ts
 *
 * Pre-made "Örnek analiz" shown to Free users in the Sentence Builder: what a
 * Premium detailed analysis looks like.  Static — no network call, no AI.
 * Rendered with the same panel (and the same correction gate) as a real
 * analysis, labelled as an example that is not the learner's sentence.
 *
 * Content rules: correct, natural A2–B1 English; correct Turkish; every
 * correction and alternative genuinely correct (a wrong correction is worse
 * than none).
 */

import type { DetailedAnalysisResult } from '../services/detailedAnalysisService';

export interface PremiumDemoExample {
  targetWord: string;
  sentence: string;
  result: DetailedAnalysisResult;
}

export const PREMIUM_DEMO_EXAMPLES: readonly PremiumDemoExample[] = [
  {
    targetWord: 'decide',
    sentence: 'I decided go to the park yesterday.',
    result: {
      status: 'partial',
      usedTargetWord: true,
      targetWordMode: 'family',
      score: 40,
      grammarScore: 35,
      clarityScore: 75,
      naturalnessScore: 60,
      confidence: 'high',
      shortFeedbackTr: '"decide" fiilinden sonra başka bir fiil gelirse o fiil "to" ile kullanılır: "decided to go".',
      correctedSentence: 'I decided to go to the park yesterday.',
      naturalAlternative: null,
      issues: [
        {
          type: 'grammar',
          subtype: 'verb-pattern',
          severity: 'error',
          span: 'decided go',
          messageTr: '"decided go" yanlış; "decided to go" olmalı. "decide" kalıbı: decide + to + fiil.',
        },
      ],
      tags: ['grammar-error'],
      verdict: 'FLAWED',
      correctionType: 'rewrite',
      exampleSentences: null,
      verified: true,
      correctionSource: 'ai',
    },
  },
  {
    targetWord: 'borrow',
    sentence: 'Can I borrow your pen for a minute.',
    result: {
      status: 'perfect',
      usedTargetWord: true,
      targetWordMode: 'exact',
      score: 90,
      grammarScore: 95,
      clarityScore: 95,
      naturalnessScore: 90,
      confidence: 'high',
      shortFeedbackTr: 'Cümle doğru kurulmuş. Bu bir soru olduğu için sonuna nokta değil soru işareti gelmeli.',
      correctedSentence: 'Can I borrow your pen for a minute?',
      naturalAlternative: 'Could I borrow your pen for a minute?',
      issues: [
        {
          type: 'punctuation',
          severity: 'suggestion',
          messageTr: 'Soru cümleleri soru işaretiyle (?) biter.',
        },
      ],
      tags: ['target-word-used'],
      verdict: 'ACCEPTABLE',
      correctionType: 'minor_fix',
      exampleSentences: null,
      verified: true,
      correctionSource: 'ai',
    },
  },
  {
    targetWord: 'enjoy',
    sentence: 'She enjoys reading books in the evening.',
    result: {
      status: 'perfect',
      usedTargetWord: true,
      targetWordMode: 'family',
      score: 100,
      grammarScore: 100,
      clarityScore: 100,
      naturalnessScore: 100,
      confidence: 'high',
      shortFeedbackTr: 'Cümle doğru ve doğal. "enjoy" fiilinden sonra fiilin -ing hâli ("reading") doğru kullanılmış.',
      correctedSentence: null,
      naturalAlternative: null,
      issues: [],
      tags: ['target-word-used', 'no-errors'],
      verdict: 'PERFECT',
      correctionType: null,
      exampleSentences: null,
      verified: true,
      correctionSource: null,
    },
  },
];
