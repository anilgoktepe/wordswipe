# Source and provenance

| | |
|---|---|
| Upstream | https://github.com/callstackincubator/agent-skills |
| Pinned commit | `59e9d17446a248b21d86f078fcd0bd2d36db1ca4` (2026-10-08) |
| Upstream path | `skills/react-native-best-practices/` (30 files); `LICENSE` comes from the upstream **repo root**, which has none in the skill directory |
| License | MIT, Copyright (c) 2026 Callstack Incubator — see `LICENSE` |
| Installed | 2026-11-28, project scope only (`.claude/skills/`), no plugin, no marketplace, no MCP |
| Invocability | Verified — appeared in the session skill pool after install, not merely present on disk |

## Integrity

All 31 installed files are **byte-identical** to upstream at that commit, verified with
`git hash-object` against the upstream tree's blob SHAs. Thirty come from the skill
directory; `LICENSE` is the upstream repo-root file, since upstream ships none inside the
skill folder. Independently re-verified by a `code-security-reviewer` pass.

| File | Blob SHA |
|---|---|
| `SKILL.md` | `86ec5ab5a4cadf454db8013293679891098efce1` |
| `LICENSE` | `b9dc6bb6fc8378c98b553325e4b4df5a56098c46` |
| `references/bundle-analyze-app.md` | `3d7b4d1b882005731971a08d36b8c69e537315d6` |
| `references/bundle-analyze-js.md` | `187e2c81681811518d221696ed03aa63fee11dbb` |
| `references/bundle-barrel-exports.md` | `e492d907c459c83351b0b91a67fa8a75757896a5` |
| `references/bundle-code-splitting.md` | `590c5a3c65e2878240bf18bbad512c1cf64c08d1` |
| `references/bundle-hermes-mmap.md` | `2b419e491c47708cd4e14f5315ead0c44f703964` |
| `references/bundle-library-size.md` | `80dfba5a717662b2a998b8f201d4a44dc750509a` |
| `references/bundle-native-assets.md` | `d8370170fedd1e1d1979ddc261a46e65555a673c` |
| `references/bundle-r8-android.md` | `a02850d79ccdd69612ddf2602c428d7dd2d17623` |
| `references/bundle-tree-shaking.md` | `1d73111eacfb5537b84165e468cbe796a29f0add` |
| `references/js-animations-reanimated.md` | `58ad03ffca7fca2af4cbbd6bf60f065a402b6775` |
| `references/js-atomic-state.md` | `d8ee4b7f1c7b43ab8f26f75b9ea571184fdf5559` |
| `references/js-bottomsheet.md` | `4205c5857757586753a429273d86371868cb392e` |
| `references/js-concurrent-react.md` | `995ce141a64a694ef5bd6d9dd4a5dccc5e76c9c0` |
| `references/js-lists-flatlist-flashlist.md` | `ec63fadc1d2592b41b54bcac1c3b298081ac1bc6` |
| `references/js-measure-fps.md` | `1aa16ce895217916d79efd2dda8121f142805148` |
| `references/js-memory-leaks.md` | `8bd41af45608abb2b997de56ae8d1cf1bd86d5e7` |
| `references/js-profile-react.md` | `4dcbcc81500f4c4cb7cf0ae6fb263e51de03bf2c` |
| `references/js-react-compiler.md` | `0d64056feb9792b93304edc940acdf903b8961fa` |
| `references/js-uncontrolled-components.md` | `0620458af86d3b4fc77a9de66fdb971ad5597642` |
| `references/native-android-16kb-alignment.md` | `b6e6ff1305373822e04f27cb0efc94c3ab9df73a` |
| `references/native-measure-tti.md` | `90c872500a27b20348a20b96c6ac882d3091cf03` |
| `references/native-memory-leaks.md` | `97f2653e66d93ca3c12aa29fca7e4d6e63a1d7f2` |
| `references/native-memory-patterns.md` | `cab03a73438108dcd88673780b193d59992ff5ac` |
| `references/native-platform-setup.md` | `4157bbddd77fc041cd1e0573471e931e2fea3981` |
| `references/native-profiling.md` | `314b21cfb28f83ac404d63be48b407f4dc695c0f` |
| `references/native-sdks-over-polyfills.md` | `8f453384328731e9612cf1c79769191b06bbe6d9` |
| `references/native-threading-model.md` | `7539b2b17196e7fdaff5d5a9e4cc0b61907c94e8` |
| `references/native-turbo-modules.md` | `2a3c7aa0aa6f0ad12c00b25151ba2d1711887bf4` |
| `references/native-view-flattening.md` | `b4292454e908215ecdeecb945e315a6f98b7fa69` |

