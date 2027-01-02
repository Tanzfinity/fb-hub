-- Taventra Hub · Finance Part 5: a cost in the budget is not asked for where the accounts of a split answer for the business (20270211100025).
-- Self-rolling-back. success → "FINANCE LINK ASKED TESTS PASSED (6/6)".
do $t$
declare
  sfx text := substr(md5(random()::text), 1, 8);
  uo uuid := gen_random_uuid(); ub uuid := gen_random_uuid(); a uuid; b uuid; house uuid; l uuid; k uuid; c uuid; i uuid; bb uuid; bh uuid;
  r text; v text; passed int := 0; fails text[] := '{}';
  m constant date := (date_trunc('month', now() at time zone 'Europe/London') - interval '2 months')::date;
begin
  execute $f$
    create function pg_temp.r(p_user uuid, p_sql text) returns text language plpgsql as $b$
    declare o text;
    begin
      perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated', 'aal', 'aal2')::text, true), set_config('role', 'authenticated', true);
      begin execute p_sql into o; exception when others then o := 'ERR ' || sqlstate || ' ' || sqlerrm; end;
      perform set_config('role', 'none', true), set_config('request.jwt.claims', '', true);
      return coalesce(o, '');
    end $b$;
    -- what is asked for: business, anywhere (held by the business for its properties) or property
    create function pg_temp.asked(p_user uuid, p_org uuid, p_month date) returns text language sql as $b$
      select pg_temp.r(p_user, format('select coalesce(string_agg(case when x.location_id is not null then ''property'' when x.anywhere then ''anywhere'' else ''business'' end || '' '' || x.line, '', '' order by x.line), ''none'') from public.fin_unentered(%L, null, %L, %L) x', p_org, p_month, p_month)) $b$;
  $f$;
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select y, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'fa-' || substr(y::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now() from unnest(array[uo, ub]) y;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;
  a := pg_temp.r(uo, format('select id from public.create_organisation(''FA A'', %L, ''{hotel}'', ''House'')', 'fa-a-' || sfx))::uuid;
  b := pg_temp.r(ub, format('select id from public.create_organisation(''FA B'', %L, ''{hotel}'', ''B hotel'')', 'fa-b-' || sfx))::uuid;
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source) select o, 'module', 'finance', 'manual' from unnest(array[a, b]) o;
  insert into public.organisation_modules (organisation_id, module_key) select o, 'finance' from unnest(array[a, b]) o on conflict do nothing;
  select id into house from public.locations where organisation_id = a;
  insert into private.fin_companies (organisation_id, name) values (a, 'Alpha Ltd') returning id into c;
  insert into public.integration_connections (organisation_id, provider, kind, status, created_by) values (a, 'xero', 'accounting', 'active', uo) returning id into k;
  insert into private.fin_links (organisation_id, company_id, connection_id, provider, external_id, external_name, connected_by) values (a, c, k, 'xero', 'fa-' || sfx, 'Alpha', uo) returning id into l;
  insert into private.fin_budgets (organisation_id, location_id, year_start, name, version, status, started_from, author, approved_by, approved_at) values (a, null, m, 'Business', 1, 'approved', 'empty', uo, uo, now()) returning id into bb;
  insert into private.fin_budgets (organisation_id, location_id, year_start, name, version, status, started_from, author, approved_by, approved_at) values (a, house, m, 'House', 1, 'approved', 'empty', uo, uo, now()) returning id into bh;
  insert into private.fin_budget_lines (budget_id, month, area, line, base_pence, amount_pence)
  values (bb, m, 'business', 'admin', 10000, 10000), (bb, m, 'shared', 'marketing', 10000, 10000), (bh, m, 'shared', 'training', 10000, 10000);

  -- 1 without accounts all three are asked for
  r := pg_temp.asked(uo, a, m);
  if r = 'business admin, anywhere marketing, property training' then passed := passed + 1; else fails := fails || ('1 ' || r); end if;

  -- 2 what is not split stands for the business's own costs, and for nothing of its properties
  insert into private.fin_imports (organisation_id, location_id, month, file_name, source, link_id, part, imported_by) values (a, null, m, 'Alpha', 'link', l, true, uo) returning id into i;
  insert into private.fin_import_rows (import_id, account_key, name, amount_pence) values (i, 'x-power', 'Power', -50000);
  insert into private.fin_account_map (organisation_id, location_id, account_key, line, area) values (a, null, 'x-power', 'repairs', 'shared');
  perform private.fin_work_out_month(a, null, m);
  r := pg_temp.asked(uo, a, m);
  if r = 'anywhere marketing, property training' then passed := passed + 1; else fails := fails || ('2 ' || r); end if;

  -- 3 nothing is asked for that the database would refuse: "Nothing was spent" is refused there
  r := pg_temp.r(uo, format('select public.fin_set_nothing_spent(%L, null, ''admin'', %L)', a, m));
  if r like 'ERR 22023 The figures of this month come from the accounts%' then passed := passed + 1; else fails := fails || ('3 ' || r); end if;

  -- 4 also when nothing at all is in that part
  delete from private.fin_import_rows where import_id = i; perform private.fin_work_out_month(a, null, m);
  r := pg_temp.asked(uo, a, m);
  if r = 'anywhere marketing, property training' then passed := passed + 1; else fails := fails || ('4 ' || r); end if;

  -- 5 taken away: asked again, and the answer counts
  update private.fin_imports set ended_at = now() where id = i; perform private.fin_work_out_month(a, null, m);
  r := pg_temp.asked(uo, a, m); v := pg_temp.r(uo, format('select public.fin_set_nothing_spent(%L, null, ''admin'', %L)', a, m));
  -- as the pages do before they ask
  perform private.fin_work_out_month(a, null, m); v := v || pg_temp.asked(uo, a, m);
  if r = 'business admin, anywhere marketing, property training' and v = 'anywhere marketing, property training' then passed := passed + 1; else fails := fails || ('5 ' || r || ' / ' || v); end if;

  -- 6 nobody of another business, and nobody who is not signed in
  r := pg_temp.asked(ub, a, m);
  if r like 'ERR 42501%' and not has_function_privilege('anon', 'public.fin_unentered(uuid,uuid,date,date)', 'execute') then passed := passed + 1; else fails := fails || ('6 ' || r); end if;

  if cardinality(fails) > 0 then raise exception 'FINANCE LINK ASKED TESTS FAILED (%/6): %', passed, array_to_string(fails, ' | '); end if;
  raise exception 'FINANCE LINK ASKED TESTS PASSED (6/6)';
end $t$;
