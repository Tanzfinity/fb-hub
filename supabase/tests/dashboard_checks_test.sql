-- Taventra Hub · Overview "Checks on time" tests: public.dashboard_checks_week.
-- Isolation between organisations (an outsider, and a member of another business with the
-- module on), nothing for anon, module gating, on-time counting, today's checklists not
-- counted before they are due, property-limited managers, the 31-day period limit and
-- missing dates.
-- Self-rolling-back. success → "DASHBOARD CHECKS TESTS PASSED (9/9)". Development database only.
do $t$
declare
  -- uo: owner of A; um: manager at Site A1 only; ux: signed in, not a member of A (from D8
  -- the owner of business B, which has Daily operations on too)
  uo uuid := gen_random_uuid(); um uuid := gen_random_uuid(); ux uuid := gen_random_uuid();
  sfx text := substr(md5(random()::text), 1, 8);
  org_a uuid; org_b uuid; loc1 uuid; loc2 uuid; mm uuid; t_open uuid; t_close uuid; v_open uuid; v_close uuid;
  today date; d date; n int; ok boolean; passed int := 0;
  r_due int; r_done int; r_on int;
  c_o text := json_build_object('sub', uo, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_m text := json_build_object('sub', um, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_x text := json_build_object('sub', ux, 'role', 'authenticated', 'aal', 'aal1')::text;
begin
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select x, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'dc-' || substr(x::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[uo, um, ux]) as x;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;

  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  select id into org_a from public.create_organisation('DC Org A', 'dc-a-' || sfx, '{restaurant}', 'Site A1');
  select id into loc1 from public.locations where organisation_id = org_a;
  reset role;
  -- Module plans: grant Daily operations first (fixture only), then switch it on
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source)
  values (org_a, 'module', 'daily_operations', 'manual');
  insert into public.organisation_modules (organisation_id, module_key)
  values (org_a, 'daily_operations') on conflict do nothing;

  insert into public.locations (organisation_id, name) values (org_a, 'Site A2') returning id into loc2;
  insert into public.memberships (organisation_id, user_id, role_id)
  select org_a, um, r.id from public.roles r where r.organisation_id = org_a and r.key = 'manager';
  select id into mm from public.memberships where organisation_id = org_a and user_id = um;
  insert into public.employee_assignments (organisation_id, membership_id, location_id) values (org_a, mm, loc1);

  -- Two checklists for every property, every day: opening due 09:00, closing due 23:59:59.
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  select public.save_checklist_template(org_a, null, null, 'Opening checks', null, 'opening', 'daily',
    '{1,2,3,4,5,6,7}', '09:00', '[{"kind":"check","label":"Lights on"}]'::jsonb) into t_open;
  select public.save_checklist_template(org_a, null, null, 'Closing checks', null, 'closing', 'daily',
    '{1,2,3,4,5,6,7}', '23:59:59', '[{"kind":"check","label":"Doors locked"}]'::jsonb) into t_close;
  reset role;
  select current_version_id into v_open from public.checklist_templates where id = t_open;
  select current_version_id into v_close from public.checklist_templates where id = t_close;

  today := private.org_today(org_a);
  d := today - 2;
  -- Properties and checklists existed well before the period.
  update public.locations set created_at = now() - interval '20 days' where organisation_id = org_a;
  update public.checklist_templates set created_at = now() - interval '20 days' where organisation_id = org_a;
  -- Day d: opening at Site A1 done at 08:00 (on time), at Site A2 at 10:00 (late); no closing runs.
  -- Today: closing at Site A1 already done (counts although not yet due).
  insert into public.checklist_runs (organisation_id, location_id, template_id, version_id, run_date, status, completed_at)
  values
    (org_a, loc1, t_open, v_open, d, 'completed', (d + time '08:00')::timestamp at time zone 'Europe/London'),
    (org_a, loc2, t_open, v_open, d, 'completed', (d + time '10:00')::timestamp at time zone 'Europe/London'),
    (org_a, loc1, t_close, v_close, today, 'completed', now());

  -- D1 Someone outside business A gets nothing for it
  perform set_config('request.jwt.claims', c_x, true);
  set local role authenticated;
  ok := false;
  begin
    select count(*) into n from public.dashboard_checks_week(org_a, null, d, today);
    ok := n = 0;
  exception when insufficient_privilege then ok := true; end;
  reset role;
  if not ok then raise exception 'DASHBOARD CHECKS TEST FAILED: D1 outsider saw business A (% rows)', n; end if;
  passed := passed + 1;

  -- D2 anon cannot execute; authenticated can
  if has_function_privilege('anon', 'public.dashboard_checks_week(uuid, uuid, date, date)', 'execute')
     or not has_function_privilege('authenticated', 'public.dashboard_checks_week(uuid, uuid, date, date)', 'execute') then
    raise exception 'DASHBOARD CHECKS TEST FAILED: D2 execute grants';
  end if;
  passed := passed + 1;

  -- D3 With Daily operations off the function refuses (42501)
  update public.organisation_modules set disabled_at = now() where organisation_id = org_a and module_key = 'daily_operations';
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  ok := false;
  begin perform public.dashboard_checks_week(org_a, null, d, d);
  exception when insufficient_privilege then ok := true; end;
  reset role;
  update public.organisation_modules set disabled_at = null where organisation_id = org_a and module_key = 'daily_operations';
  if not ok then raise exception 'DASHBOARD CHECKS TEST FAILED: D3 ran with the module off'; end if;
  passed := passed + 1;

  -- D4 On time = completed by the due time (London); late runs count as completed only
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  select x.due, x.completed, x.on_time into r_due, r_done, r_on
  from public.dashboard_checks_week(org_a, null, d, d) x where x.day = d and x.category = 'opening';
  select count(*) into n from public.dashboard_checks_week(org_a, null, d, d) x
  where x.day = d and x.category = 'closing' and x.due = 2 and x.completed = 0 and x.on_time = 0;
  reset role;
  if r_due is distinct from 2 or r_done is distinct from 2 or r_on is distinct from 1 or n <> 1 then
    raise exception 'DASHBOARD CHECKS TEST FAILED: D4 opening %/%/% closing rows %', r_due, r_done, r_on, n;
  end if;
  passed := passed + 1;

  -- D5 Today's closing checklist counts only where done, not yet as due everywhere
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  r_due := null; r_done := null;
  select x.due, x.completed into r_due, r_done
  from public.dashboard_checks_week(org_a, null, today, today) x where x.day = today and x.category = 'closing';
  reset role;
  if r_due is distinct from 1 or r_done is distinct from 1 then
    raise exception 'DASHBOARD CHECKS TEST FAILED: D5 today closing due % completed %', r_due, r_done;
  end if;
  passed := passed + 1;

  -- D6 A manager limited to Site A1 counts only Site A1 (all properties and Site A2 asked directly)
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  r_due := null; r_done := null; r_on := null;
  select x.due, x.completed, x.on_time into r_due, r_done, r_on
  from public.dashboard_checks_week(org_a, null, d, d) x where x.day = d and x.category = 'opening';
  select count(*) into n from public.dashboard_checks_week(org_a, loc2, d - 1, today);
  reset role;
  if r_due is distinct from 1 or r_done is distinct from 1 or r_on is distinct from 1 or n <> 0 then
    raise exception 'DASHBOARD CHECKS TEST FAILED: D6 manager sees Site A2 (%/%/%, % rows)', r_due, r_done, r_on, n;
  end if;
  passed := passed + 1;

  -- D7 Periods over 31 days, or ending before they start, are refused
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  ok := false;
  begin perform public.dashboard_checks_week(org_a, null, today - 31, today);
  exception when raise_exception then ok := true; end;
  if ok then
    ok := false;
    begin perform public.dashboard_checks_week(org_a, null, today, today - 1);
    exception when raise_exception then ok := true; end;
  end if;
  select count(*) into n from public.dashboard_checks_week(org_a, null, today - 30, today);
  reset role;
  if not ok or n = 0 then raise exception 'DASHBOARD CHECKS TEST FAILED: D7 period limits (31-day rows %)', n; end if;
  passed := passed + 1;

  -- D8 The owner of another business with Daily operations on gets nothing for business A
  perform set_config('request.jwt.claims', c_x, true);
  set local role authenticated;
  select id into org_b from public.create_organisation('DC Org B', 'dc-b-' || sfx, '{restaurant}', 'Site B1');
  reset role;
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source)
  values (org_b, 'module', 'daily_operations', 'manual');
  insert into public.organisation_modules (organisation_id, module_key)
  values (org_b, 'daily_operations') on conflict do nothing;
  perform set_config('request.jwt.claims', c_x, true);
  set local role authenticated;
  -- Their own business answers (the module is on for them) ...
  perform public.dashboard_checks_week(org_b, null, d, today);
  -- ... business A does not, for all properties or for one of A's properties.
  ok := false;
  begin
    select count(*) into n from public.dashboard_checks_week(org_a, null, d, today);
    ok := n = 0;
  exception when insufficient_privilege then ok := true; end;
  if ok then
    ok := false;
    begin
      select count(*) into n from public.dashboard_checks_week(org_a, loc1, d, today);
      ok := n = 0;
    exception when insufficient_privilege then ok := true; end;
  end if;
  reset role;
  if not ok then raise exception 'DASHBOARD CHECKS TEST FAILED: D8 member of business B saw business A (% rows)', n; end if;
  passed := passed + 1;

  -- D9 A missing start or end date is refused (no unbounded period)
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  ok := false;
  begin perform public.dashboard_checks_week(org_a, null, null, today);
  exception when raise_exception then ok := true; end;
  if ok then
    ok := false;
    begin perform public.dashboard_checks_week(org_a, null, today, null);
    exception when raise_exception then ok := true; end;
  end if;
  reset role;
  if not ok then raise exception 'DASHBOARD CHECKS TEST FAILED: D9 a null date was accepted'; end if;
  passed := passed + 1;

  raise exception 'DASHBOARD CHECKS TESTS PASSED (%/9) (all changes rolled back)', passed;
end $t$;