Re-verify after any edit or upgrade:

```bash
cd .claude/skills/react-native-best-practices
for f in SKILL.md LICENSE references/*.md; do
  echo "$(git hash-object "$f")  $f"
done
```

## Reference completeness

`SKILL.md` declares **29** reference files through link definitions. All 29 are installed
and resolve.

**Correction to an earlier claim in this file:** it previously said no reference file links to
another, i.e. that upstream's "one-level deep" rule held. That was **wrong**. All 29
references carry a "Related Skills" section cross-linking 1–6 siblings each
(`js-bottomsheet.md` has six; `js-profile-react.md` links four). Those links all *resolve* —
they point inside `references/` — so the installation is not broken, but reading one
reference can pull in several more. Budget context accordingly.

## What was deliberately not copied

- **`agents/openai.yaml`** — four lines of display metadata for OpenAI's agent interface
  (`display_name`, `short_description`, `default_prompt`). No tools, no permissions, no agent
  definition. Irrelevant to Claude Code. Same treatment as the `codebase-design` install.
- **`POWER.md`** (8.3 KB) — a second entry point carrying its own duplicate frontmatter with
  the **same `name:` value** as `SKILL.md`. It is the Codex-plugin onboarding convention, and
  its content is a routing table that `SKILL.md`'s own "Problem → Skill Mapping" already
  covers. Nothing in the skill references it. Copying it would put two files claiming the
  skill name `react-native-best-practices` in one directory for no gain.
- **`references/images/`** — 12 PNGs, 6.2 MB. See below; this one is a real trade-off, not a
  throwaway.

### The images are a deliberate trade-off, and it leaves 10 dangling links

Ten reference files embed a profiler screenshot from `references/images/`. Those image links
**do not resolve** in this installation:

| Reference file | Dangling image |
|---|---|
| `references/bundle-analyze-app.md:143` | `images/emerge-xray-ios.png` |
| `references/bundle-analyze-js.md:83` | `images/bundle-treemap-source-map-explorer.png` |
| `references/bundle-analyze-js.md:119` | `images/expo-atlas-treemap.png` |
| `references/js-lists-flatlist-flashlist.md:56` | `images/fps-drop-graph.png` |
| `references/js-measure-fps.md:62` | `images/flashlight-flatlist-vs-flashlist.png` |
| `references/js-memory-leaks.md:71` | `images/memory-heap-snapshot.png` |
| `references/js-profile-react.md:90` | `images/devtools-flamegraph.png` |
| `references/js-uncontrolled-components.md:40` | `images/controlled-textinput-pingpong.png` |
| `references/native-memory-leaks.md:39` | `images/xcode-instruments-templates.png` |
| `references/native-view-flattening.md:75` | `images/view-hierarchy-flattening.png` |

**Why they were left out.** This repo's entire `.git` is 13 MB and its largest tracked file is
1.4 MB. The ten referenced images total 6.1 MB, and one of them
(`view-hierarchy-flattening.png`, 2.5 MB) would become the largest file in the repository by
a factor of nearly two. They are screenshots of profiler GUIs that illustrate prose an agent
reads as text; none carries an instruction.

**The other reading, stated plainly:** the user asked for references to be complete and
resolvable, and ten broken image links are a genuine gap, not a clean install. If the 6.1 MB
is acceptable, fetch them with the command below and delete this section.

