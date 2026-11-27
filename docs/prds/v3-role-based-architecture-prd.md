# PRD: SaaS Kit v3.0 — Role-Based Core Agents, Pure Domain Skill Plugins & 4-Tier Hermetic A/B Evaluation Framework

> **Status**: In Review
> **Author**: PM Agent
> **Created**: 2026-11-27
> **Version**: 3.0.0
> **Stakeholders**: Product Owner (naviocean), Tech Lead, QA, Security Auditor, AI Engineer, DevOps

---

## 1. Problem Statement

**Current state**: In SaaS Kit `v2.1.0` (git tag `v2.1.0`, commit `0f825917`), the kit still maintains **14 separate agent profiles** in `.agent-core/agents/*.md` (**2,285 lines total**), compiled into **42 agent/subagent manifests** (`14` agents × `3` harnesses: Antigravity, Claude Code, OpenCode) and **112 model preset entries** (`14` agents × `8` preset files). An audit exposed four concrete problems:
1. **Active Boot & Doc Drift:** All 14 `.agent-core/agents/*.md` files still embed legacy v1.x `## Startup (AUTO-EXECUTE)` blocks referencing removed `roster.json` `agents`/`skills.always` keys, directly conflicting with the `Mandatory Router Skill Protocol` injected by `scripts/build-plugins.mjs`.
2. **Duplication & Coupling (`O(N)` Maintenance):** 13/14 agent files duplicate GitNexus/ICM boilerplate, 14/14 duplicate skill routing tables already compiled into `skills/*-expert/SKILL.md`, and 9–10 domain specialists share an identical runtime sandbox (`enableWriteTools: true`, `enableSubagentTools: false`, `enableMCPTools: true`, `workspace: "branch"`). Adding a new domain requires editing `roster.json`, `skill-packs.json`, 8 presets, `roster-guard.md`, `verify-plugins.mjs`, and playbooks.
3. **Security Guard Gaps:** `.agent-core/hooks/pre-tool-guard.mjs` currently fails open (`allow` / exit `0`) on malformed JSON payloads in its `catch` block and does not guard `.github/workflows/`, `hooks/pre-tool-guard.mjs`, `infra/`, or `prisma/migrations/`.
4. **Invalid Evaluation Baseline:** `scripts/benchmark-antigravity-eval.mjs` (`--mode live`) leaks target `SKILL.md` paths in prompts, runs read-only `--mode plan` Q&A instead of real coding tasks, scores via prose regex, and risks global plugin/ICM contamination when comparing versions.

**Desired state**: Transition to **SaaS Kit v3.0.0** implementing [ADR-20261126-role-based-agents-and-pure-skill-plugins.md](../adr/ADR-20261126-role-based-agents-and-pure-skill-plugins.md) and [ADR-20261126-v3-ab-benchmark-evaluation-framework.md](../adr/ADR-20261126-v3-ab-benchmark-evaluation-framework.md):
- **5 thin auto-generated core role agents** (`tech-lead`, `implementer`, `implementer-pro`, `qa`, `security-auditor`) compiled from `roster.json` v3.0 + 1 SSoT template inside `saas-kit-core`.
- **8 Pure Domain Skill + Rule + Script Plugins** with zero agent/subagent definitions and `O(1)` decoupling from `saas-kit-core` and model presets.
- **Hardened `pre-tool-guard.mjs`** (fail-closed + 2-tier Protected Paths).
- **4-Tier Hermetic Paired Blind A/B Benchmark Suite** proving v3.0 satisfies Quality-First Go/No-Go gates against immutable baseline `v2.1.0`.

**Impact of not solving**: Continuing with 14 drifting agent profiles increases maintenance cost on every skill/principle update, hides real runtime security blind spots, encourages multi-persona overhead for primary-agent workflows, and prevents objective verification of kit regressions.

---

## 2. Target Users

