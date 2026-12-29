-- Taventra Hub · Speak up (plan "HR: the 7 pillars", task 6).
-- Self-rolling-back. success → "HR SPEAK UP TESTS PASSED (n/n)". Development database only.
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
  if v like 'ERR%' then raise exception 'HR SPEAK UP TEST FAILED: set-up %', v; end if;

  -- R1 any member can send, whatever their role; another business, somebody not signed in to it and anon can't
  if exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('hr_speak_up', 'hr_speak_up_readers', 'hr_my_reports', 'hr_report_by_code', 'hr_report_reply', 'hr_report_choose_reader')
             and has_function_privilege('anon', p.oid, 'execute')) then raise exception 'HR SPEAK UP TEST FAILED: R1 anon'; end if;
  foreach v2 in array array[s1, t1, m2, l2, a2] loop
    v := pg_temp.r(v2, format('select public.hr_speak_up(%L, %L, gen_random_uuid())', org_a, jsonb_build_object('kind', 'harassment', 'location_id', loc,
         'about', '[{"name":"A guest"}]'::jsonb, 'reader', uh, 'text', 'Something happened')));
    if v::jsonb <> '{"sent": true}' then raise exception 'HR SPEAK UP TEST FAILED: R1 % %', v2, v; end if;
  end loop;
  if pg_temp.r(b2, format('select public.hr_speak_up(%L, %L, gen_random_uuid())', org_a, jsonb_build_object('kind', 'other', 'location_id', loc, 'reader', uh, 'text', 'Something'))) not like 'ERR 42501%'
     or pg_temp.r(b2, format('select public.hr_speak_up_readers(%L, null, %L)', org_a, loc)) not like 'ERR 42501%' or pg_temp.r(b2, format('select public.hr_my_reports(%L)', org_a)) not like 'ERR 42501%'
     or pg_temp.r(b2, format('select public.hr_report_by_code(%L, ''x'')', org_a)) not like 'ERR 42501%' then raise exception 'HR SPEAK UP TEST FAILED: R1 other business'; end if;
  if (select count(*) from public.notifications where organisation_id = org_a and recipient_id = uh and title = 'Something new for you to read' and body is null) <> 5 then raise exception 'HR SPEAK UP TEST FAILED: R1 notices'; end if;
  passed := passed + 1;

  -- R2 people named are not offered, by choice or by typing their name; nobody left stores nothing and gives the person outside
  r := pg_temp.r(s1, format('select public.hr_speak_up_readers(%L, null, %L)', org_a, loc))::jsonb;
  if jsonb_array_length(r -> 'readers') <> 2 or r ->> 'outside_phone' <> '01632 960112' or r ->> 'on' <> 'true' then raise exception 'HR SPEAK UP TEST FAILED: R2 readers %', r; end if;
  r := pg_temp.r(s1, format('select public.hr_speak_up_readers(%L, array[%L]::uuid[], %L)', org_a, uh, loc))::jsonb;
  if jsonb_array_length(r -> 'readers') <> 1 or r -> 'readers' -> 0 ->> 'user_id' <> uj::text then raise exception 'HR SPEAK UP TEST FAILED: R2 one left %', r; end if;
  -- a reader who reports isn't offered to themselves
  if pg_temp.r(h2, format('select public.hr_speak_up_readers(%L, null, %L)', org_a, loc)) like '%Amelia%' then raise exception 'HR SPEAK UP TEST FAILED: R2 own reader'; end if;
  n := (select count(*) from private.hr_cases);
  foreach v2 in array array[jsonb_build_array(jsonb_build_object('user_id', uh))::text, '[{"name":" amelia   HART"}]', '[{"name":"Guest"},{"name":"Amelia Hart"}]'] loop
    v := pg_temp.r(s1, format('select public.hr_speak_up(%L, %L, gen_random_uuid())', org_a, jsonb_build_object('kind', 'harassment', 'location_id', loc, 'about', v2::jsonb, 'reader', uh, 'text', 'Something happened')));
    if v::jsonb <> '{"sent": false, "why": "reader"}' then raise exception 'HR SPEAK UP TEST FAILED: R2 sent to the person named % %', v2, v; end if;
  end loop;
  r := pg_temp.r(s1, format('select public.hr_speak_up_readers(%L, array[%L, %L]::uuid[], %L)', org_a, uh, uj, loc))::jsonb;
  if r -> 'readers' <> '[]' or r ->> 'outside_name' <> 'Ruth Bell' then raise exception 'HR SPEAK UP TEST FAILED: R2 nobody left %', r; end if;
  -- not somebody who isn't a reader, and not a made-up person
  foreach v2 in array array[um, ua, us, gen_random_uuid()]::text[] loop
    if pg_temp.r(s1, format('select public.hr_speak_up(%L, %L, gen_random_uuid())', org_a, jsonb_build_object('kind', 'harassment', 'location_id', loc, 'reader', v2, 'text', 'Something'))) not like '%reader%' then raise exception 'HR SPEAK UP TEST FAILED: R2 any reader'; end if;
  end loop;
  if (select count(*) from private.hr_cases) <> n then raise exception 'HR SPEAK UP TEST FAILED: R2 something was stored'; end if;
  passed := passed + 1;

  -- R3 without a name: every table of the database before and after. Only the closed store changes, and nothing in it says who or when
  create temp table before_all (t text primary key, h text, n bigint) on commit drop;
  for k in select cl.oid::regclass::text t from pg_class cl join pg_namespace ns on ns.oid = cl.relnamespace
           where cl.relkind = 'r' and ns.nspname in ('public', 'private', 'auth', 'storage', 'net', 'cron', 'vault') loop
    execute format('insert into before_all select %L, md5(coalesce(string_agg(x::text, chr(10) order by x::text), '''')), count(*) from %s x', k.t, k.t);
  end loop;
  f := gen_random_uuid();
  v := pg_temp.r(s1, format('select public.hr_speak_up(%L, %L, %L)', org_a, jsonb_build_object('kind', 'harassment', 'location_id', loc,
       'about', jsonb_build_array(jsonb_build_object('user_id', ua)), 'reader', uh, 'text', 'He keeps making remarks', 'nameless', true), f));
  v2 := v::jsonb ->> 'code';
  if v2 !~ '^([2-9A-HJ-NP-Z]{4}-){3}[2-9A-HJ-NP-Z]{4}$' then raise exception 'HR SPEAK UP TEST FAILED: R3 code %', v; end if;
  select string_agg(b.t, ', ') into v from before_all b where b.n <> (select (xpath('/row/n/text()', query_to_xml(format('select count(*) as n from %s', b.t), false, true, '')))[1]::text::bigint);
  if exists (select 1 from regexp_split_to_table(v, ', ') x where x !~ '^private\.hr_case') then raise exception 'HR SPEAK UP TEST FAILED: R3 also changed: %', v; end if;
  for k in select cl.oid::regclass::text t from pg_class cl join pg_namespace ns on ns.oid = cl.relnamespace
           where cl.relkind = 'r' and ns.nspname in ('public', 'private', 'auth', 'storage', 'net', 'cron', 'vault') and cl.relname !~ '^hr_case' loop
    execute format('select md5(coalesce(string_agg(x::text, chr(10) order by x::text), '''')) from %s x', k.t) into v;
    if v <> (select h from before_all where t = k.t) then raise exception 'HR SPEAK UP TEST FAILED: R3 % changed', k.t; end if;
  end loop;
  select id into c from private.hr_cases where nameless and organisation_id = org_a;
  for k in select cl.oid::regclass::text t, cl.relname from pg_class cl where cl.relnamespace = 'private'::regnamespace and cl.relkind = 'r' and cl.relname ~ '^hr_case' and cl.relname <> 'hr_case_tries' loop
    execute format('select string_agg(x::text, chr(10)) from %s x where %s = %L', k.t, case when k.relname = 'hr_cases' then 'id' else 'case_id' end, c) into v;
    if v like '%' || us || '%' or v like '%Leah%' or v like '%' || ms || '%' or v like '%' || f || '%' or v like '%' || v2 || '%' or v like '%' || replace(v2, '-', '') || '%'
       or v ~ '[0-9]{2}:[0-9]{2}' then raise exception 'HR SPEAK UP TEST FAILED: R3 % keeps %', k.t, v; end if;
  end loop;
  if exists (select 1 from information_schema.columns where table_schema = 'private' and table_name in ('hr_cases', 'hr_case_people', 'hr_case_handlers', 'hr_case_messages', 'hr_case_tries') and data_type like '%time%') then
    raise exception 'HR SPEAK UP TEST FAILED: R3 a column with a time'; end if;
  passed := passed + 1;

  -- R3b handlers see it, and are told, only from the next day; the same for an answer
  if pg_temp.r(h2, format('select public.hr_case(%L)', c)) not like 'ERR P0002%' or pg_temp.r(h2, format('select public.hr_cases_list(%L)', org_a)) like '%' || c || '%' then raise exception 'HR SPEAK UP TEST FAILED: R3b seen at once'; end if;
  n := (select count(*) from public.notifications where recipient_id = uh);
  perform private.hr_case_morning(d);
  if (select count(*) from public.notifications where recipient_id = uh) <> n then raise exception 'HR SPEAK UP TEST FAILED: R3b told at once'; end if;
  update private.hr_cases set opened_on = opened_on - 1, tell_on = tell_on - 1 where id = c;
  update private.hr_case_handlers set shown_from = shown_from - 1, added_on = added_on - 1 where case_id = c;
  update private.hr_case_messages set shown_from = shown_from - 1, on_day = on_day - 1 where case_id = c;
  update private.hr_case_log set on_day = on_day - 1 where case_id = c;
  perform private.hr_case_morning(d); perform private.hr_case_morning(d);
  if (select count(*) from public.notifications where recipient_id = uh) <> n + 1 then raise exception 'HR SPEAK UP TEST FAILED: R3b the next morning'; end if;
  r := pg_temp.r(h2, format('select public.hr_case(%L)', c))::jsonb;
  if r -> 'messages' -> 0 ->> 'text' <> 'He keeps making remarks' or r -> 'raised_by' <> '[]' or r::text ilike '%leah%' then raise exception 'HR SPEAK UP TEST FAILED: R3b handler %', r; end if;
  passed := passed + 1;

  -- R4 the code opens this report and no other, however it is typed; wrong tries are counted and never block the right code; the person named gets "wrong code"
  r := pg_temp.r(s1, format('select public.hr_report_by_code(%L, %L)', org_a, ' ' || lower(replace(v2, '-', ' ')) || ' '))::jsonb;
  if r ->> 'found' <> 'true' or r ->> 'reader' <> 'Amelia Hart' or r ->> 'state' <> 'reading' or r -> 'id' <> 'null' then raise exception 'HR SPEAK UP TEST FAILED: R4 %', r; end if;
  if pg_temp.r(s1, format('select public.hr_my_reports(%L)', org_a)) like '%remarks%' then raise exception 'HR SPEAK UP TEST FAILED: R4 shown as mine'; end if;
  v := pg_temp.r(a2, format('select public.hr_report_by_code(%L, %L)', org_a, v2));
  if v <> pg_temp.r(a2, format('select public.hr_report_by_code(%L, ''ABCD-ABCD-ABCD-ABCD'')', org_a)) or v::jsonb <> '{"found": false}' then raise exception 'HR SPEAK UP TEST FAILED: R4 the person named %', v; end if;
  if pg_temp.r(b2, format('select public.hr_report_by_code(%L, %L)', org_b, v2))::jsonb <> '{"found": false}' then raise exception 'HR SPEAK UP TEST FAILED: R4 other business'; end if;
  if (select t.wrong from private.hr_case_tries t where t.organisation_id = org_a) <> 2 or (select count(*) from information_schema.columns where table_schema = 'private' and table_name = 'hr_case_tries') <> 3 then raise exception 'HR SPEAK UP TEST FAILED: R4 tries'; end if;
  update private.hr_case_tries set wrong = 500 where organisation_id = org_a;
  if pg_temp.r(s1, format('select public.hr_report_by_code(%L, %L)', org_a, v2)) not like '%"found": true%' then raise exception 'HR SPEAK UP TEST FAILED: R4 blocked by others'; end if;
  update private.hr_case_tries set wrong = 1 where organisation_id = org_a;
  -- answers both ways
  v := pg_temp.r(h2, format('select public.hr_case_message(%L, ''Thank you for telling me'')', c));
  if pg_temp.r(s1, format('select public.hr_report_by_code(%L, %L)', org_a, v2)) not like '%Thank you for telling me%' then raise exception 'HR SPEAK UP TEST FAILED: R4 answer %', v; end if;
  if exists (select 1 from public.notifications where recipient_id = us) then raise exception 'HR SPEAK UP TEST FAILED: R4 told somebody without a name'; end if;
  v := pg_temp.r(s1, format('select public.hr_report_reply(%L, null, %L, ''Before my shift'')', org_a, v2));
  if v::jsonb <> '{"sent": true}' or pg_temp.r(h2, format('select public.hr_case(%L)', c)) like '%Before my shift%' then raise exception 'HR SPEAK UP TEST FAILED: R4 answer shows at once %', v; end if;
  update private.hr_case_messages set shown_from = d where case_id = c;
  if pg_temp.r(h2, format('select public.hr_case(%L)', c)) not like '%Before my shift%' then raise exception 'HR SPEAK UP TEST FAILED: R4 answer never shows'; end if;
  -- the case's log: what they did today isn't there yet, and later it stands at the end of its day, not between two times
  r := pg_temp.r(h2, format('select public.hr_case(%L)', c))::jsonb -> 'log';
  if r::text like '%message_received%' then raise exception 'HR SPEAK UP TEST FAILED: R4 log at once'; end if;
  update private.hr_case_log set on_day = on_day - 1, at = at - interval '1 day' where case_id = c;
  r := pg_temp.r(h2, format('select public.hr_case(%L)', c))::jsonb -> 'log';
  select min(i) into n from jsonb_array_elements(r) with ordinality x(e, i) where e ->> 'what' = 'message_received';
  if n is null or exists (select 1 from jsonb_array_elements(r) with ordinality x(e, i) where i > n and e ->> 'on' = (d - 1)::text and e -> 'at' <> 'null') then raise exception 'HR SPEAK UP TEST FAILED: R4 log order %', r; end if;
  passed := passed + 1;

  -- R5 the same form twice makes one, with the same code; the same answer twice is one
  n := (select count(*) from private.hr_cases);
  v := pg_temp.r(s1, format('select public.hr_speak_up(%L, %L, %L)', org_a, jsonb_build_object('kind', 'harassment', 'location_id', loc, 'reader', uh, 'text', 'He keeps making remarks', 'nameless', true), f));
  if v::jsonb ->> 'code' <> v2 or (select count(*) from private.hr_cases) <> n then raise exception 'HR SPEAK UP TEST FAILED: R5 %', v; end if;
  perform pg_temp.r(s1, format('select public.hr_report_reply(%L, null, %L, ''Before my shift'')', org_a, v2));
  if (select count(*) from private.hr_case_messages where case_id = c and body = 'Before my shift') <> 1 then raise exception 'HR SPEAK UP TEST FAILED: R5 answer twice'; end if;
  passed := passed + 1;

  -- R6 with a name: the reporter sees the messages and the state, never notes, steps or handlers they didn't choose
  f := gen_random_uuid();
  v := pg_temp.r(s1, format('select public.hr_speak_up(%L, %L, %L)', org_a, jsonb_build_object('kind', 'harassment', 'location_id', loc, 'about', jsonb_build_array(jsonb_build_object('user_id', ua)), 'reader', uh, 'text', 'With my name'), f));
  select case_id into c2 from private.hr_case_messages where body = 'With my name';
  perform pg_temp.r(h2, format('select public.hr_case_add_note(%L, ''Secret note'')', c2));
  perform pg_temp.r(h2, format('select public.hr_case_add_handler(%L, %L, ''meeting'')', c2, uj));
  perform pg_temp.r(j2, format('select public.hr_case_message(%L, ''From somebody else'')', c2));
  v := pg_temp.r(s1, format('select public.hr_my_reports(%L)', org_a));
  if v not like '%With my name%' or v not like '%From somebody else%' or v ~ 'Secret|James|Olga|step|note' then raise exception 'HR SPEAK UP TEST FAILED: R6 %', v; end if;
  if (select count(*) from public.notifications where recipient_id = us and title = 'Something new for you to read' and link like '%/me/speak-up') <> 1 then raise exception 'HR SPEAK UP TEST FAILED: R6 notice'; end if;
  if pg_temp.r(s1, format('select public.hr_case(%L)', c2)) not like 'ERR P0002%' or pg_temp.r(t1, format('select public.hr_my_reports(%L)', org_a)) like '%With my name%'
     or pg_temp.r(t1, format('select public.hr_report_reply(%L, %L, null, ''Me too'')', org_a, c2)) not like '%not_found%' then raise exception 'HR SPEAK UP TEST FAILED: R6 others'; end if;
  -- the person who reported can't be named in their own case, so it never disappears for them
  if pg_temp.r(h2, format('select public.hr_case_add_person(%L, %L)', c2, jsonb_build_object('role', 'about', 'user_id', us))) not like 'ERR P0001%' then raise exception 'HR SPEAK UP TEST FAILED: R6 reporter named'; end if;
  passed := passed + 1;

  -- R7 off until two people read and the DPIA date is there; then nothing is stored. What was sent stays readable
  update private.hr_settings set parts_on = '{accidents}' where organisation_id = org_a;
  n := (select count(*) from private.hr_cases);
  if pg_temp.r(t1, format('select public.hr_speak_up(%L, %L, gen_random_uuid())', org_a, jsonb_build_object('kind', 'other', 'location_id', loc, 'reader', uh, 'text', 'Something')))::jsonb <> '{"sent": false, "why": "off"}'
     or pg_temp.r(t1, format('select public.hr_speak_up_readers(%L, null, %L)', org_a, loc))::jsonb ->> 'on' <> 'false' or (select count(*) from private.hr_cases) <> n then raise exception 'HR SPEAK UP TEST FAILED: R7 off'; end if;
  if pg_temp.r(s1, format('select public.hr_my_reports(%L)', org_a)) not like '%With my name%' or pg_temp.r(h2, format('select public.hr_case(%L)', c2)) like 'ERR%' then raise exception 'HR SPEAK UP TEST FAILED: R7 what was sent'; end if;
  update private.hr_settings set parts_on = '{cases,accidents}', reports_without_name = false where organisation_id = org_a;
  if pg_temp.r(t1, format('select public.hr_speak_up(%L, %L, gen_random_uuid())', org_a, jsonb_build_object('kind', 'other', 'location_id', loc, 'reader', uh, 'text', 'Something', 'nameless', true))) not like '%nameless%' then raise exception 'HR SPEAK UP TEST FAILED: R7 without a name is off'; end if;
  update private.hr_settings set reports_without_name = true where organisation_id = org_a;
  passed := passed + 1;

  -- R8 the owner named removes both readers: she learns nothing, and the reporter is told and chooses somebody else; never her
  v := pg_temp.r(a2, format('select public.delete_member(%L, null)', mh));
  v2 := pg_temp.r(a2, format('update public.memberships set status = ''suspended'' where id = %L returning status', mj));
  if v <> '' or v2 <> 'suspended' then raise exception 'HR SPEAK UP TEST FAILED: R8 fixture % %', v, v2; end if;
  update private.hr_settings set report_readers = array[ma, mj, ml] where organisation_id = org_a;
  n := (select count(*) from public.notifications where recipient_id = us);
  perform private.hr_case_morning(d); perform private.hr_case_morning(d);
  if (select count(*) from public.notifications where recipient_id = us) <> n + 1 then raise exception 'HR SPEAK UP TEST FAILED: R8 told %', (select count(*) from public.notifications where recipient_id = us) - n; end if;
  r := pg_temp.r(s1, format('select public.hr_my_reports(%L)', org_a))::jsonb;
  if (select x ->> 'read_by_nobody' from jsonb_array_elements(r) x where x ->> 'id' = c2::text) <> 'true' then raise exception 'HR SPEAK UP TEST FAILED: R8 state'; end if;
  if pg_temp.r(s1, format('select public.hr_report_choose_reader(%L, %L, null, %L)', org_a, c2, ua)) not like '%reader%' or pg_temp.r(s1, format('select public.hr_report_choose_reader(%L, %L, null, %L)', org_a, c2, ul)) not like '%reader%' then
    raise exception 'HR SPEAK UP TEST FAILED: R8 chose the person named, or somebody of another property'; end if;
  update public.employee_assignments set location_id = loc where membership_id = ml;
  v := pg_temp.r(s1, format('select public.hr_report_choose_reader(%L, %L, null, %L)', org_a, c2, ul));
  if v::jsonb <> '{"sent": true}' or pg_temp.r(l2, format('select public.hr_case(%L)', c2)) not like '%With my name%' then raise exception 'HR SPEAK UP TEST FAILED: R8 %', v; end if;
  -- James comes back: he was taken off
  update public.memberships set status = 'active' where id = mj;
  if pg_temp.r(j2, format('select public.hr_case(%L)', c2)) not like 'ERR P0002%' then raise exception 'HR SPEAK UP TEST FAILED: R8 James is back in'; end if;
  if pg_temp.r(s1, format('select public.hr_report_choose_reader(%L, %L, null, %L)', org_a, c2, uj)) not like '%closed%' then raise exception 'HR SPEAK UP TEST FAILED: R8 changed readers while somebody reads'; end if;
  passed := passed + 1;

  -- R9 nonsense is refused, and no error repeats what was written
  foreach v2 in array array['{}', '[]', 'null', '{"kind":"disciplinary","text":"Zebra"}', '{"kind":"other","text":"Zebra"}', '{"kind":"other","text":" ","location_id":"' || loc || '"}',
      '{"kind":"other","text":"Zebra","about":"Zebra","location_id":"' || loc || '"}', '{"kind":"other","text":"Zebra","about":["Zebra"],"location_id":"' || loc || '"}',
      '{"kind":"other","text":"Zebra","nameless":"Zebra","location_id":"' || loc || '"}', '{"kind":"other","text":"' || repeat('Zebra ', 1500) || '","location_id":"' || loc || '","reader":"' || ul || '"}',
      '{"kind":"other","text":"Zebra","about":[{"name":"Z"}],"location_id":"' || loc || '","reader":"' || ul || '"}', '{"kind":"other","text":"Zebra","about":[{"user_id":"' || us || '"}],"location_id":"' || loc || '","reader":"' || ul || '"}'] loop
    v := pg_temp.r(s1, format('select public.hr_speak_up(%L, %L, gen_random_uuid())', org_a, v2));
    if v not like 'ERR P0001%' or v ilike '%zebra%' then raise exception 'HR SPEAK UP TEST FAILED: R9 % gives %', left(v2, 120), left(v, 200); end if;
  end loop;
  passed := passed + 1;

  raise exception 'HR SPEAK UP TESTS PASSED (%/10)', passed;
end;
$t$;
