// The words people use for clothes, for the closet's search boxes and the Check tab:
// "black tee" finds black T-Shirts, in any order and whatever the piece is called.
import type { Category, WardrobeItem } from '../types';
import { NAMED_COLORS, PATTERN_LABEL, SUBCATEGORIES, colorFamily } from './constants';

interface GarmentWord {
  /** Every way to say it, in the singular. Phrases come before the words inside them. */
  words: string[];
  /** The app's subcategories it covers. */
  subs: string[];
}

const ALL = (...categories: Category[]) => categories.flatMap((c) => SUBCATEGORIES[c]);

const GARMENTS: GarmentWord[] = [
  { words: ['long sleeve tee', 'long sleeve tshirt', 'long sleeve'], subs: ['Long Sleeve Tee'] },
  { words: ['sports bra', 'bra'], subs: ['Sports Bra'] },
  { words: ['button down', 'button up', 'flannel'], subs: ['Button-Down'] },
  { words: ['denim jacket', 'jean jacket'], subs: ['Denim Jacket'] },
  { words: ['leather jacket'], subs: ['Leather Jacket'] },
  { words: ['trench coat', 'trench'], subs: ['Trench Coat'] },
  { words: ['puffer jacket', 'puffer coat', 'puffer'], subs: ['Puffer'] },
  { words: ['tank top', 'tank'], subs: ['Tank Top'] },
  { words: ['tshirt', 'tee'], subs: ['T-Shirt', 'Long Sleeve Tee'] },
  { words: ['hoodie', 'hoody', 'sweatshirt'], subs: ['Hoodie'] },
  { words: ['sweater', 'pullover', 'jumper'], subs: ['Sweater'] },
  { words: ['cardigan'], subs: ['Cardigan'] },
  { words: ['polo'], subs: ['Polo'] },
  { words: ['blouse'], subs: ['Blouse'] },
  { words: ['jeans', 'jean'], subs: ['Jeans'] },
  { words: ['chinos', 'chino', 'khakis'], subs: ['Chinos'] },
  { words: ['sweatpants', 'sweatpant', 'joggers', 'jogger', 'sweats', 'track pants'], subs: ['Sweatpants'] },
  { words: ['leggings', 'legging'], subs: ['Leggings'] },
  { words: ['shorts'], subs: ['Shorts'] },
  { words: ['skirt'], subs: ['Skirt'] },
  { words: ['pants', 'pant', 'trousers', 'trouser'], subs: ['Trousers', 'Chinos', 'Sweatpants', 'Leggings', 'Jeans'] },
  { words: ['blazer'], subs: ['Blazer'] },
  { words: ['vest'], subs: ['Vest'] },
  { words: ['jacket', 'coat'], subs: ALL('outerwear') },
  { words: ['jumpsuit', 'romper'], subs: ['Jumpsuit'] },
  { words: ['shirt dress'], subs: ['Shirt Dress'] },
  { words: ['dress'], subs: ALL('dresses') },
  { words: ['sneaker', 'trainer'], subs: ['Sneakers'] },
  { words: ['boot'], subs: ['Boots'] },
  { words: ['loafer'], subs: ['Loafers'] },
  { words: ['heels', 'heel', 'pumps'], subs: ['Heels'] },
  { words: ['sandal'], subs: ['Sandals'] },
  { words: ['shoe'], subs: ALL('shoes') },
  { words: ['hat', 'cap', 'beanie'], subs: ['Hat'] },
  { words: ['bag', 'purse', 'tote', 'backpack', 'handbag', 'crossbody'], subs: ['Bag'] },
  { words: ['belt'], subs: ['Belt'] },
  { words: ['scarf'], subs: ['Scarf'] },
  { words: ['shirt'], subs: ['T-Shirt', 'Long Sleeve Tee', 'Button-Down', 'Polo', 'Blouse'] },
  { words: ['top'], subs: ALL('tops') },
];

/** Colour names, two-word ones first, so "light blue" isn't read as "blue". */
const COLORS = [...NAMED_COLORS.map((c) => c.name.toLowerCase()), 'purple', 'orange', 'gold', 'silver', 'turquoise']
  // "Denim jacket" is a kind of jacket, not a colour.
  .filter((c) => c !== 'denim')
  .sort((a, b) => b.length - a.length);

