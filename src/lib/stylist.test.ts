import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppSettings } from '../types';
import { makeDay, makeItem } from '../test/factories';
import { loadSettings } from './db';
import { buildStyleProfile, outfitKey } from './styleProfile';
import { generateWeatherOutfits } from './weatherStyle';
import { appPicks, applyCheck, checkPrompt, pickToday, readPicks, stylistPrompt, todaysPool, type StylistContext } from './stylist';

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
    ['only a zip hoodie on top', [[3], [4], [6]]],
    ['the same piece twice', [[1], [1], [4], [6]]],
    ['no shoes though she has some', [[1], [4]]],
  ] as Array<[string, Array<[number]>]>)('drops an outfit with %s', (_, pieces) => {
    expect(readPicks(answer(pieces), closet, [])).toEqual([]);
  });

  it('drops a top and bottoms she turned down, even in other shoes or with a jacket', () => {
    const skipped = [outfitKey([tee, jeans, shoes])];
    expect(readPicks(answer([[1], [4], [6], [7]], [[2], [4], [6]]), closet, skipped).map((p) => p.itemIds[0])).toEqual(['tank']);
  });

  // Her first real AI pick was a T-shirt and no jacket on a 37°F day of rain.
  it('drops an outfit with no jacket on a cold day, unless she has none', () => {
    const cold = makeDay({ tempMax: 6, tempMin: 2, feelsMax: 4, feelsMin: 0, rainChance: 99 });
    const raw = answer([[1], [4], [6]], [[2], [5], [6], [7]], [[1], [5], [6], [3]]);
    expect(readPicks(raw, closet, [], [], cold).map((p) => p.itemIds)).toEqual([['tank', 'cargos', 'shoes', 'jacket'], ['tee', 'cargos', 'shoes', 'hoodie']]);
    expect(readPicks(raw, closet, [], [], makeDay({ feelsMax: 26, feelsMin: 20 }))).toHaveLength(3);
    expect(readPicks(answer([[1], [2], [3]]), [tee, jeans, shoes], [], [], cold)).toHaveLength(1);
  });

  // The same pick told her to tuck in a cropped tee.
  it('leaves out a tip to tuck in a cropped top', () => {
    const cropped = makeItem({ id: 'crop', name: 'Boxy Cropped T-Shirt' });
    const note = (words: string) => readPicks(answer([[1, words], [2], [3]]), [cropped, jeans, shoes], [])[0].notes.crop;
    expect(note('Tuck neatly into jeans')).toBeUndefined();
    expect(note("Don't tuck it, the hem is short")).toBe("Don't tuck it, the hem is short");
    expect(note('Leave it untucked')).toBe('Leave it untucked');
  });

  it('leaves out a tip to wear the layer open in the cold', () => {
    const note = (day: ReturnType<typeof makeDay>) => readPicks(answer([[1], [3, 'Wear open as an outer layer'], [4], [6]]), closet, [], [], day)[0].notes.hoodie;
    expect(note(makeDay({ feelsMax: 3, feelsMin: 0 }))).toBeUndefined();
    expect(note(makeDay({ feelsMax: 18, feelsMin: 14 }))).toBe('Wear open as an outer layer');
  });

  // Her real closet: "half-tuck" came back on the chinos under a cropped tee.
  it('leaves out a tip to tuck in the pants, but not their hems', () => {
    const note = (words: string) => readPicks(answer([[1], [2, words], [3]]), [tee, jeans, shoes], [])[0].notes.jeans;
    expect(note('half-tuck')).toBeUndefined();
    expect(note('Tuck the hem into the high-tops')).toBe('Tuck the hem into the high-tops');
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

describe('stylistPrompt on a cold day', () => {
  it('asks for a jacket in every outfit, and only then', () => {
    expect(stylistPrompt(context({ day: makeDay({ feelsMax: 3, feelsMin: 0 }) }), closet)).toContain('a jacket or open layer in every outfit');
    expect(stylistPrompt(context({ day: makeDay({ feelsMax: 28, feelsMin: 22 }) }), closet)).not.toContain('in every outfit');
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

describe('a sports bra', () => {
  const bra = makeItem({ id: 'bra', name: 'Nike Swoosh Medium-Support', subcategory: 'Sports Bra', colors: ['Black'] });
  const inPool = (day: ReturnType<typeof makeDay>, plan: StylistContext['plan']) =>
    todaysPool(context({ items: [bra, ...closet], day, plan })).includes(bra);

  // Ideas made one her "Outfit of the day" on a 37°F day of rain.
  it('is only for a workout when it is cold', () => {
    const cold = makeDay({ tempMax: 6, tempMin: 2, feelsMax: 4, feelsMin: 0, rainChance: 99 });
    expect(inPool(cold, 'casual')).toBe(false);
    expect(inPool(cold, 'athletic')).toBe(true);
    expect(inPool(makeDay({ feelsMax: 30, feelsMin: 24 }), 'casual')).toBe(true);
    const ideas = generateWeatherOutfits([bra, ...closet], cold, { occasion: 'all' });
    expect(ideas.length).toBeGreaterThan(0);
    expect(ideas.some((o) => o.items.includes(bra))).toBe(false);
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
    await vi.advanceTimersByTimeAsync(46_000);
    expect((await result).problem).toBe('failed');
  });
});

describe('the second check', () => {
  const looks = [[1, 'Tuck it'], [4], [6]] as Array<[number, string?]>;
  const other = [[2], [5], [6]] as Array<[number, string?]>;
  const verdicts = (...oks: boolean[]) =>
    JSON.stringify({ checks: oks.map((ok, i) => ({ outfit: i + 1, ok, problem: ok ? '' : 'Breaks a rule', badTips: ok ? [1] : [] })) });
  /** Answers the stylist and the checker in turn, whichever model is asked. */
  const inTurn = (picks: string[], checks: string[]) => {
    const prompts: string[] = [];
    vi.stubGlobal('fetch', async (_: string, init: { body: string }) => {
      const prompt = JSON.parse(init.body).contents[0].parts[0].text as string;
      prompts.push(prompt);
      return gemini(prompt.startsWith("You check a stylist's work") ? checks.shift()! : picks.shift()!);
    });
    return prompts;
  };

  it('drops the outfits it rejects and the tips it finds wrong', () => {
    const picks = readPicks(answer(looks, other), closet, []);
    const { picks: kept, problems } = applyCheck(verdicts(true, false), picks);
    expect(kept.map((p) => p.itemIds[0])).toEqual(['tee']);
    expect(kept[0].notes).toEqual({});
    expect(problems).toEqual(['Breaks a rule']);
    expect(applyCheck('{"checks":[]}', picks).picks).toHaveLength(2);
  });

  it('is told her rules, the weather and what the photos showed', () => {
    const details = { fit: 'boxy', length: 'cropped' as const, fabric: 'cotton', warmth: 2, dressy: 2, looks: '', photo: '' };
    const items = closet.map((i) => (i === tee ? { ...tee, details } : i));
    const ctx = context({ items, rules: 'No hats', day: makeDay({ feelsMax: 0, feelsMin: -5 }) });
    const text = checkPrompt(ctx, readPicks(answer(looks), items, []));
    expect(text).toContain('No hats');
    expect(text).toContain('32°F high');
    expect(text).toContain('boxy fit, cropped, cotton');
  });

  it('shows only what passed', async () => {
    inTurn([answer(looks, other)], [verdicts(false, true)]);
    const { picks, problem } = await pickToday(context(), withKey());
    expect(picks.map((p) => p.itemIds[0])).toEqual(['tank']);
    expect(problem).toBeUndefined();
  });

  it('asks once more with the reasons when nothing passed, then lets the app pick', async () => {
    const prompts = inTurn([answer(looks), answer(other)], [verdicts(false), verdicts(false)]);
    const { picks, problem } = await pickToday(context(), withKey());
    expect(prompts).toHaveLength(4);
    expect(prompts[2]).toContain('Breaks a rule');
    expect(picks[0].by).toBe('app');
    expect(problem).toBe('rejected');
  });

  it('shows the outfits as they are when the check gets no answer', async () => {
    inTurn([answer(looks)], ['sorry!']);
    expect((await pickToday(context(), withKey())).picks[0]).toMatchObject({ by: 'ai', notes: { tee: 'Tuck it' } });
  });
});

describe('details read from the photos', () => {
  const details = (over = {}) => ({ fit: 'relaxed', length: 'regular' as const, fabric: 'linen', warmth: 1, dressy: 2, looks: '', photo: '', ...over });

  it('go to the stylist in words', () => {
    expect(stylistPrompt(context(), [{ ...tee, details: details({ fit: 'boxy', length: 'cropped' }) }])).toContain('boxy fit, cropped, linen, for hot days, casual');
  });

  it('stop a tucked-in tip for a cropped top whose name does not say so', () => {
    const plain = { ...tee, details: details({ length: 'cropped' }) };
    expect(readPicks(answer([[1, 'Tuck it in'], [2], [3]]), [plain, jeans, shoes], [])[0].notes).toEqual({});
  });

  it('stop a zip-it-up tip for a jacket with buttons', () => {
    const note = (looks: string) =>
      readPicks(answer([[1], [2], [3], [4, 'Zip it up against the rain']]), [tee, jeans, shoes, { ...jacket, details: details({ looks }) }], [])[0].notes[jacket.id];
    expect(note('button-up, chest pockets')).toBeUndefined();
    expect(note('full zip')).toBe('Zip it up against the rain');
  });

  it('leave thick pants out on a hot day when there are enough lighter ones', () => {
    const light = [1, 2, 3, 4].map((n) => ({ ...cargos, id: `light${n}`, details: details({ warmth: 2 }) }));
    const thick = { ...jeans, details: details({ warmth: 3 }) };
    const hot = makeDay({ feelsMax: 34, feelsMin: 24, tempMax: 33, tempMin: 23 });
    expect(todaysPool(context({ items: [tee, thick, shoes, ...light], day: hot }))).not.toContain(thick);
    expect(todaysPool(context({ items: [tee, thick, shoes, ...light.slice(1)], day: hot }))).toContain(thick);
  });

  it('keep hot-day pants out of the cold', () => {
    const linen = { ...cargos, details: details() };
    const pool = (day: ReturnType<typeof makeDay>) => todaysPool(context({ items: [tee, jeans, linen, shoes, jacket], day }));
    expect(pool(makeDay({ feelsMax: 3, feelsMin: 0 }))).not.toContain(linen);
    expect(pool(makeDay({ feelsMax: 30, feelsMin: 24 }))).toContain(linen);
  });
});

// Her only jacket is for spring and fall, so it never came up all winter.
describe('a fall jacket in the cold', () => {
  const cold = makeDay({ feelsMax: 3, feelsMin: 0, tempMax: 5, tempMin: 2 });
  const utility = makeItem({ id: 'utility', name: 'Utility Jacket', category: 'outerwear', seasons: ['spring', 'fall'] });
  const zip = makeItem({ id: 'zip', name: 'Fleece Full-Zip Hoodie', subcategory: 'Hoodie' });
  const items = [tee, zip, jeans, shoes, utility];

  it('can be picked over a hoodie, and the stylist is told how', () => {
    const pool = todaysPool(context({ items, day: cold }));
    expect(pool).toContain(utility);
    expect(stylistPrompt(context({ items, day: cold }), pool)).toContain('wear it over a hoodie or sweater');
    expect(readPicks(answer([[1], [2], [3], [4], [5]]), items, [], [], cold)).toHaveLength(1);
  });

  it("isn't picked straight over a tee, unless there is no hoodie", () => {
    expect(readPicks(answer([[1], [3], [4], [5]]), items, [], [], cold)).toHaveLength(0);
    expect(readPicks(answer([[1], [2], [3], [4]]), [tee, jeans, shoes, utility], [], [], cold)).toHaveLength(1);
  });

  it('stays out on a hot day', () => {
    expect(todaysPool(context({ items, day: makeDay({ feelsMax: 33, feelsMin: 24, tempMax: 33, tempMin: 24 }) }))).not.toContain(utility);
  });
});

describe('appPicks', () => {
  it('goes round again when a small closet has nothing new', () => {
    const small = context({ items: [tee, jeans, shoes] });
    const [only] = appPicks(small);
    expect(appPicks(small, [outfitKey([tee, jeans, shoes])])[0].itemIds).toEqual(only.itemIds);
  });
});
