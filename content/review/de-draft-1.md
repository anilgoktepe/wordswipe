# Human review sheet — German (de) pack `de-draft.1`, core 3

Generated in Phase 3B.2.4 + 3C.1 re-review (2026-12-23) from `content/packs/de/senses.csv` by `npm run pack:batch -- sheet`. **No row has human review.** Every meaning and example translation was AI-written in batches from the English sense only and independently AI-reviewed; every changed row was AI re-checked after the fix (still not human review). This sheet changes nothing by itself: decisions are copied into the pack by hand, and a row becomes `reviewed` only with a real reviewer's name (AI names are refused by `pack:validate`).

Standard: see [`de-style.md`](de-style.md).

## Priorities

| Priority | Rows | What to check |
|---|---|---|
| 1-fixed | 53 | Changed by the coordinator after the AI review: confirm the new value |
| 2-open | 45 | AI review MINOR kept, or an open question: decide |
| 3-shared-meaning | 40 | Meaning shared with another sense (quiz keeps them apart): is a more specific word better? |
| 4-false-friend | 9 | English–German false-friend risk, checked by generator and reviewer |
| 5-routine | 853 | Spot-check |

AI review verdicts (whole pack, before fixes): ok 940, minor 51, fix 9, reject 0.

## Rows in priority 1–2

