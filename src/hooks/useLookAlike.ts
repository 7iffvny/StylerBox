import { useCallback, useEffect, useRef, useState } from 'react';
import type { InspirationPhoto, WardrobeItem } from '../types';
import type { FoundPiece } from '../lib/lookAlike';
import {
  clearLooks,
  getItemLooks,
  getPhotoLooks,
  itemSig,
  ITEMS_VERSION,
  piecesSig,
  PIECES_VERSION,
  pruneLooks,
  putItemLook,
  putPhotoLook,
} from '../lib/lookCache';

/** Photo matching is off until she turns it on, since it downloads the models. */
const PHOTO_MATCH_KEY = 'stylerbox_photo_match_v1';

export type LookStatus = 'off' | 'loading' | 'reading' | 'ready' | 'error';

export interface LookAlikeState {
  status: LookStatus;
  /** How far the one-time model download is, 0 to 1. */
  downloadShare: number;
  /** Pieces and photos read so far in this pass, when reading. */
  progress: { done: number; total: number } | null;
  itemLooks: ReadonlyMap<string, Float32Array>;
  /** Each piece's colour in its own photo, by item id. */
  itemTones: ReadonlyMap<string, string>;
  photoPieces: ReadonlyMap<string, FoundPiece[]>;
  error: string | null;
  turnOn: () => void;
  turnOff: () => Promise<void>;
}

const photoOf = (item: WardrobeItem) => item.thumbnailDataUrl || item.imageDataUrl;
const pause = () => new Promise((r) => setTimeout(r, 0));

/**
 * Reads each closet piece and outfit photo once with the on-device models, keeps what it read
 * (see lookCache.ts) and reads again only what's new or has a new photo. Photos go first, since
 * they're few and the matches need them.
 */
