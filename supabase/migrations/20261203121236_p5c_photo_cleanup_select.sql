-- F&B Hub · Phase 5c · Owners can see (and so delete) photos left behind when expired
-- records are deleted. Postgres only deletes rows the person can also see; a photo whose
-- record is gone is otherwise visible to nobody. Same conditions as the delete policy.
create policy "Owners can view photos of deleted food safety records"
  on storage.objects for select to authenticated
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
