import { describe, expect, it } from 'vitest';
import { clearLooks, getItemLooks, getPhotoLooks, photoSig, pruneLooks, putItemLook, putPhotoLook } from './lookCache';

describe('lookCache', () => {
  it('gives a new photo a new signature', () => {
    const a = `data:image/jpeg;base64,${'A'.repeat(9000)}`;
    const b = `${a.slice(0, 5000)}B${a.slice(5001)}`;
    expect(photoSig(a)).toBe(photoSig(a));
    expect(photoSig(a)).not.toBe(photoSig(b));
  });

  it('keeps looks, drops those of deleted pieces and photos, and clears', async () => {
    await putItemLook({ id: 'i1', sig: 's', look: new Float32Array([1, 0]) });
    await putItemLook({ id: 'i2', sig: 's', look: new Float32Array([0, 1]) });
    await putPhotoLook({ id: 'p1', sig: 's', pieces: [] });
    expect((await getItemLooks()).map((r) => r.id).sort()).toEqual(['i1', 'i2']);
    await pruneLooks(new Set(['i2']), new Set());
    expect((await getItemLooks()).map((r) => r.id)).toEqual(['i2']);
    expect(await getPhotoLooks()).toEqual([]);
    await clearLooks();
    expect(await getItemLooks()).toEqual([]);
  });
});
