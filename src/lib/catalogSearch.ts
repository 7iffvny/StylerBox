import type { AppSettings, Category, OnlineProductResult } from '../types';
import { NAMED_COLORS } from './constants';
import { productCodeFrom, toVariants } from './shopSearch';

export interface BrandEntry {
  name: string;
  domain: string;
  shopify?: boolean;
}

export const POPULAR_BRANDS: BrandEntry[] = [
  { name: 'Abercrombie & Fitch', domain: 'abercrombie.com' },
  { name: 'Acne Studios', domain: 'acnestudios.com' },
  { name: 'Adidas', domain: 'adidas.com' },
  { name: 'Alo Yoga', domain: 'aloyoga.com', shopify: true },
  { name: 'Anthropologie', domain: 'anthropologie.com' },
  { name: 'Aritzia', domain: 'aritzia.com' },
  { name: 'ASOS', domain: 'asos.com' },
  { name: 'Banana Republic', domain: 'bananarepublic.gap.com' },
  { name: 'Birkenstock', domain: 'birkenstock.com' },
  { name: 'Brandy Melville', domain: 'us.brandymelville.com', shopify: true },
  { name: 'Carhartt WIP', domain: 'us.carhartt-wip.com', shopify: true },
  { name: 'Coach', domain: 'coach.com' },
  { name: 'Converse', domain: 'converse.com' },
  { name: 'COS', domain: 'cos.com' },
  { name: 'Dr. Martens', domain: 'drmartens.com' },
  { name: 'Everlane', domain: 'everlane.com' },
  { name: 'Free People', domain: 'freepeople.com' },
  { name: 'Gap', domain: 'gap.com' },
  { name: 'Gymshark', domain: 'gymshark.com' },
  { name: 'H&M', domain: 'www2.hm.com' },
  { name: 'J.Crew', domain: 'jcrew.com' },
  { name: 'Kith', domain: 'kith.com', shopify: true },
  { name: "Levi's", domain: 'levi.com' },
  { name: 'Longchamp', domain: 'longchamp.com' },
  { name: 'Lululemon', domain: 'shop.lululemon.com' },
  { name: 'Madewell', domain: 'madewell.com' },
  { name: 'Mango', domain: 'shop.mango.com' },
  { name: 'Massimo Dutti', domain: 'massimodutti.com' },
  { name: 'New Balance', domain: 'newbalance.com' },
  { name: 'Nike', domain: 'nike.com' },
  { name: 'Nordstrom', domain: 'nordstrom.com' },
  { name: 'Patagonia', domain: 'patagonia.com' },
  { name: 'Polène', domain: 'eng.polene-paris.com', shopify: true },
  { name: 'Princess Polly', domain: 'us.princesspolly.com', shopify: true },
  { name: 'Ralph Lauren', domain: 'ralphlauren.com' },
  { name: 'Reformation', domain: 'thereformation.com' },
  { name: 'Sam Edelman', domain: 'samedelman.com' },
  { name: 'SKIMS', domain: 'skims.com' },
  { name: 'Stüssy', domain: 'stussy.com', shopify: true },
  { name: 'The North Face', domain: 'thenorthface.com' },
  { name: 'Uniqlo', domain: 'uniqlo.com' },
  { name: 'Urban Outfitters', domain: 'urbanoutfitters.com' },
  { name: 'Vans', domain: 'vans.com' },
  { name: 'Veja', domain: 'veja-store.com' },
  { name: 'Zara', domain: 'zara.com' },
];

