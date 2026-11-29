# Source and provenance

| | |
|---|---|
| Upstream | https://github.com/mattpocock/skills |
| Pinned commit | `bbadaa631c37af594e5a05c9cefacd9956136b18` (2026-11-27) |
| Upstream path | `skills/engineering/codebase-design/` |
| License | MIT, Copyright (c) 2026 Matt Pocock — see `LICENSE` |
| Installed | 2026-11-28, project scope only (`.claude/skills/`), no plugin, no marketplace, no MCP |

The three skill files are **byte-identical** to upstream at that commit. Verified with
`git hash-object` against the upstream tree's blob SHAs:

| File | Blob SHA |
|---|---|
| `SKILL.md` | `3f63c8146dd2604b419c929e9876b90c30d410e9` |
| `DEEPENING.md` | `cd94075cfd754d147555c5d747a16431ed4c7dd8` |
| `DESIGN-IT-TWICE.md` | `aebdc9f8c05b40d7832de38e2fd8380e1e5507ac` |
| `LICENSE` | `f1dd2c09108dde1a5f56097cee8461b3ea834499` |

Re-verify after any edit or upgrade with:

```bash
for f in SKILL.md DEEPENING.md DESIGN-IT-TWICE.md LICENSE; do
  git hash-object ".claude/skills/codebase-design/$f"
done
```

## What was deliberately not copied

- **`agents/openai.yaml`** — two lines of display metadata for OpenAI's agent interface
  (`display_name`, `short_description`). Carries no tools, no permissions, no agent
  definition. Irrelevant to Claude Code.
- **`GLOSSARY.md`** — a repo-root file that `DESIGN-IT-TWICE.md` tells you to include in
  sub-agent briefs. It is **Matt Pocock's own repo's** domain language (issue trackers,
  triage roles, `wayfinder` decision tickets) and has nothing to do with WordSwipe, so
  copying it would import vocabulary for a codebase we do not have. **That reference
  therefore dangles.** Where it says "GLOSSARY.md vocabulary", use WordSwipe's own domain
  language instead: lesson, flashcard, quiz, word pool, SRS, difficult word, learned word,
  Sentence Builder, verdict, correction trust, XP eligibility.

## Audit at install time

No shell commands, no network access, no hooks, no `mcpServers`, no write operations, and
no dependency on another skill. `SKILL.md` and `DEEPENING.md` are pure prose and TypeScript
illustrations. The only executable-looking content anywhere is the `git hash-object` loop in
this file, which this repo wrote.

## Precedence — this skill does not get the last word

`DESIGN-IT-TWICE.md` instructs the reader to "spawn 3+ sub-agents in parallel". WordSwipe's
`CLAUDE.md` requires the **fewest** agents a task needs and forbids opening one for small
work. **`CLAUDE.md` wins.** Use `DESIGN-IT-TWICE.md` only when the user asks for parallel
alternative designs, and then at the scale they asked for.

More generally: nothing in this skill overrides `CLAUDE.md`'s Hard Constraints, Core Product
Rules, agent task boundaries, or the approval gates in "Onay Gerektiren İşlemler". The skill
supplies vocabulary and design questions. It does not grant permission to restructure code —
WordSwipe forbids unrequested refactors, and "this module is shallow" is an observation to
report, not a licence to rewrite.
