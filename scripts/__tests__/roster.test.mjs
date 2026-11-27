#!/usr/bin/env node

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..', '..');
const CORE_DIR = join(ROOT, '.agent-core');

const roster = JSON.parse(readFileSync(join(CORE_DIR, 'roster.json'), 'utf8'));
const skillPacks = JSON.parse(readFileSync(join(CORE_DIR, 'skill-packs.json'), 'utf8'));

test('roster.json v3.1 defines 10 squads (1 core + 9 pureSkillPlugin) and 5 Core Role Agents', () => {
  assert.equal(roster.version, '3.1.0');
  assert.equal(Object.keys(roster.squads).length, 10);
  assert.equal(Object.keys(roster.roles).length, 5);
  assert.deepEqual(
    Object.keys(roster.roles).sort(),
    ['implementer', 'implementer-pro', 'qa', 'security-auditor', 'tech-lead'],
  );
  assert.equal(roster.squads.core.pureSkillPlugin, false);
  for (const [k, s] of Object.entries(roster.squads)) {
    if (k === 'core') continue;
    assert.equal(s.pureSkillPlugin, true, `${k} must be pureSkillPlugin: true`);
    assert.deepEqual(s.agents, [], `${k} must have 0 static agents`);
  }
});

test('every role in roster.json has valid sandbox flags and SSoT role template exists without legacy agent files', () => {
  assert.ok(existsSync(join(CORE_DIR, 'templates', 'role-agent.template.md')), 'Missing SSoT role template');
  const legacyDir = join(CORE_DIR, 'agents');
  if (existsSync(legacyDir)) {
    assert.deepEqual(
      readdirSync(legacyDir).filter((f) => f.endsWith('.md')),
      [],
      'Legacy .agent-core/agents/*.md files must be deleted in v3.0',
    );
  }

  for (const [name, role] of Object.entries(roster.roles)) {
    assert.ok(roster.squads[role.squad], `Unknown squad "${role.squad}" for role "${name}"`);
    assert.equal(role.pluginId, roster.squads[role.squad].pluginId);

    if (name === 'tech-lead') {
      assert.equal(role.sandbox.enableSubagentTools, true, 'tech-lead must have enableSubagentTools: true');
    } else {
      assert.equal(role.sandbox.enableSubagentTools, false, `${name} must have enableSubagentTools: false (DAG rule)`);
    }

    if (name === 'security-auditor') {
      assert.equal(role.sandbox.enableWriteTools, false, 'security-auditor must be read-only');
    }
  }
});

test('total Router Skills across all 9 squads is <= 20 (eager catalog budget)', () => {
  const allRouterSkills = [];
  for (const squad of Object.values(roster.squads)) {
    allRouterSkills.push(...squad.routerSkills);
  }
  const unique = new Set(allRouterSkills);
  assert.equal(unique.size, allRouterSkills.length, 'Duplicate router skill names across squads');
  assert.ok(allRouterSkills.length <= 20, `Expected <= 20 router skills, got ${allRouterSkills.length}`);
});

test('skill-packs.json has zero duplicate skills across squads', () => {
  const seen = new Map();
  for (const [packName, pack] of Object.entries(skillPacks.packs)) {
    for (const skill of pack.skills) {
      assert.ok(!seen.has(skill), `Duplicate skill "${skill}" in "${packName}" and "${seen.get(skill)}"`);
      seen.set(skill, packName);
    }
  }
});

test('all 13 lazy playbooks exist in .agent-core/commands/ and 2 entrypoint skills exist', () => {
  const expectedPlaybooks = [
    'plan', 'build', 'review', 'ship', 'hotfix', 'meeting',
    'design', 'test', 'security', 'swarm', 'automate-me', 'reflect', 'correct',
  ];
  for (const name of expectedPlaybooks) {
    assert.ok(existsSync(join(CORE_DIR, 'commands', `${name}.md`)), `Missing playbook: ${name}.md`);
  }
  assert.ok(existsSync(join(CORE_DIR, 'skills', 'saas-help', 'SKILL.md')));
  assert.ok(existsSync(join(CORE_DIR, 'skills', 'saas-mode', 'SKILL.md')));
  assert.ok(existsSync(join(CORE_DIR, 'rules', 'roster-guard.md')));
});

test('zero hardcoded .opencode/ paths remain in .agent-core/templates/ or .agent-core/commands/', () => {
  for (const sub of ['templates', 'commands']) {
    const dir = join(CORE_DIR, sub);
    for (const file of readdirSync(dir)) {
      if (!file.endsWith('.md')) continue;
      const content = readFileSync(join(dir, file), 'utf8');
      assert.ok(!content.includes('.opencode/'), `Found hardcoded .opencode/ in ${sub}/${file}`);
    }
  }
});
