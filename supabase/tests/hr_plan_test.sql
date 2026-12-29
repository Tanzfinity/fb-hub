-- Taventra Hub · HR plan (stage G, 20270117070100 and …0200): HR goals, thirteen months of trends, headcount, and its cost for a budget.
-- Plan: docs/superpowers/plans/2026-12-29-hr-seven-pillars.md, task 21.
-- Every check runs; the message lists all that fail.
-- Self-rolling-back. success → "HR PLAN TESTS PASSED (29/29)". Development database only.
do $t$
declare
  sfx text := substr(md5(random()::text), 1, 8); npass int := 0; fails text[] := '{}'; v text; q text; j jsonb; k jsonb; i int; who record;
  org uuid; orgz uuid; loc uuid; loc2 uuid; locz uuid; dk uuid; dr uuid; p1 uuid; p2 uuid; p3 uuid; pz uuid; vac uuid; g uuid; b uuid; b2 uuid; bz uuid; m uuid; ms uuid[] := '{}';
  uo uuid := gen_random_uuid(); uh uuid := gen_random_uuid(); un uuid := gen_random_uuid(); up uuid := gen_random_uuid(); uf uuid := gen_random_uuid(); ut uuid := gen_random_uuid(); uz uuid := gen_random_uuid(); u uuid;
  today date := (now() at time zone 'Europe/London')::date; m0 date := date_trunc('month', (now() at time zone 'Europe/London'))::date; y0 date;
