import { describe, expect, it } from 'vitest';
import {
  rowBackdrops,
  findTrimBox,
  compareFingerprints,
  computeVisualMatches,
  findNearestColorName,
  getColorHexByName,
  percentArticle,
} from './vision';
import { makeFingerprint, makeItem } from '../test/factories';

describe('percentArticle', () => {
  it('says "an 84% match", not "a 84% match"', () => {
    expect([8, 11, 18, 80, 84, 89].map(percentArticle)).toEqual(['an', 'an', 'an', 'an', 'an', 'an']);
    expect([1, 7, 59, 68, 90, 100].map(percentArticle)).toEqual(['a', 'a', 'a', 'a', 'a', 'a']);
  });
});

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

describe('findTrimBox', () => {
  /** A w*h RGBA image filled by a colour function. */
  const image = (w: number, h: number, colour: (x: number, y: number) => number[]) => {
    const data = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const [r, g, b] = colour(x, y);
        data.set([r, g, b, 255], (y * w + x) * 4);
      }
    }
    return data;
  };
  const WHITE = [255, 255, 255];
  const GRAY = [235, 235, 238];
  const SHIRT = [120, 170, 230];

  it('trims a white strip on the right and bottom of a photo cropped from a screenshot', () => {
    const data = image(100, 120, (x, y) => {
      if (x >= 90 || y >= 110) return WHITE;
      if (x > 30 && x < 60 && y > 20 && y < 80) return SHIRT;
      return GRAY;
    });
    expect(findTrimBox(data, 100, 120)).toEqual({ x: 0, y: 0, w: 90, h: 110 });
  });

  it('trims a lighter frame all the way round', () => {
    const data = image(100, 100, (x, y) => {
      if (x < 6 || x >= 94 || y < 6 || y >= 94) return WHITE;
      if (x > 40 && x < 60 && y > 30 && y < 70) return SHIRT;
      return GRAY;
    });
    expect(findTrimBox(data, 100, 100)).toEqual({ x: 6, y: 6, w: 88, h: 88 });
  });

  it("leaves a product photo's plain backdrop alone", () => {
    const data = image(100, 100, (x, y) => (x > 30 && x < 70 && y > 20 && y < 90 ? SHIRT : WHITE));
    expect(findTrimBox(data, 100, 100)).toBeNull();
  });

  it('leaves a photo that fills the frame alone', () => {
    const data = image(60, 60, (x, y) => [(x * 4) % 255, (y * 4) % 255, 90]);
    expect(findTrimBox(data, 60, 60)).toBeNull();
  });
});

describe('findTrimBox with real-world noise', () => {
  const image = (w: number, h: number, colour: (x: number, y: number) => number[]) => {
    const data = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const [r, g, b] = colour(x, y);
        data.set([r, g, b, 255], (y * w + x) * 4);
      }
    }
    return data;
  };

  it('trims a white page band even with a divider line and specks of text in it', () => {
    // A gray product photo flush top-left, white page to the right and below, as when an
    // order screenshot crop runs past the photo.
    const data = image(200, 220, (x, y) => {
      if (y === 200) return [225, 225, 225]; // divider under the photo
      if (x >= 180 && y >= 30 && y < 34 && x % 3 === 0) return [40, 40, 40]; // text bits
      if (x >= 180 || y >= 190) return [254, 254, 253];
      if (x > 60 && x < 120 && y > 30 && y < 160) return [30, 30, 30]; // black bag
      return [234, 234, 237];
    });
    expect(findTrimBox(data, 200, 220)).toEqual({ x: 0, y: 0, w: 180, h: 190 });
  });

  it('trims near-white bands like #fafafa', () => {
    const data = image(100, 100, (x, y) => {
      if (x >= 90 || y >= 92) return [250, 250, 250];
      if (x > 30 && x < 60 && y > 20 && y < 70) return [120, 140, 90];
      return [236, 236, 238];
    });
    expect(findTrimBox(data, 100, 100)).toEqual({ x: 0, y: 0, w: 90, h: 92 });
  });
  it('trims a tall white page band under a garment that runs to the bottom of the photo', () => {
    // Like an order screenshot crop: the photo's bottom rows are half dark trousers, half
    // gray backdrop, then a deep white band, plus a white band down the right.
    const data = image(100, 140, (x, y) => {
      if (x >= 92 || y >= 100) return [255, 255, 255];
      if (x > 25 && x < 70 && y > 10) return [25, 25, 26]; // model, to the photo's bottom
      return [231, 231, 233];
    });
    expect(findTrimBox(data, 100, 140)).toEqual({ x: 0, y: 0, w: 92, h: 100 });
  });

  it('leaves a product on a white backdrop alone', () => {
    const data = image(120, 160, (x, y) => {
      const dx = (x - 60) / 40;
      const dy = (y - 82) / 58;
      return dx * dx + dy * dy <= 1 ? [40, 40, 40] : [255, 255, 255];
    });
    expect(findTrimBox(data, 120, 160)).toBeNull();
  });
});

describe('rowBackdrops', () => {
  it("follows a studio backdrop that shades from dark to light, so it's left out of the palette", () => {
    const size = 16;
    const data = new Uint8ClampedArray(size * size * 4);
    for (let y = 0; y < size; y++)
      for (let x = 0; x < size; x++) {
        const grey = 170 + y * 2; // darker at the top
        const shoe = y > 6 && y < 10 && x > 3 && x < 12;
        data.set(shoe ? [180, 20, 30, 255] : [grey, grey, grey, 255], (y * size + x) * 4);
      }
    const rows = rowBackdrops(data, size);
    expect(rows[0]).toEqual([170, 170, 170]);
    expect(rows[15]).toEqual([200, 200, 200]);
    // A row where the piece runs to one edge has no backdrop of its own.
    for (let x = 0; x < 6; x++) data.set([180, 20, 30, 255], (3 * size + x) * 4);
    expect(rowBackdrops(data, size)[3]).toBeNull();
  });
});
