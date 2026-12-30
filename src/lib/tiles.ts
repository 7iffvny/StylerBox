// Small square copies of the pieces' photos for screens that show many at once (Log Outfit, the
// Diary, Create). A piece's own thumbnail is 720 x 960 and lives inside a text string of a hundred
// thousand letters: putting 134 of those on an iPhone's screen froze it for seconds, and every
// typed letter or tap put some of them there again. A tile is a small file the browser loads by a
// short address. Made once per photo and kept on this device only, in its own database: like
// lookCache.ts, it can always be made again, so it's left out of backups and sync.
import type { WardrobeItem } from '../types';
import { photoSig } from './lookCache';
import { loadImageElement } from './vision';

/** Sharp in a tile about 126 points wide on a phone with three pixels to a point. */
export const TILE_PX = 360;

const DB_NAME = 'stylerbox_tiles';
const STORE = 'tiles';

export interface TileRecord {
  id: string;
  /** Which photo it was made from; a new photo gets a new tile. */
  sig: string;
  /** The JPEG's bytes: some iPhones can't keep a Blob in a database. */
  bytes: ArrayBuffer;
}

interface Tile {
  /** The photo it was made from. */
  photo: string;
  /** Its short address, or the photo itself when no tile could be made. */
  url: string;
}

const photoOf = (item: WardrobeItem) => item.thumbnailDataUrl || item.imageDataUrl;

const tiles = new Map<string, Tile>();
const listeners = new Map<string, Set<() => void>>();
let kept: Promise<Map<string, TileRecord>> | null = null;
let queue: WardrobeItem[] = [];
let working = false;

function openDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: 'id' });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function withStore<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDB();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const req = run(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(req.result);
      tx.onabort = () => reject(tx.error ?? req.error);
    });
  } finally {
    db.close();
  }
}

/** The tiles kept from earlier visits. None when they can't be read: they're just made again. */
function keptTiles(): Promise<Map<string, TileRecord>> {
  kept ??= withStore<TileRecord[]>('readonly', (s) => s.getAll())
    .then((records) => new Map(records.map((r) => [r.id, r])))
    .catch(() => new Map());
  return kept;
}

/** The middle of a photo as a small square JPEG, the way a square tile shows it. */
async function drawTile(photo: string): Promise<Blob> {
  const img = await loadImageElement(photo);
  const side = Math.min(img.naturalWidth, img.naturalHeight);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = Math.min(TILE_PX, side);
  const ctx = canvas.getContext('2d');
  if (!ctx || !side) throw new Error('This photo could not be drawn.');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/jpeg', 0.85));
  if (!blob) throw new Error('This photo could not be made small.');
  return blob;
}

async function makeTile(item: WardrobeItem): Promise<void> {
  const photo = photoOf(item);
  let url = photo;
  // Drawn swatches are small already, and stay sharp as they are.
  if (/^data:image\/(?!svg)/.test(photo)) {
    try {
      const sig = photoSig(photo);
      const have = (await keptTiles()).get(item.id);
      if (have?.sig === sig) url = URL.createObjectURL(new Blob([have.bytes], { type: 'image/jpeg' }));
      else {
        const blob = await drawTile(photo);
        url = URL.createObjectURL(blob);
        const record = { id: item.id, sig, bytes: await blob.arrayBuffer() };
        (await keptTiles()).set(item.id, record);
        // Not kept (no room, private mode): it's made again next time.
        void withStore('readwrite', (s) => s.put(record)).catch(() => undefined);
      }
    } catch {
      url = photo;
    }
  }
  const old = tiles.get(item.id);
  tiles.set(item.id, { photo, url });
  listeners.get(item.id)?.forEach((fn) => fn());
  if (old?.url.startsWith('blob:')) URL.revokeObjectURL(old.url);
}

const upToDate = (item: WardrobeItem) => tiles.get(item.id)?.photo === photoOf(item);

async function work(): Promise<void> {
  if (working) return;
  working = true;
  try {
    for (let item = queue.shift(); item; item = queue.shift()) {
      if (upToDate(item)) continue;
      await makeTile(item);
      // Taps and typing go first.
      await new Promise((r) => setTimeout(r, 0));
    }
  } finally {
    working = false;
  }
}

/** Gets these pieces' tiles ready, a photo at a time, ahead of any already waiting. */
export function prepareTiles(items: WardrobeItem[]): void {
  const wanted = items.filter((i) => photoOf(i) && !upToDate(i));
  if (!wanted.length) return;
  const ids = new Set(wanted.map((i) => i.id));
  queue = [...wanted, ...queue.filter((i) => !ids.has(i.id))];
  void work();
}

/** A piece's tile, once there is one for the photo it has now. */
export function tileFor(item: WardrobeItem): string | undefined {
  return upToDate(item) ? tiles.get(item.id)!.url : undefined;
}

/** Calls `fn` when this piece's tile is made. */
export function onTile(id: string, fn: () => void): () => void {
  const set = listeners.get(id) ?? new Set();
  listeners.set(id, set.add(fn));
  return () => {
    set.delete(fn);
    if (!set.size) listeners.delete(id);
  };
}

/** Forgets every tile, when the closet they came from is cleared. */
export async function clearTiles(): Promise<void> {
  queue = [];
  for (const { url } of tiles.values()) if (url.startsWith('blob:')) URL.revokeObjectURL(url);
  tiles.clear();
  kept = null;
  await withStore('readwrite', (s) => s.clear());
}
