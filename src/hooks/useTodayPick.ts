import { useCallback, useEffect, useRef, useState } from 'react';
import type { WardrobeItem } from '../types';
import { PHOTOS_PER_ASK } from '../lib/pieceDetails';
import { outfitKey } from '../lib/styleProfile';
import type { OutfitPick, StylistProblem } from '../lib/stylist';

const TODAY_KEY = 'stylerbox_today_v1';

/** Forgets the day's outfits, when the closet they came from is cleared. */
export function clearTodayPick(): void {
  localStorage.removeItem(TODAY_KEY);
}

interface TodayState {
  date: string;
  plan: string;
  /** Where the weather was for, or '' when there was none. */
  place: string;
  /** How many pieces she had, so an empty answer is tried again once she adds some. */
  pieces: number;
  picks: OutfitPick[];
  /** Which pick is on screen. */
  at: number;
  /** Outfits already shown today, so another ask brings new ones. */
  shown: string[];
  /** Why the AI had nothing, when she asked it. The outfit on screen then stays. */
  problem?: StylistProblem;
  /** How many pieces had notes from their photos when it was picked. */
  read?: number;
  /** True when it was picked again because the photos had been read. */
  repicked?: boolean;
  /**
   * Shown today, but not passed on by her: swapped out when the photos had been read, or picked
   * for another kind of day.
   */
  aside?: string[];
  /** What was picked for the other kinds of day, so going back to one shows its outfit again. */
  others?: Record<string, Omit<TodayState, 'others'>>;
}

interface RunOptions {
  who?: 'app' | 'ai';
  aside?: string[];
  others?: TodayState['others'];
  repicked?: boolean;
  /** The outfit before it, when she asked for another. */
  last?: OutfitPick;
}

/** This many newly read photos are worth picking again for. One new piece isn't. */
const WORTH_REPICKING = PHOTOS_PER_ASK;

/** An outfit is the same one with or without the pieces she left out of it. */
const keyOf = (pick: OutfitPick) => outfitKey([...pick.itemIds, ...(pick.leftOut ?? [])].map((id) => ({ id })));

function load(): TodayState | null {
  try {
    const saved = JSON.parse(localStorage.getItem(TODAY_KEY) || 'null') as TodayState | null;
    return saved && Array.isArray(saved.picks) && Array.isArray(saved.shown) ? saved : null;
  } catch {
    return null;
  }
}

/** What she said today is, so opening the app again doesn't go back to a regular day. */
export function todaysPlan(date: string): string | undefined {
  const saved = load();
  return saved?.date === date ? saved.plan : undefined;
}

type Ask = (shown: readonly string[]) => Promise<{ picks: OutfitPick[]; problem?: StylistProblem }>;

// One ask at a time, even when she leaves the tab and comes back while it's thinking.
let asking: Promise<TodayState> | null = null;

interface UseTodayPick {
  /** False until the closet and the weather are known, so the day's one ask isn't wasted. */
  ready: boolean;
  date: string;
  plan: string;
  place: string;
  items: WardrobeItem[];
  /** True once she wore the pick: it then stays until she asks for something else. */
  isWorn: (pick: OutfitPick) => boolean;
  /** True while the photos are still being read. */
  reading: boolean;
  /** StylerBox's own pick, made on the device. */
  ask: Ask;
  /** The AI's, only when she asks for it. */
  askAI: Ask;
  /** The next outfit, without what she left out of the last one. */
  leaveOutLike: (next: OutfitPick, last?: OutfitPick) => OutfitPick;
}

/**
 * Today's outfit. It's picked once and kept for the day, so opening the app again shows the same
 * one. Each kind of day has its own. It's picked again when the city changes, when the weather turns up after a pick
 * made without it, when a piece is gone, or once the photos have been read: the outfits lined up
 * before that didn't know what's in them.
 */
