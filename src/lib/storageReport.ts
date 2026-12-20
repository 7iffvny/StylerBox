// How much space the closet takes: on this device (IndexedDB, split into photos and the
// rest) and in cloud sync (the files in the Supabase photos bucket). Free Supabase projects
// get 1 GB of file storage and 500 MB of database.
import type { SupabaseClient } from '@supabase/supabase-js';
import { LOCAL_STORES } from './cloudSync';
import { PHOTO_FIELDS, SYNC_KINDS, type SyncKind, type SyncRecord } from './syncPlan';
import { BUCKET } from './supabaseSync';

export const FREE_FILE_STORAGE_BYTES = 1024 ** 3;
export const FREE_DATABASE_BYTES = 500 * 1024 ** 2;

export interface KindUsage {
  kind: SyncKind;
  count: number;
  photoBytes: number;
  photoCount: number;
  dataBytes: number;
}

/** Bytes of a stored photo: data URLs are base64, so about 3/4 of their length. */
export function dataUrlBytes(url: string): number {
  const comma = url.indexOf(',');
  if (comma < 0) return url.length;
  const body = url.length - comma - 1;
  return url.slice(0, comma).includes(';base64') ? Math.floor((body * 3) / 4) : body;
}

/** Sizes of one kind of record, with photos counted apart from everything else. */
export function measureRecords(kind: SyncKind, records: SyncRecord[]): KindUsage {
  let photoBytes = 0;
  let photoCount = 0;
  let dataBytes = 0;
  for (const record of records) {
    const rest: Record<string, unknown> = { ...record };
    for (const field of PHOTO_FIELDS[kind]) {
      const value = record[field];
      if (typeof value === 'string' && value.startsWith('data:')) {
        photoBytes += dataUrlBytes(value);
        photoCount++;
        delete rest[field];
      }
    }
    dataBytes += JSON.stringify(rest).length;
  }
  return { kind, count: records.length, photoBytes, photoCount, dataBytes };
}

export interface DeviceUsage {
  kinds: KindUsage[];
  photoBytes: number;
  dataBytes: number;
  /** What the browser says the whole site uses, app files included. */
  browserUsedBytes?: number;
  browserQuotaBytes?: number;
}

export async function measureDevice(): Promise<DeviceUsage> {
  const kinds: KindUsage[] = [];
  for (const kind of SYNC_KINDS) {
    const records = await LOCAL_STORES[kind].getAll().catch(() => [] as SyncRecord[]);
    kinds.push(measureRecords(kind, records));
  }
  let browserUsedBytes: number | undefined;
  let browserQuotaBytes: number | undefined;
  try {
    const est = await navigator.storage?.estimate?.();
    browserUsedBytes = est?.usage;
    browserQuotaBytes = est?.quota;
  } catch {
    // Not available in this browser.
  }
  return {
    kinds,
    photoBytes: kinds.reduce((s, k) => s + k.photoBytes, 0),
    dataBytes: kinds.reduce((s, k) => s + k.dataBytes, 0),
    browserUsedBytes,
    browserQuotaBytes,
  };
}

export interface CloudUsage {
  fileBytes: number;
  fileCount: number;
}

interface ListedObject {
  name: string;
  id: string | null;
  metadata?: { size?: number } | null;
}

/** Adds up the files in the signed-in user's folder of the photos bucket. */
export async function measureCloud(
  supabase: SupabaseClient,
  userId: string,
  onProgress?: (done: number, total: number) => void
): Promise<CloudUsage> {
  const bucket = supabase.storage.from(BUCKET);
  const list = async (path: string): Promise<ListedObject[]> => {
    const out: ListedObject[] = [];
    for (let offset = 0; ; offset += 1000) {
      const { data, error } = await bucket.list(path, { limit: 1000, offset });
      if (error) throw error;
      out.push(...((data ?? []) as ListedObject[]));
      if (!data || data.length < 1000) break;
    }
    return out;
  };

  // Files sit at <user>/<kind>/<record id>/<photo field>.
  const folders: string[] = [];
  for (const kind of SYNC_KINDS) {
    if (PHOTO_FIELDS[kind].length === 0) continue;
    for (const entry of await list(`${userId}/${kind}`)) {
      if (entry.id === null) folders.push(`${userId}/${kind}/${entry.name}`);
    }
  }
  let fileBytes = 0;
  let fileCount = 0;
  let done = 0;
  const queue = [...folders];
  const worker = async () => {
    for (let path = queue.shift(); path; path = queue.shift()) {
      for (const file of await list(path)) {
        if (file.id === null) continue;
        fileBytes += file.metadata?.size ?? 0;
        fileCount++;
      }
      onProgress?.(++done, folders.length);
    }
  };
  await Promise.all(Array.from({ length: 6 }, worker));
  return { fileBytes, fileCount };
}
