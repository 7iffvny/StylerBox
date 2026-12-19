import { describe, expect, it } from 'vitest';
import type { WardrobeItem } from '../types';
import { findOwnedMatch } from './orderMatch';

const item = (over: Partial<WardrobeItem>) => ({ id: 'a', name: 'Cargo Shorts', ...over }) as WardrobeItem;

describe('findOwnedMatch', () => {
  const owned = [item({ id: '1', productCode: 'E482942-000', colorCode: '57' }), item({ id: '2', productCode: '481582' })];

  it('matches the same product and colour', () => {
    expect(findOwnedMatch(owned, { productCode: '482942', colorCode: '57' })?.id).toBe('1');
  });

  it("doesn't match another colour of the same product", () => {
    expect(findOwnedMatch(owned, { productCode: '482942', colorCode: '69' })).toBeUndefined();
  });

  it('matches when the saved piece has no colour code', () => {
    expect(findOwnedMatch(owned, { productCode: '481582', colorCode: '57' })?.id).toBe('2');
  });

  it('needs a product ID', () => {
    expect(findOwnedMatch(owned, {})).toBeUndefined();
  });
});
