import { useEffect, useState, type FormEvent } from 'react';
import { Loader2 } from 'lucide-react';
import { closetIsUnclaimed, type Account } from '../lib/account';
import { getAllItems } from '../lib/db';
import {
  activeConfig,
  currentUser,
  friendlyError,
  loadCloudState,
  sendSignInCode,
  signInWithPassword,
  updateCloudState,
  verifySignInCode,
  type CloudConfig,
} from '../lib/supabaseSync';
import { BrandMark } from './BrandMark';

/** Sign in or make an account: an email, then the code sent to it. No password needed. */
export function AccountScreen({ onSignedIn }: { onSignedIn: (user: Account) => void }) {
  const [step, setStep] = useState<'email' | 'code' | 'password'>('email');
  const [email, setEmail] = useState(() => loadCloudState().email ?? '');
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [piecesHere, setPiecesHere] = useState(0);

  // A closet made here before accounts goes to whoever signs in first, so say so.
  useEffect(() => {
    if (!closetIsUnclaimed()) return;
    let active = true;
    getAllItems()
      .then((items) => active && setPiecesHere(items.length))
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  const run = async (fn: (config: CloudConfig) => Promise<void>) => {
    const config = activeConfig();
    if (!config) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await fn(config);
    } catch (err) {
      setError(friendlyError(err));
    } finally {
      setBusy(false);
    }
  };

  const finish = async (config: CloudConfig) => {
    const user = await currentUser(config);
    if (!user) throw new Error("That didn't work. Please try again.");
    onSignedIn(user);
  };

  const sendCode = (again = false) =>
    run(async (config) => {
      updateCloudState({ email: email.trim().toLowerCase() });
      await sendSignInCode(config, email);
      setStep('code');
      if (again) setNotice('Sent a new code. The old one no longer works.');
    });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (step === 'email') void sendCode();
    else if (step === 'code') {
      void run(async (config) => {
        await verifySignInCode(config, email, code);
        await finish(config);
      });
    } else {
      void run(async (config) => {
        updateCloudState({ email: email.trim().toLowerCase() });
        await signInWithPassword(config, email, password);
        await finish(config);
      });
    }
  };

  const go = (next: typeof step) => {
    setStep(next);
    setError(null);
    setNotice(null);
    setCode('');
    setPassword('');
  };

  const validEmail = /^\S+@\S+\.\S+$/.test(email.trim());
  const ready =
    step === 'email' ? validEmail : step === 'code' ? code.replace(/\s/g, '').length >= 6 : validEmail && password !== '';

  return (
    <main className="account-screen">
      <form className="card card-pad account-card stack-md" onSubmit={submit}>
        <div className="row">
          <BrandMark />
          <span className="brand-name">StylerBox</span>
        </div>

        {step === 'code' ? (
          <div>
            <h1 className="section-title">Check your email</h1>
            <p className="text-sm secondary account-text">
              We sent a code to <strong>{email.trim()}</strong>. It can take a minute, and may land in spam.
            </p>
          </div>
        ) : (
          <div>
            <h1 className="section-title">Sign in or create an account</h1>
            <p className="text-sm secondary account-text">
              {step === 'email'
                ? "Enter your email and we'll send you a code. Your closet is backed up and shows up on every device you sign in on."
                : 'For accounts that were set up with a password.'}
            </p>
          </div>
        )}

        {step !== 'code' && (
          <label className="field">
            <span className="field-label">Email</span>
            <input
              className="input"
              type="email"
              autoComplete="email"
              placeholder="you@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </label>
        )}
        {step === 'code' && (
          <label className="field">
            <span className="field-label">Code</span>
            <input
              className="input account-code"
              inputMode="numeric"
              autoComplete="one-time-code"
              autoFocus
              value={code}
              onChange={(e) => setCode(e.target.value)}
            />
          </label>
        )}
        {step === 'password' && (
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
        )}

        {error && (
          <div className="alert-banner error text-xs" role="alert">
            {error}
          </div>
        )}
        {notice && (
          <div className="alert-banner info text-xs" role="status">
            {notice}
          </div>
        )}
        {piecesHere > 0 && (
          <div className="alert-banner info text-xs">
            This device already has a closet with {piecesHere} {piecesHere === 1 ? 'piece' : 'pieces'}. It will be added
            to the account you sign in with.
          </div>
        )}

        <button className="btn btn-primary" type="submit" disabled={busy || !ready}>
          {busy && <Loader2 size={15} className="spin" />}
          {step === 'email' ? 'Email me a code' : step === 'code' ? 'Continue' : 'Sign in'}
        </button>

        <div className="row-wrap account-links">
          {step === 'email' && (
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => go('password')}>
              I have a password
            </button>
          )}
          {step === 'code' && (
            <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => void sendCode(true)}>
              Send a new code
            </button>
          )}
          {step !== 'email' && (
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => go('email')}>
              {step === 'code' ? 'Use a different email' : 'Email me a code instead'}
            </button>
          )}
        </div>

        <p className="text-xs muted account-text">
          Other members can&apos;t see your closet or your email. The person who runs StylerBox can see your email and when
          you use it, and could open your closet and photos, because they&apos;re kept in their cloud storage.
        </p>
      </form>
    </main>
  );
}
