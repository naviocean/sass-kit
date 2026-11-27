#!/usr/bin/env node

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  V3_ROLES,
  listAvailablePresets,
  resolveActiveModels,
  saveUserModelConfig,
  migrateUserModelConfig,
  applyOpencodeConfig,
} from '../configure-models.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const SCRIPT = join(__dirname, '..', 'configure-models.mjs');

test('configure-models: lists all built-in presets including all 5 OpenCode presets', () => {
  const presets = listAvailablePresets();
  for (const expected of [
    'opencode',
    'opencode-cc-pro',
    'opencode-cc-hybrid',
    'opencode-cc-deepseek',
    'opencode-cc-luna',
    'claude',
    'antigravity',
    'codex',
  ]) {
    assert.ok(presets.includes(expected), `Missing preset: ${expected}`);
  }
});

test('configure-models: resolves priority SAAS_KIT_PRESET > models.json > session fallback with 5 v3 roles', () => {
  const tempHome = mkdtempSync(join(tmpdir(), 'saas-kit-models-'));
  try {
    const fallback = resolveActiveModels({ homeDir: tempHome, env: {} });
    assert.equal(fallback.source, 'session-fallback');
    assert.equal(fallback.preset, null);

    saveUserModelConfig({ preset: 'opencode-cc-pro', overrides: { implementer: 'custom/fast-model' } }, { homeDir: tempHome });
    const fromFile = resolveActiveModels({ homeDir: tempHome, env: {} });
    assert.equal(fromFile.source, 'user-config');
    assert.equal(fromFile.preset, 'opencode-cc-pro');
    assert.equal(fromFile.agents['tech-lead'].model, 'commandcode/deepseek/deepseek-v4-pro');
    assert.equal(fromFile.agents.implementer.model, 'custom/fast-model');
    assert.deepEqual(Object.keys(fromFile.agents).sort(), [...V3_ROLES].sort());

    const fromEnv = resolveActiveModels({ homeDir: tempHome, env: { SAAS_KIT_PRESET: 'opencode' } });
    assert.equal(fromEnv.source, 'env');
    assert.equal(fromEnv.preset, 'opencode');
    assert.equal(fromEnv.agents['tech-lead'].model, 'opencode-go/deepseek-v4-pro');
    assert.equal(fromEnv.agents.implementer.model, 'custom/fast-model');
  } finally {
    rmSync(tempHome, { recursive: true, force: true });
  }
});

test('configure-models: warns and ignores legacy v2 overrides, and --migrate cleans models.json with backup', () => {
  const tempHome = mkdtempSync(join(tmpdir(), 'saas-kit-migrate-'));
  try {
    saveUserModelConfig(
      {
        preset: 'opencode-cc-pro',
        overrides: {
          frontend: 'custom/fe',
          rustacean: 'custom/rust',
          pm: 'custom/pm',
          'tech-lead': 'custom/explicit-tl',
        },
      },
      { homeDir: tempHome },
    );

    const resolved = resolveActiveModels({ homeDir: tempHome, env: {} });
    assert.equal(resolved.warnings.length, 3);
    assert.equal(resolved.agents.frontend, undefined, 'legacy key must not pollute active v3 agents');
    assert.equal(resolved.agents['tech-lead'].model, 'custom/explicit-tl');

    const mig = migrateUserModelConfig({ homeDir: tempHome });
    assert.ok(existsSync(mig.backupPath), 'must create models.json.v2.bak backup');
    assert.equal(mig.config.overrides['tech-lead'], 'custom/explicit-tl', 'explicit v3 key must take precedence over legacy pm');
    assert.equal(mig.config.overrides.implementer, 'custom/fe');
    assert.equal(mig.config.overrides['implementer-pro'], 'custom/rust');
    assert.equal(mig.config.overrides.frontend, undefined);

    const after = resolveActiveModels({ homeDir: tempHome, env: {} });
    assert.equal(after.warnings.length, 0);
  } finally {
    rmSync(tempHome, { recursive: true, force: true });
  }
});

