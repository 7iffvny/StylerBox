// What photo matching does with what it read: which of her pieces look like the pieces in an
// outfit photo, outfits that recreate a photo from her own closet, and how much each piece looks
// like the photos she likes (which the taste model learns from). Plain code, no models: see
// lookAlike.ts for those.
import type { Occasion, WardrobeItem } from '../types';
import { KIND_CATEGORIES, MATCH_WORDS, itemKind, matchLabel, similarity, type FoundPiece, type MatchLabel } from './lookAlike';
import { buildTitle, type SuggestedOutfit } from './outfits';
import { outfitSeasons } from './seasons';

export interface ItemMatch {
  item: WardrobeItem;
  similarity: number;
  label: MatchLabel;
}

export interface PieceMatches {
  piece: FoundPiece;
  /** Her pieces that look like it, most alike first. Empty when nothing she owns is close. */
  matches: ItemMatch[];
}

/** Whether a closet piece could be the piece in the photo: tops and jackets for a top, a cap for a hat. */
export function canBe(item: WardrobeItem, piece: Pick<FoundPiece, 'kind'>): boolean {
  if (!KIND_CATEGORIES[piece.kind].includes(item.category)) return false;
  return item.category !== 'accessories' || itemKind(item) === piece.kind;
}

export function matchPieces(
  pieces: FoundPiece[],
  items: WardrobeItem[],
  looks: ReadonlyMap<string, ArrayLike<number>>,
  max = 3
): PieceMatches[] {
  return pieces.map((piece) => {
    const matches: ItemMatch[] = [];
    for (const item of items) {
      const look = looks.get(item.id);
      if (!look || !canBe(item, piece)) continue;
      const sim = similarity(piece.look, look);
      const label = matchLabel(sim);
      if (label) matches.push({ item, similarity: Number(sim.toFixed(3)), label });
    }
    matches.sort((a, b) => b.similarity - a.similarity);
    return { piece, matches: matches.slice(0, max) };
  });
}

/** The word for how close a whole outfit is to the photo, from its pieces' average. */
function closeness(sims: number[]): string {
  const avg = sims.reduce((a, b) => a + b, 0) / sims.length;
  const label = matchLabel(avg) ?? 'loose';
  return `${MATCH_WORDS[label]} to your photo`;
}

/**
 * Outfits from her closet that recreate an outfit photo: the two closest tops and bottoms (or
 * dresses) paired up, with the closest shoes and accessories added. Best first.
 */
export function recreateLook(matched: PieceMatches[], skippedKeys: ReadonlySet<string> = new Set()): SuggestedOutfit[] {
  const of = (kind: FoundPiece['kind']) => matched.find((m) => m.piece.kind === kind)?.matches ?? [];
  const extras = (['shoes', 'hat', 'bag', 'scarf'] as const).map((k) => of(k)[0]).filter((m): m is ItemMatch => Boolean(m));
  const tops = of('top').slice(0, 2);
  const bottoms = of('bottom').slice(0, 2);
  const dresses = of('dress').slice(0, 2);

  const bases: ItemMatch[][] = [];
  for (const d of dresses) bases.push([d]);
  if (tops.length && bottoms.length) {
    for (const t of tops) for (const b of bottoms) bases.push([t, b]);
  } else if (!dresses.length) {
    // Only one half of the outfit found her pieces: still show those.
    for (const m of [...tops, ...bottoms]) bases.push([m]);
  }

  const out: SuggestedOutfit[] = [];
  const seen = new Set<string>();
  for (const base of bases) {
    const parts = [...base, ...extras.filter((e) => !base.some((b) => b.item.id === e.item.id))];
    const items = parts.map((p) => p.item);
    const key = items.map((i) => i.id).sort().join('|');
    if (seen.has(key) || skippedKeys.has(key)) continue;
    seen.add(key);
    const sims = parts.map((p) => p.similarity);
    const occasions = new Map<Occasion, number>();
    for (const item of items) for (const o of item.occasions) occasions.set(o, (occasions.get(o) ?? 0) + 1);
    const occasion = [...occasions.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'casual';
    out.push({
      key,
      title: buildTitle(items),
      occasion,
      seasons: outfitSeasons(items),
      items,
      score: Math.round((sims.reduce((a, b) => a + b, 0) / sims.length) * 100),
      note: closeness(sims),
      fromPhoto: true,
    });
  }
  return out.sort((a, b) => b.score - a.score);
}

/**
 * How much each of her pieces looks like the pieces in the photos she likes, from 0 to 1: the
 * best likeness to any photo piece it could be. Pieces with nothing read yet are left out.
 */
export function photoLikeness(
  items: WardrobeItem[],
  looks: ReadonlyMap<string, ArrayLike<number>>,
  photos: FoundPiece[][]
): Map<string, number> {
  const out = new Map<string, number>();
  const pieces = photos.flat();
  if (!pieces.length) return out;
  for (const item of items) {
    const look = looks.get(item.id);
    if (!look) continue;
    let best = -1;
    for (const piece of pieces) if (canBe(item, piece)) best = Math.max(best, similarity(piece.look, look));
    if (best >= 0) out.set(item.id, Number(best.toFixed(3)));
  }
  return out;
}
