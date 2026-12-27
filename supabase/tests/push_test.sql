-- F&B Hub · Push notification security tests (02/12/2026)
-- Self-rolling-back. success → "PUSH TESTS PASSED". Development database only.
do $t$
declare
  ua uuid := gen_random_uuid(); ub uuid := gen_random_uuid(); anon_u uuid := gen_random_uuid();
  sfx text := substr(md5(random()::text), 1, 8);
  ep text := 'https://fcm.googleapis.com/fcm/send/' || sfx;
  k1 text := 'BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM';
  k2 text := 'tBHItJI5svbpez7KI4CCXg';
  n int; ok boolean; bad text; q_before bigint; q_after bigint; org uuid;
  passed int := 0;
begin
  insert into auth.users (id, instance_id, aud, role, email, is_anonymous, created_at, updated_at) values
    (ua, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'pa-'||sfx||'@example.test', false, now(), now()),
    (ub, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'pb-'||sfx||'@example.test', false, now(), now()),
    (anon_u, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', null, true, now(), now());

  -- P1 A person registers a device and sees only their own; direct inserts are refused
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform public.save_push_subscription(ep, k1, k2, 'Test browser');
  select count(*) into n from public.push_subscriptions;
  if n <> 1 then raise exception 'PUSH TEST FAILED: P1 own device not visible (%)', n; end if;
  ok := false;
  begin
    insert into public.push_subscriptions (endpoint, p256dh, auth) values (ep || '/x', k1, k2);
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'PUSH TEST FAILED: P1 direct insert allowed'; end if;
  passed := passed + 1;

  -- P2 Someone else cannot see or delete it; using the same device moves it to them
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ub, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from public.push_subscriptions;
  if n <> 0 then raise exception 'PUSH TEST FAILED: P2 sees another person''s device'; end if;
  delete from public.push_subscriptions where endpoint = ep;
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'PUSH TEST FAILED: P2 deleted another person''s device'; end if;
  perform public.save_push_subscription(ep, k1, k2, null);
  reset role;
  select count(*) into n from public.push_subscriptions where endpoint = ep and user_id = ub;
  if n <> 1 then raise exception 'PUSH TEST FAILED: P2 shared device did not move'; end if;
  passed := passed + 1;

  -- P3 Demo (anonymous) visitors cannot register; bad keys are rejected
  perform set_config('request.jwt.claims', json_build_object('sub', anon_u, 'role', 'authenticated', 'is_anonymous', true)::text, true);
  set local role authenticated;
  ok := false;
  begin perform public.save_push_subscription(ep || '/anon', k1, k2, null);
  exception when raise_exception then ok := true; end;
  if not ok then raise exception 'PUSH TEST FAILED: P3 anonymous registered'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true);
  set local role authenticated;
  ok := false;
  begin perform public.save_push_subscription('http://insecure.example.test/x', k1, k2, null);
  exception when check_violation or raise_exception then ok := true; end;
  if not ok then raise exception 'PUSH TEST FAILED: P3 non-https endpoint accepted'; end if;
  passed := passed + 1;

  -- P4 A notification for someone with a device queues one call; without a device, none
  reset role;
  select id into org from public.organisations limit 1;
  -- only people who work there get one
  insert into public.memberships (organisation_id, user_id, role_id) select org, u, (select r.id from public.roles r where r.organisation_id = org order by r.key limit 1) from unnest(array[ua, ub]) u on conflict do nothing;
  select count(*) into q_before from net.http_request_queue;
  insert into public.notifications (organisation_id, recipient_id, kind, title) values (org, ub, 'test.push', 'Test');
  insert into public.notifications (organisation_id, recipient_id, kind, title) values (org, ua, 'test.push', 'Test');
  select count(*) into q_after from net.http_request_queue;
  if q_after - q_before <> 1 then raise exception 'PUSH TEST FAILED: P4 queued % calls', q_after - q_before; end if;
  passed := passed + 1;

  -- P5 Signed-in users cannot mark notifications as pushed
  perform set_config('request.jwt.claims', json_build_object('sub', ub, 'role', 'authenticated')::text, true);
  set local role authenticated;
  ok := false;
  begin update public.notifications set pushed_at = now() where recipient_id = ub;
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'PUSH TEST FAILED: P5 user set pushed_at'; end if;
  passed := passed + 1;

  -- P6 Only the browsers' own push services are accepted; look-alike addresses are not. Devices
  -- registered earlier, whatever their address, stay.
  reset role;
  insert into public.push_subscriptions (user_id, endpoint, p256dh, auth) values (ua, 'https://older.example.test/' || sfx, k1, k2);
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform public.save_push_subscription('https://updates.push.services.mozilla.com/wpush/v2/' || sfx, k1, k2, null);
  perform public.save_push_subscription('https://web.push.apple.com/' || sfx, k1, k2, null);
  perform public.save_push_subscription('https://wns2-db5p.notify.windows.com/w/?token=' || sfx, k1, k2, null);
  foreach bad in array array['https://push.example.test/', 'https://fcm.googleapis.com.evil.test/', 'https://evilfcm.googleapis.com/',
    'https://fcm.googleapis.com@evil.test/', 'https://evil.test/https://fcm.googleapis.com/', 'https://evil.test\@fcm.googleapis.com/',
    'https://evilpush.apple.com/', 'https://fcm.googleapis.com:8443/', 'https://127.0.0.1/', 'https://evil.test#.push.apple.com/',
    E'https://evil.test\nhttps://fcm.googleapis.com/'] loop
    ok := false;
    begin perform public.save_push_subscription(bad || sfx, k1, k2, null);
    exception when raise_exception then ok := true; end;
    if not ok then raise exception 'PUSH TEST FAILED: P6 accepted %', bad; end if;
  end loop;
  select count(*) into n from public.push_subscriptions;
  if n <> 4 then raise exception 'PUSH TEST FAILED: P6 % devices instead of 4', n; end if;
  passed := passed + 1;

  reset role;
  raise exception 'PUSH TESTS PASSED: % of 6 checks (all changes rolled back)', passed;
end $t$;
