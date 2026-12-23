# es-draft.1 — Phase 3B.2.1 targeted review (2026-12-21)

**This is an AI review, not a human review.** Reviewer: Claude Sonnet 5.5 in a
separate context (independent of the coordinator, Claude Opus 5.5, who wrote
the pack). No row was set to `reviewed` or `verified`; every row stays `draft`
with an empty `reviewer`. Human decisions go into `es-draft-0.csv` (columns
`humanDecision` … `humanNotes`), which this round did not touch.

Scope (31 rows, not the whole pack): the 13 `1-fixed` rows, the 15 `2-open`
rows, s78 hot, s93 thing, s572 back, s823 cell, and s839 feature ↔ s997
function. s78 and s839 are also `2-open`.

**Result:** 21 keep · 1 fix · 9 left for a human by the reviewer, plus the s597 meaning question that the coordinator did not apply → **10 open human decisions**.

## Applied (1)

| Row | Field | Old | New | Why |
|---|---|---|---|---|
| s597 end | exampleTranslation | Nos quedamos hasta el **fin** de la película … | Nos quedamos hasta el **final** de la película … | "hasta el fin de la película" is unnatural. Same sense; the meaning `fin` is unchanged. |

The reviewer also proposed changing the meaning `fin` → `final`. That change was
**not applied**: `final` is already s873's meaning (adjective), and the
generator chose `fin` on purpose to keep the two apart. It is left for a human
(below). The changed row was re-checked by the same independent reviewer:
translation correct, no new issue, change log accurate. Logged in
`content/packs/es/changes.csv` (`es-draft.1`).

## Keep (21)

- **1-fixed:** s81, s209, s261, s283, s300, s342, s481, s546, s558, s572, s659,
  s705, s708. All 13 earlier fixes were confirmed, with no new problem found.
  - Optional polish, not applied: s209 "todas las grandes promesas"; s481 "lo
    que estás atravesando".
- **2-open, resolved as keep:** s41, s119, s541, s651, s770.
- **Others:**
  - s93 thing: "lo más importante" avoids the calque "la cosa más importante".
  - s823 cell: "glóbulos rojos" is the standard term.
  - s997 function: faithful and unique.

## For a human (10) — options, reviewer's lean in bold

| Row | Question | Options |
|---|---|---|
| s78 hot | The example is about weather ("calor"), but the meaning is `caliente` | **(a) keep** · (b) `caluroso`, which narrows the sense to weather |
| s219 perpetual | "presión perpetua" sounds literary | **(a) meaning `constante` + "Vivir bajo una presión constante en el trabajo terminó provocándole un agotamiento grave."** · (b) keep `perpetuo` with a literary example |
| s292 fortuitous | `fortuito` loses the "lucky" part; `afortunado` = s522 | **keep `fortuito`** · `providencial` |
| s402 ferry | `transbordador` also means space shuttle | **keep** · `ferri` / `ferry` (DLE entry not verified) |
| s453 tenure | No pan-LatAm term | **keep `puesto permanente`** · a national term |
| s455 handle | `afrontar` vs `manejar` (s158's translation uses "Manejó") | keep · `manejar` (shared with s849 drive; needs an `es-style.md` decision) · `gestionar` / `lidiar con` |
| s597 end | Meaning `fin` vs `final` (`final` = s873) | keep `fin` (example already fixed) · `final` (shared meaning, allowed by standards §5) |
| s690 certain | `indudable` is unique but stiff | **keep** · `seguro` (third use, after s680 and s934) |
| s839 feature ↔ s997 function | s839's gloss says "a useful part or function". EN→ES: `función` is a plausible distractor for "feature". ES→EN: "feature" and "function" are both defensible answers. | (a) keep and accept the risk · **(b) set both meanings to `función`, so the quiz never shows them together** · (c) reword the English gloss (core; out of scope) |
| s852 front | "puerta delantera" vs "puerta principal" (`principal` = s691) | **keep** · `puerta principal` |

## English core observations (report only; core not changed)

- s839: the gloss defines "feature" through "function".
- s651 far: tagged adjective, but the example uses it as an adverb.
- s481 sympathize: the gloss describes empathy.
- s708: "fall term" is Northern-Hemisphere.
- s78, s823: the example forces Spanish to avoid the meaning word.
- s572 back: the example uses it in a phrasal verb ("came back").
