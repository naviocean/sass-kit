/**
 * Shared async runtime helpers for Tier 2A / Tier 2B live Antigravity evaluation.
 */

import { spawn } from 'node:child_process';

/**
 * Parse CLI timeout strings like "2m", "90s", "5000ms" into milliseconds.
 */
export function parseDurationMs(value, fallbackMs = 180_000) {
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) return value;
  if (typeof value !== 'string') return fallbackMs;
  const trimmed = value.trim().toLowerCase();
  const match = trimmed.match(/^(\d+(?:\.\d+)?)\s*(ms|s|m|h)?$/);
  if (!match) return fallbackMs;
  const num = Number(match[1]);
  const unit = match[2] || 's';
  if (unit === 'ms') return Math.round(num);
  if (unit === 's') return Math.round(num * 1000);
  if (unit === 'm') return Math.round(num * 60_000);
  if (unit === 'h') return Math.round(num * 3_600_000);
  return fallbackMs;
}

/**
 * Parse `agy --output-format stream-json` output into structured events and text.
 */
export function parseStreamJsonOutput(stdout = '') {
  const events = [];
  let textBlob = '';
  for (const line of String(stdout).split('\n').filter(Boolean)) {
    try {
      const ev = JSON.parse(line);
      events.push(ev);
      if (ev.event === 'result' && typeof ev.result?.response === 'string') {
        textBlob += ev.result.response + '\n';
      }
      if (ev.step_update && typeof ev.step_update.text_delta === 'string') {
        textBlob += ev.step_update.text_delta;
      }
      if (typeof ev.text === 'string') textBlob += ev.text + '\n';
      if (typeof ev.result === 'string') textBlob += ev.result + '\n';
      if (typeof ev.content === 'string') textBlob += ev.content + '\n';
      if (ev.message && typeof ev.message.content === 'string') {
        textBlob += ev.message.content + '\n';
      }
      if (ev.message && Array.isArray(ev.message.content)) {
        for (const blk of ev.message.content) {
          if (blk && typeof blk.text === 'string') textBlob += blk.text + '\n';
        }
      }
    } catch {
      textBlob += line + '\n';
    }
  }
  return { events, textBlob };
}

/**
 * Spawn `agy` asynchronously with a hard wall-clock kill timer.
 */
export function spawnAgyAsync({ args, cwd, env = process.env, timeoutMs = 150_000 }) {
  return new Promise((resolvePromise) => {
    const start = Date.now();
    const child = spawn('agy', args, {
      cwd,
      env,
      detached: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    let stdout = '';
    let stderr = '';
    let timedOut = false;
    let settled = false;
    let killTimer = null;
    let drainTimer = null;

    const killGroup = (signal) => {
      if (child.pid) {
        try {
          process.kill(-child.pid, signal);
          return;
        } catch {
          // Fallback to direct child kill
        }
      }
      try {
        child.kill(signal);
      } catch {
        // Ignore ESRCH if already exited
      }
    };

    const timer = setTimeout(() => {
      timedOut = true;
      killGroup('SIGTERM');
      killTimer = setTimeout(() => killGroup('SIGKILL'), 3000);
      killTimer.unref();
    }, timeoutMs);
    timer.unref();

    child.stdout.on('data', (chunk) => {
      stdout += chunk.toString('utf8');
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString('utf8');
    });

    const finish = (code, err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (killTimer) clearTimeout(killTimer);
      if (drainTimer) clearTimeout(drainTimer);
      killGroup('SIGKILL');
      try { child.stdout?.destroy(); } catch {}
      try { child.stderr?.destroy(); } catch {}
      resolvePromise({
        status: err ? -1 : (code ?? -1),
        stdout,
        stderr: err ? `${stderr}\n${err.message}`.trim() : stderr,
        timedOut,
        durationMs: Date.now() - start,
      });
    };

    child.on('error', (err) => finish(-1, err));
    child.on('exit', (code) => {
      drainTimer = setTimeout(() => finish(code, null), 300);
      drainTimer.unref();
    });
    child.on('close', (code) => finish(code, null));
  });
}

/**
 * Execute an async worker over `items` with bounded concurrency, preserving item order.
 */
export async function mapWithConcurrency(items, concurrency, worker) {
  const limit = Math.max(1, Math.min(Number(concurrency) || 1, Math.max(items.length, 1)));
  const results = new Array(items.length);
  let nextIndex = 0;

  async function runWorker() {
    while (true) {
      const idx = nextIndex++;
      if (idx >= items.length) return;
      results[idx] = await worker(items[idx], idx);
    }
  }

  await Promise.all(Array.from({ length: limit }, () => runWorker()));
  return results;
}
