import { describe, expect, it } from 'vitest';
import { makeItem } from '../test/factories';
import { explainTaste, learnTaste, lookAxes, lookFavorites, lookPosition, outfitFeatures, predictTaste, type TasteSources } from './tasteModel';
import { generateOutfitSuggestions } from './outfits';
import { feedbackFromOutfit } from './styleProfile';
import type { DiaryEntry, Outfit, StyleFeedback } from '../types';
import type { FoundPiece } from './lookAlike';

const hex: Record<string, string> = { Black: '#1F1F21', White: '#F6F5F2', Tan: '#B9926E', Cream: '#ECE4D3', Red: '#A93232', Navy: '#23324D', Gray: '#8F9299', Olive: '#5D6644' };
const tee = (c: string) => makeItem({ category: 'tops', subcategory: 'T-Shirt', colors: [c], primaryHex: hex[c] });
const pants = (c: string, sub = 'Chinos') => makeItem({ category: 'bottoms', subcategory: sub, colors: [c], primaryHex: hex[c] });

const tops = ['Black', 'White', 'Navy', 'Gray', 'Olive', 'Red'].map((c) => tee(c));
const bottoms = [pants('Tan'), pants('Cream'), pants('Black', 'Pants'), pants('Red', 'Shorts'), pants('Gray', 'Sweatpants')];
const items = [...tops, ...bottoms];
const [black, white, navy, gray, olive, red] = tops;
const [tan, cream, blackPants, redShorts, graySweats] = bottoms;

const saved = (...ids: string[]): StyleFeedback => ({ id: [...ids].sort().join('|'), verdict: 'saved', colors: [], patterns: [], createdAt: '' });
const skipped = (...ids: string[]): StyleFeedback => ({ ...saved(...ids), verdict: 'skipped' });
const none: TasteSources = { items, feedback: [], outfits: [], diary: [], photos: [] };

describe('outfitFeatures', () => {
  it('names colours by where they are worn, colour pairs, light over dark and kinds of piece', () => {
    const f = outfitFeatures([white, blackPants]);
    expect(f.get('col:upper:white')).toBe(1);
    expect(f.get('col:lower:black')).toBe(1);
    expect(f.get('pair:black+white')).toBe(1);
    expect(f.get('tone:light>dark')).toBe(1);
    expect(f.get('kind:t-shirt+pants')).toBe(1);
    expect(f.get(`piece:${white.id}`)).toBe(1);
  });

  it('counts likeness to her photos for or against', () => {
    expect(outfitFeatures([white], 0.95).get('photo')).toBeGreaterThan(0);
    expect(outfitFeatures([white], 0.6).get('photo')).toBeLessThan(0);
  });
});

