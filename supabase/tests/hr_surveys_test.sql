-- Taventra Hub · Surveys without names (plan "HR: the 7 pillars", task 19; Y1 to Y7 there, and the ways tried to lead an answer back).
-- Every check runs; the message lists all that fail. Self-rolling-back. success → "HR SURVEYS TESTS PASSED (15/14)".
do $t$
declare
  sfx text := substr(md5(random()::text), 1, 8);
  org uuid; org_b uuid; loc uuid; loc2 uuid; kit uuid; bar uuid; spa uuid; q text; v text; h text; npass int := 0; fails text[] := '{}'; r jsonb; n int; k record;
  -- owner, HR for everybody, HR for the inn, owner of another business; staff: 1-6 kitchen, 7-11 bar, 12-13 spa, 14-19 the inn
  ua uuid := gen_random_uuid(); uh uuid := gen_random_uuid(); ul uuid := gen_random_uuid(); uz uuid := gen_random_uuid(); us uuid[]; m uuid; mine uuid;
  d date := (now() at time zone 'Europe/London')::date;
  s1 uuid; s2 uuid; s3 uuid; a jsonb;
  c_two constant jsonb := '[{"text": "I get my rota early enough", "kind": "choice"}, {"text": "Anything else?", "kind": "words"}]';
  c_one constant jsonb := '[{"text": "All well?", "kind": "choice"}]';
  c_send constant text := 'select public.hr_send_survey(%L, %L, gen_random_uuid())';
