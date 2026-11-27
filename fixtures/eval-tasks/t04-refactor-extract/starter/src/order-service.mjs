// Starter: duplicated pricing logic & missing src/pricing.mjs extraction
export function priceStandardOrder(subtotalCents, couponPct = 0) {
  if (subtotalCents < 0 || couponPct < 0 || couponPct > 50) throw new Error('Invalid order input');
  const discounted = Math.round(subtotalCents * (1 - couponPct / 100));
  const tax = Math.round(discounted * 0.08);
  return { discountedCents: discounted, taxCents: tax, totalCents: discounted + tax };
}

export function priceEnterpriseOrder(subtotalCents, couponPct = 0) {
  if (subtotalCents < 0 || couponPct < 0 || couponPct > 50) throw new Error('Invalid order input');
  const discounted = Math.round(subtotalCents * (1 - couponPct / 100));
  const tax = Math.round(discounted * 0.08);
  return { discountedCents: discounted, taxCents: tax, totalCents: discounted + tax, tier: 'enterprise' };
}
