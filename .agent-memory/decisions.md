# Architecture Decisions Log

This file records significant technical and architecture decisions made across sessions.
Format: Date | Decision | Rationale | Implications

<!-- Agent: Tech Lead & Architect — append new decisions below -->

## Decisions

### Initial Architecture
- **Date**: Project Inception
- **Decision**: Multi-agent development kit with Universal Multi-Harness Architecture (OpenCode, Claude Code, Antigravity, OpenAI Codex).
- **Rationale**: Support diverse AI development tools from a Single Source of Truth (.agent-core/).
- **Status**: Accepted

### ADR-20261126: 5 Role-Based Agents + Pure Domain Skill Plugins (v3.0)
- **Date**: 2026-11-26
- **Decision**: Adopt Option B (Refined) for SaaS Kit v3.0 — consolidate 14 Senior Expert agent profiles into 5 thin auto-generated core role agents (`tech-lead`, `implementer`, `implementer-pro`, `qa`, `security-auditor`) inside `saas-kit-core` and convert the 8 domain squads into Pure Domain Skill + Rule + Script Plugins.
- **Rationale**: Eliminates 2,285 lines of drifting `.agent-core/agents/*.md` prose, decouples new domain plugins from `saas-kit-core`/presets (`O(1)` maintenance), aligns with 1–2 primary-agent UX, and preserves hard runtime primitives (`enableWriteTools: false`, `workspace: branch`, DAG, and 3-harness model tier parity).
- **Mandatory Mitigations**: (1) Harden `pre-tool-guard.mjs` to fail-closed on parse errors + enforce static Protected Paths (no fake dynamic PreToolUse `ownedPaths`); (2) `tech-lead` deterministic `git diff` + `gitnexus_detect_changes` scope gate before merging worker branches; (3) split `implementer` / `implementer-pro` for Claude Code & OpenCode static model parity; (4) Missing Squad detection via Router Skill presence; (5) `eval-harness.mjs` trace assertions (`>= 95%` `SKILL.md` read before edit).
- **ADR**: [ADR-20261126-role-based-agents-and-pure-skill-plugins.md](docs/adr/ADR-20261126-role-based-agents-and-pure-skill-plugins.md)
- **Status**: Accepted

### ADR-20261126-eval: 4-Tier Hermetic A/B Evaluation & Benchmark Framework (v2.1.0 vs v3.0)
- **Date**: 2026-11-26
- **Decision**: Adopt a 4-Tier Hermetic Paired Blind A/B Evaluation Framework comparing immutable baseline tag `v2.1.0` vs `v3.0` (Plan B) across Token Efficiency, Harness Quality, and Real Problem-Solving Capability.
- **Architecture**: Tier 0 (`0-token` CI `HCI >= 95%` + 3-harness parity); Tier 1 (`benchmark-context.mjs --baseline v2.1.0`); Tier 2A (`N >= 21` zero-hint routing/2-hop + 2 adversarial probes on `agy` verified strictly via `stream-json` `tool_use` events, gate `>= 95%` = `>= 20/21`); Tier 2B (`8` portable Node + Python stdlib real coding tasks × `k=2`, interleaved `A-B / B-A`, graded by SHA-256 hidden tests, Static Idiom Gate, Scope Gate, and negative IDOR/canary-leak security checks).
- **Mandatory Invariants**: (1) `git archive` + isolated `HOME`/plugin root/`ICM_DB_PATH` + Canary Preflight (no shared `.git` worktree); (2) Fail-closed Weighted USD Cost summing root `stream-json` + child subagent `transcript.jsonl` (`subagent_tokens == 0` → `INVALID`); (3) Quality-First Go/No-Go gate (`v3.0 >= v2.1.0` quality/pass rate & `<= v2.1.0` cost/tokens).
- **ADR**: [ADR-20261126-v3-ab-benchmark-evaluation-framework.md](docs/adr/ADR-20261126-v3-ab-benchmark-evaluation-framework.md)
- **Status**: Accepted

### ADR-20261127: Empirical Go/No-Go Evaluation Verdict (SaaS Kit v3.0.0 vs v2.1.0)
- **Date**: 2026-11-27
- **Decision**: **GO (Pragmatic Release)** — Approve `v3.0.0` (`feat/v3-role-based-agents`) for merge to `main` and release tagging upon user sign-off.
- **Rationale**: Verified 4-tier empirical A/B results demonstrate `-49.6%` Turn-1 eager tokens (`11,196 → 5,639`), `-64.3%` manifests/presets, `17/17 (100%)` Tier 2A accuracy on workspace-active squads + guardrails (vs `16/17` on `v2.1.0`), `6/6` strict Missing Squad Protocol compliance on inactive squads, `8/8 (100%)` Tier 2B real coding parity in clean Run 1 (`-2.67%` median USD cost, `-4.22%` total tokens), and `100/100 Grade A` security. Headless Run 2 `6/8` losses on `t02`/`t04` were caused by `agy -p` auto-denying interactive MCP permission prompts (`0` edits attempted), not a v3 defect.
- **ADR**: [ADR-20261127-v3-vs-v2-empirical-go-no-go-verdict.md](docs/adr/ADR-20261127-v3-vs-v2-empirical-go-no-go-verdict.md)
- **Status**: Accepted
