import { describe, expect, it } from 'vitest';
import {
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
    ['YPB neoKNIT MAX Popover', 'tops', 'Hoodie'],
    ['Relaxed Button-Up Shirt', 'tops', 'Button-Down'],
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

describe('guessCategoryAndSub with shoe brands and fabrics', () => {
  it('treats shoe brand words as shoes only when no garment is named', () => {
    expect(guessCategoryAndSub('Jordan Air T-Shirt').category).toBe('tops');
    expect(guessCategoryAndSub('Nike Dunk Low Retro').category).toBe('shoes');
    expect(guessCategoryAndSub('Air Jordan 1 Retro High OG').category).toBe('shoes');
  });

  it("doesn't take fleece or bootcut for a jacket or boots", () => {
    expect(guessCategoryAndSub('Swoosh Dri-FIT Fleece Fitness Joggers').subcategory).toBe('Sweatpants');
    expect(guessCategoryAndSub('Polar Fleece').category).toBe('outerwear');
    expect(guessCategoryAndSub('Bootcut Jeans').subcategory).toBe('Jeans');
  });
});

describe('guessCategoryAndSub: names that misled it', () => {
  it("doesn't take the 'ring' in Spring Green for jewelry", () => {
    expect(guessCategoryAndSub('Nike Sportswear Club Tank Spring Green')).toEqual({ category: 'tops', subcategory: 'Tank Top' });
    expect(guessCategoryAndSub('Gold Ring').subcategory).toBe('Jewelry');
  });
  it('knows a sports bra, by name or by its support', () => {
    expect(guessCategoryAndSub('Nike Swoosh Medium-Support')).toEqual({ category: 'tops', subcategory: 'Sports Bra' });
    expect(guessCategoryAndSub("Women's Sports Bra")).toEqual({ category: 'tops', subcategory: 'Sports Bra' });
  });
});
