-- Taventra Hub · Staff added from another property of the same business (owner, 26/12/2026).
-- A manager of one property may give somebody who works at another one a second place of work at
-- their own. It gives the manager the work at that property, never authority over the person.
--   OP1  The add: directly or through set_member_departments, marked, in the audit log, home unchanged.
--   OP2  Out of reach stays out of reach: owners, people with access to all properties, suspended,
--        left or deleted people, people without a place of work, a role above the manager's own, a
--        property the manager does not run, a person of another business. A department lead adds only
--        to the own department.
--   OP3  The manager changes and removes only that place; the mark cannot be written; the home stays.
--   OP4  Nothing over the person: role, access, dates, deleting, request history, whole roles.
--   OP5  None of the person's records: staff profile, certificates, skills, onboarding, leave,
--        availability, contract, days off, clock-in PIN; none can be written either.
--   OP6  What the work needs: shifts, days away without a reason, time at this property only, swaps,
--        shift claims, the under-18 mark.
--   OP7  The managers of the first property keep everything; leave requests do not go to the second.
--   OP8  The person and the managers of the first property are told, once.
--   OP9  The search: names, job and properties; nobody who cannot be added; managers only.
--   OP10 Somebody who stops at the first property belongs to the second, home included.
--   OP11 Somebody the owner placed at two properties stays within reach of both managers.
--   OP12 An accepted invitation or import follows the same rule; new people are as before.
--   OP13 Another business sees and adds nobody.
-- Self-rolling-back. success → "OTHER PROPERTY STAFF TESTS PASSED (13/13)". Development database only.
create function pg_temp.op_try(q text) returns text language plpgsql as $f$
declare n int; h text;
begin
  execute q; get diagnostics n = row_count; return 'ok ' || n;
exception when others then
  get stacked diagnostics h = pg_exception_hint;
  return sqlstate || coalesce(nullif(' ' || h, ' '), '');
end $f$;
create function pg_temp.op_as(u uuid, aal text default 'aal1') returns void language sql as $f$
  select set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated', 'aal', aal)::text, true)
$f$;

do $t$
declare
  sfx text := substr(md5(random()::text), 1, 8);
  uo uuid := gen_random_uuid(); ua uuid := gen_random_uuid(); ub uuid := gen_random_uuid(); ul uuid := gen_random_uuid();
  up uuid := gen_random_uuid(); u2 uuid := gen_random_uuid(); u3 uuid := gen_random_uuid(); us uuid := gen_random_uuid();
  ue uuid := gen_random_uuid(); ud uuid := gen_random_uuid(); un uuid := gen_random_uuid(); uh uuid := gen_random_uuid();
  ut uuid := gen_random_uuid(); ui uuid := gen_random_uuid(); uj uuid := gen_random_uuid(); uk uuid := gen_random_uuid();
  ux uuid := gen_random_uuid();
  org uuid; orgx uuid; la uuid; lb uuid; lx uuid; da uuid; bar uuid; kit uuid;
  r_gm uuid; r_team uuid; r_dept uuid; r_high uuid;
  mo uuid; ma uuid; mb uuid; ml uuid; mp uuid; m2 uuid; m3 uuid; ms uuid; me uuid; md uuid; mn uuid; mh uuid;
  mt uuid; mi uuid; mj uuid; mx uuid;
  rowa uuid; rowb uuid; pos uuid; pos2 uuid; sk uuid; st uuid; lt uuid; lr uuid;
  s_a uuid; s_b uuid; s_t uuid; s_c uuid; te_a uuid; te_b uuid; sw uuid; cl uuid;
  mon date := date_trunc('week', now() at time zone 'Europe/London')::date;
  n int; r text; x record; tok text := repeat('t', 32) || substr(md5(random()::text), 1, 8); passed int := 0;
