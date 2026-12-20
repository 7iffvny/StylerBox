import type { DayWeather, VisualFingerprint, WardrobeItem } from '../types';

export function makeFingerprint(overrides: Partial<VisualFingerprint> = {}): VisualFingerprint {
  return {
    dominantColors: [{ hex: '#1f2a44', weight: 1 }],
    colorHistogram: Array.from({ length: 48 }, (_, i) => (i === 5 ? 1 : 0)),
    dHash: '0000000000000000',
    aspectRatio: 1,
    brightness: 0.4,
    saturation: 0.3,
    edgeDensity: 0.1,
    ...overrides,
  };
}

let counter = 0;

export function makeItem(overrides: Partial<WardrobeItem> = {}): WardrobeItem {
  counter += 1;
  const now = new Date(2026, 0, counter).toISOString();
  return {
    id: `item_test_${counter}`,
    name: `Test item ${counter}`,
    category: 'tops',
    subcategory: 'T-Shirt',
    colors: ['White'],
    primaryHex: '#ffffff',
    pattern: 'solid',
    seasons: ['spring', 'summer', 'fall', 'winter'],
    occasions: ['casual'],
    imageDataUrl: '',
    thumbnailDataUrl: '',
    fingerprint: makeFingerprint(),
    favorite: false,
    wearCount: 0,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

export function makeDay(overrides: Partial<DayWeather> = {}): DayWeather {
  return {
    date: '2026-12-20',
    tempMax: 18,
    tempMin: 10,
    feelsMax: 18,
    feelsMin: 10,
    rainChance: 10,
    precipMm: 0,
    windMax: 10,
    code: 1,
    ...overrides,
  };
}
