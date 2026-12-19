import { afterEach, describe, expect, it, vi } from 'vitest';
import { AILimitError, analyzeGarmentWithAI, analyzeStyleWithAI, styleTipsWithAI, geminiModelsToTry, isAIConfigured } from './ai';
import { DEFAULT_SETTINGS, GEMINI_FREE_MODELS } from './constants';
import { makeItem } from '../test/factories';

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

describe('geminiModelsToTry', () => {
  it('tries the chosen model first, then other free ones', () => {
    const models = geminiModelsToTry('gemini-3.8-flash');
    expect(models[0]).toBe('gemini-3.8-flash');
    expect(models).toHaveLength(3);
    expect(new Set(models).size).toBe(3);
    for (const id of models) expect(GEMINI_FREE_MODELS.map((m) => m.id)).toContain(id);
  });

  it('uses the free default when nothing is chosen', () => {
    expect(geminiModelsToTry('')[0]).toBe(GEMINI_FREE_MODELS[0].id);
  });
});

describe('Gemini calls', () => {
  const settings = { ...DEFAULT_SETTINGS, aiProvider: 'gemini' as const, geminiApiKey: 'key-123456789' };
  const answer = (text: string) =>
    new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text }] } }] }), { status: 200 });

  afterEach(() => vi.unstubAllGlobals());

  it('moves to the next free model when one hits its limit', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response('quota', { status: 429 }))
      .mockResolvedValueOnce(answer('{"name":"Navy Tee","category":"tops","colors":["Navy"]}'));
    vi.stubGlobal('fetch', fetchMock);

    const result = await analyzeGarmentWithAI('data:image/jpeg;base64,AAAA', settings);

    expect(result.name).toBe('Navy Tee');
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(String(fetchMock.mock.calls[1][0])).toContain(GEMINI_FREE_MODELS[1].id);
  });

  it('explains the free limit when every model is used up', async () => {
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => new Response('', { status: 429 })));
    await expect(analyzeGarmentWithAI('data:image/jpeg;base64,AAAA', settings)).rejects.toBeInstanceOf(
      AILimitError
    );
  });
});

describe('analyzeStyleWithAI', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('keeps only valid style cues from the answer', async () => {
    const text = JSON.stringify({
      colors: ['Cream', 'Olive'],
      patterns: ['striped', 'sparkly'],
      silhouettes: ['Wide-Leg'],
      vibes: ['Minimal'],
      keyPieces: ['Blazer', 'Loafers'],
    });
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text }] } }] }))
      )
    );
    const cues = await analyzeStyleWithAI('data:image/jpeg;base64,AAAA', {
      ...DEFAULT_SETTINGS,
      aiProvider: 'gemini',
      geminiApiKey: 'key-123456789',
    });
    expect(cues).toEqual({
      colors: ['Cream', 'Olive'],
      patterns: ['striped'],
      silhouettes: ['wide-leg'],
      vibes: ['minimal'],
      keyPieces: ['blazer', 'loafers'],
    });
  });
});

describe('styleTipsWithAI', () => {
  afterEach(() => vi.unstubAllGlobals());
  const settings = { ...DEFAULT_SETTINGS, aiProvider: 'gemini' as const, geminiApiKey: 'key-123456789' };
  const reply = (text: string) =>
    new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text }] } }] }));

  it('returns up to three tips and sends no photos', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(reply('{"tips":["Tuck the sweater in front.","Roll the cuffs once.","Add a belt.","Extra"]}'));
    vi.stubGlobal('fetch', fetchMock);

    const tips = await styleTipsWithAI([makeItem({ name: 'Cream Knit' })], settings, ['minimal']);

    expect(tips).toEqual(['Tuck the sweater in front.', 'Roll the cuffs once.', 'Add a belt.']);
    const body = String(fetchMock.mock.calls[0][1].body);
    expect(body).toContain('Cream Knit');
    expect(body).toContain('minimal');
    expect(body).not.toContain('inline_data');
  });

  it('fails clearly when no tips come back', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(reply('{"tips":[]}')));
    await expect(styleTipsWithAI([makeItem()], settings)).rejects.toThrow('No tips');
  });
});