describe('learnTaste', () => {
  it('knows nothing until she has done something', () => {
    expect(learnTaste(none)).toBeNull();
  });

  it('learns that she likes tan bottoms and dislikes red shorts', () => {
    const model = learnTaste({
      ...none,
      feedback: [saved(black.id, tan.id), saved(white.id, tan.id), saved(navy.id, tan.id), skipped(white.id, redShorts.id), skipped(black.id, redShorts.id)],
    })!;
    expect(model).not.toBeNull();
    // An outfit she never saw: a gray tee with tan chinos beats a gray tee with red shorts.
    expect(predictTaste(model, [gray, tan])).toBeGreaterThan(predictTaste(model, [gray, redShorts]) + 0.2);
    const { likes, dislikes } = explainTaste(model, items);
    expect(likes).toContain('Tan bottoms');
    expect(dislikes.some((d) => /Red/.test(d))).toBe(true);
  });

  it("doesn't call pieces dislikes before she has skipped anything", () => {
    // Only saves: the "no"s are made-up pairings she never chose, not things she passes on.
    const model = learnTaste({ ...none, feedback: [saved(white.id, tan.id), saved(navy.id, tan.id), saved(black.id, cream.id)] })!;
    expect(Object.values(model.weights).some((w) => w < -0.15)).toBe(true);
    const { likes, dislikes } = explainTaste(model, items);
    expect(likes.length).toBeGreaterThan(0);
    expect(dislikes).toEqual([]);
  });

  it('learns from saved outfits and from what she wears', () => {
    const outfit: Outfit = { id: 'o1', name: 'x', occasion: 'casual', seasons: [], itemIds: [olive.id, cream.id], wearCount: 0, createdAt: '' };
    const day = (ids: string[]): DiaryEntry => ({ id: `d${ids[0]}`, date: '2026-12-01', itemIds: ids, createdAt: '' });
    const model = learnTaste({ ...none, outfits: [outfit], diary: [day([olive.id, cream.id]), day([white.id, cream.id]), day([navy.id, cream.id])] })!;
    expect(model.counts).toMatchObject({ saved: 1, worn: 3 });
    expect(predictTaste(model, [gray, cream])).toBeGreaterThan(predictTaste(model, [gray, graySweats]));
  });

  it('learns from what photo matching found in her outfit photos', () => {
    const piece = (kind: FoundPiece['kind'], color: string): FoundPiece => ({ kind, box: [0, 0, 1, 1], share: 0.2, color, hex: hex[color], look: new Float32Array(2) });
    const photos = ['a', 'b', 'c'].map((id) => ({ id, imageDataUrl: '', thumbnailDataUrl: '', fingerprint: black.fingerprint, colors: [], createdAt: '' }));
    const model = learnTaste({
      ...none,
      photos,
      photoPieces: new Map(photos.map((p) => [p.id, [piece('top', 'White'), piece('bottom', 'Black')]])),
    })!;
    expect(model.counts.photos).toBe(3);
    expect(predictTaste(model, [white, blackPants])).toBeGreaterThan(predictTaste(model, [red, redShorts]));
  });

  it('trains the same model from the same data', () => {
    const src = { ...none, feedback: [saved(black.id, tan.id), skipped(red.id, redShorts.id)] };
    expect(learnTaste(src)).toEqual(learnTaste(src));
  });

  it('leans outfit ideas toward what she saved', () => {
    const feedback = [saved(black.id, tan.id), saved(white.id, tan.id), saved(navy.id, tan.id), saved(olive.id, tan.id)];
    const model = learnTaste({ ...none, feedback })!;
    // Saved ideas are left out of new ones only when skipped, so look at the ideas' bottoms.
    const ideas = generateOutfitSuggestions(items, { tasteModel: model });
    const plain = generateOutfitSuggestions(items);
    const tanFirst = (list: typeof ideas) => list.findIndex((s) => s.items.some((i) => i.id === tan.id));
    expect(tanFirst(ideas)).toBe(0);
    expect(tanFirst(ideas)).toBeLessThanOrEqual(tanFirst(plain));
  });
});

