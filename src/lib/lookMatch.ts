// What photo matching does with what it read: which of her pieces look like the pieces in an
// outfit photo, outfits that recreate a photo from her own closet, and how much each piece looks
// like the photos she likes (which the taste model learns from). Plain code, no models: see
// lookAlike.ts for those.
import type { Occasion, WardrobeItem } from '../types';
import { colorDistance, KIND_CATEGORIES, MATCH_THRESHOLDS, MATCH_WORDS, itemKind, matchLabel, similarity, type FoundPiece, type MatchLabel } from './lookAlike';
import { buildTitle, isButtonUp, opensUp, type SuggestedOutfit } from './outfits';
import { outfitSeasons } from './seasons';

interface ItemMatch {
  item: WardrobeItem;
  similarity: number;
  label: MatchLabel;
}

export interface PieceMatches {
  piece: FoundPiece;
  /** Her pieces that look like it, most alike first. Empty when nothing she owns is close. */
  matches: ItemMatch[];
}

/** Shorts, by type or name ("Wide Shorts"; not "Short Sleeve Shirt"). */
export function isShorts(item: Pick<WardrobeItem, 'subcategory' | 'name'>): boolean {
  return /\bshorts\b/i.test(item.subcategory ?? '') || /\bshorts\b/i.test(item.name ?? '');
}

/** Tops too thick or fussy to wear under an open shirt. */
const NOT_UNDER = new Set(['Hoodie', 'Sweater', 'Sweatshirt', 'Cardigan', 'Polo', 'Sports Bra']);

/** Whether a closet piece could be the piece in the photo: tops and jackets for a top, a cap for a hat. */
export function canBe(item: WardrobeItem, piece: Pick<FoundPiece, 'kind' | 'length' | 'layer'>): boolean {
  if (!KIND_CATEGORIES[piece.kind].includes(item.category)) return false;
  // Worn open, it's a button-up, a zip hoodie or a jacket; the one under it is a plain tee or tank.
  if (piece.layer === 'over' && !opensUp(item)) return false;
  if (piece.layer === 'under' && (opensUp(item) || NOT_UNDER.has(item.subcategory))) return false;
  // Full-length trousers in a photo are never matched to shorts, nor shorts to trousers.
  if (piece.kind === 'bottom' && piece.length) {
    if ((piece.length === 'short') !== isShorts(item)) return false;
  }
  return item.category !== 'accessories' || itemKind(item) === piece.kind;
}

/**
 * How much to take off a look-alike score when the colours differ. The look model mostly reads
 * shape on busy screenshots, so on her own photos it put white tees closest to black ones, and
 * beige cargos closest to light blue jeans. A like colour costs nothing, black against white 0.25.
 */
export function colorPenalty(pieceHex: string, itemHex: string | undefined): number {
  if (!itemHex) return 0;
  const d = colorDistance(pieceHex, itemHex);
  return Math.min(1, Math.max(0, (d - 10) / 35)) * 0.25;
}

/** What the same colour by name adds: a dim room can leave olive nearly black, but it's still olive. */
const SAME_COLOR = 0.1;
/** What jeans get for washed blue bottoms, which are nearly always denim. */
const DENIM = 0.05;
/** A colour read this far from the one saved on the piece is the model or the backdrop, not the piece. */
const TONE_OFF = 45;

/**
 * How alike a closet piece is to a piece in a photo: look, more for the same colour, less for a
 * different one. `tone` is the piece's colour in its own photo, truer than the swatch of its name.
 */
function pieceScore(piece: FoundPiece, item: WardrobeItem, look: ArrayLike<number>, tone?: string): number {
  const own = tone && (!item.primaryHex || colorDistance(tone, item.primaryHex) < TONE_OFF) ? tone : item.primaryHex;
  let score = similarity(piece.look, look);
  // The same name doesn't cover for a red and black shoe saved as White next to a white one.
  if (item.colors[0] !== piece.color) score -= colorPenalty(piece.hex, own);
  else if (!own || colorDistance(piece.hex, own) < 30) score += SAME_COLOR;
  if (piece.kind === 'bottom' && item.subcategory === 'Jeans' && ['Light Blue', 'Denim'].includes(piece.color) && item.colors.some((c) => ['Light Blue', 'Denim', 'Blue'].includes(c))) {
    score += DENIM;
  }
  // Buttoned up in a store photo, an open shirt looks little like itself: the kind and colour settle it.
  if (piece.layer === 'over' && isButtonUp(item) && item.colors[0] === piece.color) score = Math.max(score, MATCH_THRESHOLDS.loose);
  return Math.min(1, score);
}

