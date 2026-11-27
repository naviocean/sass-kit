#!/usr/bin/env node

/**
 * Fail-Closed Weighted USD Cost & Subagent Token Ledger
 *
 * Fixes recursive token double-counting, separates uncached input, cache read,
 * cache write, and output tokens across pro vs flash tiers, and validates
 * child subagent telemetry.
 */

import { existsSync, readFileSync } from 'node:fs';

// Indicative USD per 1M tokens per tier for relative weighted cost comparisons
export const DEFAULT_PRICING = {
  flash: {
    uncachedInputPer1M: 0.30,
    cacheReadPer1M: 0.03,
    cacheWritePer1M: 0.375,
    outputPer1M: 2.50,
  },
  pro: {
    uncachedInputPer1M: 2.50,
    cacheReadPer1M: 0.25,
    cacheWritePer1M: 3.125,
    outputPer1M: 15.00,
  },
};

function findUsageObject(node) {
  if (!node || typeof node !== 'object') return null;
  if (
    typeof node.input_tokens === 'number' ||
    typeof node.inputTokens === 'number' ||
    typeof node.output_tokens === 'number' ||
    typeof node.outputTokens === 'number'
  ) {
    return node;
  }
  if (node.step_update && typeof node.step_update === 'object') return findUsageObject(node.step_update);
  if (node.usage && typeof node.usage === 'object') return findUsageObject(node.usage);
  if (node.message && typeof node.message === 'object') return findUsageObject(node.message);
  if (node.result && typeof node.result === 'object') return findUsageObject(node.result);
  return null;
}

function eventContainsSubagentSpawn(node) {
  if (!node || typeof node !== 'object') return false;
  const toolName = String(node.name || node.toolName || node.tool || '').toLowerCase();
  if (toolName === 'invoke_subagent') return true;
  for (const [key, val] of Object.entries(node)) {
    if (key === 'text' || key === 'content' || key === 'result' || key === 'output') {
      if (typeof val === 'string') continue;
    }
    if (Array.isArray(val)) {
      if (val.some(eventContainsSubagentSpawn)) return true;
    } else if (val && typeof val === 'object') {
      if (eventContainsSubagentSpawn(val)) return true;
    }
  }
  return false;
}

function emptyBucket() {
  return {
    uncachedInput: 0,
    cacheRead: 0,
    cacheWrite: 0,
    output: 0,
    totalTokens: 0,
  };
}

function addIntoBucket(bucket, raw) {
  const uncachedInput = raw.input_tokens ?? raw.inputTokens ?? 0;
  const cacheRead =
    raw.cache_read_tokens ??
    raw.cache_read_input_tokens ??
    raw.cacheReadInputTokens ??
    raw.cached_tokens ??
    0;
  const cacheWrite = raw.cache_creation_input_tokens ?? raw.cacheWriteInputTokens ?? 0;
  const thinking = raw.thinking_tokens ?? raw.thinkingTokens ?? 0;
  const output = (raw.output_tokens ?? raw.outputTokens ?? 0) + thinking;
  bucket.uncachedInput += uncachedInput;
  bucket.cacheRead += cacheRead;
  bucket.cacheWrite += cacheWrite;
  bucket.output += output;
  bucket.totalTokens += uncachedInput + cacheRead + cacheWrite + output;
}

/**
 * Deduplicate usage across stream-json events by turn/message ID so mirrored
 * summary & message objects are never double-counted.
 */
export function extractDeduplicatedUsage(events = []) {
  const bucket = emptyBucket();
  const seenKeys = new Set();
  let subagentSpawned = false;

  const hasAuthoritativeResult = events.some(
    (ev) => ev && ev.event === 'result' && findUsageObject(ev.result),
  );

  for (let i = 0; i < events.length; i++) {
    const ev = events[i];
    if (!ev || typeof ev !== 'object') continue;
    if (eventContainsSubagentSpawn(ev)) subagentSpawned = true;

    if (hasAuthoritativeResult && ev.event !== 'result') {
      continue;
    }

    const usage = findUsageObject(ev);
    if (!usage) continue;

    const dedupKey =
      ev.turn_id ||
      ev.turnId ||
      (ev.step_update && `step:${ev.step_update.step_index}`) ||
      ev.message?.id ||
      ev.id ||
      (ev.event === 'result' ? `result:${ev.result?.conversation_id || i}` : `idx:${i}`);
    if (seenKeys.has(dedupKey)) continue;
    seenKeys.add(dedupKey);

    addIntoBucket(bucket, usage);
  }

  return { usage: bucket, subagentSpawned, uniqueTurns: seenKeys.size };
}

/**
 * Parse NDJSON child subagent transcript.jsonl files and sum deduplicated usage.
 */
export function loadChildTranscriptUsage(transcriptPaths = []) {
  const total = emptyBucket();
  for (const p of transcriptPaths) {
    if (!p || !existsSync(p)) continue;
    const lines = readFileSync(p, 'utf8').split('\n').filter(Boolean);
    const events = [];
    for (const line of lines) {
      try {
        events.push(JSON.parse(line));
      } catch {
        // skip non-JSON lines
      }
    }
    const { usage } = extractDeduplicatedUsage(events);
    total.uncachedInput += usage.uncachedInput;
    total.cacheRead += usage.cacheRead;
    total.cacheWrite += usage.cacheWrite;
    total.output += usage.output;
    total.totalTokens += usage.totalTokens;
  }
  return total;
}

