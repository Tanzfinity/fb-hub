-- Taventra Hub · The policy pack and the HR audit (plan "HR: the 7 pillars", task 4).
-- Self-rolling-back. success → "HR POLICY PACK TESTS PASSED (4/4)".
do $t$
declare
  ua uuid := gen_random_uuid(); uh uuid := gen_random_uuid(); ug uuid := gen_random_uuid();
  us uuid := gen_random_uuid(); ul uuid := gen_random_uuid(); ub uuid := gen_random_uuid(); up uuid := gen_random_uuid();
  sfx text := substr(md5(random()::text), 1, 8);
  org_a uuid; org_b uuid; loc uuid; loc2 uuid; dep uuid;
  ma uuid; mh uuid; mg uuid; ms uuid; ml uuid; mp uuid; pos uuid; r_custom uuid; r_limited uuid;
  r jsonb; n int; v text; v_msg text; ok boolean; passed int := 0; h uuid; 
  a2 text := json_build_object('sub', ua, 'role', 'authenticated', 'aal', 'aal2')::text;
  h2 text := json_build_object('sub', uh, 'role', 'authenticated', 'aal', 'aal2')::text;
  g2 text := json_build_object('sub', ug, 'role', 'authenticated', 'aal', 'aal2')::text;
  s2 text := json_build_object('sub', us, 'role', 'authenticated', 'aal', 'aal2')::text;
  l2 text := json_build_object('sub', ul, 'role', 'authenticated', 'aal', 'aal2')::text;
  b2 text := json_build_object('sub', ub, 'role', 'authenticated', 'aal', 'aal2')::text;
  s_new text := json_build_object('sub', us, 'role', 'authenticated', 'aal', 'aal1', 'amr', json_build_array(json_build_object('method', 'password', 'timestamp', extract(epoch from now())::bigint)))::text;
  s_old text := json_build_object('sub', us, 'role', 'authenticated', 'aal', 'aal1', 'amr', json_build_array(json_build_object('method', 'password', 'timestamp', extract(epoch from now())::bigint - 660)))::text;
  p_new text := json_build_object('sub', up, 'role', 'authenticated', 'aal', 'aal1', 'amr', json_build_array(json_build_object('method', 'password', 'timestamp', extract(epoch from now())::bigint)))::text;
  h_new text := json_build_object('sub', uh, 'role', 'authenticated', 'aal', 'aal2', 'amr', json_build_array(json_build_object('method', 'password', 'timestamp', extract(epoch from now())::bigint)))::text;
  c jsonb; l1 uuid; l2x uuid; fp text; q jsonb;
  d date := (now() at time zone 'Europe/London')::date;
