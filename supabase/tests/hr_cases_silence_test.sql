-- Taventra Hub · No sign of a case, or of a plan for a change, for the person it is about (plan "HR: the 7 pillars", tasks 5 and 22).
-- Self-rolling-back. success → "HR CASES SILENCE TESTS PASSED (n/n)". Development database only.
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
    'dpia', jsonb_build_object('cases', d, 'accidents', d, 'surveys', d, 'changes', d), 'parts', '{"cases": true, "accidents": true, "surveys": true, "changes": true}'::jsonb,
    'report_readers', jsonb_build_array(mh, mj), 'outside_name', 'Ruth Bell', 'outside_phone', '01632 960112')));
  if v like 'ERR%' then raise exception 'HR CASES SILENCE TEST FAILED: set-up %', v; end if;

  -- listening is on and in use, so that its functions have something to answer
  v := pg_temp.r(h2, format('select public.hr_save_listening(%L, ''{"thanks": true, "activities": true, "well_being": true, "ask_hr": true}'')', org_a));
  if v like 'ERR%' then raise exception 'HR CASES SILENCE TEST FAILED: listening %', v; end if;
  v := pg_temp.r(s1, format('select public.hr_ask(%L, ''When is pay day?'', gen_random_uuid())', org_a))
    || pg_temp.r(h2, format('select public.hr_send_thanks(%L, %L, ''Thank you for Friday'', gen_random_uuid())', org_a, ma));
  if v like '%ERR%' then raise exception 'HR CASES SILENCE TEST FAILED: listening %', v; end if;

  -- Olga has every permission and two-step sign-in. Everything she can call or read is asked twice without a case (what differs
  -- by itself is left out and counted), then again with cases about her: her answers must be the same, byte for byte.
  insert into public.role_permissions (organisation_id, role_id, permission_key)
  select org_a, m.role_id, p.key from public.memberships m cross join public.permissions p where m.id = ma on conflict do nothing;
  insert into public.role_permissions (organisation_id, role_id, permission_key)
  select org_a, m.role_id, 'hr.cases' from public.memberships m where m.id = ml on conflict do nothing;

  execute $f$create function pg_temp.look(p_claims text, p_org uuid, p_other uuid, p_day date) returns table (what text, answer text) language plpgsql as $b$
    declare p record; q text; a text; i int; t oid; nm text; o text;
    begin
      for p in select pr.oid, pr.proname, pr.proargtypes::oid[] as types, pr.pronargs, pr.proargnames as names, pr.proretset
               from pg_proc pr where pr.pronamespace = 'public'::regnamespace and pr.prokind = 'f' and pr.prorettype <> 'trigger'::regtype
                 and has_function_privilege('authenticated', pr.oid, 'execute') order by pr.oid loop
        a := '';
        for i in 1 .. p.pronargs loop
          t := p.types[i - 1]; nm := coalesce(p.names[i], '');
          a := a || case when i > 1 then ', ' else '' end || case
            when t = 'uuid'::regtype and nm ~ '^(p_)?org' then quote_literal(p_org) || '::uuid'
            when t = 'uuid'::regtype then quote_literal(p_other) || '::uuid'
            when t = 'uuid[]'::regtype then 'array[' || quote_literal(p_other) || ']::uuid[]'
            when t = 'date'::regtype then quote_literal(p_day + case when nm ~ 'from' then -30 else 0 end) || '::date'
            when t = 'text'::regtype then case when nm ~ 'slug' then quote_literal((select slug from public.organisations where id = p_org)) else '''Zebra''' end || '::text'
            when t in ('integer'::regtype, 'bigint'::regtype, 'numeric'::regtype) then '50::' || format_type(t, null)
            when t = 'boolean'::regtype then 'true'
            when t = 'jsonb'::regtype then '''{}''::jsonb'
            else 'null::' || format_type(t, null) end;
        end loop;
        q := format('select string_agg(x::text, chr(10)) from public.%I(%s) x', p.proname, a);
        perform set_config('request.jwt.claims', p_claims, true);
        set local role authenticated;
        begin
          execute q into o;
          raise exception using errcode = 'ZZ001', message = coalesce(o, '');
        exception when others then o := case when sqlstate = 'ZZ001' then sqlerrm else 'ERR ' || sqlstate || ' ' || sqlerrm end; end;
        reset role;
        what := p.oid::regprocedure::text; answer := o; return next;
      end loop;
      for p in select c.oid, c.oid::regclass::text as t from pg_class c
               where c.relnamespace in ('public'::regnamespace, 'storage'::regnamespace) and c.relkind in ('r', 'v', 'p', 'm') order by c.oid loop
        perform set_config('request.jwt.claims', p_claims, true);
        set local role authenticated;
        begin execute format('select count(*) || '' '' || coalesce(md5(string_agg(x::text, chr(10) order by x::text)), '''') from %s x', p.t) into o;
        exception when others then o := 'ERR ' || sqlstate || ' ' || sqlerrm; end;
        reset role;
        what := p.t; answer := o; return next;
      end loop;
      perform set_config('request.jwt.claims', '', true);
    end $b$ $f$;
  create temp table seen (round int, other text, what text, answer text) on commit drop;
  -- what she does to a person, and everything she can read after it
  execute $f$create function pg_temp.act(p_claims text, p_sql text, p_org uuid) returns text language plpgsql as $b$
    declare o text; z text; p record;
    begin
      perform set_config('request.jwt.claims', p_claims, true);
      set local role authenticated;
      begin
        begin execute p_sql into o; exception when others then o := 'ERR ' || sqlstate || ' ' || sqlerrm; end;
        for p in select c.oid::regclass::text as t from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'v') order by c.oid loop
          -- new rows have ids of their own, so rows are counted, and the words of the audit log compared
          begin execute format('select count(*)::text from %s', p.t) into z; exception when others then z := 'ERR ' || sqlstate; end;
          o := coalesce(o, '') || ' ' || p.t || '=' || z;
        end loop;
        select string_agg(l.action || l.entity_type || coalesce(l.entity_id::text, '') || l.changes::text, '|' order by l.action, l.entity_type, l.entity_id::text, l.changes::text) into z
          from public.audit_logs l where l.organisation_id = p_org and l.entity_type in ('memberships', 'roles', 'role_permissions', 'organisation_modules');
        raise exception using errcode = 'ZZ001', message = o || coalesce(z, '');
      exception when others then o := case when sqlstate = 'ZZ001' then sqlerrm else 'ERR ' || sqlstate || ' ' || sqlerrm end; end;
      reset role;
      perform set_config('request.jwt.claims', '', true);
      return o;
    end $b$ $f$;

  -- without a case, twice
  for n in 1 .. 2 loop
    insert into seen select n, 'handler member', l.* from pg_temp.look(a2, org_a, mh, d) l;
    insert into seen select n, 'reporter user', l.* from pg_temp.look(a2, org_a, us, d) l;
    insert into seen select n, 'herself', l.* from pg_temp.look(a2, org_a, ma, d) l;
    foreach v in array array['mh', 'ms', 'mj', 'mt'] loop
      f := case v when 'mh' then mh when 'ms' then ms when 'mj' then mj else mt end;
      insert into seen values (n, v, 'delete', pg_temp.act(a2, format('select public.delete_member(%L, ''Left'')', f), org_a));
      insert into seen values (n, v, 'suspend', pg_temp.act(a2, format('update public.memberships set status = ''suspended'' where id = %L returning status', f), org_a));
      insert into seen values (n, v, 'role', pg_temp.act(a2, format('update public.memberships m set role_id = (select id from public.roles r where r.organisation_id = m.organisation_id and r.key = ''supervisor'') where m.id = %L returning status', f), org_a));
      insert into seen values (n, v, 'dates', pg_temp.act(a2, format('select public.set_member_dates(%L, null, %L, false, null)', f, d), org_a));
    end loop;
    insert into seen values (n, '', 'setup', pg_temp.act(a2, format('select public.hr_save_setup(%L, 1, ''{"parts": {"cases": false}}'')', org_a), org_a));
    insert into seen values (n, '', 'readers', pg_temp.r(a2, format('select public.hr_speak_up_readers(%L, %L::uuid[], %L)', org_a, array[us], loc)));
  end loop;
  select count(*) into n from (select what from seen a where round = 1 and answer is distinct from (select b.answer from seen b where b.round = 2 and b.what = a.what and b.other = a.other) group by what) x;
  select string_agg(distinct what, ', ') into v from seen a where round = 1 and answer is distinct from (select b.answer from seen b where b.round = 2 and b.what = a.what and b.other = a.other);
  if n > 25 then raise exception 'HR CASES SILENCE TEST FAILED: % answers differ by themselves: %', n, v; end if;
  if (select count(*) from seen where round = 1 and answer not like 'ERR%') < 300 then raise exception 'HR CASES SILENCE TEST FAILED: only % answers', (select count(*) from seen where round = 1 and answer not like 'ERR%'); end if;
  -- the changes she makes must all really run
  if exists (select 1 from seen where round = 1 and what in ('delete', 'suspend', 'role', 'setup', 'readers') and answer like 'ERR%') then
    raise exception 'HR CASES SILENCE TEST FAILED: an action did not run %', (select string_agg(what || other || left(answer, 100), '; ') from seen where round = 1 and what in ('delete', 'suspend', 'role', 'setup', 'readers') and answer like 'ERR%'); end if;
  delete from seen a where round = 1 and answer is distinct from (select b.answer from seen b where b.round = 2 and b.what = a.what and b.other = a.other);
  delete from seen where round = 2;
  -- the listening functions gave real answers, and those answers are still there to compare
  select string_agg(w, ', ') into v from unnest(array['hr_surveys(uuid)', 'hr_listening(uuid)', 'hr_listening_mine(uuid)', 'hr_thanks(uuid)', 'hr_activities(uuid)',
    'hr_well_being(uuid)', 'hr_my_questions(uuid)', 'hr_questions(uuid)']) w
  where not exists (select 1 from seen where round = 1 and what = w and other = 'herself' and answer not like 'ERR%');
  if v is not null then raise exception 'HR CASES SILENCE TEST FAILED: not compared: %', v; end if;
  if not exists (select 1 from seen where round = 1 and what = 'hr_questions(uuid)' and answer like '%Leah Reporter%') then raise exception 'HR CASES SILENCE TEST FAILED: Ask HR is empty'; end if;
  passed := passed + 1;

  -- now the cases: one opened by HR with everything in it, one report with a name, one without
  c := pg_temp.r(h2, format('select public.hr_case_open(%L, %L)', org_a, jsonb_build_object('kind', 'harassment', 'location_id', loc,
       'about', jsonb_build_array(jsonb_build_object('user_id', ua)), 'raised_by', jsonb_build_object('user_id', us))))::uuid;
  perform pg_temp.r(h2, format('select public.hr_case_add_person(%L, %L)', c, jsonb_build_object('role', 'witness', 'user_id', ut)));
  perform pg_temp.r(h2, format('select public.hr_case_add_handler(%L, %L, ''meeting'')', c, uj));
  perform pg_temp.r(h2, format('select public.hr_case_add_note(%L, ''Zebra note'')', c));
  perform pg_temp.r(h2, format('select public.hr_case_save_step(%L, null, %L)', c, jsonb_build_object('title', 'Zebra step', 'on', d + 1)));
  v2 := org_a || '/' || c || '/' || gen_random_uuid() || '.pdf';
  v := pg_temp.r(h2, format('with x as (insert into storage.objects (bucket_id, name) values (''hr-case-files'', %L)) select ''ok''', v2));
  if v <> 'ok' then raise exception 'HR CASES SILENCE TEST FAILED: a handler cannot upload %', v; end if;
  v := pg_temp.r(h2, format('select public.hr_case_add_file(%L, ''Zebra file'', %L)', c, v2));
  if v like 'ERR%' then raise exception 'HR CASES SILENCE TEST FAILED: file %', v; end if;
  perform pg_temp.r(h2, format('select public.hr_case_hold(%L, ''Zebra claim'')', c));
  v := pg_temp.r(s1, format('select public.hr_speak_up(%L, %L, gen_random_uuid())', org_a, jsonb_build_object('kind', 'harassment', 'location_id', loc,
       'about', jsonb_build_array(jsonb_build_object('user_id', ua)), 'reader', uh, 'text', 'Zebra report')));
  if v not like '%"sent": true%' then raise exception 'HR CASES SILENCE TEST FAILED: report %', v; end if;
  v := pg_temp.r(t1, format('select public.hr_speak_up(%L, %L, gen_random_uuid())', org_a, jsonb_build_object('kind', 'harassment', 'location_id', loc,
       'about', jsonb_build_array(jsonb_build_object('user_id', ua)), 'reader', uj, 'text', 'Zebra report without a name', 'nameless', true)));
  if v not like '%"sent": true%' then raise exception 'HR CASES SILENCE TEST FAILED: report without a name %', v; end if;
  -- and a plan for a change that affects her (20270117070300), with everything in it: the same silence
  c2 := pg_temp.r(h2, format('select public.hr_changes_open(%L, %L)', org_a, jsonb_build_object('kind', 'redundancy', 'location_id', loc, 'title', 'Zebra plan')))::uuid;
  v := pg_temp.r(h2, format('select public.hr_changes_add_person(%L, %L)', c2, jsonb_build_object('user_id', ua)))
    || pg_temp.r(h2, format('select public.hr_changes_save(%L, 1, ''{"kind": "redundancy", "people_here": 20}'')', c2))
    || pg_temp.r(h2, format('select public.hr_changes_add_handler(%L, %L)', c2, uj))
    || pg_temp.r(h2, format('select public.hr_changes_add_note(%L, ''Zebra note'')', c2))
    || pg_temp.r(h2, format('select public.hr_changes_save_step(%L, null, %L)', c2, jsonb_build_object('title', 'Zebra step', 'on', d + 1)))
    || pg_temp.r(h2, format('select public.hr_changes_hold(%L, ''Zebra claim'')', c2))
    || pg_temp.r(j2, format('select public.hr_changes_plan(%L)', c2));
  if v like '%ERR%' or v not like '%Zebra step%' then raise exception 'HR CASES SILENCE TEST FAILED: the plan %', v; end if;
  update private.hr_cases set opened_on = d - 1, tell_on = d where nameless;
  update private.hr_case_handlers set shown_from = d;
  update private.hr_case_messages set shown_from = d;
  perform private.hr_case_morning(d);
  perform private.hr_purge(d, 500);
  if (select count(*) from private.hr_cases where organisation_id = org_a) <> 3 or (select count(*) from public.notifications where organisation_id = org_a and kind = 'reading.new') < 5 then
    raise exception 'HR CASES SILENCE TEST FAILED: the cases are not there'; end if;

  insert into seen select 3, 'handler member', l.* from pg_temp.look(a2, org_a, mh, d) l;
  insert into seen select 3, 'reporter user', l.* from pg_temp.look(a2, org_a, us, d) l;
  insert into seen select 3, 'herself', l.* from pg_temp.look(a2, org_a, ma, d) l;
  foreach v in array array['mh', 'ms', 'mj', 'mt'] loop
    f := case v when 'mh' then mh when 'ms' then ms when 'mj' then mj else mt end;
    insert into seen values (3, v, 'delete', pg_temp.act(a2, format('select public.delete_member(%L, ''Left'')', f), org_a));
    insert into seen values (3, v, 'suspend', pg_temp.act(a2, format('update public.memberships set status = ''suspended'' where id = %L returning status', f), org_a));
    insert into seen values (3, v, 'role', pg_temp.act(a2, format('update public.memberships m set role_id = (select id from public.roles r where r.organisation_id = m.organisation_id and r.key = ''supervisor'') where m.id = %L returning status', f), org_a));
    insert into seen values (3, v, 'dates', pg_temp.act(a2, format('select public.set_member_dates(%L, null, %L, false, null)', f, d), org_a));
  end loop;
  insert into seen values (3, '', 'setup', pg_temp.act(a2, format('select public.hr_save_setup(%L, 1, ''{"parts": {"cases": false}}'')', org_a), org_a));
  insert into seen values (3, '', 'readers', pg_temp.r(a2, format('select public.hr_speak_up_readers(%L, %L::uuid[], %L)', org_a, array[us], loc)));

  -- Q1 the same bytes from every function and table
  select count(*), string_agg(a.what || ' (' || a.other || '): ' || left(a.answer, 200) || ' / ' || left(b.answer, 200), E'\n') into n, v
  from seen a join seen b on b.round = 3 and b.what = a.what and b.other = a.other
  where a.round = 1 and a.answer is distinct from b.answer;
  if n > 0 then raise exception 'HR CASES SILENCE TEST FAILED: Q1 % answers changed: %', n, left(v, 3000); end if;
  select count(*) into n from seen a join seen b on b.round = 3 and b.what = a.what and b.other = a.other where a.round = 1;
  if n < 900 then raise exception 'HR CASES SILENCE TEST FAILED: Q1 compared only %', n; end if;
  passed := passed + 1;

  -- Q2 no word of it in any table outside the closed store, whoever may read that table
  for k in select c.oid::regclass::text t from pg_class c where c.relnamespace in ('public'::regnamespace, 'private'::regnamespace, 'net'::regnamespace, 'auth'::regnamespace)
           and c.relkind = 'r' and c.relname !~ '^hr_(case|changes)' loop
    execute format('select count(*) from %s x where x::text ilike ''%%zebra%%''', k.t) into n;
    if n > 0 then raise exception 'HR CASES SILENCE TEST FAILED: Q2 % holds words of a case', k.t; end if;
    execute format('select count(*) from %s x where x::text like ''%%%s%%'' or x::text like ''%%%s%%''', k.t, c, c2) into n;
    if n > 0 and k.t not in ('private.hr_holds') then raise exception 'HR CASES SILENCE TEST FAILED: Q2 % holds the id of a case', k.t; end if;
  end loop;
  passed := passed + 1;

  -- Q3 the Manager Assistant has no tool that reads them, and nothing else in the database does
  -- (private.demo_hr writes one made-up case into the example business, and private.forget_person takes the name of somebody who is erased out of them. They are left out
  -- only while they give nothing back and nobody who signs in can run them)
  select string_agg(p.oid::regprocedure::text, ', ') into v from pg_proc p
  where p.pronamespace in ('public'::regnamespace, 'private'::regnamespace) and p.prosrc ~ 'hr_case|hr_changes|hr_can_open_case|hr_speak'
    and p.proname !~ '^(hr_|tg_hr_|rls_hr_)' and p.oid <> 'public.storage_purge_due(integer)'::regprocedure
    and not (p.oid in ('private.demo_hr(uuid, uuid)'::regprocedure, 'private.forget_person(uuid, uuid, uuid, uuid, uuid, text[], text[])'::regprocedure) and p.prorettype = 'void'::regtype and not has_function_privilege('anon', p.oid, 'execute') and not has_function_privilege('authenticated', p.oid, 'execute'));
  if v is not null then raise exception 'HR CASES SILENCE TEST FAILED: Q3 read by %', v; end if;
  if exists (select 1 from private.ai_core_tools x where x::text ~* 'hr_case|hr_changes|speak.up|hr\.cases') then raise exception 'HR CASES SILENCE TEST FAILED: Q3 an assistant tool'; end if;
  -- (aa_shared_demo only refuses a write in the example business: it reads which business the record is of, and writes nothing)
  if exists (select 1 from pg_trigger t join pg_class c on c.oid = t.tgrelid where c.relname ~ '^hr_(case|changes)' and not t.tgisinternal and t.tgname not in ('hr_case_files_gone', 'hr_case_messages_number', 'hr_case_log_number', 'hr_cases_reopened', 'hr_case_handler_gone', 'hr_changes_reopened', 'hr_changes_handler_gone')
    and t.tgfoid <> 'private.shared_demo_read_only()'::regprocedure) then raise exception 'HR CASES SILENCE TEST FAILED: Q3 a trigger'; end if;
  passed := passed + 1;

  raise exception 'HR CASES SILENCE TESTS PASSED (%/4)', passed;
end;
$t$;
