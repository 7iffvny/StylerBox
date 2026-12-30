import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { makeItem } from '../test/factories';

vi.mock('./vision', () => ({ loadImageElement: vi.fn(async () => ({ naturalWidth: 720, naturalHeight: 960 })) }));

const draw = vi.fn();
let made = 0;

beforeEach(() => {
  made = 0;
  draw.mockClear();
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ drawImage: draw } as never);
  HTMLCanvasElement.prototype.toBlob = (done) => done({ arrayBuffer: async () => new ArrayBuffer(8) } as Blob);
  URL.createObjectURL = () => `blob:${++made}`;
  URL.revokeObjectURL = vi.fn();
});
afterEach(() => vi.restoreAllMocks());

/** The module as a new visit loads it, with nothing in memory. */
const visit = async () => {
  vi.resetModules();
  return import('./tiles');
};
const photo = (letter: string) => `data:image/jpeg;base64,${letter.repeat(5000)}`;

it('makes one small square per photo, keeps it for the next visit, and makes a new photo a new one', async () => {
  const piece = makeItem({ id: 'tile-tee', thumbnailDataUrl: photo('A') });
  let tiles = await visit();
  tiles.prepareTiles([piece]);
  expect(tiles.tileFor(piece)).toBeUndefined();
  await vi.waitFor(() => expect(tiles.tileFor(piece)).toMatch(/^blob:/));
  expect(draw).toHaveBeenCalledTimes(1);
  expect(draw.mock.calls[0].slice(1)).toEqual([0, 120, 720, 720, 0, 0, 360, 360]);
  await new Promise((r) => setTimeout(r, 30));

  tiles = await visit();
  tiles.prepareTiles([piece]);
  await vi.waitFor(() => expect(tiles.tileFor(piece)).toMatch(/^blob:/));
  expect(draw).toHaveBeenCalledTimes(1);

  const again = { ...piece, thumbnailDataUrl: photo('B') };
  expect(tiles.tileFor(again)).toBeUndefined();
  tiles.prepareTiles([again]);
  await vi.waitFor(() => expect(tiles.tileFor(again)).toMatch(/^blob:/));
  expect(draw).toHaveBeenCalledTimes(2);
});

it('falls back to the photo itself when no tile can be made', async () => {
  HTMLCanvasElement.prototype.toBlob = (done) => done(null);
  const piece = makeItem({ id: 'tile-broken', thumbnailDataUrl: photo('C') });
  const tiles = await visit();
  tiles.prepareTiles([piece]);
  await vi.waitFor(() => expect(tiles.tileFor(piece)).toBe(piece.thumbnailDataUrl));
});