export function useTodayPick({ ready, date, plan, place, items, isWorn, reading, ask, askAI, leaveOutLike }: UseTodayPick) {
  const [saved, setSaved] = useState<TodayState | null>(load);
  const [busy, setBusy] = useState(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const store = useCallback((next: TodayState) => {
    try {
      localStorage.setItem(TODAY_KEY, JSON.stringify(next));
    } catch {
      // Storage is full: the pick still shows, it just isn't remembered.
    }
    if (mounted.current) setSaved(next);
  }, []);

  const pick = saved?.date === date ? saved.picks[saved.at] : undefined;
  const owned = new Set(items.map((i) => i.id));
  const whole = pick?.itemIds.every((id) => owned.has(id)) ?? false;
  const worn = Boolean(pick && whole && isWorn(pick));
  // What she's wearing stays, unless she asks for another kind of day (dressed for work, now going out).
  const settled =
    saved?.date === date &&
    saved.plan === plan &&
    (worn ||
      ((saved.place === place || !place) &&
        (whole || (saved.picks.length === 0 && saved.pieces === items.length))));

  const read = items.filter((i) => i.details).length;
  const outdated =
    settled && !worn && !reading && pick?.by === 'app' && read - (saved?.read ?? 0) >= Math.min(WORTH_REPICKING, items.length);

  const run = useCallback(
    async (shown: string[], { who = 'app', aside = [], others = {}, repicked = false, last }: RunOptions = {}) => {
      setBusy(true);
      try {
        asking ??= (who === 'ai' ? askAI : ask)(shown).then((r) => {
          const now = load();
          if (who === 'ai' && !r.picks.length && now) return { ...now, problem: r.problem };
          // Every outfit has been round once: start over.
          const seen = r.picks.some((p) => shown.includes(keyOf(p))) ? [] : shown;
          return {
            date, plan, place, pieces: items.length, picks: r.picks.map((p, n) => (n ? p : leaveOutLike(p, last))), at: 0,
            shown: [...seen, ...r.picks.slice(0, 1).map(keyOf)], problem: r.problem,
            read, aside, others, repicked,
          };
        });
        store(await asking);
      } finally {
        asking = null;
        if (mounted.current) setBusy(false);
      }
    },
    [ask, askAI, leaveOutLike, date, plan, place, items.length, read, store]
  );

  useEffect(() => {
    if (!ready || busy) return;
    if (!settled) {
      if (saved?.date !== date || saved.plan === plan) return void run([]);
      // Another kind of day: the outfit she already saw for it, or one she hasn't seen today.
      const { others: before = {}, ...left } = saved;
      const { [plan]: back, ...rest } = before;
      const others = { ...rest, [left.plan]: left };
      if (back?.date === date && back.place === place && back.picks[back.at]?.itemIds.every((id) => items.some((i) => i.id === id))) {
        store({ ...back, others });
        return;
      }
      const seen = [...new Set(Object.values(others).filter((o) => o.date === date).flatMap((o) => o.shown))];
      void run(seen, { aside: seen, others });
    }
    // A different outfit, so she can see it was picked again.
    else if (outdated && pick && saved) void run(saved.shown, { aside: [...(saved.aside ?? []), keyOf(pick)], repicked: true, last: pick });
  }, [ready, settled, outdated, pick, saved, busy, run, store, date, plan, place, items]);

  /** The next outfit: one already picked, or a new ask when they've all been shown. */
  const another = () => {
    if (!saved || busy) return;
    const at = saved.picks.findIndex((p, n) => n > saved.at && !saved.shown.includes(keyOf(p)) && p.itemIds.every((id) => owned.has(id)));
    if (at < 0) void run(saved.shown, { aside: saved.aside, others: saved.others, last: pick });
    else store({ ...saved, at, picks: saved.picks.map((p, n) => (n === at ? leaveOutLike(p, pick) : p)), problem: undefined, shown: [...saved.shown, keyOf(saved.picks[at])] });
  };

  return { pick: whole ? pick : undefined, worn, busy: busy || (ready && !settled), problem: saved?.problem, another,
    /** Puts her changed version of the outfit on screen. What she swapped away counts as passed over. */
    change: (next: OutfitPick) => {
      if (!saved || busy) return;
      const shown = [...saved.shown.filter((key) => key !== keyOf(next)), keyOf(next)];
      store({ ...saved, shown, picks: saved.picks.map((p, n) => (n === saved.at ? next : p)) });
    },
    again: () => void run([]),
    /** A second opinion from the AI, on top of what was already shown. */
    second: () => void run(saved?.date === date ? saved.shown : [], saved?.date === date ? { who: 'ai', aside: saved.aside, others: saved.others, last: pick } : { who: 'ai' }),
    /** What she passed over today before the outfit on screen, by key. */
    passed: pick && saved ? saved.shown.filter((key) => key !== keyOf(pick) && !saved.aside?.includes(key)) : [],
    /** True when it was picked again with what the photos showed. */
    repicked: Boolean(pick && saved?.repicked),
  };
}
