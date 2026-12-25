-- Taventra Hub · employee_assignments guard (bug fix, 04/12/2026).
-- A people manager without locations.access_all can't widen their own access,
-- reach another property, or change a more senior person's assignments.
-- Self-rolling-back. success → "ASSIGNMENT GUARD TESTS PASSED". Development database only.
do $t$
declare
  uo uuid := gen_random_uuid(); ug uuid := gen_random_uuid(); ut uuid := gen_random_uuid();
  ux uuid := gen_random_uuid();
  sfx text := substr(md5(random()::text), 1, 8);
  org_a uuid; loc_a uuid; loc_b uuid; mg uuid; mt uuid; mx uuid; dep uuid; n int; ok boolean; passed int := 0;
  c_o text := json_build_object('sub', uo, 'role', 'authenticated')::text;
  c_g text := json_build_object('sub', ug, 'role', 'authenticated')::text;
begin
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select x, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'ag-' || substr(x::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[uo, ug, ut, ux]) as x;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;

  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  select id into org_a from public.create_organisation('AG Org', 'ag-' || sfx, '{restaurant}', 'Site A');
  select id into loc_a from public.locations where organisation_id = org_a;
  reset role;
  insert into public.locations (organisation_id, name) values (org_a, 'Site B') returning id into loc_b;
  insert into public.departments (organisation_id, location_id, name, kind) values (org_a, loc_a, 'AG Bar', 'bar') returning id into dep;
  insert into public.memberships (organisation_id, user_id, role_id)
  select org_a, x.u, r.id from (values (ug, 'general_manager'), (ut, 'team_member'), (ux, 'admin')) x(u, k)
  join public.roles r on r.organisation_id = org_a and r.key = x.k;
  select id into mg from public.memberships where organisation_id = org_a and user_id = ug;
  select id into mt from public.memberships where organisation_id = org_a and user_id = ut;
  select id into mx from public.memberships where organisation_id = org_a and user_id = ux;
  insert into public.employee_assignments (organisation_id, membership_id, location_id)
  values (org_a, mg, loc_a), (org_a, mt, loc_a), (org_a, mx, loc_a);

  -- G1 A General Manager can't give themselves another property
  perform set_config('request.jwt.claims', c_g, true);
  set local role authenticated;
  ok := false;
  begin insert into public.employee_assignments (organisation_id, membership_id, location_id) values (org_a, mg, loc_b);
  exception when insufficient_privilege then ok := true; end;
  if not ok then reset role; raise exception 'ASSIGNMENT GUARD TEST FAILED: G1 manager added own property'; end if;
  passed := passed + 1;

  -- G2 ... nor move their own assignment
  ok := false;
  begin update public.employee_assignments set location_id = loc_b where membership_id = mg;
  exception when insufficient_privilege then ok := true; end;
  if not ok then reset role; raise exception 'ASSIGNMENT GUARD TEST FAILED: G2 manager moved own assignment'; end if;
  passed := passed + 1;

  -- G3 ... nor give a team member a property they don't run
  ok := false;
  begin insert into public.employee_assignments (organisation_id, membership_id, location_id) values (org_a, mt, loc_b);
  exception when insufficient_privilege then ok := true; end;
  if not ok then reset role; raise exception 'ASSIGNMENT GUARD TEST FAILED: G3 manager assigned to another property'; end if;
  passed := passed + 1;

  -- G4 ... nor remove a more senior person's access
  ok := false;
  begin delete from public.employee_assignments where membership_id = mx;
  exception when insufficient_privilege then ok := true; end;
  if not ok then reset role; raise exception 'ASSIGNMENT GUARD TEST FAILED: G4 manager removed an admin'; end if;
  passed := passed + 1;

  -- G5 ... but can still manage their own team at their own property: the new place first, then the
  -- old one goes (without a place of work the person would be out of reach, audit_fixes_test AF13)
  insert into public.employee_assignments (organisation_id, membership_id, location_id, department_id)
  values (org_a, mt, loc_a, dep);
  delete from public.employee_assignments where membership_id = mt and department_id is null;
  get diagnostics n = row_count;
  reset role;
  if n <> 1 then raise exception 'ASSIGNMENT GUARD TEST FAILED: G5 manager could not manage their team (%)', n; end if;
  passed := passed + 1;

  -- G6 The owner (all properties) can assign anyone anywhere, including the manager
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  insert into public.employee_assignments (organisation_id, membership_id, location_id) values (org_a, mg, loc_b);
  reset role;
  if not exists (select 1 from public.employee_assignments where membership_id = mg and location_id = loc_b) then
    raise exception 'ASSIGNMENT GUARD TEST FAILED: G6 owner could not assign';
  end if;
  passed := passed + 1;

  raise exception 'ASSIGNMENT GUARD TESTS PASSED (%/6)', passed;
end;
$t$;
