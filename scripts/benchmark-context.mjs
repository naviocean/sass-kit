#!/usr/bin/env node

/**
 * Tier 1 Benchmark: Static Context & Token Budget Comparison
 * Compares a baseline git tag (v1.8.0 flat or v2.1.0 plugin-first) vs the current workspace
 * (v2.x or v3.0 Role-Based + Pure Skill Plugins).
 *
 * Usage:
 *   node scripts/benchmark-context.mjs [--baseline v2.1.0] [--json] [--out <path>]
 */

import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const ROOT = resolve(__dirname, '..');

function parseArgs(argv) {
  const opts = { baseline: 'v1.8.0', json: false, out: null };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--baseline' && argv[i + 1]) opts.baseline = argv[++i];
    else if (argv[i] === '--json') opts.json = true;
    else if (argv[i] === '--out' && argv[i + 1]) opts.out = argv[++i];
  }
  return opts;
}

function estimateTokens(chars) {
  return Math.ceil(chars / 4);
}

function git(args) {
  return execFileSync('git', args, {
    cwd: ROOT,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
}

function parseFrontmatter(content) {
  const match = content.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!match) return { name: '', description: '', raw: '' };
  const raw = match[1];
  const nameMatch = raw.match(/^name:\s*(.+)$/m);
  const descSingle = raw.match(/^description:\s*([^\n|>].*)$/m);
  let description = descSingle ? descSingle[1].trim().replace(/^['"]|['"]$/g, '') : '';
  if (!description) {
    const descBlock = raw.match(/^description:\s*[|>]-?\r?\n((?:[ \t]+.+\r?\n?)+)/m);
    if (descBlock) {
      description = descBlock[1].replace(/^[ \t]+/gm, '').trim();
    }
  }
  return {
    name: nameMatch ? nameMatch[1].trim().replace(/^['"]|['"]$/g, '') : '',
    description,
    raw,
  };
}

function formatAntigravitySkillEntry(name, pathStr, description) {
  return `- ${name} (${pathStr}): ${description}\n`;
}

function walkFiles(dir, result = []) {
  if (!existsSync(dir)) return result;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) walkFiles(full, result);
    else result.push(full);
  }
  return result;
}

function countPresetEntriesFromGit(tag) {
  const presetPaths = git(['ls-tree', '-r', '--name-only', tag, '.agent-core/presets/'])
    .split('\n')
    .filter((p) => /agent-models-.*\.json$/.test(p));
  let total = 0;
  for (const p of presetPaths) {
    const data = JSON.parse(git(['show', `${tag}:${p}`]));
    total += Object.keys(data.agents || {}).length;
  }
  return total;
}

function countPresetEntriesFromDisk() {
  const dir = join(ROOT, '.agent-core', 'presets');
  if (!existsSync(dir)) return 0;
  let total = 0;
  for (const f of readdirSync(dir)) {
    if (!/^agent-models-.*\.json$/.test(f)) continue;
    const data = JSON.parse(readFileSync(join(dir, f), 'utf8'));
    total += Object.keys(data.agents || {}).length;
  }
  return total;
}

function measurePluginBaseline(tag) {
  const roster = JSON.parse(git(['show', `${tag}:.agent-core/roster.json`]));
  const pluginSkillPaths = git(['ls-tree', '-r', '--name-only', tag, 'plugins/'])
    .split('\n')
    .filter((p) => /^plugins\/[^/]+\/skills\/[^/]+\/SKILL\.md$/.test(p));

  const pluginToSquad = new Map();
  for (const [squadKey, cfg] of Object.entries(roster.squads || {})) {
    pluginToSquad.set(cfg.pluginId, squadKey);
  }

  let skillCatalogChars = 0;
  let totalSkillBodyBytes = 0;
  const perSquadSkills = new Map();

  for (const p of pluginSkillPaths) {
    const content = git(['show', `${tag}:${p}`]);
    totalSkillBodyBytes += Buffer.byteLength(content, 'utf8');
    const fm = parseFrontmatter(content);
    const skillName = fm.name || p.split('/').slice(-2, -1)[0];
    const entry = formatAntigravitySkillEntry(skillName, p, fm.description || '');
    skillCatalogChars += entry.length;

    const pluginId = p.split('/')[1];
    const squad = pluginToSquad.get(pluginId) || 'core';
    if (!perSquadSkills.has(squad)) perSquadSkills.set(squad, { count: 0, eagerChars: 0 });
    const s = perSquadSkills.get(squad);
    s.count += 1;
    s.eagerChars += entry.length;
  }

  let rulesChars = 0;
  try {
    rulesChars += git(['show', `${tag}:plugins/saas-kit-core/rules/AGENTS.md`]).length;
  } catch {
    // ignore if absent
  }

  const subagentPaths = git(['ls-tree', '-r', '--name-only', tag, 'plugins/'])
    .split('\n')
    .filter((p) => /^plugins\/[^/]+\/subagents\/[^/]+\.json$/.test(p));
  const agentMdPaths = git(['ls-tree', '-r', '--name-only', tag, 'plugins/'])
    .split('\n')
    .filter((p) => /^plugins\/[^/]+\/agents\/[^/]+\.md$/.test(p));

  let agentCatalogChars = 0;
  for (const p of subagentPaths) {
    const sub = JSON.parse(git(['show', `${tag}:${p}`]));
    agentCatalogChars += `- ${sub.name} (${sub.role}): ${sub.description}\n`.length;
  }

  const allPluginMeta = git(['ls-tree', '-r', '-l', tag, 'plugins/'])
    .split('\n')
    .filter(Boolean);
  let diskBytes = 0;
  for (const line of allPluginMeta) {
    const match = line.match(/^\d+\s+blob\s+[0-9a-f]+\s+(\d+)\t/);
    if (match) diskBytes += Number(match[1]);
  }

  const totalEagerChars = skillCatalogChars + rulesChars + agentCatalogChars;
  return {
    tag,
    layout: 'plugin-first',
    eagerSkillCount: pluginSkillPaths.length,
    skillCatalogChars,
    skillCatalogTokens: estimateTokens(skillCatalogChars),
    rulesChars,
    rulesTokens: estimateTokens(rulesChars),
    agentCount: subagentPaths.length,
    nativeSandboxedSubagents: subagentPaths.length,
    compiledAgentManifests: subagentPaths.length + agentMdPaths.length,
    presetMappings: countPresetEntriesFromGit(tag),
    agentCatalogChars,
    agentCatalogTokens: estimateTokens(agentCatalogChars),
    totalEagerChars,
    totalEagerTokens: estimateTokens(totalEagerChars),
    totalSkillBodyBytes,
    diskBytes,
    perSquadSkills,
  };
}

function measureBaseline(tag) {
  const pluginFiles = git(['ls-tree', '-r', '--name-only', tag, 'plugins/']).trim();
  if (pluginFiles) {
    return measurePluginBaseline(tag);
  }

  const skillPaths = git(['ls-tree', '-r', '--name-only', tag, '.agent-core/skills/'])
    .split('\n')
    .filter((p) => p.endsWith('/SKILL.md'));

  const packJson = JSON.parse(git(['show', `${tag}:.agent-core/skill-packs.json`]));
  const skillPackMap = new Map();
  for (const [packKey, packCfg] of Object.entries(packJson.packs || {})) {
    for (const skillName of packCfg.skills || []) {
      if (!skillPackMap.has(skillName)) skillPackMap.set(skillName, packKey);
    }
  }

  let skillCatalogChars = 0;
  let totalSkillBodyBytes = 0;
  const perSquadSkills = new Map();

  for (const p of skillPaths) {
    const content = git(['show', `${tag}:${p}`]);
    totalSkillBodyBytes += Buffer.byteLength(content, 'utf8');
    const fm = parseFrontmatter(content);
    const skillName = fm.name || p.split('/').slice(-2, -1)[0];
    const entry = formatAntigravitySkillEntry(skillName, p, fm.description || '');
    skillCatalogChars += entry.length;

    const squad = skillPackMap.get(skillName) || 'core';
    if (!perSquadSkills.has(squad)) perSquadSkills.set(squad, { count: 0, eagerChars: 0 });
    const s = perSquadSkills.get(squad);
    s.count += 1;
    s.eagerChars += entry.length;
  }

  const rulePaths = git(['ls-tree', '-r', '--name-only', tag, '.agent-core/rules/'])
    .split('\n')
    .filter((p) => p.endsWith('.md'));

  let rulesChars = 0;
  try {
    rulesChars += git(['show', `${tag}:AGENTS.md`]).length;
  } catch {
    // ignore if absent
  }
  for (const p of rulePaths) {
    rulesChars += git(['show', `${tag}:${p}`]).length;
  }

  const agentPaths = git(['ls-tree', '-r', '--name-only', tag, '.agent-core/agents/'])
    .split('\n')
    .filter((p) => p.endsWith('.md'));
  let agentCatalogChars = 0;
  for (const p of agentPaths) {
    const fm = parseFrontmatter(git(['show', `${tag}:${p}`]));
    agentCatalogChars += `- ${fm.name}: ${fm.description}\n`.length;
  }

  const allCoreMeta = git(['ls-tree', '-r', '-l', tag, '.agent-core/'])
    .split('\n')
    .filter(Boolean);
  let diskBytes = 0;
  for (const line of allCoreMeta) {
    const match = line.match(/^\d+\s+blob\s+[0-9a-f]+\s+(\d+)\t/);
    if (match) diskBytes += Number(match[1]);
  }

  const totalEagerChars = skillCatalogChars + rulesChars + agentCatalogChars;

  return {
    tag,
    layout: 'flat-sync',
    eagerSkillCount: skillPaths.length,
    skillCatalogChars,
    skillCatalogTokens: estimateTokens(skillCatalogChars),
    rulesChars,
    rulesTokens: estimateTokens(rulesChars),
    agentCount: agentPaths.length,
    nativeSandboxedSubagents: 0,
    compiledAgentManifests: agentPaths.length,
    presetMappings: countPresetEntriesFromGit(tag),
    agentCatalogChars,
    agentCatalogTokens: estimateTokens(agentCatalogChars),
    totalEagerChars,
    totalEagerTokens: estimateTokens(totalEagerChars),
    totalSkillBodyBytes,
    diskBytes,
    perSquadSkills,
  };
}

function measureCurrentFullSquads() {
  const roster = JSON.parse(readFileSync(join(ROOT, '.agent-core', 'roster.json'), 'utf8'));
  const pluginsRoot = join(ROOT, 'plugins');

  let eagerSkillCount = 0;
  let skillCatalogChars = 0;
  let totalLazyReferenceFiles = 0;
  let totalLazyReferenceBytes = 0;
  let totalBundledScriptFiles = 0;
  let agentCatalogChars = 0;
  let nativeSandboxedSubagents = 0;
  let compiledAgentMdCount = 0;
  let diskBytes = 0;

  const perSquad = new Map();

  for (const [squadKey, squadCfg] of Object.entries(roster.squads)) {
    const pluginDir = join(pluginsRoot, squadCfg.pluginId);
    const files = walkFiles(pluginDir);
    for (const f of files) diskBytes += statSync(f).size;

    const squadStats = {
      pluginId: squadCfg.pluginId,
      routerSkills: 0,
      eagerChars: 0,
      referenceFiles: 0,
      referenceBytes: 0,
      scriptFiles: 0,
      subagents: 0,
    };

    const skillsDir = join(pluginDir, 'skills');
    if (existsSync(skillsDir)) {
      for (const skillDirName of readdirSync(skillsDir)) {
        const skillMd = join(skillsDir, skillDirName, 'SKILL.md');
        if (!existsSync(skillMd)) continue;
        const content = readFileSync(skillMd, 'utf8');
        const fm = parseFrontmatter(content);
        const entry = formatAntigravitySkillEntry(
          fm.name || skillDirName,
          `plugins/${squadCfg.pluginId}/skills/${skillDirName}/SKILL.md`,
          fm.description || '',
        );
        eagerSkillCount += 1;
        skillCatalogChars += entry.length;
        squadStats.routerSkills += 1;
        squadStats.eagerChars += entry.length;

        const refsDir = join(skillsDir, skillDirName, 'references');
        if (existsSync(refsDir)) {
          for (const rf of walkFiles(refsDir)) {
            if (rf.endsWith('.md')) {
              const sz = statSync(rf).size;
              totalLazyReferenceFiles += 1;
              totalLazyReferenceBytes += sz;
              squadStats.referenceFiles += 1;
              squadStats.referenceBytes += sz;
            }
          }
        }

        const scriptsDir = join(skillsDir, skillDirName, 'scripts');
        if (existsSync(scriptsDir)) {
          const sFiles = walkFiles(scriptsDir);
          totalBundledScriptFiles += sFiles.length;
          squadStats.scriptFiles += sFiles.length;
        }
      }
    }

    const subagentsDir = join(pluginDir, 'subagents');
    if (existsSync(subagentsDir)) {
      for (const file of readdirSync(subagentsDir)) {
        if (!file.endsWith('.json')) continue;
        const sub = JSON.parse(readFileSync(join(subagentsDir, file), 'utf8'));
        nativeSandboxedSubagents += 1;
        squadStats.subagents += 1;
        agentCatalogChars += `- ${sub.name} (${sub.role}): ${sub.description}\n`.length;
      }
    }

    const agentsDir = join(pluginDir, 'agents');
    if (existsSync(agentsDir)) {
      for (const file of readdirSync(agentsDir)) {
        if (file.endsWith('.md')) compiledAgentMdCount += 1;
      }
    }

    perSquad.set(squadKey, squadStats);
  }

  const coreAgentsRule = readFileSync(join(pluginsRoot, 'saas-kit-core', 'rules', 'AGENTS.md'), 'utf8');
  const rulesChars = coreAgentsRule.length;
  const totalEagerChars = skillCatalogChars + rulesChars + agentCatalogChars;

  let agyValidate = { available: false, passed: 0, total: 9, errors: [] };
  try {
    execFileSync('which', ['agy'], { stdio: 'ignore' });
    agyValidate.available = true;
    for (const squadCfg of Object.values(roster.squads)) {
      const pDir = join(pluginsRoot, squadCfg.pluginId);
      try {
        execFileSync('agy', ['plugin', 'validate', pDir], { cwd: ROOT, encoding: 'utf8', stdio: 'pipe' });
        agyValidate.passed += 1;
      } catch (err) {
        agyValidate.errors.push(`${squadCfg.pluginId}: ${(err.stderr || err.stdout || err.message).trim()}`);
      }
    }
  } catch {
    // agy CLI not installed
  }

  const avgRefBytes = totalLazyReferenceFiles > 0 ? Math.round(totalLazyReferenceBytes / totalLazyReferenceFiles) : 0;
  const typicalOnDemandTokens = estimateTokens(2200 + avgRefBytes * 2);
  const roleCount = Object.keys(roster.roles || roster.experts || {}).length;

  return {
    version: `v${roster.version || '2.0.0'} (Full 9 Squads Enabled)`,
    rosterMode: roster.roles ? 'roles-v3' : 'experts-v2',
    roleCount,
    eagerSkillCount,
    skillCatalogChars,
    skillCatalogTokens: estimateTokens(skillCatalogChars),
    rulesChars,
    rulesTokens: estimateTokens(rulesChars),
    agentCount: nativeSandboxedSubagents,
    nativeSandboxedSubagents,
    compiledAgentManifests: nativeSandboxedSubagents + compiledAgentMdCount,
    presetMappings: countPresetEntriesFromDisk(),
    agentCatalogChars,
    agentCatalogTokens: estimateTokens(agentCatalogChars),
    totalEagerChars,
    totalEagerTokens: estimateTokens(totalEagerChars),
    totalLazyReferenceFiles,
    totalLazyReferenceBytes,
    totalBundledScriptFiles,
    typicalOnDemandTokens,
    diskBytes,
    perSquad,
    agyValidate,
  };
}

function pctReduction(before, after) {
  if (before === 0) return '0.0%';
  const delta = ((before - after) / before) * 100;
  return `${delta >= 0 ? '-' : '+'}${Math.abs(delta).toFixed(1)}%`;
}

function mb(bytes) {
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatMarkdown(base, current) {
  const skillSavedTurn1 = base.skillCatalogTokens - current.skillCatalogTokens;
  const totalSavedTurn1 = base.totalEagerTokens - current.totalEagerTokens;

  const lines = [
    `# Antigravity Tier 1 Benchmark: \`${base.tag}\` vs \`${current.version}\``,
    '',
    '## 1. Cold-Start & Multi-Turn Context Budget (All 9 Squads Active)',
    '',
    `| Metric | ${base.tag} (${base.layout}) | ${current.version} | Delta |`,
    '|---|---:|---:|---:|',
    `| Eager Skills in \`<skills>\` Catalog | ${base.eagerSkillCount} | **${current.eagerSkillCount}** (cap <= 20) | **${pctReduction(base.eagerSkillCount, current.eagerSkillCount)}** |`,
    `| Skill Catalog Overhead (Turn 1) | ${base.skillCatalogTokens.toLocaleString()} tok | **${current.skillCatalogTokens.toLocaleString()} tok** | **${pctReduction(base.skillCatalogTokens, current.skillCatalogTokens)}** |`,
    `| Eager Rules Overhead (Turn 1) | ${base.rulesTokens.toLocaleString()} tok | **${current.rulesTokens.toLocaleString()} tok** | **${pctReduction(base.rulesTokens, current.rulesTokens)}** |`,
    `| Agent / Subagent Catalog (Turn 1) | ${base.agentCatalogTokens.toLocaleString()} tok | **${current.agentCatalogTokens.toLocaleString()} tok** | ${pctReduction(base.agentCatalogTokens, current.agentCatalogTokens)} |`,
    `| **Total Eager Context (Turn 1)** | **${base.totalEagerTokens.toLocaleString()} tok** | **${current.totalEagerTokens.toLocaleString()} tok** | **${pctReduction(base.totalEagerTokens, current.totalEagerTokens)}** |`,
    `| 10-Turn Session Eager Tax | ${(base.totalEagerTokens * 10).toLocaleString()} tok | **${(current.totalEagerTokens * 10).toLocaleString()} tok** | **-${(totalSavedTurn1 * 10).toLocaleString()} tok** |`,
    `| 20-Turn Session Eager Tax | ${(base.totalEagerTokens * 20).toLocaleString()} tok | **${(current.totalEagerTokens * 20).toLocaleString()} tok** | **-${(totalSavedTurn1 * 20).toLocaleString()} tok** |`,
    `| Native Sandboxed Subagents | ${base.nativeSandboxedSubagents} | **${current.nativeSandboxedSubagents}** | ${current.nativeSandboxedSubagents - base.nativeSandboxedSubagents >= 0 ? '+' : ''}${current.nativeSandboxedSubagents - base.nativeSandboxedSubagents} |`,
    `| Compiled Agent Manifests (All Harnesses) | ${base.compiledAgentManifests} | **${current.compiledAgentManifests}** | **${pctReduction(base.compiledAgentManifests, current.compiledAgentManifests)}** |`,
    `| Model Preset Mappings (8 Presets) | ${base.presetMappings} | **${current.presetMappings}** | **${pctReduction(base.presetMappings, current.presetMappings)}** |`,
    `| Preserved Deep References + Helper Scripts | — | **${current.totalLazyReferenceFiles} refs + ${current.totalBundledScriptFiles} script files** | 100% lazy |`,
    `| Disk / Install Footprint | ${mb(base.diskBytes)} | **${mb(current.diskBytes)}** | **${pctReduction(base.diskBytes, current.diskBytes)}** |`,
    '',
    `> **Skill Catalog Turn-1 Delta**: ${skillSavedTurn1 >= 0 ? `saves ${skillSavedTurn1.toLocaleString()}` : `adds ${Math.abs(skillSavedTurn1).toLocaleString()}`} tokens/turn.`,
    '',
    '## 2. Per-Squad Breakdown (Full 9 Squads)',
    '',
    `| Squad | ${base.tag} Skills | Current Router Skills | ${base.tag} Eager Tok | Current Eager Tok | Lazy Refs | Helper Scripts |`,
    '|---|---:|---:|---:|---:|---:|---:|',
  ];

  for (const [squadKey, curSquad] of current.perSquad.entries()) {
    const b = base.perSquadSkills.get(squadKey) || { count: 0, eagerChars: 0 };
    lines.push(
      `| \`${squadKey}\` | ${b.count} | ${curSquad.routerSkills} | ${estimateTokens(b.eagerChars).toLocaleString()} | ${estimateTokens(curSquad.eagerChars).toLocaleString()} | ${curSquad.referenceFiles} | ${curSquad.scriptFiles} |`,
    );
  }

  if (current.agyValidate.available) {
    lines.push('');
    lines.push('## 3. Antigravity Native Validation (`agy plugin validate`)');
    lines.push('');
    lines.push(`- Result: **${current.agyValidate.passed}/${current.agyValidate.total} plugins PASSED**`);
    if (current.agyValidate.errors.length > 0) {
      for (const e of current.agyValidate.errors) lines.push(`- Error: \`${e}\``);
    }
  }

  return lines.join('\n') + '\n';
}

const opts = parseArgs(process.argv.slice(2));
const base = measureBaseline(opts.baseline);
const current = measureCurrentFullSquads();

const output = opts.json
  ? JSON.stringify(
      {
        baseline: { ...base, perSquadSkills: Object.fromEntries(base.perSquadSkills) },
        current: { ...current, perSquad: Object.fromEntries(current.perSquad) },
        v2: { ...current, perSquad: Object.fromEntries(current.perSquad) },
      },
      null,
      2,
    )
  : formatMarkdown(base, current);

if (opts.out) {
  mkdirSync(dirname(resolve(ROOT, opts.out)), { recursive: true });
  writeFileSync(resolve(ROOT, opts.out), output, 'utf8');
  console.log(`Wrote benchmark report to ${opts.out}`);
} else {
  process.stdout.write(output);
}
