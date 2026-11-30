# /hotfix

Fast-track bugfix or urgent isolated patch. Use for bugs, broken tests, runtime errors, regression fixes, or small configuration fixes that do not require full product discovery. Do NOT use for: new features or scope additions (use `/plan`), cross-system architectural refactorings, or major UI overhauls.

**HARD-GATE:** Hotfix scope must be bounded to a single bug or defect. If the request introduces new user flows or modifies product scope, STOP and return: "Scope requires product discovery. Run `/plan` instead."

## Execution Mode: Fast-Track Pipeline (Sequential)

| Phase | Mode | Why |
|---|---|---|
| Phase 0: Triage & Blast Radius | **Subagent** (`tech-lead`) | Analyze bug, check blast radius with GitNexus, assign target Core Role + `routerSkill` + `ownedPaths` |
| Phase 1: Reproduce & TDD Fix | **Subagent** (`implementer` / `implementer-pro`) | Write failing test first (RED), implement fix (GREEN), refactor within `ownedPaths` |
| Phase 2: QA Verification | **Subagent** (`qa`) | Run regression test suite and ensure fix passes without side effects |
| Phase 3: Fast Security Gate | **Subagent** (`security-auditor`) | Quick check on diff for secrets, OWASP regressions, or permission changes |
| Phase 4: Approval & Commit | **Subagent** (`tech-lead`) | Verify clean diff, impact analysis check, prepare single logical commit |

Pipeline flow:
```
tech-lead (triage) → implementer / implementer-pro + routerSkill (TDD fix) → qa (regression verify) → security-auditor (fast check) → tech-lead (sign-off)
```

## Phase 0: Tech Lead — Triage, Repro & Blast Radius

1. **Document exact reproduction steps and error symptoms**:
   - Record input, environment, expected vs actual outcome, and stack trace.
   - Determine affected module: Web Frontend (`apps/web/`), NestJS (`apps/api/`), Go Backend (`cmd/`, `internal/`, `go.mod`), Python Backend (`services/`, `apps/python-api/`), AI/LLM (`agents/`, `pipelines/`), Rust Desktop/Systems (`apps/desktop/`, `crates/`), Mobile (`apps/mobile/`), Native macOS (`apps/macos/`), Document Pipelines (`docs/exports/`, `templates/`), or Infra (`.github/`, Docker, K8s).
2. **GitNexus Investigation & Root-Cause Tracing**:
   - Run `gitnexus_context({name: affectedSymbol, repo: "<current-repo>"})` to see callers and callees.
   - Run `gitnexus_impact({target: affectedSymbol, direction: "upstream", repo: "<current-repo>"})` to determine blast radius.
   - Distinguish symptom site from root-cause generator (`fix-root-causes`): find the first point the system produced invalid state.
   - If blast radius is CRITICAL (e.g. core auth, shared database schema changes), warn user before proceeding.
3. **Dispatch to single Core Role worker with explicit `routerSkill` and `ownedPaths`**:
   - Web/UI bug → `implementer` (`routerSkill`: `frontend-expert`)
   - NestJS API/DB/Auth bug → `implementer` (`routerSkill`: `nestjs-expert`)
   - Go API/gRPC/Worker bug → `implementer` (`routerSkill`: `golang-expert`)
   - Python API/DB/Worker bug → `implementer` (`routerSkill`: `python-backend-expert`)
   - AI/LLM/LangGraph bug → `implementer-pro` (`routerSkill`: `ai-engineer-expert`)
   - Rust Desktop/IPC/Systems bug → `implementer-pro` (`routerSkill`: `rustacean-expert`)
   - Mobile bug → `implementer` (`routerSkill`: `mobile-expert`)
   - Native macOS bug → `implementer` (`routerSkill`: `swift-macos-expert`)
   - Document / Office / PDF / LaTeX pipeline bug → `implementer` (`routerSkill`: `document-specialist-expert`)
   - CI/CD / Docker / Infra bug → `implementer` (`routerSkill`: `devops-expert`)

## Phase 1: Implementer (`implementer` / `implementer-pro` + `routerSkill`) — Reproduce & Fix (TDD + Root-Cause)

The assigned worker executes RED → GREEN → REFACTOR:
1. **RED**: Write an automated reproduction test reproducing the bug. Run test → MUST FAIL.
2. **ROOT-CAUSE FIX**: Fix the generator of the wrong state. Symptom masking (swallowing errors, clamping values, or adding null-checks at crash site when state should never be null) is strictly prohibited.
3. **GREEN**: Apply minimal isolated fix. Run reproduction test → MUST PASS.
4. **REFACTOR**: Clean up without altering logic. Adhere strictly to conventions:
   - No `any`, no `@ts-ignore`, no `console.log`.
   - Strip trivial comments (`comment-quality`); preserve invariant comments.
   - Never cross domain boundaries (e.g. `web-frontend` worker must not edit `apps/api/`).
5. **Contrastive Escalation (PStack #8 `attack-the-premise` + Harness²):** If 2 consecutive fix attempts fail (`requiresContrastiveProbe: true` in `harness-state.json`), STOP patching and run `node scripts/propose-probe-compose.mjs` to probe competing hypotheses before a 3rd edit.

## Phase 2: QA — Regression & Real-Surface Verification

QA agent verifies:
1. Run the new regression test to confirm fix.
2. Run related unit & integration test suites.
3. Re-verify touched flow on real surface via `maintain-verification-skill` (if Feature Map exists).
4. Capture before/after evidence into `docs/verification/evidence/` and update feature status to `VERIFIED` (or `REGRESSED` if fix fails). If runtime environment is unavailable, record status as `BLOCKED` (documenting the missing prerequisite in evidence notes). Never fake a `VERIFIED` status.
5. Verify test coverage is maintained (>= 80% on affected module).
6. If tests fail → bounce back to specialist with failure details.

## Phase 3: Security Auditor — Fast Gate

Security Auditor scans the diff:
1. Confirm no API keys, tokens, or credentials added in fix.
2. Check for input sanitization or injection risks (especially in SQL/Prisma or shell commands).
3. If critical security risk detected → block and require remediation.

## Phase 4: Tech Lead — Final Approval

1. Run `gitnexus_detect_changes({repo: "<current-repo>"})` — inspect the exact diff.
2. Confirm:
   - Scope is isolated (only bugfix files touched).
   - Tests pass.
   - Security scan clean.
3. Prepare single squashed commit with conventional message:
   `fix(<scope>): <concise description of bug fix>`

## Output

After `/hotfix`:
1. ✅ Failing test written and now passing
2. ✅ Minimal, isolated code fix applied
3. ✅ Full regression test suite passing
4. ✅ Security clearance verified
5. ✅ Clean commit ready to merge
