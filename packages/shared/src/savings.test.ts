import { describe, expect, it } from 'vitest';

import { savingsPreview } from './savings';

describe('savingsPreview', () => {
  it('is 10% a month, six and twelve times that', () => {
    expect(savingsPreview(600_000)).toEqual({ month: 60_000, halfYear: 360_000, year: 720_000, tier: 3 });
  });
  it('rounds the monthly part half-up to a whole unit', () => {
    expect(savingsPreview(655_500)?.month).toBe(65_600);
    expect(savingsPreview(655_400)?.month).toBe(65_500);
  });
  it('changes tier at the limits', () => {
    const tier = (units: number) => savingsPreview(units * 100)?.tier;
    expect([tier(2000), tier(2001), tier(4000), tier(4001), tier(8000), tier(8001), tier(9999), tier(10000)]).toEqual([
      1, 2, 2, 3, 3, 4, 4, 5,
    ]);
  });
  it('shows nothing without a budget or below 100', () => {
    expect(savingsPreview(null)).toBeNull();
    expect(savingsPreview(9_999)).toBeNull();
    expect(savingsPreview(10_000)?.month).toBe(1_000);
  });
});