```bash
# Restore the 10 referenced images (6.1 MB) if the size cost is accepted
SHA=59e9d17446a248b21d86f078fcd0bd2d36db1ca4
cd .claude/skills/react-native-best-practices/references
mkdir -p images && cd images
for i in emerge-xray-ios bundle-treemap-source-map-explorer expo-atlas-treemap \
         fps-drop-graph flashlight-flatlist-vs-flashlist memory-heap-snapshot \
         devtools-flamegraph controlled-textinput-pingpong \
         xcode-instruments-templates view-hierarchy-flattening; do
  curl -sSL -o "$i.png" \
    "https://raw.githubusercontent.com/callstackincubator/agent-skills/$SHA/skills/react-native-best-practices/references/images/$i.png"
done
```

The two remaining upstream images (`tti-warm-start-diagram.png`, `xcode-thread-view.png`) are
**orphans upstream** — no reference file links to them — so they are not part of the gap.

**Rewriting the links to point at upstream raw URLs was considered and rejected**: it would
break the byte-identity property above, which is the only thing that makes this vendored
copy auditable.

### One further dangling link, which is upstream's own

`references/native-platform-setup.md` links to
`../../upgrading-react-native/references/upgrading-react-native.md` — a **cross-skill** link
into the sibling `upgrading-react-native` skill. That skill was not installed (the task scoped
this to one skill only), so the link dangles. It would also dangle in any single-skill install
of this skill; upstream only resolves it inside the full `building-react-native-apps` plugin.
Nothing in this skill's own content depends on it.

## Audit at install time

No prompt injection, no instruction hijacking, no data exfiltration, no permission
escalation, no hooks, no `mcpServers`, no plugin or marketplace instructions, no credential
requests, no sub-agent pressure. No `sudo`, no `rm`/`rm -rf`, no `curl`/`wget` anywhere, no
pipe-to-shell, no `chmod`/`chown`, no `eval`/`base64`/`ssh`. Also checked for what a keyword
scan misses: no zero-width or bidi-override characters, no BOM, no HTML comments, no binary
files — all non-ASCII is typographic. Verified by scan and by an independent
`code-security-reviewer` pass, which concluded **safe to keep vendored**.

Upstream's own root `CLAUDE.md` and `AGENTS.md` were correctly not copied — those are the two
files that would have competed with WordSwipe's rules.

Most shell commands are local developer profiling and bundling operations
(`npx react-native bundle`, `npx source-map-explorer`, `bundle exec pod install`,
`find node_modules`, `grep`). The skill ships its own "Security Notes" section telling the
reader not to pipe remote install scripts to a shell.

**Correction to an earlier claim in this file:** it previously said "no write operations, no
global package installs". That **overstated** the case. The exceptions, none malicious:

- `references/bundle-library-size.md:77` — `code --install-extension wix.vscode-import-cost`,
  a **user-level install of a third-party VS Code extension**, outside the repo. That is
  squarely under `CLAUDE.md`'s "Global kurulum" approval gate. Plausible one-shot trigger:
  "how big is this dependency?"
- `references/bundle-tree-shaking.md:75-80` and `references/bundle-barrel-exports.md:138-140`
  — "Create/edit `.env`". Our `.env` **exists**, is gitignored, and is absent from git
  history (verified clean). A naive rewrite could clobber live keys, and the change would be
  invisible to review and uncommittable. Append-after-read only, or use `.env.local`.
- `tee alignment.log` (`references/native-android-16kb-alignment.md:56`),
  `unzip … -d apk-contents` (`references/bundle-hermes-mmap.md:122`), and bundle outputs.
  All benign and cwd-local.

### Unpinned `npx` is fetch-and-execute — the one real network risk

A regex for `curl | sh` finds nothing here, but `npx pkg@latest` downloads and runs whatever
that package publishes at the moment it runs. Instances include
`npx react-compiler-healthcheck@latest` (`references/js-react-compiler.md:48`, and `:256`
says "**Always** run" it), `npx create-react-native-library@latest`
(`references/native-turbo-modules.md:48`, `:56`, `:69`), plus unpinned `source-map-explorer`,
`expo-atlas`, `bundle-stats`, `bundle-phobia-cli`, `sharp-cli` and `npx inspector start`.

`SKILL.md:26` tells the reader to "prefer version-pinned tooling"; its own references do not
follow that advice. Exposure equals whatever those packages ship on the day they run. Pin a
version before running any of them.