begin
  execute $f$
    create function pg_temp.as_user(p_uid uuid, p_sql text, p_aal text default 'aal2') returns text language plpgsql as $b$
    declare r text;
    begin
      perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated', 'aal', p_aal)::text, true);
      begin
        perform set_config('role', 'authenticated', true);
        execute p_sql into r;
        perform set_config('role', 'none', true);
        return coalesce(r, '');
      exception when others then
        perform set_config('role', 'none', true);
        return 'ERR:' || sqlstate || ' ' || sqlerrm;
      end;
    end $b$ $f$;
  execute $f$
    create function pg_temp.try_as(p_uid uuid, p_sql text, p_aal text default 'aal2') returns text language plpgsql as $b$
    declare r text;
    begin
      begin
        r := pg_temp.as_user(p_uid, p_sql, p_aal);
        if r like 'ERR%' then return left(r, 9); end if;
        raise exception 'undo' using errcode = 'UU001';
      exception when sqlstate 'UU001' then return 'ok';
      end;
    end $b$ $f$;
  us := array(select gen_random_uuid() from generate_series(1, 19));
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select u, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'sv-' || substr(u::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[ua, uh, ul, uz] || us) u;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;
  org := pg_temp.as_user(ua, format('select id from public.create_organisation(%L, %L, ''{hotel}'', ''Hotel A'')', 'SV A', 'sv-a-' || sfx))::uuid;
  org_b := pg_temp.as_user(uz, format('select id from public.create_organisation(%L, %L, ''{hotel}'', ''Hotel B'')', 'SV B', 'sv-b-' || sfx))::uuid;
  select id into loc from public.locations where organisation_id = org;
  insert into public.locations (organisation_id, name) values (org, 'Inn A') returning id into loc2;
  delete from public.departments where organisation_id = org;
  insert into public.departments (organisation_id, location_id, name, kind) values (org, loc, 'Kitchen', 'kitchen') returning id into kit;
  insert into public.departments (organisation_id, location_id, name, kind) values (org, loc, 'Bar', 'bar') returning id into bar;
  insert into public.departments (organisation_id, location_id, name, kind) values (org, loc, 'Spa', 'other') returning id into spa;
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source)
  select o, 'module', x.key, 'manual' from public.modules x, unnest(array[org, org_b]) o where x.status = 'available';
  insert into public.organisation_modules (organisation_id, module_key) select o, x.key from public.modules x, unnest(array[org, org_b]) o where x.status = 'available' on conflict do nothing;
  insert into public.roles (organisation_id, key, name) values (org, 'hr_inn', 'HR at the inn');
  insert into public.role_permissions (organisation_id, role_id, permission_key) select org, x.id, 'hr.view' from public.roles x where x.organisation_id = org and x.key = 'hr_inn';
  for k in select * from (values (uh, 'hr_payroll', loc, null::uuid), (ul, 'hr_inn', loc2, null)) x(u, r, l, dp)
    union all select us[g], 'team_member', case when g <= 13 then loc else loc2 end, case when g <= 6 then kit when g <= 11 then bar when g <= 13 then spa end from generate_series(1, 19) g loop
    insert into public.memberships (organisation_id, user_id, role_id) select org, k.u, x.id from public.roles x where x.organisation_id = org and x.key = k.r returning id into m;
    insert into public.employee_assignments (organisation_id, membership_id, location_id, department_id, is_primary) values (org, m, k.l, k.dp, true);
  end loop;
  select id into mine from public.memberships where organisation_id = org and user_id = us[1];

  -- Y0 off until the DPIA date and the switch
  q := pg_temp.as_user(uh, format(c_send, org, jsonb_build_object('title', 'How is work?', 'questions', c_one, 'location_id', loc, 'ends_on', d + 5)));
  v := pg_temp.as_user(uh, format('select public.hr_save_setup(%L, 0, %L)', org, jsonb_build_object('dpia', jsonb_build_object('surveys', d), 'parts', '{"surveys": true}'::jsonb)));
  if q like 'ERR:P0001%' and v not like 'ERR%' then npass := npass + 1; else fails := fails || ('Y0 off ' || q || v); end if;

  -- Y4, Y5 fewer than 5 people, written answers while off, a date too near, too many questions, a department of another property
  v := '';
  foreach a in array array[
      jsonb_build_object('title', 'Spa', 'questions', c_one, 'location_id', loc, 'department_id', spa, 'ends_on', d + 5),
      jsonb_build_object('title', 'Words', 'questions', c_two, 'location_id', loc, 'ends_on', d + 5),
      jsonb_build_object('title', 'Late', 'questions', c_one, 'location_id', loc, 'ends_on', d),
      jsonb_build_object('title', 'Many', 'questions', (select jsonb_agg('{"text": "All well?", "kind": "choice"}'::jsonb) from generate_series(1, 6)), 'location_id', loc, 'ends_on', d + 5),
      jsonb_build_object('title', 'Mixed', 'questions', c_one, 'location_id', loc2, 'department_id', kit, 'ends_on', d + 5)] loop
    q := pg_temp.as_user(uh, format(c_send, org, a));
    if q not like 'ERR:P0001%' then v := v || ' ' || (a ->> 'title') || '=' || q; end if;
  end loop;
  if v = '' then npass := npass + 1; else fails := fails || ('Y4 refused' || v); end if;
  perform pg_temp.as_user(uh, format('select public.hr_save_setup(%L, 1, ''{"survey_written": true}'')', org));

  -- Y8 HR with two steps, for their own properties; one form twice makes one; those who can read results are not asked
  a := jsonb_build_object('title', 'How is work?', 'questions', c_two, 'location_id', loc, 'ends_on', d + 5);
  q := pg_temp.try_as(us[1], format(c_send, org, a)) || pg_temp.try_as(uh, format(c_send, org, a), 'aal1') || pg_temp.try_as(ul, format(c_send, org, a))
    || pg_temp.try_as(ul, format(c_send, org, a - 'location_id')) || pg_temp.try_as(ul, format(c_send, org, a || jsonb_build_object('location_id', loc2))) || pg_temp.try_as(uz, format(c_send, org, a));
  m := gen_random_uuid();
  v := pg_temp.as_user(uh, format('select public.hr_send_survey(%L, %L, %L)', org, a, m));
  if v like 'ERR%' then raise exception 'HR SURVEYS TESTS FAILED: not sent %', v; end if;
  s1 := v::uuid;
  if q = 'ERR:42501ERR:42501ERR:42501ERR:42501okERR:42501' and v = pg_temp.as_user(uh, format('select public.hr_send_survey(%L, %L, %L)', org, a, m))
     and (select asked from private.hr_surveys where id = s1) = 13 and (select count(*) from private.hr_survey_done where survey_id = s1) = 13
     and not exists (select 1 from private.hr_survey_done x join public.memberships y on y.id = x.membership_id where y.user_id in (ua, uh, ul)) then npass := npass + 1;
  else fails := fails || ('Y8 who ' || q || ' ' || (select asked from private.hr_surveys where id = s1)); end if;

  -- Y3 the spa has 2 people, so its answers are never kept apart, not even in the table
  if (select array_agg(e.value order by e.value) from private.hr_surveys x, jsonb_each_text(x.groups) e where x.id = s1) = array['Bar', 'Kitchen']
     and (select count(*) from private.hr_survey_done where survey_id = s1 and grp = 'other') = 2 then npass := npass + 1;
  else fails := fails || ('Y3 groups ' || (select groups::text from private.hr_surveys where id = s1)); end if;

  -- Y9 nobody is asked again within 14 days of the last day: two surveys can't be taken from each other
  q := pg_temp.as_user(uh, format(c_send, org, a || jsonb_build_object('department_id', kit))) || pg_temp.as_user(uh, format(c_send, org, a - 'location_id'));
  if q like 'ERR:P0001%ERR:P0001%' and q like '%' || to_char(d + 20, 'DD/MM/YYYY') || '%' then npass := npass + 1; else fails := fails || ('Y9 twice ' || q); end if;

  -- Y1 one answer: what changed in the whole database, and what it says about who
  create temp table was (t text primary key, h text) on commit drop;
  for k in select c.oid::regclass::text t from pg_class c where c.relnamespace in ('public'::regnamespace, 'private'::regnamespace, 'auth'::regnamespace, 'storage'::regnamespace, 'net'::regnamespace) and c.relkind = 'r' loop
    execute format('insert into was select %L, coalesce(md5(string_agg(x::text, chr(10) order by x::text)), '''') from %s x', k.t, k.t);
  end loop;
  create temp table was_at on commit drop as select membership_id, ctid::text as at from private.hr_survey_done where survey_id = s1;
  q := pg_temp.as_user(us[1], format('select public.hr_survey_answer(%L, ''[3, "Zebracorn words"]'')', s1), 'aal1');
  v := '';
  for k in select t, was.h from was loop
    execute format('select coalesce(md5(string_agg(x::text, chr(10) order by x::text)), '''') from %s x', k.t) into h;
    if h <> k.h then v := v || k.t || ' '; end if;
    execute format('select count(*) from %s x where x::text ilike ''%%zebracorn%%''', k.t) into n;
    if n > 0 and k.t <> 'private.hr_survey_answers' then v := v || 'WORDS in ' || k.t || ' '; end if;
  end loop;
  -- the row of the answers names nobody and no time
  select x::text into h from private.hr_survey_answers x where x.survey_id = s1;
  if q = '{"sent": true}' and v in ('private.hr_survey_answers private.hr_survey_done ', 'private.hr_survey_done private.hr_survey_answers ') then
    if position(mine::text in h) = 0 and position(us[1]::text in h) = 0 and h !~ '\d\d:\d\d' and h !~ to_char(d, 'YYYY-MM-DD')
       and not exists (select 1 from information_schema.columns where table_schema = 'private' and table_name in ('hr_survey_answers', 'hr_survey_done') and data_type ~ 'time|date') then npass := npass + 1;
    else fails := fails || ('Y1 the row says ' || h); end if;
  else fails := fails || ('Y1 changed ' || q || ' ' || v); end if;

  -- Y1b the engine's own marks: every row of the list is written again by every answer, so the last writer (xmin) and the place
  -- in the file (ctid) are the same story for everybody
  for n in 2 .. 6 loop perform pg_temp.as_user(us[n], format('select public.hr_survey_answer(%L, %L)', s1, jsonb_build_array(4, 'word' || n)), 'aal1'); end loop;
  if (select count(distinct x.xmin::text) from private.hr_survey_done x where x.survey_id = s1) = 1
     and not exists (select 1 from private.hr_survey_done x join was_at w on w.membership_id = x.membership_id where x.survey_id = s1 and w.at = x.ctid::text)
     and (select count(*) from private.hr_survey_answers where survey_id = s1) = 1
     -- the same order, which may go on in another page of the file when one is full: that depends on the space, not on who answered
     and strpos((select repeat(string_agg(x.membership_id::text, ',' order by x.ctid) || ',', 2) from private.hr_survey_done x where x.survey_id = s1),
                (select string_agg(w.membership_id::text, ',' order by w.at::tid) from was_at w)) > 0 then npass := npass + 1;
  else fails := fails || 'Y1b xmin or ctid tells who answered last'::text; end if;

  -- Y1c the order of the written answers is mixed again each time (6! orders; five tries all in the order sent would be chance)
  v := '';
  for n in 7 .. 11 loop
    perform pg_temp.as_user(us[n], format('select public.hr_survey_answer(%L, %L)', s1, jsonb_build_array(2, 'word' || n)), 'aal1');
    v := v || (select (x.words -> '1' ->> (n - 1) = 'word' || n)::text from private.hr_survey_answers x where x.survey_id = s1);
  end loop;
  if v <> repeat('true', 5) and (select jsonb_array_length(x.words -> '1') from private.hr_survey_answers x where x.survey_id = s1) = 11 then npass := npass + 1; else fails := fails || ('Y1c order ' || v); end if;

  -- Y6 one answer each, not changed afterwards; only somebody asked; a wrong shape is refused without its words; questions never change
  q := pg_temp.as_user(us[1], format('select public.hr_survey_answer(%L, ''[1, "again"]'')', s1)) || pg_temp.as_user(us[14], format('select public.hr_survey_answer(%L, ''[1, "x"]'')', s1));
  v := pg_temp.as_user(uz, format('select public.hr_survey_answer(%L, ''[1, "x"]'')', s1)) || pg_temp.as_user(uz, 'select public.hr_survey_answer(gen_random_uuid(), ''[1, "x"]'')');
  h := '';
  foreach a in array array['[5, "Zebra"]', '["Zebra", "Zebra"]', '[1]', '[null, " "]', '{"0": 1}', '[1.5, "Zebra"]', '[1, 7]']::jsonb[] loop h := h || pg_temp.as_user(us[12], format('select public.hr_survey_answer(%L, %L)', s1, a)); end loop;
  if q = '{"why": "done", "sent": false}ERR:P0002 This was not found.' and v = 'ERR:P0002 This was not found.ERR:P0002 This was not found.' and h !~ 'Zebra' and (length(h) - length(replace(h, 'ERR:P0001', ''))) / 9 = 7
     and not exists (select 1 from pg_proc p where p.pronamespace in ('public'::regnamespace, 'private'::regnamespace) and p.prosrc ~* 'update private.hr_surveys[^;]*questions') then npass := npass + 1;
  else fails := fails || ('Y6 once ' || q || v || h); end if;
  perform pg_temp.as_user(us[12], format('select public.hr_survey_answer(%L, ''[1, null]'')', s1));

  -- Y7, Y2 while it runs HR sees how many had answered by the last night, not who, no results, no moment
  q := pg_temp.as_user(uh, format('select public.hr_surveys(%L)', org));
  v := pg_temp.as_user(uh, format('select public.hr_survey_results(%L)', s1));
  perform private.hr_survey_night(d);
  h := pg_temp.as_user(uh, format('select public.hr_surveys(%L)', org));
  r := (h::jsonb) -> 'surveys' -> 0;
  if (q::jsonb) -> 'surveys' -> 0 ->> 'answered' = '0' and r ->> 'answered' = '12' and r ->> 'asked' = '13' and h !~ mine::text and h !~ us[1]::text and v = 'ERR:P0001 Results come the day after the last day.'
     and pg_temp.as_user(us[2], format('select public.hr_surveys(%L)', org)) like 'ERR:42501%' and pg_temp.as_user(ul, format('select (public.hr_surveys(%L) -> ''surveys'')::text', org)) = '[]'
     and pg_temp.as_user(ul, format('select public.hr_survey_results(%L)', s1)) = 'ERR:P0002 This was not found.' then npass := npass + 1;
  else fails := fails || ('Y7 count ' || q || h || v); end if;

  -- Y2b ended early: still no results until tomorrow, so nobody can stop at the answer they choose; then they never change
  perform pg_temp.as_user(uh, format('select public.hr_end_survey(%L)', s1));
  q := pg_temp.as_user(uh, format('select public.hr_survey_results(%L)', s1));
  update private.hr_surveys set ends_on = d - 1, sent_on = d - 6 where id = s1;
  v := pg_temp.as_user(uh, format('select public.hr_survey_results(%L)', s1));
  h := pg_temp.as_user(us[13], format('select public.hr_survey_answer(%L, ''[1, "late"]'')', s1));
  if q like 'ERR:P0001%' and v not like 'ERR%' and h = '{"why": "ended", "sent": false}' and v = pg_temp.as_user(uh, format('select public.hr_survey_results(%L)', s1))
     and pg_temp.as_user(uh, format('select public.hr_end_survey(%L)', s1)) like 'ERR:P0001%' and pg_temp.as_user(uh, format('select public.hr_take_back_survey(%L)', s1)) like 'ERR:P0001%' then npass := npass + 1;
  else fails := fails || ('Y2b early ' || q || v || h); end if;

  -- Y3b the spa gave 1 answer: the next smallest group (bar, 5) goes with it, in the table too, and the list of who answered is gone
  r := v::jsonb;
  if r ->> 'answered' = '12' and jsonb_array_length(r -> 'groups') = 2 and r -> 'groups' -> 0 ->> 'name' = 'Kitchen' and r -> 'groups' -> 0 ->> 'answered' = '6'
     and r -> 'groups' -> 1 ->> 'name' is null and r -> 'groups' -> 1 ->> 'answered' = '6' and v !~ 'Bar|Spa'
     and r -> 'questions' -> 0 -> 'counts' = '[0, 1, 5, 1, 5]' and jsonb_array_length(r -> 'questions' -> 1 -> 'words') = 11
     and (select count(*) from jsonb_object_keys((select counts from private.hr_survey_answers where survey_id = s1))) = 2
     and not exists (select 1 from private.hr_survey_done where survey_id = s1 and done is not null) then npass := npass + 1;
  else fails := fails || ('Y3b ' || v); end if;

  -- Y2c four answers: never shown, and gone
  a := jsonb_build_object('title', 'The inn', 'questions', c_two, 'location_id', loc2, 'ends_on', d + 5);
  s2 := pg_temp.as_user(ul, format(c_send, org, a))::uuid;
  for n in 14 .. 17 loop perform pg_temp.as_user(us[n], format('select public.hr_survey_answer(%L, ''[1, "Four only"]'')', s2)); end loop;
  update private.hr_surveys set ends_on = d - 1, sent_on = d - 6 where id = s2;
  perform private.hr_survey_night(d);
  v := pg_temp.as_user(uh, format('select public.hr_survey_results(%L)', s2));
  if (v::jsonb) ->> 'enough' = 'false' and (v::jsonb) ->> 'answered' = '4' and v !~ 'Four only|counts' and not exists (select 1 from private.hr_survey_answers where survey_id = s2) then npass := npass + 1;
  else fails := fails || ('Y2c four ' || v); end if;

  -- Y10 after the keeping time the words and groups go and the totals stay; the list of people goes after 14 days
  perform private.hr_survey_night(d + 20);
  n := private.hr_purge_surveys((d + interval '13 months')::date, 500);
  v := pg_temp.as_user(uh, format('select public.hr_survey_results(%L)', s1));
  if n = 2 and v !~ 'word[0-9]' and jsonb_array_length((v::jsonb) -> 'groups') = 0 and (v::jsonb) -> 'questions' -> 0 -> 'counts' = '[0, 1, 5, 1, 5]'
     and not exists (select 1 from private.hr_survey_done where survey_id in (s1, s2)) then npass := npass + 1;
  else fails := fails || ('Y10 keep ' || n || v); end if;

  if cardinality(fails) > 0 then raise exception 'HR SURVEYS TESTS FAILED (% passed): %', npass, array_to_string(fails, ' || '); end if;
  raise exception 'HR SURVEYS TESTS PASSED (%/14)', npass;
end
$t$;
