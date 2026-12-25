-- F&B Hub · Core RLS and authorisation tests
--
-- Self-contained: creates throwaway auth users and organisations, impersonates
-- them, asserts what each may and may not do, then ROLLS BACK everything.
-- The final statement always raises, so nothing is ever committed:
--   success → error message starts with "RLS TESTS PASSED"
--   failure → error message starts with "RLS TEST FAILED"
--
-- Run against a development database only (e.g. via the SQL editor or
-- `psql -f`). Never run against production data.

do $tests$
declare
  ua uuid := gen_random_uuid(); -- owner of org A
  ub uuid := gen_random_uuid(); -- owner of org B
  uc uuid := gen_random_uuid(); -- team member, later manager, in org A
  ud uuid := gen_random_uuid(); -- team member in org A
  org_a uuid;
  org_b uuid;
  loc_a uuid;
  n int;
  ok boolean;
  sfx text := substr(replace(gen_random_uuid()::text, '-', ''), 1, 8);
  passed int := 0;

  -- impersonation helper values
  claims_a text := json_build_object('sub', ua, 'role', 'authenticated')::text;
  claims_b text := json_build_object('sub', ub, 'role', 'authenticated')::text;
  claims_c text := json_build_object('sub', uc, 'role', 'authenticated')::text;
