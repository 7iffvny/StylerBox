import { describe, expect, it } from 'vitest';
import { argmaxLabels, bottomLength, dropDoubtfulHat, joinSamePieces, litColor, colorsFromPieces, colorsOfShades, isShadeOf, itemKind, mainShades, matchLabel, nameOfShade, normalizeVec, regionsFromLabels, similarity, toModelInput } from './lookAlike';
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

describe('busy photos', () => {
  it('counts a shirt worn and one laid out beside it as two', () => {
    const grid = new Uint8Array(64 * 64);
    for (let y = 10; y < 40; y++) for (let x = 5; x < 25; x++) grid[y * 64 + x] = 4;
    for (let y = 10; y < 25; y++) for (let x = 45; x < 60; x++) grid[y * 64 + x] = 4;
    expect(regionsFromLabels(grid, 64, 64).map((r) => [r.kind, r.x0])).toEqual([['top', 5], ['top', 45]]);
  });

  it("doesn't take black hair for a hat when the model is barely surer", () => {
    // Two cells, three labels (background, hat, hair).
    const barely = [0, 0, 5, 5, 4, 4];
    const surely = [0, 0, 9, 9, 4, 4];
    expect([...dropDoubtfulHat(argmaxLabels(barely, 3, 2), barely)]).toEqual([2, 2]);
    expect([...dropDoubtfulHat(argmaxLabels(surely, 3, 2), surely)]).toEqual([1, 1]);
  });

  it('reads the lit side of a shirt, not its folds', () => {
    // Half in shadow, half lit: the swatch is the lit olive.
    const px = [...Array(50).fill([25, 25, 20]), ...Array(50).fill([90, 95, 65])].flat();
    expect(litColor(px)).toBe('#5A5F41');
  });

  it('calls olive olive in a dim room, and white jeans white', () => {
    expect(nameOfShade([52, 52, 40])).toBe('Olive');
    expect(nameOfShade([89, 86, 54])).toBe('Olive');
    expect(nameOfShade([213, 229, 232])).toBe('White');
  });

  const found = (over: Partial<FoundPiece>): FoundPiece => ({ kind: 'top', box: [0, 0, 1, 1], share: 0.1, color: 'Olive', hex: '#464739', look: normalizeVec([1, 0]), ...over });

  it('joins the same piece across the photos of a collage, but not the tee under it', () => {
    const joined = joinSamePieces([
      found({ share: 0.05, hex: '#59563A' }),
      found({ layer: 'over' }),
      found({ layer: 'under', color: 'White', hex: '#DDDBD8', share: 0.02 }),
      found({ kind: 'bottom', color: 'White', hex: '#D5E5E8', share: 0.03 }),
      found({ kind: 'bottom', color: 'Cream', hex: '#D9CDC1', share: 0.02, length: 'full' }),
    ]);
    expect(joined.map((p) => [p.kind, p.layer, p.color, p.length])).toEqual([
      ['top', 'over', 'Olive', undefined],
      ['top', 'under', 'White', undefined],
      ['bottom', undefined, 'White', 'full'],
    ]);
  });
});
