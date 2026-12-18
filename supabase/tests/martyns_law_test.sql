-- Taventra Hub · Martyn's Law readiness tests (standard tier).
-- Design: docs/superpowers/specs/2026-12-18-martyns-law-readiness-design.md (owner approved 18/12/2026).
-- Capacity per site, the four procedure SOPs and drill checklists linked to the site, staff awareness
-- counts, last drill per site, the SIA notification log and the Action Centre drill item.
-- Dates are relative to the business's today, so the suite does not depend on the date or time.
-- Self-rolling-back. success → "MARTYNS LAW TESTS PASSED (15/15)". Development database only.
do $t$
declare
  uo uuid := gen_random_uuid(); um uuid := gen_random_uuid(); ut uuid := gen_random_uuid();
  ub uuid := gen_random_uuid();
  sfx text := substr(md5(random()::text), 1, 8);
  org_a uuid; org_b uuid; loc uuid; loc2 uuid; loc_b uuid; mm uuid; mt uuid;
  today date; item uuid; obl uuid;
  sops uuid[] := '{}'; vers uuid[] := '{}'; tpls uuid[] := '{}'; tvers uuid[] := '{}';
  sops_b uuid[] := '{}'; tpls_b uuid[] := '{}';
  d uuid; v uuid; i int; n int; passed int := 0; rec record; ok boolean;
  c_o text := json_build_object('sub', uo, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_m text := json_build_object('sub', um, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_t text := json_build_object('sub', ut, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_b text := json_build_object('sub', ub, 'role', 'authenticated', 'aal', 'aal1')::text;
  fns text[] := array[
    'public.mlaw_save_site(uuid, uuid, integer, text, integer)',
    'public.mlaw_link_pack(uuid, uuid, uuid[], uuid[])',
    'public.mlaw_record_notice(uuid, uuid, date, text, text)',
    'public.mlaw_readiness(uuid)'];
  f text;
begin
  -- M1 Functions and tables exist; signed-in users can call and read, anonymous visitors cannot;
  -- nobody writes the tables directly (M4 below checks the policies as well)
  foreach f in array fns loop
    if to_regprocedure(f) is null then
      raise exception 'MARTYNS LAW TEST FAILED: M1 % does not exist', f;
    end if;
    if has_function_privilege('anon', f, 'execute') or not has_function_privilege('authenticated', f, 'execute') then
      raise exception 'MARTYNS LAW TEST FAILED: M1 wrong grants on %', f;
    end if;
  end loop;
  if to_regclass('public.mlaw_sites') is null or to_regclass('public.mlaw_sia_notices') is null then
    raise exception 'MARTYNS LAW TEST FAILED: M1 tables missing';
  end if;
  if has_table_privilege('anon', 'public.mlaw_sites', 'select')
     or has_table_privilege('anon', 'public.mlaw_sia_notices', 'select') then
    raise exception 'MARTYNS LAW TEST FAILED: M1 anon can read';
  end if;
  passed := passed + 1;

  -- Fixtures: org A (owner O, manager M and team member T both assigned to Site A), Site A2,
  -- org B (owner B).
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select x, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'ml-' || substr(x::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[uo, um, ut, ub]) as x;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  select id into org_a from public.create_organisation('Martyn A', 'ml-a-' || sfx, '{restaurant}', 'Site A');
  reset role;
  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  select id into org_b from public.create_organisation('Martyn B', 'ml-b-' || sfx, '{restaurant}', 'Site B');
  reset role;
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source)
  select o, 'module', key, 'manual' from public.modules cross join unnest(array[org_a, org_b]) o where status = 'available';
  insert into public.organisation_modules (organisation_id, module_key)
  select o, 'regulatory_intelligence' from unnest(array[org_a, org_b]) o on conflict do nothing;
  today := private.org_today(org_a);
  select id into loc from public.locations where organisation_id = org_a;
  select id into loc_b from public.locations where organisation_id = org_b;
  insert into public.locations (organisation_id, name) values (org_a, 'Site A2') returning id into loc2;
  insert into public.memberships (organisation_id, user_id, role_id)
  select org_a, x.u, r.id
  from (values (um, 'manager'), (ut, 'team_member')) x(u, k)
  join public.roles r on r.organisation_id = org_a and r.key = x.k;
  select id into mm from public.memberships where organisation_id = org_a and user_id = um;
  select id into mt from public.memberships where organisation_id = org_a and user_id = ut;
  insert into public.employee_assignments (organisation_id, membership_id, location_id, is_primary)
  values (org_a, mm, loc, true), (org_a, mt, loc, true);

  -- The pack's records, made as the database owner (the app makes them as the signed-in user):
  -- four published SOPs and four on-demand checklist templates at Site A; the same for org B.
  for i in 1..4 loop
    insert into public.sop_documents (organisation_id, title) values (org_a, 'Procedure ' || i) returning id into d;
    insert into public.sop_versions (organisation_id, document_id, version_no, status, body, published_at, target_location_ids)
    values (org_a, d, 1, 'published', 'Adapt this to your venue.', now(), array[loc]) returning id into v;
    update public.sop_documents set current_version_id = v where id = d;
    sops := sops || d; vers := vers || v;
    insert into public.checklist_templates (organisation_id, location_id, name, category, frequency)
    values (org_a, loc, 'Drill ' || i, 'safety', 'on_demand') returning id into d;
    insert into public.checklist_template_versions (organisation_id, template_id, version_no) values (org_a, d, 1) returning id into v;
    update public.checklist_templates set current_version_id = v where id = d;
    tpls := tpls || d; tvers := tvers || v;
    insert into public.sop_documents (organisation_id, title) values (org_b, 'Other ' || i) returning id into d;
    sops_b := sops_b || d;
    insert into public.checklist_templates (organisation_id, location_id, name, category, frequency)
    values (org_b, loc_b, 'Other drill ' || i, 'safety', 'on_demand') returning id into d;
    tpls_b := tpls_b || d;
  end loop;

  -- M5 The manager saves Site A's capacity; it is stored
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  perform public.mlaw_save_site(org_a, loc, 350, 'Licence capacity 350', 6);
  select count(*) into n from public.mlaw_sites
  where location_id = loc and expected_capacity = 350 and capacity_note = 'Licence capacity 350' and drill_every_months = 6;
  reset role;
  if n <> 1 then raise exception 'MARTYNS LAW TEST FAILED: M5 capacity not stored (%)', n; end if;
  passed := passed + 1;

  -- M6 Out-of-range capacity and drill interval are refused with 22023
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  foreach i in array array[0, 100001] loop
    ok := false;
    begin perform public.mlaw_save_site(org_a, loc, i, 'x', 6); exception when sqlstate '22023' then ok := true; end;
    if not ok then reset role; raise exception 'MARTYNS LAW TEST FAILED: M6 capacity % accepted', i; end if;
  end loop;
  ok := false;
  begin perform public.mlaw_save_site(org_a, loc, 300, 'x', 5); exception when sqlstate '22023' then ok := true; end;
  reset role;
  if not ok then raise exception 'MARTYNS LAW TEST FAILED: M6 drill interval 5 accepted'; end if;
  passed := passed + 1;

  -- M3 A team member without regulatory.protect cannot read or save
  perform set_config('request.jwt.claims', c_t, true);
  set local role authenticated;
  select count(*) into n from public.mlaw_sites;
  ok := false;
  begin perform public.mlaw_save_site(org_a, loc, 300, 'x', 6); exception when sqlstate '42501' then ok := true; end;
  if ok then
    ok := false;
    begin perform * from public.mlaw_readiness(org_a); exception when sqlstate '42501' then ok := true; end;
  end if;
  reset role;
  if n <> 0 or not ok then raise exception 'MARTYNS LAW TEST FAILED: M3 team member read % rows or was not refused', n; end if;
  passed := passed + 1;

  -- M4 Nobody writes the tables directly
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  ok := false;
  begin
    insert into public.mlaw_sites (location_id, organisation_id, expected_capacity) values (loc2, org_a, 10);
  exception when insufficient_privilege then ok := true; end;
  if ok then
    ok := false;
    begin
      insert into public.mlaw_sia_notices (organisation_id, location_id, notified_on, reason)
      values (org_a, loc, today, 'became_responsible');
    exception when insufficient_privilege then ok := true; end;
  end if;
  reset role;
  if not ok then raise exception 'MARTYNS LAW TEST FAILED: M4 direct insert allowed'; end if;
  passed := passed + 1;

  -- M7 Linking needs exactly four of each, all from the same business
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  ok := false;
  begin perform public.mlaw_link_pack(org_a, loc, sops[1:3], tpls); exception when sqlstate '22023' then ok := true; end;
  if ok then
    ok := false;
    begin perform public.mlaw_link_pack(org_a, loc, sops_b, tpls); exception when sqlstate '22023' then ok := true; end;
  end if;
  if ok then
    ok := false;
    begin perform public.mlaw_link_pack(org_a, loc, sops, tpls_b); exception when sqlstate '22023' then ok := true; end;
  end if;
  reset role;
  if not ok then raise exception 'MARTYNS LAW TEST FAILED: M7 bad pack accepted'; end if;
  passed := passed + 1;

  -- M13 Linking the pack links it to the business's Martyn's Law obligation, when there is one
  insert into public.reg_items (canonical_url, title, doc_type)
  values ('https://www.legislation.gov.uk/ukpga/2025/10', 'Terrorism (Protection of Premises) Act 2025', 'legislation')
  on conflict (canonical_url) do nothing;
  select id into item from public.reg_items where canonical_url = 'https://www.legislation.gov.uk/ukpga/2025/10';
  insert into public.reg_obligations (organisation_id, item_id, requirement)
  values (org_a, item, 'Public protection procedures for the premises') returning id into obl;
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  perform public.mlaw_link_pack(org_a, loc, sops, tpls);
  reset role;
  select count(*) into n from public.reg_control_links
  where obligation_id = obl and ((kind = 'sop' and ref_id = any (sops)) or (kind = 'checklist_template' and ref_id = any (tpls)));
  if n <> 8 then raise exception 'MARTYNS LAW TEST FAILED: M13 expected 8 control links, got %', n; end if;
  passed := passed + 1;

  -- M8 The pack cannot be linked twice for the same site
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  ok := false;
  begin perform public.mlaw_link_pack(org_a, loc, sops, tpls); exception when sqlstate '22023' then ok := true; end;
  reset role;
  if not ok then raise exception 'MARTYNS LAW TEST FAILED: M8 second link accepted'; end if;
  passed := passed + 1;

  -- M9 Awareness: one of the two people at Site A has acknowledged the evacuation procedure
  insert into public.sop_acknowledgements (organisation_id, version_id, user_id) values (org_a, vers[1], ut);
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  select * into rec from public.mlaw_readiness(org_a) r where r.location_id = loc and r.procedure = 0;
  reset role;
  if rec.aware is distinct from 1 or rec.staff is distinct from 2 or rec.sop_published is distinct from true
     or rec.expected_capacity is distinct from 350 then
    raise exception 'MARTYNS LAW TEST FAILED: M9 got aware % staff % published %', rec.aware, rec.staff, rec.sop_published;
  end if;
  passed := passed + 1;

  -- M10 A drill completed at another site does not count for Site A; one at Site A does
  insert into public.checklist_runs (organisation_id, location_id, template_id, version_id, run_date, is_scheduled,
                                     status, completed_at)
  values (org_a, loc2, tpls[2], tvers[2], today, false, 'completed', now());
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  select * into rec from public.mlaw_readiness(org_a) r where r.location_id = loc and r.procedure = 1;
  reset role;
  if rec.last_drill_on is not null then
    raise exception 'MARTYNS LAW TEST FAILED: M10 a drill at Site A2 counted (%)', rec.last_drill_on;
  end if;
  insert into public.checklist_runs (organisation_id, location_id, template_id, version_id, run_date, is_scheduled,
                                     status, completed_at)
  values (org_a, loc, tpls[2], tvers[2], today, false, 'completed', now());
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  select * into rec from public.mlaw_readiness(org_a) r where r.location_id = loc and r.procedure = 1;
  reset role;
  if rec.last_drill_on is distinct from today then
    raise exception 'MARTYNS LAW TEST FAILED: M10 Site A drill not shown (%)', rec.last_drill_on;
  end if;
  passed := passed + 1;

  -- M11 An archived procedure shows as not published, without an error
  update public.sop_documents set archived_at = now() where id = sops[3];
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  select * into rec from public.mlaw_readiness(org_a) r where r.location_id = loc and r.procedure = 2;
  reset role;
  if rec.sop_published is distinct from false then
    raise exception 'MARTYNS LAW TEST FAILED: M11 archived SOP shown as published';
  end if;
  passed := passed + 1;

  -- M12 SIA notices: a future date is refused; a valid notice is the last one shown
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  ok := false;
  begin perform public.mlaw_record_notice(org_a, loc, today + 1, 'became_responsible', null);
  exception when sqlstate '22023' then ok := true; end;
  if ok then
    ok := false;
    begin perform public.mlaw_record_notice(org_a, loc, today, 'other', null);
    exception when sqlstate '22023' then ok := true; end;
  end if;
  perform public.mlaw_record_notice(org_a, loc, today - 3, 'became_responsible', 'Told the SIA online');
  select * into rec from public.mlaw_readiness(org_a) r where r.location_id = loc and r.procedure = 0;
  reset role;
  if not ok or rec.last_notice_on is distinct from today - 3 or rec.last_notice_reason is distinct from 'became_responsible' then
    raise exception 'MARTYNS LAW TEST FAILED: M12 notices (refused % last % %)', ok, rec.last_notice_on, rec.last_notice_reason;
  end if;
  passed := passed + 1;

  -- M2 Org B's owner sees nothing of org A and cannot write to it; org A's manager cannot touch org B
  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  select (select count(*) from public.mlaw_sites) + (select count(*) from public.mlaw_sia_notices) into n;
  ok := false;
  begin perform public.mlaw_save_site(org_a, loc, 300, 'x', 6); exception when sqlstate '42501' then ok := true; end;
  reset role;
  if n <> 0 or not ok then raise exception 'MARTYNS LAW TEST FAILED: M2 org B read % rows or wrote to org A', n; end if;
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  ok := false;
  begin perform public.mlaw_save_site(org_b, loc_b, 300, 'x', 6); exception when sqlstate '42501' then ok := true; end;
  if ok then
    ok := false;
    begin perform public.mlaw_save_site(org_a, loc_b, 300, 'x', 6); exception when sqlstate '42501' or sqlstate '22023' then ok := true; end;
  end if;
  reset role;
  if not ok then raise exception 'MARTYNS LAW TEST FAILED: M2 manager wrote across businesses'; end if;
  passed := passed + 1;

  -- M14 With the module switched off, saving is refused
  delete from public.organisation_modules where organisation_id = org_a and module_key = 'regulatory_intelligence';
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  ok := false;
  begin perform public.mlaw_save_site(org_a, loc, 300, 'x', 6); exception when sqlstate '42501' then ok := true; end;
  reset role;
  if not ok then raise exception 'MARTYNS LAW TEST FAILED: M14 saved with the module off'; end if;
  insert into public.organisation_modules (organisation_id, module_key) values (org_a, 'regulatory_intelligence');
  passed := passed + 1;

  -- M15 Action Centre: a pack made 7 months ago with no drill since raises one item per procedure
  -- (the evacuation, lockdown and communication drills have none; invacuation was drilled today)
  update public.mlaw_sites set pack_created_at = now() - interval '7 months' where location_id = loc;
  perform set_config('request.jwt.claims', c_m, true);
  select count(*) into n from private.action_items_for(org_a, array['mlaw_drill_due']) a
  where a.kind = 'mlaw_drill_due' and a.location_id = loc and a.link = '/regulatory/martyns-law';
  perform set_config('request.jwt.claims', c_t, true);
  select count(*) into i from private.action_items_for(org_a, array['mlaw_drill_due']);
  if i <> 0 then raise exception 'MARTYNS LAW TEST FAILED: M15 team member sees % drill items', i; end if;
  if n <> 3 then raise exception 'MARTYNS LAW TEST FAILED: M15 expected 3 drill items, got %', n; end if;
  perform set_config('request.jwt.claims', c_m, true);
  select count(distinct a.ref_id) into i from private.action_items_for(org_a, array['mlaw_drill_due']) a
  where a.kind = 'mlaw_drill_due' and a.location_id = loc;
  if i <> n then raise exception 'MARTYNS LAW TEST FAILED: M15 drill items share ids (% ids for % items)', i, n; end if;
  passed := passed + 1;

  raise exception 'MARTYNS LAW TESTS PASSED (%/15)', passed;
end
$t$;
