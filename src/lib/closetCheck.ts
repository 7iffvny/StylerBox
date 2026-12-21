// The closet's own health check, run over every piece whenever pieces are added or synced:
// the same checks the order import makes (orderCheck.ts), on pieces already saved. What can
// be fixed safely is fixed on its own (junk cut off a name); the rest is marked "Needs a
// look" until it's fixed or she says it looks right.
import type { WardrobeItem } from '../types';
import { cleanName } from './orderParse';
import { categoryFromName, nameProblems, photoClash, type Problem } from './orderCheck';

/** How a problem is remembered once she says it looks right. */
export function problemKey(p: Problem): string {
  return `${p.field}:${p.message}`;
}

/** What looks wrong with a saved piece, apart from what she said looks right. */
export function closetProblems(item: WardrobeItem): Problem[] {
  const out: Problem[] = nameProblems(item.name).map((message) => ({ field: 'name' as const, message }));
  const named = categoryFromName(item.name);
  if (named && named.category !== item.category) {
    out.push({ field: 'category', message: `The name says ${named.subcategory.toLowerCase()}` });
  }
  const color = item.colors[0];
  const clash = color && item.fingerprint?.dominantColors?.length ? photoClash(color, item.fingerprint.dominantColors) : null;
  if (clash) out.push({ field: 'color', message: `The photo looks ${clash.toLowerCase()}` });
  const ok = new Set(item.lookedRight ?? []);
  return out.filter((p) => !ok.has(problemKey(p)));
}

const PAGE_TITLE = /^.*?\b[a-z0-9-]+\.(?:com|net|org|co|shop|store|us|uk|ca)\b\s*/i;

/**
 * A name with page junk cut off, or null when it can't be fixed safely. Only cuts, never adds:
 * a page title before the name ("Member Orders. Nike.com …"), and what cleanName removes
 * (sizes, dates, prices, buttons). Taken only when the result passes the check.
 */
export function repairName(name: string): string | null {
  if (!nameProblems(name).length) return null;
  const fixed = cleanName(name.replace(PAGE_TITLE, ' ')).trim();
  if (!fixed || fixed === name.trim() || fixed.split(/\s+/).length < 2 || nameProblems(fixed).length) return null;
  return fixed;
}

/** Fixes what can be fixed safely on every piece; saves each one fixed and returns how many. */
export async function repairCloset(items: WardrobeItem[], save: (item: WardrobeItem) => Promise<void>): Promise<number> {
  let fixed = 0;
  for (const item of items) {
    const name = repairName(item.name);
    if (!name) continue;
    await save({ ...item, name, updatedAt: new Date().toISOString() });
    fixed++;
  }
  return fixed;
}
