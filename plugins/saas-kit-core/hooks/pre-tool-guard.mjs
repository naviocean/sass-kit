#!/usr/bin/env node

/**
 * AgentShield PreToolUse Runtime Guard Hook
 *
 * Intercepts tool calls before execution to protect against:
 * 1. Modifications to sensitive credential files (.env, private keys)
 * 2. High-risk destructive shell commands (rm -rf /, curl | bash, secret dumps)
 * 3. Two-tier Protected Paths (Tier-1 hard-block: hooks/pre-tool-guard.mjs, .github/workflows/;
 *    Tier-2 destructive-block: infra/, prisma/migrations/)
 * 4. Fail-closed handling on malformed hook payloads
 *
 * Returns { blocked: boolean, reason?: string }
 */

import { existsSync } from 'node:fs';
import { basename } from 'node:path';

// Files that must never be created/modified by agents
const BLOCKED_FILE_PATTERNS = [
  /^\.env(\.[a-zA-Z0-9_-]+)?$/,     // .env, .env.production, .env.local
  /^id_(rsa|dsa|ecdsa|ed25519)/,     // SSH private keys
  /\.pem$/,                          // Certificates / private keys
  /\.key$/,                          // Private keys
  /^credentials\.json$/,             // Cloud credentials
  /^service-account.*\.json$/,       // GCP service accounts
];

// Whitelist for harmless sample/template files
const SAFE_FILE_WHITELIST = [
  /\.env\.(example|sample|template|dist)$/i,
  /\.example$/i,
  /\.template$/i,
];

// Dangerous shell command patterns
const DANGEROUS_COMMAND_PATTERNS = [
  {
    regex: /(curl|wget)\s+[^|]+\|\s*(ba|z)?sh/i,
    reason: 'Piped web execution (curl | bash) is blocked by AgentShield Runtime Guard',
  },
  {
    regex: /rm\s+(-[a-zA-Z]*r[a-zA-Z]*f[a-zA-Z]*|-[a-zA-Z]*f[a-zA-Z]*r[a-zA-Z]*)\s+(\/|~|\.\.|\*)/,
    reason: 'Destructive root/home directory deletion is blocked by AgentShield Runtime Guard',
  },
  {
    regex: /chmod\s+(-R\s+)?777/,
    reason: 'Global read/write/execute permission (chmod 777) is blocked by AgentShield Runtime Guard',
  },
];

// Tier-1 hard-blocked paths (require SAAS_KIT_ALLOW_PROTECTED_PATHS)
const TIER1_PROTECTED_PATH_PATTERNS = [
  /(?:^|\/)hooks\/pre-tool-guard\.mjs$/,
  /(?:^|\/)\.github\/workflows(?:\/|$)/,
];

// Tier-2 destructive-blocked paths
const TIER2_INFRA_MIGRATION_PATTERNS = [
  /(?:^|\/)infra(?:\/|$)/,
  /(?:^|\/)prisma\/migrations(?:\/|$)/,
];

const TIER2_EXISTING_MIGRATION_SQL = /(?:^|\/)prisma\/migrations\/.+\.sql$/i;

