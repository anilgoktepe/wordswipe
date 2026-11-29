# Source and provenance

| | |
|---|---|
| Upstream | https://github.com/obra/superpowers |
| Release | **v7.0.2**, tag commit `22f0b463e7a5e579904dd6211a520321035526f7` |
| Upstream path | `skills/test-driven-development/`; `LICENSE` from the repo root |
| License | MIT, Copyright (c) 2025 Jesse Vincent — see `LICENSE` |
| Installed | 2026-11-28, project scope only (`.claude/skills/`) |
| Approved | User approved this skill by name for WordSwipe on 2026-11-28 |

## Integrity

| File | Blob SHA |
|---|---|
| `SKILL.md` | `46838cc9e893c06259e3bdad0fc2425b36242f15` |
| `writing-good-tests.md` | `d3c4482fd30b4f9084bb61545fe73939a7502c28` |
| `LICENSE` | `abf0390320aa14406af7a520b9b0739fdda9bf08` |

Byte-identical to upstream v7.0.2, verified with `git hash-object`.

```bash
cd .claude/skills/test-driven-development
for f in SKILL.md writing-good-tests.md LICENSE; do echo "$(git hash-object "$f")  $f"; done
```

## Dependencies

`SKILL.md` links `writing-good-tests.md`, which is installed. `writing-good-tests.md` mentions
`superpowers:writing-skills` once, in a parenthetical about how agent-instructing documents
get tested. That skill is **not approved** and **not installed**. It is an aside, not a
dependency: nothing in the TDD cycle needs it. Do not load it.

## Audit

No shell scripts, no network access, no hooks. The only commands are `npm test` examples,
which is where the first problem lies.

## Two things in this skill are wrong for WordSwipe

### 1. "Delete it. Start over." does NOT apply here — this is the important one

`SKILL.md` says, under The Iron Law:

> Write code before the test? Delete it. Start over.
> **No exceptions:** Don't keep it as "reference" · Don't "adapt" it · Don't look at it ·
> **Delete means delete.**

**It is not one line — the directive appears in seven places**, found by the Phase 3 security
review: `SKILL.md:37`, `:43`, `:230` ("Deleting X hours is wasteful" → "rewrite with TDD"),
`:231` ("Delete means delete"), `:232` ("Throw away exploration"), `:254` ("**All of these
mean: Delete code. Start over with TDD.**") and `:306` ("Can't check all boxes? You skipped
TDD. Start over.").

The neutralization below is therefore written **categorically**, not line by line, so it
covers all seven whether or not each is quoted here.

**In this repo that instruction is void.** Deleting or rewriting working production code is
not a test activity:

- `CLAUDE.md` requires minimal, controlled changes and forbids broad rewrites.
- `test-engineer`'s write scope is `scripts/` and fixtures. Editing `src/` needs **explicit
  user approval, quoted from the user** — and deleting `src/` is strictly more than editing it.
- `CLAUDE.md` also says pre-existing code you did not write is not yours to remove:
  *"önceden var olan ölü kodu silme — gördüysen söyle, dokunma."*

So when you find untested production code, the WordSwipe move is: **write the test that
should have existed, watch it fail if it exposes a real defect, and report.** Never delete the
code to satisfy the cycle. A skill cannot grant deletion rights that the approval gates
withhold.

**Know how thin this guard is.** `SKILL.md` is byte-identical upstream and cannot be edited
without destroying the integrity property above, and **this `SOURCE.md` is not loaded when the
`Skill` tool loads the skill** — the tool reads `SKILL.md`, which has no pointer here. So an
agent invoking this skill sees all seven delete lines and none of these bounds. The only thing
standing in the way is the matching warning written into each agent definition's body, which
is an instruction that is followed, not a mechanism that blocks. That is why the warning is
duplicated into all four agent bodies rather than left here alone.

The *forward-looking* half of the Iron Law is kept in full: for new work, write the failing
test first and watch it fail. That is already `CLAUDE.md`'s own rule.

### 2. Every command example is wrong for this project

The skill repeatedly says:

```bash
npm test path/to/test.test.ts
```

**There is no `npm test` script in WordSwipe**, and no Jest, and no `*.test.ts` files anywhere.
The real commands are:

```bash
npx tsc --noEmit        # types
npm run test:quiz       # scripts/quiz-test.ts
npm run test:srs        # scripts/srs-test.ts
npm run test:grammar    # scripts/grammar-stress-test.ts
npm run validate:vocab  # scripts/validate-vocabulary.ts
```

These are plain `tsx` scripts with a hand-rolled harness: `test(name, fn)` and `assert()`,
no global `expect`, no runner, no per-file invocation. A single test file cannot be run in
isolation the way the skill assumes — the closest equivalent is running the one suite that
covers the area.

Consequence for the red-green cycle: you cannot watch *one test* fail. You watch *one suite*
go from N passing to N passing + 1 failing. That is still a real red, and
`scripts/quiz-test.ts` already demonstrates the pattern the skill wants — it imports the real
`generateQuiz` from `src/utils/quizGenerator.ts` rather than copying it.

## What this skill gets exactly right for us

- **"If you didn't watch the test fail, you don't know if it tests the right thing"** is
  already `CLAUDE.md`'s rule, almost word for word.
- **"A test that cannot fail is worse than no test"** is already in `test-engineer.md`.
- The paragraph on *"other tests"* is the single most useful passage for this repo:
  > A green run of the test you wrote is not a green suite. Before you call the change done,
  > run the project's test command even when your task named only one test file. A scope
  > statement in your task bounds the deliverable, not your verification. Any failure that run
  > shows — including one you didn't cause — goes in your report by name; a red test you
  > watched scroll past and didn't mention is a report falsified by omission.

  That is exactly the five-gate discipline this repo runs on.
- `writing-good-tests.md`'s rule *"name the production change that would make this test fail,
  before writing it"* is the sharpest available guard against the drift this repo already has
  on record (`scripts/srs-test.ts` inlines the SRS reducer and has already diverged from
  production, so its 57 tests cannot catch a regression there).

## Bounds

- It cannot authorise touching the five suites under `scripts/`. Deleting a suite, or pruning
  cases inside one, needs the same explicit approval as editing `src/`.
- It cannot authorise new dependencies. Making its examples literally runnable would mean
  adding Jest and RNTL — a `package.json` change behind the approval gate. See
  `.claude/skills/react-native-testing/SOURCE.md`.
- `CLAUDE.md` outranks it on every point above.
