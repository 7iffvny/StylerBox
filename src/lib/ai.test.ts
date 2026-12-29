import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { geminiFirstAnswer, AILimitError, OPENAI_TIMEOUT_MS, analyzeGarmentWithAI, checkDuplicateWithAI, geminiGenerate, toAppColor, analyzeStyleWithAI, styleTipsWithAI, geminiModelsToTry, isAIConfigured, toPattern } from './ai';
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

  it('moves on when a model is busy or closed to new keys, and keeps the key out of the URL', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response('busy', { status: 503 }))
      .mockResolvedValueOnce(new Response('not for new users', { status: 404 }))
      .mockResolvedValueOnce(answer('{"name":"Olive Tee","category":"tops"}'));
    vi.stubGlobal('fetch', fetchMock);

    const result = await analyzeGarmentWithAI('data:image/jpeg;base64,AAAA', settings);

    expect(result.name).toBe('Olive Tee');
    expect(fetchMock).toHaveBeenCalledTimes(3);
    for (const [url, init] of fetchMock.mock.calls) {
      expect(String(url)).not.toContain('key-123456789');
      expect((init as RequestInit).headers).toMatchObject({ 'x-goog-api-key': 'key-123456789' });
    }
  });

  it('moves on when a model hangs past the time limit', async () => {
    const fetchMock = vi
      .fn()
      .mockRejectedValueOnce(new DOMException('timed out', 'TimeoutError'))
      .mockResolvedValueOnce(answer('{"name":"Black Blazer","category":"outerwear"}'));
    vi.stubGlobal('fetch', fetchMock);

    const result = await analyzeGarmentWithAI('data:image/jpeg;base64,AAAA', settings);
    expect(result.name).toBe('Black Blazer');
  });

  it('says Gemini is busy when every model is overloaded', async () => {
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => new Response('', { status: 503 })));
    await expect(analyzeGarmentWithAI('data:image/jpeg;base64,AAAA', settings)).rejects.toThrow(/busy/);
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

describe('toAppColor', () => {
  it('maps AI colour words onto the app colour list', () => {
    expect(toAppColor('navy')).toBe('Navy');
    expect(toAppColor('Turquoise')).toBe('Light Blue');
    expect(toAppColor('Dark Olive')).toBe('Olive');
    expect(toAppColor('light blue')).toBe('Light Blue');
    expect(toAppColor('Heather Grey')).toBe('Gray');
    expect(toAppColor('sparkle')).toBeNull();
  });
});

describe('AI reads of real photos', () => {
  afterEach(() => vi.unstubAllGlobals());
  const settings = { ...DEFAULT_SETTINGS, aiProvider: 'gemini' as const, geminiApiKey: 'key-123456789' };
  const reply = (text: string) =>
    new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text }] } }] }));

  it('tells the AI which piece to describe when the store already named it', async () => {
    const fetchMock = vi.fn().mockResolvedValue(reply('{"name":"Cargo Shorts","category":"bottoms","colors":["Khaki"]}'));
    vi.stubGlobal('fetch', fetchMock);
    const result = await analyzeGarmentWithAI('data:image/jpeg;base64,AAAA', settings, 'Cargo Shorts, color 57 OLIVE');
    const prompt = JSON.parse(String(fetchMock.mock.calls[0][1].body)).contents[0].parts[0].text;
    expect(prompt).toContain('"Cargo Shorts, color 57 OLIVE"');
    expect(prompt).toContain('describe ONLY that item');
    expect(result.colors).toEqual(['Tan']);
  });

  it('keeps animal print and drops bag colours it cannot place', async () => {
    const text = JSON.stringify({
      colors: ['Turquoise', 'Leopard', 'Brown'],
      patterns: ['animal', 'solid'],
      silhouettes: [],
      vibes: [],
      keyPieces: [],
    });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(reply(text)));
    const cues = await analyzeStyleWithAI('data:image/jpeg;base64,AAAA', settings);
    expect(cues.colors).toEqual(['Light Blue', 'Brown']);
    expect(cues.patterns).toEqual(['animal', 'solid']);
  });

  it('understands polka dots and colorblock however the model spells them', async () => {
    const text = JSON.stringify({
      colors: ['Navy'],
      patterns: ['Polka Dots', 'color-block', 'polka-dot', 'sequins'],
      silhouettes: [],
      vibes: [],
      keyPieces: [],
    });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(reply(text)));
    const cues = await analyzeStyleWithAI('data:image/jpeg;base64,AAAA', settings);
    expect(cues.patterns).toEqual(['polka-dot', 'colorblock']);
  });

  it('joins search answers that come back in several parts', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: '[{"a"' }, { text: ':1}]' }] } }] }))
      )
    );
    expect(await geminiGenerate(settings, { contents: [] })).toBe('[{"a":1}]');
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

