import { describe, expect, it } from 'vitest';
import { argmaxLabels, itemKind, matchLabel, normalizeVec, regionsFromLabels, showsPerson, similarity, toModelInput } from './lookAlike';

describe('regionsFromLabels', () => {
  // A 10 × 10 grid: a top (4) on rows 1-3, pants (6) on rows 4-7, shoes (9 and 10) on row 8.
  const grid = new Uint8Array(100);
  const paint = (label: number, y0: number, y1: number, x0: number, x1: number) => {
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) grid[y * 10 + x] = label;
  };
  paint(4, 1, 3, 2, 7);
  paint(6, 4, 7, 3, 6);
  paint(9, 8, 8, 2, 3);
  paint(10, 8, 8, 6, 7);
  paint(2, 0, 0, 4, 5); // hair, not a piece

  it('finds one region per kind of piece, with left and right shoes as one', () => {
    const regions = regionsFromLabels(grid, 10, 10);
    expect(regions.map((r) => r.kind)).toEqual(['top', 'bottom', 'shoes']);
    expect(regions[0]).toMatchObject({ x0: 2, y0: 1, x1: 7, y1: 3, share: 0.18 });
    expect(regions[2]).toMatchObject({ x0: 2, x1: 7, y0: 8, y1: 8 });
  });

  it('drops specks too small to be a piece', () => {
    const specks = new Uint8Array(10000);
    specks[5] = 4; // one pixel of "top"
    expect(regionsFromLabels(specks, 100, 100)).toEqual([]);
  });

  it('tells a photo with a person from a piece on its own', () => {
    expect(showsPerson(grid)).toBe(true);
    expect(showsPerson(new Uint8Array(100).fill(4))).toBe(false);
  });
});

describe('model helpers', () => {
  it('picks the best label at each point of [labels, area] output', () => {
    // Two labels, three points: label 1 wins at the middle point only.
    expect(Array.from(argmaxLabels([5, 1, 3, 0, 4, 2], 2, 3))).toEqual([0, 1, 0]);
  });

  it('normalises pixels channel by channel', () => {
    const out = toModelInput([255, 0, 128, 255], 1, [0.5, 0.5, 0.5], [0.5, 0.5, 0.5]);
    expect(Array.from(out).map((v) => Number(v.toFixed(2)))).toEqual([1, -1, 0]);
  });

  it('compares looks by direction, not size', () => {
    const a = normalizeVec([3, 4]);
    expect(similarity(a, normalizeVec([6, 8]))).toBeCloseTo(1);
    expect(similarity(a, normalizeVec([-4, 3]))).toBeCloseTo(0);
  });

  it('puts words to how alike two pieces are', () => {
    expect(matchLabel(0.93)).toBe('close');
    expect(matchLabel(0.83)).toBe('similar');
    expect(matchLabel(0.75)).toBe('loose');
    expect(matchLabel(0.6)).toBeNull();
  });

  it('knows what kind of piece a closet item is', () => {
    expect(itemKind({ category: 'outerwear', subcategory: 'Hoodie' })).toBe('top');
    expect(itemKind({ category: 'accessories', subcategory: 'Hat' })).toBe('hat');
    expect(itemKind({ category: 'accessories', subcategory: 'Necklace' })).toBeNull();
  });
});
