import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppSettings } from '../types';
import { makeDay, makeItem } from '../test/factories';
import { loadSettings } from './db';
import { buildStyleProfile, outfitKey } from './styleProfile';
import { appPicks, pickToday, readPicks, stylistPrompt, todaysPool, type StylistContext } from './stylist';

const tee = makeItem({ id: 'tee', name: 'Black Tee', colors: ['Black'] });
const tank = makeItem({ id: 'tank', name: 'White Tank', subcategory: 'Tank Top', colors: ['White'] });
const hoodie = makeItem({ id: 'hoodie', name: 'Gray Full-Zip Hoodie', subcategory: 'Hoodie', colors: ['Gray'] });
const jeans = makeItem({ id: 'jeans', name: 'Baggy Jeans', category: 'bottoms', subcategory: 'Jeans', colors: ['Blue'] });
const cargos = makeItem({ id: 'cargos', name: 'Olive Cargos', category: 'bottoms', subcategory: 'Trousers', colors: ['Olive'] });
const shoes = makeItem({ id: 'shoes', name: 'White Sneakers', category: 'shoes', subcategory: 'Sneakers', colors: ['White'] });
const jacket = makeItem({ id: 'jacket', name: 'Utility Jacket', category: 'outerwear', subcategory: 'Jacket', colors: ['Olive'] });
const closet = [tee, tank, hoodie, jeans, cargos, shoes, jacket];

const answer = (...outfits: Array<Array<[number, string?]>>) =>
  JSON.stringify({ outfits: outfits.map((o, i) => ({ title: `Look ${i + 1}`, why: 'It works.', pieces: o.map(([n, note]) => ({ n, note })) })) });

function context(over: Partial<StylistContext> = {}): StylistContext {
  return {
    items: closet, date: '2026-12-27', day: null, unit: 'F', plan: 'casual', rules: '',
    profile: buildStyleProfile([], [], closet), diary: [], feedback: [], outfits: [], styleWords: [], ...over,
  };
}
const withKey = (): AppSettings => ({ ...loadSettings(), aiProvider: 'gemini', geminiApiKey: 'test-key-not-real' });
const gemini = (text: string) => ({ ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text }] } }] }) });

beforeEach(() => {
  localStorage.clear();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('readPicks', () => {
  it('reads an outfit top first, with a note on each piece', () => {
    const [pick] = readPicks(answer([[6, 'Echoes the tee'], [4, 'Cuff once'], [1, 'Half-tuck it']]), closet, []);
    expect(pick.itemIds).toEqual(['tee', 'jeans', 'shoes']);
    expect(pick.notes).toEqual({ tee: 'Half-tuck it', jeans: 'Cuff once', shoes: 'Echoes the tee' });
    expect(pick.by).toBe('ai');
  });

  it('takes an open hoodie over a tee', () => {
    expect(readPicks(answer([[3, 'Leave open'], [1], [4], [6]]), closet, [])[0].itemIds).toEqual(['tee', 'jeans', 'shoes', 'hoodie']);
  });

  it.each([
    ['a piece she does not own', [[99], [4], [6]]],
    ['no bottoms', [[1], [6]]],
    ['two bottoms', [[1], [4], [5], [6]]],
    ['two plain tops', [[1], [2], [4], [6]]],
    ['the same piece twice', [[1], [1], [4], [6]]],
    ['no shoes though she has some', [[1], [4]]],
  ] as Array<[string, Array<[number]>]>)('drops an outfit with %s', (_, pieces) => {
    expect(readPicks(answer(pieces), closet, [])).toEqual([]);
  });

  it('drops a top and bottoms she turned down, even in other shoes or with a jacket', () => {
    const skipped = [outfitKey([tee, jeans, shoes])];
    expect(readPicks(answer([[1], [4], [6], [7]], [[2], [4], [6]]), closet, skipped).map((p) => p.itemIds[0])).toEqual(['tank']);
  });
});

describe('stylistPrompt', () => {
  it('has her rules, the weather and what was already shown, and no photos or ids', () => {
    const items = closet.map((i) => ({ ...i, imageDataUrl: 'data:image/jpeg;base64,SECRET' }));
    const text = stylistPrompt(context({ items, rules: 'No shorts in winter', day: makeDay({ feelsMax: 0, feelsMin: -5 }) }), items, [outfitKey([tee, jeans, shoes])]);
    expect(text).toContain('No shorts in winter');
    expect(text).toContain('32°F high');
    expect(text).toContain('Already suggested today');
    expect(text).toContain('1. Black Tee (T-Shirt, Black)');
    expect(text).not.toMatch(/SECRET|data:image/);
  });
});

describe('todaysPool', () => {
  it('rests a top worn yesterday, but not the only one', () => {
    const diary = [{ id: 'd', date: '2026-12-26', itemIds: ['tee', 'jeans'], createdAt: '' }];
    const ids = (items: typeof closet) => todaysPool({ items, date: '2026-12-27', day: null, diary }).map((i) => i.id);
    expect(ids(closet)).not.toContain('tee');
    expect(ids(closet)).toContain('jeans');
    expect(ids([tee, jeans, shoes])).toContain('tee');
  });
});

describe('pickToday', () => {
  it('uses the app when there is no AI key', async () => {
    const { picks, problem } = await pickToday(context(), loadSettings());
    expect(picks[0].by).toBe('app');
    expect(problem).toBeUndefined();
  });

  it('uses the AI answer when there is one', async () => {
    vi.stubGlobal('fetch', async () => gemini(answer([[1, 'Tuck it'], [4], [6]])));
    const { picks, problem } = await pickToday(context(), withKey());
    expect(picks[0]).toMatchObject({ by: 'ai', title: 'Look 1', itemIds: ['tee', 'jeans', 'shoes'] });
    expect(problem).toBeUndefined();
  });

  it.each([
    ['the free limit is used up', async () => ({ ok: false, status: 429, text: async () => '' }), 'limit'],
    ['the answer is no use', async () => gemini('sorry!'), 'failed'],
    ['she is offline', async () => Promise.reject(new Error('offline')), 'failed'],
  ])('falls back to the app when %s', async (_, fetch, expected) => {
    vi.stubGlobal('fetch', fetch);
    const { picks, problem } = await pickToday(context(), withKey());
    expect(picks[0].by).toBe('app');
    expect(problem).toBe(expected);
  });

  it('stops waiting for an AI that hangs', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('fetch', () => new Promise(() => {}));
    const result = pickToday(context(), withKey());
    await vi.advanceTimersByTimeAsync(31_000);
    expect((await result).problem).toBe('failed');
  });
});

describe('appPicks', () => {
  it('goes round again when a small closet has nothing new', () => {
    const small = context({ items: [tee, jeans, shoes] });
    const [only] = appPicks(small);
    expect(appPicks(small, [outfitKey([tee, jeans, shoes])])[0].itemIds).toEqual(only.itemIds);
  });
});
