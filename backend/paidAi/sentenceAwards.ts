/**
 * backend/paidAi/sentenceAwards.ts
 *
 * Sentence Builder XP on the server (Sprint 8.5, A3 / A11).
 *
 *   • The verdict's worth: PERFECT 10, ACCEPTABLE 5, anything else 0 — the
 *     same decideSentenceReward the app uses, applied to the server's own
 *     verified result, never to a client claim.
 *   • The award: recorded in the store's ledger (at most 10 per target word
 *     per UTC day per subscription, paid as the rise of the day's best) under
 *     an id derived from the evaluation's duplicate key.  A replay of the same
 *     evaluation returns the same award; the app applies an award id once.
 *   • Example copies: the word's built-in example sentences, looked up here —
 *     the client's word for it is not needed and not trusted.
 *
 * The XP total stays on the device.  The ledger makes an honest client's
 * rewards idempotent and capped; it is not an anti-cheat for a modified app.
 */

import { createHash } from 'crypto';
import { vocabulary } from '../../src/data/vocabulary';
import { decideSentenceReward } from '../../src/utils/sentenceReward';
import type { EvaluationVerdict } from '../../src/services/detailedAnalysisService';

export { SENTENCE_WORD_DAILY_XP_CAP } from '../store/paidAiStore';

/** The ledger's word key: NFKC, trimmed, lower case, inner spaces collapsed. */
export function sentenceWordKey(targetWord: string): string {
  return targetWord.normalize('NFKC').trim().toLowerCase().replace(/\s+/g, ' ');
}

/** 32 hex characters; one evaluation (duplicate key) → one award id. */
export function awardIdFor(evalKey: string): string {
  return createHash('sha256').update(`sb-award\n${evalKey}`).digest('hex').slice(0, 32);
}

let examplesByWord: Map<string, string[]> | null = null;

/** Example sentences of the built-in word(s) spelled like `targetWord`. */
export function builtInExamplesFor(targetWord: string): string[] {
  if (!examplesByWord) {
    const map = new Map<string, string[]>();
    for (const w of vocabulary) {
      if (!w.example) continue;
      const key = sentenceWordKey(w.word);
      const list = map.get(key);
      if (list) list.push(w.example); else map.set(key, [w.example]);
    }
    examplesByWord = map;
  }
  return examplesByWord.get(sentenceWordKey(targetWord)) ?? [];
}

/** XP the verdict is worth before the daily cap, and whether it is use evidence. */
export function verdictReward(
  detailed: { verdict: EvaluationVerdict; verified: boolean },
  local: { status: 'perfect' | 'partial' | 'fail' },
): { verdictXp: number; evidence: boolean } {
  const r = decideSentenceReward(local, detailed);
  return { verdictXp: r.xp, evidence: r.srs === 'advance' };
}
