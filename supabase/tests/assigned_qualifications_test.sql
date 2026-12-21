-- Taventra Hub · Courses and qualifications set for a person, then completed with a certificate
-- (22/12/2026). Staff managers (owner, admin, HR & payroll, managers with staff.manage) add a
-- course or qualification a person must do; the person sees their own list read-only; recording
-- the certificate against it marks it done. Records only: no course content of any kind.
-- Covers anon, role limits, department scope, isolation between organisations, completion,
-- the link back to to-do when the certificate is removed, archived types and the audit trail.
-- Self-rolling-back. success → "ASSIGNED QUALIFICATIONS TESTS PASSED (10/10)". Development database only.
do $t$
declare
  -- uo: owner; ua: admin; uh: HR & payroll; ud: department manager (kitchen);
  -- uv: supervisor (no staff.manage); uk: team member kitchen; uf: team member front of house;
  -- ub: owner of another business
  uo uuid := gen_random_uuid(); ua uuid := gen_random_uuid(); uh uuid := gen_random_uuid();
  ud uuid := gen_random_uuid(); uv uuid := gen_random_uuid(); uk uuid := gen_random_uuid();
  uf uuid := gen_random_uuid(); ub uuid := gen_random_uuid();
  sfx text := substr(md5(random()::text), 1, 8);
  org_a uuid; org_b uuid; loc uuid; kitchen uuid; foh uuid;
  md uuid; mv uuid; mk uuid; mf uuid; ma uuid; mh uuid; mb uuid;
  t_hyg uuid; t_old uuid; q1 uuid; q2 uuid; q3 uuid; q4 uuid; cert uuid; cert_f uuid;
  n int; ok boolean; npass int := 0; s text; rec record;
  c_o text := json_build_object('sub', uo, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_a text := json_build_object('sub', ua, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_h text := json_build_object('sub', uh, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_d text := json_build_object('sub', ud, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_v text := json_build_object('sub', uv, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_k text := json_build_object('sub', uk, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_f text := json_build_object('sub', uf, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_b text := json_build_object('sub', ub, 'role', 'authenticated', 'aal', 'aal1')::text;
begin
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select x, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'aq-' || substr(x::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[uo, ua, uh, ud, uv, uk, uf, ub]) as x;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;

  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  select id into org_a from public.create_organisation('AQ Org A', 'aq-a-' || sfx, '{restaurant}', 'Site A');
  select id into loc from public.locations where organisation_id = org_a;
  reset role;
  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  select id into org_b from public.create_organisation('AQ Org B', 'aq-b-' || sfx, '{restaurant}', 'Site B');
  reset role;
  -- Module plans: grant every available module (fixture only), then switch Staff on.
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source)
  select o, 'module', key, 'manual' from public.modules, unnest(array[org_a, org_b]) o where status = 'available';
  insert into public.organisation_modules (organisation_id, module_key)
  select o, 'staff' from unnest(array[org_a, org_b]) o on conflict do nothing;

  insert into public.departments (organisation_id, location_id, name, kind)
  values (org_a, loc, 'Kitchen', 'kitchen') returning id into kitchen;
  insert into public.departments (organisation_id, location_id, name, kind)
  values (org_a, loc, 'Front of house', 'foh') returning id into foh;
  insert into public.memberships (organisation_id, user_id, role_id)
  select org_a, x.u, r.id from (values (ua, 'admin'), (uh, 'hr_payroll'), (ud, 'department_manager'),
                                       (uv, 'supervisor'), (uk, 'team_member'), (uf, 'team_member')) x(u, k)
  join public.roles r on r.organisation_id = org_a and r.key = x.k;
  select id into ma from public.memberships where organisation_id = org_a and user_id = ua;
  select id into mh from public.memberships where organisation_id = org_a and user_id = uh;
  select id into md from public.memberships where organisation_id = org_a and user_id = ud;
  select id into mv from public.memberships where organisation_id = org_a and user_id = uv;
  select id into mk from public.memberships where organisation_id = org_a and user_id = uk;
  select id into mf from public.memberships where organisation_id = org_a and user_id = uf;
  select id into mb from public.memberships where organisation_id = org_b and user_id = ub;
  insert into public.employee_assignments (organisation_id, membership_id, location_id, department_id)
  values (org_a, md, loc, kitchen), (org_a, mv, loc, null), (org_a, mk, loc, kitchen), (org_a, mf, loc, foh);
  insert into public.qualification_types (organisation_id, name) values (org_a, 'Food hygiene level 2') returning id into t_hyg;
  insert into public.qualification_types (organisation_id, name, archived_at)
  values (org_a, 'Old course', now()) returning id into t_old;

  -- A1 Anonymous visitors have nothing; signed-in users cannot move a record to another person
  if has_table_privilege('anon', 'public.assigned_qualifications', 'select,insert,update,delete')
     or has_function_privilege('anon', 'public.complete_assigned_qualification(uuid, text, text, date, date)', 'execute') then
    raise exception 'ASSIGNED QUALIFICATIONS TEST FAILED: A1 anon has access';
  end if;
  if has_column_privilege('authenticated', 'public.assigned_qualifications', 'membership_id', 'update')
     or has_column_privilege('authenticated', 'public.assigned_qualifications', 'organisation_id', 'update')
     or has_column_privilege('authenticated', 'public.assigned_qualifications', 'created_by', 'insert') then
    raise exception 'ASSIGNED QUALIFICATIONS TEST FAILED: A1 unexpected write grant';
  end if;
  npass := npass + 1;

  -- A2 Owner, admin and HR & payroll add courses or qualifications for anyone in the business
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  insert into public.assigned_qualifications (organisation_id, membership_id, name, provider, due_on, notes, qualification_type_id)
  values (org_a, mk, 'Food hygiene level 2', 'Highfield', current_date + 30, 'Book online', t_hyg) returning id into q1;
  reset role;
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  insert into public.assigned_qualifications (organisation_id, membership_id, name, due_on)
  values (org_a, mf, 'First aid at work', current_date - 1) returning id into q2;
  reset role;
  perform set_config('request.jwt.claims', c_h, true);
  set local role authenticated;
  insert into public.assigned_qualifications (organisation_id, membership_id, name)
  values (org_a, mf, 'Fire marshal') returning id into q3;
  reset role;
  npass := npass + 1;

  -- A3 A department manager adds for their own department only
  perform set_config('request.jwt.claims', c_d, true);
  set local role authenticated;
  insert into public.assigned_qualifications (organisation_id, membership_id, name)
  values (org_a, mk, 'Allergen awareness') returning id into q4;
  ok := false;
  begin insert into public.assigned_qualifications (organisation_id, membership_id, name)
        values (org_a, mf, 'Allergen awareness');
  exception when insufficient_privilege then ok := true; end;
  reset role;
  if not ok then raise exception 'ASSIGNED QUALIFICATIONS TEST FAILED: A3 department manager added outside their department'; end if;
  npass := npass + 1;

  -- A4 Team members and supervisors add nothing, for others or themselves, and change nothing
  foreach s in array array[c_k, c_v] loop
    perform set_config('request.jwt.claims', s, true);
    set local role authenticated;
    ok := false;
    begin insert into public.assigned_qualifications (organisation_id, membership_id, name) values (org_a, mf, 'Personal licence');
    exception when insufficient_privilege then ok := true; end;
    if not ok then reset role; raise exception 'ASSIGNED QUALIFICATIONS TEST FAILED: A4 non-manager added for someone else'; end if;
    ok := false;
    begin insert into public.assigned_qualifications (organisation_id, membership_id, name) values (org_a, mk, 'Personal licence');
    exception when insufficient_privilege then ok := true; end;
    if not ok then reset role; raise exception 'ASSIGNED QUALIFICATIONS TEST FAILED: A4 non-manager added for themselves'; end if;
    update public.assigned_qualifications set name = 'Changed' where id = q1;
    delete from public.assigned_qualifications where id = q1;
    reset role;
  end loop;
  if (select name from public.assigned_qualifications where id = q1) <> 'Food hygiene level 2' then
    raise exception 'ASSIGNED QUALIFICATIONS TEST FAILED: A4 non-manager changed a record';
  end if;
  npass := npass + 1;

  -- A5 People see their own list; managers see their team's; the department manager not other departments
  perform set_config('request.jwt.claims', c_k, true);
  set local role authenticated;
  select count(*) into n from public.assigned_qualifications;
  reset role;
  if n <> 2 then raise exception 'ASSIGNED QUALIFICATIONS TEST FAILED: A5 team member sees % (expected own 2)', n; end if;
  perform set_config('request.jwt.claims', c_d, true);
  set local role authenticated;
  select count(*) into n from public.assigned_qualifications where membership_id = mf;
  reset role;
  if n <> 0 then raise exception 'ASSIGNED QUALIFICATIONS TEST FAILED: A5 department manager sees another department'; end if;
  perform set_config('request.jwt.claims', c_h, true);
  set local role authenticated;
  select count(*) into n from public.assigned_qualifications;
  reset role;
  if n <> 4 then raise exception 'ASSIGNED QUALIFICATIONS TEST FAILED: A5 HR sees % (expected 4)', n; end if;
  npass := npass + 1;

  -- A6 Isolation between businesses: org B sees nothing and cannot add for org A's people
  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  select count(*) into n from public.assigned_qualifications;
  if n <> 0 then reset role; raise exception 'ASSIGNED QUALIFICATIONS TEST FAILED: A6 other business sees records'; end if;
  ok := false;
  begin insert into public.assigned_qualifications (organisation_id, membership_id, name) values (org_a, mk, 'Cross');
  exception when insufficient_privilege then ok := true; end;
  if not ok then reset role; raise exception 'ASSIGNED QUALIFICATIONS TEST FAILED: A6 other business added for org A'; end if;
  ok := false;
  begin insert into public.assigned_qualifications (organisation_id, membership_id, name) values (org_b, mk, 'Cross');
  exception when foreign_key_violation or insufficient_privilege then ok := true; end;
  if not ok then reset role; raise exception 'ASSIGNED QUALIFICATIONS TEST FAILED: A6 org A person filed under org B'; end if;
  ok := false;
  begin perform public.complete_assigned_qualification(q1, null, null, null, null);
  exception when sqlstate 'P0002' or insufficient_privilege then ok := true; end;
  reset role;
  if not ok then raise exception 'ASSIGNED QUALIFICATIONS TEST FAILED: A6 other business completed a record'; end if;
  npass := npass + 1;

  -- A7 Recording the certificate marks it done: the certificate takes the name, provider and type
  perform set_config('request.jwt.claims', c_k, true);
  set local role authenticated;
  ok := false;
  begin perform public.complete_assigned_qualification(q1, null, null, current_date, null);
  exception when insufficient_privilege or sqlstate 'P0002' then ok := true; end;
  reset role;
  if not ok then raise exception 'ASSIGNED QUALIFICATIONS TEST FAILED: A7 team member recorded a certificate'; end if;
  perform set_config('request.jwt.claims', c_d, true);
  set local role authenticated;
  cert := public.complete_assigned_qualification(q1, '  ', null, current_date, current_date + 1095);
  reset role;
  select c.name, c.issuer, c.qualification_type_id, c.membership_id, c.expires_on into rec
  from public.certificates c where c.id = cert;
  if rec.name <> 'Food hygiene level 2' or rec.issuer <> 'Highfield' or rec.qualification_type_id <> t_hyg
     or rec.membership_id <> mk or rec.expires_on <> current_date + 1095 then
    raise exception 'ASSIGNED QUALIFICATIONS TEST FAILED: A7 certificate %', row_to_json(rec);
  end if;
  if (select certificate_id from public.assigned_qualifications where id = q1) is distinct from cert then
    raise exception 'ASSIGNED QUALIFICATIONS TEST FAILED: A7 not marked done';
  end if;
  -- Bad dates are refused and leave nothing behind; done items cannot be completed again
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  ok := false;
  begin perform public.complete_assigned_qualification(q4, 'Allergen awareness', null, current_date, current_date - 5);
  exception when check_violation then ok := true; end;
  if not ok then reset role; raise exception 'ASSIGNED QUALIFICATIONS TEST FAILED: A7 expiry before issue accepted'; end if;
  ok := false;
  begin perform public.complete_assigned_qualification(q1, 'Again', null, null, null);
  exception when sqlstate 'P0001' then ok := true; end;
  reset role;
  if not ok then raise exception 'ASSIGNED QUALIFICATIONS TEST FAILED: A7 completed twice'; end if;
  if (select count(*) from public.certificates where membership_id = mk) <> 1 then
    raise exception 'ASSIGNED QUALIFICATIONS TEST FAILED: A7 stray certificate';
  end if;
  npass := npass + 1;

  -- A8 Only complete_assigned_qualification links a certificate: a direct update of certificate_id is
  -- refused (another person's certificate, or unlinking a done item by hand)
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  insert into public.certificates (organisation_id, membership_id, name) values (org_a, mf, 'Other cert') returning id into cert_f;
  ok := false;
  begin update public.assigned_qualifications set certificate_id = cert_f where id = q4;
  exception when foreign_key_violation or insufficient_privilege then ok := true; end;
  reset role;
  if not ok then raise exception 'ASSIGNED QUALIFICATIONS TEST FAILED: A8 linked another person''s certificate'; end if;
  perform set_config('request.jwt.claims', c_d, true);
  set local role authenticated;
  ok := false;
  begin update public.assigned_qualifications set certificate_id = null where id = q1;
  exception when insufficient_privilege then ok := true; end;
  reset role;
  if not ok or (select certificate_id from public.assigned_qualifications where id = q1) is distinct from cert then
    raise exception 'ASSIGNED QUALIFICATIONS TEST FAILED: A8 manager unlinked a certificate directly';
  end if;
  npass := npass + 1;

  -- A9 Removing the certificate puts the item back to do; archived types cannot be newly set
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  delete from public.certificates where id = cert;
  ok := false;
  begin insert into public.assigned_qualifications (organisation_id, membership_id, name, qualification_type_id)
        values (org_a, mk, 'Old course', t_old);
  exception when sqlstate 'P0001' then ok := true; end;
  reset role;
  if (select certificate_id from public.assigned_qualifications where id = q1) is not null then
    raise exception 'ASSIGNED QUALIFICATIONS TEST FAILED: A9 still done after the certificate was removed';
  end if;
  if not ok then raise exception 'ASSIGNED QUALIFICATIONS TEST FAILED: A9 archived type accepted'; end if;
  npass := npass + 1;

  -- A10 Changes are audited; a manager can remove a record
  perform set_config('request.jwt.claims', c_d, true);
  set local role authenticated;
  delete from public.assigned_qualifications where id = q4;
  get diagnostics n = row_count;
  reset role;
  if n <> 1 then raise exception 'ASSIGNED QUALIFICATIONS TEST FAILED: A10 manager could not remove'; end if;
  select count(*) into n from public.audit_logs
  where organisation_id = org_a and entity_type = 'assigned_qualifications';
  if n < 5 then raise exception 'ASSIGNED QUALIFICATIONS TEST FAILED: A10 audit rows %', n; end if;
  npass := npass + 1;

  raise exception 'ASSIGNED QUALIFICATIONS TESTS PASSED (%/10)', npass;
end;
$t$;
