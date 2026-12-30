import type { Category, Occasion, Pattern, Season, AppSettings } from '../types';

export const CATEGORIES: Array<{ id: Category; label: string; short: string }> = [
  { id: 'tops', label: 'Tops', short: 'Tops' },
  { id: 'bottoms', label: 'Bottoms', short: 'Bottoms' },
  { id: 'outerwear', label: 'Outerwear', short: 'Outer' },
  { id: 'dresses', label: 'Dresses', short: 'Dresses' },
  { id: 'shoes', label: 'Shoes', short: 'Shoes' },
  { id: 'accessories', label: 'Accessories', short: 'Extras' },
];

export const SUBCATEGORIES: Record<Category, string[]> = {
  tops: [
    'T-Shirt',
    'Button-Down',
    'Blouse',
    'Sweater',
    'Cardigan',
    'Polo',
    'Tank Top',
    'Sports Bra',
    'Hoodie',
    'Long Sleeve Tee',
  ],
  bottoms: [
    'Jeans',
    'Trousers',
    'Chinos',
    'Shorts',
    'Skirt',
    'Leggings',
    'Sweatpants',
  ],
  outerwear: [
    'Blazer',
    'Jacket',
    'Trench Coat',
    'Denim Jacket',
    'Leather Jacket',
    'Puffer',
    'Coat',
    'Vest',
  ],
  dresses: ['Mini Dress', 'Midi Dress', 'Maxi Dress', 'Shirt Dress', 'Jumpsuit'],
  shoes: ['Sneakers', 'Loafers', 'Boots', 'Heels', 'Sandals', 'Flats'],
  accessories: ['Bag', 'Belt', 'Scarf', 'Hat', 'Sunglasses', 'Jewelry', 'Watch'],
};

export const SEASONS: Array<{ id: Season; label: string }> = [
  { id: 'spring', label: 'Spring' },
  { id: 'summer', label: 'Summer' },
  { id: 'fall', label: 'Fall' },
  { id: 'winter', label: 'Winter' },
];

export const OCCASIONS: Array<{ id: Occasion; label: string }> = [
  { id: 'casual', label: 'Casual' },
  { id: 'work', label: 'Work' },
  // Saved as 'evening' since before it was called Date, so older outfits and entries still match.
  { id: 'evening', label: 'Date' },
  { id: 'weekend', label: 'Weekend' },
  { id: 'athletic', label: 'Athletic' },
];

export const PATTERNS: Array<{ id: Pattern; label: string }> = [
  { id: 'solid', label: 'Solid' },
  { id: 'striped', label: 'Striped' },
  { id: 'plaid', label: 'Plaid' },
  { id: 'floral', label: 'Floral' },
  { id: 'graphic', label: 'Graphic' },
  { id: 'textured', label: 'Textured' },
  { id: 'knit', label: 'Knit' },
  { id: 'denim', label: 'Denim' },
  { id: 'animal', label: 'Animal print' },
  { id: 'polka-dot', label: 'Polka dot' },
  { id: 'colorblock', label: 'Colorblock' },
];

export const NAMED_COLORS: Array<{ name: string; hex: string; neutral: boolean }> = [
  { name: 'Black', hex: '#1F1F21', neutral: true },
  { name: 'Charcoal', hex: '#4A4B50', neutral: true },
  { name: 'Gray', hex: '#8F9299', neutral: true },
  { name: 'White', hex: '#F6F5F2', neutral: true },
  { name: 'Cream', hex: '#ECE4D3', neutral: true },
  { name: 'Beige', hex: '#D6C2A5', neutral: true },
  { name: 'Tan', hex: '#B9926E', neutral: true },
  { name: 'Brown', hex: '#6F4E37', neutral: true },
  { name: 'Espresso', hex: '#3D2B1F', neutral: true },
  { name: 'Navy', hex: '#23324D', neutral: true },
  { name: 'Blue', hex: '#3E6FA3', neutral: false },
  { name: 'Light Blue', hex: '#98B6D6', neutral: false },
  { name: 'Denim', hex: '#4B6584', neutral: true },
  { name: 'Teal', hex: '#2B7A78', neutral: false },
  { name: 'Sage', hex: '#93A38E', neutral: true },
  { name: 'Olive', hex: '#5D6644', neutral: true },
  { name: 'Green', hex: '#3A6B4C', neutral: false },
  { name: 'Yellow', hex: '#DEC15B', neutral: false },
  { name: 'Mustard', hex: '#C09238', neutral: false },
  { name: 'Terracotta', hex: '#B05F45', neutral: false },
  { name: 'Rust', hex: '#8E412E', neutral: false },
  { name: 'Red', hex: '#A93232', neutral: false },
  { name: 'Burgundy', hex: '#622731', neutral: false },
  { name: 'Pink', hex: '#DBA6B0', neutral: false },
  { name: 'Lavender', hex: '#B0A0C8', neutral: false },
];

/** Colours that read as the same at a glance: an olive tee and a green tee look like one shirt. */
const COLOR_FAMILY: Record<string, string> = {
  olive: 'green',
  sage: 'green',
  charcoal: 'gray',
  cream: 'white',
  beige: 'tan',
  espresso: 'brown',
  burgundy: 'red',
  rust: 'terracotta',
  mustard: 'yellow',
  denim: 'blue',
  'light blue': 'blue',
};

/** A colour's family, lowercase: "olive" and "sage" are "green". */
export function colorFamily(name: string): string {
  const color = name.trim().toLowerCase();
  return COLOR_FAMILY[color] ?? color;
}

/**
 * Gemini models that are free with a key from Google AI Studio (no card).
 * Checked against https://ai.google.dev/pricing in December 2026. When one hits
 * its free daily limit, the app tries the next one.
 */
export const GEMINI_FREE_MODELS: Array<{ id: string; label: string }> = [
  { id: 'gemini-3.5-flash-lite', label: '3.5 Flash-Lite (recommended)' },
  { id: 'gemini-3.1-flash-lite', label: '3.1 Flash-Lite' },
  { id: 'gemini-3.6-flash', label: '3.6 Flash (smarter, often busy)' },
  { id: 'gemini-3.8-flash', label: '3.8 Flash (smartest, few uses)' },
];

/**
 * Free Gemini models for the stylist, smartest that answers in good time first. They're often busy
 * and have few free uses a day, so the model picked in Settings is the backup. Gemini 4 Hydrogen is
 * free too, but hung on every try (Dec 2026). Paid-only ones (Gemini 4 Neon and Carbon, 3.1 Pro)
 * must never be added.
 */
export const STYLIST_MODELS = ['gemini-helium', 'gemini-3.8-flash', 'gemini-3.6-flash'];

export const DEFAULT_SETTINGS: AppSettings = {
  aiProvider: 'none',
  geminiApiKey: '',
  openaiApiKey: '',
  geminiModel: GEMINI_FREE_MODELS[0].id,
  openaiModel: 'gpt-4o-mini',
  duplicateThreshold: 68,
};

export const CATEGORY_LABEL: Record<Category, string> = Object.fromEntries(
  CATEGORIES.map((c) => [c.id, c.label])
) as Record<Category, string>;

export const OCCASION_LABEL: Record<Occasion, string> = Object.fromEntries(
  OCCASIONS.map((o) => [o.id, o.label])
) as Record<Occasion, string>;

export const SEASON_LABEL: Record<Season, string> = Object.fromEntries(
  SEASONS.map((s) => [s.id, s.label])
) as Record<Season, string>;

export const PATTERN_LABEL: Record<Pattern, string> = Object.fromEntries(
  PATTERNS.map((p) => [p.id, p.label])
) as Record<Pattern, string>;
