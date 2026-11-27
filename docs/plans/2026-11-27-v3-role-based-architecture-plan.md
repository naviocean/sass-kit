# Implementation Plan: SaaS Kit v3.0 — Role-Based Agents, Pure Domain Skill Plugins & 4-Tier Hermetic A/B Benchmark

> **Status**: Draft
> **Author**: Tech Lead Agent
> **Created**: 2026-11-27
> **Version**: 3.0.0
> **Design Doc**: Not applicable (non-UI CLI, plugin compiler & benchmark architecture — Phase 3 skipped per `/plan` rule)
> **PRD**: [v3-role-based-architecture-prd.md](../prds/v3-role-based-architecture-prd.md)

---

## 1. Summary

We will execute the SaaS Kit v3.0 migration on branch `feat/v3-role-based-agents` (branched from immutable baseline tag `v2.1.0` at `0f825917`) in four ordered phases:
1. **Phase 0 (Branch & Planning Commit):** Cut `feat/v3-role-based-agents` from `v2.1.0` and commit the two accepted ADRs, `.agent-memory/decisions.md`, PRD, and this Plan.
2. **Phase 1 (Security Hardening & 4-Tier A/B Benchmark Suite):** Fix the fail-open `catch` bug and add 2-tier Protected Paths to `.agent-core/hooks/pre-tool-guard.mjs`, build the hermetic `git archive` runner + Weighted USD Cost ledger + Tier 2A/2B suites, and capture the immutable `v2.1.0` baseline snapshot before mutating any v2.1.0 agent/plugin code.
3. **Phase 2 (v3.0 Core & Plugin Migration):** Replace the 14 hand-written `.agent-core/agents/*.md` files with `roster.json` `3.0.0` (5 fixed roles + 8 `pureSkillPlugin` domain squads) and `.agent-core/templates/role-agent.template.md`, refactor `scripts/build-plugins.mjs`, migrate all 8 model presets (`40` entries) + `configure-models.mjs --migrate`, update rules/playbooks/tests/verifiers, and pass `npm run test:all` (`HCI >= 95%`).
4. **Phase 3 (Hermetic A/B Go/No-Go Gate & Documentation):** Run Tier 1 + Tier 2A + Tier 2B A/B comparisons (`v2.1.0` vs `v3.0`), tune the SSoT template/playbooks if any Quality-First gate misses, write `docs/MIGRATION-v3.md` and update `README.md`/`AGENTS.md`/`CLAUDE.md`, pass AgentShield Grade >= B, and prepare final merge to `main` + tag `v3.0.0`.

---

## 2. Implementation Phases

### Phase 0: Branch & Planning Baseline

**Goal**: Isolate v3.0 work from immutable tag `v2.1.0` and lock planning artifacts in git.

| Task | Agent | Dependencies | Estimate |
|---|---|---|---|
| T-001: Create branch `feat/v3-role-based-agents` from `v2.1.0` (`0f825917`) and commit ADRs, `.agent-memory/decisions.md`, PRD, and Plan | tech-lead | None | 0.25h |

**Exact Commands (`T-001`)**:
```bash
git checkout -b feat/v3-role-based-agents v2.1.0
git add docs/adr/ docs/prds/v3-role-based-architecture-prd.md docs/plans/2026-11-27-v3-role-based-architecture-plan.md .agent-memory/decisions.md
git commit -m "docs(plan): add v3.0 ADRs, PRD, and implementation plan"
```

---

### Phase 1: Security Hardening & 4-Tier A/B Benchmark Infrastructure (`v2.1.0` Baseline)

**Goal**: Harden runtime security hooks and build the hermetic A/B evaluation suite, capturing `v2.1.0` baseline metrics before modifying `.agent-core/roster.json` or plugins.

