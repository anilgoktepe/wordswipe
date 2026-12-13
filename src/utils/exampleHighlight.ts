/**
 * UI/UX 2.0 Faz 3 — mark the target word inside a flashcard example sentence.
 *
 * Pure (no react-native import) so scripts/quiz-test.ts runs it under Node.
 * The helper only SPLITS the sentence: the segments always rebuild it exactly,
 * and anything doubtful stays plain — a wrong highlight teaches the wrong word.
 *
 * Matching, in order:
 *   1. The word itself, whole-word, case-insensitive (all occurrences).
 *   2. Only if (1) finds nothing, and only for nouns and verbs: a fixed list of
 *      REGULAR inflections of the last word (plural -s/-es/-ies; for verbs also
 *      -ed/-d/-ied, doubled consonant, -ing, e-drop -ing).  No -er/-est/-ly, no
 *      irregular forms, no stemming: "farmer" is not "farm", "went" is not "go".
 * A word boundary is anything that is not a letter or digit; a hyphen between
 * letters joins a compound, so "control" is not found in "self-control".
 */
import type { PartOfSpeech } from '../data/vocabulary';

export interface HighlightSegment {
  text: string;
  target: boolean;
}

const VOWELS = 'aeiou';

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function isConsonant(ch: string | undefined): boolean {
  return !!ch && /[a-z]/.test(ch) && !VOWELS.includes(ch);
}

/** Regular inflected forms of one lower-case word; [] when none apply. */
function regularForms(word: string, pos: PartOfSpeech | undefined): string[] {
  if (pos !== 'noun' && pos !== 'verb') return [];
  if (!/^[a-z]+$/.test(word)) return [];
  const last = word[word.length - 1];
  const prev = word[word.length - 2];
  const forms = new Set<string>();

  // Plural / 3rd person singular.
  if (last === 'y' && isConsonant(prev)) forms.add(word.slice(0, -1) + 'ies');
  else if (/(s|x|z|ch|sh|o)$/.test(word)) forms.add(word + 'es');
  else forms.add(word + 's');

  if (pos === 'verb') {
    if (last === 'e') {
      forms.add(word + 'd');
      if (prev !== 'e') forms.add(word.slice(0, -1) + 'ing');
      else forms.add(word + 'ing');
    } else if (last === 'y' && isConsonant(prev)) {
      forms.add(word.slice(0, -1) + 'ied');
      forms.add(word + 'ing');
    } else {
      // Consonant-vowel-consonant ending: stop → stopped, regret → regretted.
      const before = word[word.length - 3];
      const cvc = isConsonant(last) && !'wxy'.includes(last) && !!prev && VOWELS.includes(prev) && !VOWELS.includes(before ?? 'a');
      // A one-syllable CVC verb always doubles, so its plain +ed/+ing spelling is
      // another word's form ("hoping" is hope, "scared" is scare) — never emit it.
      const oneSyllable = (word.match(/[aeiou]+/g) ?? []).length === 1;
      if (!(cvc && oneSyllable)) {
        forms.add(word + 'ed');
        forms.add(word + 'ing');
      }
      if (cvc) {
        forms.add(word + last + 'ed');
        forms.add(word + last + 'ing');
      }
    }
  }
  return [...forms];
}

// Not preceded by a letter/digit or by "letter-"; not followed by a
// letter/digit or by "-letter".
const BEFORE = '(?<![\\p{L}\\p{N}])(?<!\\p{L}-)';
const AFTER = '(?![\\p{L}\\p{N}])(?!-\\p{L})';

function findAll(sentence: string, alternatives: string[]): Array<[number, number]> {
  if (alternatives.length === 0) return [];
  // Longest first so "regretted" wins over a shorter alternative at one spot.
  const body = [...alternatives].sort((a, b) => b.length - a.length).join('|');
  const re = new RegExp(`${BEFORE}(?:${body})${AFTER}`, 'giu');
  const out: Array<[number, number]> = [];
  for (const m of sentence.matchAll(re)) out.push([m.index!, m.index! + m[0].length]);
  return out;
}

export function highlightTarget(sentence: string, target: string, pos?: PartOfSpeech): HighlightSegment[] {
  const plain: HighlightSegment[] = [{ text: sentence, target: false }];
  const words = target.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0 || sentence.length === 0) return plain;

  const head = words.slice(0, -1).map(escapeRegExp);
  const lastWord = words[words.length - 1];
  const joinWith = (lastAlt: string) => [...head, lastAlt].join('\\s+');

  let spans = findAll(sentence, [joinWith(escapeRegExp(lastWord))]);
  if (spans.length === 0 && pos !== 'phrase') {
    spans = findAll(sentence, regularForms(lastWord, pos).map(f => joinWith(escapeRegExp(f))));
  }
  if (spans.length === 0) return plain;

  const segs: HighlightSegment[] = [];
  let at = 0;
  for (const [start, end] of spans) {
    if (start > at) segs.push({ text: sentence.slice(at, start), target: false });
    segs.push({ text: sentence.slice(start, end), target: true });
    at = end;
  }
  if (at < sentence.length) segs.push({ text: sentence.slice(at), target: false });
  return segs;
}
