import type { Category, Occasion, Pattern, Season, WardrobeItem, Outfit } from '../types';
import { computeFingerprintFromDataUrl } from './vision';

type GarmentShape =
  | 'tee'
  | 'striped-knit'
  | 'oxford'
  | 'blazer'
  | 'trench'
  | 'jeans'
  | 'chinos'
  | 'dress'
  | 'sneakers'
  | 'loafers'
  | 'tote';

function makeGarmentSvgDataUrl(
  shape: GarmentShape,
  primary: string,
  secondary: string,
  bg = '#F5F2EC'
): string {
  const artwork: Record<GarmentShape, string> = {
    tee: `
      <path d="M136 92 L92 128 L112 162 L134 148 L134 316 L266 316 L266 148 L288 162 L308 128 L264 92 L228 92 C222 110 178 110 172 92 Z" fill="${primary}" stroke="rgba(28,25,23,0.14)" stroke-width="3" stroke-linejoin="round"/>
      <path d="M172 92 C178 116 222 116 228 92" fill="none" stroke="rgba(28,25,23,0.18)" stroke-width="3"/>
      <path d="M134 300 H266" stroke="rgba(28,25,23,0.1)" stroke-width="2" stroke-dasharray="4 4"/>
    `,
    'striped-knit': `
      <defs>
        <clipPath id="sk"><path d="M126 88 L68 154 L94 274 L124 268 L116 170 L132 152 L132 318 L268 318 L268 152 L284 170 L276 268 L306 274 L332 154 L274 88 L228 88 C222 108 178 108 172 88 Z"/></clipPath>
      </defs>
      <g clip-path="url(#sk)">
        <rect x="60" y="80" width="280" height="250" fill="${primary}"/>
        ${Array.from({ length: 10 }, (_, i) => `<rect x="60" y="${96 + i * 24}" width="280" height="8" fill="${secondary}"/>`).join('')}
      </g>
      <path d="M126 88 L68 154 L94 274 L124 268 L116 170 L132 152 L132 318 L268 318 L268 152 L284 170 L276 268 L306 274 L332 154 L274 88 L228 88 C222 108 178 108 172 88 Z" fill="none" stroke="rgba(28,25,23,0.14)" stroke-width="3" stroke-linejoin="round"/>
    `,
    oxford: `
      <path d="M132 90 L76 146 L94 282 L124 278 L120 172 L134 152 L134 320 L266 320 L266 152 L280 172 L276 278 L306 282 L324 146 L268 90 L226 84 L200 108 L174 84 Z" fill="${primary}" stroke="rgba(28,25,23,0.14)" stroke-width="3" stroke-linejoin="round"/>
      <path d="M174 84 L200 124 L226 84" fill="none" stroke="${secondary}" stroke-width="3"/>
      <path d="M200 124 V318" stroke="rgba(28,25,23,0.18)" stroke-width="2.5"/>
      ${[146, 178, 210, 242, 274].map((y) => `<circle cx="200" cy="${y}" r="3.2" fill="#FFFFFF" stroke="rgba(28,25,23,0.25)"/>`).join('')}
      <rect x="218" y="156" width="32" height="34" rx="2" fill="none" stroke="rgba(28,25,23,0.15)" stroke-width="2"/>
    `,
    blazer: `
      <path d="M126 86 L74 144 L92 292 L126 286 L122 164 L132 146 L124 326 L276 326 L268 146 L278 164 L274 286 L308 292 L326 144 L274 86 L224 78 L200 186 L176 78 Z" fill="${primary}" stroke="rgba(28,25,23,0.16)" stroke-width="3" stroke-linejoin="round"/>
      <path d="M176 78 L152 132 L172 146 L200 198 L228 146 L248 132 L224 78" fill="${secondary}" opacity="0.5" stroke="rgba(28,25,23,0.2)" stroke-width="2.5"/>
      <circle cx="200" cy="214" r="5" fill="#7D6B5D"/>
      <circle cx="200" cy="242" r="5" fill="#7D6B5D"/>
      <line x1="146" y1="266" x2="180" y2="266" stroke="rgba(255,255,255,0.28)" stroke-width="3"/>
      <line x1="220" y1="266" x2="254" y2="266" stroke="rgba(255,255,255,0.28)" stroke-width="3"/>
    `,
    trench: `
      <path d="M126 74 L74 136 L88 298 L122 294 L120 154 L134 136 L112 346 L288 346 L266 136 L280 154 L278 294 L312 298 L326 136 L274 74 L224 68 L200 144 L176 68 Z" fill="${primary}" stroke="rgba(28,25,23,0.14)" stroke-width="3" stroke-linejoin="round"/>
      <rect x="128" y="196" width="144" height="16" rx="4" fill="${secondary}" stroke="rgba(28,25,23,0.16)" stroke-width="2"/>
      <rect x="188" y="192" width="24" height="24" rx="4" fill="none" stroke="#6E4E34" stroke-width="3.5"/>
      <circle cx="176" cy="158" r="4" fill="#6E4E34"/><circle cx="224" cy="158" r="4" fill="#6E4E34"/>
      <circle cx="176" cy="242" r="4" fill="#6E4E34"/><circle cx="224" cy="242" r="4" fill="#6E4E34"/>
      <circle cx="176" cy="282" r="4" fill="#6E4E34"/><circle cx="224" cy="282" r="4" fill="#6E4E34"/>
    `,
    jeans: `
      <path d="M140 72 L260 72 L276 336 L218 336 L200 176 L182 336 L124 336 Z" fill="${primary}" stroke="rgba(28,25,23,0.16)" stroke-width="3" stroke-linejoin="round"/>
      <path d="M140 94 H260" stroke="${secondary}" stroke-width="3"/>
      <path d="M144 94 C144 124 166 134 176 134 M256 94 C256 124 234 134 224 134" fill="none" stroke="${secondary}" stroke-width="2.5"/>
      <line x1="200" y1="94" x2="200" y2="152" stroke="${secondary}" stroke-width="2.5"/>
      <circle cx="200" cy="83" r="4.5" fill="#C49A6C"/>
    `,
    chinos: `
      <path d="M146 76 L254 76 L266 334 L214 334 L200 172 L186 334 L134 334 Z" fill="${primary}" stroke="rgba(28,25,23,0.16)" stroke-width="3" stroke-linejoin="round"/>
      <path d="M146 96 H254" stroke="${secondary}" stroke-width="2.5"/>
      <line x1="158" y1="100" x2="152" y2="138" stroke="rgba(28,25,23,0.18)" stroke-width="2"/>
      <line x1="242" y1="100" x2="248" y2="138" stroke="rgba(28,25,23,0.18)" stroke-width="2"/>
      <line x1="200" y1="96" x2="200" y2="148" stroke="rgba(28,25,23,0.15)" stroke-width="2"/>
    `,
    dress: `
      <path d="M168 78 L156 126 L160 176 L108 338 C168 352 232 352 292 338 L240 176 L244 126 L232 78 L220 78 L216 116 L184 116 L180 78 Z" fill="${primary}" stroke="rgba(28,25,23,0.14)" stroke-width="3" stroke-linejoin="round"/>
      <path d="M160 176 C185 186 215 186 240 176" fill="none" stroke="${secondary}" stroke-width="5"/>
    `,
    sneakers: `
      <path d="M84 244 C92 200 130 184 166 192 L208 164 L236 184 C272 208 308 214 318 242 L318 268 L84 268 Z" fill="${primary}" stroke="rgba(28,25,23,0.16)" stroke-width="3" stroke-linejoin="round"/>
      <path d="M82 260 H320 V278 C320 284 314 288 306 288 H94 C86 288 82 284 82 278 Z" fill="${secondary}" stroke="rgba(28,25,23,0.16)" stroke-width="2.5"/>
      <line x1="176" y1="194" x2="208" y2="210" stroke="rgba(28,25,23,0.28)" stroke-width="3"/>
      <line x1="192" y1="184" x2="224" y2="200" stroke="rgba(28,25,23,0.28)" stroke-width="3"/>
      <line x1="208" y1="174" x2="236" y2="190" stroke="rgba(28,25,23,0.28)" stroke-width="3"/>
    `,
    loafers: `
      <path d="M78 244 C96 204 140 198 184 198 L212 182 C238 198 272 214 318 228 L322 262 L78 262 Z" fill="${primary}" stroke="rgba(28,25,23,0.2)" stroke-width="3" stroke-linejoin="round"/>
      <path d="M78 258 H322 V276 H244 L238 266 H120 V282 H78 Z" fill="#141312"/>
      <rect x="176" y="206" width="52" height="14" rx="7" fill="${secondary}" opacity="0.85"/>
    `,
    tote: `
      <path d="M156 154 C156 84 244 84 244 154" fill="none" stroke="${secondary}" stroke-width="11" stroke-linecap="round"/>
      <path d="M112 146 L288 146 L272 322 C271 330 264 336 256 336 H144 C136 336 129 330 128 322 Z" fill="${primary}" stroke="rgba(28,25,23,0.16)" stroke-width="3" stroke-linejoin="round"/>
      <path d="M120 174 H280" stroke="rgba(255,255,255,0.2)" stroke-width="2" stroke-dasharray="5 5"/>
    `,
  };

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 400" width="400" height="400">
    <rect width="400" height="400" fill="${bg}"/>
    <ellipse cx="200" cy="348" rx="92" ry="12" fill="rgba(28,25,23,0.06)"/>
    ${artwork[shape]}
  </svg>`;

  return `data:image/svg+xml;base64,${btoa(unescape(encodeURIComponent(svg)))}`;
}

interface SeedSpec {
  id: string;
  name: string;
  category: Category;
  subcategory: string;
  brand: string;
  size: string;
  colors: string[];
  primaryHex: string;
  secondaryHex: string;
  pattern: Pattern;
  seasons: Season[];
  occasions: Occasion[];
  shape: GarmentShape;
  notes: string;
  favorite?: boolean;
  wearCount: number;
  price: number;
}

const SEED_SPECS: SeedSpec[] = [
  {
    id: 'seed_white_tee',
    name: 'Classic White Cotton Tee',
    category: 'tops',
    subcategory: 'T-Shirt',
    brand: 'Uniqlo',
    size: 'M',
    colors: ['White'],
    primaryHex: '#F7F6F2',
    secondaryHex: '#E5E1D8',
    pattern: 'solid',
    seasons: ['spring', 'summer', 'fall', 'winter'],
    occasions: ['casual', 'weekend', 'work'],
    shape: 'tee',
    notes: 'Heavyweight crewneck tee — layering staple.',
    favorite: true,
    wearCount: 18,
    price: 20,
  },
  {
    id: 'seed_striped_knit',
    name: 'Navy Breton Striped Sweater',
    category: 'tops',
    subcategory: 'Sweater',
    brand: 'COS',
    size: 'M',
    colors: ['Cream', 'Navy'],
    primaryHex: '#EFE9DC',
    secondaryHex: '#23324D',
    pattern: 'striped',
    seasons: ['spring', 'fall', 'winter'],
    occasions: ['casual', 'weekend', 'work'],
    shape: 'striped-knit',
    notes: 'Relaxed fit French cotton knit.',
    favorite: true,
    wearCount: 11,
    price: 89,
  },
  {
    id: 'seed_blue_oxford',
    name: 'Sky Blue Oxford Shirt',
    category: 'tops',
    subcategory: 'Button-Down',
    brand: 'Everlane',
    size: 'M',
    colors: ['Light Blue'],
    primaryHex: '#98B6D6',
    secondaryHex: '#6F92B8',
    pattern: 'solid',
    seasons: ['spring', 'summer', 'fall'],
    occasions: ['work', 'casual', 'weekend'],
    shape: 'oxford',
    notes: 'Crisp button-down, great tucked or layered open.',
    wearCount: 14,
    price: 78,
  },
  {
    id: 'seed_black_blazer',
    name: 'Tailored Black Wool Blazer',
    category: 'outerwear',
    subcategory: 'Blazer',
    brand: 'Mango',
    size: 'M',
    colors: ['Black'],
    primaryHex: '#242426',
    secondaryHex: '#18181A',
    pattern: 'solid',
    seasons: ['spring', 'fall', 'winter'],
    occasions: ['work', 'evening'],
    shape: 'blazer',
    notes: 'Slightly oversized shoulders, satin lined.',
    favorite: true,
    wearCount: 9,
    price: 129,
  },
  {
    id: 'seed_camel_trench',
    name: 'Camel Belted Trench Coat',
    category: 'outerwear',
    subcategory: 'Trench Coat',
    brand: 'Aritzia',
    size: 'S',
    colors: ['Tan', 'Beige'],
    primaryHex: '#C29D76',
    secondaryHex: '#AD865F',
    pattern: 'solid',
    seasons: ['spring', 'fall'],
    occasions: ['work', 'casual', 'evening'],
    shape: 'trench',
    notes: 'Water-resistant mid-length trench.',
    wearCount: 7,
    price: 198,
  },
  {
    id: 'seed_jeans',
    name: 'Mid-Wash Straight Jeans',
    category: 'bottoms',
    subcategory: 'Jeans',
    brand: "Levi's",
    size: '28',
    colors: ['Denim', 'Blue'],
    primaryHex: '#4E6E92',
    secondaryHex: '#D0B48C',
    pattern: 'denim',
    seasons: ['spring', 'summer', 'fall', 'winter'],
    occasions: ['casual', 'weekend'],
    shape: 'jeans',
    notes: '100% cotton straight-leg fit.',
    favorite: true,
    wearCount: 22,
    price: 98,
  },
  {
    id: 'seed_olive_chinos',
    name: 'Olive Pleated Trousers',
    category: 'bottoms',
    subcategory: 'Trousers',
    brand: 'Madewell',
    size: '6',
    colors: ['Olive'],
    primaryHex: '#636D4B',
    secondaryHex: '#4E563A',
    pattern: 'solid',
    seasons: ['spring', 'fall', 'winter'],
    occasions: ['work', 'casual', 'weekend'],
    shape: 'chinos',
    notes: 'Soft twill drape with subtle front pleats.',
    wearCount: 10,
    price: 88,
  },
  {
    id: 'seed_terracotta_dress',
    name: 'Terracotta Linen Midi Dress',
    category: 'dresses',
    subcategory: 'Midi Dress',
    brand: 'Reformation',
    size: 'S',
    colors: ['Terracotta'],
    primaryHex: '#B56348',
    secondaryHex: '#9A4D36',
    pattern: 'solid',
    seasons: ['spring', 'summer'],
    occasions: ['weekend', 'evening', 'casual'],
    shape: 'dress',
    notes: 'Breathable linen with tie waist.',
    wearCount: 5,
    price: 148,
  },
  {
    id: 'seed_white_sneakers',
    name: 'Minimal White Leather Sneakers',
    category: 'shoes',
    subcategory: 'Sneakers',
    brand: 'Veja',
    size: '8',
    colors: ['White', 'Cream'],
    primaryHex: '#F4F3EF',
    secondaryHex: '#DCD5C7',
    pattern: 'solid',
    seasons: ['spring', 'summer', 'fall', 'winter'],
    occasions: ['casual', 'weekend'],
    shape: 'sneakers',
    notes: 'Clean low-top court silhouette.',
    wearCount: 25,
    price: 150,
  },
  {
    id: 'seed_black_loafers',
    name: 'Black Penny Loafers',
    category: 'shoes',
    subcategory: 'Loafers',
    brand: 'Sam Edelman',
    size: '8',
    colors: ['Black'],
    primaryHex: '#252424',
    secondaryHex: '#3A3837',
    pattern: 'solid',
    seasons: ['spring', 'fall', 'winter'],
    occasions: ['work', 'evening', 'casual'],
    shape: 'loafers',
    notes: 'Smooth calf leather, cushioned footbed.',
    wearCount: 12,
    price: 140,
  },
  {
    id: 'seed_espresso_tote',
    name: 'Espresso Leather Tote',
    category: 'accessories',
    subcategory: 'Bag',
    brand: 'Coach',
    size: 'One Size',
    colors: ['Espresso', 'Brown'],
    primaryHex: '#4E372A',
    secondaryHex: '#3B281E',
    pattern: 'solid',
    seasons: ['spring', 'summer', 'fall', 'winter'],
    occasions: ['work', 'casual', 'weekend'],
    shape: 'tote',
    notes: 'Fits 14" laptop and daily essentials.',
    wearCount: 19,
    price: 225,
  },
];

export async function createSeedWardrobe(): Promise<{
  items: WardrobeItem[];
  outfits: Outfit[];
}> {
  const now = new Date();
  const items: WardrobeItem[] = [];

  for (let i = 0; i < SEED_SPECS.length; i++) {
    const spec = SEED_SPECS[i];
    const dataUrl = makeGarmentSvgDataUrl(spec.shape, spec.primaryHex, spec.secondaryHex);
    const fingerprint = await computeFingerprintFromDataUrl(dataUrl);
    const ts = new Date(now.getTime() - i * 3600 * 1000 * 12).toISOString();
    items.push({
      id: spec.id,
      name: spec.name,
      category: spec.category,
      subcategory: spec.subcategory,
      brand: spec.brand,
      size: spec.size,
      colors: spec.colors,
      primaryHex: spec.primaryHex,
      pattern: spec.pattern,
      seasons: spec.seasons,
      occasions: spec.occasions,
      notes: spec.notes,
      price: spec.price,
      imageDataUrl: dataUrl,
      thumbnailDataUrl: dataUrl,
      fingerprint,
      favorite: Boolean(spec.favorite),
      wearCount: spec.wearCount,
      createdAt: ts,
      updatedAt: ts,
    });
  }

  const outfits: Outfit[] = [
    {
      id: 'outfit_seed_1',
      name: 'Parisian Weekend',
      occasion: 'weekend',
      seasons: ['spring', 'fall'],
      itemIds: ['seed_striped_knit', 'seed_jeans', 'seed_white_sneakers', 'seed_espresso_tote'],
      notes: 'Effortless Saturday coffee and errands look.',
      wearCount: 4,
      createdAt: now.toISOString(),
    },
    {
      id: 'outfit_seed_2',
      name: 'Polished Office Edit',
      occasion: 'work',
      seasons: ['spring', 'fall', 'winter'],
      itemIds: ['seed_blue_oxford', 'seed_black_blazer', 'seed_olive_chinos', 'seed_black_loafers'],
      notes: 'Structured blazer balanced with relaxed olive trousers.',
      wearCount: 3,
      createdAt: new Date(now.getTime() - 86400000).toISOString(),
    },
  ];

  return { items, outfits };
}
