# Cloud sync setup (free, optional)

StylerBox keeps your closet in your browser. That works offline and needs no account, but
clearing the browser or switching phones loses it. Cloud sync keeps a copy in **your own**
free [Supabase](https://supabase.com) project, so the same closet shows up on every device
you sign in on.

- **Free:** the Supabase Free plan is enough (500 MB database, 1 GB file storage). No card needed.
- **Private:** row-level security means only your account can read your closet. Photos go in a private bucket.
- **Optional:** without it, StylerBox works exactly as before.
- **Synced:** pieces with their photos, outfits, diary, My Style photos and saves, trips, and the fixes you make
  when importing an order (so a store's mistake fixed on one device is fixed on all of them).
- **Not synced:** your AI keys and settings stay on each device.

It takes about 10 minutes, once.

To have everyone who uses the site sign in and sync to one project, see
[accounts setup](accounts.md).

## 1. Create the project

1. Sign up or sign in at [supabase.com/dashboard](https://supabase.com/dashboard).
2. **New project**. Any name (e.g. `stylerbox`), pick the region nearest you, and let it
   generate a database password (you won't need it in StylerBox). Plan: **Free**.

## 2. Create the table and photo bucket

1. In the project, open **SQL Editor → New query**.
2. Paste everything from [`supabase/schema.sql`](../supabase/schema.sql) and press **Run**.
   It's safe to run again later. If you set sync up before trips, import fixes or style rules
   synced (December 2026), run it once more so the table accepts them; until then everything else
   still syncs.

## 3. Add yourself, and lock the door

1. **Authentication → Users → Add user → Create new user.** Enter your email and a password,
   and tick **Auto Confirm User**. This is the password you'll use to sign in to sync, so keep
   it somewhere safe (a password manager is ideal).
2. **Authentication → Sign In / Providers:** turn **off** "Allow new users to sign up".
   Now nobody else can make an account on your project.
3. **Authentication → URL Configuration:** set **Site URL** to
   `https://7iffvny.github.io/StylerBox/`. That's where the optional "Email me a sign-in link"
   email sends you. (Supabase's free email service sends only a few emails an hour, and only to
   your project's team members, so password sign-in is the main way in.)

## 4. Connect StylerBox

1. In Supabase, open **Project Settings → API Keys** (or the **Connect** button) and copy:
   - the **Project URL**, like `https://abcd1234.supabase.co`
   - the **publishable key** (`sb_publishable_…`), or the legacy **anon** key (`eyJ…`).
     These are meant to be public. **Never** paste the secret / `service_role` key.
2. In StylerBox, go to **Settings → Cloud Sync**, paste both and press **Connect**.
3. Enter your email and the password from step 3, and press **Sign in**.

The first sync uploads your closet. On your other devices, do step 4 again and sign in: the
closet downloads, and from then on changes sync on their own a few seconds after you make them.

**Building the project into the site:** adding the URL and key as GitHub repository variables
(`VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`) also makes **everyone** who opens the site sign
in. Follow [accounts setup](accounts.md) first, or people will be stuck at the sign-in screen.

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
