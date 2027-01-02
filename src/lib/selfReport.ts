// Sends freezes and crashes by itself, for whoever turned on Automatic in Settings > Speed Log, so
// a problem gets fixed without anyone having to notice it, describe it and send it. Reports are
// public, so they hold timings, kinds of errors and places in this code. An error's own words are
// left out unless the browser wrote them, since ours can name a piece.
import { canReportBugs, sendBugReport } from './bugReport';
import { resumeSpeedLog, speedLog, speedLogText, startSpeedLog, type SpeedLog } from './speedLog';

const KEY = 'stylerbox_self_report_v1';
const DAY_MS = 24 * 60 * 60 * 1000;
const CHECK_EVERY_MS = 5 * 60 * 1000;
/** One of these, or two of a second or more, is a freeze anyone would notice. */
const LONG_FREEZE_MS = 2000;
const FREEZE_MS = 1000;
const MAX_CRASHES_A_DAY = 3;
/** In the title, so the owner isn't emailed about each one (bug-report-notice.yml). */
const AUTOMATIC = '(automatic)';

interface SelfReport {
  /** When a speed log last went out on its own. */
  speedAt?: number;
  /** Crashes already sent: version and place, with when. */
  crashes?: Record<string, number>;
}

function load(): SelfReport | null {
  try {
    return JSON.parse(localStorage.getItem(KEY) || 'null') as SelfReport | null;
  } catch {
    return null;
  }
}

function save(next: SelfReport): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    // No room: at worst it's sent again tomorrow.
  }
}

export const reportsItself = () => load() !== null;

/** Whether the log holds freezes worth sending. Opening the app is always a wait, so it only counts when it's very long. */
export function worthSending(log: SpeedLog): boolean {
  const waits = log.slow.map((s) => ({ what: s.what, ms: Math.max(s.answer, s.freeze) })).filter((s) => s.what !== 'read the closet');
  const taps = waits.filter((s) => !s.what.endsWith('open the app'));
  return (
    taps.some((s) => s.ms >= LONG_FREEZE_MS) ||
    taps.filter((s) => s.ms >= FREEZE_MS).length >= 2 ||
    waits.some((s) => s.ms >= LONG_FREEZE_MS * 3)
  );
}

let pieces = 0;
/** How many pieces the closet has, which the speed log mentions. */
export const setPieceCount = (n: number) => {
  pieces = n;
};

let sending = false;
/** Sends the speed log when it holds a freeze, at most once a day. */
export async function sendFreezes(now = Date.now()): Promise<boolean> {
  const state = load();
  const log = speedLog();
  if (!state || !log || sending || !canReportBugs() || !navigator.onLine) return false;
  if (state.speedAt && now - state.speedAt < DAY_MS) return false;
  if (!worthSending(log)) return false;
  sending = true;
  try {
    await sendBugReport({ title: `Speed log ${AUTOMATIC}`, description: speedLogText(log, pieces, now), screen: 'Any' });
    save({ ...load(), speedAt: now });
    startSpeedLog();
    return true;
  } catch {
    // Tried again at the next check.
    return false;
  } finally {
    sending = false;
  }
}

/** Errors the browser words itself, about code. The rest may repeat something of hers. */
const BROWSER_WORDED = /^(TypeError|ReferenceError|RangeError|InternalError)$/;
/** Being offline, a closed page and a layout warning aren't crashes. */
const NOT_A_CRASH = /load failed|failed to fetch|networkerror|network connection|importing a module script failed|dynamically imported module|aborted|resizeobserver/i;

/** A crash as it's sent, or null when it isn't one. */
export function crashText(error: unknown, where: string): { place: string; text: string } | null {
  if (!error || typeof error !== 'object') return null;
  const { name = 'Error', message = '', stack = '' } = error as Error;
  if (name === 'AbortError' || NOT_A_CRASH.test(message)) return null;
  // Function, file, line and column only: a stack's first line can repeat the message.
  const frames = [...String(stack).matchAll(/^\s*(?:at )?(?:async )?(?:([\w$.]+)(?=@| \())?[^\n]*?\/([\w.-]+\.(?:m?js|tsx?)):(\d+):(\d+)\)?$/gm)]
    .slice(0, 12)
    .map(([, fn, file, line, col]) => `- ${fn || '(unnamed)'} in ${file}, line ${line}, column ${col}`);
  if (!frames.length) return null;
  const words = BROWSER_WORDED.test(name) ? message.replace(/(["'`]).*?\1/gs, '(left out)').slice(0, 200) : '(its words are left out)';
  return { place: `${name} ${frames[0]}`, text: [`${name}: ${words}`, `Where: ${where}`, '', ...frames].join('\n') };
}

/** Sends a crash, each one once a version and a few a day. Does nothing unless Automatic is on. */
export async function reportCrash(error: unknown, where: string, now = Date.now()): Promise<boolean> {
  const state = load();
  const crash = state && canReportBugs() && navigator.onLine ? crashText(error, where) : null;
  if (!state || !crash) return false;
  const sent = state.crashes ?? {};
  const key = `${__APP_COMMIT__} ${crash.place}`;
  const today = Object.values(sent).filter((at) => now - at < DAY_MS).length;
  if (sent[key] || today >= MAX_CRASHES_A_DAY) return false;
  // Marked first, so an error that comes in a burst is sent once.
  const recent = Object.entries(sent).filter(([, at]) => now - at < DAY_MS * 30);
  save({ ...state, crashes: { ...Object.fromEntries(recent), [key]: now } });
  try {
    await sendBugReport({ title: `Crash ${AUTOMATIC}`, description: crash.text, screen: where });
    return true;
  } catch {
    const back = load();
    if (back?.crashes) {
      delete back.crashes[key];
      save(back);
    }
    return false;
  }
}

let stop: (() => void) | null = null;

function watch(): void {
  if (stop) return;
  const onError = (e: ErrorEvent) => void reportCrash(e.error, 'Uncaught error');
  const onRejection = (e: PromiseRejectionEvent) => void reportCrash(e.reason, 'Unhandled promise');
  const onVisible = () => {
    if (document.visibilityState === 'visible') void sendFreezes();
  };
  window.addEventListener('error', onError);
  window.addEventListener('unhandledrejection', onRejection);
  document.addEventListener('visibilitychange', onVisible);
  const timer = window.setInterval(() => void sendFreezes(), CHECK_EVERY_MS);
  const soon = window.setTimeout(() => void sendFreezes(), 30_000);
  stop = () => {
    window.removeEventListener('error', onError);
    window.removeEventListener('unhandledrejection', onRejection);
    document.removeEventListener('visibilitychange', onVisible);
    window.clearInterval(timer);
    window.clearTimeout(soon);
    stop = null;
  };
}

/** Turns Automatic on or off. Off leaves the speed log as it is. */
export function setReportsItself(on: boolean): void {
  if (!on) {
    localStorage.removeItem(KEY);
    stop?.();
    return;
  }
  save(load() ?? {});
  if (!speedLog()) startSpeedLog();
  watch();
}

/** When the app opens: goes on with whatever was turned on in Settings. */
export function resumeReports(): void {
  resumeSpeedLog();
  if (!reportsItself()) return;
  if (!speedLog()) startSpeedLog();
  watch();
}