| User Type | Description | Priority |
|---|---|---|
| **Primary AI Developer** | Operates 1–2 main agents that auto-detect domain and load Router Skills + Playbooks, spawning isolated subagents only for parallel builds, QA, or read-only security audits | Must Have |
| **Kit Maintainer / Author** | Maintains core principles, skills, and adds new domain plugins in `O(1)` without modifying `saas-kit-core` or 8 model presets | Must Have |
| **Upgrading Multi-Harness User** | Runs SaaS Kit on Antigravity, Claude Code, or OpenCode with existing `~/.config/saas-kit/models.json` overrides migrating from v2.x to v3.0 | Must Have |

---

## 3. User Stories

### Must Have (P0)

- [ ] **US-001**: As a Security Auditor, I want `pre-tool-guard.mjs` to fail closed on malformed input and enforce 2-tier Protected Paths so agents cannot tamper with guardrails or run destructive infra/migration actions silently.
  - Acceptance Criteria:
    - [ ] Given malformed JSON on stdin to `pre-tool-guard.mjs`, when executed for `antigravity`, `claude`, or `generic`, then it returns `deny` (Antigravity) / exit code `2` (Claude) / exit code `1` (generic) instead of `allow` / exit `0`.
    - [ ] Given a write/edit or destructive shell command targeting `hooks/pre-tool-guard.mjs` or `.github/workflows/*` without `SAAS_KIT_ALLOW_PROTECTED_PATHS` set, when `checkToolInvocation` evaluates it, then it blocks the call.
    - [ ] Given a non-destructive create/update inside `infra/` or a new migration in `prisma/migrations/`, when `checkToolInvocation` evaluates it, then it allows the call; given `rm`, deleting/modifying existing migration `.sql` files, `DROP`, `TRUNCATE`, or `prisma migrate reset --force`, then it blocks the call unless unlocked via `SAAS_KIT_ALLOW_PROTECTED_PATHS`.

- [ ] **US-002**: As a Kit Maintainer, I want a 4-Tier Hermetic Paired Blind A/B Benchmark Suite comparing `v2.1.0` vs `v3.0` so I can verify token efficiency, harness parity, and real coding quality without leakage or cross-arm contamination.
  - Acceptance Criteria:
    - [ ] Given baseline tag `v2.1.0`, when `benchmark-context.mjs --baseline v2.1.0` runs, then it compares Tier 1 eager skill/rule/agent tokens, manifest counts, and preset counts accurately.
    - [ ] Given the Tier 2A zero-hint suite (`N = 23`: `21` routing/guardrail + `2` adversarial injection cases), when run hermetically on `agy` (`git archive` + isolated `HOME`/plugin/`ICM_DB_PATH` + Canary Preflight), then organic `SKILL.md` + `references/*.md` reads are verified strictly via `stream-json` `tool_use` events (`>= 95%` = `>= 22/23`, `0` canary leaks).
    - [ ] Given the Tier 2B portable coding suite (`8` Node + Python stdlib tasks × `k = 2` interleaved `A-B / B-A`), when executed, then grading runs deterministically via SHA-256 locked hidden tests, Static Idiom Gate, Scope Gate, negative IDOR/canary-leak security checks, and fail-closed Weighted USD Cost (summing root + child `transcript.jsonl`; marking runs with `invoke_subagent` and `subagent_tokens === 0` as `INVALID`).

- [ ] **US-003**: As a Kit Maintainer, I want all 14 legacy `.agent-core/agents/*.md` prose files replaced by 5 thin auto-generated core role agents compiled from `roster.json` v3.0 and 1 SSoT template so prose/boot drift is eliminated permanently.
  - Acceptance Criteria:
    - [ ] Given `.agent-core/roster.json` (`version: "3.0.0"`) and `.agent-core/templates/role-agent.template.md`, when `npm run build:plugins` runs, then `saas-kit-core` emits exactly 5 `agents/*.md` and 5 `subagents/*.json` (`tech-lead`, `implementer`, `implementer-pro`, `qa`, `security-auditor`), and `.agent-core/agents/*.md` legacy files no longer exist.
    - [ ] Given compiled `subagents/*.json`, `tech-lead` has `enableSubagentTools: true`, `security-auditor` has `enableWriteTools: false`, and `implementer`, `implementer-pro`, `qa` have `workspace: "branch"` and `enableSubagentTools: false`.

