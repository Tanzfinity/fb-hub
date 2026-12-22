-- Taventra Hub · young-worker age bands for the rota (owner approval 09/12/2026).
-- docs/superpowers/specs/2026-12-09-rota-day-timeline-young-workers-design.md.
-- public.rota_young_workers(org, from, to) tells a rota manager who is under 16 or 16–17 on
-- which dates, without ever returning a date of birth. The two rule-key checks accept the
-- eight young-worker rules.
-- Self-rolling-back. success → "ROTA YOUNG WORKERS TESTS PASSED (8/8)". Development database only.
do $t$
declare
  ua uuid := gen_random_uuid(); ub uuid := gen_random_uuid(); ust uuid := gen_random_uuid();
  sfx text := substr(md5(random()::text), 1, 8);
  org_a uuid; org_b uuid; loc uuid;
  people text[] := array['age17', 'turns16', 'turns18', 'adult', 'nodob'];
  who jsonb := '{}';
  pn text; u uuid; m uuid; n int; r record; passed int := 0;
  c_a text := json_build_object('sub', ua, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_b text := json_build_object('sub', ub, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_st text := json_build_object('sub', ust, 'role', 'authenticated', 'aal', 'aal1')::text;
  f date := date '2026-12-14';
  t date := date '2026-12-20';
begin
  -- Y1 The function exists, is a definer function with an empty search path, and anon cannot run it
  if to_regprocedure('public.rota_young_workers(uuid, date, date)') is null then
    raise exception 'ROTA YOUNG WORKERS TEST FAILED: Y1 public.rota_young_workers does not exist';
  end if;
  if not (select p.prosecdef and p.proconfig @> array['search_path=""']
          from pg_proc p where p.oid = 'public.rota_young_workers(uuid, date, date)'::regprocedure)
     or has_function_privilege('anon', 'public.rota_young_workers(uuid, date, date)', 'execute')
     or not has_function_privilege('authenticated', 'public.rota_young_workers(uuid, date, date)', 'execute') then
    raise exception 'ROTA YOUNG WORKERS TEST FAILED: Y1 definer, search path or grants are wrong';
  end if;
  passed := passed + 1;

  -- Fixture: business A with a manager and a team member, business B with its own manager.
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select x, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'yw-' || substr(x::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[ua, ub, ust]) as x;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  select id into org_a from public.create_organisation('YW Org A', 'yw-a-' || sfx, '{restaurant}', 'Site A');
  reset role;
  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  select id into org_b from public.create_organisation('YW Org B', 'yw-b-' || sfx, '{restaurant}', 'Site B');
  reset role;
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source)
  select o, 'module', key, 'manual' from public.modules, unnest(array[org_a, org_b]) o where status = 'available';
  insert into public.organisation_modules (organisation_id, module_key)
  select o, mk.k from unnest(array[org_a, org_b]) o cross join unnest(array['staff','rota','hr_pay']) with ordinality mk(k, i)
  order by i
  on conflict do nothing;
  select id into loc from public.locations where organisation_id = org_a;
  insert into public.memberships (organisation_id, user_id, role_id)
  select org_a, ust, r2.id from public.roles r2 where r2.organisation_id = org_a and r2.key = 'team_member';

  foreach pn in array people loop
    u := gen_random_uuid();
    insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
    values (u, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
            'yw-' || pn || '-' || sfx || '@example.test', now(), now(), now());
    insert into public.memberships (organisation_id, user_id, role_id)
    select org_a, u, r2.id from public.roles r2 where r2.organisation_id = org_a and r2.key = 'team_member'
    returning id into m;
    insert into public.employee_assignments (organisation_id, membership_id, location_id) values (org_a, m, loc);
    who := who || jsonb_build_object(pn, m);
  end loop;
  -- Dates of birth (none for nodob). turns16 on Wed 16/12/2026, turns18 on Fri 18/12/2026.
  insert into private.staff_personal (membership_id, organisation_id, date_of_birth)
  select (who ->> x.k)::uuid, org_a, x.dob from (values
    ('age17', date '2009-06-01'), ('turns16', date '2010-12-16'), ('turns18', date '2008-12-18'),
    ('adult', date '2001-03-03')) x(k, dob);

  create temp table yw_out (membership_id uuid, band text, from_date date, to_date date, p text) on commit drop;
  grant insert on yw_out to authenticated;
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  insert into yw_out
    select y.*, (select x.key from jsonb_each_text(who) x where x.value::uuid = y.membership_id)
    from public.rota_young_workers(org_a, f, t) y;
  reset role;

  -- Y2 A 17-year-old is one u18 row covering the whole range (an aal1 session is enough)
  select count(*) into n from yw_out where p = 'age17' and band = 'u18' and from_date = f and to_date = t;
  if n <> 1 or (select count(*) from yw_out where p = 'age17') <> 1 then
    raise exception 'ROTA YOUNG WORKERS TEST FAILED: Y2 age17: %',
      (select string_agg(band || ' ' || from_date || '–' || to_date, '; ') from yw_out where p = 'age17');
  end if;
  passed := passed + 1;

  -- Y3 Turning 16 in the week: u16 until that Sunday. It used to change on the birthday itself,
  --    which gave a rota manager the date (20261222210010).
  if (select string_agg(band || ' ' || from_date || ' ' || to_date, '; ' order by from_date) from yw_out where p = 'turns16')
     is distinct from 'u16 2026-12-14 2026-12-20' then
    raise exception 'ROTA YOUNG WORKERS TEST FAILED: Y3 turns16: %',
      (select string_agg(band || ' ' || from_date || ' ' || to_date, '; ' order by from_date) from yw_out where p = 'turns16');
  end if;
  passed := passed + 1;

  -- Y4 Turning 18 in the week: u18 until that Sunday, for the same reason
  if (select string_agg(band || ' ' || from_date || ' ' || to_date, '; ' order by from_date) from yw_out where p = 'turns18')
     is distinct from 'u18 2026-12-14 2026-12-20' then
    raise exception 'ROTA YOUNG WORKERS TEST FAILED: Y4 turns18: %',
      (select string_agg(band || ' ' || from_date || ' ' || to_date, '; ' order by from_date) from yw_out where p = 'turns18');
  end if;
  passed := passed + 1;

  -- Y5 Adults get no row
  if exists (select 1 from yw_out where p = 'adult') then
    raise exception 'ROTA YOUNG WORKERS TEST FAILED: Y5 an adult was returned';
  end if;
  passed := passed + 1;

  -- Y6 No date of birth: no row, no error
  if exists (select 1 from yw_out where p = 'nodob') or exists (select 1 from yw_out where p is null) then
    raise exception 'ROTA YOUNG WORKERS TEST FAILED: Y6 unexpected rows: %',
      (select string_agg(coalesce(p, '?') || ' ' || band, '; ') from yw_out);
  end if;
  passed := passed + 1;

  -- Y7 Another business's manager, a team member without rota.manage, and an over-long range are refused
  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  begin
    perform public.rota_young_workers(org_a, f, t);
    raise exception 'ROTA YOUNG WORKERS TEST FAILED: Y7 business B read business A';
  exception when insufficient_privilege then null;
  end;
  reset role;
  perform set_config('request.jwt.claims', c_st, true);
  set local role authenticated;
  begin
    perform public.rota_young_workers(org_a, f, t);
    raise exception 'ROTA YOUNG WORKERS TEST FAILED: Y7 a team member read age bands';
  exception when insufficient_privilege then null;
  end;
  reset role;
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  begin
    perform public.rota_young_workers(org_a, f, f + 63);
    raise exception 'ROTA YOUNG WORKERS TEST FAILED: Y7 a 64-day range was allowed';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.rota_young_workers(org_a, t, f);
    raise exception 'ROTA YOUNG WORKERS TEST FAILED: Y7 a reversed range was allowed';
  exception when invalid_parameter_value then null;
  end;
  reset role;
  passed := passed + 1;

  -- Y8 No date of birth in the result; the rule-key checks accept the young-worker rules
  if pg_get_function_result('public.rota_young_workers(uuid, date, date)'::regprocedure) ilike '%birth%' then
    raise exception 'ROTA YOUNG WORKERS TEST FAILED: Y8 the result has a date of birth column';
  end if;
  if not private.valid_rota_rules('{"young_night_core":"block","young_break":"warn","under_16":"override"}')
     or private.valid_rota_rules('{"young_nonsense":"block"}') then
    raise exception 'ROTA YOUNG WORKERS TEST FAILED: Y8 valid_rota_rules does not know the young rules';
  end if;
  insert into public.rota_overrides (organisation_id, location_id, membership_id, shift_date, rule, reason, context, overridden_by)
  values (org_a, loc, (who ->> 'turns16')::uuid, date '2026-12-15', 'under_16', 'Permit checked', 'save', null);
  passed := passed + 1;

  raise exception 'ROTA YOUNG WORKERS TESTS PASSED (%/8)', passed;
end
$t$;
