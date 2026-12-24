-- Taventra Hub · Phase 6A: Action Centre priorities, owners, snooze, rota items and escalation alerts.
-- Self-rolling-back. success → "ACTION CENTRE TESTS PASSED". Development database only.
do $t$
declare
  ua uuid := gen_random_uuid(); um uuid := gen_random_uuid(); us uuid := gen_random_uuid(); ub uuid := gen_random_uuid();
  sfx text := substr(md5(random()::text), 1, 8);
  org_a uuid; org_b uuid; loc uuid; ms uuid; task_old uuid; task_new uuid; lr uuid; sh uuid;
  n int; ok boolean; passed int := 0; rec record; v_sev int; v_esc boolean;
  c_a text := json_build_object('sub', ua, 'role', 'authenticated')::text;
  c_m text := json_build_object('sub', um, 'role', 'authenticated')::text;
  c_s text := json_build_object('sub', us, 'role', 'authenticated')::text;
  c_b text := json_build_object('sub', ub, 'role', 'authenticated')::text;
begin
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select x, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'ac-' || substr(x::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[ua, um, us, ub]) as x;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;

  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  select id into org_a from public.create_organisation('AC Org A', 'ac-a-' || sfx, '{restaurant}', 'Site A');
  select id into loc from public.locations where organisation_id = org_a;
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
  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  select id into org_b from public.create_organisation('AC Org B', 'ac-b-' || sfx, '{restaurant}', 'Site B');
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
  insert into public.organisation_modules (organisation_id, module_key)
  select o, m from unnest(array[org_a, org_b]) o cross join unnest(array['tasks','rota','time_attendance','staff']) m
  on conflict do nothing;
  -- um: a manager; us: a team member
  insert into public.memberships (organisation_id, user_id, role_id)
  select org_a, um, r.id from public.roles r where r.organisation_id = org_a and r.key = 'manager';
  insert into public.memberships (organisation_id, user_id, role_id)
  select org_a, us, r.id from public.roles r where r.organisation_id = org_a and r.key = 'team_member'
  returning id into ms;
  insert into public.employee_assignments (organisation_id, membership_id, location_id)
  select org_a, m.id, loc from public.memberships m where m.organisation_id = org_a and m.user_id in (um, us);

  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  insert into public.tasks (organisation_id, location_id, title, assignee_id, due_at)
  values (org_a, loc, 'Fix the walk-in door seal', us, now() - interval '6 hours') returning id into task_old;
  insert into public.tasks (organisation_id, location_id, title, assignee_id, due_at)
  values (org_a, loc, 'Restock napkins', us, now() - interval '30 minutes') returning id into task_new;
  reset role;

  -- A1 Overdue tasks appear with their property; the 6-hour-old one is raised to urgent (default 4 h)
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  select severity, escalated into v_sev, v_esc from public.action_centre(org_a) where ref_id = task_old;
  if v_sev <> 1 or not v_esc then raise exception 'ACTION CENTRE TEST FAILED: A1 old task not raised (% %)', v_sev, v_esc; end if;
  select severity, escalated into v_sev, v_esc from public.action_centre(org_a) where ref_id = task_new;
  if v_sev <> 2 or v_esc then raise exception 'ACTION CENTRE TEST FAILED: A1 new task raised'; end if;
  select count(*) into n from public.action_centre(org_a) where ref_id = task_old and location_id = loc;
  if n <> 1 then raise exception 'ACTION CENTRE TEST FAILED: A1 property missing'; end if;
  -- The business sets "raise after" to 8 hours: no longer raised
  insert into public.action_settings (organisation_id, raise_after_hours, alert_after_hours) values (org_a, 8, 1);
  select escalated into v_esc from public.action_centre(org_a) where ref_id = task_old;
  if v_esc then raise exception 'ACTION CENTRE TEST FAILED: A1 setting ignored'; end if;
  update public.action_settings set raise_after_hours = 4 where organisation_id = org_a;
  reset role;
  passed := passed + 1;

  -- A2 Settings: only org.manage changes them; other businesses cannot read them
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  update public.action_settings set alerts_on = false where organisation_id = org_a;
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'ACTION CENTRE TEST FAILED: A2 manager changed settings'; end if;
  reset role;
  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  select count(*) into n from public.action_settings where organisation_id = org_a;
  if n <> 0 then raise exception 'ACTION CENTRE TEST FAILED: A2 other business read settings'; end if;
  reset role;
  passed := passed + 1;

  -- A3 A team member cannot take, assign or snooze items
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  ok := false;
  begin perform public.set_action_item(org_a, 'task_overdue', task_old, 'take');
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'ACTION CENTRE TEST FAILED: A3 team member took an item'; end if;
  ok := false;
  begin insert into public.action_item_states (organisation_id, kind, ref_id, owner_id) values (org_a, 'task_overdue', task_old, null);
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'ACTION CENTRE TEST FAILED: A3 team member wrote a state directly'; end if;
  reset role;
  passed := passed + 1;

  -- A4 The owner takes an item, then gives it to the manager, who is notified;
  --    it cannot be given to a team member
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  perform public.set_action_item(org_a, 'task_overdue', task_old, 'take');
  select count(*) into n from public.action_centre(org_a) where ref_id = task_old and owner_id = ua;
  if n <> 1 then raise exception 'ACTION CENTRE TEST FAILED: A4 take not shown'; end if;
  perform public.set_action_item(org_a, 'task_overdue', task_old, 'assign', um);
  ok := false;
  begin perform public.set_action_item(org_a, 'task_overdue', task_old, 'assign', us);
  exception when invalid_parameter_value then ok := true; end;
  if not ok then raise exception 'ACTION CENTRE TEST FAILED: A4 item given to a team member'; end if;
  reset role;
  select count(*) into n from public.notifications
   where recipient_id = um and organisation_id = org_a and kind = 'action.assigned';
  if n <> 1 then raise exception 'ACTION CENTRE TEST FAILED: A4 manager not notified (%)', n; end if;
  passed := passed + 1;

  -- A5 Snooze: up to seven days; a snoozed item is not raised; unsnooze clears it
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  ok := false;
  begin perform public.set_action_item(org_a, 'task_overdue', task_old, 'snooze', null, now() + interval '8 days', 'later');
  exception when invalid_parameter_value then ok := true; end;
  if not ok then raise exception 'ACTION CENTRE TEST FAILED: A5 eight-day snooze accepted'; end if;
  perform public.set_action_item(org_a, 'task_overdue', task_old, 'snooze', null, now() + interval '2 hours', 'Engineer booked');
  select escalated, severity into v_esc, v_sev from public.action_centre(org_a)
   where ref_id = task_old and snoozed_until is not null and snooze_note = 'Engineer booked' and owner_id = um;
  if v_esc or v_sev <> 2 then raise exception 'ACTION CENTRE TEST FAILED: A5 snoozed item raised or missing'; end if;
  perform public.set_action_item(org_a, 'task_overdue', task_old, 'unsnooze');
  select count(*) into n from public.action_centre(org_a) where ref_id = task_old and snoozed_until is null and escalated;
  if n <> 1 then raise exception 'ACTION CENTRE TEST FAILED: A5 unsnooze'; end if;
  reset role;
  passed := passed + 1;

  -- A6 Another business cannot see or act on these items
  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  select count(*) into n from public.action_item_states where organisation_id = org_a;
  if n <> 0 then raise exception 'ACTION CENTRE TEST FAILED: A6 other business read states'; end if;
  select count(*) into n from public.action_centre(org_a);
  if n <> 0 then raise exception 'ACTION CENTRE TEST FAILED: A6 other business read items'; end if;
  ok := false;
  begin perform public.set_action_item(org_a, 'task_overdue', task_old, 'take');
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'ACTION CENTRE TEST FAILED: A6 other business took an item'; end if;
  select count(*) into n from public.action_assignees(org_a);
  if n <> 0 then raise exception 'ACTION CENTRE TEST FAILED: A6 other business listed assignees'; end if;
  reset role;
  -- …and an item that does not exist cannot be given a state
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  ok := false;
  begin perform public.set_action_item(org_a, 'task_overdue', gen_random_uuid(), 'take');
  exception when no_data_found then ok := true; end;
  if not ok then raise exception 'ACTION CENTRE TEST FAILED: A6 state for a missing item'; end if;
  reset role;
  passed := passed + 1;

  -- A7 Rota items: pending leave and a shift nobody clocked in for show for the
  --    manager, not for the team member
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  insert into public.leave_requests (organisation_id, leave_type_id, starts_on, ends_on)
  select org_a, lt.id, current_date + 20, current_date + 21
  from public.leave_types lt where lt.organisation_id = org_a and lt.system_key = 'holiday'
  returning id into lr;
  reset role;
  insert into public.shifts (organisation_id, location_id, membership_id, starts_at, ends_at, status, published_at, created_by)
  values (org_a, loc, ms, now() - interval '40 minutes', now() + interval '4 hours', 'published', now() - interval '1 day', ua)
  returning id into sh;
  -- New shifts are saved as drafts; publish it as the rota's Publish does.
  update public.shifts set status = 'published', published_at = now() - interval '1 day' where id = sh;
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  select count(*) into n from public.action_centre(org_a)
   where (kind = 'leave_pending' and ref_id = lr) or (kind = 'clock_in_missing' and ref_id = sh and severity = 1);
  if n <> 2 then raise exception 'ACTION CENTRE TEST FAILED: A7 manager sees % of 2 rota items', n; end if;
  reset role;
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  select count(*) into n from public.action_centre(org_a) where kind in ('leave_pending', 'clock_in_missing');
  if n <> 0 then raise exception 'ACTION CENTRE TEST FAILED: A7 team member sees rota items'; end if;
  reset role;
  passed := passed + 1;

  -- A8 Escalation alerts: the owner (actions.escalations) is told once about urgent
  --    items open longer than "alert after" (1 h here); the manager is not
  perform private.action_escalation_sweep();
  select count(*) into n from public.notifications
   where recipient_id = ua and organisation_id = org_a and kind = 'action.escalated';
  if n <> 1 then raise exception 'ACTION CENTRE TEST FAILED: A8 owner got % alerts', n; end if;
  select count(*) into n from private.action_alerts where organisation_id = org_a and user_id = ua and ref_id = task_old;
  if n <> 1 then raise exception 'ACTION CENTRE TEST FAILED: A8 old task not in the alert'; end if;
  select count(*) into n from private.action_alerts where organisation_id = org_a and ref_id = task_new;
  if n <> 0 then raise exception 'ACTION CENTRE TEST FAILED: A8 recent item alerted'; end if;
  perform private.action_escalation_sweep();
  select count(*) into n from public.notifications
   where recipient_id = ua and organisation_id = org_a and kind = 'action.escalated';
  if n <> 1 then raise exception 'ACTION CENTRE TEST FAILED: A8 alert repeated'; end if;
  select count(*) into n from public.notifications
   where recipient_id = um and organisation_id = org_a and kind = 'action.escalated';
  if n <> 0 then raise exception 'ACTION CENTRE TEST FAILED: A8 manager without the permission alerted'; end if;
  if current_user <> 'postgres' then raise exception 'ACTION CENTRE TEST FAILED: A8 role left as %', current_user; end if;
  passed := passed + 1;

  -- A9 Grants: nothing for anon; the sweep is not callable by signed-in users
  if has_function_privilege('anon', 'public.action_centre(uuid)', 'execute')
     or has_function_privilege('anon', 'public.set_action_item(uuid, text, uuid, text, uuid, timestamptz, text)', 'execute')
     or has_function_privilege('authenticated', 'private.action_escalation_sweep()', 'execute')
     or has_table_privilege('anon', 'public.action_item_states', 'select')
     or has_table_privilege('authenticated', 'public.action_item_states', 'delete') then
    raise exception 'ACTION CENTRE TEST FAILED: A9 grants';
  end if;
  passed := passed + 1;

  -- A10 One list, one count (Sunrise, 24/12/2026): for an approver, the seven kinds in My work's
  --     "To approve" that approvals_count also counts give the same number (an issue counts
  --     there only while nobody is given it)
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  insert into public.availability (organisation_id, weekday) values (org_a, 7);
  reset role;
  insert into public.incident_reports (organisation_id, location_id, kind, severity, title, reported_by)
  values (org_a, loc, 'other', 'medium', 'AC issue nobody has', us);
  insert into public.incident_reports (organisation_id, location_id, kind, severity, title, reported_by, assigned_to)
  values (org_a, loc, 'other', 'medium', 'AC issue given to the manager', us, um);
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  select count(*) into n from public.action_centre(org_a) a
   where a.kind in ('sop_review', 'handover_unacknowledged', 'leave_pending', 'claim_pending', 'swap_pending', 'availability_pending')
      or (a.kind = 'incident_open' and exists (
            select 1 from public.incident_reports r where r.id = a.ref_id and r.assigned_to is null));
  if n < 3 or n <> public.approvals_count(org_a) then
    raise exception 'ACTION CENTRE TEST FAILED: A10 list has %, approvals_count %', n, public.approvals_count(org_a);
  end if;
  reset role;
  passed := passed + 1;

  raise exception 'ACTION CENTRE TESTS PASSED (%/10)', passed;
end
$t$;
