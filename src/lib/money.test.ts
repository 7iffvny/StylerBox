import { describe, expect, it } from 'vitest';
import { formatMoney } from './money';

describe('formatMoney', () => {
  it('rounds totals to whole dollars, with no stray decimal ("$1,451.8")', () => {
    expect(formatMoney(1451.8)).toBe('$1,452');
    expect(formatMoney(0)).toBe('$0');
  });

  it('keeps the cents of a price instead of rounding $49.90 up to $50', () => {
    expect(formatMoney(49.9, true)).toBe('$49.90');
    expect(formatMoney(50, true)).toBe('$50');
  });
});
