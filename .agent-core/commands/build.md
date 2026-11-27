# /build

Activate implementation. Right-fits execution based on task sizing:
- **Size S (< 50 LOC, bugfix, CSS/text, tweak):** Fast-track directly to domain specialist or `/hotfix` with strict TDD (RED → GREEN → REFACTOR) and AgentShield security scan. No plan document required.
- **Size M (Single component, 1 endpoint, isolated refactor):** Requires an approved Mini-Plan in `docs/plans/mini-*.md` (using `mini-plan-template.md`).
- **Size L/XL (Multi-system, new module, epic):** Requires an approved full plan in `docs/plans/*-plan.md`.

**HARD-GATE:** For Size M/L, if no approved plan (`docs/plans/*-plan.md` or `docs/plans/mini-*.md`) exists, STOP and return: "Run `/plan` first or produce a Mini-Plan. For quick Size S bugfixes, dispatch directly with `/hotfix`."

## Execution Mode: Hybrid

| Phase | Execution Mode | Rationale |
|---|---|---|
| Phase 0: Context Check | (orchestrator) | Decide resume vs initial — avoids redoing completed work |
| Phase 1: Planning & Architecture | **Foreground (Tech Lead)** | Architecture decisions require full context; cannot delegate |
| Phase 2: Implementation | **Subagents in parallel** | Specialists loosely coupled via API/data contracts; parallel = max(times), not sum |
| Phase 3: Verification | **Foreground (QA)** | Must see all changes across all domains to test integration |
| Phase 4: Security Gate | **Foreground (Security)** | Go/no-go gate cannot be parallelized |

## Agent Flow

```
Tech Lead → Parallel Workers (implementer / implementer-pro with domain Router Skill + disjoint ownedPaths) → Tech Lead Merge Scope Gate → QA → Security Auditor
```

## Phase 0: Context Check (enables resume)

Before dispatch, scan existing state:

1. **Check FSM gate** (when `_workspace/harness-state.json` is active):
   ```bash
   node scripts/harness-state.mjs check-gate --phase=build
   ```
   - Exit code `1` → return HARD-GATE error with the reported reason
2. **Read `docs/plans/`** — find latest approved plan
   - Missing → return HARD-GATE error (see above)
3. **List `docs/tasks/*-task.md`** — completed tasks
4. **Check `_workspace/`** — intermediate artifacts from previous run
5. **Determine mode:**
   - `0 tasks exist` → **initial run** → Phase 1
   - `N tasks exist` → **resume** → ask user which to skip, mark done ones with `status: done`
   - `_workspace/` exists + user says "rebuild" → **archive** current to `_workspace_{YYYYMMDD_HHMMSS}/` then initial run

Print summary and wait for confirmation:
```
Plan: {plan-path}
Tasks: {N} completed, {M} pending
Mode: {initial | resume | rebuild}
Proceed? (y/n)
```

## Phase 1: Tech Lead — Dispatch & Architecture Gates

- Reads the approved plan from `docs/plans/`
- Identifies affected domains (Web, API, AI/Python, Desktop/Rust, Mobile, macOS/Swift, Document/Office, DevOps/Infra)

### Fan-Out Checkpoint:
1. **Identify blocking vs independent workstreams:** Can Backend and Frontend run in parallel, or does Backend migration block Frontend API consumption?
2. **Isolate shared state & files (`separate-before-serializing-shared-state`):** Ensure each specialist has disjoint file scopes (`_workspace/02_{agent}_*`) or isolated git worktrees. Never let parallel agents edit the same file concurrently.

### Typed Design Sketch Gate:
- **Trigger:** Any change crossing function/module/API boundaries, or when multiple specialists rely on shared contracts (e.g. NestJS DTOs ↔ Frontend RTK Query endpoints).
- **Rule:** Tech Lead and specialists MUST establish the exact types, DTO schemas, and database models in `.agent-memory/contracts.md` BEFORE implementing business logic.
- Breaks work into parallel tasks → `docs/tasks/{name}-task.md`
- Assigns each task with category:
  - `deep` — complex autonomous work, multi-file/multi-system (uses opus/pro)
  - `quick` — single-file, mechanical (typo, rename, config) (uses base — cheaper)
  - `ultrabrain` — hard logic, novel algorithm, architecture (uses opus/pro)

**Why categories?** They map to model cost. Mis-categorize and you either burn tokens on trivial work or produce bad output on hard work. When unsure, default to `deep`.

## Phase 2: Role-Locked Parallel Worker Execution

**Mode: Isolated Parallel Subagents** (`workspace: "branch"`, `enableSubagentTools: false`)

