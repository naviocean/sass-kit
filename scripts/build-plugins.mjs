#!/usr/bin/env node

/**
 * Multi-Harness Plugin Compiler (build-plugins.mjs) — v3.0
 *
 * Compiles Single Source of Truth (.agent-core/) into 9 modular Squad Plugins
 * under plugins/saas-kit-* + root Marketplace manifests for:
 *   - Claude Code (.claude-plugin/marketplace.json + .claude-plugin/plugin.json + hooks/hooks.json)
 *   - Antigravity (.agents/plugins/marketplace.json + plugin.json + root hooks.json + subagents/*.json)
 *   - OpenCode (package.json + index.mjs + agents/ + commands/ + skills/)
 *
 * v3.0 Architecture:
 *   - saas-kit-core owns all 5 Role Agents compiled from .agent-core/templates/role-agent.template.md + roster.json
 *   - The 8 domain squads compile as Pure Domain Skill + Rule + Script Plugins (0 agents/, 0 subagents/)
 *
 * Usage:
 *   node scripts/build-plugins.mjs [--clean] [--only <squad>] [--check]
 */

import { createHash } from 'node:crypto';
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..');
const CORE_DIR = join(ROOT, '.agent-core');

const PLAYBOOKS = [
  'plan', 'build', 'review', 'ship', 'hotfix', 'meeting',
  'design', 'test', 'security', 'swarm', 'automate-me', 'reflect', 'correct',
];

const CORE_BUNDLED_SCRIPTS = [
  'security-gate.mjs',
  'repo-scanner.mjs',
  'triage-sizer.mjs',
  'configure-models.mjs',
  'experience-library.mjs',
];

function ensureDir(dir) {
  mkdirSync(dir, { recursive: true });
}

function writeJson(filePath, data) {
  ensureDir(dirname(filePath));
  writeFileSync(filePath, JSON.stringify(data, null, 2) + '\n', 'utf8');
}

function writeText(filePath, content) {
  ensureDir(dirname(filePath));
  writeFileSync(filePath, content, 'utf8');
}

