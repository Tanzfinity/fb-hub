-- F&B Hub · Stage H3a leave types and bank holidays tests
-- Self-rolling-back. success → "LEAVE TYPES TESTS PASSED". Development database only.
do $t$
declare
  ua uuid := gen_random_uuid(); us uuid := gen_random_uuid(); ub uuid := gen_random_uuid();
  sfx text := substr(md5(random()::text), 1, 8);
  org_a uuid; org_b uuid; loc uuid; ma uuid; ms uuid;
  t_hol uuid; t_noshow uuid; t_custom uuid; t_abs uuid; t_sick uuid; lv uuid; n int; ok boolean; passed int := 0; k text;
  d date := current_date + 70; r jsonb;
  c_a text := json_build_object('sub', ua, 'role', 'authenticated')::text;
  c_s text := json_build_object('sub', us, 'role', 'authenticated')::text;
  c_b text := json_build_object('sub', ub, 'role', 'authenticated')::text;
begin
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select x, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'lt-' || substr(x::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[ua, us, ub]) as x;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;

  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  select id into org_a from public.create_organisation('LT Org A', 'lt-a-' || sfx, '{restaurant}', 'Site A1');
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
  insert into public.memberships (organisation_id, user_id, role_id)
  select org_a, us, r.id from public.roles r where r.organisation_id = org_a and r.key = 'team_member';
  select id into ms from public.memberships where organisation_id = org_a and user_id = us;
  select id into ma from public.memberships where organisation_id = org_a and user_id = ua;
  insert into public.employee_assignments (organisation_id, membership_id, location_id) values (org_a, ms, loc);
  select id into t_hol from public.leave_types where organisation_id = org_a and system_key = 'holiday';
  select id into t_noshow from public.leave_types where organisation_id = org_a and system_key = 'no_show';

  select id into t_abs from public.leave_types where organisation_id = org_a and system_key = 'absence';
  select id into t_sick from public.leave_types where organisation_id = org_a and system_key = 'sick';

  -- L1 A new workspace gets the owner's ten defaults; sick leave asks for no reason
  select count(*) into n from public.leave_types where organisation_id = org_a and archived_at is null;
  if n <> 10 then raise exception 'LEAVE TYPES TEST FAILED: L1 % default types', n; end if;
  select count(*) into n from public.leave_types
    where id = t_sick and name = 'Statutory sick leave' and not reason_required and not staff_can_request;
  if n <> 1 then raise exception 'LEAVE TYPES TEST FAILED: L1 sick leave type wrong'; end if;
  select count(*) into n from public.leave_types where organisation_id = org_a and reason_required;
  if n <> 3 then raise exception 'LEAVE TYPES TEST FAILED: L1 % types need a reason', n; end if;
  passed := passed + 1;

  -- L2 Staff read types but cannot add or change them; the owner can
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  select count(*) into n from public.leave_types where organisation_id = org_a;
  if n <> 10 then raise exception 'LEAVE TYPES TEST FAILED: L2 staff see % types', n; end if;
  ok := false;
  begin insert into public.leave_types (organisation_id, name) values (org_a, 'Duvet day');
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'LEAVE TYPES TEST FAILED: L2 staff added a type'; end if;
  update public.leave_types set pay_multiplier = 2 where id = t_hol;
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'LEAVE TYPES TEST FAILED: L2 staff changed a type'; end if;
  reset role;
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  insert into public.leave_types (organisation_id, name, pay_type, needs_approval)
  values (org_a, 'Study leave', 'paid', false) returning id into t_custom;
  passed := passed + 1;

  -- L3 A type that needs no approval is approved at once; `kind` follows the type;
  --    staff cannot ask for manager-only types
  reset role;
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  insert into public.leave_requests (organisation_id, leave_type_id, starts_on, ends_on)
  values (org_a, t_custom, current_date + 20, current_date + 20) returning id into lv;
  select count(*) into n from public.leave_requests where id = lv and status = 'approved' and kind = 'other';
  if n <> 1 then raise exception 'LEAVE TYPES TEST FAILED: L3 no-approval type not approved at once'; end if;
  insert into public.leave_requests (organisation_id, leave_type_id, starts_on, ends_on)
  values (org_a, t_hol, current_date + 30, current_date + 31) returning id into lv;
  select count(*) into n from public.leave_requests where id = lv and status = 'pending' and kind = 'annual_leave';
  if n <> 1 then raise exception 'LEAVE TYPES TEST FAILED: L3 holiday not pending annual leave'; end if;
  ok := false;
  begin
    insert into public.leave_requests (organisation_id, leave_type_id, starts_on, ends_on)
    values (org_a, t_noshow, current_date, current_date);
  exception when raise_exception then ok := true; end;
  if not ok then raise exception 'LEAVE TYPES TEST FAILED: L3 staff recorded a no-show'; end if;
  passed := passed + 1;

  -- L4 Managers record absences for their team (approved, person told); staff cannot; nobody records their own
  ok := false;
  begin perform public.record_leave(org_a, ms, t_noshow, current_date - 1, current_date - 1);
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'LEAVE TYPES TEST FAILED: L4 staff used record_leave'; end if;
  reset role;
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  lv := public.record_leave(org_a, ms, t_noshow, current_date - 1, current_date - 1, null, 'Did not arrive');
  select count(*) into n from public.leave_requests
    where id = lv and membership_id = ms and status = 'approved' and recorded_by = ua and kind = 'unpaid';
  if n <> 1 then raise exception 'LEAVE TYPES TEST FAILED: L4 recorded absence wrong'; end if;
  ok := false;
  begin perform public.record_leave(org_a, ma, t_hol, current_date + 5, current_date + 5);
  exception when raise_exception then ok := true; end;
  if not ok then raise exception 'LEAVE TYPES TEST FAILED: L4 owner recorded own leave'; end if;
  reset role;
  select count(*) into n from public.notifications where recipient_id = us and kind = 'leave.decided';
  if n <> 1 then raise exception 'LEAVE TYPES TEST FAILED: L4 person not told (% notifications)', n; end if;
  passed := passed + 1;

  -- L5 The person cannot withdraw a no-show recorded against them; the manager can
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  ok := false;
  begin update public.leave_requests set status = 'cancelled' where id = lv;
  exception when raise_exception then ok := true; end;
  if not ok then raise exception 'LEAVE TYPES TEST FAILED: L5 person withdrew a recorded no-show'; end if;
  reset role;
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  update public.leave_requests set status = 'cancelled' where id = lv;
  select count(*) into n from public.leave_requests where id = lv and status = 'cancelled';
  if n <> 1 then raise exception 'LEAVE TYPES TEST FAILED: L5 manager could not withdraw a recorded absence'; end if;
  passed := passed + 1;

  -- L6 A type in use cannot be deleted; it can be archived, and archived types cannot be used
  ok := false;
  begin delete from public.leave_types where id = t_custom;
  exception when foreign_key_violation then ok := true; end;
  if not ok then raise exception 'LEAVE TYPES TEST FAILED: L6 deleted a type in use'; end if;
  update public.leave_types set archived_at = now() where id = t_custom;
  reset role;
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  ok := false;
  begin
    insert into public.leave_requests (organisation_id, leave_type_id, starts_on, ends_on)
    values (org_a, t_custom, current_date + 40, current_date + 40);
  exception when raise_exception then ok := true; end;
  if not ok then raise exception 'LEAVE TYPES TEST FAILED: L6 archived type used'; end if;
  passed := passed + 1;

  -- L7 Bank holidays: staff read, only managers add; one per date
  ok := false;
  begin insert into public.bank_holidays (organisation_id, holiday_on, name) values (org_a, date '2027-01-01', 'New Year''s Day');
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'LEAVE TYPES TEST FAILED: L7 staff added a bank holiday'; end if;
  reset role;
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  insert into public.bank_holidays (organisation_id, holiday_on, name) values (org_a, date '2027-01-01', 'New Year''s Day');
  ok := false;
  begin insert into public.bank_holidays (organisation_id, holiday_on, name) values (org_a, date '2027-01-01', 'Again');
  exception when unique_violation then ok := true; end;
  if not ok then raise exception 'LEAVE TYPES TEST FAILED: L7 duplicate bank holiday'; end if;
  reset role;
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  select count(*) into n from public.bank_holidays where organisation_id = org_a;
  if n <> 1 then raise exception 'LEAVE TYPES TEST FAILED: L7 staff see % bank holidays', n; end if;
  passed := passed + 1;

  -- L8 Another organisation sees and changes nothing
  reset role;
  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  select id into org_b from public.create_organisation('LT Org B', 'lt-b-' || sfx, '{restaurant}', 'Site B1');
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
  select (select count(*) from public.leave_types where organisation_id = org_a)
       + (select count(*) from public.bank_holidays where organisation_id = org_a) into n;
  if n <> 0 then raise exception 'LEAVE TYPES TEST FAILED: L8 B sees % rows of A', n; end if;
  ok := false;
  begin perform public.record_leave(org_a, ms, t_noshow, current_date, current_date);
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'LEAVE TYPES TEST FAILED: L8 B recorded leave in A'; end if;
  ok := false;
  begin
    insert into public.leave_requests (organisation_id, leave_type_id, starts_on, ends_on)
    values (org_b, t_hol, current_date + 3, current_date + 3);
  exception when raise_exception then ok := true; end;
  if not ok then raise exception 'LEAVE TYPES TEST FAILED: L8 B used A''s leave type'; end if;
  passed := passed + 1;

  -- L9 Recording leave over shifts: vacate a full day, delete a part day's overlap, keep otherwise
  reset role;
  insert into public.organisation_modules (organisation_id, module_key)
  values (org_a, 'rota') on conflict do nothing;
  insert into public.shifts (organisation_id, location_id, membership_id, starts_at, ends_at, break_minutes)
  select org_a, loc, ms, (x.day + x.a) at time zone 'Europe/London', (x.day + x.b) at time zone 'Europe/London', 0
  from (values (d, time '09:00', time '13:00'), (d, time '17:00', time '22:00'),
               (d + 1, time '10:00', time '16:00'),
               (d + 2, time '08:00', time '11:00'), (d + 2, time '18:00', time '22:00'),
               (d + 3, time '10:00', time '16:00')) x(day, a, b);
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  r := public.record_leave_with_shifts(org_a, ms, t_hol, d, d + 1, 8, null, null, null, null, false, 'vacate');
  if (r->>'shifts')::int <> 3 then raise exception 'LEAVE TYPES TEST FAILED: L9 vacated %', r->>'shifts'; end if;
  select count(*) into n from public.shifts
    where organisation_id = org_a and membership_id is null and (starts_at at time zone 'Europe/London')::date between d and d + 1;
  if n <> 3 then raise exception 'LEAVE TYPES TEST FAILED: L9 % open shifts', n; end if;
  r := public.record_leave_with_shifts(org_a, ms, t_hol, d + 2, d + 2, 3, null, time '09:00', time '12:00', null, false, 'delete');
  select count(*) into n from public.shifts where organisation_id = org_a and membership_id = ms
    and (starts_at at time zone 'Europe/London')::date = d + 2;
  if (r->>'shifts')::int <> 1 or n <> 1 then raise exception 'LEAVE TYPES TEST FAILED: L9 part day removed %, left %', r->>'shifts', n; end if;
  select count(*) into n from public.leave_requests where id = (r->>'id')::uuid
    and start_time = time '09:00' and end_time = time '12:00' and status = 'approved';
  if n <> 1 then raise exception 'LEAVE TYPES TEST FAILED: L9 part day not saved'; end if;
  r := public.record_leave_with_shifts(org_a, ms, t_hol, d + 3, d + 3, 8, null, null, null, null, true, 'keep');
  select count(*) into n from public.shifts where organisation_id = org_a and membership_id = ms
    and (starts_at at time zone 'Europe/London')::date = d + 3;
  if (r->>'shifts')::int <> 0 or n <> 1 then raise exception 'LEAVE TYPES TEST FAILED: L9 keep changed shifts'; end if;
  select count(*) into n from public.leave_requests where id = (r->>'id')::uuid and status = 'pending';
  if n <> 1 then raise exception 'LEAVE TYPES TEST FAILED: L9 not created as pending'; end if;
  ok := false;
  begin perform public.record_leave_with_shifts(org_a, ms, t_hol, d + 4, d + 4, 8, null, null, null, null, false, 'shred');
  exception when invalid_parameter_value then ok := true; end;
  if not ok then raise exception 'LEAVE TYPES TEST FAILED: L9 accepted an unknown choice'; end if;
  passed := passed + 1;

  -- L10 Some types need a reason; sick leave records only that the person was off
  ok := false;
  begin perform public.record_leave(org_a, ms, t_abs, d + 5, d + 5);
  exception when raise_exception then ok := true; end;
  if not ok then raise exception 'LEAVE TYPES TEST FAILED: L10 absence without a reason'; end if;
  lv := public.record_leave(org_a, ms, t_abs, d + 5, d + 5, null, 'Car broke down');
  lv := public.record_leave(org_a, ms, t_sick, d + 6, d + 8);
  select count(*) into n from public.leave_requests where id = lv and status = 'approved' and note is null;
  if n <> 1 then raise exception 'LEAVE TYPES TEST FAILED: L10 sick leave not recorded'; end if;
  passed := passed + 1;

  -- L11 A manager deletes a staff member's own request and the person is told;
  --     the person cannot delete leave a manager recorded, but can cancel their own request
  reset role;
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  insert into public.leave_requests (organisation_id, leave_type_id, starts_on, ends_on)
  values (org_a, t_hol, d + 20, d + 20) returning id into lv;
  ok := false;
  begin update public.leave_requests set status = 'cancelled' where id = (r->>'id')::uuid;
  exception when raise_exception then ok := true; end;
  if not ok then raise exception 'LEAVE TYPES TEST FAILED: L11 person deleted recorded leave'; end if;
  reset role;
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  update public.leave_requests set status = 'cancelled' where id = lv;
  reset role;
  select count(*) into n from public.notifications
    where recipient_id = us and title like 'Holiday leave deleted by a manager:%';
  if n <> 1 then raise exception 'LEAVE TYPES TEST FAILED: L11 person not told of deletion (%)', n; end if;
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  insert into public.leave_requests (organisation_id, leave_type_id, starts_on, ends_on)
  values (org_a, t_hol, d + 21, d + 21) returning id into lv;
  update public.leave_requests set status = 'cancelled' where id = lv;
  select count(*) into n from public.leave_requests where id = lv and status = 'cancelled';
  if n <> 1 then raise exception 'LEAVE TYPES TEST FAILED: L11 person could not cancel own request'; end if;
  passed := passed + 1;

  -- L12 Staff and other organisations cannot record leave over shifts
  ok := false;
  begin perform public.record_leave_with_shifts(org_a, ms, t_hol, d + 30, d + 30, 8, null, null, null, null, false, 'delete');
  exception when insufficient_privilege or raise_exception then ok := true; end;
  if not ok then raise exception 'LEAVE TYPES TEST FAILED: L12 staff recorded leave over shifts'; end if;
  reset role;
  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  ok := false;
  begin perform public.record_leave_with_shifts(org_a, ms, t_hol, d + 30, d + 30, 8, null, null, null, null, false, 'delete');
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'LEAVE TYPES TEST FAILED: L12 B recorded leave in A'; end if;
  select count(*) into n from public.shifts where organisation_id = org_a;
  if n <> 0 then raise exception 'LEAVE TYPES TEST FAILED: L12 B sees A''s shifts'; end if;
  passed := passed + 1;

  reset role;
  raise exception 'LEAVE TYPES TESTS PASSED: % of 12 checks (all changes rolled back)', passed;
end $t$;
