import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { currentAccount, enterAccount } from '../lib/account';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// A stand-in for Supabase Auth: what getSession answers, and the codes it accepts.
const auth = vi.hoisted(() => ({
  session: null as null | { user: { id: string; email: string } },
  error: null as null | { name: string; message: string },
  sent: [] as Array<{ email: string; create?: boolean }>,
}));
vi.mock('@supabase/supabase-js', () => ({
  createClient: () => ({
    auth: {
      getSession: async () => ({ data: { session: auth.session }, error: auth.error }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }),
      signInWithOtp: async (o: { email: string; options: { shouldCreateUser?: boolean } }) => {
        auth.sent.push({ email: o.email, create: o.options.shouldCreateUser });
        return { error: null };
      },
      verifyOtp: async ({ token, email }: { token: string; email: string }) => {
        if (token !== '123456') return { error: { message: 'Token has expired or is invalid' } };
        auth.session = { user: { id: 'new-person', email } };
        return { error: null };
      },
    },
  }),
}));

const { AccountGate } = await import('./AccountGate');

let root: Root;
let host: HTMLDivElement;
const show = async () => {
  await act(async () => root.render(createElement(AccountGate, null, 'THE CLOSET')));
  await act(async () => new Promise((r) => setTimeout(r, 30)));
};
const type = (selector: string, value: string) =>
  act(async () => {
    const input = host.querySelector<HTMLInputElement>(selector)!;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
const submit = () =>
  act(async () => {
    host.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await new Promise((r) => setTimeout(r, 30));
  });

beforeEach(() => {
  localStorage.clear();
  Object.assign(auth, { session: null, error: null, sent: [] });
  vi.stubEnv('VITE_SUPABASE_URL', 'https://example.supabase.co');
  vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'public-key');
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllEnvs();
});

describe('AccountGate', () => {
  it('opens as before when the site has no project of its own', async () => {
    vi.stubEnv('VITE_SUPABASE_URL', '');
    await show();
    expect(host.textContent).toBe('THE CLOSET');
  });

  it('asks a new person for an email, then a code, and makes them an account', async () => {
    await show();
    expect(host.textContent).not.toContain('THE CLOSET');
    await type('input[type=email]', 'New@Example.com');
    await submit();
    expect(auth.sent).toEqual([{ email: 'new@example.com', create: true }]);

    await type('input[autocomplete=one-time-code]', '000000');
    await submit();
    expect(host.querySelector('[role=alert]')?.textContent).toMatch(/wrong or has expired/);
    expect(host.textContent).not.toContain('THE CLOSET');

    await type('input[autocomplete=one-time-code]', '123456');
    await submit();
    expect(host.textContent).toBe('THE CLOSET');
    expect(currentAccount()?.id).toBe('new-person');
  });

  it('still opens the closet offline, when the sign-in can only be checked later', async () => {
    enterAccount({ id: 'tiff' });
    auth.error = { name: 'AuthRetryableFetchError', message: 'Failed to fetch' };
    await show();
    expect(host.textContent).toBe('THE CLOSET');
    expect(currentAccount()?.id).toBe('tiff');
  });

  it('asks to sign in again once the account is really signed out or removed', async () => {
    enterAccount({ id: 'tiff' });
    auth.error = { name: 'AuthApiError', message: 'Refresh Token Not Found' };
    await show();
    expect(host.textContent).not.toContain('THE CLOSET');
    expect(currentAccount()).toBeUndefined();
  });
});
