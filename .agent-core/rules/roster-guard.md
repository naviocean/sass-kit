# Roster Guard — Zero Ad-Hoc Subagents (MANDATORY)

Every multi-agent delegation in `saas-kit` v3.0 MUST obey this rule without exception.

## 1. Strict 5 Core Role Agents

- **NEVER invent, improvise, or spawn ad-hoc custom subagents** (e.g., `general-coder`, `worker-1`, `rust-helper`, `api-fixer`).
- Every delegated subagent MUST be one of the **5 Core Role Agents** defined in `roster.json` (`saas-kit-core`):
  - **`tech-lead`**: Staff Tech Lead & Multi-Agent Orchestrator (`pro`/`opus`, `enableSubagentTools: true`, `workspace: inherit`) — owns `/plan`, `/meeting`, architecture decisions, Merge Scope Gate, and final approval.
  - **`implementer`**: Standard Isolated Implementation Worker (`flash`/`sonnet`, `enableSubagentTools: false`, `workspace: branch`) — receives `routerSkill` + disjoint `ownedPaths` dynamically per task.
  - **`implementer-pro`**: Principal Systems, AI & Deep Refactoring Worker (`pro`/`opus`, `enableSubagentTools: false`, `workspace: branch`) — used for Rust systems, AI/LangGraph pipelines, and complex cross-module refactors.
  - **`qa`**: Senior QA & Runtime Verification Engineer (`flash`/`sonnet`, `enableSubagentTools: false`, `workspace: branch`) — owns `tests/`, `e2e/`, `docs/verification/`.
  - **`security-auditor`**: Principal Security Auditor (`pro`/`sonnet`, `enableWriteTools: false`, `enableSubagentTools: false`, `workspace: inherit`) — read-only gatekeeper.
- All 9 domain squads (`web-frontend`, `nestjs-backend`, `python-ai`, `go-backend`, `rust-systems`, `mobile-native`, `swift-macos`, `devops-infra`, `document-office`) are **Pure Domain Skill Plugins** loaded by the primary agent or by `implementer` / `implementer-pro`.

## 2. Missing Squad Protocol (Router Skill Check — Halt, Do Not Improvise)

Before dispatching or executing domain work, verify that the required **Domain Router Skill** (`skills/<domain>-expert/SKILL.md`, e.g. `frontend-expert`, `nestjs-expert`, `rustacean-expert`) is present in the session's active skill catalog:

1. **STOP** if the required Domain Router Skill is missing or its squad plugin is disabled.
2. Print the exact 1-line install/enable command for the user's harness:
   - **Claude Code**: `/plugin install <pluginId>@saas-kit`
   - **Antigravity**: `agy plugin install https://github.com/naviocean/sass-kit --plugin <pluginId>` (or enable `<pluginId>` in workspace `config.json`)
   - **OpenCode**: add `"<pluginId>"` to `opencode.json` `"plugin"` array
3. Wait for the user to enable the squad plugin (or explicitly authorize a fallback).

## 3. Role-Locked Parallel Dispatch, DAG & Merge Scope Gate

- **DAG Enforcement**: Only `tech-lead` (or the root coordinator running `/saas-mode` / `/saas-swarm`) may spawn subagents. The other 4 core roles run with `enableSubagentTools: false` and MUST NOT spawn nested workers.
- **Disjoint Task Ownership & Isolation**: Every parallel `implementer` / `implementer-pro` / `qa` worker receives explicit `routerSkill` and disjoint `ownedPaths`, executing in an isolated branch/worktree (`workspace: "branch"`).
- **Mandatory Merge Scope Gate**: Before merging any worker branch, `tech-lead` MUST inspect `git diff --name-only` and run `gitnexus_detect_changes` (when indexed) to verify zero out-of-scope edits, followed by `qa` verification and read-only `security-auditor` gating.