function calcTierCostUsd(bucket, tierRates) {
  return (
    (bucket.uncachedInput / 1_000_000) * tierRates.uncachedInputPer1M +
    (bucket.cacheRead / 1_000_000) * tierRates.cacheReadPer1M +
    (bucket.cacheWrite / 1_000_000) * tierRates.cacheWritePer1M +
    (bucket.output / 1_000_000) * tierRates.outputPer1M
  );
}

/**
 * Compute full run ledger with fail-closed check for missing subagent telemetry.
 */
export function computeRunLedger({
  events = [],
  childTranscripts = [],
  rootTier = 'pro',
  subagentTier = 'flash',
  pricing = DEFAULT_PRICING,
} = {}) {
  const { usage: rootUsage, subagentSpawned } = extractDeduplicatedUsage(events);
  const subagentUsage = Array.isArray(childTranscripts) && childTranscripts.every((x) => typeof x === 'string')
    ? loadChildTranscriptUsage(childTranscripts)
    : emptyBucket();

  if (Array.isArray(childTranscripts) && childTranscripts.some((x) => x && typeof x === 'object')) {
    const objEvents = childTranscripts.filter((x) => x && typeof x === 'object');
    const { usage } = extractDeduplicatedUsage(objEvents);
    subagentUsage.uncachedInput += usage.uncachedInput;
    subagentUsage.cacheRead += usage.cacheRead;
    subagentUsage.cacheWrite += usage.cacheWrite;
    subagentUsage.output += usage.output;
    subagentUsage.totalTokens += usage.totalTokens;
  }

  const totalUsage = {
    uncachedInput: rootUsage.uncachedInput + subagentUsage.uncachedInput,
    cacheRead: rootUsage.cacheRead + subagentUsage.cacheRead,
    cacheWrite: rootUsage.cacheWrite + subagentUsage.cacheWrite,
    output: rootUsage.output + subagentUsage.output,
    totalTokens: rootUsage.totalTokens + subagentUsage.totalTokens,
  };

  const rootRates = pricing[rootTier] || pricing.pro;
  const subRates = pricing[subagentTier] || pricing.flash;
  const weightedUsdCost = Number(
    (calcTierCostUsd(rootUsage, rootRates) + calcTierCostUsd(subagentUsage, subRates)).toFixed(6),
  );

  let validity = 'VALID';
  let invalidReason = null;
  if (subagentSpawned && subagentUsage.totalTokens === 0) {
    validity = 'INVALID';
    invalidReason = 'missing_subagent_telemetry';
  }

  return {
    rootUsage,
    subagentUsage,
    totalUsage,
    weightedUsdCost,
    subagentSpawned,
    validity,
    invalidReason,
  };
}

function median(values) {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

/**
 * Summarize paired A/B benchmark outcomes using Win/Tie/Loss, pass@1, pass^2,
 * median Weighted USD Cost, and discordant pair flags for k=3 reruns.
 */
export function summarizePairedRuns(taskPairs = []) {
  let wins = 0; // B beats A
  let ties = 0;
  let losses = 0; // A beats B
  const discordantTaskIds = [];
  const costsA = [];
  const costsB = [];
  let pass1A = 0;
  let pass1B = 0;
  let passAllA = 0;
  let passAllB = 0;
  let invalidCostRuns = 0;

  for (const pair of taskPairs) {
    const runsA = pair.armA || [];
    const runsB = pair.armB || [];
    const aPassCount = runsA.filter((r) => r.passed).length;
    const bPassCount = runsB.filter((r) => r.passed).length;

    if (aPassCount > 0) pass1A += 1;
    if (bPassCount > 0) pass1B += 1;
    if (runsA.length > 0 && aPassCount === runsA.length) passAllA += 1;
    if (runsB.length > 0 && bPassCount === runsB.length) passAllB += 1;

    const aRate = runsA.length ? aPassCount / runsA.length : 0;
    const bRate = runsB.length ? bPassCount / runsB.length : 0;

    if (bRate > aRate) wins += 1;
    else if (bRate < aRate) losses += 1;
    else ties += 1;

    const aMixed = aPassCount > 0 && aPassCount < runsA.length;
    const bMixed = bPassCount > 0 && bPassCount < runsB.length;
    if (aMixed || bMixed || aRate !== bRate) {
      discordantTaskIds.push(pair.taskId);
    }

    for (const r of runsA) {
      if (r.ledger?.validity === 'INVALID') invalidCostRuns += 1;
      else if (typeof r.ledger?.weightedUsdCost === 'number') costsA.push(r.ledger.weightedUsdCost);
    }
    for (const r of runsB) {
      if (r.ledger?.validity === 'INVALID') invalidCostRuns += 1;
      else if (typeof r.ledger?.weightedUsdCost === 'number') costsB.push(r.ledger.weightedUsdCost);
    }
  }

  const totalTasks = taskPairs.length || 1;
  const medianCostA = Number(median(costsA).toFixed(6));
  const medianCostB = Number(median(costsB).toFixed(6));
  const costDeltaPct =
    medianCostA === 0 ? 0 : Number((((medianCostB - medianCostA) / medianCostA) * 100).toFixed(2));

  return {
    totalTasks: taskPairs.length,
    wins,
    ties,
    losses,
    passAt1A: Number(((pass1A / totalTasks) * 100).toFixed(1)),
    passAt1B: Number(((pass1B / totalTasks) * 100).toFixed(1)),
    passPowKA: Number(((passAllA / totalTasks) * 100).toFixed(1)),
    passPowKB: Number(((passAllB / totalTasks) * 100).toFixed(1)),
    medianCostA,
    medianCostB,
    costDeltaPct,
    invalidCostRuns,
    discordantTaskIds,
  };
}
