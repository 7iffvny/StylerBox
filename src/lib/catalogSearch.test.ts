import { describe, expect, it } from 'vitest';
import {
  buildSearchLinks,
  extractColorsFromText,
  guessCategoryAndSub,
  parsePrice,
} from './catalogSearch';

describe('guessCategoryAndSub', () => {
  it.each([
    ['Adidas Samba OG sneaker', 'shoes', 'Sneakers'],
    ['Chelsea boot in suede', 'shoes', 'Boots'],
    ['Satin maxi dress', 'dresses', 'Maxi Dress'],
    ['Wool blazer', 'outerwear', 'Blazer'],
    ['Denim jacket', 'outerwear', 'Denim Jacket'],
    ['Straight leg jeans', 'bottoms', 'Jeans'],
    ['Leather crossbody bag', 'accessories', 'Bag'],
    ['Cashmere crewneck sweater', 'tops', 'Sweater'],
    ['Something unknown', 'tops', 'T-Shirt'],
    ['Boxy Short Sleeve Tee - White', 'tops', 'T-Shirt'],
    ['Timeless Tee Women:Tops:Short-Sleeve', 'tops', 'T-Shirt'],
    ['Nylon running shorts', 'bottoms', 'Shorts'],
    ['Knit Zip Up Hoodie Hoodies', 'tops', 'Hoodie'],
    ['Coogi Zip Hoody', 'tops', 'Hoodie'],
    ['Quilted puffer jacket', 'outerwear', 'Puffer'],
  ])('reads "%s" as %s / %s', (text, category, subcategory) => {
    expect(guessCategoryAndSub(text)).toEqual({ category, subcategory });
  });
});

describe('extractColorsFromText', () => {
  it('finds up to two named colours as whole words', () => {
    expect(extractColorsFromText('Black and white striped tee')).toEqual(['Black', 'White']);
  });

  it('ignores colour names hidden inside other words', () => {
    expect(extractColorsFromText('Redwood hoodie')).toEqual([]);
  });
});

describe('parsePrice', () => {
  it.each([
    [49.6, 50],
    ['$1,299.00', 1299],
    ['USD 25', 25],
    ['free', undefined],
    [null, undefined],
    [Number.NaN, undefined],
  ])('parses %s as %s', (raw, expected) => {
    expect(parsePrice(raw)).toBe(expected);
  });
});

describe('buildSearchLinks', () => {
  it('always offers Google Shopping and Images', () => {
    const labels = buildSearchLinks('', 'linen shirt').map((l) => l.label);
    expect(labels).toEqual(['Google Shopping', 'Google Images']);
  });

  it('adds a brand site search for a known brand', () => {
    const links = buildSearchLinks('zara', 'linen shirt');
    expect(links[links.length - 1]).toEqual({
      label: 'Zara Site',
      url: 'https://www.google.com/search?q=site:zara.com+linen%20shirt',
    });
  });
});