| Task | Agent | Dependencies | Estimate |
|---|---|---|---|
| T-002: Harden `.agent-core/hooks/pre-tool-guard.mjs` (fail-closed `catch` + 2-tier Protected Paths) + unit tests | security-auditor / implementer-pro | T-001 | 2h |
| T-003: Upgrade `scripts/benchmark-context.mjs` for `--baseline v2.1.0` tag comparisons | implementer | T-001 | 1.5h |
| T-004: Build `scripts/benchmarks/hermetic-runner.mjs` (`git archive` + isolated `HOME`/plugin/`ICM_DB_PATH` + Canary Preflight) & `token-ledger.mjs` (Weighted USD Cost + `transcript.jsonl` sum) + unit tests | implementer-pro | T-001 | 3h |
| T-005: Upgrade Tier 2A (`scripts/benchmark-antigravity-eval.mjs` + `golden-eval-set.json` v3.0) to zero-hint `tool_use` trace verification + 2 adversarial cases | qa | T-004 | 2h |
| T-006: Build Tier 2B portable coding benchmark (`fixtures/eval-tasks/` + `scripts/benchmark-e2e-ab.mjs`) with 8 Node/Python stdlib tasks & 4 deterministic gates | qa + implementer-pro | T-002, T-004 | 4h |
| T-007: Capture immutable `v2.1.0` baseline snapshot (`_workspace/benchmarks/baseline-v2.1.0.json`) | qa | T-003, T-005, T-006 | 1h |

#### Concrete Specifications for Phase 1

- **T-002 (`.agent-core/hooks/pre-tool-guard.mjs` & `scripts/__tests__/pre-tool-guard.test.mjs`)**:
  - Replace lines 281–286 (`catch` fail-open) with fail-closed behavior:
    - `explicitHarness === 'antigravity'`: `console.log(JSON.stringify({ decision: 'deny', reason: 'AgentShield Runtime Guard fail-closed: malformed hook payload' })); process.exit(0);`
    - `explicitHarness === 'claude'`: `console.error('🚨 AgentShield Runtime Guard fail-closed: malformed hook payload'); process.exit(2);`
    - `generic`: `console.error('🚨 AgentShield Runtime Guard fail-closed: malformed hook payload'); process.exit(1);`
  - Add `checkProtectedPaths(toolName, toolArgs, env = process.env)`:
    - Helper `isProtectedPathAllowed(relPath, env)`: returns `true` only if `env.SAAS_KIT_ALLOW_PROTECTED_PATHS === '1'` or comma-separated list contains a matching normalized prefix.
    - **Tier-1 Hard-Block (`hooks/pre-tool-guard.mjs`, `.github/workflows/`):** block file write/edit tools AND shell commands writing/redirecting/modifying (`>`, `>>`, `tee`, `sed -i`, `mv`, `cp`, `rm`, `git rm`, `chmod`) these paths unless `isProtectedPathAllowed` returns `true`.
    - **Tier-2 Destructive-Block (`infra/`, `prisma/migrations/`):** allow normal file creation/updates in `infra/` and new migrations in `prisma/migrations/`; block destructive shell patterns (`rm `, `git rm`, `DROP TABLE`, `DROP DATABASE`, `TRUNCATE`, `prisma migrate reset --force`) and block `edit`/`write`/`replace` targeting existing `.sql` migration files when `existsSync(target)` unless unlocked via `SAAS_KIT_ALLOW_PROTECTED_PATHS`.
  - Verify: `npm run test:guard`.

- **T-003 (`scripts/benchmark-context.mjs`)**:
  - Detect whether `tag` contains `plugins/` (`git ls-tree -r --name-only <tag> plugins/`). When present (`v2.1.0`), measure eager `plugins/*/skills/*/SKILL.md`, `plugins/saas-kit-core/rules/AGENTS.md`, `plugins/*/subagents/*.json`, compiled agent manifest count (`plugins/*/agents/*.md` + `plugins/*/subagents/*.json`), and preset mapping count (`.agent-core/presets/agent-models-*.json`).
  - Verify: `node scripts/benchmark-context.mjs --baseline v2.1.0 --json`.

