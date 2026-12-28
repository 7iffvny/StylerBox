import type {
  InspirationPhoto,
  Pattern,
  StyleFeedback,
  VisualFingerprint,
  WardrobeItem,
} from '../types';
import { findNearestColorName, hexToHsl } from './vision';

/**
 * What the app has learned about Tiffany's taste, built on her device from the
 * outfit photos she pastes in, the ideas she saves or skips, and the pieces she hearts. Everything here
 * is plain counting: no model is trained and nothing leaves the device.
 */
export interface StyleProfile {
  /** How many photos, saved or skipped ideas and hearted pieces the profile is built from. */
  signals: number;
  /** Lowercase colour name to a liking from -1 (avoid) to 1 (love). */
  colorWeights: Record<string, number>;
  /** Two lowercase colour names, sorted and joined with "|", to a liking from -1 to 1. */
  pairWeights: Record<string, number>;
  patternWeights: Partial<Record<Pattern, number>>;
  /** Average lightness (0 dark to 1 light) of the photos, if there are any. */
  brightness: number | null;
  /** Average colour strength (0 muted to 1 bold) of the photos, if there are any. */
  saturation: number | null;
  vibes: string[];
  silhouettes: string[];
  keyPieces: string[];
  /** Outfit keys she skipped, so they don't come back. */
  skippedKeys: string[];
  /** Pieces she hearted; ideas that use them rank higher. */
  favoriteIds: string[];
}

export const EMPTY_PROFILE: StyleProfile = {
  signals: 0,
  colorWeights: {},
  pairWeights: {},
  patternWeights: {},
  brightness: null,
  saturation: null,
  vibes: [],
  silhouettes: [],
  keyPieces: [],
  skippedKeys: [],
  favoriteIds: [],
};

const PLAIN_PATTERNS: Pattern[] = ['solid', 'denim', 'knit', 'textured'];

/** The colours in a photo, read on the device: the main shades, most first. */
export function colorsFromFingerprint(fp: VisualFingerprint, max = 4): string[] {
  const names: string[] = [];
  for (const dc of fp.dominantColors) {
    // Tiny specks are usually background or skin, not the outfit.
    if (dc.weight < 0.06 && names.length > 0) continue;
    const { name } = findNearestColorName(dc.hex);
    if (!names.includes(name)) names.push(name);
    if (names.length >= max) break;
  }
  return names;
}

/**
 * Whether a photo's colours were read automatically, so a better read may replace them. Her
 * own fixes never are. Photos saved before the source was kept count as automatic while
 * their colours are still exactly what the whole photo gave.
 */
export function colorsAreAuto(photo: Pick<InspirationPhoto, 'colors' | 'colorsSource' | 'fingerprint'>): boolean {
  if (photo.colorsSource) return photo.colorsSource !== 'user';
  const read = colorsFromFingerprint(photo.fingerprint);
  return read.length === photo.colors.length && read.every((c) => photo.colors.includes(c));
}

export function pairKey(a: string, b: string): string {
  return [a.trim().toLowerCase(), b.trim().toLowerCase()].sort().join('|');
}

export function outfitKey(items: Pick<WardrobeItem, 'id'>[]): string {
  return items
    .map((i) => i.id)
    .sort()
    .join('|');
}

function add(map: Record<string, number>, key: string, value: number) {
  map[key] = (map[key] || 0) + value;
}

function normalize<K extends string>(map: Partial<Record<K, number>>): Partial<Record<K, number>> {
  const values = Object.values(map) as number[];
  const max = Math.max(0, ...values.map((v) => Math.abs(v)));
  if (max === 0) return {};
  const out: Partial<Record<K, number>> = {};
  for (const [k, v] of Object.entries(map) as Array<[K, number]>) {
    out[k] = Number((v / max).toFixed(3));
  }
  return out;
}

function addColorsAndPairs(
  colors: string[],
  colorMap: Record<string, number>,
  pairMap: Record<string, number>,
  colorWeight: number,
  pairWeight: number
) {
  const clean = Array.from(new Set(colors.map((c) => c.trim().toLowerCase()).filter(Boolean)));
  clean.forEach((c, i) => add(colorMap, c, colorWeight * Math.max(0.4, 1 - i * 0.2)));
  for (let i = 0; i < clean.length; i++) {
    for (let j = i + 1; j < clean.length; j++) {
      add(pairMap, pairKey(clean[i], clean[j]), pairWeight);
    }
  }
}

