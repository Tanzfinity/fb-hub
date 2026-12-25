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
  uh uuid := gen_random_uuid();  -- HR & Payroll member in the kitchen (audit.view)
  sfx text := substr(md5(random()::text), 1, 8);
  org_a uuid; org_b uuid; loc uuid; dk uuid; dr uuid;
  ma uuid; mk uuid; mr uuid; ms uuid; mt uuid; mh uuid;
  t_hol uuid; t_noshow uuid; t_auto uuid; t_mat uuid; td date;
  j jsonb; ni int; nk int;
  lv uuid; lv2 uuid; lv3 uuid; av uuid; av2 uuid; n int; n2 int; ok boolean; passed int := 0; s text;
  d date := current_date + 40;
  c_a text := json_build_object('sub', ua, 'role', 'authenticated')::text;
  c_k text := json_build_object('sub', uk, 'role', 'authenticated')::text;
  c_r text := json_build_object('sub', ur, 'role', 'authenticated')::text;
  c_s text := json_build_object('sub', us, 'role', 'authenticated')::text;
  c_t text := json_build_object('sub', ut, 'role', 'authenticated')::text;
  c_b text := json_build_object('sub', ub, 'role', 'authenticated')::text;
  c_h text := json_build_object('sub', uh, 'role', 'authenticated')::text;
