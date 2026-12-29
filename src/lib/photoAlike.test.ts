import { describe, expect, it } from 'vitest';
import { gridScore, gridViews } from './photoAlike';

/** A 16 × 16 photo: a garment of one colour in the middle of a white one. */
const photo = (rgb: number[], half: number, light = 0) => {
  const grid = new Float32Array(16 * 16 * 3);
  for (let i = 0; i < 256; i++) {
    const inside = Math.abs((i % 16) - 7.5) < half && Math.abs(Math.floor(i / 16) - 7.5) < half + 1;
    for (let k = 0; k < 3; k++) grid[i * 3 + k] = Math.min(255, (inside ? rgb[k] : 235) + light);
  }
  return grid;
};
const score = (a: Float32Array, b: Float32Array) => gridScore(gridViews(a), b);

describe('gridScore', () => {
  const olive = photo([93, 102, 68], 4);

  it('knows the same photo again, brighter too', () => {
    expect(score(olive, olive)).toBe(100);
    expect(score(photo([93, 102, 68], 4, 18), olive)).toBeGreaterThan(90);
  });

  it('tells another color or another shape apart', () => {
    expect(score(photo([200, 60, 60], 4), olive)).toBeLessThan(50);
    expect(score(photo([93, 102, 68], 7), olive)).toBeLessThan(50);
  });
});
