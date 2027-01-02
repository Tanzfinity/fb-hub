-- Taventra Hub · Each business chooses how long the check-ins of new starters are kept (owner, 01/01/2027).
-- Until it chooses, nothing changes: 365 days after the first 90 days, or after leaving if that is sooner. A hold keeps them.
-- Self-rolling-back. success → "NEW STARTER KEEPING TESTS PASSED (6/6)". Local database only.
do $t$
declare
  sfx text := substr(md5(random()::text), 1, 8);
  org uuid; org_b uuid; r_look uuid;
  -- Olga owns A; Mia looks after new starters there, without the settings; Sam is staff; Zed owns B
  uo uuid := gen_random_uuid(); um uuid := gen_random_uuid(); us uuid := gen_random_uuid(); uz uuid := gen_random_uuid(); u uuid;
  p uuid[]; pb uuid; i int; v text; h uuid; today date; passed int := 0;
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
    end $b$;
    -- which of these people still have a plan and a check-in after tonight: "1 3"; a person who has only one of the two is shown as "2!"
    create function pg_temp.kept(p_people uuid[]) returns text language plpgsql as $b$
    declare o text;
    begin
      perform private.ns_purge();
      select string_agg(x.i || case when x.a and x.b then '' else '!' end, ' ' order by x.i) into o
      from (select i, exists (select 1 from public.ns_checkins c where c.membership_id = m) as a, exists (select 1 from public.ns_plans c where c.membership_id = m) as b from unnest(p_people) with ordinality y(m, i)) x where x.a or x.b;
      return coalesce(o, '');
    end $b$;
    create function pg_temp.fill(p_people uuid[]) returns void language sql as $b$
      insert into public.ns_checkins (organisation_id, membership_id, day, rating) select m.organisation_id, m.id, 7, 'good' from public.memberships m where m.id = any (p_people) on conflict do nothing;
      insert into public.ns_plans (organisation_id, membership_id) select m.organisation_id, m.id from public.memberships m where m.id = any (p_people) on conflict do nothing $b$ $f$;
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select x, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'nsk-' || substr(x::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now() from unnest(array[uo, um, us, uz]) x;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;
  org := pg_temp.r(uo, format('select id from public.create_organisation(%L, %L, ''{restaurant}'', ''Site A'')', 'NSK A', 'nsk-a-' || sfx))::uuid;
  org_b := pg_temp.r(uz, format('select id from public.create_organisation(%L, %L, ''{restaurant}'', ''Site B'')', 'NSK B', 'nsk-b-' || sfx))::uuid;
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source) select o, 'module', k, 'manual' from unnest(array[org, org_b]) o, unnest(array['staff', 'hr_pay']) k on conflict do nothing;
  insert into public.organisation_modules (organisation_id, module_key) select o, 'staff' from unnest(array[org, org_b]) o on conflict do nothing;
  insert into public.roles (organisation_id, key, name) values (org, 'nsk_look', 'Looks after starters') returning id into r_look;
  insert into public.role_permissions (organisation_id, role_id, permission_key) select org, r_look, x from unnest(array['staff.new_starters', 'people.view', 'locations.access_all', 'departments.access_all']) x;
  insert into public.memberships (organisation_id, user_id, role_id) values (org, um, r_look);
  insert into public.memberships (organisation_id, user_id, role_id) select org, us, r.id from public.roles r where r.organisation_id = org and r.key = 'team_member';
  today := private.org_today(org);
  -- six people in A and one in B, without an account of their own to keep the fixture small
  for i in 1..7 loop
    u := gen_random_uuid();
    insert into auth.users (id, instance_id, aud, role, email, created_at, updated_at) values (u, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'nsk-p' || i || '-' || sfx || '@example.test', now(), now());
    insert into public.memberships (organisation_id, user_id, role_id) select o, u, r.id from (select case when i = 7 then org_b else org end as o) x join public.roles r on r.organisation_id = x.o and r.key = 'team_member' returning id into h;
    if i = 7 then pb := h; else p := p || h; end if;
  end loop;

  -- K1 nothing chosen: to the day as before. 1 and 2 by their start, 3 and 4 by their last day, 5 is new, 6 started long ago
  update public.memberships set starts_on = today - 455 where id = p[1];
  update public.memberships set starts_on = today - 456 where id = p[2];
  update public.memberships set starts_on = today - 400, ends_on = today - 365 where id = p[3];
  update public.memberships set starts_on = today - 400, ends_on = today - 366 where id = p[4];
  update public.memberships set starts_on = today - 20 where id = p[5];
  update public.memberships set starts_on = today - 1500 where id = p[6];
  perform pg_temp.fill(p);
  v := pg_temp.kept(p);
  if v <> '1 3 5' then raise exception 'NEW STARTER KEEPING TEST FAILED: K1 %', v; end if;
  if pg_temp.r(um, format('select public.ns_keep_months(%L)', org)) <> '12' then raise exception 'NEW STARTER KEEPING TEST FAILED: K1 shown'; end if;
  passed := passed + 1;

  -- K2 who chooses: whoever may manage the business; from 3 to 72 months; nobody from another business, nobody without signing in
  if pg_temp.r(um, format('select public.ns_set_keep_months(%L, 24, 12)', org)) not like 'ERR 42501%' or pg_temp.r(us, format('select public.ns_set_keep_months(%L, 24, 12)', org)) not like 'ERR 42501%'
     or pg_temp.r(uz, format('select public.ns_set_keep_months(%L, 24, 12)', org)) not like 'ERR 42501%' or pg_temp.r(null, format('select public.ns_set_keep_months(%L, 24, 12)', org)) not like 'ERR 42501%'
     or pg_temp.r(us, format('select public.ns_keep_months(%L)', org)) not like 'ERR 42501%' or pg_temp.r(uz, format('select public.ns_keep_months(%L)', org)) not like 'ERR 42501%' or pg_temp.r(null, format('select public.ns_keep_months(%L)', org)) not like 'ERR 42501%' then
    raise exception 'NEW STARTER KEEPING TEST FAILED: K2 who'; end if;
  if has_function_privilege('anon', 'public.ns_keep_months(uuid)', 'execute') or has_function_privilege('anon', 'public.ns_set_keep_months(uuid,integer,integer)', 'execute') or has_function_privilege('authenticated', 'private.ns_over()', 'execute') then raise exception 'NEW STARTER KEEPING TEST FAILED: K2 grants'; end if;
  foreach v in array array['2', '73', 'null', '0', '-5'] loop
    if pg_temp.r(uo, format('select public.ns_set_keep_months(%L, %s, 12)', org, v)) not like 'ERR P0001%' then raise exception 'NEW STARTER KEEPING TEST FAILED: K2 % months', v; end if;
  end loop;
  foreach v in array array['3', '72', '24'] loop
    if pg_temp.r(uo, format('select public.ns_set_keep_months(%1$L, %2$s, public.ns_keep_months(%1$L))', org, v)) <> '' or pg_temp.r(um, format('select public.ns_keep_months(%L)', org)) <> v then raise exception 'NEW STARTER KEEPING TEST FAILED: K2 % months refused', v; end if;
  end loop;
  -- the page showed 12 and somebody chose 24 since: nothing is saved, so nothing is deleted without the warning
  if pg_temp.r(uo, format('select public.ns_set_keep_months(%L, 12, 12)', org)) not like 'ERR P0001%' or pg_temp.r(uo, format('select public.ns_set_keep_months(%L, 12, null)', org)) not like 'ERR P0001%'
     or pg_temp.r(um, format('select public.ns_keep_months(%L)', org)) <> '24' then raise exception 'NEW STARTER KEEPING TEST FAILED: K2 an old page'; end if;
  passed := passed + 1;

  -- K3 the chosen time counts from the end of the first 90 days, or from leaving if that is sooner; to the day
  update public.memberships set starts_on = (today - interval '24 months')::date - 90 where id = p[1];
  update public.memberships set starts_on = (today - interval '24 months')::date - 91 - 3 where id = p[2];   -- 3 more: 29 February and the ends of months
  update public.memberships set starts_on = (today - interval '24 months')::date - 20, ends_on = (today - interval '24 months')::date + 3 where id = p[3];
  update public.memberships set starts_on = (today - interval '24 months')::date - 20, ends_on = (today - interval '24 months')::date - 4 where id = p[4];
  update public.memberships set starts_on = today - 20 where id = p[5];
  update public.memberships set starts_on = today - 1500 where id = p[6];
  perform pg_temp.fill(p);
  v := pg_temp.kept(p);
  if v <> '1 3 5' then raise exception 'NEW STARTER KEEPING TEST FAILED: K3 %', v; end if;
  -- the shortest time never touches the routine itself: it lists people for 120 days
  perform pg_temp.r(uo, format('select public.ns_set_keep_months(%L, 3, 24)', org));
  update public.memberships set starts_on = today - 120 where id = p[1];
  update public.memberships set starts_on = today - 200 where id = p[2];
  perform pg_temp.fill(p[1:2]);
  v := pg_temp.kept(p[1:2]);
  if v <> '1' then raise exception 'NEW STARTER KEEPING TEST FAILED: K3 shortest %', v; end if;
  passed := passed + 1;

  -- K4 the other business keeps its own time
  update public.memberships set starts_on = today - 200 where id = pb;
  perform pg_temp.fill(array[pb]);
  if pg_temp.kept(array[pb]) <> '1' or pg_temp.r(uz, format('select public.ns_keep_months(%L)', org_b)) <> '12' then raise exception 'NEW STARTER KEEPING TEST FAILED: K4'; end if;
  passed := passed + 1;

  -- K5 with HR & Pay on, it is chosen in HR settings, with the other times and two-step sign-in; the page here only shows it
  insert into public.organisation_modules (organisation_id, module_key) values (org, 'hr_pay');
  if pg_temp.r(uo, format('select public.ns_set_keep_months(%L, 24, 12)', org)) not like 'ERR P0001 %HR settings%' then raise exception 'NEW STARTER KEEPING TEST FAILED: K5 two places'; end if;
  if pg_temp.r(uo, format('select x ->> ''months'' from jsonb_array_elements(public.hr_setup(%L) -> ''retention'') x where x ->> ''kind'' = ''new_starters''', org)) <> '3' then raise exception 'NEW STARTER KEEPING TEST FAILED: K5 shown'; end if;
  if pg_temp.r(uo, format('select public.hr_save_setup(%L, 0, ''{"retention": {"new_starters": 36}}'')', org), 'aal1') not like 'ERR 42501%' or pg_temp.r(uo, format('select public.hr_save_setup(%L, 0, ''{"retention": {"new_starters": 2}}'')', org)) not like 'ERR P0001 %less than 3 months%'
     or pg_temp.r(uo, format('select public.hr_save_setup(%L, 0, ''{"retention": {"new_starters": 73}}'')', org)) not like 'ERR P0001 %longer than 6 years%' then raise exception 'NEW STARTER KEEPING TEST FAILED: K5 limits'; end if;
  v := pg_temp.r(uo, format('select public.hr_save_setup(%L, 0, ''{"retention": {"new_starters": 36}}'')', org));
  if v like 'ERR%' or pg_temp.r(um, format('select public.ns_keep_months(%L)', org)) <> '36' then raise exception 'NEW STARTER KEEPING TEST FAILED: K5 saved %', v; end if;
  passed := passed + 1;

  -- K6 a hold on a person keeps theirs, also after the time; when it ends, they go the next night
  update public.memberships set starts_on = today - 3000 where id = any (p[1:2]);
  perform pg_temp.fill(p[1:2]);
  h := pg_temp.r(uo, format('select public.hr_hold_records(%L, ''A claim'')', p[2]))::uuid;
  v := pg_temp.kept(p[1:2]);
  if v <> '2' then raise exception 'NEW STARTER KEEPING TEST FAILED: K6 held %', v; end if;
  -- also when HR & Pay is switched off in the meantime
  delete from public.organisation_modules where organisation_id = org and module_key = 'hr_pay';
  if pg_temp.kept(p[1:2]) <> '2' then raise exception 'NEW STARTER KEEPING TEST FAILED: K6 module off'; end if;
  insert into public.organisation_modules (organisation_id, module_key) values (org, 'hr_pay');
  perform pg_temp.r(uo, format('select public.hr_release_hold(%L)', h));
  if pg_temp.kept(p[1:2]) <> '' then raise exception 'NEW STARTER KEEPING TEST FAILED: K6 released'; end if;
  passed := passed + 1;
  raise exception 'NEW STARTER KEEPING TESTS PASSED (%/6)', passed;
end;
$t$;
