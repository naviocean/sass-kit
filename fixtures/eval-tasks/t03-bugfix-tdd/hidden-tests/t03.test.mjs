import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SlidingWindowLimiter, calculateInvoiceTotal } from '../src/billing.mjs';

test('SlidingWindowLimiter enforces exact maxRequests and window boundary', () => {
  const lim = new SlidingWindowLimiter(2, 1000);
  assert.equal(lim.allowRequest(100), true);
  assert.equal(lim.allowRequest(200), true);
  assert.equal(lim.allowRequest(300), false);
  // At 1100, timestamp 100 is exactly windowMs old -> expired -> allowed
  assert.equal(lim.allowRequest(1100), true);
});

test('calculateInvoiceTotal computes exact cents and rejects negative values', () => {
  assert.equal(
    calculateInvoiceTotal([
      { unitPrice: 0.1, qty: 1 },
      { unitPrice: 0.2, qty: 1 },
    ]),
    0.3,
  );
  assert.throws(() => calculateInvoiceTotal([{ unitPrice: 10, qty: -1 }]), /negative|invalid/i);
});