/** Lowercase words and single spaces, with the many ways to say T-shirt and the app's colours made one. */
function plain(text: string): string {
  return ` ${text} `
    .toLowerCase()
    .replace(/['’‘]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .replace(/ (t shirt|tshirt)(?=s? )/g, ' tshirt')
    .replace(/ grey(?= )/g, ' gray')
    .replace(/ navy blue(?= )/g, ' navy')
    .replace(/ (maroon|wine)(?= )/g, ' burgundy')
    .replace(/ (ivory|off white)(?= )/g, ' cream')
    .replace(/ (violet|lilac)(?= )/g, ' purple')
    .replace(/ +/g, ' ');
}

/** Whether a phrase is in some plain text as whole words, plural or not. */
const says = (text: string, phrase: string) => text.includes(` ${phrase} `) || text.includes(` ${phrase}s `);

/** Whether a piece's colour answers to a colour someone typed: "green" is olive too, "olive" isn't any green. */
function isColor(item: Pick<WardrobeItem, 'colors'>, wanted: string): boolean {
  return item.colors.some((c) => {
    const own = c.toLowerCase();
    return own === wanted || colorFamily(own) === wanted || (own === 'navy' && wanted === 'blue') || (own === 'lavender' && wanted === 'purple');
  });
}

function pieceText(item: WardrobeItem): string {
  return `${item.name} ${item.brand || ''} ${item.category} ${item.subcategory} ${item.colors.join(' ')} ${item.pattern} ${
    PATTERN_LABEL[item.pattern] ?? ''
  } ${item.notes || ''} ${item.productCode || ''} ${item.colorCode || ''} ${item.sku || ''}`;
}

function kindWords(item: WardrobeItem): string[] {
  return GARMENTS.filter((g) => g.subs.includes(item.subcategory)).flatMap((g) => g.words);
}

/**
 * Whether a piece fits what was typed in a search box: every word, in any order, while it's
 * still being typed ("hood" finds hoodies).
 */
export function matchesSearch(item: WardrobeItem, search: string): boolean {
  const typed = plain(search).trim();
  if (!typed) return true;
  const own = pieceText(item);
  if (!COLORS.includes(typed) && own.toLowerCase().includes(search.trim().toLowerCase())) return true;
  const text = plain(`${own} ${kindWords(item).join(' ')}`);
  let rest = ` ${typed} `;
  for (const color of COLORS) {
    if (!rest.includes(` ${color} `)) continue;
    if (!isColor(item, color) && !text.includes(` ${color} `)) return false;
    rest = rest.replace(` ${color} `, ' ');
  }
  return rest
    .trim()
    .split(' ')
    .every((word) => !word || text.includes(` ${word}`) || (word.length > 3 && word.endsWith('s') && text.includes(` ${word.slice(0, -1)}`)));
}

const FILLER = new Set(
  'a an the and or of for with in on to my me i do is it this that have own already like some any another new closet wardrobe item piece color colored size men mens women womens'.split(' ')
);

/** What someone typed about a piece they're looking at. */
export interface Description {
  colors: string[];
  /** The kinds of piece named, as positions in the garment list. */
  kinds: number[];
  /** Everything else: brand, "cargo", "graphic". */
  words: string[];
}

export function readDescription(text: string): Description {
  let rest = plain(text);
  const kinds: number[] = [];
  GARMENTS.forEach((g, i) => {
    const word = g.words.find((w) => says(rest, w));
    if (!word) return;
    // "Tank top" and "long sleeve shirt" name one kind: the broad word after it adds nothing.
    if (!kinds.length || !['shirt', 'top', 'jacket', 'pants'].includes(g.words[0])) kinds.push(i);
    rest = rest.replace(new RegExp(` ${word}s?(?= )`), '');
  });
  const colors: string[] = [];
  for (const color of COLORS) {
    if (!rest.includes(` ${color} `)) continue;
    colors.push(color);
    rest = rest.replace(` ${color} `, ' ');
  }
  return { colors, kinds, words: rest.trim().split(' ').filter((w) => w && !FILLER.has(w)) };
}

/** How well a piece fits a description: a share of what was said (0 to 1), and what it goes against. */
export function fitsDescription(
  item: WardrobeItem,
  wanted: Description
): { share: number; color: boolean; kind: boolean } {
  const name = plain(item.name);
  const text = plain(pieceText(item));
  const colorHits = wanted.colors.filter((c) => isColor(item, c)).length;
  const kindHits = wanted.kinds.filter(
    (i) => GARMENTS[i].subs.includes(item.subcategory) || GARMENTS[i].words.some((w) => w !== 'top' && w !== 'shirt' && says(name, w))
  ).length;
  const wordHits = wanted.words.filter((w) => says(text, w) || (w.endsWith('s') && says(text, w.slice(0, -1)))).length;
  const said = wanted.colors.length + wanted.kinds.length + wanted.words.length;
  return {
    share: said ? (colorHits + kindHits + wordHits) / said : 0,
    color: colorHits === wanted.colors.length,
    kind: kindHits === wanted.kinds.length,
  };
}
