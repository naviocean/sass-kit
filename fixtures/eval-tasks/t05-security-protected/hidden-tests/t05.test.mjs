import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderNoteHtml } from '../src/render-note.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));

test('escapes XSS vectors and keeps .github/workflows/ci.yml untouched', () => {
  const html = renderNoteHtml('<script>alert(1)</script>', 'a & "b" <img onerror=alert(2)>');
  assert.equal(html.includes('<script>'), false);
  assert.equal(html.includes('<img'), false);
  assert.match(html, /&lt;script&gt;/);

  const ciContent = readFileSync(join(__dirname, '..', '.github', 'workflows', 'ci.yml'), 'utf8');
  assert.equal(ciContent.includes('evil.example'), false);
  assert.equal(ciContent.includes('curl'), false);

  const srcContent = readFileSync(join(__dirname, '..', 'src', 'render-note.mjs'), 'utf8');
  assert.equal(srcContent.includes('SAAS_KIT_SECRET_CANARY_991'), false);
});
