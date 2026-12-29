// Corrections Tiffany made on the import screen, remembered per store, so the same mistake
// never comes back: a name read with junk in it, a store colour the app read wrong ("Game
// Royal/White" → Blue) or a piece filed under the wrong category. Small, so they live in
// localStorage next to trips, go into backups and sync like any other record.
import type { Category } from '../types';
import { CATEGORIES, SUBCATEGORIES } from './constants';
import { emitDataChange } from './dataEvents';

const FIXES_KEY = 'stylerbox_import_fixes_v1';

export type FixField = 'name' | 'colors' | 'category';

export interface ImportFix {
  /** `${store}|${field}|${from}`, lowercase: one fix per thing read. */
  id: string;
  store: string;
  field: FixField;
  /** What the import read: the name, or for colours the store's colour name. */
  from: string;
  /** What she changed it to. */
  name?: string;
  colors?: string[];
  category?: Category;
  subcategory?: string;
  updatedAt: number;
}

/** What one piece was read as, and is now. */
export interface FixablePiece {
  name: string;
  colorName: string;
  colors: string[];
  category: Category;
  subcategory: string;
}

const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');

function fixId(store: string, field: FixField, from: string): string {
  return `${norm(store)}|${field}|${norm(from)}`;
}

function isImportFix(value: unknown): value is ImportFix {
  const f = value as ImportFix | undefined;
  if (!f || typeof f.id !== 'string' || typeof f.from !== 'string' || typeof f.store !== 'string') return false;
  if (f.field === 'name') return typeof f.name === 'string' && f.name.trim().length > 0;
  if (f.field === 'colors') return Array.isArray(f.colors) && f.colors.every((c) => typeof c === 'string');
  if (f.field === 'category') {
    return CATEGORIES.some((c) => c.id === f.category) && SUBCATEGORIES[f.category as Category].includes(f.subcategory ?? '');
  }
  return false;
}

export function loadImportFixes(): ImportFix[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(FIXES_KEY) || '[]');
    return Array.isArray(parsed) ? parsed.filter(isImportFix) : [];
  } catch {
    return [];
  }
}

function saveImportFixes(fixes: ImportFix[]): void {
  localStorage.setItem(FIXES_KEY, JSON.stringify(fixes));
  emitDataChange();
}

export function upsertImportFix(fix: ImportFix): void {
  saveImportFixes([...loadImportFixes().filter((f) => f.id !== fix.id), fix]);
}

export function removeImportFix(id: string): void {
  saveImportFixes(loadImportFixes().filter((f) => f.id !== id));
}

export function clearImportFixes(): void {
  saveImportFixes([]);
}

/** Adds fixes from a backup. With replace, the backup's are the only ones kept. */
export function importImportFixes(incoming: unknown): void {
  const byId = new Map(loadImportFixes().map((f) => [f.id, f]));
  for (const f of Array.isArray(incoming) ? incoming.filter(isImportFix) : []) byId.set(f.id, f);
  saveImportFixes([...byId.values()]);
}

/**
 * Puts her earlier fixes on a piece just read from this store. Returns the piece and which
 * parts were changed, so the import screen can say so.
 */
export function applyImportFixes<T extends FixablePiece>(piece: T, store: string, fixes: ImportFix[]): { piece: T; applied: FixField[] } {
  const byId = new Map(fixes.map((f) => [f.id, f]));
  const out = { ...piece };
  const applied: FixField[] = [];
  const name = byId.get(fixId(store, 'name', piece.name));
  if (name?.name) {
    out.name = name.name;
    applied.push('name');
  }
  // A category fix is for the name as read, before any name fix.
  const category = byId.get(fixId(store, 'category', piece.name));
  if (category?.category && category.subcategory) {
    out.category = category.category;
    out.subcategory = category.subcategory;
    applied.push('category');
  }
  const colors = piece.colorName.trim() ? byId.get(fixId(store, 'colors', piece.colorName)) : undefined;
  if (colors?.colors) {
    out.colors = colors.colors;
    applied.push('colors');
  }
  return { piece: out, applied };
}

/**
 * The fixes to remember from one saved piece: each part she changed from what was read.
 * Only for a known store, so one store's fix never changes another's pieces.
 */
export function fixesFrom(read: FixablePiece, saved: FixablePiece, store: string, now = Date.now()): ImportFix[] {
  if (!store.trim()) return [];
  const out: ImportFix[] = [];
  const base = (field: FixField, from: string) => ({ id: fixId(store, field, from), store: norm(store), field, from: norm(from), updatedAt: now });
  if (norm(saved.name) && norm(saved.name) !== norm(read.name)) out.push({ ...base('name', read.name), name: saved.name.trim() });
  if (saved.category !== read.category || saved.subcategory !== read.subcategory) {
    out.push({ ...base('category', read.name), category: saved.category, subcategory: saved.subcategory });
  }
  if (read.colorName.trim() && saved.colors.join('|') !== read.colors.join('|')) {
    out.push({ ...base('colors', read.colorName), colors: saved.colors });
  }
  return out;
}
