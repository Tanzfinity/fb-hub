-- Taventra Hub · Cases, the closed store (plan "HR: the 7 pillars", task 5).
-- Self-rolling-back. success → "HR CASES TESTS PASSED (n/n)". Development database only.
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
  if v like 'ERR%' then raise exception 'HR CASES TEST FAILED: set-up %', v; end if;

  -- C0 nothing is reachable directly, nothing for anon
  for k in select cl.oid::regclass::text t from pg_class cl where cl.relnamespace = 'private'::regnamespace and cl.relkind = 'r' and cl.relname ~ '^hr_case' loop
    foreach v in array array['anon', 'authenticated', 'service_role'] loop
      if has_table_privilege(v, k.t, 'select, insert, update, delete') then raise exception 'HR CASES TEST FAILED: C0 % may use %', v, k.t; end if;
    end loop;
  end loop;
  select count(*) into n from pg_class cl where cl.relnamespace = 'private'::regnamespace and cl.relkind = 'r' and cl.relname ~ '^hr_case' and cl.relrowsecurity;
  if n < 8 then raise exception 'HR CASES TEST FAILED: C0 % tables with RLS', n; end if;
  if exists (select 1 from pg_proc p where p.pronamespace in ('public'::regnamespace, 'private'::regnamespace) and p.proname ~ '^hr_(case|can_open|speak|report|my_report)'
             and (has_function_privilege('anon', p.oid, 'execute') or (p.pronamespace = 'private'::regnamespace and has_function_privilege('authenticated', p.oid, 'execute') and p.proname !~ '^rls_'))) then
    raise exception 'HR CASES TEST FAILED: C0 function privileges'; end if;
  passed := passed + 1;

  -- A case about Olga (an owner), opened by Amelia, with a note, a step, a message-free start and a file
  c := pg_temp.r(h2, format('select public.hr_case_open(%L, %L)', org_a, jsonb_build_object('kind', 'harassment', 'location_id', loc,
       'about', jsonb_build_array(jsonb_build_object('user_id', ua)), 'raised_by', jsonb_build_object('user_id', us))))::uuid;
  v := pg_temp.r(h2, format('select public.hr_case_add_note(%L, %L)', c, 'Zebra note text'));
  if v like 'ERR%' then raise exception 'HR CASES TEST FAILED: note %', v; end if;
  f := gen_random_uuid();
  insert into storage.objects (bucket_id, name) values ('hr-case-files', org_a || '/' || c || '/' || f || '.pdf');
  v := pg_temp.r(h2, format('select public.hr_case_add_file(%L, %L, %L)', c, 'Zebra file', org_a || '/' || c || '/' || f || '.pdf'));
  if v like 'ERR%' then raise exception 'HR CASES TEST FAILED: file %', v; end if;
  f := v::uuid;
  r := pg_temp.r(h2, format('select public.hr_case(%L)', c))::jsonb;
  if r ->> 'kind' <> 'harassment' or r -> 'about' -> 0 ->> 'name' <> 'Olga Accused' or r -> 'notes' -> 0 ->> 'text' <> 'Zebra note text'
     or jsonb_array_length(r -> 'files') <> 1 or jsonb_array_length(r -> 'handlers') <> 1 or jsonb_array_length(r -> 'steps') < 5 then
    raise exception 'HR CASES TEST FAILED: the handler reads %', r; end if;

  -- C1 the owner named in it, with every permission and two-step sign-in: every function answers as for a case that isn't there
  insert into public.role_permissions (organisation_id, role_id, permission_key)
  select org_a, m.role_id, p.key from public.memberships m cross join public.permissions p where m.id = ma on conflict do nothing;
  for k in select * from (values
      ('hr_case', 'select public.hr_case(%1$L)'), ('note', 'select public.hr_case_add_note(%1$L, ''x y'')'),
      ('step', 'select public.hr_case_save_step(%1$L, null, ''{"title":"Meet"}'')'), ('step_rm', 'select public.hr_case_remove_step(%1$L, gen_random_uuid())'),
      ('person', 'select public.hr_case_add_person(%1$L, ''{"role":"witness","name":"Al"}'')'), ('person_rm', 'select public.hr_case_remove_person(%1$L, gen_random_uuid())'),
      ('handler', 'select public.hr_case_add_handler(%1$L, ' || quote_literal(ua) || ', ''handles'')'), ('handler_rm', 'select public.hr_case_remove_handler(%1$L, ' || quote_literal(uh) || ')'),
      ('message', 'select public.hr_case_message(%1$L, ''hello'')'), ('update', 'select public.hr_case_update(%1$L, ''{"state":"closed"}'')'),
      ('hold', 'select public.hr_case_hold(%1$L, ''why not'')'), ('unhold', 'select public.hr_case_hold(%1$L, null)'),
      ('file', 'select public.hr_case_add_file(%1$L, ''Title'', ''' || org_a || '/'' || %1$L || ''/' || gen_random_uuid() || '.pdf'')')) x(what, q) loop
    foreach v2 in array array[a2, j2, m2, l2, b2, s1, h1] loop -- also a second owner who isn't on it, others, and the handler without two-step
      v := pg_temp.r(v2, format(k.q, c));
      if v is distinct from pg_temp.r(v2, format(k.q, gen_random_uuid())) or v not like 'ERR P0002%' then
        raise exception 'HR CASES TEST FAILED: C1 % says %', k.what, v; end if;
    end loop;
  end loop;
  foreach v2 in array array['select public.hr_case_open_file(%L)', 'select public.hr_case_remove_file(%L)'] loop
    foreach v in array array[a2, j2, h1, s1, b2] loop
      if pg_temp.r(v, format(v2, f)) is distinct from pg_temp.r(v, format(v2, gen_random_uuid())) or pg_temp.r(v, format(v2, f)) not like 'ERR P0002%' then
        raise exception 'HR CASES TEST FAILED: C1 file'; end if;
    end loop;
  end loop;
  if pg_temp.r(a2, format('select public.hr_cases_list(%L)', org_a)) <> pg_temp.r(j2, format('select public.hr_cases_list(%L)', org_a))
     or pg_temp.r(a2, format('select jsonb_array_length(public.hr_cases_list(%L) -> ''cases'')', org_a)) <> '0'
     or pg_temp.r(a2, 'select count(*) from storage.objects where bucket_id = ''hr-case-files''') <> '0'
     or pg_temp.r(j2, 'select count(*) from storage.objects where bucket_id = ''hr-case-files''') <> '0' then
    raise exception 'HR CASES TEST FAILED: C1 list or storage'; end if;
  v := pg_temp.r(a2, format('insert into storage.objects (bucket_id, name) values (''hr-case-files'', %L)', org_a || '/' || c || '/' || gen_random_uuid() || '.pdf'));
  v2 := pg_temp.r(a2, format('insert into storage.objects (bucket_id, name) values (''hr-case-files'', %L)', org_a || '/' || gen_random_uuid() || '/' || gen_random_uuid() || '.pdf'));
  if v <> v2 or v not like 'ERR 42501%' then raise exception 'HR CASES TEST FAILED: C1 upload %', v; end if;
  passed := passed + 1;

  -- C3 hr.cases alone opens nothing; without two-step the list is refused whether or not there is a case
  if pg_temp.r(j2, format('select jsonb_array_length(public.hr_cases_list(%L) -> ''cases'')', org_a)) <> '0' then raise exception 'HR CASES TEST FAILED: C3 list'; end if;
  if pg_temp.r(h1, format('select public.hr_cases_list(%L)', org_a)) not like 'ERR 42501%' or pg_temp.r(m2, format('select public.hr_cases_list(%L)', org_a)) not like 'ERR 42501%'
     or pg_temp.r(b2, format('select public.hr_cases_list(%L)', org_a)) not like 'ERR 42501%' or pg_temp.r(s1, format('select public.hr_cases_list(%L)', org_a)) not like 'ERR 42501%' then
    raise exception 'HR CASES TEST FAILED: C3 refused list'; end if;
  if pg_temp.r(h2, format('select jsonb_array_length(public.hr_cases_list(%L) -> ''cases'')', org_a)) <> '1' then raise exception 'HR CASES TEST FAILED: C3 handler list'; end if;
  passed := passed + 1;

  -- C4 nobody adds themselves; a handler adds only able people, never the person named or who raised it, never out of their properties
  foreach v2 in array array[ua, us, um, ul, ut, ub]::text[] loop
    v := pg_temp.r(h2, format('select public.hr_case_add_handler(%L, %L, ''handles'')', c, v2));
    if v not like 'ERR P0001%' then raise exception 'HR CASES TEST FAILED: C4 added % %', v2, v; end if;
  end loop;
  if (pg_temp.r(h2, format('select public.hr_case(%L)', c))::jsonb -> 'can_add')::text like '%Olga%' then raise exception 'HR CASES TEST FAILED: C4 offered the person named'; end if;
  v := pg_temp.r(h2, format('select public.hr_case_add_handler(%L, %L, ''meeting'')', c, uj));
  if v like 'ERR%' then raise exception 'HR CASES TEST FAILED: C4 James %', v; end if;
  if pg_temp.r(j2, format('select public.hr_case(%L)', c)) not like '%Zebra note text%' then raise exception 'HR CASES TEST FAILED: C4 James reads'; end if;
  if (select count(*) from public.notifications where recipient_id = uj and title = 'Something new for you to read' and body is null and link like '%/staff/cases') <> 1
     or exists (select 1 from public.notifications where recipient_id = ua) then raise exception 'HR CASES TEST FAILED: C4 notice'; end if;
  passed := passed + 1;

  -- C5 a different person is suggested for the meeting and the appeal; the same one is allowed and written down
  r := pg_temp.r(h2, format('select public.hr_case(%L)', c))::jsonb;
  select x ->> 'id' into v from jsonb_array_elements(r -> 'steps') x where x ->> 'key' = 'looked_into';
  v := pg_temp.r(h2, format('select public.hr_case_save_step(%L, %L, %L)', c, v, jsonb_build_object('by', uh, 'on', d, 'done', true)));
  if v like 'ERR%' then raise exception 'HR CASES TEST FAILED: C5 %', v; end if;
  r := pg_temp.r(h2, format('select public.hr_case(%L)', c))::jsonb;
  select x ->> 'id', x ->> 'suggested' into v, v2 from jsonb_array_elements(r -> 'steps') x where x ->> 'key' = 'meeting';
  if v2 is distinct from uj::text then raise exception 'HR CASES TEST FAILED: C5 suggests %', v2; end if;
  v2 := pg_temp.r(h2, format('select public.hr_case_save_step(%L, %L, %L)', c, v, jsonb_build_object('by', uh, 'on', d + 7)));
  r := pg_temp.r(h2, format('select public.hr_case(%L)', c))::jsonb;
  if (select x ->> 'same_person' from jsonb_array_elements(r -> 'steps') x where x ->> 'key' = 'meeting') <> 'true' then raise exception 'HR CASES TEST FAILED: C5 not written down'; end if;
  v2 := pg_temp.r(h2, format('select public.hr_case_save_step(%L, %L, %L)', c, v, jsonb_build_object('by', uj, 'on', d + 7)));
  r := pg_temp.r(h2, format('select public.hr_case(%L)', c))::jsonb;
  if (select x ->> 'same_person' from jsonb_array_elements(r -> 'steps') x where x ->> 'key' = 'meeting') <> 'false'
     or (select x ->> 'suggested' from jsonb_array_elements(r -> 'steps') x where x ->> 'key' = 'appeal') is not null then raise exception 'HR CASES TEST FAILED: C5 appeal %', r -> 'steps'; end if;
  -- somebody who isn't a handler can't be put on a step
  if pg_temp.r(h2, format('select public.hr_case_save_step(%L, %L, %L)', c, v, jsonb_build_object('by', um))) not like 'ERR P0001%' then raise exception 'HR CASES TEST FAILED: C5 by anybody'; end if;
  passed := passed + 1;

  -- C6 every opening, change and download is in the case's own log and in no other
  update private.hr_case_log set at = at - interval '5 minutes' where case_id = c;
  n := (select count(*) from private.hr_case_log where case_id = c and action = 'opened' and actor_id = uh);
  perform pg_temp.r(h2, format('select public.hr_case(%L)', c));
  v := pg_temp.r(h2, format('select public.hr_case_open_file(%L)', f));
  if v not like org_a || '/' || c || '/%' then raise exception 'HR CASES TEST FAILED: C6 path %', v; end if;
  if (select count(*) from private.hr_case_log where case_id = c and action = 'opened' and actor_id = uh) <> n + 1
     or not exists (select 1 from private.hr_case_log where case_id = c and action = 'file_opened' and actor_id = uh)
     or not exists (select 1 from private.hr_case_log where case_id = c and action = 'handler_added' and actor_id = uh)
     or exists (select 1 from private.hr_access_log where organisation_id = org_a and action <> 'save_setup')
     or exists (select 1 from public.audit_logs where organisation_id = org_a and entity_type like 'hr_case%') then raise exception 'HR CASES TEST FAILED: C6 log'; end if;
  -- the file itself can be read only just after an opening that was written down
  if pg_temp.r(h2, format('select count(*) from storage.objects where bucket_id = ''hr-case-files'' and name = %L', v)) <> '1'
     or pg_temp.r(j2, 'select count(*) from storage.objects where bucket_id = ''hr-case-files''') <> '0' then raise exception 'HR CASES TEST FAILED: C6 file reading'; end if;
  update private.hr_case_log set at = at - interval '3 minutes' where case_id = c and action = 'file_opened';
  if pg_temp.r(h2, 'select count(*) from storage.objects where bucket_id = ''hr-case-files''') <> '0' then raise exception 'HR CASES TEST FAILED: C6 file reading later'; end if;
  passed := passed + 1;

  -- C2 naming a handler removes them at once, not only for new things; refused when it leaves nobody
  c2 := pg_temp.r(h2, format('select public.hr_case_open(%L, %L)', org_a, jsonb_build_object('kind', 'grievance', 'location_id', loc, 'about', '[{"name":"Somebody Else"}]'::jsonb)))::uuid;
  v := pg_temp.r(h2, format('select public.hr_case_add_person(%L, %L)', c2, jsonb_build_object('role', 'about', 'user_id', uh)));
  if v <> 'ERR P0001 Choose somebody else first.' then raise exception 'HR CASES TEST FAILED: C2 left nobody %', v; end if;
  v := pg_temp.r(h2, format('select public.hr_case_remove_handler(%L, %L)', c2, uh));
  if v <> 'ERR P0001 Choose somebody else first.' then raise exception 'HR CASES TEST FAILED: C2 removed the last %', v; end if;
  insert into public.notifications (organisation_id, recipient_id, kind, title, link) values (org_a, uj, 'reading.new', 'Something new for you to read', '/staff/cases');
  v := pg_temp.r(h2, format('select public.hr_case_add_person(%L, %L)', c, jsonb_build_object('role', 'about', 'user_id', uj)));
  if exists (select 1 from public.notifications where recipient_id = uj and link like '%/staff/cases' and read_at is null) then raise exception 'HR CASES TEST FAILED: C2 the notice stayed'; end if;
  if v like 'ERR%' or pg_temp.r(j2, format('select public.hr_case(%L)', c)) not like 'ERR P0002%'
     or pg_temp.r(j2, format('select jsonb_array_length(public.hr_cases_list(%L) -> ''cases'')', org_a)) <> '0' then raise exception 'HR CASES TEST FAILED: C2 James still in %', v; end if;
  if pg_temp.r(h2, format('select public.hr_case_add_handler(%L, %L, ''handles'')', c, uj)) not like 'ERR P0001%' then raise exception 'HR CASES TEST FAILED: C2 put back'; end if;
  -- even with a line that makes her a handler, the person named stays out (the second lock)
  insert into private.hr_case_handlers (case_id, organisation_id, user_id, name, does, added_on, shown_from) values (c, org_a, ua, 'Olga', 'handles', d, d);
  if pg_temp.r(a2, format('select public.hr_case(%L)', c)) not like 'ERR P0002%' or pg_temp.r(a2, format('select jsonb_array_length(public.hr_cases_list(%L) -> ''cases'')', org_a)) <> '0'
     or pg_temp.r(a2, 'select count(*) from private.rls_hr_case_folders()') = '1' then raise exception 'HR CASES TEST FAILED: C2 second lock'; end if;
  delete from private.hr_case_handlers where case_id = c and user_id = ua;
  -- the same by typing the name of somebody who works here
  v := pg_temp.r(h2, format('select public.hr_case_add_person(%L, %L)', c2, jsonb_build_object('role', 'about', 'name', ' olga  ACCUSED ')));
  if not exists (select 1 from private.hr_case_people where case_id = c2 and user_id = ua) then raise exception 'HR CASES TEST FAILED: C2 typed name'; end if;
  passed := passed + 1;

  -- C2b a handler who leaves is off for good, silently; the last able one can't step off
  v := pg_temp.r(h2, format('select public.hr_case_add_handler(%L, %L, ''handles'')', c2, uj));
  update public.memberships set status = 'suspended', deleted_at = now() where id = mj;
  if pg_temp.r(h2, format('select public.hr_case_remove_handler(%L, %L)', c2, uh)) not like 'ERR P0001 Choose%' then raise exception 'HR CASES TEST FAILED: C2b last able one'; end if;
  update public.memberships set status = 'active', deleted_at = null where id = mj;
  if pg_temp.r(j2, format('select public.hr_case(%L)', c2)) not like 'ERR P0002%' then raise exception 'HR CASES TEST FAILED: C2b came back in'; end if;
  passed := passed + 1;

  -- C2c somebody named, deleted and invited back stays shut out; their name stays when the account goes
  update public.memberships set status = 'suspended', deleted_at = now() where id = ma;
  update public.memberships set status = 'active', deleted_at = null where id = ma;
  if pg_temp.r(h2, format('select public.hr_case_add_handler(%L, %L, ''handles'')', c, ua)) not like 'ERR P0001%' or pg_temp.r(a2, format('select public.hr_case(%L)', c)) not like 'ERR P0002%' then
    raise exception 'HR CASES TEST FAILED: C2c'; end if;
  passed := passed + 1;

  -- C7 a closed case is read-only until it is opened again
  v := pg_temp.r(h2, format('select public.hr_case_update(%L, ''{"state":"closed"}'')', c));
  if v like 'ERR%' or (select closed_on from private.hr_cases where id = c) <> d then raise exception 'HR CASES TEST FAILED: C7 close %', v; end if;
  foreach v2 in array array['hr_case_add_note(%L, ''later'')', 'hr_case_save_step(%L, null, ''{"title":"More"}'')', 'hr_case_message(%L, ''later'')',
      'hr_case_add_person(%L, ''{"role":"witness","name":"Al Late"}'')', 'hr_case_update(%L, ''{"kind":"other"}'')'] loop
    if pg_temp.r(h2, format('select public.' || v2, c)) not like 'ERR P0001 This case is closed%' then raise exception 'HR CASES TEST FAILED: C7 %', v2; end if;
  end loop;
  if pg_temp.r(h2, format('select public.hr_case(%L)', c)) not like '%Zebra note text%' then raise exception 'HR CASES TEST FAILED: C7 not readable'; end if;
  v := pg_temp.r(h2, format('select public.hr_case_update(%L, ''{"state":"open"}'')', c));
  if v like 'ERR%' or pg_temp.r(h2, format('select public.hr_case_add_note(%L, ''later'')', c)) like 'ERR%' then raise exception 'HR CASES TEST FAILED: C7 opened again'; end if;
  passed := passed + 1;

  -- C8 limited to one property: a case of another property isn't theirs, whoever adds them; one of their own is
  c3 := pg_temp.r(h2, format('select public.hr_case_open(%L, %L)', org_a, jsonb_build_object('kind', 'other', 'location_id', loc2, 'about', '[{"name":"Al"}]'::jsonb)))::uuid;
  v := pg_temp.r(h2, format('select public.hr_case_add_handler(%L, %L, ''handles'')', c3, ul));
  if v like 'ERR%' or pg_temp.r(l2, format('select public.hr_case(%L)', c3)) like 'ERR%' then raise exception 'HR CASES TEST FAILED: C8 own property %', v; end if;
  update public.employee_assignments set location_id = loc where membership_id = ml;
  if pg_temp.r(l2, format('select public.hr_case(%L)', c3)) not like 'ERR P0002%' then raise exception 'HR CASES TEST FAILED: C8 after moving property'; end if;
  if pg_temp.r(l2, format('select public.hr_case_open(%L, %L)', org_a, jsonb_build_object('kind', 'other', 'location_id', loc2, 'about', '[{"name":"Al"}]'::jsonb))) not like 'ERR P0001%'
     or pg_temp.r(l2, format('select public.hr_case_open(%L, %L)', org_a, jsonb_build_object('kind', 'other', 'about', '[{"name":"Al"}]'::jsonb))) not like 'ERR P0001%' then raise exception 'HR CASES TEST FAILED: C8 opened elsewhere'; end if;
  passed := passed + 1;

  -- C9 opening a case: who may, what is refused; one about yourself isn't yours to open
  if pg_temp.r(m2, format('select public.hr_case_open(%L, ''{"kind":"other"}'')', org_a)) not like 'ERR 42501%' or pg_temp.r(h1, format('select public.hr_case_open(%L, ''{"kind":"other"}'')', org_a)) not like 'ERR 42501%'
     or pg_temp.r(b2, format('select public.hr_case_open(%L, ''{"kind":"other"}'')', org_a)) not like 'ERR 42501%' then raise exception 'HR CASES TEST FAILED: C9 who'; end if;
  foreach v2 in array array['{"kind":"gossip"}', '[]', 'null', '{"kind":"other","about":"x"}', '{"kind":"other","about":[{"user_id":"' || ub || '"}]}', '{"kind":"other","about":[{"user_id":"' || uh || '"}]}',
      '{"kind":"other","raised_by":{"user_id":"' || uh || '"}}', '{"kind":"other","location_id":"' || gen_random_uuid() || '"}', '{"kind":"other","about":[{"name":"  "}]}'] loop
    if pg_temp.r(h2, format('select public.hr_case_open(%L, %L)', org_a, v2)) not like 'ERR P0001%' then raise exception 'HR CASES TEST FAILED: C9 accepted % %', v2, pg_temp.r(h2, format('select public.hr_case_open(%L, %L)', org_a, v2)); end if;
  end loop;
  passed := passed + 1;

  -- C10 kept as long as chosen after closing; a hold keeps it, without a word in the HR list; files are queued; nobody else is told
  v := pg_temp.r(h2, format('select public.hr_case_update(%L, ''{"state":"closed"}'')', c));
  update private.hr_cases set closed_on = (d - interval '6 years' - interval '1 day')::date where id = c;
  v := pg_temp.r(h2, format('select public.hr_case_hold(%L, ''A claim was made'')', c));
  if v like 'ERR%' or pg_temp.r(a2, format('select public.hr_holds_list(%L)', org_a)) <> '[]' then raise exception 'HR CASES TEST FAILED: C10 hold shows %', v; end if;
  perform private.hr_purge(d, 500);
  if not exists (select 1 from private.hr_cases where id = c) then raise exception 'HR CASES TEST FAILED: C10 held case deleted'; end if;
  select path into v2 from private.hr_case_files where case_id = c;
  v := pg_temp.r(h2, format('select public.hr_case_hold(%L, null)', c));
  perform private.hr_purge(d, 500);
  if exists (select 1 from private.hr_cases where id = c) or exists (select 1 from private.hr_case_log where case_id = c) or not exists (select 1 from private.hr_cases where id = c2)
     or not exists (select 1 from private.storage_purge_queue where bucket_id = 'hr-case-files' and path = v2)
     or exists (select 1 from private.hr_holds where record_id = c) then raise exception 'HR CASES TEST FAILED: C10 purge'; end if;
  if (select count(*) from public.storage_purge_due(1000) q where q.path = v2) <> 1 then raise exception 'HR CASES TEST FAILED: C10 file not due'; end if;
  passed := passed + 1;

  raise exception 'HR CASES TESTS PASSED (%/13)', passed;
end;
$t$;
