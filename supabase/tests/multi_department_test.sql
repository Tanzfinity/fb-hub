-- Taventra Hub · A person can work in one, two or more departments (22/12/2026).
-- employee_assignments holds one row per property and department; set_member_departments()
-- replaces the departments at one property in one step, and invitations can carry more than
-- one department. Department scoping follows every department a person works in.
-- M13/M14 (review fix): is_primary keeps its person-level meaning (home property, used by sickness
-- cost, performance summary and new starters); the main department at each property is
-- is_main_department. set_member_departments and accept_invitation never move someone's home.
-- Self-rolling-back. success → "MULTI DEPARTMENT TESTS PASSED (n/n)". Development database only.
do $t$
declare
  uo uuid := gen_random_uuid();  -- owner
  ug uuid := gen_random_uuid();  -- general manager (people.manage, every department)
  ub uuid := gen_random_uuid();  -- department manager, Bar
  uk uuid := gen_random_uuid();  -- department manager, Kitchen
  us uuid := gen_random_uuid();  -- department manager, Spa
  up uuid := gen_random_uuid();  -- team member who works in Bar and Kitchen
  uq uuid := gen_random_uuid();  -- people manager limited to Bar (custom role)
  ui uuid := gen_random_uuid();  -- invited person
  ux uuid := gen_random_uuid();  -- owner of another business
  uh uuid := gen_random_uuid();  -- person whose home property is Site A, also at Site B
  uw uuid := gen_random_uuid();  -- person with no assignment yet
  sfx text := substr(md5(random()::text), 1, 8);
  org_a uuid; org_b uuid; loc uuid; loc2 uuid; d_bar uuid; d_kit uuid; d_spa uuid; d_far uuid; d_b uuid;
  m_p uuid; m_q uuid; m_i uuid; m_h uuid; m_w uuid; r_scoped uuid; r_team uuid; pos uuid; bar_row uuid;
  n int; ok boolean; v text; tok text; passed int := 0;
  c_o text := json_build_object('sub', uo, 'role', 'authenticated')::text;
  c_g text := json_build_object('sub', ug, 'role', 'authenticated')::text;
  c_b text := json_build_object('sub', ub, 'role', 'authenticated')::text;
  c_k text := json_build_object('sub', uk, 'role', 'authenticated')::text;
  c_s text := json_build_object('sub', us, 'role', 'authenticated')::text;
  c_p text := json_build_object('sub', up, 'role', 'authenticated')::text;
  c_q text := json_build_object('sub', uq, 'role', 'authenticated')::text;
  c_i text := json_build_object('sub', ui, 'role', 'authenticated')::text;
  c_x text := json_build_object('sub', ux, 'role', 'authenticated')::text;
