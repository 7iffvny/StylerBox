import { describe, expect, it } from 'vitest';
import { makeItem } from '../test/factories';
import { checkOwned } from './ownedCheck';

const hoodie = makeItem({ name: 'Club Fleece', subcategory: 'Hoodie', colors: ['Black'] });
const redTee = makeItem({ name: 'Jordan Air', subcategory: 'T-Shirt', colors: ['Red'] });
const tees = [1, 2].map((n) => makeItem({ name: `Essential ${n}`, subcategory: 'T-Shirt', colors: ['Black'] }));
const closet = [redTee, hoodie, ...tees];
const ask = (text: string) => checkOwned(closet, { photo: null, text });
const alike = (scores: Array<[string, number]>, text = '') => checkOwned(closet, { photo: new Map(scores), text });

describe('checkOwned by words', () => {
  it('says no when the wardrobe is empty', () => {
    expect(checkOwned([], { photo: null, text: 'white tee' }).verdict).toBe('no');
  });

  it('does not call a black hoodie a red hoodie', () => {
    const answer = ask('red hoodie');
    expect(answer.verdict).toBe('no');
    expect(answer.explanation).toContain('none in red');
    expect(answer.matches[0].item).toBe(hoodie);
  });

  it('says no to a color the app has no name for', () => {
    expect(ask('purple hoodie').verdict).toBe('no');
  });

  it('says yes to what is there, and how many fit', () => {
    const answer = ask('black tee');
    expect(answer.verdict).toBe('yes');
    expect(answer.explanation).toMatch(/^2 pieces/);
  });

  it('says maybe when only some of the words fit', () => {
    expect(ask('black graphic tee').verdict).toBe('maybe');
  });

  it('keeps to the category picked', () => {
    expect(checkOwned(closet, { photo: null, text: 'black hoodie', category: 'bottoms' }).verdict).toBe('no');
  });
});

describe('checkOwned by photo', () => {
  it('goes by how alike the photos are', () => {
    expect(alike([[hoodie.id, 96]]).verdict).toBe('yes');
    expect(alike([[hoodie.id, 60]]).verdict).toBe('maybe');
    expect(alike([[hoodie.id, 40]]).verdict).toBe('no');
  });

  it('never says yes from words when the photo looks different', () => {
    expect(alike([[tees[0].id, 20]], 'black tee').verdict).toBe('maybe');
  });

  it('doubts a matching photo when the words say another color', () => {
    expect(alike([[hoodie.id, 96]], 'red hoodie').verdict).toBe('maybe');
  });
});
