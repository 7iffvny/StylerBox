import { act, createElement, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { OutfitsView } from './OutfitsView';
import { loadSettings } from '../lib/db';
import { makeItem } from '../test/factories';
import type { Outfit, StyleFeedback } from '../types';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const colors = ['Black', 'White', 'Brown', 'Gray', 'Navy', 'Tan', 'Red', 'Pink', 'Olive'];
const items = [
  ...colors.map((c) => makeItem({ name: `${c} Tee`, colors: [c] })),
  ...colors.map((c) => makeItem({ name: `${c} Pants`, category: 'bottoms', subcategory: 'Trousers', colors: [c] })),
  ...['White', 'Black', 'Blue'].map((c) => makeItem({ name: `${c} Sneakers`, category: 'shoes', subcategory: 'Sneakers', colors: [c] })),
];

/** Keeps saves and skips the way App does. */
function Screen() {
  const [outfits, setOutfits] = useState<Outfit[]>([]);
  const [styleFeedback, setFeedback] = useState<StyleFeedback[]>([]);
  const nothing = async () => {};
  return createElement(OutfitsView, {
    items,
    outfits,
    styleFeedback,
    settings: loadSettings(),
    inspiration: [],
    diary: [],
    onSaveInspiration: nothing,
    onDeleteInspiration: nothing,
    onResetLearning: nothing,
    onStyleFeedback: async (f: StyleFeedback) => setFeedback((prev) => [...prev, f]),
    onSaveOutfit: (o: Outfit) => setOutfits((prev) => [...prev, o]),
    onNotify: () => {},
    onClearAnchor: () => {},
    onDeleteOutfit: () => {},
    onWearOutfit: () => {},
    onSelectItem: () => {},
  });
}

let root: Root;
let host: HTMLDivElement;
const cards = () => [...host.querySelectorAll<HTMLElement>('.outfit-card')];
const names = () => cards().map((c) => c.querySelector('h3')!.textContent);
const tap = (el: Element) => act(async () => (el as HTMLElement).click());

beforeEach(async () => {
  localStorage.clear();
  vi.stubGlobal('fetch', async () => Promise.reject(new Error('offline')));
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => root.render(createElement(Screen)));
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

describe('Ideas', () => {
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
    await tap([...host.querySelectorAll('button')].find((b) => /Shuffle Ideas/.test(b.textContent!))!);
    expect(names()).not.toEqual(before);
  });
});
