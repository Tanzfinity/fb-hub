-- Taventra Hub · Finance Part 5, 2/5: accounts of a link in any order. 55 steps by chance, four times: one company with two properties and two companies with three, each
-- with a fixed seed and one by chance. A step divides the accounts anew, reads, uses (with matches and accounts that are left out), uploads or takes away a spreadsheet,
-- closes or opens a month, connects again, or types takings, bills and monthly costs, for a property or the business, with a company or without.
-- After each step the profit, the gaps and the pay in the cash flow of each company are held against a second book that is added up here in the plainest way.
-- A failure names the walk, its seed and the last steps. Again with that seed: set test.seed = '<seed>' (then walks 1 and 2 use it).
-- LOCAL HARNESS AND CI ONLY: it moves the mark of the shared demo and turns the switches on (rolled back); never run it on live.
-- Self-rolling-back. success → "FINANCE LINK WALK TESTS PASSED (4/4)".
do $t$
declare
  sfx text := substr(md5(random()::text), 1, 8);
  -- Olive owns A; Nora manages Finance for all of A without pay access; Pia has Finance and pay for House only; Vic may look at Finance; Bo owns B; Dee has a demo; Sue is the shared sign-in; Cy owns C, which has two companies
  uo uuid := gen_random_uuid(); un uuid := gen_random_uuid(); up uuid := gen_random_uuid(); uv uuid := gen_random_uuid(); ub uuid := gen_random_uuid(); ud uuid := gen_random_uuid(); us uuid := gen_random_uuid(); uc uuid := gen_random_uuid();
  a uuid; b uuid; d uuid; s uuid; c uuid; house uuid; bras uuid; c1 uuid; c2 uuid; c3 uuid; l uuid; l2 uuid; lc1 uuid; lc2 uuid; ld uuid; ls uuid; comp uuid; comp2 uuid;
  v text := ''; r text; r2 text; q text; fixed float8; bad text[] := '{}'; done integer := 0; uses integer := 0; pays integer := 0; j jsonb; u uuid; i uuid; n bigint; x record; t0 timestamptz; big jsonb; ms date;
  passed int := 0; fails text[] := '{}';
  nope constant text := 'ERR 42501%';
  m0 constant date := date_trunc('month', now() at time zone 'Europe/London')::date;
  m1 constant date := (m0 - interval '4 months')::date; m2 constant date := (m0 - interval '3 months')::date; m3 constant date := (m0 - interval '2 months')::date; m4 constant date := (m0 - interval '1 month')::date; m5 constant date := (m0 - interval '5 months')::date;
  -- what Xero says: House 260,000 profit, Brasserie 90,000, not split -60,000, all together 290,000
  xs constant text := 'rooms income opt-h 900000, food income opt-b 300000, food income opt-h 0, pay expenses opt-h 640000, pay expenses opt-b 210000, power expenses - 50000, bank expenses - 10000';
  ms1 constant text := 'H rooms sales_rooms, H pay wages rooms, B food sales_food_drink, B pay wages food_drink, - power energy shared, - bank admin shared';
