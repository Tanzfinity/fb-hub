-- Taventra Hub · Holiday and unavailability requests v2 (stream L, 10/12/2026).
-- Staff request full/part-day leave and one-off or weekly unavailability through functions;
-- withdraw, clarification and decisions; request history (events) with internal notes kept
-- from the requester; overlap refusal; department-targeted notifications; isolation.
-- Self-rolling-back. success → "LEAVE REQUESTS V2 TESTS PASSED (n/n)". Development database only.
do $t$
declare
  ua uuid := gen_random_uuid();  -- owner org A (all locations)
  uk uuid := gen_random_uuid();  -- kitchen department manager
  ur uuid := gen_random_uuid();  -- restaurant department manager
  us uuid := gen_random_uuid();  -- kitchen staff
  ut uuid := gen_random_uuid();  -- restaurant staff
  ub uuid := gen_random_uuid();  -- owner org B
  sfx text := substr(md5(random()::text), 1, 8);
  org_a uuid; org_b uuid; loc uuid; dk uuid; dr uuid;
  ma uuid; mk uuid; mr uuid; ms uuid; mt uuid;
  t_hol uuid; t_noshow uuid; t_auto uuid;
  lv uuid; lv2 uuid; lv3 uuid; av uuid; av2 uuid; n int; n2 int; ok boolean; passed int := 0; s text;
  d date := current_date + 40;
  c_a text := json_build_object('sub', ua, 'role', 'authenticated')::text;
  c_k text := json_build_object('sub', uk, 'role', 'authenticated')::text;
  c_r text := json_build_object('sub', ur, 'role', 'authenticated')::text;
  c_s text := json_build_object('sub', us, 'role', 'authenticated')::text;
  c_t text := json_build_object('sub', ut, 'role', 'authenticated')::text;
  c_b text := json_build_object('sub', ub, 'role', 'authenticated')::text;
