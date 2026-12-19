import type { AppSettings, Outfit, WardrobeItem } from '../types';
import { DEFAULT_SETTINGS } from './constants';

const DB_NAME = 'stylerbox_db';
const DB_VERSION = 1;
const STORE_ITEMS = 'items';
const STORE_OUTFITS = 'outfits';
const SETTINGS_KEY = 'stylerbox_settings_v1';
const SEEDED_KEY = 'stylerbox_seeded_v1';

let dbPromise: Promise<IDBDatabase> | null = null;

function openDB(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_ITEMS)) {
        const store = db.createObjectStore(STORE_ITEMS, { keyPath: 'id' });
        store.createIndex('category', 'category', { unique: false });
        store.createIndex('createdAt', 'createdAt', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORE_OUTFITS)) {
        const store = db.createObjectStore(STORE_OUTFITS, { keyPath: 'id' });
        store.createIndex('createdAt', 'createdAt', { unique: false });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  return dbPromise;
}

function txPromise<T>(
  storeName: string,
  mode: IDBTransactionMode,
  fn: (store: IDBObjectStore) => IDBRequest<T>
): Promise<T> {
  return openDB().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const tx = db.transaction(storeName, mode);
        const store = tx.objectStore(storeName);
        const req = fn(store);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      })
  );
}

export async function getAllItems(): Promise<WardrobeItem[]> {
  const items = await txPromise<WardrobeItem[]>(STORE_ITEMS, 'readonly', (s) => s.getAll());
  return items.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function saveItem(item: WardrobeItem): Promise<void> {
  await txPromise(STORE_ITEMS, 'readwrite', (s) => s.put(item));
}

export async function deleteItem(id: string): Promise<void> {
  await txPromise(STORE_ITEMS, 'readwrite', (s) => s.delete(id));
}

export async function clearAllItems(): Promise<void> {
  await txPromise(STORE_ITEMS, 'readwrite', (s) => s.clear());
}

export async function getAllOutfits(): Promise<Outfit[]> {
  const outfits = await txPromise<Outfit[]>(STORE_OUTFITS, 'readonly', (s) => s.getAll());
  return outfits.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function saveOutfit(outfit: Outfit): Promise<void> {
  await txPromise(STORE_OUTFITS, 'readwrite', (s) => s.put(outfit));
}

export async function deleteOutfit(id: string): Promise<void> {
  await txPromise(STORE_OUTFITS, 'readwrite', (s) => s.delete(id));
}

export async function clearAllOutfits(): Promise<void> {
  await txPromise(STORE_OUTFITS, 'readwrite', (s) => s.clear());
}

export function loadSettings(): AppSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(settings: AppSettings): void {
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
}

export function hasSeeded(): boolean {
  return localStorage.getItem(SEEDED_KEY) === '1';
}

export function markSeeded(): void {
  localStorage.setItem(SEEDED_KEY, '1');
}

export function generateId(prefix = 'item'): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export interface BackupPayload {
  version: 1;
  exportedAt: string;
  items: WardrobeItem[];
  outfits: Outfit[];
}

export async function exportBackup(): Promise<BackupPayload> {
  const [items, outfits] = await Promise.all([getAllItems(), getAllOutfits()]);
  return {
    version: 1,
    exportedAt: new Date().toISOString(),
    items,
    outfits,
  };
}

export async function importBackup(payload: BackupPayload, replace = false): Promise<{
  itemsCount: number;
  outfitsCount: number;
}> {
  if (!payload || !Array.isArray(payload.items)) {
    throw new Error('Invalid backup file format.');
  }
  if (replace) {
    await Promise.all([clearAllItems(), clearAllOutfits()]);
  }
  for (const item of payload.items) {
    if (item && item.id && item.name) {
      await saveItem(item);
    }
  }
  const outfits = Array.isArray(payload.outfits) ? payload.outfits : [];
  for (const outfit of outfits) {
    if (outfit && outfit.id && outfit.name) {
      await saveOutfit(outfit);
    }
  }
  return { itemsCount: payload.items.length, outfitsCount: outfits.length };
}
