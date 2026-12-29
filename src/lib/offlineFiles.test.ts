import { describe, expect, it } from 'vitest';
import { buildFiles } from './offlineFiles';

describe('buildFiles', () => {
  it("keeps the app's own build files, once each, and nothing from other sites", () => {
    const page = 'https://7iffvny.github.io/StylerBox/';
    const script = `${page}assets/index-Ab12Cd34.js`;
    expect(
      buildFiles([script, script, `${page}icon.svg`, 'https://example.com/assets/other.js', `${page}assets/inter-Ab12Cd34.woff2`], page)
    ).toEqual([script, `${page}assets/inter-Ab12Cd34.woff2`]);
  });
});
