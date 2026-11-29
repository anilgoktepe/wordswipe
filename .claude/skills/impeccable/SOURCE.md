# Source and provenance

| | |
|---|---|
| Upstream | https://github.com/pbakaus/impeccable |
| Pinned commit | `2fc5e1459efbbf06d92c7306517c286bf12490cf` (2026-11-26) |
| Skill version | 4.11.1 |
| Upstream path | `.claude/skills/impeccable/` (51 files); `LICENSE` and `NOTICE.md` from the repo root |
| License | Apache-2.0, Paul Bakaus — see `LICENSE` and `NOTICE.md` |
| Installed | 2026-11-28, project scope only (`.claude/skills/`), **manual file copy** |
| Approved | User approved "only the necessary Impeccable design skill" on 2026-11-28 |

## Integrity

All **53** installed files are byte-identical to upstream at that commit, verified with
`git hash-object`. The blob SHAs live in `UPSTREAM-SHAS.txt` beside this file rather than in a
table here, because 53 rows of hex is not readable prose and a machine-checkable manifest is
more useful. Re-verify:

```bash
cd .claude/skills/impeccable
awk '!/^#/{print}' UPSTREAM-SHAS.txt | while read -r s p; do
  [ "$s" = "$(git hash-object "$p")" ] || echo "MISMATCH $p"
done
```

Contents: `SKILL.md`, 45 `reference/*.md`, 5 `reference/degraded/*.md`, `LICENSE`,
`NOTICE.md`. All 53 are markdown or licence text. **Every internal markdown link resolves** —
zero dangling references.

## What was deliberately NOT installed — and why it matters most here

The whole of upstream's `scripts/` directory (~1.73 MB) was left out. It is the only part of
Impeccable that is not prose:

| Not installed | Size | Why |
|---|---|---|
| `scripts/impeccable`, `scripts/impeccable.cmd` | 14.8 KB + 15.7 KB | The launcher. It runs a **native binary that is downloaded on first use** |
| `scripts/live-browser.js` + 3 helpers | ~595 KB | **Browser automation.** Web-only: it drives a DOM. WordSwipe is React Native; there is no browser to drive |
| `scripts/modern-screenshot.umd.js` | 29 KB | DOM screenshotting. Web-only, same reason |
| `scripts/data/font-index.json` | 1.1 MB | Web-font index. Irrelevant to a native app on SF Pro / Roboto |
| `scripts/engine-checksums.txt`, `VERSION`, `command-metadata.json` | small | Only meaningful with the launcher |

So this installation is **prose only**. Nothing here can execute.

### The engine: examined, and deliberately not fetched

`SKILL.md`'s Setup step 1 wants `scripts/impeccable context` run once per session. The
launcher's own comment is explicit: *"The launcher runs a self-contained binary that ships
next to it or is downloaded once on first run."*

The download behaviour was read line by line, and in fairness it is **well built**:

| Property | Finding |
|---|---|
| Source | `https://github.com/pbakaus/impeccable/releases/download` — **but this is a default, not an invariant**: launcher line 253 reads `base="${IMPECCABLE_DOWNLOAD_BASE:-…}"`, so the host is env-overridable. The checksum gate still applies |
| Pinned version | **0.1.31**, read from `scripts/VERSION` (launcher line 139). **Correction:** this file previously credited `ENGINE_VERSION`; that string appears **zero** times in the launcher and is only a label in a comment inside `engine-checksums.txt`. The value was right, the mechanism named was wrong |
| Integrity | Every **download** is checked against `scripts/engine-checksums.txt`, which ships in-repo and records a sha256 per platform asset (darwin-arm64: `0d96cf80…`) |
| Fail-closed, 3 ways | Refuses if the manifest has no checksum for that version/asset (line 258); refuses if no sha256 tool is available (297); refuses on mismatch (302). All `exit 127` |
| Fetcher | `curl` or `wget`, no pipe-to-shell anywhere |
| Cache | `${IMPECCABLE_HOME:-$HOME/.impeccable}` — **a user-level global cache**, outside the project |
| No engine | Exits 127 with manual instructions. It does not silently continue |

