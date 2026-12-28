import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppSettings } from '../types';
import { makeFingerprint, makeItem } from '../test/factories';
import { clearAllItems, exportBackup, getAllItems, importBackup, loadSettings, saveItem } from './db';
import { canReadPhotos, describeDetails, detailsPrompt, parseDetails, readDetails, unreadPieces } from './pieceDetails';

const photo = 'data:image/jpeg;base64,AAAA';
const tee = makeItem({ id: 'tee', name: 'Boxy Cropped T-Shirt', imageDataUrl: photo, thumbnailDataUrl: photo });
const jeans = makeItem({ id: 'jeans', name: 'Baggy Jeans', category: 'bottoms', subcategory: 'Jeans', imageDataUrl: photo, thumbnailDataUrl: photo });
const seen = (n: number, over = {}) => ({ n, fit: 'Boxy', length: 'cropped', fabric: 'cotton jersey', warmth: 2, dressy: 2, looks: 'short sleeves', ...over });
const answer = (...pieces: unknown[]) => JSON.stringify({ pieces });
const settings = (): AppSettings => ({ ...loadSettings(), aiProvider: 'gemini', geminiApiKey: 'test-key-not-real' });

beforeEach(async () => {
  localStorage.clear();
  vi.unstubAllGlobals();
  await clearAllItems();
});

describe('unreadPieces', () => {
  const details = parseDetails(answer(seen(1)), [tee]).get('tee')!;

  it('has pieces with a real photo that was not read, and not drawn swatches', () => {
    const swatch = makeItem({ imageDataUrl: 'data:image/svg+xml;base64,AAAA', thumbnailDataUrl: '' });
    expect(unreadPieces([tee, swatch, { ...jeans, details }])).toEqual([tee]);
  });

  it('reads a piece again for a new photo, not for the same one trimmed', () => {
    const withHash = (dHash: string) => ({ ...tee, details, fingerprint: makeFingerprint({ dHash }) });
    expect(unreadPieces([withHash('0000000000000007')])).toEqual([]);
    expect(unreadPieces([withHash('ffffffffffff0000')])).toHaveLength(1);
  });
});

describe('parseDetails', () => {
  it('keeps what fits and leaves out entries it cannot trust', () => {
    const found = parseDetails(answer(seen(1), seen(2, { warmth: 'very' }), seen(9), null), [tee, jeans]);
    expect([...found.keys()]).toEqual(['tee']);
    expect(found.get('tee')).toMatchObject({ fit: 'boxy', length: 'cropped', warmth: 2, dressy: 2 });
    expect(parseDetails(answer(seen(1, { length: 'midi-ish' })), [tee]).get('tee')!.length).toBe('');
  });

  it('says it in words', () => {
    expect(describeDetails(parseDetails(answer(seen(1)), [tee]).get('tee')!)).toBe('boxy fit, cropped, cotton jersey, light, casual, short sleeves');
  });
});

it('names each photo in order, so a model’s other clothes are not described', () => {
  expect(detailsPrompt([tee, jeans])).toMatch(/1\. Boxy Cropped T-Shirt[^]*2\. Baggy Jeans[^]*only the piece named/);
});

it('is only for Gemini, since an OpenAI key would be charged', () => {
  expect(canReadPhotos(settings())).toBe(true);
  expect(canReadPhotos({ ...settings(), aiProvider: 'openai', openaiApiKey: 'test-key-not-real' })).toBe(false);
  expect(canReadPhotos(loadSettings())).toBe(false);
});

describe('readDetails', () => {
  const reply = (text: string, meanwhile: () => Promise<void> = async () => {}) =>
    vi.stubGlobal('fetch', async () => {
      await meanwhile();
      return { ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text }] } }] }) };
    });

  it('saves on the piece as it is now, without calling it edited', async () => {
    await saveItem(tee);
    reply(answer(seen(1)), () => saveItem({ ...tee, name: 'Renamed while it looked' }));
    expect(await readDetails([tee], settings())).toEqual(['tee']);
    expect((await getAllItems())[0]).toMatchObject({ name: 'Renamed while it looked', updatedAt: tee.updatedAt, details: { fit: 'boxy' } });
  });

  it('saves nothing when she says no while it looks, or for a deleted piece', async () => {
    await saveItem(tee);
    reply(answer(seen(1), seen(2)));
    expect(await readDetails([tee], settings(), () => false)).toEqual([]);
    expect((await getAllItems())[0].details).toBeUndefined();
    expect(await readDetails([tee, jeans], settings())).toEqual(['tee']);
  });

  it('comes back from a backup', async () => {
    await saveItem(tee);
    reply(answer(seen(1)));
    await readDetails([tee], settings());
    const backup = JSON.parse(JSON.stringify(await exportBackup()));
    await clearAllItems();
    await importBackup(backup);
    expect((await getAllItems())[0].details?.fabric).toBe('cotton jersey');
  });
});
