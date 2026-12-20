// Free cloud sync through Tiffany's own Supabase project (free tier).
// The Supabase library is loaded only once sync is set up, so the app stays light
// and fully offline for anyone who never turns it on.
import type { SupabaseClient } from '@supabase/supabase-js';
import type { RemoteMeta, SyncKind, SyncRecord } from './syncPlan';
import type { RemoteRow, SyncRemote } from './cloudSync';

const CLOUD_KEY = 'stylerbox_cloud_v1';
export const TABLE = 'wardrobe_records';
export const BUCKET = 'photos';

export interface CloudConfig {
  /** Project URL, e.g. https://abcd1234.supabase.co */
  url: string;
  /** The project's public "anon" or "publishable" key. Safe to keep in the browser. */
  anonKey: string;
}

export interface CloudState {
  /** Pasted in Settings. Takes priority over a config built into the site. */
  config?: CloudConfig;
  /** Remembered so the sign-in box is filled in next time. */
  email?: string;
  lastSyncAt?: string;
  lastError?: string;
}

export function loadCloudState(): CloudState {
  try {
    const raw = localStorage.getItem(CLOUD_KEY);
    return raw ? (JSON.parse(raw) as CloudState) : {};
  } catch {
    return {};
  }
}

export function saveCloudState(state: CloudState): void {
  localStorage.setItem(CLOUD_KEY, JSON.stringify(state));
}

export function updateCloudState(partial: Partial<CloudState>): CloudState {
  const next = { ...loadCloudState(), ...partial };
  saveCloudState(next);
  return next;
}

/** A config built into the site from GitHub repository variables, if any. */
export function builtInConfig(): CloudConfig | undefined {
  const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
  const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;
  return url && anonKey ? { url, anonKey } : undefined;
}

export function activeConfig(state: CloudState = loadCloudState()): CloudConfig | undefined {
  return state.config ?? builtInConfig();
}

/** Tidies a pasted project URL and checks it looks like one. Returns null if not. */
export function normalizeProjectUrl(input: string): string | null {
  const trimmed = input.trim().replace(/\/+$/, '').replace(/\/rest\/v1$/, '');
  try {
    const url = new URL(trimmed.includes('://') ? trimmed : `https://${trimmed}`);
    if (url.protocol !== 'https:' && url.hostname !== 'localhost' && url.hostname !== '127.0.0.1') {
      return null;
    }
    return url.origin;
  } catch {
    return null;
  }
}

let client: SupabaseClient | null = null;
let clientFor = '';

export async function getClient(config: CloudConfig): Promise<SupabaseClient> {
  const id = `${config.url}|${config.anonKey}`;
  if (client && clientFor === id) return client;
  const { createClient } = await import('@supabase/supabase-js');
  client = createClient(config.url, config.anonKey, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
      storageKey: 'stylerbox-cloud-auth',
    },
  });
  clientFor = id;
  return client;
}

/** Turns a Supabase or network error into a sentence Tiffany can act on. */
export function friendlyError(err: unknown): string {
  const message =
    err && typeof err === 'object' && 'message' in err
      ? String((err as { message: unknown }).message)
      : String(err);
  if (/failed to fetch|networkerror|load failed/i.test(message)) {
    return "Couldn't reach Supabase. You might be offline, or the free project is paused (open the Supabase dashboard to wake it).";
  }
  if (/relation .* does not exist|could not find the table/i.test(message)) {
    return 'The cloud table is missing. Run supabase/schema.sql in the Supabase SQL Editor.';
  }
  if (/bucket not found/i.test(message)) {
    return 'The photos bucket is missing. Run supabase/schema.sql in the Supabase SQL Editor.';
  }
  if (/signups not allowed|user not found/i.test(message)) {
    return "That email doesn't have an account in your Supabase project. Add yourself under Authentication → Users first.";
  }
  if (/token has expired|invalid/i.test(message) && /otp|token/i.test(message)) {
    return 'That code is wrong or has expired. Ask for a new one.';
  }
  if (/invalid login credentials/i.test(message)) {
    return "That email and password don't match. You can reset the password in Supabase under Authentication → Users.";
  }
  if (/email not confirmed/i.test(message)) {
    return 'Your account still needs confirming. In Supabase, open Authentication → Users and confirm it.';
  }
  if (/rate limit/i.test(message)) {
    return 'Too many sign-in emails for now. Wait a few minutes and try again.';
  }
  return message || 'Something went wrong with cloud sync.';
}

/** Emails a one-time sign-in code (and link). Only existing accounts can sign in. */
export async function sendSignInCode(config: CloudConfig, email: string): Promise<void> {
  const supabase = await getClient(config);
  const redirect = window.location.href.split('#')[0];
  const { error } = await supabase.auth.signInWithOtp({
    email: email.trim().toLowerCase(),
    options: { shouldCreateUser: false, emailRedirectTo: redirect },
  });
  if (error) throw error;
}

