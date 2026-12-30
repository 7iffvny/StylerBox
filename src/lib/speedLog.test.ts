import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { describeTarget, resumeSpeedLog, speedLog, speedLogText, startSpeedLog, stopSpeedLog, timed } from './speedLog';

const KEY = 'stylerbox_speed_log_v1';
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Holds the page up, the way slow drawing does. */
const freeze = (ms: number) => {
  const end = performance.now() + ms;
  while (performance.now() < end);
};
const tap = (selector: string) => document.querySelector<HTMLElement>(selector)!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
const leave = () => document.dispatchEvent(new Event('visibilitychange'));

beforeEach(() => {
  localStorage.clear();
  document.body.innerHTML = `
    <nav><button class="bottom-nav-btn active"><span>Diary</span></button></nav>
    <button class="picker-piece" title="Secret Red Dress">Secret Red Dress</button>
    <button class="btn btn-primary btn-sm" aria-label="Take out Secret Red Dress"><svg class="lucide lucide-check"></svg>Secret Red Dress</button>
    <input class="search-input" value="secret red" />`;
});
afterEach(() => stopSpeedLog());

describe('speedLog', () => {
  it('does nothing until it is turned on', async () => {
    resumeSpeedLog();
    tap('.picker-piece');
    await wait(60);
    expect(await timed('save a change', async () => 7)).toBe(7);
    expect(speedLog()).toBeNull();
    expect(localStorage.length).toBe(0);
  });

  it('times a slow tap until it shows, and a quick one as quick', async () => {
    startSpeedLog();
    tap('.picker-piece');
    await wait(60);
    document.querySelector('.search-input')!.addEventListener('input', () => freeze(260), { once: true });
    document.querySelector('.search-input')!.dispatchEvent(new Event('input', { bubbles: true }));
    await wait(80);
    leave();
    const { kinds, slow } = speedLog()!;
    expect(kinds['Diary: tap a piece']).toMatchObject({ n: 1, slow: 0 });
    expect(slow).toHaveLength(1);
    expect(slow[0].what).toBe('Diary: type in search');
    expect(slow[0].answer).toBeGreaterThanOrEqual(260);
  });

  it('counts a freeze that comes after the tap has shown', async () => {
    startSpeedLog();
    tap('.picker-piece');
    await wait(80);
    freeze(300);
    await wait(60);
    leave();
    const [moment] = speedLog()!.slow;
    expect(moment.answer).toBeLessThan(200);
    expect(moment.freeze).toBeGreaterThanOrEqual(290);
  });

  it("doesn't count time spent on a system question or away from the app", async () => {
    const real = window.confirm;
    const ask = () => (freeze(250), true);
    window.confirm = ask;
    startSpeedLog();
    document.querySelector('.picker-piece')!.addEventListener('click', () => window.confirm('Sure?'), { once: true });
    tap('.picker-piece');
    await wait(60);
    const saving = timed('save a change', () => wait(250));
    leave();
    await saving;
    expect(speedLog()!.slow).toEqual([]);
    stopSpeedLog();
    expect(window.confirm).toBe(ask);
    window.confirm = real;
  });

  it('never holds what was typed or what a button says', async () => {
    document.body.insertAdjacentHTML('beforeend', '<div role="dialog" aria-label="Secret Red Dress"><button class="icon-btn">Secret</button></div>');
    startSpeedLog();
    for (const s of ['.picker-piece', '.btn', '.icon-btn']) {
      tap(s);
      await wait(40);
    }
    document.querySelector('.search-input')!.dispatchEvent(new Event('input', { bubbles: true }));
    await wait(40);
    leave();
    expect(Object.keys(speedLog()!.kinds)).toHaveLength(4);
    expect(localStorage.getItem(KEY)! + speedLogText(speedLog()!, 134)).not.toMatch(/secret|dress/i);
    expect(describeTarget(document.querySelector('.btn')!)).toBe('tap btn-primary with check icon');
  });

  it('carries on after closing, and starts over on a new version', async () => {
    startSpeedLog();
    await timed('save a change', () => wait(5));
    resumeSpeedLog();
    expect(speedLog()!.kinds['save a change'].n).toBe(1);
    localStorage.setItem(KEY, JSON.stringify({ ...speedLog()!, version: 'old' }));
    resumeSpeedLog();
    expect(speedLog()!.kinds['save a change']).toBeUndefined();
  });

  it('fits in a bug report however long it ran, slowest first', () => {
    const now = Date.now();
    const slow = Array.from({ length: 40 }, (_, i) => ({ at: now - i * 60_000, what: `Diary: tap something-long-${i}`, answer: 200 + i * 50, freeze: 300 }));
    const kinds = Object.fromEntries(Array.from({ length: 80 }, (_, i) => [`Wardrobe: tap something-long-${i}`, { n: 9, total: 900, worst: 100 + i, slow: 0 }]));
    const text = speedLogText({ since: now - 3_600_000, version: '1', kinds, slow }, 134, now);
    expect(text.length).toBeLessThanOrEqual(4000);
    expect(text).toContain('Everything timed');
    expect(text.indexOf('something-long-39')).toBeLessThan(text.indexOf('something-long-38'));
  });
});
