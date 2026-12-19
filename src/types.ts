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

export type AppTab = 'wardrobe' | 'check' | 'outfits' | 'settings';
