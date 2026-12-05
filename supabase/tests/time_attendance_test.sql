-- F&B Hub · Stage H2 time and attendance security tests
-- Self-rolling-back. success → "TIME TESTS PASSED". Development database only.
-- now() is fixed inside one transaction, so the test moves earlier events back in time.
do $t$
declare
  ua uuid := gen_random_uuid(); us uuid := gen_random_uuid(); ut uuid := gen_random_uuid(); ub uuid := gen_random_uuid();
  sfx text := substr(md5(random()::text), 1, 8);
  org_a uuid; org_b uuid; loc uuid; loc2 uuid; ms uuid; mt uuid; code text; kiosk text; entry uuid;
  r jsonb; n int; ok boolean; passed int := 0;
  c_a text := json_build_object('sub', ua, 'role', 'authenticated')::text;
  c_s text := json_build_object('sub', us, 'role', 'authenticated')::text;
  c_t text := json_build_object('sub', ut, 'role', 'authenticated')::text;
  c_b text := json_build_object('sub', ub, 'role', 'authenticated')::text;
begin
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select x, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'ta-' || substr(x::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[ua, us, ut, ub]) as x;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;

  -- Fixture: owner; Sam at Site A1 (QR); Tom at Site A2 (tablet); Sam has a shift that started 20 minutes ago
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  select id into org_a from public.create_organisation('TA Org A', 'ta-a-' || sfx, '{restaurant}', 'Site A1');
  reset role;
  -- Module plans: grant every available module (fixture only)
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source)
  select org_a, 'module', key, 'manual' from public.modules where status = 'available';
  -- Switch on the recommended modules that create_organisation used to switch on
  insert into public.organisation_modules (organisation_id, module_key)
  select org_a, m.key from public.modules m
  where m.status = 'available' and m.key in (
    select unnest(bt.recommended_modules) from public.business_templates bt
    join public.organisations o on o.id = org_a
    where bt.business_type = any (case when cardinality(o.business_types) = 0 then array['other'] else o.business_types end))
  order by m.sort_order
  on conflict do nothing;
  set local role authenticated;
  select id into loc from public.locations where organisation_id = org_a;
  insert into public.locations (organisation_id, name) values (org_a, 'Site A2') returning id into loc2;
  reset role;
  insert into public.memberships (organisation_id, user_id, role_id)
  select org_a, x.u, r.id from (values (us), (ut)) x(u) join public.roles r on r.organisation_id = org_a and r.key = 'team_member';
  select id into ms from public.memberships where organisation_id = org_a and user_id = us;
  select id into mt from public.memberships where organisation_id = org_a and user_id = ut;
  insert into public.employee_assignments (organisation_id, membership_id, location_id) values (org_a, ms, loc), (org_a, mt, loc2);
  insert into public.shifts (organisation_id, location_id, membership_id, starts_at, ends_at, status, published_at)
  values (org_a, loc, ms, now() - interval '20 minutes', now() + interval '6 hours', 'draft', null);
  update public.shifts set status = 'published', published_at = now() where membership_id = ms;
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  insert into public.clock_settings (location_id, organisation_id, method, latitude, longitude, radius_m)
  values (loc, org_a, 'qr', 51.5072, -0.1276, 150);
  select qr_token into code from public.clock_settings where location_id = loc;
  kiosk := public.create_kiosk_link(loc2);
  reset role;

  -- T1 Staff cannot read the QR code or settings, or change them
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  select count(*) into n from public.clock_settings where organisation_id = org_a;
  if n <> 0 then raise exception 'TIME TEST FAILED: T1 staff read clock settings'; end if;
  update public.clock_settings set radius_m = 2000 where location_id = loc;
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'TIME TEST FAILED: T1 staff changed clock settings'; end if;
  ok := false;
  begin perform public.rotate_clock_qr(loc);
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'TIME TEST FAILED: T1 staff made a new QR code'; end if;
  passed := passed + 1;

  -- T2 QR: the code is required; Sam clocks in nearby, is matched to the shift; the manager hears it was late
  ok := false;
  begin perform public.clock_action(org_a, loc, 'in', 'wrong-code', 51.5072, -0.1276, 10);
  exception when raise_exception then ok := true; end;
  if not ok then raise exception 'TIME TEST FAILED: T2 clocked in without the QR code'; end if;
  r := public.clock_action(org_a, loc, 'in', code, 51.5075, -0.1270, 10);
  if r ->> 'state' <> 'in' or (r ->> 'outside')::boolean then raise exception 'TIME TEST FAILED: T2 clock in %', r; end if;
  select id into entry from public.time_entries where membership_id = ms and clock_out_at is null and shift_id is not null and in_distance_m < 150;
  if entry is null then raise exception 'TIME TEST FAILED: T2 entry not matched or located'; end if;
  reset role;
  select count(*) into n from public.notifications where recipient_id = ua and kind = 'time.late';
  if n <> 1 then raise exception 'TIME TEST FAILED: T2 % late notices', n; end if;
  passed := passed + 1;

  -- T3 Someone from another property cannot clock in here, even with the code
  perform set_config('request.jwt.claims', c_t, true);
  set local role authenticated;
  ok := false;
  begin perform public.clock_action(org_a, loc, 'in', code, 51.5072, -0.1276, 10);
  exception when raise_exception then ok := true; end;
  if not ok then raise exception 'TIME TEST FAILED: T3 other-site staff clocked in'; end if;
  select count(*) into n from public.time_entries where organisation_id = org_a;
  if n <> 0 then raise exception 'TIME TEST FAILED: T3 colleague sees % entries', n; end if;
  passed := passed + 1;

  -- T4 Break and clock out; staff cannot change their own times
  reset role;
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  r := public.clock_action(org_a, loc, 'break_start', code, null, null, null);
  if r ->> 'state' <> 'break' then raise exception 'TIME TEST FAILED: T4 break start %', r; end if;
  reset role;
  perform set_config('fbhub.clocking', 'on', true);
  update public.time_entries set clock_in_at = now() - interval '7 hours' where id = entry;
  update public.time_breaks set started_at = now() - interval '10 minutes' where entry_id = entry;
  perform set_config('fbhub.clocking', 'off', true);
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  perform public.clock_action(org_a, loc, 'break_end', code, null, null, null);
  r := public.clock_action(org_a, loc, 'out', code, 51.5072, -0.1276, 10);
  if r ->> 'state' <> 'out' then raise exception 'TIME TEST FAILED: T4 clock out %', r; end if;
  update public.time_entries set clock_in_at = clock_in_at + interval '1 hour' where id = entry;
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'TIME TEST FAILED: T4 staff changed their own time'; end if;
  reset role;
  select count(*) into n from public.notifications where recipient_id = ua and kind = 'time.missed_break';
  if n <> 1 then raise exception 'TIME TEST FAILED: T4 % missed-break notices', n; end if;
  passed := passed + 1;

  -- T5 Clocking in far away is recorded and flagged to the manager
  reset role;
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  r := public.clock_action(org_a, loc, 'in', code, 52.4862, -1.8904, 20); -- Birmingham
  if not (r ->> 'outside')::boolean then raise exception 'TIME TEST FAILED: T5 not flagged %', r; end if;
  reset role;
  select count(*) into n from public.notifications where recipient_id = ua and kind = 'time.outside';
  if n <> 1 then raise exception 'TIME TEST FAILED: T5 % outside notices', n; end if;
  delete from public.time_entries where membership_id = ms and clock_out_at is null;
  passed := passed + 1;

  -- T6 Tablet: needs the link and the person's PIN; wrong PINs lock after five tries
  perform set_config('request.jwt.claims', c_t, true);
  set local role authenticated;
  perform public.set_clock_pin(org_a, '2580');
  ok := false;
  begin perform public.set_clock_pin(org_a, '1111');
  exception when raise_exception then ok := true; end;
  if not ok then raise exception 'TIME TEST FAILED: T6 weak PIN accepted'; end if;
  reset role;
  perform set_config('request.jwt.claims', '', true);
  set local role anon;
  r := public.kiosk_info(kiosk);
  if r is null or jsonb_array_length(r -> 'people') <> 1 or r -> 'people' -> 0 ->> 'membership_id' <> mt::text then
    raise exception 'TIME TEST FAILED: T6 kiosk people %', r;
  end if;
  if public.kiosk_info('not-a-token') is not null then raise exception 'TIME TEST FAILED: T6 bad link accepted'; end if;
  r := public.kiosk_clock(kiosk, mt, '0000', 'in', null, null, null);
  if r ->> 'error' <> 'wrong_pin' then raise exception 'TIME TEST FAILED: T6 wrong PIN accepted %', r; end if;
  r := public.kiosk_clock(kiosk, mt, '2580', 'in', null, null, null);
  if r ->> 'state' <> 'in' then raise exception 'TIME TEST FAILED: T6 kiosk clock in %', r; end if;
  for i in 1..5 loop perform public.kiosk_clock(kiosk, mt, '9999', 'out', null, null, null); end loop;
  ok := false;
  begin perform public.kiosk_clock(kiosk, mt, '2580', 'out', null, null, null);
  exception when raise_exception then ok := true; end;
  if not ok then raise exception 'TIME TEST FAILED: T6 no lockout after five wrong PINs'; end if;
  ok := false;
  begin perform public.kiosk_clock(kiosk, ms, '2580', 'in', null, null, null);
  exception when raise_exception then ok := true; end;
  if not ok then raise exception 'TIME TEST FAILED: T6 someone from another property clocked in on the tablet'; end if;
  reset role;
  passed := passed + 1;

  -- T7 The anonymous tablet reads nothing directly
  set local role anon;
  ok := false;
  begin select count(*) into n from public.time_entries;
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'TIME TEST FAILED: T7 anon read time entries'; end if;
  ok := false;
  begin perform public.clock_action(org_a, loc, 'in', code, null, null, null);
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'TIME TEST FAILED: T7 anon used the QR clock'; end if;
  reset role;
  passed := passed + 1;

  -- T8 The manager corrects (originals kept) and approves; approved entries are final
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  update public.time_entries set clock_in_at = now() - interval '6 hours', manager_note = 'Started early' where id = entry;
  select count(*) into n from public.time_entries where id = entry and original_clock_in_at is not null and edited_by = ua;
  if n <> 1 then raise exception 'TIME TEST FAILED: T8 original not kept'; end if;
  update public.time_entries set status = 'approved' where id = entry;
  select count(*) into n from public.time_entries where id = entry and approved_by = ua;
  if n <> 1 then raise exception 'TIME TEST FAILED: T8 not approved'; end if;
  ok := false;
  begin update public.time_entries set clock_out_at = clock_out_at + interval '1 hour' where id = entry;
  exception when raise_exception then ok := true; end;
  if not ok then raise exception 'TIME TEST FAILED: T8 approved entry changed'; end if;
  passed := passed + 1;

  -- T9 Another organisation sees and changes nothing
  reset role;
  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  select id into org_b from public.create_organisation('TA Org B', 'ta-b-' || sfx, '{restaurant}', 'Site B1');
  reset role;
  -- Module plans: grant every available module (fixture only)
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source)
  select org_b, 'module', key, 'manual' from public.modules where status = 'available';
  -- Switch on the recommended modules that create_organisation used to switch on
  insert into public.organisation_modules (organisation_id, module_key)
  select org_b, m.key from public.modules m
  where m.status = 'available' and m.key in (
    select unnest(bt.recommended_modules) from public.business_templates bt
    join public.organisations o on o.id = org_b
    where bt.business_type = any (case when cardinality(o.business_types) = 0 then array['other'] else o.business_types end))
  order by m.sort_order
  on conflict do nothing;
  set local role authenticated;
  select (select count(*) from public.time_entries where organisation_id = org_a)
       + (select count(*) from public.time_breaks where organisation_id = org_a)
       + (select count(*) from public.clock_settings where organisation_id = org_a) into n;
  if n <> 0 then raise exception 'TIME TEST FAILED: T9 B sees % rows of A', n; end if;
  ok := false;
  begin perform public.rotate_clock_qr(loc);
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'TIME TEST FAILED: T9 B made A''s QR code'; end if;
  ok := false;
  begin perform public.clock_action(org_a, loc, 'in', code, null, null, null);
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'TIME TEST FAILED: T9 B clocked in at A'; end if;
  if public.clock_resolve_qr(code) is not null then raise exception 'TIME TEST FAILED: T9 B resolved A''s QR code'; end if;
  passed := passed + 1;

  reset role;
  raise exception 'TIME TESTS PASSED: % of 9 checks (all changes rolled back)', passed;
end $t$;
