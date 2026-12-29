// "Do I already own this?", answered on the device: how alike the photos are (photoAlike.ts)
// and whether each piece fits the words typed (searchWords.ts).
import type { DuplicateCheckResult, ItemMatch, WardrobeItem } from '../types';
import { FIT_WORDS, fitsDescription, knownBrands, readDescription } from './searchWords';
import { percentArticle } from './vision';

/** How far under the "yes" score an answer is still "maybe". */
export const MAYBE_GAP = 18;

interface Question {
  /** How alike the photo is to each piece's photo, 0 to 100, by piece id. Null when there's no photo. */
  photo: Map<string, number> | null;
  text: string;
  category?: string;
  /** The score that counts as "yes". */
  threshold?: number;
}

export function checkOwned(items: WardrobeItem[], { photo, text, category, threshold = 68 }: Question): DuplicateCheckResult {
  const source = photo ? 'visual' : 'text';
  if (items.length === 0) {
    return {
      verdict: 'no',
      confidence: 100,
      headline: 'No — your wardrobe is empty',
      explanation: 'Add a few pieces to your closet first, then check items anytime before buying.',
      source,
      matches: [],
    };
  }

  const wanted = readDescription(text, knownBrands(items));
  const said = (wanted.brand ? 1 : 0) + wanted.colors.length + wanted.kinds.length + wanted.words.length > 0;
  const maybe = Math.max(42, threshold - MAYBE_GAP);

  const scored = items
    .map((item) => {
      const fit = fitsDescription(item, wanted);
      const rightCategory = !category || category === 'all' || item.category === category;
      // A red hoodie isn't a black hoodie, nor a Nike one a Uniqlo one: the wrong brand, kind or
      // colour is never "maybe". A fit that isn't on the piece ("boxy") is never "yes".
      const fits = fit.brand && fit.color && fit.kind && rightCategory;
      const most = !fits ? maybe - 1 : fit.fit ? 100 : threshold - 1;
      const words = Math.round(Math.min(fit.share * 100, most));
      // Brand, kind and colour together name a piece well enough to trust over a photo from another angle.
      const named = fits && fit.share === 1 && Boolean(wanted.brand) && wanted.kinds.length > 0 && wanted.colors.length > 0;
      const alike = Math.round((photo?.get(item.id) ?? 0) * (rightCategory ? 1 : 0.76));

      let score = photo ? alike : words;
      if (photo && said) {
        // A photo that's the same is only doubted when the words say otherwise; fewer words than
        // that can't say a different-looking photo is the same piece.
        score = alike >= threshold && !fits ? threshold - 1 : Math.max(alike, named ? words : Math.min(words, threshold - 1));
      }

      const reasons: string[] = [];
      if (photo && alike >= 90) reasons.push('Looks like the same photo');
      else if (photo && alike >= threshold) reasons.push('Very similar photo');
      else if (photo && alike >= maybe) reasons.push('Similar photo');
      const same = [
        wanted.brand && fit.brand && 'brand',
        wanted.kinds.length > 0 && fit.kind && 'type',
        wanted.colors.length > 0 && fit.color && 'color',
        wanted.words.some((w) => FIT_WORDS.has(w)) && fit.fit && 'fit',
      ].filter(Boolean);
      if (same.length) reasons.push(`Same ${same.join(', ').replace(/, (\w+)$/, ' and $1')}`);
      if (said && fits && fit.share < 1) reasons.push('not everything you typed');
      return { fit, right: rightCategory, match: { item, score, colorScore: alike, structureScore: alike, tagScore: words, reasons } };
    })
    // When nothing fits, black hoodies are closer to a red hoodie than red tees are.
    .sort(
      (a, b) =>
        b.match.score - a.match.score || Number(b.fit.kind) - Number(a.fit.kind) || b.fit.share - a.fit.share
    );
  const matches: ItemMatch[] = scored.map((m) => m.match);

  const top = matches[0];
  const shown = matches.slice(0, 5).filter((m) => m.score > 0);

  if (top.score >= threshold) {
    const all = matches.filter((m) => m.score >= threshold).length;
    return {
      verdict: 'yes',
      confidence: Math.min(98, top.score),
      headline: 'Yes — you likely already own this',
      explanation:
        !photo && all > 1
          ? `${all} pieces in your closet fit that, such as "${top.item.name}".`
          : `"${top.item.name}" is ${percentArticle(top.score)} ${top.score}% match${
              top.reasons.length ? ` (${top.reasons.join(' · ').toLowerCase()})` : ''
            }.`,
      source,
      matches: shown,
    };
  }
  if (top.score >= maybe) {
    return {
      verdict: 'maybe',
      confidence: top.score,
      headline: 'Maybe — you own something similar',
      explanation: `"${top.item.name}" is ${percentArticle(top.score)} ${top.score}% partial match. Compare them side by side below to decide if you need another.`,
      source,
      matches: shown,
    };
  }
  // Why it's a no, from the pieces that come closest: the right thing in another colour or brand.
  const namedKind = wanted.kinds.length > 0;
  const otherColor = wanted.colors.length > 0 && namedKind && scored.some((m) => m.right && m.fit.kind && m.fit.brand);
  const otherBrand = wanted.brand && namedKind && scored.find((m) => m.right && m.fit.kind && m.fit.color);
  const brandName = wanted.brand?.label;
  const closest = otherBrand && `"${otherBrand.match.item.name}"${otherBrand.match.item.brand ? ` from ${otherBrand.match.item.brand}` : ''}`;
  const why = otherColor
    ? `You own ${brandName ? `${brandName} ` : ''}pieces like that, but none in ${wanted.colors.join(' and ')}.${closest ? ` The closest is ${closest}.` : ''}`
    : closest
      ? `You don't own one from ${brandName}. The closest is ${closest}.`
      : `Nothing in your closet fits that.${shown.length ? ' The closest pieces are below.' : ''}`;
  return {
    verdict: 'no',
    // A photo from another angle can hide a piece she owns, so a photo alone is never sure.
    confidence: Math.min(photo && !said ? 75 : 96, Math.max(55, 100 - top.score)),
    headline: 'No — looks new to your closet',
    explanation:
      photo && !said
        ? 'No photo in your closet looks like this one. A different angle can hide a match, so type its brand, color and type, like "black Uniqlo tee", to be sure.'
        : why,
    source,
    matches: shown,
  };
}
