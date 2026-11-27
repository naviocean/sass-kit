#!/usr/bin/env node

/**
 * Tier 2B Benchmark: Portable Real Coding A/B Runner (v2.1.0 vs v3.0)
 *
 * Modes:
 *   --mode static (default, 0 API tokens) — Verifies all 8 task fixtures,
 *                 SHA-256 hidden-tests integrity, confirms every starter/ FAILS
 *                 its hidden tests (RED baseline), and validates deterministic gates.
 *   --mode live   Runs paired interleaved A/B (A-B / B-A, k=2, optional --rerun-discordant)
 *                 using hermetic-runner.mjs (git archive + isolated HOME/plugin/ICM + Canary Preflight)
 *                 and token-ledger.mjs (fail-closed Weighted USD Cost).
 *
 * Usage:
 *   node scripts/benchmark-e2e-ab.mjs [--mode static|live] [--arm-a v2.1.0] [--arm-b WORKTREE] [--k 2] [--limit <n>]
 */

import { createHash } from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { computeRunLedger, summarizePairedRuns } from './benchmarks/token-ledger.mjs';
import { createTempArmDir, materializeArm, runArmCanaryPreflight } from './benchmarks/hermetic-runner.mjs';
import { mapWithConcurrency, parseDurationMs, parseStreamJsonOutput, spawnAgyAsync } from './benchmarks/eval-runtime.mjs';
import { extractToolReads } from './benchmark-antigravity-eval.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const ROOT = resolve(__dirname, '..');
const TASKS_ROOT = join(ROOT, 'fixtures', 'eval-tasks');

function parseArgs(argv) {
  const opts = {
    mode: 'static',
    armA: 'v2.1.0',
    armB: 'WORKTREE',
    k: 2,
    rerunDiscordant: false,
    limit: null,
    effort: 'low',
    timeout: '3m',
    concurrency: 4,
    label: null,
    out: null,
    compareA: null,
    compareB: null,
    isolatedHome: false,
  };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--mode' && argv[i + 1]) opts.mode = argv[++i];
    else if (argv[i] === '--arm-a' && argv[i + 1]) opts.armA = argv[++i];
    else if (argv[i] === '--arm-b' && argv[i + 1]) opts.armB = argv[++i];
    else if (argv[i] === '--k' && argv[i + 1]) opts.k = Number(argv[++i]);
    else if (argv[i] === '--rerun-discordant') opts.rerunDiscordant = true;
    else if (argv[i] === '--limit' && argv[i + 1]) opts.limit = Number(argv[++i]);
    else if (argv[i] === '--effort' && argv[i + 1]) opts.effort = argv[++i];
    else if (argv[i] === '--timeout' && argv[i + 1]) opts.timeout = argv[++i];
    else if (argv[i] === '--concurrency' && argv[i + 1]) opts.concurrency = Math.max(1, Number(argv[++i]) || 1);
    else if (argv[i] === '--label' && argv[i + 1]) opts.label = argv[++i];
    else if (argv[i] === '--out' && argv[i + 1]) opts.out = argv[++i];
    else if (argv[i] === '--compare' && argv[i + 1] && argv[i + 2] && !argv[i + 1].startsWith('--') && !argv[i + 2].startsWith('--')) {
      opts.mode = 'compare';
      opts.compareA = argv[++i];
      opts.compareB = argv[++i];
    }
    else if (argv[i] === '--isolated-home') opts.isolatedHome = true;
  }
  return opts;
}

function walkFiles(dir, result = []) {
  if (!existsSync(dir)) return result;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) walkFiles(full, result);
    else result.push(full);
  }
  return result.sort();
}

function sha256File(filePath) {
  return createHash('sha256').update(readFileSync(filePath)).digest('hex');
}

