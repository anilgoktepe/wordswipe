# Human review sheet — French (fr) pack `fr-draft.0`, core 3

Generated in Phase 3B.2.3 (2026-12-22) from `content/packs/fr/senses.csv`. **No row has human review.** Every meaning and example translation was written by Claude Opus 5.5 in five batches of 200 in canonical core order, from the English sense only (no chain translation through another pack), and each batch was independently reviewed by Claude Sonnet 5.5 in a separate context; the coordinator (Claude Opus 5.5) applied fixes, and the same independent reviewer re-checked every changed row. This sheet changes nothing by itself: decisions are copied into the pack by hand, and a row becomes `reviewed` only with a real reviewer's name (AI names are refused by `pack:validate`).

Standard: France-centred standard French, see [`fr-style.md`](fr-style.md). The generator recorded no per-row confidence for fr, so there is no medium-confidence class.

## Priorities

| Priority | Rows | What to check |
|---|---|---|
| 1-fixed | 47 | Changed by the coordinator after the AI review: confirm the new value |
| 2-open | 23 | AI review MINOR kept, or an open question: decide |
| 3-shared-meaning | 37 | French meaning shared with another sense (quiz keeps them apart): is a more specific word better? |
| 4-false-friend | 15 | English–French false-friend risk, checked by generator and reviewer |
| 5-routine | 878 | Spot-check |

AI review verdicts (whole pack, before fixes): ok 938, minor 55, fix 7, reject 0.

## Rows in priority 1–2