describe('learning from looks', () => {
  // Pretend 8-number looks. Direction 0 is "boxy" (+) against "slim" (-); the rest is noise, as
  // in real looks, where each piece differs a little in many ways.
  const noise = (seed: number) => Array.from({ length: 7 }, (_, i) => Math.sin(seed * 12.9898 + i * 78.233) * 0.25);
  const lookOf = (boxy: number, seed: number) => Float32Array.from([boxy, ...noise(seed)]);
  const mk = (category: 'tops' | 'bottoms', color: string, boxy: number, seed: number) => {
    const item = makeItem({ category, subcategory: category === 'tops' ? 'T-Shirt' : 'Pants', colors: [color], primaryHex: hex[color] });
    return { item, look: lookOf(boxy, seed) };
  };
  // Same colours on both sides, so only the look can tell them apart.
  const boxyTops = ['Black', 'White', 'Gray', 'Navy'].map((c, i) => mk('tops', c, 1, i + 1));
  const slimTops = ['Black', 'White', 'Gray', 'Navy'].map((c, i) => mk('tops', c, -1, i + 11));
  const pantsList = ['Tan', 'Black', 'Cream', 'Gray'].map((c, i) => mk('bottoms', c, 0, i + 21));
  const newBoxy = mk('tops', 'Olive', 1, 31);
  const newSlim = mk('tops', 'Olive', -1, 41);
  const all = [...boxyTops, ...slimTops, ...pantsList, newBoxy, newSlim];
  const itemLooks = new Map(all.map((p) => [p.item.id, p.look]));
  const closet = all.map((p) => p.item);

  it('finds the direction her closet varies along most', () => {
    const axes = lookAxes([...itemLooks.values()])!;
    expect(axes.axes.length).toBeGreaterThan(0);
    // Boxy and slim tops land on opposite sides of the first axis.
    const [b] = lookPosition(boxyTops[0].look, axes);
    const [sl] = lookPosition(slimTops[0].look, axes);
    expect(Math.sign(b)).not.toBe(Math.sign(sl));
    expect(Math.abs(b - sl)).toBeGreaterThan(1);
  });

  it('prefers a boxy top it has never seen, after she liked boxy and passed on slim', () => {
    const feedback = [
      ...boxyTops.map((t, i) => saved(t.item.id, pantsList[i].item.id)),
      ...slimTops.map((t, i) => skipped(t.item.id, pantsList[i].item.id)),
    ];
    const model = learnTaste({ items: closet, feedback, outfits: [], diary: [], photos: [], itemLooks })!;
    const pants = pantsList[0].item;
    expect(predictTaste(model, [newBoxy.item, pants])).toBeGreaterThan(predictTaste(model, [newSlim.item, pants]) + 0.1);
    // Without looks, the two olive tops are the same to it.
    const blind = learnTaste({ items: closet, feedback, outfits: [], diary: [], photos: [] })!;
    expect(predictTaste(blind, [newBoxy.item, pants])).toBeCloseTo(predictTaste(blind, [newSlim.item, pants]), 5);
    // And the pieces it would point to are boxy ones.
    const favs = lookFavorites(model, closet);
    expect(favs.length).toBeGreaterThan(0);
    expect(favs.every((f) => !slimTops.some((sl) => sl.item.id === f.id) && f.id !== newSlim.item.id)).toBe(true);
  });
});

describe('what the photos showed', () => {
  const details = (fit: string, fabric: string) => ({ fit, length: 'regular' as const, fabric, warmth: 2, dressy: 2, looks: '', photo: '' });
  it('carries a liked shape over to pieces she has never saved', () => {
    const tops = ['a', 'b', 'c', 'd'].map((id) => makeItem({ id, details: details('fitted', 'jersey') }));
    const roomy = ['e', 'f', 'g', 'h'].map((id) => makeItem({ id, details: details('oversized', 'jersey') }));
    const wide = makeItem({ id: 'w', category: 'bottoms', subcategory: 'Trousers', details: details('wide-leg', 'twill') });
    const items = [...tops, ...roomy, wide];
    const say = (list: typeof tops, verdict: 'saved' | 'skipped') => list.slice(0, 3).map((t) => feedbackFromOutfit([t, wide], verdict));
    const model = learnTaste({ items, feedback: [...say(tops, 'saved'), ...say(roomy, 'skipped')], outfits: [], diary: [], photos: [] })!;
    expect(predictTaste(model, [tops[3], wide])).toBeGreaterThan(predictTaste(model, [roomy[3], wide]) + 0.1);
  });

  it('counts an outfit passed over before the one she wore as a small no', () => {
    const [a, b] = ['a', 'b'].map((id) => makeItem({ id }));
    const pants = makeItem({ id: 'p', category: 'bottoms' });
    const day = (passedOver?: string[]) => learnTaste({ items: [a, b, pants], feedback: [], outfits: [], photos: [], diary: [{ id: 'd', date: '2026-12-27', itemIds: ['a', 'p'], createdAt: '', passedOver }] })!;
    expect(predictTaste(day(['b|p']), [b, pants])).toBeLessThan(predictTaste(day(), [b, pants]));
  });
});