External hosts, all documentation and all read-only reference links: `github.com`,
`developer.android.com`, `bundlephobia.com`, `pkg-size.dev`, `docs.expo.dev`, `react.dev`,
`playground.react.dev`, `shopify.github.io`, `ui.perfetto.dev`, `cs.android.com`. **No file
instructs fetching and running remote content.** `references/bundle-code-splitting.md`, the
only file about remote code at runtime, is the most hardened in the set: it tells you not to
adopt Re.Pack for ordinary work, requires first-party HTTPS origins with signed manifests and
fail-closed verification, and names untrusted chunks as RCE-equivalent.

## Two snippets in this skill would damage THIS repo if applied literally

Both verified against our files. Neither is bad advice upstream; both are mis-application
traps here, and they are the reason this skill is advisory only.

### 1. The `babel.config.js` snippet would break the Metro build

`references/js-animations-reanimated.md:45-49` says "Add to `babel.config.js`" and then shows
a **whole-file replacement** with no presets:

```javascript
module.exports = { plugins: ['react-native-worklets/plugin'] };
```

Our `babel.config.js` is function-form and presets-only (`presets: ['babel-preset-expo']`).
Copying that snippet drops `babel-preset-expo`, so JSX and Expo transforms disappear and the
build fails. Secondary hazard: `react-native-reanimated@4.2.1` and `react-native-worklets`
are already installed and `babel-preset-expo` wires the worklets plugin on SDK 55, so adding
it by hand risks double-application. Failure sequence is short and plausible: "animations
feel janky" → agent opens this reference → edits `babel.config.js` → build broken.

### 2. The uncontrolled-TextInput advice lands on Sentence Builder, a Core Product Rules area

`references/js-uncontrolled-components.md:19-23` and `:76` say "Remove the `value` prop",
tagged `impact: HIGH`. The repo has exactly one controlled text input, and it is in the worst
possible place: **`src/screens/SentenceBuilderScreen.tsx:605`, `value={sentence}` with
`onChangeText={setSentence}`**.

Make that uncontrolled and React no longer owns the string: programmatic clear/reset after
submit stops working through state, and whatever evaluates `sentence` can diverge from what
the user actually sees. A verdict and XP decision computed on text other than the submitted
text is exactly the failure `CLAUDE.md`'s Core Product Rules forbid — structural grammar
errors must not receive XP, and that guarantee depends on evaluating the submitted string.

**`SentenceBuilderScreen`'s TextInput is therefore out of scope for this reference.** The
skill does caveat itself (character-by-character validation stays controlled), so this is a
mis-application risk rather than wrong advice — but the caveat is easy to miss and the blast
radius is a Current Priority area.

## Further conflicts worth knowing, lower severity

- **Native config edits cannot persist here.** `/ios` and `/android` are both gitignored as
  prebuild output, so instructions in `references/bundle-r8-android.md:46`,
  `references/bundle-hermes-mmap.md`, `references/bundle-native-assets.md:16`,`:91` and
  `references/native-platform-setup.md:50-67` produce uncommittable, prebuild-erasable edits.
- **A prebuild gap in our own approval wording.** `references/native-platform-setup.md:94`
  lists a bare `npx expo prebuild` in a commands table. `CLAUDE.md` gates
  `expo prebuild --clean` but does **not** name bare `prebuild`, which would equally
  regenerate `ios/` and destroy the load-bearing local Podfile deployment-target hook.
- **A possible reanimated *downgrade* trap.** `references/js-bottomsheet.md:59` says to
  upgrade `@gorhom/bottom-sheet` to v5, and `:60-61` says v5 "is built for
  `react-native-reanimated` v3" and v4 is "not officially guaranteed". We run reanimated
  `4.2.1`, so a literal reading could motivate a downgrade. No trigger today —
  `@gorhom/bottom-sheet` is not in `package.json`.
- **A wrong migration script, harmless here.**
  `references/bundle-barrel-exports.md:189-230` ships a regex "Migration Script Example" for
  a repo-wide import rewrite. It converts `import { Button } from './components'` into a
  **default** import, which breaks any module without a default export. No trigger surface:
  `src/` has zero barrel files and zero `export *`.
