import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const sendBugReport = vi.hoisted(() => vi.fn());
vi.mock('../lib/bugReport', () => ({ canReportBugs: () => true, sendBugReport }));
const { SpeedLogCard } = await import('./SpeedLogCard');
const { speedLog, startSpeedLog, stopSpeedLog, timed } = await import('../lib/speedLog');

afterEach(() => stopSpeedLog());

it('sends exactly the text it shows, keeps it when that fails, and starts over once sent', async () => {
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  startSpeedLog();
  await timed('save a change', async () => undefined);
  await act(async () => root.render(createElement(SpeedLogCard, { itemCount: 134, onNotify: vi.fn() })));
  const shown = host.querySelector('pre')!.textContent;
  const press = () => act(async () => [...host.querySelectorAll('button')].find((b) => b.textContent === 'Send speed log')!.click());

  sendBugReport.mockRejectedValueOnce(new Error('Try again tomorrow.'));
  await press();
  expect(host.querySelector('[role=alert]')?.textContent).toBe('Try again tomorrow.');
  expect(speedLog()!.kinds['save a change'].n).toBe(1);

  sendBugReport.mockResolvedValueOnce({ url: 'https://github.test/9', number: 9 });
  await press();
  expect(sendBugReport).toHaveBeenLastCalledWith({ title: 'Speed log', description: shown, screen: 'Settings' });
  expect(host.querySelector('a')?.href).toBe('https://github.test/9');
  expect(speedLog()!.kinds['save a change']).toBeUndefined();
  await act(async () => root.unmount());
  host.remove();
});
