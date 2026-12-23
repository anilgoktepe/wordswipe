# de-draft.1 — Phase 3C.1 targeted re-review (2026-12-23)

**This is an AI review, not a human review.** Reviewer: Claude Sonnet 5.5 in a
separate context (independent of the coordinator, Claude Opus 5.5, who wrote
and fixed the pack). No row was set to `reviewed` or `verified`; every row stays
`draft` with an empty `reviewer`. Human decisions go into `de-draft-1.csv`
(columns `humanDecision` … `humanNotes`), which this round did not fill.

Scope (57 unique rows, not the whole pack): the 53 active rows and the 4 pilot
rows that Phase 3B.2.4 had fixed. That phase's bulk re-check was not row by
row; this one was. The reviewer returned one line per row (senseId, lemma,
gloss, English example, German meaning, German example, decision, rationale),
and the coordinator checked the file by script before using it: 57 rows, 57
unique ids, the same id set as the input, the verbatim columns unchanged, a
valid decision on every row, a rationale that quotes that row's own words, and
a suggestion on every non-KEEP row.

**Result:** 44 KEEP · 9 MINOR · 2 FIX · 2 HUMAN_DECISION → **8 applied**,
**5 open human decisions** (s72, s247, s276, s293, s1035).

## Applied (8) — example sentences only, no meaning changed

| Row | Decision | New German example | Why |
|---|---|---|---|
| s222 ambition | FIX | Sein Ehrgeiz, Chirurg zu werden, ließ ihn während des sechsjährigen Medizinstudiums konzentriert bleiben. | 'sechs Jahre Medizinstudium hindurch' is not standard German (hindurch after a bare time phrase plus compound noun) and sounds like a calque of 'through six years of medical school'. 'Ehrgeiz' is a correct meaning for ambition. |
| s708 term | FIX (example only) | Das erste Halbjahr beginnt im Herbst, am ersten Montag im September. | 'Das Halbjahr im Herbst' is unnatural (German Halbjahre are numbered or named by winter/summer, and a Herbsthalbjahr does not start in September); Semester is the usual equivalent of a university/school term, as the pack already uses 'Semesters' in s265. Check wordsConflict against any existing Semester meaning. |
| s168 supply | MINOR | Während des Engpasses fiel es dem Unternehmen schwer, einen ausreichenden Vorrat an Teilen vorzuhalten. | 'Vorrat halten' is awkward; the collocation is 'einen Vorrat vorhalten' (or 'bevorraten'). Meaning Vorrat fits the gloss 'kept ready'. |
| s186 common | MINOR | Ein sehr häufiger Fehler ist es, vor dem Schließen eines Dokuments das Speichern zu vergessen. | 'Zu vergessen, die Arbeit zu speichern, … ist ein häufiger Fehler' stacks three infinitives before the verb and reads stilted; moving the subject to the end is more natural. 'häufig' is the right meaning. |
| s245 lucid | MINOR | Dank ihrer verständlichen Erklärung konnten alle die komplexe Theorie leicht nachvollziehen. | 'sie' in 'konnten alle sie leicht nachvollziehen' is ambiguous between Erklärung and Theorie; naming the theory removes this. Meaning 'verständlich' is fine and avoids clash with klar. |
| s738 individual | MINOR | Der Lehrer gab jedem Schüler nach der Prüfung eine individuelle Rückmeldung. | 'individuelles Feedback' without article reads like a loanword string; 'eine individuelle Rückmeldung' is the native, style-guide-preferred wording while keeping individuell. |
| s796 apply | MINOR | Studenten können sich vor März für das Stipendium bewerben, indem sie das Onlineformular ausfüllen. | The current 'über das Onlineformular' drops 'by filling out'; an indem-clause keeps it faithful. 'sich bewerben' is the right meaning. |
| s1045 disagree | MINOR (pilot) | Mein Bruder und ich sind freitagabends oft unterschiedlicher Meinung darüber, welchen Film wir sehen. | 'am Freitagabend' with 'oft' reads like one specific evening, whereas 'on Friday nights' is habitual: freitagabends fixes this; 'sehen' is the neutral standard over regional 'schauen'. Meaning 'anderer Meinung sein' is correct. |

