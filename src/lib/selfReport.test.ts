import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const sendBugReport = vi.hoisted(() => vi.fn<(report: { title: string; description: string }) => Promise<unknown>>(async () => ({ url: '', number: 1 })));
vi.mock('./bugReport', () => ({ canReportBugs: () => true, sendBugReport }));
const { crashText, reportCrash, reportsItself, resumeReports, sendFreezes, setReportsItself } = await import('./selfReport');
const { speedLog, startSpeedLog, stopSpeedLog } = await import('./speedLog');

const DAY = 24 * 60 * 60 * 1000;
const freeze = (ms: number, what = 'Outfits: open Diary') => speedLog()!.slow.push({ at: Date.now(), what, answer: 10, freeze: ms });
const crash = (name: string, message: string, line = 7) =>
  Object.assign(new Error(message), { name, stack: `save@https://x.test/assets/index-a1.js:${line}:12\nrun@https://x.test/assets/index-a1.js:9:1` });

beforeEach(() => {
  localStorage.clear();
  sendBugReport.mockClear();
});
afterEach(() => {
  setReportsItself(false);
  stopSpeedLog();
});

it('sends nothing by itself until Automatic is on', async () => {
  startSpeedLog();
  freeze(5000);
  resumeReports();
  expect(reportsItself()).toBe(false);
  expect(await sendFreezes()).toBe(false);
  expect(await reportCrash(crash('TypeError', 'x is undefined'), 'Here')).toBe(false);
  expect(sendBugReport).not.toHaveBeenCalled();
});

it('sends a log with a real freeze once a day, and keeps small waits to itself', async () => {
  setReportsItself(true);
  freeze(900);
  freeze(3000, 'Start: open the app');
  expect(await sendFreezes()).toBe(false);
  freeze(2400);
  expect(await sendFreezes()).toBe(true);
  expect(sendBugReport.mock.calls[0][0]).toMatchObject({ title: 'Speed log (automatic)' });
  freeze(2400);
  expect(await sendFreezes()).toBe(false);
  expect(await sendFreezes(Date.now() + DAY + 1)).toBe(true);
});

it('keeps the log when it could not be sent', async () => {
  setReportsItself(true);
  freeze(2400);
  sendBugReport.mockRejectedValueOnce(new Error('offline'));
  expect(await sendFreezes()).toBe(false);
  expect(await sendFreezes()).toBe(true);
});

it('sends each crash once, three a day at most, and never for being offline', async () => {
  setReportsItself(true);
  expect(await reportCrash(crash('TypeError', 'Load failed'), 'Here')).toBe(false);
  expect(await reportCrash(crash('TypeError', 'a'), 'Here')).toBe(true);
  expect(await reportCrash(crash('TypeError', 'a'), 'Here')).toBe(false);
  for (const line of [20, 21, 22]) await reportCrash(crash('TypeError', 'a', line), 'Here');
  expect(sendBugReport).toHaveBeenCalledTimes(3);
});

it("leaves out words that could be hers, and says where it broke", () => {
  const own = crashText(crash('Error', 'Could not save Secret Red Dress'), 'Saving a change')!.text;
  expect(own).not.toMatch(/Secret/);
  expect(own).toContain('- save in index-a1.js, line 7, column 12');
  expect(crashText(crash('TypeError', "undefined is not an object (evaluating 'Secret.name')"), 'Here')!.text).not.toMatch(/Secret/);
  const chrome = Object.assign(new Error('Secret Red Dress'), { stack: 'Error: Secret Red Dress\n    at save (https://x.test/assets/index-a1.js:7:12)' });
  expect(crashText(chrome, 'Here')!.text).toContain('- save in index-a1.js, line 7, column 12');
  expect(crashText(chrome, 'Here')!.text).not.toMatch(/Secret/);
  // No function name, the way most of the built app's code looks.
  for (const stack of ['@https://x.test/StylerBox/assets/index-a1.js:7:12', 'TypeError: a\n    at https://x.test/StylerBox/assets/index-a1.js:7:12']) {
    expect(crashText(Object.assign(new TypeError('a'), { stack }), 'Here')!.text).toContain('- (unnamed) in index-a1.js, line 7, column 12');
  }
});
