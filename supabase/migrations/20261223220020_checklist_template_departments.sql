-- Taventra Hub · A department's checklist is changed by its own people (22/12/2026).
-- Before: anyone with checklists.manage at the property could edit, archive, add a version to, tag or
-- untag any checklist, so a restaurant manager could take the kitchen's opening checks away.
-- Now a checklist that names a department is changed only by people who run that department or cover
-- the whole property (everyone with access to all departments or properties included), and nobody can
-- put a checklist in, or take it out of, a department they do not run. Checklists without a
-- department keep the rule they had.
-- EXCEPTION, on purpose: reading and completing checklists stays as it was for everyone at the
-- property, whatever the department: people cover for each other, and a check nobody may do is worse
-- than one done by a neighbour. Alerts already go by department (20261223200010).
-- Previous definitions: policies 20261222235050_checklist_business_wide_limits,
-- save_checklist_template 20261223200000_checklist_departments.
-- Rollback: docs/rollback/2026-12-22-department-home-security-fixes.sql.

do $p$
declare
  r record;
  c_dept constant text := 'private.can_access_department(%1$sorganisation_id, %1$slocation_id, %1$sdepartment_id)';
  v_extra text;
  v_n int := 0;
begin
  for r in select p.polname, c.relname, pg_get_expr(p.polqual, p.polrelid) as u, pg_get_expr(p.polwithcheck, p.polrelid) as w
           from pg_catalog.pg_policy p join pg_catalog.pg_class c on c.oid = p.polrelid
           where (p.polrelid, p.polname) in (
             ('public.checklist_templates'::regclass, 'Checklist managers can create templates'),
             ('public.checklist_templates'::regclass, 'Checklist managers can update templates'),
             ('public.checklist_template_versions'::regclass, 'Checklist managers can add template versions'),
             ('public.checklist_items'::regclass, 'Checklist managers can add items to new versions'))
  loop
    v_extra := case r.relname
      when 'checklist_templates' then private.rls_rewrite(format(c_dept, ''))
      when 'checklist_template_versions' then
        '(template_id in (select t.id from public.checklist_templates t where '
        || private.rls_rewrite(format(c_dept, 't.')) || '))'
      else
        '(version_id in (select v.id from public.checklist_template_versions v
           join public.checklist_templates t on t.id = v.template_id where '
        || private.rls_rewrite(format(c_dept, 't.')) || '))' end;
    execute format('alter policy %I on public.%I%s%s', r.polname, r.relname,
      case when r.u is not null then format(' using ((%s) and %s)', r.u, v_extra) else '' end,
      case when r.w is not null then format(' with check ((%s) and %s)', r.w, v_extra) else '' end);
    v_n := v_n + 1;
  end loop;
  if v_n <> 4 then
    raise exception 'Expected 4 checklist policies, found %', v_n;
  end if;
end;
$p$;

-- Say why, instead of "Checklist not found." or a bare refusal. The policies are the boundary.
do $p$
declare
  v_def text := pg_get_functiondef('public.save_checklist_template(uuid, uuid, uuid, text, text, text, text, smallint[], time, jsonb, uuid)'::regprocedure);
  c_start constant text := '  if v_template is null then
    insert into public.checklist_templates';
begin
  if (length(v_def) - length(replace(v_def, c_start, ''))) <> length(c_start) then
    raise exception 'public.save_checklist_template has changed: the place for the check was not found once';
  end if;
  execute replace(v_def, c_start, '  if (p_department_id is not null
      and not coalesce(private.can_access_department(p_organisation_id, p_location_id, p_department_id), false))
     or exists (select 1 from public.checklist_templates t
                where t.id = v_template and t.organisation_id = p_organisation_id and t.department_id is not null
                  and not coalesce(private.can_access_department(t.organisation_id, t.location_id, t.department_id), false)) then
    raise exception ''Only the people who run a department, or the whole property, can change its checklists.'' using errcode = ''P0001'';
  end if;

' || c_start);
end;
$p$;
