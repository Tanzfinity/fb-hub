-- Taventra Hub · Competency compliance tests (09/12/2026). Qualification types, required
-- qualifications by role and department, the link from certificates to a type, the
-- compliance functions (valid, expiring, expired, missing), department scope, role limits,
-- isolation between organisations, anon, the Action Centre signals and the audited export.
-- Records of externally obtained qualifications only: no training of any kind.
-- Self-rolling-back. success → "COMPETENCY TESTS PASSED (16/16)". Development database only.
do $t$
declare
  -- uo: owner; ud: department manager (kitchen); uv: supervisor at the site (no department);
  -- uk: team member in the kitchen; uf: team member front of house; ub: owner of another business;
  -- ul: department manager placed at the whole site (no department), so location-wide
  uo uuid := gen_random_uuid(); ud uuid := gen_random_uuid(); uv uuid := gen_random_uuid();
  uk uuid := gen_random_uuid(); uf uuid := gen_random_uuid(); ub uuid := gen_random_uuid();
  ul uuid := gen_random_uuid(); ml uuid;
  sfx text := substr(md5(random()::text), 1, 8);
  org_a uuid; org_b uuid; loc uuid; kitchen uuid; foh uuid; foh_b uuid;
  md uuid; mv uuid; mk uuid; mf uuid; mo uuid; r_team uuid; r_team_b uuid;
  t_hyg uuid; t_aid uuid; t_alg uuid; t_fire uuid; t_lic uuid; t_b uuid; req uuid;
  today date; n int; ok boolean; npass int := 0; s text; rec record;
  c_o text := json_build_object('sub', uo, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_d text := json_build_object('sub', ud, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_v text := json_build_object('sub', uv, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_k text := json_build_object('sub', uk, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_f text := json_build_object('sub', uf, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_b text := json_build_object('sub', ub, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_l text := json_build_object('sub', ul, 'role', 'authenticated', 'aal', 'aal1')::text;
begin
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select x, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'cc-' || substr(x::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[uo, ud, uv, uk, uf, ub, ul]) as x;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;

  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  select id into org_a from public.create_organisation('CC Org A', 'cc-a-' || sfx, '{restaurant}', 'Site A');
  select id into loc from public.locations where organisation_id = org_a;
  reset role;
  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  select id into org_b from public.create_organisation('CC Org B', 'cc-b-' || sfx, '{restaurant}', 'Site B');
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
  insert into public.departments (organisation_id, name, kind)
  values (org_b, 'Front of house', 'foh') returning id into foh_b;
  insert into public.memberships (organisation_id, user_id, role_id)
  select org_a, x.u, r.id from (values (ud, 'department_manager'), (ul, 'department_manager'), (uv, 'supervisor'), (uk, 'team_member'), (uf, 'team_member')) x(u, k)
  join public.roles r on r.organisation_id = org_a and r.key = x.k;
  select id into mo from public.memberships where organisation_id = org_a and user_id = uo;
  select id into md from public.memberships where organisation_id = org_a and user_id = ud;
  select id into mv from public.memberships where organisation_id = org_a and user_id = uv;
  select id into ml from public.memberships where organisation_id = org_a and user_id = ul;
  select id into mk from public.memberships where organisation_id = org_a and user_id = uk;
  select id into mf from public.memberships where organisation_id = org_a and user_id = uf;
  select id into r_team from public.roles where organisation_id = org_a and key = 'team_member';
  select id into r_team_b from public.roles where organisation_id = org_b and key = 'team_member';
  insert into public.employee_assignments (organisation_id, membership_id, location_id, department_id)
  values (org_a, md, loc, kitchen), (org_a, mv, loc, null), (org_a, mk, loc, kitchen), (org_a, mf, loc, foh), (org_a, ml, loc, null);
  today := private.org_today(org_a);

  -- C1 Anonymous visitors have nothing: no table access, no functions
  if has_table_privilege('anon', 'public.qualification_types', 'select,insert,update,delete')
     or has_table_privilege('anon', 'public.qualification_requirements', 'select,insert,update,delete')
     or has_function_privilege('anon', 'public.competency_compliance(uuid, integer)', 'execute')
     or has_function_privilege('anon', 'public.competency_compliance_items(uuid, integer)', 'execute') then
    raise exception 'COMPETENCY TEST FAILED: C1 anon has access';
  end if;
  if has_table_privilege('authenticated', 'public.qualification_types', 'delete')
     or has_table_privilege('authenticated', 'public.qualification_requirements', 'update') then
    raise exception 'COMPETENCY TEST FAILED: C1 unexpected write grant';
  end if;
  npass := npass + 1;

  -- C2 Only staff managers add qualification types; names are unique ignoring case and spaces
  foreach s in array array[c_k, c_v] loop
    perform set_config('request.jwt.claims', s, true);
    set local role authenticated;
    ok := false;
    begin insert into public.qualification_types (organisation_id, name) values (org_a, 'Food hygiene level 2');
    exception when insufficient_privilege then ok := true; end;
    reset role;
    if not ok then raise exception 'COMPETENCY TEST FAILED: C2 non-manager added a type'; end if;
  end loop;
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  insert into public.qualification_types (organisation_id, name, description)
  values (org_a, 'Food hygiene level 2', 'Level 2 Food Hygiene and Safety') returning id into t_hyg;
  insert into public.qualification_types (organisation_id, name) values (org_a, 'First aid at work') returning id into t_aid;
  insert into public.qualification_types (organisation_id, name) values (org_a, 'Allergen awareness') returning id into t_alg;
  insert into public.qualification_types (organisation_id, name) values (org_a, 'Fire marshal') returning id into t_fire;
  insert into public.qualification_types (organisation_id, name) values (org_a, 'Personal licence') returning id into t_lic;
  ok := false;
  begin insert into public.qualification_types (organisation_id, name) values (org_a, ' FIRST  AID   AT WORK ');
  exception when unique_violation then ok := true; end;
  reset role;
  if not ok then raise exception 'COMPETENCY TEST FAILED: C2 duplicate type name accepted'; end if;
  npass := npass + 1;

  -- C3 Requirements: the owner sets them for a role, a department or both; a department
  -- manager only for their own department; team members and supervisors not at all
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  insert into public.qualification_requirements (organisation_id, qualification_type_id, role_id)
  values (org_a, t_hyg, r_team);                                         -- every team member
  insert into public.qualification_requirements (organisation_id, qualification_type_id, role_id, department_id)
  values (org_a, t_aid, r_team, kitchen);                               -- kitchen team members
  insert into public.qualification_requirements (organisation_id, qualification_type_id)
  values (org_a, t_fire);                                                -- everyone
  ok := false;
  begin insert into public.qualification_requirements (organisation_id, qualification_type_id, role_id)
        values (org_a, t_hyg, r_team);
  exception when unique_violation then ok := true; end;
  if not ok then reset role; raise exception 'COMPETENCY TEST FAILED: C3 duplicate requirement accepted'; end if;
  reset role;
  perform set_config('request.jwt.claims', c_d, true);
  set local role authenticated;
  insert into public.qualification_requirements (organisation_id, qualification_type_id, department_id)
  values (org_a, t_alg, kitchen) returning id into req;                 -- own department: allowed
  ok := false;
  begin insert into public.qualification_requirements (organisation_id, qualification_type_id, department_id)
        values (org_a, t_lic, foh);
  exception when insufficient_privilege then ok := true; end;
  if not ok then reset role; raise exception 'COMPETENCY TEST FAILED: C3 department manager set another department'; end if;
  ok := false;
  begin insert into public.qualification_requirements (organisation_id, qualification_type_id)
        values (org_a, t_lic);
  exception when insufficient_privilege then ok := true; end;
  reset role;
  if not ok then raise exception 'COMPETENCY TEST FAILED: C3 department manager set an organisation-wide requirement'; end if;
  foreach s in array array[c_k, c_v] loop
    perform set_config('request.jwt.claims', s, true);
    set local role authenticated;
    ok := false;
    begin insert into public.qualification_requirements (organisation_id, qualification_type_id, department_id)
          values (org_a, t_lic, kitchen);
    exception when insufficient_privilege then ok := true; end;
    reset role;
    if not ok then raise exception 'COMPETENCY TEST FAILED: C3 non-manager set a requirement'; end if;
  end loop;
  npass := npass + 1;

  -- C4 Isolation between organisations: nothing visible, nothing writable, no cross links
  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  select count(*) into n from public.qualification_types where organisation_id = org_a;
  if n <> 0 then reset role; raise exception 'COMPETENCY TEST FAILED: C4 other business sees % types', n; end if;
  select count(*) into n from public.qualification_requirements where organisation_id = org_a;
  if n <> 0 then reset role; raise exception 'COMPETENCY TEST FAILED: C4 other business sees % requirements', n; end if;
  select count(*) into n from public.competency_compliance_items(org_a, 30);
  if n <> 0 then reset role; raise exception 'COMPETENCY TEST FAILED: C4 other business sees % compliance rows', n; end if;
  ok := false;
  begin insert into public.qualification_types (organisation_id, name) values (org_a, 'Intruder');
  exception when insufficient_privilege then ok := true; end;
  if not ok then reset role; raise exception 'COMPETENCY TEST FAILED: C4 type added to another business'; end if;
  insert into public.qualification_types (organisation_id, name) values (org_b, 'Food hygiene level 2') returning id into t_b;
  ok := false;
  begin insert into public.qualification_requirements (organisation_id, qualification_type_id, role_id)
        values (org_b, t_b, r_team);
  exception when foreign_key_violation or insufficient_privilege then ok := true; end;
  if not ok then reset role; raise exception 'COMPETENCY TEST FAILED: C4 requirement used another business''s role'; end if;
  ok := false;
  begin insert into public.qualification_requirements (organisation_id, qualification_type_id, department_id)
        values (org_b, t_hyg, foh_b);
  exception when foreign_key_violation or insufficient_privilege then ok := true; end;
  reset role;
  if not ok then raise exception 'COMPETENCY TEST FAILED: C4 requirement used another business''s type'; end if;
  ok := false;
  begin insert into public.certificates (organisation_id, membership_id, name, qualification_type_id)
        values (org_a, mk, 'Food hygiene level 2', t_b);
  exception when foreign_key_violation then ok := true; end;
  if not ok then raise exception 'COMPETENCY TEST FAILED: C4 certificate linked to another business''s type'; end if;
  npass := npass + 1;

  -- Certificates for the kitchen team member (uk):
  --   food hygiene: an expired one and a newer valid one (linked by type)
  --   first aid: expires in 20 days, matched by name only (no type link, different case)
  --   allergen awareness: expired, linked
  --   fire marshal: none (missing)
  -- Front of house (uf): fire marshal valid with no expiry; food hygiene missing.
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  insert into public.certificates (organisation_id, membership_id, name, issued_on, expires_on, qualification_type_id) values
    (org_a, mk, 'Food Hygiene L2', today - 1200, today - 100, t_hyg),
    (org_a, mk, 'Food Hygiene L2 (renewed)', today - 99, today + 900, t_hyg),
    (org_a, mk, 'Allergen awareness', today - 800, today - 1, t_alg),
    (org_a, mf, 'Fire marshal', today - 10, null, t_fire);
  insert into public.certificates (organisation_id, membership_id, name, issued_on, expires_on)
  values (org_a, mk, '  first  AID at work ', today - 1000, today + 20);
  reset role;

  -- C5 Statuses per person and qualification (the owner sees everyone)
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  select status into s from public.competency_compliance_items(org_a, 30) where membership_id = mk and qualification_type_id = t_hyg;
  if s is distinct from 'valid' then reset role; raise exception 'COMPETENCY TEST FAILED: C5 hygiene is % not valid', s; end if;
  select status into s from public.competency_compliance_items(org_a, 30) where membership_id = mk and qualification_type_id = t_aid;
  if s is distinct from 'expiring' then reset role; raise exception 'COMPETENCY TEST FAILED: C5 first aid is % not expiring', s; end if;
  select status into s from public.competency_compliance_items(org_a, 30) where membership_id = mk and qualification_type_id = t_alg;
  if s is distinct from 'expired' then reset role; raise exception 'COMPETENCY TEST FAILED: C5 allergen is % not expired', s; end if;
  select status into s from public.competency_compliance_items(org_a, 30) where membership_id = mk and qualification_type_id = t_fire;
  if s is distinct from 'missing' then reset role; raise exception 'COMPETENCY TEST FAILED: C5 fire marshal is % not missing', s; end if;
  select count(*) into n from public.competency_compliance_items(org_a, 30) where membership_id = mk;
  if n <> 4 then reset role; raise exception 'COMPETENCY TEST FAILED: C5 kitchen member has % requirements, expected 4', n; end if;
  -- Front of house: hygiene (team role) and fire (everyone); not first aid or allergens (kitchen only)
  select count(*) into n from public.competency_compliance_items(org_a, 30) where membership_id = mf;
  if n <> 2 then reset role; raise exception 'COMPETENCY TEST FAILED: C5 front of house has % requirements, expected 2', n; end if;
  select status into s from public.competency_compliance_items(org_a, 30) where membership_id = mf and qualification_type_id = t_fire;
  if s is distinct from 'valid' then reset role; raise exception 'COMPETENCY TEST FAILED: C5 no-expiry certificate is % not valid', s; end if;
  -- The department manager is in the kitchen but not a team member: allergens and fire only
  select count(*) into n from public.competency_compliance_items(org_a, 30) where membership_id = md;
  if n <> 2 then reset role; raise exception 'COMPETENCY TEST FAILED: C5 department manager has % requirements, expected 2', n; end if;
  select certificate_id into req from public.competency_compliance_items(org_a, 30) where membership_id = mk and qualification_type_id = t_hyg;
  select expires_on into today from public.certificates where id = req;
  if today <> private.org_today(org_a) + 900 then reset role; raise exception 'COMPETENCY TEST FAILED: C5 hygiene did not pick the newest certificate'; end if;
  today := private.org_today(org_a);
  reset role;
  npass := npass + 1;

  -- C6 Archived types stop being required; the window is a parameter (and is bounded)
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  select status into s from public.competency_compliance_items(org_a, 10) where membership_id = mk and qualification_type_id = t_aid;
  if s is distinct from 'valid' then reset role; raise exception 'COMPETENCY TEST FAILED: C6 20 days away is % with a 10-day window', s; end if;
  ok := false;
  begin perform public.competency_compliance_items(org_a, 5000);
  exception when sqlstate 'P0001' then ok := true; end;
  if not ok then reset role; raise exception 'COMPETENCY TEST FAILED: C6 window of 5000 days accepted'; end if;
  update public.qualification_types set archived_at = now() where id = t_lic;
  insert into public.qualification_requirements (organisation_id, qualification_type_id, role_id) values (org_a, t_lic, r_team);
  select count(*) into n from public.competency_compliance_items(org_a, 30) where qualification_type_id = t_lic;
  if n <> 0 then reset role; raise exception 'COMPETENCY TEST FAILED: C6 archived type still required (% rows)', n; end if;
  reset role;
  npass := npass + 1;

  -- C7 Summary per person: required, valid, expiring, expired, missing, compliant
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  select * into rec from public.competency_compliance(org_a, 30) where membership_id = mk;
  if rec.required <> 4 or rec.valid <> 1 or rec.expiring <> 1 or rec.expired <> 1 or rec.missing <> 1 or rec.compliant then
    reset role; raise exception 'COMPETENCY TEST FAILED: C7 kitchen summary %', rec;
  end if;
  select * into rec from public.competency_compliance(org_a, 30) where membership_id = mf;
  if rec.required <> 2 or rec.valid <> 1 or rec.missing <> 1 or rec.compliant then
    reset role; raise exception 'COMPETENCY TEST FAILED: C7 front of house summary %', rec;
  end if;
  -- People with no requirement are listed as compliant with nothing required
  select * into rec from public.competency_compliance(org_a, 30) where membership_id = mo;
  if rec.membership_id is null or rec.required <> 1 then
    reset role; raise exception 'COMPETENCY TEST FAILED: C7 owner summary %', rec;
  end if;
  reset role;
  npass := npass + 1;

  -- C8 Department scope and role limits: the kitchen manager sees the kitchen (and
  -- themselves), the supervisor sees the whole site, team members see only themselves
  perform set_config('request.jwt.claims', c_d, true);
  set local role authenticated;
  select count(distinct membership_id) into n from public.competency_compliance(org_a, 30) where membership_id in (mk, mf);
  if n <> 1 or not exists (select 1 from public.competency_compliance(org_a, 30) where membership_id = mk) then
    reset role; raise exception 'COMPETENCY TEST FAILED: C8 department manager sees % of kitchen + front of house', n;
  end if;
  reset role;
  perform set_config('request.jwt.claims', c_v, true);
  set local role authenticated;
  select count(*) into n from public.competency_compliance(org_a, 30) where membership_id in (mk, mf, md);
  if n <> 3 then reset role; raise exception 'COMPETENCY TEST FAILED: C8 supervisor sees % people at the site', n; end if;
  reset role;
  perform set_config('request.jwt.claims', c_k, true);
  set local role authenticated;
  select count(*) into n from public.competency_compliance(org_a, 30) where membership_id <> mk;
  if n <> 0 then reset role; raise exception 'COMPETENCY TEST FAILED: C8 team member sees % other people', n; end if;
  select count(*) into n from public.competency_compliance_items(org_a, 30) where membership_id = mk;
  if n <> 4 then reset role; raise exception 'COMPETENCY TEST FAILED: C8 team member sees % own rows', n; end if;
  -- team members read requirement definitions but cannot remove them
  delete from public.qualification_requirements where organisation_id = org_a;
  get diagnostics n = row_count;
  reset role;
  if n <> 0 then raise exception 'COMPETENCY TEST FAILED: C8 team member removed % requirements', n; end if;
  npass := npass + 1;

  -- C9 With the Staff module off nothing is visible or writable
  delete from public.organisation_modules where organisation_id = org_a and module_key = 'staff';
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  select count(*) into n from public.competency_compliance_items(org_a, 30);
  if n <> 0 then reset role; raise exception 'COMPETENCY TEST FAILED: C9 module off, % rows', n; end if;
  select count(*) into n from public.qualification_types where organisation_id = org_a;
  if n <> 0 then reset role; raise exception 'COMPETENCY TEST FAILED: C9 module off, % types visible', n; end if;
  ok := false;
  begin insert into public.qualification_types (organisation_id, name) values (org_a, 'Module off');
  exception when insufficient_privilege then ok := true; end;
  reset role;
  if not ok then raise exception 'COMPETENCY TEST FAILED: C9 module off, type added'; end if;
  insert into public.organisation_modules (organisation_id, module_key) values (org_a, 'staff');
  npass := npass + 1;

  -- C10 Action Centre: missing and expired required qualifications; an expired certificate
  -- that backs a requirement shows once (as qualification_expired), an expiring one stays
  -- certificate_expiring
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  select count(*) into n from public.action_items(org_a) where kind = 'qualification_missing' and title = 'Fire marshal';
  if n < 2 then reset role; raise exception 'COMPETENCY TEST FAILED: C10 owner sees % missing fire marshal items', n; end if;
  select count(*) into n from public.action_items(org_a) where kind = 'qualification_expired' and title = 'Allergen awareness';
  if n <> 1 then reset role; raise exception 'COMPETENCY TEST FAILED: C10 owner sees % expired allergen items', n; end if;
  select count(*) into n from public.action_items(org_a) where kind = 'certificate_expiring' and title = 'Allergen awareness';
  if n <> 0 then reset role; raise exception 'COMPETENCY TEST FAILED: C10 expired required certificate shown twice'; end if;
  select count(*) into n from public.action_items(org_a) where kind = 'certificate_expiring' and title like '%first%AID%';
  if n <> 1 then reset role; raise exception 'COMPETENCY TEST FAILED: C10 expiring certificate missing (%)', n; end if;
  reset role;
  perform set_config('request.jwt.claims', c_f, true);
  set local role authenticated;
  select count(*) into n from public.action_items(org_a) where kind in ('qualification_missing', 'qualification_expired');
  if n <> 1 then reset role; raise exception 'COMPETENCY TEST FAILED: C10 front of house sees % items (own only)', n; end if;
  reset role;
  if (select count(*) from private.action_kind_modules where kind in ('qualification_missing', 'qualification_expired') and module_key = 'staff') <> 2 then
    raise exception 'COMPETENCY TEST FAILED: C10 kinds not linked to the Staff module';
  end if;
  npass := npass + 1;

  -- C11 Linking a certificate to a type: managers may set it; it is kept on the certificate
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  update public.certificates set qualification_type_id = t_aid where membership_id = mk and name like '%first%AID%';
  get diagnostics n = row_count;
  if n <> 1 then reset role; raise exception 'COMPETENCY TEST FAILED: C11 link not saved'; end if;
  reset role;
  perform set_config('request.jwt.claims', c_k, true);
  set local role authenticated;
  update public.certificates set qualification_type_id = t_hyg where membership_id = mk;
  get diagnostics n = row_count;
  reset role;
  if n <> 0 then raise exception 'COMPETENCY TEST FAILED: C11 team member relinked % certificates', n; end if;
  npass := npass + 1;

  -- C12 The CSV export is recorded; only people with staff.view may make it
  perform set_config('request.jwt.claims', c_k, true);
  set local role authenticated;
  ok := false;
  begin perform public.log_export(org_a, 'competency', jsonb_build_object('format', 'csv', 'rows', 3));
  exception when insufficient_privilege then ok := true; end;
  reset role;
  if not ok then raise exception 'COMPETENCY TEST FAILED: C12 team member exported'; end if;
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  perform public.log_export(org_a, 'competency', jsonb_build_object('format', 'csv', 'rows', 3, 'secret', 'x'));
  reset role;
  select count(*) into n from public.audit_logs
  where organisation_id = org_a and entity_type = 'export' and changes ->> 'kind' = 'competency'
    and (changes ->> 'rows')::int = 3 and not (changes ? 'secret');
  if n <> 1 then raise exception 'COMPETENCY TEST FAILED: C12 export not recorded (%)', n; end if;
  npass := npass + 1;

  -- C13 Only managers with every department may rename, archive or restore a type (it
  -- changes requirements across the business); department and location-wide managers cannot
  foreach s in array array[c_d, c_l] loop
    perform set_config('request.jwt.claims', s, true);
    set local role authenticated;
    update public.qualification_types set archived_at = now() where id = t_fire;
    get diagnostics n = row_count;
    if n <> 0 then reset role; raise exception 'COMPETENCY TEST FAILED: C13 department-scoped manager archived a type'; end if;
    update public.qualification_types set name = 'Renamed' where id = t_hyg;
    get diagnostics n = row_count;
    if n <> 0 then reset role; raise exception 'COMPETENCY TEST FAILED: C13 department-scoped manager renamed a type'; end if;
    update public.qualification_types set archived_at = null where id = t_lic;
    get diagnostics n = row_count;
    reset role;
    if n <> 0 then raise exception 'COMPETENCY TEST FAILED: C13 department-scoped manager restored a type'; end if;
  end loop;
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  update public.qualification_types set description = 'Checked' where id = t_fire;
  get diagnostics n = row_count;
  reset role;
  if n <> 1 then raise exception 'COMPETENCY TEST FAILED: C13 owner could not edit a type'; end if;
  npass := npass + 1;

  -- C14 Requirements follow the department rule: a manager placed at the whole site may set
  -- and remove them for any department there, but not for the whole business; a department
  -- manager cannot remove whole-business or other departments' requirements
  perform set_config('request.jwt.claims', c_l, true);
  set local role authenticated;
  insert into public.qualification_requirements (organisation_id, qualification_type_id, department_id)
  values (org_a, t_alg, foh) returning id into req;
  ok := false;
  begin insert into public.qualification_requirements (organisation_id, qualification_type_id, role_id)
        values (org_a, t_alg, r_team);
  exception when insufficient_privilege then ok := true; end;
  if not ok then reset role; raise exception 'COMPETENCY TEST FAILED: C14 location-wide manager set a business-wide requirement'; end if;
  reset role;
  perform set_config('request.jwt.claims', c_d, true);
  set local role authenticated;
  delete from public.qualification_requirements where id = req;   -- front of house: not theirs
  get diagnostics n = row_count;
  if n <> 0 then reset role; raise exception 'COMPETENCY TEST FAILED: C14 kitchen manager removed a front of house requirement'; end if;
  delete from public.qualification_requirements where organisation_id = org_a and department_id is null;
  get diagnostics n = row_count;
  reset role;
  if n <> 0 then raise exception 'COMPETENCY TEST FAILED: C14 department manager removed % business-wide requirements', n; end if;
  perform set_config('request.jwt.claims', c_l, true);
  set local role authenticated;
  delete from public.qualification_requirements where id = req;
  get diagnostics n = row_count;
  reset role;
  if n <> 1 then raise exception 'COMPETENCY TEST FAILED: C14 location-wide manager could not remove their requirement'; end if;
  npass := npass + 1;

  -- C15 A certificate cannot be linked to an archived type (t_lic was archived in C6)
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  ok := false;
  begin insert into public.certificates (organisation_id, membership_id, name, qualification_type_id)
        values (org_a, mf, 'Personal licence', t_lic);
  exception when sqlstate 'P0001' then ok := true; end;
  if not ok then reset role; raise exception 'COMPETENCY TEST FAILED: C15 certificate linked to an archived type'; end if;
  ok := false;
  begin update public.certificates set qualification_type_id = t_lic where membership_id = mf;
  exception when sqlstate 'P0001' then ok := true; end;
  if not ok then reset role; raise exception 'COMPETENCY TEST FAILED: C15 certificate relinked to an archived type'; end if;
  -- an existing link survives the type being archived later; other edits still work
  update public.qualification_types set archived_at = now() where id = t_alg;
  update public.certificates set issuer = 'Council' where membership_id = mk and qualification_type_id = t_alg;
  get diagnostics n = row_count;
  reset role;
  if n <> 1 then raise exception 'COMPETENCY TEST FAILED: C15 unrelated edit blocked (%)', n; end if;
  npass := npass + 1;

  -- C16 Another business changes nothing and sees no items; anon has no column grants either
  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  update public.qualification_types set name = 'Hijack' where organisation_id = org_a;
  get diagnostics n = row_count;
  if n <> 0 then reset role; raise exception 'COMPETENCY TEST FAILED: C16 other business renamed % types', n; end if;
  delete from public.qualification_requirements where organisation_id = org_a;
  get diagnostics n = row_count;
  if n <> 0 then reset role; raise exception 'COMPETENCY TEST FAILED: C16 other business removed % requirements', n; end if;
  update public.certificates set qualification_type_id = null where organisation_id = org_a;
  get diagnostics n = row_count;
  if n <> 0 then reset role; raise exception 'COMPETENCY TEST FAILED: C16 other business unlinked % certificates', n; end if;
  select count(*) into n from public.action_items(org_a) where kind in ('qualification_missing', 'qualification_expired');
  reset role;
  if n <> 0 then raise exception 'COMPETENCY TEST FAILED: C16 other business sees % items', n; end if;
  if has_any_column_privilege('anon', 'public.qualification_types', 'select,insert,update')
     or has_any_column_privilege('anon', 'public.qualification_requirements', 'select,insert,update')
     or has_column_privilege('anon', 'public.certificates', 'qualification_type_id', 'select,insert,update') then
    raise exception 'COMPETENCY TEST FAILED: C16 anon has column grants';
  end if;
  npass := npass + 1;

  raise exception 'COMPETENCY TESTS PASSED (%/16)', npass;
end;
$t$;