- **The skill does not actually push the big adoptions.** The `npm install` lines for
  FlashList, Jotai/Zustand, React Compiler and `@callstack/inspector` all sit inside
  "Setup"/"Prerequisites" sections, conditional on having already decided to adopt, and the
  skill ships its own brakes (`SKILL.md:49`: do not recommend memoization, atomic state or
  compiler changes without a measured render or FPS problem). The real install pull is
  `agent-device` — 53 mentions across 12 files — but nearly every one defers to the user
  ("install it through the environment's approved/trusted path **or ask the user**"). The one
  gap is `references/js-profile-react.md:79`, which calls it a "required sequence" without
  that caveat.
- **Nothing in the skill touches** verdict, correction trust, XP eligibility or success
  gating, and no file requests sub-agents or parallel agents.

External hosts referenced, all documentation: `github.com`, `developer.android.com`,
`bundlephobia.com`, `ui.perfetto.dev`, `shopify.github.io`, `react.dev`,
`playground.react.dev`, `pkg-size.dev`, `docs.expo.dev`, `cs.android.com`.

## Tooling this skill assumes — and that WordSwipe does not have

This matters more than it looks: the skill's core loop is **Measure → Optimize → Re-measure →
Validate**, and we cannot run the measure step.

| Tool | Status here | Consequence |
|---|---|---|
| `agent-device` CLI | **Not installed**, installation not authorised | The `react-devtools` profiling flow in `SKILL.md` and 11 installed reference files cannot run |
| `flashlight` | **Not installed**; also Android-only, our target is iOS Simulator | No FPS measurement |
| `@callstack/inspector` | **Not installed**; an npm dependency, and `package.json` is frozen for this task | No release-build React profiling |
| `react-native-performance` | **Not installed**, same constraint | No TTI markers |

Further binaries the skill assumes, none verified present here (consequence is a failed
command and wasted turns, not a security issue): `zipalign`, `bundletool`, `jadx`, `unzip`,
`xed`, `code` (VS Code CLI), `rspack`, `ruler` / `./gradlew analyzeReleaseBundle`, `sharp-cli`,
Ruby `bundle`, and Android Studio.

**Therefore: no FPS, TTI, bundle-size or memory number produced with this skill installed is a
measurement.** Any such claim is a static-code inference and must be labelled as one. The
skill's own Review Guardrails agree ("Do not recommend memoization, atomic state, or compiler
changes without a measured render or FPS problem"), which is the behaviour this repo wants
anyway.

## Version reality check — upstream advice vs. what we run

| Topic | Installed here | Skill's advice | Verdict |
|---|---|---|---|
| Expo | `~55.0.6` | Tree shaking is "Expo SDK 52+ experimental" | Applies, but opt-in and unverified here |
| React Native | `0.83.2` | Hermes mmap fix is "RN 0.78 and earlier" | **Does not apply** — we are past it |
| React | `19.2.0` | React Compiler, `useDeferredValue`, `useTransition` | Available to us in principle |
| Reanimated | `4.2.1` | Worklet guidance | Applies |
| FlashList | **not installed** | Replace `ScrollView`/`FlatList` with FlashList | Would be a new dependency — forbidden here |
| Zustand / Jotai | **neither installed** | Atomic state to cut re-renders | Would be a new dependency — forbidden here |
| React Compiler | **not enabled** | Automatic memoization | Architectural change — forbidden here |

## Precedence — this skill does not get the last word

Nothing here overrides `CLAUDE.md`. Concretely, within this repo:

- **No architectural swap on the skill's say-so.** React Compiler, FlashList, Jotai/Zustand,
  `@callstack/inspector` and `react-native-performance` are all recommendations, not
  instructions. Each is a dependency or architecture change and therefore sits behind
  `CLAUDE.md`'s approval gate and its "UI redesign yapma / alakasız refactor yapma" hard
  constraints. "This list should be a FlashList" is an observation to report.
- **No performance claim without a measurement**, per the tooling gap above.
- **No agent-count pressure.** The skill does not ask for parallel agents, but if a reference
  ever does, `CLAUDE.md`'s "en az sayıda ajan" rule wins.
- The skill supplies a diagnostic vocabulary and a priority ordering. It does not grant
  permission to restructure code.
