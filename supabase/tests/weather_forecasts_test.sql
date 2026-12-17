-- Taventra Hub · Met Office weather on the rota: forecast cache, sync jobs and who may write.
-- Reads by members at the site; writes only through the service-role functions used by the
-- weather-sync Edge Function; a 429 stops the queue for the rest of the London day.
-- Self-rolling-back. success → "WEATHER FORECASTS TESTS PASSED (n/n)". Development database only.
do $t$
declare
  uo uuid := gen_random_uuid(); um uuid := gen_random_uuid(); ux uuid := gen_random_uuid();
  sfx text := substr(md5(random()::text), 1, 8);
  org_a uuid; org_b uuid; loc uuid; loc2 uuid; loc3 uuid; locb uuid; kitchen uuid; mm uuid;
  job uuid; job2 uuid; n int; ok boolean; passed int := 0;
  c_o text := json_build_object('sub', uo, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_m text := json_build_object('sub', um, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_x text := json_build_object('sub', ux, 'role', 'authenticated', 'aal', 'aal1')::text;
  today date := (now() at time zone 'Europe/London')::date;
begin
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select x, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'wx-' || substr(x::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[uo, um, ux]) as x;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;

  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  select id into org_a from public.create_organisation('Weather A', 'wx-a-' || sfx, '{restaurant}', 'Site A');
  select id into loc from public.locations where organisation_id = org_a;
  reset role;
  perform set_config('request.jwt.claims', c_x, true);
  set local role authenticated;
  select id into org_b from public.create_organisation('Weather B', 'wx-b-' || sfx, '{restaurant}', 'Site B');
  select id into locb from public.locations where organisation_id = org_b;
  reset role;
  -- Module plans: grant and switch on staff and rota (fixture only)
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source)
  select o, 'module', m, 'manual' from unnest(array[org_a, org_b]) o cross join unnest(array['staff','rota']) m
  on conflict do nothing;
  insert into public.organisation_modules (organisation_id, module_key)
  select o, m from unnest(array[org_a, org_b]) o cross join unnest(array['staff','rota']) with ordinality m(m, i)
  order by i on conflict do nothing;
  insert into public.locations (organisation_id, name) values (org_a, 'Site A2') returning id into loc2;
  insert into public.locations (organisation_id, name) values (org_a, 'Site A3 no position') returning id into loc3;
  insert into public.departments (organisation_id, location_id, name, kind) values (org_a, loc, 'Kitchen', 'kitchen') returning id into kitchen;
  insert into public.memberships (organisation_id, user_id, role_id)
  select org_a, um, r.id from public.roles r where r.organisation_id = org_a and r.key = 'department_manager';
  select id into mm from public.memberships where organisation_id = org_a and user_id = um;
  insert into public.employee_assignments (organisation_id, membership_id, location_id, department_id)
  values (org_a, mm, loc, kitchen);

  -- Site positions come from Clock-in settings; Site A3 has none
  insert into public.clock_settings (location_id, organisation_id, latitude, longitude) values
    (loc, org_a, 51.5072, -0.1276), (loc2, org_a, 53.4808, -2.2426), (locb, org_b, 55.9533, -3.1883);
  insert into public.clock_settings (location_id, organisation_id) values (loc3, org_a);
  insert into public.weather_forecasts (organisation_id, location_id, day, symbol_code, max_c, min_c) values
    (org_a, loc, today, 7, 9.4, 3.6), (org_a, loc2, today, 1, 8, 2), (org_b, locb, today, 12, 6, 1);

  -- W1 Members read their own sites' forecasts: the owner sees both sites, a department manager only theirs
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  select count(*) into n from public.weather_forecasts;
  reset role;
  if n <> 2 then raise exception 'WEATHER FORECASTS TEST FAILED: W1 owner saw % rows, expected 2', n; end if;
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  select count(*) into n from public.weather_forecasts;
  reset role;
  if n <> 1 then raise exception 'WEATHER FORECASTS TEST FAILED: W1 department manager saw % rows, expected 1', n; end if;
  passed := passed + 1;

  -- W2 Another organisation sees only its own; anon has no access
  perform set_config('request.jwt.claims', c_x, true);
  set local role authenticated;
  select count(*) into n from public.weather_forecasts;
  reset role;
  if n <> 1 or has_table_privilege('anon', 'public.weather_forecasts', 'select') then
    raise exception 'WEATHER FORECASTS TEST FAILED: W2 isolation or anon access (%)', n;
  end if;
  passed := passed + 1;

  -- W3 Signed-in people cannot write forecasts directly
  if has_table_privilege('authenticated', 'public.weather_forecasts', 'insert')
     or has_table_privilege('authenticated', 'public.weather_forecasts', 'update')
     or has_table_privilege('authenticated', 'public.weather_forecasts', 'delete') then
    raise exception 'WEATHER FORECASTS TEST FAILED: W3 authenticated can write forecasts';
  end if;
  passed := passed + 1;

  -- W4 Only the service role can claim jobs and store forecasts
  if has_function_privilege('authenticated', 'public.weather_claim_job(uuid)', 'execute')
     or has_function_privilege('authenticated', 'public.weather_store(uuid, uuid, jsonb)', 'execute')
     or has_function_privilege('authenticated', 'public.weather_finish_job(uuid, text)', 'execute')
     or has_function_privilege('anon', 'public.weather_claim_job(uuid)', 'execute')
     or not has_function_privilege('service_role', 'public.weather_claim_job(uuid)', 'execute')
     or not has_function_privilege('service_role', 'public.weather_store(uuid, uuid, jsonb)', 'execute')
     or not has_function_privilege('service_role', 'public.weather_finish_job(uuid, text)', 'execute')
     or has_function_privilege('authenticated', 'private.weather_queue()', 'execute') then
    raise exception 'WEATHER FORECASTS TEST FAILED: W4 function grants';
  end if;
  passed := passed + 1;

  -- W5 The queue adds one job; a claim returns only sites with a position, and only once
  delete from private.weather_jobs;
  job := private.weather_queue();
  job2 := private.weather_queue(); -- a job is already waiting: no second one
  if job is null or job2 is not null or (select count(*) from private.weather_jobs) <> 1 then
    raise exception 'WEATHER FORECASTS TEST FAILED: W5 queue made % jobs', (select count(*) from private.weather_jobs);
  end if;
  set local role service_role;
  select count(*) into n from public.weather_claim_job(job) c
  where c.location_id in (loc, loc2, locb, loc3);
  reset role;
  if n <> 3 then raise exception 'WEATHER FORECASTS TEST FAILED: W5 claim returned % sites, expected 3', n; end if;
  set local role service_role;
  select count(*) into n from public.weather_claim_job(job);
  reset role;
  if n <> 0 then raise exception 'WEATHER FORECASTS TEST FAILED: W5 job claimed twice'; end if;
  passed := passed + 1;

  -- W6 Store writes and replaces days for a claimed job, rounding nothing away
  set local role service_role;
  n := public.weather_store(job, loc, jsonb_build_array(
    jsonb_build_object('day', today, 'symbol', 3, 'max', 10.2, 'min', 4.1),
    jsonb_build_object('day', today + 1, 'symbol', 15, 'max', 7, 'min', null)));
  reset role;
  if n <> 2 or (select (symbol_code, max_c, min_c)::text from public.weather_forecasts where location_id = loc and day = today) <> '(3,10.2,4.1)'
     or (select organisation_id from public.weather_forecasts where location_id = loc and day = today + 1) <> org_a then
    raise exception 'WEATHER FORECASTS TEST FAILED: W6 store wrote % rows', n;
  end if;
  passed := passed + 1;

  -- W7 Store refuses an unknown site, a site without a position, bad values and an unclaimed job
  n := 0;
  set local role service_role;
  begin perform public.weather_store(job, gen_random_uuid(), '[]'::jsonb);
  exception when others then n := n + 1; end;
  begin perform public.weather_store(job, loc3, '[]'::jsonb);
  exception when others then n := n + 1; end;
  begin perform public.weather_store(job, loc, jsonb_build_array(jsonb_build_object('day', today, 'symbol', 31, 'max', 5, 'min', 1)));
  exception when others then n := n + 1; end;
  begin perform public.weather_store(job, loc, jsonb_build_array(jsonb_build_object('day', today, 'symbol', 1, 'max', 95, 'min', 1)));
  exception when others then n := n + 1; end;
  begin perform public.weather_store(gen_random_uuid(), loc, '[]'::jsonb);
  exception when others then n := n + 1; end;
  reset role;
  if n <> 5 then raise exception 'WEATHER FORECASTS TEST FAILED: W7 refused % of 5', n; end if;
  passed := passed + 1;

  -- W8 A finished job takes no more writes; a 429 stops the queue for the rest of the day
  set local role service_role;
  perform public.weather_finish_job(job, 'rate_limited');
  ok := false;
  begin perform public.weather_store(job, loc, '[]'::jsonb);
  exception when others then ok := true; end;
  reset role;
  job2 := private.weather_queue();
  if not ok or job2 is not null or (select count(*) from private.weather_jobs) <> 1 then
    raise exception 'WEATHER FORECASTS TEST FAILED: W8 finished job or rate limit (%)', job2;
  end if;
  passed := passed + 1;

  -- W9 The job outcome must be one of the known codes
  ok := false;
  set local role service_role;
  begin perform public.weather_finish_job(job, 'anything');
  exception when others then ok := true; end;
  reset role;
  if not ok then raise exception 'WEATHER FORECASTS TEST FAILED: W9 unknown outcome accepted'; end if;
  passed := passed + 1;

  -- W10 Demo businesses are skipped, except the registered Oakmere showcase
  update public.organisations set is_demo = true where id = org_b;
  select count(*) into n from private.weather_sites() s where s.location_id = locb;
  if n <> 0 then raise exception 'WEATHER FORECASTS TEST FAILED: W10 a demo business was included'; end if;
  if exists (select 1 from private.showcase_demo) then
    update private.showcase_demo set organisation_id = org_b;
  else
    insert into private.showcase_demo (login_user_id, organisation_id) values (ux, org_b);
  end if;
  select count(*) into n from private.weather_sites() s where s.location_id = locb;
  if n <> 1 then raise exception 'WEATHER FORECASTS TEST FAILED: W10 the showcase was skipped (%)', n; end if;
  passed := passed + 1;

  -- W11 Wind: store keeps wind speed and gust (mph); days without wind keep nulls; out of range refused
  insert into private.weather_jobs (claimed_at) values (now()) returning id into job;
  set local role service_role;
  n := public.weather_store(job, loc, jsonb_build_array(
    jsonb_build_object('day', today, 'symbol', 3, 'max', 10.2, 'min', 4.1, 'wind', 18, 'gust', 41),
    jsonb_build_object('day', today + 1, 'symbol', 15, 'max', 7, 'min', null)));
  ok := false;
  begin perform public.weather_store(job, loc, jsonb_build_array(jsonb_build_object('day', today + 2, 'symbol', 1, 'max', 5, 'min', 1, 'wind', 500)));
  exception when others then ok := true; end;
  reset role;
  if (select (wind_mph, gust_mph)::text from public.weather_forecasts where location_id = loc and day = today) <> '(18,41)'
     or (select (wind_mph, gust_mph)::text from public.weather_forecasts where location_id = loc and day = today + 1) <> '(,)'
     or not ok then
    raise exception 'WEATHER FORECASTS TEST FAILED: W11 wind not stored as expected';
  end if;
  passed := passed + 1;

  -- W12 A later partial day (the feed's "yesterday": no picture, no high) keeps the stored
  -- daytime values and takes the new low; a full day still replaces everything
  set local role service_role;
  n := public.weather_store(job, loc, jsonb_build_array(
    jsonb_build_object('day', today + 3, 'symbol', 7, 'max', 9, 'min', 3, 'wind', 30, 'gust', 45),
    jsonb_build_object('day', today + 4, 'symbol', 7, 'max', 9, 'min', 3, 'wind', 30, 'gust', 45)));
  n := public.weather_store(job, loc, jsonb_build_array(
    jsonb_build_object('day', today + 3, 'symbol', null, 'max', null, 'min', 2.5),
    jsonb_build_object('day', today + 4, 'symbol', 3, 'max', 8, 'min', 2)));
  reset role;
  if (select (symbol_code, max_c, min_c, wind_mph, gust_mph)::text from public.weather_forecasts where location_id = loc and day = today + 3) <> '(7,9.0,2.5,30,45)'
     or (select (symbol_code, max_c, min_c, wind_mph, gust_mph)::text from public.weather_forecasts where location_id = loc and day = today + 4) <> '(3,8.0,2.0,,)' then
    raise exception 'WEATHER FORECASTS TEST FAILED: W12 partial day % / full day %',
      (select (symbol_code, max_c, min_c, wind_mph, gust_mph)::text from public.weather_forecasts where location_id = loc and day = today + 3),
      (select (symbol_code, max_c, min_c, wind_mph, gust_mph)::text from public.weather_forecasts where location_id = loc and day = today + 4);
  end if;
  passed := passed + 1;

  raise exception 'WEATHER FORECASTS TESTS PASSED (%/12)', passed;
end
$t$;
