import { afterEach, describe, expect, it, vi } from 'vitest';
import { PhotoSpaceFullError } from './cloudSync';
import { blobToDataUrl, dataUrlToBlob, friendlyError, normalizeProjectUrl, supabaseRemote } from './supabaseSync';

describe('normalizeProjectUrl', () => {
  it('tidies pasted project URLs', () => {
    expect(normalizeProjectUrl(' https://abcd.supabase.co/ ')).toBe('https://abcd.supabase.co');
    expect(normalizeProjectUrl('abcd.supabase.co')).toBe('https://abcd.supabase.co');
    expect(normalizeProjectUrl('https://abcd.supabase.co/rest/v1')).toBe('https://abcd.supabase.co');
  });

  it('rejects junk and plain http', () => {
    expect(normalizeProjectUrl('not a url at all')).toBeNull();
    expect(normalizeProjectUrl('http://abcd.supabase.co')).toBeNull();
    expect(normalizeProjectUrl('http://localhost:54321')).toBe('http://localhost:54321');
  });
});

describe('photo files', () => {
  it('stores a photo as a real image and reads it back the same', async () => {
    const url = 'data:image/jpeg;base64,/9j/4AAQSkZJRg==';
    const blob = dataUrlToBlob(url);
    expect(blob.type).toBe('image/jpeg');
    expect(blob.size).toBe(10);
    expect(await blobToDataUrl(blob)).toBe(url);
  });

  it('keeps unusual data URLs exactly as text', async () => {
    const url = 'data:image/svg+xml,<svg/>';
    const blob = dataUrlToBlob(url);
    expect(blob.type).toBe('text/plain');
    expect(await blobToDataUrl(blob)).toBe(url);
  });
});

describe('friendlyError', () => {
  it('explains common problems in plain words', () => {
    expect(friendlyError(new TypeError('Failed to fetch'))).toMatch(/offline|paused/);
    expect(friendlyError({ message: 'relation "public.wardrobe_records" does not exist' })).toMatch(/schema.sql/);
    expect(friendlyError({ message: 'Signups not allowed for otp' })).toMatch(/Authentication → Users/);
    expect(friendlyError({ message: 'Token has expired or is invalid' })).toMatch(/expired/);
    expect(friendlyError({ message: 'Something odd' })).toBe('Something odd');
  });
});

it('explains a wrong password', () => {
  expect(friendlyError({ message: 'Invalid login credentials' })).toMatch(/don't match/);
});

describe('friendlyError for members of the site\'s own project', () => {
  afterEach(() => vi.unstubAllEnvs());
  it('never sends them to a Supabase dashboard they do not have', () => {
    vi.stubEnv('VITE_SUPABASE_URL', 'https://example.supabase.co');
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'public-key');
    for (const message of ['Failed to fetch', 'Signups not allowed for otp', 'Invalid login credentials', 'Email not confirmed', 'Bucket not found', 'Error sending confirmation email']) {
      expect(friendlyError({ message })).not.toMatch(/dashboard|SQL|Authentication|Supabase/);
    }
    expect(friendlyError({ message: 'For security purposes, you can only request this after 42 seconds.' })).toMatch(/in 42 seconds/);
  });
});

describe('downloading a photo', () => {
  it("never reuses the browser's copy of a photo that has since been replaced", async () => {
    // A browser that keeps every address it has downloaded, as it may for an hour.
    const kept = new Map<string, Blob>();
    let stored = 'old';
    const supabase = {
      storage: {
        from: () => ({
          download: async (path: string, options?: { cacheNonce?: string }) => {
            const address = `${path}?${options?.cacheNonce ?? ''}`;
            if (!kept.has(address)) kept.set(address, new Blob([stored], { type: 'text/plain' }));
            return { data: kept.get(address), error: null };
          },
        }),
      },
    } as unknown as Parameters<typeof supabaseRemote>[0];
    const remote = supabaseRemote(supabase, 'me');
    expect(await remote.downloadPhoto('items/a/imageDataUrl', 'hash-1')).toBe('old');
    stored = 'sharp';
    expect(await remote.downloadPhoto('items/a/imageDataUrl', 'hash-2')).toBe('sharp');
  });
});

describe('uploading a photo', () => {
  const refusedBy = (hasSpace: boolean | null) =>
    supabaseRemote(
      {
        storage: {
          from: () => ({ upload: async () => ({ error: new Error('new row violates row-level security policy') }) }),
        },
        rpc: async () => ({ data: hasSpace }),
      } as unknown as Parameters<typeof supabaseRemote>[0],
      'me'
    ).uploadPhoto('items/a/imageDataUrl', 'data:image/jpeg;base64,/9j/AAAA');

  it('tells a full account from an upload refused for another reason', async () => {
    await expect(refusedBy(false)).rejects.toBeInstanceOf(PhotoSpaceFullError);
    await expect(refusedBy(true)).rejects.toThrow(/row-level security/);
    // A project whose schema.sql is older has no such check.
    await expect(refusedBy(null)).rejects.toThrow(/row-level security/);
  });
});
