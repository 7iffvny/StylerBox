import { describe, expect, it } from 'vitest';
import { makeItem } from '../test/factories';
import { matchesSearch, readDescription } from './searchWords';

const cargo = makeItem({ name: 'AE Flex Cargo Pant', brand: 'American Eagle', category: 'bottoms', subcategory: 'Trousers', colors: ['Olive'] });
const blackTee = makeItem({ name: 'AIRism Cotton', brand: 'Uniqlo', subcategory: 'T-Shirt', colors: ['Black'], productCode: '465186' });
const tank = makeItem({ name: 'Ribbed Tank Top', subcategory: 'Tank Top', colors: ['White'] });
const closet = [cargo, blackTee, tank];
const found = (q: string) => closet.filter((i) => matchesSearch(i, q));

describe('matchesSearch', () => {
  it('finds a piece by words that are not next to each other, in any order', () => {
    expect(found('olive cargo')).toEqual([cargo]);
    expect(found('cargo pants olive')).toEqual([cargo]);
    expect(found('uniqlo black')).toEqual([blackTee]);
  });

  it('knows other words for a kind of piece', () => {
    for (const q of ['black tee', 'black t-shirt', 'tshirts', 'T Shirt black']) expect(found(q)).toEqual([blackTee]);
  });

  it('reads a color as a color: "tan" is not the start of "tank", and olive is a green', () => {
    expect(found('tan')).toEqual([]);
    expect(found('green pants')).toEqual([cargo]);
  });

  it('works while a word is still being typed, and by code', () => {
    expect(found('carg')).toEqual([cargo]);
    expect(found('5186')).toEqual([blackTee]);
    expect(found('  ')).toEqual(closet);
    expect(found('red tee')).toEqual([]);
  });
});

describe('readDescription', () => {
  it('takes colors and kinds out of a question', () => {
    const { colors, words } = readDescription('Do I already own a light blue Nike hoodie?');
    expect(colors).toEqual(['light blue']);
    expect(words).toEqual(['nike']);
  });
});
