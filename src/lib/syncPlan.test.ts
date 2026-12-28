import { describe, expect, it } from 'vitest';
import {
  hashRecord,
  modifiedAt,
  planSync,
  splitPhotos,
  stableStringify,
  type Ledger,
  type LocalMeta,
  type RemoteMeta,
} from './syncPlan';

const local = (id: string, hash: string, modified = '2026-01-01'): LocalMeta => ({
  kind: 'items',
  id,
  hash,
  modifiedAt: modified,
});
const remote = (id: string, hash: string, extra: Partial<RemoteMeta> = {}): RemoteMeta => ({
  kind: 'items',
  id,
  hash,
  deleted: false,
  modifiedAt: '2026-01-01',
  photos: {},
  ...extra,
});
const plan = (l: LocalMeta[], r: RemoteMeta[], ledger: Ledger = {}) =>
  planSync(l, r, ledger).map((a) => `${a.type} ${a.id}`);

describe('stableStringify and hashing', () => {
  it('ignores key order and undefined fields', async () => {
    expect(stableStringify({ b: 1, a: [1, { d: 2, c: 3 }], u: undefined })).toBe('{"a":[1,{"c":3,"d":2}],"b":1}');
    expect(await hashRecord({ id: 'x', a: 1, b: 2 })).toBe(await hashRecord({ b: 2, id: 'x', a: 1 }));
    expect(await hashRecord({ id: 'x', a: 1 })).not.toBe(await hashRecord({ id: 'x', a: 2 }));
  });
});

describe('splitPhotos', () => {
  it('moves item photos out of the row', () => {
    const { data, photos } = splitPhotos('items', {
      id: 'a',
      name: 'Tee',
      imageDataUrl: 'data:image/jpeg;base64,AAA',
      thumbnailDataUrl: '',
    });
    expect(data).toEqual({ id: 'a', name: 'Tee', imageDataUrl: '', thumbnailDataUrl: '' });
    expect(photos).toEqual({ imageDataUrl: 'data:image/jpeg;base64,AAA' });
  });

  it('syncs the original photo kept after a background clean as a photo too', () => {
    const { data, photos } = splitPhotos('items', {
      id: 'a',
      imageDataUrl: 'data:image/jpeg;base64,CLEAN',
      thumbnailDataUrl: 'data:image/jpeg;base64,THUMB',
      originalImageDataUrl: 'data:image/jpeg;base64,ORIG',
    });
    expect(data.originalImageDataUrl).toBe('');
    expect(photos.originalImageDataUrl).toBe('data:image/jpeg;base64,ORIG');
  });

  it('leaves records without photos alone', () => {
    const rec = { id: 'o', name: 'Look', itemIds: ['a'] };
    expect(splitPhotos('outfits', rec)).toEqual({ data: rec, photos: {} });
  });
});

it('modifiedAt prefers updatedAt, then createdAt', () => {
  expect(modifiedAt({ id: 'a', updatedAt: 'u', createdAt: 'c' })).toBe('u');
  expect(modifiedAt({ id: 'a', createdAt: 'c' })).toBe('c');
  expect(modifiedAt({ id: 'a' })).toBe('1970-01-01T00:00:00.000Z');
});

describe('planSync', () => {
  it('first sync from a full device pushes everything', () => {
    expect(plan([local('a', 'h1'), local('b', 'h2')], [])).toEqual(['push a', 'push b']);
  });

  it('first sync on a new device pulls everything', () => {
    expect(plan([], [remote('a', 'h1')])).toEqual(['pull a']);
  });

  it('remembers records that already match on both sides', () => {
    expect(plan([local('a', 'h1')], [remote('a', 'h1')])).toEqual(['remember a']);
  });

  it('does nothing when nothing changed', () => {
    expect(plan([local('a', 'L')], [remote('a', 'R')], { 'items:a': { local: 'L', remote: 'R' } })).toEqual([]);
  });

  it('pushes a local edit and pulls a cloud edit', () => {
    const ledger = { 'items:a': { local: 'L', remote: 'R' }, 'items:b': { local: 'L', remote: 'R' } };
    expect(plan([local('a', 'L2'), local('b', 'L')], [remote('a', 'R'), remote('b', 'R2')], ledger)).toEqual([
      'push a',
      'pull b',
    ]);
  });

  it('settles an edit on both sides by the newer change', () => {
    const ledger = { 'items:a': { local: 'L', remote: 'R' } };
    expect(plan([local('a', 'L2', '2026-03-01')], [remote('a', 'R2', { modifiedAt: '2026-02-01' })], ledger)).toEqual([
      'push a',
    ]);
    expect(plan([local('a', 'L2', '2026-01-15')], [remote('a', 'R2', { modifiedAt: '2026-02-01' })], ledger)).toEqual([
      'pull a',
    ]);
  });

  it('sends a local deletion to the cloud', () => {
    expect(plan([], [remote('a', 'R')], { 'items:a': { local: 'L', remote: 'R' } })).toEqual(['pushDelete a']);
  });

  it('applies a cloud deletion here', () => {
    expect(
      plan([local('a', 'L')], [remote('a', 'deleted', { deleted: true })], { 'items:a': { local: 'L', remote: 'R' } })
    ).toEqual(['deleteLocal a']);
  });

  it('an edit beats a deletion on the other side', () => {
    const ledger = { 'items:a': { local: 'L', remote: 'R' } };
    expect(plan([local('a', 'L2')], [remote('a', 'deleted', { deleted: true })], ledger)).toEqual(['push a']);
    expect(plan([], [remote('a', 'R2')], ledger)).toEqual(['pull a']);
  });

  it('forgets records gone on both sides', () => {
    expect(plan([], [remote('a', 'deleted', { deleted: true })], { 'items:a': { local: 'L', remote: 'R' } })).toEqual([
      'forget a',
    ]);
    expect(plan([], [remote('a', 'deleted', { deleted: true })])).toEqual([]);
  });

  it('keeps kinds apart, even with the same id', () => {
    const actions = planSync(
      [{ kind: 'outfits', id: 'x', hash: 'h', modifiedAt: '' }],
      [{ ...remote('x', 'h'), kind: 'diary' }],
      {}
    );
    expect(actions.map((a) => `${a.type} ${a.kind}`).sort()).toEqual(['pull diary', 'push outfits']);
  });
});

describe('modifiedAt', () => {
  it('reads a date kept as a number, so the newest import fix wins', () => {
    const at = Date.UTC(2026, 11, 27);
    expect(modifiedAt({ id: 'f', updatedAt: at })).toBe('2026-12-27T00:00:00.000Z');
  });
});
