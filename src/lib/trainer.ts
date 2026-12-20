// Which outfit the Trainer shows next. Answers teach the taste model most where it is least
// sure (a guess near 50%), so most turns show one of those; every third shows its best guess,
// so she can tell it when it's right or wrong about what it thinks she likes.
import type { WardrobeItem } from '../types';
import { generateOutfitSuggestions, type SuggestedOutfit } from './outfits';
import { outfitLikeness, predictTaste, type TasteModel } from './tasteModel';

/** Outfits from her closet to rate: ideas from many shuffles, each pairing once. */
export function trainerPool(items: WardrobeItem[], shuffles = 12): SuggestedOutfit[] {
  const seen = new Set<string>();
  const out: SuggestedOutfit[] = [];
  let avoid = new Set<string>();
  for (let seed = 0; seed < shuffles; seed++) {
    const ideas = generateOutfitSuggestions(items, { seedOffset: seed, avoidIds: avoid });
    for (const idea of ideas) {
      if (seen.has(idea.key)) continue;
      seen.add(idea.key);
      out.push(idea);
    }
    avoid = new Set(ideas.flatMap((i) => i.items.map((it) => it.id)));
  }
  return out;
}

/** How sure it is about an outfit, 0 (a coin toss) to 1 (certain either way). */
export const sureness = (p: number) => Math.abs(p - 0.5) * 2;

/**
 * The next outfit to rate. Skips ones she has rated, and the top she just saw when it can.
 * `turn` counts her answers, so every third turn shows the model's best guess.
 */
export function pickNext(
  pool: SuggestedOutfit[],
  model: TasteModel | null,
  rated: ReadonlySet<string>,
  turn: number,
  lastTopId?: string,
  likeness?: ReadonlyMap<string, number>
): { outfit: SuggestedOutfit; guess: number | null } | null {
  const left = pool.filter((o) => !rated.has(o.key));
  if (!left.length) return null;
  const fresh = left.filter((o) => !lastTopId || !o.items.some((i) => i.id === lastTopId));
  const choices = fresh.length ? fresh : left;
  if (!model) {
    // Nothing learned yet: go down the list, which mixes colours and pieces.
    return { outfit: choices[turn % choices.length], guess: null };
  }
  const scored = choices.map((outfit) => ({
    outfit,
    guess: predictTaste(model, outfit.items, likeness ? outfitLikeness(outfit.items, likeness) : null),
  }));
  const best =
    turn % 3 === 2
      ? scored.reduce((a, b) => (b.guess > a.guess ? b : a))
      : scored.reduce((a, b) => (sureness(b.guess) < sureness(a.guess) ? b : a));
  return best;
}
