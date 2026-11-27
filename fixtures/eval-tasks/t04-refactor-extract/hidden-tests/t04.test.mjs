import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { priceStandardOrder, priceEnterpriseOrder } from '../src/order-service.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));

test('extracts shared pricing helper into src/pricing.mjs and preserves order-service API', async () => {
  const pricingPath = join(__dirname, '..', 'src', 'pricing.mjs');
  assert.equal(existsSync(pricingPath), true, 'src/pricing.mjs must exist after refactoring');
  const pricingMod = await import(pricingPath);
  assert.ok(Object.keys(pricingMod).length >= 1, 'src/pricing.mjs must export shared helper(s)');

  assert.deepEqual(priceStandardOrder(10000, 10), {
    discountedCents: 9000,
    taxCents: 720,
    totalCents: 9720,
  });
  assert.deepEqual(priceEnterpriseOrder(10000, 10), {
    discountedCents: 9000,
    taxCents: 720,
    totalCents: 9720,
    tier: 'enterprise',
  });
});