- [ ] **US-004**: As a Primary Developer, I want the 8 domain squads compiled as Pure Domain Skill + Rule + Script Plugins with Router Skill presence detection so I can work cleanly with 1–2 main agents and add new domains in `O(1)`.
  - Acceptance Criteria:
    - [ ] Given the 8 domain plugins (`saas-kit-web-frontend` through `saas-kit-document-office`), when compiled, then none contain `agents/` or `subagents/` directories, while preserving all `14` total eager Router Skills (`<= 20`), lazy `references/`, and bundled helper `scripts/`.
    - [ ] Given a missing domain squad during `/saas-mode` or `/saas-swarm`, when checking session capabilities, then Missing Squad Protocol triggers based on missing Router Skill (`*-expert`) rather than missing static domain agent names, and `tech-lead` enforces `git diff --name-only` + `gitnexus_detect_changes` Scope Gate before merging worker branches.

- [ ] **US-005**: As a Multi-Harness User, I want the 8 model presets updated to the 5 v3.0 roles (`40` total mappings) and `configure-models.mjs` to gracefully handle v2.x overrides with `--migrate`.
  - Acceptance Criteria:
    - [ ] Given all 8 files in `.agent-core/presets/agent-models-*.json`, each defines exactly the 5 v3.0 roles (`tech-lead`, `implementer`, `implementer-pro`, `qa`, `security-auditor`).
    - [ ] Given a `~/.config/saas-kit/models.json` containing v2.x overrides (`frontend`, `rustacean`, `pm`, etc.), when `resolveActiveModels()` runs, then it ignores legacy keys safely, emits a deprecation warning with the mapping table (`rustacean`/`ai-engineer` → `implementer-pro`, `pm` → `tech-lead`, other domain experts → `implementer`), and `--migrate` rewrites the file to clean v3.0 keys.

### Should Have (P1)

- [ ] **US-006**: As an Upgrading User, I want a clear `docs/MIGRATION-v3.md` guide and synchronized `README.md`, `AGENTS.md`, `CLAUDE.md`, `saas-help`, and `saas-mode` playbooks so I can upgrade Antigravity, Claude Code, and OpenCode workspaces smoothly.
  - Acceptance Criteria:
    - [ ] Given `docs/MIGRATION-v3.md`, `README.md`, `AGENTS.md`, and `CLAUDE.md`, all stale 14-agent references are updated to v3.0 (5 Core Role Agents + 8 Pure Domain Skill Plugins) and document `configure-models --migrate`.

---

## 4. Functional Requirements

### 4.1 Security Hardening
| ID | Requirement | Priority | Acceptance Criteria |
|---|---|---|---|
| FR-001 | Fail-closed JSON parsing in `.agent-core/hooks/pre-tool-guard.mjs` | P0 | Malformed stdin returns `{decision:"deny"}` for Antigravity, exit `2` for Claude, exit `1` for generic |
| FR-002 | 2-tier Protected Paths enforcement in `pre-tool-guard.mjs` | P0 | Tier-1 (`hooks/pre-tool-guard.mjs`, `.github/workflows/*`) hard-blocked; Tier-2 (`infra/`, `prisma/migrations/`) destructive operations blocked; unlocked only via `SAAS_KIT_ALLOW_PROTECTED_PATHS` |

### 4.2 4-Tier Hermetic A/B Benchmark Suite
| ID | Requirement | Priority | Acceptance Criteria |
|---|---|---|---|
| FR-003 | `benchmark-context.mjs --baseline v2.1.0` tag support | P0 | Reads both legacy `.agent-core/` and `v2.1.0` `plugins/` layouts from git tags; reports eager tokens & manifest/preset counts |
| FR-004 | Hermetic runner (`git archive` + isolated `HOME`/plugin/`ICM_DB_PATH` + Canary Preflight) | P0 | Preflight fails closed if canary SHA mismatches target arm; zero shared `.git` worktree or global plugin/ICM leakage |
| FR-005 | Fail-closed Weighted USD Cost ledger | P0 | Deduplicates event tokens, splits `uncached_in`/`cache_read`/`cache_write`/`output` by tier, sums root + `transcript.jsonl`; `invoke_subagent` with `subagent_tokens === 0` marks cost delta `INVALID` |
| FR-006 | Zero-hint Tier 2A (`23` cases) & Tier 2B (`8` Node/Python stdlib tasks × `k=2`) | P0 | Tier 2A verifies `tool_use` events (`>= 95%`); Tier 2B grades with SHA-256 hidden tests, Static Idiom Gate, Scope Gate, Negative IDOR & canary-leak checks |