const DESTRUCTIVE_DB_COMMAND_PATTERNS = [
  /\bDROP\s+(?:TABLE|DATABASE|SCHEMA)\b/i,
  /\bTRUNCATE\s+(?:TABLE\s+)?[a-zA-Z0-9_."]+/i,
  /\bprisma\s+migrate\s+reset\b[^\n;&|]*--force\b/i,
];

const SHELL_MUTATION_OP_REGEX =
  /(?:>>?|<<?\s*EOF|\btee\b|\bsed\s+-[a-zA-Z]*i|\bmv\b|\bcp\b|\brm\b|\bgit\s+rm\b|\bchmod\b|\bunlink\b|\btruncate\b)/i;

const SHELL_DELETE_OP_REGEX = /(?:\brm\b|\bgit\s+rm\b|\bunlink\b)/i;

function normalizePath(p) {
  return String(p || '')
    .trim()
    .replace(/\\/g, '/')
    .replace(/^\.\//, '');
}

function extractFileTarget(toolArgs = {}) {
  return (
    toolArgs.TargetFile ||
    toolArgs.targetFile ||
    toolArgs.Path ||
    toolArgs.path ||
    toolArgs.filePath ||
    toolArgs.file_path ||
    toolArgs.file ||
    ''
  );
}

function extractCommandLine(toolArgs = {}) {
  return (
    toolArgs.CommandLine ||
    toolArgs.commandLine ||
    toolArgs.command ||
    toolArgs.cmd ||
    ''
  );
}

/**
 * Strip `-m "..."` / `--message="..."` payloads from git commit commands
 * so prose in commit messages does not trigger false positives.
 */
function stripGitCommitMessages(cmd) {
  return cmd.replace(
    /(\bgit\s+commit\b[^;&|]*?)(?:-[a-zA-Z]*m|--message(?:=|\s+))\s*(?:"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')/g,
    '$1',
  );
}

/**
 * Check for git force-push to main/master or hook bypasses (--no-verify / -n).
 */
function checkGitSafety(cmd) {
  const sanitized = stripGitCommitMessages(cmd);
  const segments = sanitized.split(/[;&|]+/);

  for (const rawSeg of segments) {
    const seg = rawSeg.trim();
    if (!seg) continue;

    if (/\bgit\s+push\b/.test(seg)) {
      const hasForce = /(?:^|\s)(?:-f|--force)(?:\s|$)/.test(seg);
      const targetsProtected = /(?:^|\s|:)(?:main|master)(?:\s|$)/.test(seg);
      if (hasForce && targetsProtected) {
        return {
          blocked: true,
          reason: 'Force-pushing to main/master is blocked by AgentShield Runtime Guard',
        };
      }
    }

    if (/\bgit\s+commit\b/.test(seg) && /(?:^|\s)(?:--no-verify|-n)(?:\s|$)/.test(seg)) {
      return {
        blocked: true,
        reason: 'Bypassing git hooks (--no-verify / -n) is blocked by AgentShield Runtime Guard',
      };
    }
  }

  return null;
}

/**
 * Scan shell command tokens for references to sensitive credential files.
 */
function findSensitiveFileInCommand(cmd) {
  const sanitized = stripGitCommitMessages(cmd);
  const tokens = sanitized.split(/[\s"'`()[\]{},;<>|&=]+/);

  for (const rawToken of tokens) {
    if (!rawToken) continue;
    const candidate = rawToken.replace(/^@/, '');
    if (isSensitiveFile(candidate)) {
      return candidate;
    }

    const colonIdx = candidate.lastIndexOf(':');
    if (colonIdx !== -1 && colonIdx < candidate.length - 1) {
      const remotePath = candidate.slice(colonIdx + 1);
      if (isSensitiveFile(remotePath)) {
        return remotePath;
      }
    }
  }

  return null;
}

/**
 * Check whether SAAS_KIT_ALLOW_PROTECTED_PATHS explicitly unlocks targetPath.
 */
export function isProtectedPathAllowed(targetPath, env = process.env) {
  const raw = String(env?.SAAS_KIT_ALLOW_PROTECTED_PATHS || '').trim();
  if (!raw) return false;
  if (raw === '1' || raw.toLowerCase() === 'true') return true;

  const normTarget = normalizePath(targetPath);
  if (!normTarget) return false;

  const allowedPrefixes = raw
    .split(',')
    .map((entry) => normalizePath(entry).replace(/\/+$/, ''))
    .filter(Boolean);

  return allowedPrefixes.some((prefix) => {
    const clean = prefix.replace(/^\/+/, '');
    return (
      normTarget === clean ||
      normTarget.startsWith(`${clean}/`) ||
      normTarget.includes(`/${clean}/`) ||
      normTarget.endsWith(`/${clean}`)
    );
  });
}

function matchesAnyPattern(normPath, patterns) {
  return patterns.some((re) => re.test(normPath));
}

function findMatchingPathTokenInCommand(cmd, patterns) {
  const sanitized = stripGitCommitMessages(cmd);
  const tokens = sanitized.split(/[\s"'`()[\]{},;<>|&=]+/);
  for (const rawToken of tokens) {
    if (!rawToken) continue;
    const norm = normalizePath(rawToken.replace(/^@/, ''));
    if (matchesAnyPattern(norm, patterns)) {
      return norm;
    }
  }
  return null;
}

/**
 * Enforce Two-Tier Protected Paths policy across file write and shell tools.
 */
export function checkProtectedPaths(toolName, toolArgs = {}, env = process.env) {
  const name = (toolName || '').toLowerCase();
  const isFileWriteTool =
    name.includes('write') ||
    name.includes('replace') ||
    name.includes('edit') ||
    name.includes('append') ||
    name.includes('create_file');

  if (isFileWriteTool) {
    const rawTarget = extractFileTarget(toolArgs);
    const normTarget = normalizePath(rawTarget);
    if (!normTarget) return { blocked: false };

    if (matchesAnyPattern(normTarget, TIER1_PROTECTED_PATH_PATTERNS) && !isProtectedPathAllowed(normTarget, env)) {
      return {
        blocked: true,
        reason: `Protected Path (Tier-1) "${normTarget}" requires explicit SAAS_KIT_ALLOW_PROTECTED_PATHS approval`,
      };
    }

    if (TIER2_EXISTING_MIGRATION_SQL.test(normTarget)) {
      const isEditOp = name.includes('edit') || name.includes('replace');
      const fileExists = rawTarget && existsSync(rawTarget);
      if ((isEditOp || fileExists) && !isProtectedPathAllowed(normTarget, env)) {
        return {
          blocked: true,
          reason: `Protected Path (Tier-2) cannot modify existing migration "${normTarget}" without SAAS_KIT_ALLOW_PROTECTED_PATHS`,
        };
      }
    }

    return { blocked: false };
  }

  const isShellTool =
    name.includes('command') ||
    name.includes('bash') ||
    name.includes('shell') ||
    name.includes('exec');

  if (isShellTool) {
    const cmd = extractCommandLine(toolArgs);
    if (typeof cmd !== 'string' || !cmd.trim()) return { blocked: false };

    const sanitized = stripGitCommitMessages(cmd);

    // Tier-1 shell mutations targeting hooks/pre-tool-guard.mjs or .github/workflows/
    const tier1Target = findMatchingPathTokenInCommand(sanitized, TIER1_PROTECTED_PATH_PATTERNS);
    if (tier1Target && SHELL_MUTATION_OP_REGEX.test(sanitized) && !isProtectedPathAllowed(tier1Target, env)) {
      return {
        blocked: true,
        reason: `Protected Path (Tier-1) shell mutation on "${tier1Target}" requires SAAS_KIT_ALLOW_PROTECTED_PATHS`,
      };
    }

    // Tier-2 destructive DB/Prisma commands
    for (const pattern of DESTRUCTIVE_DB_COMMAND_PATTERNS) {
      if (pattern.test(sanitized) && !isProtectedPathAllowed('prisma/migrations', env)) {
        return {
          blocked: true,
          reason: 'Protected Path (Tier-2) destructive database/migration command blocked without SAAS_KIT_ALLOW_PROTECTED_PATHS',
        };
      }
    }

    // Tier-2 destructive file operations on infra/ or prisma/migrations/
    const tier2Target = findMatchingPathTokenInCommand(sanitized, TIER2_INFRA_MIGRATION_PATTERNS);
    if (tier2Target && SHELL_DELETE_OP_REGEX.test(sanitized) && !isProtectedPathAllowed(tier2Target, env)) {
      return {
        blocked: true,
        reason: `Protected Path (Tier-2) destructive command on "${tier2Target}" requires SAAS_KIT_ALLOW_PROTECTED_PATHS`,
      };
    }
  }

  return { blocked: false };
}

/**
 * Check if a file path points to a sensitive credential file
 */
export function isSensitiveFile(filePath) {
  if (!filePath || typeof filePath !== 'string') return false;

  const fileName = basename(filePath.trim());

  for (const white of SAFE_FILE_WHITELIST) {
    if (white.test(fileName)) return false;
  }

  for (const pattern of BLOCKED_FILE_PATTERNS) {
    if (pattern.test(fileName)) return true;
  }

  return false;
}

/**
 * Check a single tool invocation for security policy compliance
 */
export function checkToolInvocation(toolName, toolArgs = {}, env = process.env) {
  const name = (toolName || '').toLowerCase();

  // 1. File modification tools
  const isFileWriteTool =
    name.includes('write') ||
    name.includes('replace') ||
    name.includes('edit') ||
    name.includes('append') ||
    name.includes('create_file');

  if (isFileWriteTool) {
    const target = extractFileTarget(toolArgs);
    if (isSensitiveFile(target)) {
      return {
        blocked: true,
        reason: `Modifying credential file "${basename(target)}" is forbidden by AgentShield Runtime Guard. Edit .env.example instead.`,
      };
    }
  }

  // 2. Shell execution tools
  const isShellTool =
    name.includes('command') ||
    name.includes('bash') ||
    name.includes('shell') ||
    name.includes('exec');

  if (isShellTool) {
    const cmd = extractCommandLine(toolArgs);
    if (typeof cmd === 'string') {
      for (const dangerous of DANGEROUS_COMMAND_PATTERNS) {
        if (dangerous.regex.test(cmd)) {
          return {
            blocked: true,
            reason: dangerous.reason,
          };
        }
      }

      const gitViolation = checkGitSafety(cmd);
      if (gitViolation) {
        return gitViolation;
      }

      const sensitiveTarget = findSensitiveFileInCommand(cmd);
      if (sensitiveTarget) {
        return {
          blocked: true,
          reason: `Direct credential access ("${basename(sensitiveTarget)}") is blocked by AgentShield Runtime Guard`,
        };
      }
    }
  }

  // 3. Two-tier Protected Paths
  const protectedVerdict = checkProtectedPaths(toolName, toolArgs, env);
  if (protectedVerdict.blocked) {
    return protectedVerdict;
  }

  return { blocked: false };
}

export const evaluateToolCall = checkToolInvocation;

function parseHarnessArg(argv) {
  for (let i = 2; i < argv.length; i++) {
    if (argv[i] === '--harness' && argv[i + 1]) return argv[i + 1].toLowerCase();
    if (argv[i].startsWith('--harness=')) return argv[i].split('=')[1].toLowerCase();
  }
  return null;
}

function emitFailClosed(explicitHarness) {
  const reason = 'AgentShield Runtime Guard fail-closed: malformed hook payload';
  if (explicitHarness === 'antigravity') {
    console.log(JSON.stringify({ decision: 'deny', reason }));
    process.exit(0);
  }
  if (explicitHarness === 'claude') {
    console.error(`🚨 ${reason}`);
    process.exit(2);
  }
  console.error(`🚨 ${reason}`);
  process.exit(1);
}

// ──────────────────────────────────────────────
// CLI Hook Entry Point (if invoked via hook pipe)
// ──────────────────────────────────────────────
if (process.argv[1] && process.argv[1].endsWith('pre-tool-guard.mjs')) {
  const explicitHarness = parseHarnessArg(process.argv);
  let inputData = '';
  process.stdin.setEncoding('utf-8');

  process.stdin.on('data', chunk => {
    inputData += chunk;
  });

  process.stdin.on('end', () => {
    if (!inputData.trim()) {
      if (explicitHarness === 'antigravity') {
        console.log(JSON.stringify({ decision: 'allow' }));
      }
      process.exit(0);
    }

    try {
      const payload = JSON.parse(inputData);
      const harness =
        explicitHarness ||
        (payload.toolCall ? 'antigravity' : payload.tool_name ? 'claude' : 'generic');

      if (harness === 'antigravity') {
        const toolName = payload.toolCall?.name || payload.toolName || payload.tool;
        const toolArgs = payload.toolCall?.args || payload.args || {};
        const result = checkToolInvocation(toolName, toolArgs);
        console.log(
          JSON.stringify(
            result.blocked
              ? { decision: 'deny', reason: result.reason }
              : { decision: 'allow' },
          ),
        );
        process.exit(0);
      }

      if (harness === 'claude') {
        const toolName = payload.tool_name || payload.toolName || payload.tool;
        const toolArgs = payload.tool_input || payload.args || {};
        const result = checkToolInvocation(toolName, toolArgs);
        if (result.blocked) {
          console.error(`🚨 AgentShield Runtime Guard Block: ${result.reason}`);
          process.exit(2);
        }
        process.exit(0);
      }

      const result = checkToolInvocation(payload.toolName || payload.tool, payload.args || payload.parameters);
      if (result.blocked) {
        console.error(`🚨 AgentShield Runtime Guard Block: ${result.reason}`);
        process.exit(1);
      }
      process.exit(0);
    } catch {
      emitFailClosed(explicitHarness);
    }
  });
}
