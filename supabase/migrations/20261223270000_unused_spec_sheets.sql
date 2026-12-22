-- Taventra Hub · Delete allergen spec sheets that are no longer used
--
-- There was no delete rule for the allergen-specs bucket, so removing or replacing a sheet left
-- its file behind for good. Allergen managers can now delete a file in their own organisation's
-- folder once no ingredient refers to it, as supplier documents already work. A sheet in use
-- cannot be deleted. Approvals keep no link to a sheet, so no approved record changes.

create policy "Allergen managers can delete unused spec sheets"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'allergen-specs'
    and coalesce(private.try_uuid((storage.foldername(storage.objects.name))[1]) in (select private.rls_module_orgs('allergens')), false)
    and coalesce(private.try_uuid((storage.foldername(storage.objects.name))[1]) in (select private.rls_permission_orgs('allergens.manage')), false)
    and not exists (select 1 from public.allergen_ingredients i where i.spec_path = storage.objects.name)
  );
