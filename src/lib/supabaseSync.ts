// Free cloud sync through Tiffany's own Supabase project (free tier).
// The Supabase library is loaded only once sync is set up, so the app stays light
// and fully offline for anyone who never turns it on.
import type { SupabaseClient } from '@supabase/supabase-js';
import type { RemoteMeta, SyncKind, SyncRecord } from './syncPlan';
import { PhotoSpaceFullError, type RemoteRow, type SyncRemote } from './cloudSync';
import { blobToDataUrl as readAsDataUrl } from './vision';
import { AUTH_STORAGE_KEY, forgetOtherProject, type Account } from './account';

const CLOUD_KEY = 'stylerbox_cloud_v1';
const TABLE = 'wardrobe_records';
export const BUCKET = 'photos';

export interface CloudConfig {
  /** Project URL, e.g. https://abcd1234.supabase.co */
  url: string;
  /** The project's public "anon" or "publishable" key. Safe to keep in the browser. */
  anonKey: string;
}

export interface CloudState {
  /** Pasted in Settings. Only used when the site has no project of its own. */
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

function saveCloudState(state: CloudState): void {
  localStorage.setItem(CLOUD_KEY, JSON.stringify(state));
}

export function updateCloudState(partial: Partial<CloudState>): CloudState {
  const next = { ...loadCloudState(), ...partial };
  saveCloudState(next);
  return next;
}

/** A config built into the site from GitHub repository variables, if any. */
function builtInConfig(): CloudConfig | undefined {
  const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
  const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;
  return url && anonKey ? { url, anonKey } : undefined;
}

/**
 * True when the site comes with its own Supabase project: everyone needs an account there,
 * and their closets sync to it. Without one (a copy of the app run elsewhere), StylerBox
 * works on the device alone, and Settings can connect a project of your own.
 */
export function accountsRequired(): boolean {
  return Boolean(builtInConfig());
}

export function activeConfig(state: CloudState = loadCloudState()): CloudConfig | undefined {
  return builtInConfig() ?? state.config;
}

/** Someone who pasted a project of their own before the site had one moves to the site's. */
export function dropPastedProject(): void {
  const { config, ...rest } = loadCloudState();
  const builtIn = builtInConfig();
  if (!config || !builtIn) return;
  if (config.url !== builtIn.url) forgetOtherProject();
  saveCloudState(rest);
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
      storageKey: AUTH_STORAGE_KEY,
    },
  });
  clientFor = id;
  return client;
}

/** The same problems for people using the site's project: they have no dashboard to open. */
function friendlyForMembers(message: string): string | undefined {
  const wait = /only request this after (\d+) seconds?/i.exec(message)?.[1];
  if (wait) return `A code was just sent. You can ask for another in ${wait} seconds.`;
  if (/failed to fetch|networkerror|load failed/i.test(message)) {
    return "Couldn't reach StylerBox's cloud. Check your connection and try again in a bit.";
  }
  if (/signups not allowed|user not found/i.test(message)) {
    return "New accounts are turned off right now, and that email doesn't have one yet.";
  }
  if (/error sending|not authorized/i.test(message)) {
    return "The code couldn't be emailed. Check the address, or tell the person who runs StylerBox.";
  }
  if (/invalid login credentials/i.test(message)) {
    return "That email and password don't match. You can get a code by email instead.";
  }
  if (/email not confirmed/i.test(message)) return 'Get a code by email first, to confirm the address is yours.';
  if (/relation .* does not exist|could not find the table|bucket not found/i.test(message)) {
    return "Your closet is safe on this device, but the cloud isn't set up to save it yet. Tell the person who runs StylerBox.";
  }
  return undefined;
}

