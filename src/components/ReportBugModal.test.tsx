import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const fn = vi.hoisted(() => ({
  answer: { data: null as unknown, error: null as unknown },
  calls: [] as Array<{ name: string; body: Record<string, unknown> }>,
}));
vi.mock('@supabase/supabase-js', () => ({
  createClient: () => ({
    functions: {
      invoke: async (name: string, { body }: { body: Record<string, unknown> }) => {
        fn.calls.push({ name, body });
        return fn.answer;
      },
    },
  }),
}));

const { ReportBugModal } = await import('./ReportBugModal');
const { canReportBugs } = await import('../lib/bugReport');
const { enterAccount } = await import('../lib/account');

let root: Root;
let host: HTMLDivElement;
const onClose = vi.fn();
const type = (selector: string, value: string) =>
  act(async () => {
    const el = host.querySelector<HTMLInputElement | HTMLTextAreaElement>(selector)!;
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
const send = () =>
  act(async () => {
    host.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await new Promise((r) => setTimeout(r, 20));
  });

beforeEach(async () => {
  localStorage.clear();
  fn.calls = [];
  onClose.mockClear();
  vi.stubEnv('VITE_SUPABASE_URL', 'https://example.supabase.co');
  vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'public-key');
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => root.render(createElement(ReportBugModal, { screen: 'Outfits', onClose })));
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllEnvs();
});

describe('ReportBugModal', () => {
  it('sends the report with the screen and version, and no email', async () => {
    enterAccount({ id: 'u1', email: 'friend@example.com' });
    fn.answer = { data: { url: 'https://github.test/3', number: 3 }, error: null };
    await type('input', 'Trainer is stuck');
    await type('textarea', 'It keeps showing the same outfit.');
    await send();
    expect(fn.calls[0]).toMatchObject({ name: 'report-bug', body: { title: 'Trainer is stuck', screen: 'Outfits' } });
    expect(JSON.stringify(fn.calls)).not.toContain('friend@example.com');
    expect(host.textContent).toMatch(/Your report was sent/);
    expect(host.querySelector('a')?.href).toBe('https://github.test/3');
  });

  it("keeps what was written when it can't be sent, and says why", async () => {
    fn.answer = { data: null, error: { context: Response.json({ error: 'Try again tomorrow.' }, { status: 429 }) } };
    await type('input', 'A');
    await type('textarea', 'B');
    await send();
    expect(host.querySelector('[role=alert]')?.textContent).toBe('Try again tomorrow.');
    expect(host.querySelector('textarea')?.value).toBe('B');
    fn.answer = { data: null, error: { message: 'Failed to send a request to the Edge Function' } };
    await send();
    expect(host.querySelector('[role=alert]')?.textContent).toMatch(/Check your connection/);
  });

  it("doesn't close on a stray tap or Escape once something is written", async () => {
    const tapOutside = () => act(async () => (host.querySelector('.modal-backdrop') as HTMLElement).click());
    await type('textarea', 'Half a report');
    await tapOutside();
    await act(async () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })));
    expect(onClose).not.toHaveBeenCalled();
    await type('textarea', '');
    await tapOutside();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('is only offered to people signed in to the site', () => {
    expect(canReportBugs()).toBe(false);
    enterAccount({ id: 'u1' });
    expect(canReportBugs()).toBe(true);
    vi.stubEnv('VITE_SUPABASE_URL', '');
    expect(canReportBugs()).toBe(false);
  });
});
