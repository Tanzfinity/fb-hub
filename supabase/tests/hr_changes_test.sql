-- Taventra Hub · HR plan: a change that affects people, such as redundancies (plan "HR: the 7 pillars", task 22).
-- Self-rolling-back. success → "HR CHANGES TESTS PASSED (n/n)". Development database only.
do $t$
declare
  ua uuid := gen_random_uuid(); uh uuid := gen_random_uuid(); uj uuid := gen_random_uuid(); ul uuid := gen_random_uuid();
  us uuid := gen_random_uuid(); ub uuid := gen_random_uuid();
  sfx text := substr(md5(random()::text), 1, 8);
  a2 text; h2 text; h1 text; j2 text; l2 text; s2 text; b2 text;
  org_a uuid; org_b uuid; loc uuid; loc2 uuid; loc_b uuid; r_limited uuid;
  d date := (now() at time zone 'Europe/London')::date;
  passed int := 0; v text; w text; r jsonb; n int; c uuid; c2 uuid; c3 uuid; q text; k record; who text; pid uuid; sid uuid;
  old_plan uuid; again uuid; opened uuid; foreign_plan uuid; young uuid;
begin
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
  execute $f$create function pg_temp.need(p_ok boolean, p_what text, p_got text default null) returns void language plpgsql as $b$
    begin
      if p_ok is distinct from true then raise exception 'HR CHANGES TEST FAILED: % (%)', p_what, left(p_got, 600); end if;
    end $b$ $f$;
  -- Olga (owner) is affected. Amelia (HR) and James (owner) plan it. Lena handles cases at the other property only. Sam is staff.
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select x, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'hg-' || substr(x::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[ua, uh, uj, ul, us, ub]) x;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;
  insert into public.profiles (id) select x from unnest(array[ua, uh, uj, ul, us, ub]) x on conflict do nothing;
  update public.profiles p set full_name = x.n from (values (ua, 'Olga Affected'), (uh, 'Amelia Hart'), (uj, 'James Hale'), (ul, 'Lena Limited'), (us, 'Sam Porter'), (ub, 'Ben Other')) x(u, n) where p.id = x.u;
  a2 := json_build_object('sub', ua, 'role', 'authenticated', 'aal', 'aal2'); h2 := json_build_object('sub', uh, 'role', 'authenticated', 'aal', 'aal2');
  h1 := json_build_object('sub', uh, 'role', 'authenticated', 'aal', 'aal1'); j2 := json_build_object('sub', uj, 'role', 'authenticated', 'aal', 'aal2');
  l2 := json_build_object('sub', ul, 'role', 'authenticated', 'aal', 'aal2'); s2 := json_build_object('sub', us, 'role', 'authenticated', 'aal', 'aal2');
  b2 := json_build_object('sub', ub, 'role', 'authenticated', 'aal', 'aal2');
  org_a := pg_temp.r(a2, format('select id from public.create_organisation(%L, %L, ''{restaurant}'', ''Site A'')', 'HG Org A', 'hg-a-' || sfx))::uuid;
  org_b := pg_temp.r(b2, format('select id from public.create_organisation(%L, %L, ''{restaurant}'', ''Site B'')', 'HG Org B', 'hg-b-' || sfx))::uuid;
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source)
  select o, 'module', key, 'manual' from public.modules, unnest(array[org_a, org_b]) o where status = 'available';
  insert into public.organisation_modules (organisation_id, module_key)
  select o, m from unnest(array[org_a, org_b]) o cross join unnest(array['staff', 'rota', 'hr_pay']) with ordinality m(m, i) order by i on conflict do nothing;
  select id into loc from public.locations where organisation_id = org_a;
  select id into loc_b from public.locations where organisation_id = org_b;
  insert into public.locations (organisation_id, name) values (org_a, 'Site A2') returning id into loc2;
  insert into public.roles (organisation_id, key, name) values (org_a, 'limited_hr', 'Limited HR') returning id into r_limited;
  insert into public.role_permissions (organisation_id, role_id, permission_key) select org_a, r_limited, x from unnest(array['hr.view', 'hr.cases', 'people.view']) x;
  insert into public.memberships (organisation_id, user_id, role_id)
  select org_a, x.u, ro.id from (values (uh, 'hr_payroll'), (uj, 'owner'), (ul, 'limited_hr'), (us, 'team_member')) x(u, k) join public.roles ro on ro.organisation_id = org_a and ro.key = x.k;
  insert into public.employee_assignments (organisation_id, membership_id, location_id)
  select org_a, m.id, case when m.user_id = ul then loc2 else loc end from public.memberships m where m.organisation_id = org_a and m.user_id in (us, ul);

  -- X5 the tables: RLS on, no grants to anybody
  select count(*), string_agg(t.relname, ',') filter (where not t.relrowsecurity
      or has_table_privilege('authenticated', t.oid, 'select,insert,update,delete') or has_table_privilege('anon', t.oid, 'select,insert,update,delete')) into n, v
  from pg_class t where t.relnamespace = 'private'::regnamespace and t.relkind = 'r' and t.relname ~ '^hr_changes';
  perform pg_temp.need(n = 7 and v is null, 'X5 tables', n || ' ' || coalesce(v, ''));
  select string_agg(p.oid::regprocedure::text, ', ') into v from pg_proc p where p.proname ~ 'hr_changes' and (has_function_privilege('anon', p.oid, 'execute')
      or p.pronamespace = 'private'::regnamespace and has_function_privilege('authenticated', p.oid, 'execute')
      or p.prosecdef and not coalesce(p.proconfig::text like '%search_path=%', false));
  perform pg_temp.need(v is null, 'X5 functions', v);
  passed := passed + 1;

  -- L1 locked until the business records its own DPIA, as Cases are: the same words for everybody who may handle cases, and nothing for the others
  q := 'select public.hr_changes_open(%L, ''{"kind": "other"}'')';
  perform pg_temp.need(pg_temp.r(h2, format(q, org_a)) = 'ERR P0001 Changes are not set up yet. See HR set-up.' and pg_temp.r(a2, format(q, org_a)) = pg_temp.r(h2, format(q, org_a))
    and pg_temp.r(s2, format(q, org_a)) like 'ERR 42501%' and pg_temp.r(h2, format('select public.hr_changes_on(%L)', org_a)) = 'false' and pg_temp.r(s2, format('select public.hr_changes_on(%L)', org_a)) like 'ERR 42501%'
    and pg_temp.r(h2, format('select public.hr_changes(%L)', org_a)) = '[]', 'L1 locked', pg_temp.r(h2, format(q, org_a)));
  w := pg_temp.r(h2, format('select public.hr_save_setup(%L, coalesce((select 0), 0), ''{"parts": {"changes": true}}'')', org_a));
  perform pg_temp.need(w like 'ERR P0001 Record the date of your DPIA first%', 'L1 without a date', w);
  w := pg_temp.r(h2, format('select public.hr_save_setup(%L, 0, %L)', org_a, jsonb_build_object('dpia', jsonb_build_object('changes', (now() at time zone 'Europe/London')::date - 1), 'parts', '{"changes": true}'::jsonb)));
  perform pg_temp.need(w !~ '^ERR' and pg_temp.r(h2, format('select public.hr_changes_on(%L)', org_a)) = 'true', 'L1 opened', w);
  passed := passed + 1;

  -- O1 opening one: hr.cases, two-step sign-in, one's own property; the opener is the first who can open it
  q := 'select public.hr_changes_open(%L, %L)';
  perform pg_temp.need(pg_temp.r(s2, format(q, org_a, '{"kind": "redundancy"}')) like 'ERR 42501%', 'O1 staff');
  perform pg_temp.need(pg_temp.r(h1, format(q, org_a, '{"kind": "redundancy"}')) like 'ERR 42501%', 'O1 one-step');
  perform pg_temp.need(pg_temp.r(b2, format(q, org_a, '{"kind": "redundancy"}')) like 'ERR 42501%', 'O1 another business');
  perform pg_temp.need(pg_temp.r(l2, format(q, org_a, jsonb_build_object('kind', 'redundancy', 'location_id', loc))) like 'ERR P0001%', 'O1 another property');
  perform pg_temp.need(pg_temp.r(l2, format(q, org_a, '{"kind": "redundancy"}')) like 'ERR P0001%', 'O1 the whole business without access to all');
  perform pg_temp.need(pg_temp.r(h2, format(q, org_a, jsonb_build_object('kind', 'redundancy', 'location_id', loc_b))) like 'ERR P0001%', 'O1 a property of another business');
  foreach v in array array['{"kind": "holiday"}', '{}', '[]', '{"kind": "transfer", "title": "x"}'] loop
    perform pg_temp.need(pg_temp.r(h2, format(q, org_a, v)) like 'ERR P0001%', 'O1 ' || v, pg_temp.r(h2, format(q, org_a, v)));
  end loop;
  foreach v in array array['redundancy', 'new_structure', 'transfer', 'hours_or_terms', 'moving', 'other'] loop
    perform pg_temp.need(pg_temp.r(h2, format(q, org_a, jsonb_build_object('kind', v, 'location_id', loc))) !~ '^ERR', 'O1 kind ' || v);
  end loop;
  delete from private.hr_changes where organisation_id = org_a;
  c := pg_temp.r(h2, format(q, org_a, jsonb_build_object('kind', 'redundancy', 'location_id', loc, 'title', 'Zebra plan')))::uuid;
  r := pg_temp.r(h2, format('select public.hr_changes_plan(%L)', c))::jsonb;
  perform pg_temp.need(r ->> 'kind' = 'redundancy' and r ->> 'title' = 'Zebra plan' and r ->> 'state' = 'open' and jsonb_array_length(r -> 'handlers') = 1
    and (r -> 'handlers' -> 0 ->> 'me')::boolean and r -> 'people_here' = 'null' and jsonb_array_length(r -> 'steps') > 2, 'O1 what it says', r::text);
  passed := passed + 1;

  -- O2 how many people and the dates: whole numbers, sensible days, and nobody overwrites what somebody else just saved
  q := 'select public.hr_changes_save(%L, %s, %L)';
  v := pg_temp.r(h2, format(q, c, r ->> 'version', jsonb_build_object('kind', 'redundancy', 'title', 'Zebra plan', 'people_here', 20, 'people_whole', 31, 'starts_on', d + 10, 'first_on', d + 30)));
  perform pg_temp.need(v !~ '^ERR', 'O2 save', v);
  v := pg_temp.r(h2, format(q, c, r ->> 'version', '{"kind": "redundancy", "people_here": 5}'));
  perform pg_temp.need(v like 'ERR P0001 Somebody else%', 'O2 out of date', v);
  r := pg_temp.r(h2, format('select public.hr_changes_plan(%L)', c))::jsonb;
  perform pg_temp.need((r ->> 'people_here')::int = 20 and (r ->> 'people_whole')::int = 31 and r ->> 'starts_on' = (d + 10)::text and r ->> 'first_on' = (d + 30)::text, 'O2 kept', r::text);
  foreach v in array array['{"people_here": -1}', '{"people_here": 2.5}', '{"people_here": "many"}', '{"people_here": 20, "people_whole": 19}', '{"starts_on": "soon"}',
      '{"starts_on": "1999-01-01"}', '{"kind": "holiday"}', '{"state": "closed"}', '{"people_here": 100001}', '[]'] loop
    w := pg_temp.r(h2, format(q, c, r ->> 'version', case when v = '[]' then v else ('{"kind": "redundancy"}'::jsonb || v::jsonb)::text end));
    perform pg_temp.need(w like 'ERR P0001%', 'O2 ' || v, w);
  end loop;
  passed := passed + 1;

  -- X1 X2 the rules come with their day and source: 20 and 100 people, 30 and 45 days; from April 2027 the whole business, whose number isn't known
  select count(*) into n from jsonb_array_elements(r -> 'rules') x
  where (x ->> 'least')::int = 20 and (x ->> 'large')::int = 100 and (x ->> 'days')::int = 30 and (x ->> 'days_large')::int = 45 and x ->> 'source' like 'https://www.%' and x ->> 'checked_on' is not null;
  perform pg_temp.need(n = 2 and not (r -> 'rules' -> 0 ->> 'whole_business')::boolean and (r -> 'rules' -> 1 ->> 'whole_business')::boolean
    and r -> 'rules' -> 1 ->> 'from' = '2027-04-01' and not (r -> 'rules' -> 1 ->> 'exact')::boolean and r -> 'rules' -> 1 -> 'whole_least' = 'null', 'X2 rules', (r -> 'rules')::text);
  passed := passed + 1;

  -- H1 who can open it: only somebody listed adds somebody, and only from people allowed to handle cases there
  q := 'select public.hr_changes_add_handler(%L, %L)';
  foreach v in array array[a2, j2, l2, s2, b2] loop
    w := pg_temp.r(v, format(q, c, uj)); perform pg_temp.need(w = 'ERR P0002 Not found.', 'H1 adds from outside', w);
  end loop;
  foreach pid in array array[us, ul, ub, gen_random_uuid(), null] loop
    w := pg_temp.r(h2, format(q, c, pid)); perform pg_temp.need(w = 'ERR P0001 Choose somebody from the list.', 'H1 somebody who may not', w);
  end loop;
  select string_agg(x ->> 'user_id', ',' order by x ->> 'name') into v from jsonb_array_elements(r -> 'can_add') x;
  perform pg_temp.need(v = uj || ',' || ua, 'H1 the list', v);
  passed := passed + 1;

  -- H2 the affected: never on the list, never added, and refused without saying more than for anybody else
  v := pg_temp.r(h2, format('select public.hr_changes_add_person(%L, %L)', c, jsonb_build_object('user_id', ua)));
  perform pg_temp.need(v !~ '^ERR', 'H2 add', v);
  w := pg_temp.r(h2, format(q, c, ua)); perform pg_temp.need(w = 'ERR P0001 Choose somebody from the list.', 'H2 affected as handler', w);
  r := pg_temp.r(h2, format('select public.hr_changes_plan(%L)', c))::jsonb;
  perform pg_temp.need(r ->> 'can_add' not like '%Olga%' and r -> 'people' -> 0 ->> 'name' = 'Olga Affected', 'H2 list', r::text);
  w := pg_temp.r(h2, format('select public.hr_changes_add_person(%L, %L)', c, jsonb_build_object('user_id', ub)));
  perform pg_temp.need(w like 'ERR P0001 Choose somebody from the list%', 'H2 somebody of another business', w);
  perform pg_temp.need(pg_temp.r(h2, format('select public.hr_changes_add_person(%L, ''{"name": "x"}'')', c)) like 'ERR P0001%', 'H2 one letter');
  passed := passed + 1;

  -- H3 a second handler is told with the same words as ever, and reads it
  perform pg_temp.need(pg_temp.r(h2, format(q, c, uj)) !~ '^ERR', 'H3 add');
  select count(*), min(x.title || coalesce(x.body, '') || x.link) into n, v from public.notifications x where x.organisation_id = org_a;
  perform pg_temp.need(n = 1 and v = 'Something new for you to read/app/hg-a-' || sfx || '/staff/hr-plan/changes' and exists (select 1 from public.notifications x where x.organisation_id = org_a and x.recipient_id = uj and x.kind = 'reading.new'), 'H3 notice', n || ' ' || v);
  r := pg_temp.r(j2, format('select public.hr_changes(%L)', org_a))::jsonb;
  perform pg_temp.need(jsonb_array_length(r) = 1 and (r -> 0 ->> 'new')::boolean, 'H3 new to read', r::text);
  perform pg_temp.need(pg_temp.r(j2, format('select public.hr_changes_plan(%L)', c)) like '%Zebra plan%', 'H3 opens');
  perform pg_temp.need(not (pg_temp.r(j2, format('select public.hr_changes(%L)', org_a))::jsonb -> 0 ->> 'new')::boolean, 'H3 read');
  passed := passed + 1;

  -- H4 naming somebody who is listed shuts them out at once; the last one can't be named or taken off
  w := pg_temp.r(h2, format('select public.hr_changes_add_person(%L, ''{"name": "Hale"}'')', c));
  perform pg_temp.need(w like 'ERR P0001 This name can mean somebody%', 'H4 a name that can mean a handler', w);
  perform pg_temp.need(pg_temp.r(h2, format('select public.hr_changes_add_person(%L, ''{"name": "James Hale"}'')', c)) !~ '^ERR', 'H4 the whole name');
  perform pg_temp.need(pg_temp.r(j2, format('select public.hr_changes_plan(%L)', c)) = 'ERR P0002 Not found.' and pg_temp.r(j2, format('select public.hr_changes(%L)', org_a)) = '[]', 'H4 shut out');
  foreach v in array array[format('select public.hr_changes_add_person(%L, %L)', c, jsonb_build_object('user_id', uh)), format('select public.hr_changes_remove_handler(%L, %L)', c, uh)] loop
    w := pg_temp.r(h2, v); perform pg_temp.need(w = 'ERR P0001 Choose somebody else first.', 'H4 the last one', w);
  end loop;
  select x.id into pid from private.hr_changes_people x where x.change_id = c and x.user_id = uj;
  perform pg_temp.need(pg_temp.r(h2, format('select public.hr_changes_remove_person(%L, %L)', c, pid)) !~ '^ERR'
    and pg_temp.r(j2, format('select public.hr_changes_plan(%L)', c)) = 'ERR P0002 Not found.', 'H4 taking the name out gives nothing back');
  perform pg_temp.need(pg_temp.r(h2, format('select public.hr_changes_add_person(%L, ''{"name": "Jam Hale-Smith"}'')', c)) !~ '^ERR', 'H4 a name of nobody here');
  perform pg_temp.need(pg_temp.r(h2, format('select public.hr_changes_add_person(%L, ''{"name": "Hale"}'')', c)) !~ '^ERR', 'H4 a short name');
  w := pg_temp.r(h2, format(q, c, uj)); perform pg_temp.need(w like 'ERR P0001 A name in this plan can mean this person%', 'H4 a name that can mean them', w);
  delete from private.hr_changes_people where change_id = c and user_id is null;
  perform pg_temp.need(pg_temp.r(h2, format(q, c, uj)) !~ '^ERR', 'H4 added again');
  passed := passed + 1;

  -- X3 the person affected, with every permission, and everybody not listed: the same answer as for a plan that never was, from every function
  insert into public.role_permissions (organisation_id, role_id, permission_key)
  select org_a, m.role_id, p.key from public.memberships m cross join public.permissions p where m.organisation_id = org_a and m.user_id = ua on conflict do nothing;
  perform pg_temp.r(j2, format('select public.hr_changes_remove_handler(%L, %L)', c, uj));     -- James takes himself off
  select id into sid from private.hr_changes_steps where change_id = c limit 1;
  select id into pid from private.hr_changes_people where change_id = c limit 1;
  n := 0;
  for k in select x.w, x.t from (values (a2, 'affected'), (j2, 'an owner who isn''t listed'), (l2, 'another property'), (s2, 'staff'), (b2, 'another business'), (h1, 'one-step')) x(w, t) loop
    foreach v in array array['hr_changes_plan(%1$L)', 'hr_changes_save(%1$L, 1, ''{"kind": "other"}'')', 'hr_changes_state(%1$L, ''closed'')', 'hr_changes_save_step(%1$L, %2$L, ''{"done": true}'')',
        'hr_changes_remove_step(%1$L, %2$L)', 'hr_changes_add_person(%1$L, ''{"name": "Zed Zed"}'')', 'hr_changes_remove_person(%1$L, %3$L)', 'hr_changes_add_handler(%1$L, %4$L)',
        'hr_changes_remove_handler(%1$L, %4$L)', 'hr_changes_add_note(%1$L, ''A note'')', 'hr_changes_hold(%1$L, ''A claim'')'] loop
      w := pg_temp.r(k.w, 'select public.' || format(v, c, sid, pid, uh));
      perform pg_temp.need(w = 'ERR P0002 Not found.' and w = pg_temp.r(k.w, 'select public.' || format(v, gen_random_uuid(), sid, pid, uh)), 'X3 ' || k.t || ' ' || v, w);
      n := n + 1;
    end loop;
  end loop;
  perform pg_temp.need(n = 6 * (select count(*) from pg_proc where pronamespace = 'public'::regnamespace and proname ~ '^hr_changes_' and proname not in ('hr_changes_open', 'hr_changes_on')), 'X3 not every function', n::text);
  perform pg_temp.need(pg_temp.r(a2, format('select public.hr_changes(%L)', org_a)) = '[]' and pg_temp.r(j2, format('select public.hr_changes(%L)', org_a)) = '[]'
    and pg_temp.r(l2, format('select public.hr_changes(%L)', org_a)) = '[]' and pg_temp.r(s2, format('select public.hr_changes(%L)', org_a)) like 'ERR 42501%', 'X3 lists');
  passed := passed + 1;

  -- H5 whoever leaves, loses the property or the permission can't open it any more
  perform pg_temp.r(h2, format(q, c, uj));
  update public.memberships set status = 'suspended' where organisation_id = org_a and user_id = uj;
  perform pg_temp.need(pg_temp.r(j2, format('select public.hr_changes_plan(%L)', c)) = 'ERR P0002 Not found.', 'H5 suspended');
  w := pg_temp.r(h2, format('select public.hr_changes_remove_handler(%L, %L)', c, uh));
  perform pg_temp.need(w = 'ERR P0001 Choose somebody else first.', 'H5 the other one can''t open it', w);
  update public.memberships set status = 'active' where organisation_id = org_a and user_id = uj;
  perform pg_temp.need(pg_temp.r(j2, format('select public.hr_changes_plan(%L)', c)) !~ '^ERR', 'H5 back');
  update public.memberships set deleted_at = now() where organisation_id = org_a and user_id = uj;
  perform pg_temp.need(not exists (select 1 from private.hr_changes_handlers x where x.change_id = c and x.user_id = uj and x.removed_on is null), 'H5 left');
  update public.memberships set deleted_at = null where organisation_id = org_a and user_id = uj;
  perform pg_temp.need(pg_temp.r(j2, format('select public.hr_changes_plan(%L)', c)) = 'ERR P0002 Not found.', 'H5 came back');
  passed := passed + 1;

  -- W1 steps, notes, the hold and closing; its own log and no other
  v := pg_temp.r(h2, format('select public.hr_changes_save_step(%L, null, %L)', c, jsonb_build_object('title', 'Zebra step', 'on', d + 3, 'done', false)));
  perform pg_temp.need(v !~ '^ERR', 'W1 step', v);
  perform pg_temp.need(pg_temp.r(h2, format('select public.hr_changes_save_step(%L, %L, ''{"done": true}'')', c, v)) = v, 'W1 step done');
  perform pg_temp.need(pg_temp.r(h2, format('select public.hr_changes_save_step(%L, null, ''{"on": "2027-01-01"}'')', c)) like 'ERR P0001%', 'W1 a step without a name');
  perform pg_temp.need(pg_temp.r(h2, format('select public.hr_changes_save_step(%L, %L, ''{"done": true}'')', c, gen_random_uuid())) like 'ERR P0001%', 'W1 a step of nothing');
  perform pg_temp.need(pg_temp.r(h2, format('select public.hr_changes_add_note(%L, ''Zebra note'')', c)) !~ '^ERR', 'W1 note');
  perform pg_temp.need(pg_temp.r(h2, format('select public.hr_changes_hold(%L, ''Zebra claim'')', c)) !~ '^ERR', 'W1 hold');
  r := pg_temp.r(h2, format('select public.hr_changes_plan(%L)', c))::jsonb;
  perform pg_temp.need((r ->> 'held')::boolean and r ->> 'notes' like '%Amelia Hart%Zebra note%' and r ->> 'steps' like '%Zebra step%', 'W1 read', r::text);
  perform pg_temp.need(pg_temp.r(h2, format('select public.hr_changes_state(%L, ''closed'')', c)) !~ '^ERR', 'W1 close');
  foreach v in array array['hr_changes_add_note(%1$L, ''More'')', 'hr_changes_save(%1$L, 2, ''{"kind": "other"}'')', 'hr_changes_add_handler(%1$L, %2$L)', 'hr_changes_add_person(%1$L, ''{"name": "Zed Zed"}'')',
      'hr_changes_save_step(%1$L, null, ''{"title": "More"}'')', 'hr_changes_remove_handler(%1$L, %2$L)'] loop
    w := pg_temp.r(h2, 'select public.' || format(v, c, uj)); perform pg_temp.need(w like 'ERR P0001 This plan is closed%', 'W1 closed ' || v, w);
  end loop;
  perform pg_temp.need(pg_temp.r(h2, format('select public.hr_changes_state(%L, ''open'')', c)) !~ '^ERR', 'W1 open again');
  perform pg_temp.need(not exists (select 1 from unnest(array['created', 'opened', 'saved', 'person_added', 'person_removed', 'handler_added', 'handler_removed', 'step_saved', 'note_added',
    'hold_started', 'closed', 'opened_again']) a where not exists (select 1 from private.hr_changes_log g where g.change_id = c and g.action = a)), 'W1 its own log');
  perform pg_temp.need(not exists (select 1 from private.hr_access_log where organisation_id = org_a and action <> 'save_setup') and not exists (select 1 from public.audit_logs l where l.organisation_id = org_a
    and (l::text like '%' || c || '%' or l::text ilike '%zebra%')), 'W1 no other log');
  perform pg_temp.need(exists (select 1 from private.hr_holds where record_id = c and membership_id is null and reason = 'See the record' and kind = 'changes'), 'W1 the hold says nothing');
  passed := passed + 1;

  -- K1 a shorter keeping time never deletes an older closed plan early
  insert into private.hr_changes (organisation_id, kind, opened_on, state, closed_on) values (org_a, 'other', d - interval '4 years', 'closed', d - interval '3 years') returning id into old_plan;
  insert into private.hr_changes (organisation_id, kind, opened_on, state, closed_on) values (org_a, 'other', d - interval '4 years', 'closed', d - interval '3 years') returning id into again;
  insert into private.hr_changes (organisation_id, kind, opened_on, state, closed_on) values (org_b, 'other', d - interval '4 years', 'closed', d - interval '3 years') returning id into foreign_plan;
  insert into private.hr_changes (organisation_id, kind, opened_on) values (org_b, 'other', d - interval '4 years') returning id into opened;
  insert into private.hr_changes_handlers (change_id, organisation_id, user_id, name, added_on) values (opened, org_b, ub, 'Ben Other', d - 900);
  insert into private.hr_retention (organisation_id, kind, months) values (org_a, 'changes', 12);
  perform private.hr_purge(d, 500);
  perform pg_temp.need((select count(*) from private.hr_changes where id in (old_plan, again, foreign_plan, opened)) = 4, 'K1 deleted early');
  perform pg_temp.need((select count(*) from private.hr_changes where id in (foreign_plan, opened) and keep_months is null) = 2, 'K1 another business');
  passed := passed + 1;

  -- K2 one closed after the change has the new time; a longer time counts for all, and shortening it again takes nothing back
  insert into private.hr_changes (organisation_id, kind, opened_on, state, closed_on) values (org_a, 'other', d - interval '2 years', 'closed', d - interval '13 months') returning id into young;
  perform private.hr_purge(d, 500);
  perform pg_temp.need(not exists (select 1 from private.hr_changes where id = young), 'K2 the new time');
  update private.hr_retention set months = 120 where organisation_id = org_a and kind = 'changes';
  update private.hr_retention set months = 6 where organisation_id = org_a and kind = 'changes';
  perform private.hr_purge((d + interval '6 years')::date, 500);
  perform pg_temp.need(exists (select 1 from private.hr_changes where id = old_plan), 'K2 ten years not kept');
  passed := passed + 1;

  -- K3 opened again and closed it starts afresh; a held one stays; the kept time does end
  update private.hr_changes set state = 'open', closed_on = null where id = again;
  perform pg_temp.need((select keep_months from private.hr_changes where id = again) is null, 'K3 kept its old time');
  update private.hr_changes set state = 'closed', closed_on = d where id = again;
  update private.hr_changes set state = 'closed', closed_on = d where id = c;
  perform private.hr_purge((d + interval '6 months')::date, 500);
  perform pg_temp.need(exists (select 1 from private.hr_changes where id = again), 'K3 too early');
  perform private.hr_purge((d + interval '6 months 2 days')::date, 500);
  perform pg_temp.need(not exists (select 1 from private.hr_changes where id = again) and exists (select 1 from private.hr_changes where id = c), 'K3 too late, or a held one');
  perform private.hr_purge((d + interval '7 years 2 days')::date, 500);
  perform pg_temp.need(not exists (select 1 from private.hr_changes where id = old_plan), 'K3 never deleted');
  perform pg_temp.need(not exists (select 1 from private.hr_changes_log g where not exists (select 1 from private.hr_changes x where x.id = g.change_id)), 'K3 rows left');
  passed := passed + 1;

  -- K4 a plan nobody can open any more is closed, so that it isn't kept for ever
  c2 := pg_temp.r(h2, format('select public.hr_changes_open(%L, %L)', org_a, jsonb_build_object('kind', 'moving', 'location_id', loc)))::uuid;
  perform private.hr_purge(d, 500);
  perform pg_temp.need((select state from private.hr_changes where id = c2) = 'open', 'K4 closed with somebody on it');
  delete from public.memberships where organisation_id = org_a and user_id = uh;
  perform private.hr_purge(d, 500);
  perform pg_temp.need((select state || closed_on from private.hr_changes where id = c2) = 'closed' || d, 'K4 left open');
  passed := passed + 1;

  -- Z1 with HR & Pay off nobody opens or lists anything
  c3 := pg_temp.r(j2, format('select public.hr_changes_open(%L, ''{"kind": "other"}'')', org_a))::uuid;
  -- switched off again: no new plan, and those that exist can still be read and worked on, as with cases
  update private.hr_settings set parts_on = array_remove(parts_on, 'changes') where organisation_id = org_a;
  perform pg_temp.need(pg_temp.r(j2, format('select public.hr_changes_open(%L, ''{"kind": "other"}'')', org_a)) like 'ERR P0001 Changes are not set up%'
    and pg_temp.r(j2, format('select public.hr_changes_plan(%L)', c3)) like '{%' and pg_temp.r(j2, format('select public.hr_changes_add_note(%L, ''Still here'')', c3)) = '', 'L1 switched off again');
  update private.hr_settings set parts_on = parts_on || 'changes'::text where organisation_id = org_a;
  delete from public.organisation_modules where organisation_id = org_a and module_key = 'hr_pay';
  perform pg_temp.need(pg_temp.r(j2, format('select public.hr_changes_plan(%L)', c3)) = 'ERR P0002 Not found.' and pg_temp.r(j2, format('select public.hr_changes(%L)', org_a)) like 'ERR 42501%', 'Z1');
  passed := passed + 1;

  raise exception 'HR CHANGES TESTS PASSED (%/17)', passed;
end;
$t$;