s222 and s186 use the coordinator's wording, not the reviewer's (same fix:
"ließ ihn … konzentriert bleiben"; subject moved to the front). s708 keeps the
meaning `Halbjahr`: the reviewer proposed `Semester`, but that is already
s500's meaning, and two senses with one meaning cannot share a quiz. The
active rows are logged in `content/packs/de/changes.csv` (`de-draft.1`); s1045
is a pilot row (`content/staging/pilot-001/de.csv`, note on the row).

**Independent re-check of the 8 changes:** the same reviewer re-read each new
sentence row by row: **8 KEEP**, no new issue (also checked by script: 8 rows,
the same ids, the new sentences verbatim).

## For a human (5)

| Row | Current meaning | Question |
|---|---|---|
| s72 happy | glücklich | Reviewer (MINOR): `froh` fits 'pleased and glad about news' better; current is acceptable. Not applied: a meaning change, and glücklich is a correct, common rendering. |
| s247 intricate | filigran | HUMAN_DECISION: idiomatic for a mechanism or pattern, wrong for an intricate plot or rules. Alternatives: kunstvoll / feingliedrig / verwickelt. |
| s276 pervasive | weit verbreitet | Reviewer (MINOR): `allgegenwärtig` is closer to 'pervasive'. Not applied: already s257's meaning (quiz conflict). |
| s293 grandiose | überzogen | Reviewer (MINOR): `hochfliegend` is the standard collocation for grandiose plans. Not applied: narrower, and a meaning change. |
| s1035 recruit | einstellen | HUMAN_DECISION (pilot row): einstellen = hire; anwerben / Mitarbeiter gewinnen are closer to 'find people to join'. |

## Rows the brief named

- **s222 ambition:** FIX, applied (see above).
- **s247 intricate:** HUMAN_DECISION (see above).
- **s654 town → Kleinstadt:** KEEP. Kleinstadt is the specific word for town
  (Stadt would clash with city); "überschaubar" avoids the absurd "eine
  Kleinstadt ist klein".
- **s708 term:** FIX, applied as an example change; meaning kept (see above).
- **s718 care → Wert legen:** KEEP. "Wert legen auf" is the idiomatic
  equivalent of "care about" in the "feel something is important" sense.

## All 57 rows

