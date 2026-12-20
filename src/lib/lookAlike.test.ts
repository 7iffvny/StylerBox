import { describe, expect, it } from 'vitest';
import { argmaxLabels, bottomLength, colorsFromPieces, colorsOfShades, isShadeOf, itemKind, mainShades, matchLabel, nameOfShade, normalizeVec, regionsFromLabels, showsPerson, similarity, toModelInput } from './lookAlike';
import { NAMED_COLORS } from './constants';
import type { FoundPiece } from './lookAlike';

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

describe('piece colours', () => {
  /** Flat r, g, b pixels: `count` of each colour. */
  const pixels = (...groups: Array<[number, [number, number, number]]>) =>
    groups.flatMap(([count, rgb]) => Array.from({ length: count }, () => rgb).flat());

  it('names a black shirt over a white tee as both, not grey', () => {
    const shades = mainShades(pixels([600, [30, 30, 32]], [400, [240, 240, 236]]));
    const { colors, hex } = colorsOfShades(shades);
    expect(colors).toEqual(['Black', 'White']);
    expect(hex).toBe('#1E1E20');
  });

  it('keeps light jeans light blue through their shadows and highlights', () => {
    const shades = mainShades(
      pixels([500, [152, 180, 212]], [250, [118, 140, 168]], [80, [210, 222, 236]], [40, [60, 70, 85]])
    );
    expect(colorsOfShades(shades).colors[0]).toBe('Light Blue');
  });

  it('does not name a small second shade', () => {
    // Khaki cargos with dark pocket seams and a black belt.
    const shades = mainShades(pixels([800, [150, 128, 95]], [120, [40, 36, 30]], [60, [190, 170, 135]]));
    expect(colorsOfShades(shades).colors).toEqual(['Tan']);
  });

  it("doesn't name the shaded side of a piece as a second colour", () => {
    // White sneakers: half in light, a third in shade.
    const shades = mainShades(pixels([480, [241, 240, 238]], [370, [200, 200, 199]], [70, [160, 159, 156]]));
    expect(colorsOfShades(shades).colors).toEqual(['White']);
    expect(isShadeOf('White', 'Gray')).toBe(true);
    expect(isShadeOf('Black', 'White')).toBe(false);
    expect(isShadeOf('Light Blue', 'Denim')).toBe(true);
    expect(isShadeOf('Tan', 'Navy')).toBe(false);
  });

  it('copes with no pixels', () => {
    expect(mainShades([])).toEqual([]);
    expect(colorsOfShades([])).toEqual({ colors: [], hex: '#8F9299' });
  });

  it("reads a photo's colours from its pieces, biggest first, and never more than four", () => {
    const piece = (share: number, colors: string[]): FoundPiece => ({
      kind: 'top',
      box: [0, 0, 1, 1],
      share,
      color: colors[0],
      hex: '#000000',
      colors,
      look: new Float32Array(),
    });
    expect(
      colorsFromPieces([
        { ...piece(0.08, ['White']), kind: 'shoes' },
        piece(0.2, ['Black', 'White']),
        { ...piece(0.25, ['Light Blue']), kind: 'bottom' },
      ])
    ).toEqual(['Light Blue', 'Black', 'White']);
    // Pieces read before colours were kept fall back to their one colour.
    expect(colorsFromPieces([{ ...piece(0.2, []), colors: undefined, color: 'Olive' }])).toEqual(['Olive']);
  });
});

describe('nameOfShade', () => {
  it('names the shades read off real outfit photos the way a person would', () => {
    // Pale washed jeans, lit and in shadow.
    expect(nameOfShade([124, 131, 140])).toBe('Light Blue');
    expect(nameOfShade([160, 168, 177])).toBe('Light Blue');
    // Khaki cargos in a dim room.
    expect(nameOfShade([122, 105, 89])).toBe('Tan');
    expect(nameOfShade([107, 91, 77])).toBe('Tan');
    // A black bag and a black sweater with light on them.
    expect(nameOfShade([59, 56, 59])).toBe('Black');
    expect(nameOfShade([28, 25, 31])).toBe('Black');
  });

  it("gives each of the app's own swatches its own name", () => {
    for (const c of NAMED_COLORS) {
      const rgb = [1, 3, 5].map((i) => parseInt(c.hex.slice(i, i + 2), 16));
      expect(nameOfShade(rgb), c.name).toBe(c.name);
    }
  });
});

describe('bottomLength', () => {
  /** A 20 x 20 label grid: bottoms (6) from row y0 to y1 across columns 6-13, legs (12) below them to `legsTo`. */
  const grid = (y0: number, y1: number, legsTo: number) => {
    const g = new Uint8Array(400);
    for (let y = 0; y < 20; y++) {
      for (let x = 6; x <= 13; x++) {
        if (y >= y0 && y <= y1) g[y * 20 + x] = 6;
        else if (y > y1 && y <= legsTo) g[y * 20 + x] = 12;
      }
    }
    return g;
  };
  const region = (y0: number, y1: number) => ({ kind: 'bottom' as const, x0: 6, y0, x1: 13, y1, share: 0.1 });

  it('reads bare leg below the bottoms as shorts', () => {
    expect(bottomLength(grid(8, 11, 17), 20, 20, region(8, 11))).toBe('short');
  });

  it('reads bottoms down to the ankle as full length', () => {
    expect(bottomLength(grid(8, 17, 17), 20, 20, region(8, 17))).toBe('full');
  });

  it("can't tell when the photo cuts the bottoms off", () => {
    expect(bottomLength(grid(8, 19, 19), 20, 20, region(8, 19))).toBeUndefined();
  });
});
