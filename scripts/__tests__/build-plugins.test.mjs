#!/usr/bin/env node

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..', '..');
const BUILD_SCRIPT = join(ROOT, 'scripts', 'build-plugins.mjs');
const PLUGINS_DIR = join(ROOT, 'plugins');

test('build-plugins: compiles all 10 squad plugins and both marketplace manifests at v3.1.0', () => {
  execFileSync(process.execPath, [BUILD_SCRIPT, '--clean'], { cwd: ROOT, encoding: 'utf8' });

  const expectedPlugins = [
    'saas-kit-core',
    'saas-kit-web-frontend',
    'saas-kit-nestjs-backend',
    'saas-kit-python-ai',
    'saas-kit-go-backend',
    'saas-kit-rust-systems',
    'saas-kit-mobile-native',
    'saas-kit-swift-macos',
    'saas-kit-devops-infra',
    'saas-kit-document-office',
  ];

  for (const id of expectedPlugins) {
    const dir = join(PLUGINS_DIR, id);
    assert.ok(existsSync(dir), `Missing plugin directory: ${id}`);
    assert.ok(existsSync(join(dir, '.claude-plugin', 'plugin.json')), `Missing Claude manifest in ${id}`);
    assert.ok(existsSync(join(dir, '.codex-plugin', 'plugin.json')), `Missing Codex manifest in ${id}`);
    assert.ok(existsSync(join(dir, 'plugin.json')), `Missing Antigravity manifest in ${id}`);
    assert.ok(existsSync(join(dir, 'package.json')), `Missing OpenCode package.json in ${id}`);
    assert.ok(existsSync(join(dir, 'rules', 'AGENTS.md')), `Missing Antigravity rules/AGENTS.md in ${id}`);

    const agyManifest = JSON.parse(readFileSync(join(dir, 'plugin.json'), 'utf8'));
    assert.equal(agyManifest.version, '3.1.0');
    if (id === 'saas-kit-core') {
      assert.notEqual(agyManifest.disabled, true, 'saas-kit-core must be enabled by default');
    } else {
      assert.equal(agyManifest.disabled, true, `${id} must ship disabled: true by default`);
      assert.equal(existsSync(join(dir, 'agents')), false, `${id} must NOT emit agents/`);
      assert.equal(existsSync(join(dir, 'subagents')), false, `${id} must NOT emit subagents/`);
    }
  }

  const claudeMarketplace = JSON.parse(readFileSync(join(ROOT, '.claude-plugin', 'marketplace.json'), 'utf8'));
  const agyMarketplace = JSON.parse(readFileSync(join(ROOT, '.agents', 'plugins', 'marketplace.json'), 'utf8'));
  assert.equal(claudeMarketplace.plugins.length, 10);
  assert.equal(agyMarketplace.plugins.length, 10);
});

test('build-plugins: saas-kit-core includes Antigravity hooks.json, Claude hooks/hooks.json, and 13 playbooks', () => {
  const coreDir = join(PLUGINS_DIR, 'saas-kit-core');
  assert.ok(existsSync(join(coreDir, 'hooks.json')));
  assert.ok(existsSync(join(coreDir, 'hooks', 'hooks.json')));
  assert.ok(existsSync(join(coreDir, 'hooks', 'pre-tool-guard.mjs')));
  assert.ok(existsSync(join(coreDir, '.mcp.json')));
  assert.ok(existsSync(join(coreDir, 'mcp_config.json')));
  assert.ok(existsSync(join(coreDir, 'index.mjs')));

  const agyHooks = JSON.parse(readFileSync(join(coreDir, 'hooks.json'), 'utf8'));
  assert.ok(agyHooks['agentshield-pre-tool-guard']?.PreToolUse?.length > 0);

  const refsDir = join(coreDir, 'skills', 'saas-mode', 'references');
  const expectedPlaybooks = [
    'plan.md', 'build.md', 'review.md', 'ship.md', 'hotfix.md', 'meeting.md',
    'design.md', 'test.md', 'security.md', 'swarm.md', 'automate-me.md', 'reflect.md', 'correct.md',
  ];
  for (const pb of expectedPlaybooks) {
    assert.ok(existsSync(join(refsDir, pb)), `Missing lazy playbook: ${pb}`);
  }
});

test('build-plugins: total eager SKILL.md across all 9 plugins is <= 20 with zero duplicates', () => {
  const seen = new Map();
  for (const pluginId of readdirSync(PLUGINS_DIR)) {
    const skillsDir = join(PLUGINS_DIR, pluginId, 'skills');
    if (!existsSync(skillsDir)) continue;
    for (const skillName of readdirSync(skillsDir)) {
      const skillFile = join(skillsDir, skillName, 'SKILL.md');
      if (!existsSync(skillFile)) continue;
      assert.ok(!seen.has(skillName), `Duplicate eager skill "${skillName}" in ${pluginId} and ${seen.get(skillName)}`);
      seen.set(skillName, pluginId);
    }
  }
  assert.ok(seen.size > 0 && seen.size <= 20, `Expected 1..20 total eager skills across all 9 plugins, got ${seen.size}`);
});