begin
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select x, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'lr-' || substr(x::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[ua, uk, ur, us, ut, ub]) as x;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;

  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  select id into org_a from public.create_organisation('LR Org A', 'lr-a-' || sfx, '{restaurant}', 'Site A');
  select id into loc from public.locations where organisation_id = org_a;
  reset role;
  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  select id into org_b from public.create_organisation('LR Org B', 'lr-b-' || sfx, '{restaurant}', 'Site B');
  reset role;
  -- Module plans: grant every available module and switch rota on (fixture only)
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source)
  select o, 'module', m.key, 'manual' from unnest(array[org_a, org_b]) o cross join public.modules m
  where m.status = 'available';
  insert into public.organisation_modules (organisation_id, module_key)
  select o, m from unnest(array[org_a, org_b]) o cross join unnest(array['staff', 'rota']) with ordinality m(m, i)
  order by i
  on conflict do nothing;

  insert into public.departments (organisation_id, location_id, name, kind)
  values (org_a, loc, 'Kitchen', 'kitchen') returning id into dk;
  insert into public.departments (organisation_id, location_id, name, kind)
  values (org_a, loc, 'Restaurant', 'foh') returning id into dr;
  insert into public.memberships (organisation_id, user_id, role_id)
  select org_a, x.u, r.id
  from (values (uk, 'department_manager'), (ur, 'department_manager'), (us, 'team_member'), (ut, 'team_member')) x(u, k)
  join public.roles r on r.organisation_id = org_a and r.key = x.k;
  select id into ma from public.memberships where organisation_id = org_a and user_id = ua;
  select id into mk from public.memberships where organisation_id = org_a and user_id = uk;
  select id into mr from public.memberships where organisation_id = org_a and user_id = ur;
  select id into ms from public.memberships where organisation_id = org_a and user_id = us;
  select id into mt from public.memberships where organisation_id = org_a and user_id = ut;
  insert into public.employee_assignments (organisation_id, membership_id, location_id, department_id)
  values (org_a, mk, loc, dk), (org_a, mr, loc, dr), (org_a, ms, loc, dk), (org_a, mt, loc, dr);
  select id into t_hol from public.leave_types where organisation_id = org_a and system_key = 'holiday';
  select id into t_noshow from public.leave_types where organisation_id = org_a and system_key = 'no_show';
  insert into public.leave_types (organisation_id, name, needs_approval, staff_can_request)
  values (org_a, 'Lieu day', false, true) returning id into t_auto;

  -- V1 Managers for a request are the active rota managers who can manage the person:
  --    the kitchen manager and the owner for kitchen staff, never the restaurant manager
  select count(*) filter (where membership_id = mk), count(*) filter (where membership_id in (mr, ms))
    into n, n2 from private.leave_request_managers(org_a, ms);
  if n <> 1 or n2 <> 0
     or not exists (select 1 from private.leave_request_managers(org_a, ms) where membership_id = ma) then
    raise exception 'LEAVE REQUESTS V2 TEST FAILED: V1 managers for kitchen staff (% kitchen, % wrong)', n, n2;
  end if;
  passed := passed + 1;

  -- V2 Staff request full-day and part-day leave through request_leave; the history starts
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  lv := public.request_leave(org_a, t_hol, d, d + 2, null, null, 'Family wedding');
  lv2 := public.request_leave(org_a, t_hol, d + 10, d + 10, '09:00', '13:00', null);
  select count(*) into n from public.leave_requests
    where id = lv and membership_id = ms and status = 'pending' and start_time is null;
  select count(*) into n2 from public.leave_requests
    where id = lv2 and status = 'pending' and start_time = '09:00' and end_time = '13:00';
  if n <> 1 or n2 <> 1 then raise exception 'LEAVE REQUESTS V2 TEST FAILED: V2 full/part-day request (%/%)', n, n2; end if;
  select count(*) into n from public.leave_request_events
    where request_id = lv and request_kind = 'leave' and event = 'submitted' and actor_membership_id = ms;
  if n <> 1 then raise exception 'LEAVE REQUESTS V2 TEST FAILED: V2 submitted event (%)', n; end if;
  ok := false;
  begin perform public.request_leave(org_a, t_hol, d + 20, d + 21, '09:00', '13:00', null);
  exception when others then ok := true; end;
  if not ok then raise exception 'LEAVE REQUESTS V2 TEST FAILED: V2 part day over two days accepted'; end if;
  ok := false;
  begin perform public.request_leave(org_a, t_hol, d + 20, d + 20, '13:00', '09:00', null);
  exception when others then ok := true; end;
  if not ok then raise exception 'LEAVE REQUESTS V2 TEST FAILED: V2 end before start accepted'; end if;
  passed := passed + 1;

  -- V3 Type rules: manager-only types refused; a type that needs no approval is approved at once
  ok := false;
  begin perform public.request_leave(org_a, t_noshow, d + 30, d + 30, null, null, null);
  exception when others then ok := true; end;
  if not ok then raise exception 'LEAVE REQUESTS V2 TEST FAILED: V3 staff requested a manager-only type'; end if;
  lv3 := public.request_leave(org_a, t_auto, d + 30, d + 30, null, null, null);
  select status into s from public.leave_requests where id = lv3;
  if s <> 'approved' or not exists (select 1 from public.leave_request_events where request_id = lv3 and event = 'auto_approved') then
    raise exception 'LEAVE REQUESTS V2 TEST FAILED: V3 no-approval type is %', s;
  end if;
  passed := passed + 1;

  -- V4 Overlapping leave of the same person is refused; part days that do not overlap are fine
  ok := false;
  begin perform public.request_leave(org_a, t_hol, d + 2, d + 4, null, null, null);
  exception when others then ok := true; end;
  if not ok then raise exception 'LEAVE REQUESTS V2 TEST FAILED: V4 overlap with pending leave accepted'; end if;
  ok := false;
  begin perform public.request_leave(org_a, t_hol, d + 10, d + 10, '12:00', '15:00', null);
  exception when others then ok := true; end;
  if not ok then raise exception 'LEAVE REQUESTS V2 TEST FAILED: V4 overlapping part day accepted'; end if;
  perform public.request_leave(org_a, t_hol, d + 10, d + 10, '14:00', '17:00', null);
  ok := false;
  begin perform public.request_leave(org_a, t_auto, d + 30, d + 30, null, null, null);
  exception when others then ok := true; end;
  if not ok then raise exception 'LEAVE REQUESTS V2 TEST FAILED: V4 overlap with approved leave accepted'; end if;
  passed := passed + 1;

  -- V5 Unavailability: a one-off date range and a weekly rule; never leave, never entitlement;
  --    approved at once only when the organisation's policy says it needs no approval
  select count(*) into n from public.leave_requests where membership_id = ms;
  av := public.request_unavailability(org_a, null, d + 50, d + 52, '18:00', '23:00', 'College');
  av2 := public.request_unavailability(org_a, 3::smallint, null, null, null, null, null);
  select count(*) into n2 from public.leave_requests where membership_id = ms;
  if n2 <> n then raise exception 'LEAVE REQUESTS V2 TEST FAILED: V5 unavailability created leave'; end if;
  if (select status from public.availability where id = av) <> 'approved'
     or (select weekday from public.availability where id = av) is not null
     or (select weekday from public.availability where id = av2) <> 3 then
    raise exception 'LEAVE REQUESTS V2 TEST FAILED: V5 unavailability without approval policy';
  end if;
  reset role;
  insert into public.rota_settings (organisation_id, availability_needs_approval) values (org_a, true)
  on conflict (organisation_id) do update set availability_needs_approval = true;
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  av := public.request_unavailability(org_a, null, d + 60, d + 60, null, null, 'Exam');
  if (select status from public.availability where id = av) <> 'pending' then
    raise exception 'LEAVE REQUESTS V2 TEST FAILED: V5 unavailability approved despite policy';
  end if;
  ok := false;
  begin perform public.request_unavailability(org_a, null, d + 60, null, null, null, null);
  exception when others then ok := true; end;
  if not ok then raise exception 'LEAVE REQUESTS V2 TEST FAILED: V5 one-off unavailability without an end date'; end if;
  passed := passed + 1;

  -- V6 Only the person withdraws their own pending request; history is kept
  reset role;
  perform set_config('request.jwt.claims', c_t, true);
  set local role authenticated;
  ok := false;
  begin perform public.withdraw_request('leave', lv2);
  exception when others then ok := true; end;
  if not ok then raise exception 'LEAVE REQUESTS V2 TEST FAILED: V6 colleague withdrew a request'; end if;
  reset role;
  perform set_config('request.jwt.claims', c_k, true);
  set local role authenticated;
  ok := false;
  begin perform public.withdraw_request('leave', lv2);
  exception when others then ok := true; end;
  if not ok then raise exception 'LEAVE REQUESTS V2 TEST FAILED: V6 manager withdrew a request'; end if;
  reset role;
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  perform public.withdraw_request('leave', lv2);
  perform public.withdraw_request('unavailability', av);
  if (select status from public.leave_requests where id = lv2) <> 'withdrawn'
     or (select status from public.availability where id = av) <> 'withdrawn'
     or not exists (select 1 from public.leave_request_events where request_id = lv2 and event = 'withdrawn')
     or not exists (select 1 from public.leave_request_events where request_id = av and event = 'withdrawn') then
    raise exception 'LEAVE REQUESTS V2 TEST FAILED: V6 withdraw did not keep the request and its history';
  end if;
  ok := false;
  begin perform public.withdraw_request('leave', lv2);
  exception when others then ok := true; end;
  if not ok then raise exception 'LEAVE REQUESTS V2 TEST FAILED: V6 withdrew twice'; end if;
  begin delete from public.availability where id = av;
  exception when insufficient_privilege then null; end;
  if not exists (select 1 from public.availability where id = av) then
    raise exception 'LEAVE REQUESTS V2 TEST FAILED: V6 person hard-deleted unavailability';
  end if;
  passed := passed + 1;

  -- V7 Department scope: the restaurant manager neither sees nor decides kitchen requests;
  --    nobody decides their own request
  reset role;
  perform set_config('request.jwt.claims', c_r, true);
  set local role authenticated;
  select count(*) into n from public.leave_requests where membership_id = ms;
  select count(*) into n2 from public.leave_request_events where membership_id = ms;
  if n <> 0 or n2 <> 0 then raise exception 'LEAVE REQUESTS V2 TEST FAILED: V7 restaurant manager sees kitchen requests (%/%)', n, n2; end if;
  ok := false;
  begin perform public.decide_request('leave', lv, true, null, null);
  exception when others then ok := true; end;
  if not ok then raise exception 'LEAVE REQUESTS V2 TEST FAILED: V7 restaurant manager decided kitchen leave'; end if;
  ok := false;
  begin perform public.request_clarification('leave', lv, 'Which days?');
  exception when others then ok := true; end;
  if not ok then raise exception 'LEAVE REQUESTS V2 TEST FAILED: V7 restaurant manager asked kitchen staff'; end if;
  reset role;
  perform set_config('request.jwt.claims', c_k, true);
  set local role authenticated;
  select count(*) into n from public.leave_requests where membership_id = mt;
  if n <> 0 then raise exception 'LEAVE REQUESTS V2 TEST FAILED: V7 kitchen manager sees restaurant requests'; end if;
  lv3 := public.request_leave(org_a, t_hol, d + 5, d + 5, null, null, null);
  ok := false;
  begin perform public.decide_request('leave', lv3, true, null, null);
  exception when others then ok := true; end;
  if not ok then raise exception 'LEAVE REQUESTS V2 TEST FAILED: V7 manager decided own request'; end if;
  reset role;
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  ok := false;
  begin perform public.decide_request('leave', lv, true, null, null);
  exception when others then ok := true; end;
  if not ok then raise exception 'LEAVE REQUESTS V2 TEST FAILED: V7 staff decided a request'; end if;
  passed := passed + 1;

  -- V8 Clarification: asked by the manager (note required), not waiting for a manager while open,
  --    answered by the person (back to pending)
  reset role;
  perform set_config('request.jwt.claims', c_k, true);
  set local role authenticated;
  select public.approvals_count(org_a) into n;
  ok := false;
  begin perform public.request_clarification('leave', lv, '  ');
  exception when others then ok := true; end;
  if not ok then raise exception 'LEAVE REQUESTS V2 TEST FAILED: V8 clarification without a question'; end if;
  perform public.request_clarification('leave', lv, 'Can you cover Friday morning?');
  select public.approvals_count(org_a) into n2;
  if (select status from public.leave_requests where id = lv) <> 'clarification_requested' or n2 <> n - 1 then
    raise exception 'LEAVE REQUESTS V2 TEST FAILED: V8 clarification (count % → %)', n, n2;
  end if;
  if exists (select 1 from private.action_items_for(org_a, array['leave_pending']) where ref_id = lv) then
    raise exception 'LEAVE REQUESTS V2 TEST FAILED: V8 clarification still in the Action Centre';
  end if;
  reset role;
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  ok := false;
  begin perform public.request_clarification('leave', lv, 'Me?');
  exception when others then ok := true; end;
  if not ok then raise exception 'LEAVE REQUESTS V2 TEST FAILED: V8 staff asked for clarification'; end if;
  perform public.respond_clarification('leave', lv, 'Yes, until 11:00');
  if (select status from public.leave_requests where id = lv) <> 'pending'
     or not exists (select 1 from public.leave_request_events where request_id = lv and event = 'clarification_answered'
                    and note = 'Yes, until 11:00') then
    raise exception 'LEAVE REQUESTS V2 TEST FAILED: V8 answer did not return the request to pending';
  end if;
  ok := false;
  begin perform public.respond_clarification('leave', lv, 'Again');
  exception when others then ok := true; end;
  if not ok then raise exception 'LEAVE REQUESTS V2 TEST FAILED: V8 answered without a question'; end if;
  passed := passed + 1;

  -- V9 Decision with a note for the person and an internal note the person never sees
  reset role;
  perform set_config('request.jwt.claims', c_k, true);
  set local role authenticated;
  perform public.decide_request('leave', lv, true, 'Enjoy the wedding', 'Agency chef booked for cover');
  if (select status from public.leave_requests where id = lv) <> 'approved' then
    raise exception 'LEAVE REQUESTS V2 TEST FAILED: V9 not approved';
  end if;
  select count(*) into n from public.leave_request_events where request_id = lv and internal;
  if n <> 1 then raise exception 'LEAVE REQUESTS V2 TEST FAILED: V9 manager cannot read the internal note (%)', n; end if;
  reset role;
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  ok := false;
  begin perform (select internal_note from public.leave_requests where id = lv);
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'LEAVE REQUESTS V2 TEST FAILED: V9 requester can read the internal note column'; end if;
  select count(*) filter (where internal), count(*) filter (where not internal) into n, n2
    from public.leave_request_events where request_id = lv;
  if n <> 0 or n2 < 4 then raise exception 'LEAVE REQUESTS V2 TEST FAILED: V9 requester history (% internal, % shown)', n, n2; end if;
  reset role;
  if exists (select 1 from public.notifications where recipient_id = us and (title || body) like '%Agency chef%') then
    raise exception 'LEAVE REQUESTS V2 TEST FAILED: V9 internal note sent to the requester';
  end if;
  if not exists (select 1 from public.notifications where recipient_id = us and kind = 'leave.decided' and body = 'Enjoy the wedding') then
    raise exception 'LEAVE REQUESTS V2 TEST FAILED: V9 requester not told of the decision';
  end if;
  passed := passed + 1;

  -- V10 Notifications: confirmation to the person; new requests, answers and withdrawals to the
  --     person's department managers only (the restaurant manager hears nothing about kitchen staff)
  select count(*) into n from public.notifications where recipient_id = us and kind = 'leave.submitted';
  if n < 2 then raise exception 'LEAVE REQUESTS V2 TEST FAILED: V10 no submission confirmation (%)', n; end if;
  if not exists (select 1 from public.notifications where recipient_id = us and kind = 'leave.clarification') then
    raise exception 'LEAVE REQUESTS V2 TEST FAILED: V10 person not asked for clarification';
  end if;
  select count(*) into n from public.notifications where recipient_id = uk and kind = 'leave.requested';
  select count(*) into n2 from public.notifications where recipient_id = ua and kind = 'leave.requested';
  if n < 2 or n2 < 2 then raise exception 'LEAVE REQUESTS V2 TEST FAILED: V10 managers not told of requests (%/%)', n, n2; end if;
  if not exists (select 1 from public.notifications where recipient_id = uk and kind = 'leave.changed')
     or not exists (select 1 from public.notifications where recipient_id = uk and kind = 'leave.withdrawn')
     or not exists (select 1 from public.notifications where recipient_id = uk and kind = 'availability.requested') then
    raise exception 'LEAVE REQUESTS V2 TEST FAILED: V10 manager not told of answer/withdrawal/unavailability';
  end if;
  select count(*) into n from public.notifications where recipient_id = ur and kind like any (array['leave.%', 'availability.%']);
  if n <> 0 then raise exception 'LEAVE REQUESTS V2 TEST FAILED: V10 restaurant manager told about kitchen staff (%)', n; end if;
  passed := passed + 1;

  -- V11 Unavailability decisions follow the same department scope and history
  perform set_config('request.jwt.claims', c_t, true);
  set local role authenticated;
  av2 := public.request_unavailability(org_a, null, d + 70, d + 71, null, null, null);
  reset role;
  perform set_config('request.jwt.claims', c_k, true);
  set local role authenticated;
  ok := false;
  begin perform public.decide_request('unavailability', av2, true, null, null);
  exception when others then ok := true; end;
  if not ok then raise exception 'LEAVE REQUESTS V2 TEST FAILED: V11 kitchen manager decided restaurant unavailability'; end if;
  reset role;
  perform set_config('request.jwt.claims', c_r, true);
  set local role authenticated;
  perform public.request_clarification('unavailability', av2, 'Both evenings?');
  reset role;
  perform set_config('request.jwt.claims', c_t, true);
  set local role authenticated;
  perform public.respond_clarification('unavailability', av2, 'Yes');
  reset role;
  perform set_config('request.jwt.claims', c_r, true);
  set local role authenticated;
  perform public.decide_request('unavailability', av2, false, 'Busy weekend', 'Short of staff');
  reset role;
  if (select status from public.availability where id = av2) <> 'declined'
     or (select count(*) from public.leave_request_events where request_id = av2) < 5
     or not exists (select 1 from public.notifications where recipient_id = ut and kind = 'availability.decided') then
    raise exception 'LEAVE REQUESTS V2 TEST FAILED: V11 unavailability decision';
  end if;
  passed := passed + 1;

  -- V12 Cross-organisation isolation
  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  select count(*) into n from public.leave_request_events where organisation_id = org_a;
  select count(*) into n2 from public.leave_requests where organisation_id = org_a;
  if n <> 0 or n2 <> 0 then raise exception 'LEAVE REQUESTS V2 TEST FAILED: V12 other organisation sees requests'; end if;
  ok := false;
  begin perform public.decide_request('leave', lv3, true, null, null);
  exception when others then ok := true; end;
  if not ok then raise exception 'LEAVE REQUESTS V2 TEST FAILED: V12 other organisation decided'; end if;
  ok := false;
  begin perform public.request_leave(org_a, t_hol, d + 80, d + 80, null, null, null);
  exception when others then ok := true; end;
  if not ok then raise exception 'LEAVE REQUESTS V2 TEST FAILED: V12 outsider requested leave'; end if;
  ok := false;
  begin perform public.withdraw_request('leave', lv3);
  exception when others then ok := true; end;
  if not ok then raise exception 'LEAVE REQUESTS V2 TEST FAILED: V12 outsider withdrew'; end if;
  reset role;
  passed := passed + 1;

  -- V13 Anonymous visitors get nothing
  if has_table_privilege('anon', 'public.leave_request_events', 'select,insert,update,delete')
     or has_function_privilege('anon', 'public.request_leave(uuid,uuid,date,date,time,time,text)', 'execute')
     or has_function_privilege('anon', 'public.request_unavailability(uuid,smallint,date,date,time,time,text)', 'execute')
     or has_function_privilege('anon', 'public.withdraw_request(text,uuid)', 'execute')
     or has_function_privilege('anon', 'public.decide_request(text,uuid,boolean,text,text)', 'execute')
     or has_function_privilege('anon', 'public.request_clarification(text,uuid,text)', 'execute')
     or has_function_privilege('anon', 'public.respond_clarification(text,uuid,text)', 'execute') then
    raise exception 'LEAVE REQUESTS V2 TEST FAILED: V13 anon has access';
  end if;
  passed := passed + 1;

  -- V14 No direct writes where the functions own them: history, internal notes, the new statuses
  perform set_config('request.jwt.claims', c_k, true);
  set local role authenticated;
  ok := false;
  begin
    insert into public.leave_request_events (organisation_id, membership_id, request_kind, request_id, event)
    values (org_a, ms, 'leave', lv, 'approved');
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'LEAVE REQUESTS V2 TEST FAILED: V14 direct history insert'; end if;
  begin update public.leave_request_events set note = 'x' where request_id = lv;
  exception when insufficient_privilege then null; end;
  begin delete from public.leave_request_events where request_id = lv;
  exception when insufficient_privilege then null; end;
  ok := false;
  begin update public.leave_requests set internal_note = 'x' where id = lv;
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'LEAVE REQUESTS V2 TEST FAILED: V14 direct internal note'; end if;
  reset role;
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  lv2 := public.request_leave(org_a, t_hol, d + 90, d + 90, null, null, null);
  ok := false;
  begin update public.leave_requests set status = 'withdrawn' where id = lv2;
  exception when others then ok := true; end;
  if not ok then raise exception 'LEAVE REQUESTS V2 TEST FAILED: V14 direct withdraw status'; end if;
  reset role;
  perform set_config('request.jwt.claims', c_k, true);
  set local role authenticated;
  ok := false;
  begin update public.leave_requests set status = 'clarification_requested' where id = lv2;
  exception when others then ok := true; end;
  if not ok then raise exception 'LEAVE REQUESTS V2 TEST FAILED: V14 direct clarification status'; end if;
  reset role;
  select count(*) into n from public.leave_request_events where request_id = lv;
  if n < 5 then raise exception 'LEAVE REQUESTS V2 TEST FAILED: V14 history changed (% left)', n; end if;
  passed := passed + 1;

  -- V15 A person cancels their approved leave (cancelled, managers told), the history says so
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  perform public.withdraw_request('leave', lv);
  reset role;
  if (select status from public.leave_requests where id = lv) <> 'cancelled'
     or not exists (select 1 from public.leave_request_events where request_id = lv and event = 'cancelled')
     or not exists (select 1 from public.notifications where recipient_id = uk and kind = 'leave.withdrawn'
                    and title like '%cancelled%') then
    raise exception 'LEAVE REQUESTS V2 TEST FAILED: V15 cancelling approved leave';
  end if;
  passed := passed + 1;

  raise exception 'LEAVE REQUESTS V2 TESTS PASSED (%/15)', passed;
end;
$t$;