export function useLookAlike(items: WardrobeItem[], photos: InspirationPhoto[]): LookAlikeState {
  const [on, setOn] = useState(() => localStorage.getItem(PHOTO_MATCH_KEY) === '1');
  const [status, setStatus] = useState<LookStatus>(on ? 'loading' : 'off');
  const [downloadShare, setDownloadShare] = useState(0);
  const [progress, setProgress] = useState<LookAlikeState['progress']>(null);
  const [itemLooks, setItemLooks] = useState<Map<string, Float32Array>>(() => new Map());
  const [itemTones, setItemTones] = useState<Map<string, string>>(() => new Map());
  const [photoPieces, setPhotoPieces] = useState<Map<string, FoundPiece[]>>(() => new Map());
  const [error, setError] = useState<string | null>(null);
  const [kick, setKick] = useState(0);

  const latest = useRef({ items, photos });
  latest.current = { items, photos };
  const sigs = useRef<{ items: Map<string, string>; photos: Map<string, string> } | null>(null);
  const running = useRef(false);
  const generation = useRef(0);

  // Leaving Outfits stops the pass: it carried on behind other screens, and each visit added
  // another beside it. What it read is kept, so the next visit goes on from there.
  useEffect(
    () => () => {
      generation.current++;
      running.current = false;
    },
    []
  );

  useEffect(() => {
    if (!on || running.current) return;
    running.current = true;
    const gen = generation.current;
    const stale = () => gen !== generation.current;
    void (async () => {
      try {
        // What was read before shows right away.
        if (!sigs.current) {
          const [itemRecs, photoRecs] = await Promise.all([getItemLooks(), getPhotoLooks()]);
          if (stale()) return;
          sigs.current = {
            items: new Map(itemRecs.map((r) => [r.id, r.sig])),
            photos: new Map(photoRecs.map((r) => [r.id, r.sig])),
          };
          // Anything read by an older version is read again before it's used.
          const current = itemRecs.filter((r) => r.sig.startsWith(`${ITEMS_VERSION}:`));
          setItemLooks(new Map(current.map((r) => [r.id, r.look])));
          setItemTones(new Map(current.flatMap((r): Array<[string, string]> => (r.hex ? [[r.id, r.hex]] : []))));
          setPhotoPieces(
            new Map(photoRecs.filter((r) => r.sig.startsWith(`${PIECES_VERSION}:`)).map((r) => [r.id, r.pieces]))
          );
        }
        const known = sigs.current;
        const pending = () => {
          const { items: its, photos: phs } = latest.current;
          return {
            photos: phs.filter((p) => known.photos.get(p.id) !== piecesSig(p.imageDataUrl)),
            items: its.filter((i) => photoOf(i) && known.items.get(i.id) !== itemSig(photoOf(i))),
          };
        };
        let todo = pending();
        const total = todo.photos.length + todo.items.length;
        if (total > 0) {
          setStatus('loading');
          const lookAlike = await import('../lib/lookAlike');
          await lookAlike.loadLookModels(setDownloadShare);
          if (stale()) return;
          setStatus('reading');
          let done = 0;
          setProgress({ done, total });
          while (!stale() && (todo.photos.length || todo.items.length)) {
            const photo = todo.photos[0];
            if (photo) {
              const sig = piecesSig(photo.imageDataUrl);
              let pieces: FoundPiece[] = [];
              try {
                pieces = await lookAlike.findPiecesInPhoto(photo.imageDataUrl);
              } catch {
                // An unreadable photo counts as read, with nothing found, so it isn't tried forever.
              }
              await putPhotoLook({ id: photo.id, sig, pieces });
              known.photos.set(photo.id, sig);
              if (stale()) return;
              setPhotoPieces((prev) => new Map(prev).set(photo.id, pieces));
            } else {
              const item = todo.items[0];
              const sig = itemSig(photoOf(item));
              try {
                const { look, hex } = await lookAlike.lookOfItem(item);
                await putItemLook({ id: item.id, sig, look, hex });
                if (stale()) return;
                setItemLooks((prev) => new Map(prev).set(item.id, look));
                setItemTones((prev) => {
                  const next = new Map(prev);
                  if (hex) next.set(item.id, hex);
                  else next.delete(item.id);
                  return next;
                });
              } catch {
                // Skip a photo that can't be read; it's tried again next time the app opens.
              }
              known.items.set(item.id, sig);
            }
            done++;
            setProgress({ done: Math.min(done, total), total: Math.max(total, done) });
            await pause();
            todo = pending();
          }
        }
        if (stale()) return;
        const { items: its, photos: phs } = latest.current;
        await pruneLooks(new Set(its.map((i) => i.id)), new Set(phs.map((p) => p.id)));
        setProgress(null);
        setStatus('ready');
        setError(null);
      } catch (err) {
        if (stale()) return;
        setStatus('error');
        setError(err instanceof Error ? err.message : 'Photo matching could not start.');
      } finally {
        // One that was stopped doesn't speak for the pass that came after it.
        if (!stale()) running.current = false;
      }
    })();
  }, [on, items, photos, kick]);

  // When a pass ends with new pieces or photos added meanwhile, go round again.
  useEffect(() => {
    if (status === 'ready' && on) setKick((k) => k + 1);
    // Only when a pass finishes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status]);

  const turnOn = useCallback(() => {
    localStorage.setItem(PHOTO_MATCH_KEY, '1');
    setError(null);
    setStatus('loading');
    setOn(true);
    setKick((k) => k + 1);
  }, []);

  const turnOff = useCallback(async () => {
    localStorage.setItem(PHOTO_MATCH_KEY, '0');
    generation.current++;
    running.current = false;
    sigs.current = null;
    setOn(false);
    setStatus('off');
    setProgress(null);
    setItemLooks(new Map());
    setItemTones(new Map());
    setPhotoPieces(new Map());
    await clearLooks();
  }, []);

  return { status, downloadShare, progress, itemLooks, itemTones, photoPieces, error, turnOn, turnOff };
}
