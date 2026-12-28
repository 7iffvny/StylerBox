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
  /** How many pieces she had, so an empty answer is tried again once she adds some. */
  pieces: number;
  picks: OutfitPick[];
  /** Which pick is on screen. */
  at: number;
  /** Outfits already shown today, so another ask brings new ones. */
  shown: string[];
  /** Why the AI had nothing, when she asked it. The outfit on screen then stays. */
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
  items: WardrobeItem[];
  /** True once she wore the pick: it then stays until she asks for something else. */
  isWorn: (pick: OutfitPick) => boolean;
  /** StylerBox's own pick, made on the device. */
  ask: Ask;
  /** The AI's, only when she asks for it. */
  askAI: Ask;
}

/**
 * Today's outfit. It's picked once and kept for the day, so opening the app again shows the same
 * one. It's picked again when the plan or the city changes, when the weather turns up after a pick
 * made without it, or when a piece is gone.
 */
export function useTodayPick({ ready, date, plan, place, items, isWorn, ask, askAI }: UseTodayPick) {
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

  const run = useCallback(
    async (shown: string[], who: 'app' | 'ai' = 'app') => {
      setBusy(true);
      try {
        asking ??= (who === 'ai' ? askAI : ask)(shown).then((r) => {
          const now = load();
          if (who === 'ai' && !r.picks.length && now) return { ...now, problem: r.problem };
          // Every outfit has been round once: start over.
          const seen = r.picks.some((p) => shown.includes(keyOf(p))) ? [] : shown;
          return {
            date, plan, place, pieces: items.length, picks: r.picks, at: 0,
            shown: [...seen, ...r.picks.slice(0, 1).map(keyOf)], problem: r.problem,
          };
        });
        store(await asking);
      } finally {
        asking = null;
        if (mounted.current) setBusy(false);
      }
    },
    [ask, askAI, date, plan, place, items.length, store]
  );

  useEffect(() => {
    if (ready && !settled && !busy) void run([]);
  }, [ready, settled, busy, run]);

  /** The next outfit: one already picked, or a new ask when they've all been shown. */
  const another = () => {
    if (!saved || busy) return;
    const at = saved.picks.findIndex((p, n) => n > saved.at && !saved.shown.includes(keyOf(p)) && p.itemIds.every((id) => owned.has(id)));
    if (at < 0) void run(saved.shown);
    else store({ ...saved, at, problem: undefined, shown: [...saved.shown, keyOf(saved.picks[at])] });
  };

  return { pick: whole ? pick : undefined, worn, busy: busy || (ready && !settled), problem: saved?.problem, another,
    again: () => void run([]),
    /** A second opinion from the AI, on top of what was already shown. */
    second: () => void run(saved?.date === date ? saved.shown : [], 'ai'),
    /** What she saw today before the outfit on screen, by key. */
    passed: pick && saved ? saved.shown.filter((key) => key !== keyOf(pick)) : [],
  };
}
