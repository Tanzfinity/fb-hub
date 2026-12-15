-- Taventra Hub · Spa & Wellness v0 tests (16/12/2026): the module and its permissions, the
-- set-up tables (settings, rooms, treatments, who does which treatment, consent and
-- consultation form versions), role limits, anon has nothing, nobody writes the tables
-- directly, isolation between organisations.
-- Plan: docs/superpowers/plans/2026-12-15-spa-wellness-v0.md (Task 1: S1–S4).
-- Self-rolling-back. success → "SPA TESTS PASSED (4/4)". Development database only.
do $t$
declare
  -- uo: owner; um: manager; ut: team member in Spa (therapist); uk: team member in Kitchen;
  -- ub: owner of another business
  uo uuid := gen_random_uuid(); um uuid := gen_random_uuid(); ut uuid := gen_random_uuid();
  uk uuid := gen_random_uuid(); ub uuid := gen_random_uuid();
  sfx text := substr(md5(random()::text), 1, 8);
  org_a uuid; org_b uuid; loc uuid; loc2 uuid; loc_b uuid; dep_spa uuid; dep_kit uuid;
  mm uuid; mt uuid; mk uuid;
  room1 uuid; tr1 uuid; tr2 uuid; f1 uuid; f2 uuid;
  n int; ok boolean; npass int := 0; s text; v_state text;
  c_o text := json_build_object('sub', uo, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_m text := json_build_object('sub', um, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_b text := json_build_object('sub', ub, 'role', 'authenticated', 'aal', 'aal1')::text;
begin
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select x, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'spa-' || substr(x::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[uo, um, ut, uk, ub]) as x;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;

  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  select id into org_a from public.create_organisation('Spa Org A', 'spa-a-' || sfx, '{hotel}', 'Spa Hotel A');
  select id into loc from public.locations where organisation_id = org_a;
  reset role;
  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  select id into org_b from public.create_organisation('Spa Org B', 'spa-b-' || sfx, '{hotel}', 'Spa Hotel B');
  select id into loc_b from public.locations where organisation_id = org_b;
  reset role;
  insert into public.locations (organisation_id, name) values (org_a, 'Spa Hotel A Lodge') returning id into loc2;
  -- Module plans: grant every available module (fixture only), then switch Spa on.
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source)
  select o, 'module', key, 'manual' from public.modules, unnest(array[org_a, org_b]) o where status = 'available';
  insert into public.organisation_modules (organisation_id, module_key)
  select o, 'spa' from unnest(array[org_a, org_b]) o on conflict do nothing;

  insert into public.departments (organisation_id, location_id, name, kind)
  values (org_a, loc, 'Spa', 'other') returning id into dep_spa;
  insert into public.departments (organisation_id, location_id, name, kind)
  values (org_a, loc, 'Kitchen', 'kitchen') returning id into dep_kit;
  insert into public.memberships (organisation_id, user_id, role_id)
  select org_a, x.u, r.id from (values (um, 'manager'), (ut, 'team_member'), (uk, 'team_member')) x(u, k)
  join public.roles r on r.organisation_id = org_a and r.key = x.k;
  select id into mm from public.memberships where organisation_id = org_a and user_id = um;
  select id into mt from public.memberships where organisation_id = org_a and user_id = ut;
  select id into mk from public.memberships where organisation_id = org_a and user_id = uk;
  insert into public.employee_assignments (organisation_id, membership_id, location_id, department_id)
  values (org_a, mt, loc, dep_spa), (org_a, mk, loc, dep_kit);

  -- S1 The module and its four keys; default grants; spa.consult goes to nobody
  if not exists (select 1 from public.modules where key = 'spa' and status = 'available' and department_scoped) then
    raise exception 'SPA TEST FAILED: S1 module missing';
  end if;
  select count(*) into n from public.permissions where module_key = 'spa'
    and key in ('spa.view', 'spa.book', 'spa.manage', 'spa.consult');
  if n <> 4 then raise exception 'SPA TEST FAILED: S1 permissions (%)', n; end if;
  if exists (select 1 from public.role_template_permissions where permission_key = 'spa.consult')
     or exists (select 1 from public.role_permissions where permission_key = 'spa.consult') then
    raise exception 'SPA TEST FAILED: S1 spa.consult granted by default';
  end if;
  if exists (select c.role_key from public.role_template_permissions c where c.permission_key = 'checklists.complete'
             except select x.role_key from public.role_template_permissions x where x.permission_key = 'spa.view')
     or exists (select c.role_key from public.role_template_permissions c where c.permission_key = 'checklists.complete'
             except select x.role_key from public.role_template_permissions x where x.permission_key = 'spa.book') then
    raise exception 'SPA TEST FAILED: S1 view/book not with checklists.complete';
  end if;
  select string_agg(r, ',' order by r) into s
  from (select role_key r from public.role_template_permissions where permission_key = 'spa.manage') q;
  if s is distinct from 'admin,general_manager,owner' then
    raise exception 'SPA TEST FAILED: S1 spa.manage templates %', s;
  end if;
  select string_agg(x.u::text || ':' || x.p, ',') into s
  from (values (uo, 'spa.manage', true), (um, 'spa.book', true), (um, 'spa.manage', false),
               (ut, 'spa.view', true), (ut, 'spa.book', true), (ut, 'spa.consult', false)) x(u, p, expected)
  where x.expected <> exists (select 1 from public.memberships m
                              join public.role_permissions rp on rp.role_id = m.role_id and rp.permission_key = x.p
                              where m.organisation_id = org_a and m.user_id = x.u);
  if s is not null then raise exception 'SPA TEST FAILED: S1 role permissions %', s; end if;
  npass := npass + 1;

  -- S2 Set-up: manage saves; book-only is refused; treatment codes unique per property
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  perform public.spa_save_settings(org_a, loc, dep_spa, 10);
  room1 := public.spa_save_room(org_a, null, loc, 'Treatment room 1', 'treatment', false);
  tr1 := public.spa_save_treatment(org_a, null, loc, 'Swedish massage', 60, true, 'MASS60', false);
  perform public.spa_set_therapist_treatments(org_a, mt, array[tr1]);
  select count(*) into n from public.spa_therapist_treatments where membership_id = mt and treatment_id = tr1;
  if n <> 1 or room1 is null or tr1 is null then raise exception 'SPA TEST FAILED: S2 set-up not saved'; end if;
  ok := false;
  begin
    perform public.spa_save_treatment(org_a, null, loc, 'Deep tissue', 60, true, 'MASS60', false);
  exception when unique_violation then ok := true;
  end;
  if not ok then raise exception 'SPA TEST FAILED: S2 duplicate code accepted'; end if;
  tr2 := public.spa_save_treatment(org_a, null, loc2, 'Swedish massage', 60, true, 'MASS60', false);
  if tr2 is null then raise exception 'SPA TEST FAILED: S2 code at another property refused'; end if;
  reset role;
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  ok := false;
  begin
    perform public.spa_save_room(org_a, null, loc, 'Nail bar', 'nail_bar', false);
  exception when insufficient_privilege then
    get stacked diagnostics s = message_text;
    ok := s = 'You cannot change the spa set-up.';
  end;
  if not ok then raise exception 'SPA TEST FAILED: S2 book-only member changed the set-up'; end if;
  reset role;
  npass := npass + 1;

  -- S3 Form versions: numbered, immutable, consultation questions validated
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  f1 := public.spa_publish_consent_form(org_a, loc, 'Treatment consent', 'I agree to the treatment.');
  f2 := public.spa_publish_consent_form(org_a, loc, 'Treatment consent', 'I agree to the treatment as described.');
  select string_agg(version::text, ',' order by version) into s from public.spa_consent_form_versions where location_id = loc;
  if s is distinct from '1,2' then raise exception 'SPA TEST FAILED: S3 versions %', s; end if;
  ok := false;
  begin
    update public.spa_consent_form_versions set body = 'changed' where id = f1;
  exception when insufficient_privilege then ok := true;
  end;
  if not ok then raise exception 'SPA TEST FAILED: S3 published form changed'; end if;
  ok := false;
  begin
    perform public.spa_publish_consult_form(org_a, loc, '[{"id":"q1","text":"Pregnant?","type":"maybe"}]'::jsonb);
  exception when invalid_parameter_value then ok := true;
  end;
  if not ok then raise exception 'SPA TEST FAILED: S3 bad question type accepted'; end if;
  ok := false;
  begin
    perform public.spa_publish_consult_form(org_a, loc, '{"id":"q1"}'::jsonb);
  exception when invalid_parameter_value then ok := true;
  end;
  if not ok then raise exception 'SPA TEST FAILED: S3 non-array questions accepted'; end if;
  perform public.spa_publish_consult_form(org_a, loc,
    '[{"id":"q1","text":"Are you pregnant?","type":"yes_no"},{"id":"q2","text":"Any allergies?","type":"text"}]'::jsonb);
  select count(*) into n from public.spa_consult_form_versions where location_id = loc and version = 1;
  if n <> 1 then raise exception 'SPA TEST FAILED: S3 consultation form not published'; end if;
  reset role;
  npass := npass + 1;

  -- S4 Isolation, anon has nothing, no direct writes
  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  select (select count(*) from public.spa_rooms where organisation_id = org_a)
       + (select count(*) from public.spa_treatments where organisation_id = org_a)
       + (select count(*) from public.spa_consent_form_versions where organisation_id = org_a)
       + (select count(*) from public.spa_consult_form_versions where organisation_id = org_a)
       + (select count(*) from public.spa_settings where organisation_id = org_a)
       + (select count(*) from public.spa_therapist_treatments where organisation_id = org_a) into n;
  if n <> 0 then raise exception 'SPA TEST FAILED: S4 other business sees % rows', n; end if;
  ok := false;
  begin
    perform public.spa_save_room(org_a, null, loc, 'Sneaky room', 'other', false);
  exception when insufficient_privilege then ok := true;
  end;
  if not ok then raise exception 'SPA TEST FAILED: S4 other business changed the set-up'; end if;
  reset role;
  foreach s in array array['public.spa_settings', 'public.spa_rooms', 'public.spa_treatments',
                           'public.spa_therapist_treatments', 'public.spa_consent_form_versions',
                           'public.spa_consult_form_versions'] loop
    if has_table_privilege('anon', s, 'select,insert,update,delete') then
      raise exception 'SPA TEST FAILED: S4 anon has access to %', s;
    end if;
    if has_table_privilege('authenticated', s, 'insert') or has_table_privilege('authenticated', s, 'update')
       or has_table_privilege('authenticated', s, 'delete') then
      raise exception 'SPA TEST FAILED: S4 direct write on %', s;
    end if;
  end loop;
  select string_agg(p.proname, ',') into s from pg_proc p join pg_namespace ns on ns.oid = p.pronamespace
  where ns.nspname = 'public' and p.proname like 'spa\_%' and has_function_privilege('anon', p.oid, 'execute');
  if s is not null then raise exception 'SPA TEST FAILED: S4 anon can run %', s; end if;
  npass := npass + 1;

  raise exception 'SPA TESTS PASSED (%/4)', npass;
end
$t$;
