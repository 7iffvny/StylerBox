import { describe, expect, it } from 'vitest';
import { findPanels, joinedParts, splitLayers } from './photoPanels';

type RGB = [number, number, number];

/** A picture painted cell by cell. */
function picture(w: number, h: number, at: (x: number, y: number) => RGB): Uint8ClampedArray {
  const out = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) out.set([...at(x, y), 255], (y * w + x) * 4);
  return out;
}

/** Something like a photo: soft waves of colour, with no straight edge in it. */
const scene = (seed: number) => (x: number, y: number): RGB => {
  const v = Math.sin((x + seed) / 17) * 40 + Math.cos((y * 1.3 + seed) / 13) * 40;
  return [seed + v, seed + v * 0.8, seed + v * 0.6];
};

describe('findPanels', () => {
  it('cuts a four-photo collage in a screenshot into its photos, without the black bars', () => {
    const shots = [scene(60), scene(190), scene(180), scene(70)];
    const rgba = picture(200, 400, (x, y) => (y < 60 || y >= 300 ? [0, 0, 0] : shots[(y < 180 ? 0 : 2) + (x < 100 ? 0 : 1)](x, y)));
    const panels = findPanels(rgba, 200, 400);
    expect(panels).toHaveLength(4);
    for (const p of panels) {
      expect(p.w).toBeGreaterThan(94);
      expect(p.w).toBeLessThan(102);
      expect(p.h).toBeGreaterThan(114);
      expect(p.h).toBeLessThan(122);
    }
  });

  it('leaves an ordinary photo whole', () => {
    expect(findPanels(picture(200, 300, scene(120)), 200, 300)).toEqual([{ x: 0, y: 0, w: 200, h: 300 }]);
  });
});

describe('splitLayers', () => {
  const [W, H] = [40, 40];
  const OLIVE: RGB = [70, 71, 57];
  const WHITE: RGB = [221, 219, 216];
  const split = (at: (x: number, y: number) => RGB) => {
    const inside = Array.from({ length: W * H }, (_, i) => i % W >= 5 && i % W < 35 && i >= 5 * W && i < 35 * W);
    return splitLayers(joinedParts(inside, W, H)[0], (c) => at(c % W, Math.floor(c / W)), W, H);
  };

  it('finds the white tank under an open olive shirt', () => {
    const layers = split((x) => (x >= 15 && x < 25 ? WHITE : OLIVE))!;
    expect(layers.under).toHaveLength(300);
    expect(layers.over).toHaveLength(600);
  });

  it('finds a dark tee under an open white shirt', () => {
    expect(split((x) => (x >= 12 && x < 28 ? OLIVE : WHITE))?.under).toHaveLength(480);
  });

  it('keeps one top whole: a print on the chest, stripes, or one side in the light', () => {
    expect(split((x, y) => (x >= 15 && x < 25 && y >= 12 && y < 20 ? WHITE : OLIVE))).toBeNull();
    expect(split((_, y) => (y % 6 < 3 ? WHITE : OLIVE))).toBeNull();
    expect(split((x) => (x < 20 ? WHITE : OLIVE))).toBeNull();
    expect(split((x) => (x >= 15 && x < 25 ? [110, 112, 88] : OLIVE))).toBeNull();
  });
});
