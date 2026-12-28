// What she took off "Your Style So Far". The card is worked out again from her photos, saves and
// hearts every time, so a removed entry is remembered by name and left out of both the card and
// what the outfit picks lean on. Removing one means "don't count this as something I like" (or
// pass on), not "avoid it": it goes back to no opinion.
import { PATTERN_LABEL } from './constants';
import { describeTone, topColors, topPairs, pairKey, type StyleProfile } from './styleProfile';
import { describeFeature, explainTaste, lookFavorites, type TasteModel } from './tasteModel';
import type { Pattern, WardrobeItem } from '../types';

export type StyleRow = 'color' | 'combo' | 'feel' | 'vibe' | 'shape' | 'go' | 'pass' | 'look' | 'key';

/** How a removed entry is remembered, e.g. "combo:brown|tan". */
export function entryKey(row: StyleRow, value: string): string {
  return `${row}:${row === 'look' ? value : value.trim().toLowerCase()}`;
}

const titleCase = (s: string) => s.replace(/(^|\s)\w/g, (c) => c.toUpperCase());

/** A removed entry in words, for putting it back. Null when it was a piece she no longer has. */
export function entryLabel(key: string, items: WardrobeItem[]): string | null {
  const row = key.slice(0, key.indexOf(':'));
  const value = key.slice(key.indexOf(':') + 1);
  if (row === 'look') {
    const item = items.find((i) => i.id === value);
    return item ? `${item.name} (look)` : null;
  }
  if (row === 'combo') return value.split('|').map(titleCase).join(' + ');
  if (row === 'pass') return `${titleCase(value)} (you pass on)`;
  if (row === 'go') return `${titleCase(value)} (you go for)`;
  return titleCase(value);
}

const patternLabel = (p: string) => PATTERN_LABEL[p as Pattern] ?? p;

/** Takes liking out of these weights and leaves any dislike she has taught it since. */
function withoutLikes<T extends Partial<Record<string, number>>>(weights: T, isRemoved: (key: string) => boolean): T {
  return Object.fromEntries(Object.entries(weights).filter(([k, w]) => !((w ?? 0) > 0 && isRemoved(k)))) as T;
}

/** The profile the outfit picks use, without what she removed. */
export function editProfile(profile: StyleProfile, removed: ReadonlySet<string>): StyleProfile {
  if (!removed.size) return profile;
  const kept = (row: StyleRow) => (w: string) => !removed.has(entryKey(row, w));
  const tone = (part: Partial<StyleProfile>) =>
    describeTone({ ...profile, brightness: null, saturation: null, ...part }).some((w) => !kept('feel')(w));
  return {
    ...profile,
    colorWeights: withoutLikes(profile.colorWeights, (c) => removed.has(entryKey('color', c))),
    pairWeights: withoutLikes(profile.pairWeights, (p) => removed.has(entryKey('combo', p))),
    patternWeights: withoutLikes(profile.patternWeights, (p) => removed.has(entryKey('feel', patternLabel(p)))),
    brightness: tone({ brightness: profile.brightness }) ? null : profile.brightness,
    saturation: tone({ saturation: profile.saturation }) ? null : profile.saturation,
    vibes: profile.vibes.filter(kept('vibe')),
    silhouettes: profile.silhouettes.filter(kept('shape')),
    keyPieces: profile.keyPieces.filter(kept('key')),
  };
}

/** Whether something the taste model learned is covered by an entry she removed. */
function forgets(feature: string, weight: number, text: string | null, removed: ReadonlySet<string>): boolean {
  if (text && removed.has(entryKey(weight > 0 ? 'go' : 'pass', text))) return true;
  if (weight <= 0) return false;
  // The model groups colours in families (cream counts as white). Removing "Cream + Black" must
  // not take "Black + White" with it, so only names that are their own family carry over.
  const [kind, ...rest] = feature.split(':');
  if (kind === 'col') return removed.has(entryKey('color', rest[1]));
  if (kind === 'pair') {
    const [a, b] = rest[0].split('+');
    return removed.has(entryKey('combo', pairKey(a, b)));
  }
  return false;
}

/** The taste model the outfit picks use, without what she removed. */
export function editTasteModel(model: TasteModel | null, removed: ReadonlySet<string>, items: WardrobeItem[]): TasteModel | null {
  if (!model || !removed.size) return model;
  const byId = new Map(items.map((i) => [i.id, i]));
  const weights = Object.fromEntries(
    Object.entries(model.weights).filter(([k, w]) => !forgets(k, w, describeFeature(k, byId), removed))
  );
  // A piece taken off "Your kind of look" is no longer judged by how it looks.
  const look = model.look && {
    ...model.look,
    looks: new Map([...model.look.looks].filter(([id]) => !removed.has(entryKey('look', id)))),
  };
  return { ...model, weights, look };
}

/**
 * What the card shows. Each row is worked out first and what she removed is taken out after, so
 * removing one entry doesn't bring up another one in its place.
 */
export function styleCard(profile: StyleProfile, model: TasteModel | null, items: WardrobeItem[], removed: ReadonlySet<string>) {
  const kept = (row: StyleRow) => (w: string) => !removed.has(entryKey(row, w));
  const patterns = Object.entries(profile.patternWeights)
    .filter(([, w]) => (w ?? 0) > 0.3)
    .sort((a, b) => (b[1] ?? 0) - (a[1] ?? 0))
    .map(([p]) => patternLabel(p));
  const taste = model
    ? explainTaste(model, items, 5, (feature, w, text) => forgets(feature, w, text, removed))
    : { likes: [], dislikes: [] };
  return {
    colors: topColors(profile).filter(kept('color')),
    pairs: topPairs(profile).filter(([a, b]) => kept('combo')(pairKey(a, b))),
    feel: [...describeTone(profile), ...patterns].filter(kept('feel')),
    vibes: profile.vibes.filter(kept('vibe')),
    shapes: profile.silhouettes.filter(kept('shape')),
    likes: taste.likes,
    dislikes: taste.dislikes,
    looks: model ? lookFavorites(model, items).filter((i) => kept('look')(i.id)) : [],
    keyPieces: profile.keyPieces.filter(kept('key')),
  };
}
