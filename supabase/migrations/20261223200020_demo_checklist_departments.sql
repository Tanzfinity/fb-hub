-- Taventra Hub · Showcase demo: the kitchen, bar and reception checklists name their department.
--
-- Fictional data only, and only for future rebuilds: applying this rebuilds nothing. The demo's
-- department managers then see their own checklists in "Needs attention".
-- Builder last changed in 20261222150000_demo_staff_and_guest.sql.
-- Roll back: docs/rollback/2026-12-22-department-home-checklists.sql.

create function private.demo_checklist_departments(p_org uuid, p_a uuid) returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.checklist_templates ct
  set department_id = d.id
  from (values
      ('Kitchen opening checks',      'Kitchen'),
      ('Kitchen closing checks',      'Kitchen'),
      ('Hot holding and cooling log', 'Kitchen'),
      ('Bar opening checks',          'Bar'),
      ('Bar closing checks',          'Bar'),
      ('Reception night audit',       'Reception')) x(checklist, department)
  join public.departments d on d.organisation_id = p_org and d.location_id = p_a
    and d.name = x.department and d.archived_at is null
  where ct.organisation_id = p_org and ct.location_id = p_a and ct.name = x.checklist;
end;
$$;
revoke all on function private.demo_checklist_departments(uuid, uuid) from public, anon, authenticated;

do $$
declare
  v_def text := pg_get_functiondef('private.build_showcase_demo()'::regprocedure);
  v_close text := E'  perform set_config(''request.jwt.claims'', '''', true);\n'
    || E'  update private.showcase_demo set organisation_id = v_org, built_at = now();\n';
begin
  if position('demo checklist departments step skipped' in v_def) > 0 then
    return;
  end if;
  if position(v_close in v_def) = 0 then
    raise exception 'demo builder: the closing sign-out was not found';
  end if;
  v_def := replace(v_def, v_close,
    E'  -- 38. Departments on the kitchen, bar and reception checklists (22/12/2026). If it fails,\n'
    || E'  -- the step is skipped with a warning and the rest of the rebuild carries on.\n'
    || E'  begin\n'
    || E'    perform private.demo_checklist_departments(v_org, v_a);\n'
    || E'  exception when others then\n'
    || E'    raise warning ''demo checklist departments step skipped: %'', sqlerrm;\n'
    || E'  end;\n\n'
    || v_close);
  execute v_def;
end;
$$;