function topLabels(lists: string[][], max = 6): string[] {
  const counts = new Map<string, { label: string; n: number }>();
  for (const list of lists) {
    for (const raw of list) {
      const label = raw.trim();
      if (!label) continue;
      const key = label.toLowerCase();
      const entry = counts.get(key);
      if (entry) entry.n++;
      else counts.set(key, { label, n: 1 });
    }
  }
  return Array.from(counts.values())
    .sort((a, b) => b.n - a.n)
    .slice(0, max)
    .map((e) => e.label);
}

export function buildStyleProfile(
  photos: InspirationPhoto[],
  feedback: StyleFeedback[],
  /** Her wardrobe; the pieces she hearted count as liking their colours. */
  items: WardrobeItem[] = []
): StyleProfile {
  const favorites = items.filter((i) => i.favorite);
  if (photos.length === 0 && feedback.length === 0 && favorites.length === 0) return EMPTY_PROFILE;

  const colorMap: Record<string, number> = {};
  const pairMap: Record<string, number> = {};
  const patternMap: Partial<Record<Pattern, number>> = {};
  let brightness = 0;
  let saturation = 0;

  for (const photo of photos) {
    addColorsAndPairs(photo.colors, colorMap, pairMap, 1, 1);
    if (photo.cues) {
      addColorsAndPairs(photo.cues.colors, colorMap, pairMap, 0.6, 0.6);
      for (const p of photo.cues.patterns) patternMap[p] = (patternMap[p] || 0) + 1;
    }
    brightness += photo.fingerprint.brightness;
    saturation += photo.fingerprint.saturation;
  }

  const skippedKeys: string[] = [];
  for (const entry of feedback) {
    if (entry.verdict === 'saved') {
      addColorsAndPairs(entry.colors, colorMap, pairMap, 0.6, 0.7);
      for (const p of entry.patterns) patternMap[p] = (patternMap[p] || 0) + 0.5;
    } else {
      // A skip says more about the combination than about any one colour.
      addColorsAndPairs(entry.colors, colorMap, pairMap, -0.2, -0.6);
      for (const p of entry.patterns) {
        if (!PLAIN_PATTERNS.includes(p)) patternMap[p] = (patternMap[p] || 0) - 0.3;
      }
      skippedKeys.push(entry.id);
    }
  }

  // A hearted piece says she likes its colours, a little less than a saved outfit does.
  for (const item of favorites) {
    addColorsAndPairs(item.colors, colorMap, pairMap, 0.4, 0.2);
    patternMap[item.pattern] = (patternMap[item.pattern] || 0) + 0.3;
  }

  const withCues = photos.filter((p) => p.cues);
  return {
    // Two hearts teach about as much as one saved idea.
    signals: photos.length + feedback.length + Math.ceil(favorites.length / 2),
    colorWeights: normalize(colorMap) as Record<string, number>,
    pairWeights: normalize(pairMap) as Record<string, number>,
    patternWeights: normalize(patternMap),
    brightness: photos.length ? Number((brightness / photos.length).toFixed(3)) : null,
    saturation: photos.length ? Number((saturation / photos.length).toFixed(3)) : null,
    vibes: topLabels(withCues.map((p) => p.cues!.vibes)),
    silhouettes: topLabels(withCues.map((p) => p.cues!.silhouettes)),
    keyPieces: topLabels(withCues.map((p) => p.cues!.keyPieces), 8),
    skippedKeys,
    favoriteIds: favorites.map((i) => i.id),
  };
}

/** How much the profile should sway suggestions: none at first, up to 40% once it knows her. */
export function tasteInfluence(profile: StyleProfile): number {
  if (profile.signals === 0) return 0;
  return Math.min(0.4, 0.12 + profile.signals * 0.025);
}

function itemColors(item: WardrobeItem): string[] {
  return item.colors.map((c) => c.trim().toLowerCase()).filter(Boolean);
}

