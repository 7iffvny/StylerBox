import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AddItemModal } from './AddItemModal';
import { DEFAULT_SETTINGS, NAMED_COLORS } from '../lib/constants';
import { makeItem } from '../test/factories';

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
          onSave: () => {},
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
      root.render(createElement(AddItemModal, { existingItems: [], settings: DEFAULT_SETTINGS, onSave: () => {}, onClose }))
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
