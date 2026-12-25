-- Taventra Hub · Clock-in tablet: system-issued PINs and clock photos
-- Self-rolling-back. success → "CLOCK PIN TESTS PASSED (n/n)". Development database only.
do $t$
declare
  ua uuid := gen_random_uuid(); us uuid := gen_random_uuid(); uc uuid := gen_random_uuid(); ub uuid := gen_random_uuid();
  sfx text := substr(md5(random()::text), 1, 8);
  org_a uuid; org_b uuid; loc uuid; ms uuid; mc uuid; ma uuid; kiosk text;
  pin_s text; pin_c text; pin_new text; ticket text; photo uuid; v_path text;
  r jsonb; stale public.clock_settings; n int; ok boolean; passed int := 0; extra uuid[];
  c_a text := json_build_object('sub', ua, 'role', 'authenticated')::text;
  c_s text := json_build_object('sub', us, 'role', 'authenticated')::text;
  c_c text := json_build_object('sub', uc, 'role', 'authenticated')::text;
  c_b text := json_build_object('sub', ub, 'role', 'authenticated')::text;
begin
  -- 30 extra people prove PINs stay unique inside one business
  extra := array(select gen_random_uuid() from generate_series(1, 30));
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select x, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'cp-' || substr(x::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[ua, us, uc, ub] || extra) as x;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;

  -- Fixture: owner A; Sam and Cara (team members) at Site A1, which uses the tablet; owner B elsewhere
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  select id into org_a from public.create_organisation('CP Org A', 'cp-a-' || sfx, '{restaurant}', 'Site A1');
  reset role;
  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  select id into org_b from public.create_organisation('CP Org B', 'cp-b-' || sfx, '{restaurant}', 'Site B1');
  reset role;
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source)
  select o, 'module', m.key, 'manual' from unnest(array[org_a, org_b]) o cross join public.modules m where m.status = 'available';
  insert into public.organisation_modules (organisation_id, module_key)
  select o, m.key from unnest(array[org_a, org_b]) o cross join public.modules m
  where m.key in ('rota', 'time_attendance') order by m.sort_order
  on conflict do nothing;
  select id into loc from public.locations where organisation_id = org_a;
  insert into public.memberships (organisation_id, user_id, role_id)
  select org_a, x.u, r.id from unnest(array[us, uc] || extra) x(u)
  join public.roles r on r.organisation_id = org_a and r.key = 'team_member';
  select id into ms from public.memberships where organisation_id = org_a and user_id = us;
  select id into mc from public.memberships where organisation_id = org_a and user_id = uc;
  select id into ma from public.memberships where organisation_id = org_a and user_id = ua;
  insert into public.employee_assignments (organisation_id, membership_id, location_id) values (org_a, ms, loc), (org_a, mc, loc);
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  kiosk := public.create_kiosk_link(loc);
  reset role;

  -- T1 Every active person gets a 4-digit PIN at once; unique in the business; never an easy one
  select count(*) into n from public.clock_pins where organisation_id = org_a;
  if n <> 33 then raise exception 'CLOCK PIN TEST FAILED: T1 % PINs for 33 people', n; end if;
  select count(distinct pin_lookup) into n from public.clock_pins where organisation_id = org_a;
  if n <> 33 then raise exception 'CLOCK PIN TEST FAILED: T1 only % different PINs', n; end if;
  if not (private.clock_pin_is_weak('1111') and private.clock_pin_is_weak('1234') and private.clock_pin_is_weak('0123')
          and private.clock_pin_is_weak('9876') and private.clock_pin_is_weak('3210') and not private.clock_pin_is_weak('2580')) then
    raise exception 'CLOCK PIN TEST FAILED: T1 weak PIN rules';
  end if;
  select count(*) into n from public.clock_pins c
  where c.organisation_id = org_a and private.clock_pin_is_weak(extensions.pgp_sym_decrypt(c.pin_enc, private.clock_pin_key()));
  if n <> 0 then raise exception 'CLOCK PIN TEST FAILED: T1 % weak PINs issued', n; end if;
  ok := false;
  begin
    insert into public.clock_pins (membership_id, organisation_id, pin_lookup, pin_enc)
    select mc, org_a, pin_lookup, pin_enc from public.clock_pins where membership_id = ms;
  exception when unique_violation then ok := true; end;
  if not ok then raise exception 'CLOCK PIN TEST FAILED: T1 a duplicate PIN was stored'; end if;
  passed := passed + 1;

  -- T2 People see their own PIN; staff cannot see a colleague's; nobody reads the table
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  pin_s := public.my_clock_pin(org_a);
  if pin_s !~ '^\d{4}$' then raise exception 'CLOCK PIN TEST FAILED: T2 own PIN %', pin_s; end if;
  ok := false;
  begin perform public.reveal_clock_pin(mc);
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'CLOCK PIN TEST FAILED: T2 staff saw a colleague''s PIN'; end if;
  ok := false;
  begin perform public.issue_clock_pin(mc);
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'CLOCK PIN TEST FAILED: T2 staff issued a colleague''s PIN'; end if;
  ok := false;
  begin select count(*) into n from public.clock_pins;
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'CLOCK PIN TEST FAILED: T2 staff read clock_pins'; end if;
  reset role;
  passed := passed + 1;

  -- T3 The manager sees and re-issues a PIN; each is written to the audit log
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  if public.reveal_clock_pin(ms) <> pin_s then raise exception 'CLOCK PIN TEST FAILED: T3 manager saw a different PIN'; end if;
  pin_new := public.issue_clock_pin(ms);
  reset role;
  select count(*) into n from public.audit_logs
  where organisation_id = org_a and entity_type = 'clock_pin' and entity_id = ms and action = 'event' and actor_id = ua;
  if n <> 2 then raise exception 'CLOCK PIN TEST FAILED: T3 % audit rows', n; end if;
  if exists (select 1 from public.audit_logs where entity_type = 'clock_pin' and changes::text like '%' || pin_new || '%') then
    raise exception 'CLOCK PIN TEST FAILED: T3 the PIN itself was written to the audit log';
  end if;
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  if public.my_clock_pin(org_a) <> pin_new then raise exception 'CLOCK PIN TEST FAILED: T3 new PIN not in force'; end if;
  pin_s := pin_new;
  reset role;
  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  ok := false;
  begin perform public.reveal_clock_pin(ms);
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'CLOCK PIN TEST FAILED: T3 another business saw the PIN'; end if;
  reset role;
  passed := passed + 1;

  -- T4 The tablet knows a person only after their PIN; a good PIN clears the wrong count
  perform set_config('request.jwt.claims', '', true);
  set local role anon;
  r := public.kiosk_identify(kiosk, '9999');
  if r ->> 'error' <> 'wrong_pin' then raise exception 'CLOCK PIN TEST FAILED: T4 weak PIN recognised %', r; end if;
  r := public.kiosk_identify(kiosk, pin_s);
  if r ->> 'state' <> 'out' or r ->> 'name' is null or r ? 'membership_id' then
    raise exception 'CLOCK PIN TEST FAILED: T4 identify %', r;
  end if;
  r := public.kiosk_identify('not-a-token', pin_s);
  if r ->> 'error' <> 'no_kiosk' then raise exception 'CLOCK PIN TEST FAILED: T4 bad link %', r; end if;
  reset role;
  select kiosk_failed into n from public.clock_settings where location_id = loc;
  if n <> 0 then raise exception 'CLOCK PIN TEST FAILED: T4 wrong count not cleared (%)', n; end if;
  passed := passed + 1;

  -- T5 After five wrong PINs the tablet pauses for two minutes, then works again
  set local role anon;
  for i in 1..5 loop r := public.kiosk_identify(kiosk, '9999'); end loop;
  r := public.kiosk_identify(kiosk, pin_s);
  if r ->> 'error' <> 'locked' or (r ->> 'retry_in')::int not between 100 and 120 then
    raise exception 'CLOCK PIN TEST FAILED: T5 not paused %', r;
  end if;
  reset role;
  update public.clock_settings set kiosk_locked_until = now() - interval '1 second' where location_id = loc;
  set local role anon;
  r := public.kiosk_identify(kiosk, pin_s);
  if r ->> 'state' <> 'out' then raise exception 'CLOCK PIN TEST FAILED: T5 still paused %', r; end if;
  reset role;
  passed := passed + 1;

  -- T6 Each clock event makes a photo record with a one-time ticket, or a "no photo" mark
  set local role anon;
  r := public.kiosk_clock(kiosk, pin_s, 'in', null, null, null, null);
  if r ->> 'state' <> 'in' or r ->> 'photo_ticket' is null then raise exception 'CLOCK PIN TEST FAILED: T6 clock in %', r; end if;
  ticket := r ->> 'photo_ticket';
  r := public.kiosk_clock(kiosk, pin_s, 'break_start', null, null, null, 'camera_unavailable');
  if r ->> 'state' <> 'break' or r ? 'photo_ticket' then raise exception 'CLOCK PIN TEST FAILED: T6 no-photo break %', r; end if;
  r := public.kiosk_clock(kiosk, pin_s, 'break_start', null, null, null, 'nonsense');
  if r ->> 'error' <> 'bad_request' then raise exception 'CLOCK PIN TEST FAILED: T6 odd reason accepted %', r; end if;
  reset role;
  select count(*) into n from public.clock_photos p join public.time_entries e on e.id = p.entry_id
  where p.membership_id = ms and e.membership_id = ms
    and ((p.kind = 'in' and p.ticket_hash is not null and p.no_photo_reason is null)
      or (p.kind = 'break_start' and p.ticket_hash is null and p.no_photo_reason = 'camera_unavailable'));
  if n <> 2 then raise exception 'CLOCK PIN TEST FAILED: T6 % photo records', n; end if;
  passed := passed + 1;

  -- T7 Only the server (service role) can use a ticket, once, within two minutes
  set local role anon;
  ok := false;
  begin perform public.clock_photo_claim(ticket);
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'CLOCK PIN TEST FAILED: T7 tablet claimed a ticket itself'; end if;
  reset role;
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  ok := false;
  begin perform public.clock_photo_claim(ticket);
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'CLOCK PIN TEST FAILED: T7 a signed-in person claimed a ticket'; end if;
  reset role;
  set local role service_role;
  r := public.clock_photo_claim(ticket);
  photo := (r ->> 'id')::uuid;
  v_path := r ->> 'path';
  if v_path <> org_a || '/' || ms || '/' || photo || '.jpg' then raise exception 'CLOCK PIN TEST FAILED: T7 claim %', r; end if;
  if public.clock_photo_claim(ticket) is not null then raise exception 'CLOCK PIN TEST FAILED: T7 ticket used twice'; end if;
  perform public.clock_photo_stored(photo);
  reset role;
  if (select path from public.clock_photos where id = photo) <> v_path then raise exception 'CLOCK PIN TEST FAILED: T7 path not saved'; end if;
  -- now() is fixed inside one transaction: move the break start back
  update public.time_breaks set started_at = now() - interval '10 minutes'
  where entry_id in (select id from public.time_entries where membership_id = ms);
  set local role anon;
  r := public.kiosk_clock(kiosk, pin_s, 'break_end', null, null, null, null);
  reset role;
  update public.clock_photos set ticket_expires_at = now() - interval '1 second'
  where membership_id = ms and kind = 'break_end';
  set local role service_role;
  if public.clock_photo_claim(r ->> 'photo_ticket') is not null then raise exception 'CLOCK PIN TEST FAILED: T7 old ticket used'; end if;
  reset role;
  passed := passed + 1;

  -- T8 Photo records: the person and their managers see them; colleagues and other businesses do not
  insert into storage.objects (bucket_id, name) values ('clock-photos', v_path);
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  select count(*) into n from public.clock_photos where membership_id = ms;
  if n <> 3 then raise exception 'CLOCK PIN TEST FAILED: T8 person sees % records', n; end if;
  select count(*) into n from storage.objects where bucket_id = 'clock-photos' and name = v_path;
  if n <> 1 then raise exception 'CLOCK PIN TEST FAILED: T8 person cannot open their photo'; end if;
  ok := false;
  begin select count(*) into n from public.clock_photos where ticket_hash is not null;
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'CLOCK PIN TEST FAILED: T8 ticket hashes readable'; end if;
  ok := false;
  begin insert into public.clock_photos (organisation_id, location_id, membership_id, kind) values (org_a, loc, ms, 'in');
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'CLOCK PIN TEST FAILED: T8 person wrote a photo record'; end if;
  perform set_config('request.jwt.claims', c_c, true);
  select count(*) into n from public.clock_photos where membership_id = ms;
  if n <> 0 then raise exception 'CLOCK PIN TEST FAILED: T8 colleague sees % records', n; end if;
  select count(*) into n from storage.objects where bucket_id = 'clock-photos';
  if n <> 0 then raise exception 'CLOCK PIN TEST FAILED: T8 colleague opens the photo'; end if;
  perform set_config('request.jwt.claims', c_a, true);
  select count(*) into n from public.clock_photos where membership_id = ms;
  if n <> 3 then raise exception 'CLOCK PIN TEST FAILED: T8 manager sees % records', n; end if;
  select count(*) into n from storage.objects where bucket_id = 'clock-photos' and name = v_path;
  if n <> 1 then raise exception 'CLOCK PIN TEST FAILED: T8 manager cannot open the photo'; end if;
  perform set_config('request.jwt.claims', c_b, true);
  select count(*) into n from public.clock_photos;
  if n <> 0 then raise exception 'CLOCK PIN TEST FAILED: T8 another business sees % records', n; end if;
  select count(*) into n from storage.objects where bucket_id = 'clock-photos';
  if n <> 0 then raise exception 'CLOCK PIN TEST FAILED: T8 another business opens the photo'; end if;
  reset role;
  passed := passed + 1;

  -- T9 Photos older than 60 days are listed for deletion and then marked deleted (service role only)
  update public.clock_photos set taken_at = now() - interval '61 days' where id = photo;
  set local role authenticated;
  ok := false;
  begin perform public.clock_photos_expired(100);
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'CLOCK PIN TEST FAILED: T9 a signed-in person listed expired photos'; end if;
  reset role;
  set local role service_role;
  select count(*) into n from public.clock_photos_expired(100) x where x.id = photo and x.path = v_path;
  if n <> 1 then raise exception 'CLOCK PIN TEST FAILED: T9 old photo not listed'; end if;
  perform public.clock_photos_mark_purged(array[photo]);
  select count(*) into n from public.clock_photos_expired(100) x where x.id = photo;
  if n <> 0 then raise exception 'CLOCK PIN TEST FAILED: T9 purged photo listed again'; end if;
  reset role;
  if (select path is null and purged_at is not null from public.clock_photos where id = photo) is not true then
    raise exception 'CLOCK PIN TEST FAILED: T9 not marked deleted';
  end if;
  passed := passed + 1;

  -- T10 Attempts sent at the same moment cannot get past the pause. A parallel attempt has read the
  -- tablet's settings before the fifth wrong PIN is saved; that old copy is passed in here.
  update public.clock_settings set kiosk_failed = 0, kiosk_locked_until = null where location_id = loc;
  select * into stale from public.clock_settings where location_id = loc;
  set local role anon;
  for i in 1..5 loop r := public.kiosk_identify(kiosk, '9999'); end loop;
  reset role;
  if r ->> 'error' <> 'locked' then raise exception 'CLOCK PIN TEST FAILED: T10 not paused after five %', r; end if;
  r := private.kiosk_member(stale, pin_s);
  if r ->> 'error' is distinct from 'locked' then
    raise exception 'CLOCK PIN TEST FAILED: T10 a parallel attempt got past the pause %', r - 'membership_id';
  end if;
  r := private.kiosk_member(stale, '9999');
  select kiosk_failed into n from public.clock_settings where location_id = loc;
  if r ->> 'error' <> 'locked' or n <> 0 then
    raise exception 'CLOCK PIN TEST FAILED: T10 a parallel wrong PIN was still tried (% counted)', n;
  end if;
  -- The pause never grows: attempts made during it do not extend it, so nobody can hold a tablet shut with one burst
  if (select kiosk_locked_until from public.clock_settings where location_id = loc) <> now() + interval '2 minutes' then
    raise exception 'CLOCK PIN TEST FAILED: T10 the pause was extended';
  end if;
  passed := passed + 1;

  -- T11 A correct PIN does not hide wrong ones (security check 25/12/2026): somebody who knows one
  -- PIN cannot try others without end by entering their own in between. Ten wrong in 15 minutes pause.
  update public.clock_settings set kiosk_failed = 0, kiosk_locked_until = null where location_id = loc;
  update public.clock_settings set kiosk_recent_failed = 0, kiosk_recent_since = null, kiosk_pauses = 0 where location_id = loc;
  n := 0;
  set local role anon;
  for i in 1..40 loop
    if i % 4 = 0 then r := public.kiosk_identify(kiosk, pin_s); else r := public.kiosk_identify(kiosk, '9999'); n := n + 1; end if;
    exit when r ->> 'error' = 'locked';
  end loop;
  reset role;
  if r ->> 'error' <> 'locked' or n <> 10 or (r ->> 'retry_in')::int <> 120 then
    raise exception 'CLOCK PIN TEST FAILED: T11 % wrong PINs tried between correct ones, last reply %', n, r - 'membership_id'; end if;
  -- Pauses soon after one another last longer, up to 15 minutes and never more.
  for i in 1..3 loop
    update public.clock_settings set kiosk_locked_until = now() - interval '1 second' where location_id = loc;
    set local role anon;
    if public.kiosk_identify(kiosk, pin_s) ? 'error' then raise exception 'CLOCK PIN TEST FAILED: T11 a pause outlasted its time'; end if;
    for n in 1..5 loop r := public.kiosk_identify(kiosk, '9999'); end loop;
    reset role;
    if r ->> 'error' <> 'locked' or (r ->> 'retry_in')::int <> (array[300, 900, 900])[i] then
      raise exception 'CLOCK PIN TEST FAILED: T11 pause % should be % seconds: %', i + 1, (array[300, 900, 900])[i], r; end if;
  end loop;
  -- An hour without a pause, and the next one is short again.
  update public.clock_settings set kiosk_locked_until = now() - interval '61 minutes' where location_id = loc;
  set local role anon;
  for n in 1..5 loop r := public.kiosk_identify(kiosk, '9999'); end loop;
  reset role;
  if (r ->> 'retry_in')::int <> 120 then raise exception 'CLOCK PIN TEST FAILED: T11 long pause an hour later %', r; end if;
  -- Nine slips in 15 minutes at a busy shift change do not pause, and old ones are forgotten.
  update public.clock_settings set kiosk_locked_until = null, kiosk_failed = 0, kiosk_recent_failed = 9,
    kiosk_recent_since = now() - interval '15 minutes' where location_id = loc;
  set local role anon;
  r := public.kiosk_identify(kiosk, '9999');
  reset role;
  if r ->> 'error' <> 'wrong_pin' then raise exception 'CLOCK PIN TEST FAILED: T11 old slips were counted %', r; end if;
  passed := passed + 1;

  raise exception 'CLOCK PIN TESTS PASSED (% of 11 checks; all changes rolled back)', passed;
end $t$;