| priority | senseId | word | meaning | example translation | AI issue / open question |
|---|---|---|---|---|---|
| 1-fixed | s67 | speak | sprechen | Man braucht jahrelange Übung, um eine Fremdsprache fließend zu sprechen. | 'Es braucht Jahre an Übung' is a calque of 'It takes years of practice'. |
| 1-fixed | s72 | happy | glücklich | Sie war glücklich, als sie hörte, dass alle ihre Freunde die Prüfung bestanden hatten. | 'glücklich zu hören' is a calque of 'happy to hear'; keeps the taught word.; open question: happy: reviewer prefers "froh" (pleased and glad) over "glücklich"; kept glücklich as the core learner meaning (example would lose the taught word) — decide |
| 1-fixed | s119 | connect | verbinden | Verbinde dein Handy über dieses Kabel mit dem Lautsprecher. | Two 'mit' phrases in a row; the cable could read as the object. |
| 1-fixed | s120 | discover | entdecken | Sie freute sich riesig, als sie entdeckte, dass die Bibliothek das Buch hatte, das sie wollte. | 'sich freuen zu entdecken' is awkward German. |
| 1-fixed | s151 | creative | kreativ | Sie fand eine kreative Möglichkeit, ihre kleine Wohnung mit wenig Geld zu gestalten. | 'decorate' became 'einrichten' (furnish), which shifts the meaning. |
| 1-fixed | s168 | supply | Vorrat | Während des Engpasses fiel es dem Unternehmen schwer, einen ausreichenden Vorrat an Teilen vorzuhalten. | 'Ersatzteile' (spare parts) adds meaning; the English says 'parts'. |
| 1-fixed | s185 | different | anders | In einer großen Stadt zu leben ist ganz anders, als in einer Kleinstadt auf dem Land aufzuwachsen. | 'rural town' was translated as 'Dorf' (village); town is not village. |
| 1-fixed | s186 | common | häufig | Ein sehr häufiger Fehler ist es, vor dem Schließen eines Dokuments das Speichern zu vergessen. | 'Vor dem Schließen ... zu vergessen' is heavy and the order is unclear. |
| 1-fixed | s189 | popular | beliebt | Das Restaurant wurde sehr beliebt, nachdem es in einer bekannten Gastronomiezeitschrift vorgestellt worden war. | Unnecessary English loanword 'Food-Zeitschrift'. |
| 1-fixed | s204 | meticulous | akribisch | Er prüfte akribisch jedes Detail, bevor er den Abschlussbericht einreichte. | 'akribisch darin' is stilted; adverb use is more natural. |
| 1-fixed | s222 | ambition | Ehrgeiz | Sein Ehrgeiz, Chirurg zu werden, ließ ihn während des sechsjährigen Medizinstudiums konzentriert bleiben. | 'sechs Jahre Medizinstudium lang' is clumsy. |
| 1-fixed | s245 | lucid | verständlich | Dank ihrer verständlichen Erklärung konnten alle die komplexe Theorie leicht nachvollziehen. | 'klar' is generic and collides with 'clear'; lucid = clearly expressed. Example then: Dank ihrer verständlichen Erklärung der komplexen Theorie konnten alle sie leicht nachvollziehen. Human decision. |
| 1-fixed | s246 | daunting | einschüchternd | Zum ersten Mal allein in ein fremdes Land zu ziehen, kann sich äußerst einschüchternd anfühlen. | daunting = intimidating; 'entmutigend' means discouraging. Example: ...kann sich äußerst einschüchternd anfühlen. |
| 1-fixed | s247 | intricate | filigran | Die Uhr hat einen filigranen Mechanismus mit Dutzenden winziger beweglicher Teile. | 'komplex' collides with 'complex'; intricate = fine detail. Example: Die Uhr hat einen filigranen Mechanismus mit Dutzenden winziger beweglicher Teile.; open question: intricate: "filigran" fits the clock mechanism but stresses delicacy (wrong for an intricate plot); alternatives kunstvoll / feingliedrig — Phase 3C.1 reviewer: HUMAN_DECISION |
| 1-fixed | s261 | benevolent | wohltätig | Der wohltätige Spender finanzierte Stipendien für fünfzig Studenten aus einkommensschwachen Familien. | 'wohlwollend' means favourably inclined (condescending); benevolent donor = wohltätig. Example: Der wohltätige Spender finanzierte Stipendien für fünfzig Studierende aus einkommensschwachen Familien. |
| 1-fixed | s265 | eminent | renommiert | Die Universität lud einen renommierten Historiker ein, die Eröffnungsvorlesung des Semesters zu halten. | 'angesehen' lacks 'eminent' (famous); Example: ...lud einen renommierten Historiker ein, die Eröffnungsvorlesung des Semesters zu halten. |
| 1-fixed | s274 | nonchalant | unbekümmert | Er wirkte beim Vorstellungsgespräch völlig unbekümmert, obwohl sehr viel auf dem Spiel stand. | 'unbekümmert wegen' is an unidiomatic collocation. |
| 1-fixed | s276 | pervasive | weit verbreitet | Die Nutzung sozialer Medien ist so weit verbreitet, dass viele Menschen jede Stunde einen Blick darauf werfen. | 'nachsehen' without object loses 'check it'.; open question: pervasive: "weit verbreitet" = widespread; reviewer prefers "allgegenwärtig", which is already s257 ubiquitous (conflict) — decide |
| 1-fixed | s277 | quintessential | klassisch | Eine warme Schüssel Suppe ist das klassische Wohlfühlessen an einem kalten Tag. | 'typisch' collides with 'typical' and loses 'most typical'. Example: Eine warme Schüssel Suppe ist das klassische Wohlfühlessen an einem kalten Tag. Human decision. |
| 1-fixed | s293 | grandiose | überzogen | Seine überzogenen Pläne für die Umgestaltung der Stadt wurden als unrealistisch und zu teuer abgetan. | 'größenwahnsinnig' (megalomaniac) is stronger than 'too ambitious to be realistic'; acceptable colloquially. Example: Seine überzogenen Pläne für die Umgestaltung der Stadt wurden als unrealistisch und zu teuer abgetan. Human decision.; open question: grandiose: "überzogen" reads as excessive; reviewer suggests "hochfliegend" (plans) — narrower; decide |
| 1-fixed | s318 | theory | Theorie | Die Wissenschaftlerin prüfte ihre Theorie darüber, warum Pflanzen im Sonnenlicht schneller wachsen. | 'Theorie, warum' is awkward. |
| 1-fixed | s324 | stress | Stress | Sie bemerkte, dass sie deutlich weniger Stress hatte, nachdem sie angefangen hatte, täglich zu meditieren. | 'seit' changes 'after she started' to 'since'; 'Stresslevel' is an unnecessary Anglicism. |
| 1-fixed | s347 | destination | Reiseziel | Ihr endgültiges Reiseziel war ein kleines Dorf hoch in den Bergen. | RECHECK: the coordinator's wording 'Das endgültige Ziel ihrer Reise' is acceptable, but this phrase keeps the taught word 'Reiseziel' and is a fixed collocation. |
| 1-fixed | s350 | reservation | Reservierung | Er rief im Restaurant an, um für Samstagabend eine Reservierung für vier Personen zu machen. | 'Reservierung vorzunehmen' is stiff, and 'für' is repeated three times. |
| 1-fixed | s379 | barren | karg | Die Entdecker durchquerten eine karge Wüste, in der Hunderte von Meilen weit fast nichts wuchs. | 'Forscher' means researchers; explorers = Entdecker. |
| 1-fixed | s405 | species | Art | Viele Vogelarten ziehen im Herbst fort. | 'in den Süden' is added; the English gives no direction. |
| 1-fixed | s483 | ashamed | beschämt | Er war beschämt, nachdem er seinem Kollegen gegenüber laut geworden war. | 'raised his voice' became 'angeschrien' (shouted at), which is stronger. |
| 1-fixed | s524 | quickly | schnell | Sie erledigte vor dem Abendessen schnell ihre Hausaufgaben und sah dann fern. | 'finished her homework' is lost with 'machte'; 'erledigte' keeps the completion. |
| 1-fixed | s537 | increasingly | zunehmend | Die Online-Lehre wird an Universitäten weltweit zunehmend üblich. | 'Onlinelernen' is an unusual coinage and education is not learning; 'Online-Lehre' is the usual term. |
| 1-fixed | s544 | advanced | fortgeschritten | Dieser Kurs richtet sich an fortgeschrittene Schüler, die die Grundlagen schon beherrschen. | 'Lernende' is a gender-neutral form; the style sheet requires the masculine generic. |
| 1-fixed | s548 | discuss | besprechen | Wir müssen dieses Projekt vor unserem nächsten Treffen mit dem Team besprechen. | 'Besprechung ... besprechen' is repetitive; the English says meeting. |
| 1-fixed | s654 | town | Kleinstadt | Unsere Kleinstadt ist überschaubar, hat aber einen schönen Park und einen Markt. | 'Kleinstadt ist klein' is redundant. |
| 1-fixed | s655 | minute | Minute | Bitte warte eine Minute, bis ich diese Nachricht abgeschickt habe. | 'finish sending' became 'fertig schreibe', which shifts the meaning from sending to writing. |
| 1-fixed | s695 | together | zusammen | In den Ferien aß die ganze Familie jeden Abend zusammen zu Abend. | 'dinner' is lost. |
| 1-fixed | s701 | actually | tatsächlich | Ich dachte, der Film wäre langweilig, aber er war tatsächlich sehr spannend. | 'würde langweilig sein' is clumsy; use 'wäre'. |
| 1-fixed | s708 | term | Halbjahr | Das erste Halbjahr beginnt im Herbst, am ersten Montag im September. | 'Herbsthalbjahr' is not a German word. |
| 1-fixed | s718 | care | Wert legen | Ich lege Wert darauf, genug Ruhe zu bekommen, um gesund zu bleiben und mich energiegeladen zu fühlen. | 'achten' means to pay attention or heed, not to care. Example: Ich lege Wert darauf, genug Ruhe zu bekommen, um gesund zu bleiben und mich energiegeladen zu fühlen. Human decision. |
| 1-fixed | s720 | level | Niveau | Schüler auf mittlerem Niveau können einfache Sätze gut lesen und schreiben. | 'Lernende' is a gender-neutral form; the style sheet requires the masculine generic. |
| 1-fixed | s737 | major | bedeutend | Das Unternehmen traf eine bedeutende Entscheidung, auf den europäischen Markt zu expandieren. | English 'a major decision' became definite 'die bedeutende Entscheidung'. |
| 1-fixed | s738 | individual | individuell | Der Lehrer gab jedem Schüler nach der Prüfung eine individuelle Rückmeldung. | 'Die Lehrerin' is feminine, but the English teacher has no gender cue; use the masculine generic. |
| 1-fixed | s755 | raise | anheben | Das Unternehmen beschloss, die Löhne aller Beschäftigten mit Stundenlohn anzuheben. | 'Stundenkräfte' is unidiomatic. |
| 1-fixed | s763 | claim | behaupten | Wissenschaftler behaupten, dass dieses Nahrungsergänzungsmittel das Energieniveau des Körpers auf natürliche Weise steigern kann. | 'Energiehaushalt' means energy balance, not energy levels. |
| 1-fixed | s765 | value | Wert | Der Wert des Erlernens einer zweiten Sprache geht weit über die bloße Verständigung hinaus. | 'learning' is lost. |
| 1-fixed | s772 | join | sich anschließen | Sie war nervös, beschloss aber, sich dem Yogakurs in ihrem Fitnessstudio anzuschließen. | 'einem Kurs beitreten' is unnatural; 'beitreten' fits clubs. Example: Sie war nervös, beschloss aber, sich dem Yogakurs in ihrem Fitnessstudio anzuschließen. Human decision. |
| 1-fixed | s794 | focus | sich konzentrieren | Das Entwicklungsteam beschloss, sich auf die Behebung von Fehlern zu konzentrieren, bevor es neue Funktionen veröffentlicht. | The English subject is active (the team releases); the German passive 'erscheinen' loses that. |
| 1-fixed | s796 | apply | sich bewerben | Studenten können sich vor März für das Stipendium bewerben, indem sie das Onlineformular ausfüllen. | 'before March' became 'bis März', which is ambiguous. |
| 1-fixed | s802 | evidence | Beweis | Die Polizei fand neue Beweise dafür, dass der Mann unschuldig war. | 'evidence' is uncountable; 'einen neuen Beweis' implies a single proof. |
| 1-fixed | s816 | field | Feld | Die Bauern arbeiteten ab Sonnenaufgang auf dem Feld, bis die Nachmittagssonne zu stark wurde. | 'bis zum Nachmittag ... bis die Sonne' doubles the end point and is clumsy. |
| 1-fixed | s828 | practice | üben | Sie übt jeden Abend mit ihrem Nachbarn, Englisch zu sprechen. | 'ihrer Nachbarin' is feminine, but the English neighbor has no gender cue, so use the masculine generic. 'Englischsprechen' is also awkward. |
| 1-fixed | s890 | recognize | erkennen | Sie erkannte ihren alten Lehrer sofort, sogar nach zwanzig Jahren. | 'ihre alte Lehrerin' is feminine, but the English teacher has no gender cue; use the masculine generic. |
| 1-fixed | s894 | anyway | wie auch immer | Wie auch immer, was hast du am Wochenende vor? | 'jedenfalls' means at any rate, not a topic change, and 'Jedenfalls, was hast du…' is stilted. Example: Wie auch immer, was hast du am Wochenende vor? Human decision. |
| 1-fixed | s900 | indeed | in der Tat | Die Ergebnisse der Studie stützten die ursprüngliche Hypothese in der Tat, wie erwartet. | 'in der Tat wie erwartet' stacks two adverbials without a comma and reads awkwardly. |
| 1-fixed | s918 | yesterday | gestern | Sie traf sich gestern mit ihrem besten Freund auf einen Kaffee, und sie unterhielten sich stundenlang. | 'ihrer besten Freundin' is feminine, but the English friend has no gender cue; use the masculine generic. Consistent with s5. |
| 2-open | s17 | student | Schüler | Die Schülerin lernt jeden Abend fleißig, um sich auf ihre Prüfungen vorzubereiten. | open question: student: Schüler (school) vs Student (university) — which register should the core sense use? |
| 2-open | s65 | walk | spazieren gehen | Am Wochenende geht sie gern im Park in der Nähe ihres Hauses spazieren. | open question: walk: "spazieren gehen" fits the leisure example but is narrower than walk (gehen/zu Fuß gehen); confirm |
| 2-open | s66 | run | rennen | Er rennt jeden Morgen vor dem Frühstück gern durch den Park. | open question: run: rennen vs laufen — laufen is the everyday verb but also means walk; confirm choice |
| 2-open | s99 | gift | Geschenk | Er brachte seiner Freundin zum Geburtstag ein kleines Geschenk mit. | open question: gift = Geschenk (false-friend Gift = poison); example uses Freundin, which is ambiguous between girlfriend and female friend |
| 2-open | s100 | home | Zuhause | Ihr Zuhause ist eine kleine Wohnung in der Nähe des Parks. | open question: home: "Zuhause" (noun, capitalised) vs "Heim"/"Haus"; confirm the noun form |
| 2-open | s111 | manage | einteilen | Es ist schwer, sich die Zeit gut einzuteilen, wenn man viele Aufgaben hat. | open question: manage: "einteilen" fits the time example only; general sense is bewältigen/schaffen/leiten — confirm the narrow choice |
| 2-open | s126 | importance | Wichtigkeit | Der Lehrer erklärte die Wichtigkeit regelmäßigen Übens beim Sprachenlernen. | open question: importance: "Wichtigkeit" vs the more common "Bedeutung" (which risks a clash with meaning senses); confirm |
| 2-open | s172 | announce | bekannt geben | Der Direktor gab bekannt, dass das Büro im Frühling an einen neuen Standort umziehen würde. | open question: announce: separable "bekannt geben" (also spelled bekanntgeben); confirm the spelling variant |
| 2-open | s177 | positive | zuversichtlich | Sie versuchte, bei der Jobsuche zuversichtlich zu bleiben, auch nach mehreren Absagen. | 'zuversichtlich' also fits confident, hopeful and optimistic, so a quiz may be ambiguous. Alternative example: Sie versuchte, bei der Jobsuche positiv zu bleiben, auch nach mehreren Absagen. Human decision.; open question: confident: zuversichtlich (optimistic) vs selbstbewusst (self-assured) — which matches the example? |
| 2-open | s188 | specific | genau | Der Arzt bat sie, die genaue Stelle und die Stärke der Schmerzen zu beschreiben. | open question: exact: genau also serves s877; shared-meaning group accepted, confirm |
| 2-open | s206 | eloquent | eloquent | Sie hielt eine eloquente Rede, die viele Menschen im Publikum zu Tränen rührte. | open question: eloquent: kept as the cognate; confirm vs redegewandt |
| 2-open | s216 | elaborate | aufwendig | Der Architekt stellte einen aufwendigen Entwurf mit mehreren Ebenen und ungewöhnlichen Materialien vor. | open question: elaborate: "aufwendig" (also aufwändig, both standard); confirm spelling variant |
| 2-open | s254 | rigorous | streng | Die Bewerber durchliefen ein strenges Auswahlverfahren, bevor einer von ihnen eingestellt wurde. | 'streng' collides with 'strict'. Example: ...durchliefen ein rigoroses Auswahlverfahren, bevor einer von ihnen eingestellt wurde. Human decision.; open question: strict: streng kept against reviewer suggestion; confirm |
| 2-open | s259 | volatile | unbeständig | Die Anleger wurden nervös, als der Aktienmarkt in dieser Woche immer unbeständiger wurde. | open question: volatile: "unbeständig" vs the finance term "volatil"/"schwankend"; confirm |
| 2-open | s262 | candid | offen | Sie schätzte seine offene Einschätzung ihrer Arbeit, auch wenn manche Kommentare schwer zu hören waren. | open question: open (adjective): offen — confirm it fits the personality sense in the example |
| 2-open | s283 | wary | vorsichtig | Sie war vorsichtig damit, einen Vertrag zu unterschreiben, ohne vorher jede Klausel sorgfältig gelesen zu haben. | open question: wary: "vorsichtig" overlaps careful; misstrauisch is stronger — confirm |
| 2-open | s292 | fortuitous | zufällig | Zum Glück war sie zufällig genau zur richtigen Zeit am richtigen Ort. | 'zufällig' alone omits the 'lucky' part, and 'zufällig' collides with random/accidental; the example restores 'lucky'. Human decision.; open question: random: zufällig kept against reviewer suggestion; confirm |
| 2-open | s310 | nurse | Krankenpfleger | Der Krankenpfleger maß die ganze Nacht über stündlich den Blutdruck des Patienten. | open question: nurse: Krankenpfleger (masculine generic) vs Pflegekraft (neutral) — style policy decision |
| 2-open | s328 | anxious | nervös | Er war wegen der Präsentation nervös und übte sie am Abend zuvor mehrmals. | open question: nervous: nervös vs aufgeregt (excited-nervous) — confirm per example |
| 2-open | s345 | validate | bestätigen | Die klinische Studie sollte die Wirksamkeit der neuen Behandlung bestätigen. | open question: validate: "bestätigen" overlaps confirm; alternative "validieren" (technical) — confirm |
| 2-open | s354 | journey | Reise | Die lange Reise mit dem Auto gab ihnen viel Zeit, sich zu unterhalten und die Aussicht zu genießen. | open question: trip set (s354/s369/s399): Reise/Ausflug/Fahrt — confirm the three are distinguishable |
| 2-open | s369 | trip | Kurzreise | Sie machten eine Kurzreise aufs Land, um sich nach ein paar arbeitsreichen Wochen zu erholen. | open question: trip set (s354/s369/s399): Reise/Ausflug/Fahrt — confirm the three are distinguishable |
| 2-open | s399 | excursion | Ausflug | Das Hotel organisierte für alle interessierten Gäste einen Halbtagesausflug zu den antiken Ruinen. | open question: trip set (s354/s369/s399): Reise/Ausflug/Fahrt — confirm the three are distinguishable |
| 2-open | s422 | brush | putzen | Sie putzt sich jeden Morgen die Zähne. | open question: clean: putzen (everyday) vs reinigen/sauber machen — confirm |
| 2-open | s456 | adjust | anpassen | Du kannst die Einstellungen im Menü anpassen. | open question: adapt: anpassen also near s301 — confirm the two senses stay distinct |
| 2-open | s567 | first | erste | Das ist mein erster Besuch in dieser schönen historischen Stadt. | open question: meaning-form policy: inflected "erste" vs base "erster" — decide one policy for ordinals/superlatives |
| 2-open | s574 | last | letzte | Wir waren letzten Sommer in Paris und hatten dort eine tolle Zeit. | open question: meaning-form policy: "letzte" — see s567 |
| 2-open | s593 | interest | Interesse | Sie zeigte großes Interesse daran, malen zu lernen. | open question: again: wieder shared with s609 — confirm or split (erneut) |
| 2-open | s596 | next | nächste | Der nächste Zug in die Innenstadt kommt in fünf Minuten. | open question: meaning-form policy: "nächste" — see s567 |
| 2-open | s606 | around | umher | Sie blickte umher, konnte ihre Schlüssel aber nirgendwo im Haus finden. | open question: around: umher — confirm vs herum/ungefähr for the example sense |
| 2-open | s609 | again | wieder | Bitte lies die Anweisungen wieder durch, bevor du mit der Prüfung beginnst. | open question: again: wieder shared with s593 — confirm or split |
| 2-open | s616 | study | lernen | Ich muss für meine Prüfung am Ende dieser Woche lernen. | open question: learn: lernen vs erlernen (s668) — confirm the split |
| 2-open | s636 | second | zweite | Ihre Wohnung liegt im zweiten Stock des Gebäudes beim Park. | open question: second: "zweiter Stock" in the example follows US floor numbering; German counts from Erdgeschoss — rewrite or keep |
| 2-open | s668 | learn | erlernen | Es ist nie zu spät, eine neue Fähigkeit oder Sprache zu erlernen. | open question: learn: erlernen vs lernen (s616) — confirm the split |
| 2-open | s691 | main | wichtigste | Der wichtigste Gedanke des Textes wird im ersten Absatz klar erklärt. | open question: meaning-form policy: superlative "wichtigste" — see s567 |
| 2-open | s736 | able | imstande | Mit dieser Software bist du imstande, Fotos auf deinem Handy schnell zu bearbeiten. | 'imstande' is formal or literary. Example: Mit dieser Software bist du in der Lage, Fotos auf deinem Handy schnell zu bearbeiten. Human decision.; open question: able: imstande kept against reviewer suggestion (fähig); confirm |
| 2-open | s744 | special | besondere | Sie bereiteten ein besonderes Abendessen zum Hochzeitstag ihrer Eltern vor. | open question: meaning-form policy: "besondere" — see s567 |
| 2-open | s771 | top | beste | Der Reiseführer zeigte uns die besten Sehenswürdigkeiten, die man an einem Tag in der Stadt besuchen kann. | open question: meaning-form policy: superlative "beste" — see s567 |
| 2-open | s803 | mind | Kopf | Sie machte einen kurzen Spaziergang, um vor der wichtigen Präsentation den Kopf frei zu bekommen. | open question: mind: Kopf vs Geist — confirm per example |
| 2-open | s852 | front | vordere | Bitte benutzt die vordere Tür, denn die hintere ist abgeschlossen. | 'vordere Tür / hintere Tür' is stiff; the compounds are natural. The meaning field 'vordere' is an inflected form (human decision: a lemma form such as 'vorder' is odd, so keep it or write 'Vorder-').; open question: front: "vordere Tür" kept against reviewer suggestion; confirm |
| 2-open | s861 | tomorrow | morgen | Das Unternehmen wird seine Finanzergebnisse morgen früh auf einer Pressekonferenz bekannt geben. | open question: tomorrow: morgen vs noun Morgen (s40) — case-only pair; engine treats them as one meaning (conflict-safe), confirm acceptable |
| 2-open | s870 | skill | Kompetenz | Starke kommunikative Kompetenzen sind in jedem Berufsfeld für den Erfolg unerlässlich. | open question: competence: Kompetenz — confirm vs Fähigkeit |
| 2-open | s923 | extra | besonders | Bitte sei besonders vorsichtig, wenn du das Glasgeschirr trägst. | 'besonders' is the third sense with this word (s532, s783, s923); 'extra vorsichtig' is natural German and keeps the senses apart. Example: Bitte sei extra vorsichtig, wenn du das Glasgeschirr trägst. Optional; human decision.; open question: especially: besonders shared with s532/s783; kept against reviewer suggestion; confirm |
| 2-open | s935 | medical | ärztlich | Sie muss ein ärztliches Attest vorlegen, bevor sie nach der Operation wieder arbeiten kann. | 'ärztlich' means by a doctor, which is narrower than the gloss ('relating to doctors and health care'). Example: Sie muss ein medizinisches Attest vorlegen, bevor sie nach der Operation wieder arbeiten kann. Human decision.; open question: medical: ärztlich kept against reviewer suggestion (medizinisch); confirm |
| 2-open | s993 | drug | Arzneimittel | Das neue Arzneimittel verringerte Entzündungen deutlich und verbesserte die Lebensqualität der Patienten. | open question: medicine: Arzneimittel vs s373 Medikament — near-synonyms, confirm learners can tell them apart |

