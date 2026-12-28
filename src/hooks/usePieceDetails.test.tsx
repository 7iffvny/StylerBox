import { act, createElement, useEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { AppSettings, WardrobeItem } from '../types';
import { clearAllItems, getAllItems, loadSettings, saveItem } from '../lib/db';
import { makeItem } from '../test/factories';
import { usePieceDetails, type PieceDetailsState } from './usePieceDetails';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const photo = 'data:image/jpeg;base64,AAAA';
const settings = (over: Partial<AppSettings> = {}): AppSettings => ({ ...loadSettings(), aiProvider: 'gemini', geminiApiKey: 'test-key-not-real', ...over });
const status = (code: number, body = '') => ({ ok: code === 200, status: code, text: async () => '', json: async () => ({ candidates: [{ content: { parts: [{ text: body }] } }] }) });
const all = JSON.stringify({ pieces: [1, 2, 3, 4, 5, 6].map((n) => ({ n, fit: 'slim', length: 'regular', fabric: 'cotton', warmth: 2, dressy: 2, looks: '' })) });

let root: Root;
let state: PieceDetailsState;
let items: WardrobeItem[];
let config: AppSettings;
function Probe() {
  const now = usePieceDetails(items, config, async () => {
    items = await getAllItems();
  });
  useEffect(() => {
    state = now;
  });
  return null;
}
const show = (next: AppSettings) => {
  config = next;
  return act(async () => root.render(createElement(Probe)));
};
const settle = async () => {
  for (let i = 0; i < 12; i++) await act(async () => new Promise((r) => setTimeout(r, 10)));
};

beforeEach(async () => {
  localStorage.clear();
  await clearAllItems();
  for (let i = 0; i < 8; i++) await saveItem(makeItem({ imageDataUrl: photo, thumbnailDataUrl: photo }));
  items = await getAllItems();
  root = createRoot(document.createElement('div'));
});
afterEach(async () => {
  await act(async () => root.unmount());
  vi.unstubAllGlobals();
});

it.each([
  ['before anyone answered', undefined, true],
  ['after a no', false, false],
])('sends no photos %s', async (_, stylistPhotos, asks) => {
  const fetch = vi.fn();
  vi.stubGlobal('fetch', fetch);
  await show(settings({ stylistPhotos }));
  await settle();
  expect(state.shouldAsk).toBe(asks);
  expect(fetch).not.toHaveBeenCalled();
});

it('reads every piece once after a yes, a few at a time', async () => {
  const fetch = vi.fn(async () => status(200, all));
  vi.stubGlobal('fetch', fetch);
  await show(settings({ stylistPhotos: true }));
  await settle();
  expect(fetch).toHaveBeenCalledTimes(2);
  expect((await getAllItems()).every((i) => i.details)).toBe(true);
  expect(state).toMatchObject({ shouldAsk: false, progress: null, paused: null, finished: 8 });
});

it('stops when the free limit is used up, instead of asking again and again', async () => {
  const fetch = vi.fn(async () => status(429));
  vi.stubGlobal('fetch', fetch);
  await show(settings({ stylistPhotos: true }));
  await settle();
  const calls = fetch.mock.calls.length;
  await settle();
  expect(fetch).toHaveBeenCalledTimes(calls);
  expect(state.paused).toBe('limit');
});

it('does not go round in circles over a piece the answer leaves out', async () => {
  const fetch = vi.fn(async () => status(200, '{"pieces":[]}'));
  vi.stubGlobal('fetch', fetch);
  await show(settings({ stylistPhotos: true }));
  await settle();
  expect(fetch).toHaveBeenCalledTimes(2);
});
