export type Category =
  | 'tops'
  | 'bottoms'
  | 'outerwear'
  | 'dresses'
  | 'shoes'
  | 'accessories';

export type Season = 'spring' | 'summer' | 'fall' | 'winter';

export type SeasonsSource = 'auto' | 'ai' | 'manual';

export type Occasion = 'casual' | 'work' | 'evening' | 'athletic' | 'weekend';

export type Pattern =
  | 'solid'
  | 'striped'
  | 'plaid'
  | 'floral'
  | 'graphic'
  | 'textured'
  | 'knit'
  | 'denim'
  | 'animal'
  | 'polka-dot'
  | 'colorblock';

export interface DominantColor {
  hex: string;
  weight: number;
}

export interface VisualFingerprint {
  dominantColors: DominantColor[];
  colorHistogram: number[];
  dHash: string;
  aspectRatio: number;
  brightness: number;
  saturation: number;
  edgeDensity: number;
}

/** What the stylist needs to know about a piece that its name doesn't say, read once from its photo. */
export interface PieceDetails {
  /** "boxy", "slim", "wide-leg"… or '' when the photo doesn't show it. */
  fit: string;
  length: 'cropped' | 'regular' | 'long' | '';
  fabric: string;
  /** 1 (for hot days) to 5 (for freezing ones). */
  warmth: number;
  /** 1 (gym or lounge) to 5 (formal). */
  dressy: number;
  /** Anything else that matters for an outfit: a big logo, a sheen, distressing. */
  looks: string;
  /** The dHash of the photo that was read, so a new photo is read again. */
  photo: string;
}

