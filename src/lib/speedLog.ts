// The speed log: how long the app takes to answer each tap and letter on this device, for
// finding slowness that doesn't show on a computer. Off until it's turned on in Settings, and
// sent only when the person presses Send, as a public issue. So it holds timings and names from
// this code only: never what was typed, a button's own words (they can be a piece's name) or a photo.
//
// iPhones can't be counted on for the browser's own tools for this (long tasks, event timing),
// so the wait is measured from the tap to the next picture drawn, and freezes by the gaps
// between frames for a few seconds after it.

const KEY = 'stylerbox_speed_log_v1';
/** Anything at least this long feels slow. */
export const SLOW_MS = 200;
const WATCH_MS = 3000;
const KEEP_SLOW = 40;
const KEEP_KINDS = 80;
/** The bug report's own limit is 4000. */
const TEXT_MAX = 3800;

export interface SlowMoment {
  at: number;
  what: string;
  /** Until the tap showed on screen. */
  answer: number;
  /** The longest freeze in the seconds after. */
  freeze: number;
}

export interface SpeedLog {
  since: number;
  version: string;
  /** Per kind of tap: how many, their total and longest wait, and how many felt slow. */
  kinds: Record<string, { n: number; total: number; worst: number; slow: number }>;
  slow: SlowMoment[];
}

interface Moment {
  what: string;
  start: number;
  answer?: number;
  freeze: number;
}

let log: SpeedLog | null = null;
let current: Moment | null = null;
let lastFrame = 0;
let watchUntil = 0;
let watching = false;
/** Goes up when the app is left or a system box covers it, so waits that include that are dropped. */
let breaks = 0;
let stopListening: (() => void) | null = null;

const version = () => `${__APP_VERSION__} (${__APP_COMMIT__})`;
const newLog = (): SpeedLog => ({ since: Date.now(), version: version(), kinds: {}, slow: [] });

function stored(): SpeedLog | null {
  try {
    const found = JSON.parse(localStorage.getItem(KEY) || 'null') as SpeedLog | null;
    return found?.kinds && Array.isArray(found.slow) ? found : null;
  } catch {
    return null;
  }
}

function save(): void {
  try {
    // Turned off in another tab, or another account's settings are in place now: leave it.
    if (log && localStorage.getItem(KEY)) localStorage.setItem(KEY, JSON.stringify(log));
  } catch {
    // No room: it's kept until the app closes.
  }
}

function note(what: string, answer: number, freeze = 0): void {
  if (!log) return;
  const ms = Math.max(answer, freeze);
  const known = log.kinds[what];
  if (known || Object.keys(log.kinds).length < KEEP_KINDS) {
    const k = known ?? { n: 0, total: 0, worst: 0, slow: 0 };
    log.kinds[what] = { n: k.n + 1, total: k.total + ms, worst: Math.max(k.worst, ms), slow: k.slow + (ms >= SLOW_MS ? 1 : 0) };
  }
  if (ms < SLOW_MS) return;
  log.slow.push({ at: Date.now(), what, answer: Math.round(answer), freeze: Math.round(freeze) });
  if (log.slow.length > KEEP_SLOW) {
    const size = (s: SlowMoment) => Math.max(s.answer, s.freeze);
    log.slow.splice(log.slow.reduce((least, s, i, all) => (size(s) < size(all[least]) ? i : least), 0), 1);
  }
}

/** Closes the moment being timed, counting a freeze that is only ending now. */
function finish(now: number): void {
  if (!current) return;
  const { what, start, answer, freeze } = current;
  current = null;
  const late = answer === undefined ? 0 : now - lastFrame;
  const longest = Math.max(freeze, late);
  // Between two frames is normal, and a scroll that never froze is nothing to note.
  if (what.startsWith('scroll') && longest < SLOW_MS) return;
  note(what, answer ?? now - start, longest >= SLOW_MS ? longest : 0);
}

function watch(now: number): void {
  watchUntil = now + WATCH_MS;
  if (watching) return;
  watching = true;
  requestAnimationFrame(frame);
}

function frame(): void {
  const now = performance.now();
  if (!log || !current || now > watchUntil) {
    watching = false;
    finish(now);
    save();
    return;
  }
  if (current.answer !== undefined) {
    current.freeze = Math.max(current.freeze, now - lastFrame);
    lastFrame = now;
  }
  requestAnimationFrame(frame);
}

