-- F&B Hub · Phase 5c · Optional photo evidence on food safety records.
--
-- A photo can be added to a temperature reading, a delivery check or a cleaning
-- sign-off. Private bucket `food-safety-photos`, path {organisation_id}/{user_id}/{uuid}.jpg:
-- people upload only into their own folder, and a photo can be viewed only by someone
-- who can see the record it belongs to (RLS on the record). Photos need a connection;
-- entries made offline are sent without one.

alter table public.fs_temperature_logs
  add column photo_path text check (photo_path is null or char_length(photo_path) <= 300);
alter table public.fs_deliveries
  add column photo_path text check (photo_path is null or char_length(photo_path) <= 300);
alter table public.fs_cleaning_signoffs
  add column photo_path text check (photo_path is null or char_length(photo_path) <= 300);

grant insert (photo_path) on public.fs_temperature_logs to authenticated;
grant insert (photo_path) on public.fs_deliveries to authenticated;
grant insert (photo_path) on public.fs_cleaning_signoffs to authenticated;

-- The photo must be in the recorder's own folder of this organisation.
create or replace function private.fs_photo_before_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.photo_path := nullif(btrim(new.photo_path), '');
  if new.photo_path is not null and (
       split_part(new.photo_path, '/', 1) <> new.organisation_id::text
       or split_part(new.photo_path, '/', 2) <> coalesce((select auth.uid())::text, '-')
       or new.photo_path !~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/[0-9a-f-]{36}\.(jpg|jpeg|png|webp)$') then
    raise exception 'That photo could not be attached.' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
revoke all on function private.fs_photo_before_insert() from public;

create trigger fs_temperature_logs_photo before insert on public.fs_temperature_logs
  for each row execute function private.fs_photo_before_insert();
create trigger fs_deliveries_photo before insert on public.fs_deliveries
  for each row execute function private.fs_photo_before_insert();
create trigger fs_cleaning_signoffs_photo before insert on public.fs_cleaning_signoffs
  for each row execute function private.fs_photo_before_insert();

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('food-safety-photos', 'food-safety-photos', false, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

create policy "Staff can upload food safety photos to their own folder"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'food-safety-photos'
    and private.try_uuid((storage.foldername(name))[1]) is not null
    and (storage.foldername(name))[2] = (select auth.uid())::text
    and private.module_member(private.try_uuid((storage.foldername(name))[1]), 'food_safety')
    and (private.has_permission(private.try_uuid((storage.foldername(name))[1]), 'food_safety.record')
         or private.has_permission(private.try_uuid((storage.foldername(name))[1]), 'food_safety.manage'))
  );

create policy "People who can see a food safety record can view its photo"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'food-safety-photos'
    and (exists (select 1 from public.fs_temperature_logs r where r.photo_path = storage.objects.name)
         or exists (select 1 from public.fs_deliveries r where r.photo_path = storage.objects.name)
         or exists (select 1 from public.fs_cleaning_signoffs r where r.photo_path = storage.objects.name))
  );

-- Used when expired records are deleted under the organisation's retention setting:
-- only photos that no longer belong to any record can be deleted, so evidence for a
-- record that still exists cannot be removed.
create policy "Owners can delete photos of deleted food safety records"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'food-safety-photos'
    and private.try_uuid((storage.foldername(name))[1]) is not null
    and private.has_permission(private.try_uuid((storage.foldername(name))[1]), 'org.manage')
    and private.has_permission(private.try_uuid((storage.foldername(name))[1]), 'locations.access_all')
    and private.module_member(private.try_uuid((storage.foldername(name))[1]), 'food_safety')
    and not exists (select 1 from public.fs_temperature_logs r where r.photo_path = storage.objects.name)
    and not exists (select 1 from public.fs_deliveries r where r.photo_path = storage.objects.name)
    and not exists (select 1 from public.fs_cleaning_signoffs r where r.photo_path = storage.objects.name)
  );
