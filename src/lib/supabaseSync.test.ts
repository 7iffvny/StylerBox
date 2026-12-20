import { describe, expect, it } from 'vitest';
import { blobToDataUrl, dataUrlToBlob, friendlyError, normalizeProjectUrl } from './supabaseSync';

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
