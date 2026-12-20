import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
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
