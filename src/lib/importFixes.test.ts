import { beforeEach, describe, expect, it } from 'vitest';
import { applyImportFixes, fixesFrom, importImportFixes, loadImportFixes, upsertImportFix, type FixablePiece } from './importFixes';

const tank: FixablePiece = { name: 'Nike Sportswear Club Tank', colorName: 'Game Royal/White', colors: ['White'], category: 'tops', subcategory: 'Tank Top' };

beforeEach(() => localStorage.clear());

describe('import fixes', () => {
  it('remembers a colour she fixed and puts it on the next piece from that store', () => {
    for (const f of fixesFrom(tank, { ...tank, colors: ['Blue'] }, 'Nike')) upsertImportFix(f);
    const next = { ...tank, name: 'Nike Dri-FIT Tank' };
    const { piece, applied } = applyImportFixes(next, 'nike', loadImportFixes());
    expect(piece.colors).toEqual(['Blue']);
    expect(applied).toEqual(['colors']);
    // Another store's "Game Royal/White" is left alone.
    expect(applyImportFixes(next, 'Adidas', loadImportFixes()).applied).toEqual([]);
  });

  it('remembers a name and a category by the name as it was read', () => {
    const read = { ...tank, name: 'Member Orders. Nike.com Nike Club Fleece', category: 'tops' as const, subcategory: 'T-Shirt' };
    for (const f of fixesFrom(read, { ...read, name: 'Nike Club Fleece', category: 'bottoms', subcategory: 'Sweatpants' }, 'Nike')) upsertImportFix(f);
    const { piece, applied } = applyImportFixes(read, 'Nike', loadImportFixes());
    expect(piece).toMatchObject({ name: 'Nike Club Fleece', category: 'bottoms', subcategory: 'Sweatpants' });
    expect(applied).toEqual(['name', 'category']);
  });

  it('remembers nothing when nothing changed, or the store is unknown', () => {
    expect(fixesFrom(tank, tank, 'Nike')).toEqual([]);
    expect(fixesFrom(tank, { ...tank, colors: ['Blue'] }, '')).toEqual([]);
  });

  it('keeps only valid fixes from a backup', () => {
    importImportFixes([{ id: 'x', store: 'nike', field: 'category', from: 'a', category: 'tops', subcategory: 'Not a type', updatedAt: 1 }, 'junk']);
    expect(loadImportFixes()).toEqual([]);
  });
});