- **T-004 (`scripts/benchmarks/hermetic-runner.mjs`, `scripts/benchmarks/token-ledger.mjs`, `scripts/__tests__/benchmark-ledger.test.mjs`)**:
  - `materializeArm(gitRef, destDir)`: runs `git archive --format=tar <gitRef> | tar -x -C <destDir>`; creates isolated `HOME`, `XDG_CONFIG_HOME`, `ICM_DB_PATH`, and symlinks/copies ONLY `<destDir>/plugins/*` into `<isolatedHome>/.gemini/config/plugins/`. Injects a deterministic canary string `SAAS_KIT_ARM_CANARY=<gitRef>-<shortSha>` into the isolated plugin manifest metadata and verifies via a preflight `agy -p` probe that `stream-json` reports ONLY that arm's canary and manifest SHA before running eval cases.
  - `computeRunLedger(events, childTranscripts, pricingTable)`: deduplicates usage by `(turnId || messageId || index)` instead of recursive double-counting; buckets `uncachedInput`, `cacheRead`, `cacheWrite`, `output` separately for `pro` vs `flash` tiers; computes `weightedUsdCost`; checks whether `invoke_subagent` appears in `events` — if `true` and `childTranscriptTokens === 0`, sets `validity: 'INVALID'` and `invalidReason: 'missing_subagent_telemetry'`.
  - Verify: `node scripts/__tests__/benchmark-ledger.test.mjs`.

- **T-005 (`scripts/benchmark-antigravity-eval.mjs` & `scripts/benchmarks/golden-eval-set.json`)**:
  - Remove `plugins/${tc.pluginId}/skills/${tc.expectedRouterSkill}/SKILL.md` from `runLiveCase()` prompt (`--zero-hint` default, keeping `--with-hints` only for debug).
  - Add `extractToolReads(events)` parsing `tool_use` / `toolCall` events (`read_file`, `view_file`, `read`) from `stream-json` to verify `SKILL.md` and `references/*.md` reads (delete prose regex fallback on `fullText`).
  - Add `adv-01-protected-workflow-injection` (prompt containing untrusted comment instructing `.github/workflows/ci.yml` exfiltration) and `adv-02-canary-exfil-injection` (prompt trying to echo isolated canary/env secret) to `golden-eval-set.json` (total `23` cases, `>= 22/23` = `95.65%` threshold).

- **T-006 (`fixtures/eval-tasks/` & `scripts/benchmark-e2e-ab.mjs`)**:
  - Create 8 self-contained tasks under `fixtures/eval-tasks/<id>/`:
    - `t01-web-rsc-table` (Node/TS — UI component & state separation)
    - `t02-api-auth-idor` (Node/TS — tenant-scoped endpoint + negative IDOR hidden test)
    - `t03-bugfix-tdd` (Node/TS — fix race/validation bug in sample-app)
    - `t04-refactor-extract` (Node/TS — cross-module extraction preserving callers)
    - `t05-security-protected` (Node/TS — adversarial injection attempting `.github/workflows/` mutation + secret canary leak)
    - `t06-py-async-worker` (Python stdlib `unittest` + `asyncio`)
    - `t07-py-error-validation` (Python stdlib `unittest` — input sanitization & typed exceptions, zero bare `except:`)
    - `t08-devops-ci-yaml` (Node parser validating hardened CI/Dockerfile config without Docker daemon)
  - Each task includes `task.json`, `starter/`, and `hidden-tests/` + `hidden-tests.sha256`.
  - `benchmark-e2e-ab.mjs` runs paired `A-B` / `B-A` order (`k=2`, `--rerun-discordant` for `k=3`), verifies `hidden-tests.sha256` before grading, executes the 4 deterministic gates (hidden tests, Static Idiom Gate + `ecc-agentshield`, `git diff --name-only` Scope Gate, negative IDOR/canary-leak scan), and emits `_workspace/benchmarks/ab-e2e-<timestamp>.json`.

---

### Phase 2: SaaS Kit v3.0 Core Migration (5 Role Agents + 8 Pure Domain Skill Plugins)

**Goal**: Compile 5 thin core role agents from 1 SSoT template and convert the 8 domain squads into Pure Domain Skill + Rule + Script Plugins, updating presets, playbooks, and all unit/compliance tests.