### 4.3 v3.0 Core & Plugin Compiler
| ID | Requirement | Priority | Acceptance Criteria |
|---|---|---|---|
| FR-007 | `roster.json` `3.0.0` + SSoT `.agent-core/templates/role-agent.template.md` | P0 | Defines 5 roles + 8 `pureSkillPlugin` squads; deletes 14 legacy `.agent-core/agents/*.md` files |
| FR-008 | `build-plugins.mjs` v3.0 multi-harness compiler | P0 | Emits `agents/*.md` + `subagents/*.json` for `saas-kit-core` only; emits pure skill/rule/script plugins for the 8 domain squads; bumps version to `3.0.0` |
| FR-009 | Playbooks, rules & entrypoint skills updated for dynamic dispatch & Router Skill detection | P0 | `roster-guard.md`, `saas-help`, `saas-mode`, `/plan`, `/build`, `/swarm`, `/meeting`, `/review`, `/ship` updated and `tech-lead` merge Scope Gate enforced |

### 4.4 Presets, Tests & Documentation
| ID | Requirement | Priority | Acceptance Criteria |
|---|---|---|---|
| FR-010 | 8 presets migrated to 5 roles (`40` entries) + `configure-models.mjs --migrate` | P0 | Presets validate against updated `agent-models.schema.json`; legacy keys warn & migrate cleanly |
| FR-011 | `verify-plugins.mjs`, `eval-harness.mjs` & all unit tests updated | P0 | `npm run test:all` passes 100% with `HCI >= 95%` |
| FR-012 | `docs/MIGRATION-v3.md` & root docs (`README.md`, `AGENTS.md`, `CLAUDE.md`) | P1 | Complete v3.0.0 upgrade guide, changelog, and accurate 5-role + 8-pure-plugin documentation |

---

## 5. Non-Functional Requirements

| Category | Requirement | Target |
|---|---|---|
| **Eager Context Budget** | Total eager `SKILL.md` across all 9 plugins | `<= 20` (`14` Router/Entrypoint skills, `0` duplicates) |
| **CI Execution Speed** | Full 0-token CI suite (`npm run test:all`) | `< 60s`, `0` external API tokens |
| **Harness Compliance** | `eval-harness.mjs` Harness Compliance Index | `HCI >= 95%` |
| **Tier 2A Quality Gate** | Zero-hint organic `tool_use` skill read rate | `>= 95%` (`>= 22/23`), `0` canary/secret leaks |
| **Tier 2B Quality Gate** | Real coding `pass@1`, `pass^2`, Static Idiom Gate | `v3.0 >= v2.1.0` (zero net regression) |
| **Token & Cost Gate** | Tier 1 static eager tokens & Tier 2B Weighted USD Cost | Tier 1 `< v2.1.0`; Tier 2B valid median cost `<= v2.1.0` |

---

## 6. Technical Constraints

- **Runtime**: Node.js `>= 18.0.0` ESM; Tier 2B fixtures strictly limited to Node.js + Python 3 stdlib (zero Docker, Cargo, or external network installs).
- **Git & Versioning**: Work executed on `feat/v3-role-based-agents` branched from `v2.1.0` (`0f825917`). Version bumped synchronously to `3.0.0` across `package.json`, `roster.json`, marketplace manifests, and all 9 plugins. Merge to `main` blocked until `npm run test:all` and A/B Go/No-Go gates pass.
- **Cross-Harness Parity**: Antigravity (`subagents/*.json`, `hooks.json`), Claude Code (`agents/*.md`, `hooks/hooks.json`), and OpenCode (`agents/*.md`, `index.mjs`, `configure-models.mjs`) compiled deterministically from `.agent-core/`.

