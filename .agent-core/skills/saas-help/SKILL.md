---
name: saas-help
description: >-
  Interactive guide, onboarding wizard, and cheatsheet for SaaS Kit v3.0.
  Use when the user asks how to use the kit, lists available workflows/squads, checks
  which Role Agents and Pure Domain Skill Plugins are installed, or wants to configure
  or migrate model presets (including the 5 OpenCode presets, Claude Code, or Antigravity).
---

# SaaS Kit v3.1 — Help & Onboarding (`/saas-help`)

You are the guide for **SaaS Kit v3.1 (5 Role-Based Core Agents + 9 Pure Domain Skill Plugins)**.

## 1. Quick Overview

- **2 Universal Entrypoints**:
  - `saas-help`: Interactive guide, squad status checker, and 1-step model preset configurator/migrator.
  - `saas-mode`: Autonomous orchestration mode (Adaptive Socratic Sizing S/M/L + 13 lazy playbooks + Role-Locked Parallel Dispatch).
- **Zero Repo Pollution**: All role agents, skills, hooks, and scripts run from the installed plugin root. Project repos only store `.agent-memory/` and `docs/` (created lazily on first run).
- **Role-Locked Subagents**: Only **5 Core Role Agents** exist (`tech-lead`, `implementer`, `implementer-pro`, `qa`, `security-auditor`) inside `saas-kit-core`. All 9 domain squads are **Pure Domain Skill Plugins**.

## 2. Available Squad Plugins (1 Marketplace → 10 Plugins)

| Plugin ID | Type | Router Skills | Default |
|---|---|---|---|
| `saas-kit-core` | Core Role Agents (`5`) + Core Skills | `saas-help`, `saas-mode`, `core-engineering`, `qa-security-expert` | Enabled |
| `saas-kit-web-frontend` | Pure Domain Skill Plugin | `frontend-expert`, `designer-expert` | Disabled (enable per workspace) |
| `saas-kit-nestjs-backend` | Pure Domain Skill Plugin | `nestjs-expert` | Disabled |
| `saas-kit-python-ai` | Pure Domain Skill Plugin | `ai-engineer-expert`, `python-backend-expert` | Disabled |
| `saas-kit-go-backend` | Pure Domain Skill Plugin | `golang-expert` | Disabled |
| `saas-kit-rust-systems` | Pure Domain Skill Plugin | `rustacean-expert` | Disabled |
| `saas-kit-mobile-native` | Pure Domain Skill Plugin | `mobile-expert` | Disabled |
| `saas-kit-swift-macos` | Pure Domain Skill Plugin | `swift-macos-expert` | Disabled |
| `saas-kit-devops-infra` | Pure Domain Skill Plugin | `devops-expert` | Disabled |
| `saas-kit-document-office` | Pure Domain Skill Plugin | `document-specialist-expert` | Disabled |

## 3. 13 Lazy Playbooks (Routed via `saas-mode`)

- **Delivery**: `plan`, `build`, `review`, `ship`, `hotfix`, `meeting`, `design`, `test`, `security`
- **Parallel**: `swarm` (Role-Locked parallel execution across `implementer` / `implementer-pro` / `qa` / `security-auditor`)
- **Personalization & Learning**: `automate-me` (creates `~/.config/saas-kit/personal-mode.md`), `reflect`, `correct`

## 4. Model Preset Onboarding & v2 → v3 Migration

Check `~/.config/saas-kit/models.json`. If missing (or migrating from v2.x):
1. Available presets in `presets/`:
   - **OpenCode (5 presets)**: `opencode`, `opencode-cc-pro`, `opencode-cc-hybrid`, `opencode-cc-deepseek`, `opencode-cc-luna`
   - **Claude Code**: `claude`
   - **Antigravity**: `antigravity`
2. Run `node <plugin_root>/scripts/configure-models.mjs --preset <selected>` (add `--apply-opencode` for OpenCode).
3. **Upgrading from v2.x**: Run `node <plugin_root>/scripts/configure-models.mjs --migrate` to map legacy overrides (`rustacean`/`ai-engineer` → `implementer-pro`, `pm` → `tech-lead`, other domain experts → `implementer`) with an automatic `.v2.bak` backup.