begin
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select y, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'op-' || substr(y::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[uo, ua, ub, ul, up, u2, u3, us, ue, ud, un, uh, ut, ui, uj, uk, ux]) y;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;
  perform pg_temp.op_as(uo);
  set local role authenticated;
  select id into org from public.create_organisation('OP Org', 'op-' || sfx, '{restaurant}', 'OP Alpha');
  reset role;
  perform pg_temp.op_as(ux);
  set local role authenticated;
  select id into orgx from public.create_organisation('OP Other', 'op-x-' || sfx, '{restaurant}', 'OP Elsewhere');
  reset role;
  perform set_config('request.jwt.claims', '', true);
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source)
  select org, 'module', key, 'manual' from public.modules where status = 'available';
  insert into public.organisation_modules (organisation_id, module_key)
  select org, k from unnest(array['rota', 'staff', 'time_attendance', 'hr_pay']) k on conflict do nothing;

  select id into la from public.locations where organisation_id = org;
  select id into lx from public.locations where organisation_id = orgx;
  insert into public.locations (organisation_id, name) values (org, 'OP Beta') returning id into lb;
  insert into public.departments (organisation_id, location_id, name, kind) values (org, la, 'OP Alpha kitchen', 'kitchen') returning id into da;
  insert into public.departments (organisation_id, location_id, name, kind) values (org, lb, 'OP Bar', 'bar') returning id into bar;
  insert into public.departments (organisation_id, location_id, name, kind) values (org, lb, 'OP Kitchen', 'kitchen') returning id into kit;
  select id into r_gm from public.roles where organisation_id = org and key = 'general_manager';
  select id into r_team from public.roles where organisation_id = org and key = 'team_member';
  insert into public.roles (organisation_id, key, name) values (org, 'op_dept_' || sfx, 'OP lead') returning id into r_dept;
  insert into public.role_permissions (organisation_id, role_id, permission_key)
  select org, r_dept, k from (select permission_key k from public.role_permissions where role_id = r_team union select 'people.manage' union select 'people.view') y;
  insert into public.roles (organisation_id, key, name) values (org, 'op_high_' || sfx, 'OP higher') returning id into r_high;
  insert into public.role_permissions (organisation_id, role_id, permission_key) values (org, r_high, 'hr.view');
  insert into public.job_positions (organisation_id, name) values (org, 'OP Waiter') returning id into pos;
  insert into public.job_positions (organisation_id, name) values (org, 'OP Barista') returning id into pos2;

  insert into public.profiles (id, full_name) select y.u, y.nm from (values
    (ua, 'Alma Alpha'), (ub, 'Bert Beta'), (up, 'Pat Person'), (u2, 'Tess Two'), (us, 'Sam Suspended'), (ue, 'Eli Ended'),
    (ud, 'Dee Deleted'), (un, 'Nora Nowhere'), (uh, 'Hana Higher'), (ut, 'Tim Beta'), (ui, 'Ivy Invited'), (uj, 'Jo Imported')) y(u, nm)
  on conflict (id) do update set full_name = excluded.full_name;
  select id into mo from public.memberships where organisation_id = org and user_id = uo;
  insert into public.memberships (organisation_id, user_id, role_id) values (org, ua, r_gm) returning id into ma;
  insert into public.memberships (organisation_id, user_id, role_id) values (org, ub, r_gm) returning id into mb;
  insert into public.memberships (organisation_id, user_id, role_id) values (org, ul, r_dept) returning id into ml;
  insert into public.memberships (organisation_id, user_id, role_id) values (org, up, r_team) returning id into mp;
  insert into public.memberships (organisation_id, user_id, role_id) values (org, u2, r_team) returning id into m2;
  insert into public.memberships (organisation_id, user_id, role_id) values (org, u3, r_team) returning id into m3;
  insert into public.memberships (organisation_id, user_id, role_id, status) values (org, us, r_team, 'suspended') returning id into ms;
  insert into public.memberships (organisation_id, user_id, role_id, starts_on, ends_on) values (org, ue, r_team, current_date - 60, current_date - 2) returning id into me;
  insert into public.memberships (organisation_id, user_id, role_id, status, deleted_at) values (org, ud, r_team, 'suspended', now()) returning id into md;
  insert into public.memberships (organisation_id, user_id, role_id) values (org, un, r_team) returning id into mn;
  insert into public.memberships (organisation_id, user_id, role_id) values (org, uh, r_high) returning id into mh;
  insert into public.memberships (organisation_id, user_id, role_id) values (org, ut, r_team) returning id into mt;
  insert into public.memberships (organisation_id, user_id, role_id) values (org, ui, r_team) returning id into mi;
  insert into public.memberships (organisation_id, user_id, role_id) values (org, uj, r_team) returning id into mj;
  select id into mx from public.memberships where organisation_id = orgx and user_id = ux;
  insert into public.employee_assignments (organisation_id, membership_id, location_id, department_id, is_primary, job_position_id)
  select org, y.m, y.l, y.d, true, y.p from (values
    (mo, la, null::uuid, null::uuid), (ma, la, null, null), (mb, lb, null, null), (ml, lb, bar, null), (mp, la, da, pos), (m2, la, null, null),
    (m3, la, null, null), (ms, la, null, null), (me, la, null, null), (md, la, null, null), (mh, la, null, null),
    (mt, lb, null, null), (mi, la, null, null), (mj, la, null, null)) y(m, l, d, p);
  select id into rowa from public.employee_assignments where membership_id = mp;

  -- The person's records at the first property.
  insert into public.staff_profiles (membership_id, organisation_id, phone, notes) values (mp, org, '07000 000000', 'private')
  on conflict (membership_id) do update set phone = excluded.phone;
  insert into public.certificates (organisation_id, membership_id, name) values (org, mp, 'OP certificate');
  insert into public.skills (organisation_id, name) values (org, 'OP skill') returning id into sk;
  insert into public.staff_skills (organisation_id, membership_id, skill_id, level) values (org, mp, sk, 'competent');
  select id into lt from public.leave_types where organisation_id = org and system_key = 'sick';
  alter table public.leave_requests disable trigger user;
  insert into public.leave_requests (organisation_id, membership_id, kind, leave_type_id, starts_on, ends_on, note, status)
  values (org, mp, 'other', lt, mon + 9, mon + 10, 'a private reason', 'approved') returning id into lr;
  insert into public.leave_requests (organisation_id, membership_id, kind, leave_type_id, starts_on, ends_on, status)
  values (org, mp, 'other', lt, mon + 11, mon + 11, 'pending');
  alter table public.leave_requests enable trigger user;
  alter table public.availability disable trigger user;
  insert into public.availability (organisation_id, membership_id, weekday, start_time, end_time, note, status)
  values (org, mp, 3, '09:00', '12:00', 'a private note', 'approved');
  alter table public.availability enable trigger user;
  insert into public.rota_people (membership_id, organisation_id, contracted_hours) values (mp, org, 20)
  on conflict (membership_id) do update set contracted_hours = 20;
  insert into public.rota_days_off (organisation_id, membership_id, day) values (org, mp, mon + 12);

  -- OP1 -----------------------------------------------------------------------------------------
  perform pg_temp.op_as(ub);
  set local role authenticated;
  r := pg_temp.op_try(format('select public.set_member_departments(%L, %L, array[%L]::uuid[], %L)', mp, lb, bar, bar));
  if r <> 'ok 1' then reset role; raise exception 'OTHER PROPERTY STAFF TEST FAILED: OP1 the manager could not add somebody from another property (%)', r; end if;
  r := pg_temp.op_try(format('insert into public.employee_assignments (organisation_id, membership_id, location_id, is_primary) values (%L, %L, %L, true)', org, m2, lb));
  reset role;
  if r <> 'ok 1' then raise exception 'OTHER PROPERTY STAFF TEST FAILED: OP1 directly (%)', r; end if;
  select id into rowb from public.employee_assignments where membership_id = mp and location_id = lb;
  if (select count(*) from public.employee_assignments where membership_id in (mp, m2) and location_id = lb
        and added_from_elsewhere and not is_primary) <> 2
     or (select count(*) from public.employee_assignments where membership_id in (mp, m2) and location_id = la
        and is_primary and not added_from_elsewhere) <> 2 then
    raise exception 'OTHER PROPERTY STAFF TEST FAILED: OP1 not marked, or the home moved'; end if;
  if not exists (select 1 from public.audit_logs where organisation_id = org and entity_type = 'employee_assignments'
      and entity_id = rowb and action = 'insert' and actor_id = ub and (changes ->> 'added_from_elsewhere')::boolean) then
    raise exception 'OTHER PROPERTY STAFF TEST FAILED: OP1 not in the audit log'; end if;
  passed := passed + 1;

  -- OP2 -----------------------------------------------------------------------------------------
  set local role authenticated;
  for x in select * from (values ('the owner', mo), ('a role above', mh), ('suspended', ms), ('left', me), ('deleted', md),
      ('nowhere', mn), ('another business', mx)) v(what, m) loop
    r := pg_temp.op_try(format('insert into public.employee_assignments (organisation_id, membership_id, location_id) values (%L, %L, %L)', org, x.m, lb));
    if r not like '42501%' then reset role; raise exception 'OTHER PROPERTY STAFF TEST FAILED: OP2 added % (%)', x.what, r; end if;
    r := pg_temp.op_try(format('select public.set_member_departments(%L, %L, ''{}'', null)', x.m, lb));
    if r not like '42501%' then reset role; raise exception 'OTHER PROPERTY STAFF TEST FAILED: OP2 set departments of % (%)', x.what, r; end if;
  end loop;
  r := pg_temp.op_try(format('select public.set_member_departments(%L, %L, ''{}'', null)', mt, la));
  if r like 'ok%' then reset role; raise exception 'OTHER PROPERTY STAFF TEST FAILED: OP2 placed somebody at a property they do not run (%)', r; end if;
  reset role;
  perform pg_temp.op_as(ul);
  set local role authenticated;
  r := pg_temp.op_try(format('select public.set_member_departments(%L, %L, array[%L]::uuid[], null)', m3, lb, kit));
  if r not like '42501%' then reset role; raise exception 'OTHER PROPERTY STAFF TEST FAILED: OP2 a department lead added to another department (%)', r; end if;
  r := pg_temp.op_try(format('select public.set_member_departments(%L, %L, array[%L]::uuid[], null)', m3, lb, bar));
  if r <> 'ok 1' then reset role; raise exception 'OTHER PROPERTY STAFF TEST FAILED: OP2 a department lead cannot add to the own department (%)', r; end if;
  r := pg_temp.op_try(format('update public.memberships set status = ''suspended'' where id = %L', m3));
  reset role;
  if r <> 'ok 0' then raise exception 'OTHER PROPERTY STAFF TEST FAILED: OP2 a department lead suspended them (%)', r; end if;
  passed := passed + 1;

  -- OP3 -----------------------------------------------------------------------------------------
  perform pg_temp.op_as(ub);
  set local role authenticated;
  for x in select * from (values
      ('swap the department', format('select public.set_member_departments(%L, %L, array[%L]::uuid[], %L)', mp, lb, kit, kit), 'ok 1'),
      ('both departments', format('select public.set_member_departments(%L, %L, array[%L, %L]::uuid[], %L)', mp, lb, kit, bar, bar), 'ok 1'),
      ('remove the first property', format('select public.set_member_departments(%L, %L, null, null)', mp, la), 'P0001'),
      ('delete the first property', format('delete from public.employee_assignments where id = %L', rowa), '42501'),
      ('change the first property', format('update public.employee_assignments set job_title = ''x'' where id = %L', rowa), '42501'),
      ('position at the first property', format('select public.assignment_set_job_position(%L, %L)', rowa, pos2), '42501'),
      ('write the mark', format('update public.employee_assignments set added_from_elsewhere = false where membership_id = %L', mp), '42501'),
      ('insert the mark', format('insert into public.employee_assignments (organisation_id, membership_id, location_id, added_from_elsewhere) values (%L, %L, %L, false)', org, m3, lb), '42501')
    ) v(what, q, want) loop
    r := pg_temp.op_try(x.q);
    if r not like x.want || '%' then reset role; raise exception 'OTHER PROPERTY STAFF TEST FAILED: OP3 % (%)', x.what, r; end if;
  end loop;
  -- The home workplace decides whose sickness cost and figures the person is: not the second manager's.
  r := pg_temp.op_try(format('update public.employee_assignments set is_primary = true where membership_id = %L and location_id = %L', mp, lb));
  reset role;
  if exists (select 1 from public.employee_assignments where membership_id = mp and location_id = lb and (is_primary or not added_from_elsewhere)) then
    raise exception 'OTHER PROPERTY STAFF TEST FAILED: OP3 the second place became the home, or lost its mark'; end if;
  select id into rowb from public.employee_assignments where membership_id = mp and location_id = lb and department_id = bar;
  set local role authenticated;
  r := pg_temp.op_try(format('select public.assignment_set_job_position(%L, %L)', rowb, pos2));
  if r <> 'ok 1' then reset role; raise exception 'OTHER PROPERTY STAFF TEST FAILED: OP3 no job position at the own property (%)', r; end if;
  r := pg_temp.op_try(format('select public.set_member_departments(%L, %L, null, null)', m2, lb));
  reset role;
  if r <> 'ok 1' or exists (select 1 from public.employee_assignments where membership_id = m2 and location_id = lb)
     or not exists (select 1 from public.employee_assignments where membership_id = m2 and location_id = la and is_primary)
     or not exists (select 1 from public.employee_assignments where id = rowa and job_position_id = pos and is_primary) then
    raise exception 'OTHER PROPERTY STAFF TEST FAILED: OP3 removing the second place (%)', r; end if;
  -- Somebody without a home row does not get one at the second property either.
  update public.employee_assignments set is_primary = false where membership_id = m2;
  set local role authenticated;
  perform public.set_member_departments(m2, lb, '{}', null);
  reset role;
  if exists (select 1 from public.employee_assignments where membership_id = m2 and location_id = lb and is_primary) then
    raise exception 'OTHER PROPERTY STAFF TEST FAILED: OP3 the second place became the home of somebody without one'; end if;
  passed := passed + 1;

  -- OP4 -----------------------------------------------------------------------------------------
  perform pg_temp.op_as(ub, 'aal2');
  set local role authenticated;
  for x in select * from (values
      ('suspend', format('update public.memberships set status = ''suspended'' where id = %L', mp), 'ok 0'),
      ('role', format('update public.memberships set role_id = %L where id = %L', r_gm, mp), 'ok 0'),
      ('dates by update', format('update public.memberships set ends_on = current_date where id = %L', mp), '%'),
      ('dates', format('select public.set_member_dates(%L, null, current_date + 5)', mp), '42501'),
      ('end now', format('select public.set_member_dates(%L, null, null, true)', mp), '42501'),
      ('reactivate', format('select public.reactivate_member(%L)', mp), '42501'),
      ('delete', format('select public.delete_member(%L)', mp), '42501'),
      ('request history', format('select * from public.leave_request_history_export(%L, %L)', org, mp), '42501'),
      ('personal details', format('select public.hr_get_personal(%L)', mp), '42501'),
      ('pay', format('select * from public.pay_current(%L)', org), '42501')
    ) v(what, q, want) loop
    r := pg_temp.op_try(x.q);
    if r not like x.want || '%' then reset role; raise exception 'OTHER PROPERTY STAFF TEST FAILED: OP4 % (%)', x.what, r; end if;
  end loop;
  if mp in (select private.rls_manageable_members(k) from unnest(array['people.manage', 'staff.manage', 'staff.view', 'rota.manage',
        'time.manage', 'staff.new_starters', 'pay.manage', 'hr.view']) k)
     or exists (select 1 from unnest(array['people.manage', 'staff.manage', 'rota.manage', 'time.manage']) k
                where private.can_manage_member(mp, k) or private.can_view_member(mp, k)) then
    reset role; raise exception 'OTHER PROPERTY STAFF TEST FAILED: OP4 within reach of a rule over the whole person'; end if;
  reset role;
  if (select row(status, role_id, ends_on, deleted_at)::text from public.memberships where id = mp) <> row('active'::text, r_team, null::date, null::timestamptz)::text then
    raise exception 'OTHER PROPERTY STAFF TEST FAILED: OP4 the membership changed'; end if;
  passed := passed + 1;

  -- OP5 -----------------------------------------------------------------------------------------
  set local role authenticated;
  for x in select * from (values ('staff_profiles'), ('certificates'), ('staff_skills'), ('leave_requests'), ('availability'),
      ('rota_people'), ('rota_days_off'), ('onboarding_progress'), ('assigned_qualifications'), ('rota_regular_shifts')) v(tb) loop
    execute format('select count(*) from public.%I where membership_id = $1', x.tb) into n using mp;
    if n <> 0 then reset role; raise exception 'OTHER PROPERTY STAFF TEST FAILED: OP5 sees % rows of %', n, x.tb; end if;
  end loop;
  for x in select * from (values
      ('certificate', format('insert into public.certificates (organisation_id, membership_id, name) values (%L, %L, ''x'')', org, mp), '42501'),
      ('profile', format('update public.staff_profiles set notes = ''x'' where membership_id = %L', mp), 'ok 0'),
      ('contract', format('update public.rota_people set contracted_hours = 1 where membership_id = %L', mp), 'ok 0'),
      ('day off', format('insert into public.rota_days_off (organisation_id, membership_id, day) values (%L, %L, %L)', org, mp, mon + 20), '42501'),
      ('leave', format('select public.record_leave(%L, %L, %L, %L, %L)', org, mp, lt, mon + 30, mon + 30), '%'),
      ('decide leave', format('update public.leave_requests set status = ''approved'' where membership_id = %L', mp), '%'),
      ('see the PIN', format('select public.reveal_clock_pin(%L)', mp), '42501'),
      ('change the PIN', format('select public.issue_clock_pin(%L)', mp), '42501')
    ) v(what, q, want) loop
    r := pg_temp.op_try(x.q);
    if r not like x.want || '%' or r ~ '^ok [1-9]' then
      reset role; raise exception 'OTHER PROPERTY STAFF TEST FAILED: OP5 % (%)', x.what, r; end if;
  end loop;
  reset role;
  passed := passed + 1;

  -- OP6 -----------------------------------------------------------------------------------------
  insert into private.staff_personal (organisation_id, membership_id, date_of_birth) values (org, mp, current_date - interval '17 years')
  on conflict (membership_id) do update set date_of_birth = excluded.date_of_birth;
  set local role authenticated;
  r := pg_temp.op_try(format('insert into public.shifts (organisation_id, location_id, department_id, membership_id, starts_at, ends_at) values (%L, %L, %L, %L, %L, %L)',
    org, lb, bar, mp, (mon + 14 + time '10:00') at time zone 'Europe/London', (mon + 14 + time '15:00') at time zone 'Europe/London'));
  if r <> 'ok 1' then reset role; raise exception 'OTHER PROPERTY STAFF TEST FAILED: OP6 no shift at the own property (%)', r; end if;
  r := pg_temp.op_try(format('insert into public.shifts (organisation_id, location_id, membership_id, starts_at, ends_at) values (%L, %L, %L, now(), now() + interval ''1 hour'')', org, la, mp));
  if r not like '42501%' then reset role; raise exception 'OTHER PROPERTY STAFF TEST FAILED: OP6 a shift at the first property (%)', r; end if;
  if (select string_agg(concat_ws('/', a.kind, a.starts_on, a.ends_on, a.weekday, a.start_time, a.end_time), ',' order by a.kind, a.starts_on)
        from public.rota_visitors_away(org, mon + 7, mon + 13) a where a.membership_id = mp)
     is distinct from concat('day_off/', mon + 12, '/', mon + 12, ',leave/', mon + 9, '/', mon + 10, ',unavailable/3/09:00:00/12:00:00') then
    reset role; raise exception 'OTHER PROPERTY STAFF TEST FAILED: OP6 days away: %',
      (select string_agg(a::text, ',') from public.rota_visitors_away(org, mon + 7, mon + 13) a); end if;
  if not exists (select 1 from public.rota_young_workers(org, mon + 21, mon + 27) y where y.membership_id = mp and y.band = 'u18') then
    reset role; raise exception 'OTHER PROPERTY STAFF TEST FAILED: OP6 the under-18 mark is missing'; end if;
  reset role;
  -- Published shifts and time at both properties.
  perform set_config('request.jwt.claims', '', true);
  insert into public.shifts (organisation_id, location_id, membership_id, starts_at, ends_at)
  values (org, la, mp, now() - interval '30 hours', now() - interval '26 hours') returning id into s_a;
  insert into public.shifts (organisation_id, location_id, membership_id, starts_at, ends_at)
  values (org, lb, mp, now() - interval '10 hours', now() - interval '6 hours') returning id into s_b;
  insert into public.shifts (organisation_id, location_id, membership_id, starts_at, ends_at)
  values (org, lb, mp, now() + interval '40 hours', now() + interval '44 hours') returning id into s_t;
  insert into public.shifts (organisation_id, location_id, membership_id, starts_at, ends_at)
  values (org, lb, null, now() + interval '50 hours', now() + interval '54 hours') returning id into s_c;
  update public.shifts set status = 'published', published_at = now() where id in (s_a, s_b, s_t, s_c);
  insert into public.time_entries (organisation_id, location_id, membership_id, clock_in_at, clock_out_at, method, status)
  values (org, la, mp, now() - interval '56 hours', now() - interval '52 hours', 'manager', 'completed') returning id into te_a;
  perform pg_temp.op_as(ub);
  set local role authenticated;
  r := pg_temp.op_try(format('select public.add_time_for_shift(%L)', s_b));
  if r <> 'ok 1' then reset role; raise exception 'OTHER PROPERTY STAFF TEST FAILED: OP6 time for a shift here (%)', r; end if;
  r := pg_temp.op_try(format('select public.add_time_entry(%L, %L, now() - interval ''15 hours'', now() - interval ''12 hours'', 0, null)', mp, lb));
  if r <> 'ok 1' then reset role; raise exception 'OTHER PROPERTY STAFF TEST FAILED: OP6 time here (%)', r; end if;
  r := pg_temp.op_try(format('select public.add_time_entry(%L, %L, now() - interval ''20 hours'', now() - interval ''18 hours'', 0, null)', mp, la));
  if r like 'ok%' then reset role; raise exception 'OTHER PROPERTY STAFF TEST FAILED: OP6 time at the first property'; end if;
  if (select count(*) from public.time_entries where membership_id = mp) <> 2 or exists (select 1 from public.time_entries where id = te_a) then
    reset role; raise exception 'OTHER PROPERTY STAFF TEST FAILED: OP6 sees % times', (select count(*) from public.time_entries where membership_id = mp); end if;
  update public.time_entries set status = 'approved' where membership_id = mp;
  get diagnostics n = row_count;
  if n <> 2 then reset role; raise exception 'OTHER PROPERTY STAFF TEST FAILED: OP6 approved % of 2', n; end if;
  if not exists (select 1 from public.attendance_summary(lb, (now() - interval '3 days')::date, current_date) a where a.membership_id = mp and a.recorded_absences is null)
     or not exists (select 1 from public.overtime_summary(lb, (now() - interval '3 days')::date, current_date) o where o.membership_id = mp and o.contracted_hours is null) then
    reset role; raise exception 'OTHER PROPERTY STAFF TEST FAILED: OP6 the reports of this property leave them out, or show their contract or absences'; end if;
  reset role;
  -- A colleague of the second property takes their shift; the second manager decides.
  perform pg_temp.op_as(up);
  set local role authenticated;
  insert into public.shift_swaps (organisation_id, shift_id) values (org, s_t) returning id into sw;
  insert into public.shift_claims (organisation_id, shift_id) values (org, s_c) returning id into cl;
  reset role;
  perform pg_temp.op_as(ut);
  set local role authenticated;
  update public.shift_swaps set status = 'accepted' where id = sw;
  reset role;
  perform pg_temp.op_as(ub);
  set local role authenticated;
  if (select count(*) from private.action_items_for(org, array['swap_pending', 'claim_pending']) i where i.ref_id in (sw, cl)) <> 2 then
    reset role; raise exception 'OTHER PROPERTY STAFF TEST FAILED: OP6 the swap or the claim is not in the list of things to do'; end if;
  r := pg_temp.op_try(format('update public.shift_swaps set status = ''approved'' where id = %L', sw));
  reset role;
  if r <> 'ok 1' then raise exception 'OTHER PROPERTY STAFF TEST FAILED: OP6 the swap was not decided (%)', r; end if;
  passed := passed + 1;

  -- OP7 -----------------------------------------------------------------------------------------
  if exists (select 1 from private.leave_request_managers(org, mp) g where g.membership_id = mb)
     or not exists (select 1 from private.leave_request_managers(org, mp) g where g.membership_id = ma) then
    raise exception 'OTHER PROPERTY STAFF TEST FAILED: OP7 who is told about leave'; end if;
  perform pg_temp.op_as(ua);
  set local role authenticated;
  select count(*) into n from public.leave_requests where membership_id = mp;
  if n <> 2 or not exists (select 1 from public.certificates where membership_id = mp)
     or exists (select 1 from public.time_entries where membership_id = mp and location_id = lb)
     or exists (select 1 from public.rota_visitors_away(org, mon + 7, mon + 13)) then
    reset role; raise exception 'OTHER PROPERTY STAFF TEST FAILED: OP7 the first manager lost something, or sees the second property'; end if;
  r := pg_temp.op_try(format('update public.memberships set status = ''suspended'' where id = %L', mp));
  if r <> 'ok 1' then reset role; raise exception 'OTHER PROPERTY STAFF TEST FAILED: OP7 the first manager cannot suspend (%)', r; end if;
  update public.memberships set status = 'active' where id = mp;
  r := pg_temp.op_try(format('select public.set_member_departments(%L, %L, null, null)', mp, lb));
  reset role;
  if r like 'ok%' then raise exception 'OTHER PROPERTY STAFF TEST FAILED: OP7 the first manager changed the second place (%)', r; end if;
  passed := passed + 1;

  -- OP8 -----------------------------------------------------------------------------------------
  for x in select * from (values ('the person', up, 1), ('the first manager', ua, 1), ('the second manager', ub, 0), ('the owner', uo, 0)) v(what, u, want) loop
    select count(*) into n from public.notifications where organisation_id = org and recipient_id = x.u and kind = 'people.second_property'
      and (x.u = up or title like 'Pat Person%');
    if n <> x.want then raise exception 'OTHER PROPERTY STAFF TEST FAILED: OP8 % got % messages', x.what, n; end if;
  end loop;
  passed := passed + 1;

  -- OP9 -----------------------------------------------------------------------------------------
  perform pg_temp.op_as(ub);
  set local role authenticated;
  -- Who is left: people already added, with a higher role, gone or without a place of work are not offered.
  if (select string_agg(p.full_name || '/' || p.job || '/' || array_to_string(p.properties, '+'), ',' order by p.full_name)
        from public.people_at_other_properties(org, lb) p)
     is distinct from 'Alma Alpha/General Manager/OP Alpha,Ivy Invited/Team member/OP Alpha,Jo Imported/Team member/OP Alpha' then
    reset role; raise exception 'OTHER PROPERTY STAFF TEST FAILED: OP9 the search gives %',
      (select string_agg(p::text, ',') from public.people_at_other_properties(org, lb) p); end if;
  if (select count(*) from public.people_at_other_properties(org, lb, 'ivy')) <> 1
     or (select count(*) from public.people_at_other_properties(org, lb, '%')) <> 0
     or (select count(*) from public.people_at_other_properties(org, lb, '@example.test')) <> 0 then
    reset role; raise exception 'OTHER PROPERTY STAFF TEST FAILED: OP9 searching'; end if;
  r := pg_temp.op_try(format('select * from public.people_at_other_properties(%L, %L)', org, la));
  reset role;
  if r not like '42501%' then raise exception 'OTHER PROPERTY STAFF TEST FAILED: OP9 for a property they do not run (%)', r; end if;
  foreach r in array array[up::text, ux::text] loop
    perform pg_temp.op_as(r::uuid);
    set local role authenticated;
    if pg_temp.op_try(format('select * from public.people_at_other_properties(%L, %L)', org, lb)) not like '42501%' then
      reset role; raise exception 'OTHER PROPERTY STAFF TEST FAILED: OP9 for a team member or another business'; end if;
    reset role;
  end loop;
  if has_function_privilege('anon', 'public.people_at_other_properties(uuid, uuid, text)', 'execute')
     or has_function_privilege('anon', 'public.rota_visitors_away(uuid, date, date)', 'execute') then
    raise exception 'OTHER PROPERTY STAFF TEST FAILED: OP9 open to anybody'; end if;
  passed := passed + 1;

  -- OP10 ----------------------------------------------------------------------------------------
  perform pg_temp.op_as(ua);
  set local role authenticated;
  perform public.set_member_departments(mp, la, null, null);
  reset role;
  if (select count(*) from public.employee_assignments where membership_id = mp and is_primary) <> 1 then
    raise exception 'OTHER PROPERTY STAFF TEST FAILED: OP10 no home left'; end if;
  set local role authenticated;
  r := pg_temp.op_try(format('update public.memberships set status = ''suspended'' where id = %L', mp));
  reset role;
  if r <> 'ok 0' then raise exception 'OTHER PROPERTY STAFF TEST FAILED: OP10 the first manager still reaches them'; end if;
  perform pg_temp.op_as(ub);
  set local role authenticated;
  r := pg_temp.op_try(format('select public.set_member_dates(%L, null, current_date + 50)', mp));
  reset role;
  if r <> 'ok 1' then raise exception 'OTHER PROPERTY STAFF TEST FAILED: OP10 nobody at the property manages them (%)', r; end if;
  passed := passed + 1;

  -- OP11 ----------------------------------------------------------------------------------------
  perform pg_temp.op_as(uo);
  set local role authenticated;
  perform public.set_member_departments(mt, la, '{}', null);
  reset role;
  if exists (select 1 from public.employee_assignments where membership_id = mt and added_from_elsewhere) then
    raise exception 'OTHER PROPERTY STAFF TEST FAILED: OP11 the owner''s place is marked'; end if;
  foreach r in array array[ua::text, ub::text] loop
    perform pg_temp.op_as(r::uuid);
    set local role authenticated;
    if not private.can_manage_member(mt, 'people.manage') or mt not in (select private.rls_manageable_members('rota.manage')) then
      reset role; raise exception 'OTHER PROPERTY STAFF TEST FAILED: OP11 out of reach of one of the two managers'; end if;
    reset role;
  end loop;
  passed := passed + 1;

  -- OP12 ----------------------------------------------------------------------------------------
  -- Invitations by the second manager (a direct call: the screen refuses people who already work here).
  perform pg_temp.op_as(ub);
  set local role authenticated;
  perform public.create_invitation(org, 'op-' || substr(ui::text, 1, 8) || '-' || sfx || '@example.test', r_gm, lb, encode(sha256(convert_to(tok || 'i', 'UTF8')), 'hex'), array[bar, kit]);
  perform public.invite_import(org, jsonb_build_array(
    jsonb_build_object('email', 'op-' || substr(uj::text, 1, 8) || '-' || sfx || '@example.test', 'role_id', r_team, 'location_id', lb, 'token_hash', encode(sha256(convert_to(tok || 'j', 'UTF8')), 'hex')),
    jsonb_build_object('email', 'op-' || substr(uk::text, 1, 8) || '-' || sfx || '@example.test', 'role_id', r_team, 'location_id', lb, 'token_hash', encode(sha256(convert_to(tok || 'k', 'UTF8')), 'hex'))));
  reset role;
  for x in select * from (values (ui, 'i'), (uj, 'j'), (uk, 'k')) v(u, k) loop
    perform pg_temp.op_as(x.u);
    set local role authenticated;
    perform public.accept_invitation(tok || x.k);
    reset role;
  end loop;
  if (select count(*) from public.employee_assignments where membership_id in (mi, mj) and location_id = lb and added_from_elsewhere and not is_primary) <> 3
     or (select role_id from public.memberships where id = mi) <> r_team then
    raise exception 'OTHER PROPERTY STAFF TEST FAILED: OP12 an accepted invitation of somebody from the first property'; end if;
  perform pg_temp.op_as(ub);
  set local role authenticated;
  update public.memberships set status = 'suspended' where organisation_id = org and user_id in (ui, uj, uk);
  get diagnostics n = row_count;
  reset role;
  if n <> 1 or (select status from public.memberships where organisation_id = org and user_id = uk) <> 'suspended' then
    raise exception 'OTHER PROPERTY STAFF TEST FAILED: OP12 suspended % (expected only the new person)', n; end if;
  passed := passed + 1;

  -- OP13 ----------------------------------------------------------------------------------------
  perform pg_temp.op_as(ux);
  set local role authenticated;
  foreach r in array array[
      format('insert into public.employee_assignments (organisation_id, membership_id, location_id) values (%L, %L, %L)', orgx, m2, lx),
      format('insert into public.employee_assignments (organisation_id, membership_id, location_id) values (%L, %L, %L)', org, m2, lb),
      format('select public.set_member_departments(%L, %L, ''{}'', null)', m2, lx),
      format('select * from public.rota_visitors_away(%L, current_date, current_date)', org)] loop
    if pg_temp.op_try(r) like 'ok%' then reset role; raise exception 'OTHER PROPERTY STAFF TEST FAILED: OP13 another business: %', r; end if;
  end loop;
  reset role;
  passed := passed + 1;

  raise exception 'OTHER PROPERTY STAFF TESTS PASSED (%/13)', passed;
end;
$t$;
