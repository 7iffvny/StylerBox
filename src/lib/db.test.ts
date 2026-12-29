import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  changeItem,
  deleteItem,
  saveItems,
  clearAllDiaryEntries,
  clearAllInspiration,
  clearAllItems,
  clearAllStyleFeedback,
  getAllInspiration,
  getAllStyleFeedback,
  saveInspiration,
  saveStyleFeedback,
  clearAllOutfits,
  exportBackup,
  getAllItems,
  getAllOutfits,
  importBackup,
  loadSettings,
  saveItem,
  saveSettings,
  toLocalDateKey,
  txPromise,
  writeError,
  type BackupPayload,
} from './db';
import { onDataChange } from './dataEvents';
import { DEFAULT_SETTINGS } from './constants';
import { makeFingerprint, makeItem } from '../test/factories';

beforeEach(async () => {
  localStorage.clear();
  await Promise.all([
    clearAllItems(),
    clearAllOutfits(),
    clearAllDiaryEntries(),
    clearAllInspiration(),
    clearAllStyleFeedback(),
  ]);
});

describe('items', () => {
  it('saves items and lists the newest first', async () => {
    const older = makeItem({ createdAt: '2026-01-01T00:00:00.000Z' });
    const newer = makeItem({ createdAt: '2026-06-01T00:00:00.000Z' });
    await saveItem(older);
    await saveItem(newer);

    const ids = (await getAllItems()).map((i) => i.id);
    expect(ids).toEqual([newer.id, older.id]);
  });
});

describe('backup', () => {
  it('round-trips everything through export and import', async () => {
    await saveItem(makeItem());
    const backup = await exportBackup();
    await clearAllItems();

    const counts = await importBackup(backup);

    expect(counts.itemsCount).toBe(1);
    expect(await getAllItems()).toEqual(backup.items);
  });

  it('rejects a file that is not a StylerBox backup', async () => {
    await expect(importBackup({} as BackupPayload)).rejects.toThrow('Invalid backup file format.');
  });

  it('skips broken entries instead of failing the whole import', async () => {
    const good = makeItem();
    const payload = {
      version: 1,
      exportedAt: '',
      items: [good, { id: 'missing-name' }],
      outfits: [{ name: 'no id' }],
    } as unknown as BackupPayload;

    await importBackup(payload);

    expect((await getAllItems()).map((i) => i.id)).toEqual([good.id]);
    expect(await getAllOutfits()).toEqual([]);
  });

  it('adds to what is here, and never removes a piece the backup lacks', async () => {
    const existing = makeItem();
    const incoming = makeItem();
    await saveItem(existing);

    await importBackup({ version: 2, exportedAt: '', items: [incoming], outfits: [] });

    expect((await getAllItems()).map((i) => i.id).sort()).toEqual([existing.id, incoming.id].sort());
  });
});

describe('style board backup', () => {
  const photo = {
    id: 'inspo_1',
    imageDataUrl: 'data:image/jpeg;base64,AAAA',
    thumbnailDataUrl: '',
    fingerprint: makeFingerprint(),
    colors: ['Cream', 'Olive'],
    createdAt: '2026-12-19T00:00:00.000Z',
  };
  const feedback = {
    id: 'a|b',
    verdict: 'skipped' as const,
    colors: ['Red', 'Green'],
    patterns: [],
    createdAt: '2026-12-19T00:00:00.000Z',
  };

  it('includes style photos and saves or skips in backups', async () => {
    await saveInspiration(photo);
    await saveStyleFeedback(feedback);
    const backup = await exportBackup();
    expect(backup.version).toBe(3);
    await Promise.all([clearAllInspiration(), clearAllStyleFeedback()]);

    const counts = await importBackup(backup);

    expect(counts.inspirationCount).toBe(1);
    expect(await getAllInspiration()).toEqual([photo]);
    expect(await getAllStyleFeedback()).toEqual([feedback]);
  });

  it('still imports an older backup with no style board', async () => {
    const item = makeItem();
    const counts = await importBackup({ version: 2, exportedAt: '', items: [item], outfits: [], diary: [] });
    expect(counts.inspirationCount).toBe(0);
    expect((await getAllItems()).map((i) => i.id)).toEqual([item.id]);
    expect(await getAllInspiration()).toEqual([]);
  });

  it('skips broken style photos', async () => {
    await importBackup({
      version: 3,
      exportedAt: '',
      items: [],
      outfits: [],
      inspiration: [{ id: 'no-image' } as never, photo],
    });
    expect((await getAllInspiration()).map((p) => p.id)).toEqual([photo.id]);
  });
});

