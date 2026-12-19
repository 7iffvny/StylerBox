export type Category =
  | 'tops'
  | 'bottoms'
  | 'outerwear'
  | 'dresses'
  | 'shoes'
  | 'accessories';

export type Season = 'spring' | 'summer' | 'fall' | 'winter';

export type Occasion = 'casual' | 'work' | 'evening' | 'athletic' | 'weekend';

export type Pattern =
  | 'solid'
  | 'striped'
  | 'plaid'
  | 'floral'
  | 'graphic'
  | 'textured'
  | 'knit'
  | 'denim';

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
  occasions: Occasion[];
  notes?: string;
  price?: number;
  purchaseUrl?: string;
  /** The brand's product or style number, e.g. Uniqlo "E485162-000". */
  productCode?: string;
  /** The brand's colour code, e.g. Uniqlo "57" for 57 OLIVE. */
  colorCode?: string;
  /** The store's stock-keeping unit for this exact colour and size. */
  sku?: string;
  imageDataUrl: string;
  thumbnailDataUrl: string;
  fingerprint: VisualFingerprint;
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
  serperApiKey: string;
  duplicateThreshold: number;
}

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
  createdAt: string;
}

export type AppTab = 'wardrobe' | 'check' | 'outfits' | 'diary' | 'settings';
