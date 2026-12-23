# Change-log errata

Change logs (`<coreVersion>.csv`) are append-only history and are never
rewritten. When a committed record's reason or method text turns out to be
inaccurate, the correction is written here; the record itself stays as it was.

| Date | Record | What is inaccurate | Correct statement |
|---|---|---|---|
| 2026-12-21 (Phase 3B.2.1) | `3.csv` record 68 (`s57 tr.source legacy-2026-03 → legacy-blind-matched`) | The method says *"Phase 3B.1 blind re-derivation was identical to the March 2026 text"*. For s57 it was **not**: in Phase 3B.1 the legacy meaning was `dükkan` and the blind derivation gave `dükkân` (`content/review/core-2-tr-blind.csv`, outcome `differs`). | The two differed only in the circumflex. They became identical with the Phase 3B.2 TDK spelling (`3.csv` record 66, `dükkan → dükkân`), and only then was s57 relabelled. The reason column of record 68 already says this ("after TDK spelling … equals"). Of the 173 `legacy-blind-matched` rows, 172 matched letter for letter in Phase 3B.1 and 1 (s57) matches since Phase 3B.2. The meaning, the source label and the historical origin (still not proven) are unchanged. |
