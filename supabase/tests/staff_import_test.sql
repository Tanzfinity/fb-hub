-- Taventra Hub · Staff import from a spreadsheet (18/12/2026).
-- Invitations carry name, department, job position and start date, applied on acceptance.
-- invite_import() creates many invitations in one all-or-nothing call, as the caller.
-- Self-rolling-back. success → "STAFF IMPORT TESTS PASSED (n/n)". Development database only.
do $t$
declare
  uo uuid := gen_random_uuid(); ug uuid := gen_random_uuid(); ui uuid := gen_random_uuid();
  ub uuid := gen_random_uuid(); un uuid := gen_random_uuid();
  sfx text := substr(md5(random()::text), 1, 8);
  org_a uuid; org_b uuid; loc1 uuid; loc2 uuid; d1 uuid; d2 uuid; d_old uuid; d_b uuid;
  p1 uuid; p_old uuid; r_team uuid; r_admin uuid; mg uuid; mem uuid;
  tok1 text := md5(random()::text) || md5(random()::text);
  tok2 text := md5(random()::text) || md5(random()::text);
  e1 text; e2 text; e3 text;
  rows jsonb; n int; ok boolean; v text; passed int := 0;
  c_o text := json_build_object('sub', uo, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_g text := json_build_object('sub', ug, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_i text := json_build_object('sub', ui, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_b text := json_build_object('sub', ub, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_n text := json_build_object('sub', un, 'role', 'authenticated', 'aal', 'aal1')::text;
begin
  e1 := 'si-i-' || sfx || '@example.test';
  e2 := 'si-two-' || sfx || '@example.test';
  e3 := 'si-n-' || sfx || '@example.test';
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select x.id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', x.email, now(), now(), now()
  from (values (uo, 'si-o-' || sfx || '@example.test'), (ug, 'si-g-' || sfx || '@example.test'),
               (ui, e1), (ub, 'si-b-' || sfx || '@example.test'), (un, e3)) x(id, email);
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;

  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  select id into org_b from public.create_organisation('SI Org B', 'si-b-' || sfx, '{restaurant}', 'Site B');
  reset role;
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  select id into org_a from public.create_organisation('SI Org A', 'si-a-' || sfx, '{restaurant}', 'Site 1');
  select id into loc1 from public.locations where organisation_id = org_a;
  reset role;
  insert into public.locations (organisation_id, name) values (org_a, 'Site 2') returning id into loc2;
  insert into public.departments (organisation_id, location_id, name, kind) values (org_a, loc1, 'Kitchen', 'kitchen') returning id into d1;
  insert into public.departments (organisation_id, location_id, name, kind) values (org_a, loc2, 'Bar', 'bar') returning id into d2;
  insert into public.departments (organisation_id, location_id, name, kind, archived_at) values (org_a, loc1, 'Old', 'other', now()) returning id into d_old;
  select id into d_b from public.departments where organisation_id = org_b limit 1;
  if d_b is null then
    insert into public.departments (organisation_id, location_id, name, kind)
    select org_b, id, 'B Kitchen', 'kitchen' from public.locations where organisation_id = org_b returning id into d_b;
  end if;
  insert into public.job_positions (organisation_id, name) values (org_a, 'SI Chef ' || sfx) returning id into p1;
  insert into public.job_positions (organisation_id, name, archived_at) values (org_a, 'SI Old ' || sfx, now()) returning id into p_old;
  select id into r_team from public.roles where organisation_id = org_a and key = 'team_member';
  select id into r_admin from public.roles where organisation_id = org_a and key = 'admin';
  -- ug: General Manager at Site 1 (people.manage, but not every admin permission)
  insert into public.memberships (organisation_id, user_id, role_id)
  select org_a, ug, id from public.roles where organisation_id = org_a and key = 'general_manager' returning id into mg;
  insert into public.employee_assignments (organisation_id, membership_id, location_id, is_primary) values (org_a, mg, loc1, true);

  -- I1 Privileges: new columns insertable by signed-in users, token never readable; function for signed-in only
  if not has_column_privilege('authenticated', 'public.invitations', 'department_id', 'insert')
     or not has_column_privilege('authenticated', 'public.invitations', 'job_position_id', 'insert')
     or not has_column_privilege('authenticated', 'public.invitations', 'starts_on', 'insert')
     or not has_column_privilege('authenticated', 'public.invitations', 'full_name', 'select')
     or has_column_privilege('authenticated', 'public.invitations', 'token_hash', 'select')
     or has_function_privilege('anon', 'public.invite_import(uuid, jsonb)', 'execute')
     or not has_function_privilege('authenticated', 'public.invite_import(uuid, jsonb)', 'execute') then
    raise exception 'STAFF IMPORT TEST FAILED: I1 privileges';
  end if;
  passed := passed + 1;

  -- I2 The owner imports two people in one call, with their details
  rows := jsonb_build_array(
    jsonb_build_object('email', upper(e1), 'role_id', r_team, 'location_id', loc1, 'department_id', d1,
      'job_position_id', p1, 'starts_on', '2027-01-04', 'full_name', 'Ana Ionescu',
      'token_hash', encode(sha256(convert_to(tok1, 'UTF8')), 'hex')),
    jsonb_build_object('email', e2, 'role_id', r_team, 'location_id', loc2, 'department_id', d2,
      'token_hash', encode(sha256(convert_to(md5(random()::text) || md5(random()::text), 'UTF8')), 'hex')));
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  n := public.invite_import(org_a, rows);
  reset role;
  if n <> 2 or (select count(*) from public.invitations where organisation_id = org_a and accepted_at is null and revoked_at is null) <> 2
     or (select full_name from public.invitations where organisation_id = org_a and lower(email::text) = e1) <> 'Ana Ionescu' then
    raise exception 'STAFF IMPORT TEST FAILED: I2 import (% returned)', n;
  end if;
  passed := passed + 1;

  -- I3 Importing the same email again replaces the open link
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  n := public.invite_import(org_a, jsonb_build_array(jsonb_build_object('email', e2, 'role_id', r_team, 'location_id', loc2,
    'token_hash', encode(sha256(convert_to(tok2, 'UTF8')), 'hex'))));
  reset role;
  select count(*) into n from public.invitations where organisation_id = org_a and email = e2::extensions.citext and revoked_at is null;
  if n <> 1 then raise exception 'STAFF IMPORT TEST FAILED: I3 % open invitations for the same email', n; end if;
  passed := passed + 1;

  -- I4 Bad details are refused: department of another property, department without property,
  -- archived department or position, another business's department, repeated email, too many rows
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  foreach v in array array['other_property', 'no_property', 'old_department', 'old_position', 'other_business', 'repeat', 'too_many', 'empty'] loop
    rows := case v
      when 'other_property' then jsonb_build_array(jsonb_build_object('email', 'x1-' || sfx || '@example.test', 'role_id', r_team, 'location_id', loc1, 'department_id', d2))
      when 'no_property' then jsonb_build_array(jsonb_build_object('email', 'x2-' || sfx || '@example.test', 'role_id', r_team, 'department_id', d1))
      when 'old_department' then jsonb_build_array(jsonb_build_object('email', 'x3-' || sfx || '@example.test', 'role_id', r_team, 'location_id', loc1, 'department_id', d_old))
      when 'old_position' then jsonb_build_array(jsonb_build_object('email', 'x4-' || sfx || '@example.test', 'role_id', r_team, 'location_id', loc1, 'job_position_id', p_old))
      when 'other_business' then jsonb_build_array(jsonb_build_object('email', 'x5-' || sfx || '@example.test', 'role_id', r_team, 'location_id', loc1, 'department_id', d_b))
      when 'repeat' then jsonb_build_array(jsonb_build_object('email', 'x6-' || sfx || '@example.test', 'role_id', r_team),
                                           jsonb_build_object('email', 'X6-' || sfx || '@example.test', 'role_id', r_team))
      when 'too_many' then (select jsonb_agg(jsonb_build_object('email', 'm' || g || '-' || sfx || '@example.test', 'role_id', r_team)) from generate_series(1, 501) g)
      else '[]'::jsonb end;
    -- every row needs its own token hash
    rows := (select jsonb_agg(r || jsonb_build_object('token_hash', encode(sha256(convert_to(md5(random()::text) || md5(random()::text), 'UTF8')), 'hex')))
             from jsonb_array_elements(rows) r);
    ok := false;
    begin perform public.invite_import(org_a, coalesce(rows, '[]'::jsonb));
    exception when raise_exception or foreign_key_violation or insufficient_privilege or check_violation then ok := true; end;
    if not ok then reset role; raise exception 'STAFF IMPORT TEST FAILED: I4 % accepted', v; end if;
  end loop;
  reset role;
  if exists (select 1 from public.invitations where organisation_id = org_a and email::text like 'x%-' || sfx || '%') then
    raise exception 'STAFF IMPORT TEST FAILED: I4 a refused row was saved';
  end if;
  passed := passed + 1;

  -- I5 All or nothing: a General Manager cannot give the admin role, so the whole file is refused
  perform set_config('request.jwt.claims', c_g, true);
  set local role authenticated;
  rows := jsonb_build_array(
    jsonb_build_object('email', 'g1-' || sfx || '@example.test', 'role_id', r_team, 'location_id', loc1,
      'token_hash', encode(sha256(convert_to(md5(random()::text) || md5(random()::text), 'UTF8')), 'hex')),
    jsonb_build_object('email', 'g2-' || sfx || '@example.test', 'role_id', r_admin, 'location_id', loc1,
      'token_hash', encode(sha256(convert_to(md5(random()::text) || md5(random()::text), 'UTF8')), 'hex')));
  ok := false;
  begin perform public.invite_import(org_a, rows);
  exception when insufficient_privilege or raise_exception then ok := true; end;
  reset role;
  if not ok or exists (select 1 from public.invitations where email::text like 'g_-' || sfx || '%') then
    raise exception 'STAFF IMPORT TEST FAILED: I5 not all-or-nothing';
  end if;
  passed := passed + 1;

  -- I6 Another business and someone without people.manage are refused
  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  ok := false;
  begin perform public.invite_import(org_a, jsonb_build_array(jsonb_build_object('email', 'b1-' || sfx || '@example.test',
    'role_id', r_team, 'token_hash', encode(sha256(convert_to(md5(random()::text) || md5(random()::text), 'UTF8')), 'hex'))));
  exception when insufficient_privilege or raise_exception then ok := true; end;
  select count(*) into n from public.invitations where organisation_id = org_a;
  reset role;
  if not ok or n <> 0 then raise exception 'STAFF IMPORT TEST FAILED: I6 another business (% visible)', n; end if;
  passed := passed + 1;

  -- I7 Accepting applies department, position, start date and name
  perform set_config('request.jwt.claims', c_i, true);
  set local role authenticated;
  perform public.accept_invitation(tok1);
  reset role;
  select id into mem from public.memberships where organisation_id = org_a and user_id = ui;
  if (select starts_on from public.memberships where id = mem) <> date '2027-01-04'
     or not exists (select 1 from public.employee_assignments where membership_id = mem and location_id = loc1
                    and department_id = d1 and job_position_id = p1 and is_primary)
     or (select full_name from public.profiles where id = ui) is distinct from 'Ana Ionescu' then
    raise exception 'STAFF IMPORT TEST FAILED: I7 details not applied';
  end if;
  passed := passed + 1;

  -- I8 A person who already has a name keeps it; no details means today's start date as before
  insert into public.profiles (id, email, full_name) values (un, e3, 'Own Name')
  on conflict (id) do update set full_name = 'Own Name';
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  perform public.invite_import(org_a, jsonb_build_array(jsonb_build_object('email', e3, 'role_id', r_team, 'full_name', 'Typed Name',
    'token_hash', encode(sha256(convert_to(tok2 || 'n', 'UTF8')), 'hex'))));
  reset role;
  perform set_config('request.jwt.claims', c_n, true);
  set local role authenticated;
  perform public.accept_invitation(tok2 || 'n');
  reset role;
  if (select full_name from public.profiles where id = un) <> 'Own Name'
     or (select starts_on from public.memberships where organisation_id = org_a and user_id = un) is null then
    raise exception 'STAFF IMPORT TEST FAILED: I8 existing name or default start date changed';
  end if;
  passed := passed + 1;

  raise exception 'STAFF IMPORT TESTS PASSED (%/8)', passed;
end;
$t$;
