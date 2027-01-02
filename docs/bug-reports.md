# Report a bug (free setup)

Anyone signed in gets a bug button next to **Add**, and on the crash screen. What they write is
filed as an issue on this repository, and GitHub emails you about it. It needs
[accounts](accounts.md) to be on.

## 1. Database

In Supabase, open **SQL Editor → New query**, paste everything from
[`supabase/schema.sql`](../supabase/schema.sql) and press **Run**. It's safe to run again.

## 2. GitHub token

1. On GitHub, open **Settings → Developer settings → Fine-grained tokens → Generate new token**.
2. Name it `StylerBox bug reports`. Under **Repository access** choose **Only select repositories**
   and pick `StylerBox`.
3. Under **Permissions → Repository permissions**, set **Issues** to **Read and write**. Nothing else.
4. Generate it and copy it. GitHub shows it once.
5. In Supabase, open **Edge Functions → Secrets**, add `GITHUB_TOKEN` with the token as its value,
   and save. It's only ever kept there.

When the token expires, reports stop with "couldn't be sent". Make a new one and replace the secret.

## 3. The function

In Supabase, open **Edge Functions → Deploy a new function → Via Editor**. Name it exactly
`report-bug`, replace the code with
[`supabase/functions/report-bug/index.ts`](../supabase/functions/report-bug/index.ts), and deploy.
Supabase keeps its own copy, so do this again whenever that file changes.

## Good to know

- **Reports are public,** like everything on this repository. Emails are taken out of the text, and
  the form says what's added: screen, app version, window size and browser.
- **Who sent it** is only in your database. Each issue ends with a report number; in the SQL Editor:

  ```sql
  select b.id, u.email, b.created_at from private.bug_reports b join auth.users u on u.id = b.user_id order by b.id desc;
  ```

- **Limit:** 10 reports a day for each account.
- **The email:** GitHub doesn't tell you about issues made with your own token, so
  `.github/workflows/bug-report-notice.yml` adds a comment that does.

## Speed log

**Settings → Speed Log** times how long each tap and letter takes on that device. It's off until
turned on, stays on the device, and **Send speed log** files it here as an issue titled "Speed log".
It holds timings, the number of pieces and device details, never typed text, photos or piece names.
It starts over after each app update. The function needs no change for it.

**Automatic**, in the same place, sends freezes and crashes without being asked: a speed log once a day at most, and up
to three crashes. They're public too, so each person turns it on for themselves. Their titles end in "(automatic)", and
GitHub doesn't email you about those.