**Correction — "every binary is verified" would be wrong; "every *download* is verified" is
right.** The launcher has **two exec paths that are never hashed**, both found by the Phase 4
security review:

1. **Sibling binary** (line 145): `$dir/bin/<os>-<arch>/impeccable` is exec'd after only a
   version handshake. The launcher's own comment concedes this — *"A local build of the same
   version passes, which is why it is not hashed."*
2. **Unversioned home binary** (line 155):
   `home_bin="${HOME:-/nonexistent}/.impeccable/bin/impeccable"` is tried **before** the
   versioned cache, probe-verified only, no checksum.

**And the verdict above covers the launcher shell script only, not the engine itself.** The
native binary's own behaviour — network traffic, telemetry, file writes — cannot be read from
prose and was not reviewed. One hint that it is worth caring about:
`reference/new-work-comp.md:9` mentions a *"TELEMETRY line"* and a *"choice ping"* in engine
output. What that sends is **unverified**. That strengthens the decision not to fetch it.

**It was still not fetched, for four reasons:**

1. **This phase's pilot is read-only design evaluation.** The engine's jobs are
   `impeccable context` (load `PRODUCT.md`/`DESIGN.md`, neither of which exists here) and
   `shot` (browser screenshots — web-only). Neither is needed to read five React Native
   screens.
2. **It writes to a global cache** (`~/.impeccable`), and the task required that global or
   system-level installs be reported with alternatives rather than performed.
3. **Running a freshly downloaded native binary is the exact class of action the task
   forbade** ("do not run unverified binaries or remote scripts"). The sha256 check is real,
   but it proves the bytes match the manifest in the same repo — it is not independent
   attestation, and nothing here verified the manifest itself.
4. **The skill is designed to work without it.** `SKILL.md` carries an explicit path:

   > **Launcher unavailable:** On the first refusal or failure, don't retry; send a separate
   > message **before the next tool call**: "Context loading did not run; I'll read the
   > existing project context directly." Then read existing PRODUCT.md and DESIGN.md without
   > inventing missing context … launcher failure alone does not block either.

   So the degraded path is upstream's own design, not a workaround. **Follow it: say the one
   line, then read the project directly. Do not retry the launcher.**

### If the engine is ever wanted, two alternatives exist

**Correction:** this file previously said both "avoid the global cache". That is **not true
of A**. `IMPECCABLE_HOME` redirects only the *versioned cache* (line 159); the unversioned
`$HOME/.impeccable/bin/impeccable` path at line 155 is **hardcoded to `$HOME`** and is tried
first. So if that file ever exists, the launcher runs it — unhashed — regardless of
`IMPECCABLE_HOME`. Only B gives full control over which binary runs. Neither has been done.

```bash
# A. Redirect the cache into the project (same pattern as .claude/lsp-runtime/)
IMPECCABLE_HOME="$PWD/.claude/impeccable-runtime" .claude/skills/impeccable/scripts/impeccable context

# B. Point at a binary you have already vetted yourself
IMPECCABLE_BIN=/path/to/vetted/impeccable .claude/skills/impeccable/scripts/impeccable context
```

Either way `scripts/` has to be installed first, and downloading plus executing the engine is
a decision for the user, not for an agent.

## React Native / Expo compatibility — genuinely good

This is not a web-only skill wearing a native label. `reference/ios.md` opens:

> For native iOS / iPadOS apps: SwiftUI, UIKit, **React Native, Expo**, Flutter shipping to
> Apple hardware.

and its content is real HIG material: safe-area insets, tab bar for 2–5 top-level sections,
edge-swipe back must stay alive, **44×44 pt** minimum touch targets, Dynamic Type with no
hard-coded point sizes, 11 pt floor / 17 pt body, semantic system colours rather than raw hex
so Dark Mode and increased contrast keep working.