test('build-plugins: generates exactly 5 native Antigravity sandboxed role subagents in saas-kit-core only', () => {
  const foundRoles = new Map();
  for (const pluginId of readdirSync(PLUGINS_DIR)) {
    const subDir = join(PLUGINS_DIR, pluginId, 'subagents');
    if (pluginId !== 'saas-kit-core') {
      assert.equal(existsSync(subDir), false, `${pluginId} must not contain subagents/`);
      continue;
    }
    for (const file of readdirSync(subDir)) {
      if (!file.endsWith('.json')) continue;
      const spec = JSON.parse(readFileSync(join(subDir, file), 'utf8'));
      assert.ok(spec.name && spec.role && spec.model && spec.workspace && spec.systemPrompt);
      assert.match(spec.systemPrompt, /Mandatory Router Skill Protocol/);
      if (spec.name === 'tech-lead') {
        assert.equal(spec.enableSubagentTools, true);
      } else {
        assert.equal(spec.enableSubagentTools, false, `${spec.name} must enforce DAG enableSubagentTools: false`);
      }
      if (spec.name === 'security-auditor') {
        assert.equal(spec.enableWriteTools, false, 'security-auditor must be read-only');
      }
      foundRoles.set(spec.name, spec);
    }
  }
  assert.deepEqual(
    [...foundRoles.keys()].sort(),
    ['implementer', 'implementer-pro', 'qa', 'security-auditor', 'tech-lead'],
  );
});

test('build-plugins: OpenCode saas-kit-core index.mjs exports working tool.execute.before & permission.ask hooks', async () => {
  const mod = await import(pathToFileURL(join(PLUGINS_DIR, 'saas-kit-core', 'index.mjs')).href);
  assert.equal(typeof mod.SaasKitCorePlugin, 'function');
  const hooks = await mod.SaasKitCorePlugin({});
  assert.equal(typeof hooks['tool.execute.before'], 'function');
  assert.equal(typeof hooks['permission.ask'], 'function');

  await assert.rejects(
    () => hooks['tool.execute.before']({ tool: 'bash' }, { args: { command: 'rm -rf /' } }),
    /AgentShield/i,
  );

  const permOut = { status: 'allow' };
  await hooks['permission.ask']({ type: 'edit', file: '.env.production' }, permOut);
  assert.equal(permOut.status, 'deny');
});

test('build-plugins: bundles skill helper scripts and embeds Mandatory Router Skill Protocol in core roles', () => {
  for (const s of ['docx', 'xlsx', 'pptx', 'pdf', 'latex-paper-writing']) {
    const scriptsDir = join(PLUGINS_DIR, 'saas-kit-document-office', 'skills', 'document-specialist-expert', 'scripts', s);
    assert.ok(existsSync(scriptsDir), `Missing bundled scripts/ for ${s}`);
  }

  const implMd = readFileSync(join(PLUGINS_DIR, 'saas-kit-core', 'agents', 'implementer.md'), 'utf8');
  const implSub = JSON.parse(readFileSync(join(PLUGINS_DIR, 'saas-kit-core', 'subagents', 'implementer.json'), 'utf8'));
  assert.match(implMd, /Mandatory Router Skill Protocol/);
  assert.match(implMd, /skills\/<domain>-expert\/SKILL\.md/);
  assert.match(implSub.systemPrompt, /skills\/core-engineering\/SKILL\.md/);
});

test('build-plugins --check passes immediately after fresh build', () => {
  execFileSync(process.execPath, [BUILD_SCRIPT, '--check'], { cwd: ROOT, encoding: 'utf8' });
});

test('build-plugins: explicit router split gives frontend-expert Tailwind/Responsive/Design-Taste and preserves companion dirs', () => {
  const feRefsDir = join(PLUGINS_DIR, 'saas-kit-web-frontend', 'skills', 'frontend-expert', 'references');
  for (const expected of [
    'tailwind-design-system.md',
    'responsive-design.md',
    'design-taste-frontend.md',
    'nextjs-app-router-patterns.md',
    'shadcn.md',
  ]) {
    assert.ok(existsSync(join(feRefsDir, expected)), `frontend-expert missing ${expected}`);
  }

  const companionTargets = [
    join(PLUGINS_DIR, 'saas-kit-document-office', 'skills', 'document-specialist-expert', 'references', 'latex-paper-writing', 'references', 'writing-guide.md'),
    join(PLUGINS_DIR, 'saas-kit-devops-infra', 'skills', 'devops-expert', 'references', 'k8s-security-policies', 'assets', 'network-policy-template.yaml'),
    join(PLUGINS_DIR, 'saas-kit-swift-macos', 'skills', 'swift-macos-expert', 'references', 'macos-notch-ui', 'references', 'NotchWindow.swift'),
    join(PLUGINS_DIR, 'saas-kit-web-frontend', 'skills', 'frontend-expert', 'references', 'vercel-react-best-practices', 'rules', 'async-parallel.md'),
    join(PLUGINS_DIR, 'saas-kit-document-office', 'skills', 'document-specialist-expert', 'references', 'pptx', 'creating.md'),
    join(PLUGINS_DIR, 'saas-kit-rust-systems', 'skills', 'rustacean-expert', 'references', 'axum-web-framework', 'references', 'routing-and-extractors.md'),
  ];
  for (const target of companionTargets) {
    assert.ok(existsSync(target), `Missing compiled companion file: ${target}`);
  }

  const latexRef = readFileSync(
    join(PLUGINS_DIR, 'saas-kit-document-office', 'skills', 'document-specialist-expert', 'references', 'latex-paper-writing.md'),
    'utf8',
  );
  assert.match(latexRef, /latex-paper-writing\/references\/writing-guide\.md/);

  const tddRef = readFileSync(
    join(PLUGINS_DIR, 'saas-kit-core', 'skills', 'qa-security-expert', 'references', 'test-driven-development.md'),
    'utf8',
  );
  assert.match(tddRef, /test-driven-development\/writing-good-tests\.md/);
  assert.match(tddRef, /test-driven-development\/references\/seams-and-mocking\.md/);
});