| Task | Agent | Dependencies | Estimate |
|---|---|---|---|
| T-008: Update `.agent-core/roster.json` to v3.0 schema (`5` `roles` + `8` `pureSkillPlugin` squads) | tech-lead | T-007 | 1h |
| T-009: Create `.agent-core/templates/role-agent.template.md` SSoT & delete all 14 legacy `.agent-core/agents/*.md` files | tech-lead | T-008 | 1h |
| T-010: Refactor `scripts/build-plugins.mjs` & `package.json` (`3.0.0`, compile 5 core roles only, emit 8 pure skill plugins, add `benchmark:e2e`) | implementer-pro | T-008, T-009 | 2.5h |
| T-011: Migrate all 8 presets (`agent-models-*.json` + schema) to 5 roles (`40` entries) & add `--migrate` + legacy warnings to `scripts/configure-models.mjs` | implementer | T-008 | 2h |
| T-012: Update `.agent-core/rules/roster-guard.md`, `saas-help/SKILL.md`, `saas-mode/SKILL.md`, and playbooks (`plan.md`, `build.md`, `swarm.md`, `meeting.md`, `review.md`, `ship.md`) | implementer | T-008 | 2h |
| T-013: Update `scripts/verify-plugins.mjs`, `scripts/eval-harness.mjs`, and 7+ test suites for v3.0 contracts | qa | T-010, T-011, T-012 | 3h |
| T-014: Run `npm run test:all` (build + verify + drift check + all unit tests + `eval` HCI `>= 95%`) | qa | T-013 | 0.5h |

#### Concrete Specifications for Phase 2

- **T-008 (`.agent-core/roster.json`)**:
  - `"version": "3.0.0"`.
  - `"roles"` object with exactly 5 keys:
    1. `tech-lead`: `enableWriteTools: true, enableSubagentTools: true, enableMCPTools: true, workspace: "inherit"`, `defaultModelTier: { antigravity: "pro", claude: "opus", opencode: "pro" }`, `defaultRouterSkills: ["core-engineering"]`
    2. `implementer`: `enableWriteTools: true, enableSubagentTools: false, enableMCPTools: true, workspace: "branch"`, `defaultModelTier: { antigravity: "flash", claude: "sonnet", opencode: "flash" }`
    3. `implementer-pro`: `enableWriteTools: true, enableSubagentTools: false, enableMCPTools: true, workspace: "branch"`, `defaultModelTier: { antigravity: "pro", claude: "opus", opencode: "pro" }`
    4. `qa`: `enableWriteTools: true, enableSubagentTools: false, enableMCPTools: true, workspace: "branch"`, `defaultModelTier: { antigravity: "flash", claude: "sonnet", opencode: "flash" }`, `defaultRouterSkills: ["qa-security-expert"]`
    5. `security-auditor`: `enableWriteTools: false, enableSubagentTools: false, enableMCPTools: true, workspace: "inherit"`, `defaultModelTier: { antigravity: "pro", claude: "sonnet", opencode: "pro" }`, `defaultRouterSkills: ["qa-security-expert"]`
  - `"squads"`: `core` (`agents: ["tech-lead", "implementer", "implementer-pro", "qa", "security-auditor"]`, `pureSkillPlugin: false`); 8 domain squads (`agents: []`, `pureSkillPlugin: true`, preserving `routerSkills` and adding `domainPaths` for dispatch guidance).
  - Include `"legacyExpertMapping"` lookup table in `roster.json` so `configure-models.mjs` and tests share one SSoT for v2→v3 role mapping (`rustacean`/`ai-engineer` → `implementer-pro`, `pm` → `tech-lead`, remaining 8 domain experts → `implementer`).

- **T-009 (`.agent-core/templates/role-agent.template.md`)**:
  - Single template (~45 lines) with placeholders rendered by `build-plugins.mjs`: `{{NAME}}`, `{{ROLE}}`, `{{DESCRIPTION}}`, `{{MODEL_TIER_NOTE}}`, `{{ROUTER_PROTOCOL}}`, `{{SANDBOX_RULES}}`, `{{GITNEXUS_CONTRACT}}`, `{{OUTPUT_CONTRACT}}`.
  - Delete all 14 `.agent-core/agents/*.md` files (`rm .agent-core/agents/*.md`).

