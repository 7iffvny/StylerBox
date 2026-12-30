import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from './App';
import { clearAllDiaryEntries, getAllDiaryEntries, getAllItems, getAllOutfits, saveDiaryEntry, saveItem, saveOutfit, toLocalDateKey } from './lib/db';
import { loadStyleRules, saveStyleRules } from './lib/styleRules';
import { saveTrips } from './lib/trips';
import type { Trip } from './types';
import { makeItem } from './test/factories';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let host: HTMLDivElement;
let errors: ReturnType<typeof vi.spyOn>;
const settle = () => act(async () => new Promise((r) => setTimeout(r, 40)));
const button = (label: string) => [...host.querySelectorAll('button')].find((b) => b.textContent?.trim() === label)!;
const click = async (label: string) => {
  await act(async () => button(label).click());
  await settle();
};

beforeEach(async () => {
  localStorage.clear();
  // Accounts off, as in a copy of the app without a cloud project.
  vi.stubEnv('VITE_SUPABASE_URL', '');
  vi.stubEnv('VITE_SUPABASE_ANON_KEY', '');
  vi.stubGlobal('fetch', async () => Promise.reject(new Error('offline')));
  errors = vi.spyOn(console, 'error').mockImplementation(() => {});
  await saveItem(makeItem({ id: 'tee', name: 'White tee' }));
  await saveItem(makeItem({ id: 'jeans', name: 'Blue jeans', category: 'bottoms', subcategory: 'Jeans' }));
  const outfit = { occasion: 'casual' as const, seasons: [], wearCount: 0, createdAt: '2026-01-01T00:00:00.000Z' };
  await saveOutfit({ ...outfit, id: 'both', name: 'Weekend', itemIds: ['tee', 'jeans'] });
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => root.render(createElement(App)));
  await settle();
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  errors.mockRestore();
});