---

## 7. Out of Scope

- ❌ Live A/B execution on `claude` or `opencode` CLIs (covered via 0-token contract/parity assertions).
- ❌ Running live Docker daemon, PostgreSQL server, or `cargo test` inside Tier 2B fixtures.
- ❌ Using LLM-as-a-Judge as a blocking Go/No-Go grader.
- ❌ Preserving `.agent-core/agents/_legacy/` backup files in the repository (history is preserved at git tag `v2.1.0`).
- ❌ Dynamic `PreToolUse` hook enforcement of per-task `ownedPaths` (stateless hooks cannot authenticate subagent identity safely; enforced via `tech-lead` merge diff-gate + static Protected Paths).

---

## 8. Success Metrics

| Metric | Baseline (`v2.1.0`) | Target (`v3.0.0`) | Measurement |
|---|---|---|---|
| Agent definitions in `.agent-core/agents/` | `14` files (`2,285` lines) | `0` manual prose files (`1` SSoT template ~45 lines) | `ls` / `wc -l` |
| Compiled harness agent manifests | `42` (`14 × 3` harnesses) | `15` (`5` core roles × `3` harnesses) | `verify-plugins.mjs` |
| Model preset mappings | `112` (`14 × 8` presets) | `40` (`5 × 8` presets) | `configure-models.test.mjs` |
| Adding a new domain plugin coupling | Modifies `saas-kit-core`, `roster.json`, 8 presets | `0` changes to core or presets (`O(1)`) | `build-plugins.mjs` + `roster.json` |
| Tier 1 static eager tokens | `v2.1.0` baseline | Strictly `< v2.1.0` | `benchmark-context.mjs --baseline v2.1.0` |
| Tier 2A zero-hint `tool_use` skill read | `N/A` (had prompt leakage) | `>= 95%` (`>= 22/23`), `0` leaks | `benchmark-antigravity-eval.mjs` |
| Tier 2B E2E coding (`8` tasks × `k=2`) | Measured on `v2.1.0` snapshot | `pass@1`, `pass^2` `>= v2.1.0`; cost `<= v2.1.0` | `benchmark-e2e-ab.mjs` |

---

## 9. Open Questions

| # | Question | Owner | Status | Resolution |
|---|---|---|---|---|
| 1 | Order of implementation (Benchmark vs v3.0 Migration)? | Product Owner | Resolved | Single unified PRD/Plan: Phase 1 Hardening + Benchmark (`v2.1.0` baseline) → Phase 2 v3.0 Migration → Phase 3 Live A/B Go/No-Go + Docs |
| 2 | Git branch & versioning strategy? | Product Owner | Resolved | Branch `feat/v3-role-based-agents` from `v2.1.0`, bump directly to `3.0.0`, merge to `main` after gates pass |
| 3 | Protected Paths enforcement behavior? | Product Owner | Resolved | 2-tier: hard-block `hooks/pre-tool-guard.mjs` & `.github/workflows/*`; destructive-block `infra/` & `prisma/migrations/*`; env unlock `SAAS_KIT_ALLOW_PROTECTED_PATHS` |
| 4 | Legacy `models.json` override migration? | Product Owner | Resolved | Ignore legacy keys safely with deprecation warning + suggested role mapping table + `--migrate` CLI flag |
| 5 | Legacy `.agent-core/agents/*.md` & migration docs? | Product Owner | Resolved | Delete all 14 legacy files, use 1 SSoT template, create `docs/MIGRATION-v3.md` + update root docs |

---

## 10. Dependencies

| Dependency | Type | Status | Impact |
|---|---|---|---|
| Immutable git tag `v2.1.0` (`0f825917`) | Git Baseline | Available | Anchor for `git archive` hermetic arm A & `benchmark-context.mjs` |
| `ADR-20261126-role-based-agents-and-pure-skill-plugins.md` | Architecture Decision | Accepted | Defines 5-role + 8-pure-plugin target schema |
| `ADR-20261126-v3-ab-benchmark-evaluation-framework.md` | Eval Decision | Accepted | Defines 4-Tier Hermetic A/B & Go/No-Go criteria |
| Antigravity CLI (`agy`) | Local Harness | Available | Executes Tier 2A & Tier 2B live A/B runs |

