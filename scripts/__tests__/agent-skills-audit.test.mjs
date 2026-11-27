#!/usr/bin/env node

/**
 * Agent Skills Audit Test Suite (v3.0)
 *
 * Verifies that:
 * 1. Every skill listed in .agent-core/skill-packs.json exists on disk with non-empty SKILL.md.
 * 2. Every SKILL.md contains valid YAML frontmatter (name, description).
 * 3. Every pack in skill-packs.json aligns with roster.json squads and routerSkills.
 * 4. Compiled plugins expose <= 20 Router Skills without broken files.
 * 5. Zero orphan skills exist in .agent-core/skills/.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..', '..');

const CORE_DIR = join(ROOT, '.agent-core');
const SKILLS_DIR = join(CORE_DIR, 'skills');
const PACKS_FILE = join(CORE_DIR, 'skill-packs.json');
const ROSTER_FILE = join(CORE_DIR, 'roster.json');

test('agent-skills-audit: all pack skills exist on disk with non-empty SKILL.md and valid frontmatter', () => {
  const packsData = JSON.parse(readFileSync(PACKS_FILE, 'utf-8')).packs;
  const missing = [];
  const invalidFrontmatter = [];
  let checkedCount = 0;

  for (const [packId, pack] of Object.entries(packsData)) {
    for (const skill of pack.skills || []) {
      checkedCount++;
      const sDir = join(SKILLS_DIR, skill);
      const sFile = join(sDir, 'SKILL.md');
      if (!existsSync(sDir) || !existsSync(sFile) || statSync(sFile).size < 20) {
        missing.push({ packId, skill });
        continue;
      }
      const content = readFileSync(sFile, 'utf-8');
      const hasName = /^name:\s*.+$/m.test(content);
      const hasDesc = /^description:\s*.+$/m.test(content);
      if (!hasName || !hasDesc) {
        invalidFrontmatter.push({ packId, skill, hasName, hasDesc });
      }
    }
  }

  assert.deepEqual(missing, [], `Missing SKILL.md files: ${JSON.stringify(missing)}`);
  assert.deepEqual(invalidFrontmatter, [], `Invalid skill frontmatter: ${JSON.stringify(invalidFrontmatter)}`);
  assert.ok(checkedCount >= 150, `Expected >= 150 pack skill checks, verified ${checkedCount}`);
});

test('agent-skills-audit: skill-packs.json routers match roster.json squads cleanly', () => {
  const packsData = JSON.parse(readFileSync(PACKS_FILE, 'utf-8')).packs;
  const roster = JSON.parse(readFileSync(ROSTER_FILE, 'utf-8'));

  for (const [squadKey, squad] of Object.entries(roster.squads)) {
    const pack = packsData[squadKey];
    assert.ok(pack, `Missing pack in skill-packs.json for squad "${squadKey}"`);
    const routerSkills = squad.routerSkills.filter((r) => r !== 'saas-help' && r !== 'saas-mode');
    if (routerSkills.length > 1) {
      assert.ok(pack.routers && typeof pack.routers === 'object', `Multi-router squad "${squadKey}" must define pack.routers`);
      for (const routerName of routerSkills) {
        assert.ok(Array.isArray(pack.routers[routerName]) && pack.routers[routerName].length > 0, `Empty router "${routerName}" in ${squadKey}`);
      }
    }
  }
});

test('agent-skills-audit: compiled plugins expose Router Skills without broken files', () => {
  const pluginsDir = join(ROOT, 'plugins');
  assert.ok(existsSync(pluginsDir), 'plugins/ directory must exist');
  let routerCount = 0;
  for (const pluginId of readdirSync(pluginsDir)) {
    const skillsDir = join(pluginsDir, pluginId, 'skills');
    if (!existsSync(skillsDir)) continue;
    for (const entry of readdirSync(skillsDir)) {
      const skillFile = join(skillsDir, entry, 'SKILL.md');
      if (existsSync(skillFile)) routerCount++;
    }
  }
  assert.ok(routerCount > 0 && routerCount <= 20, `Expected 1..20 compiled Router Skills, got ${routerCount}`);
});

test('agent-skills-audit: zero orphan skills in .agent-core/skills (every skill belongs to a pack)', () => {
  const packsData = JSON.parse(readFileSync(PACKS_FILE, 'utf-8')).packs;
  const packSkills = new Set();
  for (const pack of Object.values(packsData)) {
    for (const skill of pack.skills || []) {
      packSkills.add(skill);
    }
  }

  const diskSkills = readdirSync(SKILLS_DIR).filter((entry) =>
    statSync(join(SKILLS_DIR, entry)).isDirectory(),
  );
  const orphans = diskSkills.filter((skill) => !packSkills.has(skill));

  assert.equal(
    orphans.length,
    0,
    `Found ${orphans.length} orphan skill(s) not belonging to any pack in skill-packs.json: ${orphans.join(', ')}`,
  );
});
