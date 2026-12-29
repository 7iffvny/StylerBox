import { describe, expect, it } from 'vitest';
import { isFramed } from './framed';

describe('isFramed', () => {
  it('is true only when another page holds the app', () => {
    const own = {} as Window & typeof globalThis;
    expect(isFramed({ self: own, top: own })).toBe(false);
    expect(isFramed({ self: own, top: {} as Window })).toBe(true);
    expect(isFramed()).toBe(false);
  });
});