export function guessCategoryAndSub(text: string): {
  category: Category;
  subcategory: string;
} {
  const s = text.toLowerCase();
  if (/(sneaker|trainer|samba|dunk|air force|jordan|loafer|boot|heel|sandal|flat|mule|clog|slide|shoe)/.test(s)) {
    if (/loafer/.test(s)) return { category: 'shoes', subcategory: 'Loafers' };
    if (/boot/.test(s)) return { category: 'shoes', subcategory: 'Boots' };
    if (/heel|pump/.test(s)) return { category: 'shoes', subcategory: 'Heels' };
    if (/sandal|slide|clog/.test(s)) return { category: 'shoes', subcategory: 'Sandals' };
    if (/flat|ballet/.test(s)) return { category: 'shoes', subcategory: 'Flats' };
    return { category: 'shoes', subcategory: 'Sneakers' };
  }
  if (/(dress|jumpsuit|romper|gown)/.test(s)) {
    if (/maxi/.test(s)) return { category: 'dresses', subcategory: 'Maxi Dress' };
    if (/mini/.test(s)) return { category: 'dresses', subcategory: 'Mini Dress' };
    if (/jumpsuit|romper/.test(s)) return { category: 'dresses', subcategory: 'Jumpsuit' };
    return { category: 'dresses', subcategory: 'Midi Dress' };
  }
  if (/(trench|blazer|coat|jacket|puffer|parka|vest|windbreaker|fleece)/.test(s)) {
    if (/blazer/.test(s)) return { category: 'outerwear', subcategory: 'Blazer' };
    if (/trench/.test(s)) return { category: 'outerwear', subcategory: 'Trench Coat' };
    if (/denim/.test(s)) return { category: 'outerwear', subcategory: 'Denim Jacket' };
    if (/leather|moto/.test(s)) return { category: 'outerwear', subcategory: 'Leather Jacket' };
    if (/puffer/.test(s)) return { category: 'outerwear', subcategory: 'Puffer' };
    if (/vest/.test(s)) return { category: 'outerwear', subcategory: 'Vest' };
    if (/coat/.test(s)) return { category: 'outerwear', subcategory: 'Coat' };
    return { category: 'outerwear', subcategory: 'Jacket' };
  }
  // "Short Sleeve Tee" is a top, not shorts
  const noSleeves = s.replace(/short[\s-]?sleeve[sd]?/g, ' ');
  if (/(jean|denim|trouser|pant|chino|short|skirt|legging|jogger|sweatpant)/.test(noSleeves)) {
    if (/jean/.test(s)) return { category: 'bottoms', subcategory: 'Jeans' };
    if (/chino/.test(s)) return { category: 'bottoms', subcategory: 'Chinos' };
    if (/short/.test(noSleeves)) return { category: 'bottoms', subcategory: 'Shorts' };
    if (/skirt/.test(s)) return { category: 'bottoms', subcategory: 'Skirt' };
    if (/legging/.test(s)) return { category: 'bottoms', subcategory: 'Leggings' };
    if (/sweatpant|jogger/.test(s)) return { category: 'bottoms', subcategory: 'Sweatpants' };
    return { category: 'bottoms', subcategory: 'Trousers' };
  }
  if (/(bag|tote|purse|crossbody|clutch|backpack|belt|scarf|hat|cap|beanie|sunglass|watch|necklace|bracelet|earring|ring)/.test(s)) {
    if (/belt/.test(s)) return { category: 'accessories', subcategory: 'Belt' };
    if (/scarf/.test(s)) return { category: 'accessories', subcategory: 'Scarf' };
    if (/hat|cap|beanie/.test(s)) return { category: 'accessories', subcategory: 'Hat' };
    if (/sunglass/.test(s)) return { category: 'accessories', subcategory: 'Sunglasses' };
    if (/watch/.test(s)) return { category: 'accessories', subcategory: 'Watch' };
    if (/necklace|bracelet|earring|ring/.test(s)) return { category: 'accessories', subcategory: 'Jewelry' };
    return { category: 'accessories', subcategory: 'Bag' };
  }
  if (/(hoodie|hoody|sweatshirt|zip-up|zip up)/.test(s)) return { category: 'tops', subcategory: 'Hoodie' };
  if (/(sweater|knit|pullover|crewneck)/.test(s)) return { category: 'tops', subcategory: 'Sweater' };
  if (/(cardigan)/.test(s)) return { category: 'tops', subcategory: 'Cardigan' };
  if (/(blouse)/.test(s)) return { category: 'tops', subcategory: 'Blouse' };
  if (/(oxford|button-down|button down|poplin|flannel)/.test(s)) return { category: 'tops', subcategory: 'Button-Down' };
  if (/(polo)/.test(s)) return { category: 'tops', subcategory: 'Polo' };
  if (/(tank|cami|camisole)/.test(s)) return { category: 'tops', subcategory: 'Tank Top' };
  if (/(long sleeve|long-sleeve)/.test(s)) return { category: 'tops', subcategory: 'Long Sleeve Tee' };
  return { category: 'tops', subcategory: 'T-Shirt' };
}