/** Turns a Supabase or network error into a sentence Tiffany can act on. */
export function friendlyError(err: unknown): string {
  const message =
    err && typeof err === 'object' && 'message' in err
      ? String((err as { message: unknown }).message)
      : String(err);
  if (accountsRequired()) {
    const plain = friendlyForMembers(message);
    if (plain) return plain;
  }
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

/** Emails a one-time sign-in code. On the site's own project, a new email gets an account. */
export async function sendSignInCode(config: CloudConfig, email: string): Promise<void> {
  const supabase = await getClient(config);
  const redirect = window.location.href.split('#')[0];
  const { error } = await supabase.auth.signInWithOtp({
    email: email.trim().toLowerCase(),
    options: { shouldCreateUser: accountsRequired(), emailRedirectTo: redirect },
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

export type CloudUser = Account;

export async function currentUser(config: CloudConfig): Promise<CloudUser | null> {
  const supabase = await getClient(config);
  const { data } = await supabase.auth.getSession();
  const user = data.session?.user;
  return user ? { id: user.id, email: user.email } : null;
}

/**
 * The saved sign-in. `certain` is false when it couldn't be checked (offline, or the cloud is
 * down): that isn't the same as signed out, so the closet stays open.
 */
export async function readSignIn(config: CloudConfig): Promise<{ user: CloudUser | null; certain: boolean }> {
  const supabase = await getClient(config);
  const { data, error } = await supabase.auth.getSession();
  const user = data.session?.user;
  if (user) return { user: { id: user.id, email: user.email }, certain: true };
  return { user: null, certain: error?.name !== 'AuthRetryableFetchError' };
}

/** Signs out on this device only; other devices stay signed in. */
export async function signOut(config: CloudConfig): Promise<void> {
  const supabase = await getClient(config);
  await supabase.auth.signOut({ scope: 'local' });
}

/** One person with an account, as the owner sees them. */
export interface Member {
  id: string;
  email: string;
  joinedAt: string;
  lastSignInAt?: string;
  lastChangeAt?: string;
  pieces: number;
  photoBytes: number;
}

/** Everyone with an account. The database answers only the owner; anyone else gets nothing. */
export async function listMembers(config: CloudConfig): Promise<Member[]> {
  const supabase = await getClient(config);
  const { data, error } = await supabase.rpc('list_members');
  if (error) throw error;
  return ((data ?? []) as Array<Record<string, unknown>>).map((r) => ({
    id: String(r.id),
    email: String(r.email ?? ''),
    joinedAt: String(r.joined_at),
    lastSignInAt: (r.last_sign_in_at as string | null) ?? undefined,
    lastChangeAt: (r.last_change_at as string | null) ?? undefined,
    pieces: Number(r.pieces ?? 0),
    photoBytes: Number(r.photo_bytes ?? 0),
  }));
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

/** A downloaded photo back as a data URL; anything stored as text comes back as that text. */
export async function blobToDataUrl(blob: Blob): Promise<string> {
  if (blob.type.startsWith('text/plain')) return blob.text();
  return readAsDataUrl(blob);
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
      if (!error) return;
      // A full account is refused like any other upload that isn't allowed, so ask which it was.
      if (/row-level security/i.test(error.message)) {
        const { data: hasSpace } = await supabase.rpc('has_photo_space');
        if (hasSpace === false) throw new PhotoSpaceFullError();
      }
      throw error;
    },
    async downloadPhoto(path, hash) {
      // A replaced photo keeps its address, and browsers may reuse a download for an hour. The old
      // photo would stick here, then go back up over the new one with this device's next edit.
      const { data, error } = await supabase.storage.from(BUCKET).download(objectPath(path), { cacheNonce: hash });
      if (error) throw error;
      return blobToDataUrl(data);
    },
    async removePhotos(paths) {
      const { error } = await supabase.storage.from(BUCKET).remove(paths.map(objectPath));
      if (error) throw error;
    },
    async listPhotoFolders(kind) {
      const out: string[] = [];
      const limit = 1000;
      for (let offset = 0; ; offset += limit) {
        const { data, error } = await supabase.storage.from(BUCKET).list(objectPath(kind), { limit, offset });
        if (error) throw error;
        out.push(...(data ?? []).map((f) => f.name));
        if ((data ?? []).length < limit) return out;
      }
    },
  };
}
