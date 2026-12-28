import { useEffect, useRef, useState } from 'react';
import type { AppSettings, WardrobeItem } from '../types';
import { AILimitError } from '../lib/ai';
import { canReadPhotos, PHOTOS_PER_ASK, readDetails, unreadPieces } from '../lib/pieceDetails';

export interface PieceDetailsState {
  /** Ask first: there's a Gemini key and photos to read, and this person hasn't answered yet. */
  shouldAsk: boolean;
  /** How many pieces are read so far, while it's looking. */
  progress: { done: number; total: number } | null;
  /** Why it stopped early. It goes on by itself the next time the app opens. */
  paused: 'limit' | 'failed' | null;
  /** Pieces read since the app opened, once it's done. */
  finished: number;
}

/**
 * Lets the stylist look at each piece's photo once, a few at a time, but only after the person
 * said yes. Pieces added later are read as they come in.
 */
export function usePieceDetails(items: WardrobeItem[], settings: AppSettings, onSaved: () => Promise<void>): PieceDetailsState {
  const [paused, setPaused] = useState<PieceDetailsState['paused']>(null);
  const [busy, setBusy] = useState(false);
  const [finished, setFinished] = useState(0);
  const running = useRef(false);
  /** Read, but the answer left them out: not asked about again until the app is opened again. */
  const passedOver = useRef(new Set<string>());

  const able = canReadPhotos(settings);
  const allowed = able && settings.stylistPhotos === true;
  const latest = useRef({ allowed, onSaved });
  latest.current = { allowed, onSaved };

  const unread = unreadPieces(items);
  const waiting = unread.filter((i) => !passedOver.current.has(i.id));

  useEffect(() => {
    // Another key or a new yes is worth another try.
    setPaused(null);
  }, [allowed, settings.geminiApiKey]);

  useEffect(() => {
    if (!allowed || paused || running.current || !waiting.length) return;
    running.current = true;
    setBusy(true);
    const batch = waiting.slice(0, PHOTOS_PER_ASK);
    readDetails(batch, settings, () => latest.current.allowed)
      .then(async (saved) => {
        for (const i of batch) if (!saved.includes(i.id)) passedOver.current.add(i.id);
        setFinished((n) => n + saved.length);
        await latest.current.onSaved();
      })
      .catch((err) => setPaused(err instanceof AILimitError ? 'limit' : 'failed'))
      .finally(() => {
        running.current = false;
        setBusy(false);
      });
    // `busy` starts the next few once these are saved.
  }, [allowed, paused, busy, waiting, settings]);

  const total = items.length;
  return {
    shouldAsk: able && settings.stylistPhotos === undefined && unread.length > 0,
    progress: allowed && !paused && waiting.length ? { done: total - unread.length, total } : null,
    paused: allowed && waiting.length ? paused : null,
    finished: waiting.length ? 0 : finished,
  };
}
