import { describe, expect, it } from 'vitest';
import { isAIConfigured } from './ai';
import { DEFAULT_SETTINGS } from './constants';

describe('isAIConfigured', () => {
  it('is off by default', () => {
    expect(isAIConfigured(DEFAULT_SETTINGS)).toBe(false);
  });

  it('needs a key for the chosen provider', () => {
    expect(isAIConfigured({ ...DEFAULT_SETTINGS, aiProvider: 'gemini' })).toBe(false);
    expect(
      isAIConfigured({ ...DEFAULT_SETTINGS, aiProvider: 'gemini', geminiApiKey: 'abc123456789' })
    ).toBe(true);
    expect(
      isAIConfigured({ ...DEFAULT_SETTINGS, aiProvider: 'openai', geminiApiKey: 'abc123456789' })
    ).toBe(false);
  });
});