export interface WardrobeItem {
  id: string;
  name: string;
  category: Category;
  subcategory: string;
  brand?: string;
  size?: string;
  colors: string[];
  primaryHex: string;
  pattern: Pattern;
  seasons: Season[];
  /** Where the seasons came from: a guess from the type and fabric, AI Auto-Tag, or picked by hand. */
  seasonsSource?: SeasonsSource;
  occasions: Occasion[];
  notes?: string;
  price?: number;
  purchaseUrl?: string;
  /** The day it was bought, as YYYY-MM-DD, e.g. read from the order screenshot. */
  purchasedAt?: string;
  /** The brand's product or style number, e.g. Uniqlo "E485162-000". */
  productCode?: string;
  /** The brand's colour code, e.g. Uniqlo "57" for 57 OLIVE. */
  colorCode?: string;
  /** The store's stock-keeping unit for this exact colour and size. */
  sku?: string;
  /**
   * The name of the store's own photo of this colour, when it can't be worked out from the
   * codes: Abercrombie's "KIC_118-5127-00264-336", read off the product page.
   */
  storeImageId?: string;
  imageDataUrl: string;
  thumbnailDataUrl: string;
  /** The photo as it was taken, kept when the background has been removed so it can be put back. */
  originalImageDataUrl?: string;
  fingerprint: VisualFingerprint;
  /** Where the photo came from: 'store' once the store's own sharp photo was swapped in, 'own' when picked by hand. */
  photoSource?: 'store' | 'own';
  /** Problems from the closet check she said look right ("color:The photo looks blue"). */
  lookedRight?: string[];
  /** Read from the photo by the AI stylist, once she lets it (see pieceDetails.ts). */
  details?: PieceDetails;
  favorite: boolean;
  wearCount: number;
  lastWornAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface Outfit {
  id: string;
  name: string;
  occasion: Occasion;
  seasons: Season[];
  itemIds: string[];
  notes?: string;
  wearCount: number;
  lastWornAt?: string;
  createdAt: string;
}

export type AIProvider = 'none' | 'gemini' | 'openai';

export interface AppSettings {
  aiProvider: AIProvider;
  geminiApiKey: string;
  openaiApiKey: string;
  geminiModel: string;
  openaiModel: string;
  duplicateThreshold: number;
  /** Whether the AI stylist may look at the closet's photos. Not set until this person answers. */
  stylistPhotos?: boolean;
}

/** Saves a piece that was changed, given the piece it was changed from (see `changeItem` in db.ts). */
export type SaveChange = (next: WardrobeItem, was: WardrobeItem) => Promise<unknown>;

export interface ItemMatch {
  item: WardrobeItem;
  score: number; // 0..100
  colorScore: number;
  structureScore: number;
  tagScore: number;
  reasons: string[];
}

export interface DetectedAttributes {
  name?: string;
  category?: Category;
  subcategory?: string;
  colors?: string[];
  primaryHex?: string;
  pattern?: Pattern;
  seasons?: Season[];
  occasions?: Occasion[];
  brand?: string;
  notes?: string;
}

export interface DuplicateCheckResult {
  verdict: 'yes' | 'maybe' | 'no';
  confidence: number; // 0..100
  headline: string;
  explanation: string;
  source: 'visual' | 'ai' | 'text';
  matches: ItemMatch[];
  detected?: DetectedAttributes;
}

export interface OnlineProductResult {
  id: string;
  title: string;
  brand?: string;
  price?: number;
  imageUrl?: string;
  productUrl?: string;
  category?: Category;
  subcategory?: string;
  colors?: string[];
  source: string;
  /** The brand's product or style number, when the store gives one. */
  productCode?: string;
  /** The brand's colour code, when the store gives one. */
  colorCode?: string;
  /** Size (or colour/size) options with their SKUs, so picking a size fills in the SKU. */
  variants?: ProductVariant[];
}

export interface ProductVariant {
  /** e.g. "M" or "Black / M" */
  label: string;
  sku: string;
}

export interface DiaryEntry {
  id: string;
  date: string; // YYYY-MM-DD local date
  itemIds: string[];
  outfitId?: string;
  outfitName?: string;
  occasion?: Occasion;
  notes?: string;
  /** Outfits Today showed that day before this one was worn, by key. The taste model learns from them. */
  passedOver?: string[];
  createdAt: string;
  /** When it was last edited. */
  updatedAt?: string;
}

export type AppTab = 'wardrobe' | 'check' | 'outfits' | 'diary' | 'settings';

/** Style cues an optional AI key can read from an inspiration photo. */
export interface StyleCues {
  /** Simple colour names, e.g. "Cream", "Olive". */
  colors: string[];
  patterns: Pattern[];
  /** Shapes and fits, e.g. "wide-leg", "oversized", "cropped". */
  silhouettes: string[];
  /** The overall feel, e.g. "minimal", "streetwear", "preppy". */
  vibes: string[];
  /** Pieces that make the look, e.g. "blazer", "loafers". */
  keyPieces: string[];
}

/** A photo of an outfit Tiffany likes, pasted into the style board. */
export interface InspirationPhoto {
  id: string;
  imageDataUrl: string;
  thumbnailDataUrl: string;
  fingerprint: VisualFingerprint;
  /** Colour names read on the device; can be edited when a read is off. */
  colors: string[];
  /**
   * Where the colours came from: the whole photo, the pieces photo matching found in it, or
   * her own fixes (never replaced). Missing on photos saved before it was added.
   */
  colorsSource?: 'photo' | 'pieces' | 'user';
  /** Filled in only when an AI key is set up. */
  cues?: StyleCues;
  createdAt: string;
}

/** A saved or skipped outfit idea, so suggestions learn from it. */
export interface StyleFeedback {
  /** The outfit's item ids, sorted and joined with "|". */
  id: string;
  verdict: 'saved' | 'skipped';
  colors: string[];
  patterns: Pattern[];
  createdAt: string;
}

/** One day's weather, from Open-Meteo. Temperatures in °C. */
export interface DayWeather {
  /** YYYY-MM-DD in the place's own time zone. */
  date: string;
  tempMax: number;
  tempMin: number;
  /** "Feels like" highs and lows, counting wind and humidity. */
  feelsMax: number;
  feelsMin: number;
  /** Chance of rain or snow, 0 to 100. */
  rainChance: number;
  precipMm: number;
  windMax: number;
  /** WMO weather code. */
  code: number;
  /** True when this is last year's weather on the same date, because the day is past the forecast. */
  typical?: boolean;
}

/** One day of a planned trip: its weather and the outfit picked for it. */
export interface TripDay {
  date: string; // YYYY-MM-DD
  weather: DayWeather;
  /** Empty when nothing in the wardrobe suits the day. */
  itemIds: string[];
  title?: string;
  note?: string;
}

/** A packing list for a trip, built from the wardrobe and the destination's weather. */
export interface Trip {
  id: string;
  destination: string;
  latitude: number;
  longitude: number;
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD
  occasion: Occasion | 'all';
  days: TripDay[];
  /** Every piece to pack. */
  itemIds: string[];
  /** Pieces ticked off as packed. */
  packedIds: string[];
  tips: string[];
  createdAt: string;
  updatedAt: string;
}
