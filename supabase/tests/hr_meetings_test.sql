-- Taventra Hub · One-to-ones, feedback and improvement plans (plan "HR: the 7 pillars", task 8).
-- Every check runs; the message lists all that fail. Self-rolling-back. success → "HR MEETINGS TESTS PASSED (10/10)".
do $t$
declare
  sfx text := substr(md5(random()::text), 1, 8);
  org uuid; loc uuid; loc2 uuid; kit uuid; bar uuid; q text; v text; npass int := 0; fails text[] := '{}'; who record;
  -- owner, general manager, two kitchen managers in one role, bar manager, HR for everybody, HR for the inn, Sam and Tom of the kitchen, owner of another business
  ua uuid := gen_random_uuid(); ug uuid := gen_random_uuid(); uk uuid := gen_random_uuid(); uk2 uuid := gen_random_uuid(); ub uuid := gen_random_uuid();
  uh uuid := gen_random_uuid(); ul uuid := gen_random_uuid(); us uuid := gen_random_uuid(); ut uuid := gen_random_uuid(); uz uuid := gen_random_uuid();
  ma uuid; mg uuid; mk uuid; mk2 uuid; mb uuid; mh uuid; ms uuid; mt uuid; m uuid;
  d date := (now() at time zone 'Europe/London')::date;
  a text; c text; p text; s text; w text; u2 uuid; n int;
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
  select u, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'gr-' || substr(u::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[ua, ug, uk, uk2, ub, uh, ul, us, ut, uz]) u;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;
  org := pg_temp.as_user(ua, format('select id from public.create_organisation(%L, %L, ''{hotel}'', ''Hotel A'')', 'GR A', 'gr-a-' || sfx))::uuid;
  perform pg_temp.as_user(uz, format('select id from public.create_organisation(%L, %L, ''{hotel}'', ''Hotel B'')', 'GR B', 'gr-b-' || sfx));
  select id into loc from public.locations where organisation_id = org;
  insert into public.locations (organisation_id, name) values (org, 'Inn A') returning id into loc2;
  delete from public.departments where organisation_id = org;
  insert into public.departments (organisation_id, location_id, name, kind) values (org, loc, 'Kitchen', 'kitchen') returning id into kit;
  insert into public.departments (organisation_id, location_id, name, kind) values (org, loc, 'Bar', 'bar') returning id into bar;
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source)
  select o.id, 'module', x.key, 'manual' from public.modules x, public.organisations o where x.status = 'available' and o.slug in ('gr-a-' || sfx, 'gr-b-' || sfx);
  insert into public.organisation_modules (organisation_id, module_key)
  select o.id, x.key from public.modules x, public.organisations o where x.status = 'available' and o.slug in ('gr-a-' || sfx, 'gr-b-' || sfx) on conflict do nothing;
  insert into public.roles (organisation_id, key, name) values (org, 'hr_inn', 'HR at the inn');
  insert into public.role_permissions (organisation_id, role_id, permission_key) select org, r.id, 'hr.view' from public.roles r where r.organisation_id = org and r.key = 'hr_inn';
  for who in select * from (values (ug, 'general_manager', loc, null::uuid, 'Gail'), (uk, 'department_manager', loc, kit, 'Kim'), (uk2, 'department_manager', loc, kit, 'Kay'),
      (ub, 'department_manager', loc, bar, 'Bo'), (uh, 'hr_payroll', loc, null, 'Hana'), (ul, 'hr_inn', loc2, null, 'Lou'),
      (us, 'team_member', loc, kit, 'Sam'), (ut, 'team_member', loc, kit, 'Tom')) x(u, k, l, dp, n)
  loop
    insert into public.memberships (organisation_id, user_id, role_id, starts_on) select org, who.u, r.id, d - 100 from public.roles r where r.organisation_id = org and r.key = who.k returning id into m;
    insert into public.employee_assignments (organisation_id, membership_id, location_id, department_id, is_primary) values (org, m, who.l, who.dp, true);
    update public.profiles set full_name = who.n || ' Test' where id = who.u;
  end loop;
  update public.profiles set full_name = 'Ada Test' where id = ua;
  select max(id::text) filter (where user_id = ua), max(id::text) filter (where user_id = ug), max(id::text) filter (where user_id = uk), max(id::text) filter (where user_id = uk2), max(id::text) filter (where user_id = ub),
         max(id::text) filter (where user_id = uh), max(id::text) filter (where user_id = us), max(id::text) filter (where user_id = ut)
    into ma, mg, mk, mk2, mb, mh, ms, mt from public.memberships where organisation_id = org;

  -- M1 a manager plans, the person adds something to talk about, the manager writes it up, both read all of it
  a := pg_temp.as_user(uk, format('select public.hr_plan_meeting(%L, ''one_to_one'', now() + interval ''3 days'')', ms));
  q := pg_temp.as_user(us, format('select public.hr_meeting_say(%L, ''I would like to learn ordering'')', a), 'aal1')
    || pg_temp.try_as(us, format('select public.hr_plan_meeting(%L, ''one_to_one'', now() + interval ''3 days'')', ms)) || pg_temp.try_as(us, format('select public.hr_write_up(%L, %L, null, %L, ''My version'')', ms, a, d))
    || pg_temp.try_as(us, format('select public.hr_move_meeting(%L, null)', a)) || pg_temp.try_as(ut, format('select public.hr_meeting_say(%L, ''Hello'')', a)) || pg_temp.try_as(ub, format('select public.hr_meeting_say(%L, ''Hello'')', a))
    || pg_temp.try_as(uk, format('select public.hr_write_up(%L, %L, null, %L, ''Wrong person'')', mt, a, d))
    || pg_temp.try_as(uk, format('select public.hr_write_up(%L, %L, null, %L, ''Tomorrow'')', ms, a, d + 1));
  v := pg_temp.as_user(uk, format('select public.hr_write_up(%L, %L, null, %L, ''Going well on larder'')', ms, a, d)) || pg_temp.as_user(us, format('select public.hr_meeting_say(%L, ''Agreed'')', a), 'aal1');
  v := (v = a)::text || pg_temp.as_user(us, format('select string_agg(n ->> ''body'', ''|'') from jsonb_array_elements(public.hr_growing(%L) -> ''meetings'' -> 0 -> ''notes'') n', ms), 'aal1')
    || (pg_temp.as_user(us, format('select public.hr_growing(%L) -> ''meetings''', ms), 'aal1')::jsonb - 0 = pg_temp.as_user(uk, format('select public.hr_growing(%L) -> ''meetings''', ms))::jsonb - 0)::text;
  if q = repeat('ERR:42501', 6) || 'ERR:P0001' and v = 'trueI would like to learn ordering|Going well on larder|Agreedtrue' then npass := npass + 1; else fails := fails || ('M1 ' || q || v); end if;

  -- M2 nobody changes or removes words; the writer takes back a mistake of today until somebody answers
  v := '';
  foreach s in array array['update private.hr_meeting_notes set body = ''Other''', 'delete from private.hr_meeting_notes', 'delete from private.hr_meetings', 'update private.hr_meetings set kind = ''review''', 'update private.hr_meetings set by_name = ''Other'''] loop
    begin execute s; v := v || 'changed'; exception when raise_exception then null; end;
  end loop;
  c := pg_temp.as_user(uk, format('select public.hr_write_up(%L, null, ''review'', %L, ''For somebody else'')', ms, d));
  q := pg_temp.try_as(uk, format('select public.hr_take_back(''meeting'', %L)', a)) || pg_temp.try_as(uk2, format('select public.hr_take_back(''meeting'', %L)', c)) || pg_temp.as_user(uk, format('select public.hr_take_back(''meeting'', %L)', c));
  if v = '' and q = 'ERR:P0001ERR:P0001' and not exists (select 1 from private.hr_meetings where id = c::uuid)
     and exists (select 1 from private.hr_access_log l where l.membership_id = ms and l.actor_id = uk and l.action = 'take_back_growing') then npass := npass + 1; else fails := fails || ('M2 ' || v || q); end if;

  -- M3 feedback: a manager writes, the person reads and answers; a person can't write about themselves first
  q := pg_temp.try_as(us, format('select public.hr_say_feedback(%L, ''I am great'')', ms), 'aal1') || pg_temp.as_user(uk, format('select public.hr_say_feedback(%L, ''Well done with the party'')', ms)) || pg_temp.as_user(us, format('select public.hr_say_feedback(%L, ''Thank you'')', ms), 'aal1')
    || pg_temp.try_as(uh, format('select public.hr_say_feedback(%L, ''From HR'')', ms)) || pg_temp.try_as(ut, format('select public.hr_say_feedback(%L, ''From Tom'')', ms));
  v := pg_temp.as_user(us, format('select jsonb_array_length(public.hr_growing(%L) -> ''feedback'')', ms), 'aal1');
  if q = 'ERR:P0001ERR:42501ERR:42501' and v = '2' then npass := npass + 1; else fails := fails || ('M3 feedback ' || q || v); end if;

  -- M4 HR: not the one-to-ones and feedback of somebody at work
  v := pg_temp.as_user(uh, format('select public.hr_growing(%L)', ms));
  if v::jsonb ->> 'side' = 'hr' and v !~ 'larder|Agreed|Well done' and v::jsonb -> 'meetings' = '[]' and pg_temp.try_as(ul, format('select public.hr_growing(%L)', ms)) = 'ERR:42501' then npass := npass + 1; else fails := fails || ('M4 HR ' || v); end if;

  -- G5 an improvement plan: the person, their managers and HR; in no list, count, notice, log detail or My work of anybody
  v := pg_temp.as_user(uk, format('select public.hr_growing_list(%L)', org)) || pg_temp.as_user(ua, format('select public.hr_growing_list(%L)', org)) || pg_temp.as_user(uk2, format('select public.hr_growing_list(%L)', org)) || pg_temp.as_user(uh, format('select public.hr_growing_list(%L)', org));
  w := pg_temp.as_user(ub, format('select public.hr_growing_list(%L)', org)) || pg_temp.as_user(ut, format('select public.hr_growing(%L)', mt));
  update public.notifications set read_at = now() where organisation_id = org;
  c := pg_temp.as_user(uk, format('select public.hr_start_improvement(%L, ''Closing checks were missed'', array[''Zero missed checks'', ''Ask for help early''], ''Kay works two closes with Sam'', %L)', ms, d + 42));
  select id::text into p from private.hr_goals where plan_id = c::uuid order by created_at limit 1;
  q := (v = pg_temp.as_user(uk, format('select public.hr_growing_list(%L)', org)) || pg_temp.as_user(ua, format('select public.hr_growing_list(%L)', org)) || pg_temp.as_user(uk2, format('select public.hr_growing_list(%L)', org)) || pg_temp.as_user(uh, format('select public.hr_growing_list(%L)', org)))::text
    -- the bar's manager and a colleague get the same bytes as before
    || (w = pg_temp.as_user(ub, format('select public.hr_growing_list(%L)', org)) || pg_temp.as_user(ut, format('select public.hr_growing(%L)', mt)))::text
    || pg_temp.try_as(ub, format('select public.hr_meeting_say(%L, ''Hello'')', c)) || pg_temp.try_as(ub, format('select public.hr_update_goal(%L, ''done'', null, null)', p)) || pg_temp.try_as(uk2, format('select public.hr_take_back(''goal'', %L)', p))
    || pg_temp.try_as(uh, format('select public.hr_meeting_say(%L, ''Hello'')', c)) || pg_temp.try_as(ut, format('select public.hr_meeting_say(%L, ''Hello'')', c)) || pg_temp.try_as(us, format('select public.hr_change_improvement(%L, %L, ''Longer'')', c, d + 60));
  v := '';
  foreach u2 in array array[us, uk, ug, ua, uh] loop
    v := v || (pg_temp.as_user(u2, format('select public.hr_growing(%L)', ms)) ~ 'Closing checks were missed.*' and pg_temp.as_user(u2, format('select public.hr_growing(%L)', ms)) ~ 'Zero missed checks')::text;
  end loop;
  select count(*) into n from public.notifications x where x.organisation_id = org and x.read_at is null and x.title = 'There is something new for you' and x.recipient_id = us;
  if q = 'truetrue' || repeat('ERR:42501', 2) || 'ERR:P0001' || repeat('ERR:42501', 3) and v = repeat('true', 5) and n = 1
     and not exists (select 1 from public.notifications x where x.organisation_id = org and (x.title || x.body || x.link) ~* 'plan|improve|check')
     and not exists (select 1 from public.audit_logs l where l.organisation_id = org and l::text ~* 'Zero missed|Closing checks were') then npass := npass + 1;
  else fails := fails || ('G5 plan ' || q || v || n); end if;

  -- M5 the plan: a new last day only with words; the person adds; one runs at a time; it ends
  q := pg_temp.try_as(uk, format('select public.hr_start_improvement(%L, ''Another'', array[''One goal''], ''Help here'', %L)', ms, d + 20)) || pg_temp.try_as(uk, format('select public.hr_change_improvement(%L, %L, '''')', c, d + 60))
    || pg_temp.as_user(uk, format('select public.hr_change_improvement(%L, %L, ''Two more weeks'')', c, d + 56)) || pg_temp.as_user(us, format('select public.hr_meeting_say(%L, ''Thank you for the time'')', c), 'aal1')
    || pg_temp.as_user(us, format('select public.hr_update_goal(%L, ''on_the_way'', null, null)', p), 'aal1') || pg_temp.try_as(uk, format('select public.hr_take_back(''goal'', %L)', p));
  if q = 'ERR:P0001ERR:P0001ERR:P0001' and (select ends_on from private.hr_meetings where id = c::uuid) = d + 56 then npass := npass + 1; else fails := fails || ('M5 ' || q); end if;

  -- M6 a plan about a manager: the other manager in the same role can open that person, and gets nothing that shows there is a plan
  w := pg_temp.as_user(uk2, format('select public.hr_growing(%L)', mk));
  c := pg_temp.as_user(ug, format('select public.hr_start_improvement(%L, ''Orders were late'', array[''Orders in by 10''], ''Gail checks the first ones'', %L)', mk, d + 30));
  select id::text into p from private.hr_goals where plan_id = c::uuid;
  q := (w = pg_temp.as_user(uk2, format('select public.hr_growing(%L)', mk)))::text || pg_temp.try_as(uk2, format('select public.hr_meeting_say(%L, ''Hello'')', c)) || pg_temp.try_as(uk2, format('select public.hr_update_goal(%L, ''done'', null, null)', p))
    || (pg_temp.as_user(uk, format('select public.hr_growing(%L)', mk), 'aal1') ~ 'Orders were late')::text;
  -- the same manager when they are HR as well; and HR or not, never the manager of themselves
  insert into public.role_permissions (organisation_id, role_id, permission_key) select org, role_id, 'hr.view' from public.memberships where id = mk;
  q := q || (pg_temp.as_user(uk2, format('select public.hr_growing(%L)', mk)) ~ 'Orders were late')::text || pg_temp.as_user(uk2, format('select public.hr_growing(%L) ->> ''side''', mk2)) || pg_temp.try_as(uk2, format('select public.hr_say_feedback(%L, ''To me'')', mk2));
  delete from public.role_permissions where organisation_id = org and permission_key = 'hr.view' and role_id = (select role_id from public.memberships where id = mk);
  if q = 'trueERR:42501ERR:42501truetrueselfERR:P0001' then npass := npass + 1; else fails := fails || ('M6 manager and HR ' || q); end if;

  -- M9 a one-to-one stays between the two who talked: no other manager opens, moves or adds to it, until the business shares them, and then only new ones
  v := '';
  foreach u2 in array array[us, uk, uk2, ug, ua] loop v := v || (pg_temp.as_user(u2, format('select public.hr_growing(%L)', ms)) ~ 'larder')::text; end loop;
  q := pg_temp.try_as(uk2, format('select public.hr_meeting_say(%L, ''Hello'')', a)) || pg_temp.try_as(ug, format('select public.hr_move_meeting(%L, null)', a)) || pg_temp.try_as(ug, format('select public.hr_write_up(%L, %L, null, %L, ''Mine'')', ms, a, d))
    || pg_temp.as_user(uk2, format('select public.hr_growing(%L) ->> ''others_talked''', ms)) || pg_temp.as_user(uk, format('select public.hr_growing(%L) ->> ''others_talked''', ms)) || pg_temp.as_user(us, format('select public.hr_growing(%L) ->> ''others_talked''', ms));
  w := pg_temp.as_user(ua, format('select public.hr_save_setup(%L, (public.hr_setup(%L) ->> ''version'')::int, ''{"share_one_to_ones": true}'')', org, org));
  c := pg_temp.as_user(uk, format('select public.hr_write_up(%L, null, ''one_to_one'', %L, ''Shared words about ordering'')', ms, d));
  w := (pg_temp.as_user(uk2, format('select public.hr_growing(%L)', ms)) ~ 'Shared words')::text || (pg_temp.as_user(uk2, format('select public.hr_growing(%L)', ms)) ~ 'larder')::text
    || (pg_temp.as_user(ub, format('select public.hr_growing(%L)', ms)) ~ 'Shared words')::text || (pg_temp.as_user(uh, format('select public.hr_growing(%L)', ms)) ~ 'Shared words')::text
    || (pg_temp.as_user(us, format('select public.hr_growing(%L) -> ''meetings''', ms)) ~ '"shared": true')::text || pg_temp.as_user(us, format('select public.hr_growing(%L) ->> ''share_one_to_ones''', ms));
  perform pg_temp.as_user(ua, format('select public.hr_save_setup(%L, (public.hr_setup(%L) ->> ''version'')::int, ''{"share_one_to_ones": false}'')', org, org));
  w := w || (pg_temp.as_user(uk2, format('select public.hr_growing(%L)', ms)) ~ 'Shared words')::text
    || pg_temp.try_as(ua, format('select public.hr_save_setup(%L, (public.hr_setup(%L) ->> ''version'')::int, ''{"share_one_to_ones": "yes"}'')', org, org));
  if v = 'truetruefalsefalsefalse' and q = repeat('ERR:42501', 3) || 'truefalsefalse' and w = 'truefalsefalsefalsetruetruefalseERR:P0001' then npass := npass + 1; else fails := fails || ('M9 own talks ' || v || ' ' || q || ' ' || w); end if;

  -- M7 somebody leaves: managers no longer, HR of their property all of it, HR of another one nothing
  update public.memberships set starts_on = d - 4000, ends_on = d - 1 where id = ms;
  q := pg_temp.try_as(uk, format('select public.hr_growing(%L)', ms)) || pg_temp.try_as(ug, format('select public.hr_growing(%L)', ms)) || pg_temp.try_as(ul, format('select public.hr_growing(%L)', ms))
    || (pg_temp.as_user(uh, format('select public.hr_growing(%L)', ms)) ~ 'Going well on larder')::text || (pg_temp.as_user(uh, format('select public.hr_growing_list(%L) -> ''left''', org)) ~ ms::text)::text
    || (pg_temp.as_user(uk, format('select public.hr_growing_list(%L)', org)) ~ ms::text)::text || pg_temp.try_as(uh, format('select public.hr_say_feedback(%L, ''Late words'')', ms));
  if q = repeat('ERR:42501', 3) || 'truetruefalseERR:42501' then npass := npass + 1; else fails := fails || ('M7 left ' || q); end if;

  -- M8 clean-up: after the business's own time, not while held, and no one else's
  perform pg_temp.as_user(uk, format('select public.hr_say_feedback(%L, ''Nice work'')', mt));
  perform private.hr_purge(d);
  v := (select count(*) from private.hr_meetings where membership_id = ms)::text;
  update public.memberships set ends_on = d - 2200 where id = ms;
  insert into private.hr_holds (organisation_id, membership_id, reason) values (org, ms, 'A claim');
  perform private.hr_purge(d);
  v := v || (select count(*) from private.hr_meetings where membership_id = ms);
  delete from private.hr_holds where organisation_id = org;
  q := (private.hr_purge(d) ->> 'contracts');
  v := v || (select count(*) from private.hr_meetings where membership_id = ms) || (select count(*) from private.hr_goals where membership_id = ms) || (select count(*) from private.hr_feedback where membership_id = ms) || (select count(*) from private.hr_feedback where membership_id = mt);
  if v = '330001' and q::int >= 1 and exists (select 1 from private.hr_access_log where membership_id = ms and action = 'purge_growing') then npass := npass + 1; else fails := fails || ('M8 clean-up ' || v || coalesce(q, '-')); end if;

  if cardinality(fails) > 0 then raise exception 'HR MEETINGS TESTS FAILED (% passed): %', npass, array_to_string(fails, ' || '); end if;
  raise exception 'HR MEETINGS TESTS PASSED (%/10)', npass;
end
$t$;
