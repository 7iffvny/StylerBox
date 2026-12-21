import { describe, expect, it } from 'vitest';
import type { WardrobeItem } from '../types';
import { closetProblems, problemKey, repairCloset, repairName } from './closetCheck';

const item = (over: Partial<WardrobeItem> = {}): WardrobeItem =>
  ({
    id: 'a',
    name: 'Nike Sportswear Club Tank',
    category: 'tops',
    subcategory: 'Tank Top',
    colors: ['Blue'],
    fingerprint: { dominantColors: [{ hex: '#3C70C1', weight: 0.42 }, { hex: '#EBEBEB', weight: 0.32 }] },
    updatedAt: '2026-01-01',
    ...over,
  }) as WardrobeItem;

describe('repairName', () => {
  it.each([
    ['Member Orders. Nike.com Nike Sportswear Club T-Shirt', 'Nike Sportswear Club T-Shirt'],
    ['Nike Dunk Low Retro SizeM7/W8.5', 'Nike Dunk Low Retro'],
  ])('cuts the junk off %s', (name, fixed) => {
    expect(repairName(name)).toBe(fixed);
  });
  it('leaves good names, and names it cannot fix safely, alone', () => {
    expect(repairName('AE 24/7 Relaxed Open-Hem Pant')).toBeNull();
    expect(repairName('Item 0123-5570')).toBeNull();
  });
});

describe('closetProblems', () => {
  it('passes a piece that looks right', () => {
    expect(closetProblems(item())).toEqual([]);
  });
  it('marks a colour its photo contradicts, until she says it looks right', () => {
    const white = item({ colors: ['White'] });
    const problems = closetProblems(white);
    expect(problems.map((p) => p.field)).toEqual(['color']);
    expect(closetProblems({ ...white, lookedRight: problems.map(problemKey) })).toEqual([]);
  });
  it('marks a category the name contradicts', () => {
    expect(closetProblems(item({ name: 'AE Flex Lived-In Cargo Pant' })).map((p) => p.field)).toEqual(['category']);
  });
});

describe('repairCloset', () => {
  it('saves only the pieces it fixed', async () => {
    const saved: WardrobeItem[] = [];
    const n = await repairCloset([item(), item({ id: 'b', name: 'Member Orders. Nike.com Nike Club Tank' })], async (i) => {
      saved.push(i);
    });
    expect(n).toBe(1);
    expect(saved[0]).toMatchObject({ id: 'b', name: 'Nike Club Tank' });
  });
});
