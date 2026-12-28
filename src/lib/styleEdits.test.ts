import { beforeEach, describe, expect, it } from 'vitest';
import { makeFingerprint, makeItem } from '../test/factories';
import { buildStyleProfile, tasteScore } from './styleProfile';
import { editProfile, editTasteModel, entryKey, entryLabel, styleCard } from './styleEdits';
import { loadStyleRules, onStyleRulesChange, putRuleRecord, loadRuleRecords, removedStyleSnapshot, saveRemovedStyle, saveStyleRules } from './styleRules';
import { learnTaste, predictTaste } from './tasteModel';
import type { InspirationPhoto, StyleFeedback } from '../types';

const photo = (id: string, colors: string[]): InspirationPhoto => ({
  id, colors, imageDataUrl: '', thumbnailDataUrl: '', createdAt: '', fingerprint: makeFingerprint({ brightness: 0.5, saturation: 0.1 }),
  cues: { colors: [], patterns: [], vibes: ['casual', 'clean'], silhouettes: ['relaxed'], keyPieces: ['sneakers'] },
});
const photos = [photo('a', ['Black', 'Brown', 'Tan', 'White']), photo('b', ['Tan', 'Brown', 'White'])];
const brownTee = makeItem({ name: 'Brown Tee', colors: ['Brown'], primaryHex: '#5C4433' });
const tanPants = makeItem({ name: 'Tan Pants', category: 'bottoms', subcategory: 'Chinos', colors: ['Tan'], primaryHex: '#B9926E' });
const whitePants = makeItem({ name: 'White Pants', category: 'bottoms', subcategory: 'Chinos', colors: ['White'], primaryHex: '#F6F5F2' });
const items = [brownTee, tanPants, whitePants];
const verdict = (v: StyleFeedback['verdict'], ...ids: string[]): StyleFeedback => ({ id: ids.sort().join('|'), verdict: v, colors: [], patterns: [], createdAt: '' });
const src = { items, feedback: [verdict('saved', brownTee.id, tanPants.id), verdict('skipped', brownTee.id, whitePants.id)], outfits: [], diary: [], photos };

const profile = buildStyleProfile(photos, [], items);
const model = learnTaste(src)!;
const removed = new Set([entryKey('combo', 'brown|tan'), entryKey('combo', 'tan|white')]);

describe('what she removed from her style card', () => {
  it('goes from the card, and nothing takes its place', () => {
    const before = styleCard(profile, model, items, new Set());
    const after = styleCard(profile, model, items, removed);
    expect(before.pairs).toContainEqual(['brown', 'tan']);
    expect(after.pairs).toEqual(before.pairs.filter(([a, b]) => !removed.has(`combo:${a}|${b}`)));
    expect(after.colors).toEqual(before.colors);
    expect(after.likes).not.toContain('Brown with Tan');
  });

  it('stops swaying outfits', () => {
    const outfit = [brownTee, tanPants];
    expect(tasteScore(outfit, editProfile(profile, removed))).toBeLessThan(tasteScore(outfit, profile));
    expect(model.weights['pair:brown+tan']).toBeGreaterThan(0);
    expect(predictTaste(editTasteModel(model, removed, items)!, outfit)).toBeLessThan(predictTaste(model, outfit));
  });

  it('can be any entry on the card', () => {
    const card = styleCard(profile, model, items, new Set());
    const all = new Set([
      ...card.colors.map((w) => entryKey('color', w)), ...card.pairs.map((p) => entryKey('combo', p.join('|'))),
      ...card.feel.map((w) => entryKey('feel', w)), ...card.vibes.map((w) => entryKey('vibe', w)),
      ...card.shapes.map((w) => entryKey('shape', w)), ...card.keyPieces.map((w) => entryKey('key', w)),
      ...card.likes.map((w) => entryKey('go', w)), ...card.dislikes.map((w) => entryKey('pass', w)),
    ]);
    expect(card.feel.length).toBeGreaterThan(1);
    expect(card.likes.length).toBeGreaterThan(0);
    expect(Object.values(styleCard(profile, model, items, all)).flat()).toEqual([]);
    const edited = editProfile(profile, all);
    expect([edited.brightness, edited.saturation, edited.vibes, edited.silhouettes, edited.keyPieces]).toEqual([null, null, [], [], []]);
  });

  it('keeps a dislike she taught it', () => {
    const p = { ...profile, pairWeights: { 'brown|tan': -0.5 } };
    expect(editProfile(p, removed).pairWeights).toEqual({ 'brown|tan': -0.5 });
  });

  it("doesn't take black and white along with cream and black", () => {
    const m = { ...model, weights: { 'pair:black+white': 1 } };
    expect(editTasteModel(m, new Set([entryKey('combo', 'black|cream')]), items)!.weights).toEqual({ 'pair:black+white': 1 });
  });

  it('reads in plain words when putting it back', () => {
    expect(entryLabel('combo:brown|tan', items)).toBe('Brown + Tan');
    expect(entryLabel(`look:${brownTee.id}`, items)).toBe('Brown Tee (look)');
    expect(entryLabel('look:gone', items)).toBeNull();
  });
});

describe('remembering it', () => {
  beforeEach(() => localStorage.clear());

  it('lives next to her rules without either losing the other', () => {
    saveStyleRules('Always wear a hat');
    saveRemovedStyle(['combo:brown|tan']);
    saveStyleRules('No shorts in winter');
    expect(loadStyleRules()).toBe('No shorts in winter');
    expect(JSON.parse(removedStyleSnapshot())).toEqual(['combo:brown|tan']);
  });

  it('tells the screen when sync brings it from another device', () => {
    saveRemovedStyle(['combo:brown|tan']);
    const [record] = loadRuleRecords();
    localStorage.clear();
    let told = 0;
    const stop = onStyleRulesChange(() => told++);
    putRuleRecord(record);
    stop();
    expect(told).toBe(1);
    expect(JSON.parse(removedStyleSnapshot())).toEqual(['combo:brown|tan']);
  });
});
