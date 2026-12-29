-- StylerBox cloud sync: one table and one private photo bucket.
-- Paste this whole file into the Supabase SQL Editor and press Run. Safe to run again.
--
-- Row-level security means every signed-in account can only see and change its own rows
-- and photos. The public "anon"/publishable key alone can read nothing.

-- Each closet record (piece, outfit, diary log, style photo, style save/skip, trip) is one row.
-- Photos are kept in the "photos" bucket instead of in the row.
create table if not exists public.wardrobe_records (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  kind text not null check (kind in ('items', 'outfits', 'diary', 'inspiration', 'styleFeedback', 'trips', 'importFixes', 'styleRules')),
  id text not null check (char_length(id) between 1 and 200),
  -- The record without its photos. Null once the record is deleted.
  data jsonb,
  -- Fingerprint of the full record, so devices can tell what changed.
  hash text not null,
  -- Deleted records stay as a marker so other devices delete them too.
  deleted boolean not null default false,
  -- When the record last changed on the device that sent it.
  modified_at timestamptz not null default now(),
  -- Photo field -> fingerprint of the stored photo.
  photos jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  primary key (user_id, kind, id)
);

-- Projects set up before trips, import fixes and style rules synced allow fewer kinds: widen that.
alter table public.wardrobe_records drop constraint if exists wardrobe_records_kind_check;
alter table public.wardrobe_records add constraint wardrobe_records_kind_check
  check (kind in ('items', 'outfits', 'diary', 'inspiration', 'styleFeedback', 'trips', 'importFixes', 'styleRules'));

alter table public.wardrobe_records enable row level security;

drop policy if exists "Own records: read" on public.wardrobe_records;
create policy "Own records: read" on public.wardrobe_records
  for select to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "Own records: add" on public.wardrobe_records;
create policy "Own records: add" on public.wardrobe_records
  for insert to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists "Own records: change" on public.wardrobe_records;
create policy "Own records: change" on public.wardrobe_records
  for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "Own records: remove" on public.wardrobe_records;
create policy "Own records: remove" on public.wardrobe_records
  for delete to authenticated
  using ((select auth.uid()) = user_id);

-- Nobody signed out can touch the table at all.
revoke all on public.wardrobe_records from anon;
grant select, insert, update, delete on public.wardrobe_records to authenticated;

create or replace function public.wardrobe_records_touch()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists wardrobe_records_touch on public.wardrobe_records;
create trigger wardrobe_records_touch
  before update on public.wardrobe_records
  for each row execute function public.wardrobe_records_touch();

-- Private photo bucket. Each account's photos live in a folder named after its user id.
-- Adding and replacing photos is further down, with each account's space limit.
-- 5 MB per photo is plenty: StylerBox shrinks photos to 900 px before saving them.
insert into storage.buckets (id, name, public, file_size_limit)
values ('photos', 'photos', false, 5242880)
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit;

drop policy if exists "Own photos: read" on storage.objects;
create policy "Own photos: read" on storage.objects
  for select to authenticated
  using (bucket_id = 'photos' and (storage.foldername(name))[1] = (select auth.uid())::text);

drop policy if exists "Own photos: remove" on storage.objects;
create policy "Own photos: remove" on storage.objects
  for delete to authenticated
  using (bucket_id = 'photos' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- Things the app can't reach: Supabase's API doesn't serve this schema.
create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated;

-- Who runs this project. Nobody can read or change this table from the app; the first
-- account (yours, made in the setup guide before sign-ups are turned on) is put in it here.
create table if not exists private.app_owners (
  user_id uuid primary key references auth.users (id) on delete cascade
);
alter table private.app_owners enable row level security;
revoke all on private.app_owners from anon, authenticated;

insert into private.app_owners (user_id)
select id from auth.users
where not exists (select 1 from private.app_owners)
order by created_at
limit 1;

-- Everyone shares the project's free 1 GB, so each account's photos stop at 100 MB. The owner has
-- no limit. It's checked before each photo, so the last one can go a little over.
create or replace function private.has_photo_space()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from private.app_owners a where a.user_id = (select auth.uid()))
    or coalesce((
      select sum((o.metadata ->> 'size')::bigint)
      from storage.objects o
      where o.bucket_id = 'photos' and split_part(o.name, '/', 1) = (select auth.uid())::text
    ), 0) < 100 * 1024 * 1024;
