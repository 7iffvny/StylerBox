// Reads her typed rules on the device, for StylerBox's own stylist. It understands the common
// ones: "no shorts in winter", "never red", "no hoodies for work", "no hats with dresses",
// "always wear a hat", and "fitted tops with baggy pants". Lines it can't read are listed, so the screen can say so.
import type { Occasion, WardrobeItem } from '../types';
import { NAMED_COLORS } from './constants';
import { isCropped, volumeOf } from './pieceDetails';
import type { TempBand } from './weatherStyle';

export interface RuleDay {
  band: TempBand;
  /** YYYY-MM-DD, for "in winter". */
  date: string;
  plan: Occasion;
  rainy: boolean;
}

type Test = (item: WardrobeItem) => boolean;

export interface RuleBook {
  /** A piece a rule keeps out today. */
  bans: (item: WardrobeItem) => boolean;
  /** Pieces a rule says not to wear together. */
  breaks: (pieces: WardrobeItem[]) => boolean;
  /** A lift for pairings she asked for. */
  bonus: (pieces: WardrobeItem[]) => number;
  /** What every outfit should have today: "always wear a hat". */
  needs: Test[];
  /** Lines it couldn't read, in her words. */
  unread: string[];
}

const singular = (w: string) => (/(ss|us)$/.test(w) || w.length < 4 ? w : w.replace(/ies$/, 'y').replace(/s$/, ''));
const SAME: Record<string, string> = {
  cap: 'hat', pant: 'bottom', trouser: 'trouser', tee: 'tshirt', sneaker: 'sneaker', jogger: 'sweatpant', sweat: 'sweatpant',
  grey: 'gray', loose: 'baggy', wide: 'baggy', oversized: 'baggy', slim: 'fitted', tight: 'fitted', crop: 'cropped', trainer: 'sneaker', purse: 'bag', coat: 'jacket',
};
const word = (w: string) => {
  const s = singular(w);
  return SAME[s] ?? s;
};
const wordsIn = (text: string) =>
  text.toLowerCase().replace(/t-?\s?shirts?/g, 'tee').replace(/[^a-z0-9 ]+/g, ' ').split(' ').filter(Boolean).map(word);

/** Words that name clothes or colours, even ones not in this closet: "no heels" is still a rule it can follow. */
const KNOWN = new Set(
  ['top', 'bottom', 'shirt', 'tshirt', 'tank', 'hoodie', 'sweater', 'cardigan', 'polo', 'blouse', 'jean', 'denim', 'short', 'skirt', 'legging',
    'trouser', 'chino', 'cargo', 'sweatpant', 'dress', 'jacket', 'blazer', 'shoe', 'sneaker', 'boot', 'heel', 'sandal', 'loafer', 'hat', 'beanie', 'bag', 'belt', 'scarf',
    'fitted', 'baggy', 'cropped', 'boxy', 'linen', 'fleece', 'leather', 'wool', 'black', 'white', 'neutral', 'sleeveless', 'layer',
    ...NAMED_COLORS.flatMap((c) => wordsIn(c.name))]
);
const FILLER = new Set(['a', 'an', 'the', 'any', 'my', 'wear', 'wearing', 'me', 'in', 'please', 'ever', 'piece', 'clothe', 'clothing', 'thing', 'on', 'or', 'and', 'color', 'colored', 'pair', 'put', 'of', 'i', 'like', 'prefer', 'love', 'want', 'alway', 'style', 'have', 'add', 'include', 'bring', 'carry', 'need', 'must', 'should']);

function wordsOf(item: WardrobeItem): Set<string> {
  const d = item.details;
  const kind: Record<string, string> = { tops: 'top shirt', bottoms: 'bottom', dresses: 'dress', shoes: 'shoe', outerwear: 'jacket layer', accessories: 'accessory' };
  const out = new Set(wordsIn(`${item.name} ${item.subcategory} ${kind[item.category]} ${item.colors.join(' ')} ${d?.fit ?? ''} ${d?.fabric ?? ''} ${d?.looks ?? ''}`));
  if (item.category === 'tops' || item.category === 'bottoms') {
    // "Baggy" and "fitted" go by how the piece really fits.
    out.delete('baggy');
    out.delete('fitted');
    if (volumeOf(item) === 3) out.add('baggy');
    if (volumeOf(item) === 0) out.add('fitted');
    if (isCropped(item)) out.add('cropped');
  }
  return out;
}

