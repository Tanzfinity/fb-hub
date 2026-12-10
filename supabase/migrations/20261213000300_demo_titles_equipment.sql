-- Oakmere showcase demo: no "Server" anywhere, and fridges that existed before this week
-- (owner request 10/12/2026, after checking the owner Overview).
--
-- 1. Waiter and Waitress from the start. Step 28 renamed "Server" job titles after the rota had
--    been built, so 207 shifts and 5 regular shifts still said "Server" (the rota, Who's working
--    today). The builder now gives each person their Waiter or Waitress title before anything is
--    created from it, so shifts, regular shifts and timesheets carry it too. The two open wedding
--    shifts and the first-aid incident text say "Waiter" instead.
-- 2. Equipment dates. The builder adds the fridges and freezers on the day of the rebuild, so the
--    Operational Health score (which only counts days after a piece of equipment was added) showed
--    "No data" for food safety even with a week of readings. A new step 29 dates the demo's
--    equipment 90 days back. Only the showcase demo is touched.
-- Nothing here rebuilds the demo: the owner asks for rebuilds.

create or replace function private.demo_waiting_title(p_full_name text)
returns text
language sql
immutable
set search_path = ''
as $$
  -- Fictional demo first names given the "Waitress" title (the same list as step 28).
  select case when split_part(p_full_name, ' ', 1) = any (array['Amelia','Priya','Sophie','Grace','Chloe','Isla',
    'Emily','Aisha','Hannah','Zara','Megan','Leah','Fatima','Ellie','Niamh','Lucy','Maya','Freya','Ruby','Katie',
    'Jessica','Olivia','Holly','Abigail','Laura','Bethany','Charlotte','Rosie','Anna','Imogen','Lily','Eleanor',
    'Molly','Alice','Erin'])
    then 'Waitress' else 'Waiter' end;
$$;

revoke all on function private.demo_waiting_title(text) from public, anon, authenticated;

do $$
declare
  v_def text := pg_get_functiondef('private.build_showcase_demo()'::regprocedure);
  v_assign text := E'  insert into public.employee_assignments (organisation_id, membership_id, location_id, department_id, job_title, is_primary)\n'
    || E'  select v_org, membership_id, location_id, department_id, title, true from demo_people;\n';
  v_wedding text := E'30, ''Server'', ''Wedding party of 120''';
  v_incident text := E'''Server cut a finger on a broken glass''';
  v_close text := E'  perform set_config(''request.jwt.claims'', '''', true);\n'
    || E'  update private.showcase_demo set organisation_id = v_org, built_at = now();\n';
begin
  if position('demo equipment dates step skipped' in v_def) > 0 then
    return;
  end if;
  if position(v_assign in v_def) = 0 or position(v_wedding in v_def) = 0
     or position(v_incident in v_def) = 0 or position(v_close in v_def) = 0 then
    raise exception 'demo builder: expected text not found';
  end if;
  v_def := replace(v_def, v_assign,
    E'  -- Front-of-house people are a Waiter or a Waitress, never a "Server" (owner, 10/12/2026).\n'
    || E'  update demo_people set title = private.demo_waiting_title(full_name) where title = ''Server'';\n'
    || v_assign);
  v_def := replace(v_def, v_wedding, E'30, ''Waiter'', ''Wedding party of 120''');
  v_def := replace(v_def, v_incident, E'''Waiter cut a finger on a broken glass''');
  v_def := replace(v_def, v_close,
    E'  -- 29. Equipment added before the readings started, so food safety scores count them (10/12/2026).\n'
    || E'  begin\n'
    || E'    update public.fs_equipment set created_at = least(created_at, now() - interval ''90 days'')\n'
    || E'    where organisation_id = v_org;\n'
    || E'  exception when others then\n'
    || E'    raise warning ''demo equipment dates step skipped: %'', sqlerrm;\n'
    || E'  end;\n\n'
    || v_close);
  execute v_def;
end;
$$;