describe('settings', () => {
  it('falls back to defaults when nothing or junk is stored', () => {
    expect(loadSettings()).toEqual(DEFAULT_SETTINGS);
    localStorage.setItem('stylerbox_settings_v1', '{not json');
    expect(loadSettings()).toEqual(DEFAULT_SETTINGS);
  });

  it('keeps saved values and fills in new defaults', () => {
    saveSettings({ ...DEFAULT_SETTINGS, aiProvider: 'gemini' });
    expect(loadSettings().aiProvider).toBe('gemini');
    expect(loadSettings().duplicateThreshold).toBe(DEFAULT_SETTINGS.duplicateThreshold);
  });

  it('drops the removed Serper key but keeps everything else', () => {
    localStorage.setItem(
      'stylerbox_settings_v1',
      JSON.stringify({ ...DEFAULT_SETTINGS, geminiApiKey: 'my-key', serperApiKey: 'old' })
    );
    const settings = loadSettings();
    expect(settings).not.toHaveProperty('serperApiKey');
    expect(settings.geminiApiKey).toBe('my-key');
  });
});

describe('Gemini model setting', () => {
  it('moves a retired or unknown model to the free default', () => {
    localStorage.setItem(
      'stylerbox_settings_v1',
      JSON.stringify({ ...DEFAULT_SETTINGS, geminiModel: 'gemini-2.0-flash' })
    );
    expect(loadSettings().geminiModel).toBe(DEFAULT_SETTINGS.geminiModel);
  });

  it('keeps a free model that was picked', () => {
    saveSettings({ ...DEFAULT_SETTINGS, geminiModel: 'gemini-3.8-flash' });
    expect(loadSettings().geminiModel).toBe('gemini-3.8-flash');
  });
});

describe('toLocalDateKey', () => {
  it('formats a local date as YYYY-MM-DD', () => {
    expect(toLocalDateKey(new Date(2026, 2, 7))).toBe('2026-03-07');
  });
});

describe('trip backups', () => {
  it('carries trips through export and import', async () => {
    const { upsertTrip, loadTrips } = await import('./trips');
    const { makeDay } = await import('../test/factories');
    upsertTrip({
      id: 'trip_backup',
      destination: 'Rome',
      latitude: 41.9,
      longitude: 12.5,
      startDate: '2027-05-01',
      endDate: '2027-05-01',
      occasion: 'all',
      days: [{ date: '2027-05-01', weather: makeDay({ date: '2027-05-01' }), itemIds: [] }],
      itemIds: [],
      packedIds: [],
      tips: [],
      createdAt: '',
      updatedAt: '',
    });
    const backup = await exportBackup();
    expect(backup.trips?.map((t) => t.id)).toEqual(['trip_backup']);

    localStorage.clear();
    await importBackup(backup);
    expect(loadTrips().map((t) => t.id)).toEqual(['trip_backup']);
  });

  it('leaves trips alone when an old backup has none', async () => {
    const { upsertTrip, loadTrips } = await import('./trips');
    upsertTrip({
      id: 'keep_me', destination: 'Oslo', latitude: 59.9, longitude: 10.7,
      startDate: '2027-05-01', endDate: '2027-05-01', occasion: 'all',
      days: [], itemIds: [], packedIds: [], tips: [], createdAt: '', updatedAt: '',
    });
    await importBackup({ version: 2, exportedAt: '', items: [], outfits: [] });
    expect(loadTrips().map((t) => t.id)).toEqual(['keep_me']);
  });
});

