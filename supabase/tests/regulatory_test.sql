-- Taventra Hub · Regulatory Intelligence tests (R1)
-- Self-rolling-back. success → "REGULATORY TESTS PASSED (n/n)". Development database only.
-- Org A: owner A, M (manager), T (team member). Org B: owner B.
do $t$
declare
  ua uuid := gen_random_uuid(); um uuid := gen_random_uuid(); ut uuid := gen_random_uuid();
  ub uuid := gen_random_uuid();
  sfx text := substr(md5(random()::text), 1, 8);
  org_a uuid; org_b uuid; loc uuid; loc_b uuid; ma uuid; mm uuid; mt uuid; mb uuid;
  v text; n int; n2 int; ok boolean; passed int := 0;
  itm2 uuid; lic30 uuid; lic90 uuid; licn uuid; d0 date := (now() at time zone 'Europe/London')::date; asm uuid; obl uuid; lic uuid; lic2 uuid; cnd uuid; sop_b uuid; sop_a uuid; st text;
  c_a2 text := json_build_object('sub', ua, 'role', 'authenticated', 'aal', 'aal2')::text;
  src uuid; itm uuid; ver uuid; sec uuid; ana uuid; vrf uuid; evt uuid; cand uuid; run uuid; itm_v uuid;
  plat text[] := array['reg_sources', 'reg_items', 'reg_item_versions', 'reg_version_sections', 'reg_sightings',
                       'reg_analyses', 'reg_verifications', 'reg_monitor_runs', 'reg_events', 'reg_library_candidates'];
  c_a text := json_build_object('sub', ua, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_m text := json_build_object('sub', um, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_t text := json_build_object('sub', ut, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_b text := json_build_object('sub', ub, 'role', 'authenticated', 'aal', 'aal1')::text;
begin
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select x, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'reg-' || substr(x::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[ua, um, ut, ub]) as x;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;

  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  select id into org_a from public.create_organisation('REG Org A', 'reg-a-' || sfx, '{restaurant}', 'Site A');
  select id into loc from public.locations where organisation_id = org_a;
  reset role;
  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  select id into org_b from public.create_organisation('REG Org B', 'reg-b-' || sfx, '{restaurant}', 'Site B');
  select id into loc_b from public.locations where organisation_id = org_b;
  reset role;
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source)
  select o, 'module', m.key, 'manual' from public.modules m cross join unnest(array[org_a, org_b]) o
  where m.status = 'available';
  insert into public.memberships (organisation_id, user_id, role_id)
  select org_a, x.u, r.id from (values (um, 'manager'), (ut, 'team_member')) x(u, k)
  join public.roles r on r.organisation_id = org_a and r.key = x.k;
  select id into ma from public.memberships where organisation_id = org_a and user_id = ua;
  select id into mm from public.memberships where organisation_id = org_a and user_id = um;
  select id into mt from public.memberships where organisation_id = org_a and user_id = ut;
  select id into mb from public.memberships where organisation_id = org_b and user_id = ub;
  insert into public.employee_assignments (organisation_id, membership_id, location_id, department_id)
  values (org_a, mm, loc, null), (org_a, mt, loc, null);

  -- G1 The module exists and is available
  select count(*) into n from public.modules where key = 'regulatory_intelligence' and status = 'available'
    and not department_scoped;
  if n <> 1 then raise exception 'REGULATORY TEST FAILED: G1 module row'; end if;
  passed := passed + 1;

  -- G2 Permission keys and default holders
  select count(*) into n from public.permissions
  where module_key = 'regulatory_intelligence'
    and key in ('regulatory.view', 'regulatory.assess', 'regulatory.licences');
  if n <> 3 then raise exception 'REGULATORY TEST FAILED: G2 permission keys (%)', n; end if;
  select count(*) into n from public.role_permissions rp join public.roles r on r.id = rp.role_id
  where r.organisation_id = org_a and r.key = 'owner'
    and rp.permission_key in ('regulatory.view', 'regulatory.assess', 'regulatory.licences');
  -- regulatory.protect (Martyn's Law, 18/12/2026) is a fourth owner key, tested in martyns_law_test.
  if n <> 3 then raise exception 'REGULATORY TEST FAILED: G2 owner has % of 3', n; end if;
  select string_agg(rp.permission_key, ',' order by rp.permission_key) into v
  from public.role_permissions rp join public.roles r on r.id = rp.role_id
  where r.organisation_id = org_a and r.key = 'manager'
    and rp.permission_key in ('regulatory.view', 'regulatory.assess', 'regulatory.licences');
  if v is distinct from 'regulatory.view' then raise exception 'REGULATORY TEST FAILED: G2 manager has %', v; end if;
  select count(*) into n from public.role_permissions rp join public.roles r on r.id = rp.role_id
  where r.organisation_id = org_a and r.key = 'team_member' and rp.permission_key like 'regulatory.%';
  if n <> 0 then raise exception 'REGULATORY TEST FAILED: G2 team member has %', n; end if;
  select count(*) into n from public.role_template_permissions
  where permission_key = 'regulatory.assess' and role_key in ('owner', 'admin', 'general_manager');
  if n <> 3 or exists (select 1 from public.role_template_permissions where permission_key in ('regulatory.assess', 'regulatory.licences')
                        and role_key not in ('owner', 'admin', 'general_manager')) then
    raise exception 'REGULATORY TEST FAILED: G2 assess/licences template holders';
  end if;
  passed := passed + 1;

  -- G3 Property nation: allowed values, null by default
  select nation into v from public.locations where id = loc;
  if v is not null then raise exception 'REGULATORY TEST FAILED: G3 nation not null by default'; end if;
  update public.locations set nation = 'scotland' where id = loc;
  ok := false;
  begin
    update public.locations set nation = 'france' where id = loc;
  exception when check_violation then ok := true;
  end;
  if not ok then raise exception 'REGULATORY TEST FAILED: G3 france accepted'; end if;
  passed := passed + 1;

  -- G4 Only locations.manage can set the nation; another business cannot
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  update public.locations set nation = 'wales' where id = loc;
  reset role;
  select nation into v from public.locations where id = loc;
  if v <> 'scotland' then raise exception 'REGULATORY TEST FAILED: G4 manager changed nation'; end if;
  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  update public.locations set nation = 'wales' where id = loc;
  reset role;
  select nation into v from public.locations where id = loc;
  if v <> 'scotland' then raise exception 'REGULATORY TEST FAILED: G4 other business changed nation'; end if;
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  update public.locations set nation = 'wales' where id = loc;
  reset role;
  select nation into v from public.locations where id = loc;
  if v <> 'wales' then raise exception 'REGULATORY TEST FAILED: G4 owner could not set nation'; end if;
  passed := passed + 1;

  -- Platform fixtures (simulated; written as table owner, as the monitor and Console functions do)
  insert into public.reg_sources (key, authority, name, homepage_url, feed_url, method, jurisdictions, categories, simulated)
  values ('test-' || sfx, 'Food Standards Agency', 'Test feed', 'https://www.food.gov.uk/', 'https://www.gov.uk/test.atom',
          'atom', '{england,wales,northern_ireland}', '{food_safety}', true) returning id into src;
  insert into public.reg_items (canonical_url, title, authority, doc_type, jurisdictions, categories, status, simulated)
  values ('https://www.gov.uk/guidance/test-' || sfx, 'Simulated guidance', 'Food Standards Agency', 'guidance',
          '{england,wales,northern_ireland}', '{food_safety}', 'retrieved', true) returning id into itm;
  insert into public.reg_item_versions (item_id, version_no, content_hash, change_kind)
  values (itm, 1, md5('v1'), 'new') returning id into ver;
  update public.reg_items set current_version_id = ver where id = itm;
  insert into public.reg_version_sections (version_id, ord, anchor, heading, body)
  values (ver, 1, 'paragraph-1', 'Scope', 'Simulated text.') returning id into sec;
  insert into public.reg_sightings (item_id, source_id, entry_url) values (itm, src, 'https://www.gov.uk/guidance/test-' || sfx);
  insert into public.reg_analyses (version_id, method, fields) values (ver, 'rules', '{}') returning id into ana;
  insert into public.reg_verifications (version_id, verifier, decision, facts) values (ver, ua, 'needs_more', '{}') returning id into vrf;
  insert into public.reg_events (item_id, version_id, kind) values (itm, ver, 'version_added') returning id into evt;
  insert into public.reg_monitor_runs (source_id, outcome) values (src, 'ok') returning id into run;
  insert into public.reg_library_candidates (title, official_url, authority, doc_type, category, nations, relevance, evidence)
  values ('Candidate', 'https://www.legislation.gov.uk/test-' || sfx, 'UK Parliament', 'legislation', 'licensing',
          '{england,wales}', 'Test', '[S] test') returning id into cand;

  -- G5 A reader in an org with the module on reads the library; switched off, nothing
  insert into public.organisation_modules (organisation_id, module_key) values (org_a, 'regulatory_intelligence');
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  select count(*) into n from public.reg_items where id = itm;
  reset role;
  if n <> 1 then raise exception 'REGULATORY TEST FAILED: G5 manager cannot read item'; end if;
  update public.organisation_modules set disabled_at = now() where organisation_id = org_a and module_key = 'regulatory_intelligence';
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  select count(*) into n from public.reg_items where id = itm;
  reset role;
  if n <> 0 then raise exception 'REGULATORY TEST FAILED: G5 read with module off'; end if;
  update public.organisation_modules set disabled_at = null where organisation_id = org_a and module_key = 'regulatory_intelligence';
  passed := passed + 1;

  -- G6 Without regulatory.view nothing is readable (team member in A; owner B whose module is off)
  foreach v in array plat loop
    perform set_config('request.jwt.claims', c_t, true);
    set local role authenticated;
    execute format('select count(*) from public.%I', v) into n;
    reset role;
    if n <> 0 then raise exception 'REGULATORY TEST FAILED: G6 team member reads %', v; end if;
    perform set_config('request.jwt.claims', c_b, true);
    set local role authenticated;
    execute format('select count(*) from public.%I', v) into n;
    reset role;
    if n <> 0 then raise exception 'REGULATORY TEST FAILED: G6 org without module reads %', v; end if;
  end loop;
  passed := passed + 1;

  -- G7 anon has nothing; G8 signed-in users cannot write
  foreach v in array plat loop
    if has_table_privilege('anon', 'public.' || v, 'select') or has_table_privilege('anon', 'public.' || v, 'insert')
       or has_table_privilege('anon', 'public.' || v, 'update') or has_table_privilege('anon', 'public.' || v, 'delete') then
      raise exception 'REGULATORY TEST FAILED: G7 anon privilege on %', v;
    end if;
    if has_table_privilege('authenticated', 'public.' || v, 'insert')
       or has_table_privilege('authenticated', 'public.' || v, 'update')
       or has_table_privilege('authenticated', 'public.' || v, 'delete') then
      raise exception 'REGULATORY TEST FAILED: G8 authenticated can write %', v;
    end if;
  end loop;
  passed := passed + 1;
  ok := false;
  begin
    perform set_config('request.jwt.claims', c_a, true);
    set local role authenticated;
    update public.reg_items set title = 'x' where id = itm;
  exception when insufficient_privilege then ok := true;
  end;
  reset role;
  if not ok then raise exception 'REGULATORY TEST FAILED: G8 owner updated an item'; end if;
  passed := passed + 1;

  -- G9 Versions, sections, analyses, verifications and events are immutable, even for the table owner
  foreach v in array array['reg_item_versions:' || ver, 'reg_version_sections:' || sec, 'reg_analyses:' || ana,
                           'reg_verifications:' || vrf, 'reg_events:' || evt] loop
    ok := false;
    begin
      execute format('update public.%I set created_at = created_at where id = %L', split_part(v, ':', 1), split_part(v, ':', 2));
    exception when others then ok := sqlerrm like '%immutable%';
    end;
    if not ok then raise exception 'REGULATORY TEST FAILED: G9 % updatable', v; end if;
    ok := false;
    begin
      execute format('delete from public.%I where id = %L', split_part(v, ':', 1), split_part(v, ':', 2));
    exception when others then ok := sqlerrm like '%immutable%';
    end;
    if not ok then raise exception 'REGULATORY TEST FAILED: G9 % deletable', v; end if;
  end loop;
  passed := passed + 1;

  -- G10 Candidates, monitor runs and source errors are for platform admins only
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  select count(*) into n from public.reg_library_candidates;
  if n <> 0 then reset role; raise exception 'REGULATORY TEST FAILED: G10 reader sees candidates'; end if;
  select count(*) into n from public.reg_monitor_runs;
  if n <> 0 then reset role; raise exception 'REGULATORY TEST FAILED: G10 reader sees monitor runs'; end if;
  select count(*) into n from public.reg_sources where id = src;
  reset role;
  if n <> 1 then raise exception 'REGULATORY TEST FAILED: G10 reader cannot see the source'; end if;
  if has_column_privilege('authenticated', 'public.reg_sources', 'last_error', 'select') then
    raise exception 'REGULATORY TEST FAILED: G10 last_error readable';
  end if;
  insert into private.platform_admins (user_id) values (ut);
  perform set_config('request.jwt.claims', c_t, true);
  set local role authenticated;
  select count(*) into n from public.reg_library_candidates where id = cand;
  reset role;
  delete from private.platform_admins where user_id = ut;
  if n <> 1 then raise exception 'REGULATORY TEST FAILED: G10 platform admin cannot see candidates'; end if;
  passed := passed + 1;

  -- G11 Verification needs a platform admin with a two-step sign-in
  ok := false;
  begin
    perform set_config('request.jwt.claims', c_a2, true);
    set local role authenticated;
    perform public.reg_admin_verify(ver, 'verified', '{"doc_type":"guidance","jurisdictions":["england","wales","northern_ireland"],"categories":["food_safety"]}', null);
  exception when insufficient_privilege then ok := true;
  end;
  reset role;
  if not ok then raise exception 'REGULATORY TEST FAILED: G11 non-admin verified'; end if;
  insert into private.platform_admins (user_id) values (ua);
  ok := false;
  begin
    perform set_config('request.jwt.claims', c_a, true);
    set local role authenticated;
    perform public.reg_admin_verify(ver, 'verified', '{"doc_type":"guidance","jurisdictions":["england","wales","northern_ireland"],"categories":["food_safety"]}', null);
  exception when insufficient_privilege then ok := true;
  end;
  reset role;
  if not ok then raise exception 'REGULATORY TEST FAILED: G11 admin at aal1 verified'; end if;
  perform set_config('request.jwt.claims', c_a2, true);
  set local role authenticated;
  perform public.reg_admin_verify(ver, 'verified', '{"doc_type":"guidance","effective_from":"2027-01-01","jurisdictions":["england","wales","northern_ireland"],"categories":["food_safety"]}', 'Checked against the page');
  reset role;
  select status into v from public.reg_items where id = itm;
  if v <> 'verified' then raise exception 'REGULATORY TEST FAILED: G11 item status %', v; end if;
  select count(*) into n from public.reg_events where item_id = itm and kind = 'verified';
  if n <> 1 then raise exception 'REGULATORY TEST FAILED: G11 verified event'; end if;
  passed := passed + 1;

  -- G12 Facts only: title and text keys are ignored
  perform set_config('request.jwt.claims', c_a2, true);
  set local role authenticated;
  perform public.reg_admin_item_facts(itm, '{"title":"Hacked","text":"x","effective_from":"2027-02-01","areas":["food_beverage"]}');
  reset role;
  select count(*) into n from public.reg_items where id = itm and title = 'Simulated guidance'
    and effective_from = date '2027-02-01' and area_keys = '{food_beverage}';
  if n <> 1 then raise exception 'REGULATORY TEST FAILED: G12 facts'; end if;
  select count(*) into n from public.reg_version_sections where version_id = ver and body = 'Simulated text.';
  if n <> 1 then raise exception 'REGULATORY TEST FAILED: G12 sections changed'; end if;
  passed := passed + 1;

  -- A Scotland-only verified item; org B gets the module (owner B assesses); org A's property is in England
  insert into public.reg_items (canonical_url, title, authority, doc_type, jurisdictions, categories, status, simulated)
  values ('https://www.foodstandards.gov.scot/test-' || sfx, 'Simulated Scottish guidance', 'Food Standards Scotland',
          'guidance', '{scotland}', '{food_safety}', 'verified', true) returning id into itm2;
  insert into public.organisation_modules (organisation_id, module_key) values (org_b, 'regulatory_intelligence');
  update public.locations set nation = 'england' where id = loc;

  -- G14 Only verified items can be assessed
  update public.reg_items set status = 'awaiting_verification' where id = itm2;
  ok := false;
  begin
    perform set_config('request.jwt.claims', c_a, true);
    set local role authenticated;
    perform public.reg_assess(org_a, itm2, null, 'not_applicable', '{}', '{}', null);
  exception when raise_exception then ok := sqlerrm = 'regulatory.errors.notVerified';
  end;
  reset role;
  if not ok then raise exception 'REGULATORY TEST FAILED: G14 unverified item assessed'; end if;
  update public.reg_items set status = 'verified' where id = itm2;
  passed := passed + 1;

  -- G15 Awaiting assessment follows property nations; an unset nation shows everything
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  select count(*) filter (where item_id = itm), count(*) filter (where item_id = itm2) into n, n2
  from public.reg_awaiting_assessment(org_a);
  reset role;
  if n <> 1 or n2 <> 0 then raise exception 'REGULATORY TEST FAILED: G15 England property sees % / %', n, n2; end if;
  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  select count(*) into n from public.reg_awaiting_assessment(org_b) where item_id in (itm, itm2);
  reset role;
  if n <> 2 then raise exception 'REGULATORY TEST FAILED: G15 unset nation sees %', n; end if;
  ok := false;
  begin
    perform set_config('request.jwt.claims', c_t, true);
    set local role authenticated;
    perform count(*) from public.reg_awaiting_assessment(org_a);
  exception when insufficient_privilege then ok := true;
  end;
  reset role;
  if not ok then raise exception 'REGULATORY TEST FAILED: G15 team member listed awaiting items'; end if;
  passed := passed + 1;

  -- G16 Deciding takes the item off the list; the decision is kept as an event
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  asm := public.reg_assess(org_a, itm, null, 'not_applicable', '{}', '{}', 'We do not serve food');
  select count(*) into n from public.reg_awaiting_assessment(org_a) where item_id = itm;
  reset role;
  if n <> 0 then raise exception 'REGULATORY TEST FAILED: G16 still awaiting'; end if;
  passed := passed + 1;

  -- Obligation, licence and condition in org A
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  perform public.reg_assess(org_a, itm, null, 'action_required', '{food_beverage}', '{kitchen}', 'Applies after all');
  obl := public.reg_obligation_save(org_a, jsonb_build_object('item_id', itm, 'requirement', 'Keep chilled food at 8 °C or below',
           'review_frequency', 'annual'));
  lic := public.reg_licence_save(org_a, jsonb_build_object('location_id', loc, 'type', 'premises', 'reference', 'PL/123',
           'issuing_authority', 'Test Council', 'granted_on', '2024-01-01', 'next_date_on', '2027-01-20', 'status', 'active'));
  lic2 := public.reg_licence_save(org_a, jsonb_build_object('type', 'personal', 'reference', 'PER/9',
           'holder_membership_id', mt, 'status', 'active'));
  cnd := public.reg_licence_condition_save(org_a, jsonb_build_object('licence_id', lic, 'number', '1',
           'text', 'Challenge 25 applies'));
  reset role;
  insert into public.sop_documents (organisation_id, title) values (org_b, 'B SOP') returning id into sop_b;
  insert into public.sop_documents (organisation_id, title) values (org_a, 'A SOP') returning id into sop_a;

  -- G17 Control links only to the business's own records
  ok := false;
  begin
    perform set_config('request.jwt.claims', c_a, true);
    set local role authenticated;
    perform public.reg_control_link(org_a, obl, 'sop', sop_b, true);
  exception when insufficient_privilege then ok := true;
  end;
  reset role;
  if not ok then raise exception 'REGULATORY TEST FAILED: G17 linked another business''s SOP'; end if;
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  perform public.reg_control_link(org_a, obl, 'sop', sop_a, true);
  perform public.reg_condition_link(org_a, cnd, 'refusals_log', loc, true);
  select count(*) into n from public.reg_control_links where organisation_id = org_a;
  reset role;
  if n <> 2 then raise exception 'REGULATORY TEST FAILED: G17 own links (%)', n; end if;
  passed := passed + 1;

  -- G13 Another business can neither read nor write org A's records
  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  foreach v in array array['reg_assessments', 'reg_assessment_events', 'reg_obligations', 'reg_obligation_events',
                           'reg_control_links', 'reg_licences', 'reg_licence_events', 'reg_licence_conditions'] loop
    execute format('select count(*) from public.%I where organisation_id = %L', v, org_a) into n;
    if n <> 0 then reset role; raise exception 'REGULATORY TEST FAILED: G13 org B reads %', v; end if;
  end loop;
  reset role;
  foreach v in array array[
      format('select public.reg_assess(%L, %L, null, %L, %L, %L, null)', org_a, itm, 'implemented', '{}', '{}'),
      format('select public.reg_obligation_save(%L, %L)', org_a, jsonb_build_object('id', obl, 'item_id', itm, 'requirement', 'x')),
      format('select public.reg_licence_save(%L, %L)', org_a, jsonb_build_object('id', lic, 'type', 'premises', 'status', 'active')),
      format('select public.reg_licence_condition_save(%L, %L)', org_a, jsonb_build_object('id', cnd, 'licence_id', lic, 'text', 'x')),
      format('select public.reg_control_link(%L, %L, %L, %L, false)', org_a, obl, 'sop', sop_a),
      format('select public.reg_licence_save(%L, %L)', org_b, jsonb_build_object('id', lic, 'type', 'premises', 'status', 'active'))] loop
    ok := false;
    begin
      perform set_config('request.jwt.claims', c_b, true);
      set local role authenticated;
      execute v;
    exception when insufficient_privilege or raise_exception then ok := true;
    end;
    reset role;
    if not ok then raise exception 'REGULATORY TEST FAILED: G13 org B ran %', v; end if;
  end loop;
  select count(*) into n from public.reg_licences where id = lic and organisation_id = org_a and status = 'active';
  if n <> 1 then raise exception 'REGULATORY TEST FAILED: G13 licence moved'; end if;
  passed := passed + 1;

  -- G18 Managers read licences but cannot change them; a personal licence holder reads only their own
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  select count(*) into n from public.reg_licences where organisation_id = org_a;
  reset role;
  if n <> 2 then raise exception 'REGULATORY TEST FAILED: G18 manager reads % licences', n; end if;
  ok := false;
  begin
    perform set_config('request.jwt.claims', c_m, true);
    set local role authenticated;
    perform public.reg_licence_save(org_a, jsonb_build_object('type', 'music', 'status', 'active'));
  exception when insufficient_privilege then ok := true;
  end;
  reset role;
  if not ok then raise exception 'REGULATORY TEST FAILED: G18 manager saved a licence'; end if;
  perform set_config('request.jwt.claims', c_t, true);
  set local role authenticated;
  select string_agg(id::text, ',') into v from public.reg_licences;
  reset role;
  if v is distinct from lic2::text then raise exception 'REGULATORY TEST FAILED: G18 holder reads %', v; end if;
  passed := passed + 1;

  -- G19 A licence with no expiry saves and stays active
  select count(*) into n from public.reg_licences where id = lic2 and expires_on is null and status = 'active';
  if n <> 1 then raise exception 'REGULATORY TEST FAILED: G19 no-expiry licence'; end if;
  passed := passed + 1;

  -- G20 Changes are kept as immutable events
  select count(*) into n from public.reg_assessment_events where organisation_id = org_a;
  if n <> 2 then raise exception 'REGULATORY TEST FAILED: G20 assessment events %', n; end if;
  select count(*) into n from public.reg_licence_events where licence_id = lic;
  if n < 1 then raise exception 'REGULATORY TEST FAILED: G20 licence events'; end if;
  select count(*) into n from public.reg_obligation_events where obligation_id = obl;
  if n < 1 then raise exception 'REGULATORY TEST FAILED: G20 obligation events'; end if;
  foreach v in array array['reg_assessment_events', 'reg_obligation_events', 'reg_licence_events'] loop
    ok := false;
    begin
      execute format('update public.%I set created_at = created_at where organisation_id = %L', v, org_a);
    exception when others then ok := sqlerrm like '%immutable%';
    end;
    if not ok then raise exception 'REGULATORY TEST FAILED: G20 % updatable', v; end if;
  end loop;
  passed := passed + 1;

  -- G21 anon gets nothing from the new tables and functions
  foreach v in array array['reg_assessments', 'reg_assessment_events', 'reg_obligations', 'reg_obligation_events',
                           'reg_control_links', 'reg_notification_prefs', 'reg_licences', 'reg_licence_events',
                           'reg_licence_conditions'] loop
    if has_table_privilege('anon', 'public.' || v, 'select') or has_table_privilege('authenticated', 'public.' || v, 'insert')
       or has_table_privilege('authenticated', 'public.' || v, 'update') or has_table_privilege('authenticated', 'public.' || v, 'delete') then
      raise exception 'REGULATORY TEST FAILED: G21 privileges on %', v;
    end if;
  end loop;
  select string_agg(p.oid::regprocedure::text, ', ') into v from pg_proc p join pg_namespace s on s.oid = p.pronamespace
  where s.nspname = 'public' and p.proname like 'reg\_%' and has_function_privilege('anon', p.oid, 'execute');
  if v is not null then raise exception 'REGULATORY TEST FAILED: G21 anon can run %', v; end if;
  passed := passed + 1;

  -- G22 Licence copies: org B cannot read org A's files
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  insert into storage.objects (bucket_id, name, owner)
  values ('regulatory-licences', org_a || '/' || lic || '/copy.pdf', ua);
  perform public.reg_licence_file_set(org_a, lic, org_a || '/' || lic || '/copy.pdf');
  reset role;
  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  select count(*) into n from storage.objects where bucket_id = 'regulatory-licences';
  reset role;
  if n <> 0 then raise exception 'REGULATORY TEST FAILED: G22 org B sees licence files'; end if;
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  select count(*) into n from storage.objects where bucket_id = 'regulatory-licences';
  reset role;
  if n <> 1 then raise exception 'REGULATORY TEST FAILED: G22 manager cannot read the copy'; end if;
  ok := false;
  begin
    perform set_config('request.jwt.claims', c_b, true);
    set local role authenticated;
    insert into storage.objects (bucket_id, name, owner) values ('regulatory-licences', org_a || '/' || lic || '/evil.pdf', ub);
  exception when insufficient_privilege then ok := true;
  end;
  reset role;
  if not ok then raise exception 'REGULATORY TEST FAILED: G22 org B uploaded into org A'; end if;
  passed := passed + 1;
  delete from private.platform_admins where user_id = ua;

  -- B1 Header badge: assessors see items awaiting a decision; view-only people see new verified items
  -- since their last visit; people without access get 0, never an error
  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  select public.reg_badge_count(org_b) into n;
  reset role;
  if n <> 2 then raise exception 'REGULATORY TEST FAILED: B1 assessor badge %', n; end if;
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  select public.reg_badge_count(org_a) into n;
  perform public.reg_prefs_save(org_a, '{"seen": true}');
  select public.reg_badge_count(org_a) into n2;
  reset role;
  if n < 1 or n2 <> 0 then raise exception 'REGULATORY TEST FAILED: B1 viewer badge % then %', n, n2; end if;
  perform set_config('request.jwt.claims', c_t, true);
  set local role authenticated;
  select public.reg_badge_count(org_a) into n;
  reset role;
  if n <> 0 then raise exception 'REGULATORY TEST FAILED: B1 team member badge %', n; end if;
  passed := passed + 1;

  -- B2 Dashboard reads follow access: a reader sees the fetched item's card row; a team member sees none
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  select count(*) into n from public.reg_dashboard() where item_id = itm and category = 'food_safety';
  reset role;
  if n <> 1 then raise exception 'REGULATORY TEST FAILED: B2 reader dashboard %', n; end if;
  perform set_config('request.jwt.claims', c_t, true);
  set local role authenticated;
  select count(*) into n from public.reg_dashboard();
  select count(*) into n2 from public.reg_library_counts();
  reset role;
  if n <> 0 or n2 <> 0 then raise exception 'REGULATORY TEST FAILED: B2 team member dashboard % / %', n, n2; end if;
  passed := passed + 1;

  -- G23 Action Centre: reg_assessment lists each item awaiting a decision for an assessor, none for a
  -- view-only manager
  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  select count(*), count(distinct a.ref_id) into n, n2 from private.action_items_for(org_b, array['reg_assessment']) a
  where a.severity = 3 and a.link like '/regulatory/item/%';
  reset role;
  if n <> 2 or n2 <> 2 then raise exception 'REGULATORY TEST FAILED: G23 assessor items % (%)', n, n2; end if;
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  select count(*) into n from private.action_items_for(org_a, array['reg_assessment']);
  reset role;
  if n <> 0 then raise exception 'REGULATORY TEST FAILED: G23 view-only manager sees % items', n; end if;
  passed := passed + 1;

  -- G24 reg_licence_due: a licence expiring in 30 days shows (severity 3), in 90 days does not, at 10 days
  -- it is severity 2; people without regulatory.licences see nothing
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  lic30 := public.reg_licence_save(org_a, jsonb_build_object('location_id', loc, 'type', 'late_night_refreshment',
             'reference', 'LNR/30', 'expires_on', d0 + 30, 'status', 'active'));
  lic90 := public.reg_licence_save(org_a, jsonb_build_object('location_id', loc, 'type', 'pavement',
             'reference', 'PAV/90', 'expires_on', d0 + 90, 'status', 'active'));
  licn := public.reg_licence_save(org_a, jsonb_build_object('type', 'other', 'reference', 'NO/DATES', 'status', 'active'));
  select count(*) into n from private.action_items_for(org_a, array['reg_licence_due']) a
  where a.ref_id = lic30 and a.severity = 3 and a.location_id = loc and a.link = '/regulatory/licences/' || lic30;
  select count(*) into n2 from private.action_items_for(org_a, array['reg_licence_due']) a where a.ref_id = lic90;
  reset role;
  if n <> 1 or n2 <> 0 then raise exception 'REGULATORY TEST FAILED: G24 30 days % / 90 days %', n, n2; end if;
  update public.reg_licences set expires_on = d0 + 10 where id = lic30;
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  select count(*) into n from private.action_items_for(org_a, array['reg_licence_due']) a
  where a.ref_id = lic30 and a.severity = 2;
  reset role;
  if n <> 1 then raise exception 'REGULATORY TEST FAILED: G24 10 days not severity 2'; end if;
  update public.reg_licences set expires_on = d0 + 30 where id = lic30;
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  select count(*) into n from private.action_items_for(org_a, array['reg_licence_due']);
  reset role;
  if n <> 0 then raise exception 'REGULATORY TEST FAILED: G24 view-only manager sees % licence items', n; end if;
  passed := passed + 1;

  -- G25 Reminders: running twice on the same day notifies the licence managers once, records one
  -- reminder_60 event, and does not notify view-only people
  perform private.reg_licence_reminders();
  perform private.reg_licence_reminders();
  select count(*) into n from public.notifications
  where recipient_id = ua and kind = 'regulatory.licence_due' and link like '%/regulatory/licences/' || lic30;
  select count(*) into n2 from public.reg_licence_events where licence_id = lic30 and kind = 'reminder_60';
  if n <> 1 or n2 <> 1 then raise exception 'REGULATORY TEST FAILED: G25 notified % times, % events', n, n2; end if;
  select count(*) into n from public.notifications where recipient_id = um and kind = 'regulatory.licence_due';
  if n <> 0 then raise exception 'REGULATORY TEST FAILED: G25 view-only manager notified'; end if;
  select count(*) into n from public.reg_licence_events where licence_id = lic90 and kind like 'reminder%';
  if n <> 0 then raise exception 'REGULATORY TEST FAILED: G25 90-day licence reminded'; end if;
  update public.reg_licences set expires_on = d0 + 10 where id = lic30;
  perform private.reg_licence_reminders();
  perform private.reg_licence_reminders();
  select count(*) into n from public.reg_licence_events where licence_id = lic30 and kind = 'reminder_14';
  select count(*) into n2 from public.notifications where recipient_id = ua and kind = 'regulatory.licence_due'
    and link like '%/regulatory/licences/' || lic30;
  if n <> 1 or n2 <> 2 then raise exception 'REGULATORY TEST FAILED: G25 14-day reminder % events, % notices', n, n2; end if;
  passed := passed + 1;

  -- G26 A licence with no dates never appears and is never reminded
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  select count(*) into n from private.action_items_for(org_a, array['reg_licence_due']) a where a.ref_id = licn;
  select count(*) into n2 from private.action_items_for(org_a, null) a where a.ref_id = licn;
  reset role;
  select count(*) + n + n2 into n from public.reg_licence_events where licence_id = licn and kind like 'reminder%';
  if n <> 0 then raise exception 'REGULATORY TEST FAILED: G26 undated licence shows (%)', n; end if;
  passed := passed + 1;

  -- G27 Console queue: versions with no verified/rejected decision, oldest first, for platform admins only
  insert into public.reg_items (canonical_url, title, authority, doc_type, jurisdictions, categories, status, simulated)
  values ('https://www.gov.uk/guidance/queue-' || sfx, 'Queued guidance', 'Food Standards Agency', 'guidance',
          '{england}', '{food_safety}', 'awaiting_verification', true) returning id into itm2;
  insert into public.reg_item_versions (item_id, version_no, content_hash, change_kind, retrieved_at)
  values (itm2, 1, md5('q1-' || sfx), 'new', now() - interval '400 days') returning id into ver;
  insert into private.platform_admins (user_id) values (ua) on conflict do nothing;
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  select q.version_id into v from public.reg_admin_queue() q limit 1;
  select count(*) into n from public.reg_admin_queue() q where q.version_id = ver and q.item_id = itm2;
  reset role;
  if n <> 1 or v is distinct from ver::text then raise exception 'REGULATORY TEST FAILED: G27 queue % first %', n, v; end if;
  delete from private.platform_admins where user_id = ua;
  ok := false;
  begin
    perform set_config('request.jwt.claims', c_m, true);
    set local role authenticated;
    perform public.reg_admin_queue();
  exception when insufficient_privilege then ok := true;
  end;
  reset role;
  if not ok then raise exception 'REGULATORY TEST FAILED: G27 non-admin read the queue'; end if;
  passed := passed + 1;

  -- G28 Rejecting: a feed item becomes not_relevant and leaves the dashboard cards; a Library item goes
  -- back to analysed; a verified item stays verified when a later version is rejected
  itm_v := itm;
  insert into public.reg_items (canonical_url, title, authority, doc_type, jurisdictions, categories, status, simulated)
  values ('https://www.gov.uk/cma-cases/noise-' || sfx, 'Noise enforcement case', 'Competition and Markets Authority',
          'guidance', '{england}', '{food_safety}', 'awaiting_verification', true) returning id into itm2;
  insert into public.reg_item_versions (item_id, version_no, content_hash, change_kind)
  values (itm2, 1, md5('n1-' || sfx), 'new') returning id into ver;
  update public.reg_items set current_version_id = ver where id = itm2;
  insert into public.reg_items (canonical_url, title, authority, doc_type, jurisdictions, categories, status, simulated,
                                in_library)
  values ('https://www.gov.uk/guidance/lib-' || sfx, 'Library guidance', 'Food Standards Agency', 'guidance',
          '{england}', '{food_safety}', 'awaiting_verification', true, true) returning id into itm;
  insert into public.reg_item_versions (item_id, version_no, content_hash, change_kind)
  values (itm, 1, md5('l1-' || sfx), 'new') returning id into sec;
  update public.reg_items set current_version_id = sec where id = itm;
  insert into private.platform_admins (user_id) values (ua) on conflict do nothing;
  perform set_config('request.jwt.claims', c_a2, true);
  set local role authenticated;
  perform public.reg_admin_verify(ver, 'rejected', null, 'Not a duty for hospitality');
  perform public.reg_admin_verify(sec, 'rejected', null, 'Reading incomplete');
  reset role;
  select status into v from public.reg_items where id = itm2;
  if v <> 'not_relevant' then raise exception 'REGULATORY TEST FAILED: G28 rejected feed item status %', v; end if;
  select status into v from public.reg_items where id = itm;
  if v <> 'analysed' then raise exception 'REGULATORY TEST FAILED: G28 rejected Library item status %', v; end if;
  select count(*) into n from public.reg_events where item_id = itm2 and kind = 'rejected';
  if n <> 1 then raise exception 'REGULATORY TEST FAILED: G28 rejected event'; end if;
  -- the item verified in G11 keeps its status when a newer version is rejected
  itm := itm_v;
  insert into public.reg_item_versions (item_id, version_no, content_hash, change_kind)
  values (itm, 99, md5('v99-' || sfx), 'amended') returning id into sec;
  perform set_config('request.jwt.claims', c_a2, true);
  set local role authenticated;
  perform public.reg_admin_verify(sec, 'rejected', null, null);
  reset role;
  select status into v from public.reg_items where id = itm;
  if v <> 'verified' then raise exception 'REGULATORY TEST FAILED: G28 verified item became %', v; end if;
  delete from private.platform_admins where user_id = ua;
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  select count(*) into n from public.reg_dashboard() d where d.item_id = itm2;
  reset role;
  if n <> 0 then raise exception 'REGULATORY TEST FAILED: G28 not_relevant item on the dashboard cards'; end if;
  passed := passed + 1;

  raise exception 'REGULATORY TESTS PASSED (%/%)', passed, passed;
end
$t$;
