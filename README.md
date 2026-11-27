# SaaS Kit v3.1

**Plugin-First Multi-Harness Marketplace** for **Claude Code**, **Antigravity**, and **OpenCode** — **5 Core Role Agents** paired with **9 Pure Domain Skill Plugins** across **10 modular Squad Plugins**, with zero target-repo pollution, **Role-Locked Parallel Dispatch**, and **≤ 20 eager skills** (`15` total) even when all 10 squads are enabled simultaneously.

> Upgrading from v2.x? See [docs/MIGRATION-v3.md](docs/MIGRATION-v3.md).

---

## Why v3.1 (Role-Based Core + Pure Skill Plugins)?

- **49.6% Less Turn-1 Eager Context (`11,196 → 5,639` tokens vs `v2.1.0`)**: Eliminates 14 redundant prose agent files (`2,285` lines) and compiles only **5 Core Role Agents** inside `saas-kit-core` from 1 SSoT template (`role-agent.template.md`) + `roster.json`.
- **O(1) Pure Domain Skill Plugins**: The 9 domain squads (`web-frontend`, `nestjs-backend`, `python-ai`, `go-backend`, `rust-systems`, `mobile-native`, `swift-macos`, `devops-infra`, `document-office`) contain **0 agents / 0 subagents** and expose **Router Skills** backed by lazy `references/*.md` guides and helper script files.
- **Primary-Agent Friendly + Hard Runtime Isolation**: Normal tasks run directly in 1–2 main agents loading the domain Router Skill + lazy playbooks; parallel builds and audits dispatch isolated core role subagents (`tech-lead` DAG orchestrator, `implementer` / `implementer-pro` with `workspace: "branch"`, `qa`, and read-only `security-auditor` with `enableWriteTools: false`).
- **2-Mode UX + 13 Lazy Playbooks**:
  - `saas-help`: Interactive guide, squad status checker, and 1-step model preset onboarding/migration.
  - `saas-mode`: Autonomous orchestration mode (Adaptive Socratic Sizing S/M/L) routing lazily to 13 playbooks (`plan`, `build`, `review`, `ship`, `hotfix`, `meeting`, `design`, `test`, `security`, `swarm`, `automate-me`, `reflect`, `correct`).
- **Hardened AgentShield Guard**: Fail-closed `pre-tool-guard.mjs` + Two-Tier Protected Paths (`hooks/pre-tool-guard.mjs`, `.github/workflows/*`, destructive `infra/` & `prisma/migrations/`).

---

## Installation

### Claude Code
```bash
/plugin marketplace add naviocean/sass-kit
/plugin install saas-kit-core@saas-kit
# Add only the domain skill plugins your project uses:
/plugin install saas-kit-web-frontend@saas-kit
/plugin install saas-kit-nestjs-backend@saas-kit
```

### Antigravity
```bash
agy plugin install https://github.com/naviocean/sass-kit
```
`saas-kit-core` is enabled by default; the 9 Pure Domain Skill Plugins ship with `"disabled": true` so you enable only the squads needed per workspace.

### Codex
```bash
codex plugin marketplace add naviocean/sass-kit
codex plugin add saas-kit-core@saas-kit
```

### OpenCode
Add `@saas-kit/core` (or local `./plugins/saas-kit-core`) to your `opencode.json` `"plugin"` array, then configure your preferred OpenCode preset:
```bash
node plugins/saas-kit-core/scripts/configure-models.mjs --list-presets
node plugins/saas-kit-core/scripts/configure-models.mjs --preset opencode-cc-pro --apply-opencode
# Upgrading from v2.x? Migrate legacy overrides automatically:
node plugins/saas-kit-core/scripts/configure-models.mjs --migrate --apply-opencode
# Or override per terminal:
SAAS_KIT_PRESET=opencode-cc-hybrid opencode
```

---

## 10 Squad Plugins Catalog

| Plugin ID | Type | Roles / Router Skills | Default |
|---|---|---|---|
| `saas-kit-core` | Core Role Agents (`5`) + Core Skills | Roles: `tech-lead`, `implementer`, `implementer-pro`, `qa`, `security-auditor` · Skills: `saas-help`, `saas-mode`, `core-engineering`, `qa-security-expert` | Enabled |
| `saas-kit-web-frontend` | Pure Domain Skill Plugin | `frontend-expert`, `designer-expert` | Disabled |
| `saas-kit-nestjs-backend` | Pure Domain Skill Plugin | `nestjs-expert` | Disabled |
| `saas-kit-python-ai` | Pure Domain Skill Plugin | `ai-engineer-expert`, `python-backend-expert` | Disabled |
| `saas-kit-go-backend` | Pure Domain Skill Plugin | `golang-expert` | Disabled |
| `saas-kit-rust-systems` | Pure Domain Skill Plugin | `rustacean-expert` | Disabled |
| `saas-kit-mobile-native` | Pure Domain Skill Plugin | `mobile-expert` | Disabled |
| `saas-kit-swift-macos` | Pure Domain Skill Plugin | `swift-macos-expert` | Disabled |
| `saas-kit-devops-infra` | Pure Domain Skill Plugin | `devops-expert` | Disabled |
| `saas-kit-document-office` | Pure Domain Skill Plugin | `document-specialist-expert` | Disabled |

---

## Maintainer Workflow & Benchmarks

All authoring happens once inside `.agent-core/`. Compile, verify, and benchmark all 10 multi-harness plugins with:

```bash
npm run build:plugins                            # Compiles .agent-core/ -> plugins/saas-kit-* + marketplace.json
npm run verify:plugins                           # Runs 213 structural, DAG, 24KB-cap & eager-budget checks
npm run build:check                              # Verifies zero build drift (used in CI)
npm run test:all                                 # Full build + verify + 16 test suites + HCI >= 95% eval
npm run benchmark:context -- --baseline v2.1.0   # Tier 1 eager token & footprint comparison vs v2.1.0
npm run benchmark:agy                            # Tier 2A zero-hint routing & adversarial eval (static/live)
npm run benchmark:e2e                            # Tier 2B 8 portable coding tasks A/B runner (static/live)
```

For legacy baselines, see git tags `v2.1.0` and `v1.8.0`.
