import { describe, expect, it } from 'vitest';
import {
  compareFingerprints,
  computeVisualMatches,
  findNearestColorName,
  getColorHexByName,
} from './vision';
import { makeFingerprint, makeItem } from '../test/factories';

describe('findNearestColorName', () => {
  it('matches an exact palette colour', () => {
    expect(findNearestColorName('#1F1F21').name).toBe('Black');
  });

  it('snaps a close shade to the nearest named colour', () => {
    expect(findNearestColorName('#FFFFFF').name).toBe('White');
  });
});

describe('getColorHexByName', () => {
  it('is case-insensitive and falls back to grey', () => {
    expect(getColorHexByName('navy')).toBe('#23324D');
    expect(getColorHexByName('not a colour')).toBe('#8F9299');
  });
});

describe('compareFingerprints', () => {
  it('scores identical photos as a perfect match', () => {
    const fp = makeFingerprint();
    expect(compareFingerprints(fp, fp).total).toBeCloseTo(1, 5);
  });

  it('scores very different photos lower', () => {
    const a = makeFingerprint();
    const b = makeFingerprint({
      dominantColors: [{ hex: '#f2c94c', weight: 1 }],
      colorHistogram: Array.from({ length: 48 }, (_, i) => (i === 40 ? 1 : 0)),
      dHash: 'ffffffffffffffff',
      brightness: 0.9,
      edgeDensity: 0.6,
    });
    const { total } = compareFingerprints(a, b);
    expect(total).toBeLessThan(0.5);
  });
});

describe('computeVisualMatches', () => {
  it('says no when the wardrobe is empty', () => {
    const result = computeVisualMatches(null, 'white tee', []);
    expect(result.verdict).toBe('no');
    expect(result.matches).toEqual([]);
  });

  it('flags a photo of something already owned', () => {
    const fp = makeFingerprint();
    const owned = makeItem({ name: 'Navy crewneck', fingerprint: fp });

    const result = computeVisualMatches(fp, '', [owned]);

    expect(result.verdict).toBe('yes');
    expect(result.matches[0].item.id).toBe(owned.id);
  });
});
