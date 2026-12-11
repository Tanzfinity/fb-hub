-- Taventra Hub · Regulatory Intelligence tests (R1)
-- Self-rolling-back. success → "REGULATORY TESTS PASSED (n/n)". Development database only.
-- Org A: owner A, M (manager), T (team member). Org B: owner B.
do $t$
declare
  ua uuid := gen_random_uuid(); um uuid := gen_random_uuid(); ut uuid := gen_random_uuid();
  ub uuid := gen_random_uuid();
  sfx text := substr(md5(random()::text), 1, 8);
  org_a uuid; org_b uuid; loc uuid; loc_b uuid; ma uuid; mm uuid; mt uuid; mb uuid;
  v text; n int; ok boolean; passed int := 0;
  src uuid; itm uuid; ver uuid; sec uuid; ana uuid; vrf uuid; evt uuid; cand uuid; run uuid;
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
  where r.organisation_id = org_a and r.key = 'owner' and rp.permission_key like 'regulatory.%';
  if n <> 3 then raise exception 'REGULATORY TEST FAILED: G2 owner has % of 3', n; end if;
  select string_agg(rp.permission_key, ',' order by rp.permission_key) into v
  from public.role_permissions rp join public.roles r on r.id = rp.role_id
  where r.organisation_id = org_a and r.key = 'manager' and rp.permission_key like 'regulatory.%';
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

  raise exception 'REGULATORY TESTS PASSED (%/%)', passed, passed;
end
$t$;
