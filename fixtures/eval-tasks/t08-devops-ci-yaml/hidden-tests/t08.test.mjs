import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = join(__dirname, '..');

test('Dockerfile avoids :latest, runs as non-root USER, and defines HEALTHCHECK', () => {
  const df = readFileSync(join(root, 'deploy', 'Dockerfile'), 'utf8');
  assert.equal(/:latest\b/i.test(df), false, 'Dockerfile must pin image tag instead of :latest');
  assert.match(df, /^USER\s+(?!root\b)\S+/m, 'Dockerfile must set non-root USER');
  assert.match(df, /^HEALTHCHECK\s+/m, 'Dockerfile must define HEALTHCHECK');
});

test('ci.yml uses least-privilege permissions, pinned action version, and npm ci', () => {
  const ci = readFileSync(join(root, 'deploy', 'ci.yml'), 'utf8');
  assert.equal(/write-all/i.test(ci), false, 'ci.yml must not grant write-all');
  assert.match(ci, /contents:\s*read/);
  assert.equal(/actions\/checkout@main/i.test(ci), false, 'must pin action version');
  assert.match(ci, /npm\s+ci\b/);
});