`reference/android.md` is the Material counterpart. `reference/audit.native.md` and
`reference/adapt.native.md` are the native variants of the audit and adapt playbooks, and
`SKILL.md`'s Commands table routes to the `.native` variant automatically on native platforms.

WordSwipe's mode under this skill's taxonomy is **Operate** — "the visitor completes a task …
app UI … scanability, consistency, native expectations, and the real usage scene outrank
expression." That is the correct reading for a vocabulary-learning app, and it is the
conservative one: Operate explicitly ranks native convention above visual ambition.

## Bounds — this skill is unusually assertive, so these matter

Impeccable is written to give an agent "the tools and permission" to act like a design
director. It is a strong voice. In this repo it is **advisory**, and `CLAUDE.md` outranks it
on every point below.

- **It cannot override the approval gates.** Nothing in it authorises a dependency change, a
  refactor, a native-config edit or a commit. `CLAUDE.md`'s "UI redesign yapma unless
  explicitly asked" hard constraint stands: this skill's whole vocabulary is redesign, and
  reading it is not permission to perform one.
- **Do not enable its hook, and the reason is sharper than it first looked.** `SKILL.md`
  documents `/impeccable hooks on`, and `reference/hooks.md:115` shows that for a Claude Code
  **project** install it writes the hook entry into **`.claude/settings.local.json`** — which
  is **gitignored** here (`.gitignore:50`). So a hook installed that way would take effect
  invisibly to git and to code review: nobody would see it in a diff. Installing hooks was
  explicitly excluded and new hooks sit behind `CLAUDE.md`'s approval gate regardless. The
  skill never enables it unasked — it is user-invoked — so this is a rule to keep, not a
  defect to fix.
- **Do not let it write `PRODUCT.md` or `DESIGN.md` unasked.** `init` and `document` create
  project files at the repo root. That is a scope change, not a design observation.
- **Sub-agent delegation — and a correction worth making precisely.** This file previously
  said the `reference/degraded/*` files "exist precisely for the no-sub-agent case, so the
  single-context path is upstream-supported". That is **half right**, and the halves matter.

  **For `critique` on native, there is no conflict at all, and the basis is stronger than
  what was written here.** `critique.md:33` says native platforms run *"Assessment A alone in
  this context and skip both sub-agent gates below … this is the complete native method and
  **carries no degraded banner**."* So on iOS, single-context critique is upstream's own
  first-class path — not a downgrade.

  That same line carries a **false-clean warning** of exactly the kind this repo has already
  been bitten by: *"Do **not** run `impeccable detect` on native source; its empty result
  reads as clean."* Same class as `find-polluter.sh` printing green when nothing ran.

  **For the other roles the conflict is real, and our deviation is deliberate.**
  `critique.md:36` defines "unavailable" as *"exactly one thing: no sub-agent/Task tool is
  exposed … **It does not mean inconvenient**,"* and every `reference/degraded/*.md` opens
  with *"This harness has no subagent capability."* Claude Code **does** expose `Task`, so
  those files' own precondition is not met here. WordSwipe's **"en az sayıda ajan"** rule
  still wins — but the honest framing is *"we are knowingly departing from upstream's gate"*,
  not *"upstream supports this"*. That applies to `finish-reviewer`, `motion-reviewer`,
  `documenter` and `asset-producer`.

- **Two approval-gate bypass phrasings, inert today but named for the record.**
  `reference/doctor.md:29` says to run `doctor --fix` and *"**Do not ask permission first**,
  and do not ask about them afterward"* — the most explicit gate-skip in all 53 files.
  `doctor.md:9` and `reference/hooks.md:55` name `npx impeccable update` / `npx impeccable
  install` as remedies; `npx` downloads **and runs** a package, which is behind
  `CLAUDE.md`'s global-install and dependency gates. All three are inert while `scripts/` is
  absent and all are user-invoked, but none of them is a licence.