| priority | senseId | word | meaning | example translation | AI issue / open question |
|---|---|---|---|---|---|
| 1-fixed | s18 | food | nourriture | La nourriture de ce restaurant était tellement délicieuse que nous avons commandé d'autres plats. | "recommandé" reads as "recommended" (false friend); "ordered extra" needs commander |
| 1-fixed | s28 | city | ville | Elle a déménagé dans une grande ville pour trouver de meilleures perspectives d'emploi après son diplôme. | "offres d'emploi" = job ads, narrower than "job opportunities" |
| 1-fixed | s95 | idea | idée | Elle a eu une idée géniale pour le nouveau projet scolaire, et tout le monde l'a adorée. | relative "que ... adorée" after "projet" attaches to the wrong noun |
| 1-fixed | s101 | decision | décision | Elle a pris la décision difficile de changer de carrière après dix ans dans la finance. | pre-posed "difficile" is stiff; style sheet itself uses "décision difficile" |
| 1-fixed | s153 | efficient | performant | Le nouveau logiciel a rendu l'équipe bien plus performante pour traiter les demandes des clients. | coordinator: efficace is kept for s941 effective; exampleTranslation source: review-fr-2026-12; |
| 1-fixed | s154 | successful | à succès | La start-up est devenue une entreprise à succès après avoir lancé son produit sur trois nouveaux marchés. | "a réussi" is the verb (succeeded), not the adjective taught; "réussi" for a company is also weak, consider meaning "à succès"; open question: à succès (adjective sense) vs réussi |
| 1-fixed | s172 | announce | annoncer | Le directeur a annoncé que les bureaux allaient déménager dans de nouveaux locaux au printemps. | "the office" singular and "location" rendered vaguely as "lieu" |
| 1-fixed | s241 | manipulate | manipuler | Elle s'est rendu compte que son collègue essayait de manipuler la situation pour lui voler le mérite de son travail. | "s'attribuer le mérite de son travail" is ambiguous (whose work); "lui" fixes who-did-what |
| 1-fixed | s253 | proximity | proximité | La proximité entre l'école et le parc en fait un choix apprécié des familles du quartier. | "proximité de l'école avec le parc" is awkward |
| 1-fixed | s262 | candid | franc | Elle a apprécié l'évaluation franche qu'il avait faite de son travail, même si certains commentaires étaient durs à entendre. | "son évaluation … son travail" ambiguous (his/her) |
| 1-fixed | s266 | fathom | saisir | Elle n'arrivait pas à saisir pourquoi quelqu'un quitterait un emploi aussi bien payé et aussi stable. | coordinator: concevoir is kept for s759 design; exampleTranslation source: review-fr-2026-12; |
| 1-fixed | s270 | judicious | judicieux | Il est judicieux qu'un responsable écoute attentivement avant de prendre toute décision importante concernant l'équipe. | "judicieux" normally qualifies choices, not people ("responsable judicieux" is stiff/dated); s279 "avisé" is the person word |
| 1-fixed | s274 | nonchalant | détaché | Il semblait complètement détaché face à l'entretien, alors que les enjeux étaient très importants. | "nonchalant" in French suggests laziness/indolence, English is calm and not caring; example: Il semblait complètement détaché face à l'entretien, alors que les enjeux étaient très importants. |
| 1-fixed | s276 | pervasive | généralisé | L'usage des réseaux sociaux est devenu si généralisé que beaucoup de gens les consultent toutes les heures. | "envahissant" = intrusive/overbearing (negative); pervasive = spread widely. Also keeps it distinct from s257 omniprésent |
| 1-fixed | s362 | excited | enthousiaste | Les enfants étaient si enthousiastes à l'idée de la sortie scolaire qu'ils n'ont pas pu dormir la veille. | "excité" is a false friend (agitated/sexual connotation); gloss is eager anticipation. Example then: Les enfants étaient si enthousiastes à l'idée de la sortie scolaire qu'ils n'ont pas pu dormir la veille. |
| 1-fixed | s367 | internet | internet | Elle a utilisé la connexion internet de l'hôtel pour consulter ses e-mails et réserver des billets pour le lendemain. | "l'internet de l'hôtel" is not natural French |
| 1-fixed | s379 | barren | aride | Les explorateurs ont traversé un désert aride où presque rien ne poussait sur des centaines de miles. | miles silently converted to kilometres (number/unit changed); "kilomètres" is acceptable if the pack policy is to localise units |
| 1-fixed | s398 | landmark | monument | L'ancienne cathédrale de la place centrale est le monument le plus reconnaissable de la région. | "grand-place" is regional (Belgium/North); use a neutral "place centrale" |
| 1-fixed | s439 | allergy | allergie | Elle a une allergie grave aux cacahuètes. | pre-posed "grave allergie" is stiff; "allergie grave" is the natural order |
| 1-fixed | s456 | adjust | ajuster | Vous pouvez ajuster les paramètres dans le menu. | coordinator: régler is kept for s615 set (alarm); exampleTranslation source: review-fr-2026-12; |
| 1-fixed | s457 | accomplish | accomplir | Elle a accompli tous ses objectifs avant la fin de l'année. | pluperfect "avait accompli" shifts the tense of the English simple past |
| 1-fixed | s519 | hungry | avoir faim | Les enfants avaient très faim après avoir joué dehors tout l'après-midi. | "affamé" = starving, too strong for plain "hungry"; natural French is "avoir faim". Example then: Les enfants avaient très faim après avoir joué dehors tout l'après-midi. |
| 1-fixed | s532 | especially | surtout | Les gens apprécient surtout les activités en plein air pendant les chaudes soirées d'été. | coordinator: particulièrement is kept for s783 particularly; exampleTranslation source: review-fr-2026-12; |
| 1-fixed | s554 | know | savoir | Je sais quelle est la réponse à chaque question de ce contrôle. | "je sais répondre" = ability, English is knowing the answer (facts) |
| 1-fixed | s558 | make | faire | Je me fais une tasse de thé chaque matin. | "thé frais" means cool/cold tea in French, not "freshly made" |
| 1-fixed | s570 | need | avoir besoin de | J'ai besoin d'une nouvelle veste parce qu'il commence à faire beaucoup plus froid. | "de plus en plus froid" is not "much colder" |
| 1-fixed | s575 | child | enfant | Chaque enfant devrait avoir accès à une bonne éducation et à des soins médicaux. | "soins de santé" is Belgian/Quebec-leaning; "soins médicaux" is France standard |
| 1-fixed | s577 | really | vraiment | Je suis vraiment fatigué après avoir travaillé tard tous les soirs cette semaine. | "fatigué d'avoir" can read as "fed up"; English is "tired after" |
| 1-fixed | s580 | show | montrer | Pouvez-vous me montrer comment aller à la station de métro la plus proche ? | asking the way of a stranger: vous, per style sheet |
| 1-fixed | s609 | again | de nouveau | Lisez de nouveau les consignes avant de commencer l'examen. | "Relisez … de nouveau" doubles the idea of again |
| 1-fixed | s641 | away | loin | La pharmacie la plus proche n'est qu'à cinq minutes de cet hôtel. | "à distance" means remote/at a distance (remote work), not "five minutes away"; "loin" would share a true word with s651 far, but the example then needs no taught word: La pharmacie la plus proche est à seulement cinq minutes de cet hôtel. Human decision between loin and a better option; open question: away = loin, shared with s651 far; no clean single French word |
| 1-fixed | s659 | picture | image | Il y a une belle photo de montagnes accrochée au mur du salon. | "une belle image sur le mur" is unnatural for a framed picture (gloss: painting, drawing, photo) |
| 1-fixed | s670 | send | envoyer | Je t'enverrai le document dès que j'aurai fini de le corriger. | "relire" is proofreading; "editing" is closer to "corriger/modifier" |
| 1-fixed | s676 | grow | grandir | La plante grandit vite quand on l'arrose tous les jours. | "pousser" also means push (likely later "push"); gloss is the general "get bigger", e.g. La plante grandit vite quand on l'arrose tous les jours. |
| 1-fixed | s717 | whole | entier | Elle a passé tout l'après-midi à préparer sa présentation du lendemain. | "l'après-midi entier" is stiff; "tout l'après-midi" is the normal form |
| 1-fixed | s767 | past | passé | Étudier les sujets des années passées est l'une des meilleures façons de se préparer. | "examens passés" is a calque of "past exams" |
| 1-fixed | s768 | several | plusieurs | Elle a participé à plusieurs ateliers sur la communication pendant ses cours d'été. | "stage d'été" suggests an internship; English is a summer course |
| 1-fixed | s796 | apply | postuler | Les étudiants peuvent postuler à la bourse en remplissant le formulaire en ligne avant mars. | "postuler pour la bourse" is a calque; "postuler à" is the standard construction |
| 1-fixed | s798 | security | sécurité | Des mots de passe solides et uniques sont essentiels pour assurer votre sécurité en ligne. | "protéger votre sécurité" is odd (you protect data, ensure security) |
| 1-fixed | s808 | wish | souhaiter | Il a souhaité un prompt rétablissement à son ami après avoir appris son opération. | "qu'il avait été opéré" is ambiguous (who was operated on) |
| 1-fixed | s890 | recognize | reconnaître | Elle a tout de suite reconnu son ancien professeur, même après vingt ans. | feminine "professeure" added; English teacher's gender is unknown (masculine generic per style) |
| 1-fixed | s894 | anyway | en tout cas | En tout cas, qu'est-ce que tu as prévu pour le week-end ? | "bref" = in short (summarising); "anyway" as topic shift is better rendered by "en tout cas" (example: En tout cas, qu'est-ce que tu as prévu pour le week-end ?) |
| 1-fixed | s900 | indeed | en effet | Les résultats de l'étude ont en effet étayé l'hypothèse de départ, comme prévu. | "confirmé" overstates "support" |
| 1-fixed | s927 | highly | très | Elle est très motivée et obtient régulièrement de bons résultats dans tous ses cours. | "toujours" overstates "consistently" |
| 1-fixed | s929 | warm | chaud | Le soleil de printemps, agréablement chaud, a incité les gens à passer plus de temps dehors ce week-end. | pre-posed "le chaud soleil" is unnatural |
| 1-fixed | s977 | neighbor | voisin | Elle a apporté un plat fait maison à son voisin âgé, qui était malade depuis deux semaines. | feminine "voisine" added; neighbor's gender unknown |
| 1-fixed | s986 | locally | localement | Le pain est cuit localement, il est donc toujours frais. | "sur place" means on the premises; English "baked locally" = in the local area. Example: Le pain est cuit localement, il est donc toujours frais. |
| 2-open | s17 | student | étudiant | L'étudiante travaille dur tous les soirs pour préparer ses examens. | open question: étudiant (university) vs élève (school) for student |
| 2-open | s35 | girl | fille | La petite fille a appris à peindre et a fait un tableau du coucher de soleil. | "petite" is added (nothing added rule); but bare "la fille" can read as daughter |
| 2-open | s94 | person | personne | C'est le genre de personne qui aide toujours les autres sans qu'on le lui demande. | "sans qu'on le lui demande" shifts "without asking"; drops "he" |
| 2-open | s100 | home | maison | Chez elle, c'est un petit appartement près du parc. | same word as s6 house (maison); more specific "chez-soi" fits "home" (example would then be: Son chez-soi est un petit appartement près du parc.); open question: maison (house, shared with s6) vs chez-soi for home |
| 2-open | s162 | schedule | planning | Le projet a pris du retard sur le planning à cause de problèmes techniques imprévus. | open question: planning (France usage) vs calendrier |
| 2-open | s189 | popular | populaire | Le restaurant est devenu très populaire après être apparu dans un magazine culinaire célèbre. | "apparu" is weaker than "featured in" |
| 2-open | s227 | implication | répercussion | Les chercheurs ont discuté des répercussions de leurs résultats sur les politiques de santé publique. | "répercussion" is acceptable but implies actual downstream impact; gloss is "possible effect". Check no clash with a later "consequence" |
| 2-open | s285 | yearning | nostalgie | Après deux ans à l'étranger, elle ressentait une profonde nostalgie et voulait rentrer chez elle pour voir sa famille. | open question: nostalgie for the taught word |
| 2-open | s292 | fortuitous | providentiel | Il était providentiel qu'elle se trouve au bon endroit au bon moment. | "providentiel" is strong (heaven-sent); "fortuit" would lose luck and teach the false friend; no clean one-word fit, "heureux" clashes with s72 — human decision; open question: providentiel for fortuitous: strong; fortuit is the formal cognate |
| 2-open | s310 | nurse | infirmier | L'infirmier a pris la tension du patient toutes les heures pendant toute la nuit. | open question: infirmier as masculine generic vs infirmière |
| 2-open | s353 | route | trajet | Le bus a pris un autre trajet à cause des travaux. | "trajet" blurs with journey; a bus takes another "itinéraire". Would then clash with s336 itinerary (itinéraire) — human decision; open question: trajet vs itinéraire (itinéraire is s336) |
| 2-open | s369 | trip | voyage | Ils ont organisé un petit voyage à la campagne pour se détendre après quelques semaines chargées. | shared "voyage" with s354 is acceptable; "escapade" is a more specific optional word for a short trip (example: Ils ont organisé une petite escapade à la campagne…) |
| 2-open | s376 | river | rivière | Ils ont loué une petite barque et ont passé l'après-midi à se laisser dériver lentement sur la rivière. | gloss says flows to the sea (= fleuve), but "rivière" is the everyday word; s378 example uses "fleuve" for the same English word. Acceptable, flag only; open question: rivière vs fleuve for river |
| 2-open | s510 | lesson | leçon | Ma leçon d'anglais commence à neuf heures tous les lundis matin. | "Ma leçon d'anglais commence à neuf heures" is unnatural; a timetabled class is "cours". Shared "cours" with s602 is a true shared word. Human decision (leçon is kept to avoid sharing); open question: leçon vs cours |
| 2-open | s515 | meet | se retrouver | Retrouvons-nous au café près de la gare à quinze heures. | "quinze heures" adds an assumption (PM); English says "three o'clock"; open question: reviewer suggestion "à trois heures" kept out (ambiguous) |
| 2-open | s572 | back | de retour | Elle était de retour chez elle après une longue et épuisante journée de travail. | "était de retour" turns the event "came back" into a state; open question: reviewer MINOR kept as written |
| 2-open | s576 | tell | raconter | Raconte-moi ce qui s'est passé à la réunion ce matin. | "raconter" = narrate, narrower than "give information by speaking"; "dire" would be shared with s553 say (true shared). Human decision; open question: raconter vs dire |
| 2-open | s616 | study | étudier | Je dois étudier pour mon examen de la fin de la semaine. | "étudier pour un examen" is a calque; "réviser" is the natural verb (keep étudier only if the pack prefers the literal word); open question: étudier pour un examen (literal) vs réviser |
| 2-open | s622 | state | État | L'État offre une éducation gratuite à tous les enfants de moins de dix-huit ans. | row is fine, but "État" equals s159 "état" case-insensitively; check the quiz/match engine does not treat them as an identical wrong/right pair; open question: État (state) and s159 état (condition) are one meaning case-insensitively: conflict-grouped, never in one question |
| 2-open | s653 | room | chambre | La chambre d'hôtel était propre et avait vue sur la mer. | gloss is generic (room = pièce) but the example is a hotel room, so the example decides; keep chambre unless a human prefers pièce; open question: chambre (example decides: hotel room) vs pièce (generic gloss) |
| 2-open | s712 | control | contrôler | Le logiciel permet de contrôler vos appareils connectés depuis n'importe où. | "contrôler" = check/verify in French (false friend of control); "piloter/commander" matches "make work the way you want" (meaning could be piloter); open question: contrôler vs piloter (contrôler can read as check) |
| 2-open | s823 | cell | cellule | Les globules rouges, des cellules du sang, transportent l'oxygène des poumons vers toutes les parties du corps. | "des cellules du sang" is an added apposition (nothing-added rule); "globules rouges" would lose the taught word, so human choice; open question: apposition "des cellules du sang" vs cellules sanguines rouges |
| 2-open | s868 | pattern | tournure | Apprendre les tournures de phrase courantes aide à parler anglais plus naturellement. | "tournure" = turn of phrase/idiom, narrower than "pattern"; acceptable for the language-learning gloss ("structure" is taken by s958). Keep tournure unless a human prefers schéma; open question: tournure vs schéma for pattern (structure is s958) |

