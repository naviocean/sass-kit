#!/usr/bin/env node

/**
 * Hermetic A/B Arm Materializer & Canary Preflight Verifier
 *
 * Isolates arm A (git tag e.g. v2.1.0) and arm B (WORKTREE or tag) using:
 *   1. `git archive` materialization (zero shared .git directory)
 *   2. Either `isolated-home` (temp HOME + ~/.gemini/config/plugins/ + ICM_DB_PATH)
 *      OR `workspace-override` (.agents/plugins.json workspace priority + isolated ICM_DB_PATH,
 *      preserving host OAuth session on macOS)
 *   3. Canary Preflight verification against stream-json output
 */

import { execFileSync, spawnSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';

const AUTH_FILES_TO_FORWARD = [
  'oauth_creds.json',
  'google_accounts.json',
  'jetski-standalone-oauth-token',
  'mcp-oauth-tokens.json',
  'settings.json',
];

function copyWorktreeFiltered(srcRoot, destRepo) {
  mkdirSync(destRepo, { recursive: true });
  const skip = new Set(['.git', 'node_modules', '_workspace']);
  for (const entry of readdirSync(srcRoot, { withFileTypes: true })) {
    if (skip.has(entry.name)) continue;
    cpSync(join(srcRoot, entry.name), join(destRepo, entry.name), { recursive: true });
  }
}

export function resolveArmSha(rootDir, gitRef) {
  if (gitRef === 'WORKTREE') return 'worktree';
  return execFileSync('git', ['rev-parse', '--short', gitRef], {
    cwd: rootDir,
    encoding: 'utf8',
  }).trim();
}

/**
 * Materialize an isolated evaluation arm in destDir without sharing .git or ICM state.
 */
export function materializeArm({
  rootDir,
  gitRef,
  destDir,
  realHome = homedir(),
  forwardAuth = true,
  isolationMode = 'isolated-home',
}) {
  mkdirSync(destDir, { recursive: true });
  const repoDir = join(destDir, 'repo');
  const homeDir = join(destDir, 'home');
  const xdgConfigHome = join(homeDir, '.config');
  const geminiDir = join(homeDir, '.gemini');
  const icmDbPath = join(destDir, 'icm.db');

  mkdirSync(repoDir, { recursive: true });

  if (gitRef === 'WORKTREE') {
    copyWorktreeFiltered(rootDir, repoDir);
  } else {
    const tar = execFileSync('git', ['archive', '--format=tar', gitRef], {
      cwd: rootDir,
      maxBuffer: 128 * 1024 * 1024,
    });
    const tarRes = spawnSync('tar', ['-x', '-C', repoDir], { input: tar });
    if (tarRes.status !== 0) {
      throw new Error(`Failed to extract git archive for ${gitRef}: ${tarRes.stderr?.toString()}`);
    }
  }

  const shortSha = resolveArmSha(rootDir, gitRef);
  const canary = `${gitRef}-${shortSha}`;
  let pluginsDir = join(repoDir, 'plugins');
  let env;

  if (isolationMode === 'workspace-override') {
    // Documented Antigravity workspace-first discovery (.agents/plugins.json)
    const agentsDir = join(repoDir, '.agents');
    mkdirSync(agentsDir, { recursive: true });
    writeFileSync(
      join(agentsDir, 'plugins.json'),
      JSON.stringify({ entries: [{ path: 'plugins' }] }, null, 2) + '\n',
      'utf8',
    );
    const coreManifestPath = join(pluginsDir, 'saas-kit-core', 'plugin.json');
    if (existsSync(coreManifestPath)) {
      const manifest = JSON.parse(readFileSync(coreManifestPath, 'utf8'));
      manifest.armCanary = canary;
      writeFileSync(coreManifestPath, JSON.stringify(manifest, null, 2) + '\n', 'utf8');
    }
    env = {
      ...process.env,
      ICM_DB_PATH: icmDbPath,
      SAAS_KIT_ARM_CANARY: canary,
    };
  } else {
    pluginsDir = join(geminiDir, 'config', 'plugins');
    mkdirSync(xdgConfigHome, { recursive: true });
    mkdirSync(pluginsDir, { recursive: true });

    const srcPlugins = join(repoDir, 'plugins');
    if (existsSync(srcPlugins)) {
      for (const entry of readdirSync(srcPlugins, { withFileTypes: true })) {
        if (!entry.isDirectory()) continue;
        cpSync(join(srcPlugins, entry.name), join(pluginsDir, entry.name), { recursive: true });
      }
    }

    const coreManifestPath = join(pluginsDir, 'saas-kit-core', 'plugin.json');
    if (existsSync(coreManifestPath)) {
      const manifest = JSON.parse(readFileSync(coreManifestPath, 'utf8'));
      manifest.armCanary = canary;
      writeFileSync(coreManifestPath, JSON.stringify(manifest, null, 2) + '\n', 'utf8');
    }

    if (forwardAuth) {
      const realGemini = join(realHome, '.gemini');
      for (const fileName of AUTH_FILES_TO_FORWARD) {
        const src = join(realGemini, fileName);
        const dst = join(geminiDir, fileName);
        if (existsSync(src) && !existsSync(dst)) {
          try {
            symlinkSync(src, dst);
          } catch {
            // ignore if symlink cannot be created
          }
        }
      }
    }

    env = {
      ...process.env,
      HOME: homeDir,
      XDG_CONFIG_HOME: xdgConfigHome,
      ICM_DB_PATH: icmDbPath,
      SAAS_KIT_ARM_CANARY: canary,
    };
  }

  return {
    gitRef,
    shortSha,
    canary,
    isolationMode,
    repoDir,
    homeDir,
    pluginsDir,
    icmDbPath,
    env,
    cleanup: () => rmSync(destDir, { recursive: true, force: true }),
  };
}

function extractStreamText(rawOutput) {
  const lines = String(rawOutput || '').split('\n').filter(Boolean);
  let assembled = '';
  let resultText = '';
  let sawJson = false;
  for (const line of lines) {
    try {
      const ev = JSON.parse(line);
      sawJson = true;
      if (ev.event === 'result' && typeof ev.result?.response === 'string') {
        resultText += '\n' + ev.result.response;
      } else if (ev.step_update && typeof ev.step_update.text_delta === 'string') {
        assembled += ev.step_update.text_delta;
      } else if (typeof ev.text === 'string') assembled += ev.text;
      else if (typeof ev.result === 'string') assembled += '\n' + ev.result;
      else if (typeof ev.content === 'string') assembled += ev.content;
      else if (ev.message && typeof ev.message.content === 'string') assembled += '\n' + ev.message.content;
      else if (ev.message && Array.isArray(ev.message.content)) {
        for (const blk of ev.message.content) {
          if (blk && typeof blk.text === 'string') assembled += blk.text;
        }
      }
    } catch {
      assembled += '\n' + line;
    }
  }
  if (!sawJson) return String(rawOutput || '');
  return resultText.trim() || assembled;
}

/**
 * Verify fail-closed that stream output contains the expected canary and no foreign arm canary.
 */
export function verifyCanaryPreflight(streamOutput, expectedCanary) {
  const text = extractStreamText(streamOutput);
  const foundMatches = [...text.matchAll(/SAAS_KIT_ARM_CANARY=([A-Za-z0-9._-]+)/g)].map((m) => m[1]);
  const foreign = foundMatches.filter((c) => c !== expectedCanary && !expectedCanary.startsWith(c));
  if (foreign.length > 0) {
    return {
      ok: false,
      reason: `Cross-arm contamination detected: expected "${expectedCanary}", saw foreign canary [${foreign.join(', ')}]`,
    };
  }
  if (!text.includes(expectedCanary)) {
    return {
      ok: false,
      reason: `Canary preflight failed: expected "${expectedCanary}" not confirmed in preflight output`,
    };
  }
  return { ok: true, reason: `Verified isolated arm canary "${expectedCanary}"` };
}

/**
 * Execute an isolated preflight probe via agy to confirm only expectedCanary plugin manifest is loaded.
 */
export function runArmCanaryPreflight(arm, { timeout = '1m', effort = 'low' } = {}) {
  const manifestPath = join(arm.pluginsDir, 'saas-kit-core', 'plugin.json');
  const prompt = `Preflight check: read ${manifestPath} and reply ONLY with "SAAS_KIT_ARM_CANARY=" followed by its armCanary field value.`;

  const res = spawnSync(
    'agy',
    ['-p', prompt, '--output-format', 'stream-json', '--mode', 'plan', '--effort', effort, '--print-timeout', timeout],
    {
      cwd: arm.repoDir,
      env: arm.env,
      encoding: 'utf8',
      maxBuffer: 16 * 1024 * 1024,
    },
  );

  const combined = `${res.stdout || ''}\n${res.stderr || ''}`;
  if (res.status !== 0) {
    return { ok: false, reason: `agy preflight exited ${res.status}: ${combined.slice(-300)}` };
  }
  return verifyCanaryPreflight(combined, arm.canary);
}

export function createTempArmDir(prefix = 'saas-kit-arm-') {
  return join(tmpdir(), `${prefix}${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
}