begin
  -- Fixtures (as postgres) ------------------------------------------------------
  insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, created_at, updated_at)
  values
    (ua, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'rls-a-' || sfx || '@example.test', '{"full_name":"Test Owner A"}', now(), now()),
    (ub, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'rls-b-' || sfx || '@example.test', '{"full_name":"Test Owner B"}', now(), now()),
    (uc, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'rls-c-' || sfx || '@example.test', '{}', now(), now()),
    (ud, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'rls-d-' || sfx || '@example.test', '{}', now(), now());
  -- New workspaces need an access grant (since 02/12/2026).
  insert into public.access_grants (email)
  select email from auth.users where email like '%' || sfx || '%@example.test' on conflict do nothing;

  select count(*) into n from public.profiles where id in (ua, ub, uc, ud);
  if n <> 4 then raise exception 'RLS TEST FAILED: profiles not created by auth trigger (%).', n; end if;
  passed := passed + 1;

  -- T1 Owner A creates organisation A -----------------------------------------
  perform set_config('request.jwt.claims', claims_a, true);
  set local role authenticated;
  select id into org_a from public.create_organisation('Test Org A', 'rls-a-' || sfx, '{restaurant}', 'Site A1');
  select id into loc_a from public.locations where organisation_id = org_a;
  if org_a is null or loc_a is null then raise exception 'RLS TEST FAILED: T1 create org A'; end if;
  passed := passed + 1;

  -- T2 Reserved and duplicate slugs are rejected
  ok := false;
  begin perform public.create_organisation('X', 'admin'); exception when others then ok := true; end;
  if not ok then raise exception 'RLS TEST FAILED: T2 reserved slug accepted'; end if;
  ok := false;
  begin perform public.create_organisation('Dup', 'rls-a-' || sfx); exception when others then ok := true; end;
  if not ok then raise exception 'RLS TEST FAILED: T2 duplicate slug accepted'; end if;
  passed := passed + 1;

  -- T3 Direct insert into organisations is not allowed
  ok := false;
  begin insert into public.organisations (name, slug) values ('Sneaky', 'sneaky-' || sfx); exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'RLS TEST FAILED: T3 direct organisation insert allowed'; end if;
  passed := passed + 1;

  -- T4 Owner B creates organisation B
  reset role;
  perform set_config('request.jwt.claims', claims_b, true);
  set local role authenticated;
  select id into org_b from public.create_organisation('Test Org B', 'rls-b-' || sfx, '{pub}', 'Site B1');
  passed := passed + 1;

  -- T5 B cannot read anything belonging to A
  select count(*) into n from public.organisations where id = org_a;
  if n <> 0 then raise exception 'RLS TEST FAILED: T5 B can see org A'; end if;
  select count(*) into n from public.locations where organisation_id = org_a;
  if n <> 0 then raise exception 'RLS TEST FAILED: T5 B can see A locations'; end if;
  select count(*) into n from public.memberships where organisation_id = org_a;
  if n <> 0 then raise exception 'RLS TEST FAILED: T5 B can see A memberships'; end if;
  select count(*) into n from public.roles where organisation_id = org_a;
  if n <> 0 then raise exception 'RLS TEST FAILED: T5 B can see A roles'; end if;
  select count(*) into n from public.audit_logs where organisation_id = org_a;
  if n <> 0 then raise exception 'RLS TEST FAILED: T5 B can see A audit log'; end if;
  select count(*) into n from public.profiles where id = ua;
  if n <> 0 then raise exception 'RLS TEST FAILED: T5 B can see A profile'; end if;
  passed := passed + 1;

  -- T6 B cannot write into A
  ok := false;
  begin insert into public.locations (organisation_id, name) values (org_a, 'Intruder'); exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'RLS TEST FAILED: T6 B inserted a location into A'; end if;
  update public.organisations set name = 'Hacked' where id = org_a;
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'RLS TEST FAILED: T6 B renamed org A'; end if;
  ok := false;
  begin
    insert into public.role_permissions (organisation_id, role_id, permission_key)
    select org_a, id, 'org.manage' from public.roles where organisation_id = org_a limit 1;
    get diagnostics n = row_count;
    ok := (n = 0); -- B cannot even see A's roles, so nothing is inserted
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'RLS TEST FAILED: T6 B granted permissions in A'; end if;
  passed := passed + 1;

  -- Fixture: C and D join org A as team members (Phase 2 will do this via invitations)
  reset role;
  insert into public.memberships (organisation_id, user_id, role_id)
  select org_a, u, r.id from public.roles r, unnest(array[uc, ud]) u
  where r.organisation_id = org_a and r.key = 'team_member';

  -- T7 Team member C: sees org, sees no unassigned locations, cannot administer
  perform set_config('request.jwt.claims', claims_c, true);
  set local role authenticated;
  select count(*) into n from public.organisations where id = org_a;
  if n <> 1 then raise exception 'RLS TEST FAILED: T7 C cannot see own org'; end if;
  select count(*) into n from public.locations where organisation_id = org_a;
  if n <> 0 then raise exception 'RLS TEST FAILED: T7 C sees an unassigned location'; end if;
  update public.organisations set name = 'Renamed by C' where id = org_a;
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'RLS TEST FAILED: T7 C renamed the org'; end if;
  ok := false;
  begin insert into public.locations (organisation_id, name) values (org_a, 'C site'); exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'RLS TEST FAILED: T7 C added a location'; end if;
  select count(*) into n from public.audit_logs where organisation_id = org_a;
  if n <> 0 then raise exception 'RLS TEST FAILED: T7 C can read the audit log'; end if;
  passed := passed + 1;

  -- T8 C cannot promote themselves
  update public.memberships set role_id = (select id from public.roles where organisation_id = org_a and key = 'owner')
  where organisation_id = org_a and user_id = uc;
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'RLS TEST FAILED: T8 C promoted themselves'; end if;
  passed := passed + 1;

  -- T9 Assigned location becomes visible to C
  reset role;
  insert into public.employee_assignments (organisation_id, membership_id, location_id)
  select org_a, m.id, loc_a from public.memberships m where m.organisation_id = org_a and m.user_id = uc;
  perform set_config('request.jwt.claims', claims_c, true);
  set local role authenticated;
  select count(*) into n from public.locations where organisation_id = org_a;
  if n <> 1 then raise exception 'RLS TEST FAILED: T9 C cannot see assigned location'; end if;
  passed := passed + 1;

  -- T10 Manager C may change D, who works at the same property, to supervisor, but not to admin, and
  -- not touch the owner. While D works nowhere C manages, C changes nothing (audit_fixes_test AF1).
  reset role;
  insert into public.employee_assignments (organisation_id, membership_id, location_id)
  select org_a, m.id, loc_a from public.memberships m where m.organisation_id = org_a and m.user_id = ud;
  update public.memberships set role_id = (select id from public.roles where organisation_id = org_a and key = 'manager')
  where organisation_id = org_a and user_id = uc;
  perform set_config('request.jwt.claims', claims_c, true);
  set local role authenticated;

  update public.memberships set role_id = (select id from public.roles where organisation_id = org_a and key = 'supervisor')
  where organisation_id = org_a and user_id = ud;
  get diagnostics n = row_count;
  if n <> 1 then raise exception 'RLS TEST FAILED: T10 manager could not assign supervisor'; end if;

  ok := false;
  begin
    update public.memberships set role_id = (select id from public.roles where organisation_id = org_a and key = 'admin')
    where organisation_id = org_a and user_id = ud;
    get diagnostics n = row_count;
    ok := (n = 0);
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'RLS TEST FAILED: T10 manager escalated someone to admin'; end if;

  update public.memberships set status = 'suspended' where organisation_id = org_a and user_id = ua;
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'RLS TEST FAILED: T10 manager suspended the owner'; end if;
  passed := passed + 1;

  -- T11 Owner A: reads audit log, renames org, sees colleagues
  reset role;
  perform set_config('request.jwt.claims', claims_a, true);
  set local role authenticated;
  select count(*) into n from public.audit_logs where organisation_id = org_a;
  if n = 0 then raise exception 'RLS TEST FAILED: T11 owner sees no audit entries'; end if;
  update public.organisations set name = 'Test Org A Renamed' where id = org_a;
  get diagnostics n = row_count;
  if n <> 1 then raise exception 'RLS TEST FAILED: T11 owner could not rename org'; end if;
  select count(*) into n from public.profiles where id in (uc, ud);
  if n <> 2 then raise exception 'RLS TEST FAILED: T11 owner cannot see colleagues'; end if;
  select count(*) into n from public.profiles where id = ub;
  if n <> 0 then raise exception 'RLS TEST FAILED: T11 owner sees a stranger profile'; end if;
  passed := passed + 1;

  -- T12 Audit log is append-only for clients
  ok := false;
  begin delete from public.audit_logs where organisation_id = org_a; exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'RLS TEST FAILED: T12 audit log deletable'; end if;
  ok := false;
  begin update public.audit_logs set action = 'event' where organisation_id = org_a; exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'RLS TEST FAILED: T12 audit log updatable'; end if;
  passed := passed + 1;

  -- T13 Modules marked coming_soon cannot be enabled
  ok := false;
  begin insert into public.organisation_modules (organisation_id, module_key) values (org_a, 'stock'); exception when insufficient_privilege or raise_exception then ok := true; end;
  if not ok then raise exception 'RLS TEST FAILED: T13 coming-soon module enabled'; end if;
  passed := passed + 1;

  -- T14 Owner cannot be left without an owner
  reset role;
  ok := false;
  begin
    update public.memberships set status = 'suspended' where organisation_id = org_a and user_id = ua;
  exception when raise_exception then ok := true; end;
  if not ok then raise exception 'RLS TEST FAILED: T14 last owner suspended'; end if;
  passed := passed + 1;

  -- T15 anon has no access at all
  set local role anon;
  ok := false;
  begin perform 1 from public.organisations limit 1; exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'RLS TEST FAILED: T15 anon can query organisations'; end if;
  ok := false;
  begin perform public.create_organisation('Anon', 'anon-' || sfx); exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'RLS TEST FAILED: T15 anon can call create_organisation'; end if;
  passed := passed + 1;

  -- T16 Deleting an organisation cascades cleanly (owner guard permits it)
  reset role;
  delete from public.organisations where id = org_b;
  select count(*) into n from public.memberships where organisation_id = org_b;
  if n <> 0 then raise exception 'RLS TEST FAILED: T16 cascade left memberships'; end if;
  passed := passed + 1;

  -- T18 One department of each name at a property: a new one, a rename or a restore onto a name in use is refused;
  --     another property, an archived one and existing duplicates are not touched
  declare
    l1 uuid; l2 uuid; d1 uuid; d2 uuid;
  begin
    insert into public.locations (organisation_id, name) values (org_a, 'T18 one') returning id into l1;
    insert into public.locations (organisation_id, name) values (org_a, 'T18 two') returning id into l2;
    insert into public.departments (organisation_id, location_id, name, kind) values (org_a, l1, 'Bar', 'bar') returning id into d1;
    insert into public.departments (organisation_id, location_id, name, kind) values (org_a, l2, 'Bar', 'bar');
    ok := false;
    begin insert into public.departments (organisation_id, location_id, name, kind) values (org_a, l1, ' bar ', 'other');
    exception when raise_exception then ok := sqlerrm like 'There is already a department called%'; end;
    if not ok then raise exception 'RLS TEST FAILED: T18 second department of the same name'; end if;
    insert into public.departments (organisation_id, location_id, name, kind) values (org_a, l1, 'Snug', 'bar') returning id into d2;
    ok := false;
    begin update public.departments set name = 'BAR' where id = d2; exception when raise_exception then ok := true; end;
    if not ok then raise exception 'RLS TEST FAILED: T18 renamed onto a name in use'; end if;
    update public.departments set archived_at = now() where id = d2;
    update public.departments set name = 'Bar' where id = d2;
    ok := false;
    begin update public.departments set archived_at = null where id = d2; exception when raise_exception then ok := true; end;
    if not ok then raise exception 'RLS TEST FAILED: T18 restored onto a name in use'; end if;
    alter table public.departments disable trigger departments_name_once;
    update public.departments set archived_at = null where id = d2;
    alter table public.departments enable trigger departments_name_once;
    update public.departments set colour = 'red', name = 'Bar' where id = d2;
  end;
  passed := passed + 1;

  raise exception 'RLS TESTS PASSED: % of 18 checks (all changes rolled back)', passed;
end;
$tests$;
