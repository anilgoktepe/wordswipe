# fr style sheet: WordSwipe French meaning pack

Target: standard, current French as written in France, understood by every French
speaker. No regional slang (Québec, Belgium, Switzerland, Africa), no dated or literary
words, no stiff administrative register. The pack is read by French speakers learning
English: the meaning is the word they would say for this English sense.
The English sense (gloss + example) decides every word. It is never translated through
the Turkish, Spanish or Portuguese packs.

## Meaning field (what the quiz and the card back show)

- One teachable meaning for the sense. No comma, slash or "ou" lists, no parentheses,
  no grammar notes, never a definition.
- **Nouns: bare singular dictionary form, no article** (`livre`, not `le livre`;
  `homme`, not `l'homme`). Pack-wide policy `style.nounArticles: forbid`, the same as
  the es and pt-BR packs. Reason: the reader is a native speaker; the article teaches
  nothing and breaks Word Match symmetry. Plural only when the plural is the normal form
  (`lunettes`, `vacances`).
- **Gender of a noun is the noun's own** and does not show in the meaning; it matters in
  the example (`une décision difficile`).
- **Verbs: infinitive** (`courir`, `finir`, `prendre`, `devoir`). Pronominal verbs keep
  `se` / `s'` only when the sense needs it (`se souvenir`, `s'inquiéter`); not when the
  plain verb is the natural word.
- **Adjectives: masculine singular dictionary form** (`fatigué`, `heureux`). Agreement
  happens in the example, never in the meaning.
- Adverbs, prepositions, phrases: the plain form (`souvent`, `pendant`, `à cause de`).
- Lowercase, except proper nouns.
- Short: about the length of the other meanings at that level. A multi-word meaning is
  fine when French has no one-word equivalent (`pomme de terre`, `se rendre compte`).
- Two English senses that truly share the French word: keep the shared word and write
  `shares meaning with sX` in notes. Do not invent an artificial synonym. If a more
  specific correct word exists, prefer it. The quiz engine never puts two conflicting
  meanings in one question (`wordsConflict`).

## Example translation

- Keep meaning, tense, negation, numbers, measures, subject and who-did-what of the
  English example. Add nothing that is not in the English.
- Natural French: grammatical changes are allowed (word order, `il y a`, `on`,
  passé composé for an English simple past event, imparfait for background/habit).
  No word-for-word calques.
- The taught word appears in the translation when natural, inflected as needed.
- Negation is complete in writing: `ne … pas`, `ne … jamais`, `ne … plus`
  (no dropped `ne`).
- **tu / vous:** `tu` between friends, family, classmates, and to a child;
  `vous` for plural "you", for strangers, customers, patients, and formal or work
  contexts. One choice per sentence, kept through verbs, pronouns and possessives
  (`tu … ton`, `vous … votre`).
- Gender follows the example. When the English person's gender is unknown, use the
  masculine generic; feminine only when the example (she/her, a named woman) fixes it.
- Units and numbers: decimal comma (`2,5`), metric units stay as in the English;
  times as `7 h` / `19 h 30`; money symbols as in the English.

## Spelling, typography, Unicode

- Current spelling as used in France; traditional spelling where the 1990
  rectifications are optional and less common in everyday print (`événement`,
  `connaître`, `paraître`).
- Accents always written, also on capitals (`À`, `É`, `Ç`): é è ê ë à â î ï ô ù û ü ç,
  ligatures `œ` (`cœur`, `sœur`, `œuf`) and `æ` where standard. Unicode NFC.
- Élision and apostrophe: `l'`, `d'`, `j'`, `qu'`, `n'`, `s'`, `c'`, `jusqu'`, written
  with the ASCII apostrophe `'` (the same character in every row, so search and
  comparison stay predictable). No space after the apostrophe.
- **Punctuation:** French spacing before `?` `!` `;` `:` uses the narrow no-break space
  U+202F (espace fine insécable), so the mark never wraps alone onto a new line. One
  sentence, final period, question mark for questions, as in the English. Quotation
  marks, if ever needed: `« … »` with U+202F inside.
- No double spaces, no leading or trailing spaces, no invisible or bidi characters.

## Concept choices (when the sense means this)

| Concept | France | Avoid | Note |
|---|---|---|---|
| mobile phone | portable | cellulaire (Québec), natel (CH) | |
| email | e-mail (example) / mail | courriel (Québec, official) | |
| car | voiture | char (Québec), auto (dated) | |
| breakfast / lunch / dinner | petit-déjeuner / déjeuner / dîner | déjeuner/dîner/souper (Québec, BE) | France meal names |
| weekend | week-end | fin de semaine (Québec) | |
| shopping | courses (food) / shopping | magasinage (Québec) | |
| ninety / seventy | quatre-vingt-dix / soixante-dix | nonante / septante (BE, CH) | |
| test at school | contrôle / examen | | pick by context |
| math | maths (spoken) | | in examples |
| apartment | appartement | | |
| bus | bus / car (coach) | | |

## False friends (choose by the English sense, not by the form)

Checked per row, not as a ban list. Typical traps in this core:
actually (en fait, not `actuellement`), eventually (finalement / à la fin, not
`éventuellement`), library (bibliothèque, not `librairie`), sensible (raisonnable /
sensé, not `sensible`), assist (aider, `assister` only for "be present"), attend
(assister à / aller à, not `attendre`), demand (exiger / demande forte, not plain
`demander`), location (endroit / emplacement, not `location`), opportunity (occasion /
chance; `opportunité` is accepted but less natural), pretend (faire semblant, not
`prétendre`), comprehensive (complet, not `compréhensif`), deception (tromperie, not
`déception`), lecture (cours magistral / conférence, not `lecture`), realize (se rendre
compte, `réaliser` only for "achieve"), college, argument (dispute / argument by sense),
control, rest, achieve, resume, issue, chance, sympathetic, gentle.
