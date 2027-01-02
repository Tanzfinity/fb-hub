-- Taventra Hub · Finance Part 5, 2/5: the faults that an independent review of the reading found (20270211100020), and what has to hold since.
-- Two companies in one business, all accounts at one property, accounts that are left out, a slow Xero, figures that are used by themselves, and properties that close.
-- LOCAL HARNESS AND CI ONLY: it moves the mark of the shared demo and turns the switches on (rolled back); never run it on live.
-- Every check runs; the message lists all that fail.
-- Self-rolling-back. success → "FINANCE LINK RULES TESTS PASSED (15/15)".
do $t$
declare
  sfx text := substr(md5(random()::text), 1, 8);
  -- Olive owns A; Nora manages Finance for all of A without pay access; Pia has Finance and pay for House only; Vic may look at Finance; Bo owns B; Dee has a demo; Sue is the shared sign-in; Cy owns C, which has two companies
  uo uuid := gen_random_uuid(); un uuid := gen_random_uuid(); up uuid := gen_random_uuid(); uv uuid := gen_random_uuid(); ub uuid := gen_random_uuid(); ud uuid := gen_random_uuid(); us uuid := gen_random_uuid(); uc uuid := gen_random_uuid();
  a uuid; b uuid; d uuid; s uuid; c uuid; house uuid; bras uuid; c1 uuid; c2 uuid; c3 uuid; l uuid; l2 uuid; lc1 uuid; lc2 uuid; ld uuid; ls uuid; comp uuid; comp2 uuid;
  v text := ''; r text; r2 text; q text; q2 text[]; two jsonb; j jsonb; u uuid; i uuid; n bigint; x record; t0 timestamptz; big jsonb; ms date;
  passed int := 0; fails text[] := '{}';
  nope constant text := 'ERR 42501%';
  m0 constant date := date_trunc('month', now() at time zone 'Europe/London')::date;
  m1 constant date := (m0 - interval '4 months')::date; m2 constant date := (m0 - interval '3 months')::date; m3 constant date := (m0 - interval '2 months')::date; m4 constant date := (m0 - interval '1 month')::date; m5 constant date := (m0 - interval '5 months')::date;
  -- what Xero says: House 260,000 profit, Brasserie 90,000, not split -60,000, all together 290,000
  xs constant text := 'rooms income opt-h 900000, food income opt-b 300000, food income opt-h 0, pay expenses opt-h 640000, pay expenses opt-b 210000, power expenses - 50000, bank expenses - 10000';
  ms1 constant text := 'H rooms sales_rooms, H pay wages rooms, B food sales_food_drink, B pay wages food_drink, - power energy shared, - bank admin shared';
