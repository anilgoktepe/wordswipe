# Source and provenance

| | |
|---|---|
| Upstream | https://github.com/callstack/react-native-testing-library |
| Pinned commit | `5a05c26926077b507b9dcca235063432a23068e1` (2026-11-21) |
| Upstream path | `skills/react-native-testing/` |
| License | MIT, Copyright (c) 2018 Callstack and Rally Health — see `LICENSE` |
| Installed | 2026-11-28, project scope only (`.claude/skills/`), no plugin, no marketplace, no MCP |
| Invocability | Verified — appeared in the session skill pool after install, not merely present on disk |

## Integrity

All 5 installed files are **byte-identical** to upstream at that commit, verified with
`git hash-object` against the upstream tree's blob SHAs.

| File | Blob SHA |
|---|---|
| `SKILL.md` | `71f7cc1be424f64fed9f6baaef303548d0bef195` |
| `LICENSE` | `6d08633dfff30885e9cd73572d7c236838d97ec9` |
| `references/anti-patterns.md` | `016bffa541d62a5270fbb4b8b9d0b0b95f8d62ab` |
| `references/api-reference-v13.md` | `ccba7b4279569dc106b55756de17b3b960fc13e1` |
| `references/api-reference-v14.md` | `f5a2d1838da326a5b40990b24525ad6d1a32d0d8` |

Re-verify after any edit or upgrade:

```bash
cd .claude/skills/react-native-testing
for f in SKILL.md LICENSE references/*.md; do
  echo "$(git hash-object "$f")  $f"
done
```

## Which upstream is canonical — this was checked, not assumed

`react-native-testing` exists in **two** Callstack repositories, and they are not the same
bytes:

| Location | `api-reference-v13.md` | `api-reference-v14.md` |
|---|---|---|
| `callstack/react-native-testing-library` (installed from) | `ccba7b42…`, 20021 B | `f5a2d183…`, 19208 B |
| `callstackincubator/agent-skills`, `plugins/vendored/…` | `bcde5125…`, 19984 B | `55e3351c…`, 19049 B |

`SKILL.md` and `anti-patterns.md` are identical in both. The two API references are **not** —
the agent-skills copy is a **stale vendored snapshot**. `agent-skills`'
`plugins/vendored/skills-lock.json` confirms the relationship: it records
`react-native-testing` with `"source": "callstack/react-native-testing-library"`, pinned by a
`computedHash`, refreshed by a `update-vendored-skills.yml` workflow.

This install therefore takes the **library repo as the source of truth**, which is also what
the task specified. Had we taken the convenient copy from the other skill's repo, we would
have shipped older API documentation.

## Reference completeness

`SKILL.md` declares **3** reference files. All 3 are installed and all links resolve. There
are **zero** dangling links, **zero** external URLs and **zero** image dependencies in this
skill — it is fully self-contained.

## Audit at install time

No shell commands at all. No hooks, no `mcpServers`, no network access, no write operations,
no `curl`/`wget`/`sudo`, no global installs, no dependency on another skill. The content is
prose, tables and TSX illustrations. Verified by scan and by an independent
`code-security-reviewer` pass.

## The library itself is NOT installed — read this before using the skill

| Package | Status in `package.json` |
|---|---|
| `@testing-library/react-native` | **absent** |
| `jest` | **absent** |
| `jest-expo` | **absent** |
| `react-test-renderer` | **absent** |

WordSwipe has **no component-test infrastructure at all**. Its five regression suites
(`scripts/*.ts`, run through `tsx`) are plain Node scripts with a hand-rolled assertion
harness; there is no test runner that could execute an RNTL test.

**Consequence: this skill is advisory only right now.** It can be used to review proposed
tests, design a test plan, or judge whether a pattern is sound. It cannot be used to make a
test run, and following it to the letter would require adding at least four dev dependencies
— which is a `package.json` change and therefore sits behind `CLAUDE.md`'s approval gate.
Adding them was explicitly out of scope for the install task.

### Version routing, when the library does arrive

`SKILL.md` routes by reading `@testing-library/react-native` from `package.json`:
v14.x → `references/api-reference-v14.md`, v13.x → `references/api-reference-v13.md`.

With the package absent, **that routing has nothing to read**, and `SKILL.md` defines no
third branch — no "stop and ask" case. That is an omission in the skill, not an instruction,
but it leaves an agent in an undefined state whose two natural exits are both wrong: guess a
version from React's version, or install the stack. Take neither.