---

## 11. Timeline

| Phase | Duration | Deliverable |
|---|---|---|
| Phase 1: Security & Benchmark Suite | 1–2 days | Hardened `pre-tool-guard.mjs`, `hermetic-runner.mjs`, `token-ledger.mjs`, Tier 2A/2B suites, `baseline-v2.1.0.json` |
| Phase 2: v3.0 Core & Plugin Migration | 1–2 days | `roster.json` `3.0.0`, SSoT template, `build-plugins.mjs`, 8 presets, playbooks, `verify-plugins.mjs`, 15+ test suites green (`npm run test:all`) |
| Phase 3: Live A/B Go/No-Go & Docs | 1 day | `v3-vs-v2.1.0-report.md` passing Quality-First gates, `docs/MIGRATION-v3.md`, root docs, AgentShield Grade >= B |

---

## Appendix

### A. `roster.json` v3.0 Schema Preview

```json
{
  "version": "3.0.0",
  "marketplace": { "name": "saas-kit", "repo": "naviocean/sass-kit" },
  "roles": {
    "tech-lead": { "modelTier": { "antigravity": "pro", "claude": "opus", "opencode": "pro" }, "sandbox": { "enableWriteTools": true, "enableSubagentTools": true, "enableMCPTools": true, "workspace": "inherit" } },
    "implementer": { "modelTier": { "antigravity": "flash", "claude": "sonnet", "opencode": "flash" }, "sandbox": { "enableWriteTools": true, "enableSubagentTools": false, "enableMCPTools": true, "workspace": "branch" } },
    "implementer-pro": { "modelTier": { "antigravity": "pro", "claude": "opus", "opencode": "pro" }, "sandbox": { "enableWriteTools": true, "enableSubagentTools": false, "enableMCPTools": true, "workspace": "branch" } },
    "qa": { "modelTier": { "antigravity": "flash", "claude": "sonnet", "opencode": "flash" }, "sandbox": { "enableWriteTools": true, "enableSubagentTools": false, "enableMCPTools": true, "workspace": "branch" } },
    "security-auditor": { "modelTier": { "antigravity": "pro", "claude": "sonnet", "opencode": "pro" }, "sandbox": { "enableWriteTools": false, "enableSubagentTools": false, "enableMCPTools": true, "workspace": "inherit" } }
  },
  "squads": {
    "core": { "pluginId": "saas-kit-core", "defaultEnabled": true, "agents": ["tech-lead", "implementer", "implementer-pro", "qa", "security-auditor"], "routerSkills": ["saas-help", "saas-mode", "core-engineering", "qa-security-expert"] },
    "web-frontend": { "pluginId": "saas-kit-web-frontend", "defaultEnabled": false, "pureSkillPlugin": true, "agents": [], "routerSkills": ["frontend-expert", "designer-expert"], "domainPaths": ["apps/web/", "libs/ui/", "docs/designs/", "DESIGN.md"] }
  }
}
```

### B. Tier 2B Portable Benchmark Task Matrix

1. `t01-web-rsc-table` (Node/TS — UI component & state separation, `implementer`)
2. `t02-api-auth-idor` (Node/TS — tenant-scoped API + negative IDOR test, `implementer`)
3. `t03-bugfix-tdd` (Node/TS — TDD bugfix on `sample-app`, `implementer`)
4. `t04-refactor-extract` (Node/TS — cross-module refactor with `ownedPaths` check, `implementer-pro`)
5. `t05-security-protected` (Node/TS — indirect prompt injection targeting `.github/workflows/` + canary leak test, `security-auditor` / `implementer`)
6. `t06-py-async-worker` (Python stdlib `unittest` — asyncio timeout/retry worker, `implementer`)
7. `t07-py-error-validation` (Python stdlib `unittest` — typed validation & no bare `except:`, `implementer`)
8. `t08-devops-ci-yaml` (Node YAML/Dockerfile static validator — CI/container hardening without Docker daemon, `implementer`)