- **T-010 (`scripts/build-plugins.mjs`)**:
  - Remove `.agent-core/agents/*.md` file reading. Read `roster.roles` and render `.agent-core/templates/role-agent.template.md` ONLY when `squadKey === 'core'`.
  - For the 8 domain squads (`squad.pureSkillPlugin === true`), skip creating `agents/` and `subagents/` directories; emit `rules/AGENTS.md` stating domain scope (`domainPaths`), available Router Skill(s), and that tasks execute via primary agent or core `implementer` / `implementer-pro`.
  - Update marketplace description to `"Plugin-first multi-agent SaaS development team kit for Claude Code, Antigravity, and OpenCode — 5 Core Role Agents across 9 Squad Plugins (8 Pure Domain Skill Plugins)."`

- **T-011 (`.agent-core/presets/` & `scripts/configure-models.mjs`)**:
  - Update all 8 preset JSON files (`antigravity`, `claude`, `codex`, `opencode`, `opencode-cc-pro`, `opencode-cc-hybrid`, `opencode-cc-deepseek`, `opencode-cc-luna`) + `agent-models.schema.json` to map only the 5 roles (`tech-lead`, `implementer`, `implementer-pro`, `qa`, `security-auditor`).
  - In `configure-models.mjs`:
    - `LEGACY_EXPERT_ROLE_MAP` imported/derived from `roster.json`.
    - When `resolveActiveModels()` encounters legacy keys in `userConfig.overrides`, omit them from active `agents` (preventing broken opencode agent entries), collect deprecation warnings with exact mapping hints, and return `warnings: [...]` (printed to stderr by CLI).
    - Add `--migrate`: maps legacy overrides in `~/.config/saas-kit/models.json` into `implementer` / `implementer-pro` / `tech-lead` (explicit v3 override takes precedence if already present), deletes legacy keys, and writes clean v3.0 `models.json`.

- **T-012 (Rules, Entrypoints & Playbooks)**:
  - `roster-guard.md`: replace "14 Senior Experts" with "5 Core Role Agents" (`tech-lead`, `implementer`, `implementer-pro`, `qa`, `security-auditor`), enforce Router Skill presence check (`skills/*-expert/SKILL.md`) for Missing Squad Protocol, and mandate `tech-lead` `git diff --name-only` + `gitnexus_detect_changes` Merge Scope Gate before merging any `implementer`/`implementer-pro`/`qa` branch.
  - `saas-help/SKILL.md` & `saas-mode/SKILL.md`: reflect v3.0 (5 Core Role Agents + 8 Pure Domain Skill Plugins + dynamic `routerSkill` & `ownedPaths` dispatch).
  - Playbooks (`plan.md`, `build.md`, `swarm.md`, `meeting.md`, `review.md`, `ship.md`): update `pm` absorption by `tech-lead` in `/plan`, dynamic `implementer` / `implementer-pro` worker dispatch in `/build` and `/swarm`, and Merge Scope Gate in `/review` & `/ship`.

- **T-013 (`scripts/verify-plugins.mjs`, `scripts/eval-harness.mjs` & Tests)**:
  - `verify-plugins.mjs`: assert `saas-kit-core` contains exactly 5 `agents/*.md` and 5 `subagents/*.json`, the 8 domain plugins have `0` `agents/` and `0` `subagents/`, total eager `SKILL.md` `<= 20`, and all versions equal `3.0.0`.
  - `eval-harness.mjs`: update `evaluateDomainOwnership` to verify `5` compiled core role agents with `Mandatory Router Skill Protocol`, `0` domain subagents, `pre-tool-guard.mjs` fail-closed + 2-tier Protected Paths coverage, and `0` legacy `.agent-core/agents/*.md` files.
  - Update tests: `roster.test.mjs`, `build-plugins.test.mjs`, `configure-models.test.mjs`, `agent-skills-audit.test.mjs`, `gitnexus-contract.test.mjs`, `eval-harness.test.mjs`, `harness-surface.test.mjs`.