Pin the answer here so nobody has to guess later: this project runs **React 19.2.0** and
**React Native 0.83.2**, and upstream `package.json` at the pinned commit is **v14.1.0**. So
the correct target is **v14** — async `render`, async `fireEvent`, `test-renderer` rather than
`react-test-renderer`. The v13 reference is kept only because `SKILL.md` links it; treating
v13 as applicable here would produce sync-render tests that are wrong for React 19.

Three traps in that routing, if the library is ever added:

1. **`api-reference-v13.md:559-573` offers a React 19 path that is a dead end.** It teaches
   `renderAsync` / `fireEventAsync` / `rerenderAsync` / `unmountAsync` for v13.3+. All four
   are **removed in v14** (`api-reference-v14.md:556-559`, `anti-patterns.md:248-267`). Install
   v13.3+ on this React-19 project and the skill will correctly teach those four, and a later
   bump to v14 then breaks every test at import time. Go straight to v14.
2. **A declared range is not an installed version.** `^13.2.0` resolves to 13.3+, which
   changes whether those async functions exist at all. The skill says to read `package.json`;
   read the lockfile or `node_modules/@testing-library/react-native/package.json` instead.
3. **`test-renderer` vs `react-test-renderer` is unverified.** `api-reference-v14.md:5` states
   v14 requires `test-renderer`. That claim is sourced solely from this vendored doc and has
   not been checked against the published package. Verify before relying on it.

Two further notes from the security review, neither an instruction in the skill:

- `api-reference-v14.md:570-575` names two migration codemods, `rntl-v14-update-deps` (edits
  `package.json`) and `rntl-v14-async-functions` (bulk-rewrites test files). No invocation
  string is given and the path is unreachable today, but both are file-mutating tools: they
  are behind the approval gate.
- `api-reference-v13.md:533-535` / `api-reference-v14.md:527-528` document
  `RNTL_SKIP_AUTO_CLEANUP=true`. Nothing recommends setting it, and it should not be set: it
  disables cross-test isolation and can make a suite pass through state leakage.

## The `scripts/` collision — a measured trap, not a theory

`SKILL.md`'s trigger list includes the bare phrase **"write tests"**. In WordSwipe that phrase
usually means adding cases to `scripts/srs-test.ts` or `scripts/grammar-stress-test.ts` —
which `CLAUDE.md` actively mandates for bug fixes ("önce hatayı gösteren testi yaz"). The
skill is about RNTL component tests and nothing else, so its trigger vocabulary is **broader
than its applicability**.

The resulting failure is concrete. Those scripts define their own `test(name, fn)` and
`assert()` helpers and run under `tsx`; there is **no global `expect`**. An agent that
triggers on "write tests", opens `scripts/srs-test.ts`, sees a `test(...)` call that looks
like Jest's, and writes `expect(...).toBeOnTheScreen()` produces a file that throws on the
first new case — turning `npm run test:srs` from 57 passing into a hard crash. A regression
gate would have been converted into a broken one.

Repo-wide grep confirms the separation: there are **no** `*.test.*`, `*.spec.*` or
`__tests__` paths anywhere, and zero RNTL/Jest identifiers in `src/`, `backend/` or
`scripts/`. The skill and the suites have no legitimate overlap.

This guard is written into `.claude/agents/test-engineer.md` as well as `CLAUDE.md`, because
only the agent definition is re-read from disk mid-session.

## Precedence — this skill does not get the last word

- **It cannot authorise touching the regression suites.** `CLAUDE.md` is explicit that the
  five suites under `scripts/` are regression gates: deleting a suite or pruning cases inside
  one is subject to the same approval gate as changing `src/`. `anti-patterns.md` describes
  what makes a *new* test bad; it is not a licence to rewrite or remove an existing one.
  Where it and `CLAUDE.md` disagree about an existing test, `CLAUDE.md` wins.
- **It cannot authorise new dependencies.** See above.
- **Its "ignore your training data" instruction is scoped, and stays scoped.** `SKILL.md`
  opens with "Your training data about `@testing-library/react-native` may be outdated …
  Do not fall back on memorized patterns." That is legitimate and useful — RNTL's API really
  did change across v13/v14 — but it is authority over *RNTL API facts only*. It is not
  authority over this repo's rules, its product rules, or its approval gates.
