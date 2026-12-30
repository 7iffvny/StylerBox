import type {
  AppSettings,
  DiaryEntry,
  InspirationPhoto,
  Outfit,
  StyleFeedback,
  Trip,
  WardrobeItem,
} from '../types';
import { DEFAULT_SETTINGS, GEMINI_FREE_MODELS } from './constants';
import { importTrips, loadTrips } from './trips';
import { importImportFixes, loadImportFixes, type ImportFix } from './importFixes';
import { loadRuleRecords, putRuleRecord, type StyleRules } from './styleRules';
import { emitDataChange } from './dataEvents';
import { closetDbName } from './account';

const DB_VERSION = 3;
const STORE_ITEMS = 'items';
const STORE_OUTFITS = 'outfits';
const STORE_DIARY = 'diary';
const STORE_INSPIRATION = 'inspiration';
const STORE_FEEDBACK = 'styleFeedback';
const SETTINGS_KEY = 'stylerbox_settings_v1';

let dbPromise: Promise<IDBDatabase> | null = null;
let openName = '';

function openDB(): Promise<IDBDatabase> {
  // Each account on this device has its own database (see account.ts).
  const name = closetDbName();
  if (dbPromise && openName === name) return dbPromise;
  openName = name;
  dbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(name, DB_VERSION);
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
      if (!db.objectStoreNames.contains(STORE_DIARY)) {
        const store = db.createObjectStore(STORE_DIARY, { keyPath: 'id' });
        store.createIndex('date', 'date', { unique: false });
      }
      // Version 3: the style board. Older stores are left as they are.
      if (!db.objectStoreNames.contains(STORE_INSPIRATION)) {
        db.createObjectStore(STORE_INSPIRATION, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_FEEDBACK)) {
        db.createObjectStore(STORE_FEEDBACK, { keyPath: 'id' });
      }
    };
    request.onsuccess = () => {
      const db = request.result;
      // A newer version of the app opened in another tab: let it upgrade, and reopen next time.
      db.onversionchange = () => {
        db.close();
        dbPromise = null;
      };
      // The browser can drop the connection itself (iPhones do, in the background): reopen next time.
      db.onclose = () => {
        dbPromise = null;
      };
      resolve(db);
    };
    request.onerror = () => {
      // Don't keep a failed open: the next call tries again.
      dbPromise = null;
      reject(request.error);
    };
  });
  return dbPromise;
}

/** The error a failed write gives, in words; running out of storage is the likely one. */
export function writeError(error: DOMException | null): Error & { cause?: unknown } {
  const message =
    error?.name === 'QuotaExceededError'
      ? "StylerBox is out of storage on this device, so this wasn't saved. Free some space (Settings > Storage) and try again."
      : "That couldn't be saved on this device. Please try again.";
  // Error's own `cause` option is ES2022; the app targets ES2020.
  return Object.assign(new Error(message), { name: 'SaveError', cause: error ?? undefined });
}

/** What to tell someone when adding something failed: why it couldn't be saved, or else `otherwise`. */
export function whySaveFailed(err: unknown, otherwise: string): string {
  return err instanceof Error && err.name === 'SaveError' ? err.message : otherwise;
}

/**
 * Runs one request in its own transaction. It settles when the transaction does: a write
 * counts as saved only once it's committed. A write the browser accepts can still fail at
 * commit (most often when storage is full), and that has to be an error, not "saved".
 */