begin
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select x, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'hk-' || substr(x::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[ua, uh, ug, us, ul, ub, up]) as x;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;
  perform set_config('request.jwt.claims', a2, true);
  set local role authenticated;
  select id into org_a from public.create_organisation('HK Org A', 'hk-a-' || sfx, '{restaurant}', 'Site A');
  perform set_config('request.jwt.claims', b2, true);
  select id into org_b from public.create_organisation('HK Org B', 'hk-b-' || sfx, '{restaurant}', 'Site B');
  reset role;
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source)
  select o, 'module', key, 'manual' from public.modules, unnest(array[org_a, org_b]) o where status = 'available';
  insert into public.organisation_modules (organisation_id, module_key)
  select o, m from unnest(array[org_a, org_b]) o cross join unnest(array['staff', 'rota', 'time_attendance', 'hr_pay', 'sop_library', 'audits']) with ordinality m(m, i)
  order by i on conflict do nothing;
  select id into loc from public.locations where organisation_id = org_a;
  insert into public.locations (organisation_id, name) values (org_a, 'Site A2') returning id into loc2;
  insert into public.roles (organisation_id, key, name) values (org_a, 'limited_hr', 'Limited HR') returning id into r_limited;
  insert into public.role_permissions (organisation_id, role_id, permission_key) values (org_a, r_limited, 'hr.view'), (org_a, r_limited, 'hr.cases');
  insert into public.memberships (organisation_id, user_id, role_id)
  select org_a, x.u, r.id from (values (uh, 'hr_payroll'), (ug, 'general_manager'), (us, 'team_member'), (ul, 'limited_hr'), (up, 'team_member')) x(u, k)
  join public.roles r on r.organisation_id = org_a and r.key = x.k;
  select id into ma from public.memberships where organisation_id = org_a and user_id = ua;
  select id into mh from public.memberships where organisation_id = org_a and user_id = uh;
  select id into mg from public.memberships where organisation_id = org_a and user_id = ug;
  select id into ms from public.memberships where organisation_id = org_a and user_id = us;
  select id into ml from public.memberships where organisation_id = org_a and user_id = ul;
  select id into mp from public.memberships where organisation_id = org_a and user_id = up;
  insert into public.employee_assignments (organisation_id, membership_id, location_id)
  values (org_a, ms, loc), (org_a, ml, loc2), (org_a, mp, loc2), (org_a, mg, loc);
  insert into public.job_positions (organisation_id, name) values (org_a, 'Tea taster') returning id into pos;

  c := '[{"key":"hr_test_one","title":"Test one","body":"Text"},{"key":"hr_test_two","title":"Test two","body":"Text"}]';

  -- K1 only drafts: nothing is published, nobody has anything to read, no staff member sees them
  perform set_config('request.jwt.claims', a2, true); set local role authenticated;
  if public.sop_add_starters(org_a, 'HR policies', c) <> 2 then reset role; raise exception 'HR POLICY PACK TEST FAILED: K1 count'; end if;
  reset role;
  if (select count(*) from public.sop_versions where organisation_id = org_a and status = 'draft' and version_no = 1 and requires_acknowledgement and created_by = ua) <> 2
     or exists (select 1 from public.sop_versions where organisation_id = org_a and status <> 'draft')
     or exists (select 1 from public.sop_documents where organisation_id = org_a and (current_version_id is not null or category_id is null)) then raise exception 'HR POLICY PACK TEST FAILED: K1 not drafts'; end if;
  perform set_config('request.jwt.claims', s2, true); set local role authenticated;
  if exists (select 1 from public.sop_versions where organisation_id = org_a) then reset role; raise exception 'HR POLICY PACK TEST FAILED: K1 staff see drafts'; end if;
  reset role;
  passed := passed + 1;

  -- K2 twice adds nothing, renamed and archived ones included; a missing one is added alone
  update public.sop_documents set title = 'Renamed', archived_at = now() where organisation_id = org_a and title = 'Test one';
  perform set_config('request.jwt.claims', a2, true); set local role authenticated;
  if public.sop_add_starters(org_a, 'HR policies', c) <> 0
     or public.sop_add_starters(org_a, 'hr policies', c || '[{"key":"hr_test_three","title":"Test three","body":"Text"}]') <> 1 then reset role; raise exception 'HR POLICY PACK TEST FAILED: K2 twice'; end if;
  reset role;
  if (select count(*) from public.sop_documents where organisation_id = org_a) <> 3 or (select count(*) from public.sop_categories where organisation_id = org_a and lower(name) = 'hr policies') <> 1 then
    raise exception 'HR POLICY PACK TEST FAILED: K2 copies'; end if;
  passed := passed + 1;

  -- K3 only with the right to write SOPs, in the own business; nonsense is refused
  foreach v in array array[s2, l2, b2] loop
    perform set_config('request.jwt.claims', v, true); set local role authenticated;
    ok := false;
    begin perform public.sop_add_starters(org_a, 'HR policies', c); exception when insufficient_privilege then ok := true; end;
    reset role;
    if not ok then raise exception 'HR POLICY PACK TEST FAILED: K3 %', v; end if;
  end loop;
  perform set_config('request.jwt.claims', a2, true); set local role authenticated;
  foreach v in array array['{}', '[]', '[1]', '[{"key":"X Y","title":"Test","body":"b"}]', '[{"key":"hr_x","title":"","body":"b"}]', '[{"key":"hr_x","title":"Test"}]'] loop
    ok := false;
    begin perform public.sop_add_starters(org_a, 'HR policies', v::jsonb); exception when raise_exception then ok := true; end;
    if not ok then reset role; raise exception 'HR POLICY PACK TEST FAILED: K3 accepted %', v; end if;
  end loop;
  passed := passed + 1;

  -- K4 an audit can be about people
  h := public.au_save_template(org_a, null, null, 'HR check', null, 'people', 90, 'quarterly', '[{"section":"Pay","label":"Payslips on time"}]');
  ok := false;
  begin perform public.au_save_template(org_a, null, null, 'HR check', null, 'nonsense', 90, 'quarterly', '[{"section":"Pay","label":"Payslips on time"}]'); exception when raise_exception then ok := true; end;
  reset role;
  if not ok or not exists (select 1 from public.au_templates where id = h and category = 'people') then raise exception 'HR POLICY PACK TEST FAILED: K4'; end if;
  passed := passed + 1;

  raise exception 'HR POLICY PACK TESTS PASSED (%/4)', passed;
end;
$t$;
