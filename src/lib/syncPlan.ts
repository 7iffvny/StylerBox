// Pure helpers for cloud sync: fingerprints of records, splitting photos out, and
// deciding what to push or pull. No network or database here, so it's easy to test.

export const SYNC_KINDS = ['items', 'outfits', 'diary', 'inspiration', 'styleFeedback', 'trips', 'importFixes', 'styleRules'] as const;
export type SyncKind = (typeof SYNC_KINDS)[number];

/** Fields that hold photos. They go to cloud file storage, not the database row. */
export const PHOTO_FIELDS: Record<SyncKind, readonly string[]> = {
  items: ['imageDataUrl', 'thumbnailDataUrl', 'originalImageDataUrl'],
  outfits: [],
  diary: [],
  inspiration: ['imageDataUrl', 'thumbnailDataUrl'],
  styleFeedback: [],
  trips: [],
  importFixes: [],
  styleRules: [],
};

export type SyncRecord = { id: string } & Record<string, unknown>;

export function recordKey(kind: SyncKind, id: string): string {
  return `${kind}:${id}`;
}

/** JSON with keys sorted, so the same record always gives the same text. */
export function stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value) ?? 'null';
  }
  if (Array.isArray(value)) {
    return `[${value.map((v) => (v === undefined ? 'null' : stableStringify(v))).join(',')}]`;
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj)
    .filter((k) => obj[k] !== undefined)
    .sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(obj[k])}`).join(',')}}`;
}

async function sha256(text: string): Promise<string> {
  const bytes = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

export async function hashRecord(record: SyncRecord): Promise<string> {
  return sha256(stableStringify(record));
}

/** When the record last changed, as best we can tell. Used only to settle conflicts. */
export function modifiedAt(record: SyncRecord): string {
  const updated = record.updatedAt;
  const created = record.createdAt;
  if (typeof updated === 'string' && updated) return updated;
  // Import fixes keep theirs as a number.
  if (typeof updated === 'number') return new Date(updated).toISOString();
  if (typeof created === 'string' && created) return created;
  return new Date(0).toISOString();
}

export interface SplitRecord {
  /** The record with photo fields blanked out, for the database row. */
  data: SyncRecord;
  /** Photo field -> data URL, only for fields that have a photo. */
  photos: Record<string, string>;
}

export function splitPhotos(kind: SyncKind, record: SyncRecord): SplitRecord {
  const data: SyncRecord = { ...record };
  const photos: Record<string, string> = {};
  for (const field of PHOTO_FIELDS[kind]) {
    const value = record[field];
    if (typeof value === 'string' && value) {
      photos[field] = value;
      data[field] = '';
    }
  }
  return { data, photos };
}

export async function hashPhotos(photos: Record<string, string>): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const [field, url] of Object.entries(photos)) out[field] = await sha256(url);
  return out;
}

/** What the cloud knows about one record, without its contents. */
export interface RemoteMeta {
  kind: SyncKind;
  id: string;
  hash: string;
  deleted: boolean;
  modifiedAt: string;
  /** Photo field -> fingerprint of the photo stored for it. */
  photos: Record<string, string>;
}

/** What this device knows about one record. */
export interface LocalMeta {
  kind: SyncKind;
  id: string;
  hash: string;
  modifiedAt: string;
}

/** Fingerprints from the last time this record was in step on both sides. */
interface LedgerEntry {
  local: string;
  remote: string;
}

export type Ledger = Record<string, LedgerEntry>;

export type SyncAction =
  | { type: 'push'; kind: SyncKind; id: string }
  | { type: 'pull'; kind: SyncKind; id: string }
  | { type: 'pushDelete'; kind: SyncKind; id: string }
  | { type: 'deleteLocal'; kind: SyncKind; id: string }
  /** Both sides already match: just remember that. */
  | { type: 'remember'; kind: SyncKind; id: string }
  /** Gone on both sides: forget it. */
  | { type: 'forget'; kind: SyncKind; id: string };

/**
 * Compares this device, the cloud and what was in step last time, and decides what to do
 * with each record. If both sides changed the same record, the newer one wins
 * (the cloud wins a tie). A deletion on one side beats an untouched copy on the other,
 * but an edit beats a deletion, so nothing you just changed disappears.
 */
export function planSync(local: LocalMeta[], remote: RemoteMeta[], ledger: Ledger): SyncAction[] {
  const localMap = new Map(local.map((m) => [recordKey(m.kind, m.id), m]));
  const remoteMap = new Map(remote.map((m) => [recordKey(m.kind, m.id), m]));
  const keys = new Set([...localMap.keys(), ...remoteMap.keys(), ...Object.keys(ledger)]);
  const actions: SyncAction[] = [];

  for (const key of keys) {
    const l = localMap.get(key);
    const r = remoteMap.get(key);
    const entry = ledger[key];
    const sep = key.indexOf(':');
    const kind = key.slice(0, sep) as SyncKind;
    const id = key.slice(sep + 1);
    if (!SYNC_KINDS.includes(kind)) continue;

    const remoteLive = r && !r.deleted ? r : undefined;
    const localChanged = l ? !entry || entry.local !== l.hash : Boolean(entry);
    const remoteChanged = r ? !entry || entry.remote !== r.hash : Boolean(entry);

    if (!l && !remoteLive) {
      // Gone on both sides.
      if (entry) actions.push({ type: 'forget', kind, id });
      continue;
    }

    if (l && remoteLive) {
      if (!localChanged && !remoteChanged) continue;
      if (entry === undefined || (localChanged && remoteChanged)) {
        // New on both sides, or edited on both: same contents? Nothing to move.
        if (!entry && l.hash === remoteLive.hash) {
          actions.push({ type: 'remember', kind, id });
        } else if (l.modifiedAt > remoteLive.modifiedAt) {
          actions.push({ type: 'push', kind, id });
        } else {
          actions.push({ type: 'pull', kind, id });
        }
        continue;
      }
      actions.push({ type: localChanged ? 'push' : 'pull', kind, id });
      continue;
    }

    if (l && !remoteLive) {
      // Only here. Either new, or the cloud deleted it.
      if (r?.deleted && !localChanged) actions.push({ type: 'deleteLocal', kind, id });
      else actions.push({ type: 'push', kind, id });
      continue;
    }

    // Only in the cloud. Either new there, or deleted here.
    if (entry && !remoteChanged) actions.push({ type: 'pushDelete', kind, id });
    else actions.push({ type: 'pull', kind, id });
  }
  return actions;
}
