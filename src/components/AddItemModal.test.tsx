import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AddItemModal } from './AddItemModal';
import { DEFAULT_SETTINGS, NAMED_COLORS } from '../lib/constants';
import { makeItem } from '../test/factories';
import { spotOrder } from '../lib/orderSpot';
import { analyzeGarmentWithAI } from '../lib/ai';

vi.mock('../lib/orderSpot', async (real) => ({ ...(await real<typeof import('../lib/orderSpot')>()), spotOrder: vi.fn() }));
vi.mock('../lib/ai', async (real) => ({ ...(await real<typeof import('../lib/ai')>()), analyzeGarmentWithAI: vi.fn() }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let host: HTMLDivElement;
beforeEach(() => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe('AddItemModal colours', () => {
  it('offers every colour, Red and the rest included, not just the first 18', () => {
    const piece = makeItem({ name: 'Red Tee', colors: ['Red'] });
    act(() =>
      root.render(
        createElement(AddItemModal, {
          existingItems: [piece],
          editItem: piece,
          settings: DEFAULT_SETTINGS,
          onSave: async () => {},
          onClose: () => {},
        })
      )
    );
    const chips = [...document.querySelectorAll('.chip-group button.chip')].map((b) => b.textContent?.trim());
    for (const c of NAMED_COLORS) expect(chips).toContain(c.name);
    const red = [...document.querySelectorAll('.chip-group button.chip')].find((b) => b.textContent?.trim() === 'Red');
    expect(red?.classList.contains('selected')).toBe(true);
  });
});

describe('AddItemModal tapped outside', () => {
  const open = (onClose: () => void) =>
    act(() =>
      root.render(createElement(AddItemModal, { existingItems: [], settings: DEFAULT_SETTINGS, onSave: async () => {}, onClose }))
    );
  const tapOutside = () => act(() => host.querySelector<HTMLElement>('.modal-backdrop')!.click());

  it('closes when nothing was filled in', () => {
    const onClose = vi.fn();
    open(onClose);
    tapOutside();
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('keeps a half-filled piece, and the box being typed in stays focused', () => {
    const onClose = vi.fn();
    const opener = document.body.appendChild(document.createElement('button'));
    opener.focus();
    open(onClose);
    const box = host.querySelector<HTMLInputElement>('.modal-body input.input')!;
    box.focus();
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(box, 'My hoodie');
      box.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(document.activeElement).toBe(box);
    tapOutside();
    act(() => void window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })));
    expect(onClose).not.toHaveBeenCalled();
    expect(box.value).toBe('My hoodie');
    act(() => host.querySelector<HTMLElement>('[aria-label="Close"]')!.click());
    expect(onClose).toHaveBeenCalledOnce();
    opener.remove();
  });
});

describe('AddItemModal when a piece cannot be saved', () => {
  it('says why and stays open, instead of doing nothing', async () => {
    const piece = makeItem({ name: 'Red Tee', imageDataUrl: 'data:image/png;base64,AA==' });
    const onSave = vi.fn(async () => {
      throw new Error('StylerBox is out of storage on this device.');
    });
    act(() =>
      root.render(
        createElement(AddItemModal, { existingItems: [piece], editItem: piece, settings: DEFAULT_SETTINGS, onSave, onClose: () => {} })
      )
    );
    const save = [...host.querySelectorAll('button')].find((b) => b.textContent?.includes('Save Changes'))!;
    await act(async () => save.click());
    expect(onSave).toHaveBeenCalledOnce();
    expect(host.querySelector('[role="alert"]')?.textContent).toContain('out of storage');
    expect(save.disabled).toBe(false);
  });
});

describe('AddItemModal given an order screenshot', () => {
  it('hands it to Import Order, and never sends the page to AI', async () => {
    const order = { file: new Blob(['x'], { type: 'image/png' }), read: { items: [], text: '', lines: [], photosFor: () => [] } };
    vi.mocked(spotOrder).mockResolvedValue(order);
    const onOrderFound = vi.fn();
    act(() =>
      root.render(
        createElement(AddItemModal, {
          existingItems: [],
          settings: { ...DEFAULT_SETTINGS, geminiApiKey: 'test' },
          onSave: async () => {},
          onOrderFound,
          onClose: () => {},
        })
      )
    );
    const input = host.querySelector<HTMLInputElement>('input[type=file]')!;
    Object.defineProperty(input, 'files', { value: [new File(['x'], 'shot.png', { type: 'image/png' })] });
    await act(async () => void input.dispatchEvent(new Event('change', { bubbles: true })));
    expect(onOrderFound).toHaveBeenCalledWith(order);
    expect(analyzeGarmentWithAI).not.toHaveBeenCalled();
  });
});
