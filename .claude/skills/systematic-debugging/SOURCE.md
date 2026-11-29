# Source and provenance

| | |
|---|---|
| Upstream | https://github.com/obra/superpowers |
| Release | **v7.0.2**, tag commit `22f0b463e7a5e579904dd6211a520321035526f7` |
| Upstream path | `skills/systematic-debugging/`; `LICENSE` from the repo root |
| License | MIT, Copyright (c) 2025 Jesse Vincent — see `LICENSE` |
| Installed | 2026-11-28, project scope only (`.claude/skills/`) |
| Approved | User approved this skill by name for WordSwipe on 2026-11-28 |

## Integrity

| File | Blob SHA |
|---|---|
| `SKILL.md` | `62fc752aaef59a8bbed5d305f4cadc60f8ae07ed` |
| `root-cause-tracing.md` | `0e72e8f9566b7ef85e814633d1feacad9d0c5868` |
| `defense-in-depth.md` | `e2483354dc2b62478a2624e34ca18bc0efe887b2` |
| `condition-based-waiting.md` | `70994f777c586f7d4c43033aac34c7cf0da6688b` |
| `condition-based-waiting-example.ts` | `703a06b653160d060bbf46ab5c6e0cd7446bd592` |
| `find-polluter.sh` | `985f5d08ccf8a3f2d40739cfcaf4413bb24bf1cb` |
| `LICENSE` | `abf0390320aa14406af7a520b9b0739fdda9bf08` |

Byte-identical to upstream v7.0.2, verified with `git hash-object`.

```bash
cd .claude/skills/systematic-debugging
for f in SKILL.md *.md *.sh *.ts LICENSE; do echo "$(git hash-object "$f")  $f"; done
```

## Dependencies — closed, which is why these three were a clean set

`SKILL.md` references exactly two other skills, and **both are approved and installed**:

| Reference | Where | Status |
|---|---|---|
| `superpowers:test-driven-development` | Phase 4.1, for writing the failing test | approved ✅ |
| `superpowers:verification-before-completion` | Phase 4.3, before claiming success | approved ✅ |

It references **no** unapproved skill — no `brainstorming`, no `writing-plans`, no
`using-git-worktrees`, no `finishing-a-development-branch`, no
`dispatching-parallel-agents`. The three in-repo supporting documents
(`root-cause-tracing.md`, `defense-in-depth.md`, `condition-based-waiting.md`) are all
installed and resolve.

### The prefix trap — flagged P1 by the security review

The reference style matters more than it looks. At **`SKILL.md:177` and `:189`** the skill
names the **plugin-prefixed** copies by name:

```
- Use the `superpowers:test-driven-development` skill for writing proper failing tests
- Use the `superpowers:verification-before-completion` skill before claiming success
```

So the moment an agent following this skill reaches Phase 4, the loaded document **instructs
it to load the plugin copies** — contradicting `CLAUDE.md` and the agent definitions, which
say to use the unprefixed project copies.

This is an **in-band instruction competing with an out-of-band one**, and the in-band side has
the advantage: `SKILL.md` is byte-identical upstream and cannot be edited without destroying
the integrity property, and **this `SOURCE.md` is not loaded when the `Skill` tool loads the
skill** — the tool reads `SKILL.md`, which contains no pointer here. The only thing closing
the gap is the explicit warning in each agent body, which names this exact Phase 4 instruction.

Consequence **today: none** — the vendored copies and the plugin copies were diffed and are
byte-identical, so either load yields the same text. It becomes a live exposure only if the
user-level plugin syncs to a newer Superpowers release while these copies stay pinned at
7.0.2. **There is no drift detection for that**: the plugin lives outside the repo and syncs
independently. If you suspect drift, re-run the hash check above and compare against the
plugin copy.

Load the **project copies** (`test-driven-development`, `verification-before-completion`) —
only those carry the WordSwipe bounds recorded in their `SOURCE.md` files.

