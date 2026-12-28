// Keeps what photo matching read from each photo, on this device only, so each photo is read
// once. It can always be worked out again from the photos, so it is left out of backups and sync,
// and is kept in its own database: clearing it never touches the closet.
import type { FoundPiece } from './lookAlike';

const DB_NAME = 'stylerbox_looks';
const DB_VERSION = 1;
const STORE_ITEMS = 'items';
const STORE_PHOTOS = 'photos';

export interface ItemLookRecord {
  id: string;
  /** Which photo it was read from; a new photo is read again. */
  sig: string;
  look: Float32Array;
  /** The piece's main colour in that photo, when the piece could be found in it. */
  hex?: string;
}

export interface PhotoLookRecord {
  id: string;
  sig: string;
  pieces: FoundPiece[];
}

/** A short fingerprint of a photo's data, to notice when a piece gets a new photo. */
export function photoSig(dataUrl: string): string {
  let h = 0x811c9dc5;
  const step = Math.max(1, Math.floor(dataUrl.length / 4000));
  for (let i = 0; i < dataUrl.length; i += step) {
    h ^= dataUrl.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return `${dataUrl.length}:${(h >>> 0).toString(36)}`;
}

/**
 * Bumped when what's read from outfit photos changes, so photos read before are read again.
 * p2: each piece's colours come from its main shades, not the average of its pixels (a black
 * shirt over a white tee averaged to grey). p3: bottoms say whether they're shorts. p4: each photo of a
 * collage is read on its own, and a tee under an open shirt is its own piece.
 */
export const PIECES_VERSION = 'p4';

/** The signature an outfit photo's pieces are saved under: the version and the photo's sig. */
export function piecesSig(dataUrl: string): string {
  return `${PIECES_VERSION}:${photoSig(dataUrl)}`;
}

/** The same for closet pieces. i2: every piece is cut out of its photo, and its colour there is kept. */
export const ITEMS_VERSION = 'i2';

/** The signature a closet piece's look is saved under. */
export function itemSig(dataUrl: string): string {
  return `${ITEMS_VERSION}:${photoSig(dataUrl)}`;
}

let dbPromise: Promise<IDBDatabase> | null = null;

function openDB(): Promise<IDBDatabase> {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE_ITEMS)) db.createObjectStore(STORE_ITEMS, { keyPath: 'id' });
        if (!db.objectStoreNames.contains(STORE_PHOTOS)) db.createObjectStore(STORE_PHOTOS, { keyPath: 'id' });
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    dbPromise.catch(() => {
      dbPromise = null;
    });
  }
  return dbPromise;
}

function run<T>(store: string, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return openDB().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const tx = db.transaction(store, mode);
        const req = fn(tx.objectStore(store));
        tx.oncomplete = () => resolve(req.result);
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error);
      })
  );
}

export const getItemLooks = () => run<ItemLookRecord[]>(STORE_ITEMS, 'readonly', (s) => s.getAll());
export const getPhotoLooks = () => run<PhotoLookRecord[]>(STORE_PHOTOS, 'readonly', (s) => s.getAll());
export const putItemLook = (r: ItemLookRecord) => run(STORE_ITEMS, 'readwrite', (s) => s.put(r)).then(() => undefined);
export const putPhotoLook = (r: PhotoLookRecord) => run(STORE_PHOTOS, 'readwrite', (s) => s.put(r)).then(() => undefined);

/** Drops what was read from pieces and photos that are gone. */
export async function pruneLooks(itemIds: Set<string>, photoIds: Set<string>): Promise<void> {
  const [items, photos] = await Promise.all([getItemLooks(), getPhotoLooks()]);
  await Promise.all([
    ...items.filter((r) => !itemIds.has(r.id)).map((r) => run(STORE_ITEMS, 'readwrite', (s) => s.delete(r.id))),
    ...photos.filter((r) => !photoIds.has(r.id)).map((r) => run(STORE_PHOTOS, 'readwrite', (s) => s.delete(r.id))),
  ]);
}

/** Forgets everything photo matching read, e.g. when it's turned off. */
export async function clearLooks(): Promise<void> {
  await Promise.all([
    run(STORE_ITEMS, 'readwrite', (s) => s.clear()),
    run(STORE_PHOTOS, 'readwrite', (s) => s.clear()),
  ]);
}
