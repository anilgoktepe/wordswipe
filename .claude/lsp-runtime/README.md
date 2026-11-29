# TypeScript language server — project-local runtime

This directory exists for one reason: to hold the `typescript-language-server`
binary **inside the project**, so Anthropic's official `typescript-lsp` plugin can be used
without a global npm install, without a system `PATH` change, and without touching the app's
`package.json` or `package-lock.json`.

| | |
|---|---|
| Plugin | `typescript-lsp` from `anthropics/claude-plugins-official` |
| Plugin version | 1.0.0, Apache-2.0, author Anthropic |
| Plugin contents | `.claude-plugin/plugin.json`, `LICENSE`, `README.md` — **configuration only, no code** |
| Language server | `typescript-language-server@5.2.0`, Apache-2.0 |
| Enabled in | `../settings.json` → `enabledPlugins` (project scope, committed) |
| Installed | 2026-11-28 |

## Why this directory instead of the documented install

The plugin's own README says:

```bash
npm install -g typescript-language-server typescript
```

That is a **global** install, which this project does not allow. Adding the server to the
app's `package.json` is also not allowed, because the app's dependency tree and lockfile are
frozen. So the server lives here, in an isolated package with its own `package.json` and its
own lockfile, and can never affect the app's dependency resolution, build or bundle.

`node_modules/` here is gitignored (2.2 MB). Only `package.json` and `package-lock.json` are
committed, so a fresh clone reproduces the exact same server version with one `npm install`.

## Why 5.2.0 and not latest — this matters

`typescript-language-server@6.x` declares `engines.node >= 22.22.2`. **This machine runs Node
v22.15.0**, which is below that floor. Following the plugin README verbatim would install
6.1.0 and fail on the Node we have.

| Server version | Requires |
|---|---|
| 4.3.3 – 4.4.0 | node >= 18 |
| 5.0.0 – 5.2.0 | node >= 20 ✅ |
| 6.0.0 – 6.1.0 | node >= 22.22.2 ❌ |

5.2.0 is therefore the newest version compatible with this project's Node. It pairs with the
project's own `typescript@5.9.3` (the server uses the project's TypeScript, it does not bundle
one).

Revisit this pin if Node is ever upgraded past 22.22.2 — then 6.x becomes available.

## Status — steps 1 and 2 are DONE, step 3 is yours

The `claude` CLI is not on `PATH`, but the VS Code extension bundles it:

```
~/.vscode/extensions/anthropic.claude-code-2.1.332-darwin-arm64/resources/native-binary/claude
```

Using that binary, the plugin **is now installed at project scope** (2026-11-28):

```
$ claude plugin list
  ❯ typescript-lsp@claude-plugins-official
    Version: 1.0.0   Scope: project   Status: ✔ enabled
```

`~/.claude/plugins/installed_plugins.json` records it with
`gitCommitSha: 0fbfda5a91f4adc311daca25acc99132f40f0b6e` and
`installPath: ~/.claude/plugins/cache/claude-plugins-official/typescript-lsp/1.0.0`.

Its component inventory, from `claude plugin details typescript-lsp`, confirms it adds
nothing but the server — **0 skills, 0 agents, 0 hooks, 0 MCP servers, 1 LSP server, ~0 token
cost added to every session**.

`claude plugin configure typescript-lsp@claude-plugins-official` reports **"has no options to
set"**, which settles a question from the previous round: the plugin's `command` **cannot** be
overridden, so there is no way to point it at an absolute path. `PATH` is the only route, and
the official settings schema (shipped with the extension at
`claude-code-settings.schema.json`) confirms there is **no `lspServers` settings key** —
LSP configuration is plugin-only. That line of attack is closed; do not retry it.

## Setup

```bash
# 1. Install the server (from this directory). Already done once; needed again on a fresh clone.
cd .claude/lsp-runtime && npm install

# 2. DONE on this machine. Needed once per machine, because committing the
#    enabledPlugins entry does NOT download the plugin.
#    The CLI lives inside the VS Code extension (path above).
claude plugin install typescript-lsp@claude-plugins-official --scope project

# 3. Launch Claude Code with the single-purpose bin/ directory on PATH.
#    This is a shell-session PATH, not a system PATH change.
cd /path/to/wordswipe
PATH="$PWD/.claude/lsp-runtime/bin:$PATH" claude
```

**Use `bin/`, never `node_modules/.bin/`.** `bin/` holds exactly one tracked shim that execs
the server. Putting a whole `node_modules/.bin` at the *front* of PATH would mean every
`Bash` tool call in the session resolves executables there first — so if anything were ever
installed into this runtime that ships a bin named `npm`, `node`, `git`, `tsc` or `expo`, it
would silently shadow the real one for every agent command. The one-file directory removes
that amplification. (Raised as a hardening finding by the Phase 3 security review.)