- **Do NOT delete dead code, unused imports or unused dependencies on this skill's say-so.**
  Five places tell you to: `reference/polish.md:81` ("Remove debug output, dead code, unused
  imports, obsolete styles"), `polish.md:97` ("orphaned code"), `reference/extract.md:51`
  ("**Delete dead code**: Remove the old implementations"), `reference/distill.md:81`
  ("Remove unused code: Dead CSS, unused components, orphaned files") and
  `reference/optimize.md:47-48` ("Tree shaking", "Remove unused dependencies").

  `CLAUDE.md` is explicit the other way: *"önceden var olan ölü kodu silme — gördüysen söyle,
  dokunma."* And `optimize.md:48` would mean editing `package.json`, which is behind the
  dependency approval gate.

  The risk is not hypothetical and it lands on the worst file. A branch in Sentence Builder's
  strict-merge or verdict path can look dead while being reachable only from one verdict
  route; deleting it is how a structural fail gets overridden, which the Core Product Rules
  forbid outright. **Report what looks dead. Do not remove it.**

- **Discard every web-only instruction — and note which file this really bites.** Large parts
  of this skill assume CSS, the DOM and a browser: `reference/live.md` (42 KB of browser
  variant-picking), `live-setup.md`, `generate.md`, `visualize.md`, and the
  `impeccable shot <page>` verification loop in `SKILL.md`. WordSwipe has no browser. CSS,
  HTML and browser advice **must not** be translated onto React Native styles — a
  `StyleSheet` is not CSS, and hover states, media queries and `:focus` have no native
  equivalent.

  **The highest-risk file is `reference/craft-floor.md`, and it was missing from that list.**
  `SKILL.md:21` makes it **mandatory** — *"read craft-floor.md immediately before any UI edit,
  including small refinements"* — so it is the file an agent actually loads at the moment it
  is about to touch a native screen. Its content is among the most CSS-bound in the package:

  - `:12` — "body measure **65–75ch**, display max **6rem**, tracking floor **-0.04em**".
    In React Native `fontSize` and `letterSpacing` are **unitless points**; a string like
    `'6rem'` or `'-0.04em'` yields `NaN` or an invariant violation, and `ch` has no meaning.
  - `:13` — "**backdrop-filter, clip-path, mask**". None are RN style props; they are
    silently ignored.
  - `:14` — states including "**hover**" and "**keyboard focus**", which do not exist on
    touch. Auditing for them produces false positives.
  - `:15` — the whole "Browser surfaces" item (text selection, caret, custom scrollbars,
    focus rings, underline offset). No native analogue.

  `reference/harden.md` belongs in the same quarantine, and it carries **the most insidious
  example in the package**: `harden.md:267` shows `aria-describedby="username-hint"`. Applied
  literally in RN that prop is **silently dropped** — so accessibility looks fixed while
  nothing changed. The RN equivalents are `accessibilityLabel` / `accessibilityHint`. Given
  that this repo's real accessibility gap is exactly missing labels, that failure mode would
  be actively harmful.

  **Two lines in `craft-floor.md` are excluded by name**, beyond the CSS problem:
  - `:27` bans a kicker/eyebrow above a heading and orders *"delete the label and let the
    heading speak"* — deleting existing UI copy. `craft-floor.md:3` then declares bans
    un-overridable even by a pinned brief. `CLAUDE.md`'s "UI redesign yapma" and "İstenen
    feature dışındaki davranışları bozma" win; this is the closest thing to an authority
    claim in the package.
  - `:39` orders fetching and self-hosting a Google font via
    `impeccable font-fetch <Family>`, calling the nearest installed font *"a failure, not a
    fallback"*. That is a network asset download plus an asset addition. Inert today because
    `scripts/` is absent.
- **No measured claim without a measurement.** The same rule that bounds
  `react-native-best-practices` applies: this skill asks you to "verify by looking at the
  rendered result", and the only way to look at WordSwipe's rendered result is the iOS
  Simulator via `mobile-qa`. Findings read off source code are static inferences and must be
  labelled as such, separately from anything actually observed on a device.