export function txPromise<T>(
  storeName: string,
  mode: IDBTransactionMode,
  fn: (store: IDBObjectStore) => IDBRequest<T>
): Promise<T> {
  return openDB().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const tx = db.transaction(storeName, mode);
        const req = fn(tx.objectStore(storeName));
        tx.oncomplete = () => {
          if (mode === 'readwrite') emitDataChange();
          resolve(req.result);
        };
        // onerror runs first for a failed request; onabort catches a failed commit too.
        tx.onabort = () => reject(writeError(tx.error ?? req.error));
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

/** Saves several pieces together: all of them, or none when there's no room. */
export async function saveItems(items: WardrobeItem[]): Promise<void> {
  if (!items.length) return;
  await txPromise(STORE_ITEMS, 'readwrite', (s) => items.map((item) => s.put(item))[0]);
}

const PHOTO_PARTS = ['imageDataUrl', 'thumbnailDataUrl', 'fingerprint', 'photoSource', 'originalImageDataUrl'] as const;

/** The piece as it is now, with only what differs between `was` and `next` changed on it. */
function withChange(now: WardrobeItem, was: WardrobeItem, next: WardrobeItem, photoWins: boolean): WardrobeItem {
  const merged = { ...now } as Record<string, unknown>;
  const [before, after] = [was, next] as unknown as Array<Record<string, unknown>>;
  // A photo worked out from one that has been replaced since is out of date.
  const stale = !photoWins && now.imageDataUrl !== was.imageDataUrl && next.imageDataUrl !== was.imageDataUrl;
  for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
    if (stale && (PHOTO_PARTS as readonly string[]).includes(key)) continue;
    if (JSON.stringify(before[key]) !== JSON.stringify(after[key])) merged[key] = after[key];
  }
  if (now.updatedAt > next.updatedAt) merged.updatedAt = now.updatedAt;
  return merged as unknown as WardrobeItem;
}

/**
 * Saves a change to a piece that took a while to work out (a photo from the store, a form that
 * was open): `was` is the piece it was worked out from. Whatever else changed on the piece
 * meanwhile stays. Returns the piece as saved, or null when it has been deleted. `photoWins` is
 * for a photo she picked herself, which counts whatever happened to the old one.
 */
export async function changeItem(next: WardrobeItem, was: WardrobeItem, photoWins = false): Promise<WardrobeItem | null> {
  let saved: WardrobeItem | null = null;
  await txPromise(STORE_ITEMS, 'readwrite', (store) => {
    const req = store.get(next.id) as IDBRequest<WardrobeItem | undefined>;
    req.onsuccess = () => {
      if (!req.result) return;
      saved = withChange(req.result, was, next, photoWins);
      store.put(saved);
    };
    return req;
  });
  return saved;
}

/**
 * Changes a few pieces in one go, reading only those: the whole closet with its photos is tens of
 * megabytes. Returns them as saved; one that's gone is left out.
 */
