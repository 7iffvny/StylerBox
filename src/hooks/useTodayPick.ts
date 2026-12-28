import { useCallback, useEffect, useRef, useState } from 'react';
import type { WardrobeItem } from '../types';
import { outfitKey } from '../lib/styleProfile';
import type { OutfitPick, StylistProblem } from '../lib/stylist';

const TODAY_KEY = 'stylerbox_today_v1';

interface TodayState {
  date: string;
  plan: string;
  /** Where the weather was for, or '' when there was none. */
  place: string;
  /** Whether there was an AI key to ask with. */
  withAI: boolean;
  /** How many pieces she had, so an empty answer is tried again once she adds some. */
  pieces: number;
  picks: OutfitPick[];
  /** Which pick is on screen. */
  at: number;
  /** Outfits already shown today, so another ask brings new ones. */
  shown: string[];
  problem?: StylistProblem;
}

const keyOf = (pick: OutfitPick) => outfitKey(pick.itemIds.map((id) => ({ id })));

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
  withAI: boolean;
  items: WardrobeItem[];
  /** True once she wore the pick: it then stays until she asks for something else. */
  isWorn: (pick: OutfitPick) => boolean;
  ask: Ask;
}

/**
 * Today's outfit. It's picked once and kept for the day, so opening the app again shows the same
 * one without spending another free AI call. It's picked again when the plan or the city changes,
 * when the weather or an AI key turns up after a pick made without it, or when a piece is gone.
 */
export function useTodayPick({ ready, date, plan, place, withAI, items, isWorn, ask }: UseTodayPick) {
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
        (saved.withAI || !withAI) &&
        (whole || (saved.picks.length === 0 && saved.pieces === items.length))));

  const run = useCallback(
    async (shown: string[]) => {
      setBusy(true);
      try {
        asking ??= ask(shown).then((r) => {
          // Every outfit has been round once: start over.
          const seen = r.picks.some((p) => shown.includes(keyOf(p))) ? [] : shown;
          return {
            date, plan, place, withAI, pieces: items.length, picks: r.picks, at: 0,
            shown: [...seen, ...r.picks.slice(0, 1).map(keyOf)], problem: r.problem,
          };
        });
        store(await asking);
      } finally {
        asking = null;
        if (mounted.current) setBusy(false);
      }
    },
    [ask, date, plan, place, withAI, items.length, store]
  );

  useEffect(() => {
    if (ready && !settled && !busy) void run([]);
  }, [ready, settled, busy, run]);

  /** The next outfit: one already picked, or a new ask when they've all been shown. */
  const another = () => {
    if (!saved || busy) return;
    const at = saved.picks.findIndex((p, n) => n > saved.at && !saved.shown.includes(keyOf(p)) && p.itemIds.every((id) => owned.has(id)));
    if (at < 0) void run(saved.shown);
    else store({ ...saved, at, shown: [...saved.shown, keyOf(saved.picks[at])] });
  };

  return { pick: whole ? pick : undefined, worn, busy: busy || (ready && !settled), problem: saved?.problem, another, again: () => void run([]) };
}
