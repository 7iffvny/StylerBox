import { act, createElement, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { PiecePicker } from './PiecePicker';
import { makeItem } from '../test/factories';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const photo = `data:image/jpeg;base64,${'A'.repeat(100_000)}`;
const items = [
  makeItem({ id: 'tee', name: 'Boxy tee', colors: ['Black'], thumbnailDataUrl: photo }),
  makeItem({ id: 'tank', name: 'Ribbed tank', subcategory: 'Tank Top', colors: ['Green'], thumbnailDataUrl: photo }),
  makeItem({ id: 'jeans', name: 'Wide jeans', category: 'bottoms', subcategory: 'Jeans', colors: ['Blue'], thumbnailDataUrl: photo }),
];
const toggled = vi.fn();

function Form() {
  const [picked, setPicked] = useState<string[]>([]);
  const onToggle = (id: string) => {
    toggled(id);
    setPicked((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };
  return createElement(PiecePicker, { items, pickedIds: picked, onToggle, maxHeight: 280, showPicked: true });
}

let root: Root;
let host: HTMLDivElement;
const pieces = () => [...host.querySelectorAll<HTMLButtonElement>('.picker-piece')];
const shown = () => pieces().filter((p) => !p.hidden).map((p) => p.textContent);
const type = (text: string) =>
  act(async () => {
    const box = host.querySelector('input')!;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(box, text);
    box.dispatchEvent(new Event('input', { bubbles: true }));
  });

beforeEach(async () => {
  toggled.mockClear();
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => root.render(createElement(Form)));
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});

it('filters while typing without building any tile again', async () => {
  const before = pieces();
  await type('gr');
  expect(shown()).toEqual(['Ribbed tank']);
  await type('zzz');
  expect(shown()).toEqual([]);
  expect(host.textContent).toContain('Nothing in your closet fits that');
  await type('');
  expect(shown()).toHaveLength(3);
  expect(pieces().every((p, i) => p === before[i])).toBe(true);
});

it('picks and takes out a piece', async () => {
  await act(async () => pieces()[1].click());
  expect(pieces().map((p) => p.ariaPressed ?? p.getAttribute('aria-pressed'))).toEqual(['false', 'true', 'false']);
  await act(async () => host.querySelector<HTMLButtonElement>('.picker-picked-piece')!.click());
  expect(host.querySelector('.picker-picked-piece')).toBeNull();
  expect(toggled.mock.calls).toEqual([['tank'], ['tank']]);
});

it("never puts a piece's full photo in the list, which froze phones", () => {
  expect([...host.querySelectorAll('img')].some((img) => (img.getAttribute('src') ?? '').length > 1000)).toBe(false);
});
