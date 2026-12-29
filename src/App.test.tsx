import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from './App';
import { clearAllDiaryEntries, getAllDiaryEntries, getAllItems, getAllOutfits, saveItem, saveOutfit } from './lib/db';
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
});