begin
  if exists (select 1 from private.showcase_demo q1 join auth.users x1 on x1.id = q1.login_user_id where x1.email not like '%.test') then
    raise exception 'FINANCE LINK RULES TESTS FAILED: this database has a real demo sign-in; run it on the local harness';
  end if;
  execute $f$
    create function pg_temp.r(p_user uuid, p_sql text, p_aal text default 'aal2', p_role text default 'authenticated') returns text language plpgsql as $b$
    declare o text;
    begin
      perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', p_role, 'aal', p_aal)::text, true), set_config('role', p_role, true);
      begin execute p_sql into o; exception when others then o := 'ERR ' || sqlstate || ' ' || sqlerrm; end;
      perform set_config('role', 'none', true), set_config('request.jwt.claims', '', true);
      return coalesce(o, '');
    end $b$;
    create function pg_temp.svc(p_sql text) returns text language sql as $b$ select pg_temp.r(null, p_sql, 'aal1', 'service_role') $b$;
    -- "account section option pence", as the Edge Function sends them; '-': no option
    create function pg_temp.rows(p text) returns jsonb language sql as $b$
      select coalesce(jsonb_agg(jsonb_build_object('id', 'x-' || w[1], 'name', initcap(w[1]), 'section', w[2], 'option', nullif(w[3], '-'), 'pence', w[4])), '[]') from unnest(string_to_array(nullif(p, ''), ', ')) y cross join lateral string_to_array(y, ' ') w $b$;
    create function pg_temp.net(p text) returns bigint language sql as $b$
      select coalesce(sum(case when w[2] in ('income', 'other_income') then 1 else -1 end * w[4]::bigint), 0)::bigint from unnest(string_to_array(nullif(p, ''), ', ')) y cross join lateral string_to_array(y, ' ') w $b$;
    create function pg_temp.job(p_job uuid, p_worker text default 'w1') returns text language sql as $b$ select pg_temp.svc(format('select public.fin_link_claim(%L, null, %L)', p_worker, p_job)) $b$;
    -- null: the night, as the schedule does it: a job for who needs one, then the job is claimed
    create function pg_temp.claim(p_link uuid, p_worker text default 'w1') returns text language plpgsql as $b$
    begin
      if p_link is not null then return pg_temp.svc(format('select public.fin_link_claim(%L, %L)', p_worker, p_link)); end if;
      update private.fin_links set job_at = job_at - interval '5 minutes' where job_id is not null;
      if private.fin_link_night() = 0 then return ''; end if;
      return pg_temp.job((select z.job_id from private.fin_links z where z.job_at = now() order by z.id limit 1), p_worker);
    end $b$;
    create function pg_temp.save(p_link uuid, p_month date, p text, p_own bigint default null, p_worker text default 'w1') returns text language sql as $b$
      select pg_temp.svc(format('select public.fin_link_save_read(%L, %L, %L, %L, %L)', p_link, p_worker, p_month, pg_temp.rows(p), coalesce(p_own, pg_temp.net(p)))) $b$;
    create function pg_temp.done(p_link uuid, p_problem text default null, p_worker text default 'w1') returns text language sql as $b$ select pg_temp.svc(format('select public.fin_link_read_done(%L, %L, %L)', p_link, p_worker, p_problem)) $b$;
    -- a whole reading of one month
    create function pg_temp.read(p_link uuid, p_month date, p text, p_own bigint default null) returns text language plpgsql as $b$
    declare o text;
    begin
      if coalesce(pg_temp.claim(p_link), '') !~ '^{' then return 'no claim'; end if;
      o := pg_temp.save(p_link, p_month, p, p_own);
      perform pg_temp.done(p_link);
      return o;
    end $b$;
    create function pg_temp.waiting(p_user uuid, p_org uuid) returns jsonb language plpgsql as $b$
    declare o text := pg_temp.r(p_user, format('select public.fin_link_waiting(%L)', p_org)); begin return case when o like '{%' then o::jsonb else jsonb_build_object('error', o) end; end $b$;
    create function pg_temp.month(p_user uuid, p_org uuid, p_link uuid, p_month date) returns jsonb language sql as $b$
      select m from jsonb_array_elements(pg_temp.waiting(p_user, p_org) -> 'links') k cross join lateral jsonb_array_elements(k -> 'months') m where k ->> 'link' = p_link::text and m ->> 'month' = p_month::text $b$;
    -- "place account line area"; '-': the business
    create function pg_temp.matches(p text, p_h uuid, p_b uuid) returns jsonb language sql as $b$
      select coalesce(jsonb_agg(jsonb_build_object('location', case w[1] when 'H' then p_h when 'B' then p_b end, 'key', 'x-' || w[2], 'line', nullif(w[3], 'none'), 'area', w[4])), '[]') from unnest(string_to_array(nullif(p, ''), ', ')) y cross join lateral string_to_array(y, ' ') w $b$;
    -- what the page does: look, then use what was seen
    create function pg_temp.use(p_user uuid, p_org uuid, p_link uuid, p_month date, p_matches jsonb default '[]', p_people jsonb default '{}') returns text language plpgsql as $b$
    declare m jsonb := pg_temp.month(p_user, p_org, p_link, p_month);
    begin return pg_temp.r(p_user, format('select public.fin_use_read(%L, %L, %L, %L, %L)', p_org, m ->> 'read', m ->> 'seen', p_matches, p_people)); end $b$;
    create function pg_temp.pl(p_user uuid, p_org uuid, p_loc uuid, p_month date, p_only text default '%') returns text language sql as $b$
      select pg_temp.r(p_user, format('select coalesce(string_agg(x.line || '' '' || coalesce(x.amount_pence::text, x.status), '', '' order by x.line, x.area, x.location_id nulls first), ''none'') from public.fin_profit_and_loss(%L, %L, %L, %L) x where x.line like %L', p_org, p_loc, p_month, p_month, p_only)) $b$;
    -- the profit of everything on show for a month
    create function pg_temp.profit(p_user uuid, p_org uuid, p_loc uuid, p_month date) returns text language sql as $b$
      select pg_temp.r(p_user, format('select coalesce(sum(case when x.line like ''memo%%'' then 0 when x.line like ''sales%%'' or x.line in (''interest_received'', ''asset_sales'') then x.amount_pence else -x.amount_pence end), 0) from public.fin_profit_and_loss(%L, %L, %L, %L) x', p_org, p_loc, p_month, p_month)) $b$;
    create function pg_temp.counting(p_org uuid, p_month date) returns text language sql as $b$
      select coalesce(string_agg(coalesce(y.name, 'business') || ' ' || i.source || case when i.part then ' part' else '' end || ' ' || coalesce((select sum(z.amount_pence) from private.fin_import_rows z where z.import_id = i.id)::text, 'empty'), ', ' order by y.name nulls last, (select sum(z.amount_pence) from private.fin_import_rows z where z.import_id = i.id) nulls last, i.link_id), 'none')
      from private.fin_imports i left join public.locations y on y.id = i.location_id where i.organisation_id = p_org and i.month = p_month and i.ended_at is null $b$;
    create function pg_temp.file(p_user uuid, p_org uuid, p_loc uuid, p_month date, p_pence bigint) returns text language plpgsql as $b$
    declare k text := pg_temp.r(p_user, format('select public.fin_import(%L, %L, ''f.xlsx'', ''[]'', p_check => true) ->> ''seen''', p_org, p_loc));
    begin return pg_temp.r(p_user, format('select public.fin_import(%L, %L, ''f.xlsx'', %L, ''[{"key": "s", "line": "sales_rooms"}]'', %L)', p_org, p_loc, jsonb_build_array(jsonb_build_object('key', 's', 'name', 'Sales', 'amounts', jsonb_build_object(p_month, p_pence))), k)); end $b$;
    create function pg_temp.status(p_user uuid, p_org uuid, p_loc uuid, p_month date, p_status text) returns text language plpgsql as $b$
    declare o text; h text;
    begin
      perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated', 'aal', 'aal2')::text, true), set_config('role', 'authenticated', true);
      begin perform public.fin_set_month_status(p_org, p_loc, p_month, p_status, 'because', true, null, true); o := 'ok';
      exception when others then get stacked diagnostics h = pg_exception_detail; o := 'ERR ' || sqlstate || ' ' || sqlerrm || ' | ' || h; end;
      if h ~ '^wages_hidden:' then begin perform public.fin_set_month_status(p_org, p_loc, p_month, p_status, 'because', true, split_part(h, 'wages_hidden:', 2), true); o := 'ok'; exception when others then o := 'ERR ' || sqlstate || ' ' || sqlerrm; end; end if;
      perform set_config('role', 'none', true), set_config('request.jwt.claims', '', true);
      return o;
    end $b$;
    -- a company that is connected, without the way through the sign-in page (fin_links_test.sql)
    create function pg_temp.link(p_org uuid, p_company uuid, p_user uuid, p_external text, p_provider text default 'xero') returns uuid language plpgsql as $b$
    declare k uuid; o uuid;
    begin
      insert into public.integration_connections (organisation_id, provider, kind, status, created_by) values (p_org, p_provider, 'accounting', 'active', p_user) on conflict do nothing;
      select z.id into k from public.integration_connections z where z.organisation_id = p_org and z.provider = p_provider and z.location_id is null;
      insert into private.fin_links (organisation_id, company_id, connection_id, provider, external_id, external_name, connected_by) values (p_org, p_company, k, p_provider, p_external, initcap(p_external), p_user) returning id into o;
      return o;
    end $b$;
    -- "these options are these properties"
    create function pg_temp.options(p1 text, l1 uuid, p2 text default null, l2 uuid default null) returns jsonb language sql as $b$
      select jsonb_build_object('id', 'cat', 'name', 'Property', 'options', jsonb_build_array(jsonb_build_object('id', p1, 'name', initcap(p1), 'location', l1)) || case when p2 is null then '[]' else jsonb_build_array(jsonb_build_object('id', p2, 'name', initcap(p2), 'location', l2)) end) $b$;
    create function pg_temp.split(p_user uuid, p_org uuid, p_link uuid, p_split jsonb) returns text language sql as $b$
      select pg_temp.r(p_user, format('select public.fin_link_split(%L, %L, %L, %L)', p_org, p_link, (select z.updated_at::text from private.fin_links z where z.id = p_link), p_split)) $b$;
  $f$;
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select y, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'fr-' || substr(y::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now() from unnest(array[uo, un, up, uv, ub, ud, us, uc]) y;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;
  a := pg_temp.r(uo, format('select id from public.create_organisation(''FR A'', %L, ''{hotel}'', ''House'')', 'fr-a-' || sfx))::uuid;
  b := pg_temp.r(ub, format('select id from public.create_organisation(''FR B'', %L, ''{hotel}'', ''B hotel'')', 'fr-b-' || sfx))::uuid;
  d := pg_temp.r(ud, format('select id from public.create_organisation(''FR D'', %L, ''{hotel}'', ''D hotel'')', 'fr-d-' || sfx))::uuid;
  s := pg_temp.r(us, format('select id from public.create_organisation(''FR S'', %L, ''{hotel}'', ''S hotel'')', 'fr-s-' || sfx))::uuid;
  c := pg_temp.r(uc, format('select id from public.create_organisation(''FR C'', %L, ''{hotel}'', ''C one'')', 'fr-c-' || sfx))::uuid;
  update public.organisations set is_demo = true where id in (d, s);
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source) select o, 'module', 'finance', 'manual' from unnest(array[a, b, c, d, s]) o;
  insert into public.organisation_modules (organisation_id, module_key) select o, 'finance' from unnest(array[a, b, c, d, s]) o on conflict do nothing;
  select id into house from public.locations where organisation_id = a; select id into c1 from public.locations where organisation_id = c;
  insert into public.locations (organisation_id, name) values (a, 'Brasserie') returning id into bras;
  insert into public.locations (organisation_id, name) values (c, 'C two') returning id into c2; insert into public.locations (organisation_id, name) values (c, 'C three') returning id into c3;
  insert into private.fin_companies (organisation_id, name) values (a, 'Alpha Ltd') returning id into u;
  insert into private.app_settings (key, value) values ('integrations_enabled', 'on'), ('integrations_allow_mocks', 'on'), ('functions_base_url', 'on') on conflict (key) do update set value = 'on';
  update private.app_settings set value = 'https://functions.example' where key = 'functions_base_url';
  update private.integration_providers set enabled = true where key in ('xero', 'mock_xero');
  l := pg_temp.link(a, u, uo, 'alpha-' || sfx);
  insert into private.fin_companies (organisation_id, name) values (d, 'Demo Ltd') returning id into u; ld := pg_temp.link(d, u, ud, 'practice', 'mock_xero');
  insert into private.fin_companies (organisation_id, name) values (s, 'Shared Ltd') returning id into u; ls := pg_temp.link(s, u, us, 'practice', 'mock_xero');
  insert into private.fin_companies (organisation_id, name) values (c, 'Cee One Ltd') returning id into comp; insert into private.fin_companies (organisation_id, name) values (c, 'Cee Two Ltd') returning id into comp2;
  insert into private.fin_location_companies (location_id, organisation_id, company_id) values (c1, c, comp), (c2, c, comp2), (c3, c, comp2);
  lc1 := pg_temp.link(c, comp, uc, 'cee-one-' || sfx); lc2 := pg_temp.link(c, comp2, uc, 'cee-two-' || sfx);
  for x in select * from (values (un, 'no_pay', '{finance.view,finance.manage,finance.bills,finance.wage_totals,integrations.manage,locations.access_all,departments.access_all}'::text[], false),
      (up, 'house_pay', '{finance.view,finance.manage,pay.manage}', true), (uv, 'looks', '{finance.view,locations.access_all,departments.access_all,pay.manage}', false)) y(who, k, perms, one) loop
    insert into public.roles (organisation_id, key, name) values (a, x.k, x.k) returning id into i;
    insert into public.role_permissions (organisation_id, role_id, permission_key) select a, i, p.key from public.permissions p where p.key = any (x.perms);
    insert into public.memberships (organisation_id, user_id, role_id) values (a, x.who, i) returning id into i;
    if x.one then insert into public.employee_assignments (organisation_id, membership_id, location_id) values (a, i, house); end if;
  end loop;
  insert into private.showcase_demo (login_user_id, organisation_id) values (us, s) on conflict (singleton) do update set login_user_id = excluded.login_user_id, organisation_id = excluded.organisation_id;
  -- what Taventra Hub itself knows of these months: takings, and a bill of the whole business
  insert into public.sales_records (organisation_id, location_id, day, stream, source, net_pence) select a, y, m + 4, 'rooms', 'manual', 777700 from unnest(array[m1, m2, m3, m4, m5]) m, unnest(array[house, bras]) y;
  perform pg_temp.r(uo, format('select public.fin_save_regular_cost(%L, %L)', a, jsonb_build_object('name', 'Head office power', 'line', 'energy', 'net_pence', 45000, 'from_month', m5)));
  perform pg_temp.r(uo, format('select public.fin_set_not_used(%L, %L, %L, ''not_used'')', a, y, z)) from unnest(array[house, bras]) y, unnest(array['business_rates', 'insurance', 'rent', 'energy']) z;
  two := pg_temp.options('opt-h', house, 'opt-b', bras);

  -- Each check starts from the same state: what it did is taken back.

  -- 1 the accounts of one company take away only what that company typed. What another company typed for the business stays, and so does a cost that no company is said to
  --   pay: it is a gap, never nothing
  begin
    v := '';
    insert into private.fin_regular_costs (organisation_id, company_id, name, line, area, net_pence, from_month) values (c, comp2, 'Power two', 'energy', 'shared', 45000, m5), (c, comp2, 'Audit two', 'admin', 'shared', 30000, m5), (c, comp, 'Laundry one', 'laundry', 'shared', 11111, m5), (c, null, 'Adverts', 'marketing', 'shared', 20000, m5);
    insert into private.fin_bills (organisation_id, company_id, supplier_name, bill_date, from_month, to_month, line, area, net_pence) values (c, comp2, 'Auditor', m1 + 3, m1, m1, 'admin', 'shared', 700), (c, comp, 'Maps', m1 + 3, m1, m1, 'professional_fees', 'shared', 900);
    insert into public.sales_records (organisation_id, location_id, day, stream, source, net_pence) values (c, c1, m1 + 4, 'rooms', 'manual', 500000), (c, c2, m1 + 4, 'rooms', 'manual', 300000);
    perform pg_temp.r(uc, format('select public.fin_set_not_used(%L, %L, %L, ''business_wide'')', c, c2, y)) from unnest(array['energy', 'admin', 'rent', 'laundry']) y;
    if pg_temp.profit(uc, c, null, m1) <> '692289' then v := v || ' before: ' || pg_temp.profit(uc, c, null, m1); end if;
    perform pg_temp.split(uc, c, lc1, pg_temp.options('o1', c1)); perform pg_temp.read(lc1, m1, 'rooms income o1 500000, power expenses - 7000');
    r := pg_temp.use(uc, c, lc1, m1, pg_temp.matches('H rooms sales_rooms, - power energy shared', c1, null)); if r not like '{%' then v := v || ' use: ' || r; end if;
    if pg_temp.profit(uc, c, null, m1) <> '697300' then v := v || ' profit: ' || pg_temp.profit(uc, c, null, m1) || ' ' || pg_temp.pl(uc, c, null, m1); end if;
    select string_agg(concat_ws(' ', z.line, z.amount_pence, z.source), ', ' order by z.line) into r from private.fin_month_rows z where z.organisation_id = c and z.month = m1 and z.location_id is null and z.amount_pence <> 0;
    if r is distinct from 'admin 30700 bills_and_regular, energy 52000 accounts_part_and_costs, marketing 20000 regular_no_company' then v := v || ' rows: ' || coalesce(r, 'none'); end if;
    -- "the business holds it" looks at the same costs
    select string_agg(y, ' ') into r from unnest(array['energy', 'admin', 'rent', 'laundry']) y where private.fin_covered(c, c2, y, m1); if r is distinct from 'energy admin' then v := v || ' held: ' || coalesce(r, 'none'); end if;
    r := pg_temp.status(uc, c, null, m1, 'locked'); if r not like 'ERR 22023 This month cannot be closed yet%marketing%' or r ~ 'admin|energy' then v := v || ' closed: ' || r; end if;
    update private.fin_regular_costs z set company_id = comp2 where z.organisation_id = c and z.name = 'Adverts'; perform private.fin_mark_stale(c, true, null, null, null);
    r := pg_temp.status(uc, c, null, m1, 'locked'); if r <> 'ok' then v := v || ' not closed: ' || r; end if;
    if pg_temp.profit(uc, c, null, m1) <> '697300' then v := v || ' afterwards: ' || pg_temp.profit(uc, c, null, m1); end if;
    raise exception using errcode = 'TU000';
  exception when sqlstate 'TU000' then null; when others then v := v || ' ' || sqlerrm; end;
  if v = '' then passed := passed + 1; else fails := fails || ('1' || v); end if;

  -- 2 things that are written down month by month follow the same rule, and a wage total is told only for the people whose pay is in it
  begin
    v := '';
    update private.fin_settings z set assets_from = m5 where z.organisation_id = c; insert into private.fin_settings (organisation_id, assets_from) values (c, m5) on conflict do nothing;
    insert into private.fin_assets (organisation_id, company_id, name, in_use_from, cost_pence, life_months, starts, counts_from) values (c, comp, 'Van one', m5, 120000, 12, m5, m5), (c, comp2, 'Van two', m5, 240000, 12, m5, m5);
    insert into private.fin_regular_costs (organisation_id, company_id, name, line, area, net_pence, from_month, people) values (c, comp, 'Payroll one', 'wages', 'shared', 500000, m5, 50), (c, comp2, 'Payroll two', 'wages', 'shared', 100000, m5, 1);
    if pg_temp.pl(uc, c, null, m1, 'depreciation') not like '%30000%' then v := v || ' before: ' || pg_temp.pl(uc, c, null, m1, 'depreciation'); end if;
    perform pg_temp.split(uc, c, lc1, pg_temp.options('o1', c1)); perform pg_temp.read(lc1, m1, 'rooms income o1 500000, power expenses - 7000'); perform pg_temp.use(uc, c, lc1, m1, pg_temp.matches('H rooms sales_rooms, - power energy shared', c1, null));
    if pg_temp.pl(uc, c, null, m1, 'depreciation') !~ '(^|, )depreciation 20000' or pg_temp.pl(uc, c, null, m1, 'wages') !~ '(^|, )wages 100000' then v := v || ' rows: ' || pg_temp.pl(uc, c, null, m1); end if;
    if private.fin_typed_people(c, null, m1) is distinct from 1 then v := v || ' people: ' || coalesce(private.fin_typed_people(c, null, m1)::text, 'none'); end if;
    perform pg_temp.read(lc1, m1, 'rooms income o1 500000, pay expenses - 7000'); perform pg_temp.use(uc, c, lc1, m1, pg_temp.matches('- pay wages shared', c1, null), '{"business": 12}');
    if private.fin_account_people(c, null, m1) is distinct from 12 or pg_temp.pl(uc, c, null, m1, 'wages') !~ '(^|, )wages 107000' then v := v || ' together: ' || coalesce(private.fin_account_people(c, null, m1)::text, 'none') || ' ' || pg_temp.pl(uc, c, null, m1, 'wages'); end if;
    update private.fin_regular_costs z set people = null where z.organisation_id = c and z.name = 'Payroll two';
    if private.fin_account_people(c, null, m1) is not null then v := v || ' nobody knows of how many the other part is'; end if;
    raise exception using errcode = 'TU000';
  exception when sqlstate 'TU000' then null; when others then v := v || ' ' || sqlerrm; end;
  if v = '' then passed := passed + 1; else fails := fails || ('2' || v); end if;

  -- 3 the cash flow of one of two companies has the pay that its accounts do not split, as it has in a business with one company
  begin
    v := '';
    perform pg_temp.split(uc, c, lc2, pg_temp.options('o2', c2, 'o3', c3));
    foreach ms in array array[m1, m2, m3, m4] loop
      perform pg_temp.read(lc2, ms, 'rooms income o2 300000, rooms income o3 200000, pay expenses o2 100000, pay expenses - 400000'); r := pg_temp.use(uc, c, lc2, ms, pg_temp.matches('- pay wages shared, H pay wages shared, H rooms sales_rooms, B rooms sales_rooms', c2, c3));
    end loop;
    perform pg_temp.profit(uc, c, null, z) from unnest(array[m1, m2, m3, m4, m0]) z;
    select string_agg(distinct z.pence::text, ' ') into r from private.fin_cash_wages(c, comp2, m3, m0) z; if r is distinct from '500000' then v := v || ' two: ' || coalesce(r, 'none'); end if;
    select string_agg(distinct coalesce(z.pence, 0)::text, ' ') into r from private.fin_cash_wages(c, comp, m3, m0) z; if r is distinct from '0' then v := v || ' one: ' || coalesce(r, 'none'); end if;
    -- a closed month says the same
    foreach u in array array[c2, c3, null] loop insert into private.fin_months (organisation_id, location_id, month, version, status, rows) select c, u, m4, 1, 'locked', coalesce(jsonb_agg(to_jsonb(z)), '[]') from private.fin_rows_of(c, u, m4) z; end loop;
    select string_agg(distinct z.pence::text, ' ') into r from private.fin_cash_wages(c, comp2, m3, m0) z; if r is distinct from '500000' then v := v || ' closed: ' || coalesce(r, 'none'); end if;
    -- pay that was typed for the business is in the company's accounts, also when what they do not split has no pay
    perform pg_temp.split(uc, c, lc1, pg_temp.options('o1', c1)); insert into private.fin_bills (organisation_id, company_id, supplier_name, bill_date, from_month, to_month, line, area, net_pence, people) values (c, comp, 'Pay one', m3 + 5, m3, m3, 'wages', 'shared', 70000, 9);
    perform pg_temp.read(lc1, m3, 'rooms income o1 300000, pay expenses o1 120000, power expenses - 100'); r := pg_temp.use(uc, c, lc1, m3, pg_temp.matches('H pay wages shared', c1, null)); if r not like '{%' then v := v || ' ' || r; end if;
    if pg_temp.pl(uc, c, null, m3, 'wages') ~ '70000' then v := v || ' typed beside it'; end if;
    select string_agg(distinct z.pence::text, ' ') into r from private.fin_cash_wages(c, comp, m3, m3) z where z.month = m3; if r is distinct from '120000' then v := v || ' pay twice: ' || coalesce(r, 'none'); end if;
    delete from private.fin_regular_costs z where z.organisation_id = a; insert into private.fin_bills (organisation_id, supplier_name, bill_date, from_month, to_month, line, area, net_pence, people) values (a, 'Pay', m3 + 5, m3, m3, 'wages', 'shared', 70000, 9);
    perform pg_temp.split(uo, a, l, two); perform pg_temp.read(l, m3, 'rooms income opt-h 300000, pay expenses opt-h 120000, pay expenses opt-b 10000, power expenses - 100'); r := pg_temp.use(uo, a, l, m3, pg_temp.matches('H pay wages shared, B pay wages shared', house, bras)); if r not like '{%' then v := v || ' ' || r; end if;
    perform pg_temp.profit(uo, a, null, m3);
    select string_agg(distinct z.pence::text, ' ') into r from private.fin_cash_wages(a, (select y.company_id from private.fin_links y where y.id = l), m3, m3) z where z.month = m3; if r is distinct from '130000' then v := v || ' one company: ' || coalesce(r, 'none'); end if;
    raise exception using errcode = 'TU000';
  exception when sqlstate 'TU000' then null; when others then v := v || ' ' || sqlerrm; end;
  if v = '' then passed := passed + 1; else fails := fails || ('3' || v); end if;

  -- 4 all accounts at one property: only while the company has no other, and then nothing that the company typed for the business stays beside them
  begin
    v := '';
    r := pg_temp.split(uo, a, l, jsonb_build_object('location', house)); if r not like 'ERR 22023 Brasserie belongs to Alpha Ltd too%' then v := v || ' accepted: ' || r; end if;
    update public.locations set archived_at = m3 + interval '10 days' where id = bras;
    r := pg_temp.split(uo, a, l, jsonb_build_object('location', house)); if r like 'ERR%' then v := v || ' refused after the other closed: ' || r; end if;
    perform pg_temp.read(l, y, 'rooms income - 1200000, power expenses - 50000, audit expenses - 30000') from unnest(array[m3, m4]) y;
    r := pg_temp.use(uo, a, l, m3); if r not like 'ERR 22023 Brasserie belonged to Alpha Ltd too%' or pg_temp.month(uo, a, l, m3) ->> 'blocked' is null then v := v || ' while it was open: ' || r; end if;
    r := pg_temp.use(uo, a, l, m4, pg_temp.matches('H rooms sales_rooms, H power energy shared, H audit professional_fees shared', house, bras));
    if pg_temp.profit(uo, a, null, m4) <> '1120000' or pg_temp.counting(a, m4) <> 'House link 1120000, business link part empty' or pg_temp.month(uo, a, l, m4) ->> 'state' <> 'same' then v := v || ' used: ' || r || pg_temp.profit(uo, a, null, m4) || pg_temp.counting(a, m4) || (pg_temp.month(uo, a, l, m4) ->> 'state'); end if;
    if (select z.own_pence from private.fin_imports z where z.organisation_id = a and z.month = m4 and z.location_id is null and z.ended_at is null) is not null then v := v || ' the empty part says it has the profit'; end if;
    -- another property later: nothing new is used, and the page says why
    insert into public.locations (organisation_id, name) values (a, 'Cafe'); update private.fin_links set use_figures = 'open_months' where id = l;
    r := pg_temp.read(l, m4, 'rooms income - 1200000, power expenses - 60000'); if r <> 'changed' or pg_temp.profit(uo, a, null, m4) <> '1120000' then v := v || ' by itself: ' || r; end if;
    r := pg_temp.use(uo, a, l, m4); if r not like 'ERR 22023 Cafe belongs to Alpha Ltd too%' or pg_temp.month(uo, a, l, m4) ->> 'blocked' not like 'Cafe belongs%' or pg_temp.waiting(uo, a) #>> '{links,0,blocked}' not like 'Cafe belongs%' then v := v || ' another one: ' || r; end if;
    raise exception using errcode = 'TU000';
  exception when sqlstate 'TU000' then null; when others then v := v || ' ' || sqlerrm; end;
  if v = '' then passed := passed + 1; else fails := fails || ('4' || v); end if;

  -- 5 accounts of one company that count for the whole business: another company's are refused until the first ones are divided, and nobody becomes the whole business
  --   while another company has accounts or costs of its own
  begin
    v := '';
    perform pg_temp.split(uo, a, l, '{}'); perform pg_temp.read(l, m2, 'rooms income - 1000000'); perform pg_temp.use(uo, a, l, m2, pg_temp.matches('- rooms sales_rooms', null, null));
    insert into private.fin_companies (organisation_id, name) values (a, 'Beta Ltd') returning id into i;
    insert into private.fin_location_companies (location_id, organisation_id, company_id) select house, a, z.company_id from private.fin_links z where z.id = l union all select bras, a, i;
    l2 := pg_temp.link(a, i, uo, 'beta-' || sfx); perform pg_temp.split(uo, a, l2, y) from unnest(array[jsonb_build_object('location', bras)]) y; perform pg_temp.read(l2, m2, 'food income - 250000');
    r := pg_temp.use(uo, a, l2, m2, pg_temp.matches('B food sales_food_drink', house, bras));
    if r not like 'ERR 22023 The accounts of Alpha Ltd count for the whole business in this month%' or pg_temp.counting(a, m2) <> 'business link 1000000' or pg_temp.month(uo, a, l2, m2) ->> 'blocked' not like 'The accounts of Alpha%' then v := v || ' hidden: ' || r || pg_temp.counting(a, m2); end if;
    update private.fin_links set use_figures = 'open_months', used_at = now() where id = l2; r := pg_temp.read(l2, m2, 'food income - 250001'); if r <> 'changed' then v := v || ' by itself: ' || r; end if; perform pg_temp.read(l2, m2, 'food income - 250000');
    perform pg_temp.split(uo, a, l, jsonb_build_object('location', house)); perform pg_temp.read(l, m2, 'rooms income - 1000000'); r := pg_temp.use(uo, a, l, m2, pg_temp.matches('H rooms sales_rooms', house, bras)); if r not like '{%' then v := v || ' divided: ' || r; end if;
    r := pg_temp.use(uo, a, l2, m2, pg_temp.matches('B food sales_food_drink', house, bras)); if r not like '{%' or pg_temp.profit(uo, a, null, m2) <> '1250000' then v := v || ' both: ' || r || pg_temp.profit(uo, a, null, m2); end if;
    -- a company without a property
    update private.fin_location_companies z set company_id = i where z.organisation_id = a; perform pg_temp.split(uo, a, l2, '{}'); perform pg_temp.read(l2, m2, 'food income - 250000'); perform pg_temp.read(l2, m3, 'food income - 250000');
    r := pg_temp.use(uo, a, l2, m2); if r not like 'ERR 22023 The accounts of Alpha Ltd count too in this month%' then v := v || ' beside accounts: ' || r; end if;
    update private.fin_regular_costs z set company_id = (select y.company_id from private.fin_links y where y.id = l) where z.organisation_id = a;
    r := pg_temp.use(uo, a, l2, m3); if r not like 'ERR 22023 Alpha Ltd has costs of its own in this month%' then v := v || ' beside costs: ' || r; end if;
    update private.fin_regular_costs z set company_id = i where z.organisation_id = a; r := pg_temp.use(uo, a, l2, m3); if r not like '{%' then v := v || ' alone: ' || r; end if;
    raise exception using errcode = 'TU000';
  exception when sqlstate 'TU000' then null; when others then v := v || ' ' || sqlerrm; end;
  if v = '' then passed := passed + 1; else fails := fails || ('5' || v); end if;

  -- 6 accounts that are left out: so much less than Xero says, place by place, and never "the same"
  begin
    v := '';
    perform pg_temp.split(uo, a, l, two); perform pg_temp.read(l, m1, xs); r := pg_temp.use(uo, a, l, m1, pg_temp.matches(replace(ms1, '- bank admin shared', '- bank left_out'), house, bras));
    j := pg_temp.month(uo, a, l, m1); if pg_temp.profit(uo, a, null, m1) <> '300000' or j ->> 'state' <> 'left_out' then v := v || ' ' || (j ->> 'state') || ' ' || pg_temp.profit(uo, a, null, m1); end if;
    select string_agg(concat_ws(' ', p ->> 'state', p ->> 'pence', p ->> 'left_out', p ->> 'left_out_pence', p ->> 'now_pence', p ->> 'difference_pence'), ', ' order by (p ->> 'pence')::bigint) into r from jsonb_array_elements(j -> 'parts') p;
    if r is distinct from 'left_out -60000 1 -10000 -50000 0, same 90000 0 0 90000 0, same 260000 0 0 260000 0' then v := v || ' parts: ' || coalesce(r, 'none'); end if;
    r := pg_temp.use(uo, a, l, m1); if r::jsonb ->> 'unchanged' <> '3' then v := v || ' again: ' || r; end if;
    update private.fin_links set use_figures = 'open_months' where id = l; r := pg_temp.read(l, m1, xs); if r <> 'same' then v := v || ' by itself: ' || r; end if;
    if pg_temp.waiting(un, a)::text ~ 'left_out' then v := v || ' shown without pay access'; end if;
    -- new figures: what using them would change
    update private.fin_links set use_figures = 'ask' where id = l; perform pg_temp.read(l, m1, replace(xs, 'power expenses - 50000', 'power expenses - 51000')); j := pg_temp.month(uo, a, l, m1);
    select concat_ws(' ', j ->> 'state', p ->> 'state', p ->> 'left_out_pence', p ->> 'difference_pence') into r from jsonb_array_elements(j -> 'parts') p where p ->> 'location' is null; if r <> 'waiting replaces -10000 -1000' then v := v || ' new: ' || r; end if;
    raise exception using errcode = 'TU000';
  exception when sqlstate 'TU000' then null; when others then v := v || ' ' || sqlerrm; end;
  if v = '' then passed := passed + 1; else fails := fails || ('6' || v); end if;

  -- 7 a slow Xero: each try goes on where the last one stopped, and the company is read when no month is left
  begin
    v := ''; update private.fin_links set read_on = (now() at time zone 'Europe/London')::date where id <> l; update private.fin_links set read_at = null, read_on = null, tried_on = null, tries = 0, reads_bank = true, bills_in = 'provider', bills_from = m3, scopes = scopes || array['accounting.reports.banksummary.read', 'accounting.invoices.read'] where id = l;
    j := pg_temp.claim(l)::jsonb; if j ->> 'bank_day' is null or j ->> 'bills_from' is null then v := v || ' no bank: ' || j; end if; update private.fin_links set bank_read_at = clock_timestamp(), bills_read_at = clock_timestamp() where id = l;
    select array_agg(y) into q2 from jsonb_array_elements_text(j -> 'months') y; if cardinality(q2) <> 14 then v := v || ' first: ' || cardinality(q2); end if;
    for n in 1..9 loop perform pg_temp.save(l, (q2[n] || '-01')::date, 'rooms income - 100'); end loop;
    perform pg_temp.svc(format('select public.fin_link_save_read(%L, ''w1'', %L, null, null, ''unreadable'')', l, (q2[10] || '-01')::date)); perform pg_temp.done(l, 'busy');
    if (select z.read_at from private.fin_links z where z.id = l) is not null then v := v || ' read too early'; end if;
    update private.fin_links set reading_until = null where id = l; j := pg_temp.claim(null)::jsonb; if j ->> 'bank_day' is not null or j ->> 'bills_from' is not null then v := v || ' the bank again'; end if; j := j -> 'months'; if j is distinct from to_jsonb(q2[11:14]) then v := v || ' the night goes on: ' || coalesce(j::text, 'none'); end if;
    for n in 11..14 loop perform pg_temp.save(l, (q2[n] || '-01')::date, 'rooms income - 100'); end loop; perform pg_temp.done(l, 'busy');
    update private.fin_links set reading_until = null where id = l; j := pg_temp.claim(l)::jsonb -> 'months'; if j is distinct from '[]' then v := v || ' nothing left: ' || coalesce(j::text, 'none'); end if; perform pg_temp.done(l);
    if (select z.read_at from private.fin_links z where z.id = l) is null then v := v || ' never read'; end if;
    -- read to the end: the next one starts again. So does a person an hour later, and the night after two days
    j := pg_temp.claim(l)::jsonb -> 'months'; if jsonb_array_length(j) <> 14 then v := v || ' the next: ' || j; end if; perform pg_temp.save(l, m0, 'rooms income - 100'); perform pg_temp.done(l, 'busy');
    update private.fin_links set round_at = now() - interval '61 minutes', reading_until = null where id = l; update private.fin_link_reads z set tried_at = now() - interval '60 minutes' where z.link_id = l;
    update private.fin_links set read_on = null, tries = 0 where id = l; j := pg_temp.claim(null)::jsonb -> 'months'; if jsonb_array_length(j) <> 0 then v := v || ' the night: ' || coalesce(j::text, 'none'); end if; perform pg_temp.done(l, 'busy');
    j := pg_temp.claim(l)::jsonb -> 'months'; if jsonb_array_length(j) <> 14 then v := v || ' a person: ' || j; end if; perform pg_temp.done(l, 'busy');
    update private.fin_links set round_at = now() - interval '49 hours', reading_until = null, tries = 0 where id = l; update private.fin_link_reads z set tried_at = now() - interval '48 hours' where z.link_id = l;
    j := pg_temp.claim(null)::jsonb -> 'months'; if jsonb_array_length(j) <> 14 then v := v || ' after two days: ' || coalesce(j::text, 'none'); end if;
    raise exception using errcode = 'TU000';
  exception when sqlstate 'TU000' then null; when others then v := v || ' ' || sqlerrm; end;
  if v = '' then passed := passed + 1; else fails := fails || ('7' || v); end if;

  -- 8 figures that are used by themselves never leave a place that had accounts without any, and never take a month away: that waits for a person
  begin
    v := '';
    perform pg_temp.split(uo, a, l, two); perform pg_temp.read(l, m1, xs); perform pg_temp.use(uo, a, l, m1, pg_temp.matches(ms1, house, bras)); update private.fin_links set use_figures = 'open_months' where id = l; q := pg_temp.counting(a, m1);
    r := pg_temp.read(l, m1, replace(xs, 'opt-h', 'opt-merged')); if r <> 'changed' or pg_temp.counting(a, m1) <> q or pg_temp.month(uo, a, l, m1) ->> 'state' <> 'waiting' then v := v || ' merged: ' || r || pg_temp.counting(a, m1); end if;
    r := pg_temp.read(l, m1, ''); if r <> 'empty' or pg_temp.counting(a, m1) <> q or pg_temp.month(uo, a, l, m1) ->> 'state' <> 'waiting' then v := v || ' nothing at all: ' || r || pg_temp.counting(a, m1); end if;
    r := pg_temp.read(l, m1, replace(xs, '640000', '640001')); if r <> 'used' then v := v || ' a small change: ' || r; end if;
    perform pg_temp.read(l, m1, ''); r := pg_temp.use(uo, a, l, m1); if r not like '{%' or pg_temp.counting(a, m1) <> 'none' then v := v || ' a person: ' || r; end if;
    r := pg_temp.claim(l); if (r::jsonb -> 'options') is distinct from '["opt-b", "opt-h"]' then v := v || ' options: ' || r; end if; perform pg_temp.done(l);
    raise exception using errcode = 'TU000';
  exception when sqlstate 'TU000' then null; when others then v := v || ' ' || sqlerrm; end;
  if v = '' then passed := passed + 1; else fails := fails || ('8' || v); end if;

  -- 9 switched off while it is read: that is no reading, and the page says so
  begin
    v := ''; update private.fin_links set read_at = null, read_on = null where id = l; perform pg_temp.claim(l);
    update private.integration_providers set enabled = false where key = 'xero'; if pg_temp.save(l, m2, 'rooms income - 1') <> 'gone' then v := v || ' saved'; end if; perform pg_temp.done(l); update private.integration_providers set enabled = true where key = 'xero';
    select concat_ws(' ', z.read_at, z.read_on, z.read_problem) into r from private.fin_links z where z.id = l; if r <> 'stopped' then v := v || ' ' || r; end if;
    perform pg_temp.claim(l); if pg_temp.done(l, 'stopped') <> 'true' then v := v || ' told'; end if;
    raise exception using errcode = 'TU000';
  exception when sqlstate 'TU000' then null; when others then v := v || ' ' || sqlerrm; end;
  if v = '' then passed := passed + 1; else fails := fails || ('9' || v); end if;

  -- 10 the budget of the business itself: what its accounts do not have is not asked for, because typing it would change nothing
  begin
    v := '';
    insert into private.fin_budgets (organisation_id, location_id, year_start, name, version, status, started_from, approved_at, approved_by, sent_at) values (a, null, date_trunc('year', m1)::date, 'Bud', 1, 'approved', 'empty', now(), uo, now()) returning id into i;
    insert into private.fin_budget_lines (budget_id, month, line, area, amount_pence) values (i, m1, 'marketing', 'business', 50000);
    q := format('select string_agg(x.line, '' '') from public.fin_unentered(%L, null, %L, %L) x', a, m1, m1); if pg_temp.r(uo, q) <> 'marketing' then v := v || ' before: ' || pg_temp.r(uo, q); end if;
    perform pg_temp.split(uo, a, l, two); perform pg_temp.read(l, m1, xs); perform pg_temp.use(uo, a, l, m1, pg_temp.matches(ms1, house, bras)); if pg_temp.r(uo, q) <> '' then v := v || ' asked: ' || pg_temp.r(uo, q); end if;
    raise exception using errcode = 'TU000';
  exception when sqlstate 'TU000' then null; when others then v := v || ' ' || sqlerrm; end;
  if v = '' then passed := passed + 1; else fails := fails || ('10' || v); end if;

  -- 11 what a person took away stays away until a person uses figures again: also a spreadsheet, and only for the company that it was about
  begin
    v := '';
    perform pg_temp.split(uo, a, l, two); update private.fin_links set use_figures = 'open_months' where id = l;
    for x in select * from (values (m1, house), (m2, null)) y(m, place) loop
      perform pg_temp.read(l, x.m, xs); r := pg_temp.use(uo, a, l, x.m, case when x.m = m1 then pg_temp.matches(ms1, house, bras) else '[]' end); perform pg_temp.file(uo, a, x.place, x.m, 100);
      select z.id into i from private.fin_imports z where z.organisation_id = a and z.month = x.m and z.source = 'file' and z.ended_at is null; r := pg_temp.r(uo, format('select public.fin_remove_import(%L, %L)', a, i)); q := pg_temp.counting(a, x.m);
      foreach r in array array[xs, xs || ', gas expenses - 1'] loop
        r := pg_temp.read(l, x.m, r); if r not in ('same', 'changed') or pg_temp.counting(a, x.m) <> q then v := v || ' back by itself: ' || r || ' ' || pg_temp.counting(a, x.m); end if;
      end loop;
      r := pg_temp.use(uo, a, l, x.m); if r not like '{%' then v := v || ' a person: ' || r; end if; r := pg_temp.read(l, x.m, xs || ', gas expenses - 2'); if r <> 'used' then v := v || ' after that: ' || r; end if;
    end loop;
    -- two companies: one is taken away, the other goes on
    perform pg_temp.split(uc, c, lc1, pg_temp.options('o1', c1)); perform pg_temp.split(uc, c, lc2, pg_temp.options('o2', c2, 'o3', c3)); update private.fin_links set use_figures = 'open_months' where id in (lc1, lc2);
    perform pg_temp.read(lc1, m1, 'rooms income o1 5, pay expenses - 1'); perform pg_temp.use(uc, c, lc1, m1); perform pg_temp.read(lc2, m1, 'rooms income o2 7, pay expenses - 1'); perform pg_temp.use(uc, c, lc2, m1);
    select z.id into i from private.fin_imports z where z.organisation_id = c and z.month = m1 and z.location_id = c2 and z.ended_at is null; perform pg_temp.r(uc, format('select public.fin_remove_import(%L, %L)', c, i));
    r := pg_temp.read(lc1, m1, 'rooms income o1 6, pay expenses - 1') || ' ' || pg_temp.read(lc2, m1, 'rooms income o2 8, pay expenses - 1'); if r <> 'used changed' then v := v || ' two companies: ' || r; end if;
    raise exception using errcode = 'TU000';
  exception when sqlstate 'TU000' then null; when others then v := v || ' ' || sqlerrm; end;
  if v = '' then passed := passed + 1; else fails := fails || ('11' || v); end if;

  -- 12 "Read now": 10 a day for each company, and a refusal says why
  begin
    v := '';
    for n in 1..10 loop update private.fin_links set asked_at = null where id = l; r := pg_temp.r(uo, format('select public.fin_link_read_now(%L, %L)', a, l)); if r <> '' then v := v || ' ' || n || ': ' || r; end if; end loop;
    update private.fin_links set asked_at = now() - interval '1 hour' where id = l; r := pg_temp.r(uo, format('select public.fin_link_read_now(%L, %L)', a, l)); if r not like 'ERR 22023 The accounts of Alpha Ltd were read 10 times today%' then v := v || ' 11: ' || r; end if;
    update private.fin_links set asks_on = asks_on - 1 where id = l; perform pg_temp.claim(l); r := pg_temp.r(uo, format('select public.fin_link_read_now(%L, %L)', a, l)); if r not like 'ERR 22023 The accounts are being read at this moment%' then v := v || ' busy: ' || r; end if; perform pg_temp.done(l);
    r := pg_temp.r(uo, format('select public.fin_link_read_now(%L, %L)', a, l)); if r <> '' or (select z.asks from private.fin_links z where z.id = l) <> 1 then v := v || ' the next day: ' || r; end if;
    update private.fin_companies set archived_at = now() where organisation_id = a; update private.fin_links set asked_at = null where id = l; r := pg_temp.r(uo, format('select public.fin_link_read_now(%L, %L)', a, l)); if r not like 'ERR 22023 Alpha Ltd is closed%' then v := v || ' closed company: ' || r; end if;
    raise exception using errcode = 'TU000';
  exception when sqlstate 'TU000' then null; when others then v := v || ' ' || sqlerrm; end;
  if v = '' then passed := passed + 1; else fails := fails || ('12' || v); end if;

  -- 13 the one id that Xero uses for the currency line of every organisation: each company matches its own
  begin
    v := '';
    perform pg_temp.split(uc, c, lc1, pg_temp.options('o1', c1)); perform pg_temp.split(uc, c, lc2, pg_temp.options('o2', c2, 'o3', c3));
    foreach u in array array[lc1, lc2] loop perform pg_temp.claim(u); r := pg_temp.svc(format('select public.fin_link_save_read(%L, ''w1'', %L, %L, -100)', u, m1, '[{"id": "FXGROUPID", "name": "Currency gains", "section": "expenses", "pence": "100", "option": null}]')); if r <> 'changed' then v := v || ' ' || r; end if; perform pg_temp.done(u); end loop;
    select string_agg(distinct y ->> 'key', ' ') into r from private.fin_link_reads z cross join lateral jsonb_array_elements(z.rows) y where z.link_id in (lc1, lc2); if r is distinct from 'FXGROUPID/cee-one-' || sfx || ' FXGROUPID/cee-two-' || sfx then v := v || ' keys: ' || coalesce(r, 'none'); end if;
    r := pg_temp.use(uc, c, lc1, m1, jsonb_build_array(jsonb_build_object('location', null, 'key', 'FXGROUPID/cee-one-' || sfx, 'line', 'interest_paid', 'area', 'shared'))); if r not like '{%' then v := v || ' use: ' || r; end if;
    if (select sum((p ->> 'not_matched')::int) from jsonb_array_elements(pg_temp.month(uc, c, lc2, m1) -> 'parts') p) <> 1 then v := v || ' matched for the other too'; end if;
    raise exception using errcode = 'TU000';
  exception when sqlstate 'TU000' then null; when others then v := v || ' ' || sqlerrm; end;
  if v = '' then passed := passed + 1; else fails := fails || ('13' || v); end if;

  -- 14 a property that closes or is no longer there: never by itself "the whole business", or "not split"
  begin
    v := '';
    insert into public.locations (organisation_id, name) values (b, 'B annexe') returning id into u; select z.id into i from public.locations z where z.organisation_id = b and z.id <> u;
    insert into private.fin_companies (organisation_id, name) values (b, 'Bee Ltd') returning id into comp; l2 := pg_temp.link(b, comp, ub, 'bee-' || sfx); update public.locations set archived_at = now() - interval '2 years' where id = i;
    r := pg_temp.split(ub, b, l2, jsonb_build_object('location', u)); if r like 'ERR%' then v := v || ' ' || r; end if; perform pg_temp.read(l2, m2, 'rooms income - 5000');
    -- closed: the months after it
    update public.locations set archived_at = m3 + interval '3 days' where id = u; perform pg_temp.read(l2, m4, 'rooms income - 5000'); r := pg_temp.use(ub, b, l2, m4); if r not like 'ERR 22023 B annexe closed in%' or pg_temp.month(ub, b, l2, m4) ->> 'blocked' not like 'B annexe closed in%' then v := v || ' closed: ' || r; end if;
    r := pg_temp.use(ub, b, l2, m2); if r not like '{%' then v := v || ' before it closed: ' || r; end if;
    -- gone
    update public.locations set archived_at = null where id = u; alter table public.locations disable trigger user; delete from public.locations where id = u; alter table public.locations enable trigger user;
    r := pg_temp.use(ub, b, l2, m2); if r not like 'ERR 22023 B annexe is no longer there%' or pg_temp.waiting(ub, b) #>> '{links,0,blocked}' not like 'B annexe is no longer%' then v := v || ' gone: ' || r; end if;
    update private.fin_links set use_figures = 'open_months', used_at = now() where id = l2; r := pg_temp.read(l2, m2, 'rooms income - 5001'); if r = 'used' then v := v || ' used for the whole business'; end if;
    -- one of a split
    insert into public.locations (organisation_id, name) values (b, 'B barn') returning id into u; update public.locations set archived_at = null where id = i; r := pg_temp.split(ub, b, l2, pg_temp.options('o1', u, 'o2', i)); if r like 'ERR%' then v := v || ' split: ' || r; end if;
    alter table public.locations disable trigger user; delete from public.locations where id = u; alter table public.locations enable trigger user;
    perform pg_temp.read(l2, m2, 'rooms income o1 5000, rooms income o2 1000'); r := pg_temp.use(ub, b, l2, m2); if r not like 'ERR 22023 A property of the split (O1) is no longer there%' then v := v || ' of a split: ' || r; end if;
    raise exception using errcode = 'TU000';
  exception when sqlstate 'TU000' then null; when others then v := v || ' ' || sqlerrm; end;
  if v = '' then passed := passed + 1; else fails := fails || ('14' || v); end if;

  -- 15 a month that was closed on the accounts of one company, before there was another: nothing of the other counted in it, so nothing of it is "different since"
  begin
    v := '';
    delete from private.fin_location_companies where organisation_id = c and company_id = comp2; update private.fin_companies set archived_at = now() where id = comp2;
    perform pg_temp.r(uc, format('select public.fin_set_not_used(%L, %L, %L, ''not_used'')', c, y, z)) from unnest(array[c1, c2, c3]) y, unnest(array['business_rates', 'insurance', 'rent', 'energy']) z;
    perform pg_temp.read(lc1, m1, 'rooms income - 500000, pay expenses - 100000'); r := pg_temp.use(uc, c, lc1, m1, pg_temp.matches('- rooms sales_rooms, - pay wages shared', c1, null)); if r not like '{%' then v := v || ' use: ' || r; end if;
    r := pg_temp.status(uc, c, null, m1, 'locked'); if r <> 'ok' then v := v || ' closed: ' || r; end if;
    update private.fin_companies set archived_at = null where id = comp2; insert into private.fin_location_companies (location_id, organisation_id, company_id) values (c2, c, comp2), (c3, c, comp2);
    perform pg_temp.split(uc, c, lc2, pg_temp.options('o2', c2, 'o3', c3)); perform pg_temp.read(lc2, m1, 'rooms income o2 300000, rooms income o3 200000');
    select string_agg(concat_ws(' ', p ->> 'state', p ->> 'now_source'), ', ' order by p ->> 'location' nulls last) into r from jsonb_array_elements(pg_temp.month(uc, c, lc2, m1) -> 'parts') p; if r is distinct from 'new, new, locked' then v := v || ' the other: ' || coalesce(r, 'none'); end if;
    perform pg_temp.split(uc, c, lc1, pg_temp.options('o1', c1)); perform pg_temp.read(lc1, m1, 'rooms income o1 500000');
    select string_agg(concat_ws(' ', p ->> 'state', p ->> 'now_source'), ', ' order by p ->> 'location' nulls last) into r from jsonb_array_elements(pg_temp.month(uc, c, lc1, m1) -> 'parts') p; if r is distinct from 'new, locked link' then v := v || ' its own: ' || coalesce(r, 'none'); end if;
    raise exception using errcode = 'TU000';
  exception when sqlstate 'TU000' then null; when others then v := v || ' ' || sqlerrm; end;
  if v = '' then passed := passed + 1; else fails := fails || ('15' || v); end if;

  if cardinality(fails) > 0 then raise exception E'FINANCE LINK RULES TESTS FAILED (%/15):\n%', passed, array_to_string(fails, E'\n'); end if;
  raise exception 'FINANCE LINK RULES TESTS PASSED (%/15)', passed;
end $t$;
