import { describe, expect, it } from 'vitest';
import { makeItem } from '../test/factories';
import { pickNext, sureness, trainerPool } from './trainer';
import { learnTaste, predictTaste } from './tasteModel';
import type { StyleFeedback } from '../types';

const hex: Record<string, string> = { Black: '#1F1F21', White: '#F6F5F2', Tan: '#B9926E', Navy: '#23324D', Gray: '#8F9299', Olive: '#5D6644', Red: '#A93232', Cream: '#ECE4D3' };
const tops = ['Black', 'White', 'Navy', 'Gray', 'Olive', 'Red'].map((c) =>
  makeItem({ category: 'tops', subcategory: 'T-Shirt', colors: [c], primaryHex: hex[c] })
);
const bottoms = ['Tan', 'Black', 'Cream', 'Gray'].map((c) =>
  makeItem({ category: 'bottoms', subcategory: 'Chinos', colors: [c], primaryHex: hex[c] })
);
const items = [...tops, ...bottoms];
const fb = (ids: string[], verdict: StyleFeedback['verdict']): StyleFeedback => ({
  id: [...ids].sort().join('|'),
  verdict,
  colors: [],
  patterns: [],
  createdAt: '',
});

describe('trainerPool', () => {
  it('collects many different outfits, each once', () => {
    const pool = trainerPool(items);
    expect(pool.length).toBeGreaterThan(10);
    expect(new Set(pool.map((o) => o.key)).size).toBe(pool.length);
  });
});

describe('pickNext', () => {
  const pool = trainerPool(items);

  it("never shows an outfit she already rated, and says when there's none left", () => {
    const rated = new Set(pool.slice(1).map((o) => o.key));
    expect(pickNext(pool, null, rated, 0)?.outfit.key).toBe(pool[0].key);
    expect(pickNext(pool, null, new Set(pool.map((o) => o.key)), 0)).toBeNull();
  });

  it("moves on from the top she just saw when it can", () => {
    const first = pickNext(pool, null, new Set(), 0)!;
    const topId = first.outfit.items.find((i) => i.category === 'tops')!.id;
    const second = pickNext(pool, null, new Set([first.outfit.key]), 1, topId)!;
    expect(second.outfit.items.some((i) => i.id === topId)).toBe(false);
  });

  it('mostly asks about what it is least sure of, and every third turn shows its best guess', () => {
    const feedback = [fb([tops[0].id, bottoms[0].id], 'saved'), fb([tops[1].id, bottoms[0].id], 'saved'), fb([tops[5].id, bottoms[1].id], 'skipped')];
    const model = learnTaste({ items, feedback, outfits: [], diary: [], photos: [] })!;
    const rated = new Set(feedback.map((f) => f.id));
    const guesses = pool.filter((o) => !rated.has(o.key)).map((o) => predictTaste(model, o.items));

    const unsure = pickNext(pool, model, rated, 0)!;
    expect(sureness(unsure.guess!)).toBeCloseTo(Math.min(...guesses.map(sureness)), 5);
    const best = pickNext(pool, model, rated, 2)!;
    expect(best.guess).toBeCloseTo(Math.max(...guesses), 5);
  });
});
