import { describe, expect, it } from 'vitest';
import { anfPhotoUrl, isAbercrombie, isAnfImageId } from './anfPhotos';

describe('anfPhotos', () => {
  it('knows the brand however it was typed', () => {
    expect(isAbercrombie('Abercrombie & Fitch')).toBe(true);
    expect(isAbercrombie('abercrombie')).toBe(true);
    expect(isAbercrombie('A&F')).toBe(true);
    expect(isAbercrombie('Uniqlo')).toBe(false);
    expect(isAbercrombie(undefined)).toBe(false);
  });

  it('accepts only whole KIC ids', () => {
    expect(isAnfImageId('KIC_118-5127-00264-336')).toBe(true);
    expect(isAnfImageId('KIC_124-26912-01050-205')).toBe(true);
    // The Relaxed Essential Tee's style number has 4 digits.
    expect(isAnfImageId('KIC_124-8885-0146-100')).toBe(true);
    expect(isAnfImageId('118-293-00264-336')).toBe(false);
    expect(isAnfImageId('KIC_118-5127-00264')).toBe(false);
    expect(isAnfImageId(undefined)).toBe(false);
  });

  it('builds the flat photo address', () => {
    expect(anfPhotoUrl('KIC_118-5127-00264-336')).toBe(
      'https://img.abercrombie.com/is/image/anf/KIC_118-5127-00264-336_prod1?policy=product-extra-large'
    );
  });
});
