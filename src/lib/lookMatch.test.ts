import { describe, expect, it } from 'vitest';
import { makeItem } from '../test/factories';
import { canBe, colorDistance, colorPenalty, isShorts, matchPieces, photoLikeness, recreateLook } from './lookMatch';
import { normalizeVec, type FoundPiece } from './lookAlike';

// Looks are pretend 3-number directions: [tee-ness, chino-ness, cap-ness].
const look = (...v: number[]) => normalizeVec(v);
const piece = (kind: FoundPiece['kind'], v: number[]): FoundPiece => ({ kind, box: [0, 0, 1, 1], share: 0.2, color: 'Gray', hex: '#8F9299', look: look(...v) });

const grayTee = makeItem({ category: 'tops', subcategory: 'T-Shirt', colors: ['Gray'] });
const whiteTee = makeItem({ category: 'tops', subcategory: 'T-Shirt', colors: ['White'] });
const hoodie = makeItem({ category: 'outerwear', subcategory: 'Hoodie', colors: ['Gray'] });
const chinos = makeItem({ category: 'bottoms', subcategory: 'Chinos', colors: ['Tan'] });
const jeans = makeItem({ category: 'bottoms', subcategory: 'Jeans', colors: ['Denim'] });
const cap = makeItem({ category: 'accessories', subcategory: 'Hat', colors: ['Black'] });
const necklace = makeItem({ category: 'accessories', subcategory: 'Necklace', colors: ['Gold'] });
// Same colour as the photo pieces, so these tests are about looks; colour has its own below.
for (const i of [grayTee, whiteTee, hoodie, chinos, jeans, cap, necklace]) i.primaryHex = '#8F9299';
const items = [grayTee, whiteTee, hoodie, chinos, jeans, cap, necklace];
const looks = new Map<string, Float32Array>([
  [grayTee.id, look(1, 0.05, 0)],
  [whiteTee.id, look(1, 0.4, 0)],
  [hoodie.id, look(1, 0.6, 0.2)],
  [chinos.id, look(0.05, 1, 0)],
  [jeans.id, look(0.3, 1, 0)],
  [cap.id, look(0, 0, 1)],
  [necklace.id, look(0, 0.1, 1)],
]);
const photo = [piece('top', [1, 0, 0]), piece('bottom', [0, 1, 0]), piece('hat', [0, 0, 1])];

describe('matchPieces', () => {
  it('finds her most alike pieces of the right kind, closest first', () => {
    const [top, bottom, hat] = matchPieces(photo, items, looks);
    expect(top.matches.map((m) => m.item.id)).toEqual([grayTee.id, whiteTee.id, hoodie.id]);
    expect(top.matches[0].label).toBe('close');
    expect(bottom.matches[0].item.id).toBe(chinos.id);
    // A hat matches caps only, never a necklace, however alike the numbers.
    expect(hat.matches.map((m) => m.item.id)).toEqual([cap.id]);
  });

  it('says so when nothing she owns is like it', () => {
    const [shoes] = matchPieces([piece('shoes', [0, 0, 1])], items, looks);
    expect(shoes.matches).toEqual([]);
  });
});

describe('recreateLook', () => {
  it('pairs the closest tops and bottoms and adds the closest cap', () => {
    const ideas = recreateLook(matchPieces(photo, items, looks));
    expect(ideas.length).toBe(4);
    expect(ideas[0].items.map((i) => i.id)).toEqual([grayTee.id, chinos.id, cap.id]);
    expect(ideas[0].note).toBe('Very close to your photo');
    expect(ideas.every((s) => s.fromPhoto)).toBe(true);
    const scores = ideas.map((s) => s.score);
    expect(scores).toEqual([...scores].sort((a, b) => b - a));
  });

  it('leaves out ideas she skipped', () => {
    const all = recreateLook(matchPieces(photo, items, looks));
    const left = recreateLook(matchPieces(photo, items, looks), new Set([all[0].key]));
    expect(left.map((s) => s.key)).not.toContain(all[0].key);
  });
});

describe('photoLikeness', () => {
  it('scores each piece by its best likeness to a photo piece it could be', () => {
    const likeness = photoLikeness(items, looks, [photo]);
    expect(likeness.get(grayTee.id)).toBeGreaterThan(likeness.get(whiteTee.id)!);
    expect(likeness.get(necklace.id)).toBeUndefined();
  });
});

describe('colour', () => {
  it('measures how different two colours look', () => {
    expect(colorDistance('#1F1F21', '#1F1F21')).toBe(0);
    expect(colorDistance('#1F1F21', '#F6F5F2')).toBeGreaterThan(80);
    expect(colorPenalty('#1F1F21', '#232222')).toBe(0);
    expect(colorPenalty('#1F1F21', '#F6F5F2')).toBeCloseTo(0.15);
  });

  it("doesn't match a white tee to a black top that looks the same shape", () => {
    // From her screenshots: a black top's look was closest to her white tee (0.79 against 0.77).
    const white = makeItem({ category: 'tops', subcategory: 'T-Shirt', colors: ['White'], primaryHex: '#F6F5F2' });
    const black = makeItem({ category: 'tops', subcategory: 'T-Shirt', colors: ['Black'], primaryHex: '#1F1F21' });
    const blackTop: FoundPiece = { kind: 'top', box: [0, 0, 1, 1], share: 0.1, color: 'Black', hex: '#231C1F', look: look(1, 0, 0) };
    const lookMap = new Map([
      [white.id, look(1, 0.776, 0)],
      [black.id, look(1, 0.828, 0)],
    ]);
    const [{ matches }] = matchPieces([blackTop], [white, black], lookMap);
    expect(matches.map((m) => m.item.id)).toEqual([black.id]);
  });
});


describe('shorts and full-length bottoms', () => {
  const shorts = makeItem({ category: 'bottoms', subcategory: 'Shorts', name: 'Cargo Shorts' });
  const cargos = makeItem({ category: 'bottoms', subcategory: 'Trousers', name: 'Wide Cargo Pants' });
  const shirt = makeItem({ category: 'tops', subcategory: 'Shirt', name: 'Open Collar Shirt | Short Sleeve' });

  it('knows shorts by type or name, not by "short sleeve"', () => {
    expect(isShorts(shorts)).toBe(true);
    expect(isShorts(makeItem({ subcategory: 'Trousers', name: 'Wide Shorts' }))).toBe(true);
    expect(isShorts(cargos)).toBe(false);
    expect(isShorts(shirt)).toBe(false);
  });

  it('never matches shorts to full-length trousers in a photo, or the other way', () => {
    expect(canBe(shorts, { kind: 'bottom', length: 'full' })).toBe(false);
    expect(canBe(cargos, { kind: 'bottom', length: 'full' })).toBe(true);
    expect(canBe(shorts, { kind: 'bottom', length: 'short' })).toBe(true);
    expect(canBe(cargos, { kind: 'bottom', length: 'short' })).toBe(false);
    // When the photo can't tell, either can match.
    expect(canBe(shorts, { kind: 'bottom' })).toBe(true);
  });
});
