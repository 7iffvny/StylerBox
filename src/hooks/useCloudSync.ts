import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onDataChange } from '../lib/dataEvents';
import type { SyncKind } from '../lib/syncPlan';
import { MassDeleteError, runSync, type CloudDeletes, type SyncResult } from '../lib/cloudSync';
import { currentAccount, leaveAccount } from '../lib/account';
import {
  accountsRequired,
  activeConfig,
  currentUser,
  friendlyError,
  getClient,
  loadCloudState,
  sendSignInCode,
  signInWithPassword,
  signOut as cloudSignOut,
  supabaseRemote,
  updateCloudState,
  verifySignInCode,
  type CloudConfig,
  type CloudUser,
} from '../lib/supabaseSync';

/** Wait this long after the last change before syncing, so a burst of edits syncs once. */
const CHANGE_DELAY_MS = 6000;
/** Coming back to the app syncs again if the last sync is older than this. */
const RESYNC_AFTER_MS = 2 * 60 * 1000;
/** While a closet downloads, show what has arrived this often. */
const SHOW_ARRIVED_MS = 2000;

type SyncStatus = 'off' | 'signed-out' | 'idle' | 'syncing' | 'error' | 'offline';

export interface CloudSync {
  status: SyncStatus;
  config?: CloudConfig;
  /** True when the config came from the site build, not from Settings. */
  builtIn: boolean;
  user: CloudUser | null;
  email?: string;
  lastSyncAt?: string;
  lastError?: string;
  progress?: { done: number; total: number; pulled: number };
  /** Set when sync stopped because it would delete most of the cloud copy; it waits for her choice. */
  massDelete?: { count: number; inCloud: number };
  /** Her choice: bring the missing things back from the cloud, or delete them there too. */
  resolveMassDelete(choice: 'restore' | 'push'): Promise<SyncResult | null>;
  saveConfig(config: CloudConfig | undefined): void;
  sendCode(email: string): Promise<void>;
  verifyCode(email: string, code: string): Promise<void>;
  signInPassword(email: string, password: string): Promise<void>;
  signOut(): Promise<void>;
  syncNow(): Promise<SyncResult | null>;
}

/** What each kind added later is called, for when a cloud project's table is too old to take it. */
const REFUSED_NAMES: Partial<Record<SyncKind, string>> = { trips: 'trips', importFixes: 'import fixes', styleRules: 'your style rules' };

function refusedMessage(kinds: SyncKind[]): string {
  const names = kinds.map((k) => REFUSED_NAMES[k] ?? k).join(' and ');
  return accountsRequired()
    ? `Everything synced except ${names}, which are only on this device for now.`
    : `Everything synced except ${names}. To sync them too, run supabase/schema.sql again in the Supabase SQL Editor (it's safe to run again).`;
}

function noSpaceMessage(count: number): string {
  const what = count === 1 ? '1 thing with a photo is' : `${count} things with photos are`;
  return `Your cloud photo space is full, so ${what} saved on this device only. Delete pieces or outfit photos you don't need to make room. Everything else synced.`;
}

/** What to say after a sync that had to leave something out, if it did. */
function leftOut(result: SyncResult): string | undefined {
  const notes = [
    result.noPhotoSpace ? noSpaceMessage(result.noPhotoSpace) : '',
    result.refusedKinds?.length ? refusedMessage(result.refusedKinds) : '',
  ].filter(Boolean);
  return notes.join(' ') || undefined;
}

/**
 * Keeps cloud sync running in the background once Tiffany has signed in:
 * on open, a few seconds after changes, when the connection comes back,
 * and when she returns to the app. Without sign-in it does nothing at all.
 */