Tech Lead dispatches **`implementer`** (standard tasks: Web UI, NestJS API, Python Backend, Mobile, macOS, DevOps, Document pipelines) or **`implementer-pro`** (complex/high-reasoning tasks: Rust systems, AI/LangGraph pipelines, deep refactors). Each worker brief MUST specify:
- Exact **`routerSkill`** to read first (`frontend-expert`, `nestjs-expert`, `ai-engineer-expert`, `python-backend-expert`, `rustacean-expert`, `mobile-expert`, `swift-macos-expert`, `devops-expert`, `document-specialist-expert`) — halt via Missing Squad Protocol if that Router Skill is not installed/enabled.
- Strictly disjoint **`ownedPaths`** matching the approved plan.
- Target `_workspace/02_<slice>_*` or branch worktree outputs.

Before merging any worker branch, **`tech-lead` MUST execute the Merge Scope Gate** (`git diff --name-only` + `gitnexus_detect_changes({repo: "<current-repo>"})`) to reject out-of-scope edits.

**Integration seams:**
- Web ↔ NestJS: DTO contracts from plan verified in Phase 3.
- Web / NestJS ↔ Python Backend: HTTP/event/SSE contracts verified in Phase 3.
- AI Engineer ↔ Python Backend: Graph state schema and tool invocation contracts verified in Phase 3.
- Desktop ↔ Native Rust: Tauri IPC invoke schema verified in Phase 3.
- API / Worker ↔ Document Specialist: Document schemas, stream/buffer contracts, and pure-Python/Node dependencies verified without LibreOffice in Phase 3.
- Services ↔ DevOps: Container ports, health probes (`/health/live`, `/health/ready`), environment variables verified in Phase 3.

## Phase 3: QA Agent — Multi-Stack Verification

**Why after Phase 2?** QA needs actual implementation to verify. Parallel-with-impl would test against nothing.

- Reads `_workspace/02_*` outputs
- **Full multi-stack test run:**
  - TypeScript/Web/API: `nx affected -t test`
  - Python/AI: `pytest --cov` (when `.py` files affected)
  - Rust/Desktop: `cargo test` (when `src-tauri/` affected)
- Checks coverage thresholds (80% statements / 75% branches per AGENTS.md)
- Runs Playwright E2E for critical flows listed in plan
- **Real-surface verification:** Re-verifies touched user journeys from `docs/verification/feature-map.md` using `maintain-verification-skill`. Saves evidence in `docs/verification/evidence/`. If runtime missing, records status strictly as `BLOCKED` (documenting `Runtime Environment Missing` in evidence notes). Never fakes a PASS or VERIFIED.
- **Boundary checks:** verifies contract compatibility across all communicating agents (e.g. NestJS DTOs vs Frontend types)
- Reports failures with `file:line` context, not just "test failed"
- Writes `_workspace/03_qa_report.md`
- **Contrastive Escalation (PStack #8):** If any task hits `consecutiveFailures >= 2` (`requiresContrastiveProbe: true` in `_workspace/harness-state.json`), run `node scripts/propose-probe-compose.mjs` (guarded by `harness-surface.mjs`) before retrying implementation.

## Phase 4: Security Auditor — Scan

**Why last?** Security scan is fast (regex + config audit). QA is slow. Fail fast on expensive checks first.

- Runs `npx ecc-agentshield scan` on `plugins/saas-kit-core/`
- Scans `_workspace/02_*` for hardcoded secrets
- Validates permission boundaries against `agent-models.json`
- Reports by severity: CRITICAL (block) / HIGH (warn) / MEDIUM (note) / LOW (FYI)
- Writes `_workspace/04_security_report.md`

## Output

After `/build`:
1. ✅ All `docs/tasks/*-task.md` marked complete
2. ✅ Tests passing (QA report green)
3. ✅ Coverage meets thresholds
4. ✅ Security scan passed (no CRITICAL)
5. ✅ `_workspace/` preserved (audit trail — do not delete)

**Next:** Run `/review` for code review.

## Document Standards

| Output | Path | Template |
|---|---|---|
| Task docs | `docs/tasks/{name}-task.md` | `standards/task-template.md` |
| Intermediate | `_workspace/0{phase}_{agent}_{artifact}.{ext}` | — |
| QA report | `_workspace/03_qa_report.md` | — |
| Security report | `_workspace/04_security_report.md` | — |

All task docs must follow the template. Do not skip required sections.

## Anti-patterns (BLOCKING)

- ❌ Running before `/plan` (HARD-GATE)
- ❌ Skipping Phase 0 — redoing completed work is silent waste
- ❌ Multiple agents writing to same path (use `_workspace/` for intermediates)
- ❌ Marking complete when QA has any CRITICAL/FAIL
