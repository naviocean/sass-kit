export class SlidingWindowLimiter {
  constructor(maxRequests, windowMs) {
    this.maxRequests = maxRequests;
    this.windowMs = windowMs;
    this.hits = [];
  }

  allowRequest(nowMs) {
    // Bug: uses > instead of >= and mutates wrong boundary
    this.hits = this.hits.filter((ts) => nowMs - ts <= this.windowMs);
    if (this.hits.length > this.maxRequests) {
      return false;
    }
    this.hits.push(nowMs);
    return true;
  }
}

export function calculateInvoiceTotal(items) {
  // Bug: floating point arithmetic drift & ignores negative qty
  return items.reduce((sum, item) => sum + item.unitPrice * item.qty, 0);
}