describe('a connection the browser drops', () => {
  it('is opened again for the next read, without reloading the app', async () => {
    const item = makeItem();
    await saveItem(item);
    const transaction = vi.spyOn(IDBDatabase.prototype, 'transaction');
    await getAllItems();
    const db = transaction.mock.contexts[0] as IDBDatabase;
    transaction.mockRestore();
    // What an iPhone does to an app left in the background.
    db.close();
    db.onclose?.(new Event('close'));
    expect((await getAllItems()).map((i) => i.id)).toEqual([item.id]);
  });
});

describe('a write that fails when it commits', () => {
  // The browser accepts the write (the request succeeds), then the commit fails, as it does
  // when storage is full. That used to be reported as saved.
  const putThenFailCommit = (item: ReturnType<typeof makeItem>) =>
    txPromise('items', 'readwrite', (s) => {
      const req = s.put(item);
      req.addEventListener('success', () => s.transaction.abort());
      return req;
    });

  it('is an error, and nothing is saved', async () => {
    await expect(putThenFailCommit(makeItem({ id: 'lost' }))).rejects.toThrow();
    expect((await getAllItems()).map((i) => i.id)).not.toContain('lost');
  });

  it("doesn't tell sync that anything changed", async () => {
    let changes = 0;
    const stop = onDataChange(() => changes++);
    await putThenFailCommit(makeItem()).catch(() => undefined);
    await saveItem(makeItem());
    stop();
    expect(changes).toBe(1);
  });

  it('says plainly when storage is full', () => {
    const full = new DOMException('quota', 'QuotaExceededError');
    expect(writeError(full).message).toMatch(/out of storage/);
    expect(writeError(full).cause).toBe(full);
  });
});

describe('changeItem', () => {
  const photo = (name: string) => `data:image/jpeg;base64,${name}`;

  it('keeps a heart and a wear made while the new photo was loading', async () => {
    const was = makeItem({ id: 'slow', imageDataUrl: photo('old') });
    await saveItem(was);
    await saveItem({ ...was, favorite: true, wearCount: 1, updatedAt: '2030-01-01T00:00:00.000Z' });
    const saved = await changeItem({ ...was, imageDataUrl: photo('store'), photoSource: 'store', updatedAt: '2029-01-01T00:00:00.000Z' }, was);
    const [now] = (await getAllItems()).filter((i) => i.id === 'slow');
    expect(now).toMatchObject({ favorite: true, wearCount: 1, imageDataUrl: photo('store'), photoSource: 'store', updatedAt: '2030-01-01T00:00:00.000Z' });
    expect(saved).toEqual(now);
  });

  it('does not bring back a piece deleted meanwhile', async () => {
    const was = makeItem({ id: 'gone' });
    await saveItem(was);
    await deleteItem('gone');
    expect(await changeItem({ ...was, name: 'New name' }, was)).toBeNull();
    expect((await getAllItems()).some((i) => i.id === 'gone')).toBe(false);
  });

  it('leaves a photo picked meanwhile alone, unless the change is a photo she picked', async () => {
    const was = makeItem({ id: 'pick', imageDataUrl: photo('old') });
    await saveItem({ ...was, imageDataUrl: photo('hers') });
    expect((await changeItem({ ...was, imageDataUrl: photo('trimmed'), name: 'Tidy' }, was))).toMatchObject({ imageDataUrl: photo('hers'), name: 'Tidy' });
    expect((await changeItem({ ...was, imageDataUrl: photo('form') }, was, true))?.imageDataUrl).toBe(photo('form'));
  });

  it('takes away what the change takes away', async () => {
    const was = makeItem({ id: 'less', originalImageDataUrl: photo('first') });
    await saveItem(was);
    expect((await changeItem({ ...was, originalImageDataUrl: undefined }, was))?.originalImageDataUrl).toBeUndefined();
  });

  it('saves several pieces at once', async () => {
    await saveItems([makeItem({ id: 'a1' }), makeItem({ id: 'a2' })]);
    expect((await getAllItems()).filter((i) => ['a1', 'a2'].includes(i.id))).toHaveLength(2);
  });
});
