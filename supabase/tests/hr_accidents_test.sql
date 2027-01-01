-- Taventra Hub · Accident records (plan "HR: the 7 pillars", task 7).
-- Self-rolling-back. success → "HR ACCIDENTS TESTS PASSED (n/n)". Development database only.
do $t$
declare
  ua uuid := gen_random_uuid(); uh uuid := gen_random_uuid(); uj uuid := gen_random_uuid(); um uuid := gen_random_uuid();
  us uuid := gen_random_uuid(); ut uuid := gen_random_uuid(); ul uuid := gen_random_uuid(); ub uuid := gen_random_uuid();
  sfx text := substr(md5(random()::text), 1, 8);
  org_a uuid; org_b uuid; loc uuid; loc2 uuid; r_limited uuid;
  ma uuid; mh uuid; mj uuid; ms uuid; mt uuid; ml uuid;
  a2 text; h2 text; h1 text; j2 text; m2 text; s1 text; t1 text; l2 text; b2 text;
  d date := (now() at time zone 'Europe/London')::date;
  passed int := 0; v text; v2 text; r jsonb; n int; k record; c uuid; c2 uuid; c3 uuid; f uuid;
begin
  -- Runs one statement as a signed-in person and gives its answer, or the error as "ERR state text".
  execute $f$create function pg_temp.r(p_claims text, p_sql text) returns text language plpgsql as $b$
    declare o text;
    begin
      perform set_config('request.jwt.claims', p_claims, true);
      set local role authenticated;
      begin execute p_sql into o; exception when others then o := 'ERR ' || sqlstate || ' ' || sqlerrm; end;
      reset role;
      perform set_config('request.jwt.claims', '', true);
      return coalesce(o, '');
    end $b$ $f$;
  -- Owner Olga is the one complained about. Amelia (HR) and James (owner) read reports. Leah and Tom are staff.
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select x, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'hc-' || substr(x::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[ua, uh, uj, um, us, ut, ul, ub]) as x;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;
  insert into public.profiles (id) select x from unnest(array[ua, uh, uj, um, us, ut, ul, ub]) x on conflict do nothing;
  update public.profiles p set full_name = x.n from (values (ua, 'Olga Accused'), (uh, 'Amelia Hart'), (uj, 'James Hale'), (um, 'Gina Manager'),
    (us, 'Leah Reporter'), (ut, 'Tom Witness'), (ul, 'Lena Limited'), (ub, 'Ben Other')) x(u, n) where p.id = x.u;
  a2 := json_build_object('sub', ua, 'role', 'authenticated', 'aal', 'aal2'); h2 := json_build_object('sub', uh, 'role', 'authenticated', 'aal', 'aal2');
  h1 := json_build_object('sub', uh, 'role', 'authenticated', 'aal', 'aal1'); j2 := json_build_object('sub', uj, 'role', 'authenticated', 'aal', 'aal2');
  m2 := json_build_object('sub', um, 'role', 'authenticated', 'aal', 'aal2'); s1 := json_build_object('sub', us, 'role', 'authenticated', 'aal', 'aal1');
  t1 := json_build_object('sub', ut, 'role', 'authenticated', 'aal', 'aal1'); l2 := json_build_object('sub', ul, 'role', 'authenticated', 'aal', 'aal2');
  b2 := json_build_object('sub', ub, 'role', 'authenticated', 'aal', 'aal2');
  org_a := pg_temp.r(a2, format('select id from public.create_organisation(%L, %L, ''{restaurant}'', ''Site A'')', 'HC Org A', 'hc-a-' || sfx))::uuid;
  org_b := pg_temp.r(b2, format('select id from public.create_organisation(%L, %L, ''{restaurant}'', ''Site B'')', 'HC Org B', 'hc-b-' || sfx))::uuid;
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source)
  select o, 'module', key, 'manual' from public.modules, unnest(array[org_a, org_b]) o where status = 'available';
  insert into public.organisation_modules (organisation_id, module_key)
  select o, m from unnest(array[org_a, org_b]) o
  cross join unnest(array['staff', 'rota', 'time_attendance', 'incidents', 'tasks', 'daily_operations', 'sop_library', 'hr_pay']) with ordinality m(m, i)
  order by i on conflict do nothing;
  select id into loc from public.locations where organisation_id = org_a;
  insert into public.locations (organisation_id, name) values (org_a, 'Site A2') returning id into loc2;
  insert into public.roles (organisation_id, key, name) values (org_a, 'limited_hr', 'Limited HR') returning id into r_limited;
  insert into public.role_permissions (organisation_id, role_id, permission_key)
  select org_a, r_limited, x from unnest(array['hr.view', 'hr.cases', 'people.view', 'incidents.report']) x;
  insert into public.memberships (organisation_id, user_id, role_id)
  select org_a, x.u, ro.id from (values (uh, 'hr_payroll'), (uj, 'owner'), (um, 'general_manager'), (us, 'team_member'), (ut, 'team_member'), (ul, 'limited_hr')) x(u, k)
  join public.roles ro on ro.organisation_id = org_a and ro.key = x.k;
  select id into ma from public.memberships where organisation_id = org_a and user_id = ua;
  select id into mh from public.memberships where organisation_id = org_a and user_id = uh;
  select id into mj from public.memberships where organisation_id = org_a and user_id = uj;
  select id into ms from public.memberships where organisation_id = org_a and user_id = us;
  select id into mt from public.memberships where organisation_id = org_a and user_id = ut;
  select id into ml from public.memberships where organisation_id = org_a and user_id = ul;
  insert into public.employee_assignments (organisation_id, membership_id, location_id)
  select org_a, m.id, case when m.user_id = ul then loc2 else loc end from public.memberships m where m.organisation_id = org_a and m.user_id in (um, us, ut, ul);
  v := pg_temp.r(h2, format('select public.hr_save_setup(%L, 0, %L)', org_a, jsonb_build_object(
    'dpia', jsonb_build_object('cases', d, 'accidents', d), 'parts', '{"cases": true, "accidents": true}'::jsonb,
    'report_readers', jsonb_build_array(mh, mj), 'outside_name', 'Ruth Bell', 'outside_phone', '01632 960112')));
  if v like 'ERR%' then raise exception 'HR ACCIDENTS TEST FAILED: set-up %', v; end if;
  r := jsonb_build_object('happened_on', d - 2, 'happened_at', '14:30', 'place', 'Quagga steps', 'what_happened', 'Zebra slipped on a wet step', 'at_work', true,
       'person', jsonb_build_object('user_id', ut), 'person_job', 'Porter', 'injury', 'Zebra wrist', 'injury_kinds', '["fracture"]'::jsonb, 'to_hospital', true, 'first_aid', 'Cold pack');
  v2 := jsonb_build_object('location_id', loc, 'severity', 'high', 'make_safe', 'The step is wet')::text;

  -- A1 everything RIDDOR Sch. 1 paras 5 to 9 and 18 to 21 ask for is asked; without one of them nothing is made, the issue included
  n := (select count(*) from public.incident_reports);
  foreach v in array array['happened_on', 'happened_at', 'place', 'what_happened', 'at_work', 'person', 'person_job', 'injury'] loop
    if pg_temp.r(s1, format('select public.hr_report_accident(%L, %L, %L)', org_a, v2, r - v)) not like 'ERR P0001%' then raise exception 'HR ACCIDENTS TEST FAILED: A1 % not asked', v; end if;
  end loop;
  foreach v in array array['{"happened_on":"2999-01-01"}', '{"person":{"user_id":"' || ub || '"}}', '{"person":"Zebra"}', '{"injury_kinds":["zebra"]}', '{"happened_at":"zebra"}', '{"report_choice":"reported"}', '{"zebra":1}', '{"injury":""}'] loop
    v := pg_temp.r(s1, format('select public.hr_report_accident(%L, %L, %L)', org_a, v2, r || v::jsonb));
    if v not like 'ERR P0001%' or v ilike '%zebra%' then raise exception 'HR ACCIDENTS TEST FAILED: A1 accepted %', v; end if;
  end loop;
  if (select count(*) from public.incident_reports) <> n then raise exception 'HR ACCIDENTS TEST FAILED: A1 an issue without its record'; end if;
  v := pg_temp.r(s1, format('select public.hr_report_accident(%L, %L, %L)', org_a, v2, r));
  if v like 'ERR%' then raise exception 'HR ACCIDENTS TEST FAILED: A1 %', v; end if;
  c := v::uuid;
  select id into f from private.hr_accidents where incident_id = c;
  passed := passed + 1;

  -- A2 the issue, its log, its notices and events hold no name or injury; managers, and the person who wrote it, can't read the record
  if (select title || ' ' || description from public.incident_reports where id = c) <> 'An accident happened The step is wet' then raise exception 'HR ACCIDENTS TEST FAILED: A2 issue'; end if;
  for k in select cl.oid::regclass::text t from pg_class cl where cl.relnamespace in ('public'::regnamespace, 'private'::regnamespace, 'net'::regnamespace) and cl.relkind = 'r' and cl.relname <> 'hr_accidents' loop
    execute format('select count(*) from %s x where x::text ilike ''%%zebra%%'' or x::text like ''%%Quagga%%''', k.t) into n;
    if n > 0 then raise exception 'HR ACCIDENTS TEST FAILED: A2 % holds details', k.t; end if;
  end loop;
  foreach v in array array[s1, m2, b2, l2, h1] loop
    if pg_temp.r(v, format('select public.hr_accident(%L)', f)) <> 'ERR P0002 Not found.' or pg_temp.r(v, format('select public.hr_save_accident(%L, 1, ''{}'')', f)) <> 'ERR P0002 Not found.' then raise exception 'HR ACCIDENTS TEST FAILED: A2 read by %', v; end if;
  end loop;
  foreach v in array array[s1, m2, b2, h1] loop
    if pg_temp.r(v, format('select public.hr_accidents_list(%L)', org_a)) not like 'ERR 42501%' then raise exception 'HR ACCIDENTS TEST FAILED: A2 list by %', v; end if;
  end loop;
  if pg_temp.r(l2, format('select public.hr_accidents_list(%L)', org_a)) like '%Zebra%' or pg_temp.r(l2, format('select jsonb_array_length(public.hr_accidents_list(%L) -> ''accidents'')', org_a)) <> '0' then raise exception 'HR ACCIDENTS TEST FAILED: A2 another property'; end if;
  if pg_temp.r(m2, format('select count(*) from public.incident_reports where id = %L', c)) <> '1' then raise exception 'HR ACCIDENTS TEST FAILED: A2 the manager needs the issue'; end if;
  passed := passed + 1;

  -- A2b HR reads it, and that is logged without a name; the person who was hurt reads their own, without two-step
  r := pg_temp.r(h2, format('select public.hr_accident(%L)', f))::jsonb;
  if r ->> 'person_name' <> 'Tom Witness' or r ->> 'injury' <> 'Zebra wrist' or r -> 'prompts' <> '["specified"]' or r ->> 'report_by' <> (d + 8)::text or r ->> 'happened_at' <> '14:30:00' then raise exception 'HR ACCIDENTS TEST FAILED: A2b %', r; end if;
  if not exists (select 1 from private.hr_access_log where organisation_id = org_a and action = 'view_accident' and membership_id is null and detail = jsonb_build_object('record_id', f)) then raise exception 'HR ACCIDENTS TEST FAILED: A2b log'; end if;
  r := pg_temp.r(t1, format('select public.hr_accident(%L)', f))::jsonb;
  if r ->> 'injury' <> 'Zebra wrist' or r ? 'choice_reason' or (r ->> 'can_edit')::boolean or pg_temp.r(t1, format('select jsonb_array_length(public.hr_my_accidents(%L))', org_a)) <> '1'
     or pg_temp.r(s1, format('select public.hr_my_accidents(%L)', org_a)) <> '[]' or pg_temp.r(t1, format('select public.hr_save_accident(%L, 1, ''{"injury":"None"}'')', f)) not like 'ERR P0002%' then raise exception 'HR ACCIDENTS TEST FAILED: A2b own %', r; end if;
  passed := passed + 1;

  -- A3 7 and 8 days off, the day itself not counted; 15 days from the accident
  for k in select * from (values (0, 'none'), (1, 'none'), (2, 'to_3'), (4, 'to_3'), (5, 'over_3'), (8, 'over_3'), (9, 'over_7')) x(back, says) loop
    if private.hr_accident_days(date '2027-03-01', date '2027-03-01' + k.back) <> k.says then raise exception 'HR ACCIDENTS TEST FAILED: A3 back after % is %', k.back, private.hr_accident_days(date '2027-03-01', date '2027-03-01' + k.back); end if;
  end loop;
  v := pg_temp.r(h2, format('select public.hr_save_accident(%L, 1, %L)', f, jsonb_build_object('happened_on', d - 20, 'injury_kinds', '[]'::jsonb, 'back_on', d - 11)));
  r := pg_temp.r(h2, format('select public.hr_accident(%L)', f))::jsonb;
  if v <> '2' or r ->> 'days_off' <> 'over_7' or r -> 'prompts' <> '["over_7"]' or r ->> 'report_by' <> (d - 5)::text then raise exception 'HR ACCIDENTS TEST FAILED: A3 % %', v, r; end if;
  passed := passed + 1;

  -- A4 what the answers match
  for k in select * from (values ('{"at_work":false,"to_hospital":true}', '{visitor_hospital}'), ('{"at_work":false,"to_hospital":false,"injury_kinds":["fracture"]}', '{}'),
      ('{"at_work":true,"to_hospital":true}', '{}'), ('{"at_work":true,"injury_kinds":["fracture"],"days_off":"over_7"}', '{specified,over_7}'), ('{"at_work":true,"days_off":"over_3"}', '{over_3}'),
      ('{"at_work":false,"days_off":"over_7"}', '{}'), ('{"at_work":false,"to_hospital":true,"injury_kinds":["death"]}', '{death}'), ('{"at_work":true,"days_off":"to_3"}', '{}')) x(p, says) loop
    if public.hr_accident_prompts(k.p::jsonb) <> k.says::text[] then raise exception 'HR ACCIDENTS TEST FAILED: A4 % gives %', k.p, public.hr_accident_prompts(k.p::jsonb); end if;
  end loop;
  -- the decision is a person's, and needs what the record must hold (Sch. 1 paras 10 and 11)
  foreach v in array array['{"report_choice":"reported"}', '{"report_choice":"reported","reported_on":"2020-01-01","reported_how":"online"}', '{"report_choice":"not_reportable"}', '{"report_choice":"maybe"}'] loop
    if pg_temp.r(h2, format('select public.hr_save_accident(%L, 2, %L)', f, v)) not like 'ERR P0001%' then raise exception 'HR ACCIDENTS TEST FAILED: A4 accepted %', v; end if;
  end loop;
  v := pg_temp.r(h2, format('select public.hr_save_accident(%L, 2, %L)', f, jsonb_build_object('report_choice', 'reported', 'reported_on', d, 'reported_how', 'online', 'reference', 'HSE 123')));
  if v <> '3' then raise exception 'HR ACCIDENTS TEST FAILED: A4 reported %', v; end if;
  passed := passed + 1;

  -- A6 a change keeps the old words; the second of two people saving is told
  if pg_temp.r(h2, format('select public.hr_save_accident(%L, 2, ''{"injury":"Other"}'')', f)) not like 'ERR P0001 Somebody else%' then raise exception 'HR ACCIDENTS TEST FAILED: A6 second save'; end if;
  v := pg_temp.r(h2, format('select public.hr_save_accident(%L, 3, ''{"injury":"Only a bruise"}'')', f));
  r := pg_temp.r(h2, format('select public.hr_accident(%L)', f))::jsonb;
  if r ->> 'injury' <> 'Only a bruise' or r -> 'changes' -> 0 -> 'before' ->> 'injury' <> 'Zebra wrist' or r -> 'changes' -> 0 ->> 'by' <> 'Amelia Hart' or jsonb_array_length(r -> 'changes') <> 3 then raise exception 'HR ACCIDENTS TEST FAILED: A6 %', r -> 'changes'; end if;
  passed := passed + 1;

  -- A5 kept 3 years at least, also when somebody asks for less; a hold on the person keeps it; the issue going doesn't take it along
  if pg_temp.r(h2, format('select public.hr_save_setup(%L, 1, ''{"retention":{"accidents":35}}'')', org_a)) not like 'ERR P0001%' then raise exception 'HR ACCIDENTS TEST FAILED: A5 less than the law line'; end if;
  delete from public.incident_reports where id = c;
  -- (Three years before 29 February is 28 February, and those three years were over yesterday.)
  update private.hr_accidents set entered_on = (d - interval '36 months')::date + (to_char(d, 'MMDD') = '0229')::int where id = f;
  perform private.hr_purge(d, 500);
  if not exists (select 1 from private.hr_accidents where id = f) then raise exception 'HR ACCIDENTS TEST FAILED: A5 deleted early'; end if;
  update private.hr_accidents set entered_on = (d - interval '36 months')::date - 1 where id = f;
  v := pg_temp.r(h2, format('select public.hr_hold_records(%L, ''A claim'')', mt));
  perform private.hr_purge(d, 500);
  if not exists (select 1 from private.hr_accidents where id = f) then raise exception 'HR ACCIDENTS TEST FAILED: A5 held record deleted'; end if;
  perform pg_temp.r(h2, format('select public.hr_release_hold(%L)', v));
  perform private.hr_purge(d, 500);
  if exists (select 1 from private.hr_accidents where id = f) or exists (select 1 from private.hr_accident_changes where accident_id = f) then raise exception 'HR ACCIDENTS TEST FAILED: A5 not deleted when over'; end if;
  passed := passed + 1;

  -- A7 nobody adds a private record to somebody else's report or to another kind of issue; off without the DPIA date; tables closed
  r := jsonb_build_object('happened_on', d, 'happened_at', '10:00', 'place', 'Bar', 'what_happened', 'Fell', 'at_work', false, 'person', '{"name":"A guest"}'::jsonb, 'person_job', 'Guest', 'injury', 'Knee', 'to_hospital', true);
  c := pg_temp.r(s1, format('select public.hr_report_accident(%L, %L, %L)', org_a, v2, r))::uuid;
  if pg_temp.r(t1, format('select public.hr_add_accident(%L, %L)', c, r)) not like 'ERR 42501%' or pg_temp.r(s1, format('select public.hr_add_accident(%L, %L)', c, r)) not like 'ERR P0001%'
     or pg_temp.r(b2, format('select public.hr_report_accident(%L, %L, %L)', org_a, v2, r)) not like 'ERR%' then raise exception 'HR ACCIDENTS TEST FAILED: A7 who'; end if;
  if has_table_privilege('authenticated', 'private.hr_accidents', 'select') or has_table_privilege('authenticated', 'private.hr_accident_changes', 'select')
     or has_function_privilege('anon', 'public.hr_accident(uuid)', 'execute') or has_function_privilege('anon', 'public.hr_report_accident(uuid, jsonb, jsonb)', 'execute') then raise exception 'HR ACCIDENTS TEST FAILED: A7 privileges'; end if;
  update private.hr_settings set parts_on = '{cases}' where organisation_id = org_a;
  if pg_temp.r(s1, format('select public.hr_report_accident(%L, %L, %L)', org_a, v2, r)) not like 'ERR P0001%' then raise exception 'HR ACCIDENTS TEST FAILED: A7 off'; end if;
  passed := passed + 1;

  raise exception 'HR ACCIDENTS TESTS PASSED (%/8)', passed;
end;
$t$;