begin
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select x, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'lr-' || substr(x::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[ua, uk, ur, us, ut, ub, uh]) as x;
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
  from (values (uk, 'department_manager'), (ur, 'department_manager'), (us, 'team_member'), (ut, 'team_member'), (uh, 'hr_payroll')) x(u, k)
  join public.roles r on r.organisation_id = org_a and r.key = x.k;
  select id into ma from public.memberships where organisation_id = org_a and user_id = ua;
  select id into mk from public.memberships where organisation_id = org_a and user_id = uk;
  select id into mr from public.memberships where organisation_id = org_a and user_id = ur;
  select id into ms from public.memberships where organisation_id = org_a and user_id = us;
  select id into mt from public.memberships where organisation_id = org_a and user_id = ut;
  select id into mh from public.memberships where organisation_id = org_a and user_id = uh;
  insert into public.employee_assignments (organisation_id, membership_id, location_id, department_id)
  values (org_a, mk, loc, dk), (org_a, mr, loc, dr), (org_a, ms, loc, dk), (org_a, mt, loc, dr), (org_a, mh, loc, dk);
  select id into t_hol from public.leave_types where organisation_id = org_a and system_key = 'holiday';
  select id into t_noshow from public.leave_types where organisation_id = org_a and system_key = 'no_show';
  select id into t_mat from public.leave_types where organisation_id = org_a and system_key = 'maternity';
  td := private.org_today(org_a);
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
     or has_function_privilege('anon', 'public.request_clarification(text,uuid,text,text)', 'execute')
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

  -- V16 Internal notes never reach the audit log: an HR & Payroll requester (audit.view) cannot
  --     read their manager's internal note anywhere; no audit row holds an internal note
  perform set_config('request.jwt.claims', c_h, true);
  set local role authenticated;
  lv := public.request_leave(org_a, t_hol, d + 100, d + 101, null, null, 'Hospital appointment');
  reset role;
  perform set_config('request.jwt.claims', c_k, true);
  set local role authenticated;
  perform public.decide_request('leave', lv, false, 'Sorry, busy week', 'SECRET-V16 performance concerns');
  reset role;
  perform set_config('request.jwt.claims', c_h, true);
  set local role authenticated;
  if not private.has_permission(org_a, 'audit.view') then
    raise exception 'LEAVE REQUESTS V2 TEST FAILED: V16 fixture: HR & Payroll lacks audit.view';
  end if;
  select count(*) into n from public.audit_logs where entity_id = lv;
  select count(*) into n2 from public.audit_logs where changes::text like '%SECRET-V16%';
  if n < 2 or n2 <> 0 then
    raise exception 'LEAVE REQUESTS V2 TEST FAILED: V16 audit (% rows, % with the internal note)', n, n2;
  end if;
  select count(*) into n from public.leave_request_events where request_id = lv and (internal or note like '%SECRET%');
  select count(*) into n2 from public.notifications where (title || body) like '%SECRET-V16%';
  if n <> 0 or n2 <> 0 then raise exception 'LEAVE REQUESTS V2 TEST FAILED: V16 note shown to requester (%/%)', n, n2; end if;
  reset role;
  select count(*) into n from public.audit_logs
    where (entity_type = 'leave_requests' and changes ? 'internal_note') or changes::text like '%SECRET-V16%';
  if n <> 0 then raise exception 'LEAVE REQUESTS V2 TEST FAILED: V16 % audit rows hold an internal note', n; end if;
  if not exists (select 1 from public.leave_request_events where request_id = lv and internal and note like 'SECRET-V16%') then
    raise exception 'LEAVE REQUESTS V2 TEST FAILED: V16 internal note not kept in the history';
  end if;
  passed := passed + 1;

  -- V17 No direct updates: the person cannot cancel approved leave that has started, nor forge the
  --     manager's note, by writing to the table
  if has_table_privilege('authenticated', 'public.leave_requests', 'update')
     or has_column_privilege('authenticated', 'public.leave_requests', 'status', 'update')
     or has_column_privilege('authenticated', 'public.leave_requests', 'decision_note', 'update') then
    raise exception 'LEAVE REQUESTS V2 TEST FAILED: V17 signed-in users may update leave directly';
  end if;
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  lv2 := public.request_leave(org_a, t_auto, td, td + 1, null, null, null);
  ok := false;
  begin perform public.withdraw_request('leave', lv2);
  exception when others then ok := true; end;
  if not ok then raise exception 'LEAVE REQUESTS V2 TEST FAILED: V17 started leave withdrawn'; end if;
  ok := false;
  begin update public.leave_requests set status = 'cancelled', decision_note = 'forged manager note' where id = lv2;
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'LEAVE REQUESTS V2 TEST FAILED: V17 direct cancel of started leave'; end if;
  reset role;
  if (select status from public.leave_requests where id = lv2) <> 'approved'
     or (select decision_note from public.leave_requests where id = lv2) is not null then
    raise exception 'LEAVE REQUESTS V2 TEST FAILED: V17 started leave changed';
  end if;
  passed := passed + 1;

  -- V18 The trigger enforces the same rules for any writer (defence in depth): nothing changes
  --     outside the request functions; the person cannot cancel started leave, cancel (rather
  --     than withdraw) an open request, or set the manager's notes or the dates
  lv := (select id from public.leave_requests where membership_id = ms and status = 'pending' order by starts_on limit 1);
  perform set_config('request.jwt.claims', c_k, true);
  ok := false;
  begin update public.leave_requests set status = 'approved' where id = lv;
  exception when others then ok := true; end;
  if not ok then raise exception 'LEAVE REQUESTS V2 TEST FAILED: V18 status changed outside the functions'; end if;
  perform set_config('request.jwt.claims', c_s, true);
  perform set_config('fbhub.request_fn', 'on', true);
  ok := false;
  begin update public.leave_requests set status = 'cancelled' where id = lv2;
  exception when others then ok := true; end;
  if not ok then raise exception 'LEAVE REQUESTS V2 TEST FAILED: V18 person cancelled started leave'; end if;
  ok := false;
  begin update public.leave_requests set status = 'cancelled' where id = lv;
  exception when others then ok := true; end;
  if not ok then raise exception 'LEAVE REQUESTS V2 TEST FAILED: V18 person cancelled an open request'; end if;
  ok := false;
  begin update public.leave_requests set status = 'withdrawn', decision_note = 'forged' where id = lv;
  exception when others then ok := true; end;
  if not ok then raise exception 'LEAVE REQUESTS V2 TEST FAILED: V18 person set the manager note'; end if;
  ok := false;
  begin update public.leave_requests set status = 'withdrawn', ends_on = ends_on + 1 where id = lv;
  exception when others then ok := true; end;
  if not ok then raise exception 'LEAVE REQUESTS V2 TEST FAILED: V18 person changed the dates'; end if;
  ok := false;
  begin update public.leave_requests set status = 'withdrawn', decided_at = now() where id = lv;
  exception when others then ok := true; end;
  if not ok then raise exception 'LEAVE REQUESTS V2 TEST FAILED: V18 person set decision fields'; end if;
  perform set_config('fbhub.request_fn', '', true);
  if (select status from public.leave_requests where id = lv) <> 'pending'
     or (select status from public.leave_requests where id = lv2) <> 'approved' then
    raise exception 'LEAVE REQUESTS V2 TEST FAILED: V18 rows changed';
  end if;
  passed := passed + 1;

  -- V19 Managers cancel leave through cancel_leave (department scope, never their own); the
  --     person is told; a user deleted elsewhere only clears references
  perform set_config('request.jwt.claims', c_r, true);
  set local role authenticated;
  ok := false;
  begin perform public.cancel_leave(lv2);
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'LEAVE REQUESTS V2 TEST FAILED: V19 out-of-scope manager cancelled'; end if;
  reset role;
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  ok := false;
  begin perform public.cancel_leave(lv);
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'LEAVE REQUESTS V2 TEST FAILED: V19 staff used cancel_leave'; end if;
  reset role;
  perform set_config('request.jwt.claims', c_k, true);
  set local role authenticated;
  perform public.cancel_leave(lv2);
  ok := false;
  begin perform public.cancel_leave(lv2);
  exception when others then ok := true; end;
  if not ok then raise exception 'LEAVE REQUESTS V2 TEST FAILED: V19 cancelled twice'; end if;
  reset role;
  if (select status from public.leave_requests where id = lv2) <> 'cancelled'
     or not exists (select 1 from public.notifications where recipient_id = us and kind = 'leave.decided'
                    and title like '%deleted by a manager%')
     or has_function_privilege('anon', 'public.cancel_leave(uuid)', 'execute') then
    raise exception 'LEAVE REQUESTS V2 TEST FAILED: V19 manager cancel';
  end if;
  update public.leave_requests set decided_by = null where membership_id = ms and decided_by = uk;
  update public.leave_requests set department_id = null where membership_id = ms;
  passed := passed + 1;

  -- V20 Asking a question keeps the manager's internal note (history only, never the person)
  perform set_config('request.jwt.claims', c_k, true);
  set local role authenticated;
  perform public.request_clarification('leave', lv, 'Is this the whole day?', 'INTERNAL-V20 check cover');
  select count(*) into n from public.leave_request_events where request_id = lv and internal and note = 'INTERNAL-V20 check cover';
  if n <> 1 then raise exception 'LEAVE REQUESTS V2 TEST FAILED: V20 internal note on a question dropped (%)', n; end if;
  reset role;
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  select count(*) into n from public.leave_request_events where request_id = lv and internal;
  if n <> 0 then raise exception 'LEAVE REQUESTS V2 TEST FAILED: V20 requester sees the internal note'; end if;
  reset role;
  if exists (select 1 from public.notifications where (title || body) like '%INTERNAL-V20%') then
    raise exception 'LEAVE REQUESTS V2 TEST FAILED: V20 internal note notified';
  end if;
  passed := passed + 1;

  -- V21 No requests for the past: leave starting before today and one-off unavailability starting
  --     before today are refused (a weekly rule may not end before today); today is fine
  perform set_config('request.jwt.claims', c_t, true);
  set local role authenticated;
  ok := false;
  begin perform public.request_leave(org_a, t_hol, td - 1, td + 1, null, null, null);
  exception when others then ok := true; end;
  if not ok then raise exception 'LEAVE REQUESTS V2 TEST FAILED: V21 past leave requested'; end if;
  ok := false;
  begin
    insert into public.leave_requests (organisation_id, leave_type_id, starts_on, ends_on)
    values (org_a, t_hol, td - 3, td - 2);
  exception when others then ok := true; end;
  if not ok then raise exception 'LEAVE REQUESTS V2 TEST FAILED: V21 past leave inserted directly'; end if;
  ok := false;
  begin perform public.request_unavailability(org_a, null, td - 1, td, null, null, null);
  exception when others then ok := true; end;
  if not ok then raise exception 'LEAVE REQUESTS V2 TEST FAILED: V21 past unavailability'; end if;
  ok := false;
  begin perform public.request_unavailability(org_a, 2::smallint, td - 30, td - 1, null, null, null);
  exception when others then ok := true; end;
  if not ok then raise exception 'LEAVE REQUESTS V2 TEST FAILED: V21 weekly rule ending in the past'; end if;
  perform public.request_leave(org_a, t_hol, td, td, null, null, null);
  perform public.request_unavailability(org_a, null, td, td, null, null, null);
  perform public.request_unavailability(org_a, 2::smallint, td - 30, null, null, null, null);
  reset role;
  passed := passed + 1;

  -- V22 Overlap checks are serialised per person (advisory lock), so two requests at once
  --     cannot both pass
  if pg_get_functiondef('private.leave_before_write()'::regprocedure) not like '%pg_advisory_xact_lock%' then
    raise exception 'LEAVE REQUESTS V2 TEST FAILED: V22 overlap check not serialised';
  end if;
  passed := passed + 1;

  -- V23 Managers' notification titles never name the type of leave (it can reveal sickness on a
  --     lock screen); the page shows it
  perform set_config('request.jwt.claims', c_t, true);
  set local role authenticated;
  lv := public.request_leave(org_a, t_mat, d + 120, d + 121, null, null, null);
  perform public.withdraw_request('leave', lv);
  reset role;
  select count(*) filter (where title ilike '%maternity%'), count(*) into n, n2 from public.notifications
    where recipient_id in (ur, ua) and kind in ('leave.requested', 'leave.withdrawn', 'leave.changed')
      and title like '%' || to_char(d + 120, 'DD/MM/YYYY') || '%';
  if n <> 0 or n2 < 4 then raise exception 'LEAVE REQUESTS V2 TEST FAILED: V23 manager titles (% name the type of %)', n, n2; end if;
  passed := passed + 1;

  -- V24 Pay: a requester cannot set hours_per_day; a direct insert asking for 24 hours is stored
  --     without them and pays the normal day (private.paid_leave_days)
  n := round(private.leave_day_hours(ms) * 60)::int;
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  insert into public.leave_requests (organisation_id, leave_type_id, starts_on, ends_on, hours_per_day)
  values (org_a, t_auto, d + 130, d + 130, 24) returning id into lv;
  reset role;
  if (select hours_per_day from public.leave_requests where id = lv) is not null
     or (select status from public.leave_requests where id = lv) <> 'approved'
     or (select minutes from private.paid_leave_days(org_a, d + 130, d + 130) where membership_id = ms) <> n then
    raise exception 'LEAVE REQUESTS V2 TEST FAILED: V24 requester-set hours (% h, % min, normal day %)',
      (select hours_per_day from public.leave_requests where id = lv),
      (select minutes from private.paid_leave_days(org_a, d + 130, d + 130) where membership_id = ms), n;
  end if;
  passed := passed + 1;

  -- V25 Pay: a 09:00–11:00 staff request stores 2 hours and pays 120 minutes
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  lv := public.request_leave(org_a, t_auto, d + 131, d + 131, '09:00', '11:00', null);
  reset role;
  if (select hours_per_day from public.leave_requests where id = lv) is distinct from 2.00
     or (select minutes from private.paid_leave_days(org_a, d + 131, d + 131) where membership_id = ms) <> 120 then
    raise exception 'LEAVE REQUESTS V2 TEST FAILED: V25 part day pays % minutes',
      (select minutes from private.paid_leave_days(org_a, d + 131, d + 131) where membership_id = ms);
  end if;
  passed := passed + 1;

  -- V26 Pay: a full-day staff request is unchanged (no hours stored, the normal day is paid)
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  lv := public.request_leave(org_a, t_auto, d + 132, d + 132, null, null, null);
  reset role;
  if (select hours_per_day from public.leave_requests where id = lv) is not null
     or (select minutes from private.paid_leave_days(org_a, d + 132, d + 132) where membership_id = ms) <> n then
    raise exception 'LEAVE REQUESTS V2 TEST FAILED: V26 full day pays % minutes (normal %)',
      (select minutes from private.paid_leave_days(org_a, d + 132, d + 132) where membership_id = ms), n;
  end if;
  passed := passed + 1;

  -- V27 Pay: a manager-recorded part day keeps the manager's hours (3 h → 180 minutes);
  --     hours above 24 are refused on every path
  perform set_config('request.jwt.claims', c_k, true);
  set local role authenticated;
  lv := public.record_leave(org_a, ms, t_auto, d + 133, d + 133, 3, null, '09:00', '13:00');
  ok := false;
  begin perform public.record_leave(org_a, ms, t_auto, d + 134, d + 134, 25, null);
  exception when others then ok := true; end;
  reset role;
  if (select hours_per_day from public.leave_requests where id = lv) is distinct from 3.00
     or (select minutes from private.paid_leave_days(org_a, d + 133, d + 133) where membership_id = ms) <> 180 or not ok then
    raise exception 'LEAVE REQUESTS V2 TEST FAILED: V27 manager part day pays % minutes (over 24 refused: %)',
      (select minutes from private.paid_leave_days(org_a, d + 133, d + 133) where membership_id = ms), ok;
  end if;
  passed := passed + 1;

  -- V28 Leave a manager records runs the staff overlap check: refused over the person's open or
  --     approved leave (record_leave, pending or approved, and the rota leave window); fine elsewhere
  perform set_config('request.jwt.claims', c_t, true);
  set local role authenticated;
  lv := public.request_leave(org_a, t_hol, d + 140, d + 141, null, null, null);
  reset role;
  perform set_config('request.jwt.claims', c_r, true);
  set local role authenticated;
  ok := false;
  begin perform public.record_leave(org_a, mt, t_hol, d + 141, d + 142);
  exception when sqlstate 'P0001' then ok := true; end;
  if not ok then raise exception 'LEAVE REQUESTS V2 TEST FAILED: V28 recorded leave over a request'; end if;
  ok := false;
  begin perform public.record_leave(org_a, mt, t_hol, d + 140, d + 140, null, null, null, null, null, true);
  exception when sqlstate 'P0001' then ok := true; end;
  if not ok then raise exception 'LEAVE REQUESTS V2 TEST FAILED: V28 recorded pending leave over a request'; end if;
  ok := false;
  begin perform public.record_leave_with_shifts(org_a, mt, t_hol, d + 141, d + 141, 8, null, null, null, null, false, 'keep');
  exception when sqlstate 'P0001' then ok := true; end;
  if not ok then raise exception 'LEAVE REQUESTS V2 TEST FAILED: V28 leave window recorded over a request'; end if;
  lv2 := public.record_leave(org_a, mt, t_hol, d + 142, d + 142);
  ok := false;
  begin perform public.record_leave(org_a, mt, t_hol, d + 142, d + 142, 4, null, '09:00', '13:00');
  exception when sqlstate 'P0001' then ok := true; end;
  if not ok then raise exception 'LEAVE REQUESTS V2 TEST FAILED: V28 recorded leave over recorded leave'; end if;
  reset role;
  if (select status from public.leave_requests where id = lv2) <> 'approved'
     or (select count(*) from public.leave_requests where membership_id = mt and starts_on between d + 140 and d + 142) <> 2 then
    raise exception 'LEAVE REQUESTS V2 TEST FAILED: V28 recorded leave';
  end if;
  passed := passed + 1;

  -- V29 The manager's warnings (never a block): the person's unavailability on those dates
  --     (times respected) and colleagues in the same department already off (coverage)
  perform set_config('request.jwt.claims', c_t, true);
  set local role authenticated;
  for s in select id::text from public.availability where membership_id = mt and weekday is not null
             and status in ('approved', 'pending') loop
    perform public.withdraw_request('unavailability', s::uuid);
  end loop;
  av := public.request_unavailability(org_a, null, d + 150, d + 150, '18:00', '23:00', 'College');
  reset role;
  perform set_config('request.jwt.claims', c_r, true);
  set local role authenticated;
  lv3 := public.request_leave(org_a, t_hol, d + 150, d + 151, null, null, null);
  j := public.leave_record_warnings(org_a, mt, d + 150, d + 150);
  if (j ->> 'leave')::boolean or jsonb_array_length(j -> 'unavailability') <> 1
     or (j -> 'unavailability' -> 0 ->> 'starts_on')::date <> d + 150 or (j ->> 'team_off')::int <> 1 then
    raise exception 'LEAVE REQUESTS V2 TEST FAILED: V29 warnings %', j;
  end if;
  j := public.leave_record_warnings(org_a, mt, d + 150, d + 150, '09:00', '12:00');
  if jsonb_array_length(j -> 'unavailability') <> 0 then
    raise exception 'LEAVE REQUESTS V2 TEST FAILED: V29 unavailability outside its times %', j;
  end if;
  j := public.leave_record_warnings(org_a, mt, d + 140, d + 140);
  if not (j ->> 'leave')::boolean then raise exception 'LEAVE REQUESTS V2 TEST FAILED: V29 own leave not reported %', j; end if;
  -- the unavailability does not block: the manager may record leave over it
  perform public.record_leave(org_a, mt, t_hol, d + 150, d + 150);
  reset role;
  perform set_config('request.jwt.claims', c_k, true);
  set local role authenticated;
  j := public.leave_record_warnings(org_a, ms, d + 150, d + 150);
  if (j ->> 'team_off')::int <> 0 then
    raise exception 'LEAVE REQUESTS V2 TEST FAILED: V29 coverage counted another department %', j;
  end if;
  passed := passed + 1;

  -- V30 Only managers in scope get warnings (never the person, another department or anon)
  ok := false;
  begin perform public.leave_record_warnings(org_a, mt, d + 150, d + 150);
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'LEAVE REQUESTS V2 TEST FAILED: V30 kitchen manager read restaurant warnings'; end if;
  reset role;
  perform set_config('request.jwt.claims', c_t, true);
  set local role authenticated;
  ok := false;
  begin perform public.leave_record_warnings(org_a, mt, d + 150, d + 150);
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'LEAVE REQUESTS V2 TEST FAILED: V30 staff read warnings'; end if;
  reset role;
  if has_function_privilege('anon', 'public.leave_record_warnings(uuid,uuid,date,date,time,time)', 'execute') then
    raise exception 'LEAVE REQUESTS V2 TEST FAILED: V30 anon can read warnings';
  end if;
  passed := passed + 1;

  -- V31 Subject access: someone with people.manage downloads one person's whole request history,
  --     internal notes included; the download is audit-logged (who, whom, rows; no contents)
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  select count(*), count(*) filter (where internal_note like 'Agency chef%' or event_note like 'INTERNAL-V20%'),
         count(*) filter (where request_kind = 'unavailability'), count(distinct request_id)
    into n, n2, ni, nk
    from public.leave_request_history_export(org_a, ms);
  if n < 10 or n2 < 2 or ni < 1 or nk < 5 then
    raise exception 'LEAVE REQUESTS V2 TEST FAILED: V31 export (% rows, % internal, % unavailability, % requests)', n, n2, ni, nk;
  end if;
  if exists (select 1 from public.leave_request_history_export(org_a, ms) x
             where x.request_id not in (select id from public.leave_requests where membership_id = ms
                                        union all select id from public.availability where membership_id = ms)) then
    raise exception 'LEAVE REQUESTS V2 TEST FAILED: V31 export holds another person''s requests';
  end if;
  reset role;
  select count(*) into ni from public.audit_logs
    where organisation_id = org_a and entity_type = 'export' and entity_id = ms
      and changes ->> 'kind' = 'leave_history' and (changes ->> 'rows')::int = n
      and actor_id = ua and changes::text not like '%Agency chef%';
  if ni <> 2 then raise exception 'LEAVE REQUESTS V2 TEST FAILED: V31 % export audit rows', ni; end if;
  passed := passed + 1;

  -- V32 Nobody else exports: a department manager or HR & Payroll without people.manage, the
  --     person themself, another organisation and anon
  for s in select unnest(array[c_k, c_h, c_s, c_b]) loop
    perform set_config('request.jwt.claims', s, true);
    set local role authenticated;
    ok := false;
    begin perform public.leave_request_history_export(org_a, ms);
    exception when insufficient_privilege then ok := true; end;
    reset role;
    if not ok then raise exception 'LEAVE REQUESTS V2 TEST FAILED: V32 export allowed for %', s; end if;
  end loop;
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  ok := false;
  begin perform public.leave_request_history_export(org_a, ma);
  exception when insufficient_privilege then ok := true; end;
  reset role;
  if not ok then raise exception 'LEAVE REQUESTS V2 TEST FAILED: V32 own history exported with managers'' notes'; end if;
  if has_function_privilege('anon', 'public.leave_request_history_export(uuid,uuid)', 'execute') then
    raise exception 'LEAVE REQUESTS V2 TEST FAILED: V32 anon can export';
  end if;
  passed := passed + 1;

  -- V33 Approving leave over published shifts, in one go: keep them (and say how many), or make them open. A shift that
  --     starts the day before, and another department's, are left alone
  perform set_config('request.jwt.claims', c_a, true);
  insert into public.shifts (organisation_id, location_id, department_id, membership_id, starts_at, ends_at)
  select org_a, loc, x.dep, ms, (d + x.day + x.a) at time zone 'Europe/London', (d + x.day + x.a) at time zone 'Europe/London' + interval '6 hours'
  from (values (dk, 200, time '10:00'), (dk, 201, time '10:00'), (dr, 202, time '10:00'), (dk, 199, time '20:00'),
               (dk, 210, time '10:00')) x(dep, day, a);
  update public.shifts set status = 'published', published_at = now() where organisation_id = org_a and membership_id = ms and starts_at > now() + interval '200 days';
  lv := public.record_leave(org_a, ms, t_hol, d + 200, d + 202, null, null, null, null, null, true);
  lv2 := public.record_leave(org_a, ms, t_hol, d + 210, d + 210, null, null, null, null, null, true);
  -- The kitchen manager is told of the restaurant's shift by number, before and after; the owner sees every shift.
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  select count(*) into n from public.leave_shifts_elsewhere(array[lv, lv2]);
  reset role;
  if n <> 0 then raise exception 'LEAVE REQUESTS V2 TEST FAILED: V33 the owner is told of shifts elsewhere'; end if;
  perform set_config('request.jwt.claims', c_k, true);
  set local role authenticated;
  if (select jsonb_agg(to_jsonb(e)) from public.leave_shifts_elsewhere(array[lv, lv2]) e)
     is distinct from jsonb_build_array(jsonb_build_object('request_id', lv, 'shifts', 1)) then
    reset role; raise exception 'LEAVE REQUESTS V2 TEST FAILED: V33 shifts elsewhere before the decision'; end if;
  j := public.decide_leave_with_shifts(lv, null, null, 'vacate');
  reset role;
  if (j ->> 'opened')::int <> 2 or (j ->> 'elsewhere')::int is distinct from 1 or (select status from public.leave_requests where id = lv) <> 'approved'
     or (select count(*) from public.shifts where organisation_id = org_a and membership_id = ms
         and starts_at > now() + interval '200 days') <> 3
     or not exists (select 1 from public.shifts where organisation_id = org_a and department_id = dr and membership_id = ms) then
    raise exception 'LEAVE REQUESTS V2 TEST FAILED: V33 made open: %', j; end if;
  perform set_config('request.jwt.claims', c_k, true);
  set local role authenticated;
  j := public.decide_leave_with_shifts(lv2, null, null, 'keep');
  reset role;
  if j <> '{"opened": 0, "kept": 1, "elsewhere": 0}'::jsonb then raise exception 'LEAVE REQUESTS V2 TEST FAILED: V33 kept: %', j; end if;
  passed := passed + 1;

  -- V34 The same people as decide_request decide, and a refusal changes nothing: not the person themself, another
  --     department's manager, another business or anon
  perform set_config('request.jwt.claims', c_a, true);
  lv3 := public.record_leave(org_a, ms, t_hol, d + 199, d + 199, null, null, null, null, null, true);
  foreach s in array array[c_s, c_r, c_b] loop
    perform set_config('request.jwt.claims', s, true);
    set local role authenticated;
    ok := false;
    begin perform public.decide_leave_with_shifts(lv3, null, null, 'vacate');
    exception when insufficient_privilege then ok := true; end;
    select count(*) into n from public.leave_shifts_elsewhere(array[lv, lv3]);
    reset role;
    if not ok then raise exception 'LEAVE REQUESTS V2 TEST FAILED: V34 decided by %', s; end if;
    if n <> 0 or private.leave_shifts_total(lv) is not null then
      raise exception 'LEAVE REQUESTS V2 TEST FAILED: V34 % was told of shifts elsewhere', s; end if;
  end loop;
  if (select status from public.leave_requests where id = lv3) <> 'pending'
     or not exists (select 1 from public.shifts where membership_id = ms and starts_at = (d + 199 + time '20:00') at time zone 'Europe/London')
     or has_function_privilege('anon', 'public.decide_leave_with_shifts(uuid, text, text, text)', 'execute')
     or has_function_privilege('anon', 'public.leave_shifts_elsewhere(uuid[])', 'execute')
     or has_function_privilege('anon', 'private.leave_shifts_total(uuid)', 'execute') then
    raise exception 'LEAVE REQUESTS V2 TEST FAILED: V34 a refusal changed something'; end if;
  passed := passed + 1;

  raise exception 'LEAVE REQUESTS V2 TESTS PASSED (%/34)', passed;
end;
$t$;