export function extractColorsFromText(text: string): string[] {
  const s = text.toLowerCase();
  const found: string[] = [];
  for (const c of NAMED_COLORS) {
    const regex = new RegExp(`\\b${c.name.toLowerCase().replace(/\s+/g, '\\s+')}\\b`, 'i');
    if (regex.test(s) && !found.includes(c.name)) {
      found.push(c.name);
      if (found.length >= 2) break;
    }
  }
  return found;
}

export function parsePrice(raw: unknown): number | undefined {
  if (typeof raw === 'number' && Number.isFinite(raw)) return Math.round(raw);
  if (typeof raw === 'string') {
    const match = raw.replace(/,/g, '').match(/(\d+(?:\.\d{1,2})?)/);
    if (match) return Math.round(Number(match[1]));
  }
  return undefined;
}

export function buildSearchLinks(brand: string, query: string): Array<{
  label: string;
  url: string;
}> {
  const fullQuery = [brand.trim(), query.trim()].filter(Boolean).join(' ');
  const enc = encodeURIComponent(fullQuery);
  const matchedBrand = POPULAR_BRANDS.find(
    (b) => b.name.toLowerCase() === brand.trim().toLowerCase()
  );

  const links = [
    {
      label: 'Google Shopping',
      url: `https://www.google.com/search?tbm=shop&q=${enc}`,
    },
    {
      label: 'Google Images',
      url: `https://www.google.com/search?tbm=isch&q=${enc}`,
    },
  ];
  if (matchedBrand) {
    links.push({
      label: `${matchedBrand.name} Site`,
      url: `https://www.google.com/search?q=site:${encodeURIComponent(
        matchedBrand.domain
      )}+${encodeURIComponent(query.trim() || brand.trim())}`,
    });
  }
  return links;
}

export async function searchSerperShopping(
  brand: string,
  query: string,
  apiKey: string
): Promise<OnlineProductResult[]> {
  const q = [brand.trim(), query.trim()].filter(Boolean).join(' ');
  const res = await fetch('https://google.serper.dev/shopping', {
    method: 'POST',
    headers: {
      'X-API-KEY': apiKey.trim(),
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ q, num: 12 }),
  });
  if (!res.ok) {
    throw new Error(`Product search failed (${res.status}). Check your Serper API key.`);
  }
  const data = await res.json();
  const list = Array.isArray(data?.shopping) ? data.shopping : [];
  return list.slice(0, 12).map((item: Record<string, unknown>, idx: number) => {
    const title = String(item.title || 'Clothing Item');
    const guessed = guessCategoryAndSub(title);
    return {
      id: `serper_${idx}_${Date.now()}`,
      title,
      brand: brand.trim() || (typeof item.source === 'string' ? item.source : undefined),
      price: parsePrice(item.price),
      imageUrl: typeof item.imageUrl === 'string' ? item.imageUrl : undefined,
      productUrl: typeof item.link === 'string' ? item.link : undefined,
      category: guessed.category,
      subcategory: guessed.subcategory,
      colors: extractColorsFromText(title),
      source: typeof item.source === 'string' ? item.source : 'Google Shopping',
    };
  });
}

