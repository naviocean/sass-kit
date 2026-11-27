#!/usr/bin/env node

/**
 * Plugin & Marketplace Verifier (verify-plugins.mjs) — v3.0
 *
 * Validates all 9 compiled squad plugins under plugins/ and both root
 * marketplace catalogs (.claude-plugin/marketplace.json & .agents/plugins/marketplace.json).
 *
 * v3.0 invariants:
 *   - saas-kit-core owns all 5 Role Agents (agents/*.md + subagents/*.json)
 *   - 8 domain squads are Pure Domain Skill Plugins (0 agents/, 0 subagents/)
 *   - Total eager SKILL.md <= 20 across all 9 plugins
 */

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..');
const PLUGINS_DIR = join(ROOT, 'plugins');
const CORE_DIR = join(ROOT, '.agent-core');

const MAX_EAGER_SKILLS = 20;
const EXPECTED_CORE_ROLES = ['tech-lead', 'implementer', 'implementer-pro', 'qa', 'security-auditor'];
const EXPECTED_PLAYBOOKS = [
  'plan', 'build', 'review', 'ship', 'hotfix', 'meeting',
  'design', 'test', 'security', 'swarm', 'automate-me', 'reflect', 'correct',
];

function runVerification() {
  const errors = [];
  let checks = 0;

  function check(condition, msg) {
    checks++;
    if (!condition) errors.push(msg);
  }

  const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
  const expectedVersion = pkg.version;
  const roster = JSON.parse(readFileSync(join(CORE_DIR, 'roster.json'), 'utf8'));
  const squadEntries = Object.entries(roster.squads || {});
  const totalSquads = squadEntries.length;
  const pureDomainCount = squadEntries.filter(([k, s]) => k !== 'core' && s.pureSkillPlugin === true).length;

  check(roster.version === expectedVersion, `roster.json version must be ${expectedVersion} (got ${roster.version})`);
  check(Object.keys(roster.roles || {}).length === 5, 'roster.json must define exactly 5 core roles');

  // 1. Root Marketplace Manifests
  for (const rel of ['.claude-plugin/marketplace.json', '.agents/plugins/marketplace.json']) {
    const full = join(ROOT, rel);
    check(existsSync(full), `Missing marketplace manifest: ${rel}`);
    if (existsSync(full)) {
      const m = JSON.parse(readFileSync(full, 'utf8'));
      check(Array.isArray(m.plugins) && m.plugins.length === totalSquads, `${rel} must list ${totalSquads} plugins`);
      for (const p of m.plugins || []) {
        check(p.version === expectedVersion, `${rel}: plugin ${p.name} version must be ${expectedVersion}`);
        const target = resolve(ROOT, p.source);
        check(existsSync(target), `${rel} points to missing source: ${p.source}`);
      }
    }
  }

  // 2. Per-Plugin Manifests, Core 5 Role Subagents, Pure Domain Plugins & Eager Skill Budget
  const eagerSkills = new Map();
  const subagentsFound = new Set();

  for (const [squadKey, squad] of squadEntries) {
    const dir = join(PLUGINS_DIR, squad.pluginId);
    check(existsSync(dir), `Missing plugin directory: ${squad.pluginId}`);
    if (!existsSync(dir)) continue;

    check(existsSync(join(dir, '.claude-plugin', 'plugin.json')), `${squad.pluginId}: missing .claude-plugin/plugin.json`);
    check(existsSync(join(dir, '.codex-plugin', 'plugin.json')), `${squad.pluginId}: missing .codex-plugin/plugin.json`);
    check(existsSync(join(dir, 'plugin.json')), `${squad.pluginId}: missing Antigravity plugin.json`);
    check(existsSync(join(dir, 'package.json')), `${squad.pluginId}: missing OpenCode package.json`);
    check(existsSync(join(dir, 'rules', 'AGENTS.md')), `${squad.pluginId}: missing rules/AGENTS.md`);

    const agyManifest = JSON.parse(readFileSync(join(dir, 'plugin.json'), 'utf8'));
    check(agyManifest.version === expectedVersion, `${squad.pluginId}: plugin.json version must be ${expectedVersion}`);

    if (squadKey === 'core') {
      const rulesBytes = Buffer.byteLength(readFileSync(join(dir, 'rules', 'AGENTS.md'), 'utf8'), 'utf8');
      check(rulesBytes <= 24000, `saas-kit-core: rules/AGENTS.md (${rulesBytes} bytes) exceeds 24,000-byte Antigravity limit`);
      check(agyManifest.disabled !== true, 'saas-kit-core must not be disabled by default');
      check(existsSync(join(dir, 'hooks.json')), 'saas-kit-core: missing root Antigravity hooks.json');
      check(existsSync(join(dir, 'hooks', 'hooks.json')), 'saas-kit-core: missing Claude hooks/hooks.json');
      check(existsSync(join(dir, 'hooks', 'pre-tool-guard.mjs')), 'saas-kit-core: missing pre-tool-guard.mjs');
      check(existsSync(join(dir, 'index.mjs')), 'saas-kit-core: missing OpenCode index.mjs');
      check(existsSync(join(dir, '.mcp.json')), 'saas-kit-core: missing .mcp.json');
      check(existsSync(join(dir, 'mcp_config.json')), 'saas-kit-core: missing mcp_config.json');

      for (const pb of EXPECTED_PLAYBOOKS) {
        check(
          existsSync(join(dir, 'skills', 'saas-mode', 'references', `${pb}.md`)),
          `saas-kit-core: missing lazy playbook references/${pb}.md`,
        );
      }

      for (const roleName of EXPECTED_CORE_ROLES) {
        const roleSpec = roster.roles[roleName];
        const agentMdPath = join(dir, 'agents', `${roleName}.md`);
        check(existsSync(agentMdPath), `saas-kit-core: missing agents/${roleName}.md`);
        if (existsSync(agentMdPath)) {
          const mdText = readFileSync(agentMdPath, 'utf8');
          check(
            mdText.includes('Mandatory Router Skill Protocol'),
            `saas-kit-core: agents/${roleName}.md missing Mandatory Router Skill Protocol`,
          );
        }

        const subPath = join(dir, 'subagents', `${roleName}.json`);
        check(existsSync(subPath), `saas-kit-core: missing subagents/${roleName}.json`);
        if (existsSync(subPath)) {
          const spec = JSON.parse(readFileSync(subPath, 'utf8'));
          subagentsFound.add(spec.name);
          check(Boolean(spec.name && spec.role && spec.model && spec.workspace && spec.systemPrompt), `${subPath}: incomplete schema`);
          check(
            spec.systemPrompt.includes('Mandatory Router Skill Protocol'),
            `${subPath}: missing Mandatory Router Skill Protocol`,
          );
          if (roleSpec.routerSkill !== 'dynamic') {
            check(
              spec.systemPrompt.includes(`skills/${roleSpec.routerSkill}/SKILL.md`),
              `${subPath}: missing routerSkill ${roleSpec.routerSkill}`,
            );
          }
          if (roleName === 'tech-lead') {
            check(spec.enableSubagentTools === true, 'tech-lead must have enableSubagentTools: true');
          } else {
            check(spec.enableSubagentTools === false, `${roleName} must have enableSubagentTools: false (DAG rule)`);
          }
          if (roleName === 'security-auditor') {
            check(spec.enableWriteTools === false, 'security-auditor must have enableWriteTools: false');
          }
        }
      }
    } else {
      check(agyManifest.disabled === true, `${squad.pluginId}: domain squad must ship disabled: true by default`);
      check(squad.pureSkillPlugin === true, `${squad.pluginId}: roster.squads.${squadKey} must set pureSkillPlugin: true`);
      check(!existsSync(join(dir, 'agents')), `${squad.pluginId}: pure domain plugin must NOT emit agents/`);
      check(!existsSync(join(dir, 'subagents')), `${squad.pluginId}: pure domain plugin must NOT emit subagents/`);
    }

    if (squadKey === 'document-office') {
      for (const toolSkill of ['docx', 'xlsx', 'pptx', 'pdf', 'latex-paper-writing']) {
        check(
          existsSync(join(dir, 'skills', 'document-specialist-expert', 'scripts', toolSkill)),
          `${squad.pluginId}: missing bundled helper scripts for ${toolSkill}`,
        );
      }
    }

    const skillsDir = join(dir, 'skills');
    if (existsSync(skillsDir)) {
      for (const skillName of readdirSync(skillsDir)) {
        if (!existsSync(join(skillsDir, skillName, 'SKILL.md'))) continue;
        check(!eagerSkills.has(skillName), `Duplicate eager skill "${skillName}" in ${squad.pluginId} and ${eagerSkills.get(skillName)}`);
        eagerSkills.set(skillName, squad.pluginId);
      }
    }
  }

  check(subagentsFound.size === 5, `Expected 5 core role subagents in saas-kit-core, found ${subagentsFound.size}`);
  check(
    eagerSkills.size > 0 && eagerSkills.size <= MAX_EAGER_SKILLS,
    `Eager skill catalog overflow: ${eagerSkills.size} > ${MAX_EAGER_SKILLS}`,
  );

  if (errors.length > 0) {
    console.error(`✘ Plugin verification failed (${errors.length} error(s) out of ${checks} checks):`);
    for (const err of errors) console.error(`  - ${err}`);
    process.exit(1);
  }

  console.log(`✔ All ${checks} plugin verification checks passed (${totalSquads} plugins, 5 core role subagents, ${pureDomainCount} pure domain skill plugins, ${eagerSkills.size} eager skills <= ${MAX_EAGER_SKILLS})`);
}

runVerification();