/** How well an outfit fits her taste, from 0 to 1, where 0.5 means no opinion. */
export function tasteScore(items: WardrobeItem[], profile: StyleProfile): number {
  if (profile.signals === 0 || items.length === 0) return 0.5;

  // Colours she likes
  let colorSum = 0;
  for (const item of items) {
    const weights = itemColors(item).map((c) => profile.colorWeights[c] ?? 0);
    colorSum += weights.length ? Math.max(...weights) : 0;
  }
  const colorPart = (colorSum / items.length + 1) / 2;

  // Colour combinations she likes
  let pairSum = 0;
  let pairs = 0;
  for (let i = 0; i < items.length; i++) {
    for (let j = i + 1; j < items.length; j++) {
      let best: number | null = null;
      for (const a of itemColors(items[i])) {
        for (const b of itemColors(items[j])) {
          if (a === b) continue;
          const w = profile.pairWeights[pairKey(a, b)];
          if (w !== undefined && (best === null || Math.abs(w) > Math.abs(best))) best = w;
        }
      }
      pairSum += best ?? 0;
      pairs++;
    }
  }
  const pairPart = pairs ? (pairSum / pairs + 1) / 2 : 0.5;

  // Light or dark, muted or bold
  let tonePart = 0.5;
  const { brightness, saturation } = profile;
  if (brightness !== null || saturation !== null) {
    let toneSum = 0;
    for (const item of items) {
      const [, s, l] = hexToHsl(item.primaryHex || '#8F9299');
      const closeness =
        1 - (brightness === null ? 0 : Math.min(1, Math.abs(l - brightness) * 1.4) * 0.6) -
        (saturation === null ? 0 : Math.min(1, Math.abs(s - saturation) * 1.4) * 0.4);
      toneSum += closeness;
    }
    tonePart = toneSum / items.length;
  }

  // Patterns
  let patternSum = 0;
  for (const item of items) patternSum += profile.patternWeights[item.pattern] ?? 0;
  const patternPart = (patternSum / items.length + 1) / 2;

  // Pieces and shapes the AI spotted in her photos
  let cuePart = 0.5;
  const cueWords = [...profile.keyPieces, ...profile.silhouettes].map((w) => w.toLowerCase());
  if (cueWords.length) {
    const hits = items.filter((item) => {
      const text = `${item.name} ${item.subcategory}`.toLowerCase();
      return cueWords.some((w) => w.length > 2 && text.includes(w));
    }).length;
    cuePart = 0.5 + 0.5 * (hits / items.length);
  }

  let score =
    colorPart * 0.33 + pairPart * 0.3 + tonePart * 0.15 + patternPart * 0.1 + cuePart * 0.12;

  // Pieces she hearted: an outfit made of them fits her best.
  const favorites = profile.favoriteIds ?? [];
  if (favorites.length) {
    const hearted = items.filter((i) => favorites.includes(i.id)).length;
    score = score * 0.8 + (0.4 + 0.6 * (hearted / items.length)) * 0.2;
  }
  return Number(Math.max(0, Math.min(1, score)).toFixed(3));
}

/** Short words for how her photos look overall, e.g. ["Light & airy", "Muted"]. */
export function describeTone(profile: StyleProfile): string[] {
  const words: string[] = [];
  if (profile.brightness !== null) {
    if (profile.brightness >= 0.6) words.push('Light & airy');
    else if (profile.brightness <= 0.4) words.push('Dark & moody');
    else words.push('Balanced light and dark');
  }
  if (profile.saturation !== null) {
    if (profile.saturation <= 0.2) words.push('Muted, soft color');
    else if (profile.saturation >= 0.42) words.push('Bold color');
  }
  return words;
}

export function topColors(profile: StyleProfile, max = 6): string[] {
  return Object.entries(profile.colorWeights)
    .filter(([, w]) => w > 0.15)
    .sort((a, b) => b[1] - a[1])
    .slice(0, max)
    .map(([name]) => name);
}

export function topPairs(profile: StyleProfile, max = 4): Array<[string, string]> {
  return Object.entries(profile.pairWeights)
    .filter(([, w]) => w > 0.25)
    .sort((a, b) => b[1] - a[1])
    .slice(0, max)
    .map(([key]) => key.split('|') as [string, string]);
}

/** Turns an outfit into a saved or skipped signal. */
export function feedbackFromOutfit(
  items: WardrobeItem[],
  verdict: StyleFeedback['verdict']
): StyleFeedback {
  return {
    id: outfitKey(items),
    verdict,
    colors: items.map((i) => i.colors[0]).filter((c): c is string => Boolean(c)),
    patterns: items.map((i) => i.pattern),
    createdAt: new Date().toISOString(),
  };
}
