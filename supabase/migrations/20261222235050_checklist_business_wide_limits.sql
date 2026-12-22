-- Taventra Hub · A checklist for every property is changed by people who cover every property
-- (22/12/2026). Before: anyone with checklists.manage at one property could change, archive or add
-- a business-wide checklist, or add a version to it.
-- Now that takes access to all properties, or whole-property cover of every property in use, so the
-- general manager of a one-site business carries on as before (private.rls_whole_business_orgs).
-- Checklists for one property have no department and keep their rules.
-- Previous definitions: 20261201190552_p3_daily_operations (set-based since private.rls_rewrite()).
-- Rollback: docs/rollback/2026-12-22-department-home-other-limits.sql.

do $p$
declare
  r record;
  c_wide constant text := '(coalesce(organisation_id in (select private.rls_whole_business_orgs()), false))';
  v_using text;
  v_check text;
begin
  for r in select p.polname, c.relname, pg_get_expr(p.polqual, p.polrelid) as u, pg_get_expr(p.polwithcheck, p.polrelid) as w,
                  case c.relname
                    when 'checklist_templates' then '(location_id is not null or ' || c_wide || ')'
                    when 'checklist_template_versions' then
                      '(template_id in (select t.id from public.checklist_templates t where t.location_id is not null
                         or coalesce(t.organisation_id in (select private.rls_whole_business_orgs()), false)))'
                    else '(version_id in (select v.id from public.checklist_template_versions v
                         join public.checklist_templates t on t.id = v.template_id where t.location_id is not null
                         or coalesce(t.organisation_id in (select private.rls_whole_business_orgs()), false)))' end as extra
           from pg_catalog.pg_policy p join pg_catalog.pg_class c on c.oid = p.polrelid
           where p.polrelid in ('public.checklist_templates'::regclass, 'public.checklist_template_versions'::regclass,
                                'public.checklist_items'::regclass)
             and p.polname in ('Checklist managers can create templates', 'Checklist managers can update templates',
                               'Checklist managers can add template versions', 'Checklist managers can add items to new versions')
  loop
    v_using := case when r.u is not null then format(' using ((%s) and %s)', r.u, r.extra) else '' end;
    v_check := case when r.w is not null then format(' with check ((%s) and %s)', r.w, r.extra) else '' end;
    execute format('alter policy %I on public.%I%s%s', r.polname, r.relname, v_using, v_check);
  end loop;
end;
$p$;