begin
  if exists (select 1 from private.showcase_demo q1 join auth.users x1 on x1.id = q1.login_user_id where x1.email not like '%.test') then
    raise exception 'FINANCE LINK WALK TESTS FAILED: this database has a real demo sign-in; run it on the local harness';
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
  -- The walk ----------------------------------------------------------------------------------------------------------------------------------------
  -- What counts, kept a second time and added up in the plainest way: places with the accounts that a person, or the link by itself, put there.
  create temp table w_acc (month date, place uuid, kind text, co uuid) on commit drop;                             -- kind: whole, part, place or file
  create temp table w_row (month date, place uuid, co uuid, key text, pence bigint) on commit drop;
  create temp table w_map (place uuid, key text, line text) on commit drop;                                        -- a line, or left_out
  create temp table w_typed (month date, place uuid, co uuid, line text, pence bigint) on commit drop;             -- costs; co null: nobody said which company pays
  create temp table w_sales (month date, place uuid, pence bigint) on commit drop;
  create temp table w_shut (month date, place uuid, val bigint, wages bigint, gaps text[]) on commit drop;         -- a closed month stays as it was
  create temp table w_split (link integer primary key, kind text, h uuid, b uuid) on commit drop;
  create temp table w_read (link integer, month date, place uuid, key text, pence bigint) on commit drop;
  create temp table w_gone (month date, place uuid, co uuid) on commit drop;                                       -- taken away by a person

  -- What one place has in a month: {profit, wages as a cost, gaps}. p_two: two companies.
  create function pg_temp.w_place(p_month date, p_place uuid, p_two boolean) returns table (val bigint, wages bigint, gaps text[]) language sql as $b$
    with shut as (select z.val, z.wages, z.gaps from w_shut z where z.month = p_month and z.place is not distinct from p_place),
    here as (select z.* from w_acc z where z.month = p_month and z.place is not distinct from p_place),
    rows as (select r.pence, m.line from w_row r left join w_map m on m.place is not distinct from p_place and m.key = r.key where r.month = p_month and r.place is not distinct from p_place and m.line is distinct from 'left_out'),
    -- typed costs: of a property when it has no accounts; of the business those of companies whose accounts are not here
    typed as (select z.* from w_typed z where z.month = p_month and z.place is not distinct from p_place
              and case when p_place is not null or exists (select 1 from here where kind in ('whole', 'file')) then not exists (select 1 from here)
                       else not exists (select 1 from here where here.co = z.co or not p_two) end),
    sold as (select z.pence from w_sales z where z.month = p_month and z.place = p_place and not exists (select 1 from here))
    select shut.* from shut
    union all
    select coalesce((select sum(pence) from rows), 0)::bigint - coalesce((select sum(pence) from typed), 0)::bigint + coalesce((select sum(pence) from sold), 0)::bigint,
      -coalesce((select sum(pence) from rows where line = 'wages'), 0)::bigint + coalesce((select sum(pence) from typed where line = 'wages'), 0)::bigint,
      array(select 'unmatched' where exists (select 1 from rows where line is null)
            union all select distinct 'company ' || t.line from typed t where p_place is null and p_two and t.co is null and exists (select 1 from here)
            union all select 'rent' where p_place is not null and not exists (select 1 from typed where line = 'rent')
            union all select 'wages' where p_place is not null and not exists (select 1 from typed where line = 'wages') and not exists (select 1 from rows where line = 'wages'))
    where not exists (select 1 from shut) $b$;
  -- and the gaps as the page gets them
  create function pg_temp.w_gaps(p_user uuid, p_org uuid, p_month date) returns text language plpgsql as $b$
    begin return pg_temp.r(p_user, format($q$select string_agg(distinct concat_ws(' ', coalesce(y.name, 'business'), z.gap), ', ' order by concat_ws(' ', coalesce(y.name, 'business'), z.gap)) from public.fin_profit_and_loss(%L, null, %L, %L) x
      cross join lateral (select case when x.line = 'accounts_not_matched' then 'unmatched' when x.source ~ '_no_company$' then 'company ' || x.line when x.status in ('missing', 'not_connected') and x.line in ('rent', 'wages') and x.location_id is not null then x.line
                                      when x.status = 'choose_source' then 'choose ' || x.line end as gap) z left join public.locations y on y.id = x.location_id where z.gap is not null$q$, p_org, p_month, p_month)); end $b$;

  t0 := clock_timestamp();
  fixed := coalesce(nullif(current_setting('test.seed', true), '')::float8, 0.20270211);
  for walk in 1..4 loop
  declare
    two boolean := walk in (2, 4); seed float8 := case when walk <= 2 then fixed else round(((extract(epoch from clock_timestamp()) * 1000)::bigint % 1999999 / 1000000.0 - 1)::numeric, 6) end; steps constant integer := coalesce(nullif(current_setting('test.steps', true), '')::integer, 55);
    o uuid; me uuid; lk uuid[]; cm uuid[]; pr uuid[]; ext text[]; names text[]; op integer; k integer; mm date; sp record; pl uuid; p2 uuid; want uuid[]; res text; got text; exp text; told text := ''; tx text; whole boolean; x record; n_pence bigint; pick jsonb; alone boolean; spot uuid;
  begin
    perform setseed(seed);
    if two then o := c; me := uc; lk := array[lc1, lc2]; cm := array[comp, comp2]; pr := array[c1, c2, c3]; ext := array['cee-one-' || sfx, 'cee-two-' || sfx];
    else o := a; me := uo; lk := array[l]; cm := array[(select z.company_id from private.fin_links z where z.id = l)]; pr := array[house, bras]; ext := array['alpha-' || sfx]; end if;
    delete from public.sales_records where organisation_id = o; delete from private.fin_regular_costs where organisation_id = o;
    foreach pl in array pr loop perform pg_temp.r(me, format('select public.fin_set_not_used(%L, %L, %L, ''both'')', o, pl, y)) from unnest(array['energy', 'admin', 'rent', 'wages']) y; end loop;
    -- at first every property has takings, rent and pay
    foreach mm in array array[m1, m2] loop foreach pl in array pr loop
      insert into public.sales_records (organisation_id, location_id, day, stream, source, net_pence) values (o, pl, mm + 3, 'rooms', 'manual', 500000); insert into w_sales values (mm, pl, 500000);
      insert into private.fin_bills (organisation_id, location_id, company_id, supplier_name, bill_date, from_month, to_month, line, area, net_pence, people) values (o, pl, null, 'Pay', mm + 5, mm, mm, 'wages', 'shared', 90000, 9), (o, pl, null, 'Landlord', mm + 5, mm, mm, 'rent', 'shared', 30000, null);
      insert into w_typed values (mm, pl, null, 'wages', 90000), (mm, pl, null, 'rent', 30000);
    end loop; end loop;
    perform private.fin_mark_stale(o, true, null, null, null);

    for step in 1..steps loop
      op := floor(random() * 16); k := 1 + floor(random() * cardinality(lk)); mm := case when random() < .5 then m1 else m2 end; res := ''; alone := false;
      select * into sp from w_split z where z.link = k;

      if op < 1 or sp is null then                                     -- how the accounts are divided
        pl := case when two and k = 2 then c2 when two then c1 else house end; p2 := case when two and k = 2 then c3 when two then null else bras end;
        tx := (array['both', 'one', 'at', 'whole'])[1 + floor(random() * 4)::integer];
        res := pg_temp.split(me, o, lk[k], case tx when 'whole' then '{}' when 'at' then jsonb_build_object('location', pl) when 'both' then pg_temp.options('oh', pl, case when p2 is not null then 'ob' end, p2) else pg_temp.options('oh', pl) end);
        if (res like 'ERR%') <> (tx = 'at' and p2 is not null) then bad := bad || (' split ' || tx || ': ' || res); end if;
        if res not like 'ERR%' then
          delete from w_split z where z.link = k; delete from w_read z where z.link = k;
          insert into w_split values (k, tx, case when tx <> 'whole' then pl end, case when tx = 'both' then p2 end);
        end if; res := tx || ' ' || left(res, 40);

      elsif op <= 4 then                                                -- what the accounting software says
        select coalesce(string_agg(format('%s %s %s %s', g.name, g.section, z.opt, case when random() < .1 then 0 else floor(random() * 900000 - 100000)::bigint end), ', '), '') into tx
        from (values ('rooms', 'income'), ('pay', 'expenses'), ('power', 'expenses'), ('bank', 'expenses'), ('stock', 'cost_of_sales'), ('odd', 'other_income')) g(name, section)
        cross join unnest(case when sp.kind in ('both', 'one') then array['oh', 'ob', 'ox', '-'] else array['-'] end) z(opt) where random() < .7;
        if random() < .06 then tx := ''; end if;
        res := pg_temp.read(lk[k], mm, tx); delete from w_read z where z.link = k and z.month = mm;
        insert into w_read select k, mm, q.place, q.key, sum(q.pence) from (
          select case when sp.kind = 'at' or w[3] = 'oh' then sp.h when w[3] = 'ob' then sp.b end as place, 'x-' || w[1] as key, case when w[2] in ('income', 'other_income') then 1 else -1 end * w[4]::bigint as pence
          from unnest(string_to_array(nullif(tx, ''), ', ')) y cross join lateral string_to_array(y, ' ') w where sp.kind not in ('both', 'one') or w[4]::bigint <> 0) q group by q.place, q.key;
        if res not in ('changed', 'same', 'empty', 'used') then bad := bad || (' read: ' || res); end if;
        alone := res = 'used'; res := 'read ' || res || ' ' || tx;

      elsif op <= 9 then                                                -- a person uses it, and matches some
        if not exists (select 1 from w_read z where z.link = k and z.month = mm) and random() < .9 then select z.month into mm from w_read z where z.link = k limit 1; mm := coalesce(mm, m1); end if;
        if pg_temp.month(me, o, lk[k], mm) is null then continue; end if;
        pick := coalesce((select jsonb_agg(jsonb_build_object('location', q.place, 'key', q.key, 'line', q.line, 'area', 'shared')) from (
          select r.place, r.key, case when r.key = 'x-bank' and random() < .6 or random() < .08 then 'left_out' when r.key = 'x-rooms' then 'sales_rooms' when r.key = 'x-pay' then 'wages' when r.key = 'x-power' then 'energy' when r.key = 'x-odd' and random() < .5 then null else 'admin' end as line
          from w_read r left join w_map m on m.place is not distinct from r.place and m.key = r.key where r.link = k and r.month = mm and random() < case when m.key is null then .9 else .15 end) q), '[]');
        res := pg_temp.use(me, o, lk[k], mm, pick);
        if res like '{%' then alone := null;
        elsif res ~ 'There are no accounts' then if exists (select 1 from w_read z where z.link = k and z.month = mm) then bad := bad || (' use: ' || res); end if;
        elsif res ~ 'does not belong to' then if not (two and sp.kind = 'whole') then bad := bad || (' use: ' || res); end if;
        elsif res ~ 'closed' then if not exists (select 1 from w_shut) then bad := bad || (' use: ' || res); end if;
        else bad := bad || (' use: ' || res); end if;
        res := 'use ' || left(res, 60) || ' ' || (select coalesce(string_agg(concat_ws('=', left(y ->> 'location', 4), y ->> 'key', coalesce(y ->> 'line', '-')), ' '), '') from jsonb_array_elements(pick) y);

      elsif op = 10 then                                                -- a spreadsheet
        pl := case when random() < .7 then pr[1 + floor(random() * cardinality(pr))::integer] end; n_pence := floor(random() * 1000000);
        res := pg_temp.file(me, o, pl, mm, n_pence);
        if res like '{%' then
          delete from w_acc z where z.month = mm and z.place is not distinct from pl; delete from w_row z where z.month = mm and z.place is not distinct from pl; delete from w_gone z where z.month = mm and (z.place is not distinct from pl);
          insert into w_acc values (mm, pl, 'file', null); insert into w_row values (mm, pl, null, 's', n_pence); delete from w_map z where z.place is not distinct from pl and z.key = 's'; insert into w_map values (pl, 's', 'sales_rooms');
        elsif res !~ 'closed' then bad := bad || (' file: ' || res); end if; res := 'file ' || coalesce(left(pl::text, 4), 'business') || ' ' || left(res, 60);

      elsif op = 11 then                                                -- accounts are taken away
        select z.id, z.location_id, z.source, (select y.company_id from private.fin_links y where y.id = z.link_id) as co into x from private.fin_imports z where z.organisation_id = o and z.month = mm and z.ended_at is null order by random() limit 1;
        if x.id is null then continue; end if;
        res := pg_temp.r(me, format('select public.fin_remove_import(%L, %L)', o, x.id));
        if res not like 'ERR%' then
          insert into w_gone select z.month, z.place, z.co from w_acc z where z.month = mm and case when x.source = 'file' then z.place is not distinct from x.location_id else z.co = x.co end;
          delete from w_acc z where z.month = mm and case when x.source = 'file' then z.place is not distinct from x.location_id else z.co = x.co end; delete from w_row z where z.month = mm and case when x.source = 'file' then z.place is not distinct from x.location_id else z.co = x.co end;
        elsif res !~ 'closed' then bad := bad || (' taken away: ' || res); end if; res := 'taken away ' || x.source || ' ' || coalesce(left(x.location_id::text, 4), 'business') || ' ' || left(res, 60);

      elsif op = 12 then                                                -- a month is closed or opened again
        pl := case when random() < .7 then pr[1 + floor(random() * cardinality(pr))::integer] end;
        if random() < .85 then select z.month, z.place into mm, pl from w_shut z limit 1; if mm is null then mm := m1; end if; end if;
        if exists (select 1 from w_shut z where z.month = mm and z.place is not distinct from pl) then
          insert into private.fin_months (organisation_id, location_id, month, version, status, rows) select o, pl, mm, max(z.version) + 1, 'open', null from private.fin_months z where z.organisation_id = o and z.month = mm and z.location_id is not distinct from pl;
          delete from w_shut z where z.month = mm and z.place is not distinct from pl; res := 'open ';
        else
          perform pg_temp.profit(me, o, null, mm);
          insert into private.fin_months (organisation_id, location_id, month, version, status, rows)
          select o, pl, mm, coalesce((select max(z.version) + 1 from private.fin_months z where z.organisation_id = o and z.month = mm and z.location_id is not distinct from pl), 1), 'locked', coalesce((select jsonb_agg(to_jsonb(qq)) from private.fin_rows_of(o, pl, mm) qq), '[]');
          insert into w_shut select mm, pl, z.val, z.wages, z.gaps from pg_temp.w_place(mm, pl, two) z; res := 'close ';
        end if;
        perform private.fin_mark_stale(o, true, null, mm, mm); res := res || to_char(mm, 'MM ') || coalesce(left(pl::text, 4), 'business');

      elsif op = 13 then                                                -- by themselves or not; or connected again
        if random() < .75 then
          res := pg_temp.r(me, format('select public.fin_link_options(%L, %L, %L, %L)', o, lk[k], (select z.updated_at::text from private.fin_links z where z.id = lk[k]), jsonb_build_object('use_figures', case when random() < .8 then 'open_months' else 'ask' end))); if res like 'ERR%' then bad := bad || (' options: ' || res); end if; res := 'options';
        else perform pg_temp.r(me, format('select public.fin_link_end(%L, %L)', o, lk[k])); lk[k] := pg_temp.link(o, cm[k], me, ext[k]); delete from w_split z where z.link = k; delete from w_read z where z.link = k; res := 'connected again'; end if;

      else                                                              -- typed: takings, a bill or a monthly cost, of a property or of the business
        if exists (select 1 from w_shut z where z.month = mm) then continue; end if;
        n_pence := 1 + floor(random() * 200000);
        if random() < .25 then
          pl := pr[1 + floor(random() * cardinality(pr))::integer]; insert into public.sales_records (organisation_id, location_id, day, stream, source, net_pence) select o, pl, mm + 4 + count(*)::integer, 'rooms', 'manual', n_pence from w_sales z where z.month = mm and z.place = pl;
          insert into w_sales values (mm, pl, n_pence); res := 'takings ' || n_pence;
        else
          pl := case when random() < .3 then pr[1 + floor(random() * cardinality(pr))::integer] end; tx := (array['energy', 'admin', 'wages'])[1 + floor(random() * 3)::integer];
          -- of the business: one of the companies, or nobody said which. Pay always has one
          p2 := case when pl is null and (tx = 'wages' or random() < .7) then cm[1 + floor(random() * cardinality(cm))::integer] end;
          if tx <> 'wages' and random() < .5 then insert into private.fin_regular_costs (organisation_id, location_id, company_id, name, line, area, net_pence, from_month, to_month) values (o, pl, p2, 'Monthly', tx, 'shared', n_pence, mm, mm);
          else insert into private.fin_bills (organisation_id, location_id, company_id, supplier_name, bill_date, from_month, to_month, line, area, net_pence, people) values (o, pl, p2, 'Bill', mm + 6, mm, mm, tx, 'shared', n_pence, case when tx = 'wages' then 8 end); end if;
          insert into w_typed values (mm, pl, p2, tx, n_pence); res := concat_ws(' ', 'typed', tx, n_pence, left(pl::text, 4), 'company', case p2 when cm[1] then 1 when cm[2] then 2 end);
        end if;
        perform private.fin_mark_stale(o, true, null, mm, mm);
      end if;

      if alone is not false then                                        -- used: the same happens to the second book
        want := case when not exists (select 1 from w_read z where z.link = k and z.month = mm) then '{}' when sp.kind = 'whole' then array[null::uuid] when sp.b is not null then array[null, sp.h, sp.b] else array[null, sp.h] end;
        if alone then   -- by itself: not where a person took something away, and no place loses its accounts
          if exists (select 1 from w_gone z where z.month = mm and (z.place is null or z.place = any (want)) and (z.place is not null or z.co is null or z.co = cm[k]))
            or exists (select 1 from w_row r where r.month = mm and r.co = cm[k] and not exists (select 1 from w_read z where z.link = k and z.month = mm and z.place is not distinct from r.place))
            or exists (select 1 from w_acc z where z.month = mm and z.kind = 'file' and (z.place is null or z.place = any (want))) then bad := bad || ' used by itself and should have waited'::text; end if;
        else
          for x in select * from jsonb_to_recordset(pick) y(location uuid, key text, line text) loop
            delete from w_map z where z.place is not distinct from x.location and z.key = x.key; if x.line is not null then insert into w_map values (x.location, x.key, x.line); end if;
          end loop;
        end if;
        delete from w_row z where z.month = mm and z.co = cm[k]; delete from w_acc z where z.month = mm and z.co = cm[k];
        foreach spot in array want loop
          delete from w_row z where z.month = mm and z.place is not distinct from spot and (spot is not null or z.co is null or sp.kind = 'whole');
          delete from w_acc z where z.month = mm and z.place is not distinct from spot and (spot is not null or z.kind <> 'part' or sp.kind = 'whole');
          delete from w_gone z where z.month = mm and z.place is not distinct from spot;
          insert into w_acc values (mm, spot, case when spot is not null then 'place' when sp.kind = 'whole' then 'whole' else 'part' end, cm[k]);
        end loop;
        insert into w_row select mm, z.place, cm[k], z.key, z.pence from w_read z where z.link = k and z.month = mm;
        uses := uses + 1;
        -- what the page says of it, and everything of this company is the net profit of the accounting software
        j := pg_temp.month(me, o, lk[k], mm); select coalesce(sum(z.pence), 0) into n_pence from w_read z join w_map m on m.place is not distinct from z.place and m.key = z.key and m.line = 'left_out' where z.link = k and z.month = mm;
        got := concat_ws(' ', j ->> 'state', (select coalesce(sum((p ->> 'left_out_pence')::bigint), 0) from jsonb_array_elements(j -> 'parts') p), (select coalesce(sum((p ->> 'now_pence')::bigint), 0) + n_pence from jsonb_array_elements(j -> 'parts') p));
        exp := concat_ws(' ', case when want = '{}' then 'empty' when exists (select 1 from w_read z join w_map m on m.place is not distinct from z.place and m.key = z.key and m.line = 'left_out' where z.link = k and z.month = mm) then 'left_out' else 'same' end, n_pence,
          case when want = '{}' then 0 else (j ->> 'own_pence')::bigint end);
        if got <> exp then bad := bad || format(' the page says %s, not %s', got, exp); end if;
      end if;
      told := right(told || E'\n  ' || step || ' ' || to_char(mm, 'MM') || ' link ' || k || ' ' || left(res, 260), 2200);

      -- a match counts in both months, anything else in one
      foreach mm in array case when res ~ '^use' then array[m1, m2] else array[mm] end loop
        whole := exists (select 1 from w_acc z where z.month = mm and z.place is null and z.kind in ('whole', 'file'));
        select sum(z.val)::text, string_agg(distinct concat_ws(' ', coalesce(y.name, 'business'), g), ', ' order by concat_ws(' ', coalesce(y.name, 'business'), g)) filter (where g is not null) into exp, tx
        from unnest(pr || null::uuid) q(place) cross join lateral pg_temp.w_place(mm, q.place, two) z left join lateral unnest(z.gaps) g on true left join public.locations y on y.id = q.place where not whole or q.place is null;
        -- each gap repeats the amount of its place
        select sum(z.val)::text into exp from unnest(pr || null::uuid) q(place) cross join lateral pg_temp.w_place(mm, q.place, two) z where not whole or q.place is null;
        got := pg_temp.profit(me, o, null, mm); if got is distinct from exp then bad := bad || format(' %s profit %s, not %s; %s', to_char(mm, 'MM'), got, exp, pg_temp.counting(o, mm)); end if;
        got := pg_temp.w_gaps(me, o, mm); if coalesce(got, '') <> coalesce(tx, '') then bad := bad || format(' %s gaps %s, not %s', to_char(mm, 'MM'), got, tx); end if;
        -- the pay in the cash flow of each company. Where a property has none yet, last month's may stand in: then it is at least this
        for n in 1..cardinality(cm) loop
          select coalesce(sum(z.wages), 0) + case when two then coalesce((select case when exists (select 1 from w_acc z where z.month = mm and z.kind = 'part' and z.co = cm[n])
                then -(select sum(r.pence) from w_row r join w_map m on m.place is null and m.key = r.key and m.line = 'wages' where r.month = mm and r.place is null and r.co = cm[n]) else (select sum(t.pence) from w_typed t where t.month = mm and t.place is null and t.co = cm[n] and t.line = 'wages') end), 0) else 0 end,
            coalesce(bool_or('wages' = any (z.gaps)), false) into n_pence, alone
          from unnest(case when not two then pr || null::uuid when n = 1 then array[c1] else array[c2, c3] end) q(place) cross join lateral pg_temp.w_place(mm, q.place, two) z where two or not whole or q.place is null;
          select z.pence::text into got from private.fin_cash_wages(o, cm[n], mm, mm) z where z.month = mm;
          if (alone or whole) and coalesce(got::bigint, 0) < n_pence or not (alone or whole) and coalesce(got::bigint, 0) <> n_pence then bad := bad || format(' %s pay of company %s %s, not %s', to_char(mm, 'MM'), n, got, n_pence); end if;
          pays := pays + case when alone or whole then 0 else 1 end;
        end loop;
      end loop;
      if cardinality(bad) > 0 then raise exception E'FINANCE LINK WALK TESTS FAILED: walk %, seed %, step %:%\nThe last steps:%', walk, seed, step, array_to_string(bad, E'\n'), told; end if;
      done := done + 1;
    end loop;
    raise exception using errcode = 'TU000';      -- the next walk starts from the same state
  exception when sqlstate 'TU000' then null;
  end;
  raise notice 'walk %: % s', walk, round(extract(epoch from clock_timestamp() - t0)::numeric, 1);
  end loop;
  if uses < 10 or pays < 50 then raise exception 'FINANCE LINK WALK TESTS FAILED: only % uses and % months with pay were compared', uses, pays; end if;
  raise notice '% steps, % uses, % amounts of pay compared', done, uses, pays;
  raise exception 'FINANCE LINK WALK TESTS PASSED (4/4)';
end $t$;