/** Signs in with the password set when the user was added in the Supabase dashboard. */
export async function signInWithPassword(config: CloudConfig, email: string, password: string): Promise<void> {
  const supabase = await getClient(config);
  const { error } = await supabase.auth.signInWithPassword({
    email: email.trim().toLowerCase(),
    password,
  });
  if (error) throw error;
}

export async function verifySignInCode(config: CloudConfig, email: string, code: string): Promise<void> {
  const supabase = await getClient(config);
  const { error } = await supabase.auth.verifyOtp({
    email: email.trim().toLowerCase(),
    token: code.replace(/\s+/g, ''),
    type: 'email',
  });
  if (error) throw error;
}

export interface CloudUser {
  id: string;
  email?: string;
}

export async function currentUser(config: CloudConfig): Promise<CloudUser | null> {
  const supabase = await getClient(config);
  const { data } = await supabase.auth.getSession();
  const user = data.session?.user;
  return user ? { id: user.id, email: user.email } : null;
}

export async function signOut(config: CloudConfig): Promise<void> {
  const supabase = await getClient(config);
  await supabase.auth.signOut();
}

function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

/** Photos are stored as real image files, so they show up as pictures in the dashboard. */
export function dataUrlToBlob(dataUrl: string): Blob {
  const match = /^data:([^;,]*)(;base64)?,(.*)$/s.exec(dataUrl);
  if (match && match[2]) {
    const bytes = base64ToBytes(match[3]);
    return new Blob([bytes.buffer as ArrayBuffer], { type: match[1] || 'application/octet-stream' });
  }
  // Anything unusual is kept as text, exactly as it was.
  return new Blob([dataUrl], { type: 'text/plain' });
}

export async function blobToDataUrl(blob: Blob): Promise<string> {
  if (blob.type.startsWith('text/plain')) return blob.text();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

interface DbRow {
  kind: SyncKind;
  id: string;
  hash: string;
  deleted: boolean;
  modified_at: string;
  photos: Record<string, string> | null;
  data?: SyncRecord | null;
}

const toMeta = (row: DbRow): RemoteMeta => ({
  kind: row.kind,
  id: row.id,
  hash: row.hash,
  deleted: row.deleted,
  modifiedAt: row.modified_at,
  photos: row.photos ?? {},
});

export function supabaseRemote(supabase: SupabaseClient, userId: string): SyncRemote {
  const objectPath = (path: string) => `${userId}/${path}`;
  return {
    async listMeta() {
      const out: RemoteMeta[] = [];
      const page = 1000;
      for (let from = 0; ; from += page) {
        const { data, error } = await supabase
          .from(TABLE)
          .select('kind,id,hash,deleted,modified_at,photos')
          .order('kind')
          .order('id')
          .range(from, from + page - 1);
        if (error) throw error;
        const rows = (data ?? []) as DbRow[];
        out.push(...rows.map(toMeta));
        if (rows.length < page) break;
      }
      return out;
    },
    async fetchRows(keys) {
      const byKind = new Map<SyncKind, string[]>();
      for (const { kind, id } of keys) byKind.set(kind, [...(byKind.get(kind) ?? []), id]);
      const out: RemoteRow[] = [];
      for (const [kind, ids] of byKind) {
        const { data, error } = await supabase
          .from(TABLE)
          .select('kind,id,hash,deleted,modified_at,photos,data')
          .eq('kind', kind)
          .in('id', ids);
        if (error) throw error;
        for (const row of (data ?? []) as DbRow[]) out.push({ ...toMeta(row), data: row.data ?? null });
      }
      return out;
    },
    async upsertRows(rows) {
      const { error } = await supabase.from(TABLE).upsert(
        rows.map((r) => ({
          user_id: userId,
          kind: r.kind,
          id: r.id,
          hash: r.hash,
          deleted: r.deleted,
          modified_at: r.modifiedAt,
          photos: r.photos,
          data: r.data,
        })),
        { onConflict: 'user_id,kind,id' }
      );
      if (error) throw error;
    },
    async uploadPhoto(path, dataUrl) {
      const blob = dataUrlToBlob(dataUrl);
      const { error } = await supabase.storage
        .from(BUCKET)
        .upload(objectPath(path), blob, { upsert: true, contentType: blob.type, cacheControl: '3600' });
      if (error) throw error;
    },
    async downloadPhoto(path) {
      const { data, error } = await supabase.storage.from(BUCKET).download(objectPath(path));
      if (error) throw error;
      return blobToDataUrl(data);
    },
    async removePhotos(paths) {
      const { error } = await supabase.storage.from(BUCKET).remove(paths.map(objectPath));
      if (error) throw error;
    },
  };
}