## Audit — one executable script, and it will mislead you here

`find-polluter.sh` is the only executable in any of the three skills. It was read in full.

**Safe:** no `sudo`, no `rm`, no `curl`/`wget`, no network, no pipe-to-shell, no writes outside
the working directory. It bisects test files, running each one and checking whether a given
path appears.

**But it is useless in this repo, and it fails in the worst way — silently and green.**
Independently reproduced and confirmed by the Phase 3 security review. There are **two
separate false-negative paths**, and both print the same line:

**Path 1 — every run fails.** `find-polluter.sh:6` sets `set -e`, but line 51 is:

```bash
npm test "$TEST_FILE" > /dev/null 2>&1 || true
```

The `|| true` makes the command a list whose exit status is 0, so `set -e` never fires.
WordSwipe has **no `npm test` script** (`npm error Missing script: "test"`), so every
invocation fails instantly, the failure is swallowed, the pollution check never trips, and
the script falls through to line 71.

**Path 2 — no test files are found at all.** The documented example pattern is
`src/**/*.test.ts` and this repo has **no `*.test.ts` files anywhere**. When `find` matches
nothing, `TOTAL=0`, the loop body never executes, and control reaches the same ending.

Either way:

```
✅ No polluter found - all tests clean!
```

exit 0. So the script reports "all tests clean" both when zero tests were found and when
every single run failed — two different false negatives, one indistinguishable message. That
is a **false clean result**, which is worse than an error, and the strongest possible argument
for the `verification-before-completion` skill sitting beside it.

**Do not run it.** If test pollution ever needs bisecting here, the loop body has to become a
real suite command (`npm run test:srs`, etc.) and the `TOTAL=0` case has to fail loudly.

Two further smells, noted not flagged: `for TEST_FILE in $TEST_FILES` is unquoted, so paths
with spaces or glob characters would split; and `find .` from the repo root would traverse
`node_modules/` and `ios/`.

No prompt injection, no instruction hijacking, no credential access, no MCP or hook
instructions in any of the seven files.

## Fit with WordSwipe — strong, and it formalises a rule we already have

`CLAUDE.md`'s workflow rules already demand: inspect the real runtime flow, identify the
files, summarise current behaviour, **explain the root cause**, and write the failing test
before the fix. This skill is the procedure for exactly that, with phase gates.

| Phase | WordSwipe equivalent |
|---|---|
| 1 Root Cause Investigation | `gerçek runtime flow'u incele` · `root cause'u açıkla` |
| 2 Pattern Analysis | `mevcut stile uy` · find the working example first |
| 3 Hypothesis, test minimally | `değişiklikleri minimum ve kontrollü tut` |
| 4 Implementation + failing test | `önce hatayı gösteren testi yaz, sonra geçir` |

Its Iron Law — *no fixes without root cause investigation first* — is a sharper statement of
the rule this repo already follows.

## Bounds

- **Phase 1.4 "add diagnostic instrumentation" is a code change.** Adding logging across
  component boundaries edits `src/` or `backend/`, so it is subject to the normal gates. For
  read-only investigation, prefer reading the flow and, where available, the LSP tooling
  (`.claude/lsp-runtime/README.md`) over instrumenting first.
- **Phase 4.5 "question the architecture" stops at a report.** After 3+ failed fixes the skill
  says to question fundamentals and discuss with the human partner. That is compatible with
  `CLAUDE.md` — but "the architecture is wrong" is an observation to bring to the user, never a
  licence to restructure. `CLAUDE.md` forbids unrequested refactors outright.
- **Its examples are not our environment.** The multi-layer example is CI/codesigning
  (`security list-keychains`, `codesign`); the Android/iOS specifics belong to
  `ios-build-engineer`. Treat them as illustrations of the *technique*, not as commands to run.
- `CLAUDE.md` outranks the skill on every point.
