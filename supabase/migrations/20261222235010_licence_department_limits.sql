-- Taventra Hub · Licences: only for the people who answer for the property (22/12/2026).
-- Before: anyone with regulatory.view read every property's licences, conditions, history and
-- copies, and anyone with regulatory.licences changed them at every property.
-- Now, with the same permissions and module:
--  * a property's licence: whole-property and all-access people, and that property's management
--    department (private.rls_licence_locations);
--  * a business-wide licence: all-access people and people who cover a whole property;
--  * the named holder still reads their own licence (the row, as before).
-- Conditions, history, links to controls and the stored copies follow the licence.
-- Deleting an unused copy now needs a licence the person can see: with narrower reading, "no licence
-- uses this file" alone would have been true for another property's licence.
-- Previous definitions (policies and functions): 20261213003300_reg_business.
-- Rollback: docs/rollback/2026-12-22-department-home-other-limits.sql.

create function private.reg_licence_place(p_org uuid, p_location uuid)
returns boolean
language sql stable security definer set search_path = '' as $$
  select case when p_location is null then
      exists (select 1 from private.rls_permission_orgs('locations.access_all') o where o = p_org)
      or exists (select 1 from private.rls_whole_property_locations() w where w.organisation_id = p_org)
    else exists (select 1 from private.rls_licence_locations() k
                 where k.organisation_id = p_org and k.location_id = p_location) end;
$$;
revoke all on function private.reg_licence_place(uuid, uuid) from public, anon, authenticated;

alter policy "Regulatory readers and the holder can read" on public.reg_licences using (
  coalesce(organisation_id in (select private.rls_module_orgs('regulatory_intelligence')), false)
  and (
    (coalesce(organisation_id in (select private.rls_permission_orgs('regulatory.view')), false)
     and (coalesce((organisation_id, location_id) in
            (select k.organisation_id, k.location_id from private.rls_licence_locations() k), false)
          or (location_id is null
              and (coalesce(organisation_id in (select private.rls_permission_orgs('locations.access_all')), false)
                   or coalesce(organisation_id in
                        (select w.organisation_id from private.rls_whole_property_locations() w), false)))))
    or coalesce(holder_membership_id in (select m.membership_id from private.rls_my_memberships() m), false)));

alter policy "Regulatory readers can read" on public.reg_licence_conditions using (
  coalesce(organisation_id in (select private.rls_permission_orgs('regulatory.view')), false)
  and coalesce(organisation_id in (select private.rls_module_orgs('regulatory_intelligence')), false)
  and licence_id in (select l.id from public.reg_licences l));
alter policy "Regulatory readers can read" on public.reg_licence_events using (
  coalesce(organisation_id in (select private.rls_permission_orgs('regulatory.view')), false)
  and coalesce(organisation_id in (select private.rls_module_orgs('regulatory_intelligence')), false)
  and licence_id in (select l.id from public.reg_licences l));
alter policy "Regulatory readers can read" on public.reg_control_links using (
  coalesce(organisation_id in (select private.rls_permission_orgs('regulatory.view')), false)
  and coalesce(organisation_id in (select private.rls_module_orgs('regulatory_intelligence')), false)
  and (condition_id is null or condition_id in (select c.id from public.reg_licence_conditions c)));

alter policy "Licence copies: regulatory readers read" on storage.objects using (
  bucket_id = 'regulatory-licences'
  and coalesce(private.try_uuid((storage.foldername(name))[1]) in (select private.rls_module_orgs('regulatory_intelligence')), false)
  and coalesce(private.try_uuid((storage.foldername(name))[1]) in (select private.rls_permission_orgs('regulatory.view')), false)
  and coalesce(private.try_uuid((storage.foldername(name))[2]) in (select l.id from public.reg_licences l), false));
alter policy "Licence copies: licence managers remove unused files" on storage.objects using (
  bucket_id = 'regulatory-licences'
  and coalesce(private.try_uuid((storage.foldername(name))[1]) in (select private.rls_module_orgs('regulatory_intelligence')), false)
  and coalesce(private.try_uuid((storage.foldername(name))[1]) in (select private.rls_permission_orgs('regulatory.licences')), false)
  and coalesce(private.try_uuid((storage.foldername(name))[2]) in (select l.id from public.reg_licences l), false)
  and not exists (select 1 from public.reg_licences l where l.file_path = objects.name));

-- The write functions check the place of the licence as it is, and as it will be.
do $patch$
declare
  r record;
  v_def text;
begin
  for r in select * from (values
    ('public.reg_licence_save(uuid, jsonb)',
     '  if v_location is not null and not exists (select 1 from public.locations',
     '  if not private.reg_licence_place(p_org, v_location)
     or (v_id is not null and not private.reg_licence_place(p_org,
           (select x.location_id from public.reg_licences x where x.id = v_id))) then
    raise exception ''You cannot change licences for this property.'' using errcode = ''42501'';
  end if;
  if v_location is not null and not exists (select 1 from public.locations'),
    ('public.reg_licence_condition_save(uuid, jsonb)',
     '  if v_id is not null and not exists (select 1 from public.reg_licence_conditions',
     '  if not private.reg_licence_place(p_org, (select x.location_id from public.reg_licences x where x.id = v_licence)) then
    raise exception ''You cannot change licences for this property.'' using errcode = ''42501'';
  end if;
  if v_id is not null and not exists (select 1 from public.reg_licence_conditions'),
    ('public.reg_licence_condition_delete(uuid, uuid)',
     '  delete from public.reg_licence_conditions where',
     '  if exists (select 1 from public.reg_licence_conditions c join public.reg_licences x on x.id = c.licence_id
             where c.id = p_condition and c.organisation_id = p_org
               and not private.reg_licence_place(p_org, x.location_id)) then
    raise exception ''You cannot change licences for this property.'' using errcode = ''42501'';
  end if;
  delete from public.reg_licence_conditions where'),
    ('public.reg_condition_link(uuid, uuid, text, uuid, boolean)',
     '  perform private.reg_check_ref(p_org, p_kind, p_ref);',
     '  if not private.reg_licence_place(p_org, (select x.location_id from public.reg_licence_conditions c
       join public.reg_licences x on x.id = c.licence_id where c.id = p_condition)) then
    raise exception ''You cannot change licences for this property.'' using errcode = ''42501'';
  end if;
  perform private.reg_check_ref(p_org, p_kind, p_ref);'),
    ('public.reg_licence_file_set(uuid, uuid, text)',
     '  if p_path is null or p_path !~',
     '  if not private.reg_licence_place(p_org, (select x.location_id from public.reg_licences x where x.id = p_licence)) then
    raise exception ''You cannot change licences for this property.'' using errcode = ''42501'';
  end if;
  if p_path is null or p_path !~')
  ) v(fn, old_text, new_text) loop
    v_def := pg_get_functiondef(r.fn::regprocedure);
    if length(v_def) - length(replace(v_def, r.old_text, '')) <> length(r.old_text) then
      raise exception '%: expected text not found once', r.fn;
    end if;
    execute replace(v_def, r.old_text, r.new_text);
  end loop;
end;
$patch$;
