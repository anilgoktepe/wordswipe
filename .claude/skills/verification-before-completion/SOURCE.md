# Source and provenance

| | |
|---|---|
| Upstream | https://github.com/obra/superpowers |
| Release | **v7.0.2**, tag commit `22f0b463e7a5e579904dd6211a520321035526f7` |
| Upstream path | `skills/verification-before-completion/`; `LICENSE` from the repo root |
| License | MIT, Copyright (c) 2025 Jesse Vincent — see `LICENSE` |
| Installed | 2026-11-28, project scope only (`.claude/skills/`) |
| Approved | User approved this skill by name for WordSwipe on 2026-11-28 |

## Integrity

| File | Blob SHA |
|---|---|
| `SKILL.md` | `7d45333cc4a49c57a80df6c1fe2fa777a207afbc` |
| `LICENSE` | `abf0390320aa14406af7a520b9b0739fdda9bf08` |

Byte-identical to upstream v7.0.2, verified with `git hash-object`. The user-level
Superpowers plugin copy on disk was also checked against upstream and matched, so this
vendored copy and the plugin copy agree today.

```bash
cd .claude/skills/verification-before-completion
for f in SKILL.md LICENSE; do echo "$(git hash-object "$f")  $f"; done
```

## Why a project copy instead of the user-level plugin

See `docs/automation-workflow.md` → "Superpowers — üç beceri proje kapsamına alındı" for the
full argument. The short version: the plugin's enablement was **measured changing between
sessions in this repo** (inactive in one, active in the next, with no repo change), so relying
on it makes agent access non-deterministic. A project copy is pinned, auditable and always
present.

## Audit

Zero shell commands, zero scripts, zero network references, zero external links, zero other
files. One self-contained prose document. Nothing to audit beyond its instructions.

## Fit with WordSwipe — the best of the three

This skill is **almost a restatement of rules `CLAUDE.md` already has**, which is why it
carries no conflicts:

| This skill | `CLAUDE.md` equivalent |
|---|---|
| "NO COMPLETION CLAIMS WITHOUT FRESH VERIFICATION EVIDENCE" | `## Dürüstlük kuralları`; `"bitti"nin ölçütünü baştan yaz: hangi komut, hangi çıktı` |
| "Tests pass → requires test command output: 0 failures" | `Paste the real totals from each run` (`test-engineer.md`) |
| "Agent completed → requires VCS diff, not the agent's report" | `Ajanlar arası çelişkiyi kanıtla çöz` |
| "Regression test works → requires red-green verified" | `Testin düzeltmeden önce gerçekten başarısız olduğunu gör` |

The row that earns its place most here is **"Agent said success" → "Verify independently"**.
This repo runs specialist sub-agents constantly, and their reports are model output with no
user authority. That row is the standing rule for reading them.

## Bounds

- It governs **how you report**, not what you may change. It grants no write permission and
  removes none of the approval gates.
- "Expressing satisfaction before verification" is listed as a red flag. Treat that as a ban on
  *claiming* success, not a ban on ordinary prose.
- When a verification command cannot be run at all — the tool is missing, the dependency is
  absent — the honest output is "not verified, and here is why", not a softened claim. That
  case has already come up twice in this repo: no profiler for performance work, and no
  RNTL for component tests.