## Shared meanings (22 groups)

The quiz and Word Match never put two senses of one group in the same question or round; a more specific word removes the restriction.

| meaning | senses |
|---|---|
| essen | s18, s62 |
| straße | s27, s848 |
| land | s29, s801 |
| morgen | s40, s861 |
| zahl | s46, s917 |
| glücklich | s72, s522 |
| groß | s76, s626 |
| klein | s77, s589 |
| schnell | s82, s524 |
| problem | s98, s630 |
| erreichen | s106, s733 |
| wissen | s130, s554 |
| genau | s188, s877 |
| grundlegend | s214, s869 |
| tragen | s425, s674 |
| bringen | s516, s561 |
| besonders | s532, s783, s923 |
| direkt | s539, s925 |
| richtig | s571, s994 |
| sicher | s680, s934 |
| kurz | s685, s979 |
| funktion | s839, s997 |

## Staged pilot-001 (50 rows, not in the pack)

Written and reviewed the same way; staged only, not promoted. The batch sheet [`pilot-001.md`](pilot-001.md) shows every de value; these rows carry an AI-review note or an open question:

| senseId | word | meaning | example translation | note |
|---|---|---|---|---|
| s1004 | lie | lügen | Er belog seinen Lehrer darüber, warum seine Hausaufgaben zu spät waren. | AI review (FIX): "anlügen, warum" is ungrammatical; example rewritten with belügen … darüber, warum |
| s1007 | advance | Fortschritte machen | Ihr Englisch hat schnell Fortschritte gemacht, seit sie jeden Tag liest. | open question: "Fortschritte machen" kept (natural in the example); reviewer proposed "vorankommen" to stay clear of core s171 Fortschritt |
| s1018 | volume | Lautstärke | Bitte dreh die Lautstärke am Fernseher runter, weil das Baby schläft. | AI review (MINOR): "Lautstärke leiser stellen" is tautological; example now "die Lautstärke runterdrehen" |
| s1035 | recruit | einstellen | Das Café stellt für die arbeitsreiche Sommersaison zwei neue Kellner ein. | AI review (MINOR): "geschäftige Sommersaison" is a calque; now "arbeitsreiche"; Phase 3C.1 AI re-review: HUMAN_DECISION einstellen (hire) vs anwerben / Mitarbeiter gewinnen for "recruit" |
| s1044 | embarrass | blamieren | Mein Vater hat mich vor meinen Freunden blamiert, indem er laut gesungen hat. | open question: "blamieren" is stronger than embarrass; alternative "in Verlegenheit bringen" |
| s1045 | disagree | anderer Meinung sein | Mein Bruder und ich sind freitagabends oft unterschiedlicher Meinung darüber, welchen Film wir sehen. | AI review (MINOR): two subjects; example now "unterschiedlicher Meinung"; Phase 3C.1 AI re-review (MINOR): habitual "on Friday nights" → freitagabends |
| s1049 | guideline | Hinweis | Die Schule schickte den Eltern klare Hinweise dazu, was die Schüler auf den Ausflug mitbringen sollten. | open question: "Hinweis" is weak for guideline; alternative "Leitlinie" (core s750 is Richtlinie) |
