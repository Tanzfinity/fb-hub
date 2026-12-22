-- Taventra Hub · Uploads of allergen spec sheets and supplier documents
--
-- Both rules look up the ingredient or the supplier named in the file's path. Inside that lookup
-- the bare word "name" meant the ingredient's or supplier's own name, not the path, so the lookup
-- never matched and every upload was refused. The path is now written as storage.objects.name.
-- Unchanged: a file goes only into its own ingredient's or supplier's folder in the person's own
-- organisation. Supplier documents now follow the same people as their records do
-- (private.fs_can_manage, 20261223240010): the kitchen, people who cover every property, and any
-- holder of food_safety.manage where there is no kitchen.

drop policy "Allergen managers can upload spec sheets" on storage.objects;
create policy "Allergen managers can upload spec sheets"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'allergen-specs'
    and private.try_uuid((storage.foldername(storage.objects.name))[1]) is not null
    and private.module_member(private.try_uuid((storage.foldername(storage.objects.name))[1]), 'allergens')
    and private.has_permission(private.try_uuid((storage.foldername(storage.objects.name))[1]), 'allergens.manage')
    and exists (select 1 from public.allergen_ingredients i
                where i.id = private.try_uuid((storage.foldername(storage.objects.name))[2])
                  and i.organisation_id = private.try_uuid((storage.foldername(storage.objects.name))[1]))
  );

drop policy "Food safety managers can upload supplier documents" on storage.objects;
create policy "Food safety managers can upload supplier documents"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'supplier-docs'
    and coalesce(private.try_uuid((storage.foldername(storage.objects.name))[1]) in (select private.rls_module_orgs('food_safety')), false)
    and coalesce(private.try_uuid((storage.foldername(storage.objects.name))[1]) in (select private.rls_permission_orgs('food_safety.manage')), false)
    and coalesce(private.try_uuid((storage.foldername(storage.objects.name))[1]) in (
          select private.rls_permission_orgs('locations.access_all')
          union all
          select k.organisation_id from private.rls_department_kind_or_absent_locations('kitchen') k), false)
    and exists (select 1 from public.suppliers s
                where s.id = private.try_uuid((storage.foldername(storage.objects.name))[2])
                  and s.organisation_id = private.try_uuid((storage.foldername(storage.objects.name))[1]))
  );
