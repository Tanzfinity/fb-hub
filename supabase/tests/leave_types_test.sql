-- F&B Hub · Stage H3a leave types and bank holidays tests
-- Self-rolling-back. success → "LEAVE TYPES TESTS PASSED". Development database only.
do $t$
declare
  ua uuid := gen_random_uuid(); us uuid := gen_random_uuid(); ub uuid := gen_random_uuid();
  sfx text := substr(md5(random()::text), 1, 8);
  org_a uuid; org_b uuid; loc uuid; ma uuid; ms uuid;
  t_hol uuid; t_noshow uuid; t_custom uuid; lv uuid; n int; ok boolean; passed int := 0; k text;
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
  insert into public.memberships (organisation_id, user_id, role_id)
  select org_a, us, r.id from public.roles r where r.organisation_id = org_a and r.key = 'team_member';
  select id into ms from public.memberships where organisation_id = org_a and user_id = us;
  select id into ma from public.memberships where organisation_id = org_a and user_id = ua;
  insert into public.employee_assignments (organisation_id, membership_id, location_id) values (org_a, ms, loc);
  select id into t_hol from public.leave_types where organisation_id = org_a and system_key = 'holiday';
  select id into t_noshow from public.leave_types where organisation_id = org_a and system_key = 'no_show';

  -- L1 A new workspace gets the nine UK defaults and no sickness type
  select count(*) into n from public.leave_types where organisation_id = org_a;
  if n <> 9 then raise exception 'LEAVE TYPES TEST FAILED: L1 % default types', n; end if;
  select count(*) into n from public.leave_types where organisation_id = org_a and name ilike '%sick%';
  if n <> 0 then raise exception 'LEAVE TYPES TEST FAILED: L1 a sickness type was added'; end if;
  passed := passed + 1;

  -- L2 Staff read types but cannot add or change them; the owner can
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  select count(*) into n from public.leave_types where organisation_id = org_a;
  if n <> 9 then raise exception 'LEAVE TYPES TEST FAILED: L2 staff see % types', n; end if;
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

  reset role;
  raise exception 'LEAVE TYPES TESTS PASSED: % of 8 checks (all changes rolled back)', passed;
end $t$;