function extractSkillDescription(skillMdPath) {
  if (!existsSync(skillMdPath)) return '';
  const raw = readFileSync(skillMdPath, 'utf8');
  const match = raw.match(/description:\s*(?:>-?\r?\n\s*)?([^\r\n]+)/);
  return match ? match[1].replace(/^["']|["']$/g, '').trim() : '';
}

function copyDirRecursive(src, dest) {
  ensureDir(dest);
  for (const entry of readdirSync(src)) {
    const srcPath = join(src, entry);
    const destPath = join(dest, entry);
    const st = statSync(srcPath);
    if (st.isDirectory()) {
      copyDirRecursive(srcPath, destPath);
    } else if (st.isFile()) {
      copyFileSync(srcPath, destPath);
    }
  }
}

const EXCLUDED_COMPANION_SUBDIRS = new Set(['scripts', 'evals', 'agents', 'node_modules', '.git']);
const EXCLUDED_COMPANION_FILES = new Set(['SKILL.md', 'package-lock.json', '.DS_Store']);

function escapeRegExp(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function rewriteCompanionLinks(mdText, skillName, copiedDirs, copiedTopFiles) {
  let out = mdText;
  if (copiedDirs.length > 0) {
    const dirPattern = copiedDirs.map(escapeRegExp).join('|');
    const dirRegex = new RegExp(`(^|[\\s(\\[\\\`"'])(?:\\.\\/)?((?:${dirPattern})\\/[a-zA-Z0-9._\\/*-]+)`, 'g');
    out = out.replace(dirRegex, (_, prefix, relPath) => `${prefix}${skillName}/${relPath}`);
  }
  if (copiedTopFiles.length > 0) {
    const filePattern = copiedTopFiles.map(escapeRegExp).join('|');
    const mdLinkRegex = new RegExp(`(\\]\\(\\s*)(?:\\.\\/)?((?:${filePattern})(?:#[^)\\s]+)?)(\\s*\\))`, 'g');
    out = out.replace(mdLinkRegex, (_, open, target, close) => `${open}${skillName}/${target}${close}`);
  }
  return out;
}

function buildRouterSkill({ pluginDir, routerSkillName, squadName, squadDescription, expertNames, refSkills }) {
  const skillDir = join(pluginDir, 'skills', routerSkillName);
  const refsDir = join(skillDir, 'references');
  ensureDir(refsDir);

  const indexRows = [];
  for (const skillName of refSkills) {
    const srcSkillDir = join(CORE_DIR, 'skills', skillName);
    const srcSkillMd = join(srcSkillDir, 'SKILL.md');
    if (!existsSync(srcSkillMd)) continue;

    const copiedDirs = [];
    const copiedTopFiles = [];
    for (const entry of readdirSync(srcSkillDir, { withFileTypes: true })) {
      const srcEntryPath = join(srcSkillDir, entry.name);
      if (entry.isDirectory()) {
        if (EXCLUDED_COMPANION_SUBDIRS.has(entry.name)) continue;
        copyDirRecursive(srcEntryPath, join(refsDir, skillName, entry.name));
        copiedDirs.push(entry.name);
      } else if (entry.isFile()) {
        if (EXCLUDED_COMPANION_FILES.has(entry.name)) continue;
        ensureDir(join(refsDir, skillName));
        copyFileSync(srcEntryPath, join(refsDir, skillName, entry.name));
        copiedTopFiles.push(entry.name);
      }
    }

    const rawSkillMd = readFileSync(srcSkillMd, 'utf8');
    const compiledSkillMd = rewriteCompanionLinks(rawSkillMd, skillName, copiedDirs, copiedTopFiles);
    writeText(join(refsDir, `${skillName}.md`), compiledSkillMd);

    let scriptNote = '—';
    const srcScriptsDir = join(srcSkillDir, 'scripts');
    if (existsSync(srcScriptsDir) && statSync(srcScriptsDir).isDirectory()) {
      copyDirRecursive(srcScriptsDir, join(skillDir, 'scripts', skillName));
      scriptNote = `\`scripts/${skillName}/\``;
    }

    const desc = extractSkillDescription(srcSkillMd) || `${skillName} reference guide`;
    indexRows.push(`| \`${skillName}\` | \`references/${skillName}.md\` | ${scriptNote} | ${desc.slice(0, 110)} |`);
  }

  const extraNote = routerSkillName === 'ai-engineer-expert'
    ? `\n> **Shared Python Core**: For \`async-python-patterns\`, \`python-type-safety\`, \`python-testing-patterns\`, \`python-error-handling\`, \`python-observability\`, \`python-resilience\`, and \`python-code-style\`, also read \`../python-backend-expert/SKILL.md\` in this same \`saas-kit-python-ai\` plugin.\n`
    : '';

  const roleScopeLabel = expertNames.length > 0
    ? ` (core roles: ${expertNames.map((e) => `\`${e}\``).join(', ')})`
    : ' (Pure Domain Skill Plugin — executed by primary agent or core `implementer`/`implementer-pro`)';

  const skillMd = `---
name: ${routerSkillName}
description: >-
  Router skill for ${squadName}. ${squadDescription}
  Loads deep domain guides lazily from references/ on demand to keep context lean.
---

# ${routerSkillName}

Consolidated domain router for **${squadName}**${roleScopeLabel}.
${extraNote}
**MANDATORY**: Before writing code or giving domain advice, read the matching reference file(s) below (and use bundled helper scripts where listed):

| Topic | Reference File | Helper Scripts | Summary |
|---|---|---|---|
${indexRows.join('\n')}
`;

  writeText(join(skillDir, 'SKILL.md'), skillMd);
}

function splitSquadSkillsForRouters(squadKey, routerSkills, packCfg) {
  const skillsList = packCfg?.skills || [];
  if (routerSkills.length === 1) {
    return new Map([[routerSkills[0], skillsList.filter((s) => s !== 'saas-help' && s !== 'saas-mode')]]);
  }

  if (packCfg?.routers && typeof packCfg.routers === 'object') {
    const result = new Map();
    const assigned = new Set();
    for (const routerName of routerSkills) {
      const list = packCfg.routers[routerName] || [];
      result.set(routerName, list);
      for (const s of list) assigned.add(s);
    }
    const unassigned = skillsList.filter((s) => s !== 'saas-help' && s !== 'saas-mode' && !assigned.has(s));
    if (unassigned.length > 0) {
      throw new Error(`Unassigned skills in ${squadKey} routers mapping: ${unassigned.join(', ')}`);
    }
    return result;
  }

  return new Map([[routerSkills[0], skillsList]]);
}

function renderRolePrompt(templateText, agentName, roleSpec) {
  const routerProtocol = roleSpec.routerSkill === 'dynamic'
    ? [
        'Before implementing or editing any file:',
        '1. Read the assigned domain Router Skill `skills/<domain>-expert/SKILL.md` (plus `skills/core-engineering/SKILL.md` in `saas-kit-core` for shared standards).',
        '2. Open and follow EVERY matching guide in `references/*.md` (and use bundled helper scripts in `scripts/` when listed).',
        '3. Do NOT fall back to generic boilerplate when a domain reference guide exists.',
      ].join('\n')
    : [
        'Before implementing, reviewing, or answering tasks:',
        `1. Read \`skills/${roleSpec.routerSkill}/SKILL.md\` in \`saas-kit-core\`.`,
        `2. Open and follow EVERY matching guide in \`skills/${roleSpec.routerSkill}/references/*.md\` (and use bundled helper scripts in \`skills/${roleSpec.routerSkill}/scripts/\` when listed).`,
        '3. Do NOT fall back to generic boilerplate when a domain reference guide exists.',
      ].join('\n');

  const sandboxRules = [
    `- **Write Access**: \`enableWriteTools: ${roleSpec.sandbox.enableWriteTools}\`${roleSpec.sandbox.enableWriteTools ? '' : ' (READ-ONLY — never edit or write files)'}`,
    `- **DAG Enforcement**: \`enableSubagentTools: ${roleSpec.sandbox.enableSubagentTools}\`${roleSpec.sandbox.enableSubagentTools ? ' (only orchestrator may spawn subagents)' : ' (workers MUST NOT spawn nested subagents)'}`,
    `- **Workspace Isolation**: \`${roleSpec.sandbox.workspace}\``,
    `- **Scope Boundary**: ${roleSpec.ownedPaths.length > 0 ? `Owned paths: ${roleSpec.ownedPaths.map((p) => `\`${p}\``).join(', ')}` : 'Only touch files explicitly assigned in task `ownedPaths`; verified by `tech-lead` Merge Scope Gate before branch merge.'}`,
  ].join('\n');

  return templateText
    .replaceAll('{{NAME}}', agentName)
    .replaceAll('{{ROLE}}', roleSpec.role)
    .replaceAll('{{DESCRIPTION}}', roleSpec.description)
    .replaceAll('{{ROUTER_PROTOCOL}}', routerProtocol)
    .replaceAll('{{SANDBOX_RULES}}', sandboxRules)
    .replaceAll('{{OUTPUT_CONTRACT}}', roleSpec.outputContract)
    .trim();
}

function buildMcpConfigs(pluginDir) {
  const opencodePath = join(ROOT, 'opencode.json');
  const claudeServers = {};
  const antigravityServers = {};
  if (existsSync(opencodePath)) {
    const oc = JSON.parse(readFileSync(opencodePath, 'utf8'));
    for (const [name, cfg] of Object.entries(oc.mcp || {})) {
      if (cfg.type === 'local' && Array.isArray(cfg.command) && cfg.command.length > 0) {
        const localCfg = {
          command: cfg.command[0],
          args: cfg.command.slice(1),
        };
        claudeServers[name] = localCfg;
        antigravityServers[name] = localCfg;
      } else if (cfg.type === 'remote' && cfg.url) {
        claudeServers[name] = { url: cfg.url };
        antigravityServers[name] = { serverUrl: cfg.url };
      }
    }
  }
  writeJson(join(pluginDir, '.mcp.json'), { mcpServers: claudeServers });
  writeJson(join(pluginDir, 'mcp_config.json'), { mcpServers: antigravityServers });
}

function buildCoreExtras(pluginDir, roster) {
  // 1. Entrypoint skills: saas-help & saas-mode + 13 lazy playbooks
  ensureDir(join(pluginDir, 'skills', 'saas-help'));
  copyFileSync(
    join(CORE_DIR, 'skills', 'saas-help', 'SKILL.md'),
    join(pluginDir, 'skills', 'saas-help', 'SKILL.md'),
  );
  ensureDir(join(pluginDir, 'skills', 'saas-mode', 'references'));
  copyFileSync(
    join(CORE_DIR, 'skills', 'saas-mode', 'SKILL.md'),
    join(pluginDir, 'skills', 'saas-mode', 'SKILL.md'),
  );

  for (const pb of PLAYBOOKS) {
    const src = join(CORE_DIR, 'commands', `${pb}.md`);
    if (existsSync(src)) {
      copyFileSync(src, join(pluginDir, 'skills', 'saas-mode', 'references', `${pb}.md`));
    }
  }

  // 2. Thin slash command wrappers for Claude Code & OpenCode
  ensureDir(join(pluginDir, 'commands'));
  writeText(
    join(pluginDir, 'commands', 'saas-help.md'),
    '# /saas-help\n\nActivate the `saas-help` skill (`skills/saas-help/SKILL.md`) to guide the user through SaaS Kit v3.0, installed pure domain skill squads, and model preset onboarding.\n',
  );
  writeText(
    join(pluginDir, 'commands', 'saas-mode.md'),
    '# /saas-mode\n\nActivate the `saas-mode` skill (`skills/saas-mode/SKILL.md`) to orchestrate the user request with Adaptive Socratic Sizing, 5 Core Role Agents, Pure Domain Skill Plugins, and lazy playbooks.\n',
  );
  for (const pb of PLAYBOOKS) {
    const cmdName = pb === 'swarm' ? 'saas-swarm' : pb;
    writeText(
      join(pluginDir, 'commands', `${cmdName}.md`),
      `# /${cmdName}\n\nActivate \`saas-mode\` and execute the lazy playbook at \`skills/saas-mode/references/${pb}.md\` following \`rules/AGENTS.md\` and \`roster.json\`.\n`,
    );
  }

  // 3. Multi-harness AgentShield hooks
  ensureDir(join(pluginDir, 'hooks'));
  const guardDest = join(pluginDir, 'hooks', 'pre-tool-guard.mjs');
  copyFileSync(join(CORE_DIR, 'hooks', 'pre-tool-guard.mjs'), guardDest);
  chmodSync(guardDest, 0o755);

  writeJson(join(pluginDir, 'hooks.json'), {
    'agentshield-pre-tool-guard': {
      PreToolUse: [
        {
          matcher: 'run_command|write_file|edit_file',
          hooks: [
            {
              type: 'command',
              command: 'node ./hooks/pre-tool-guard.mjs --harness antigravity',
              timeout: 10,
            },
          ],
        },
      ],
    },
  });

  writeJson(join(pluginDir, 'hooks', 'hooks.json'), {
    hooks: {
      PreToolUse: [
        {
          matcher: 'Bash|Write|Edit',
          hooks: [
            {
              type: 'command',
              command: 'node "${CLAUDE_PLUGIN_ROOT}/hooks/pre-tool-guard.mjs" --harness claude',
            },
          ],
        },
      ],
    },
  });

  // 4. MCP configs
  buildMcpConfigs(pluginDir);

  // 5. Presets bundle
  const presetsSrc = join(CORE_DIR, 'presets');
  const presetsDest = join(pluginDir, 'presets');
  ensureDir(presetsDest);
  for (const file of readdirSync(presetsSrc)) {
    if (file.endsWith('.json')) {
      copyFileSync(join(presetsSrc, file), join(presetsDest, file));
    }
  }

  // 6. Standards & templates
  const standardsSrc = join(CORE_DIR, 'standards');
  const standardsDest = join(pluginDir, 'standards');
  ensureDir(standardsDest);
  for (const file of readdirSync(standardsSrc)) {
    const full = join(standardsSrc, file);
    if (statSync(full).isFile()) {
      copyFileSync(full, join(standardsDest, file));
    }
  }

  // 7. Bundled runtime scripts + roster.json
  const scriptsDest = join(pluginDir, 'scripts');
  ensureDir(scriptsDest);
  for (const scriptName of CORE_BUNDLED_SCRIPTS) {
    const src = join(ROOT, 'scripts', scriptName);
    if (existsSync(src)) {
      copyFileSync(src, join(scriptsDest, scriptName));
    }
  }
  writeJson(join(scriptsDest, 'roster.json'), roster);
  writeJson(join(pluginDir, 'roster.json'), roster);

  // 8. OpenCode @opencode-ai/plugin ESM entrypoint
  writeText(
    join(pluginDir, 'index.mjs'),
    `import { evaluateToolCall, isSensitiveFile } from './hooks/pre-tool-guard.mjs';
import { resolveActiveModels } from './scripts/configure-models.mjs';

export { resolveActiveModels };

export const SaasKitCorePlugin = async () => {
  return {
    'tool.execute.before': async (input, output) => {
      const toolName = input?.tool || '';
      const toolArgs = output?.args || input?.args || {};
      const verdict = evaluateToolCall(toolName, toolArgs);
      if (verdict.blocked) {
        throw new Error(\`AgentShield Runtime Guard Block: \${verdict.reason}\`);
      }
    },
    'permission.ask': async (perm, out) => {
      const targetFile = perm?.file || perm?.path || '';
      if (targetFile && isSensitiveFile(targetFile)) {
        out.status = 'deny';
      }
    },
  };
};

export default SaasKitCorePlugin;
`,
  );
}

function compactAlwaysOnRules(ruleParts) {
  let promptDefenseBlock = '';
  const cleanedParts = [];

  for (const raw of ruleParts) {
    const match = raw.match(/## Prompt Defense Baseline \(OWASP LLM01–LLM10\)[\s\S]*$/m);
    if (match && !promptDefenseBlock) {
      promptDefenseBlock = match[0].trim();
    }
    let body = raw.replace(/\r?\n*## Prompt Defense Baseline \(OWASP LLM01–LLM10\)[\s\S]*$/m, '').trim();
    // Strip multi-line fenced code blocks (>= 4 lines) so always-on AGENTS.md stays under Antigravity's 24KB limit
    body = body.replace(/```[^\n]*\r?\n(?:[^\n]*\r?\n){3,}?```/g, '> _(See `skills/core-engineering/references/` for full code examples.)_');
    body = body.replace(/\n{3,}/g, '\n\n');
    cleanedParts.push(body);
  }

  let combined = cleanedParts.join('\n\n---\n\n');
  if (promptDefenseBlock) {
    combined += `\n\n---\n\n${promptDefenseBlock}`;
  }
  combined += '\n';

  if (Buffer.byteLength(combined, 'utf8') > 23500) {
    combined = combined
      .replace(/```[\s\S]*?```/g, '> _(See `skills/core-engineering/references/` for example.)_')
      .replace(/\n{3,}/g, '\n\n');
  }

  return combined;
}

function buildSquadPlugin({ outPluginsDir, squadKey, squad, roster, skillPacks, roleTemplate }) {
  const pluginDir = join(outPluginsDir, squad.pluginId);
  ensureDir(pluginDir);

  const version = roster.version || '3.0.0';
  const owner = roster.marketplace.owner;
  const repoUrl = `https://github.com/${roster.marketplace.repo}`;

  // 1. Claude Code & Codex manifests
  const pluginManifest = {
    name: squad.pluginId,
    version,
    description: squad.description,
    author: owner,
    repository: repoUrl,
    license: 'MIT',
  };
  writeJson(join(pluginDir, '.claude-plugin', 'plugin.json'), pluginManifest);
  writeJson(join(pluginDir, '.codex-plugin', 'plugin.json'), pluginManifest);

  // 2. Antigravity native manifest
  const agyManifest = {
    name: squad.pluginId,
    version,
    description: squad.description,
    author: owner,
    repository: { type: 'git', url: repoUrl },
  };
  if (!squad.defaultEnabled) {
    agyManifest.disabled = true;
  }
  writeJson(join(pluginDir, 'plugin.json'), agyManifest);

  // 3. OpenCode package.json
  const pkgJson = {
    name: `@saas-kit/${squad.pluginId.replace(/^saas-kit-/, '')}`,
    version,
    type: 'module',
    description: squad.description,
    license: 'MIT',
    repository: { type: 'git', url: `${repoUrl}.git` },
  };
  if (squadKey === 'core') {
    pkgJson.main = './index.mjs';
    pkgJson.exports = { '.': './index.mjs' };
  } else {
    pkgJson.peerDependencies = { '@saas-kit/core': `^${version}` };
  }
  writeJson(join(pluginDir, 'package.json'), pkgJson);

  // 4. Consolidated Antigravity rules/AGENTS.md
  if (squadKey === 'core') {
    const ruleParts = [];
    for (const ruleFile of readdirSync(join(CORE_DIR, 'rules')).sort()) {
      if (!ruleFile.endsWith('.md')) continue;
      ruleParts.push(readFileSync(join(CORE_DIR, 'rules', ruleFile), 'utf8').trim());
    }
    writeText(join(pluginDir, 'rules', 'AGENTS.md'), compactAlwaysOnRules(ruleParts));
  } else {
    const routersSummary = squad.routerSkills.map((r) => `\`skills/${r}/SKILL.md\``).join(', ');
    const domainPathsSummary = (squad.domainPaths || []).map((p) => `\`${p}\``).join(', ') || 'domain-scoped files';
    writeText(
      join(pluginDir, 'rules', 'AGENTS.md'),
      `# ${squad.name} (${squad.pluginId})\n\nPure Domain Skill Plugin — prerequisite: \`saas-kit-core\` must be enabled.\n\n## Router Skills\n\n- ${routersSummary}\n\n## Domain Path Conventions\n\n- Typical owned paths passed to \`implementer\` / \`implementer-pro\`: ${domainPathsSummary}\n- Executed directly by the primary agent or by core \`implementer\` / \`implementer-pro\` workers with Merge Scope Gate verification.\n`,
    );
  }

  // 5. Role Agents ONLY for saas-kit-core (0 agents/subagents for pure domain skill plugins)
  if (!squad.pureSkillPlugin && Array.isArray(squad.agents) && squad.agents.length > 0) {
    ensureDir(join(pluginDir, 'agents'));
    ensureDir(join(pluginDir, 'subagents'));
    for (const agentName of squad.agents) {
      const roleSpec = roster.roles[agentName];
      if (!roleSpec) {
        throw new Error(`Missing role definition "${agentName}" in roster.json roles`);
      }
      const renderedBody = renderRolePrompt(roleTemplate, agentName, roleSpec);
      const claudeTier = roleSpec.defaultModelTier?.claude || 'sonnet';
      const agyTier = roleSpec.defaultModelTier?.antigravity || 'flash';

      const compiledMd = `---
name: ${agentName}
description: ${roleSpec.description}
model: inherit
---

> **Recommended Model Tier**: Antigravity \`${agyTier}\` | Claude Code \`${claudeTier}\` (configured via \`subagents/${agentName}.json\` or \`configure-models.mjs\`).

${renderedBody}
`;
      writeText(join(pluginDir, 'agents', `${agentName}.md`), compiledMd);

      const subagentJson = {
        name: agentName,
        role: roleSpec.role,
        description: roleSpec.description,
        model: roleSpec.defaultModelTier?.antigravity || 'flash',
        workspace: roleSpec.sandbox.workspace,
        enableWriteTools: roleSpec.sandbox.enableWriteTools,
        enableSubagentTools: roleSpec.sandbox.enableSubagentTools,
        enableMCPTools: roleSpec.sandbox.enableMCPTools,
        systemPrompt: renderedBody,
      };
      writeJson(join(pluginDir, 'subagents', `${agentName}.json`), subagentJson);
    }
  }

  // 6. Router Skills + lazy references/
  const packCfg = skillPacks.packs[squadKey] || { skills: [] };
  const routerList = squad.routerSkills.filter((r) => r !== 'saas-help' && r !== 'saas-mode');
  const routerMap = splitSquadSkillsForRouters(squadKey, routerList, packCfg);
  for (const [routerName, refSkills] of routerMap.entries()) {
    buildRouterSkill({
      pluginDir,
      routerSkillName: routerName,
      squadName: squad.name,
      squadDescription: squad.description,
      expertNames: squad.agents || [],
      refSkills,
    });
  }

  // 7. Core extras
  if (squadKey === 'core') {
    buildCoreExtras(pluginDir, roster);
  }
}

function buildMarketplaceManifests(outRoot, roster) {
  const version = roster.version || '3.0.0';
  const pluginsList = Object.values(roster.squads).map((squad) => ({
    name: squad.pluginId,
    version,
    description: squad.description,
    source: `./plugins/${squad.pluginId}`,
  }));

  const totalSquads = pluginsList.length;
  const pureDomainCount = Object.entries(roster.squads).filter(([k, s]) => k !== 'core' && s.pureSkillPlugin === true).length;

  const manifest = {
    name: roster.marketplace.name,
    owner: roster.marketplace.owner,
    description: `Plugin-first multi-agent SaaS development team kit for Claude Code, Antigravity, and OpenCode — 5 Core Role Agents across ${totalSquads} Squad Plugins (${pureDomainCount} Pure Domain Skill Plugins).`,
    plugins: pluginsList,
  };

  writeJson(join(outRoot, '.claude-plugin', 'marketplace.json'), manifest);
  writeJson(join(outRoot, '.agents', 'plugins', 'marketplace.json'), manifest);
}

function hashTree(baseDir, subPaths) {
  const hashes = new Map();
  function walk(target) {
    if (!existsSync(target)) return;
    const st = statSync(target);
    if (st.isDirectory()) {
      for (const entry of readdirSync(target).sort()) {
        walk(join(target, entry));
      }
    } else if (st.isFile()) {
      const rel = relative(baseDir, target).replace(/\\/g, '/');
      const digest = createHash('sha256').update(readFileSync(target)).digest('hex');
      hashes.set(rel, digest);
    }
  }
  for (const sub of subPaths) {
    walk(join(baseDir, sub));
  }
  return hashes;
}

export function buildAllPlugins({ outRoot = ROOT, clean = false, only = null } = {}) {
  const roster = JSON.parse(readFileSync(join(CORE_DIR, 'roster.json'), 'utf8'));
  const skillPacks = JSON.parse(readFileSync(join(CORE_DIR, 'skill-packs.json'), 'utf8'));
  const roleTemplate = readFileSync(join(CORE_DIR, 'templates', 'role-agent.template.md'), 'utf8');
  const outPluginsDir = join(outRoot, 'plugins');

  if (clean && existsSync(outPluginsDir)) {
    rmSync(outPluginsDir, { recursive: true, force: true });
  }
  ensureDir(outPluginsDir);

  const squadEntries = Object.entries(roster.squads).filter(([k]) => !only || k === only);
  if (squadEntries.length === 0) {
    throw new Error(`Unknown squad "${only}". Valid: ${Object.keys(roster.squads).join(', ')}`);
  }

  for (const [squadKey, squad] of squadEntries) {
    buildSquadPlugin({ outPluginsDir, squadKey, squad, roster, skillPacks, roleTemplate });
  }

  if (!only) {
    buildMarketplaceManifests(outRoot, roster);
  }

  return { squadCount: squadEntries.length };
}

function runCheck() {
  const tempRoot = mkdtempSync(join(tmpdir(), 'saas-kit-check-'));
  try {
    buildAllPlugins({ outRoot: tempRoot, clean: true });
    const tracked = ['plugins', '.claude-plugin/marketplace.json', '.agents/plugins/marketplace.json'];
    const expected = hashTree(tempRoot, tracked);
    const actual = hashTree(ROOT, tracked);

    const diffs = [];
    for (const [file, hash] of expected.entries()) {
      if (!actual.has(file)) diffs.push(`MISSING: ${file}`);
      else if (actual.get(file) !== hash) diffs.push(`DRIFT: ${file}`);
    }
    for (const file of actual.keys()) {
      if (!expected.has(file)) diffs.push(`EXTRA: ${file}`);
    }

    if (diffs.length > 0) {
      console.error(`Plugin build drift detected (${diffs.length} differences):\n` + diffs.slice(0, 20).join('\n'));
      process.exit(1);
    }
    console.log(`✔ Plugin build is up-to-date (${expected.size} files verified)`);
  } finally {
    rmSync(tempRoot, { recursive: true, force: true });
  }
}

function runCli(argv) {
  const args = argv.slice(2);
  let clean = false;
  let check = false;
  let only = null;

  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--clean') clean = true;
    else if (args[i] === '--check') check = true;
    else if (args[i] === '--only' && args[i + 1]) only = args[++i];
    else if (args[i].startsWith('--only=')) only = args[i].split('=')[1];
  }

  if (check) {
    runCheck();
    return;
  }

  const { squadCount } = buildAllPlugins({ outRoot: ROOT, clean, only });
  console.log(`✔ Built ${squadCount} multi-harness squad plugin(s) into plugins/`);
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))) {
  runCli(process.argv);
}
