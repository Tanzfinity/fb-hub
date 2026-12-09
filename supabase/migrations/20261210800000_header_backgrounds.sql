-- Taventra Hub · Personal Overview header backgrounds (part 2, owner approval 09/12/2026).
--
-- Each person chooses the background behind the greeting on their Overview: one of the
-- nine drawn backgrounds, or a photo of their own. The choice is per person per
-- organisation and only that person can see it. Photos live in the private bucket
-- `header-photos` at {organisation_id}/{user_id}/{uuid}.{jpg|png|webp}; signed URLs only.
-- Demo (anonymous) sessions may pick a drawn background but cannot upload.
-- Deleting a person clears their row, and a people manager may then remove their photos.

create table public.header_backgrounds (
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  background text not null check (background in
    ('aurora', 'tide', 'skyline', 'coast', 'alpine', 'botanical', 'contour', 'geometric', 'classic', 'photo')),
  photo_path text check (photo_path is null or char_length(photo_path) <= 300),
  updated_at timestamptz not null default now(),
  primary key (organisation_id, user_id),
  check ((background = 'photo') = (photo_path is not null))
);
comment on table public.header_backgrounds is
  'Each person''s chosen Overview header background. Visible only to that person; written only by set_header_background().';
create index header_backgrounds_user_idx on public.header_backgrounds (user_id);

alter table public.header_backgrounds enable row level security;
revoke all on public.header_backgrounds from anon, authenticated;
grant select on public.header_backgrounds to authenticated;

create policy "People see their own header background"
  on public.header_backgrounds for select to authenticated
  using (
    user_id = (select auth.uid())
    and organisation_id in (select private.rls_member_orgs())
  );

-- Saves the caller's choice and returns the photo path it replaced (or null), so the
-- app can remove the old file. A photo must already be uploaded to the caller's own
-- folder of this organisation.
create or replace function public.set_header_background(
  p_org uuid, p_background text, p_photo_path text default null)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := (select auth.uid());
  v_path text := nullif(btrim(p_photo_path), '');
  v_prev text;
begin
  if v_user is null then
    raise exception 'Not signed in.' using errcode = '28000';
  end if;
  if p_org is null or not private.is_org_member(p_org) then
    raise exception 'You are not a member of this business.' using errcode = '42501';
  end if;
  if p_background is null or p_background not in
     ('aurora', 'tide', 'skyline', 'coast', 'alpine', 'botanical', 'contour', 'geometric', 'classic', 'photo') then
    raise exception 'That background is not available.' using errcode = '22023';
  end if;
  if (p_background = 'photo') <> (v_path is not null) then
    raise exception 'That background could not be saved.' using errcode = '22023';
  end if;
  if v_path is not null then
    if coalesce(((select auth.jwt()) ->> 'is_anonymous')::boolean, false) then
      raise exception 'Photos cannot be used in the demo.' using errcode = '42501';
    end if;
    if split_part(v_path, '/', 1) <> p_org::text
       or split_part(v_path, '/', 2) <> v_user::text
       or v_path !~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/[0-9a-f-]{36}\.(jpg|jpeg|png|webp)$'
       or not exists (select 1 from storage.objects o where o.bucket_id = 'header-photos' and o.name = v_path) then
      raise exception 'That photo could not be used.' using errcode = '22023';
    end if;
  end if;

  select h.photo_path into v_prev
  from public.header_backgrounds h
  where h.organisation_id = p_org and h.user_id = v_user
  for update;

  insert into public.header_backgrounds (organisation_id, user_id, background, photo_path, updated_at)
  values (p_org, v_user, p_background, v_path, now())
  on conflict (organisation_id, user_id) do update
    set background = excluded.background, photo_path = excluded.photo_path, updated_at = now();

  return case when v_prev is distinct from v_path then v_prev end;
end;
$$;
revoke all on function public.set_header_background(uuid, text, text) from public, anon;
grant execute on function public.set_header_background(uuid, text, text) to authenticated;

-- Deleting a person (memberships.deleted_at set) clears their choice in that business.
create or replace function private.header_background_on_member_delete()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.header_backgrounds
  where organisation_id = new.organisation_id and user_id = new.user_id;
  return new;
end;
$$;
revoke all on function private.header_background_on_member_delete() from public;

create trigger memberships_header_background_cleanup
  after update of deleted_at on public.memberships
  for each row when (old.deleted_at is null and new.deleted_at is not null)
  execute function private.header_background_on_member_delete();

-- True when the folder's person has been deleted from that organisation (used only by
-- the storage delete policy below; storage deletes are rare and one file at a time).
create or replace function private.header_photo_owner_deleted(p_org uuid, p_user text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.memberships m
    where m.organisation_id = p_org and m.user_id = private.try_uuid(p_user)
      and m.deleted_at is not null
  );
$$;
revoke all on function private.header_photo_owner_deleted(uuid, text) from public;
grant execute on function private.header_photo_owner_deleted(uuid, text) to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('header-photos', 'header-photos', false, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

create policy "People upload header photos to their own folder"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'header-photos'
    and (storage.foldername(name))[2] = (select auth.uid())::text
    and private.try_uuid((storage.foldername(name))[1]) in (select private.rls_member_orgs())
    and not coalesce(((select auth.jwt()) ->> 'is_anonymous')::boolean, false)
  );

-- A people manager can see (and so delete) the photos of someone deleted from the
-- business, and nobody else's: Postgres lets a row be deleted only if it can be selected.
create policy "People see their own header photos; managers those of deleted people"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'header-photos'
    and (
      (
        (storage.foldername(name))[2] = (select auth.uid())::text
        and private.try_uuid((storage.foldername(name))[1]) in (select private.rls_member_orgs())
      )
      or (
        private.try_uuid((storage.foldername(name))[1]) in (select private.rls_permission_orgs('people.manage'))
        and private.header_photo_owner_deleted(private.try_uuid((storage.foldername(name))[1]), (storage.foldername(name))[2])
      )
    )
  );

create policy "People delete their own header photos; managers those of deleted people"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'header-photos'
    and (
      (storage.foldername(name))[2] = (select auth.uid())::text
      or (
        private.try_uuid((storage.foldername(name))[1]) in (select private.rls_permission_orgs('people.manage'))
        and private.header_photo_owner_deleted(private.try_uuid((storage.foldername(name))[1]), (storage.foldername(name))[2])
      )
    )
  );
