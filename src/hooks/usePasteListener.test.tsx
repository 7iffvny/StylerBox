import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { usePasteListener } from './usePasteListener';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function Listener({ label, enabled, seen }: { label: string; enabled?: boolean; seen: string[] }) {
  usePasteListener(() => seen.push(label), enabled);
  return null;
}

let root: Root;
let host: HTMLDivElement;
beforeEach(() => {
  host = document.createElement('div');
  root = createRoot(host);
});
afterEach(() => act(() => root.unmount()));

const paste = () => window.dispatchEvent(new Event('paste'));

describe('usePasteListener', () => {
  it("calls the newest handler, so a paste sees what's on screen now", () => {
    const seen: string[] = [];
    act(() => root.render(createElement(Listener, { label: 'first render', seen })));
    // Like editing a piece on Import Order's review screen: the screen re-renders.
    act(() => root.render(createElement(Listener, { label: 'after an edit', seen })));
    paste();
    expect(seen).toEqual(['after an edit']);
  });

  it('listens only while enabled, and stops once gone', () => {
    const seen: string[] = [];
    act(() => root.render(createElement(Listener, { label: 'x', enabled: false, seen })));
    paste();
    act(() => root.render(createElement(Listener, { label: 'x', enabled: true, seen })));
    paste();
    act(() => root.render(createElement('div')));
    paste();
    expect(seen).toEqual(['x']);
  });
});
