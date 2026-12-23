# de style sheet: WordSwipe German meaning pack

Target: current standard German as written in Germany (Standarddeutsch / Hochdeutsch),
understood by every German speaker. No Austrian or Swiss variants (`Jänner`, `Paradeiser`,
`Velo`, `parkieren`), no dialect, no heavy academic register, no unnecessary slang or
English loanwords where a normal German word exists. The pack is read by German speakers
learning English: the meaning is the word they would say for this English sense.
The English sense (gloss + example) decides every word. It is never translated through
the Turkish, Spanish, Portuguese or French packs.

## Meaning field (what the quiz and the card back show)

- One teachable meaning for the sense. No comma, slash or "oder" lists, no parentheses,
  no grammar notes, never a definition.
- **Nouns: capitalised singular dictionary form, no article** (`Buch`, not `das Buch`).
  Pack-wide policy `style.nounArticles: forbid`, the same as the es, pt-BR and fr packs.
  Reason: the reader is a native speaker; the article teaches nothing and breaks Word
  Match symmetry. Plural only when the plural is the normal form (`Eltern`, `Ferien`,
  `Kosten`). If dropping the article makes the meaning truly ambiguous for this sense
  (`See` lake vs sea, `Leiter` leader vs ladder, `Band` volume vs band), keep the bare noun
  but flag the row for review; never add an article to one row only.
- **Gender belongs to the noun** and does not show in the meaning; it must be right in
  the example (`die Entscheidung`, `ein schwieriges Problem`).
- **Verbs: infinitive, lowercase** (`laufen`, `aufhören`, `müssen`). Separable verbs as
  one word in the infinitive (`anrufen`, `einkaufen`); split correctly in the example
  (`Ich rufe dich morgen an.`). Reflexive verbs with `sich` only when the sense needs it
  (`sich erinnern`, `sich beeilen`), not when the plain verb is the natural word.
- **Adjectives: uninflected dictionary form** (`müde`, `schnell`). Endings happen in the
  example, never in the meaning.
- Adverbs, prepositions, phrases: the plain form (`oft`, `während`, `wegen`).
- Compounds written as one word, as German writes them (`Krankenhaus`, `Hausaufgaben`,
  `Lieblingsessen`); a hyphen only where Duden requires it (`E-Mail`, `T-Shirt`).
- Short: about the length of the other meanings at that level. A multi-word meaning is
  fine when German has no one-word equivalent (`zum Beispiel`, `sich Sorgen machen`).
- Two English senses that truly share the German word: keep the shared word and write
  `shares meaning with sX` in notes. Do not invent an artificial synonym. If a more
  specific correct word exists, prefer it. The quiz engine never puts two conflicting
  meanings in one question (`wordsConflict`); comparison is case-insensitive, so a noun
  and an adjective that differ only in capitalisation (`Arm` / `arm`) are kept apart too.

## Example translation

- Keep meaning, tense, negation, numbers, measures, subject and who-did-what of the
  English example. Add nothing that is not in the English.
- Natural German: grammatical changes are allowed (word order, `es gibt`, `man`). An
  English simple past event is usually Perfekt in spoken-style sentences and Präteritum
  for `sein`, `haben`, modals and narrative; pick what a German speaker would write.
- Word order: verb second in main clauses, verb last in subordinate clauses
  (`…, weil sie müde war.`), separable prefix at the end.
- Cases: Nominativ, Akkusativ, Dativ, Genitiv as the verb or preposition requires
  (`mit dem Bus`, `wegen des Regens`); two-way prepositions by movement vs place.
- Modal verbs in their real sense (`müssen` obligation, `sollen` advice/expectation,
  `dürfen` permission, `können` ability/possibility, `mögen`/`möchten` wish).
- The taught word appears in the translation when natural, inflected as needed.
- **du / Sie:** `du` between friends, family, classmates and to a child; `Sie` for
  strangers, customers, patients and formal or work contexts; `ihr` for plural "you" in
  informal settings. One choice per sentence, kept through verbs, pronouns and
  possessives (`du … dein`, `Sie … Ihr`).
- Gender follows the example. When the English person's gender is unknown, use the
  masculine generic (`Lehrer`, `Nachbar`); feminine only when the example (she/her, a
  named woman) fixes it. No gender star or colon forms.
- Units and numbers: decimal comma (`2,5`), metric units stay as in the English (miles
  stay `Meilen`), times as `7 Uhr` / `19:30 Uhr`, money symbols as in the English.

## Spelling, typography, Unicode

- Current official spelling (reformed spelling): `dass`, `muss`, `Fluss`; `ß` after a long
  vowel or diphthong (`Straße`, `groß`, `heißen`). Never replace `ß` by `ss` or umlauts by
  `ae/oe/ue`. Capital `ẞ` only in all-caps text (not expected here).
- Umlauts `ä ö ü Ä Ö Ü` always written; Unicode NFC (an umlaut is one code point).
- Apostrophe, if ever needed (`geht's`), is the ASCII `'`. No German quotation marks are
  needed: the English examples contain none.
- Comma rules of standard German: comma before subordinate clauses and infinitive groups
  where required (`Ich glaube, dass …`).
- No double spaces, no leading or trailing spaces, no invisible or bidi characters.

## Concept choices (when the sense means this)

| Concept | Germany | Avoid | Note |
|---|---|---|---|
| mobile phone | Handy | Natel (CH), Mobiltelefon (stiff) | |
| email | E-Mail | Mail alone in meanings | |
| January | Januar | Jänner (AT) | |
| tomato / potato | Tomate / Kartoffel | Paradeiser / Erdapfel (AT) | |
| bike | Fahrrad | Velo (CH), Rad alone if ambiguous | |
| apartment | Wohnung | | |
| high school / school | Schule / Gymnasium by context | Matura (AT/CH) | |
| test at school | Prüfung / Test / Klassenarbeit | | pick by context |
| university | Universität / Uni (example) | | |
| weekend | Wochenende | | |

## False friends (choose by the English sense, not by the form)

Checked per row, not as a ban list or an automatic mapping; a pair that is not a real
trap for this sense is not reported as one. Typical traps:
actual / actually (eigentlich / tatsächlich, not `aktuell`), become (werden, not
`bekommen`), gift (Geschenk, not `Gift` poison), chef (Koch, `Chef` is boss), eventually
(schließlich / irgendwann, not `eventuell`), also (auch, German `also` = so/therefore),
sensible (vernünftig, not `sensibel`), sympathetic (mitfühlend / verständnisvoll, not
`sympathisch`), fabric (Stoff, not `Fabrik`), familiar (vertraut / bekannt, not
`familiär`), brave (mutig, not `brav`), bald (kahl, not `bald` soon), fast (schnell, not
`fast` almost), kind (freundlich / nett for the adjective; `Kind` is child), mist
(Nebel / Dunst, not `Mist`), rent (Miete, not `Rente` pension), billion (Milliarde,
`Billion` = 10^12), handy (praktisch, `Handy` is the phone), map (Karte, `Mappe` is a
folder). opinion → Meinung is listed in the brief but is not a false friend (no
look-alike German word); it is checked like any other row.
