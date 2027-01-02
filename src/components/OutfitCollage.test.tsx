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

it('tries again when the phone draws a blank picture at first, so the gap is never black', async () => {
  let draws = 0;
  const ctx = {
    drawImage: () => void draws++,
    getImageData: (_x: number, _y: number, w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4).fill(draws > 1 ? 200 : 0).map((v, i) => (i % 4 === 3 && draws > 1 ? 255 : v)) }),
  };
  const getContext = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx as never);
  const host = document.createElement('div');
  const root = createRoot(host);
  const piece = makeItem({ imageDataUrl: 'data:image/jpeg;base64,x' });
  act(() => root.render(createElement(OutfitCollage, { pieces: [piece], onSelectItem: () => {} })));
  const img = host.querySelector('img')!;
  Object.defineProperties(img, { naturalWidth: { value: 300 }, naturalHeight: { value: 400 } });
  await act(async () => {
    img.dispatchEvent(new Event('load'));
    await new Promise((r) => setTimeout(r, 250));
  });
  expect(draws).toBe(2);
  const style = host.querySelector('button')!.getAttribute('style') ?? '';
  expect(style).toContain('rgb(200, 200, 200)');
  expect(style).not.toContain('rgb(0, 0, 0)');
  act(() => root.unmount());
  getContext.mockRestore();
});
