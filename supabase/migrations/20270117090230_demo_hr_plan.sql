-- Taventra Hub · HR plan in the example business (29/12/2026).
-- Step 40 of private.build_showcase_demo(): an HR goal and the places planned for six positions, so that Trends, Headcount and
-- "Use the headcount plan" have something to show. No plan for a change is made: the sign-in is shared.
-- Everything is made up. Nothing changes until the demo is rebuilt, and nobody who signs in can run it.
-- Way back: docs/rollback/2027-01-17-hr-demo-plan.sql. Test: supabase/tests/showcase_demo_test.sql (S13)
create function private.demo_hr_plan(p_org uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_from constant date := date_trunc('month', private.org_today(p_org))::date;
begin
  if not exists (select 1 from public.organisations g where g.id = p_org and g.is_demo) then raise exception 'Only for the demo'; end if;
  insert into private.hr_goals (organisation_id, level, area, title, due_on, by_user, by_name)
  select p_org, 'business', 'people', 'Keep staff turnover under 25% this year', (v_from + interval '1 year' - interval '1 day')::date, m.user_id, 'Harriet Cole'
  from public.memberships m join public.profiles f on f.id = m.user_id where m.organisation_id = p_org and f.full_name = 'Harriet Cole';
  insert into private.hr_headcount (organisation_id, location_id, position_id, from_month, places, hours_week, pay_type)
  select p_org, l.id, p.id, v_from + make_interval(months => x.later), x.places, 37.5, 'hourly'
  from (values ('Bartender', 0, 5), ('Receptionist', 0, 5), ('Room Attendant', 0, 9), ('Room Attendant', 4, 11), ('Chef de Partie', 0, 5), ('Waiter', 0, 5), ('Kitchen Porter', 0, 5)) x(name, later, places)
  join public.locations l on l.organisation_id = p_org and l.name = 'Oakmere House'
  join public.job_positions p on p.organisation_id = p_org and p.name = x.name;
end;
$$;
revoke all on function private.demo_hr_plan(uuid) from public, anon, authenticated;

do $$
declare
  v_def text := pg_get_functiondef('private.build_showcase_demo()'::regprocedure);
  v_close constant text := E'  perform set_config(''request.jwt.claims'', '''', true);\n  update private.showcase_demo set organisation_id = v_org, built_at = now();\n';
begin
  if (length(v_def) - length(replace(v_def, v_close, ''))) <> length(v_close) then raise exception 'demo builder: the closing sign-out was not found'; end if;
  execute replace(v_def, v_close,
    E'  -- 40. HR plan (29/12/2026). If it fails, the step is skipped with a warning.\n'
    || E'  begin\n    perform private.demo_hr_plan(v_org);\n  exception when others then\n    raise warning ''demo HR plan step skipped: %'', sqlerrm;\n  end;\n\n' || v_close);
end;
$$;
revoke all on function private.build_showcase_demo() from public, anon, authenticated;
