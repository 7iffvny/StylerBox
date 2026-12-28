// Supabase Edge Function: turns the app's "Report a bug" form into a GitHub issue. The GitHub
// token stays here on the server. Setup is in docs/bug-reports.md. The dashboard's copy doesn't
// follow this file: after changing it, paste it there again and press Deploy updates.

const REPO = '7iffvny/StylerBox';
const MAX_TITLE = 120;
const MAX_TEXT = 4000;
const MAX_DETAIL = 300;
/** Splits a mark from what follows it without showing, so GitHub doesn't read it as a mention or a link to an issue. */
const INVISIBLE_BREAK = '\u200b';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-region',
};

type Env = (name: string) => string | undefined;

/**
 * The issue for a report, or null without a title and a description. Issues are public: emails
 * are taken out, and the text can't mention anyone, embed pictures or run as HTML.
 */
export function issueFor(payload: unknown, reportId: unknown): { title: string; body: string } | null {
  const p = (payload ?? {}) as Record<string, unknown>;
  const title = oneLine(p.title, MAX_TITLE);
  const text = typeof p.description === 'string' ? harmless(p.description.trim().slice(0, MAX_TEXT)) : '';
  if (!title || !text) return null;
  const details = [
    ['From', oneLine(p.name, 60)],
    ['Screen', oneLine(p.screen, MAX_DETAIL)],
    ['Error shown', oneLine(p.error, MAX_DETAIL)],
    ['App version', oneLine(p.appVersion, MAX_DETAIL)],
    ['Window', oneLine(p.windowSize, MAX_DETAIL)],
    ['Browser', oneLine(p.userAgent, MAX_DETAIL)],
    ['Report', String(Number(reportId) || '')],
  ].filter(([, value]) => value);
  return {
    title,
    body: `${text}\n\n---\n${details.map(([label, value]) => `${label}: ${value}`).join('\n')}\n\n_Sent from StylerBox's "Report a bug" form._`,
  };
}

function oneLine(value: unknown, limit: number): string {
  return typeof value === 'string' ? harmless(value.replace(/\s+/g, ' ').trim().slice(0, limit)) : '';
}

function harmless(text: string): string {
  return text
    .replace(/[^\s@<>()[\]]+@[^\s@<>()[\]]+\.[a-z]{2,}/gi, '[email removed]')
    .replace(/</g, '&lt;')
    .replace(/!\[/g, '!\\[')
    .replace(/[@#](?=\w)/g, (mark) => mark + INVISIBLE_BREAK);
}

export async function handle(req: Request, env: Env, send: typeof fetch = fetch): Promise<Response> {
  const answer = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return answer({ error: 'Method not allowed' }, 405);
  const payload = await req.json().catch(() => null);
  if (!issueFor(payload, 0)) return answer({ error: 'Add a title and say what happened.' }, 400);
  const token = env('GITHUB_TOKEN');
  if (!token) return answer({ error: "Bug reports aren't set up yet." }, 501);

  // Asked with the sender's own sign-in, so the database decides who they are and whether
  // they've sent too many today. Nobody signed out gets a number.
  const slot = await send(`${env('SUPABASE_URL')}/rest/v1/rpc/start_bug_report`, {
    method: 'POST',
    headers: {
      apikey: req.headers.get('apikey') ?? '',
      Authorization: req.headers.get('authorization') ?? '',
      'Content-Type': 'application/json',
    },
    body: '{}',
  });
  if (slot.status === 429) return answer({ error: "That's a lot of reports for one day. Try again tomorrow." }, 429);
  if (slot.status === 401 || slot.status === 403) return answer({ error: 'Sign in again to report a bug.' }, 401);
  if (!slot.ok) {
    console.error('start_bug_report failed', slot.status, await slot.text());
    return answer({ error: "The report couldn't be sent. Try again later." }, 502);
  }

  const filed = await send(`https://api.github.com/repos/${REPO}/issues`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'Content-Type': 'application/json',
      'User-Agent': 'stylerbox-report-bug',
    },
    body: JSON.stringify({ ...issueFor(payload, await slot.json()), labels: ['bug', 'from-app'] }),
  });
  if (!filed.ok) {
    console.error('GitHub refused the issue', filed.status, await filed.text());
    return answer({ error: "The report couldn't be sent. Try again later." }, 502);
  }
  const issue = await filed.json();
  return answer({ url: issue.html_url, number: issue.number });
}

// Only on Supabase: tests import this file too.
const deno = (globalThis as { Deno?: { serve(h: (r: Request) => Promise<Response>): void; env: { get: Env } } }).Deno;
deno?.serve((req) => handle(req, (name) => deno.env.get(name)));