test('configure-models: --apply-opencode merges 5 role models safely into opencode.json without clobbering mcp', () => {
  const tempHome = mkdtempSync(join(tmpdir(), 'saas-kit-oc-'));
  const targetOpencode = join(tempHome, 'opencode.json');
  try {
    writeFileSync(targetOpencode, JSON.stringify({ mcp: { icm: { enabled: true } } }, null, 2));
    saveUserModelConfig({ preset: 'opencode-cc-pro', overrides: {} }, { homeDir: tempHome });
    const res = applyOpencodeConfig({ homeDir: tempHome, opencodeConfigPath: targetOpencode, env: {} });

    assert.equal(res.agentCount, 5);
    const updated = JSON.parse(readFileSync(targetOpencode, 'utf8'));
    assert.equal(updated.mcp.icm.enabled, true, 'Existing mcp config must be preserved');
    assert.equal(updated.agent['tech-lead'].model, 'commandcode/deepseek/deepseek-v4-pro');
    assert.equal(updated.agent['implementer-pro'].model, 'commandcode/openai/gpt-6-luna');
  } finally {
    rmSync(tempHome, { recursive: true, force: true });
  }
});

test('configure-models CLI: --preset, --set, and --migrate persist cleanly to XDG/HOME config path', () => {
  const tempHome = mkdtempSync(join(tmpdir(), 'saas-kit-cli-'));
  try {
    execFileSync(process.execPath, [SCRIPT, '--preset', 'opencode-cc-pro', '--set', 'qa=custom/qa-model', '--set', 'rustacean=custom/legacy-rust'], {
      env: { ...process.env, HOME: tempHome, XDG_CONFIG_HOME: join(tempHome, '.config') },
      encoding: 'utf8',
    });
    const configPath = join(tempHome, '.config', 'saas-kit', 'models.json');
    assert.ok(existsSync(configPath), 'models.json should be created');

    execFileSync(process.execPath, [SCRIPT, '--migrate'], {
      env: { ...process.env, HOME: tempHome, XDG_CONFIG_HOME: join(tempHome, '.config') },
      encoding: 'utf8',
    });
    const migrated = JSON.parse(readFileSync(configPath, 'utf8'));
    assert.equal(migrated.overrides.qa, 'custom/qa-model');
    assert.equal(migrated.overrides['implementer-pro'], 'custom/legacy-rust');
    assert.equal(migrated.overrides.rustacean, undefined);
  } finally {
    rmSync(tempHome, { recursive: true, force: true });
  }
});

test('configure-models: antigravity preset maps all 5 core roles to Gemini 4 Orchestrator/Neon/Hydrogen models', () => {
  const tempHome = mkdtempSync(join(tmpdir(), 'saas-kit-agy-'));
  try {
    const resolved = resolveActiveModels({ homeDir: tempHome, env: { SAAS_KIT_PRESET: 'antigravity' } });
    assert.equal(resolved.preset, 'antigravity');
    assert.equal(Object.keys(resolved.agents).length, 5);
    assert.equal(resolved.agents['tech-lead'].model, 'gemini-pro-orchestrator-neon');
    assert.equal(resolved.agents['security-auditor'].model, 'gemini-4-neon-high');
    assert.equal(resolved.agents['implementer-pro'].model, 'gemini-4-neon-medium');
    assert.equal(resolved.agents.implementer.model, 'gemini-4-hydrogen-high');
    assert.equal(resolved.agents.qa.model, 'gemini-4-hydrogen-medium');

    for (const [name, cfg] of Object.entries(resolved.agents)) {
      assert.match(
        cfg.model,
        /^(gemini-4-|gemini-pro-orchestrator-)/,
        `Role ${name} should use a Gemini 4 or Orchestrator model, got ${cfg.model}`,
      );
    }
  } finally {
    rmSync(tempHome, { recursive: true, force: true });
  }
});
