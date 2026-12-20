import { beforeEach, describe, expect, it } from 'vitest';
import { makeItem } from '../test/factories';
import {
  NO_BRAND,
  brandKey,
  brandOptions,
  cleanBrand,
  loadBrandFilter,
  matchesBrand,
  saveBrandFilter,
  unbrandedCount,
} from './brands';

describe('brands', () => {
  beforeEach(() => sessionStorage.clear());

  it('cleans and keys brands ignoring case and extra spaces', () => {
    expect(cleanBrand('  Carhartt   WIP ')).toBe('Carhartt WIP');
    expect(brandKey('UNIQLO')).toBe(brandKey(' uniqlo  '));
    expect(brandKey(undefined)).toBe('');
  });

  it('lists only owned brands with counts, merging spellings', () => {
    const items = [
      makeItem({ brand: 'Uniqlo' }),
      makeItem({ brand: 'UNIQLO' }),
      makeItem({ brand: ' Uniqlo ' }),
      makeItem({ brand: 'aritzia' }),
      makeItem({ brand: '' }),
      makeItem({}),
    ];
    expect(brandOptions(items)).toEqual([
      { key: 'aritzia', label: 'aritzia', count: 1 },
      { key: 'uniqlo', label: 'Uniqlo', count: 3 },
    ]);
    expect(unbrandedCount(items)).toBe(2);
  });

  it('matches the filter', () => {
    const u = makeItem({ brand: 'UNIQLO ' });
    const none = makeItem({ brand: '  ' });
    expect(matchesBrand(u, 'all')).toBe(true);
    expect(matchesBrand(u, 'uniqlo')).toBe(true);
    expect(matchesBrand(u, 'zara')).toBe(false);
    expect(matchesBrand(none, NO_BRAND)).toBe(true);
    expect(matchesBrand(u, NO_BRAND)).toBe(false);
  });

  it('remembers the choice for the session', () => {
    expect(loadBrandFilter()).toBe('all');
    saveBrandFilter('uniqlo');
    expect(loadBrandFilter()).toBe('uniqlo');
    saveBrandFilter('all');
    expect(loadBrandFilter()).toBe('all');
  });
});