begin
  execute $f$
    create function pg_temp.as_user(p_uid uuid, p_sql text, p_aal text default 'aal2') returns text language plpgsql as $b$
    declare r text;
    begin
      perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated', 'aal', p_aal)::text, true);
      begin
        perform set_config('role', 'authenticated', true);
        execute p_sql into r;
        perform set_config('role', 'none', true);
        return coalesce(r, '');
      exception when others then
        perform set_config('role', 'none', true);
        return 'ERR:' || sqlstate || ' ' || sqlerrm;
      end;
    end $b$ $f$;
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select x, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'hp-' || substr(x::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[uo, uh, un, up, uf, ut, uz]) x;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;
  org := pg_temp.as_user(uo, format('select id from public.create_organisation(%L, %L, ''{hotel}'', ''Hotel A'')', 'HP A', 'hp-a-' || sfx))::uuid;
  orgz := pg_temp.as_user(uz, format('select id from public.create_organisation(%L, %L, ''{hotel}'', ''Hotel B'')', 'HP B', 'hp-b-' || sfx))::uuid;
  perform set_config('request.jwt.claims', '', true);
  select id into loc from public.locations where organisation_id = org; select id into locz from public.locations where organisation_id = orgz;
  insert into public.locations (organisation_id, name) values (org, 'Inn A') returning id into loc2;
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source) select o, 'module', x.key, 'manual' from public.modules x, unnest(array[org, orgz]) o where x.status = 'available';
  insert into public.organisation_modules (organisation_id, module_key) select o, x.key from public.modules x, unnest(array[org, orgz]) o where x.status = 'available' on conflict do nothing;
  delete from public.departments where organisation_id = org;
  insert into public.departments (organisation_id, location_id, name, kind) values (org, loc, 'Hp kitchen', 'kitchen') returning id into dk;
  -- uh: HR at the hotel only; un: HR with no property; up: HR and pay at the hotel only; uf: Finance without pay; ut: a team member
  insert into public.roles (organisation_id, key, name) values (org, 'hp_hr', 'HR'), (org, 'hp_pay', 'HR and pay'), (org, 'hp_fin', 'Finance');
  insert into public.role_permissions (organisation_id, role_id, permission_key)
  select org, r.id, z.k from (values ('hp_hr', 'hr.view'), ('hp_pay', 'hr.view'), ('hp_pay', 'pay.manage'), ('hp_fin', 'finance.view'), ('hp_fin', 'finance.budget'), ('hp_fin', 'locations.access_all'), ('hp_fin', 'hr.view')) z(role, k)
  join public.roles r on r.organisation_id = org and r.key = z.role;
  insert into public.role_permissions (organisation_id, role_id, permission_key) select org, id, 'departments.access_all' from public.roles where organisation_id = org and key like 'hp\_%' on conflict do nothing;
  for who in select * from (values (uh, 'hp_hr', array[loc]), (un, 'hp_hr', '{}'::uuid[]), (up, 'hp_pay', array[loc]), (uf, 'hp_fin', '{}'::uuid[]), (ut, 'team_member', array[loc])) x(u, k, l) loop
    insert into public.memberships (organisation_id, user_id, role_id, starts_on) select org, who.u, r.id, today - 1500 from public.roles r where r.organisation_id = org and r.key = who.k returning id into m;
    insert into public.employee_assignments (organisation_id, membership_id, location_id) select org, m, x from unnest(who.l) x;
  end loop;
  delete from public.job_positions where organisation_id in (org, orgz);
  insert into public.job_positions (organisation_id, name) values (org, 'Waiter') returning id into p1;
  insert into public.job_positions (organisation_id, name) values (org, 'Cook') returning id into p2;
  insert into public.job_positions (organisation_id, name) values (org, 'Sommelier') returning id into p3;
  insert into public.job_positions (organisation_id, name) values (orgz, 'Theirs') returning id into pz;
  -- Six waiters at the hotel, two at the inn: £10.00 an hour, 40 hours a week by contract.
  for i in 1..8 loop
    u := gen_random_uuid();
    insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
    values (u, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'hp-' || substr(u::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now());
    insert into public.memberships (organisation_id, user_id, role_id, starts_on) select org, u, r.id, today - 1500 from public.roles r where r.organisation_id = org and r.key = 'team_member' returning id into m;
    insert into public.employee_assignments (organisation_id, membership_id, location_id, job_position_id, is_primary) values (org, m, case when i <= 6 then loc else loc2 end, p1, true);
    insert into private.pay_rates (organisation_id, membership_id, pay_type, amount_pence, effective_from) values (org, m, 'hourly', 1000, today - 1400);
    insert into private.rota_contract_history (organisation_id, membership_id, effective_from, contracted_hours) values (org, m, today - 1400, 40);
    ms := ms || m;
  end loop;

  -- T1 Trends: thirteen months, only the people the caller reaches.
  j := pg_temp.as_user(uo, format('select public.hr_plan(%L)', org))::jsonb;
  k := pg_temp.as_user(uh, format('select public.hr_plan(%L)', org))::jsonb;
  if jsonb_array_length(j -> 'months') = 13 and (j #>> '{months,12,month}')::date = m0 and (j #>> '{months,0,month}')::date = (m0 - interval '12 months')::date
     and (j #>> '{months,12,people}')::int = 14 and (k #>> '{months,12,people}')::int = 9 then npass := npass + 1; else fails := fails || ('T1 months: ' || (j #> '{months,12}')::text || (k #> '{months,12}')::text); end if;
  -- T2 HR without a property sees only themselves; one step, another business, a team member: nothing.
  q := pg_temp.as_user(un, format('select public.hr_plan(%L) #>> ''{months,12,people}''', org)) || left(pg_temp.as_user(uh, format('select public.hr_plan(%L)', org), 'aal1'), 9) || left(pg_temp.as_user(uz, format('select public.hr_plan(%L)', org)), 9)
    || left(pg_temp.as_user(uz, format('select public.hr_plan(%L)', gen_random_uuid())), 9) || left(pg_temp.as_user(ut, format('select public.hr_plan(%L)', org)), 9);
  if q = '1ERR:42501ERR:42501ERR:42501ERR:42501' then npass := npass + 1; else fails := fails || ('T2 who: ' || q); end if;
  -- T3 Contracted and worked hours of a week, and sickness days.
  insert into public.time_entries (organisation_id, location_id, membership_id, clock_in_at, clock_out_at, method, status, break_minutes_override)
  select org, loc, x, (m0 - 20) + time '09:00', (m0 - 20) + time '14:00', 'manager', 'approved', 0 from unnest(ms[1:6]) x;
  perform set_config('request.jwt.claims', json_build_object('sub', uo, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  perform set_config('fbhub.leave_for', ms[1]::text, true);
  insert into public.leave_requests (organisation_id, membership_id, starts_on, ends_on, note, leave_type_id)
  select org, ms[1], m0 - 15, m0 - 9, 'x', lt.id from public.leave_types lt where lt.organisation_id = org and lt.system_key = 'sick';
  perform set_config('fbhub.leave_for', '', true);
  update public.leave_requests set status = 'approved' where membership_id = ms[1];
  j := pg_temp.as_user(uh, format('select public.hr_plan(%L)', org))::jsonb;
  if (j #>> '{months,11,contracted_hours}')::numeric = 240 and (j #>> '{months,11,worked_minutes}')::int = 1800 and (j #>> '{months,11,sick_days}')::int = 5 and (j #>> '{months,11,no_hours}')::int = 3
    then npass := npass + 1; else fails := fails || ('T3 hours: ' || (j #> '{months,11}')::text); end if;
  -- T4 Fewer than five people: neither sickness nor hours.
  j := pg_temp.as_user(un, format('select public.hr_plan(%L)', org))::jsonb;
  if j #>> '{months,11,sick_days}' is null and j #>> '{months,11,contracted_hours}' is null and j #>> '{months,11,worked_minutes}' is null and (j #>> '{months,11,few}')::boolean then npass := npass + 1; else fails := fails || ('T4 few: ' || (j #> '{months,11}')::text); end if;
  -- T5 Leavers count as in Stage 1: the last day is in the month. Reasons under five are together, and none under five leavers.
  update public.memberships set ends_on = m0 - 3 where id = any (ms[1:4]);
  insert into private.leaving_reasons (membership_id, organisation_id, reason) values (ms[1], org, 'dismissal');
  j := pg_temp.as_user(uo, format('select public.hr_plan(%L)', org))::jsonb;
  if (j #>> '{months,11,left}')::int = 4 and (j #>> '{months,12,people}')::int = 10 and (j #>> '{year,leavers}')::int = 4 and (j #>> '{year,start}')::int = 13 and (j #>> '{year,end}')::int = 10
     and (j #>> '{reasons,left}')::int = 4 and j #>> '{reasons,rows}' is null and j::text not like '%dismissal%' then npass := npass + 1; else fails := fails || ('T5 leavers: ' || (j - 'months')::text || (j #> '{months,11}')::text); end if;
  -- T6 Six leavers: the five with one reason are named, the one dismissal is not.
  update public.memberships set ends_on = m0 - 3 where id = any (ms[5:6]);
  insert into private.leaving_reasons (membership_id, organisation_id, reason) select x, org, 'new_job' from unnest(ms[2:6]) x;
  j := pg_temp.as_user(uo, format('select public.hr_plan(%L)', org))::jsonb;
  if j #> '{reasons,rows}' = '[{"n": 5, "reason": "new_job"}]' and (j #>> '{reasons,others}')::int = 1 and j::text not like '%dismissal%' then npass := npass + 1; else fails := fails || ('T6 reasons: ' || (j -> 'reasons')::text); end if;
  delete from private.leaving_reasons where organisation_id = org;
  update public.memberships set ends_on = null where id = any (ms);
  -- T7 Days to fill: the vacancies of the caller's properties only.
  insert into private.hr_vacancies (organisation_id, position_id, location_id, places, why, state, opened_on, ended_on) values
    (org, p1, loc, 1, 'new', 'filled', m0 - 40, m0 - 10), (org, p1, loc2, 1, 'new', 'filled', m0 - 60, m0 - 10), (org, p1, loc, 1, 'new', 'closed', m0 - 90, m0 - 10);
  v := pg_temp.as_user(uo, format('select public.hr_plan(%L) -> ''filled''', org)) || pg_temp.as_user(uh, format('select public.hr_plan(%L) -> ''filled''', org));
  if v = '{"n": 2, "days": 40}{"n": 1, "days": 30}' then npass := npass + 1; else fails := fails || ('T7 days to fill: ' || v); end if;

  -- S1 Staff cost: only for somebody who may see pay. Eight people at £50 each is £400.
  insert into public.time_entries (organisation_id, location_id, membership_id, clock_in_at, clock_out_at, method, status, break_minutes_override)
  select org, loc2, x, (m0 - 20) + time '09:00', (m0 - 20) + time '14:00', 'manager', 'approved', 0 from unnest(ms[7:8]) x;
  q := left(pg_temp.as_user(uh, format('select public.hr_plan_cost(%L)', org)), 9) || left(pg_temp.as_user(uo, format('select public.hr_plan_cost(%L)', org), 'aal1'), 9) || left(pg_temp.as_user(uz, format('select public.hr_plan_cost(%L)', org)), 9);
  j := pg_temp.as_user(uo, format('select public.hr_plan_cost(%L)', org))::jsonb;
  if q = 'ERR:42501ERR:42501ERR:42501' and (j #>> '{11,pence}')::bigint = 40000 and jsonb_array_length(j) = 13 then npass := npass + 1; else fails := fails || ('S1 cost: ' || q || j::text); end if;
  -- S2 Only the people of the caller's property: six, £300.
  j := pg_temp.as_user(up, format('select public.hr_plan_cost(%L)', org))::jsonb;
  if (j #>> '{11,pence}')::bigint = 30000 then npass := npass + 1; else fails := fails || ('S2 cost, property: ' || (j -> 11)::text); end if;
  -- S3 Nobody's pay from two months: the month before had one person fewer, so it isn't shown. The same eight: it is.
  insert into public.time_entries (organisation_id, location_id, membership_id, clock_in_at, clock_out_at, method, status, break_minutes_override)
  select org, loc, x, (m0 - 45) + time '09:00', (m0 - 45) + time '14:00', 'manager', 'approved', 0 from unnest(ms[1:7]) x;
  j := pg_temp.as_user(uo, format('select public.hr_plan_cost(%L)', org))::jsonb;
  i := 12 - ((extract(year from m0) - extract(year from m0 - 45)) * 12 + extract(month from m0) - extract(month from m0 - 45))::int;
  v := coalesce(j #>> array[i::text, 'pence'], 'none') || (j #>> array[i::text, 'why']);
  insert into public.time_entries (organisation_id, location_id, membership_id, clock_in_at, clock_out_at, method, status, break_minutes_override)
  values (org, loc, ms[8], (m0 - 45) + time '09:00', (m0 - 45) + time '14:00', 'manager', 'approved', 0);
  k := pg_temp.as_user(uo, format('select public.hr_plan_cost(%L)', org))::jsonb;
  if v = 'nonenear' and (k #>> array[i::text, 'pence'])::bigint = 40000 then npass := npass + 1; else fails := fails || ('S3 two months: ' || v || (k -> i)::text); end if;
  -- S4 Four people: not shown.
  delete from public.time_entries where organisation_id = org and membership_id = any (ms[5:8]);
  j := pg_temp.as_user(uo, format('select public.hr_plan_cost(%L)', org))::jsonb;
  if j #>> '{11,pence}' is null and j #>> '{11,why}' = 'few' and not (j -> 11) ? 'people' then npass := npass + 1; else fails := fails || ('S4 four: ' || (j -> 11)::text); end if;
  -- S5 Nobody's hours or salaries: none, never £0. Somebody without a rate: said.
  delete from public.time_entries where organisation_id = org;
  j := pg_temp.as_user(uo, format('select public.hr_plan_cost(%L)', org))::jsonb;
  if j #>> '{11,pence}' is null and j #>> '{11,why}' = 'none' then npass := npass + 1; else fails := fails || ('S5 none: ' || (j -> 11)::text); end if;

  -- G1 An HR goal: HR of the whole business writes it, everybody who reads business goals sees it, HR of one property doesn't write.
  v := pg_temp.as_user(uo, format('select public.hr_add_hr_goal(%L, ''Answer applicants within three days'', null)', org)); g := private.try_uuid(v);
  j := pg_temp.as_user(uh, format('select public.hr_plan(%L) -> ''goals''', org))::jsonb;
  q := left(pg_temp.as_user(uh, format('select public.hr_add_hr_goal(%L, ''A goal'', null)', org)), 9) || left(pg_temp.as_user(uh, format('select public.hr_update_goal(%L, ''done'', null, null)', g)), 9) || left(pg_temp.as_user(uz, format('select public.hr_add_hr_goal(%L, ''A goal'', null)', org)), 9);
  if g is not null and jsonb_array_length(j) = 1 and j #>> '{0,can_change}' = 'false' and q = 'ERR:42501ERR:42501ERR:42501' and (select level = 'business' and area = 'people' from private.hr_goals where id = g) then npass := npass + 1; else fails := fails || ('G1 goal: ' || v || j::text || q); end if;
  -- G2 HR of the whole business says how it goes, without staff.reviews; another business goal is not theirs to change.
  insert into public.role_permissions (organisation_id, role_id, permission_key) select org, id, 'locations.access_all' from public.roles where organisation_id = org and key = 'hp_hr';
  v := pg_temp.as_user(uo, format('select public.hr_add_goal(%L, ''business'', null, null, null, ''Another goal'', null)', org));
  q := left(pg_temp.as_user(uh, format('select public.hr_update_goal(%L, ''on_the_way'', null, null)', g)), 9) || left(pg_temp.as_user(uh, format('select public.hr_update_goal(%L, ''done'', null, null)', v)), 9);
  if q = 'ERR:42501' and (select state from private.hr_goals where id = g) = 'on_the_way' then npass := npass + 1; else fails := fails || ('G2 change: ' || q); end if;
  delete from public.role_permissions where organisation_id = org and permission_key = 'locations.access_all' and role_id = (select id from public.roles where organisation_id = org and key = 'hp_hr');

  -- H1 The headcount: planned from a month on, in post from the assignments, and nobody else's property.
  y0 := make_date(extract(year from today)::int, 1, 1);
  v := pg_temp.as_user(uh, format('select public.hr_save_headcount(%L, %L, %L, %L, 7, 40, ''hourly'', %L, null)', org, loc, p1, y0, dk));
  q := left(pg_temp.as_user(uh, format('select public.hr_save_headcount(%L, %L, %L, %L, 7, 40, ''hourly'', null, null)', org, loc2, p1, y0)), 9)
    || left(pg_temp.as_user(uz, format('select public.hr_save_headcount(%L, %L, %L, %L, 7, 40, ''hourly'', null, null)', org, loc, p1, y0)), 9)
    || left(pg_temp.as_user(uz, format('select public.hr_save_headcount(%L, %L, %L, %L, 7, 40, ''hourly'', null, null)', orgz, locz, p1, y0)), 9)
    || left(pg_temp.as_user(uz, format('select public.hr_save_headcount(%L, %L, %L, %L, 7, 40, ''hourly'', null, null)', orgz, locz, gen_random_uuid(), y0)), 9)
    || left(pg_temp.as_user(uh, format('select public.hr_save_headcount(%L, %L, %L, %L, 7, 40, ''hourly'', null, null)', org, loc, p1, y0), 'aal1'), 9);
  j := pg_temp.as_user(uh, format('select public.hr_headcount(%L, %L)', org, y0))::jsonb;
  if v not like 'ERR%' and q = 'ERR:P0002ERR:42501ERR:P0002ERR:P0002ERR:42501' and jsonb_array_length(j -> 'rows') = 1 and j #>> '{rows,0,position}' = 'Waiter' and (j #>> '{rows,0,in_post}')::int = 6
     and j #>> '{rows,0,planned,11,places}' = '7' and not j ? 'cost' then npass := npass + 1; else fails := fails || ('H1 plan: ' || v || q || j::text); end if;
  -- H2 A change later in the year starts on its month; an old page can't write over a newer one.
  k := j #> '{rows,0,seen}';
  v := pg_temp.as_user(uh, format('select public.hr_save_headcount(%L, %L, %L, %L, 9, 40, ''hourly'', %L, %L)', org, loc, p1, y0 + interval '10 months', dk, k #>> '{}'));
  q := left(pg_temp.as_user(uh, format('select public.hr_save_headcount(%L, %L, %L, %L, 3, 40, ''hourly'', %L, %L)', org, loc, p1, y0, dk, k #>> '{}')), 9);
  j := pg_temp.as_user(uh, format('select public.hr_headcount(%L, %L)', org, y0))::jsonb;
  if v not like 'ERR%' and q = 'ERR:P0001' and j #>> '{rows,0,planned,9,places}' = '7' and j #>> '{rows,0,planned,10,places}' = '9' then npass := npass + 1; else fails := fails || ('H2 later: ' || v || q || (j #> '{rows,0,planned}')::text); end if;
  -- H3 (P2) An approved vacancy counts once: not while it is asked for, not its hired place, and that person is on the way until they join.
  insert into private.hr_vacancies (organisation_id, position_id, location_id, places, why, state) values (org, p1, loc, 3, 'new', 'asked');
  insert into private.hr_vacancies (organisation_id, position_id, location_id, places, why, state, opened_on) values (org, p1, loc, 2, 'new', 'open', today) returning id into vac;
  v := pg_temp.as_user(uh, format('select concat_ws(''/'', x #>> ''{rows,0,open}'', x #>> ''{rows,0,coming}'', x #>> ''{rows,0,in_post}'') from public.hr_headcount(%L, %L) x', org, y0));
  insert into private.hr_applicants (organisation_id, vacancy_id, stage, name, email, source, applied_on, moved_on, decided_on, keep_months) values (org, vac, 'hired', 'Nia New', 'nia@example.test', 'other', today, today, today, 6);
  v := v || ' ' || pg_temp.as_user(uh, format('select concat_ws(''/'', x #>> ''{rows,0,open}'', x #>> ''{rows,0,coming}'', x #>> ''{rows,0,in_post}'') from public.hr_headcount(%L, %L) x', org, y0));
  update private.hr_applicants set joined_on = today where vacancy_id = vac;
  v := v || ' ' || pg_temp.as_user(uh, format('select concat_ws(''/'', x #>> ''{rows,0,open}'', x #>> ''{rows,0,coming}'', x #>> ''{rows,0,in_post}'') from public.hr_headcount(%L, %L) x', org, y0));
  if v = '2/0/6 1/1/6 1/0/6' then npass := npass + 1; else fails := fails || ('H3 vacancies: ' || v); end if;
  -- H4 People nobody planned are listed, without a plan and without a £0.
  j := pg_temp.as_user(uo, format('select public.hr_headcount(%L, %L)', org, y0))::jsonb;
  if jsonb_array_length(j -> 'rows') = 2 and j #>> '{rows,1,place}' = 'Inn A' and j #> '{rows,1,planned,0}' = 'null' and (j #>> '{rows,1,in_post}')::int = 2 then npass := npass + 1; else fails := fails || ('H4 unplanned: ' || (j -> 'rows')::text); end if;

  -- C1 (P1) No pay band: said, no £0 and no total.
  if j #>> '{cost,total}' is null and j #>> '{cost,why}' = 'no_band' and j #>> '{rows,0,cost}' is null and j #>> '{rows,0,cost_why}' = 'no_band' then npass := npass + 1; else fails := fails || ('C1 no band: ' || j::text); end if;
  -- C2 The middle of the band and the employer's costs, for somebody who may see pay at that property, and nobody else.
  insert into private.pay_bands (organisation_id, position_id, pay_type, min_pence, max_pence, from_on) values (org, p1, 'hourly', 1200, 1400, y0 - 400);
  j := pg_temp.as_user(uo, format('select public.hr_headcount(%L, %L)', org, y0))::jsonb;
  -- 40 hours at £13.00 is £2,259.52 a month (365 days / 7 / 12); 10 × 7 places + 2 × 9 = 88 months of one person
  select sum(n * (mid + e.ni_bp / 10000.0 * greatest(0, mid - e.ni_month_threshold_pence) + (private.fin_settings_of(org)).pension_bp / 10000.0 * greatest(0, least(mid, e.pension_high_month_pence) - e.pension_low_month_pence)))::text into v
  from (select 88 as n, 1300 * 40 * 365.0 / 84 as mid) x, lateral (select * from private.fin_employer_rates order by from_date desc limit 1) e;
  if abs((j #>> '{rows,0,cost}')::numeric - v::numeric) < 10000 and (j #>> '{rows,0,cost}')::bigint % 10000 = 0 and (j #>> '{cost,total}') = (j #>> '{rows,0,cost}') then npass := npass + 1; else fails := fails || ('C2 cost: ' || v || (j #>> '{rows,0}') || (j ->> 'cost')); end if;
  q := pg_temp.as_user(uh, format('select concat(x ? ''cost'', x #> ''{rows,0}'' ? ''cost'') from public.hr_headcount(%L, %L) x', org, y0)) || pg_temp.as_user(up, format('select concat(x #>> ''{cost,total}'' is not null, jsonb_array_length(x -> ''rows'')) from public.hr_headcount(%L, %L) x', org, y0));
  if q = 'fft1' then npass := npass + 1; else fails := fails || ('C3 who sees cost: ' || q); end if;
  -- C4 (P4) Under five places: hidden, and the total too, or it would give them away.
  perform pg_temp.as_user(uo, format('select public.hr_save_headcount(%L, %L, %L, %L, 2, 40, ''hourly'', null, null)', org, loc2, p1, y0));
  j := pg_temp.as_user(uo, format('select public.hr_headcount(%L, %L)', org, y0))::jsonb;
  if j #>> '{rows,1,cost}' is null and j #>> '{rows,1,cost_why}' = 'few' and j #>> '{cost,total}' is null and j #>> '{cost,why}' = 'few' and j #>> '{rows,0,cost}' is not null then npass := npass + 1; else fails := fails || ('C4 few: ' || j::text); end if;
  -- C5 (P5) Finance off: the plan and its cost still work, and there is no budget to put it in.
  delete from public.organisation_modules where organisation_id = org and module_key = 'finance';
  j := pg_temp.as_user(up, format('select public.hr_headcount(%L, %L)', org, y0))::jsonb;
  if j #>> '{rows,0,cost}' is not null and j #>> '{finance}' = 'false' then npass := npass + 1; else fails := fails || ('C5 no Finance: ' || j::text); end if;
  insert into public.organisation_modules (organisation_id, module_key) values (org, 'finance');

  -- B1 Into a draft budget: only with pay access and the right to change that budget.
  insert into private.fin_budgets (organisation_id, location_id, year_start, name, version, started_from, from_records) values (org, loc, y0, 'Hotel', 1, 'empty', false) returning id into b;
  insert into private.fin_budgets (organisation_id, location_id, year_start, name, version, started_from, from_records) values (org, null, y0, 'All', 1, 'empty', false) returning id into b2;
  insert into private.fin_budgets (organisation_id, location_id, year_start, name, version, started_from, from_records) values (orgz, locz, y0, 'Theirs', 1, 'empty', false) returning id into bz;
  q := left(pg_temp.as_user(uf, format('select public.hr_headcount_to_budget(%L, %L, false, null)', org, b)), 9) || left(pg_temp.as_user(up, format('select public.hr_headcount_to_budget(%L, %L, false, null)', org, b)), 9)
    || left(pg_temp.as_user(uz, format('select public.hr_headcount_to_budget(%L, %L, false, null)', org, b)), 9) || left(pg_temp.as_user(uo, format('select public.hr_headcount_to_budget(%L, %L, false, null)', org, b), 'aal1'), 9)
    || left(pg_temp.as_user(uo, format('select public.hr_headcount_to_budget(%L, %L, false, null)', org, bz)), 9) || left(pg_temp.as_user(uo, format('select public.hr_headcount_to_budget(%L, %L, false, null)', org, gen_random_uuid())), 9);
  if q = repeat('ERR:42501', 4) || repeat(substr(q, 37, 9), 2) and q not like '%{%' then npass := npass + 1; else fails := fails || ('B1 who: ' || q); end if;
  -- B2 Asking changes nothing; accepting writes wages and employer costs, hidden from somebody without pay access.
  j := pg_temp.as_user(uo, format('select public.hr_headcount_to_budget(%L, %L, false, null)', org, b))::jsonb;
  v := (select count(*) from private.fin_budget_lines where budget_id = b)::text;
  k := pg_temp.as_user(uo, format('select public.hr_headcount_to_budget(%L, %L, true, %L)', org, b, j ->> 'seen'))::jsonb;
  if v = '0' and (j ->> 'total')::bigint > 0 and k ->> 'on' is not null and k ->> 'changed' = 'false'
     and (select string_agg(distinct l.area || ':' || l.line || ':' || l.pay, ',') from private.fin_budget_lines l where l.budget_id = b) = 'food_drink:employer_costs:true,food_drink:wages:true'
     and (select sum(l.amount_pence) from private.fin_budget_lines l where l.budget_id = b) = (j ->> 'total')::bigint
     and pg_temp.as_user(uf, format('select public.fin_budget(%L, %L)', org, b)) not like '%' || (select amount_pence from private.fin_budget_lines where budget_id = b and line = 'wages' limit 1) || '%'
    then npass := npass + 1; else fails := fails || ('B2 accept: ' || v || j::text || k::text); end if;
  -- B3 (P3) The plan changes: the budget keeps its number, and says so.
  select sum(l.amount_pence)::text into v from private.fin_budget_lines l where l.budget_id = b;
  perform pg_temp.as_user(uh, format('select public.hr_save_headcount(%L, %L, %L, %L, 8, 40, ''hourly'', %L, %L)', org, loc, p1, y0, dk, (select x #>> '{rows,0,seen}' from (select pg_temp.as_user(uh, format('select public.hr_headcount(%L, %L)', org, y0))::jsonb x) s)));
  k := pg_temp.as_user(uo, format('select public.hr_headcount_to_budget(%L, %L, false, null)', org, b))::jsonb;
  q := left(pg_temp.as_user(uo, format('select public.hr_headcount_to_budget(%L, %L, true, %L)', org, b, j ->> 'seen')), 9);
  if k ->> 'changed' = 'true' and v = (select sum(l.amount_pence)::text from private.fin_budget_lines l where l.budget_id = b) and q = 'ERR:P0001' then npass := npass + 1; else fails := fails || ('B3 changed: ' || k::text || q); end if;
  -- B4 A position without a band stops it, and so does a budget that isn't a draft.
  perform pg_temp.as_user(uo, format('select public.hr_save_headcount(%L, %L, %L, %L, 1, 40, ''hourly'', null, null)', org, loc, p3, y0));
  j := pg_temp.as_user(uo, format('select public.hr_headcount_to_budget(%L, %L, false, null)', org, b))::jsonb;
  if j ->> 'why' = 'no_band' and j -> 'missing' = '["Sommelier"]' and j ->> 'total' is null and pg_temp.as_user(uo, format('select public.hr_headcount_to_budget(%L, %L, true, %L)', org, b, j ->> 'seen')) like 'ERR:P0001%' then npass := npass + 1; else fails := fails || ('B4 no band: ' || j::text); end if;
  delete from private.hr_headcount where position_id = p3;
  update private.fin_budgets set status = 'sent' where id = b;
  if pg_temp.as_user(uo, format('select public.hr_headcount_to_budget(%L, %L, false, null) ->> ''why''', org, b)) = 'not_draft' then npass := npass + 1; else fails := fails || 'B5 not a draft'::text; end if;

  -- Z1 Nothing for anon, no direct reads, and the changes plan (task 22) is never read here.
  if not exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('hr_plan', 'hr_plan_cost', 'hr_add_hr_goal', 'hr_headcount', 'hr_save_headcount', 'hr_headcount_to_budget')
                   and (has_function_privilege('anon', p.oid, 'execute') or p.prosrc ~ 'hr_change'))
     and not has_table_privilege('authenticated', 'private.hr_headcount', 'select') and not has_table_privilege('authenticated', 'private.hr_headcount_budgets', 'select') then npass := npass + 1; else fails := fails || 'Z1 grants'::text; end if;

  if cardinality(fails) > 0 then raise exception 'HR PLAN TEST FAILED (%): %', npass, array_to_string(fails, E'\n'); end if;
  raise exception 'HR PLAN TESTS PASSED (%/29)', npass;
end;
$t$;
