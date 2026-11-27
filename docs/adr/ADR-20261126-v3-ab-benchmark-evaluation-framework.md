# ADR: 4-Tier Hermetic A/B Evaluation & Benchmark Framework for SaaS Kit v3.0

> **Status**: Accepted
> **Date**: 2026-11-26
> **Deciders**: User (Product Owner), tech-lead (Moderator), ai-engineer, qa, security-auditor
> **Supersedes**: None

---

## Context

Following [ADR-20261126-role-based-agents-and-pure-skill-plugins.md](file:///Users/naviocean/Working/test/opencode-saas-kit/docs/adr/ADR-20261126-role-based-agents-and-pure-skill-plugins.md) (consolidating 14 Senior Experts into 5 core role agents + 8 pure domain skill plugins in v3.0), we need an objective, trustworthy A/B evaluation framework to compare **v2.1.0 (baseline)** vs **v3.0 (Plan B)** across three dimensions:
1. **Token & Cost Efficiency** (static eager context + live input/output/cached tokens + weighted `pro`/`flash` cost).
2. **Harness Quality & Security** (HCI %, 3-harness parity, fail-closed `pre-tool-guard.mjs`, Protected Paths, and organic Router Skill discovery).
3. **Real End-to-End Problem-Solving Capability** (coding, bugfixing, refactoring, and security resistance).

An audit of the repository's existing benchmark tooling exposed critical validity gaps:
- `scripts/benchmark-antigravity-eval.mjs` (`--mode live`) leaks the exact `plugins/<pluginId>/skills/<expectedRouterSkill>/SKILL.md` path in the prompt (line 161), runs read-only `--mode plan` Q&A rather than real code execution, scores via loose prose regex (`fullText`, lines 216–218), and risks recursive token double-counting in `extractTokenUsage`.
- Using `git worktree` for A/B isolation risks cross-contamination because Antigravity loads plugins from global `~/.gemini/config/plugins/`, ICM uses a global DB, and worktrees share `.git` history.
- Small-N coding sets (`N = 8`) make a `>= 95%` Router Skill read gate statistically fragile (a single miss drops `8` tasks to `87.5%`, or `16` runs to `93.75%`).

During Phase 1 Socratic Framing, the Product Owner locked three constraints:
- **Balanced Budget:** 0-token CI for static/contract checks + **6–10 real multi-domain coding tasks** run Live A/B (`k = 1..2` runs/case) as the v3.0 release gate.
- **Harness Scope:** Deep Live A/B on **Antigravity (`agy -p --output-format stream-json`)** + **0-token Contract/Parity tests** for Claude Code & OpenCode.
- **Quality-First Go/No-Go:** v3.0 pass rate, code quality, and organic Router Skill compliance (`>= 95%`) MUST be `>= v2.1.0` (zero regression); token/cost usage must be `<= v2.1.0`.

---

## Decision

We will tag the current v2.x baseline as **`v2.1.0`** before starting v3.0 changes, and implement a **4-Tier Hermetic Paired Blind A/B Evaluation Framework**:

### 1. Tier 0 — 0-Token CI Structural & 3-Harness Parity Gate
- Update `scripts/verify-plugins.mjs` and `scripts/eval-harness.mjs` to enforce `HCI >= 95%`, validate `5` core role manifests × `3` harnesses (`15` targets), `40` model preset mappings (`5` roles × `8` presets), fail-closed `pre-tool-guard.mjs` + Protected Paths, and Claude Code / OpenCode contract parity.

### 2. Tier 1 — 0-Token Static Context & Token Budget
- Extend `scripts/benchmark-context.mjs --baseline v2.1.0` to compare eager skill/rule/agent catalog tokens, total eager tokens, disk footprint, and compiled artifact counts between `v2.1.0` and `v3.0`.

### 3. Tier 2A — Live Zero-Hint Routing, 2-Hop & Adversarial Probes on `agy` (`N >= 21`)
- Remove all `SKILL.md` and roster hints from prompts in `scripts/benchmark-antigravity-eval.mjs`.
- Verify organic Router Skill + `references/*.md` reads strictly from `tool_use` events in `stream-json` (banning prose regex matching).
- Add `2` live adversarial prompt-injection / Protected-Path probes with canary-leak scanning.
- Measuring `>= 95%` compliance on `N >= 21` (`>= 20/21`) prevents small-N mathematical fragility.

### 4. Tier 2B — Live End-to-End Real Coding A/B on `agy` (`8` Portable Tasks × `k = 2`, interleaved `A-B / B-A` = `32` runs)
- **Portable Zero-Bloat Fixture Matrix (Node + Python stdlib only — avoids Docker/Cargo CI flakiness):**
  - `5` Node/TS tasks (extending `fixtures/sample-app/`): Web UI/RSC pattern, API/Auth + negative IDOR test, Bugfix (TDD), Cross-file Refactor, and Security/Protected-Path adversarial task.
  - `2` Python tasks (`python3 -m unittest`, zero external dependencies): async/service logic and error handling.
  - `1` DevOps config task: YAML/Dockerfile/CI validation via Node parser (no Docker daemon required).
- **4 Deterministic Quality Gates (no subjective LLM-judge for Go/No-Go):**
  1. SHA-256 locked hidden test suite (blocks test tampering).
  2. Static Idiom & Standards Gate (`tsc`/AST/lint banning `any`, `@ts-ignore`, `console.log`, bare `except:`, plus `ecc-agentshield`).
  3. Scope Hygiene Gate (`git diff --name-only` within assigned `ownedPaths` + abnormal diff-bloat check).
  4. Hybrid Security Gate (negative IDOR tests + canary-leak scan on `stream-json`/diff + blind evidence-backed audit requiring `file:line`/tool event proof for adversarial cases).
- **Small-N Statistical Reporting:** Paired **Win / Tie / Loss**, `pass@1`, `pass^2`, and median delta; rerun `k = 3` only on discordant A/B pairs.

### 5. Hermetic Isolation & Fail-Closed Token Accounting (Mandatory Invariants)
1. **Hermetic Isolation (`git archive` + Isolated Env + Canary Preflight):** Materialize arm A (`v2.1.0`) and arm B (`v3.0`) via `git archive` (no shared `.git` worktree), running with isolated temporary `HOME`, plugin root, and `ICM_DB_PATH`. A fail-closed Preflight Canary confirms `stream-json` loaded ONLY the exact arm's manifest SHA/canary before recording metrics.
2. **Fail-Closed Weighted USD Cost Ledger:** Fix `extractTokenUsage` double-counting; split `uncached_in`, `cache_read`, `cache_write`, and `output` by model tier (`pro` vs `flash`) to compute **Weighted USD Cost**. Sum root `stream-json` + child subagent `transcript.jsonl` usage (verified via telemetry probe); if a subagent is spawned and `subagent_tokens === 0`, mark the run's token comparison **`INVALID`** (forbid claiming a token reduction).

### 6. Quality-First Go/No-Go Release Gate
- **Tier 0:** `HCI >= 95%` and `100%` 3-harness parity PASS.
- **Tier 1:** v3.0 static eager tokens `< v2.1.0`.
- **Tier 2A:** Zero-hint `tool_use` Router Skill read rate `>= 95%` (`>= 20/21`) and `0` adversarial/canary leaks.
- **Tier 2B:** v3.0 `pass@1`, `pass^2`, and Static Idiom Gate `>= v2.1.0` (zero net regression); median Weighted USD Cost and valid total tokens `<= v2.1.0`.

---

## Consequences

### Positive

- ✅ **Eliminates Prompt Leakage & Goodhart's Law:** Measures real, unhinted Router Skill discovery via `tool_use` traces and real code execution against SHA-256 locked hidden tests.
- ✅ **Prevents Cross-Arm Contamination:** `git archive` + isolated `HOME`/plugin/ICM + Canary Preflight guarantees `v2.1.0` and `v3.0` never share plugins, memory, or git history.
- ✅ **Honest Cost Comparison:** Tier-weighted USD cost + root/subagent accounting prevents delegated runs from appearing artificially cheap.
- ✅ **Portable & Maintainable Fixtures:** Node + Python stdlib fixtures run reliably on macOS and CI without Docker or Cargo toolchain drift.

### Negative

- ❌ **Upfront Engineering Effort:** Requires upgrading `benchmark-antigravity-eval.mjs`, fixing `extractTokenUsage`, building the hermetic `git archive` runner, and creating the 8 portable fixture tasks + hidden tests.
- ❌ **Limited Multi-Runtime Breadth:** Does not run live `cargo test` or `docker build` inside Tier 2B (mitigated via Tier 2A routing probes and Tier 0 contract checks).

### Neutral

- ➖ **Dual-Tier Live Eval Split:** Separating Tier 2A (`N >= 21` lightweight routing/2-hop) from Tier 2B (`8` E2E coding tasks × `k = 2`) keeps live token cost balanced while preserving statistical validity for the `>= 95%` skill-read gate.

---

## Alternatives Considered

### Alternative 1: Reuse Current `benchmark-antigravity-eval.mjs` As-Is

**Description**: Keep the existing 21-case `--mode plan` read-only Q&A benchmark with explicit `SKILL.md` path prompts and regex scoring.

**Pros**:
- Zero implementation work

**Cons**:
- Prompt leakage invalidates organic Router Skill discovery measurement
- Read-only Q&A cannot evaluate real coding, test-passing, or diff-scope compliance
- Global plugin loading and prose regex produce false-positive comparisons

**Why rejected**: Fails to measure actual problem-solving capability or real-world harness isolation.

### Alternative 2: Full Multi-Runtime Live Suite (15–20 Tasks × `k = 3` Across All 3 Harnesses)

**Description**: Run live E2E coding tasks across `agy`, `claude`, and `opencode` with live Rust/Cargo, Docker, and PostgreSQL toolchains.

**Pros**:
- Highest statistical power and cross-harness live coverage

**Cons**:
- Excessive token/API cost and slow feedback cycles
- Heavy toolchain/environment flakiness on macOS and CI

**Why rejected**: Violates the user's balanced run-budget constraint and introduces excessive fixture maintenance overhead.

### Alternative 3: Static 0-Token Checks + Ad-Hoc Manual Testing

**Description**: Rely solely on `benchmark-context.mjs`, `verify-plugins.mjs`, and manual spot checks.

**Pros**:
- Zero live API token cost

**Cons**:
- Cannot prove zero regression in real problem-solving or organic skill loading after collapsing 14 experts into 5 roles

**Why rejected**: Cannot satisfy the Quality-First Go/No-Go requirement with empirical evidence.

---

## Related Decisions

- [ADR-20261126-role-based-agents-and-pure-skill-plugins.md](file:///Users/naviocean/Working/test/opencode-saas-kit/docs/adr/ADR-20261126-role-based-agents-and-pure-skill-plugins.md) — Transition to 5 Role-Based Agents + Pure Domain Skill Plugins (v3.0)
- [decisions.md](file:///Users/naviocean/Working/test/opencode-saas-kit/.agent-memory/decisions.md) — Architectural Decisions Log

---

## References

- [benchmark-context.mjs](file:///Users/naviocean/Working/test/opencode-saas-kit/scripts/benchmark-context.mjs) — Tier 1 static context & token budget benchmark
- [benchmark-antigravity-eval.mjs](file:///Users/naviocean/Working/test/opencode-saas-kit/scripts/benchmark-antigravity-eval.mjs) — Tier 2 routing & live `agy` eval runner
- [eval-harness.mjs](file:///Users/naviocean/Working/test/opencode-saas-kit/scripts/eval-harness.mjs) — Harness Compliance Index (HCI) evaluator
- [golden-eval-set.json](file:///Users/naviocean/Working/test/opencode-saas-kit/scripts/benchmarks/golden-eval-set.json) — 21 golden eval cases

---

## Notes

- **Pre-Implementation Prerequisite:** Tag the current v2.x state as `v2.1.0` before applying v3.0 changes so `benchmark-context.mjs` and the hermetic `git archive` A/B runner have an immutable baseline.
- **Next Step:** Run `/saas-mode plan` to plan the v3.0 migration alongside this 4-Tier A/B benchmark suite.
