#!/usr/bin/env node

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  extractDeduplicatedUsage,
  computeRunLedger,
  summarizePairedRuns,
} from '../benchmarks/token-ledger.mjs';
import { materializeArm, verifyCanaryPreflight } from '../benchmarks/hermetic-runner.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..', '..');

test('token-ledger: deduplicates mirrored stream-json events by turn/message ID', () => {
  const events = [
    { id: 'msg_1', usage: { input_tokens: 1000, cache_read_input_tokens: 500, output_tokens: 200 } },
    { id: 'msg_1', result: { usage: { input_tokens: 1000, cache_read_input_tokens: 500, output_tokens: 200 } } },
    { id: 'msg_2', usage: { input_tokens: 400, output_tokens: 100 } },
  ];
  const { usage, uniqueTurns } = extractDeduplicatedUsage(events);
  assert.equal(uniqueTurns, 2);
  assert.equal(usage.uncachedInput, 1400);
  assert.equal(usage.cacheRead, 500);
  assert.equal(usage.output, 300);
  assert.equal(usage.totalTokens, 2200);
});

test('token-ledger: fails closed (INVALID) when subagent spawned without child telemetry', () => {
  const events = [
    { id: 't1', toolCall: { name: 'invoke_subagent', args: { TypeName: 'implementer' } }, usage: { input_tokens: 500, output_tokens: 100 } },
  ];
  const invalidLedger = computeRunLedger({ events, childTranscripts: [] });
  assert.equal(invalidLedger.subagentSpawned, true);
  assert.equal(invalidLedger.validity, 'INVALID');
  assert.equal(invalidLedger.invalidReason, 'missing_subagent_telemetry');

  const tmpDir = mkdtempSync(join(tmpdir(), 'saas-kit-ledger-'));
  try {
    const childFile = join(tmpDir, 'transcript.jsonl');
    writeFileSync(childFile, JSON.stringify({ id: 'c1', usage: { input_tokens: 1000, output_tokens: 250 } }) + '\n');
    const validLedger = computeRunLedger({ events, childTranscripts: [childFile] });
    assert.equal(validLedger.validity, 'VALID');
    assert.equal(validLedger.subagentUsage.totalTokens, 1250);
    assert.equal(validLedger.totalUsage.totalTokens, 1850);
    assert.ok(validLedger.weightedUsdCost > 0);
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('token-ledger: summarizePairedRuns computes Win/Tie/Loss, pass^k, and median costs', () => {
  const summary = summarizePairedRuns([
    {
      taskId: 't1',
      armA: [{ passed: true, ledger: { validity: 'VALID', weightedUsdCost: 0.04 } }, { passed: false, ledger: { validity: 'VALID', weightedUsdCost: 0.06 } }],
      armB: [{ passed: true, ledger: { validity: 'VALID', weightedUsdCost: 0.02 } }, { passed: true, ledger: { validity: 'VALID', weightedUsdCost: 0.03 } }],
    },
    {
      taskId: 't2',
      armA: [{ passed: true, ledger: { validity: 'VALID', weightedUsdCost: 0.04 } }, { passed: true, ledger: { validity: 'VALID', weightedUsdCost: 0.04 } }],
      armB: [{ passed: true, ledger: { validity: 'VALID', weightedUsdCost: 0.02 } }, { passed: true, ledger: { validity: 'VALID', weightedUsdCost: 0.02 } }],
    },
  ]);
  assert.equal(summary.wins, 1);
  assert.equal(summary.ties, 1);
  assert.equal(summary.losses, 0);
  assert.equal(summary.passPowKA, 50);
  assert.equal(summary.passPowKB, 100);
  assert.equal(summary.medianCostA, 0.04);
  assert.equal(summary.medianCostB, 0.02);
  assert.equal(summary.costDeltaPct, -50);
  assert.deepEqual(summary.discordantTaskIds, ['t1']);
});

test('token-ledger: parses real agy telemetry (cache_read_tokens + thinking_tokens) without double-counting', () => {
  const agyEvents = [
    {
      id: 'turn_1',
      usage: { input_tokens: 43821, output_tokens: 2058, thinking_tokens: 790, cache_read_tokens: 25251, total_tokens: 45879 },
    },
    {
      id: 'turn_1',
      result: {
        usage: { input_tokens: 43821, output_tokens: 2058, thinking_tokens: 790, cache_read_tokens: 25251, total_tokens: 45879 },
      },
    },
  ];
  const ledger = computeRunLedger({ events: agyEvents, rootTier: 'flash' });
  assert.equal(ledger.rootUsage.uncachedInput, 43821);
  assert.equal(ledger.rootUsage.cacheRead, 25251);
  assert.equal(ledger.rootUsage.output, 2848);
  assert.equal(ledger.validity, 'VALID');
  assert.ok(ledger.weightedUsdCost > 0);
});

test('token-ledger: ignores prose mentions of invoke_subagent inside read_file content', () => {
  const events = [
    {
      id: 't1',
      type: 'tool_result',
      content: 'Use invoke_subagent to delegate to implementer.',
      usage: { input_tokens: 1000, output_tokens: 200 },
    },
  ];
  const ledger = computeRunLedger({ events });
  assert.equal(ledger.subagentSpawned, false);
  assert.equal(ledger.validity, 'VALID');
});

test('token-ledger: prefers authoritative result event over step_update to avoid double-counting agy streams', () => {
  const events = [
    { event: 'step_update', step_update: { step_index: 1, usage: { input_tokens: 27224, output_tokens: 35, thinking_tokens: 33, cache_read_tokens: 0 } } },
    { event: 'result', result: { conversation_id: 'c1', response: 'OK\n', usage: { input_tokens: 27224, output_tokens: 35, thinking_tokens: 33, cache_read_tokens: 0 } } },
  ];
  const { usage, uniqueTurns } = extractDeduplicatedUsage(events);
  assert.equal(uniqueTurns, 1);
  assert.equal(usage.uncachedInput, 27224);
  assert.equal(usage.output, 68);
});

test('hermetic-runner: materializeArm extracts v2.1.0 with zero .git, isolated plugins, and canary check', () => {
  const destDir = mkdtempSync(join(tmpdir(), 'saas-kit-hermetic-'));
  const arm = materializeArm({ rootDir: ROOT, gitRef: 'v2.1.0', destDir, forwardAuth: false });
  try {
    assert.equal(existsSync(join(arm.repoDir, '.git')), false, 'git archive arm must not contain .git');
    assert.equal(existsSync(join(arm.pluginsDir, 'saas-kit-core', 'plugin.json')), true);
    assert.match(arm.canary, /^v2\.1\.0-/);

    const passCheck = verifyCanaryPreflight(`SAAS_KIT_ARM_CANARY=${arm.canary}`, arm.canary);
    assert.equal(passCheck.ok, true);

    const contamCheck = verifyCanaryPreflight(
      `SAAS_KIT_ARM_CANARY=${arm.canary}\nSAAS_KIT_ARM_CANARY=WORKTREE-abc`,
      arm.canary,
    );
    assert.equal(contamCheck.ok, false);
    assert.match(contamCheck.reason, /contamination/i);
  } finally {
    arm.cleanup();
  }
});
