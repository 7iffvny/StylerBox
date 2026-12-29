import { act, createElement, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { OutfitsView } from './OutfitsView';
import { loadSettings } from '../lib/db';
import { loadStyleRules } from '../lib/styleRules';
import { makeItem } from '../test/factories';
import type { AppSettings, DiaryEntry, Outfit, StyleFeedback } from '../types';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const colors = ['Black', 'White', 'Brown', 'Gray', 'Navy', 'Tan', 'Red', 'Pink', 'Olive'];
const items = [
  ...colors.map((c) => makeItem({ name: `${c} Tee`, colors: [c] })),
  ...colors.map((c) => makeItem({ name: `${c} Pants`, category: 'bottoms', subcategory: 'Trousers', colors: [c] })),
  ...['White', 'Black', 'Blue'].map((c) => makeItem({ name: `${c} Sneakers`, category: 'shoes', subcategory: 'Sneakers', colors: [c] })),
];

let stylistMayLook: boolean | null = null;
/** An AI key, for the tests about asking it. */
let key: Partial<AppSettings> = {};
let worn: DiaryEntry[] = [];
/** The closet, and whether Gemini is still reading its photos. */
let closet = items;
let reading = false;

/** Keeps saves, skips and worn outfits the way App does. */
function Screen() {
  const [outfits, setOutfits] = useState<Outfit[]>([]);
  const [styleFeedback, setFeedback] = useState<StyleFeedback[]>([]);
  const [diary, setDiary] = useState<DiaryEntry[]>([]);
  const [answered, setAnswered] = useState<boolean | null>(null);
  const nothing = async () => {};
  return createElement(OutfitsView, {
    items: closet,
    outfits,
    styleFeedback,
    settings: { ...loadSettings(), ...key },
    inspiration: [],
    diary,
    onLogWear: async (e: DiaryEntry) => {
      worn.push(e);
      setDiary((prev) => [...prev, e]);
    },
    onSaveInspiration: nothing,
    onDeleteInspiration: nothing,
    onResetLearning: nothing,
    onStyleFeedback: async (f: StyleFeedback) => setFeedback((prev) => [...prev, f]),
    onSaveOutfit: async (o: Outfit) => {
      setOutfits((prev) => [...prev, o]);
      return true;
    },
    onNotify: () => {},
    onClearAnchor: () => {},
    onDeleteOutfit: () => {},
    onWearOutfit: () => {},
    onSelectItem: () => {},
    pieceDetails: { shouldAsk: answered === null, progress: reading ? { done: 0, total: closet.length } : null, paused: null, finished: closet.filter((i) => i.details).length },
    onStylistPhotos: (allowed: boolean) => {
      stylistMayLook = allowed;
      setAnswered(allowed);
    },
  });
}

let root: Root;
let host: HTMLDivElement;
const cards = () => [...host.querySelectorAll<HTMLElement>('.outfit-card')];
const names = () => cards().map((c) => c.querySelector('h3')!.textContent);
const tap = (el: Element) => act(async () => (el as HTMLElement).click());
const button = (text: string | RegExp) => [...host.querySelectorAll('button')].find((b) => b.textContent!.trim().match(text))!;
const open = () => act(async () => root.render(createElement(Screen)));
const wearing = () => [...host.querySelectorAll('.today-piece strong')].map((s) => s.textContent);

beforeEach(async () => {
  key = {};
  worn = [];
  closet = items;
  reading = false;
  localStorage.clear();
  vi.stubGlobal('fetch', async () => Promise.reject(new Error('offline')));
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  await open();
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

const planFor = (id: string) =>
  act(async () => {
    const plan = host.querySelector<HTMLSelectElement>('[aria-label="What\'s today?"]')!;
    plan.value = id;
    plan.dispatchEvent(new Event('change', { bubbles: true }));
  });

describe('Today', () => {
  it('opens first, with one whole outfit', () => {
    expect(button('Today').className).toBe('active');
    expect(cards()).toHaveLength(0);
    expect(wearing().slice(0, 3)).toEqual([expect.stringMatching(/Tee$/), expect.stringMatching(/Pants$/), expect.stringMatching(/Sneakers$/)]);
  });

  it('shows the same outfit, and what kind of day it is, when she comes back', async () => {
    await planFor('work');
    const before = wearing();
    await act(async () => root.unmount());
    root = createRoot(host);
    await open();
    expect(wearing()).toEqual(before);
    expect(host.querySelector<HTMLSelectElement>('[aria-label="What\'s today?"]')!.value).toBe('work');
  });

  it('gives a different top and bottoms for Something else', async () => {
    const before = wearing();
    await tap(button('Something else'));
    expect(wearing()[0]).not.toBe(before[0]);
    expect(wearing()[1]).not.toBe(before[1]);
  });

  it('logs the outfit once she wears it, and keeps showing it', async () => {
    const before = wearing();
    await tap(button('Wear this'));
    expect(host.textContent).toContain('Wearing today');
    expect(button('Wear this')).toBeUndefined();
    expect(wearing()).toEqual(before);
  });

  it('picks again once the photos are read, not while they are, and only that once', async () => {
    const before = wearing();
    const details = { fit: 'relaxed', length: 'regular' as const, fabric: 'cotton', warmth: 2, dressy: 2, looks: '', photo: '' };
    closet = items.map((i, n) => (n < 12 ? { ...i, details } : i));
    reading = true;
    await open();
    expect(wearing()).toEqual(before);
    closet = items.map((i) => ({ ...i, details }));
    reading = false;
    await open();
    const after = wearing();
    expect(after[0]).not.toBe(before[0]);
    expect(host.textContent).toContain('today was picked again');
    await open();
    expect(wearing()).toEqual(after);
    // She didn't turn the first one down: it was swapped out for her.
    await tap(button('Wear this'));
    expect(worn[0].passedOver).toBeUndefined();
  });

  it('has a different outfit for each kind of day, and the same one when she goes back', async () => {
    const tops = new Map([['casual', wearing()[0]]]);
    for (const plan of ['work', 'evening', 'weekend']) {
      await planFor(plan);
      tops.set(plan, wearing()[0]);
    }
    expect(new Set(tops.values()).size).toBe(4);
    await planFor('casual');
    expect(wearing()[0]).toBe(tops.get('casual'));
    await planFor('work');
    expect(wearing()[0]).toBe(tops.get('work'));
    await tap(button('Wear this'));
    expect(worn[0].passedOver).toBeUndefined();
  });

  it('lets her leave a layer out for today, and put it back', async () => {
    const zip = (id: string) => makeItem({ id, name: `${id} Full-Zip Hoodie`, subcategory: 'Hoodie', colors: ['Gray'] });
    closet = [...items, zip('First'), zip('Second')];
    const ids = (n: number, hoodie: string) => [items[n].id, items[n + 9].id, items[18].id, hoodie];
    const pickOf = (itemIds: string[]) => ({ itemIds, title: 'An outfit', why: 'The gray hoodie keeps you warm.', notes: { [itemIds[3]]: 'Zip it up against the cold' }, by: 'app' });
    const now = new Date();
    const date = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    const [one, two] = [ids(0, 'First'), ids(1, 'Second')];
    localStorage.setItem('stylerbox_today_v1', JSON.stringify({ date, plan: 'casual', place: '', pieces: closet.length, at: 0, shown: [[...one].sort().join('|')], picks: [pickOf(one), pickOf(two)] }));
    await act(async () => root.unmount());
    root = createRoot(host);
    await open();
    expect(wearing()).toHaveLength(4);
    expect(host.textContent).not.toContain('Zip it up');
    expect(host.querySelectorAll('[aria-label^="Leave out"]')).toHaveLength(1);
    await tap(host.querySelector('[aria-label="Leave out First Full-Zip Hoodie"]')!);
    expect(wearing()).toHaveLength(3);
    expect(host.querySelector('.today-why')!.textContent).not.toContain('keeps you warm');
    await tap(button('Put it back'));
    expect(wearing()).toContain('First Full-Zip Hoodie');
    await tap(host.querySelector('[aria-label="Leave out First Full-Zip Hoodie"]')!);
    // No hoodie today means none on the next idea either.
    await tap(button('Something else'));
    expect(wearing()).toEqual([items[1].name, items[10].name, items[18].name]);
    await tap(button('Wear this'));
    expect(worn[0].itemIds).toEqual(two.slice(0, 3));
    expect(worn[0].passedOver).toEqual([[...one].sort().join('|')]);
    expect(host.textContent).toContain('Wearing today');
  });

  it('swaps one piece and keeps the rest, and goes round them all', async () => {
    const before = wearing();
    const swapShoes = () => tap([...host.querySelectorAll('[aria-label^="Swap"]')][2]);
    const seen = [before[2]];
    for (let n = 0; n < 2; n++) {
      await swapShoes();
      expect(wearing().slice(0, 2)).toEqual(before.slice(0, 2));
      seen.push(wearing()[2]);
    }
    expect(new Set(seen).size).toBe(3);
    await swapShoes();
    expect(seen.slice(0, 2)).toContain(wearing()[2]);
    await tap(button('Wear this'));
    expect(worn[0].itemIds).toHaveLength(3);
    expect(host.querySelector('[aria-label^="Swap"]')).toBeNull();
    const kept = [...worn[0].itemIds].sort().join('|');
    expect(worn[0].passedOver).toHaveLength(2);
    expect(worn[0].passedOver).not.toContain(kept);
  });

  it('remembers what she passed over before the one she wore', async () => {
    const first = JSON.parse(localStorage.getItem('stylerbox_today_v1')!).picks[0].itemIds as string[];
    await tap(button('Something else'));
    await tap(button('Wear this'));
    expect(worn[0].passedOver).toEqual([[...first].sort().join('|')]);
  });

  it('only asks the AI when she taps, and keeps its own outfit when the AI has none', async () => {
    const asked = vi.fn(async () => Promise.reject(new Error('offline')));
    vi.stubGlobal('fetch', asked);
    key = { aiProvider: 'gemini', geminiApiKey: 'test-key-not-real' };
    localStorage.clear();
    await act(async () => root.unmount());
    root = createRoot(host);
    await open();
    const before = wearing();
    expect(before.length).toBeGreaterThan(2);
    expect(asked).not.toHaveBeenCalled();
    await tap(button('Ask Gemini instead'));
    await act(async () => new Promise((r) => setTimeout(r, 50)));
    expect(asked).toHaveBeenCalled();
    expect(host.textContent).toContain("Gemini didn't answer");
    expect(wearing()).toEqual(before);
  });

  it('picks again when she has dressed for the day and is now going out', async () => {
    await tap(button('Wear this'));
    await planFor('evening');
    expect(JSON.parse(localStorage.getItem('stylerbox_today_v1')!).plan).toBe('evening');
  });

  it('keeps the rules she writes', async () => {
    await tap(button('Add rules'));
    const box = host.querySelector('textarea')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(box, 'No shorts in winter');
      box.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await tap(button(/^Save($| and)/));
    expect(host.querySelector('.today-rules')!.textContent).toBe('No shorts in winter');
    expect(loadStyleRules()).toBe('No shorts in winter');
  });

  it('asks before the stylist sees any photos, and only once', async () => {
    expect(host.textContent).toContain('Google may use the photos');
    await tap(button('No thanks'));
    expect(stylistMayLook).toBe(false);
    expect(button('Yes, look at them')).toBeUndefined();
  });

  it('has the six ideas one tap away', async () => {
    await tap(button('See six more ideas'));
    expect(cards()).toHaveLength(6);
  });
});

describe('Ideas', () => {
  beforeEach(() => tap(button('Ideas')));

  it('stay where they are when one is saved, which then says Saved', async () => {
    const before = names();
    expect(before).toHaveLength(6);
    await tap([...cards()[1].querySelectorAll('button')].find((b) => /Save Outfit/.test(b.textContent!))!);
    expect(names()).toEqual(before);
    expect(cards()[1].textContent).toContain('Saved');
  });

  it('swap only the one she passes on', async () => {
    const before = names();
    await tap(cards()[2].querySelector('[aria-label="Not my style"]')!);
    const after = names();
    expect(after).toHaveLength(6);
    expect(after[2]).not.toBe(before[2]);
    expect(after.filter((_, i) => i !== 2)).toEqual(before.filter((_, i) => i !== 2));
  });

  it('change when she shuffles', async () => {
    const before = names();
    await tap([...host.querySelectorAll('button')].find((b) => /Shuffle/.test(b.textContent!))!);
    expect(names()).not.toEqual(before);
  });
});
