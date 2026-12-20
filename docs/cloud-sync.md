# Cloud sync setup (free, optional)

StylerBox keeps your closet in your browser. That works offline and needs no account, but
clearing the browser or switching phones loses it. Cloud sync keeps a copy in **your own**
free [Supabase](https://supabase.com) project, so the same closet shows up on every device
you sign in on.

- **Free:** the Supabase Free plan is enough (500 MB database, 1 GB file storage). No card needed.
- **Private:** row-level security means only your account can read your closet. Photos go in a private bucket.
- **Optional:** without it, StylerBox works exactly as before.
- **Not synced:** your AI keys and settings stay on each device.

It takes about 10 minutes, once.

## 1. Create the project

1. Sign up or sign in at [supabase.com/dashboard](https://supabase.com/dashboard).
2. **New project**. Any name (e.g. `stylerbox`), pick the region nearest you, and let it
   generate a database password (you won't need it in StylerBox). Plan: **Free**.

## 2. Create the table and photo bucket

1. In the project, open **SQL Editor → New query**.
2. Paste everything from [`supabase/schema.sql`](../supabase/schema.sql) and press **Run**.
   It's safe to run again later.

## 3. Add yourself, and lock the door

StylerBox signs in with a one-time code sent by email (no password).

1. **Authentication → Users → Add user → Create new user.** Enter your email, tick
   **Auto Confirm User**, and leave the password blank or random. Use the same email as your
   Supabase account: the free built-in email service only sends to your project's team members.
2. **Authentication → Sign In / Providers:** turn **off** "Allow new users to sign up".
   Now nobody else can make an account on your project.
3. **Authentication → Emails → Magic Link:** add the code to the email so you can type it in
   the app (handy for the home-screen app on iPhone, where links open in Safari instead). For
   example, add this line to the message body:

   ```html
   <p>Your StylerBox code: <strong>{{ .Token }}</strong></p>
   ```

4. **Authentication → URL Configuration:** set **Site URL** to
   `https://7iffvny.github.io/StylerBox/` so the sign-in link in the email opens StylerBox.

## 4. Connect StylerBox

1. In Supabase, open **Project Settings → API Keys** (or the **Connect** button) and copy:
   - the **Project URL**, like `https://abcd1234.supabase.co`
   - the **publishable key** (`sb_publishable_…`), or the legacy **anon** key (`eyJ…`).
     These are meant to be public. **Never** paste the secret / `service_role` key.
2. In StylerBox, go to **Settings → Cloud Sync**, paste both and press **Connect**.
3. Enter your email, press **Email me a code**, and type the code from the email.

The first sync uploads your closet. On your other devices, do step 4 again and sign in: the
closet downloads, and from then on changes sync on their own a few seconds after you make them.

**Optional:** to skip pasting the URL and key on each device, add them as repository
variables on GitHub (**Settings → Secrets and variables → Actions → Variables**) named
`VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`. The next deploy builds them into the site,
and you only need to sign in.

## How sync behaves

- **Offline first:** everything still saves on the device straight away. Sync runs when you
  open the app, a few seconds after changes, when you come back online, and from **Sync now**.
- **Conflicts:** if the same piece was changed on two devices before they synced, the newer
  change wins. An edit beats a deletion, so a piece you just edited is never lost.
- **Deletions** on one device are deleted on the others too. Your backup files are a safety
  net for mistakes, so backup reminders keep working (they stay quiet while sync is working).
- **Signing out** keeps the closet on that device.

## Free plan notes

- Supabase pauses a free project after about a week with no activity. Using StylerBox keeps it
  awake. If it does pause, StylerBox keeps working on your device and shows a note in
  Settings; press **Restore** in the Supabase dashboard and sync picks up again.
- The built-in email service sends only a few emails an hour, which is plenty for signing in.