export async function searchWithGeminiGrounding(
  brand: string,
  query: string,
  settings: AppSettings
): Promise<OnlineProductResult[]> {
  const q = [brand.trim(), query.trim()].filter(Boolean).join(' ');
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    settings.geminiModel || 'gemini-2.0-flash'
  )}:generateContent?key=${encodeURIComponent(settings.geminiApiKey.trim())}`;

  const prompt = `Search for real current clothing products matching: "${q}".
Return up to 8 matching items as ONLY a JSON array (no markdown fences):
[
  {
    "title": "Exact product name",
    "brand": "Brand name",
    "price": 98,
    "productUrl": "Direct official store or retailer link if found",
    "imageUrl": "Direct product image URL only if you are certain, otherwise empty string",
    "source": "Retailer name"
  }
]`;

  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{ parts: [{ text: prompt }] }],
      tools: [{ google_search: {} }],
      generationConfig: { temperature: 0.2 },
    }),
  });
  if (!res.ok) {
    throw new Error(`Gemini search error (${res.status}).`);
  }
  const json = await res.json();
  const text = String(json?.candidates?.[0]?.content?.parts?.[0]?.text || '');
  const start = text.indexOf('[');
  const end = text.lastIndexOf(']');
  if (start === -1 || end === -1) return [];
  const parsed = JSON.parse(text.slice(start, end + 1)) as Array<Record<string, unknown>>;
  return parsed.slice(0, 8).map((item, idx) => {
    const title = String(item.title || q);
    const guessed = guessCategoryAndSub(title);
    const img = typeof item.imageUrl === 'string' && item.imageUrl.startsWith('http') ? item.imageUrl : undefined;
    return {
      id: `gem_${idx}_${Date.now()}`,
      title,
      brand: typeof item.brand === 'string' && item.brand ? item.brand : brand.trim() || undefined,
      price: parsePrice(item.price),
      imageUrl: img,
      productUrl:
        typeof item.productUrl === 'string' && item.productUrl.startsWith('http')
          ? item.productUrl
          : undefined,
      category: guessed.category,
      subcategory: guessed.subcategory,
      colors: extractColorsFromText(title),
      source: typeof item.source === 'string' ? item.source : 'Web Search',
    };
  });
}

export async function tryFetchShopifyProduct(
  urlStr: string
): Promise<OnlineProductResult | null> {
  try {
    const url = new URL(urlStr.trim());
    if (!url.pathname.includes('/products/')) return null;
    const jsonUrl = `${url.origin}${url.pathname.replace(/\/$/, '')}.json`;
    const res = await fetch(jsonUrl);
    if (!res.ok) return null;
    const data = await res.json();
    const p = data?.product;
    if (!p?.title) return null;
    const guessed = guessCategoryAndSub(`${p.title} ${p.product_type || ''}`);
    const firstImg = p.image?.src || p.images?.[0]?.src;
    const variantPrice = parsePrice(p.variants?.[0]?.price);
    const variants = toVariants(Array.isArray(p.variants) ? p.variants : []);
    return {
      id: `shopify_${p.id || Date.now()}`,
      title: String(p.title),
      brand: p.vendor ? String(p.vendor) : undefined,
      price: variantPrice,
      imageUrl: typeof firstImg === 'string' ? firstImg : undefined,
      productUrl: url.toString(),
      category: guessed.category,
      subcategory: guessed.subcategory,
      colors: extractColorsFromText(`${p.title} ${p.variants?.[0]?.option1 || ''}`),
      source: url.hostname.replace(/^www\./, ''),
      productCode: productCodeFrom(variants, p.id),
      variants,
    };
  } catch {
    return null;
  }
}

export async function tryFetchImageAsDataUrl(imageUrl: string): Promise<string | null> {
  try {
    const res = await fetch(imageUrl, { mode: 'cors' });
    if (!res.ok) return null;
    const blob = await res.blob();
    if (!blob.type.startsWith('image/')) return null;
    return await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(new Error('read failed'));
      reader.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}