$$;

revoke all on function private.has_photo_space() from public, anon;
grant execute on function private.has_photo_space() to authenticated;

-- The name the app calls, to tell a full account from any other refusal.
create or replace function public.has_photo_space()
returns boolean
language sql
stable
security invoker
set search_path = ''
as $$
  select private.has_photo_space();
$$;

revoke all on function public.has_photo_space() from public, anon;
grant execute on function public.has_photo_space() to authenticated;

-- Replacing a photo counts too, or small photos could be swapped for big ones without end.
drop policy if exists "Own photos: add" on storage.objects;
create policy "Own photos: add" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'photos' and (storage.foldername(name))[1] = (select auth.uid())::text
    and (select private.has_photo_space()));

drop policy if exists "Own photos: change" on storage.objects;
create policy "Own photos: change" on storage.objects
  for update to authenticated
  using (bucket_id = 'photos' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'photos' and (storage.foldername(name))[1] = (select auth.uid())::text
    and (select private.has_photo_space()));

-- The Members list in Settings: everyone with an account, for the owner only. It runs with
-- the database's own rights because emails and sign-ins aren't readable from the app, so the
-- owner check inside it is what keeps the list private: anyone else gets no rows.
create or replace function private.list_members()
returns table (
  id uuid,
  email text,
  joined_at timestamptz,
  last_sign_in_at timestamptz,
  last_change_at timestamptz,
  pieces bigint,
  photo_bytes bigint
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    u.id,
    u.email::text,
    u.created_at,
    u.last_sign_in_at,
    r.last_change_at,
    coalesce(r.pieces, 0),
    coalesce(p.photo_bytes, 0)
  from auth.users u
  left join (
    select w.user_id, max(w.updated_at) as last_change_at,
      count(*) filter (where w.kind = 'items' and not w.deleted) as pieces
    from public.wardrobe_records w
    group by w.user_id
  ) r on r.user_id = u.id
  left join (
    select split_part(o.name, '/', 1) as folder, sum((o.metadata ->> 'size')::bigint)::bigint as photo_bytes
    from storage.objects o
    where o.bucket_id = 'photos'
    group by 1
  ) p on p.folder = u.id::text
  where exists (select 1 from private.app_owners a where a.user_id = (select auth.uid()))
  order by u.created_at desc;
$$;

revoke all on function private.list_members() from public, anon;
grant execute on function private.list_members() to authenticated;

-- The name the app calls. It has no special rights of its own.
create or replace function public.list_members()
returns table (
  id uuid,
  email text,
  joined_at timestamptz,
  last_sign_in_at timestamptz,
  last_change_at timestamptz,
  pieces bigint,
  photo_bytes bigint
)
language sql
stable
security invoker
set search_path = ''
as $$
  select * from private.list_members();
$$;

revoke all on function public.list_members() from public, anon;
grant execute on function public.list_members() to authenticated;

-- "Report a bug" (docs/bug-reports.md): who sent which report, kept private because the GitHub
-- issues are public. It also limits each account to 10 reports a day.
create table if not exists private.bug_reports (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table private.bug_reports enable row level security;
revoke all on private.bug_reports from anon, authenticated;

create or replace function private.start_bug_report()
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  sender constant uuid := auth.uid();
  report_id bigint;
begin
  if sender is null then
    raise exception 'Sign in to report a bug.' using errcode = '42501';
  end if;
  -- One at a time per person, so sending several at once can't get past the limit.
  perform pg_advisory_xact_lock(hashtext('bug_report:' || sender::text));
  if (select count(*) from private.bug_reports b
      where b.user_id = sender and b.created_at > now() - interval '1 day') >= 10 then
    -- PostgREST answers PT429 as "429 Too Many Requests".
    raise exception 'Too many bug reports today.' using errcode = 'PT429';
  end if;
  insert into private.bug_reports (user_id) values (sender) returning id into report_id;
  return report_id;
end;
$$;

revoke all on function private.start_bug_report() from public, anon;
grant execute on function private.start_bug_report() to authenticated;

-- The name the report-bug function calls. It has no special rights of its own.
create or replace function public.start_bug_report()
returns bigint
language sql
security invoker
set search_path = ''
as $$
  select private.start_bug_report();
$$;

revoke all on function public.start_bug_report() from public, anon;
grant execute on function public.start_bug_report() to authenticated;
