-- Taventra Hub · A reminder before right-to-work papers that nobody checked are deleted (owner, 01/01/2027).
-- In the Action Centre from 14 days before, for people who may see those papers. Every date is compared with what the nightly clean-up really deletes.
-- Self-rolling-back. success → "HR PAPERS REMINDER TESTS PASSED (6/6)". Local database only.
do $t$
declare
  sfx text := substr(md5(random()::text), 1, 8);
  org uuid; org_b uuid; loc uuid; loc2 uuid; r_inn uuid; r_plain uuid;
  -- Olga owns A; Hana is HR for everything; Ida is HR at the inn only; Pat may manage people but not open HR; Nora is the new starter at the hotel; Zed owns B
  uo uuid := gen_random_uuid(); uh uuid := gen_random_uuid(); ui uuid := gen_random_uuid(); up uuid := gen_random_uuid(); un uuid := gen_random_uuid(); uz uuid := gen_random_uuid(); u uuid;
  mn uuid; mh uuid; pa uuid; pb uuid; w text; v text; h uuid; n int; passed int := 0; g date;
  today date := (now() at time zone 'Europe/London')::date;
begin
  execute $f$
    create function pg_temp.r(p_user uuid, p_sql text, p_aal text default 'aal2') returns text language plpgsql as $b$
    declare o text;
    begin
      perform set_config('request.jwt.claims', case when p_user is null then '{"role": "anon"}' else json_build_object('sub', p_user, 'role', 'authenticated', 'aal', p_aal)::text end, true);
      perform set_config('role', case when p_user is null then 'anon' else 'authenticated' end, true);
      begin execute p_sql into o; exception when others then o := 'ERR ' || sqlstate || ' ' || sqlerrm; end;
      perform set_config('role', 'none', true), set_config('request.jwt.claims', '', true);
      return coalesce(o, '');
    end $b$ $f$;
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select x, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'hpr-' || substr(x::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now() from unnest(array[uo, uh, ui, up, un, uz]) x;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;
  insert into public.profiles (id) select x from unnest(array[uo, uh, ui, up, un, uz]) x on conflict do nothing;
  update public.profiles set full_name = 'Nora New' where id = un;
  org := pg_temp.r(uo, format('select id from public.create_organisation(%L, %L, ''{hotel}'', ''Hotel A'')', 'HPR A', 'hpr-a-' || sfx))::uuid;
  org_b := pg_temp.r(uz, format('select id from public.create_organisation(%L, %L, ''{hotel}'', ''Hotel B'')', 'HPR B', 'hpr-b-' || sfx))::uuid;
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source) select o, 'module', k, 'manual' from unnest(array[org, org_b]) o, unnest(array['staff', 'hr_pay']) k on conflict do nothing;
  insert into public.organisation_modules (organisation_id, module_key) select o, k from unnest(array[org, org_b]) o, unnest(array['staff', 'hr_pay']) with ordinality x(k, i) order by i on conflict do nothing;
  select id into loc from public.locations where organisation_id = org;
  insert into public.locations (organisation_id, name) values (org, 'Inn A') returning id into loc2;
  insert into public.roles (organisation_id, key, name) values (org, 'hpr_inn', 'HR at the inn') returning id into r_inn;
  insert into public.roles (organisation_id, key, name) values (org, 'hpr_plain', 'People, not HR') returning id into r_plain;
  insert into public.role_permissions (organisation_id, role_id, permission_key)
  select org, r_inn, x from unnest(array['hr.view', 'people.view', 'departments.access_all']) x union all select org, r_plain, x from unnest(array['people.view', 'people.manage', 'staff.new_starters', 'actions.manage', 'locations.access_all', 'departments.access_all']) x;
  insert into public.memberships (organisation_id, user_id, role_id) select org, y.u, r.id from (values (uh, 'hr_payroll'), (un, 'team_member'), (ui, 'hpr_inn'), (up, 'hpr_plain')) y(u, k) join public.roles r on r.organisation_id = org and r.key = y.k;
  insert into public.employee_assignments (organisation_id, membership_id, location_id) select org, m.id, case when m.user_id = ui then loc2 else loc end from public.memberships m where m.organisation_id = org and m.user_id in (ui, un);
  select id into mn from public.memberships where organisation_id = org and user_id = un;
  select id into mh from public.memberships where organisation_id = org and user_id = uh;
  insert into private.hr_starter_papers (organisation_id, membership_id, path, sent, at) values (org, mn, org || '/' || mn || '/passport.jpg', true, now() - interval '85 days') returning id into pa;
  w := format('select coalesce(string_agg(concat_ws(''|'', i.title, i.detail, i.link, i.ref_id, i.location_id, (i.due_at at time zone ''Europe/London'')::date), '';''), ''-'') from public.action_items(%L) i where i.kind = ''starter_papers_unchecked''', org);

  -- D1 the border days, next to what the night really does: on the day that it names, the papers are still there; the night after, they are gone
  -- sent in the middle of a day, and at midnight exactly
  foreach v in array array['2026-09-10 15:30+00', '2026-09-10 00:00+00'] loop
    update private.hr_starter_papers set at = v::timestamptz where id = pa;
    g := private.hr_paper_goes_on(v::timestamptz, null);
    if g <> date '2026-12-10' then raise exception 'HR PAPERS REMINDER TEST FAILED: D1 %', g; end if;
    begin
      perform private.hr_purge_right_to_work(g - 1, 500);
      if not exists (select 1 from private.hr_starter_papers where id = pa) then raise exception 'HR PAPERS REMINDER TEST FAILED: D1 gone a day early'; end if;
      perform private.hr_purge_right_to_work(g, 500);
      if exists (select 1 from private.hr_starter_papers where id = pa) then raise exception 'HR PAPERS REMINDER TEST FAILED: D1 still there'; end if;
      raise exception 'undo' using errcode = 'UU001';
    exception when sqlstate 'UU001' then null;
    end;
  end loop;
  -- somebody who leaves: the night after the last day
  if private.hr_paper_goes_on('2026-09-10 15:30+00', '2026-09-20') <> date '2026-09-21' or private.hr_paper_goes_on('2026-09-10 15:30+00', '2027-09-20') <> date '2026-12-10' then raise exception 'HR PAPERS REMINDER TEST FAILED: D1 leaving'; end if;
  passed := passed + 1;

  -- D2 from 14 days before, not earlier, and until the last day. Midday, so that the day in UTC and in London is the same
  for n in 0..15 loop
    update private.hr_starter_papers set at = ((today + n - 91) + time '12:00') at time zone 'UTC' where id = pa;   -- goes in n days
    v := pg_temp.r(uh, w);
    if (v <> '-') <> (n <= 14) then raise exception 'HR PAPERS REMINDER TEST FAILED: D2 % days before: %', n, v; end if;
  end loop;
  update private.hr_starter_papers set at = ((today + 14 - 91) + time '12:00') at time zone 'UTC' where id = pa;
  -- the person who sent them and the last day, and nothing else: no kind of paper, no name in the title (a title goes into notices)
  v := pg_temp.r(uh, w);
  if v <> concat_ws('|', 'Papers of a new starter that nobody has checked', 'Nora New. They are deleted after ' || to_char(today + 13, 'DD/MM/YYYY') || '.', '/staff/' || mn || '?tab=pay', mn, loc, today + 13) then raise exception 'HR PAPERS REMINDER TEST FAILED: D2 words %', v; end if;
  passed := passed + 1;

  -- D3 who: HR for that person, after two-step sign-in. Not HR of another property, a manager without HR, the person, or another business
  if pg_temp.r(uo, w) = '-' then raise exception 'HR PAPERS REMINDER TEST FAILED: D3 owner'; end if;
  foreach u in array array[ui, up, un, uz] loop
    if pg_temp.r(u, w) <> '-' then raise exception 'HR PAPERS REMINDER TEST FAILED: D3 seen by %', u; end if;
  end loop;
  if pg_temp.r(uh, w, 'aal1') <> '-' then raise exception 'HR PAPERS REMINDER TEST FAILED: D3 one step'; end if;
  if pg_temp.r(null, format('select count(*) from private.hr_papers_attention(%L)', org)) not like 'ERR 42501%' or has_function_privilege('anon', 'private.hr_papers_attention(uuid)', 'execute')
     or has_function_privilege('authenticated', 'private.hr_paper_goes_on(timestamptz,date)', 'execute') then raise exception 'HR PAPERS REMINDER TEST FAILED: D3 nobody'; end if;
  -- HR's own papers are for somebody else to check
  insert into private.hr_starter_papers (organisation_id, membership_id, path, sent, at) values (org, mh, org || '/' || mh || '/own.jpg', true, now() - interval '85 days') returning id into pb;
  if pg_temp.r(uh, w) like '%;%' or pg_temp.r(uo, w) not like '%;%' then raise exception 'HR PAPERS REMINDER TEST FAILED: D3 own papers'; end if;
  delete from private.hr_starter_papers where id = pb;
  if (select k.departments from private.action_kind_departments() k where k.kind = 'starter_papers_unchecked') is distinct from array['team'] then raise exception 'HR PAPERS REMINDER TEST FAILED: D3 departments'; end if;
  passed := passed + 1;

  -- D4 one line for a person, with the first day; a paper that was never sent isn't one; checked or sent back: gone
  insert into private.hr_starter_papers (organisation_id, membership_id, path, sent, at) values (org, mn, org || '/' || mn || '/two.jpg', true, ((today + 5 - 91) + time '12:00') at time zone 'UTC') returning id into pb;
  v := pg_temp.r(uh, w);
  if v like '%;%' or v not like '%after ' || to_char(today + 4, 'DD/MM/YYYY') || '.%' then raise exception 'HR PAPERS REMINDER TEST FAILED: D4 two papers %', v; end if;
  v := pg_temp.r(uh, format('select public.hr_check_starter_paper(%L, false)', pb));
  if v like 'ERR%' or pg_temp.r(uh, w) not like '%after ' || to_char(today + 13, 'DD/MM/YYYY') || '.%' then raise exception 'HR PAPERS REMINDER TEST FAILED: D4 sent back %', v; end if;
  insert into storage.objects (bucket_id, name) values ('staff-docs', org || '/' || mn || '/passport.jpg');
  update private.hr_starter_papers set path = org || '/' || mn || '/' || gen_random_uuid() || '.jpg' where id = pa;
  insert into storage.objects (bucket_id, name) select 'staff-docs', path from private.hr_starter_papers where id = pa;
  v := pg_temp.r(uh, format('select public.hr_check_starter_paper(%L, true, ''Passport'', %L, ''original'')', pa, today));
  if v <> '' or pg_temp.r(uh, w) <> '-' then raise exception 'HR PAPERS REMINDER TEST FAILED: D4 checked %', v; end if;
  insert into private.hr_starter_papers (organisation_id, membership_id, path, sent, at) values (org, mn, org || '/' || mn || '/three.jpg', false, ((today + 5 - 91) + time '12:00') at time zone 'UTC') returning id into pa;
  if pg_temp.r(uh, w) <> '-' then raise exception 'HR PAPERS REMINDER TEST FAILED: D4 never sent'; end if;
  update private.hr_starter_papers set sent = true where id = pa;
  passed := passed + 1;

  -- D5 a hold keeps them, so there is nothing to warn about; afterwards there is again
  h := pg_temp.r(uh, format('select public.hr_hold_records(%L, ''A claim'')', mn))::uuid;
  if pg_temp.r(uh, w) <> '-' then raise exception 'HR PAPERS REMINDER TEST FAILED: D5 held'; end if;
  perform private.hr_purge_right_to_work(today + 30, 500);
  if not exists (select 1 from private.hr_starter_papers where id = pa) then raise exception 'HR PAPERS REMINDER TEST FAILED: D5 deleted in spite of it'; end if;
  perform pg_temp.r(uh, format('select public.hr_release_hold(%L)', h));
  if pg_temp.r(uh, w) = '-' then raise exception 'HR PAPERS REMINDER TEST FAILED: D5 released'; end if;
  passed := passed + 1;

  -- D6 somebody who leaves soon: their last day counts. Deleted people and HR & Pay switched off: nothing
  update private.hr_starter_papers set at = now() - interval '2 days' where id = pa;
  if pg_temp.r(uh, w) <> '-' then raise exception 'HR PAPERS REMINDER TEST FAILED: D6 new papers'; end if;
  update public.memberships set ends_on = today + 7 where id = mn;
  if pg_temp.r(uh, w) not like '%after ' || to_char(today + 7, 'DD/MM/YYYY') || '.%' then raise exception 'HR PAPERS REMINDER TEST FAILED: D6 leaving %', pg_temp.r(uh, w); end if;
  update public.memberships set deleted_at = now(), status = 'suspended' where id = mn;
  if pg_temp.r(uh, w) <> '-' then raise exception 'HR PAPERS REMINDER TEST FAILED: D6 deleted'; end if;
  update public.memberships set deleted_at = null, status = 'active' where id = mn;
  if pg_temp.r(uh, w) = '-' then raise exception 'HR PAPERS REMINDER TEST FAILED: D6 back'; end if;
  delete from public.organisation_modules where organisation_id = org and module_key = 'hr_pay';
  if pg_temp.r(uh, w) <> '-' then raise exception 'HR PAPERS REMINDER TEST FAILED: D6 module off'; end if;
  passed := passed + 1;
  raise exception 'HR PAPERS REMINDER TESTS PASSED (%/6)', passed;
end;
$t$;
