import { describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { dataUrlBytes, measureCloud, measureRecords } from './storageReport';

describe('dataUrlBytes', () => {
  it('counts base64 photos at about three quarters of their text', () => {
    expect(dataUrlBytes('data:image/jpeg;base64,AAAA')).toBe(3);
    expect(dataUrlBytes('data:image/svg+xml,<svg/>')).toBe(6);
  });
});

describe('measureRecords', () => {
  it('counts photos apart from the rest, original photos included', () => {
    const usage = measureRecords('items', [
      { id: 'a', name: 'Tee', imageDataUrl: 'data:image/jpeg;base64,AAAAAAAA', thumbnailDataUrl: 'data:image/jpeg;base64,AAAA', originalImageDataUrl: 'data:image/jpeg;base64,AAAA' },
      { id: 'b', name: 'Jeans', imageDataUrl: '', thumbnailDataUrl: '' },
    ]);
    expect(usage.count).toBe(2);
    expect(usage.photoCount).toBe(3);
    expect(usage.photoBytes).toBe(6 + 3 + 3);
    expect(usage.dataBytes).toBe(JSON.stringify({ id: 'a', name: 'Tee' }).length + JSON.stringify({ id: 'b', name: 'Jeans', imageDataUrl: '', thumbnailDataUrl: '' }).length);
  });
});

describe('measureCloud', () => {
  it("adds up the files in the user's folders", async () => {
    const tree: Record<string, Array<{ name: string; id: string | null; metadata?: { size: number } }>> = {
      'u1/items': [{ name: 'item_1', id: null }, { name: 'item_2', id: null }],
      'u1/items/item_1': [{ name: 'imageDataUrl', id: 'f1', metadata: { size: 100 } }, { name: 'thumbnailDataUrl', id: 'f2', metadata: { size: 20 } }],
      'u1/items/item_2': [{ name: 'imageDataUrl', id: 'f3', metadata: { size: 50 } }],
      'u1/inspiration': [{ name: 'insp_1', id: null }],
      'u1/inspiration/insp_1': [{ name: 'imageDataUrl', id: 'f4', metadata: { size: 7 } }],
    };
    const list = vi.fn(async (path: string) => ({ data: tree[path] ?? [], error: null }));
    const supabase = { storage: { from: () => ({ list }) } } as unknown as SupabaseClient;
    const progress = vi.fn();
    expect(await measureCloud(supabase, 'u1', progress)).toEqual({ fileBytes: 177, fileCount: 4 });
    expect(progress).toHaveBeenLastCalledWith(3, 3);
  });
});
