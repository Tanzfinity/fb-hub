-- Taventra Hub · Regulatory Intelligence monitor tests (R2, Task 12)
-- Self-rolling-back. success → "REGULATORY MONITOR TESTS PASSED (n/n)". Development database only.
-- Runs as the table owner (the monitor's service role calls the same functions).
do $t$
declare
  sfx text := substr(md5(random()::text), 1, 8);
  s1 uuid; s2 uuid; s3 uuid; j uuid; j2 uuid; itm uuid; itm2 uuid; v1 uuid; v2 uuid; v3 uuid;
  r jsonb; n int; st text; nxt timestamptz; ok boolean; passed int := 0;
  ut uuid := gen_random_uuid();
  c_t text := json_build_object('sub', ut, 'role', 'authenticated', 'aal', 'aal2')::text;
  ua uuid := gen_random_uuid();
  c_a1 text := json_build_object('sub', ua, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_a2 text := json_build_object('sub', ua, 'role', 'authenticated', 'aal', 'aal2')::text;
  s4 uuid;
  fn text;
  e1 jsonb; secs jsonb;
begin
  delete from private.app_settings where key = 'reg_monitor_enabled';
  insert into public.reg_sources (key, authority, name, homepage_url, feed_url, method, jurisdictions, categories, enabled)
  values ('t1-' || sfx, 'Food Standards Agency', 'FSA on GOV.UK', 'https://www.gov.uk/government/organisations/food-standards-agency',
          'https://www.gov.uk/government/organisations/food-standards-agency.atom', 'atom', '{england,wales,northern_ireland}', '{food_safety}', true)
  returning id into s1;
  insert into public.reg_sources (key, authority, name, homepage_url, feed_url, method, jurisdictions, categories, enabled)
  values ('t2-' || sfx, 'Food Standards Agency', 'FSA search', 'https://www.gov.uk/search',
          'https://www.gov.uk/api/search.json?filter_organisations=food-standards-agency', 'govuk_search_api', '{england}', '{food_safety}', true)
  returning id into s2;
  insert into public.reg_sources (key, authority, name, homepage_url, feed_url, method, enabled)
  values ('t3-' || sfx, 'HSE', 'HSE news', 'https://www.hse.gov.uk/', 'https://www.hse.gov.uk/news/feed.xml', 'rss', false)
  returning id into s3;

  -- M1 Kill switch off: nothing is queued
  n := private.reg_queue_checks();
  select count(*) into n from private.reg_monitor_jobs where source_id in (s1, s2, s3);
  if n <> 0 then raise exception 'REGULATORY MONITOR TEST FAILED: M1 queued % with the switch off', n; end if;
  -- switched on, enabled due sources are queued (not the disabled one), and not twice
  insert into private.app_settings (key, value) values ('reg_monitor_enabled', 'on');
  perform private.reg_queue_checks();
  -- one job per host per run, so a site never gets parallel requests (both are on www.gov.uk)
  select count(*) into n from private.reg_monitor_jobs where source_id in (s1, s2) and kind = 'source_check';
  if n <> 1 then raise exception 'REGULATORY MONITOR TEST FAILED: M1 % jobs for one host in one run', n; end if;
  perform private.reg_queue_checks();
  select count(*) into n from private.reg_monitor_jobs where source_id in (s1, s2) and kind = 'source_check';
  if n <> 2 then raise exception 'REGULATORY MONITOR TEST FAILED: M1 expected 2 jobs, got %', n; end if;
  if exists (select 1 from private.reg_monitor_jobs where source_id = s3) then
    raise exception 'REGULATORY MONITOR TEST FAILED: M1 disabled source queued';
  end if;
  passed := passed + 1;

  -- M2 The same canonical URL from two sources: one item, two sightings
  select id into j from private.reg_monitor_jobs where source_id = s1;
  r := public.reg_claim_job(j);
  if r ->> 'kind' <> 'source_check' or r -> 'source' ->> 'method' <> 'atom'
     or not (r -> 'allow_hosts') ? 'www.gov.uk' then
    raise exception 'REGULATORY MONITOR TEST FAILED: M2 claim payload %', r;
  end if;
  if public.reg_claim_job(j) is not null then raise exception 'REGULATORY MONITOR TEST FAILED: M2 claimed twice'; end if;
  e1 := jsonb_build_array(jsonb_build_object(
    'url', 'https://www.gov.uk/guidance/t-' || sfx, 'title', 'Test guidance ' || sfx,
    'published_at', '2026-12-01T09:00:00Z', 'updated_at', '2026-12-01T09:00:00Z', 'summary', 'Sample', 'external_id', 'cid-' || sfx));
  r := public.reg_record_entries(j, e1);
  if (r -> 'items' -> 0 ->> 'needs_fetch')::boolean is not true or (r ->> 'new_items')::int <> 1 then
    raise exception 'REGULATORY MONITOR TEST FAILED: M2 first record %', r;
  end if;
  itm := (r -> 'items' -> 0 ->> 'item_id')::uuid;
  select id into j2 from private.reg_monitor_jobs where source_id = s2;
  perform public.reg_claim_job(j2);
  r := public.reg_record_entries(j2, jsonb_build_array(jsonb_build_object(
    'url', 'https://www.gov.uk/guidance/t-' || sfx, 'title', 'Test guidance ' || sfx,
    'published_at', '2026-12-01T09:00:00Z', 'updated_at', null, 'summary', null, 'external_id', null)));
  if (r -> 'items' -> 0 ->> 'item_id')::uuid <> itm or (r ->> 'new_items')::int <> 0 then
    raise exception 'REGULATORY MONITOR TEST FAILED: M2 second source made a new item %', r;
  end if;
  select count(*) into n from public.reg_items where canonical_url = 'https://www.gov.uk/guidance/t-' || sfx;
  if n <> 1 then raise exception 'REGULATORY MONITOR TEST FAILED: M2 % items', n; end if;
  select count(*) into n from public.reg_sightings where item_id = itm;
  if n <> 2 then raise exception 'REGULATORY MONITOR TEST FAILED: M2 % sightings', n; end if;
  -- the same item found again by its external id under a different address
  r := public.reg_record_entries(j, jsonb_build_array(jsonb_build_object(
    'url', 'https://www.gov.uk/guidance/t-' || sfx || '-renamed', 'title', 'Test guidance ' || sfx,
    'published_at', null, 'updated_at', null, 'summary', null, 'external_id', 'cid-' || sfx)));
  if (r -> 'items' -> 0 ->> 'item_id')::uuid <> itm then
    raise exception 'REGULATORY MONITOR TEST FAILED: M2 external id not matched %', r;
  end if;
  -- a non-https address is refused
  begin
    perform public.reg_record_entries(j, jsonb_build_array(jsonb_build_object('url', 'http://www.gov.uk/x', 'title', 'x')));
    raise exception 'REGULATORY MONITOR TEST FAILED: M2 http entry accepted';
  exception when sqlstate '22023' then null;
  end;
  passed := passed + 1;

  -- M3 Versions: same hash twice → one version; changed hash → version 2, amended
  secs := jsonb_build_array(jsonb_build_object('anchor', 'overview', 'heading', 'Overview', 'text', 'First text'),
                            jsonb_build_object('anchor', 'Who-Needs', 'heading', null, 'text', 'Second'));
  v1 := public.reg_record_version(j, itm, jsonb_build_object('content_hash', 'h1', 'source_updated_at', '2026-12-01T09:00:00Z'), secs);
  v2 := public.reg_record_version(j, itm, jsonb_build_object('content_hash', 'h1', 'source_updated_at', '2026-12-01T09:00:00Z'), secs);
  if v1 is null or v2 <> v1 then raise exception 'REGULATORY MONITOR TEST FAILED: M3 same hash made a new version'; end if;
  select count(*) into n from public.reg_item_versions where item_id = itm;
  if n <> 1 then raise exception 'REGULATORY MONITOR TEST FAILED: M3 % versions', n; end if;
  select string_agg(anchor, ',' order by ord) into st from public.reg_version_sections where version_id = v1;
  if st <> 'overview,who-needs' then raise exception 'REGULATORY MONITOR TEST FAILED: M3 anchors %', st; end if;
  select change_kind into st from public.reg_item_versions where id = v1;
  if st <> 'new' then raise exception 'REGULATORY MONITOR TEST FAILED: M3 first change kind %', st; end if;
  select status into st from public.reg_items where id = itm;
  if st <> 'retrieved' then raise exception 'REGULATORY MONITOR TEST FAILED: M3 item status %', st; end if;
  v3 := public.reg_record_version(j, itm,
    jsonb_build_object('content_hash', 'h2', 'source_updated_at', '2026-12-05T09:00:00Z',
                       'changes', jsonb_build_object('added', '[]'::jsonb, 'removed', '[]'::jsonb, 'changed', '["overview"]'::jsonb),
                       'analysis', jsonb_build_object('doc_type', 'guidance', 'categories', '["food_safety"]'::jsonb,
                                                      'areas', '["food_beverage"]'::jsonb, 'department_kinds', '["kitchen"]'::jsonb,
                                                      'nations', '["england"]'::jsonb)),
    secs);
  select version_no || ':' || change_kind into st from public.reg_item_versions where id = v3;
  if st <> '2:amended' then raise exception 'REGULATORY MONITOR TEST FAILED: M3 second version %', st; end if;
  select status || ':' || coalesce(doc_type, '-') || ':' || array_to_string(categories, ',') into st
  from public.reg_items where id = itm and current_version_id = v3;
  if st is distinct from 'awaiting_verification:guidance:food_safety' then
    raise exception 'REGULATORY MONITOR TEST FAILED: M3 item after analysis %', st;
  end if;
  if not exists (select 1 from public.reg_analyses where version_id = v3 and method = 'rules') then
    raise exception 'REGULATORY MONITOR TEST FAILED: M3 no rules analysis';
  end if;
  select count(*) into n from public.reg_events where item_id = itm and kind in ('detected', 'version_added');
  if n <> 3 then raise exception 'REGULATORY MONITOR TEST FAILED: M3 % events', n; end if;
  -- a later updated date for the item now asks for a fetch again; the same date does not
  r := public.reg_record_entries(j, jsonb_build_array(jsonb_build_object(
    'url', 'https://www.gov.uk/guidance/t-' || sfx, 'title', 'x', 'updated_at', '2026-12-05T09:00:00Z')));
  if (r -> 'items' -> 0 ->> 'needs_fetch')::boolean then raise exception 'REGULATORY MONITOR TEST FAILED: M3 same date refetch'; end if;
  r := public.reg_record_entries(j, jsonb_build_array(jsonb_build_object(
    'url', 'https://www.gov.uk/guidance/t-' || sfx, 'title', 'x', 'updated_at', '2026-12-09T09:00:00Z')));
  if not (r -> 'items' -> 0 ->> 'needs_fetch')::boolean then raise exception 'REGULATORY MONITOR TEST FAILED: M3 newer date not refetched'; end if;
  passed := passed + 1;

  -- M4 ok with zero dated entries: the source stays not_checked; with a dated entry it becomes working
  perform public.reg_finish_job(j2, 'ok', '{}'::jsonb);
  -- j2 recorded one dated entry (published_at), so s2 is working
  select status into st from public.reg_sources where id = s2;
  if st <> 'working' then raise exception 'REGULATORY MONITOR TEST FAILED: M4 dated source status %', st; end if;
  insert into private.reg_monitor_jobs (kind, source_id) values ('source_check', s3) returning id into j2;
  update public.reg_sources set enabled = true where id = s3;
  perform public.reg_claim_job(j2);
  perform public.reg_record_entries(j2, jsonb_build_array(jsonb_build_object('url', 'https://www.hse.gov.uk/undated-' || sfx, 'title', 'Undated')));
  perform public.reg_finish_job(j2, 'ok', '{}'::jsonb);
  select status, next_check_at into st, nxt from public.reg_sources where id = s3;
  if st <> 'not_checked' then raise exception 'REGULATORY MONITOR TEST FAILED: M4 undated source status %', st; end if;
  if nxt is null or nxt < now() + interval '5 hours' then raise exception 'REGULATORY MONITOR TEST FAILED: M4 next check %', nxt; end if;
  if not exists (select 1 from public.reg_monitor_runs where source_id = s3 and outcome = 'ok' and finished_at is not null and entries_read = 1) then
    raise exception 'REGULATORY MONITOR TEST FAILED: M4 run row';
  end if;
  passed := passed + 1;

  -- M5 Back-off: 1 h, 4 h, then failing at the third failure (12 h), then daily
  for n in 1..4 loop
    insert into private.reg_monitor_jobs (kind, source_id) values ('source_check', s3) returning id into j2;
    perform public.reg_claim_job(j2);
    perform public.reg_finish_job(j2, 'timeout', jsonb_build_object('error', 'Timed out'));
    select status, next_check_at into st, nxt from public.reg_sources where id = s3;
    if (n = 1 and (st <> 'not_checked' or nxt not between now() + interval '55 minutes' and now() + interval '65 minutes'))
       or (n = 2 and (st <> 'not_checked' or nxt not between now() + interval '235 minutes' and now() + interval '245 minutes'))
       or (n = 3 and (st <> 'failing' or nxt not between now() + interval '715 minutes' and now() + interval '725 minutes'))
       or (n = 4 and (st <> 'failing' or nxt not between now() + interval '1435 minutes' and now() + interval '1445 minutes')) then
      raise exception 'REGULATORY MONITOR TEST FAILED: M5 after % failures: % next %', n, st, nxt;
    end if;
  end loop;
  select consecutive_failures into n from public.reg_sources where id = s3;
  if n <> 4 then raise exception 'REGULATORY MONITOR TEST FAILED: M5 failures %', n; end if;
  passed := passed + 1;

  -- M6 403 → blocked, not queued again
  insert into private.reg_monitor_jobs (kind, source_id) values ('source_check', s3) returning id into j2;
  perform public.reg_claim_job(j2);
  perform public.reg_finish_job(j2, 'http_403', '{}'::jsonb);
  select status, next_check_at into st, nxt from public.reg_sources where id = s3;
  if st <> 'blocked' or nxt is not null then raise exception 'REGULATORY MONITOR TEST FAILED: M6 % %', st, nxt; end if;
  update public.reg_sources set next_check_at = now() - interval '1 minute' where id = s3;
  perform private.reg_queue_checks();
  if exists (select 1 from private.reg_monitor_jobs where source_id = s3 and claimed_at is null) then
    raise exception 'REGULATORY MONITOR TEST FAILED: M6 blocked source queued';
  end if;
  passed := passed + 1;

  -- M7 Signed-in users cannot run any monitor function or read the jobs
  perform set_config('request.jwt.claims', c_t, true);
  set local role authenticated;
  foreach fn in array array['public.reg_claim_job(uuid)', 'public.reg_record_entries(uuid,jsonb)',
                            'public.reg_record_version(uuid,uuid,jsonb,jsonb)', 'public.reg_finish_job(uuid,text,jsonb)'] loop
    if has_function_privilege(fn, 'execute') then
      raise exception 'REGULATORY MONITOR TEST FAILED: M7 authenticated can execute %', fn;
    end if;
  end loop;
  begin
    perform 1 from private.reg_monitor_jobs limit 1;
    raise exception 'REGULATORY MONITOR TEST FAILED: M7 jobs readable';
  exception when insufficient_privilege then null;
  end;
  reset role;
  perform set_config('request.jwt.claims', '', true);
  if has_function_privilege('anon', 'public.reg_claim_job(uuid)', 'execute') then
    raise exception 'REGULATORY MONITOR TEST FAILED: M7 anon can claim';
  end if;
  passed := passed + 1;

  -- M8 Withdrawn: item withdrawn, versions kept, and a finished job takes no more writes
  v2 := public.reg_record_version(j, itm, jsonb_build_object('content_hash', 'h3', 'withdrawn', true), secs);
  select status into st from public.reg_items where id = itm and withdrawn_at is not null;
  if st is distinct from 'withdrawn' then raise exception 'REGULATORY MONITOR TEST FAILED: M8 status %', st; end if;
  select count(*) into n from public.reg_item_versions where item_id = itm;
  if n <> 3 then raise exception 'REGULATORY MONITOR TEST FAILED: M8 % versions kept', n; end if;
  select change_kind into st from public.reg_item_versions where id = v2;
  if st <> 'withdrawn' then raise exception 'REGULATORY MONITOR TEST FAILED: M8 change kind %', st; end if;
  perform public.reg_finish_job(j, 'ok', '{}'::jsonb);
  begin
    perform public.reg_record_entries(j, e1);
    raise exception 'REGULATORY MONITOR TEST FAILED: M8 finished job still writable';
  exception when sqlstate 'P0001' then null;
  end;
  passed := passed + 1;

  -- M9 Library documents: a document job claims the item with its own host allowed, and finishing
  -- it records the check; purge keeps recent runs
  update public.reg_items set in_library = true, status = 'verified' where id = itm;
  insert into public.reg_items (canonical_url, title, in_library, status)
  values ('https://www.legislation.gov.uk/uksi/2019/1218-' || sfx, 'Doc ' || sfx, true, 'verified') returning id into itm2;
  perform private.reg_queue_checks();
  select id into j2 from private.reg_monitor_jobs where item_id = itm2 and kind = 'document_fetch';
  if j2 is null then raise exception 'REGULATORY MONITOR TEST FAILED: M9 no document job'; end if;
  r := public.reg_claim_job(j2);
  if r ->> 'kind' <> 'document_fetch' or (r -> 'item' ->> 'id')::uuid <> itm2
     or not (r -> 'allow_hosts') ? 'www.legislation.gov.uk' then
    raise exception 'REGULATORY MONITOR TEST FAILED: M9 claim %', r;
  end if;
  perform public.reg_finish_job(j2, 'ok', '{}'::jsonb);
  if not exists (select 1 from public.reg_items where id = itm2 and doc_checked_at > now() - interval '1 minute') then
    raise exception 'REGULATORY MONITOR TEST FAILED: M9 document check not recorded';
  end if;
  perform private.reg_queue_checks();
  select count(*) into n from private.reg_monitor_jobs where item_id = itm2;
  if n <> 1 then raise exception 'REGULATORY MONITOR TEST FAILED: M9 document re-queued too soon (%)', n; end if;
  perform private.reg_monitor_purge();
  if not exists (select 1 from public.reg_monitor_runs where source_id = s1) then
    raise exception 'REGULATORY MONITOR TEST FAILED: M9 purge removed a recent run';
  end if;
  passed := passed + 1;

  -- M11 Comparison: one section changed and one added since the previous version, stored on the
  -- new version with any note the source gave; the first version has no comparison
  select changes into e1 from public.reg_item_versions where id = v1;
  if e1 is not null then raise exception 'REGULATORY MONITOR TEST FAILED: M11 first version changes %', e1; end if;
  insert into private.reg_monitor_jobs (kind, item_id) values ('document_fetch', itm2) returning id into j2;
  perform public.reg_claim_job(j2);
  v1 := public.reg_record_version(j2, itm2, jsonb_build_object('content_hash', 'd1'),
    jsonb_build_array(jsonb_build_object('anchor', 's1', 'text', 'One'), jsonb_build_object('anchor', 's2', 'text', 'Two'),
                      jsonb_build_object('anchor', 'gone', 'text', 'Old')));
  v2 := public.reg_record_version(j2, itm2, jsonb_build_object('content_hash', 'd2', 'changes', jsonb_build_object('note', 'Updated')),
    jsonb_build_array(jsonb_build_object('anchor', 's1', 'text', 'One'), jsonb_build_object('anchor', 's2', 'text', 'Two, amended'),
                      jsonb_build_object('anchor', 's3', 'text', 'Three')));
  select changes into e1 from public.reg_item_versions where id = v2;
  if e1 is distinct from jsonb_build_object('note', 'Updated', 'added', '["s3"]'::jsonb, 'removed', '["gone"]'::jsonb,
                                           'changed', '["s2"]'::jsonb) then
    raise exception 'REGULATORY MONITOR TEST FAILED: M11 changes %', e1;
  end if;
  perform public.reg_finish_job(j2, 'ok', '{}'::jsonb);
  passed := passed + 1;

  -- M12 "Test now": platform admins at aal2 only; queues one manual job even with the switch off;
  -- a switched-off source can be tested (its own host allowed) and stays switched off
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  values (ua, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
          'regmon-' || sfx || '@example.test', now(), now(), now());
  insert into public.reg_sources (key, authority, name, homepage_url, feed_url, method, enabled)
  values ('t4-' || sfx, 'ICO', 'ICO news', 'https://ico.org.uk/', 'https://ico.org.uk/about-the-ico/media-centre/news-and-blogs/feed', 'rss', false)
  returning id into s4;
  update private.app_settings set value = 'off' where key = 'reg_monitor_enabled';
  ok := false;
  begin
    perform set_config('request.jwt.claims', c_t, true);
    set local role authenticated;
    perform public.reg_admin_test_source(s4);
  exception when insufficient_privilege then ok := true;
  end;
  reset role;
  if not ok then raise exception 'REGULATORY MONITOR TEST FAILED: M12 non-admin queued a test'; end if;
  insert into private.platform_admins (user_id) values (ua);
  ok := false;
  begin
    perform set_config('request.jwt.claims', c_a1, true);
    set local role authenticated;
    perform public.reg_admin_test_source(s4);
  exception when insufficient_privilege then ok := true;
  end;
  reset role;
  if not ok then raise exception 'REGULATORY MONITOR TEST FAILED: M12 admin at aal1 queued a test'; end if;
  perform set_config('request.jwt.claims', c_a2, true);
  set local role authenticated;
  j2 := public.reg_admin_test_source(s4);
  if public.reg_admin_test_source(s4) <> j2 then
    reset role;
    raise exception 'REGULATORY MONITOR TEST FAILED: M12 second test queued another job';
  end if;
  reset role;
  perform set_config('request.jwt.claims', '', true);
  select count(*) into n from private.reg_monitor_jobs where source_id = s4 and manual;
  if n <> 1 then raise exception 'REGULATORY MONITOR TEST FAILED: M12 % manual jobs', n; end if;
  r := public.reg_claim_job(j2);
  if r is null or not (r -> 'allow_hosts') ? 'ico.org.uk' then
    raise exception 'REGULATORY MONITOR TEST FAILED: M12 claim %', r;
  end if;
  perform public.reg_record_entries(j2, jsonb_build_array(jsonb_build_object(
    'url', 'https://ico.org.uk/news-' || sfx, 'title', 'News', 'published_at', '2026-12-10T09:00:00Z')));
  perform public.reg_finish_job(j2, 'ok', '{}'::jsonb);
  select status || ':' || enabled::text || ':' || coalesce(next_check_at::text, '-') || ':' || (last_success_at is not null)::text
  into st from public.reg_sources where id = s4;
  if st <> 'not_checked:false:-:true' then raise exception 'REGULATORY MONITOR TEST FAILED: M12 source after test %', st; end if;
  passed := passed + 1;

  -- M10 The scheduled job exists
  select count(*) into n from cron.job where jobname in ('reg-monitor', 'reg-monitor-purge');
  if n <> 2 then raise exception 'REGULATORY MONITOR TEST FAILED: M10 % cron jobs', n; end if;
  passed := passed + 1;

  -- M13 The seeded sources and Library candidates exist with official addresses and evidence.
  -- (They start switched off and pending, but the owner switches sources on and decides candidates
  -- on live, so this checks only what the seeds guarantee for good.)
  select count(*) into n from public.reg_sources
   where key in ('fsa-govuk', 'hse-govuk', 'ico-govuk', 'acas-govuk', 'ehrc-govuk', 'cma-govuk', 'dbt-govuk',
                 'legislation-uksi', 'legislation-ssi', 'legislation-wsi', 'legislation-nisr')
     and feed_url ~ '^https://(www\.gov\.uk|www\.legislation\.gov\.uk)/';
  if n <> 11 then raise exception 'REGULATORY MONITOR TEST FAILED: M13 % seeded sources as expected', n; end if;
  select count(*) into n from public.reg_library_candidates
   where evidence like '[V] 11/12/2026:%'
     and official_url ~ '^https://[a-z0-9.-]+\.gov\.uk(/|$)';
  if n <> 33 then raise exception 'REGULATORY MONITOR TEST FAILED: M13 % seeded candidates as expected', n; end if;
  passed := passed + 1;

  -- M14 The second batch: two more sources and 41 Library candidates in the remaining categories,
  -- each on an official host with dated evidence.
  select count(*) into n from public.reg_sources
   where key in ('defra-govuk', 'govwales-announcements')
     and feed_url ~ '^https://(www\.gov\.uk|www\.gov\.wales)/';
  if n <> 2 then raise exception 'REGULATORY MONITOR TEST FAILED: M14 % second-batch sources as expected', n; end if;
  select count(*) into n from public.reg_library_candidates
   where evidence like '[V] 11/12/2026 (second batch):%'
     and official_url ~ '^https://[a-z0-9.-]+\.(gov\.uk|gov\.scot)(/|$)'
     and category in ('food_safety', 'environment', 'data_protection', 'accessibility', 'consumer', 'other');
  if n <> 41 then raise exception 'REGULATORY MONITOR TEST FAILED: M14 % second-batch candidates as expected', n; end if;
  passed := passed + 1;

  raise exception 'REGULATORY MONITOR TESTS PASSED (%/14)', passed;
end;
$t$;