function begin(what: string, start: number, now: number): void {
  finish(now);
  const moment: Moment = { what, start, freeze: 0 };
  current = moment;
  watch(now);
  // The frame after the tap is drawn right after its animation callbacks; the message lands behind it.
  requestAnimationFrame(() => {
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = () => {
      port1.close();
      if (moment.answer !== undefined || current !== moment) return;
      lastFrame = performance.now();
      moment.answer = lastFrame - moment.start;
    };
    port2.postMessage(0);
  });
}

/** Drops what's being timed: the app was left, or a system box was up. */
function interrupt(): void {
  breaks++;
  current = null;
}

/** Names of windows that are always the same. A piece's own window is titled with its name. */
const WINDOWS = ['Add from link', 'Import from an order', 'Edit diary entry', 'Log outfit', 'Edit piece', 'Add to wardrobe', 'Report a bug'];
const TABS = ['Wardrobe', 'Check', 'Outfits', 'Diary', 'Settings'];

function place(): string {
  const windows = document.querySelectorAll('[role="dialog"]');
  const top = windows[windows.length - 1];
  if (top) return WINDOWS.find((w) => w === top.getAttribute('aria-label')) ?? 'A pop-up';
  const tab = document.querySelector('.bottom-nav-btn.active')?.textContent?.trim();
  return TABS.find((t) => t === tab) ?? 'Start';
}

/** What was touched, in words from this code only. */
export function describeTarget(el: Element): string | null {
  const hit = el.closest('button, a, label, input, select, textarea, summary, [role="button"]');
  if (!hit) return null;
  if (hit.matches('.bottom-nav-btn, .desktop-nav-btn')) {
    return `open ${TABS.find((t) => t === hit.textContent?.trim()) ?? 'a tab'}`;
  }
  if (hit.matches('.picker-piece')) return 'tap a piece';
  if (hit.matches('.picker-picked-piece')) return 'take out a piece';
  // The icon's class and the button's own say which one it was without its words.
  const icon = [...(hit.querySelector('svg')?.classList ?? [])].find((c) => c.startsWith('lucide-'))?.slice(7);
  const kind = [...hit.classList].find((c) => !['btn', 'btn-sm', 'selected', 'active'].includes(c));
  return `tap ${[kind ?? hit.tagName.toLowerCase(), icon && `with ${icon} icon`].filter(Boolean).join(' ')}`;
}

function onInput(e: Event): void {
  const el = e.target;
  if (!(el instanceof Element)) return;
  const picks = /^(checkbox|radio|file|date|color)$/;
  const type = el instanceof HTMLInputElement ? el.type : '';
  let what: string | null;
  if (e.type === 'click') {
    // Tapping a box only puts the cursor there; a label's tap comes again on its own box.
    if (el.closest('textarea, select, input:not([type="checkbox"]):not([type="radio"])')) return;
    if (el.closest('label') && !el.closest('button, a, input')) return;
    what = describeTarget(el);
  } else if (e.type === 'change') {
    what = el instanceof HTMLSelectElement || /^(file|date|color)$/.test(type) ? 'choose from a list' : null;
  } else {
    what = el instanceof HTMLSelectElement || picks.test(type) ? null : type === 'range' ? 'move a slider' : el.matches('.search-input') ? 'type in search' : 'type a letter';
  }
  if (!what) return;
  const now = performance.now();
  // A tap that waited behind other work carries the time it was made. Some browsers count
  // from another start, so a time that can't be right isn't used.
  const made = e.timeStamp > now - 20_000 && e.timeStamp <= now ? e.timeStamp : now;
  begin(`${place()}: ${what}`, made, now);
}

function onScroll(): void {
  const now = performance.now();
  if (!current) {
    current = { what: `scroll in ${place()}`, start: now, answer: 0, freeze: 0 };
    lastFrame = now;
    watch(now);
  } else if (current.what.startsWith('scroll')) watchUntil = now + WATCH_MS;
}

function onVisibility(): void {
  // Leaving right after a freeze still counts it, but not the time away.
  if (current?.answer !== undefined) {
    lastFrame = performance.now();
    finish(lastFrame);
  }
  interrupt();
  save();
}

