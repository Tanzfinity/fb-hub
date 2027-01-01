-- Taventra Hub · Days of earlier months that nobody signed (idea 1, 01/01/2027).
-- On the 1st the daily close showed "0 waiting" while the last day of the month before was not signed. Which days count, at which moment, and who sees them.
-- The moments are fixed, so the suite does not depend on the date or the time of day; only U5 to U7 use today.
-- Self-rolling-back. success → "FIN UNSIGNED DAYS TESTS PASSED (8/8)". Local database only.
do $t$
declare
  sfx text := substr(md5(random()::text), 1, 8);
  org uuid; org_b uuid; loc uuid; loc2 uuid; loc_b uuid; r_sign uuid; r_view uuid; r_blind uuid; m uuid;
  -- Olga owns A; Sid signs at the hotel only; Vera looks at everything; Bo may sign but not open Finance; Zed owns B
  uo uuid := gen_random_uuid(); us uuid := gen_random_uuid(); uv uuid := gen_random_uuid(); ub uuid := gen_random_uuid(); uz uuid := gen_random_uuid(); u uuid;
  v text; w text; j jsonb; d date; m1 date; passed int := 0;
  winter constant timestamptz := '2027-01-01 12:00+00';
begin
  execute $f$
    create function pg_temp.r(p_user uuid, p_sql text, p_aal text default 'aal2') returns text language plpgsql as $b$
    declare o text;
    begin
      perform set_config('request.jwt.claims', case when p_user is null then '{"role": "anon"}' else json_build_object('sub', p_user, 'role', 'authenticated', 'aal', p_aal)::text end, true);
      perform set_config('role', case when p_user is null then 'anon' else 'authenticated' end, true);
      begin execute p_sql into o; exception when others then o := 'ERR ' || sqlstate; end;
      perform set_config('role', 'none', true), set_config('request.jwt.claims', '', true);
      return coalesce(o, '');
    end $b$;
    -- the days of a property as somebody would be told at a moment: "2026-12-30 2026-12-31?", where ? waits for somebody else
    create function pg_temp.days(p_user uuid, p_org uuid, p_loc uuid, p_at timestamptz, p_except date default null) returns text language plpgsql as $b$
    declare o text;
    begin
      perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated', 'aal', 'aal2')::text, true);
      select string_agg(x.day || case when x.mine then '' else '?' end, ' ' order by x.day) into o from private.fin_unsigned_rows(p_org, p_loc, p_except, p_at) x;
      perform set_config('request.jwt.claims', '', true);
      return coalesce(o, '');
    end $b$ $f$;
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select x, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'fud-' || substr(x::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now() from unnest(array[uo, us, uv, ub, uz]) x;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;
  perform pg_temp.r(uo, format('select id from public.create_organisation(%L, %L, ''{hotel}'', ''Hotel A'')', 'FUD A', 'fud-a-' || sfx));
  perform pg_temp.r(uz, format('select id from public.create_organisation(%L, %L, ''{hotel}'', ''Hotel B'')', 'FUD B', 'fud-b-' || sfx));
  select id into org from public.organisations where slug = 'fud-a-' || sfx;
  select id into org_b from public.organisations where slug = 'fud-b-' || sfx;
  select id into loc from public.locations where organisation_id = org;
  select id into loc_b from public.locations where organisation_id = org_b;
  insert into public.locations (organisation_id, name) values (org, 'Inn A') returning id into loc2;
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source) values (org, 'module', 'finance', 'manual'), (org_b, 'module', 'finance', 'manual');
  insert into public.organisation_modules (organisation_id, module_key) values (org, 'finance'), (org_b, 'finance');
  insert into public.roles (organisation_id, key, name) values (org, 'fud_sign', 'Signs') returning id into r_sign;
  insert into public.roles (organisation_id, key, name) values (org, 'fud_view', 'Looks') returning id into r_view;
  insert into public.roles (organisation_id, key, name) values (org, 'fud_blind', 'Signs, no Finance') returning id into r_blind;
  insert into public.role_permissions (organisation_id, role_id, permission_key)
  select org, r_sign, x from unnest(array['finance.view', 'finance.close_day']) x union all select org, r_view, x from unnest(array['finance.view', 'finance.bills', 'locations.access_all']) x
  union all select org, r_blind, x from unnest(array['finance.close_day', 'locations.access_all']) x;
  insert into public.memberships (organisation_id, user_id, role_id) values (org, us, r_sign), (org, uv, r_view), (org, ub, r_blind);
  select id into m from public.memberships where organisation_id = org and user_id = us;
  insert into public.employee_assignments (organisation_id, membership_id, location_id) values (org, m, loc);
  insert into private.fin_close_settings (location_id, organisation_id, from_day, second_person) values (loc, org, '2026-12-29', true), (loc_b, org_b, '2026-12-29', true);

  -- U1 the finding: on 1 January, the days of December that nobody signed. Not the day before the close was switched on, not a signed one, not a day that was shut
  insert into private.fin_days (organisation_id, location_id, day, status, submitted_by, submitted_at, signed_by, signed_at) values
    (org, loc, '2026-12-28', 'draft', null, null, null, null), (org, loc, '2026-12-29', 'closed', uo, now(), uo, now()), (org, loc, '2026-12-31', 'handed_in', uv, now(), null, null);
  if pg_temp.days(uo, org, null, winter) <> '2026-12-30 2026-12-31' then raise exception 'FIN UNSIGNED DAYS TEST FAILED: U1 %', pg_temp.days(uo, org, null, winter); end if;
  insert into private.fin_closed_days (location_id, day, organisation_id, reason) values (loc, '2026-12-30', org, 'Shut'), (loc, '2026-12-31', org, 'Shut');
  -- a shut day that somebody handed in still waits for a signature
  if pg_temp.days(uo, org, loc, winter) <> '2026-12-31' then raise exception 'FIN UNSIGNED DAYS TEST FAILED: U1 shut %', pg_temp.days(uo, org, loc, winter); end if;
  delete from private.fin_closed_days where organisation_id = org;
  update private.fin_days set status = 'reopened', signed_by = null, signed_at = null, reopened_by = uo, reopened_at = now(), reopened_reason = 'Wrong' where location_id = loc and day = '2026-12-29';
  if pg_temp.days(uo, org, loc, winter) <> '2026-12-29 2026-12-30 2026-12-31' then raise exception 'FIN UNSIGNED DAYS TEST FAILED: U1 opened again'; end if;
  update private.fin_days set status = 'closed', signed_by = uo, signed_at = now() where location_id = loc and day = '2026-12-29';
  passed := passed + 1;

  -- U2 the borders: only earlier months, and only days that are over. The trading day ends at 05:00
  if pg_temp.days(uo, org, loc, '2026-12-31 23:59:59+00') <> '' then raise exception 'FIN UNSIGNED DAYS TEST FAILED: U2 still December'; end if;
  if pg_temp.days(uo, org, loc, '2027-01-01 00:00+00') <> '2026-12-30' or pg_temp.days(uo, org, loc, '2027-01-01 04:59:59+00') <> '2026-12-30' then raise exception 'FIN UNSIGNED DAYS TEST FAILED: U2 the night'; end if;
  if pg_temp.days(uo, org, loc, '2027-01-01 05:00+00') <> '2026-12-30 2026-12-31' then raise exception 'FIN UNSIGNED DAYS TEST FAILED: U2 the morning'; end if;
  -- summer time: 1 July 00:30 in London is still 30 June in UTC
  update private.fin_close_settings set from_day = '2026-06-29' where location_id = loc;
  if pg_temp.days(uo, org, loc, '2026-06-30 23:30+00') <> '2026-06-29' then raise exception 'FIN UNSIGNED DAYS TEST FAILED: U2 summer %', pg_temp.days(uo, org, loc, '2026-06-30 23:30+00'); end if;
  passed := passed + 1;

  -- U3 six ended months, as the months to close on the overview: in January from 1 July on
  select min(x)::date, count(*) into d, v from unnest(string_to_array(replace(pg_temp.days(uo, org, loc, winter), '?', ''), ' ')) x;
  if d <> '2026-07-01' or v::int <> 183 then raise exception 'FIN UNSIGNED DAYS TEST FAILED: U3 % %', d, v; end if;   -- 184 days, one of them signed
  update private.fin_close_settings set from_day = '2026-12-29' where location_id = loc;
  passed := passed + 1;

  -- U4 a closed month is settled, also with an open day in it; opened again it counts again. The month on the screen is left out
  insert into private.fin_months (organisation_id, location_id, month, version, status, rows) values (org, loc, '2026-12-01', 1, 'locked', '[]');
  if pg_temp.days(uo, org, loc, winter) <> '' then raise exception 'FIN UNSIGNED DAYS TEST FAILED: U4 closed'; end if;
  insert into private.fin_months (organisation_id, location_id, month, version, status, reason) values (org, loc, '2026-12-01', 2, 'open', 'Wrong');
  if pg_temp.days(uo, org, loc, winter) = '' then raise exception 'FIN UNSIGNED DAYS TEST FAILED: U4 opened again'; end if;
  if pg_temp.days(uo, org, loc, winter, '2026-12-17') <> '' or pg_temp.days(uo, org, loc, winter, '2026-11-01') = '' then raise exception 'FIN UNSIGNED DAYS TEST FAILED: U4 month on screen'; end if;
  -- switched off, or moved to a later first day: only the day that was handed in, which still holds December open
  foreach v in array array[null, '2027-01-01', '2026-12-31'] loop
    update private.fin_close_settings set from_day = v::date where location_id = loc;
    if pg_temp.days(uo, org, loc, winter) <> '2026-12-31' then raise exception 'FIN UNSIGNED DAYS TEST FAILED: U4 first day % %', v, pg_temp.days(uo, org, loc, winter); end if;
  end loop;
  if pg_temp.days(uo, org, loc, winter, '2026-12-01') <> '' then raise exception 'FIN UNSIGNED DAYS TEST FAILED: U4 off, month on screen'; end if;
  delete from private.fin_days where location_id = loc and day = '2026-12-31';
  update private.fin_close_settings set from_day = null where location_id = loc;
  if pg_temp.days(uo, org, loc, winter) <> '' then raise exception 'FIN UNSIGNED DAYS TEST FAILED: U4 off'; end if;
  passed := passed + 1;

  -- from here with today: the last day of the month before, and two more
  m1 := date_trunc('month', now() at time zone 'Europe/London')::date;
  delete from private.fin_days where organisation_id = org;
  delete from private.fin_months where organisation_id = org;
  insert into private.fin_settings (organisation_id, day_ends_at) values (org, '00:00'), (org_b, '00:00') on conflict (organisation_id) do update set day_ends_at = '00:00';
  update private.fin_close_settings set from_day = m1 - 3;
  insert into private.fin_close_settings (location_id, organisation_id, from_day, second_person) values (loc2, org, m1 - 1, false);

  -- U5 who sees them: whoever may open Finance and sign, for their own properties, after two-step sign-in. Nobody else, and never another business
  w := 'select string_agg((x ->> ''name'') || '' '' || (x ->> ''total'') || ''/'' || (x ->> ''mine''), '', '' order by x ->> ''name'') from jsonb_array_elements(public.fin_unsigned_days(%L)) x';
  if pg_temp.r(uo, format(w, org)) <> 'Hotel A 3/3, Inn A 1/1' then raise exception 'FIN UNSIGNED DAYS TEST FAILED: U5 owner %', pg_temp.r(uo, format(w, org)); end if;
  if pg_temp.r(us, format(w, org)) <> 'Hotel A 3/3' then raise exception 'FIN UNSIGNED DAYS TEST FAILED: U5 one property'; end if;
  if pg_temp.r(uv, format(w, org)) <> '' then raise exception 'FIN UNSIGNED DAYS TEST FAILED: U5 may not sign'; end if;
  foreach u in array array[ub, uz] loop
    if pg_temp.r(u, format(w, org)) <> 'ERR 42501' then raise exception 'FIN UNSIGNED DAYS TEST FAILED: U5 no Finance, or another business'; end if;
  end loop;
  if pg_temp.r(uo, format(w, org), 'aal1') <> 'ERR 42501' or pg_temp.r(null, format(w, org)) <> 'ERR 42501' then raise exception 'FIN UNSIGNED DAYS TEST FAILED: U5 one step, or nobody'; end if;
  -- a property that is not theirs, or another business's: nothing, and no hint
  if pg_temp.r(us, format('select public.fin_unsigned_days(%L, %L)', org, loc2)) <> '[]' or pg_temp.r(uo, format('select public.fin_unsigned_days(%L, %L)', org, loc_b)) <> '[]' then raise exception 'FIN UNSIGNED DAYS TEST FAILED: U5 property'; end if;
  if has_function_privilege('anon', 'public.fin_unsigned_days(uuid,uuid,date)', 'execute') or has_function_privilege('anon', 'private.fin_days_attention(uuid)', 'execute')
     or has_function_privilege('authenticated', 'private.fin_unsigned_rows(uuid,uuid,date,timestamptz)', 'execute') then raise exception 'FIN UNSIGNED DAYS TEST FAILED: U5 grants'; end if;
  passed := passed + 1;

  -- U6 what the page shows: the first five days, a count for each month, the way in. A day that the person handed in themselves waits for somebody else
  update private.fin_close_settings set from_day = m1 - 7 where location_id = loc;
  insert into private.fin_days (organisation_id, location_id, day, status, submitted_by, submitted_at) values (org, loc, m1 - 7, 'handed_in', uo, now());
  insert into private.fin_day_hand_ins (organisation_id, location_id, day, handed_in_by, handed_in_at) values (org, loc, m1 - 7, uo, now());
  j := pg_temp.r(uo, format('select public.fin_unsigned_days(%L, %L) -> 0', org, loc))::jsonb;
  if j ->> 'total' <> '7' or j ->> 'mine' <> '6' or jsonb_array_length(j -> 'days') <> 5 or j #>> '{days,0,day}' <> (m1 - 7)::text or (j #>> '{days,0,mine}')::boolean or not (j #>> '{days,1,mine}')::boolean
     or j #>> '{days,0,status}' <> 'handed_in' or j #>> '{days,1,status}' <> 'not_started' or j ->> 'first' <> (m1 - 6)::text or j #>> '{months,0,month}' <> date_trunc('month', m1 - 1)::date::text or (j #>> '{months,0,n}')::int <> 7 then
    raise exception 'FIN UNSIGNED DAYS TEST FAILED: U6 %', j; end if;
  -- where one person is enough, it is theirs
  update private.fin_close_settings set second_person = false where location_id = loc;
  if pg_temp.r(uo, format('select public.fin_unsigned_days(%L, %L) #>> ''{0,mine}''', org, loc)) <> '7' then raise exception 'FIN UNSIGNED DAYS TEST FAILED: U6 one person'; end if;
  update private.fin_close_settings set second_person = true where location_id = loc;
  passed := passed + 1;

  -- U7 My work (the Action Centre): one line for a property, straight to the oldest day that this person can sign; nothing that waits for somebody else
  w := format('select coalesce(string_agg(i.title || ''|'' || i.detail || ''|'' || i.link, '';'' order by i.detail), ''-'') from public.action_items(%L) i where i.kind = ''day_unsigned''', org);
  v := pg_temp.r(uo, w);
  if v <> format('6 days of earlier months are not signed|Hotel A. The oldest is %s.|/finance/daily-close/%s/%s;1 day of an earlier month is not signed|Inn A, %s|/finance/daily-close/%s/%s',
      to_char(m1 - 6, 'DD/MM/YYYY'), loc, m1 - 6, to_char(m1 - 1, 'DD/MM/YYYY'), loc2, m1 - 1) then raise exception 'FIN UNSIGNED DAYS TEST FAILED: U7 %', v; end if;
  if pg_temp.r(uv, w) <> '-' or pg_temp.r(ub, w) <> '-' or pg_temp.r(uz, w) <> '-' or pg_temp.r(uo, w, 'aal1') <> '-' then raise exception 'FIN UNSIGNED DAYS TEST FAILED: U7 who'; end if;
  if pg_temp.r(us, w) not like '7 days of earlier months are not signed|Hotel A.%' then raise exception 'FIN UNSIGNED DAYS TEST FAILED: U7 one property %', pg_temp.r(us, w); end if;
  if (select k.departments from private.action_kind_departments() k where k.kind = 'day_unsigned') is distinct from array['mine'] then raise exception 'FIN UNSIGNED DAYS TEST FAILED: U7 departments'; end if;
  -- signed: gone
  update private.fin_close_settings set from_day = m1 where location_id = loc2;
  insert into private.fin_months (organisation_id, location_id, month, version, status, rows) values (org, loc, date_trunc('month', m1 - 1)::date, 1, 'locked', '[]');
  if pg_temp.r(uo, w) <> '-' then raise exception 'FIN UNSIGNED DAYS TEST FAILED: U7 settled'; end if;
  passed := passed + 1;

  -- U8 a property that closed for good, and Finance switched off: nothing
  update private.fin_close_settings set from_day = m1 - 1 where location_id = loc2;
  update public.locations set archived_at = now() where id = loc2;
  if pg_temp.r(uo, format('select public.fin_unsigned_days(%L)', org)) <> '[]' then raise exception 'FIN UNSIGNED DAYS TEST FAILED: U8 closed property'; end if;
  update public.locations set archived_at = null where id = loc2;
  delete from public.organisation_modules where organisation_id = org and module_key = 'finance';
  if pg_temp.r(uo, w) <> '-' or pg_temp.r(uo, format('select public.fin_unsigned_days(%L)', org)) <> 'ERR 42501' then raise exception 'FIN UNSIGNED DAYS TEST FAILED: U8 module off'; end if;
  passed := passed + 1;
  raise exception 'FIN UNSIGNED DAYS TESTS PASSED (%/8)', passed;
end;
$t$;