export async function changeItems(ids: string[], change: (now: WardrobeItem) => WardrobeItem): Promise<WardrobeItem[]> {
  const saved: WardrobeItem[] = [];
  const wanted = [...new Set(ids)];
  if (!wanted.length) return saved;
  await txPromise(STORE_ITEMS, 'readwrite', (store) =>
    wanted.map((id) => {
      const req = store.get(id) as IDBRequest<WardrobeItem | undefined>;
      req.onsuccess = () => {
        if (!req.result) return;
        const next = change(req.result);
        saved.push(next);
        store.put(next);
      };
      return req;
    })[0]
  );
  return saved;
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

export async function getAllDiaryEntries(): Promise<DiaryEntry[]> {
  const entries = await txPromise<DiaryEntry[]>(STORE_DIARY, 'readonly', (s) =>
    s.getAll()
  );
  return entries.sort(
    (a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt)
  );
}

export async function saveDiaryEntry(entry: DiaryEntry): Promise<void> {
  await txPromise(STORE_DIARY, 'readwrite', (s) => s.put(entry));
}

export async function deleteDiaryEntry(id: string): Promise<void> {
  await txPromise(STORE_DIARY, 'readwrite', (s) => s.delete(id));
}

export async function clearAllDiaryEntries(): Promise<void> {
  await txPromise(STORE_DIARY, 'readwrite', (s) => s.clear());
}

export async function getAllInspiration(): Promise<InspirationPhoto[]> {
  const photos = await txPromise<InspirationPhoto[]>(STORE_INSPIRATION, 'readonly', (s) =>
    s.getAll()
  );
  return photos.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function saveInspiration(photo: InspirationPhoto): Promise<void> {
  await txPromise(STORE_INSPIRATION, 'readwrite', (s) => s.put(photo));
}

export async function deleteInspiration(id: string): Promise<void> {
  await txPromise(STORE_INSPIRATION, 'readwrite', (s) => s.delete(id));
}

export async function clearAllInspiration(): Promise<void> {
  await txPromise(STORE_INSPIRATION, 'readwrite', (s) => s.clear());
}

export async function getAllStyleFeedback(): Promise<StyleFeedback[]> {
  const entries = await txPromise<StyleFeedback[]>(STORE_FEEDBACK, 'readonly', (s) =>
    s.getAll()
  );
  return entries.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function saveStyleFeedback(entry: StyleFeedback): Promise<void> {
  await txPromise(STORE_FEEDBACK, 'readwrite', (s) => s.put(entry));
}

export async function deleteStyleFeedback(id: string): Promise<void> {
  await txPromise(STORE_FEEDBACK, 'readwrite', (s) => s.delete(id));
}

export async function clearAllStyleFeedback(): Promise<void> {
  await txPromise(STORE_FEEDBACK, 'readwrite', (s) => s.clear());
}

export function toLocalDateKey(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function loadSettings(): AppSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    // serperApiKey: an old web-search key setting that was removed; dropped on the next save.
    const { serperApiKey: _removed, ...saved } = JSON.parse(raw);
    const settings: AppSettings = { ...DEFAULT_SETTINGS, ...saved };
    // Old saves can hold a retired or paid model (e.g. gemini-2.0-flash): use the free default.
    if (!GEMINI_FREE_MODELS.some((m) => m.id === settings.geminiModel)) {
      settings.geminiModel = DEFAULT_SETTINGS.geminiModel;
    }
    return settings;
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(settings: AppSettings): void {
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
}

export function generateId(prefix = 'item'): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export interface BackupPayload {
  version: 1 | 2 | 3;
  exportedAt: string;
  items: WardrobeItem[];
  outfits: Outfit[];
  diary?: DiaryEntry[];
  /** Added in version 3. Older backups don't have these. */
  inspiration?: InspirationPhoto[];
  styleFeedback?: StyleFeedback[];
  /** Trip packing lists. Older backups don't have these. */
  trips?: Trip[];
  /** Fixes made on the import screen, remembered per store. */
  importFixes?: ImportFix[];
  /** Her rules for the stylist (one record at most). */
  styleRules?: StyleRules[];
}

export async function exportBackup(): Promise<BackupPayload> {
  const [items, outfits, diary, inspiration, styleFeedback] = await Promise.all([
    getAllItems(),
    getAllOutfits(),
    getAllDiaryEntries(),
    getAllInspiration(),
    getAllStyleFeedback(),
  ]);
  return {
    version: 3,
    exportedAt: new Date().toISOString(),
    items,
    outfits,
    diary,
    inspiration,
    styleFeedback,
    trips: loadTrips(),
    importFixes: loadImportFixes(),
    styleRules: loadRuleRecords(),
  };
}

/** Adds a backup's records to what's here; a record with the same id is overwritten. */
export async function importBackup(payload: BackupPayload): Promise<{
  itemsCount: number;
  outfitsCount: number;
  diaryCount: number;
  inspirationCount: number;
}> {
  if (!payload || !Array.isArray(payload.items)) {
    throw new Error('Invalid backup file format.');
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
  const diary = Array.isArray(payload.diary) ? payload.diary : [];
  for (const entry of diary) {
    if (entry && entry.id && entry.date && Array.isArray(entry.itemIds)) {
      await saveDiaryEntry(entry);
    }
  }
  const inspiration = Array.isArray(payload.inspiration) ? payload.inspiration : [];
  for (const photo of inspiration) {
    if (photo && photo.id && photo.imageDataUrl && Array.isArray(photo.colors)) {
      await saveInspiration(photo);
    }
  }
  const feedback = Array.isArray(payload.styleFeedback) ? payload.styleFeedback : [];
  for (const entry of feedback) {
    if (entry && entry.id && (entry.verdict === 'saved' || entry.verdict === 'skipped')) {
      await saveStyleFeedback({
        ...entry,
        colors: Array.isArray(entry.colors) ? entry.colors : [],
        patterns: Array.isArray(entry.patterns) ? entry.patterns : [],
      });
    }
  }
  if (Array.isArray(payload.trips)) importTrips(payload.trips);
  if (Array.isArray(payload.importFixes)) importImportFixes(payload.importFixes);
  if (Array.isArray(payload.styleRules)) payload.styleRules.forEach(putRuleRecord);
  return {
    itemsCount: payload.items.length,
    outfitsCount: outfits.length,
    diaryCount: diary.length,
    inspirationCount: inspiration.length,
  };
}