export function useCloudSync(onPulled: () => Promise<void>): CloudSync {
  const [state, setState] = useState(() => loadCloudState());
  const [user, setUser] = useState<CloudUser | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [offline, setOffline] = useState(() => typeof navigator !== 'undefined' && navigator.onLine === false);
  const [progress, setProgress] = useState<{ done: number; total: number; pulled: number }>();
  const [massDelete, setMassDelete] = useState<{ count: number; inCloud: number }>();
  // One config object for as long as the project stays the same, so effects and syncNow
  // don't start over every time something else in the cloud state changes.
  const live = activeConfig(state);
  const url = live?.url;
  const anonKey = live?.anonKey;
  const config = useMemo<CloudConfig | undefined>(() => (url && anonKey ? { url, anonKey } : undefined), [url, anonKey]);
  const running = useRef<Promise<SyncResult | null> | null>(null);
  const again = useRef(false);
  const onPulledRef = useRef(onPulled);
  onPulledRef.current = onPulled;

  const patchState = useCallback((partial: Parameters<typeof updateCloudState>[0]) => {
    setState(updateCloudState(partial));
  }, []);

  // Pick up an existing sign-in (or a sign-in link that was just opened).
  useEffect(() => {
    let active = true;
    let unsubscribe: (() => void) | undefined;
    setUser(null);
    if (!config) return;
    (async () => {
      try {
        const supabase = await getClient(config);
        const found = await currentUser(config);
        if (!active) return;
        setUser(found);
        const { data } = supabase.auth.onAuthStateChange((_event, session) => {
          const u = session?.user;
          // Token refreshes fire this too; keep the same user so sync doesn't restart.
          setUser((prev) => (prev?.id === u?.id ? prev : u ? { id: u.id, email: u.email } : null));
        });
        unsubscribe = () => data.subscription.unsubscribe();
      } catch (err) {
        if (active) patchState({ lastError: friendlyError(err) });
      }
    })();
    return () => {
      active = false;
      unsubscribe?.();
    };
  }, [config, patchState]);

  const syncNow = useCallback(async (deletes: CloudDeletes = 'ask'): Promise<SyncResult | null> => {
    if (!config || !user) return null;
    // Never sync one person's closet into another's account (someone else just signed in in
    // another tab; AccountGate is about to reload this one).
    if (accountsRequired() && currentAccount()?.id !== user.id) return null;
    if (running.current) {
      again.current = true;
      return running.current;
    }
    const job = (async () => {
      setSyncing(true);
      let pulled = 0;
      let shown = 0;
      let shownAt = 0;
      const showArrived = () => {
        shown = pulled;
        shownAt = Date.now();
        return onPulledRef.current();
      };
      try {
        const supabase = await getClient(config);
        const result = await runSync(
          supabaseRemote(supabase, user.id),
          user.id,
          (done, total, arrived) => {
            pulled = arrived;
            setProgress({ done, total, pulled });
            // Show pieces as they arrive, not only once every photo is here.
            if (pulled > shown && Date.now() - shownAt > SHOW_ARRIVED_MS) void showArrived().catch(() => undefined);
          },
          deletes
        );
        setMassDelete(undefined);
        patchState({
          lastSyncAt: new Date().toISOString(),
          lastError: leftOut(result),
        });
        if (result.pulled > 0 || result.deletedHere > 0) await showArrived();
        return result;
      } catch (err) {
        if (err instanceof MassDeleteError) setMassDelete({ count: err.count, inCloud: err.inCloud });
        patchState({ lastError: err instanceof MassDeleteError ? err.message : friendlyError(err) });
        // Stopped partway: still show what did arrive.
        if (pulled > shown) await showArrived().catch(() => undefined);
        return null;
      } finally {
        setSyncing(false);
        setProgress(undefined);
      }
    })();
    running.current = job;
    try {
      return await job;
    } finally {
      running.current = null;
      if (again.current) {
        again.current = false;
        void syncNow();
      }
    }
  }, [config, user, patchState]);

  const syncRef = useRef(syncNow);
  syncRef.current = syncNow;

  // Sync when signed in, a little after changes, when back online, and on return.
  useEffect(() => {
    if (!user) return;
    void syncRef.current();
    let timer: number | undefined;
    const stopChanges = onDataChange(() => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => void syncRef.current(), CHANGE_DELAY_MS);
    });
    const goOnline = () => {
      setOffline(false);
      void syncRef.current();
    };
    const goOffline = () => setOffline(true);
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return;
      const last = loadCloudState().lastSyncAt;
      if (!last || Date.now() - Date.parse(last) > RESYNC_AFTER_MS) void syncRef.current();
    };
    window.addEventListener('online', goOnline);
    window.addEventListener('offline', goOffline);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      stopChanges();
      window.clearTimeout(timer);
      window.removeEventListener('online', goOnline);
      window.removeEventListener('offline', goOffline);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [user]);

  let status: SyncStatus = 'off';
  if (config) {
    if (!user) status = 'signed-out';
    else if (syncing) status = 'syncing';
    else if (offline) status = 'offline';
    else if (state.lastError) status = 'error';
    else status = 'idle';
  }

  return {
    status,
    config,
    builtIn: accountsRequired(),
    user,
    email: state.email,
    lastSyncAt: state.lastSyncAt,
    lastError: state.lastError,
    progress,
    massDelete,
    resolveMassDelete: (choice) => syncNow(choice),
    saveConfig: (next) => patchState({ config: next, lastError: undefined }),
    async sendCode(email) {
      if (!config) throw new Error('Set up your Supabase project first.');
      patchState({ email: email.trim().toLowerCase() });
      try {
        await sendSignInCode(config, email);
      } catch (err) {
        throw new Error(friendlyError(err));
      }
    },
    async verifyCode(email, code) {
      if (!config) throw new Error('Set up your Supabase project first.');
      try {
        await verifySignInCode(config, email, code);
        setUser(await currentUser(config));
      } catch (err) {
        throw new Error(friendlyError(err));
      }
    },
    async signInPassword(email, password) {
      if (!config) throw new Error('Set up your Supabase project first.');
      patchState({ email: email.trim().toLowerCase() });
      try {
        await signInWithPassword(config, email, password);
        setUser(await currentUser(config));
      } catch (err) {
        throw new Error(friendlyError(err));
      }
    },
    async signOut() {
      if (config) await cloudSignOut(config).catch(() => undefined);
      setUser(null);
      patchState({ lastError: undefined });
      if (accountsRequired()) {
        leaveAccount();
        // Start over at the sign-in screen, with nothing of this closet left on show.
        window.location.reload();
      }
    },
    syncNow,
  };
}
