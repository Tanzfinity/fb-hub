-- Taventra Hub · Regulatory Intelligence R3 tests (analysis queue, recording, budget, visibility, tools)
-- Self-rolling-back. success → "REGULATORY R3 TESTS PASSED (n/n)". Safe on any database: it writes only
-- its own fixtures and rolls everything back (the server secret and budget are restored on rollback).
-- Org A: owner A (regulatory.view). P: platform admin (aal2).
do $t$
declare
  ua uuid := gen_random_uuid(); up uuid := gen_random_uuid();
  sfx text := substr(md5(random()::text), 1, 8);
  org_a uuid; itm uuid; itm2 uuid; ver uuid; ver2 uuid; ana uuid;
  r jsonb; n int; ok boolean; passed int := 0; fn text; st text; base bigint; bud int;
  proof text := repeat('p', 40);
  good jsonb := '{"points":[],"duties":[],"dates":[],"still_to_verify":["Practice explanation"]}';
  c_a text := json_build_object('sub', ua, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_p text := json_build_object('sub', up, 'role', 'authenticated', 'aal', 'aal2')::text;
begin
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select x, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'r3-' || substr(x::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[ua, up]) as x;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  select id into org_a from public.create_organisation('R3 Org A', 'r3-a-' || sfx, '{restaurant}', 'Site A');
  reset role;
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source)
  select org_a, 'module', m.key, 'manual' from public.modules m where m.status = 'available';
  insert into public.organisation_modules (organisation_id, module_key) values (org_a, 'regulatory_intelligence');
  insert into private.platform_admins (user_id) values (up);

  -- fixtures: item 1 awaiting verification with two sections; item 2 with no sections
  insert into public.reg_items (canonical_url, title, authority, status)
  values ('https://www.gov.uk/guidance/r3-' || sfx, 'R3 guidance ' || sfx, 'Food Standards Agency', 'awaiting_verification')
  returning id into itm;
  insert into public.reg_item_versions (item_id, version_no, content_hash, change_kind)
  values (itm, 1, 'h1', 'new') returning id into ver;
  update public.reg_items set current_version_id = ver where id = itm;
  insert into public.reg_version_sections (version_id, ord, anchor, heading, body) values
    (ver, 0, 'intro', 'Introduction', 'Food businesses must keep records. These rules come into force on 6th January 2027.'),
    (ver, 1, 'records', 'Records', 'Records must be kept for two years.');
  insert into public.reg_analyses (version_id, method, fields) values (ver, 'rules', '{"doc_type":"guidance"}');
  insert into public.reg_items (canonical_url, title, authority, status)
  values ('https://www.gov.uk/guidance/r3b-' || sfx, 'R3 empty ' || sfx, 'HSE', 'awaiting_verification')
  returning id into itm2;
  insert into public.reg_item_versions (item_id, version_no, content_hash, change_kind)
  values (itm2, 1, 'h2', 'new') returning id into ver2;
  update public.reg_items set current_version_id = ver2 where id = itm2;

  -- T1 anon has no execute on the new public functions
  foreach fn in array array['public.reg_admin_analysis_queue(integer, text)', 'public.reg_admin_ai_status()',
                            'public.reg_admin_record_analysis(uuid, text, jsonb, jsonb, text)',
                            'public.reg_admin_record_analysis_failure(uuid, text, jsonb)'] loop
    if has_function_privilege('anon', fn, 'execute') then
      raise exception 'REGULATORY R3 TEST FAILED: T1 anon can run %', fn;
    end if;
  end loop;
  passed := passed + 1;

  -- T2 a business owner (not a platform admin) is refused
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  begin
    perform public.reg_admin_analysis_queue(10, 'ai_practice');
    raise exception 'REGULATORY R3 TEST FAILED: T2 owner read the queue';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.reg_admin_record_analysis(ver, 'ai_practice', good, '{}', null);
    raise exception 'REGULATORY R3 TEST FAILED: T2 owner recorded an analysis';
  exception when insufficient_privilege then null;
  end;
  reset role;
  passed := passed + 1;

  -- T3 the queue lists the version with sections, not the one without
  perform set_config('request.jwt.claims', c_p, true);
  set local role authenticated;
  r := public.reg_admin_analysis_queue(50, 'ai_practice');
  if not exists (select 1 from jsonb_array_elements(r) e where (e ->> 'version_id')::uuid = ver
                 and jsonb_array_length(e -> 'sections') = 2) then
    raise exception 'REGULATORY R3 TEST FAILED: T3 version missing from queue %', r;
  end if;
  if exists (select 1 from jsonb_array_elements(r) e where (e ->> 'version_id')::uuid = ver2) then
    raise exception 'REGULATORY R3 TEST FAILED: T3 version without sections queued';
  end if;
  passed := passed + 1;

  -- T4 recording a practice analysis takes it off the practice queue
  ana := public.reg_admin_record_analysis(ver, 'ai_practice', good, '{"model":"practice"}', null);
  if ana is null then raise exception 'REGULATORY R3 TEST FAILED: T4 no id'; end if;
  r := public.reg_admin_analysis_queue(50, 'ai_practice');
  if exists (select 1 from jsonb_array_elements(r) e where (e ->> 'version_id')::uuid = ver) then
    raise exception 'REGULATORY R3 TEST FAILED: T4 still queued for practice';
  end if;
  -- still waiting for a live analysis
  r := public.reg_admin_analysis_queue(50, 'ai_live');
  if not exists (select 1 from jsonb_array_elements(r) e where (e ->> 'version_id')::uuid = ver) then
    raise exception 'REGULATORY R3 TEST FAILED: T4 missing from the live queue';
  end if;
  reset role;
  select count(*) into n from public.reg_events where version_id = ver and kind = 'analysed';
  if n <> 1 then raise exception 'REGULATORY R3 TEST FAILED: T4 % analysed events', n; end if;
  select count(*) into n from private.reg_ai_runs where version_id = ver and outcome = 'recorded';
  if n <> 1 then raise exception 'REGULATORY R3 TEST FAILED: T4 % run rows', n; end if;
  passed := passed + 1;

  -- T5 fields without duties are refused
  perform set_config('request.jwt.claims', c_p, true);
  set local role authenticated;
  begin
    perform public.reg_admin_record_analysis(ver, 'ai_practice', '{"points":[],"dates":[],"still_to_verify":[]}', '{}', null);
    raise exception 'REGULATORY R3 TEST FAILED: T5 accepted bad fields';
  exception when raise_exception then
    get stacked diagnostics st = message_text;
    if st <> 'invalid_fields' then raise; end if;
  end;
  passed := passed + 1;

  -- T6 live with a wrong proof is refused
  reset role;
  delete from private.ai_server_secret;
  insert into private.ai_server_secret (secret_hash) values (sha256(convert_to(proof, 'UTF8')));
  delete from private.app_settings where key = 'reg_ai_monthly_budget_pence';
  insert into private.app_settings (key, value) values ('reg_ai_monthly_budget_pence', '100');
  perform set_config('request.jwt.claims', c_p, true);
  set local role authenticated;
  begin
    perform public.reg_admin_record_analysis(ver, 'ai_live', good, '{"cost_millipence":10}', repeat('x', 40));
    raise exception 'REGULATORY R3 TEST FAILED: T6 wrong proof accepted';
  exception when raise_exception then
    get stacked diagnostics st = message_text;
    if st <> 'ai_live_refused' then raise; end if;
  end;
  passed := passed + 1;

  -- T7 a good proof with a budget of 0 is refused
  reset role;
  update private.app_settings set value = '0' where key = 'reg_ai_monthly_budget_pence';
  perform set_config('request.jwt.claims', c_p, true);
  set local role authenticated;
  begin
    perform public.reg_admin_record_analysis(ver, 'ai_live', good, '{"cost_millipence":10}', proof);
    raise exception 'REGULATORY R3 TEST FAILED: T7 budget 0 accepted';
  exception when raise_exception then
    get stacked diagnostics st = message_text;
    if st <> 'ai_live_refused' then raise; end if;
  end;
  passed := passed + 1;

  -- T8 1,000 millipence left this month: a 2,000 run is refused, a 500 run is accepted
  reset role;
  base := private.reg_ai_used_this_month();
  bud := (base / 1000)::int + 100;
  update private.app_settings set value = bud::text where key = 'reg_ai_monthly_budget_pence';
  insert into private.reg_ai_runs (version_id, actor, method, model, cost_millipence, outcome)
  values (ver, up, 'ai_live', 'test', bud * 1000 - 1000 - base, 'failed');
  perform set_config('request.jwt.claims', c_p, true);
  set local role authenticated;
  begin
    perform public.reg_admin_record_analysis(ver, 'ai_live', good, '{"cost_millipence":2000}', proof);
    raise exception 'REGULATORY R3 TEST FAILED: T8 over-budget run accepted';
  exception when raise_exception then
    get stacked diagnostics st = message_text;
    if st <> 'ai_live_refused' then raise; end if;
  end;
  r := public.reg_admin_ai_status();
  if (r ->> 'budget_pence')::int <> bud or (r ->> 'used_millipence_this_month')::bigint <> bud * 1000 - 1000 then
    raise exception 'REGULATORY R3 TEST FAILED: T8 status %', r;
  end if;
  if public.reg_admin_record_analysis(ver, 'ai_live', good, '{"cost_millipence":500,"model":"m"}', proof) is null then
    raise exception 'REGULATORY R3 TEST FAILED: T8 in-budget run refused';
  end if;
  -- a failure is logged with its cost and counts towards the month
  perform public.reg_admin_record_analysis_failure(ver, 'ai_live', '{"cost_millipence":100,"error":"parse"}');
  r := public.reg_admin_ai_status();
  if (r ->> 'used_millipence_this_month')::bigint <> bud * 1000 - 400 then
    raise exception 'REGULATORY R3 TEST FAILED: T8 used after failure %', r;
  end if;
  reset role;
  passed := passed + 1;

  -- T9 a business reader sees the rules analysis of an unverified version, not the AI ones
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  select count(*) into n from public.reg_analyses where version_id = ver and method = 'rules';
  if n <> 1 then raise exception 'REGULATORY R3 TEST FAILED: T9 rules rows %', n; end if;
  select count(*) into n from public.reg_analyses where version_id = ver and method <> 'rules';
  if n <> 0 then raise exception 'REGULATORY R3 TEST FAILED: T9 reader sees % AI rows', n; end if;
  reset role;
  passed := passed + 1;

  -- T10 once the version is verified, the reader sees them
  insert into public.reg_verifications (version_id, verifier, decision) values (ver, up, 'verified');
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  select count(*) into n from public.reg_analyses where version_id = ver and method <> 'rules';
  if n <> 2 then raise exception 'REGULATORY R3 TEST FAILED: T10 reader sees % AI rows', n; end if;
  reset role;
  passed := passed + 1;

  -- T11 the run log has no grants
  if has_table_privilege('authenticated', 'private.reg_ai_runs', 'select')
     or has_table_privilege('anon', 'private.reg_ai_runs', 'select') then
    raise exception 'REGULATORY R3 TEST FAILED: T11 run log readable';
  end if;
  passed := passed + 1;

  -- T12 the four Assistant tools are in the catalogue
  select count(*) into n from private.ai_core_tools
  where name in ('reg_search', 'reg_item', 'reg_obligations', 'reg_controls')
    and permission = 'regulatory.view' and access = 'read' and sensitivity = 'operational'
    and min_level = 'department' and modules = array['regulatory_intelligence'];
  if n <> 4 then raise exception 'REGULATORY R3 TEST FAILED: T12 % tool rows', n; end if;
  passed := passed + 1;

  -- T13 analyses stay immutable
  begin
    update public.reg_analyses set fields = '{}' where id = ana;
    raise exception 'REGULATORY R3 TEST FAILED: T13 analysis updated';
  exception when insufficient_privilege then null;
  end;
  passed := passed + 1;

  raise exception 'REGULATORY R3 TESTS PASSED (%/13)', passed;
end;
$t$;
