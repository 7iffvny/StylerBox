# Accounts setup (free)

With this on, everyone who opens StylerBox signs in first. All the closets are kept in one
Supabase project (yours), and each person only ever sees their own. You get a **Members** list
in Settings: email, join date, last active, pieces and photo space.

Nothing changes on the live site until the last step, so do them in order.

## 1. Set up the project

Do steps 1 to 3 of [the cloud sync guide](cloud-sync.md) if you haven't. If you already use cloud
sync, keep the same project: your closet stays where it is.

Then open **SQL Editor → New query**, paste everything from
[`supabase/schema.sql`](../supabase/schema.sql) and press **Run**. It's safe to run again. It adds
the Members list and makes the project's **oldest account** the owner, so your own account has
to exist before anyone else's.

## 2. Send the codes from Gmail

Supabase's own email only reaches your project's team, so connect a Gmail account. People see its
address, so a new one made for StylerBox is best.

1. In that Google account, turn on **2-Step Verification**, then make an
   [app password](https://myaccount.google.com/apppasswords).
2. In Supabase, open **Authentication → Emails → SMTP Settings**, turn on custom SMTP (newer free
   projects can't edit the email templates until this is on) and enter:
   - Sender email and username: the Gmail address. Sender name: `StylerBox`.
   - Host: `smtp.gmail.com`. Port: `465`.
   - Password: the app password (only ever here, never in the code or on GitHub).
3. In **Authentication → Emails → Templates**, change both **Confirm sign up** and **Magic link or OTP** to:

   ```html
   <p>Your StylerBox code is <strong>{{ .Token }}</strong></p>
   <p>If you didn't ask for it, you can ignore this email.</p>
   ```

   Both are needed: new people get the first, everyone else the second.

## 3. Let people sign up

**Authentication → Sign In / Providers:** turn **on** "Allow new users to sign up".

Make sure **Confirm email** is on, and keep it on. Without it, someone could make an account with
another person's email address.

## 4. Turn it on for the site

1. On GitHub: **Settings → Secrets and variables → Actions → Variables**, and add:
   - `VITE_SUPABASE_URL`: the Project URL
   - `VITE_SUPABASE_ANON_KEY`: the publishable (anon) key. **Never** the secret / `service_role` key.
2. **Actions → Deploy StylerBox to GitHub Pages → Run workflow.**

Sign in with the email of your existing Supabase account. If codes aren't arriving yet,
**I have a password** works too.

To turn accounts off again, delete the two variables and run the workflow again.

## Good to know

- **People who already use StylerBox:** the closet on their device goes into the account they make.
- **Sharing a device:** each account has its own closet and settings on it. Signing out leaves
  them on the device for next time.
- **Offline:** once signed in, StylerBox opens and works without a connection.
- **Space:** everyone shares the free 1 GB for photos and 500 MB for the rest. The Members list
  shows how much is used and by whom.
  Each person's photos stop at 100 MB, except yours. To change it, edit `has_photo_space` in
  `supabase/schema.sql` and run the file again.
- **Privacy:** other members can't see anyone's closet or email. You, running the project, could
  open anything in the Supabase dashboard; the sign-in screen tells people so.
- **Anyone with the link can sign up,** strangers and bots included, and they share the same
  space. Check the Members list now and then.
- **Stopping new people:** turn "Allow new users to sign up" off. Everyone who has an account keeps it.
- **Removing someone:** delete their folder in **Storage → photos** (it's named after their user
  ID), then the person in **Authentication → Users**.
  In that order: Supabase won't delete someone who still has photos. This deletes their cloud closet for good.
- **Email limits:** Supabase sends at most 30 codes an hour to start with (change it under
  **Authentication → Rate Limits**), and one a minute to each person. Gmail allows about 500 a day.
