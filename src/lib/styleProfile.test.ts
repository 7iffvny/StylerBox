import { describe, expect, it } from 'vitest';
import type { InspirationPhoto } from '../types';
import {
  EMPTY_PROFILE,
  buildStyleProfile,
  colorsAreAuto,
  colorsFromFingerprint,
  describeTone,
  feedbackFromOutfit,
  outfitKey,
  pairKey,
  tasteInfluence,
  tasteScore,
  topColors,
  topPairs,
} from './styleProfile';
import { makeFingerprint, makeItem } from '../test/factories';

let n = 0;
function makePhoto(colors: string[], overrides: Partial<InspirationPhoto> = {}): InspirationPhoto {
  n += 1;
  return {
    id: `inspo_${n}`,
    imageDataUrl: 'data:image/jpeg;base64,AAAA',
    thumbnailDataUrl: '',
    fingerprint: makeFingerprint({ brightness: 0.7, saturation: 0.15 }),
    colors,
    createdAt: new Date(2026, 11, n).toISOString(),
    ...overrides,
  };
}

describe('colorsFromFingerprint', () => {
  it('names the main shades, most first, without repeats', () => {
    const fp = makeFingerprint({
      dominantColors: [
        { hex: '#23324D', weight: 0.5 },
        { hex: '#24334E', weight: 0.2 },
        { hex: '#ECE4D3', weight: 0.25 },
        { hex: '#FF0000', weight: 0.02 },
      ],
    });
    expect(colorsFromFingerprint(fp)).toEqual(['Navy', 'Cream']);
  });
});

describe('colorsAreAuto', () => {
  const fingerprint = makeFingerprint({
    dominantColors: [
      { hex: '#B0A0C8', weight: 0.4 },
      { hex: '#8F9299', weight: 0.3 },
    ],
  });

  it('lets a better read replace colours read automatically', () => {
    expect(colorsAreAuto(makePhoto(['Lavender'], { colorsSource: 'photo' }))).toBe(true);
    expect(colorsAreAuto(makePhoto(['Black'], { colorsSource: 'pieces' }))).toBe(true);
  });

  it("never replaces colours she fixed herself", () => {
    expect(colorsAreAuto(makePhoto(['Black'], { colorsSource: 'user' }))).toBe(false);
  });

  it('treats older photos as automatic only while their colours are still the whole-photo read', () => {
    expect(colorsAreAuto(makePhoto(['Gray', 'Lavender'], { fingerprint }))).toBe(true);
    expect(colorsAreAuto(makePhoto(['Gray', 'Lavender', 'Olive'], { fingerprint }))).toBe(false);
    expect(colorsAreAuto(makePhoto(['Lavender'], { fingerprint }))).toBe(false);
  });
});

describe('buildStyleProfile', () => {
  it('is empty with nothing to learn from', () => {
    expect(buildStyleProfile([], [])).toEqual(EMPTY_PROFILE);
    expect(tasteInfluence(EMPTY_PROFILE)).toBe(0);
  });

  it('learns favorite colors and combos from photos', () => {
    const profile = buildStyleProfile(
      [makePhoto(['Cream', 'Olive']), makePhoto(['Cream', 'Olive', 'Black']), makePhoto(['Navy'])],
      []
    );
    expect(topColors(profile)[0]).toBe('cream');
    expect(topPairs(profile)[0]).toEqual(['cream', 'olive']);
    expect(profile.signals).toBe(3);
    expect(describeTone(profile)).toEqual(['Light & airy', 'Muted, soft color']);
  });

  it('uses AI cues when a photo has them', () => {
    const profile = buildStyleProfile(
      [
        makePhoto(['Black'], {
          cues: {
            colors: ['Black', 'White'],
            patterns: ['striped'],
            silhouettes: ['wide-leg'],
            vibes: ['minimal'],
            keyPieces: ['blazer'],
          },
        }),
      ],
      []
    );
    expect(profile.vibes).toEqual(['minimal']);
    expect(profile.keyPieces).toEqual(['blazer']);
    expect(profile.patternWeights.striped).toBe(1);
    expect(profile.pairWeights[pairKey('black', 'white')]).toBeGreaterThan(0);
  });

  it('remembers skipped outfits and counts their combo against it', () => {
    const top = makeItem({ colors: ['Red'] });
    const bottom = makeItem({ category: 'bottoms', colors: ['Green'] });
    const profile = buildStyleProfile([], [feedbackFromOutfit([top, bottom], 'skipped')]);
    expect(profile.skippedKeys).toEqual([outfitKey([top, bottom])]);
    expect(profile.pairWeights[pairKey('red', 'green')]).toBeLessThan(0);
  });
});

describe('tasteScore', () => {
  const profile = buildStyleProfile(
    [makePhoto(['Cream', 'Olive']), makePhoto(['Cream', 'Olive']), makePhoto(['Olive', 'Cream'])],
    []
  );

  it('has no opinion without a profile', () => {
    expect(tasteScore([makeItem()], EMPTY_PROFILE)).toBe(0.5);
  });

  it('prefers outfits in the colors and combos from the photos', () => {
    const liked = [
      makeItem({ colors: ['Cream'], primaryHex: '#ECE4D3' }),
      makeItem({ category: 'bottoms', colors: ['Olive'], primaryHex: '#6B6B3A' }),
    ];
    const other = [
      makeItem({ colors: ['Red'], primaryHex: '#A93232' }),
      makeItem({ category: 'bottoms', colors: ['Lavender'], primaryHex: '#B0A0C8' }),
    ];
    expect(tasteScore(liked, profile)).toBeGreaterThan(tasteScore(other, profile));
    expect(tasteScore(liked, profile)).toBeGreaterThan(0.64);
  });
});

describe('hearted pieces', () => {
  it('learns colours from hearted pieces and ranks outfits that use them higher', () => {
    const olive = makeItem({ category: 'tops', colors: ['Olive'], favorite: true });
    const black = makeItem({ category: 'tops', colors: ['Black'] });
    const pants = makeItem({ category: 'bottoms', colors: ['Cream'] });
    const profile = buildStyleProfile([], [], [olive, black, pants]);
    expect(profile.signals).toBeGreaterThan(0);
    expect(profile.favoriteIds).toEqual([olive.id]);
    expect(profile.colorWeights.olive).toBeGreaterThan(0);
    expect(tasteScore([olive, pants], profile)).toBeGreaterThan(tasteScore([black, pants], profile));
  });

  it('learns nothing when no piece is hearted', () => {
    expect(buildStyleProfile([], [], [makeItem()])).toBe(EMPTY_PROFILE);
  });
});
