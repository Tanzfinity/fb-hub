-- Taventra Hub · Sickness cost tests (roadmap idea-03): Statutory Sick Pay days and estimated
-- cost per month and site (the existing GOV.UK-based estimate, private.ssp_estimate), and the
-- cost of covering shifts: published shifts on a sick day that were given from the sick person
-- to someone else, costed at the cover person's cost rate. Shifts still on the rota for someone
-- off sick are counted as not covered. Pay managers with two-step sign-in only.
-- Fixed dates: June and July 2026 (after the 06/04/2026 SSP rules; £123.25 a week, from day one).
-- Self-rolling-back. success → "SICKNESS COST TESTS PASSED (10/10)". Development database only.
do $t$
declare
  uo uuid := gen_random_uuid(); ut uuid := gen_random_uuid(); ux uuid := gen_random_uuid();
  us uuid := gen_random_uuid(); uv uuid := gen_random_uuid(); uu uuid := gen_random_uuid();
  uc uuid := gen_random_uuid(); ud uuid := gen_random_uuid();
  sfx text := substr(md5(random()::text), 1, 8);
  org_a uuid; org_b uuid; loc uuid; loc2 uuid; t_sick uuid;
  ms uuid; mv uuid; mu uuid; mc uuid; md uuid; mt uuid;
  s1 uuid; s2 uuid; s3 uuid; s4 uuid;
  passed int := 0; rec record; n int;
  c_o2 text := json_build_object('sub', uo, 'role', 'authenticated', 'aal', 'aal2')::text;
  c_o1 text := json_build_object('sub', uo, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_t2 text := json_build_object('sub', ut, 'role', 'authenticated', 'aal', 'aal2')::text;
  c_x2 text := json_build_object('sub', ux, 'role', 'authenticated', 'aal', 'aal2')::text;
  jun date := date '2026-06-01';
  jul date := date '2026-07-01';
begin
  -- C1 The report exists, signed-in users can call it, anonymous visitors cannot
  if to_regprocedure('public.sickness_cost(uuid, date, date)') is null then
    raise exception 'SICKNESS COST TEST FAILED: C1 public.sickness_cost(uuid, date, date) does not exist';
  end if;
  if has_function_privilege('anon', 'public.sickness_cost(uuid, date, date)', 'execute')
     or not has_function_privilege('authenticated', 'public.sickness_cost(uuid, date, date)', 'execute') then
    raise exception 'SICKNESS COST TEST FAILED: C1 wrong grants';
  end if;
  passed := passed + 1;

  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select x, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'sc-' || substr(x::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[uo, ut, ux, us, uv, uu, uc, ud]) as x;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;
  perform set_config('request.jwt.claims', c_o2, true);
  set local role authenticated;
  select id into org_a from public.create_organisation('Sick A', 'sc-a-' || sfx, '{restaurant}', 'Site A');
  reset role;
  perform set_config('request.jwt.claims', c_x2, true);
  set local role authenticated;
  select id into org_b from public.create_organisation('Sick B', 'sc-b-' || sfx, '{restaurant}', 'Site B');
  reset role;
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source)
  select o, 'module', key, 'manual' from public.modules cross join unnest(array[org_a, org_b]) o where status = 'available';
  insert into public.organisation_modules (organisation_id, module_key)
  select o, k from unnest(array[org_a, org_b]) o
  cross join unnest(array['staff', 'rota', 'time_attendance', 'hr_pay']) with ordinality x(k, i)
  order by i on conflict do nothing;
  select id into loc from public.locations where organisation_id = org_a;
  insert into public.locations (organisation_id, name) values (org_a, 'Site A2') returning id into loc2;
  select id into t_sick from public.leave_types where organisation_id = org_a and system_key = 'sick';

  -- People: S (salary, Site A), V (salary, Site A2), U (no pay rate, Site A2),
  -- C (£12 an hour, covers), D (no pay rate, covers), T (team member).
  insert into public.memberships (organisation_id, user_id, role_id)
  select org_a, x.u, r.id from unnest(array[us, uv, uu, uc, ud, ut]) x(u)
  join public.roles r on r.organisation_id = org_a and r.key = 'team_member';
  select id into ms from public.memberships where organisation_id = org_a and user_id = us;
  select id into mv from public.memberships where organisation_id = org_a and user_id = uv;
  select id into mu from public.memberships where organisation_id = org_a and user_id = uu;
  select id into mc from public.memberships where organisation_id = org_a and user_id = uc;
  select id into md from public.memberships where organisation_id = org_a and user_id = ud;
  select id into mt from public.memberships where organisation_id = org_a and user_id = ut;
  insert into public.employee_assignments (organisation_id, membership_id, location_id, is_primary)
  values (org_a, ms, loc, true), (org_a, mv, loc2, true), (org_a, mu, loc2, true),
         (org_a, mc, loc, true), (org_a, md, loc, true), (org_a, mt, loc, true);
  insert into private.pay_rates (organisation_id, membership_id, pay_type, amount_pence, effective_from)
  values (org_a, ms, 'salary', 3120000, date '2025-01-01'), (org_a, mv, 'salary', 3120000, date '2025-01-01'),
         (org_a, mc, 'hourly', 1200, date '2025-01-01');

  -- Sickness: S Mon 01/06–Wed 03/06 and Tue 30/06–Thu 02/07 (linked); V Mon 15/06; U Tue 16/06.
  perform set_config('request.jwt.claims', c_o2, true);
  set local role authenticated;
  perform public.record_leave(org_a, ms, t_sick, jun, jun + 2);
  perform public.record_leave(org_a, ms, t_sick, date '2026-06-30', date '2026-07-02');
  perform public.record_leave(org_a, mv, t_sick, date '2026-06-15', date '2026-06-15');
  perform public.record_leave(org_a, mu, t_sick, date '2026-06-16', date '2026-06-16');
  reset role;

  -- Shifts for S at Site A, 09:00–17:00 with a 30-minute break (450 paid minutes), published:
  -- s1 01/06 stays with S (not covered); s2 02/06 given to C; s3 03/06 given to D (no rate);
  -- s4 10/06 given to C but S was not sick that day (not cover).
  insert into public.shifts (organisation_id, location_id, membership_id, starts_at, ends_at, break_minutes, status, published_at)
  values (org_a, loc, ms, timestamptz '2026-06-01 09:00 Europe/London', timestamptz '2026-06-01 17:00 Europe/London', 30, 'published', timestamptz '2026-05-20 10:00+00')
  returning id into s1;
  insert into public.shifts (organisation_id, location_id, membership_id, starts_at, ends_at, break_minutes, status, published_at)
  values (org_a, loc, ms, timestamptz '2026-06-02 09:00 Europe/London', timestamptz '2026-06-02 17:00 Europe/London', 30, 'published', timestamptz '2026-05-20 10:00+00')
  returning id into s2;
  insert into public.shifts (organisation_id, location_id, membership_id, starts_at, ends_at, break_minutes, status, published_at)
  values (org_a, loc, ms, timestamptz '2026-06-03 09:00 Europe/London', timestamptz '2026-06-03 17:00 Europe/London', 30, 'published', timestamptz '2026-05-20 10:00+00')
  returning id into s3;
  insert into public.shifts (organisation_id, location_id, membership_id, starts_at, ends_at, break_minutes, status, published_at)
  values (org_a, loc, ms, timestamptz '2026-06-10 09:00 Europe/London', timestamptz '2026-06-10 17:00 Europe/London', 30, 'published', timestamptz '2026-05-20 10:00+00')
  returning id into s4;
  -- New shifts always start as drafts; publish them as publishing does.
  update public.shifts set status = 'published', published_at = timestamptz '2026-05-20 10:00+00',
         published_version = private.shift_version(shifts)
  where id in (s1, s2, s3, s4);
  update public.shifts set membership_id = mc where id in (s2, s4);
  update public.shifts set membership_id = md where id = s3;

  -- C2 June at Site A: S's SSP (4 qualifying days × £24.65), two covered shifts (one costed), one not covered
  perform set_config('request.jwt.claims', c_o2, true);
  set local role authenticated;
  select * into rec from public.sickness_cost(org_a, jun, date '2026-07-31') x where x.month_start = jun and x.location_id = loc;
  reset role;
  if rec.month_start is null or rec.people <> 1 or rec.sick_days <> 4 or rec.ssp_days <> 4 or rec.ssp_pence <> 9860
     or rec.ssp_unknown <> 0 then
    raise exception 'SICKNESS COST TEST FAILED: C2 June Site A SSP wrong (%)', to_jsonb(rec);
  end if;
  passed := passed + 1;

  -- C3 Cover: s2 (C, £12 × 7.5 h = £90) and s3 (D, no rate: uncosted); s4 is not cover; s1 not covered
  if rec.covered_shifts <> 2 or rec.cover_minutes <> 900 or rec.cover_pence <> 9000 or rec.cover_uncosted <> 1
     or rec.uncovered_shifts <> 1 then
    raise exception 'SICKNESS COST TEST FAILED: C3 June Site A cover wrong (%)', to_jsonb(rec);
  end if;
  passed := passed + 1;

  -- C4 June at Site A2 (home site, no shifts): V's day estimated, U's not (no pay rate)
  perform set_config('request.jwt.claims', c_o2, true);
  set local role authenticated;
  select * into rec from public.sickness_cost(org_a, jun, date '2026-07-31') x where x.month_start = jun and x.location_id = loc2;
  reset role;
  if rec.month_start is null or rec.people <> 2 or rec.sick_days <> 2 or rec.ssp_pence <> 2465 or rec.ssp_unknown <> 1
     or rec.covered_shifts <> 0 or rec.cover_pence <> 0 then
    raise exception 'SICKNESS COST TEST FAILED: C4 June Site A2 wrong (%)', to_jsonb(rec);
  end if;
  passed := passed + 1;

  -- C5 July: the linked spell carries on (2 days at Site A); nothing else; months outside the period are not shown
  perform set_config('request.jwt.claims', c_o2, true);
  set local role authenticated;
  select count(*) into n from public.sickness_cost(org_a, jun, date '2026-07-31');
  select * into rec from public.sickness_cost(org_a, jun, date '2026-07-31') x where x.month_start = jul;
  reset role;
  if n <> 3 or rec.location_id <> loc or rec.sick_days <> 2 or rec.ssp_pence <> 4930 then
    raise exception 'SICKNESS COST TEST FAILED: C5 July wrong (% rows, %)', n, to_jsonb(rec);
  end if;
  passed := passed + 1;

  -- C6 A part month: only the days inside the period count
  perform set_config('request.jwt.claims', c_o2, true);
  set local role authenticated;
  select * into rec from public.sickness_cost(org_a, date '2026-06-02', date '2026-06-02') x where x.location_id = loc;
  reset role;
  if rec.sick_days <> 1 or rec.ssp_pence <> 2465 or rec.covered_shifts <> 1 or rec.uncovered_shifts <> 0 then
    raise exception 'SICKNESS COST TEST FAILED: C6 part month wrong (%)', to_jsonb(rec);
  end if;
  passed := passed + 1;

  -- C7 Pay figures need two-step sign-in
  perform set_config('request.jwt.claims', c_o1, true);
  set local role authenticated;
  begin
    perform public.sickness_cost(org_a, jun, date '2026-06-30');
    raise exception 'SICKNESS COST TEST FAILED: C7 one-step session read sickness cost';
  exception when insufficient_privilege then null;
  end;
  reset role;
  passed := passed + 1;

  -- C8 A team member and another business cannot read it
  perform set_config('request.jwt.claims', c_t2, true);
  set local role authenticated;
  begin
    perform public.sickness_cost(org_a, jun, date '2026-06-30');
    raise exception 'SICKNESS COST TEST FAILED: C8 team member read sickness cost';
  exception when insufficient_privilege then null;
  end;
  reset role;
  perform set_config('request.jwt.claims', c_x2, true);
  set local role authenticated;
  begin
    perform public.sickness_cost(org_a, jun, date '2026-06-30');
    raise exception 'SICKNESS COST TEST FAILED: C8 other business read sickness cost';
  exception when insufficient_privilege then null;
  end;
  reset role;
  passed := passed + 1;

  -- C9 Periods: up to a year, end not before start
  perform set_config('request.jwt.claims', c_o2, true);
  set local role authenticated;
  begin
    perform public.sickness_cost(org_a, jun, jun + 400);
    raise exception 'SICKNESS COST TEST FAILED: C9 a period over a year was accepted';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.sickness_cost(org_a, jul, jun);
    raise exception 'SICKNESS COST TEST FAILED: C9 an end before the start was accepted';
  exception when invalid_parameter_value then null;
  end;
  reset role;
  passed := passed + 1;

  -- C10 With HR & Pay switched off, nothing is shown
  delete from public.organisation_modules where organisation_id = org_a and module_key = 'hr_pay';
  perform set_config('request.jwt.claims', c_o2, true);
  set local role authenticated;
  begin
    perform public.sickness_cost(org_a, jun, date '2026-06-30');
    raise exception 'SICKNESS COST TEST FAILED: C10 read with HR & Pay off';
  exception when insufficient_privilege then null;
  end;
  reset role;
  passed := passed + 1;

  raise exception 'SICKNESS COST TESTS PASSED (%/10)', passed;
end;
$t$;