describe('App', () => {
  it('opens every screen with a closet in it, with no errors', async () => {
    expect(host.textContent).toContain('White tee');
    for (const [tab, shows] of [
      ['Check', /already own/i],
      ['Outfits', /outfit/i],
      ['Diary', /diary/i],
      ['Settings', /Your Data/],
      ['Wardrobe', /Your Wardrobe/],
    ] as const) {
      await click(tab);
      expect(host.querySelector('main')!.textContent, tab).toMatch(shows);
    }
    await click('Stats');
    expect(errors.mock.calls.map((c: unknown[]) => String(c[0]))).toEqual([]);
  });

  it('takes a deleted piece out of the outfits that had it', async () => {
    vi.stubGlobal('confirm', () => true);
    await act(async () => host.querySelector<HTMLElement>('article')!.click());
    await settle();
    const open = host.querySelector('.modal-panel')!.textContent!.includes('White tee') ? 'tee' : 'jeans';
    const remove = [...host.querySelectorAll<HTMLButtonElement>('.modal-panel button')].find((b) => /delete|remove/i.test(b.textContent! + b.ariaLabel + b.title))!;
    await act(async () => remove.click());
    await settle();
    expect((await getAllItems()).map((i) => i.id)).not.toContain(open);
    expect((await getAllOutfits())[0].itemIds).toEqual(['tee', 'jeans'].filter((id) => id !== open));
  });

  it('counts one wear for two taps on Wore Today, and Undo brings back a deleted entry', async () => {
    await clearAllDiaryEntries();
    const wears = async () => (await getAllItems()).reduce((n, i) => n + i.wearCount, 0);
    const before = await wears();
    await act(async () => host.querySelector<HTMLElement>('article')!.click());
    await settle();
    await act(async () => {
      button('Wore Today').click();
      button('Wore Today').click();
    });
    await settle();
    await click('Worn Today');
    expect(await wears()).toBe(before + 1);
    expect(await getAllDiaryEntries()).toHaveLength(1);

    await act(async () => host.querySelector<HTMLElement>('.modal-panel [aria-label="Close"]')!.click());
    await click('Diary');
    await act(async () => host.querySelector<HTMLElement>('[aria-label="Delete diary entry"]')!.click());
    await settle();
    expect([await wears(), (await getAllDiaryEntries()).length]).toEqual([before, 0]);
    await click('Undo');
    expect([await wears(), (await getAllDiaryEntries()).length]).toEqual([before + 1, 1]);
  });

  it('keeps the Wardrobe search and place after visiting another tab, which opens at its top', async () => {
    const scrolled = vi.fn();
    vi.stubGlobal('scrollTo', scrolled);
    const box = () => host.querySelector<HTMLInputElement>('.search-input')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(box(), 'jeans');
      box().dispatchEvent(new Event('input', { bubbles: true }));
    });
    vi.stubGlobal('scrollY', 900);
    await click('Diary');
    expect(scrolled).toHaveBeenLastCalledWith({ top: 0 });
    vi.stubGlobal('scrollY', 0);
    await click('Wardrobe');
    expect(scrolled).toHaveBeenLastCalledWith({ top: 900 });
    expect(box().value).toBe('jeans');
    expect(host.querySelectorAll('article')).toHaveLength(1);
    vi.unstubAllGlobals();
  });

  it('opens a piece from its name as a labelled pop-up with focus inside', async () => {
    const name = host.querySelector<HTMLButtonElement>('.item-title button')!;
    name.focus();
    await act(async () => name.click());
    const popup = host.querySelector('[role="dialog"]')!;
    expect(popup.getAttribute('aria-label')).toBe(name.textContent);
    expect(popup.contains(document.activeElement)).toBe(true);
    await act(async () => void window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })));
    expect(host.querySelector('[role="dialog"]')).toBeNull();
    expect(document.activeElement).toBe(name);
  });

  it('finds pieces in Log Outfit by typing, and keeps what was picked in view', async () => {
    await click('Diary');
    await click('Log Outfit');
    const pieces = () => [...host.querySelectorAll('.picker-piece:not([hidden])')].map((b) => b.textContent);
    const type = async (text: string) => {
      const box = host.querySelector<HTMLInputElement>('.modal-panel .search-input')!;
      await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(box, text);
        box.dispatchEvent(new Event('input', { bubbles: true }));
      });
    };
    await type('tee white');
    expect(pieces()).toEqual(['White tee']);
    await act(async () => host.querySelector<HTMLElement>('.picker-piece:not([hidden])')!.click());
    await type('jeans');
    expect(pieces()).toEqual(['Blue jeans']);
    expect(host.querySelector('[aria-label="Take out White tee"]')).toBeTruthy();
  });

  it('edits a diary entry, and keeps its outfit name and deleted pieces when only the occasion changes', async () => {
    await clearAllDiaryEntries();
    const logged = { id: 'd', date: toLocalDateKey(), itemIds: ['tee', 'gone'], outfitName: 'Easy white', occasion: 'casual' as const, createdAt: new Date().toISOString() };
    await saveDiaryEntry(logged);
    await act(async () => root.unmount());
    root = createRoot(host);
    await act(async () => root.render(createElement(App)));
    await settle();
    await click('Diary');
    const edit = () => act(async () => host.querySelector<HTMLElement>('[aria-label="Edit diary entry"]')!.click());
    await edit();
    const occasion = host.querySelector<HTMLSelectElement>('.modal-panel select')!;
    expect([...occasion.options].map((o) => o.text)).toContain('Date');
    await act(async () => {
      occasion.value = 'evening';
      occasion.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await click('Save Changes');
    expect(await getAllDiaryEntries()).toMatchObject([{ ...logged, occasion: 'evening' }]);
    expect(host.querySelector('.modal-panel')).toBeNull();

    await edit();
    await act(async () => [...host.querySelectorAll<HTMLElement>('.picker-piece')].find((p) => p.textContent === 'Blue jeans')!.click());
    await click('Save Changes');
    const [entry] = await getAllDiaryEntries();
    expect(entry.itemIds).toEqual(['tee', 'jeans', 'gone']);
    expect(entry.outfitName).toBeUndefined();
    expect((await getAllItems()).map((i) => [i.id, i.wearCount]).sort()).toEqual([['jeans', 1], ['tee', 0]]);
  });

  it("doesn't log a day that hasn't happened", async () => {
    await click('Diary');
    await act(async () => host.querySelector<HTMLElement>('[aria-label="Next month"]')!.click());
    await act(async () => [...host.querySelectorAll<HTMLElement>('.diary-day')].pop()!.click());
    expect(host.textContent).toContain("hasn't happened yet");
    expect(button('Log what you wore')).toBeUndefined();
    await click('Log Outfit');
    expect(host.querySelector<HTMLInputElement>('input[type="date"]')!.value).toBe(toLocalDateKey());
  });

  it('clears everything it says it clears, and an empty closet opens on how to add a piece', async () => {
    saveStyleRules('Always wear a hat');
    saveTrips([{ id: 'trip' } as Trip]);
    const asked = vi.fn((_question: string) => true);
    vi.stubGlobal('confirm', asked);
    await click('Settings');
    await click('Clear All Data');
    expect(asked.mock.calls[0][0]).toMatch(/diary, style photos, trips, your rules/);
    expect([await getAllItems(), await getAllOutfits(), await getAllDiaryEntries()]).toEqual([[], [], []]);
    expect(loadStyleRules()).toBe('');
    expect(localStorage.getItem('stylerbox_trips_v1')).toBe('[]');

    await click('Wardrobe');
    expect(host.textContent).toContain('Your closet is empty');
    expect(host.querySelector('.wardrobe-counts, .wardrobe-controls, .pills-scroll')).toBeNull();
    expect(button('Import Order')).toBeTruthy();
  });
});
