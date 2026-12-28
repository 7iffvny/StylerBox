import { useState } from 'react';
import { Cloud, CloudOff, Loader2, LogOut, RefreshCw, ShieldCheck } from 'lucide-react';
import type { CloudSync } from '../hooks/useCloudSync';
import { normalizeProjectUrl } from '../lib/supabaseSync';

const GUIDE_URL = 'https://github.com/7iffvny/StylerBox/blob/main/docs/cloud-sync.md';

function agoLabel(iso?: string): string {
  if (!iso) return 'not yet';
  const mins = Math.floor((Date.now() - Date.parse(iso)) / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours} hr ago`;
  return new Date(iso).toLocaleDateString();
}

interface CloudSyncCardProps {
  cloud: CloudSync;
  onNotify: (msg: string) => void;
}

/** Optional, free cloud sync through your own Supabase project. Off until you set it up. */
export function CloudSyncCard({ cloud, onNotify }: CloudSyncCardProps) {
  const [url, setUrl] = useState('');
  const [key, setKey] = useState('');
  const [email, setEmail] = useState(cloud.email ?? '');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [linkSent, setLinkSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const header = (
    <div className="row-between">
      <div className="row">
        <Cloud size={19} style={{ color: 'var(--accent)' }} />
        <h2 className="section-title">{cloud.builtIn ? 'Your Account' : 'Cloud Sync'}</h2>
      </div>
      {!cloud.builtIn && <span className="text-xs muted">Optional · free</span>}
    </div>
  );

  const errorBanner = (message?: string | null) =>
    message ? (
      <div className="alert-banner error text-xs" role="alert">
        <CloudOff size={16} style={{ flexShrink: 0, marginTop: 1 }} />
        <div>{message}</div>
      </div>
    ) : null;

  // Step 1: connect a Supabase project.
  if (!cloud.config) {
    return (
      <section className="card card-pad stack-md">
        {header}
        <p className="text-sm secondary" style={{ margin: 0 }}>
          Keep a copy of your closet in your own free Supabase project, and see the same closet
          on your phone and computer. StylerBox still works fully offline and without an account.
          Follow the{' '}
          <a href={GUIDE_URL} target="_blank" rel="noreferrer">
            10-minute setup guide
          </a>
          , then paste your project&apos;s details here.
        </p>
        <div className="form-grid form-grid-2">
          <label className="field">
            <span className="field-label">Project URL</span>
            <input
              className="input"
              placeholder="https://abcd1234.supabase.co"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              autoCapitalize="off"
              autoCorrect="off"
            />
          </label>
          <label className="field">
            <span className="field-label">Publishable (anon) key</span>
            <input
              className="input"
              type="password"
              placeholder="sb_publishable_… or eyJ…"
              value={key}
              onChange={(e) => setKey(e.target.value)}
            />
          </label>
        </div>
        {errorBanner(error)}
        <div className="row-wrap">
          <button
            className="btn btn-primary btn-sm"
            disabled={!url.trim() || !key.trim()}
            onClick={() => {
              const clean = normalizeProjectUrl(url);
              if (!clean) {
                setError('That project URL doesn\u2019t look right. It starts with https:// and ends in supabase.co.');
                return;
              }
              if (/service_role|sb_secret_/.test(key) || key.trim().startsWith('sb_secret')) {
                setError('That\u2019s the secret key. Use the publishable (anon) key instead, and keep the secret one private.');
                return;
              }
              setError(null);
              cloud.saveConfig({ url: clean, anonKey: key.trim() });
            }}
          >
            Connect
          </button>
        </div>
      </section>
    );
  }

  // The site's own project: signed in, but it couldn't be checked yet (usually offline).
  if (!cloud.user && cloud.builtIn) {
    return (
      <section className="card card-pad stack-md">
        {header}
        <p className="text-sm secondary" style={{ margin: 0 }}>
          Not connected right now. Your closet works as usual on this device, and changes sync once
          you&apos;re back online.
        </p>
        {errorBanner(cloud.lastError)}
        <div>
          <button className="btn btn-ghost btn-sm" onClick={() => void cloud.signOut()}>
            <LogOut size={14} /> Sign out
          </button>
        </div>
      </section>
    );
  }

  // Step 2: sign in with the password set in the Supabase dashboard, or an emailed link.
  if (!cloud.user) {
    return (
      <section className="card card-pad stack-md">
        {header}
        <p className="text-sm secondary" style={{ margin: 0 }}>
          Sign in with the email and password of the user you added in your Supabase project
          (Authentication → Users).
        </p>
        <form
          className="stack-md"
          onSubmit={(e) => {
            e.preventDefault();
            void run(async () => {
              await cloud.signInPassword(email, password);
              setPassword('');
              onNotify('Signed in. Syncing your closet…');
            });
          }}
        >
          <div className="form-grid form-grid-2">
            <label className="field">
              <span className="field-label">Email</span>
              <input
                className="input"
                type="email"
                autoComplete="username"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </label>
            <label className="field">
              <span className="field-label">Password</span>
              <input
                className="input"
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </label>
          </div>
          {errorBanner(error ?? cloud.lastError)}
          <div className="row-wrap">
            <button className="btn btn-primary btn-sm" type="submit" disabled={busy || !email.includes('@') || !password}>
              {busy ? <Loader2 size={14} className="spin" /> : null} Sign in
            </button>
            <button
              className="btn btn-ghost btn-sm"
              type="button"
              disabled={busy || !email.includes('@')}
              onClick={() =>
                run(async () => {
                  await cloud.sendCode(email);
                  setLinkSent(true);
                  onNotify('Sign-in email sent');
                })
              }
            >
              Email me a sign-in link instead
            </button>
            {!cloud.builtIn && (
              <button
                className="btn btn-ghost btn-sm"
                type="button"
                onClick={() => {
                  cloud.saveConfig(undefined);
                  setLinkSent(false);
                }}
              >
                Use a different project
              </button>
            )}
          </div>
        </form>
        {linkSent && (
          <div className="stack-sm">
            <p className="text-xs muted" style={{ margin: 0 }}>
              Open the link in the email on this device and browser. If your email shows a code
              instead, type it here.
            </p>
            <div className="row-wrap">
              <input
                className="input"
                style={{ maxWidth: 180 }}
                inputMode="numeric"
                autoComplete="one-time-code"
                placeholder="Code"
                value={code}
                onChange={(e) => setCode(e.target.value)}
              />
              <button
                className="btn btn-secondary btn-sm"
                disabled={busy || code.replace(/\s/g, '').length < 6}
                onClick={() =>
                  run(async () => {
                    await cloud.verifyCode(email, code);
                    setCode('');
                    setLinkSent(false);
                    onNotify('Signed in. Syncing your closet…');
                  })
                }
              >
                Use code
              </button>
            </div>
          </div>
        )}
      </section>
    );
  }

  // Step 3: signed in and syncing.
  const statusText =
    cloud.status === 'syncing'
      ? cloud.progress && cloud.progress.total > 0
        ? `Syncing… ${cloud.progress.done} of ${cloud.progress.total}`
        : 'Syncing…'
      : cloud.status === 'offline'
        ? `Offline. Changes will sync when you're back online. Last synced ${agoLabel(cloud.lastSyncAt)}.`
        : `Synced ${agoLabel(cloud.lastSyncAt)}.`;

  return (
    <section className="card card-pad stack-md">
      {header}
      <div className="row" style={{ gap: 10 }}>
        {cloud.status === 'syncing' ? (
          <Loader2 size={16} className="spin" style={{ flexShrink: 0 }} />
        ) : (
          <ShieldCheck size={16} style={{ flexShrink: 0, color: 'var(--no)' }} />
        )}
        <span className="text-sm">
          Signed in as <strong>{cloud.user.email ?? 'you'}</strong>. {statusText}
        </span>
      </div>
      {cloud.massDelete ? (
        <div className="alert-banner error text-xs stack-sm" role="alert">
          <div>
            <strong>Sync is paused to keep your cloud copy safe.</strong> This device is missing{' '}
            {cloud.massDelete.count} of the {cloud.massDelete.inCloud} things in your cloud copy, so
            syncing would delete them there too. That usually means this browser's data was cleared.
          </div>
          <div className="row-wrap">
            <button
              className="btn btn-primary btn-sm"
              disabled={cloud.status === 'syncing'}
              onClick={async () => {
                const result = await cloud.resolveMassDelete('restore');
                if (result) onNotify(`Brought back ${result.pulled} from the cloud`);
              }}
            >
              <RefreshCw size={14} /> Bring them back
            </button>
            <button
              className="btn btn-ghost btn-sm"
              disabled={cloud.status === 'syncing'}
              onClick={async () => {
                if (!window.confirm(`Delete ${cloud.massDelete?.count} things from your cloud copy too? This can't be undone.`)) return;
                const result = await cloud.resolveMassDelete('push');
                if (result) onNotify(`Deleted ${result.deletedInCloud} from the cloud`);
              }}
            >
              Delete them from the cloud
            </button>
          </div>
        </div>
      ) : (
        errorBanner(cloud.lastError)
      )}
      <p className="text-xs muted" style={{ margin: 0 }}>
        Changes sync on their own a few seconds after you make them. {cloud.builtIn ? "Other members can't see your closet." : 'Only your account can read your closet.'}{' '}
        Your AI keys stay on this device and are never uploaded.
      </p>
      <div className="row-wrap">
        <button
          className="btn btn-primary btn-sm"
          disabled={cloud.status === 'syncing'}
          onClick={async () => {
            const result = await cloud.syncNow();
            if (result) {
              const moved = result.pushed + result.pulled + result.deletedHere + result.deletedInCloud;
              onNotify(moved === 0 ? 'Already up to date' : `Synced ${moved} ${moved === 1 ? 'change' : 'changes'}`);
            }
          }}
        >
          <RefreshCw size={14} /> Sync now
        </button>
        <button
          className="btn btn-ghost btn-sm"
          onClick={async () => {
            await cloud.signOut();
            if (!cloud.builtIn) onNotify('Signed out. Your closet stays on this device.');
          }}
        >
          <LogOut size={14} /> Sign out
        </button>
      </div>
    </section>
  );
}
