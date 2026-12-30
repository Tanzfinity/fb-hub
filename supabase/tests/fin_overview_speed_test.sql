-- Taventra Hub · Finance: the faster questions of the overview answer the same (30/12/2026).
-- Self-rolling-back. success → "FIN OVERVIEW SPEED TESTS PASSED (5/5)". Local database only.
do $t$
declare
  sfx text := substr(md5(random()::text), 1, 8);
  u uuid := gen_random_uuid(); org uuid; loc uuid; loc2 uuid; b uuid; m0 date := date_trunc('month', now())::date; y0 date; v text; n int; passed int := 0;
  c text := json_build_object('sub', u, 'role', 'authenticated', 'aal', 'aal2')::text;
begin
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  values (u, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'fos-' || sfx || '@example.test', now(), now(), now());
  insert into public.access_grants (email) values ('fos-' || sfx || '@example.test') on conflict do nothing;
  perform set_config('request.jwt.claims', c, true);
  set local role authenticated;
  select id into org from public.create_organisation('FOS Org', 'fos-' || sfx, '{hotel}', 'Site A');
  reset role;
  select id into loc from public.locations where organisation_id = org;
  insert into public.locations (organisation_id, name) values (org, 'Site B') returning id into loc2;
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source) values (org, 'module', 'finance', 'manual') on conflict do nothing;
  insert into public.organisation_modules (organisation_id, module_key) values (org, 'finance') on conflict do nothing;

  -- O1 "None" chosen, before, on and after the day it counts from, and other choices: the same as the full question says
  insert into private.fin_sources (organisation_id, location_id, figure, from_day, owner) values
    (org, loc, 'cleaning', m0 - interval '3 months', 'none'), (org, loc, 'cleaning', m0, 'bills'),
    (org, loc, 'repairs', '2000-01-01', 'bills'), (org, loc, 'repairs', m0, 'none'), (org, loc2, 'stock', '2000-01-01', 'none'), (org, loc2, 'wages', '2000-01-01', 'none');
  select string_agg(l || ' ' || f || ' ' || d, ', '), count(*) into v, n
  from unnest(array[loc, loc2]) l, unnest(array['stock', 'cleaning', 'repairs', 'agency', 'wages', 'sales_spa', 'nothing']) f, generate_series(m0 - interval '5 months', m0 + interval '1 month', interval '1 month') d
  where private.fin_source_none(org, l, f, d::date) is distinct from ((select s.owner from private.fin_source(org, l, f, d::date) s) = 'none');
  if n <> 0 then raise exception 'FIN OVERVIEW SPEED TEST FAILED: O1 %', v; end if;
  if private.fin_source_none(org, loc, null, m0) or not private.fin_source_none(org, loc, 'repairs', m0) or private.fin_source_none(org, loc, 'repairs', (m0 - 1)) then raise exception 'FIN OVERVIEW SPEED TEST FAILED: O1 days'; end if;
  passed := passed + 1;

  -- O2 A budgeted cost that nobody entered is named, unless the property said that it has none
  y0 := date_trunc('year', m0)::date;
  insert into private.fin_budgets (organisation_id, location_id, year_start, name, version, status, started_from, approved_at) values (org, loc, y0, 'Budget', 1, 'approved', 'empty', now()) returning id into b;
  insert into private.fin_budget_lines (budget_id, month, area, line, amount_pence) select b, m0, 'shared', x, 1000 from unnest(array['cleaning', 'repairs', 'energy']) x;
  insert into private.fin_budgets (organisation_id, location_id, year_start, name, version, status, started_from, approved_at) values (org, null, y0, 'Whole', 1, 'approved', 'empty', now()) returning id into b;
  insert into private.fin_budget_lines (budget_id, month, area, line, amount_pence) select b, m0, 'shared', x, 1000 from unnest(array['repairs', 'marketing']) x;
  -- repairs is "none" at both, so nobody can have it; marketing can be entered at either
  insert into private.fin_sources (organisation_id, location_id, figure, from_day, owner) values (org, loc2, 'repairs', '2000-01-01', 'none');
  perform set_config('request.jwt.claims', c, true);
  set local role authenticated;
  select string_agg(case when x.anywhere then 'any ' else '' end || x.line, ', ' order by x.anywhere, x.line) into v from public.fin_unentered(org, null, m0, m0) x;
  reset role;
  if v is distinct from 'cleaning, energy, any marketing' then raise exception 'FIN OVERVIEW SPEED TEST FAILED: O2 %', v; end if;
  passed := passed + 1;

  -- O3 It no longer looks up the modules for every line
  if (select prosrc from pg_proc where oid = 'public.fin_unentered(uuid,uuid,date,date)'::regprocedure) ~ 'fin_source\(' then raise exception 'FIN OVERVIEW SPEED TEST FAILED: O3'; end if;
  passed := passed + 1;

  -- O4 What an item costs in a month is the same amount as before, also when it is gone, and nothing is added for a month without any
  insert into private.fin_assets (organisation_id, location_id, name, in_use_from, starts, counts_from, cost_pence, life_months, intangible, gone_on, gone_reason, sold_pence)
  values (org, loc, 'Oven', m0 - interval '6 months', m0 - interval '6 months', m0 - interval '6 months', 120000, 24, false, null, null, null),
         (org, loc, 'Sign', m0 - interval '6 months', m0 - interval '6 months', m0 - interval '6 months', 60000, 12, true, m0 - interval '2 months', 'scrapped', 0);
  select string_agg(g::date || ' ' || l, ', ') into v
  from unnest(array[loc, loc2]) l, generate_series(m0 - interval '8 months', m0 + interval '20 months', interval '1 month') g
  where (select coalesce(string_agg(r.line || r.pence, ',' order by r.line), '') from private.fin_asset_rows(org, l, g::date) r where r.line in ('depreciation', 'amortisation') and r.pence <> 0)
    is distinct from (select coalesce(string_agg(case when a.intangible then 'amortisation' else 'depreciation' end || private.fin_asset_month(a, g::date), ',' order by a.intangible desc), '')
                      from private.fin_assets a where a.organisation_id = org and a.location_id = l and private.fin_asset_month(a, g::date) <> 0);
  if v is not null or not exists (select 1 from private.fin_asset_rows(org, loc, m0) r where r.pence = 5000) then raise exception 'FIN OVERVIEW SPEED TEST FAILED: O4 %', v; end if;
  passed := passed + 1;

  -- O5 Nobody signed in can ask the new function
  if has_function_privilege('authenticated', 'private.fin_source_none(uuid,uuid,text,date)', 'execute') or has_function_privilege('anon', 'private.fin_source_none(uuid,uuid,text,date)', 'execute') then
    raise exception 'FIN OVERVIEW SPEED TEST FAILED: O5'; end if;
  passed := passed + 1;
  raise exception 'FIN OVERVIEW SPEED TESTS PASSED (%/5)', passed;
end
$t$;
