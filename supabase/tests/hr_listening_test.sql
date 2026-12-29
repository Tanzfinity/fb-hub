-- Taventra Hub · Thank-yous, activities, well-being, Ask HR and answers to a briefing (plan "HR: the 7 pillars", task 20; Z1 to Z6 there).
-- Every check runs; the message lists all that fail. Self-rolling-back. success → "HR LISTENING TESTS PASSED (17/17)".
do $t$
declare
  sfx text := substr(md5(random()::text), 1, 8);
  org uuid; loc uuid; loc2 uuid; kit uuid; bar uuid; q text; v text; h text; npass int := 0; fails text[] := '{}'; r jsonb; n int; k record; x uuid; m uuid;
  -- owner, HR of the hotel, HR of the inn, manager of the kitchen, Sam and Tom of the kitchen, Bea of the bar, Ian of the inn, owner of another business
  ua uuid := gen_random_uuid(); uh uuid := gen_random_uuid(); ul uuid := gen_random_uuid(); uk uuid := gen_random_uuid(); us uuid := gen_random_uuid(); ut uuid := gen_random_uuid();
  ub uuid := gen_random_uuid(); ui uuid := gen_random_uuid(); uz uuid := gen_random_uuid();
  mh uuid; mk uuid; ms uuid; mt uuid; mi uuid;
  d date := (now() at time zone 'Europe/London')::date;
  t1 uuid; t2 uuid; a1 uuid; a2 uuid; q1 uuid := gen_random_uuid(); b1 uuid; b2 uuid;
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
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select u, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'li-' || substr(u::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[ua, uh, ul, uk, us, ut, ub, ui, uz]) u;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;
  org := pg_temp.as_user(ua, format('select id from public.create_organisation(%L, %L, ''{hotel}'', ''Hotel A'')', 'LI A', 'li-a-' || sfx))::uuid;
  perform pg_temp.as_user(uz, format('select id from public.create_organisation(%L, %L, ''{hotel}'', ''Hotel B'')', 'LI B', 'li-b-' || sfx));
  select id into loc from public.locations where organisation_id = org;
  insert into public.locations (organisation_id, name) values (org, 'Inn A') returning id into loc2;
  delete from public.departments where organisation_id = org;
  insert into public.departments (organisation_id, location_id, name, kind) values (org, loc, 'Kitchen', 'kitchen') returning id into kit;
  insert into public.departments (organisation_id, location_id, name, kind) values (org, loc, 'Bar', 'bar') returning id into bar;
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source)
  select o.id, 'module', y.key, 'manual' from public.modules y, public.organisations o where y.status = 'available' and o.slug in ('li-a-' || sfx, 'li-b-' || sfx);
  insert into public.organisation_modules (organisation_id, module_key)
  select o.id, y.key from public.modules y, public.organisations o where y.status = 'available' and o.slug in ('li-a-' || sfx, 'li-b-' || sfx) on conflict do nothing;
  insert into public.roles (organisation_id, key, name) values (org, 'hr_one', 'HR, one property');
  insert into public.role_permissions (organisation_id, role_id, permission_key) select org, y.id, 'hr.view' from public.roles y where y.organisation_id = org and y.key = 'hr_one';
  for k in select * from (values (uh, 'hr_one', loc, null::uuid, 'Hana'), (ul, 'hr_one', loc2, null, 'Lou'), (uk, 'department_manager', loc, kit, 'Kim'), (us, 'team_member', loc, kit, 'Sam'),
      (ut, 'team_member', loc, kit, 'Tom'), (ub, 'team_member', loc, bar, 'Bea'), (ui, 'team_member', loc2, null, 'Ian')) y(u, r, l, dp, n) loop
    insert into public.memberships (organisation_id, user_id, role_id) select org, k.u, y.id from public.roles y where y.organisation_id = org and y.key = k.r returning id into m;
    insert into public.employee_assignments (organisation_id, membership_id, location_id, department_id, is_primary) values (org, m, k.l, k.dp, true);
    update public.profiles set full_name = k.n || ' Test' where id = k.u;
  end loop;
  select id into mh from public.memberships where organisation_id = org and user_id = uh; select id into mk from public.memberships where organisation_id = org and user_id = uk;
  select id into ms from public.memberships where organisation_id = org and user_id = us; select id into mt from public.memberships where organisation_id = org and user_id = ut;
  select id into mi from public.memberships where organisation_id = org and user_id = ui;

  -- Z6 everything starts off; only HR of every property switches; each part alone
  q := pg_temp.as_user(us, format('select public.hr_send_thanks(%L, %L, ''Good work'', gen_random_uuid())', org, mt), 'aal1') || pg_temp.as_user(uh, format('select public.hr_post_activity(%L, %L, gen_random_uuid())', org, jsonb_build_object('title', 'Football', 'location_id', loc, 'on', d + 3)))
    || pg_temp.as_user(us, format('select public.hr_ask(%L, ''When is pay day?'', gen_random_uuid())', org), 'aal1') || (pg_temp.as_user(us, format('select public.hr_listening_mine(%L)', org), 'aal1')::jsonb ->> 'well_being');
  v := pg_temp.try_as(uh, format('select public.hr_save_listening(%L, ''{"thanks": true}'')', org)) || pg_temp.try_as(ua, format('select public.hr_save_listening(%L, ''{"thanks": true}'')', org), 'aal1')
    || pg_temp.try_as(ua, format('select public.hr_save_listening(%L, ''{"wages": true}'')', org)) || pg_temp.try_as(uz, format('select public.hr_save_listening(%L, ''{"thanks": true}'')', org));
  if q = 'ERR:P0001 This is off.ERR:P0001 This is off.ERR:P0001 This is off.false' and v = 'ERR:42501ERR:42501ERR:P0001ERR:42501' then npass := npass + 1; else fails := fails || ('Z6 off ' || q || v); end if;
  perform pg_temp.as_user(ua, format('select public.hr_save_listening(%L, ''{"thanks": true, "ask_hr": true}'')', org));
  r := pg_temp.as_user(us, format('select public.hr_listening_mine(%L)', org), 'aal1')::jsonb;
  if r ->> 'thanks' = 'true' and r ->> 'ask_hr' = 'true' and r ->> 'activities' = 'false' and r ->> 'well_being' = 'false' and r -> 'surveys' = '[]' then npass := npass + 1; else fails := fails || ('Z6b one by one ' || r); end if;
  perform pg_temp.as_user(ua, format('select public.hr_save_listening(%L, ''{"activities": true, "well_being": true}'')', org));

  -- Z1 a thank-you: a colleague you can see, not yourself, not another property, not another business
  t1 := gen_random_uuid(); t2 := gen_random_uuid();
  q := pg_temp.as_user(us, format('select public.hr_send_thanks(%L, %L, ''You saved the breakfast'', %L)', org, mt, t1), 'aal1') || pg_temp.as_user(us, format('select public.hr_send_thanks(%L, %L, ''You saved the breakfast'', %L)', org, mt, t1), 'aal1');
  v := pg_temp.try_as(us, format('select public.hr_send_thanks(%L, %L, ''Me'', gen_random_uuid())', org, ms)) || pg_temp.try_as(us, format('select public.hr_send_thanks(%L, %L, ''Far away'', gen_random_uuid())', org, mi))
    || pg_temp.try_as(uz, format('select public.hr_send_thanks(%L, %L, ''Hello'', gen_random_uuid())', org, mt)) || pg_temp.try_as(us, format('select public.hr_send_thanks(%L, gen_random_uuid(), ''Nobody'', gen_random_uuid())', org));
  if q = '' and v = 'ERR:P0002ERR:P0002ERR:P0002ERR:P0002' and (select count(*) from private.hr_thanks where organisation_id = org) = 1
     and (select count(*) from public.notifications where recipient_id = ut and kind = 'hr.thanks' and title || coalesce(body, '') !~ 'breakfast|Sam') = 1 then npass := npass + 1; else fails := fails || ('Z1 send ' || q || v); end if;
  -- seen by the person only
  q := pg_temp.as_user(ut, format('select public.hr_thanks(%L)', org), 'aal1'); v := pg_temp.as_user(uk, format('select public.hr_thanks(%L)', org)) || pg_temp.as_user(uh, format('select public.hr_thanks(%L)', org)) || pg_temp.as_user(ua, format('select public.hr_thanks(%L)', org));
  if (q::jsonb) -> 'mine' -> 0 ->> 'words' = 'You saved the breakfast' and v !~ 'breakfast' and v !~ '"(count|total|most)' then npass := npass + 1; else fails := fails || ('Z1b person only ' || q || v); end if;
  -- the team from now on: the old one stays private, the new one is seen by the kitchen, not the bar
  perform pg_temp.as_user(ua, format('select public.hr_save_setup(%L, 0, ''{"thanks_seen_by": "team"}'')', org));
  perform pg_temp.as_user(us, format('select public.hr_send_thanks(%L, %L, ''Thanks for the late shift'', %L)', org, mt, t2), 'aal1');
  q := pg_temp.as_user(uk, format('select public.hr_thanks(%L) -> ''team''', org)); v := pg_temp.as_user(ub, format('select public.hr_thanks(%L) -> ''team''', org), 'aal1');
  if q ~ 'late shift' and q !~ 'breakfast' and v = '[]' then npass := npass + 1; else fails := fails || ('Z1c team ' || q || v); end if;
  -- hide and delete: the person thanked only
  v := pg_temp.as_user(us, format('select public.hr_change_thanks(%L, ''hide'')', t2)) || pg_temp.as_user(ua, format('select public.hr_change_thanks(%L, ''delete'')', t2)) || pg_temp.as_user(uz, format('select public.hr_change_thanks(%L, ''delete'')', t2));
  q := pg_temp.as_user(ut, format('select public.hr_change_thanks(%L, ''hide'')', t2), 'aal1') || pg_temp.as_user(uk, format('select public.hr_thanks(%L) -> ''team''', org)) || pg_temp.as_user(ut, format('select public.hr_change_thanks(%L, ''delete'')', t1), 'aal1');
  if v = repeat('ERR:P0002 This was not found.', 3) and q = '[]' and (select array_agg(id) from private.hr_thanks where organisation_id = org) = array[t2] then npass := npass + 1; else fails := fails || ('Z1d hide ' || q || v); end if;
  -- 20 a day at most
  for n in 1 .. 19 loop perform pg_temp.as_user(us, format('select public.hr_send_thanks(%L, %L, ''Thank you'', gen_random_uuid())', org, mt), 'aal1'); end loop;
  q := pg_temp.as_user(us, format('select public.hr_send_thanks(%L, %L, ''Thank you'', gen_random_uuid())', org, mt), 'aal1');
  if q like 'ERR:P0001%' then npass := npass + 1; else fails := fails || ('Z1e many ' || q); end if;

  -- Z2 activities: HR of the property posts; how many to all, names only to people coming, HR included
  a1 := gen_random_uuid(); a2 := gen_random_uuid();
  q := pg_temp.as_user(uh, format('select public.hr_post_activity(%L, %L, %L)', org, jsonb_build_object('title', 'Five-a-side football', 'location_id', loc, 'on', d + 3, 'at', '18:30', 'place', 'Riverside pitch', 'details', ''), a1))
    || pg_temp.as_user(ua, format('select public.hr_post_activity(%L, %L, %L)', org, jsonb_build_object('title', 'Summer picnic', 'on', d + 9), a2));
  v := pg_temp.try_as(us, format('select public.hr_post_activity(%L, %L, gen_random_uuid())', org, jsonb_build_object('title', 'Mine', 'location_id', loc, 'on', d + 3))) || pg_temp.try_as(ul, format('select public.hr_post_activity(%L, %L, gen_random_uuid())', org, jsonb_build_object('title', 'Not mine', 'location_id', loc, 'on', d + 3)))
    || pg_temp.try_as(uh, format('select public.hr_post_activity(%L, %L, gen_random_uuid())', org, jsonb_build_object('title', 'All', 'on', d + 3))) || pg_temp.try_as(uh, format('select public.hr_post_activity(%L, %L, gen_random_uuid())', org, jsonb_build_object('title', 'Past', 'location_id', loc, 'on', d - 1)));
  if q = '' and v = 'ERR:42501ERR:42501ERR:42501ERR:P0001' then npass := npass + 1; else fails := fails || ('Z2 post ' || q || v); end if;
  perform pg_temp.as_user(us, format('select public.hr_join_activity(%L, true)', a1), 'aal1'); perform pg_temp.as_user(ut, format('select public.hr_join_activity(%L, true)', a1), 'aal1'); perform pg_temp.as_user(ut, format('select public.hr_join_activity(%L, true)', a1), 'aal1');
  r := pg_temp.as_user(us, format('select public.hr_activities(%L)', org), 'aal1')::jsonb; q := pg_temp.as_user(ub, format('select public.hr_activities(%L)', org), 'aal1'); v := pg_temp.as_user(uh, format('select public.hr_activities(%L)', org)); h := pg_temp.as_user(ui, format('select public.hr_activities(%L)', org), 'aal1');
  if r -> 'coming' -> 0 ->> 'count' = '2' and r -> 'coming' -> 0 -> 'names' = '["Sam Test", "Tom Test"]' and (q::jsonb) -> 'coming' -> 0 ->> 'count' = '2' and q !~ 'Sam|Tom' and v !~ 'Sam|Tom' and (v::jsonb) -> 'coming' -> 0 ->> 'can_cancel' = 'true'
     and h !~ 'football' and h ~ 'picnic' and pg_temp.as_user(ui, format('select public.hr_join_activity(%L, true)', a1)) = 'ERR:P0002 This was not found.' and pg_temp.as_user(uz, format('select public.hr_join_activity(%L, true)', a1)) = 'ERR:P0002 This was not found.' then npass := npass + 1;
  else fails := fails || ('Z2b names ' || r || q || v || h); end if;
  perform pg_temp.as_user(ut, format('select public.hr_join_activity(%L, false)', a1), 'aal1');
  q := pg_temp.as_user(us, format('select public.hr_cancel_activity(%L)', a1)) || pg_temp.as_user(ul, format('select public.hr_cancel_activity(%L)', a1)) || pg_temp.as_user(uh, format('select public.hr_cancel_activity(%L)', a1));
  if q = 'ERR:P0002 This was not found.ERR:P0002 This was not found.' and (select count(*) from public.notifications where kind = 'hr.activity' and recipient_id in (us, ut, ub)) = 1
     and pg_temp.as_user(us, format('select public.hr_join_activity(%L, true)', a1)) like 'ERR:P0001%' then npass := npass + 1; else fails := fails || ('Z2c cancel ' || q); end if;
  perform private.hr_listening_night(d + 40);
  if not exists (select 1 from private.hr_activity_coming where activity_id = a1) then npass := npass + 1; else fails := fails || 'Z2d names stay'::text; end if;

  -- Z3 opening Well-being writes nothing anywhere; another business gets nothing
  create temp table was (t text primary key, h text) on commit drop;
  for k in select c.oid::regclass::text t from pg_class c where c.relnamespace in ('public'::regnamespace, 'private'::regnamespace) and c.relkind = 'r' loop
    execute format('insert into was select %L, count(*) || coalesce(md5(string_agg(y::text, chr(10) order by y::text)), '''') from %s y', k.t, k.t); end loop;
  q := pg_temp.as_user(us, format('select public.hr_well_being(%L)', org), 'aal1'); v := '';
  for k in select t, was.h from was loop execute format('select count(*) || coalesce(md5(string_agg(y::text, chr(10) order by y::text)), '''') from %s y', k.t) into h; if h <> k.h then v := v || k.t; end if; end loop;
  if v = '' and (q::jsonb) ->> 'on' = 'true' and (select provolatile from pg_proc where oid = 'public.hr_well_being(uuid)'::regprocedure) = 's' and pg_temp.as_user(uz, format('select public.hr_well_being(%L)', org)) = 'ERR:P0002 This was not found.' then npass := npass + 1; else fails := fails || ('Z3 ' || v || q); end if;

  -- Z4 Ask HR: the person and HR of their property with two steps; never the manager, colleagues or HR elsewhere; one unread notice without words
  q := pg_temp.as_user(us, format('select public.hr_ask(%L, ''Do I get zebra leave?'', %L)', org, q1), 'aal1') || pg_temp.as_user(us, format('select public.hr_ask(%L, ''A second zebra'', gen_random_uuid())', org), 'aal1');
  v := pg_temp.as_user(uh, format('select public.hr_questions(%L)', org));
  h := pg_temp.try_as(uh, format('select public.hr_question(%L)', q1)) || pg_temp.try_as(ua, format('select public.hr_question(%L)', q1)) || pg_temp.try_as(us, format('select public.hr_question(%L)', q1), 'aal1') || pg_temp.try_as(uh, format('select public.hr_question(%L)', q1), 'aal1') || pg_temp.try_as(ul, format('select public.hr_question(%L)', q1))
    || pg_temp.try_as(uk, format('select public.hr_question(%L)', q1)) || pg_temp.try_as(ut, format('select public.hr_question(%L)', q1)) || pg_temp.try_as(uz, format('select public.hr_question(%L)', q1)) || pg_temp.try_as(uk, format('select public.hr_questions(%L)', org));
  if q = '' and jsonb_array_length((v::jsonb) -> 'questions') = 2 and pg_temp.as_user(ul, format('select public.hr_questions(%L) -> ''questions''', org)) = '[]' and h = 'okokokERR:P0002ERR:P0002ERR:P0002ERR:P0002ERR:P0002ERR:42501'
     and (select count(*) from public.notifications where recipient_id = uh and kind = 'hr.question') = 1 and not exists (select 1 from public.notifications where recipient_id in (ul, uk) and kind = 'hr.question')
     and not exists (select 1 from public.notifications where kind = 'hr.question' and title || coalesce(body, '') ~* 'zebra|Sam') then npass := npass + 1; else fails := fails || ('Z4 ask ' || q || v || h); end if;
  -- the answer, the person's page, and a log that doesn't say who asked
  perform pg_temp.as_user(uh, format('select public.hr_question(%L)', q1));
  q := pg_temp.as_user(uh, format('select public.hr_question_say(%L, ''Yes, five days'')', q1)); r := pg_temp.as_user(us, format('select public.hr_my_questions(%L)', org), 'aal1')::jsonb;
  if q = '' and r -> 'questions' @> '[{"answered": true}, {"answered": false}]' and r -> 'readers' = (select jsonb_agg(y order by y) from unnest(array['Hana Test', (select private.person_name(p.preferred_name, p.full_name) from public.profiles p where p.id = ua)]) y)
     and (select count(*) from public.notifications where recipient_id = us and kind = 'hr.question') = 1 and not exists (select 1 from private.hr_access_log where organisation_id = org and action like '%question%' and membership_id is not null)
     and exists (select 1 from private.hr_access_log where organisation_id = org and action = 'view_question') then npass := npass + 1; else fails := fails || ('Z4b answer ' || q || r); end if;
  -- HR can't delete or move it; the person deletes it; one kept by a hold leaves their page with the same words and is gone after the hold
  v := pg_temp.as_user(uh, format('select public.hr_delete_question(%L)', q1)) || pg_temp.as_user(ua, format('select public.hr_delete_question(%L)', q1));
  q := pg_temp.as_user(us, format('select public.hr_delete_question(%L)', q1), 'aal1');
  select y.id into x from private.hr_questions y where y.organisation_id = org;
  insert into private.hr_holds (organisation_id, membership_id, reason) values (org, ms, 'A claim');
  h := pg_temp.as_user(us, format('select public.hr_delete_question(%L)', x), 'aal1');
  if v = repeat('ERR:P0002 This was not found.', 2) and q = h and x <> q1 and exists (select 1 from private.hr_questions where id = x) and pg_temp.as_user(us, format('select public.hr_my_questions(%L) -> ''questions''', org), 'aal1') = '[]'
     and private.hr_purge_questions(d, 500) = 0 and pg_temp.try_as(us, format('select public.hr_question(%L)', x)) = 'ERR:P0002' then
    update private.hr_holds set released_at = now() where membership_id = ms;
    n := private.hr_purge_questions(d, 500);
    if n = 1 and not exists (select 1 from private.hr_questions where organisation_id = org) then npass := npass + 1; else fails := fails || 'Z4c not gone'::text; end if;
  else fails := fails || ('Z4c delete ' || v || q || h); end if;
  -- HR's own question is not theirs to answer
  x := gen_random_uuid(); perform pg_temp.as_user(uh, format('select public.hr_ask(%L, ''My own'', %L)', org, x));
  q := pg_temp.as_user(uh, format('select public.hr_questions(%L) -> ''questions''', org)); perform pg_temp.as_user(uh, format('select public.hr_question_say(%L, ''And more'')', x));
  if q = '[]' and (select bool_and(from_person) and count(*) = 2 from private.hr_question_notes where question_id = x) then npass := npass + 1; else fails := fails || ('Z4d own ' || q); end if;

  -- Z5 answers to a briefing: only when its publisher allowed them; read by the publisher and the sender
  b1 := pg_temp.as_user(uk, format('insert into public.briefings (organisation_id, location_id, department_id, briefing_date, title, body, requires_ack, allow_replies) values (%L, %L, %L, %L, ''Menu change'', ''New soup'', false, true) returning id', org, loc, kit, d))::uuid;
  b2 := pg_temp.as_user(uk, format('insert into public.briefings (organisation_id, location_id, department_id, briefing_date, title, body, requires_ack) values (%L, %L, %L, %L, ''No answers'', ''Quiet'', false) returning id', org, loc, kit, d))::uuid;
  q := pg_temp.as_user(us, format('select public.briefing_reply(%L, null, ''Is there celery in it?'')', b1), 'aal1');
  v := pg_temp.try_as(us, format('select public.briefing_reply(%L, null, ''Hello'')', b2)) || pg_temp.try_as(ub, format('select public.briefing_reply(%L, null, ''Hello'')', b1)) || pg_temp.try_as(uz, format('select public.briefing_reply(%L, null, ''Hello'')', b1)) || pg_temp.try_as(ut, format('select public.briefing_reply(%L, %L, ''Hello'')', b1, ms))
    || pg_temp.try_as(uk, format('select public.briefing_reply(%L, %L, ''Hello'')', b1, mt));
  h := pg_temp.as_user(uk, format('select public.briefing_reply(%L, %L, ''Yes, celery'')', b1, ms));
  if q = '' and h = '' and v = 'ERR:P0001ERR:P0002ERR:P0002ERR:P0002ERR:P0002' and pg_temp.as_user(us, format('select public.briefing_replies(%L)', b1), 'aal1') ~ 'Is there celery.*Yes, celery' and pg_temp.as_user(uk, format('select public.briefing_replies(%L)', b1)) ~ 'Is there celery'
     and pg_temp.as_user(ut, format('select public.briefing_replies(%L)', b1)) !~ 'celery' and pg_temp.as_user(ua, format('select public.briefing_replies(%L)', b1)) !~ 'celery' and pg_temp.as_user(uz, format('select public.briefing_replies(%L)', b1)) like 'ERR:P0002%'
     and (select count(*) from public.notifications where kind = 'briefing.reply' and recipient_id in (us, uk) and title || coalesce(body, '') !~ 'celery|soup|Menu') = 2 then npass := npass + 1;
  else fails := fails || ('Z5 replies ' || q || v || h); end if;

  if cardinality(fails) > 0 then raise exception 'HR LISTENING TESTS FAILED (% passed): %', npass, array_to_string(fails, ' || '); end if;
  raise exception 'HR LISTENING TESTS PASSED (%/17)', npass;
end
$t$;