begin
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select x, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'md-' || substr(x::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[uo, ug, ub, uk, us, up, uq, ui, ux, uh, uw]) as x;
  insert into public.access_grants (email)
  select email from auth.users where email like '%-' || sfx || '@example.test' on conflict do nothing;

  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  select id into org_a from public.create_organisation('MD Org', 'md-a-' || sfx, '{hotel}', 'Site A');
  perform set_config('request.jwt.claims', c_x, true);
  select id into org_b from public.create_organisation('MD Other', 'md-b-' || sfx, '{restaurant}', 'Site X');
  reset role;
  select id into loc from public.locations where organisation_id = org_a;
  insert into public.locations (organisation_id, name) values (org_a, 'Site B') returning id into loc2;
  insert into public.departments (organisation_id, location_id, name, kind) values
    (org_a, loc, 'Bar', 'bar'), (org_a, loc, 'Kitchen', 'kitchen'), (org_a, loc, 'Spa', 'other'),
    (org_a, loc2, 'Far Kitchen', 'kitchen');
  select id into d_bar from public.departments where organisation_id = org_a and name = 'Bar';
  select id into d_kit from public.departments where organisation_id = org_a and name = 'Kitchen';
  select id into d_spa from public.departments where organisation_id = org_a and name = 'Spa';
  select id into d_far from public.departments where organisation_id = org_a and name = 'Far Kitchen';
  insert into public.departments (organisation_id, location_id, name, kind)
  select org_b, l.id, 'Other Bar', 'bar' from public.locations l where l.organisation_id = org_b returning id into d_b;
  select id into r_team from public.roles where organisation_id = org_a and key = 'team_member';
  select id into pos from public.job_positions where organisation_id = org_a and archived_at is null order by name limit 1;

  -- A people manager limited to Bar: the team member's permissions plus people.manage.
  insert into public.roles (organisation_id, key, name) values (org_a, 'md_scoped_' || sfx, 'Bar people manager')
  returning id into r_scoped;
  insert into public.role_permissions (organisation_id, role_id, permission_key)
  select org_a, r_scoped, rp.permission_key from public.role_permissions rp where rp.role_id = r_team
  union select org_a, r_scoped, 'people.manage' union select org_a, r_scoped, 'people.view';

  insert into public.memberships (organisation_id, user_id, role_id)
  select org_a, x.u, coalesce(r.id, r_scoped)
  from (values (ug, 'general_manager'), (ub, 'department_manager'), (uk, 'department_manager'),
               (us, 'department_manager'), (up, 'team_member'), (uq, null)) x(u, k)
  left join public.roles r on r.organisation_id = org_a and r.key = x.k;
  select id into m_p from public.memberships where organisation_id = org_a and user_id = up;
  select id into m_q from public.memberships where organisation_id = org_a and user_id = uq;
  insert into public.employee_assignments (organisation_id, membership_id, location_id, department_id)
  select org_a, m.id, loc, x.d
  from (values (ug, null::uuid), (ub, d_bar), (uk, d_kit), (us, d_spa), (up, d_bar), (uq, d_bar)) x(u, d)
  join public.memberships m on m.organisation_id = org_a and m.user_id = x.u;
  update public.employee_assignments set job_position_id = pos where membership_id = m_p;
  select id into bar_row from public.employee_assignments where membership_id = m_p and department_id = d_bar;

  -- M1 A General Manager gives the team member Bar and Kitchen, Kitchen as their main one
  perform set_config('request.jwt.claims', c_g, true);
  set local role authenticated;
  perform public.set_member_departments(m_p, loc, array[d_bar, d_kit], d_kit);
  reset role;
  select count(*) into n from public.employee_assignments where membership_id = m_p and location_id = loc;
  if n <> 2
     or not exists (select 1 from public.employee_assignments where id = bar_row)  -- Bar row kept as it was
     or (select count(*) from public.employee_assignments where membership_id = m_p and is_main_department) <> 1
     or not (select is_main_department from public.employee_assignments where membership_id = m_p and department_id = d_kit)
     or (select count(*) from public.employee_assignments where membership_id = m_p and is_primary) <> 1  -- first home
     or (select job_position_id from public.employee_assignments where membership_id = m_p and department_id = d_kit) is distinct from pos then
    raise exception 'MULTI DEPARTMENT TEST FAILED: M1 % rows, departments not saved as asked', n;
  end if;
  passed := passed + 1;

  -- M2 Both department managers see the person; the Spa manager does not
  foreach v in array array['bar', 'kitchen', 'spa'] loop
    perform set_config('request.jwt.claims', case v when 'bar' then c_b when 'kitchen' then c_k else c_s end, true);
    set local role authenticated;
    ok := m_p in (select private.rls_viewable_members('staff.view'));
    reset role;
    if ok <> (v <> 'spa') then
      raise exception 'MULTI DEPARTMENT TEST FAILED: M2 % manager sees the person: %', v, ok;
    end if;
  end loop;
  passed := passed + 1;

  -- M3 The person's own access follows all their departments
  perform set_config('request.jwt.claims', c_p, true);
  set local role authenticated;
  if not private.can_access_department(org_a, loc, d_bar) or not private.can_access_department(org_a, loc, d_kit)
     or private.can_access_department(org_a, loc, d_spa)
     or (select count(*) from private.rls_department_assignments() where department_id in (d_bar, d_kit)) <> 2 then
    reset role; raise exception 'MULTI DEPARTMENT TEST FAILED: M3 own access does not follow both departments';
  end if;
  reset role;
  passed := passed + 1;

  -- M4 Staff cannot change their own departments
  perform set_config('request.jwt.claims', c_p, true);
  set local role authenticated;
  ok := false;
  begin perform public.set_member_departments(m_p, loc, array[d_bar, d_kit, d_spa], null);
  exception when insufficient_privilege then ok := true; end;
  if ok then
    ok := false;
    begin insert into public.employee_assignments (organisation_id, membership_id, location_id, department_id)
      values (org_a, m_p, loc, d_spa);
    exception when insufficient_privilege then ok := true; end;
  end if;
  reset role;
  if not ok or exists (select 1 from public.employee_assignments where membership_id = m_p and department_id = d_spa) then
    raise exception 'MULTI DEPARTMENT TEST FAILED: M4 staff changed their own departments';
  end if;
  passed := passed + 1;

  -- M5 A people manager limited to Bar can add Bar but not Spa, and can't take someone out of Kitchen
  perform set_config('request.jwt.claims', c_q, true);
  set local role authenticated;
  ok := false;
  begin perform public.set_member_departments(m_p, loc, array[d_bar, d_kit, d_spa], null);
  exception when insufficient_privilege then ok := true; end;
  if not ok then reset role; raise exception 'MULTI DEPARTMENT TEST FAILED: M5 scoped manager added Spa'; end if;
  ok := false;
  begin perform public.set_member_departments(m_p, loc, array[d_bar], null);
  exception when insufficient_privilege then ok := true; end;
  if not ok then reset role; raise exception 'MULTI DEPARTMENT TEST FAILED: M5 scoped manager removed Kitchen'; end if;
  -- ... and saving what is already there changes nothing (no error)
  perform public.set_member_departments(m_p, loc, array[d_kit, d_bar], null);
  reset role;
  if (select count(*) from public.employee_assignments where membership_id = m_p) <> 2 then
    raise exception 'MULTI DEPARTMENT TEST FAILED: M5 unchanged save altered rows';
  end if;
  passed := passed + 1;

  -- M6 Only departments at that property: another property's or business's department is refused
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  foreach v in array array['far', 'other_business', 'primary_not_chosen', 'too_many'] loop
    ok := false;
    begin
      case v
        when 'far' then perform public.set_member_departments(m_p, loc, array[d_bar, d_far], null);
        when 'other_business' then perform public.set_member_departments(m_p, loc, array[d_b], null);
        when 'primary_not_chosen' then perform public.set_member_departments(m_p, loc, array[d_bar], d_kit);
        else perform public.set_member_departments(m_p, loc, (select array_agg(d_bar) from generate_series(1, 51)), null);
      end case;
    exception when raise_exception or insufficient_privilege or invalid_parameter_value then ok := true; end;
    if not ok then reset role; raise exception 'MULTI DEPARTMENT TEST FAILED: M6 % accepted', v; end if;
  end loop;
  reset role;
  passed := passed + 1;

  -- M7 Switching the main department moves the flag; whole property and "not here" work
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  perform public.set_member_departments(m_p, loc, array[d_bar, d_kit], d_bar);
  reset role;
  if (select count(*) from public.employee_assignments where membership_id = m_p and is_main_department) <> 1
     or not (select is_main_department from public.employee_assignments where id = bar_row)
     or not (select is_primary from public.employee_assignments where membership_id = m_p and department_id = d_kit) then
    raise exception 'MULTI DEPARTMENT TEST FAILED: M7 main department did not move';
  end if;
  set local role authenticated;
  perform public.set_member_departments(m_p, loc2, '{}'::uuid[], null);   -- whole of Site B
  perform public.set_member_departments(m_p, loc, array[d_kit], null);     -- Kitchen only: main moves to it
  reset role;
  if (select count(*) from public.employee_assignments where membership_id = m_p and location_id = loc2 and department_id is null) <> 1
     or (select count(*) from public.employee_assignments where membership_id = m_p and location_id = loc) <> 1
     or not (select is_main_department from public.employee_assignments where membership_id = m_p and location_id = loc)
     or (select count(*) from public.employee_assignments where membership_id = m_p and location_id = loc2 and is_main_department) <> 0 then
    raise exception 'MULTI DEPARTMENT TEST FAILED: M7 whole property / single department';
  end if;
  set local role authenticated;
  perform public.set_member_departments(m_p, loc2, null, null);            -- no longer at Site B
  reset role;
  if exists (select 1 from public.employee_assignments where membership_id = m_p and location_id = loc2) then
    raise exception 'MULTI DEPARTMENT TEST FAILED: M7 "not here" kept a row';
  end if;
  passed := passed + 1;

  -- M8 Cross-tenant: another business can neither change nor see the person's departments
  perform set_config('request.jwt.claims', c_x, true);
  set local role authenticated;
  ok := false;
  begin perform public.set_member_departments(m_p, loc, array[d_bar, d_kit], null);
  exception when insufficient_privilege or raise_exception then ok := true; end;
  select count(*) into n from public.employee_assignments where membership_id = m_p;
  reset role;
  if not ok or n <> 0 then
    raise exception 'MULTI DEPARTMENT TEST FAILED: M8 other business (% rows seen)', n;
  end if;
  passed := passed + 1;

  -- M9 anon has nothing
  if has_function_privilege('anon', 'public.set_member_departments(uuid, uuid, uuid[], uuid)', 'execute')
     or has_table_privilege('anon', 'public.employee_assignments', 'select')
     or has_function_privilege('anon', 'public.create_invitation(uuid, text, uuid, uuid, text, uuid[])', 'execute') then
    raise exception 'MULTI DEPARTMENT TEST FAILED: M9 anon has access';
  end if;
  passed := passed + 1;

  -- M10 Single-department behaviour still works: one row, one department, as before
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  delete from public.employee_assignments where membership_id = m_p;
  insert into public.employee_assignments (organisation_id, membership_id, location_id, department_id)
  values (org_a, m_p, loc, d_bar);
  reset role;
  perform set_config('request.jwt.claims', c_k, true);
  set local role authenticated;
  ok := m_p in (select private.rls_viewable_members('staff.view'));
  reset role;
  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  if ok or m_p not in (select private.rls_viewable_members('staff.view')) then
    reset role; raise exception 'MULTI DEPARTMENT TEST FAILED: M10 single department scoping changed';
  end if;
  reset role;
  passed := passed + 1;

  -- M11 An invitation can carry several departments; accepting adds each, the first as the main one
  tok := md5(random()::text) || md5(random()::text);
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  perform public.create_invitation(org_a, 'md-' || substr(ui::text, 1, 8) || '-' || sfx || '@example.test', r_team, loc,
    encode(sha256(convert_to(tok, 'UTF8')), 'hex'), array[d_kit, d_bar]);
  perform set_config('request.jwt.claims', c_i, true);
  perform public.accept_invitation(tok);
  reset role;
  select id into m_i from public.memberships where organisation_id = org_a and user_id = ui;
  if (select count(*) from public.employee_assignments where membership_id = m_i and location_id = loc and department_id in (d_kit, d_bar)) <> 2
     or not (select is_main_department and is_primary from public.employee_assignments where membership_id = m_i and department_id = d_kit)
     or (select is_main_department or is_primary from public.employee_assignments where membership_id = m_i and department_id = d_bar) then
    raise exception 'MULTI DEPARTMENT TEST FAILED: M11 invitation departments not applied';
  end if;
  passed := passed + 1;

  -- M12 An invitation's departments must be at its property and within the inviter's reach;
  -- the old five-argument call (no departments) still works
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  foreach v in array array['far', 'no_property', 'repeat'] loop
    ok := false;
    begin
      perform public.create_invitation(org_a, v || '-' || sfx || '@example.test', r_team,
        case when v = 'no_property' then null else loc end,
        encode(sha256(convert_to(md5(random()::text) || md5(random()::text), 'UTF8')), 'hex'),
        case v when 'far' then array[d_bar, d_far] when 'repeat' then array[d_bar, d_bar] else array[d_bar] end);
    exception when raise_exception or insufficient_privilege then ok := true; end;
    if not ok then reset role; raise exception 'MULTI DEPARTMENT TEST FAILED: M12 % accepted', v; end if;
  end loop;
  perform public.create_invitation(p_org => org_a, p_email => 'plain-' || sfx || '@example.test', p_role => r_team,
    p_location => loc, p_token_hash => encode(sha256(convert_to(md5(random()::text) || md5(random()::text), 'UTF8')), 'hex'));
  reset role;
  perform set_config('request.jwt.claims', c_q, true);
  set local role authenticated;
  ok := false;
  begin
    perform public.create_invitation(org_a, 'scoped-' || sfx || '@example.test', r_team, loc,
      encode(sha256(convert_to(md5(random()::text) || md5(random()::text), 'UTF8')), 'hex'), array[d_bar, d_spa]);
  exception when insufficient_privilege then ok := true; end;
  reset role;
  if not ok then raise exception 'MULTI DEPARTMENT TEST FAILED: M12 scoped manager invited into Spa'; end if;
  passed := passed + 1;

  -- M13 Choosing a main department at another property never moves the person's home property
  insert into public.memberships (organisation_id, user_id, role_id) values (org_a, uh, r_team) returning id into m_h;
  insert into public.memberships (organisation_id, user_id, role_id) values (org_a, uw, r_team) returning id into m_w;
  -- Site B row first (older, not home), then the home row at Site A.
  insert into public.employee_assignments (organisation_id, membership_id, location_id, department_id, is_primary, created_at)
  values (org_a, m_h, loc2, null, false, now() - interval '1 day'),
         (org_a, m_h, loc, d_bar, true, now());
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  perform public.set_member_departments(m_h, loc2, array[d_far], d_far);
  perform public.set_member_departments(m_w, loc, array[d_bar, d_kit], d_kit);  -- first assignment
  reset role;
  -- The home pick used by sickness cost, performance summary and new starters.
  if (select ea.location_id from public.employee_assignments ea where ea.membership_id = m_h
      order by ea.is_primary desc, ea.created_at, ea.id limit 1) <> loc
     or (select count(*) from public.employee_assignments where membership_id = m_h and is_primary) <> 1 then
    raise exception 'MULTI DEPARTMENT TEST FAILED: M13 home property moved to Site B';
  end if;
  if (select count(*) from public.employee_assignments where membership_id = m_w and is_primary) <> 1 then
    raise exception 'MULTI DEPARTMENT TEST FAILED: M13 first assignment has no home row';
  end if;
  if not (select is_main_department from public.employee_assignments where membership_id = m_h and department_id = d_far)
     or not (select is_main_department from public.employee_assignments where membership_id = m_w and department_id = d_kit)
     or (select is_main_department from public.employee_assignments where membership_id = m_w and department_id = d_bar) then
    raise exception 'MULTI DEPARTMENT TEST FAILED: M13 main department not recorded per property';
  end if;
  passed := passed + 1;

  -- M13 also: leaving the home property, leaves a home at a remaining workplace
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  perform public.set_member_departments(m_h, loc, null, null);
  reset role;
  if (select array_agg(ea.location_id) from public.employee_assignments ea where ea.membership_id = m_h and ea.is_primary)
     is distinct from array[loc2] then
    raise exception 'MULTI DEPARTMENT TEST FAILED: M13 no home after moving to Site B';
  end if;
  -- The same when the manager who takes them out has no reach at Site B, where the remaining row is.
  update public.employee_assignments set is_primary = false where membership_id = m_h;
  insert into public.employee_assignments (organisation_id, membership_id, location_id, department_id, is_primary)
  values (org_a, m_h, loc, d_bar, true);
  perform set_config('request.jwt.claims', c_g, true);
  set local role authenticated;
  perform public.set_member_departments(m_h, loc, null, null);
  reset role;
  if (select array_agg(ea.location_id) from public.employee_assignments ea where ea.membership_id = m_h and ea.is_primary)
     is distinct from array[loc2] then
    raise exception 'MULTI DEPARTMENT TEST FAILED: M13 no home when a site manager takes them out';
  end if;

  -- M14 Accepting another invitation at a property where they already have a main department
  -- adds the department without a second main row or a second home
  tok := md5(random()::text) || md5(random()::text);
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  perform public.create_invitation(org_a, 'md-' || substr(ui::text, 1, 8) || '-' || sfx || '@example.test', r_team, loc,
    encode(sha256(convert_to(tok, 'UTF8')), 'hex'), array[d_spa]);
  perform set_config('request.jwt.claims', c_i, true);
  perform public.accept_invitation(tok);
  reset role;
  if not exists (select 1 from public.employee_assignments where membership_id = m_i and department_id = d_spa)
     or (select count(*) from public.employee_assignments where membership_id = m_i and is_primary) <> 1 then
    raise exception 'MULTI DEPARTMENT TEST FAILED: M14 second invitation added a second home row';
  end if;
  if (select count(*) from public.employee_assignments where membership_id = m_i and location_id = loc and is_main_department) <> 1
     or not (select is_main_department from public.employee_assignments where membership_id = m_i and department_id = d_kit) then
    raise exception 'MULTI DEPARTMENT TEST FAILED: M14 second main department at one property';
  end if;
  passed := passed + 1;

  raise exception 'MULTI DEPARTMENT TESTS PASSED (%/14)', passed;
end;
$t$;
