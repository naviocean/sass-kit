# Migration Guide: SaaS Kit v2.x → v3.0

SaaS Kit **v3.0.0** streamlines the multi-agent architecture from **14 separate expert profiles** (`42` compiled harness manifests, `112` preset mappings) into **5 Core Role Agents + 8 Pure Domain Skill Plugins** — cutting Turn-1 eager context by **49.6%** (`11,196 → 5,639` tokens), removing all prose/boot drift, and enabling `O(1)` addition of new domain squads.

---

## 1. What Changed (Breaking Changes)

| Area | v2.1.0 | v3.0.0 |
|---|---|---|
| **Core Role Agents (`saas-kit-core`)** | `tech-lead`, `pm`, `qa`, `security-auditor` + 10 domain agents | **`tech-lead`**, **`implementer`**, **`implementer-pro`**, **`qa`**, **`security-auditor`** (5 auto-generated roles) |
| **8 Domain Squads** | Each shipped its own `agents/*.md` and `subagents/*.json` | **Pure Domain Skill + Rule + Script Plugins** (`0` agents, `0` subagents) |
| **PM Role** | Separate `pm` agent | Absorbed by `tech-lead` via `/plan` playbook |
| **Model Presets (8 files)** | `14` agent entries each (`112` total) | **`5` role entries each (`40` total)** |
| **Missing Squad Detection** | Checked static domain agent names | Checks **Domain Router Skill** presence (`*-expert`) |
| **Runtime Guard (`pre-tool-guard.mjs`)** | Fail-open `catch` on malformed JSON | **Fail-closed** + **2-Tier Protected Paths** |

---

## 2. Legacy Expert → v3.0 Role Mapping

| Legacy v2.x Expert | v3.0 Role Agent | Notes |
|---|---|---|
| `pm`, `tech-lead` | **`tech-lead`** | Runs `/plan`, `/meeting`, Merge Scope Gate, and orchestration (`pro`/`opus`) |
| `rustacean`, `ai-engineer` | **`implementer-pro`** | High-reasoning worker for Rust, AI/LangGraph, and deep refactors (`pro`/`opus`) |
| `frontend`, `designer`, `nestjs`, `python-backend`, `mobile`, `swift-macos`, `devops`, `document-specialist` | **`implementer`** | Standard isolated worker receiving dynamic `routerSkill` + `ownedPaths` (`flash`/`sonnet`) |
| `qa` | **`qa`** | Unchanged |
| `security-auditor` | **`security-auditor`** | Unchanged (`enableWriteTools: false`) |

---

## 3. Step-by-Step Upgrade Instructions

### Antigravity
1. Reinstall or update the marketplace plugins:
   ```bash
   agy plugin install https://github.com/naviocean/sass-kit
   agy plugin validate plugins/saas-kit-core
   ```
2. Keep `saas-kit-core` enabled; toggle only the Pure Domain Skill Plugins your workspace needs (`saas-kit-web-frontend`, `saas-kit-nestjs-backend`, etc.).

### Claude Code
```bash
/plugin marketplace update saas-kit
/plugin install saas-kit-core@saas-kit
# Install or refresh your active domain skill plugins:
/plugin install saas-kit-web-frontend@saas-kit
/plugin install saas-kit-nestjs-backend@saas-kit
```

### OpenCode & Model Config (`~/.config/saas-kit/models.json`)
If you customized per-expert overrides in `~/.config/saas-kit/models.json`, migrate them in one command (creates an automatic `models.json.v2.bak` backup and maps legacy keys safely):
```bash
node plugins/saas-kit-core/scripts/configure-models.mjs --migrate
# Re-apply to ~/.config/opencode/opencode.json if using OpenCode:
node plugins/saas-kit-core/scripts/configure-models.mjs --apply-opencode
```
If starting fresh:
```bash
node plugins/saas-kit-core/scripts/configure-models.mjs --preset opencode-cc-pro --apply-opencode
```

---

## 4. Protected Paths & Human Unlock (`SAAS_KIT_ALLOW_PROTECTED_PATHS`)

In v3.0, `pre-tool-guard.mjs` enforces Two-Tier Protected Paths:
- **Tier-1 (Hard-Blocked by default):** `hooks/pre-tool-guard.mjs` and `.github/workflows/*` (read-only commands like `cat`/`git diff` remain allowed).
- **Tier-2 (Destructive-Blocked):** `infra/` and `prisma/migrations/` allow creating new files/migrations, while blocking `rm`, editing/deleting existing `.sql` migrations, `DROP`, `TRUNCATE`, and `prisma migrate reset --force`.

To explicitly authorize a human-approved edit to a protected path:
```bash
SAAS_KIT_ALLOW_PROTECTED_PATHS=.github/workflows,prisma/migrations <command>
# Or unlock all protected paths for a single approved command:
SAAS_KIT_ALLOW_PROTECTED_PATHS=1 <command>
```

---

## 5. Rollback to v2.1.0

If you need to revert to the final v2.x architecture:
```bash
git checkout v2.1.0
npm run build:plugins && npm run test:all
# Optional: restore v2 OpenCode/model overrides if migrated
cp ~/.config/saas-kit/models.json.v2.bak ~/.config/saas-kit/models.json
```