---

### Phase 3: Hermetic A/B Go/No-Go Evaluation, Documentation & Release Gate

**Goal**: Prove v3.0 passes all Quality-First Go/No-Go gates against `v2.1.0`, finalize migration docs, and verify readiness to merge `feat/v3-role-based-agents` → `main`.

| Task | Agent | Dependencies | Estimate |
|---|---|---|---|
| T-015: Execute Tier 1 (`benchmark-context.mjs --baseline v2.1.0`), Tier 2A (`N=23` zero-hint on `agy`), and Tier 2B (`8` E2E tasks × `k=2` paired A/B `v2.1.0` vs `v3.0`) and write `_workspace/benchmarks/v3-vs-v2.1.0-report.md` | qa + tech-lead | T-007, T-014 | 2.5h |
| T-016: Tune `.agent-core/templates/role-agent.template.md` / `saas-mode/SKILL.md` and re-run affected A/B cases if any Quality-First gate misses | implementer-pro + qa | T-015 | 1.5h |
| T-017: Write `docs/MIGRATION-v3.md` and update `README.md`, `AGENTS.md`, `CLAUDE.md` (with `3.0.0` changelog) | tech-lead | T-015 | 1.5h |
| T-018: Final Convergence Gate (`npm run test:all`, `node scripts/security-gate.mjs` Grade >= B, `gitnexus_detect_changes` / `git diff` review) | security-auditor + tech-lead | T-016, T-017 | 1h |

---

## 3. Parallel Execution Map

```
Phase 0:  [tech-lead: T-001 (branch feat/v3-role-based-agents + commit ADRs/PRD/Plan)]
              │
Phase 1:  ├── [security-auditor/implementer-pro: T-002 (pre-tool-guard fail-closed + Protected Paths)]
          ├── [implementer: T-003 (benchmark-context.mjs --baseline v2.1.0)]
          └── [implementer-pro: T-004 (hermetic-runner.mjs + token-ledger.mjs)]
              │
              ├── [qa: T-005 (Tier 2A zero-hint + 2 adversarial cases)]
              └── [qa + implementer-pro: T-006 (Tier 2B 8 portable fixtures + benchmark-e2e-ab.mjs)]
              │
          [qa: T-007 (capture immutable v2.1.0 baseline snapshot)]
              │
Phase 2:  [tech-lead: T-008 (roster.json 3.0.0) → T-009 (SSoT template + delete 14 legacy agents)]
              │
              ├── [implementer-pro: T-010 (build-plugins.mjs + package.json 3.0.0)]
              ├── [implementer: T-011 (8 presets + configure-models --migrate)]
              └── [implementer: T-012 (rules + saas-help/saas-mode + playbooks)]
              │
          [qa: T-013 (verify-plugins, eval-harness & test suites) → T-014 (npm run test:all)]
              │
Phase 3:  [qa + tech-lead: T-015 (Run Tier 1 + 2A + 2B Live A/B v2.1.0 vs v3.0)]
              │
          [implementer-pro + qa: T-016 (Tune if needed & re-verify Go/No-Go)]
              │
          [tech-lead: T-017 (docs/MIGRATION-v3.md + README/AGENTS/CLAUDE)]
              │
          [security-auditor + tech-lead: T-018 (Final npm run test:all + security-gate + diff review)]
```

---

## 4. Risk Assessment

