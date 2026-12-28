// Who is signed in on this device, and whose closet it opens. Each account gets its own
// database and its own settings here, so two people sharing a computer never see each
// other's closet, and one person's pieces never upload into the other's account.

const ACCOUNT_KEY = 'stylerbox_account_v1';
const LEDGER_KEY = 'stylerbox_sync_ledger_v1';
const STASH_PREFIX = 'stylerbox_stash_';
export const MAIN_DB = 'stylerbox_db';
/** The sign-in Supabase keeps in this browser. */
export const AUTH_STORAGE_KEY = 'stylerbox-cloud-auth';

export interface Account {
  id: string;
  email?: string;
}

interface StoredAccounts {
  /** Who is signed in. Kept so the closet opens offline, when the sign-in can't be checked. */
  current?: Account;
  /** Whose closet is in the original database, from before accounts. */
  mainId?: string;
  /** Whose settings are in localStorage now; they stay put after signing out. */
  lastId?: string;
}

function load(): StoredAccounts {
  try {
    return (JSON.parse(localStorage.getItem(ACCOUNT_KEY) || '{}') as StoredAccounts) || {};
  } catch {
    return {};
  }
}

function save(next: StoredAccounts): void {
  localStorage.setItem(ACCOUNT_KEY, JSON.stringify(next));
}

/** True when another tab signed out or signed someone else in. */
export function accountChanged(e: Pick<StorageEvent, 'key' | 'oldValue' | 'newValue'>): boolean {
  if (e.key !== ACCOUNT_KEY) return false;
  const id = (raw: string | null) => {
    try {
      return (JSON.parse(raw || '{}') as StoredAccounts).current?.id;
    } catch {
      return undefined;
    }
  };
  return id(e.oldValue) !== id(e.newValue);
}

export function currentAccount(): Account | undefined {
  return load().current;
}

/** The account that synced this device's closet before accounts were remembered, if any. */
function syncedOwner(): string | undefined {
  try {
    const id = (JSON.parse(localStorage.getItem(LEDGER_KEY) || '{}') as { userId?: unknown }).userId;
    return typeof id === 'string' && id ? id : undefined;
  } catch {
    return undefined;
  }
}

/** True when the closet on this device isn't tied to anyone yet: the next sign-in keeps it. */
export function closetIsUnclaimed(): boolean {
  return !load().mainId && !syncedOwner();
}

/** The database holding the signed-in person's closet. */
export function closetDbName(): string {
  const { current, mainId } = load();
  return current && mainId && current.id !== mainId ? `${MAIN_DB}_${current.id}` : MAIN_DB;
}

/** Everything in localStorage that belongs to one person: settings, trips, sync memory. */
function personalKeys(): string[] {
  const keys: string[] = [];
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (key?.startsWith('stylerbox_') && key !== ACCOUNT_KEY && !key.startsWith(STASH_PREFIX)) keys.push(key);
  }
  return keys;
}

/** Puts one person's settings away and brings back the other's. */
function swapSettings(from: string, to: string): void {
  const mine: Record<string, string> = {};
  for (const key of personalKeys()) mine[key] = localStorage.getItem(key) ?? '';
  // Cleared first: with both copies in place a full localStorage could refuse the write.
  for (const key of Object.keys(mine)) localStorage.removeItem(key);
  try {
    localStorage.setItem(STASH_PREFIX + from, JSON.stringify(mine));
  } catch (err) {
    // Couldn't be put away: leave everything as it was rather than lose it.
    for (const [key, value] of Object.entries(mine)) localStorage.setItem(key, value);
    throw err;
  }
  const raw = localStorage.getItem(STASH_PREFIX + to);
  if (!raw) return;
  try {
    for (const [key, value] of Object.entries(JSON.parse(raw) as Record<string, string>)) localStorage.setItem(key, value);
  } catch {
    // Unreadable: start with fresh settings. The closet itself is in the database.
  }
  localStorage.removeItem(STASH_PREFIX + to);
}

/**
 * Signs an account in on this device. The first one keeps the closet that's already here
 * (or the one that synced it does); anyone else gets their own. Returns true when the person
 * changed, so the page has to start over with their closet.
 */
export function enterAccount(user: Account): boolean {
  const stored = load();
  const mainId = stored.mainId ?? syncedOwner() ?? user.id;
  const lastId = stored.lastId ?? mainId;
  const changed = lastId !== user.id;
  if (changed) swapSettings(lastId, user.id);
  save({ current: { id: user.id, email: user.email }, mainId, lastId: user.id });
  return changed;
}

/** Signs out on this device. The closet and settings stay for when they sign back in. */
export function leaveAccount(): void {
  const { mainId, lastId } = load();
  save({ mainId, lastId });
}

/** Forgets a sign-in and sync memory from a different Supabase project than the site's own. */
export function forgetOtherProject(): void {
  localStorage.removeItem(AUTH_STORAGE_KEY);
  localStorage.removeItem(LEDGER_KEY);
}
