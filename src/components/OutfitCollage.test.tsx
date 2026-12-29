import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { OutfitCollage } from './OutfitCollage';
import { makeItem } from '../test/factories';
import type { Category } from '../types';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

it('shows every piece up to six, top and bottoms first, then says how many more', () => {
  const kinds: Category[] = ['shoes', 'outerwear', 'bottoms', 'tops', 'accessories', 'accessories', 'accessories', 'accessories'];
  const pieces = kinds.map((category, i) => makeItem({ id: `p${i}`, name: `${category} ${i}`, category }));
  const host = document.createElement('div');
  const root = createRoot(host);
  const open = vi.fn();
  const draw = (n: number) => act(() => root.render(createElement(OutfitCollage, { pieces: pieces.slice(0, n), onSelectItem: open })));
  const names = () => [...host.querySelectorAll('img')].map((i) => i.alt);

  draw(5);
  expect(names()).toEqual(['tops 3', 'bottoms 2', 'shoes 0', 'outerwear 1', 'accessories 4']);
  expect(host.textContent).toBe('');
  draw(8);
  expect(names()).toHaveLength(6);
  expect(host.textContent).toBe('+2');
  act(() => host.querySelector('button')!.click());
  expect(open).toHaveBeenCalledWith(pieces[3]);
  act(() => root.unmount());
});