## Shared meanings (21 groups)

The quiz and Word Match never put two senses of one group in the same question or round; a more specific word removes the restriction.

| meaning | senses |
|---|---|
| maison | s6, s100 |
| temps | s52, s504 |
| parler | s67, s590 |
| regarder | s71, s564 |
| mauvais | s75, s786 |
| grand | s76, s626 |
| petit | s77, s589 |
| chaud | s78, s929 |
| état | s159, s622 |
| personnel | s194, s912 |
| profond | s221, s895 |
| complexe | s247, s939 |
| voyage | s354, s369 |
| médicament | s373, s993 |
| porter | s425, s674 |
| déjà | s523, s697 |
| presque | s527, s694 |
| loin | s641, s651 |
| peut-être | s702, s728 |
| politique | s746, s750 |
| beau | s790, s899 |

## Staged pilot-001 (50 rows, not in the pack)

Written and reviewed the same way; staged only, not promoted. The batch sheet [`pilot-001.md`](pilot-001.md) shows every fr value; these rows carry an AI-review note or an open question:

| senseId | word | meaning | example translation | note |
|---|---|---|---|---|
| s1016 | novel | roman | Elle a veillé tard pour finir le dernier chapitre de son roman. | exampleTranslation source: review-fr-2026-12; AI review (MINOR, applied): stayed up late = veiller tard |
| s1023 | loan | crédit | Ils ont pris un crédit à la banque pour acheter leur première voiture. | AI review (MINOR, applied): emprunt is the borrower side; crédit avoids prêt = ready (s885); open question: crédit (applied) vs emprunt; prêt avoided (= ready, s885) |
| s1038 | curve | virage | La route fait un virage serré juste avant le pont, alors roulez doucement. | AI review (MINOR): virage is narrower than the gloss (line, road or path); fits the road example |
| s1044 | embarrass | mettre mal à l'aise | Mon père m'a mis mal à l'aise en chantant fort devant mes amis. | AI review (MINOR, applied): gêner reads as bother/hinder; open question: mettre mal à l'aise (applied) vs gêner |
| s1049 | guideline | consignes | L'école a envoyé aux parents des consignes claires sur ce que les élèves devaient apporter pour la sortie. | consignes also appears in core example translations for instructions |
