import { describe, expect, it } from 'vitest';
import { alphaBounds, loadAutoClean, maskToAlpha, saveAutoClean, toModelInput } from './backgroundRemoval';

describe('toModelInput', () => {
  it('lays pixels out as normalised red, green and blue planes', () => {
    // 2x2: white, black, red, mid-grey
    const rgba = new Uint8ClampedArray([255, 255, 255, 255, 0, 0, 0, 255, 255, 0, 0, 255, 128, 128, 128, 255]);
    const out = toModelInput(rgba, 2);
    expect(out).toHaveLength(12);
    // White pixel, red plane: (1 - 0.485) / 0.229
    expect(out[0]).toBeCloseTo((1 - 0.485) / 0.229, 4);
    // Black pixel, green plane
    expect(out[4 + 1]).toBeCloseTo((0 - 0.456) / 0.224, 4);
    // Red pixel: full red, no blue
    expect(out[2]).toBeCloseTo((1 - 0.485) / 0.229, 4);
    expect(out[8 + 2]).toBeCloseTo((0 - 0.406) / 0.225, 4);
  });
});

describe('maskToAlpha', () => {
  it('stretches the mask and firms up near-solid and near-empty parts', () => {
    const alpha = maskToAlpha([0.2, 0.25, 0.6, 1.0, 0.95]);
    expect(alpha[0]).toBe(0);
    expect(alpha[1]).toBe(0);
    expect(alpha[3]).toBe(255);
    expect(alpha[4]).toBe(255);
    expect(alpha[2]).toBeGreaterThan(80);
    expect(alpha[2]).toBeLessThan(200);
  });

  it('copes with a flat mask', () => {
    expect(Array.from(maskToAlpha([0.5, 0.5]))).toEqual([0, 0]);
  });
});

describe('alphaBounds', () => {
  it('finds the box around the kept part', () => {
    const w = 5;
    const h = 4;
    const alpha = new Uint8ClampedArray(w * h);
    alpha[1 * w + 1] = 255;
    alpha[2 * w + 3] = 200;
    expect(alphaBounds(alpha, w, h)).toEqual({ x: 1, y: 1, w: 3, h: 2 });
  });

  it('returns null when nothing is kept', () => {
    expect(alphaBounds(new Uint8ClampedArray(9), 3, 3)).toBeNull();
  });
});

describe('auto clean setting', () => {
  it('is off until turned on, and remembers the choice', () => {
    localStorage.removeItem('stylerbox_auto_clean_photos');
    expect(loadAutoClean()).toBe(false);
    saveAutoClean(true);
    expect(loadAutoClean()).toBe(true);
    saveAutoClean(false);
    expect(loadAutoClean()).toBe(false);
  });
});