const isSleeveless = (item: WardrobeItem) => /\b(tank|sleeveless|camisole|cami)\b/i.test(`${item.subcategory} ${item.name}`);

/** The closest few. An open shirt hides the sleeves of the one under it, so both a tee and a tank are shown. */
function closest(matches: ItemMatch[], piece: FoundPiece, max: number): ItemMatch[] {
  const sorted = [...matches].sort((a, b) => b.similarity - a.similarity);
  const top = sorted.slice(0, max);
  if (piece.layer !== 'under' || top.length < max) return top;
  const other = sorted.slice(max).find((m) => isSleeveless(m.item) !== isSleeveless(top[0].item));
  if (other && top.every((m) => isSleeveless(m.item) === isSleeveless(top[0].item))) top[max - 1] = other;
  return top;
}

export function matchPieces(
  pieces: FoundPiece[],
  items: WardrobeItem[],
  looks: ReadonlyMap<string, ArrayLike<number>>,
  tones: ReadonlyMap<string, string> = new Map(),
  max = 3
): PieceMatches[] {
  return pieces.map((piece) => {
    const matches: ItemMatch[] = [];
    for (const item of items) {
      const look = looks.get(item.id);
      if (!look || !canBe(item, piece)) continue;
      const sim = pieceScore(piece, item, look, tones.get(item.id));
      const label = matchLabel(sim);
      if (label) matches.push({ item, similarity: Number(sim.toFixed(3)), label });
    }
    return { piece, matches: closest(matches, piece, max) };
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
 * dresses) paired up, an open shirt with the tee or tank under it, and the closest shoes and
 * accessories added. Best first.
 */
export function recreateLook(matched: PieceMatches[], skippedKeys: ReadonlySet<string> = new Set()): SuggestedOutfit[] {
  const of = (kind: FoundPiece['kind'], layer?: FoundPiece['layer']) =>
    matched.find((m) => m.piece.kind === kind && (!layer || m.piece.layer === layer))?.matches ?? [];
  const extras = (['shoes', 'hat', 'bag', 'scarf'] as const).map((k) => of(k)[0]).filter((m): m is ItemMatch => Boolean(m));
  // An open shirt goes with the closest tee or tank under it; if she has only one of the two, that one is the top.
  const over = of('top', 'over').slice(0, 2);
  const under = of('top', 'under').slice(0, 2);
  const layered = over.length > 0 && under.length > 0;
  const tops: ItemMatch[][] = (layered ? over : [over, under, of('top').slice(0, 2)].find((m) => m.length) ?? []).map((t) =>
    layered ? [t, under[0]] : [t]
  );
  const bottoms = of('bottom').slice(0, 2);
  const dresses = of('dress').slice(0, 2);

  const bases: ItemMatch[][] = [];
  for (const d of dresses) bases.push([d]);
  if (tops.length && bottoms.length) {
    for (const t of tops) for (const b of bottoms) bases.push([...t, b]);
  } else if (!dresses.length) {
    // Only one half of the outfit found her pieces: still show those.
    bases.push(...tops, ...bottoms.map((b) => [b]));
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
  photos: FoundPiece[][],
  tones: ReadonlyMap<string, string> = new Map()
): Map<string, number> {
  const out = new Map<string, number>();
  const pieces = photos.flat();
  if (!pieces.length) return out;
  for (const item of items) {
    const look = looks.get(item.id);
    if (!look) continue;
    let best = -1;
    for (const piece of pieces) if (canBe(item, piece)) best = Math.max(best, pieceScore(piece, item, look, tones.get(item.id)));
    if (best >= 0) out.set(item.id, Number(best.toFixed(3)));
  }
  return out;
}
