-- StylerBox cloud sync: one table and one private photo bucket.
-- Paste this whole file into the Supabase SQL Editor and press Run. Safe to run again.
--
-- Row-level security means every signed-in account can only see and change its own rows
-- and photos. The public "anon"/publishable key alone can read nothing.

-- Each closet record (piece, outfit, diary log, style photo, style save/skip, trip) is one row.
-- Photos are kept in the "photos" bucket instead of in the row.
create table if not exists public.wardrobe_records (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  kind text not null check (kind in ('items', 'outfits', 'diary', 'inspiration', 'styleFeedback', 'trips', 'importFixes')),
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

-- Projects set up before trips and import fixes synced allow fewer kinds: widen that.
alter table public.wardrobe_records drop constraint if exists wardrobe_records_kind_check;
alter table public.wardrobe_records add constraint wardrobe_records_kind_check
  check (kind in ('items', 'outfits', 'diary', 'inspiration', 'styleFeedback', 'trips', 'importFixes'));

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
-- 5 MB per photo is plenty: StylerBox shrinks photos to 900 px before saving them.
insert into storage.buckets (id, name, public, file_size_limit)
values ('photos', 'photos', false, 5242880)
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit;

drop policy if exists "Own photos: read" on storage.objects;
create policy "Own photos: read" on storage.objects
  for select to authenticated
  using (bucket_id = 'photos' and (storage.foldername(name))[1] = (select auth.uid())::text);

drop policy if exists "Own photos: add" on storage.objects;
create policy "Own photos: add" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'photos' and (storage.foldername(name))[1] = (select auth.uid())::text);

drop policy if exists "Own photos: change" on storage.objects;
create policy "Own photos: change" on storage.objects
  for update to authenticated
  using (bucket_id = 'photos' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'photos' and (storage.foldername(name))[1] = (select auth.uid())::text);

drop policy if exists "Own photos: remove" on storage.objects;
create policy "Own photos: remove" on storage.objects
  for delete to authenticated
  using (bucket_id = 'photos' and (storage.foldername(name))[1] = (select auth.uid())::text);