function listen(): void {
  if (stopListening) return;
  const quiet = { capture: true, passive: true };
  const kinds = ['click', 'input', 'change'];
  for (const k of kinds) window.addEventListener(k, onInput, quiet);
  window.addEventListener('scroll', onScroll, quiet);
  document.addEventListener('visibilitychange', onVisibility);
  window.addEventListener('pagehide', onVisibility);
  // The system's "are you sure?" box stops the page while it's read. That isn't slowness.
  const confirm = window.confirm;
  window.confirm = (message) => {
    try {
      return confirm.call(window, message);
    } finally {
      interrupt();
    }
  };
  stopListening = () => {
    for (const k of kinds) window.removeEventListener(k, onInput, quiet);
    window.removeEventListener('scroll', onScroll, quiet);
    document.removeEventListener('visibilitychange', onVisibility);
    window.removeEventListener('pagehide', onVisibility);
    window.confirm = confirm;
    stopListening = null;
  };
}

/** Carries on with a log that was on when the app closed. A new version starts it over, so old timings don't blur a fix. */
export function resumeSpeedLog(): void {
  const found = stored();
  if (!found) return;
  log = found.version === version() ? found : newLog();
  save();
  listen();
  // From the moment the page was asked for to its first picture, then any freeze while it settles.
  begin('open the app', 0, performance.now());
}

/** Starts an empty log, whether or not one was on. */
export function startSpeedLog(): void {
  interrupt();
  log = newLog();
  try {
    localStorage.setItem(KEY, JSON.stringify(log));
  } catch {
    // It still runs until the app closes.
  }
  listen();
}

/** Turns it off and forgets what it timed. */
export function stopSpeedLog(): void {
  interrupt();
  stopListening?.();
  log = null;
  localStorage.removeItem(KEY);
}

export function speedLog(): SpeedLog | null {
  return log;
}

/** Times work the app waits on, like saving. Costs nothing while the log is off. */
export async function timed<T>(what: string, work: () => Promise<T>, start = performance.now()): Promise<T> {
  if (!log) return work();
  const before = breaks;
  try {
    return await work();
  } finally {
    if (before === breaks) {
      note(what, performance.now() - start);
      save();
    }
  }
}

const seconds = (ms: number) => `${(ms / 1000).toFixed(2)} s`;

function ago(ms: number): string {
  const min = Math.round(ms / 60_000);
  if (min < 1) return 'just before';
  if (min < 90) return `${min} min before`;
  const hours = Math.round(ms / 3_600_000);
  return hours < 36 ? `${hours} h before` : `${Math.round(hours / 24)} days before`;
}

/** The log as it's sent: the slowest moments, then every kind of tap. Clock times are left out, since it's public. */
export function speedLogText(from: SpeedLog, pieces: number, now = Date.now()): string {
  const kinds = Object.entries(from.kinds).sort(([, a], [, b]) => b.worst - a.worst);
  const count = kinds.reduce((n, [, k]) => n + k.n, 0);
  const slow = kinds.reduce((n, [, k]) => n + k.slow, 0);
  const nav = navigator as Navigator & { standalone?: boolean };
  const home = nav.standalone || window.matchMedia?.('(display-mode: standalone)').matches;
  const head = [
    `Timed ${count}, ${slow} slow (${seconds(SLOW_MS)} or more). Started ${ago(now - from.since)} this was made.`,
    `Pieces: ${pieces}. Opened from: ${home ? 'Home Screen' : 'browser'}. Pixel ratio: ${window.devicePixelRatio}. Cores: ${nav.hardwareConcurrency ?? 'unknown'}. Timed on version ${from.version}.`,
  ];
  const moments = [...from.slow]
    .sort((a, b) => Math.max(b.answer, b.freeze) - Math.max(a.answer, a.freeze))
    .map((s) => `- ${s.what}: ${seconds(s.answer)}${s.freeze ? `, then froze ${seconds(s.freeze)}` : ''} (${ago(now - s.at)})`);
  const all = kinds.map(([what, k]) => `- ${what}: ${k.n} times, average ${seconds(k.total / k.n)}, longest ${seconds(k.worst)}`);

  const lines = [...head];
  let room = TEXT_MAX - head.join('\n').length;
  const add = (title: string, list: string[], limit: number) => {
    if (!list.length) return;
    lines.push('', title, '');
    let left = Math.min(limit, room) - title.length - 3;
    for (const line of list) {
      if (line.length + 1 > left) break;
      lines.push(line);
      left -= line.length + 1;
      room -= line.length + 1;
    }
    room -= title.length + 3;
  };
  add('**Slowest moments**', moments, 1800);
  add('**Everything timed**', all, TEXT_MAX);
  return lines.join('\n');
}
