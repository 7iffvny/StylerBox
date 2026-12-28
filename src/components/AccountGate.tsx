import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Loader2 } from 'lucide-react';
import { accountChanged, currentAccount, enterAccount, leaveAccount, type Account } from '../lib/account';
import { accountsRequired, activeConfig, dropPastedProject, getClient, readSignIn } from '../lib/supabaseSync';
import { AccountScreen } from './AccountScreen';

type Gate = 'checking' | 'signed-out' | 'open';

/**
 * Asks people to sign in before StylerBox opens, when the site has its own Supabase project.
 * Someone who has signed in here before gets straight to their closet, online or not; the
 * sign-in is checked behind it. Without a project, the app opens as it always has.
 */
export function AccountGate({ children }: { children: ReactNode }) {
  const [required] = useState(accountsRequired);
  const [gate, setGate] = useState<Gate>(() => (!required || currentAccount() ? 'open' : 'checking'));

  const enter = useCallback((user: Account) => {
    // Another person's closet and settings: start the page over with theirs.
    if (enterAccount(user)) window.location.reload();
    else setGate('open');
  }, []);

  useEffect(() => {
    if (!required) return;
    let active = true;
    let unsubscribe: (() => void) | undefined;
    dropPastedProject();
    const config = activeConfig();
    if (!config) return;
    (async () => {
      try {
        const [supabase, { user, certain }] = [await getClient(config), await readSignIn(config)];
        if (!active) return;
        if (user) enter(user);
        else if (certain || !currentAccount()) {
          leaveAccount();
          setGate('signed-out');
        }
        const { data } = supabase.auth.onAuthStateChange((event, session) => {
          if (event === 'SIGNED_OUT' && currentAccount()) {
            leaveAccount();
            window.location.reload();
          } else if (session?.user && currentAccount() && session.user.id !== currentAccount()?.id) {
            enter({ id: session.user.id, email: session.user.email });
          }
        });
        unsubscribe = () => data.subscription.unsubscribe();
      } catch {
        // The sign-in library didn't load (offline). A closet that's open stays open.
        if (active && !currentAccount()) setGate('signed-out');
      }
    })();
    // Signed out, or someone else signed in, in another tab.
    const onStorage = (e: StorageEvent) => {
      if (accountChanged(e)) window.location.reload();
    };
    window.addEventListener('storage', onStorage);
    return () => {
      active = false;
      unsubscribe?.();
      window.removeEventListener('storage', onStorage);
    };
  }, [required, enter]);

  if (gate === 'open') return <>{children}</>;
  if (gate === 'checking') {
    return (
      <div className="account-screen">
        <Loader2 size={28} className="spin" aria-label="Opening StylerBox" />
      </div>
    );
  }
  return <AccountScreen onSignedIn={enter} />;
}
