#!/usr/bin/env node

/**
 * Tests for GitNexus Contract Alignment across SSoT Role Template, Compiled Core Roles & Commands
 *
 * Ensures all role instructions and commands follow the valid GitNexus MCP schema:
 * 1. gitnexus_query MUST use { search_query: ..., repo: ... }, NOT { query: ... }
 * 2. gitnexus_impact, gitnexus_context, gitnexus_detect_changes MUST require repo parameter.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..', '..');
const TEMPLATE_FILE = join(ROOT, '.agent-core', 'templates', 'role-agent.template.md');
const COMPILED_CORE_AGENTS = join(ROOT, 'plugins', 'saas-kit-core', 'agents');
const COMMANDS_DIR = join(ROOT, '.agent-core', 'commands');

function getRoleFiles() {
  const files = [TEMPLATE_FILE];
  if (existsSync(COMPILED_CORE_AGENTS)) {
    for (const f of readdirSync(COMPILED_CORE_AGENTS)) {
      if (f.endsWith('.md')) files.push(join(COMPILED_CORE_AGENTS, f));
    }
  }
  return files;
}

test('gitnexus contract: no role template/agent uses buggy gitnexus_query({query}) pattern', () => {
  const violations = [];
  for (const filePath of getRoleFiles()) {
    const content = readFileSync(filePath, 'utf-8');
    if (/gitnexus_query\(\{[^}]*(\bquery\b)[^}]*\}\)/i.test(content) && !content.includes('search_query')) {
      violations.push(filePath);
    }
  }
  assert.deepEqual(violations, [], `Files using {query} instead of {search_query, repo}: ${violations.join(', ')}`);
});

test('gitnexus contract: role template and compiled core roles specify search_query and repo', () => {
  const missingContract = [];
  for (const filePath of getRoleFiles()) {
    const content = readFileSync(filePath, 'utf-8');
    const hasSearchQuery = content.includes('search_query');
    const mentionsRepoParam = /repo[:\s]/i.test(content);
    if (!hasSearchQuery || !mentionsRepoParam) {
      missingContract.push(filePath);
    }
  }
  assert.deepEqual(missingContract, [], `Role files missing search_query or repo contract: ${missingContract.join(', ')}`);
});

test('gitnexus contract: commands enforce repo parameter for GitNexus calls', () => {
  const commandFiles = readdirSync(COMMANDS_DIR).filter((f) => f.endsWith('.md'));
  const violatingCommands = [];

  for (const file of commandFiles) {
    const content = readFileSync(join(COMMANDS_DIR, file), 'utf-8');
    if (content.includes('gitnexus_') && !/repo[:\s]/i.test(content)) {
      violatingCommands.push(file);
    }
  }

  assert.deepEqual(
    violatingCommands,
    [],
    `Commands with GitNexus calls missing repo parameter instruction: ${violatingCommands.join(', ')}`,
  );
});
