import { describe, expect, it } from 'vitest';
import type { WardrobeItem } from '../types';
import {
  canReguessSeasons,
  guessSeasons,
  itemsNeedingSeasonGuess,
  outfitSeasons,
  withGuessedSeasons,
} from './seasons';

const item = (over: Partial<WardrobeItem>): WardrobeItem =>
  ({
    id: 'i',
    name: 'Thing',
    category: 'tops',
    subcategory: 'T-Shirt',
    colors: ['White'],
    primaryHex: '#fff',
    pattern: 'solid',
    seasons: ['spring', 'fall'],
    occasions: ['casual'],
    imageDataUrl: '',
    thumbnailDataUrl: '',
    fingerprint: {} as WardrobeItem['fingerprint'],
    favorite: false,
    wearCount: 0,
    createdAt: '',
    updatedAt: '',
    ...over,
  }) as WardrobeItem;

describe('guessSeasons', () => {
  it.each([
    ['bottoms', 'Shorts', 'Denim Shorts', ['spring', 'summer']],
    ['tops', 'Tank Top', 'Ribbed Tank', ['spring', 'summer']],
    ['shoes', 'Sandals', 'Leather Sandals', ['spring', 'summer']],
    ['tops', 'Button-Down', 'Linen Shirt', ['spring', 'summer']],
    ['outerwear', 'Puffer', 'Black Puffer', ['fall', 'winter']],
    ['outerwear', 'Coat', 'Camel Wool Coat', ['fall', 'winter']],
    ['shoes', 'Boots', 'Chelsea Boots', ['fall', 'winter']],
    ['tops', 'Sweater', 'Cashmere Crewneck', ['fall', 'winter']],
    ['outerwear', 'Trench Coat', 'Classic Trench Coat', ['spring', 'fall']],
    ['tops', 'Cardigan', 'Cotton Cardigan', ['spring', 'fall', 'winter']],
    ['tops', 'T-Shirt', 'White Tee', ['spring', 'summer', 'fall', 'winter']],
    ['bottoms', 'Jeans', 'Straight Jeans', ['spring', 'summer', 'fall', 'winter']],
  ] as const)('%s / %s / %s', (category, subcategory, name, expected) => {
    expect(guessSeasons({ category, subcategory, name })).toEqual(expected);
  });

  it('does not read button-down as down or bootcut as boots', () => {
    expect(guessSeasons({ category: 'tops', subcategory: 'Button-Down', name: 'Oxford Button-Down' })).toHaveLength(4);
    expect(guessSeasons({ category: 'bottoms', subcategory: 'Jeans', name: 'Bootcut Jeans' })).toHaveLength(4);
    expect(guessSeasons({ category: 'bottoms', subcategory: 'Jeans', name: 'Boot Cut Jeans' })).toHaveLength(4);
  });

  it('lets fabric in the name beat the type', () => {
    expect(guessSeasons({ category: 'bottoms', subcategory: 'Trousers', name: 'Linen Trousers' })).toEqual(['spring', 'summer']);
    expect(guessSeasons({ category: 'outerwear', subcategory: 'Vest', name: 'Ultra Light Down Vest' })).toEqual(['fall', 'winter']);
  });
});

describe('re-guessing', () => {
  it('only touches guessed items or ones with the old default', () => {
    expect(canReguessSeasons(item({}))).toBe(true);
    expect(canReguessSeasons(item({ seasons: ['summer'] }))).toBe(false);
    expect(canReguessSeasons(item({ seasonsSource: 'manual' }))).toBe(false);
    expect(canReguessSeasons(item({ seasonsSource: 'ai' }))).toBe(false);
    expect(canReguessSeasons(item({ seasons: ['summer'], seasonsSource: 'auto' }))).toBe(true);
  });

  it('lists only items whose seasons would change', () => {
    const shorts = item({ id: 'a', subcategory: 'Shorts', name: 'Shorts', category: 'bottoms' });
    const trench = item({ id: 'b', category: 'outerwear', subcategory: 'Trench Coat', name: 'Trench' });
    const mine = item({ id: 'c', subcategory: 'Shorts', name: 'Shorts', seasonsSource: 'manual' });
    expect(itemsNeedingSeasonGuess([shorts, trench, mine]).map((i) => i.id)).toEqual(['a']);
    expect(withGuessedSeasons(shorts)).toMatchObject({ seasons: ['spring', 'summer'], seasonsSource: 'auto' });
  });
});

describe('outfitSeasons', () => {
  it('uses seasons all pieces share, then most, then any', () => {
    expect(outfitSeasons([{ seasons: ['spring', 'summer'] }, { seasons: ['spring', 'summer', 'fall', 'winter'] }])).toEqual(['spring', 'summer']);
    expect(outfitSeasons([{ seasons: ['summer'] }, { seasons: ['summer', 'fall'] }, { seasons: ['fall'] }])).toEqual(['summer', 'fall']);
    expect(outfitSeasons([{ seasons: ['summer'] }, { seasons: ['winter'] }, { seasons: ['fall'] }])).toEqual(['summer', 'fall', 'winter']);
  });
});
