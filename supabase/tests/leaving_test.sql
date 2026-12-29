-- Taventra Hub · reasons for leaving, the joiners and leavers list and staff turnover (29/12/2026).
-- Self-rolling-back. success → "LEAVING TESTS PASSED (9/9)". Development database only.
do $t$
declare
  ua uuid := gen_random_uuid(); ug uuid := gen_random_uuid(); us uuid := gen_random_uuid();
  ut uuid := gen_random_uuid(); ub uuid := gen_random_uuid();
  sfx text := substr(md5(random()::text), 1, 8);
  org_a uuid; org_b uuid; loc uuid; loc2 uuid; ma uuid; mg uuid; ms uuid; mt uuid; mb uuid;
  rec record; v text; n int; ok boolean; passed int := 0;
  c_a1 text := json_build_object('sub', ua, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_a2 text := json_build_object('sub', ua, 'role', 'authenticated', 'aal', 'aal2')::text;
  c_g2 text := json_build_object('sub', ug, 'role', 'authenticated', 'aal', 'aal2')::text;
  c_s2 text := json_build_object('sub', us, 'role', 'authenticated', 'aal', 'aal2')::text;
  c_b2 text := json_build_object('sub', ub, 'role', 'authenticated', 'aal', 'aal2')::text;
  d date;
begin
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select x, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'lv-' || substr(x::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[ua, ug, us, ut, ub]) as x;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;
  perform set_config('request.jwt.claims', c_a2, true);
  set local role authenticated;
  select id into org_a from public.create_organisation('HR Org A', 'lv-a-' || sfx, '{restaurant}', 'Site A');
  perform set_config('request.jwt.claims', c_b2, true);
  select id into org_b from public.create_organisation('HR Org B', 'lv-b-' || sfx, '{restaurant}', 'Site B');
  reset role;
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source)
  select o, 'module', key, 'manual' from public.modules, unnest(array[org_a, org_b]) o where status = 'available';
  insert into public.organisation_modules (organisation_id, module_key)
  select o, mk.k from unnest(array[org_a, org_b]) o cross join unnest(array['staff', 'hr_pay']) with ordinality mk(k, i)
  order by i on conflict do nothing;
  select id into loc from public.locations where organisation_id = org_a;
  insert into public.locations (organisation_id, name) values (org_a, 'Site A2') returning id into loc2;
  insert into public.memberships (organisation_id, user_id, role_id)
  select org_a, x.u, r.id from (values (ug, 'general_manager'), (us, 'team_member'), (ut, 'team_member')) x(u, k)
  join public.roles r on r.organisation_id = org_a and r.key = x.k;
  select id into ma from public.memberships where organisation_id = org_a and user_id = ua;
  select id into mg from public.memberships where organisation_id = org_a and user_id = ug;
  select id into ms from public.memberships where organisation_id = org_a and user_id = us;
  select id into mt from public.memberships where organisation_id = org_a and user_id = ut;
  select id into mb from public.memberships where organisation_id = org_b and user_id = ub;
  -- The general manager and S work at site A, T at site A2.
  insert into public.employee_assignments (organisation_id, membership_id, location_id)
  values (org_a, mg, loc), (org_a, ms, loc), (org_a, mt, loc2);
  d := private.org_today(org_a);

  update public.memberships set starts_on = d - 400 where organisation_id = org_a;

  -- L1 The reasons are private: no direct reading, nothing for anon
  if has_table_privilege('authenticated', 'private.leaving_reasons', 'select')
     or has_table_privilege('anon', 'private.leaving_reasons', 'select')
     or not (select c.relrowsecurity from pg_class c where c.oid = 'private.leaving_reasons'::regclass)
     or has_function_privilege('anon', 'public.set_member_dates(uuid, date, date, boolean, text)', 'execute')
     or has_function_privilege('anon', 'public.member_dates_list(uuid)', 'execute')
     or has_function_privilege('anon', 'public.staff_turnover(uuid, date, date)', 'execute') then
    raise exception 'LEAVING TEST FAILED: L1 reachable';
  end if;
  passed := passed + 1;

  -- L2 The leaving date takes a reason from the list, nothing else; the old four-value call still works
  perform set_config('request.jwt.claims', c_g2, true);
  set local role authenticated;
  if public.set_member_dates(ms, d - 400, d + 5) <> 'leaving' then raise exception 'LEAVING TEST FAILED: L2 old call'; end if;
  ok := false;
  begin perform public.set_member_dates(ms, d - 400, d + 5, false, 'illness'); exception when invalid_parameter_value then ok := true; end;
  if not ok then raise exception 'LEAVING TEST FAILED: L2 unknown reason'; end if;
  perform public.set_member_dates(ms, d - 400, d + 5, false, 'new_job');
  -- Saving the dates again without a reason keeps the one there is
  perform public.set_member_dates(ms, d - 400, d + 6);
  select * into rec from public.member_dates_list(org_a) x where x.membership_id = ms;
  reset role;
  if rec.reason is distinct from 'new_job' or rec.ends_on <> d + 6 then raise exception 'LEAVING TEST FAILED: L2 kept %', rec; end if;
  passed := passed + 1;

  -- L3 The list holds only the people whose dates the caller may set: not themselves, a senior or another site
  perform set_config('request.jwt.claims', c_g2, true);
  set local role authenticated;
  select string_agg(x.membership_id::text, ',') into v from public.member_dates_list(org_a) x;
  reset role;
  if v is distinct from ms::text then raise exception 'LEAVING TEST FAILED: L3 general manager sees %', v; end if;
  perform set_config('request.jwt.claims', c_a2, true);
  set local role authenticated;
  select count(*) into n from public.member_dates_list(org_a) x where x.membership_id in (mg, ms, mt);
  reset role;
  if n <> 3 then raise exception 'LEAVING TEST FAILED: L3 owner sees % of 3', n; end if;
  passed := passed + 1;

  -- L4 No list for the team or another business
  foreach v in array array[c_s2, c_b2] loop
    perform set_config('request.jwt.claims', v, true);
    set local role authenticated;
    ok := false;
    begin perform * from public.member_dates_list(org_a); exception when insufficient_privilege then ok := true; end;
    reset role;
    if not ok then raise exception 'LEAVING TEST FAILED: L4 answered %', v; end if;
  end loop;
  -- and the reason is in no audit entry
  if exists (select 1 from public.audit_logs where organisation_id = org_a and changes::text like '%new_job%') then
    raise exception 'LEAVING TEST FAILED: L4 reason in the audit log';
  end if;
  passed := passed + 1;

  -- L5 The reason goes when they stay after all, come back or are deleted
  perform set_config('request.jwt.claims', c_a2, true);
  set local role authenticated;
  perform public.set_member_dates(ms, d - 400, null);
  reset role;
  if exists (select 1 from private.leaving_reasons where membership_id = ms) then raise exception 'LEAVING TEST FAILED: L5 kept after staying'; end if;
  perform set_config('request.jwt.claims', c_a2, true);
  set local role authenticated;
  perform public.set_member_dates(ms, d - 400, d, true, 'not_recorded');
  perform public.reactivate_member(ms);
  perform public.set_member_dates(mt, d - 400, d, true, 'redundancy');
  perform public.delete_member(mt);
  reset role;
  if exists (select 1 from private.leaving_reasons where organisation_id = org_a) then raise exception 'LEAVING TEST FAILED: L5 kept'; end if;
  passed := passed + 1;

  -- L6 Turnover: people employed on the first and the last day, and those whose last day was in between.
  --    Four people 90 days ago; T's last day is today, so all four are still counted today.
  update public.memberships set ends_on = d - 10 where id = mt;
  perform set_config('request.jwt.claims', c_a2, true);
  set local role authenticated;
  select * into rec from public.staff_turnover(org_a, d - 90, d);
  reset role;
  if (rec.headcount_start, rec.headcount_end, rec.leavers) is distinct from (4, 3, 1) then raise exception 'LEAVING TEST FAILED: L6 %', rec; end if;
  -- A leaving date still ahead is not a leaver, and a period into the future stops today
  update public.memberships set ends_on = d + 20 where id = ms;
  perform set_config('request.jwt.claims', c_a2, true);
  set local role authenticated;
  select * into rec from public.staff_turnover(org_a, d - 90, d + 60);
  reset role;
  if (rec.headcount_start, rec.headcount_end, rec.leavers) is distinct from (4, 3, 1) then raise exception 'LEAVING TEST FAILED: L6 future %', rec; end if;
  passed := passed + 1;

  -- L7 A general manager counts their own property (themselves and S); T was at the other one
  perform set_config('request.jwt.claims', c_g2, true);
  set local role authenticated;
  select * into rec from public.staff_turnover(org_a, d - 90, d);
  reset role;
  if (rec.headcount_start, rec.headcount_end, rec.leavers) is distinct from (2, 2, 0) then raise exception 'LEAVING TEST FAILED: L7 %', rec; end if;
  passed := passed + 1;

  -- L8 Not for the team or another business, and never more than a year
  foreach v in array array[c_s2, c_b2] loop
    perform set_config('request.jwt.claims', v, true);
    set local role authenticated;
    ok := false;
    begin perform * from public.staff_turnover(org_a, d - 90, d); exception when insufficient_privilege then ok := true; end;
    reset role;
    if not ok then raise exception 'LEAVING TEST FAILED: L8 answered %', v; end if;
  end loop;
  perform set_config('request.jwt.claims', c_a2, true);
  set local role authenticated;
  ok := false;
  begin perform * from public.staff_turnover(org_a, d - 500, d); exception when raise_exception then ok := true; end;
  if not ok then raise exception 'LEAVING TEST FAILED: L8 long period'; end if;
  passed := passed + 1;

  -- L9 The report's list of leavers goes by the last day: T once, S (still here) not
  select count(*), max((x.left_at at time zone 'Europe/London')::date::text) into n, v from public.team_leavers(org_a, d - 90, d) x;
  reset role;
  if n <> 1 or v <> (d - 10)::text then raise exception 'LEAVING TEST FAILED: L9 % leavers, %', n, v; end if;
  passed := passed + 1;

  raise exception 'LEAVING TESTS PASSED (%/9)', passed;
end
$t$;
