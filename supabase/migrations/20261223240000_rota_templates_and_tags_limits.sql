-- Taventra Hub · Saved rota templates and staff tags follow the department (22/12/2026).
-- Before: the shifts inside a saved template were limited by department, but the template was not, so any
-- rota manager at the property saw every template's name and could rename or delete another department's.
-- Any rota manager in the business could also change or delete a staff tag, taking it off other teams.
-- Now:
--  * a template is seen by people who plan the whole property, whoever saved it, and people who plan a
--    department that has a shift in it; it is renamed or deleted only when they plan every shift in it;
--  * a tag is changed or deleted by people who plan everybody who wears it (one nobody wears: any rota
--    manager, as before) or cover the whole business. Seeing, adding and giving tags does not change.
-- The helpers run as their owner: the policy on rota_template_shifts reads rota_templates, so a plain
-- sub-query here would refer back to itself.
-- Previous definitions: 20261202170402_rota_planning (templates), 20261203153234_rota_staff_tags (tags).
-- Rollback: docs/rollback/2026-12-22-department-home-rota-templates.sql.

create function private.rls_rota_templates(p_change boolean)
returns setof uuid
language plpgsql stable security definer set search_path = '' as $$
declare
  v_me uuid := (select auth.uid());
begin
  if v_me is null then return; end if;
  return query
  with mine as (
    select t.id, t.created_by, t.organisation_id, t.location_id,
           (t.organisation_id, t.location_id) in (select p.organisation_id, p.location_id from private.rota_property_locations() p) as whole
    from public.rota_templates t
    where (t.organisation_id, t.location_id) in (select m.organisation_id, m.location_id from private.rota_managed_locations() m)
  ), shifts as (
    select s.template_id, count(*) as n,
           count(*) filter (where (s.organisation_id, m.location_id, s.department_id) in (
             select a.organisation_id, a.location_id, a.department_id from private.rls_department_assignments() a)) as own
    from public.rota_template_shifts s join mine m on m.id = s.template_id
    group by s.template_id
  )
  select m.id from mine m left join shifts s on s.template_id = m.id
  where m.whole
     or case when s.n is null then coalesce(m.created_by = v_me, false)
             when p_change then s.own = s.n
             else s.own > 0 or coalesce(m.created_by = v_me, false) end;
end;
$$;
revoke all on function private.rls_rota_templates(boolean) from public, anon;
grant execute on function private.rls_rota_templates(boolean) to authenticated;

create function private.rls_rota_tags_to_change()
returns setof uuid
language plpgsql stable security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null then return; end if;
  return query
  select t.id from public.rota_tags t
  where t.organisation_id in (select private.rls_module_orgs('rota'))
    and t.organisation_id in (select private.rls_permission_orgs('rota.manage'))
    and (t.organisation_id in (select private.rls_whole_business_orgs())
         or not exists (select 1 from public.rota_tag_members g
                        where g.tag_id = t.id
                          and g.membership_id not in (select private.rls_manageable_members('rota.manage'))));
end;
$$;
revoke all on function private.rls_rota_tags_to_change() from public, anon;
grant execute on function private.rls_rota_tags_to_change() to authenticated;

-- Templates: one policy for each kind of access instead of one for all.
do $p$
declare
  v_check text;
begin
  select pg_get_expr(p.polwithcheck, p.polrelid) into strict v_check from pg_catalog.pg_policy p
  where p.polrelid = 'public.rota_templates'::regclass and p.polname = 'Rota managers use templates for their properties';
  execute 'drop policy "Rota managers use templates for their properties" on public.rota_templates';
  execute format('create policy "Rota managers save templates at their properties" on public.rota_templates
    for insert to authenticated with check (%s)', v_check);
end;
$p$;
-- The maker is read from the row: a function that looks in the table cannot see the row being saved.
create policy "Rota managers see templates with their departments" on public.rota_templates
  for select to authenticated using (
    coalesce(id in (select private.rls_rota_templates(false)), false)
    or (coalesce(created_by = (select auth.uid()), false)
        and coalesce((organisation_id, location_id) in (select m.organisation_id, m.location_id from private.rota_managed_locations() m), false)));
create policy "Rota managers rename templates they plan all of" on public.rota_templates
  for update to authenticated
  using (coalesce(id in (select private.rls_rota_templates(true)), false))
  with check (coalesce(id in (select private.rls_rota_templates(true)), false));
create policy "Rota managers delete templates they plan all of" on public.rota_templates
  for delete to authenticated using (coalesce(id in (select private.rls_rota_templates(true)), false));

alter policy "Rota planners change tags" on public.rota_tags
  using (coalesce(id in (select private.rls_rota_tags_to_change()), false))
  with check (coalesce(id in (select private.rls_rota_tags_to_change()), false));
alter policy "Rota planners remove tags" on public.rota_tags
  using (coalesce(id in (select private.rls_rota_tags_to_change()), false));
