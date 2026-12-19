import { describe, expect, it } from 'vitest';
import { formatProductCodes, skuForSize } from './productCodes';

const variants = [
  { label: 'S', sku: '139696-1' },
  { label: 'M', sku: '139696-2' },
  { label: 'Black / L', sku: '139696-3' },
];

describe('skuForSize', () => {
  it('matches a size label, the last part of a colour/size label, and Uniqlo-style sizes', () => {
    expect(skuForSize(variants, 'm')).toBe('139696-2');
    expect(skuForSize(variants, 'L')).toBe('139696-3');
    expect(skuForSize(variants, 'MEN M')).toBe('139696-2');
  });

  it('returns nothing for unknown sizes or no variants', () => {
    expect(skuForSize(variants, 'XL')).toBeUndefined();
    expect(skuForSize([], 'M')).toBeUndefined();
    expect(skuForSize(variants, '  ')).toBeUndefined();
  });
});

describe('formatProductCodes', () => {
  it('joins whatever codes exist', () => {
    expect(formatProductCodes({ productCode: '482942', colorCode: '57' })).toBe('Product ID 482942 · Color 57');
    expect(formatProductCodes({})).toBeNull();
  });
});
