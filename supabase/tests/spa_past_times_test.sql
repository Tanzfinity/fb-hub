-- Taventra Hub · Spa: no free times, bookings or moves in the past (29/12/2026).
-- F free times · O online times · B booking · M moving · D the demo builder · G who may call the rules.
-- Works at any hour: it books in a thermal suite of 20 places with no opening hours.
-- Self-rolling-back. success → "SPA PAST TIMES TESTS PASSED (n/n)". Development database only.
do $t$
declare
  uo uuid := gen_random_uuid(); sfx text := substr(md5(random()::text), 1, 8);
  org uuid; loc uuid; room uuid; room2 uuid; tr uuid; slug text;
  today date := (now() at time zone 'Europe/London')::date;
  -- quarter hours, so that nothing depends on the seconds
  q timestamptz := date_bin('15 minutes', now(), timestamptz '2000-01-01');
  s text; n int; b uuid; b2 uuid; npass int := 0; bad text[] := '{}'; ts timestamptz[];
  past constant text := '22023 That time has passed. Choose a time from now on, or up to an hour ago for a guest who has already started.';
begin
  -- 'allowed', or the refusal as "code message"; what an allowed call did is undone
  create function pg_temp.try(p_sql text) returns text language plpgsql as $f$
  begin
    execute p_sql;
    raise exception 'undo' using errcode = 'ZZ001';
  exception
    when sqlstate 'ZZ001' then return 'allowed';
    when others then return sqlstate || ' ' || sqlerrm;
  end $f$;
  create function pg_temp.seen(p_id uuid) returns jsonb language sql stable security definer as $f$
    select jsonb_build_array(jsonb_build_object('id', x.id, 'starts_at', x.starts_at, 'therapist_id', x.therapist_id, 'room_id', x.room_id))
    from public.spa_appointments x where x.id = p_id
  $f$;

  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  values (uo, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'spapast-' || sfx || '@example.test', now(), now(), now());
  insert into public.access_grants (email) values ('spapast-' || sfx || '@example.test') on conflict do nothing;
  perform set_config('request.jwt.claims', json_build_object('sub', uo, 'role', 'authenticated', 'aal', 'aal1')::text, true);
  set local role authenticated;
  select id into org from public.create_organisation('Spa Past', 'spapast-' || sfx, '{hotel}', 'Hotel');
  reset role;
  select id into loc from public.locations where organisation_id = org;
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source)
  select org, 'module', key, 'manual' from public.modules where status = 'available';
  insert into public.organisation_modules (organisation_id, module_key) values (org, 'spa') on conflict do nothing;
  set local role authenticated;
  perform public.spa_save_settings(org, loc, null, 10);
  room := public.spa_save_room(org, null, loc, 'Suite', 'thermal', false);
  room2 := public.spa_save_room(org, null, loc, 'Suite 2', 'thermal', false);
  perform public.spa_save_room_capacity(org, room, 20);
  perform public.spa_save_room_capacity(org, room2, 20);
  tr := public.spa_save_treatment(org, null, loc, 'Session', 60, false, null, false);
  perform public.spa_save_treatment_extras(org, tr, '{"price_pence":1000,"needs_therapist":false,"turnover_minutes":0,"online":true}');

  -- F: nothing yesterday, nothing before now today, every time tomorrow
  select count(*) into n from public.spa_availability(org, loc, today - 1, tr);
  if n > 0 then bad := bad || format('F: %s free times yesterday', n); end if;
  select count(*) into n from public.spa_availability(org, loc, today, tr) x where x.starts_at < now();
  if n > 0 then bad := bad || format('F: %s free times today have passed', n); end if;
  select count(*) into n from public.spa_availability(org, loc, today + 1, tr);
  if n <> 169 then bad := bad || format('F: %s free times tomorrow, expected 169 (07:00 to 21:00 every 5 minutes)', n); end if;
  if cardinality(bad) = 0 then npass := npass + 1; end if;

  -- O: a kept answer drops what has passed since, and what is now sooner than the notice asked for
  slug := 'spapast-' || sfx;
  perform public.spa_save_opening_hours(org, loc, (select jsonb_agg(jsonb_build_object('weekday', d, 'opens', '00:00', 'closes', '23:59')) from generate_series(1, 7) d));
  perform public.spa_save_online(org, loc, jsonb_build_object('enabled', true, 'slug', slug, 'phone', '020 7946 0117',
    'privacy_url', 'https://www.example.com/privacy', 'min_notice_hours', 0, 'days_ahead', 30));
  reset role;
  if (select online_min_notice_hours from public.spa_settings where location_id = loc) <> 0 then
    raise exception 'SPA PAST TIMES TEST FAILED: set-up of the notice';
  end if;
  delete from private.spa_public_slots where location_id = loc;
  insert into private.spa_public_slots (location_id, on_date, item_key, party, starts)
  values (loc, today, 't:' || tr, 1, array[q - interval '15 minutes', q + interval '15 minutes', q + interval '30 minutes']);
  ts := public.spa_public_times(slug, today, 't:' || tr, 1);
  if ts is distinct from array[q + interval '15 minutes', q + interval '30 minutes'] then
    bad := bad || ('O: kept answer: ' || coalesce(ts::text, 'null'));
  end if;
  update private.spa_public_slots set starts = array[q - interval '15 minutes'] where location_id = loc;
  if public.spa_public_times(slug, today, 't:' || tr, 1) is distinct from '{}'::timestamptz[] then
    bad := bad || 'O: a day with no time left'::text;
  end if;
  update public.spa_settings set online_enabled = false where location_id = loc;
  delete from public.spa_opening_hours where location_id = loc;
  if cardinality(bad) = 0 then npass := npass + 1; end if;

  -- B: every way of booking; a guest who has just started can still be recorded
  set local role authenticated;
  s := pg_temp.try(format('select public.spa_book(%L, %L, %L, null, %L, %L, ''Guest'', null)', org, loc, tr, room, q - interval '2 hours'));
  if s <> past then bad := bad || ('B: spa_book two hours ago: ' || s); end if;
  s := pg_temp.try(format('select public.spa_book(%L, %L, %L, null, %L, %L, ''Guest'', null)', org, loc, tr, room, q - interval '30 minutes'));
  if s <> 'allowed' then bad := bad || ('B: spa_book a walk-in: ' || s); end if;
  s := pg_temp.try(format('select public.spa_book_booking(%L, %L, %L)', org, loc, jsonb_build_object('guest_name', 'Guest',
    'lines', jsonb_build_array(jsonb_build_object('treatment_id', tr, 'room_id', room, 'starts_at', q + interval '1 hour'),
                               jsonb_build_object('treatment_id', tr, 'room_id', room, 'starts_at', q - interval '1 day')))));
  if s <> past then bad := bad || ('B: one treatment of a booking yesterday: ' || s); end if;
  s := pg_temp.try(format('select public.spa_book_booking(%L, %L, %L)', org, loc, jsonb_build_object('guest_name', 'Guest',
    'lines', jsonb_build_array(jsonb_build_object('treatment_id', tr, 'room_id', room, 'starts_at', q - interval '30 minutes')))));
  if s <> 'allowed' then bad := bad || ('B: a walk-in: ' || s); end if;
  s := pg_temp.try(format('select public.spa_book_many(%L, %L, %L, %L, %L, %L)', org, loc, tr, room, q - interval '2 hours',
    '[{"guest_name":"Guest","guests":2}]'));
  if s <> past then bad := bad || ('B: several at once: ' || s); end if;
  if exists (select 1 from public.spa_bookings where organisation_id = org) then bad := bad || 'B: a refused booking was kept'::text; end if;
  if cardinality(bad) = 0 then npass := npass + 1; end if;

  -- M: not into the past, but back to where it was, and a treatment under way can change room
  b := public.spa_book(org, loc, tr, null, room, q + interval '3 hours', 'Guest', null);
  b2 := public.spa_book(org, loc, tr, null, room, q + interval '3 hours', 'Other', null);
  s := pg_temp.try(format('select public.spa_move_group(%L, %L, null, %L, %L, %L)', org, b, room, q - interval '2 hours', pg_temp.seen(b)));
  if s <> past then bad := bad || ('M: spa_move_group: ' || s); end if;
  s := pg_temp.try(format('select public.spa_move(%L, %L, null, %L, %L)', org, b, room, q - interval '2 hours'));
  if s <> past then bad := bad || ('M: spa_move: ' || s); end if;
  s := pg_temp.try(format('select public.spa_move_group(%L, %L, null, %L, %L, %L)', org, b, room, q - interval '30 minutes', pg_temp.seen(b)));
  if s <> 'allowed' then bad := bad || ('M: a guest who came early and has started: ' || s); end if;
  reset role;
  update public.spa_appointments set starts_at = q - interval '3 hours', ends_at = q - interval '2 hours' where id = b;
  set local role authenticated;
  s := pg_temp.try(format('select public.spa_move_group(%L, %L, null, %L, %L, %L)', org, b, room2, q - interval '3 hours', pg_temp.seen(b)));
  if s <> 'allowed' then bad := bad || ('M: another room at the same time: ' || s); end if;
  perform public.spa_move_group(org, b, null, room, q + interval '1 hour', pg_temp.seen(b));
  s := pg_temp.try(format('select public.spa_move_group(%L, %L, null, %L, %L, %L)', org, b, room, q - interval '3 hours', pg_temp.seen(b)));
  if s <> 'allowed' then bad := bad || ('M: Undo: ' || s); end if;
  s := pg_temp.try(format('select public.spa_move_group(%L, %L, null, %L, %L, %L)', org, b2, room, q - interval '3 hours', pg_temp.seen(b2)));
  if s <> past then bad := bad || ('M: where a different booking was: ' || s); end if;
  if cardinality(bad) = 0 then npass := npass + 1; end if;

  -- D: only the demo builder books the morning that has passed, and it does not leave the door open
  s := pg_temp.try(format('select set_config(''taventra.demo_build'', ''on'', true), public.spa_book(%L, %L, %L, null, %L, %L, ''Guest'', null)', org, loc, tr, room, q - interval '9 hours'));
  if s <> 'allowed' then bad := bad || ('D: the builder: ' || s); end if;
  reset role;
  if (select prosrc from pg_proc where oid = 'private.demo_spa(uuid, uuid, jsonb)'::regprocedure)
       !~ 'demo_build'', ''on'', true\);\s+perform private\.demo_spa_diary\([^;]+;\s+perform set_config\(''taventra\.demo_build'', '''', true\)' then
    bad := bad || 'D: demo_spa does not switch it on and off round the diary'::text;
  end if;
  if cardinality(bad) = 0 then npass := npass + 1; end if;

  -- G
  if exists (select 1 from (values ('private.spa_require_start(timestamptz)'), ('private.spa_require_move(public.spa_appointments, timestamptz)')) f(name),
               unnest(array['authenticated', 'anon']) r(role)
             where to_regprocedure(f.name) is null or has_function_privilege(r.role, to_regprocedure(f.name), 'execute'))
     or has_function_privilege('anon', 'public.spa_book_booking(uuid, uuid, jsonb)', 'execute') then
    bad := bad || 'G: a rule can be called directly'::text;
  end if;
  if cardinality(bad) = 0 then npass := npass + 1; end if;

  if cardinality(bad) > 0 then
    raise exception 'SPA PAST TIMES TEST FAILED (% of 6 passed): %', npass, array_to_string(bad, ' | ');
  end if;
  raise exception 'SPA PAST TIMES TESTS PASSED (%/6)', npass;
end
$t$;
