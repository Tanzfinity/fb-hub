-- Taventra Hub · Rota versions tests: changes to published shifts wait for the
-- next publication, removals are kept in the history and announced on publishing,
-- reverting, saving changes in one transaction, overrides and isolation.
-- Self-rolling-back. success → "ROTA VERSIONS TESTS PASSED". Development database only.
do $t$
declare
  uo uuid := gen_random_uuid(); um uuid := gen_random_uuid(); uk uuid := gen_random_uuid();
  ub uuid := gen_random_uuid(); ux uuid := gen_random_uuid();
  sfx text := substr(md5(random()::text), 1, 8);
  org_a uuid; org_b uuid; loc uuid; kitchen uuid; mo uuid; mm uuid; mk uuid; mb uuid;
  s1 uuid; s2 uuid; s3 uuid; n int; ok boolean; passed int := 0; v jsonb;
  c_o text := json_build_object('sub', uo, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_m text := json_build_object('sub', um, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_k text := json_build_object('sub', uk, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_x text := json_build_object('sub', ux, 'role', 'authenticated', 'aal', 'aal1')::text;
  mon date := (date_trunc('week', (now() at time zone 'Europe/London'))::date + 7);
  t0 timestamptz := ((date_trunc('week', (now() at time zone 'Europe/London'))::date + 8)::timestamp + interval '9 hours') at time zone 'Europe/London';
begin
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select x, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'rv-' || substr(x::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[uo, um, uk, ub, ux]) as x;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;

  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  select id into org_a from public.create_organisation('Versions A', 'rv-a-' || sfx, '{restaurant}', 'Site A');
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
  -- Module plans: grant every available module (fixture only)
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source)
  select org_a, 'module', key, 'manual' from public.modules where status = 'available';
  perform set_config('request.jwt.claims', c_x, true);
  set local role authenticated;
  select id into org_b from public.create_organisation('Versions B', 'rv-b-' || sfx, '{restaurant}', 'Site B');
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
  -- Module plans: grant every available module (fixture only)
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source)
  select org_b, 'module', key, 'manual' from public.modules where status = 'available';
  perform set_config('request.jwt.claims', c_o, true);
  insert into public.organisation_modules (organisation_id, module_key)
  select o, m from unnest(array[org_a, org_b]) o cross join unnest(array['staff','rota']) with ordinality m(m, i)
  order by i on conflict do nothing;
  insert into public.departments (organisation_id, location_id, name, kind) values (org_a, loc, 'Kitchen', 'kitchen') returning id into kitchen;
  insert into public.memberships (organisation_id, user_id, role_id)
  select org_a, x.u, r.id from (values (um, 'department_manager'), (uk, 'team_member'), (ub, 'team_member')) x(u, k)
  join public.roles r on r.organisation_id = org_a and r.key = x.k;
  select id into mo from public.memberships where organisation_id = org_a and user_id = uo;
  select id into mm from public.memberships where organisation_id = org_a and user_id = um;
  select id into mk from public.memberships where organisation_id = org_a and user_id = uk;
  select id into mb from public.memberships where organisation_id = org_a and user_id = ub;
  insert into public.employee_assignments (organisation_id, membership_id, location_id, department_id)
  values (org_a, mm, loc, kitchen), (org_a, mk, loc, kitchen), (org_a, mb, loc, kitchen);

  -- Two shifts for the cook, published by the owner
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  insert into public.shifts (organisation_id, location_id, department_id, membership_id, starts_at, ends_at)
  values (org_a, loc, kitchen, mk, t0, t0 + interval '8 hours') returning id into s1;
  insert into public.shifts (organisation_id, location_id, department_id, membership_id, starts_at, ends_at)
  values (org_a, loc, kitchen, mk, t0 + interval '1 day', t0 + interval '1 day 8 hours') returning id into s2;
  perform public.publish_rota(org_a, loc, mon);
  reset role;
  if (select count(*) from public.shifts where id in (s1, s2) and status = 'published' and published_version is not null
      and not changed_since_publish) <> 2 then
    raise exception 'ROTA VERSIONS TEST FAILED: V0 publishing did not record the published version';
  end if;
  if (select count(*) from public.rota_publications where organisation_id = org_a and new_count = 2) <> 1 then
    raise exception 'ROTA VERSIONS TEST FAILED: V0 no publication snapshot';
  end if;

  -- V1 Changing a published shift marks it changed and tells nobody yet
  delete from public.notifications where organisation_id = org_a;
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  update public.shifts set starts_at = t0 + interval '1 hour' where id = s1;
  reset role;
  select count(*) into n from public.notifications where organisation_id = org_a;
  if n <> 0 or not (select changed_since_publish from public.shifts where id = s1)
     or (select (published_version ->> 'starts_at')::timestamptz from public.shifts where id = s1) <> t0 then
    raise exception 'ROTA VERSIONS TEST FAILED: V1 change announced early or not tracked (% notifications)', n;
  end if;
  if (select count(*) from public.shift_history where shift_id = s1 and action = 'changed') <> 1 then
    raise exception 'ROTA VERSIONS TEST FAILED: V1 change not in the history';
  end if;
  passed := passed + 1;

  -- V2 Changing it back clears the mark
  update public.shifts set starts_at = t0 where id = s1;
  if (select changed_since_publish from public.shifts where id = s1) then
    raise exception 'ROTA VERSIONS TEST FAILED: V2 shift back to its published version is still marked changed';
  end if;
  update public.shifts set starts_at = t0 + interval '1 hour' where id = s1;
  passed := passed + 1;

  -- V3 Taking a published shift off keeps it in the history, unannounced; the person cannot see it yet
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  delete from public.shifts where id = s2;
  reset role;
  if (select count(*) from public.shift_history where shift_id = s2 and action = 'cancelled' and was_published
      and announced_at is null and before ->> 'starts_at' is not null) <> 1 then
    raise exception 'ROTA VERSIONS TEST FAILED: V3 removal not kept in the history';
  end if;
  perform set_config('request.jwt.claims', c_k, true);
  set local role authenticated;
  select count(*) into n from public.shift_history where shift_id = s2;
  reset role;
  if n <> 0 then raise exception 'ROTA VERSIONS TEST FAILED: V3 person sees an unannounced removal'; end if;
  passed := passed + 1;

  -- V4 Reverting restores the published versions, takes drafts off and brings removed shifts back
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  insert into public.shifts (organisation_id, location_id, department_id, membership_id, starts_at, ends_at)
  values (org_a, loc, kitchen, mb, t0 + interval '2 days', t0 + interval '2 days 6 hours') returning id into s3;
  v := public.revert_rota_week(org_a, loc, mon);
  reset role;
  if (v ->> 'reverted')::int <> 1 or (v ->> 'drafts')::int <> 1 or (v ->> 'restored')::int <> 1
     or (select starts_at from public.shifts where id = s1) <> t0
     or (select changed_since_publish from public.shifts where id = s1)
     or not exists (select 1 from public.shifts where id = s2 and status = 'published' and membership_id = mk)
     or exists (select 1 from public.shifts where id = s3)
     or not exists (select 1 from public.shift_history where shift_id = s3 and action = 'reverted') then
    raise exception 'ROTA VERSIONS TEST FAILED: V4 revert gave %', v;
  end if;
  select count(*) into n from public.notifications where organisation_id = org_a;
  if n <> 0 then raise exception 'ROTA VERSIONS TEST FAILED: V4 revert sent % notifications', n; end if;
  passed := passed + 1;

  -- V5 Publishing announces changes and removals, and records the counts
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  update public.shifts set ends_at = t0 + interval '9 hours' where id = s1;
  delete from public.shifts where id = s2;
  n := public.publish_rota(org_a, loc, mon);
  reset role;
  if n <> 2
     or (select count(*) from public.notifications where organisation_id = org_a and recipient_id = uk and kind = 'shift.changed') <> 1
     or (select count(*) from public.notifications where organisation_id = org_a and recipient_id = uk and kind = 'shift.removed') <> 1
     or (select changed_since_publish from public.shifts where id = s1)
     or (select (previous_version ->> 'ends_at')::timestamptz from public.shifts where id = s1) <> t0 + interval '8 hours'
     or (select count(*) from public.rota_publications where organisation_id = org_a and changed_count = 1 and cancelled_count = 1) <> 1 then
    raise exception 'ROTA VERSIONS TEST FAILED: V5 publishing changes (%)', n;
  end if;
  perform set_config('request.jwt.claims', c_k, true);
  set local role authenticated;
  select count(*) into n from public.shift_history where shift_id = s2 and action = 'cancelled';
  reset role;
  if n <> 1 then raise exception 'ROTA VERSIONS TEST FAILED: V5 person sees % removals (expected 1)', n; end if;
  passed := passed + 1;

  -- V6 Saving changes is all or nothing
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  ok := false;
  begin
    perform public.apply_rota_changes(org_a, jsonb_build_array(
      jsonb_build_object('op', 'insert', 'location_id', loc, 'department_id', kitchen, 'membership_id', mb,
                         'starts_at', t0 + interval '3 days', 'ends_at', t0 + interval '3 days 5 hours', 'break_minutes', 0),
      jsonb_build_object('op', 'cancel', 'id', gen_random_uuid())));
  exception when others then ok := true; end;
  select count(*) into n from public.shifts where membership_id = mb;
  v := public.apply_rota_changes(org_a, jsonb_build_array(
      jsonb_build_object('op', 'insert', 'location_id', loc, 'department_id', kitchen, 'membership_id', mb,
                         'starts_at', t0 + interval '3 days', 'ends_at', t0 + interval '3 days 5 hours', 'break_minutes', 0),
      jsonb_build_object('op', 'day_off', 'membership_id', mb, 'day', mon + 5, 'off', true)));
  reset role;
  if not ok or n <> 0 or (v ->> 'applied')::int <> 2
     or (select count(*) from public.shifts where membership_id = mb) <> 1
     or (select count(*) from public.rota_days_off where membership_id = mb) <> 1 then
    raise exception 'ROTA VERSIONS TEST FAILED: V6 partial save (% %)', n, v;
  end if;
  passed := passed + 1;

  -- V7 A team member cannot save rota changes
  perform set_config('request.jwt.claims', c_k, true);
  set local role authenticated;
  ok := false;
  begin
    perform public.apply_rota_changes(org_a, jsonb_build_array(jsonb_build_object('op', 'cancel', 'id', s1)));
  exception when others then ok := true; end;
  reset role;
  if not ok or not exists (select 1 from public.shifts where id = s1) then
    raise exception 'ROTA VERSIONS TEST FAILED: V7 team member changed the rota';
  end if;
  passed := passed + 1;

  -- V8 Only people allowed to override can record one; it cannot be changed
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  ok := false;
  begin
    insert into public.rota_overrides (organisation_id, location_id, shift_id, membership_id, rule, reason, context)
    values (org_a, loc, s1, mk, 'rest_between', 'Cover for illness', 'save');
  exception when insufficient_privilege then ok := true; end;
  reset role;
  if not ok then raise exception 'ROTA VERSIONS TEST FAILED: V8 department manager recorded an override'; end if;
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  insert into public.rota_overrides (organisation_id, location_id, shift_id, membership_id, rule, reason, context)
  values (org_a, loc, s1, mk, 'rest_between', 'Cover for illness', 'save');
  ok := false;
  begin update public.rota_overrides set reason = 'changed' where organisation_id = org_a;
  exception when insufficient_privilege then ok := true; end;
  reset role;
  if not ok or (select overridden_by from public.rota_overrides where organisation_id = org_a) <> uo then
    raise exception 'ROTA VERSIONS TEST FAILED: V8 override not recorded as made or could be changed';
  end if;
  passed := passed + 1;

  -- V9 Validation rules only accept known checks and levels
  ok := false;
  begin
    update public.rota_settings set validation_rules = '{"rest_between":"ignore"}' where organisation_id = org_a;
    if not found then
      insert into public.rota_settings (organisation_id, validation_rules) values (org_a, '{"rest_between":"ignore"}');
    end if;
  exception when check_violation then ok := true; end;
  if not ok then raise exception 'ROTA VERSIONS TEST FAILED: V9 bad validation level accepted'; end if;
  passed := passed + 1;

  -- V10 Another organisation sees no history, publications or overrides
  perform set_config('request.jwt.claims', c_x, true);
  set local role authenticated;
  select (select count(*) from public.shift_history where organisation_id = org_a)
       + (select count(*) from public.rota_publications where organisation_id = org_a)
       + (select count(*) from public.rota_overrides where organisation_id = org_a) into n;
  ok := false;
  begin perform public.revert_rota_week(org_a, loc, mon); exception when insufficient_privilege then ok := true; end;
  reset role;
  if n <> 0 or not ok then raise exception 'ROTA VERSIONS TEST FAILED: V10 cross-organisation access (%)', n; end if;
  if has_table_privilege('anon', 'public.shift_history', 'select')
     or has_table_privilege('authenticated', 'public.shift_history', 'insert')
     or has_table_privilege('authenticated', 'public.rota_publications', 'insert') then
    raise exception 'ROTA VERSIONS TEST FAILED: V10 unexpected table privileges';
  end if;
  passed := passed + 1;

  -- V11 Removing a property (and an organisation) with shifts still works
  delete from public.locations where id = loc;
  if exists (select 1 from public.shifts where location_id = loc)
     or exists (select 1 from public.shift_history where location_id = loc) then
    raise exception 'ROTA VERSIONS TEST FAILED: V11 shifts or history left after removing the property';
  end if;
  delete from public.organisations where id = org_a;
  passed := passed + 1;

  raise exception 'ROTA VERSIONS TESTS PASSED (%/11)', passed;
end;
$t$;
