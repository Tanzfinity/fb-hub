-- Taventra Hub · Safe to speak, what an independent review found (29/12/2026): names typed in part, whose report it is, a form sent again with
-- something changed, codes that others could block, numbers that gave the time away, and somebody's own letter.
-- Self-rolling-back. success → "HR SPEAK REVIEW TESTS PASSED (n/n)". Development database only.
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
  if v like 'ERR%' then raise exception 'HR SPEAK REVIEW TEST FAILED: set-up %', v; end if;


  -- V1 a name typed in part, with another apostrophe or without accents still keeps that person out: not the reader, not chosen later, not added
  update private.hr_settings set report_readers = array[mh, mj, ma] where organisation_id = org_a;
  for k in select * from (values ('Olga Accused', 'Olga'), ('Olga Accused', 'accused'), ('Olga O''Neill', 'Olga O’Neill'), ('Olga José Núñez', 'olga jose nunez'), ('Olga Accused', 'Olga Accused (owner)')) x(full_name, typed) loop
    update public.profiles set full_name = k.full_name where id = ua;
    v := pg_temp.r(s1, format('select public.hr_speak_up(%L, %L, gen_random_uuid())', org_a, jsonb_build_object('kind', 'harassment', 'location_id', loc,
         'about', jsonb_build_array(jsonb_build_object('name', k.typed)), 'reader', ua, 'text', 'Zebra to her')));
    if v::jsonb <> '{"sent": false, "why": "reader"}' then raise exception 'HR SPEAK REVIEW TEST FAILED: V1 "%" was sent to % %', k.typed, k.full_name, v; end if;
  end loop;
  -- the same words in another writing are the same person, by account
  v := pg_temp.r(s1, format('select public.hr_speak_up(%L, %L, gen_random_uuid())', org_a, jsonb_build_object('kind', 'harassment', 'location_id', loc, 'about', '[{"name":"Olga O’Neill"}]'::jsonb, 'reader', uh, 'text', 'About the apostrophe')));
  update public.profiles set full_name = 'Olga O''Neill' where id = ua;
  v := pg_temp.r(s1, format('select public.hr_speak_up(%L, %L, gen_random_uuid())', org_a, jsonb_build_object('kind', 'harassment', 'location_id', loc, 'about', '[{"name":"Olga O’Neill"}]'::jsonb, 'reader', uh, 'text', 'About the apostrophe 2')));
  if not exists (select 1 from private.hr_case_people p join private.hr_case_messages g on g.case_id = p.case_id where g.body = 'About the apostrophe 2' and p.user_id = ua) then raise exception 'HR SPEAK REVIEW TEST FAILED: V1 not shut out by account'; end if;
  update public.profiles set full_name = 'Olga Accused' where id = ua;
  v := pg_temp.r(s1, format('select public.hr_speak_up(%L, %L, gen_random_uuid())', org_a, jsonb_build_object('kind', 'harassment', 'location_id', loc, 'about', '[{"name":"Olga"}]'::jsonb, 'reader', uh, 'text', 'About Olga')));
  select case_id into c from private.hr_case_messages where body = 'About Olga';
  v := pg_temp.r(h2, format('select public.hr_case_add_handler(%L, %L, ''helps'')', c, ua));
  if v not like 'ERR P0001 A name in this case can mean this person%' or pg_temp.r(a2, format('select public.hr_case(%L)', c)) not like 'ERR P0002%' then raise exception 'HR SPEAK REVIEW TEST FAILED: V1 added as handler %', v; end if;
  -- somebody else is still welcome, and naming a handler in part is asked about
  v := pg_temp.r(h2, format('select public.hr_case_add_handler(%L, %L, ''helps'')', c, uj));
  if v <> '' then raise exception 'HR SPEAK REVIEW TEST FAILED: V1 James %', v; end if;
  v := pg_temp.r(h2, format('select public.hr_case_add_person(%L, ''{"role":"about","name":"James"}'')', c));
  if v not like 'ERR P0001 This name can mean somebody who handles this case%' then raise exception 'HR SPEAK REVIEW TEST FAILED: V1 handler named in part %', v; end if;
  v := pg_temp.r(h2, format('select public.hr_case_add_person(%L, ''{"role":"about","name":"James Porter"}'')', c));
  if v <> '' or pg_temp.r(j2, format('select public.hr_case(%L)', c)) like 'ERR%' then raise exception 'HR SPEAK REVIEW TEST FAILED: V1 another James %', v; end if;
  -- nobody reads it any more: the person named in part can't be chosen either
  update public.memberships set status = 'suspended' where id in (mh, mj);
  if pg_temp.r(s1, format('select public.hr_report_choose_reader(%L, %L, null, %L)', org_a, c, ua))::jsonb <> '{"sent": false, "why": "reader"}' then raise exception 'HR SPEAK REVIEW TEST FAILED: V1 chosen later'; end if;
  update public.memberships set status = 'active' where id in (mh, mj);
  passed := passed + 1;

  -- V2 a report stays with whoever sent it: "raised it" added by a handler shows it to nobody, tells nobody, and can be taken out again
  v := pg_temp.r(t1, format('select public.hr_speak_up(%L, %L, gen_random_uuid())', org_a, jsonb_build_object('kind', 'harassment', 'location_id', loc, 'reader', uh, 'text', 'Tom without a name', 'nameless', true)));
  v2 := v::jsonb ->> 'code';
  perform pg_temp.r(t1, format('select public.hr_speak_up(%L, %L, gen_random_uuid())', org_a, jsonb_build_object('kind', 'harassment', 'location_id', loc, 'reader', uh, 'text', 'Tom with his name')));
  update private.hr_case_handlers set shown_from = d; update private.hr_case_messages set shown_from = d;
  foreach v in array array['Tom without a name', 'Tom with his name'] loop
    select case_id into c from private.hr_case_messages where body = v;
    n := (select count(*) from public.notifications where recipient_id = us);
    if pg_temp.r(h2, format('select public.hr_case_add_person(%L, %L)', c, jsonb_build_object('role', 'raised_by', 'user_id', us))) <> '' then raise exception 'HR SPEAK REVIEW TEST FAILED: V2 not added'; end if;
    perform pg_temp.r(h2, format('select public.hr_case_message(%L, ''An answer'')', c));
    if pg_temp.r(s1, format('select public.hr_my_reports(%L)', org_a)) like '%' || v || '%' or pg_temp.r(s1, format('select public.hr_report_reply(%L, %L, null, ''Hello'')', org_a, c)) not like '%not_found%'
       or (select count(*) from public.notifications where recipient_id = us) <> n then raise exception 'HR SPEAK REVIEW TEST FAILED: V2 "%" is shown to somebody a handler added', v; end if;
    if pg_temp.r(h2, format('select public.hr_case_remove_person(%L, %L)', c, (select id from private.hr_case_people where case_id = c and user_id = us))) <> '' then raise exception 'HR SPEAK REVIEW TEST FAILED: V2 cannot be corrected'; end if;
  end loop;
  -- the sender still has it, and stays on it
  if pg_temp.r(t1, format('select public.hr_my_reports(%L)', org_a)) not like '%Tom with his name%An answer%' or not exists (select 1 from public.notifications where recipient_id = ut)
     or pg_temp.r(h2, format('select public.hr_case_remove_person(%L, %L)', c, (select id from private.hr_case_people where case_id = c and user_id = ut))) not like 'ERR P0001%' then raise exception 'HR SPEAK REVIEW TEST FAILED: V2 the sender'; end if;
  passed := passed + 1;

  -- V3 the first try arrived but its answer was lost, and the form was changed: nobody is told that their name was left out when it wasn't
  f := gen_random_uuid();
  perform pg_temp.r(t1, format('select public.hr_speak_up(%L, %L, %L)', org_a, jsonb_build_object('kind', 'other', 'location_id', loc, 'reader', uh, 'text', 'First words'), f));
  if pg_temp.r(t1, format('select public.hr_speak_up(%L, %L, %L)', org_a, jsonb_build_object('kind', 'other', 'location_id', loc, 'reader', uh, 'text', 'First words', 'nameless', true), f))::jsonb <> '{"sent": false, "why": "already"}'
     or pg_temp.r(t1, format('select public.hr_speak_up(%L, %L, %L)', org_a, jsonb_build_object('kind', 'other', 'location_id', loc, 'reader', uh, 'text', 'Other words'), f))::jsonb <> '{"sent": false, "why": "already"}'
     or pg_temp.r(t1, format('select public.hr_speak_up(%L, %L, %L)', org_a, jsonb_build_object('kind', 'other', 'location_id', loc, 'reader', uh, 'text', ' First words '), f))::jsonb <> '{"sent": true}' then raise exception 'HR SPEAK REVIEW TEST FAILED: V3 named first'; end if;
  -- a name added to the form after the first try is never quietly left out
  if pg_temp.r(t1, format('select public.hr_speak_up(%L, %L, %L)', org_a, jsonb_build_object('kind', 'other', 'location_id', loc, 'reader', uh, 'text', 'First words', 'about', '[{"name":"Somebody Else"}]'::jsonb), f))::jsonb <> '{"sent": false, "why": "already"}'
     or pg_temp.r(t1, format('select public.hr_speak_up(%L, %L, %L)', org_a, jsonb_build_object('kind', 'other', 'location_id', loc, 'reader', uj, 'text', 'First words'), f))::jsonb <> '{"sent": false, "why": "already"}' then raise exception 'HR SPEAK REVIEW TEST FAILED: V3 a name or another reader left out'; end if;
  -- sent without a name first: always the code that works
  f := gen_random_uuid();
  perform pg_temp.r(t1, format('select public.hr_speak_up(%L, %L, %L)', org_a, jsonb_build_object('kind', 'other', 'location_id', loc, 'reader', uh, 'text', 'Quiet words', 'nameless', true), f));
  v := pg_temp.r(t1, format('select public.hr_speak_up(%L, %L, %L)', org_a, jsonb_build_object('kind', 'other', 'location_id', loc, 'reader', uh, 'text', 'Quiet words'), f));
  if pg_temp.r(t1, format('select public.hr_report_by_code(%L, %L)', org_a, v::jsonb ->> 'code')) not like '%Quiet words%' then raise exception 'HR SPEAK REVIEW TEST FAILED: V3 without a name first %', v; end if;
  if v::jsonb -> 'changed' <> 'true' or pg_temp.r(t1, format('select public.hr_speak_up(%L, %L, %L)', org_a, jsonb_build_object('kind', 'other', 'location_id', loc, 'reader', uh, 'text', 'Quiet words', 'nameless', true), f))::jsonb ? 'changed' then raise exception 'HR SPEAK REVIEW TEST FAILED: V3 changed'; end if;
  passed := passed + 1;

  -- V4 wrong codes typed by somebody else never lock out the person with the right one
  for n in 1 .. 502 loop perform pg_temp.r(a2, format('select public.hr_report_by_code(%L, ''WRONG%s'')', org_a, n)); end loop;
  if pg_temp.r(t1, format('select public.hr_report_by_code(%L, %L)', org_a, v2)) not like '%Tom without a name%' then raise exception 'HR SPEAK REVIEW TEST FAILED: V4 blocked'; end if;
  if (select wrong from private.hr_case_tries where organisation_id = org_a) > 500 then raise exception 'HR SPEAK REVIEW TEST FAILED: V4 counts without end'; end if;
  passed := passed + 1;

  -- V5 the lines of a report without a name carry no number that places them between two times: each case counts its own
  if exists (select 1 from private.hr_cases q where q.organisation_id = org_a and ((select max(g.id) from private.hr_case_log g where g.case_id = q.id) <> (select count(*) from private.hr_case_log g where g.case_id = q.id)
             or (select max(g.id) from private.hr_case_messages g where g.case_id = q.id) <> (select count(*) from private.hr_case_messages g where g.case_id = q.id))) then raise exception 'HR SPEAK REVIEW TEST FAILED: V5 numbers run through all cases'; end if;
  if exists (select 1 from pg_depend dp join pg_class sq on sq.oid = dp.objid and sq.relkind = 'S' join pg_class tb on tb.oid = dp.refobjid where tb.relname ~ '^hr_case') then raise exception 'HR SPEAK REVIEW TEST FAILED: V5 a shared sequence'; end if;
  passed := passed + 1;

  -- V6 somebody in HR can read their own letter, but never take it back or delete its draft
  v := pg_temp.r(a2, format('select public.hr_save_letter(null, %L, ''change'', ''{"title":"Change","employer":"X Ltd"}'', null)', mh));
  if pg_temp.r(h2, format('select public.hr_delete_draft(%L)', v)) not like 'ERR 42501%' then raise exception 'HR SPEAK REVIEW TEST FAILED: V6 own draft deleted'; end if;
  v2 := pg_temp.r(a2, format('select public.hr_letter(%L) ->> ''fingerprint''', v));
  perform pg_temp.r(a2, format('select public.hr_send_letter(%L, %L)', v, v2));
  if pg_temp.r(h2, format('select public.hr_take_back_letter(%L)', v)) not like 'ERR 42501%' then raise exception 'HR SPEAK REVIEW TEST FAILED: V6 own letter taken back'; end if;
  if pg_temp.r(a2, format('select public.hr_take_back_letter(%L)', v)) <> '' then raise exception 'HR SPEAK REVIEW TEST FAILED: V6 the sender cannot'; end if;
  passed := passed + 1;

  raise exception 'HR SPEAK REVIEW TESTS PASSED (%/6)', passed;
end;
$t$;