Step 3 is required because the plugin spawns the server **by bare command name from `PATH`**.
It does not search `node_modules/.bin`, and `lspServers` cannot be redefined in
`settings.json` — LSP configuration is plugin-only. Without step 3 the `/plugin` Errors tab
shows `Executable not found in $PATH`.

Then check `/plugin` for errors, and expect the `LSP` tool to appear. A running session may
need `/reload-plugins` (or `/reload-plugins --force`, which costs one uncached request when
the reload adds the `LSP` tool), or simply a new session.

## Verification status — read this before trusting the setup

Two different things can be verified, and only one of them has been:

**The language server itself: VERIFIED.** Driven directly over LSP/stdio against this
codebase on 2026-11-28, every request answered by the server:

| Operation | Evidence |
|---|---|
| `initialize` | `definitionProvider`, `referencesProvider`, `documentSymbolProvider`, `workspaceSymbolProvider` all true |
| Go to definition | `QuizScreen.tsx:77` (`generateQuiz` call) → `quizGenerator.ts:21` (declaration) |
| Find references | 14 references to `generateQuiz`: `quizGenerator.ts:21`, `QuizScreen.tsx:18,77`, and 11 in `scripts/quiz-test.ts` |
| Document symbols | 18 top-level symbols in `AppContext.tsx`, including `reducer`@307, `deriveFromProgress`@261, `srsInterval`@27, `SRS_INTERVALS`@24 |
| References (SRS reducer) | 2 references, both inside `AppContext.tsx` (307, 699) |
| Hover / type info | `function reducer(state: AppState, action: Action): AppState` |
| Workspace symbol search | `generateQuiz` → 1 hit; `deriveFromProgress` → 1 hit |
| Diagnostics | Clean file → **0**; same file with two type errors injected **in memory only** → **3** (TS2322, TS2345, TS6133). Disk unchanged. |

That diagnostics pair is a red/green check: a diagnostics channel that reports 0 on a clean
file proves nothing on its own, so the broken variant was needed to show it can actually fail.

**The `LSP` tool in Claude Code: STILL NOT VERIFIED, and it cannot be from inside a session
that was launched without the shim on `PATH`.** The plugin is installed and enabled, but a
`ToolSearch` for `LSP` in that session returned **no matching tool**. That is the expected
result, not a failure of the install: the plugin spawns the server by bare name from the
`PATH` of the process that launched Claude Code, and this session was started before `bin/`
existed. **Do not treat the evidence table above as proof that the `LSP` tool works** — it
proves the *server* works. The tool is a separate link, and only step 3 closes it.

### The one remaining step, concretely

```bash
cd /path/to/wordswipe
PATH="$PWD/.claude/lsp-runtime/bin:$PATH" claude
```

Then, in that new session:

1. Check `/plugin` → the Errors tab should be empty (no `Executable not found in $PATH`).
2. Have Claude edit or open a `.ts`/`.tsx` file — the server starts lazily on first contact
   with a matching extension.
3. Confirm an `LSP` tool is present, then exercise it: go-to-definition on `generateQuiz` in
   `src/screens/QuizScreen.tsx:77`, find-references on
   `src/utils/quizGenerator.ts:21` (expect 14), and check that diagnostics appear after an
   edit.

If the tool still does not appear in a *running* session, `/reload-plugins` applies plugin
changes; when the reload would add the `LSP` tool it may need `/reload-plugins --force`,
which costs one uncached request. A fresh session is the simpler path.

## One more step for agents

Per Claude Code's subagent docs, `tools:` in an agent definition is an **allowlist**. The four
WordSwipe agents that declare `tools: Read, Edit, Write, Bash, Skill` would therefore **not**
receive the `LSP` tool — it has to be named explicitly:

```yaml
tools: Read, Edit, Write, Bash, Skill, LSP
```

That change was **deliberately not made yet.** This repo has already measured that editing an
agent's `tools:` field can silently break it: a restrictive allowlist on `mobile-qa` removed
`ToolSearch` and broke all Mobile MCP access. Adding a tool name that does not yet exist in
the session is an unverifiable edit to a field known to be fragile here, so it waits until the
`LSP` tool is confirmed present. `mobile-qa` omits `tools:` entirely and would inherit `LSP`
automatically once active.

## Reverting

Delete this directory, delete the `enabledPlugins` entry from `../settings.json`, and run
`claude plugin uninstall typescript-lsp@claude-plugins-official` if step 2 was run. Nothing
else in the repo is affected, and the app's dependency tree was never touched.
