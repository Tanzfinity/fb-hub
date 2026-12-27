-- Taventra Hub · Notification settings (Phase A5, 17/12/2026): push per area, quiet hours,
-- urgent safety kinds always push, own row only, isolation, anon nothing.
-- Self-rolling-back. success → "NOTIFICATION SETTINGS TESTS PASSED". Development database only.
-- Time-independent: push_wanted() is called with fixed timestamps.
do $t$
declare
  ua uuid := gen_random_uuid(); ub uuid := gen_random_uuid();
  sfx text := substr(md5(random()::text), 1, 8);
  org_a uuid; org_b uuid; ma uuid; mb uuid;
  n int; ok boolean; passed int := 0; q_before bigint; q_after bigint;
  c_a text := json_build_object('sub', ua, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_b text := json_build_object('sub', ub, 'role', 'authenticated', 'aal', 'aal1')::text;
  winter_noon timestamptz := '2027-01-15 12:00:00+00';
  winter_late timestamptz := '2027-01-15 23:30:00+00';
  winter_early timestamptz := '2027-01-16 06:59:00+00';
  winter_seven timestamptz := '2027-01-16 07:00:00+00';
  summer_2230 timestamptz := '2027-07-15 21:30:00+00'; -- 22:30 in London (BST)
begin
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select x, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'nset-' || substr(x::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[ua, ub]) as x;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;

  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  select id into org_a from public.create_organisation('Settings A', 'nset-a-' || sfx, '{restaurant}', 'Site A');
  reset role;
  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  select id into org_b from public.create_organisation('Settings B', 'nset-b-' || sfx, '{restaurant}', 'Site B');
  reset role;
  -- ua is also a team member of org B (cross-tenant settings must stay apart)
  insert into public.memberships (organisation_id, user_id, role_id)
  select org_b, ua, r.id from public.roles r where r.organisation_id = org_b and r.key = 'team_member';
  select id into ma from public.memberships where organisation_id = org_a and user_id = ua;
  select id into mb from public.memberships where organisation_id = org_a and user_id = ub;

  -- N1 No settings saved: every push is wanted
  if not private.push_wanted(org_a, ua, 'shift.changed', winter_late) then
    raise exception 'NOTIFICATION SETTINGS TEST FAILED: N1 push blocked without settings';
  end if;
  passed := passed + 1;

  -- N2 A person saves their own settings; the shift reminders switch is kept
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  perform public.set_my_shift_reminders(org_a, false);
  perform public.set_my_notification_settings(org_a, array['rota', 'events'], '22:00'::time, '07:00'::time);
  select count(*) into n from public.member_notification_settings
  where organisation_id = org_a and push_off = array['events', 'rota'] and quiet_from = '22:00' and quiet_to = '07:00'
    and shift_reminders = false;
  if n <> 1 then raise exception 'NOTIFICATION SETTINGS TEST FAILED: N2 own settings not saved (%)', n; end if;
  passed := passed + 1;

  -- N3 Unknown areas, a single quiet time and equal times are refused
  ok := false;
  begin perform public.set_my_notification_settings(org_a, array['payroll'], null, null);
  exception when check_violation then ok := true; end;
  if not ok then raise exception 'NOTIFICATION SETTINGS TEST FAILED: N3 unknown area accepted'; end if;
  ok := false;
  begin perform public.set_my_notification_settings(org_a, '{}', '22:00'::time, null);
  exception when check_violation then ok := true; end;
  if not ok then raise exception 'NOTIFICATION SETTINGS TEST FAILED: N3 one quiet time accepted'; end if;
  ok := false;
  begin perform public.set_my_notification_settings(org_a, '{}', '22:00'::time, '22:00'::time);
  exception when check_violation then ok := true; end;
  if not ok then raise exception 'NOTIFICATION SETTINGS TEST FAILED: N3 equal quiet times accepted'; end if;
  passed := passed + 1;

  -- N4 Rows are written only through the function, and nobody sees another person's row
  ok := false;
  begin update public.member_notification_settings set push_off = '{}' where membership_id = ma;
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'NOTIFICATION SETTINGS TEST FAILED: N4 direct update allowed'; end if;
  reset role;
  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  select count(*) into n from public.member_notification_settings where membership_id = ma;
  if n <> 0 then raise exception 'NOTIFICATION SETTINGS TEST FAILED: N4 another person''s settings visible'; end if;
  reset role;
  passed := passed + 1;

  -- N5 An area switched off stops its push; other areas still push
  if private.push_wanted(org_a, ua, 'shift.changed', winter_noon) then
    raise exception 'NOTIFICATION SETTINGS TEST FAILED: N5 rota push not stopped';
  end if;
  if private.push_wanted(org_a, ua, 'events.task_assigned', winter_noon) then
    raise exception 'NOTIFICATION SETTINGS TEST FAILED: N5 events push not stopped';
  end if;
  if not private.push_wanted(org_a, ua, 'task.assigned', winter_noon) then
    raise exception 'NOTIFICATION SETTINGS TEST FAILED: N5 tasks push stopped';
  end if;
  passed := passed + 1;

  -- N6 Quiet hours across midnight, in London time (winter and summer)
  if private.push_wanted(org_a, ua, 'task.assigned', winter_late)
     or private.push_wanted(org_a, ua, 'task.assigned', winter_early)
     or private.push_wanted(org_a, ua, 'task.assigned', summer_2230) then
    raise exception 'NOTIFICATION SETTINGS TEST FAILED: N6 push sent in quiet hours';
  end if;
  if not private.push_wanted(org_a, ua, 'task.assigned', winter_seven) then
    raise exception 'NOTIFICATION SETTINGS TEST FAILED: N6 push stopped at 07:00';
  end if;
  passed := passed + 1;

  -- N7 Urgent safety kinds always push, even with safety off and in quiet hours
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  perform public.set_my_notification_settings(org_a, array['safety', 'maintenance'], '22:00'::time, '07:00'::time);
  reset role;
  if not (private.push_wanted(org_a, ua, 'corrective_action.created', winter_late)
          and private.push_wanted(org_a, ua, 'incident.reported_urgent', winter_late)
          and private.push_wanted(org_a, ua, 'maintenance.reported_urgent', winter_late)) then
    raise exception 'NOTIFICATION SETTINGS TEST FAILED: N7 urgent kind did not push';
  end if;
  if private.push_wanted(org_a, ua, 'incident.reported', winter_noon) then
    raise exception 'NOTIFICATION SETTINGS TEST FAILED: N7 non-urgent safety pushed with safety off';
  end if;
  passed := passed + 1;

  -- N8 Settings in one business never affect another
  if not private.push_wanted(org_b, ua, 'shift.changed', winter_late) then
    raise exception 'NOTIFICATION SETTINGS TEST FAILED: N8 business A settings applied in business B';
  end if;
  passed := passed + 1;

  -- N9 The push trigger follows the settings; the notification itself is always kept
  insert into public.push_subscriptions (user_id, endpoint, p256dh, auth)
  values (ua, 'https://push.example.test/' || sfx,
          'BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM', 'tBHItJI5svbpez7KI4CCXg');
  insert into private.app_settings (key, value) values ('functions_base_url', 'https://fn.example.test')
  on conflict (key) do nothing;
  select count(*) into q_before from net.http_request_queue;
  insert into public.notifications (organisation_id, recipient_id, kind, title) values (org_a, ua, 'maintenance.assigned', 'Off');
  select count(*) into q_after from net.http_request_queue;
  if q_after <> q_before then raise exception 'NOTIFICATION SETTINGS TEST FAILED: N9 push queued for an area switched off'; end if;
  insert into public.notifications (organisation_id, recipient_id, kind, title) values (org_a, ua, 'maintenance.reported_urgent', 'Urgent');
  select count(*) into q_after from net.http_request_queue;
  if q_after - q_before <> 1 then raise exception 'NOTIFICATION SETTINGS TEST FAILED: N9 urgent push not queued'; end if;
  select count(*) into n from public.notifications where recipient_id = ua and organisation_id = org_a and title in ('Off', 'Urgent');
  if n <> 2 then raise exception 'NOTIFICATION SETTINGS TEST FAILED: N9 in-app notification not kept'; end if;
  passed := passed + 1;

  -- N10 Anon has nothing; signed-in users cannot call the private check
  set local role anon;
  ok := false;
  begin perform public.set_my_notification_settings(org_a, '{}', null, null);
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'NOTIFICATION SETTINGS TEST FAILED: N10 anon could save settings'; end if;
  ok := false;
  begin select count(*) into n from public.member_notification_settings;
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'NOTIFICATION SETTINGS TEST FAILED: N10 anon could read settings'; end if;
  reset role;
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  ok := false;
  begin perform private.push_wanted(org_a, ua, 'task.assigned', winter_noon);
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'NOTIFICATION SETTINGS TEST FAILED: N10 push_wanted callable'; end if;
  reset role;
  passed := passed + 1;

  -- N11 nothing goes to the phone of somebody who is suspended or has left, not even an urgent one
  update public.memberships m set status = 'suspended' where m.organisation_id = org_b and m.user_id = ua;
  if private.push_wanted(org_b, ua, 'task.assigned', winter_noon) or private.push_wanted(org_b, ua, 'incident.reported_urgent', winter_noon) then
    raise exception 'NOTIFICATION SETTINGS TEST FAILED: N11 pushed to a suspended member';
  end if;
  update public.memberships m set status = 'active' where m.organisation_id = org_b and m.user_id = ua;
  if not private.push_wanted(org_b, ua, 'incident.reported_urgent', winter_noon) then
    raise exception 'NOTIFICATION SETTINGS TEST FAILED: N11 an active member got nothing';
  end if;
  passed := passed + 1;

  raise exception 'NOTIFICATION SETTINGS TESTS PASSED (%/11)', passed;
end
$t$;