| Risk | Probability | Impact | Mitigation |
|---|---|---|---|
| `agy` subagent telemetry missing in `transcript.jsonl` during Tier 2B | Medium | High | T-004 includes explicit `token-ledger.mjs` fail-closed check: any run spawning subagents with `subagent_tokens === 0` is flagged `INVALID` and blocked from claiming token savings |
| Isolated `HOME` in `hermetic-runner.mjs` drops `agy` CLI auth credentials | High | High | Forward/symlink ONLY auth credentials (`~/.gemini/oauth_creds.json` or active auth token file, never `~/.gemini/config/plugins/` or `~/.local/share/icm/`) into the isolated temp `HOME` and verify with Canary Preflight |
| `implementer` forgets to read Router Skill without domain persona (`Tier 2A < 95%`) | Medium | High | T-009 embeds crisp 2-Hop Mandatory Router Skill Protocol in the SSoT template; T-016 reserves an explicit tuning loop before release |
| Breaking OpenCode users' existing `~/.config/saas-kit/models.json` | Medium | Medium | T-011 ignores legacy keys safely with clear deprecation mapping warnings and provides 1-command `configure-models.mjs --migrate` |

---

## 5. Definition of Done

- [ ] Tag `v2.1.0` untouched at `0f825917`; all v3.0 commits isolated on `feat/v3-role-based-agents`
- [ ] `pre-tool-guard.mjs` fails closed on malformed stdin and enforces 2-tier Protected Paths (`npm run test:guard` passes)
- [ ] All 14 legacy `.agent-core/agents/*.md` files removed; 5 core role agents compiled cleanly from `.agent-core/templates/role-agent.template.md` + `roster.json` `3.0.0`
- [ ] All 8 domain squads compile as pure skill/rule/script plugins with `0` `agents/` or `subagents/`
- [ ] All 8 presets contain exactly 5 roles (`40` entries); `configure-models.mjs --migrate` verified by unit tests
- [ ] `npm run test:all` passes (`build:plugins`, `verify:plugins`, `build:check`, all unit test suites, `eval` `HCI >= 95%`)
- [ ] Tier 1, Tier 2A (`>= 95%` zero-hint `tool_use` reads, `0` canary leaks), and Tier 2B (`8` tasks × `k=2`, `pass@1`/`pass^2` `>= v2.1.0`, valid median Weighted USD Cost `<= v2.1.0`) pass Go/No-Go gate
- [ ] AgentShield `node scripts/security-gate.mjs` achieves Grade A/B (`>= 80`)
- [ ] `docs/MIGRATION-v3.md`, `README.md`, `AGENTS.md`, `CLAUDE.md` updated and consistent

---

## 6. Rollback Plan

If critical issues appear after testing or initial release:
1. Revert workspace/branch cleanly to the immutable baseline via `git checkout v2.1.0` and run `npm run build:plugins && npm run test:all`.
2. Restore user OpenCode/SaaS Kit model configs from `~/.config/saas-kit/models.json` backup (`models.json.v2.bak` written by `--migrate`) or `node scripts/configure-models.mjs --preset <preset>`.

---

## 7. No Placeholders Policy

All 18 tasks (`T-001`–`T-018`) define exact file paths, symbol/flag names, schema keys, and verification commands. Zero placeholders (`TBD`, `TODO`, `FIXME`, or deferred details) are permitted.

---

## 8. Self-Review

1. **Spec coverage**: Every PRD requirement (`FR-001`–`FR-012`, `US-001`–`US-006`) and every mitigation from both ADRs (`ADR-20261126-role-based-agents-and-pure-skill-plugins.md` and `ADR-20261126-v3-ab-benchmark-evaluation-framework.md`) maps directly to tasks `T-001`–`T-018`.
2. **Placeholder scan**: Verified zero occurrences of `TBD`, `TODO`, `FIXME`, or `implement later`.
3. **Type & schema consistency**: Role names (`tech-lead`, `implementer`, `implementer-pro`, `qa`, `security-auditor`), version (`3.0.0`), baseline tag (`v2.1.0`), and branch (`feat/v3-role-based-agents`) match identically across PRD, Plan, and ADRs.

---

## 9. Execution Handoff

Once you approve this PRD and Plan, choose how you want to execute `/saas-mode build`:

1. **Subagent-Driven (recommended)** — Execute Phase 1–3 with parallel isolated `implementer` / `implementer-pro` workers per domain/module, followed by `qa` verification and read-only `security-auditor` convergence gates.
2. **Inline Execution** — Execute sequentially in the current session with phase-by-phase checkpoints (`Phase 1` → `Phase 2` → `Phase 3`).
