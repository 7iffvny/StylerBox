import { describe, expect, it, vi } from 'vitest';
import { handle, issueFor } from './index';

const env = (name: string) => ({ GITHUB_TOKEN: 'gh-secret', SUPABASE_URL: 'https://db.test' })[name];
const post = (body: unknown) =>
  new Request('https://fn.test/report-bug', {
    method: 'POST',
    headers: { authorization: 'Bearer friend', apikey: 'public-key', 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
const report = { title: 'Photo is cut off', description: 'The sleeve is missing.', screen: 'Wardrobe' };

/** Stands in for the database and GitHub. */
function servers(slot: Response, github = Response.json({ html_url: 'https://github.test/1', number: 1 }, { status: 201 })) {
  return vi.fn(async (url: string | URL | Request, _init?: RequestInit) => (String(url).startsWith('https://db.test') ? slot : github));
}

describe('issueFor', () => {
  it('never puts an email on the public issue, wherever it was typed', () => {
    const issue = issueFor(
      { title: 'Help me@example.com', description: 'Write to first.last+x@mail.example.co.uk please', name: 'me@example.com', error: 'bad row me@example.com' },
      7
    )!;
    expect(JSON.stringify(issue)).not.toMatch(/example/);
    expect(issue.title).toBe('Help [email removed]');
    expect(issue.body).toMatch(/Report: 7/);
  });

  it("can't mention people, link issues, embed pictures or run HTML", () => {
    const { body } = issueFor({ title: 't', description: '@someone fixes #12 ![x](http://a.test/x.png) <img src=x>' }, 1)!;
    expect(body).not.toMatch(/@someone|#12|!\[|<img/);
  });

  it('needs a title and a description', () => {
    expect(issueFor({ title: ' ', description: 'x' }, 1)).toBeNull();
    expect(issueFor({ title: 'x' }, 1)).toBeNull();
    expect(issueFor(null, 1)).toBeNull();
  });
});

describe('handle', () => {
  it('files the issue once the database says who is asking, and keeps the token to itself', async () => {
    const send = servers(Response.json(12));
    const res = await handle(post(report), env, send);
    expect(await res.json()).toEqual({ url: 'https://github.test/1', number: 1 });
    const [slot, github] = send.mock.calls;
    expect((slot[1]!.headers as Record<string, string>).Authorization).toBe('Bearer friend');
    expect(github[0]).toBe('https://api.github.com/repos/7iffvny/StylerBox/issues');
    const sent = JSON.parse(String(github[1]!.body));
    expect(sent).toMatchObject({ title: 'Photo is cut off', labels: ['bug', 'from-app'] });
    expect(sent.body).toMatch(/Screen: Wardrobe\nReport: 12/);
  });

  it('files nothing for someone signed out or over the daily limit', async () => {
    for (const [status, says] of [[401, /Sign in/], [403, /Sign in/], [429, /tomorrow/], [500, /later/]] as const) {
      const send = servers(new Response('{}', { status }));
      const res = await handle(post(report), env, send);
      expect(res.ok).toBe(false);
      expect((await res.json()).error).toMatch(says);
      expect(send).toHaveBeenCalledTimes(1);
    }
  });

  it("says so when it isn't set up, without using up a report", async () => {
    const send = servers(Response.json(1));
    const res = await handle(post(report), () => undefined, send);
    expect(res.status).toBe(501);
    expect(send).not.toHaveBeenCalled();
  });

  it('lets the browser ask first', async () => {
    const res = await handle(new Request('https://fn.test', { method: 'OPTIONS' }), env, servers(Response.json(1)));
    expect(res.status).toBe(200);
    expect(res.headers.get('Access-Control-Allow-Headers')).toMatch(/authorization/);
  });
});
