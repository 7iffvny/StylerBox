import { act, createElement, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { beforeEach, expect, it, vi } from 'vitest';
import { clearLooks, getItemLooks } from '../lib/lookCache';
import { makeItem } from '../test/factories';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const reader = vi.hoisted(() => ({ now: 0, most: 0, read: [] as string[] }));
vi.mock('../lib/lookAlike', () => ({
  loadLookModels: async () => undefined,
  lookOfItem: async ({ id }: { id: string }) => {
    reader.most = Math.max(reader.most, ++reader.now);
    await new Promise((r) => setTimeout(r, 15));
    reader.now--;
    reader.read.push(id);
    return { look: new Float32Array([1, 0]), hex: '#112233' };
  },
}));
const { useLookAlike } = await import('./useLookAlike');

const items = Array.from({ length: 8 }, (_, i) => makeItem({ thumbnailDataUrl: `data:image/jpeg;base64,${i}` }));
let status = '';
function Probe() {
  const state = useLookAlike(items, []);
  useEffect(() => {
    status = state.status;
  });
  return null;
}
const wait = (ms: number) => act(async () => new Promise((r) => setTimeout(r, ms)));
/** Opens the screen that reads, and returns how to leave it. */
const open = async () => {
  const root = createRoot(document.createElement('div'));
  await act(async () => root.render(createElement(Probe)));
  return () => act(async () => root.unmount());
};

beforeEach(async () => {
  await clearLooks();
  localStorage.setItem('stylerbox_photo_match_v1', '1');
});

// On her phone each visit to Outfits started another pass, and the old ones went on behind the Diary.
it('stops reading when the screen closes, and goes on from there one piece at a time', async () => {
  const leave = await open();
  await wait(50);
  await leave();
  await wait(40);
  const before = reader.read.length;
  expect(before).toBeGreaterThan(0);
  expect(before).toBeLessThan(items.length);
  await wait(80);
  expect(reader.read).toHaveLength(before);

  await (await open())();
  const leaveLast = await open();
  await vi.waitFor(async () => {
    await wait(20);
    expect(status).toBe('ready');
  }, 3000);
  await leaveLast();
  expect(await getItemLooks()).toHaveLength(items.length);
  // Leaving mid-piece and coming straight back can overlap by that one piece, never by a whole pass.
  expect(reader.read.length).toBeLessThanOrEqual(items.length + 1);
  expect(reader.most).toBeLessThanOrEqual(2);
});