const SEASON_MONTHS: Record<string, number[]> = { winter: [12, 1, 2], spring: [3, 4, 5], summer: [6, 7, 8], fall: [9, 10, 11], autumn: [9, 10, 11] };
const PLAN_WORDS: Record<string, Occasion[]> = { work: ['work'], office: ['work'], gym: ['athletic'], workout: ['athletic'], evening: ['evening'], 'date night': ['evening'], date: ['evening'], 'going out': ['evening'], weekend: ['weekend'] };

/** Takes "in winter", "when it rains" or "for work" off a rule. Null when it isn't about today. */
function whenApplies(text: string, day: RuleDay): { rest: string; today: boolean } {
  let rest = text;
  let today = true;
  const take = (pattern: RegExp, holds: boolean) => {
    if (!pattern.test(rest)) return;
    rest = rest.replace(pattern, ' ');
    today = today && holds;
  };
  const cold = day.band === 'cold' || day.band === 'freezing';
  for (const [season, months] of Object.entries(SEASON_MONTHS)) take(new RegExp(`\\b(in|during|for)( the)? ${season}\\b`), months.includes(Number(day.date.slice(5, 7))));
  take(/\b(when|if|in|on)( it'?s| it is| the)?( too)? (cold|freezing|chilly)( out| outside| days?| weather)?\b/, cold || (day.band === 'cool' && /chilly/.test(text)));
  take(/\b(when|if|in|on)( it'?s| it is| the)?( too)? (hot|warm|heat)( out| outside| days?| weather)?\b/, day.band === 'hot' || day.band === 'warm');
  take(/\b(when|if|in|on)( it'?s| it is| it| the)? (rain(s|ing|y)?|wet)( out| outside| days?| weather)?\b/, day.rainy);
  for (const [name, plans] of Object.entries(PLAN_WORDS)) take(new RegExp(`\\b(for|at|to|on|when)( the| a| i'?m)? ${name}s?\\b`), plans.includes(day.plan));
  return { rest, today };
}

/** "black jeans or hats" as a test on a piece, or null when it's not about clothes it knows. */
function readPieces(text: string): Test | null {
  const options = text.split(/,|\/|\bor\b|\band\b/).map((t) => wordsIn(t).filter((w) => !FILLER.has(w))).filter((o) => o.length);
  if (!options.length || !options.every((o) => o.every((w) => KNOWN.has(w)))) return null;
  return (item) => {
    const has = wordsOf(item);
    return options.some((o) => o.every((w) => has.has(w)));
  };
}

const NO = /^\s*(please\s+)?(no|never|don'?t|do not|avoid|nothing|not|i don'?t|i never|i hate|hate)\b/;
const EVERY = /\b(with|on|for|in)?\s*(every|each|all)( of)?( my)? ?(single )?(outfits?|looks?|days?|time)\b/;
const ALWAYS = /\b(always|must|should|need)\b/;

export function readRules(text: string, day: RuleDay): RuleBook {
  const banned: Test[] = [];
  const apart: Array<[Test, Test]> = [];
  const together: Array<[Test, Test]> = [];
  const needs: Test[] = [];
  const unread: string[] = [];
  for (const line of text.split(/[\n.;]+/).map((l) => l.trim().replace(/^[-*•]\s*/, '')).filter(Boolean)) {
    const { rest: said, today } = whenApplies(line.toLowerCase().replace(/’/g, "'"), day);
    const always = EVERY.test(said) || ALWAYS.test(said);
    const rest = said.replace(EVERY, ' ');
    const no = NO.test(rest);
    const [first, second, ...more] = rest.replace(NO, ' ').split(/\bwith\b/);
    const [a, b] = [readPieces(first), second === undefined ? undefined : readPieces(second)];
    if (!a || b === null || more.length || (!no && !b && !always)) unread.push(line);
    else if (!today) continue;
    else if (no && b) apart.push([a, b]);
    else if (no) banned.push(a);
    else if (b) together.push([a, b]);
    else needs.push(a);
  }
  const holds = (pieces: WardrobeItem[], [a, b]: [Test, Test]) => pieces.some((x) => a(x) && pieces.some((y) => y !== x && b(y)));
  return {
    bans: (item) => banned.some((test) => test(item)),
    breaks: (pieces) => apart.some((pair) => holds(pieces, pair)),
    bonus: (pieces) => Math.min(0.16, together.filter((pair) => holds(pieces, pair)).length * 0.08) + needs.filter((test) => pieces.some(test)).length * 0.16,
    needs,
    unread,
  };
}

/** The lines StylerBox can't follow by itself, whatever the day. */
export function unreadRules(text: string): string[] {
  return readRules(text, { band: 'mild', date: '2026-01-01', plan: 'casual', rainy: false }).unread;
}
