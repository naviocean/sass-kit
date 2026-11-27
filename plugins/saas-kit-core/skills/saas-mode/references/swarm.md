# /saas-swarm — Role-Locked Parallel Execution Playbook

Use when the user explicitly requests parallel multi-worker execution (e.g., concurrent refactor + test + security audit, or parallel multi-domain feature delivery) while strictly enforcing the **5 Core Role Agents** in `roster.json`.

## Hard Rules

1. **Zero Ad-Hoc Workers**: Every spawned worker MUST be one of the 5 Core Role Agents (`tech-lead`, `implementer`, `implementer-pro`, `qa`, `security-auditor`). Never spawn generic workers (`worker-1`, `helper`, `general-coder`).
2. **Missing Squad = Router Skill Check**: Before spawning, verify every needed domain **Router Skill** (`*-expert`) is installed/enabled in the active skill catalog. If any required squad is missing, STOP and print the exact 1-line install command for that squad.
3. **DAG Only**: Only `tech-lead` / root coordinator spawns delegates. All spawned roles run with `enableSubagentTools: false`.
4. **Disjoint Ownership & Merge Scope Gate**: Each parallel `implementer` / `implementer-pro` / `qa` worker MUST receive explicit `routerSkill` and disjoint `ownedPaths` to guarantee zero merge conflicts.

## Execution Protocol

### Step 1: Decompose & Map to Role + Router Skill
1. Break the request into independent work slices.
2. Assign each slice a core role (`implementer` for standard tasks, `implementer-pro` for Rust/AI/deep refactors, `qa`, `security-auditor`) plus the matching domain `routerSkill` (`frontend-expert`, `nestjs-expert`, `rustacean-expert`, etc.).
3. Verify zero overlapping `ownedPaths` between concurrent writers.

### Step 2: Dispatch in Parallel (Harness-Native)
- **Antigravity**: Invoke each worker using compiled `plugins/saas-kit-core/subagents/<role>.json` (`invoke_subagent` in parallel with `Workspace: "branch"` for writers, `"inherit"` for read-only `security-auditor`).
- **Claude Code**: Invoke parallel `Agent`/`Task` calls targeting `plugins/saas-kit-core/agents/<role>.md` (inherits built-in `model` frontmatter + git worktree isolation).
- **OpenCode**: Dispatch parallel subagents targeting `plugins/saas-kit-core/agents/<role>.md` using the active preset model (`SAAS_KIT_PRESET` / `~/.config/saas-kit/models.json`).

### Step 3: Merge Scope Gate & Convergence (Sequential)
1. Wait for all parallel workers to return structured evidence (diff summary + Router Skill read + test output).
2. `tech-lead` runs **Merge Scope Gate**: `git diff --name-only` + `gitnexus_detect_changes({repo: "<current-repo>"})` against each worker's assigned `ownedPaths` BEFORE merging branches.
3. `qa` runs full test suite & runtime verification across integrated changes.
4. `security-auditor` (read-only) runs AgentShield security gate (`security-gate.mjs`).
5. Report final verdict with clickable file links and test evidence.