describe('toPattern', () => {
  it('maps common words to app patterns', () => {
    expect(toPattern('polka-dot')).toBe('polka-dot');
    expect(toPattern('Polka dot')).toBe('polka-dot');
    expect(toPattern('dots')).toBe('polka-dot');
    expect(toPattern('Colour Block')).toBe('colorblock');
    expect(toPattern('colorblocked')).toBe('colorblock');
    expect(toPattern('Leopard print')).toBe('animal');
    expect(toPattern('stripes')).toBe('striped');
    expect(toPattern('sequins')).toBeUndefined();
    expect(toPattern(3)).toBeUndefined();
  });
});

describe('OpenAI calls', () => {
  afterEach(() => vi.unstubAllGlobals());
  const settings = { ...DEFAULT_SETTINGS, aiProvider: 'openai' as const, openaiApiKey: 'sk-test-123456789' };

  it('give up after a while instead of spinning forever', async () => {
    // A request that hangs: it only ends when the call's own time limit aborts it. With no time
    // limit there is no signal, and it would hang for good (here: the test times out).
    const fetchMock = vi.fn().mockImplementation(
      (_url: string, init: RequestInit) =>
        new Promise((_resolve, reject) => {
          if (init.signal) reject(new DOMException('timed out', 'TimeoutError'));
        })
    );
    vi.stubGlobal('fetch', fetchMock);
    const call = styleTipsWithAI([makeItem()], settings);
    await expect(call).rejects.toThrow(/took too long/);
    const init = fetchMock.mock.calls[0][1] as RequestInit;
    expect(init.signal).toBeInstanceOf(AbortSignal);
    expect(OPENAI_TIMEOUT_MS).toBeLessThanOrEqual(60_000);
  });
});


describe('geminiFirstAnswer', () => {
  const settings = { ...DEFAULT_SETTINGS, aiProvider: 'gemini' as const, geminiApiKey: 'test-key-not-real' };
  const waits = { stepMs: 5_000, backupAfterMs: 20_000, giveUpMs: 40_000 };
  const good = (text: string) => ({ ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text }] } }] }) });
  const down = (status: number) => ({ ok: false, status, text: async () => '' });
  /** What each model does; a model that isn't listed hangs until it's called off. */
  const stub = (models: Record<string, unknown>) => {
    const asked: string[] = [];
    const calledOff: string[] = [];
    vi.stubGlobal('fetch', (url: string, init: { signal: AbortSignal }) => {
      const model = /models\/([^:]+)/.exec(url)![1];
      asked.push(model);
      if (models[model]) return Promise.resolve(models[model]);
      return new Promise((_, reject) =>
        init.signal.addEventListener('abort', () => {
          calledOff.push(model);
          reject(new DOMException('off', 'AbortError'));
        })
      );
    });
    return { asked, calledOff };
  };
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('asks only the smartest model when it answers', async () => {
    const { asked } = stub({ smart: good('A') });
    expect(await geminiFirstAnswer(settings, {}, ['smart', 'second'], waits)).toBe('A');
    expect(asked).toEqual(['smart']);
  });

  it('moves on at once from a busy model, and to the backup when all are', async () => {
    const backup = GEMINI_FREE_MODELS[0].id;
    const { asked } = stub({ smart: down(503), second: down(429), [backup]: good('B') });
    expect(await geminiFirstAnswer(settings, {}, ['smart', 'second'], waits)).toBe('B');
    expect(asked).toEqual(['smart', 'second', backup]);
  });

  it('does not wait out a model that hangs, and calls it off', async () => {
    const { asked, calledOff } = stub({ second: good('C') });
    const answer = geminiFirstAnswer(settings, {}, ['smart', 'second'], waits);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(await answer).toBe('C');
    expect(asked).toEqual(['smart', 'second']);
    expect(calledOff).toEqual(['smart']);
  });

  it('gives up when everything hangs, and says so when the free limit is used up', async () => {
    stub({});
    const hung = expect(geminiFirstAnswer(settings, {}, ['smart'], waits)).rejects.toThrow('too long');
    await vi.advanceTimersByTimeAsync(40_000);
    await hung;
    stub(Object.fromEntries(['smart', ...GEMINI_FREE_MODELS.map((m) => m.id)].map((m) => [m, down(429)])));
    await expect(geminiFirstAnswer(settings, {}, ['smart'], waits)).rejects.toBeInstanceOf(AILimitError);
  });
});

describe('checkDuplicateWithAI', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('tells the AI about every piece, not just the first 40', async () => {
    const closet = Array.from({ length: 134 }, (_, i) => makeItem({ name: `Piece number ${i + 1}` }));
    const sent = vi.fn(async (_url: string, _init: { body: string }) => ({
      ok: true,
      json: async () => ({ candidates: [{ content: { parts: [{ text: '{"verdict":"no","confidence":90}' }] } }] }),
    }));
    vi.stubGlobal('fetch', sent);
    await checkDuplicateWithAI(null, 'utility jacket', [], closet, {
      ...DEFAULT_SETTINGS,
      aiProvider: 'gemini',
      geminiApiKey: 'abc123456789',
    });
    const body = sent.mock.calls[0][1].body;
    expect(body).toContain('Compare in this order: brand, type of clothing, color');
    for (const piece of closet) expect(body).toContain(`${piece.name}\\"`);
  });
});