| Row | Meaning | Decision | Rationale (reviewer) |
|---|---|---|---|
| s67 speak | sprechen | KEEP | Man + 'jahrelange Übung' is idiomatic, 'fließend zu sprechen' carries the verb sprechen, infinitive comma is correct. |
| s72 happy | glücklich | MINOR | For 'pleased and glad about news' froh fits better than the stronger glücklich (deep happiness); 'froh zu hören' mirrors 'happy to hear'. Current version is acceptable. |
| s119 connect | verbinden | KEEP | 'Verbinde dein Handy über dieses Kabel mit dem Lautsprecher' is a natural imperative with du, correct accusative/dative, and Handy is the Germany form per style guide. |
| s120 discover | entdecken | KEEP | 'entdeckte, dass die Bibliothek das Buch hatte' keeps the find-out sense with a correct dass-clause; 'freute sich riesig' is a faithful rendering of 'thrilled'. |
| s151 creative | kreativ | KEEP | 'kreative Möglichkeit' with correct adjective ending; 'mit wenig Geld gestalten' renders 'tight budget' naturally and 'gestalten' fits decorate. |
| s168 supply | Vorrat | MINOR | 'Vorrat halten' is awkward; the collocation is 'einen Vorrat vorhalten' (or 'bevorraten'). Meaning Vorrat fits the gloss 'kept ready'. |
| s185 different | anders | KEEP | 'anders … als' works for 'different from'; Kleinstadt auf dem Land correctly renders 'small rural town' and the comma before the 'als'-infinitive group is correct. |
| s186 common | häufig | MINOR | 'Zu vergessen, die Arbeit zu speichern, … ist ein häufiger Fehler' stacks three infinitives before the verb and reads stilted; moving the subject to the end is more natural. 'häufig' is the right meaning. |
| s189 popular | beliebt | KEEP | 'beliebt' is the standard word; 'vorgestellt worden war' correctly uses Plusquamperfekt Passiv after 'nachdem', Gastronomiezeitschrift is a plausible 'food magazine'. |
| s204 meticulous | akribisch | KEEP | 'akribisch' is exactly the adverbial form of meticulous; 'prüfte akribisch jedes Detail, bevor er … einreichte' is tight, correct and faithful. |
| s222 ambition | Ehrgeiz | FIX | 'sechs Jahre Medizinstudium hindurch' is not standard German (hindurch after a bare time phrase plus compound noun) and sounds like a calque of 'through six years of medical school'. 'Ehrgeiz' is a correct meaning for ambition. |
| s245 lucid | verständlich | MINOR | 'sie' in 'konnten alle sie leicht nachvollziehen' is ambiguous between Erklärung and Theorie; naming the theory removes this. Meaning 'verständlich' is fine and avoids clash with klar. |
| s246 daunting | einschüchternd | KEEP | 'einschüchternd' matches 'worried that something is too hard' well enough in an 'allein in ein fremdes Land ziehen' context; infinitive-group subject and 'sich … anfühlen' are natural. |
| s247 intricate | filigran | HUMAN_DECISION | 'filigraner Mechanismus' with Uhr is idiomatic German and matches 'many small parts', but filigran stresses delicacy/finesse and would be wrong for an intricate plot or rules (verwickelt). An editor should decide whether the one-word meaning is acceptable for the broader sense; example itself is correct. |
| s261 benevolent | wohltätig | KEEP | 'wohltätiger Spender' with Stipendien for fifty students fits 'kind and wanting to help' via the donor context and avoids the condescending 'wohlwollend'; 'einkommensschwach' is the right term for low-income. |
| s265 eminent | renommiert | KEEP | 'renommiert' covers famous and respected; 'lud einen renommierten Historiker ein, die Eröffnungsvorlesung des Semesters zu halten' is grammatical, with 'term' correctly rendered as Semester at a university. |
| s274 nonchalant | unbekümmert | KEEP | 'unbekümmert' captures not worrying, and 'wirkte … völlig unbekümmert, obwohl sehr viel auf dem Spiel stand' is a natural idiomatic rendering of 'stakes were very high'. |
| s276 pervasive | weit verbreitet | MINOR | 'weit verbreitet' = widespread, losing 'through every part'; allgegenwärtig is closer to pervasive. The example also drops 'has become' (ist geworden). |
| s277 quintessential | klassisch | KEEP | 'das klassische Wohlfühlessen' is natural for 'quintessential comfort food' and 'klassisch' avoids a clash with typisch; 'warme Schüssel Suppe … an einem kalten Tag' is faithful. |
| s293 grandiose | überzogen | MINOR | 'überzogene Pläne' reads as 'excessive'; 'hochfliegende Pläne' is the standard collocation for grandiose, overambitious plans and fits the gloss 'too big or ambitious'. |
| s318 theory | Theorie | KEEP | 'Theorie darüber, warum Pflanzen im Sonnenlicht schneller wachsen' is correct and the Wissenschaftlerin (she) keeps gender; 'prüfte' renders 'tested' appropriately for a theory. |
| s324 stress | Stress | KEEP | 'weniger Stress hatte, nachdem sie angefangen hatte, täglich zu meditieren' preserves 'after' and correct Plusquamperfekt; Stress is standard German and the example uses it. |
| s347 destination | Reiseziel | KEEP | 'Reiseziel' is the exact word for destination; 'endgültiges Reiseziel … kleines Dorf hoch in den Bergen' is grammatical and faithful to 'final destination'. |
| s350 reservation | Reservierung | KEEP | 'Reservierung für vier Personen' is idiomatic, 'rief im Restaurant an' correct, and 'für Samstagabend' compactly covers 'on Saturday evening'; 'table' is implied. |
| s379 barren | karg | KEEP | 'karg' fits barren land with 'Hunderte von Meilen weit fast nichts wuchs' (miles kept per style); 'Entdecker' is right for explorers. |
| s405 species | Art | KEEP | 'Art' is the standard biology term and the example disambiguates it through 'Vogelarten'; 'ziehen im Herbst fort' is acceptable for migrating birds. |
| s483 ashamed | beschämt | KEEP | 'beschämt' matches ashamed/embarrassed; 'laut geworden war' is the natural idiom for raising one's voice and Plusquamperfekt after 'nachdem' is correct. |
| s524 quickly | schnell | KEEP | 'erledigte … schnell ihre Hausaufgaben' is natural with schnell in the middle field; 'sah dann fern' correctly uses the separable verb. |
| s537 increasingly | zunehmend | KEEP | 'zunehmend üblich' maps 'increasingly common' directly; 'Online-Lehre an Universitäten weltweit' is correct and hyphenation of Online- is Duden-compliant. |
| s544 advanced | fortgeschritten | KEEP | 'fortgeschrittene Schüler' with correct adjective ending; 'richtet sich an … die Grundlagen schon beherrschen' is natural course-description German. |
| s548 discuss | besprechen | KEEP | 'besprechen' fits discuss with the team (not an argument) and 'vor unserem nächsten Treffen' is natural; verb-final order is correct. |
| s654 town | Kleinstadt | KEEP | Kleinstadt is the right specific word for town (not Stadt, which would clash with city); 'überschaubar' avoids the absurd 'Kleinstadt ist klein' and is idiomatic for small towns, so the slight shift from 'small' is acceptable. |
| s655 minute | Minute | KEEP | 'Bitte warte eine Minute, bis ich … abgeschickt habe' is natural du-imperative with correct Perfekt in the 'bis' clause. |
| s695 together | zusammen | KEEP | 'aß … jeden Abend zusammen zu Abend' is grammatical (separable 'zu Abend essen') and keeps 'zusammen'; 'In den Ferien' fits 'during the holidays'. |
| s701 actually | tatsächlich | KEEP | 'tatsächlich sehr spannend' correctly renders the contrastive actually (not aktuell); 'wäre langweilig' Konjunktiv II is right for 'thought it would be'. |
| s708 term | Halbjahr | FIX | 'Das Halbjahr im Herbst' is unnatural (German Halbjahre are numbered or named by winter/summer, and a Herbsthalbjahr does not start in September); Semester is the usual equivalent of a university/school term, as the pack already uses 'Semesters' in s265. Check wordsConflict against any existing Semester meaning. |
| s718 care | Wert legen | KEEP | 'Wert legen' (auf) is the idiomatic equivalent of 'care about' in the 'feel something is important' sense, and 'Ich lege Wert darauf, genug Ruhe zu bekommen' is natural with the correct darauf-infinitive structure; it is not sich kümmern or sich sorgen. |
| s720 level | Niveau | KEEP | 'Schüler auf mittlerem Niveau' correctly renders 'intermediate level' and Niveau is the usual word for a skill stage. |
| s737 major | bedeutend | KEEP | 'bedeutende Entscheidung' fits major (very important), 'traf' is the right light verb, and 'auf den europäischen Markt zu expandieren' is correct. |
| s738 individual | individuell | MINOR | 'individuelles Feedback' without article reads like a loanword string; 'eine individuelle Rückmeldung' is the native, style-guide-preferred wording while keeping individuell. |
| s755 raise | anheben | KEEP | 'Löhne … anzuheben' is standard for wages (e.g. Mindestlohn anheben) and 'Beschäftigten mit Stundenlohn' faithfully renders 'hourly workers'. |
| s763 claim | behaupten | KEEP | 'behaupten, dass … steigern kann' keeps the unproven-claim sense and the dass-clause is correct; 'auf natürliche Weise' is natural for 'naturally'. |
| s765 value | Wert | KEEP | 'Der Wert des Erlernens einer zweiten Sprache' has correct genitives; 'geht weit über die bloße Verständigung hinaus' is idiomatic for 'goes far beyond simple communication'. |
| s772 join | sich anschließen | KEEP | 'sich dem Yogakurs anzuschließen' is correct dative with sich anschließen and understandable for joining a class, though 'mitmachen' would be more colloquial; the nervous-but-decided structure is faithful. |
| s794 focus | sich konzentrieren | KEEP | 'sich auf die Behebung von Fehlern zu konzentrieren, bevor es neue Funktionen veröffentlicht' has correct reflexive + auf, and 'es' correctly refers to das Entwicklungsteam. |
| s796 apply | sich bewerben | MINOR | The current 'über das Onlineformular' drops 'by filling out'; an indem-clause keeps it faithful. 'sich bewerben' is the right meaning. |
| s802 evidence | Beweis | KEEP | 'neue Beweise dafür, dass der Mann unschuldig war' is the natural police-context rendering; Beweis slightly stronger than evidence but is the standard dictionary equivalent. |
| s816 field | Feld | KEEP | 'auf dem Feld' (place, Dativ) is correct for crop land; 'ab Sonnenaufgang … bis die Nachmittagssonne zu stark wurde' is faithful and natural. |
| s828 practice | üben | KEEP | 'Sie übt jeden Abend mit ihrem Nachbarn, Englisch zu sprechen' uses üben + infinitive group correctly with the right case for Nachbarn (masculine generic). |
| s890 recognize | erkennen | KEEP | 'erkannte ihren alten Lehrer sofort, sogar nach zwanzig Jahren' keeps the recognise sense; the word order and Akkusativ are correct. |
| s894 anyway | wie auch immer | KEEP | 'Wie auch immer, was hast du am Wochenende vor?' is a common topic-change opener in Germany (jedenfalls would be an alternative) and 'etwas vorhaben' correctly renders 'plans'. |
| s900 indeed | in der Tat | KEEP | 'in der Tat' is a correct, somewhat formal equivalent for indeed and fits the academic 'Ergebnisse der Studie … Hypothese'; 'wie erwartet' is placed correctly. |
| s918 yesterday | gestern | KEEP | 'traf sich gestern mit ihrem besten Freund auf einen Kaffee' is idiomatic Perfekt/Präteritum mix-free (Präteritum narrative) and 'unterhielten sich stundenlang' is natural; masculine generic for best friend per style. |
| s1004 lie | lügen | KEEP | 'belog seinen Lehrer darüber, warum …' is grammatical (belügen + Akkusativ + darüber-clause) and fixes the earlier anlügen error; meaning 'lügen' fits. |
| s1018 volume | Lautstärke | KEEP | 'dreh die Lautstärke am Fernseher runter' is the natural colloquial collocation and removes the tautology; 'weil das Baby schläft' is faithful. |
| s1035 recruit | einstellen | HUMAN_DECISION | 'stellt … zwei neue Kellner ein' is natural but einstellen means hire, not 'find people to join' (anwerben/gewinnen); an editor should decide whether the recruit sense is better taught by einstellen or a more specific verb. Example is grammatical. |
| s1045 disagree | anderer Meinung sein | MINOR | 'am Freitagabend' with 'oft' reads like one specific evening, whereas 'on Friday nights' is habitual: freitagabends fixes this; 'sehen' is the neutral standard over regional 'schauen'. Meaning 'anderer Meinung sein' is correct. |