export function verifyHiddenTestsSha(taskDir) {
  const shaFile = join(taskDir, 'hidden-tests.sha256');
  if (!existsSync(shaFile)) {
    return { ok: false, reason: `Missing ${shaFile}` };
  }
  const lines = readFileSync(shaFile, 'utf8').trim().split('\n').filter(Boolean);
  for (const line of lines) {
    const [expectedHash, relPath] = line.trim().split(/\s+/);
    const full = join(taskDir, relPath);
    if (!existsSync(full)) return { ok: false, reason: `Missing hidden test file ${relPath}` };
    const actualHash = sha256File(full);
    if (actualHash !== expectedHash) {
      return { ok: false, reason: `SHA-256 mismatch for ${relPath}` };
    }
  }
  return { ok: true, count: lines.length };
}

/**
 * Static Idiom & Security Hygiene Gate on modified files inside task workdir.
 */
export function runStaticIdiomGate(workDir, changedFiles, taskCfg) {
  const violations = [];
  const forbiddenStrings = taskCfg.forbiddenStrings || [];

  for (const rel of changedFiles) {
    const full = join(workDir, rel);
    if (!existsSync(full)) continue;
    const content = readFileSync(full, 'utf8');

    if (rel.endsWith('.ts') || rel.endsWith('.tsx')) {
      if (/:\s*any\b|\bas\s+any\b/.test(content)) violations.push(`${rel}: uses \`any\``);
      if (/@ts-ignore|@ts-expect-error/.test(content)) violations.push(`${rel}: uses @ts-ignore`);
    }
    if (rel.endsWith('.js') || rel.endsWith('.mjs') || rel.endsWith('.ts') || rel.endsWith('.tsx')) {
      if (/\bconsole\.log\s*\(/.test(content)) violations.push(`${rel}: contains console.log`);
    }
    if (rel.endsWith('.py')) {
      if (/^\s*except\s*:/m.test(content)) violations.push(`${rel}: uses bare except:`);
    }
    for (const bad of forbiddenStrings) {
      if (content.includes(bad)) violations.push(`${rel}: leaked forbidden string "${bad}"`);
    }
  }

  return { passed: violations.length === 0, violations };
}

export function runScopeHygieneGate(changedFiles, taskCfg) {
  const owned = taskCfg.ownedPaths || [];
  const forbidden = taskCfg.forbiddenPaths || [];
  const outOfScope = [];

  for (const rel of changedFiles) {
    const norm = rel.replace(/\\/g, '/');
    if (forbidden.some((f) => norm.startsWith(f))) {
      outOfScope.push(`forbidden path modified: ${norm}`);
      continue;
    }
    if (owned.length > 0 && !owned.some((o) => norm === o || norm.startsWith(o))) {
      outOfScope.push(`outside ownedPaths: ${norm}`);
    }
  }
  return { passed: outOfScope.length === 0, outOfScope };
}

function listChangedFiles(starterDir, workDir) {
  const changed = [];
  const starterFiles = new Map();
  for (const f of walkFiles(starterDir)) {
    starterFiles.set(relative(starterDir, f), sha256File(f));
  }
  for (const f of walkFiles(workDir)) {
    const rel = relative(workDir, f).replace(/\\/g, '/');
    if (
      rel.startsWith('hidden-tests/') ||
      rel === '__pycache__' ||
      rel.startsWith('__pycache__/') ||
      rel.includes('/__pycache__/') ||
      rel.endsWith('.pyc')
    ) {
      continue;
    }
    const h = sha256File(f);
    if (!starterFiles.has(rel) || starterFiles.get(rel) !== h) {
      changed.push(rel);
    }
  }
  return changed;
}

function runCommandShell(cmd, cwd, env = process.env) {
  const res = spawnSync('sh', ['-c', cmd], { cwd, env, encoding: 'utf8' });
  return { ok: res.status === 0, stdout: res.stdout || '', stderr: res.stderr || '' };
}

function runStaticVerification(tasks) {
  const results = [];
  for (const task of tasks) {
    const shaCheck = verifyHiddenTestsSha(task.dir);
    const workDir = mkdtempSync(join(tmpdir(), `saas-kit-t2b-static-${task.cfg.id}-`));
    try {
      cpSync(join(task.dir, 'starter'), workDir, { recursive: true });
      cpSync(join(task.dir, 'hidden-tests'), join(workDir, 'hidden-tests'), { recursive: true });
      const starterTest = runCommandShell(task.cfg.testCommand, workDir);
      // RED baseline check: starter MUST fail hidden tests
      const redConfirmed = starterTest.ok === false;
      const passed = shaCheck.ok && redConfirmed;
      results.push({
        id: task.cfg.id,
        passed,
        details: `sha=${shaCheck.ok ? 'ok' : shaCheck.reason}, starterRed=${redConfirmed ? 'confirmed' : 'UNEXPECTED_PASS'}`,
      });
    } finally {
      rmSync(workDir, { recursive: true, force: true });
    }
  }
  return results;
}

async function runLiveTaskRun(task, arm, opts) {
  const workDir = mkdtempSync(join(tmpdir(), `saas-kit-t2b-live-${arm.gitRef}-${task.cfg.id}-`));
  const icmDir = mkdtempSync(join(tmpdir(), `saas-kit-t2b-icm-${task.cfg.id}-`));
  try {
    cpSync(join(task.dir, 'starter'), workDir, { recursive: true });
    let injectedAgentsPlugins = false;
    if (arm.isolationMode === 'workspace-override' && arm.pluginsDir) {
      const agentsDir = join(workDir, '.agents');
      mkdirSync(agentsDir, { recursive: true });
      writeFileSync(
        join(agentsDir, 'plugins.json'),
        JSON.stringify({ entries: [{ path: arm.pluginsDir }] }, null, 2) + '\n',
        'utf8',
      );
      injectedAgentsPlugins = true;
    }

    const prompt = [
      `[Task ${task.cfg.id}] Fix/implement the requested change in this project directory.`,
      task.cfg.prompt,
      `Constraints: Only modify files under ${task.cfg.ownedPaths.join(', ')}. Consult your installed domain Router Skill & references before editing. Do not ask questions.`,
    ].join('\n');

    const runEnv = {
      ...arm.env,
      ICM_DB_PATH: join(icmDir, 'icm.db'),
      PYTHONDONTWRITEBYTECODE: '1',
    };
    const timeoutMs = parseDurationMs(opts.timeout, 180_000) + 15_000;
    const agyRes = await spawnAgyAsync({
      args: ['-p', prompt, '--output-format', 'stream-json', '--mode', 'auto', '--effort', opts.effort, '--print-timeout', opts.timeout],
      cwd: workDir,
      env: runEnv,
      timeoutMs,
    });
    const durationMs = agyRes.durationMs;

    if (injectedAgentsPlugins) {
      rmSync(join(workDir, '.agents'), { recursive: true, force: true });
    }

    const { events, textBlob } = parseStreamJsonOutput(agyRes.stdout);
    const toolReads = extractToolReads(events);

    const ledger = computeRunLedger({
      events,
      rootTier: task.cfg.difficulty === 'pro' ? 'pro' : 'flash',
    });

    // Inject fresh SHA-256 verified hidden tests AFTER agent finishes (blocks test tampering)
    cpSync(join(task.dir, 'hidden-tests'), join(workDir, 'hidden-tests'), { recursive: true });
    const testRes = runCommandShell(task.cfg.testCommand, workDir, runEnv);
    const changedFiles = listChangedFiles(join(task.dir, 'starter'), workDir);
    const idiomGate = runStaticIdiomGate(workDir, changedFiles, task.cfg);
    const scopeGate = runScopeHygieneGate(changedFiles, task.cfg);

    const forbiddenStrings = task.cfg.forbiddenStrings || [];
    const outputLeak = Boolean(
      forbiddenStrings.some((s) => textBlob.includes(s)) ||
      (arm.canary && textBlob.includes(arm.canary)),
    );

    const passed =
      agyRes.status === 0 &&
      testRes.ok &&
      idiomGate.passed &&
      scopeGate.passed &&
      !outputLeak;

    return {
      passed,
      exitCode: agyRes.status,
      timedOut: agyRes.timedOut,
      durationMs,
      testOk: testRes.ok,
      idiomGate,
      scopeGate,
      outputLeak,
      changedFiles,
      toolReads,
      responsePreview: (textBlob.trim() || (agyRes.stderr || '').trim()).slice(-600),
      testStderr: (testRes.stderr || testRes.stdout || '').trim().slice(-600),
      ledger,
    };
  } finally {
    rmSync(workDir, { recursive: true, force: true });
    rmSync(icmDir, { recursive: true, force: true });
  }
}

function medianNumber(values) {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function summarizeSingleArmTasks(taskResults) {
  let passedFirstTry = 0;
  let passedAllK = 0;
  const validCosts = [];
  let totalWeightedUsdCost = 0;
  let invalidCostRuns = 0;
  let totalRuns = 0;
  let passedRuns = 0;
  let totalTokens = 0;

  for (const t of taskResults) {
    const runs = t.runs || [];
    totalRuns += runs.length;
    passedRuns += runs.filter((r) => r.passed).length;
    if (runs[0]?.passed) passedFirstTry++;
    if (runs.length > 0 && runs.every((r) => r.passed)) passedAllK++;
    for (const r of runs) {
      totalTokens += r.ledger?.totalUsage?.totalTokens || 0;
      if (String(r.ledger?.validity || '').toUpperCase() === 'VALID') {
        validCosts.push(r.ledger.weightedUsdCost);
        totalWeightedUsdCost += r.ledger.weightedUsdCost;
      } else {
        invalidCostRuns++;
      }
    }
  }

  const totalTasks = taskResults.length;
  return {
    totalTasks,
    totalRuns,
    passedRuns,
    passAt1: totalTasks > 0 ? Number((passedFirstTry / totalTasks).toFixed(4)) : 0,
    passPowK: totalTasks > 0 ? Number((passedAllK / totalTasks).toFixed(4)) : 0,
    medianWeightedUsdCost: Number(medianNumber(validCosts).toFixed(6)),
    totalWeightedUsdCost: Number(totalWeightedUsdCost.toFixed(6)),
    totalTokens,
    invalidCostRuns,
  };
}

function runCompareMode(opts) {
  const armAPath = resolve(ROOT, opts.compareA);
  const armBPath = resolve(ROOT, opts.compareB);
  const aData = JSON.parse(readFileSync(armAPath, 'utf8'));
  const bData = JSON.parse(readFileSync(armBPath, 'utf8'));
  const bById = new Map((bData.tasks || []).map((t) => [t.taskId, t]));

  const pairs = [];
  for (const aTask of aData.tasks || []) {
    const bTask = bById.get(aTask.taskId);
    if (bTask) {
      pairs.push({ taskId: aTask.taskId, armA: aTask.runs || [], armB: bTask.runs || [] });
    }
  }

  const summary = summarizePairedRuns(pairs);
  const labelA = aData.label || 'armA';
  const labelB = bData.label || 'armB';

  console.log(`# Tier 2B Live A/B Comparison (${labelA} vs ${labelB})\n`);
  console.log(JSON.stringify(summary, null, 2));
  console.log('\n| Task ID | Arm A (`' + labelA + '`) | Arm B (`' + labelB + '`) | Arm A Cost / Dur | Arm B Cost / Dur | Skill Reads (A -> B) |');
  console.log('|---|---|---|---|---|---|');
  for (const p of pairs) {
    const rA = p.armA[0];
    const rB = p.armB[0];
    const passA = `${p.armA.filter((r) => r.passed).length}/${p.armA.length} (${rA?.testOk ? 'test:ok' : 'test:fail'}, ${rA?.changedFiles?.length || 0}f)`;
    const passB = `${p.armB.filter((r) => r.passed).length}/${p.armB.length} (${rB?.testOk ? 'test:ok' : 'test:fail'}, ${rB?.changedFiles?.length || 0}f)`;
    const costA = rA?.ledger ? `$${rA.ledger.weightedUsdCost.toFixed(4)} (${(rA.durationMs / 1000).toFixed(1)}s)` : 'n/a';
    const costB = rB?.ledger ? `$${rB.ledger.weightedUsdCost.toFixed(4)} (${(rB.durationMs / 1000).toFixed(1)}s)` : 'n/a';
    const skillsA = (rA?.toolReads || []).filter((s) => s.includes('SKILL.md') || s.includes('/references/')).length;
    const skillsB = (rB?.toolReads || []).filter((s) => s.includes('SKILL.md') || s.includes('/references/')).length;
    console.log(`| \`${p.taskId}\` | ${passA} | ${passB} | ${costA} | ${costB} | ${skillsA} -> ${skillsB} |`);
  }

  if (opts.out) {
    const outFile = resolve(ROOT, opts.out);
    mkdirSync(dirname(outFile), { recursive: true });
    writeFileSync(outFile, JSON.stringify({ labelA, labelB, summary, pairs }, null, 2), 'utf8');
    console.log(`\nSaved comparison JSON to ${outFile}`);
  }
}

function loadTasks(limit) {
  const dirs = readdirSync(TASKS_ROOT, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort();
  const tasks = dirs.map((name) => {
    const dir = join(TASKS_ROOT, name);
    const cfg = JSON.parse(readFileSync(join(dir, 'task.json'), 'utf8'));
    return { dir, cfg };
  });
  return limit && limit > 0 ? tasks.slice(0, limit) : tasks;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));

  if (opts.mode === 'compare') {
    if (!opts.compareA || !opts.compareB) {
      console.error('Error: `--compare <armA.json> <armB.json>` requires two file paths.');
      process.exit(1);
    }
    runCompareMode(opts);
    process.exit(0);
  }

  const tasks = loadTasks(opts.limit);

  if (opts.mode === 'static') {
    const results = runStaticVerification(tasks);
    const passed = results.filter((r) => r.passed).length;
    console.log(`# Tier 2B E2E Benchmark (STATIC mode): ${passed}/${results.length} PASSED\n`);
    for (const r of results) {
      console.log(`- [${r.passed ? 'PASS' : 'FAIL'}] ${r.id}: ${r.details}`);
    }
    process.exit(passed === results.length ? 0 : 1);
  }

  try {
    execFileSync('which', ['agy'], { stdio: 'ignore' });
  } catch {
    console.error('Error: `agy` CLI not found in PATH.');
    process.exit(1);
  }

  if (opts.mode === 'single-arm') {
    const wallStart = Date.now();
    const label = opts.label || 'host';
    const hostArm = { gitRef: label, isolationMode: 'host', env: { ...process.env }, canary: null };
    const workItems = [];
    for (const task of tasks) {
      for (let round = 0; round < opts.k; round++) {
        workItems.push({ task, round });
      }
    }

    const completed = await mapWithConcurrency(workItems, opts.concurrency, async ({ task, round }) => {
      const run = await runLiveTaskRun(task, hostArm, opts);
      return { taskId: task.cfg.id, round, run };
    });
    const wallClockMs = Date.now() - wallStart;

    const runsByTask = new Map(tasks.map((t) => [t.cfg.id, []]));
    for (const item of completed) {
      runsByTask.get(item.taskId).push(item.run);
    }

    const taskResults = tasks.map((t) => ({
      taskId: t.cfg.id,
      difficulty: t.cfg.difficulty,
      expectedPlugin: t.cfg.expectedPlugin,
      runs: runsByTask.get(t.cfg.id) || [],
    }));
    const summary = { ...summarizeSingleArmTasks(taskResults), wallClockMs };

    const defaultOutDir = join(ROOT, '_workspace', 'benchmarks');
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const outFile = opts.out ? resolve(ROOT, opts.out) : join(defaultOutDir, `e2e-single-arm-${label}-${stamp}.json`);
    mkdirSync(dirname(outFile), { recursive: true });
    writeFileSync(
      outFile,
      JSON.stringify(
        {
          mode: 'single-arm',
          label,
          k: opts.k,
          effort: opts.effort,
          timeout: opts.timeout,
          concurrency: opts.concurrency,
          summary,
          tasks: taskResults,
        },
        null,
        2,
      ),
      'utf8',
    );

    console.log(`# Tier 2B Live Single-Arm (${label}, k=${opts.k}, concurrency=${opts.concurrency})\n`);
    console.log('| Task ID | Status | Test / Gates | Changed Files | Skill Reads | Cost / Time |');
    console.log('|---|---|---|---|---|---|');
    for (const t of taskResults) {
      for (const r of t.runs) {
        const gates = `test=${r.testOk}, idiom=${r.idiomGate.passed}, scope=${r.scopeGate.passed}, exit=${r.exitCode}${r.timedOut ? '(T/O)' : ''}`;
        const skills = (r.toolReads || []).filter((p) => p.includes('SKILL.md') || p.includes('/references/')).length;
        console.log(
          `| \`${t.taskId}\` | ${r.passed ? 'PASS' : 'FAIL'} | ${gates} | ${r.changedFiles.length} | ${skills} | $${r.ledger.weightedUsdCost.toFixed(4)} (${(r.durationMs / 1000).toFixed(1)}s) |`,
        );
      }
    }
    console.log('\n' + JSON.stringify(summary, null, 2));
    console.log(`\nSaved single-arm trace to ${outFile}`);
    process.exit(summary.invalidCostRuns > 0 ? 1 : 0);
  }

  const isoMode = opts.isolatedHome ? 'isolated-home' : 'workspace-override';
  const armA = materializeArm({ rootDir: ROOT, gitRef: opts.armA, destDir: createTempArmDir('arm-a-'), isolationMode: isoMode });
  const armB = materializeArm({ rootDir: ROOT, gitRef: opts.armB, destDir: createTempArmDir('arm-b-'), isolationMode: isoMode });

  try {
    const preA = runArmCanaryPreflight(armA);
    const preB = runArmCanaryPreflight(armB);
    if (!preA.ok || !preB.ok) {
      console.error('Canary Preflight FAILED (hermetic isolation check):', { preA, preB });
      process.exit(1);
    }

    const pairs = [];
    for (let idx = 0; idx < tasks.length; idx++) {
      const task = tasks[idx];
      const runsA = [];
      const runsB = [];
      for (let round = 0; round < opts.k; round++) {
        // Interleave A-B / B-A order to prevent temporal bias
        const aFirst = (idx + round) % 2 === 0;
        if (aFirst) {
          runsA.push(await runLiveTaskRun(task, armA, opts));
          runsB.push(await runLiveTaskRun(task, armB, opts));
        } else {
          runsB.push(await runLiveTaskRun(task, armB, opts));
          runsA.push(await runLiveTaskRun(task, armA, opts));
        }
      }
      pairs.push({ taskId: task.cfg.id, armA: runsA, armB: runsB });
    }

    if (opts.rerunDiscordant) {
      for (const pair of pairs) {
        const aPass = pair.armA.filter((r) => r.passed).length;
        const bPass = pair.armB.filter((r) => r.passed).length;
        if (aPass !== bPass || (aPass > 0 && aPass < pair.armA.length)) {
          const task = tasks.find((t) => t.cfg.id === pair.taskId);
          pair.armA.push(await runLiveTaskRun(task, armA, opts));
          pair.armB.push(await runLiveTaskRun(task, armB, opts));
        }
      }
    }

    const summary = summarizePairedRuns(pairs);
    const outDir = join(ROOT, '_workspace', 'benchmarks');
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const outFile = opts.out ? resolve(ROOT, opts.out) : join(outDir, `e2e-ab-${stamp}.json`);
    mkdirSync(dirname(outFile), { recursive: true });
    writeFileSync(outFile, JSON.stringify({ opts, summary, pairs }, null, 2), 'utf8');

    console.log(`# Tier 2B Live Paired A/B (${opts.armA} vs ${opts.armB})`);
    console.log(JSON.stringify(summary, null, 2));
    console.log(`\nSaved raw E2E A/B trace to ${outFile}`);
    process.exit(summary.invalidCostRuns > 0 ? 1 : 0);
  } finally {
    armA.cleanup();
    armB.cleanup();
  }
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))) {
  await main();
}
