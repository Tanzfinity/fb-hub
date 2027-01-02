-- Taventra Hub · Finance Part 5, 2/5: a company's accounts are read each night, compared and used (20270211100020).
-- Plan: docs/superpowers/plans/2026-12-31-finance-part-5-xero.md, task 4 (D1 to D9); faults of the first build: 2027-01-01-finance-part-5-rebuild-notes.md.
-- D9, "a spreadsheet does what it did", is fin_import_test.sql and fin_example_month_test.sql, unchanged.
-- LOCAL HARNESS AND CI ONLY: it moves the mark of the shared demo and turns the switches on (rolled back); never run it on live.
-- Every check runs; the message lists all that fail.
-- Self-rolling-back. success → "FINANCE LINK READS TESTS PASSED (27/27)".
do $t$
declare
  sfx text := substr(md5(random()::text), 1, 8);
  -- Olive owns A; Nora manages Finance for all of A without pay access; Pia has Finance and pay for House only; Vic may look at Finance; Bo owns B; Dee has a demo; Sue is the shared sign-in; Cy owns C, which has two companies
  uo uuid := gen_random_uuid(); un uuid := gen_random_uuid(); up uuid := gen_random_uuid(); uv uuid := gen_random_uuid(); ub uuid := gen_random_uuid(); ud uuid := gen_random_uuid(); us uuid := gen_random_uuid(); uc uuid := gen_random_uuid();
  a uuid; b uuid; d uuid; s uuid; c uuid; house uuid; bras uuid; c1 uuid; c2 uuid; c3 uuid; l uuid; l2 uuid; lc1 uuid; lc2 uuid; ld uuid; ls uuid; comp uuid; comp2 uuid;
  v text := ''; r text; r2 text; q text; j jsonb; u uuid; i uuid; n bigint; x record; t0 timestamptz; big jsonb; ms date;
  passed int := 0; fails text[] := '{}';
  nope constant text := 'ERR 42501%';
  m0 constant date := date_trunc('month', now() at time zone 'Europe/London')::date;
  m1 constant date := (m0 - interval '4 months')::date; m2 constant date := (m0 - interval '3 months')::date; m3 constant date := (m0 - interval '2 months')::date; m4 constant date := (m0 - interval '1 month')::date; m5 constant date := (m0 - interval '5 months')::date;
  -- what Xero says: House 260,000 profit, Brasserie 90,000, not split -60,000, all together 290,000
  xs constant text := 'rooms income opt-h 900000, food income opt-b 300000, food income opt-h 0, pay expenses opt-h 640000, pay expenses opt-b 210000, power expenses - 50000, bank expenses - 10000';
  ms1 constant text := 'H rooms sales_rooms, H pay wages rooms, B food sales_food_drink, B pay wages food_drink, - power energy shared, - bank admin shared';
begin
  if exists (select 1 from private.showcase_demo q1 join auth.users x1 on x1.id = q1.login_user_id where x1.email not like '%.test') then
    raise exception 'FINANCE LINK READS TESTS FAILED: this database has a real demo sign-in; run it on the local harness';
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

  -- 1 how the accounts are divided: who may choose it, and what is refused
  v := '';
  j := jsonb_build_object('id', 'cat-1', 'name', 'Property', 'options', jsonb_build_array(jsonb_build_object('id', 'opt-h', 'name', 'House', 'location', house), jsonb_build_object('id', 'opt-b', 'name', 'Brasserie', 'location', bras), jsonb_build_object('id', 'opt-old', 'name', 'Old', 'location', null)));
  foreach u in array array[up, uv, ub] loop r := pg_temp.split(u, a, l, j); if r not like nope then v := v || ' ' || (array_position(array[up, uv, ub], u)) || ': ' || r; end if; end loop;
  for x in select * from (values ('[]'::jsonb), ('{"id": "c"}'), ('{"id": "c", "name": "C", "options": []}'), ('{"id": "c", "name": "C", "options": [{"id": "o", "name": "O", "location": null}]}'), ('{"location": null}'), ('{"location": "x"}'),
      (jsonb_build_object('location', c1)), (jsonb_build_object('id', 'c', 'name', 'C', 'options', jsonb_build_array(jsonb_build_object('id', 'o', 'name', 'O', 'location', c1)))), (j || jsonb_build_object('location', house)),
      (jsonb_build_object('id', 'c', 'name', 'C', 'options', jsonb_build_array(jsonb_build_object('id', 'o', 'name', 'O', 'location', house), jsonb_build_object('id', 'o', 'name', 'O', 'location', bras))))) y(bad) loop
    r := pg_temp.split(uo, a, l, x.bad); if r not like 'ERR 22023 Choose%' then v := v || ' took ' || x.bad || ': ' || r; end if;
  end loop;
  r := pg_temp.r(uo, format('select public.fin_link_split(%L, %L, ''old'', %L)', a, l, j)); if r not like 'ERR 22023 This has changed%' then v := v || ' old page: ' || r; end if;
  r := pg_temp.split(uo, b, l, j); if r not like nope then v := v || ' other business: ' || r; end if;
  r := pg_temp.split(un, a, l, j); if r like 'ERR%' then v := v || ' refused: ' || r; end if;
  if (select count(*) from private.fin_link_splits z where z.link_id = l) <> 2 then v := v || ' options'; end if;
  r := pg_temp.split(uc, c, lc1, jsonb_build_object('location', c2)); if r not like 'ERR 22023 C two does not belong to Cee One Ltd%' then v := v || ' another company''s property: ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('1' || v); end if;

  -- 2 work for one worker at a time: 14 months, each company once a night, after a fault again later and three times at most
  v := '';
  r := pg_temp.claim(l); j := case when r like '{%' then r::jsonb else '{}' end;
  if j ->> 'link' <> l::text or j ->> 'provider' <> 'xero' or j ->> 'split' <> 'cat-1' or jsonb_array_length(j -> 'months') <> 14 or j #>> '{months,0}' <> to_char(m0, 'YYYY-MM') or j #>> '{months,13}' <> to_char(m0 - interval '13 months', 'YYYY-MM') then v := v || ' claim: ' || r; end if;
  if pg_temp.claim(l, 'w2') <> '' then v := v || ' two workers'; end if;
  if pg_temp.save(l, m1, xs, null, 'w2') <> 'gone' or exists (select 1 from private.fin_link_reads z where z.link_id = l) then v := v || ' another worker saved'; end if;
  if pg_temp.done(l, null, 'w2') <> 'false' then v := v || ' another worker ended it'; end if;
  update private.fin_links set reading_until = now() - interval '1 second' where id = l; if pg_temp.claim(l, 'w2') !~ '^{' then v := v || ' stuck after a worker that died'; end if;
  if pg_temp.done(l, 'busy', 'w2') <> 'true' then v := v || ' done'; end if;
  update private.fin_links set read_on = (now() at time zone 'Europe/London')::date where id <> l;
  if pg_temp.claim(null) <> '' then v := v || ' again at once after a fault'; end if;
  if pg_temp.claim(l) !~ '^{' then v := v || ' a person waits too'; end if; perform pg_temp.done(l, 'busy');
  update private.fin_links set reading_until = null where id = l; if pg_temp.claim(null) <> '' then v := v || ' a fourth time'; end if;
  update private.fin_links set tries = 2 where id = l; if pg_temp.claim(null) !~ '^{' then v := v || ' not a third time'; end if; perform pg_temp.done(l);
  if pg_temp.claim(null) <> '' then v := v || ' twice in a night'; end if;
  update private.fin_links set read_on = read_on - 1, tried_on = tried_on - 1 where id = l; if pg_temp.claim(null) !~ '^{' then v := v || ' not the next night'; end if; perform pg_temp.done(l);
  -- every switch
  for x in select * from (values ('platform', 'update private.app_settings set value = ''off'' where key = ''integrations_enabled''', 'update private.app_settings set value = ''on'' where key = ''integrations_enabled'''),
      ('provider', 'update private.integration_providers set enabled = false where key = ''xero''', 'update private.integration_providers set enabled = true where key = ''xero'''),
      ('module', format('delete from public.organisation_modules where organisation_id = %L and module_key = ''finance''', a), format('insert into public.organisation_modules (organisation_id, module_key) values (%L, ''finance'')', a)),
      ('business', format('update public.integration_connections set status = ''disabled'' where organisation_id = %L', a), format('update public.integration_connections set status = ''active'' where organisation_id = %L', a)),
      ('company', format('update private.fin_companies set archived_at = now() where organisation_id = %L', a), format('update private.fin_companies set archived_at = null where organisation_id = %L', a))) y(k, off, on_) loop
    if x.k <> 'company' then perform pg_temp.claim(l); end if;
    execute x.off;
    if x.k <> 'company' and pg_temp.save(l, m1, xs) <> 'gone' then v := v || ' saved with off: ' || x.k; end if;
    perform pg_temp.done(l);
    if pg_temp.claim(l) <> '' then v := v || ' claimed with off: ' || x.k; end if;
    if x.k not in ('module', 'company') and pg_temp.waiting(uo, a) #>> '{links,0,off}' is distinct from x.k then v := v || ' the page is not told: ' || x.k; end if;
    execute x.on_;
  end loop;
  if pg_temp.waiting(uo, a) -> 'links' -> 0 -> 'off' is distinct from 'null' then v := v || ' the page says off'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('2' || v); end if;

  -- 3 the same figures twice are one read: D1. Nothing counts before a person says so
  v := '';
  r := pg_temp.pl(uo, a, null, m1);
  q := pg_temp.read(l, m1, xs); if q <> 'changed' then v := v || ' first: ' || q; end if;
  update private.fin_link_reads z set changed_at = now() - interval '1 day', read_at = now() - interval '1 day' where z.link_id = l;
  select string_agg(format('%s %s %s', w[1], w[2], w[3]) || ' ' || w[4], ', ' order by w[1] desc, w[3]) into q from unnest(string_to_array(xs, ', ')) y cross join lateral string_to_array(y, ' ') w;
  q := pg_temp.read(l, m1, q); if q <> 'same' then v := v || ' again: ' || q; end if;
  if (select count(*) from private.fin_link_reads z where z.link_id = l) <> 1 or not exists (select 1 from private.fin_link_reads z where z.link_id = l and z.changed_at < now() and z.read_at = now()) then v := v || ' two, or a change'; end if;
  if pg_temp.pl(uo, a, null, m1) <> r or pg_temp.counting(a, m1) <> 'none' then v := v || ' counted by itself'; end if;
  j := pg_temp.month(uo, a, l, m1);
  if j ->> 'state' <> 'waiting' or j ->> 'own_pence' <> '290000' or (select string_agg(concat_ws(' ', p ->> 'state', p ->> 'pence', p ->> 'accounts', p ->> 'not_matched', p ->> 'part'), ', ' order by (p ->> 'pence')::bigint) from jsonb_array_elements(j -> 'parts') p)
    is distinct from 'new -60000 2 2 true, new 90000 2 2 false, new 260000 2 2 false' then v := v || ' waiting: ' || j; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('3' || v); end if;

  -- 4 used: split and not split together are the net profit of Xero, and nothing of Taventra Hub's own stays beside them: D3
  v := '';
  r := pg_temp.use(uo, a, l, m1, pg_temp.matches(ms1, house, bras)); if r not like '{%' or r::jsonb ->> 'imported' <> '3' then v := v || ' use: ' || r; end if;
  if pg_temp.counting(a, m1) <> 'Brasserie link 90000, House link 260000, business link part -60000' then v := v || ' counting: ' || pg_temp.counting(a, m1); end if;
  if pg_temp.profit(uo, a, null, m1) <> '290000' or pg_temp.profit(uo, a, house, m1) <> '260000' then v := v || ' profit: ' || pg_temp.profit(uo, a, null, m1) || ' ' || pg_temp.profit(uo, a, house, m1); end if;
  r := pg_temp.pl(uo, a, null, m1); if r not like '%energy 50000%' or r like '%777700%' or r like '%45000%' or r like '%sales_other%' or r like '%energy missing%' then v := v || ' whole: ' || r; end if;
  if pg_temp.month(uo, a, l, m1) ->> 'state' <> 'same' then v := v || ' afterwards: ' || (pg_temp.month(uo, a, l, m1) ->> 'state'); end if;
  r := pg_temp.use(uo, a, l, m1); if r::jsonb ->> 'imported' <> '0' or r::jsonb ->> 'unchanged' <> '3' then v := v || ' twice: ' || r; end if;
  -- everything else that adds up a business does the same
  r := pg_temp.r(uo, format('select count(*) from jsonb_array_elements(public.fin_gross_profit(%L, null, %L) -> ''properties'')', a, m1)); if r <> '3' then v := v || ' gross profit: ' || r; end if;
  if (select sum(z.pence) from private.fin_budget_records(a, null, m1) z where z.line = 'sales_rooms') is distinct from 900000 then v := v || ' budget'; end if;
  if (select count(distinct z.location_id) from private.fin_cash_records(a, (select z1.company_id from private.fin_links z1 where z1.id = l), m1, m1) z) <> 2 then v := v || ' cash'; end if;
  r := pg_temp.r(uo, format('select count(*) from public.fin_accounts_places(%L, %L)', a, m1)); if r <> '3' then v := v || ' places: ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('4' || v); end if;

  -- 5 a read whose parts do not add up, or that can't be understood, keeps no figure; those before it stay, and it can't be used
  v := '';
  r := pg_temp.read(l, m1, xs, 290001); if r <> 'does_not_add_up' then v := v || ' ' || r; end if;
  j := pg_temp.month(uo, a, l, m1); if j ->> 'problem' <> 'does_not_add_up' or j ->> 'difference_pence' <> '-1' or j ->> 'own_pence' <> '290000' then v := v || ' said: ' || j; end if;
  r := pg_temp.use(uo, a, l, m1); if r not like 'ERR 22023 This month could not be read whole%' then v := v || ' used: ' || r; end if;
  r := pg_temp.read(l, m2, xs, 290001); j := pg_temp.month(uo, a, l, m2); if j ->> 'state' <> 'not_read' or j -> 'own_pence' <> 'null' then v := v || ' first time: ' || j; end if;
  perform pg_temp.claim(l);
  for x in select * from (values ('[{"id": "a", "name": "A", "section": "income", "pence": "1.5"}]'::jsonb), ('[{"id": "a", "name": "A", "section": "assets", "pence": "0"}]'), ('[{"id": "a", "name": "A", "section": "income"}]'), ('[{"name": "A", "section": "income", "pence": "0"}]'), ('{}'),
      ('[{"id": "a", "name": "A", "section": "income", "pence": "999999999999999999999999"}]'), ('[{"id": "a", "name": "A", "section": "income", "pence": "0", "option": "opt-h"}, {"id": "a", "name": "A", "section": "income", "pence": "900000000000"}]')) y(bad) loop
    r := pg_temp.svc(format('select public.fin_link_save_read(%L, ''w1'', %L, %L, 0)', l, m2, x.bad)); if r <> 'unreadable' then v := v || ' took ' || x.bad || ': ' || r; end if;
  end loop;
  r := pg_temp.svc(format('select public.fin_link_save_read(%L, ''w1'', %L, null, null, ''unreadable'')', l, m2)); if r <> 'unreadable' then v := v || ' told: ' || r; end if;
  r := pg_temp.svc(format('select public.fin_link_save_read(%L, ''w1'', %L, %L, null)', l, m2, pg_temp.rows(xs))); if r <> 'unreadable' then v := v || ' without its own profit: ' || r; end if;
  perform pg_temp.done(l);
  r := pg_temp.read(l, m1, xs); if r <> 'same' or pg_temp.month(uo, a, l, m1) ->> 'problem' is not null then v := v || ' well again: ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('5' || v); end if;

  -- 6 another name or number in Xero keeps the match: D4. A new name alone is no new figure
  v := '';
  perform pg_temp.claim(l);
  r := pg_temp.svc(format('select public.fin_link_save_read(%L, ''w1'', %L, %L, 290000)', l, m1, replace(pg_temp.rows(xs)::text, '"Pay"', '"Payroll and more"'))); if r <> 'same' then v := v || ' only the name: ' || r; end if;
  r := pg_temp.svc(format('select public.fin_link_save_read(%L, ''w1'', %L, %L, 289000)', l, m1, replace(replace(pg_temp.rows(xs)::text, '"Pay"', '"Payroll and more"'), '640000', '641000'))); if r <> 'changed' then v := v || ' with the amount: ' || r; end if;
  perform pg_temp.done(l);
  j := pg_temp.month(uo, a, l, m1); if (select sum((p ->> 'not_matched')::int) from jsonb_array_elements(j -> 'parts') p) <> 0 then v := v || ' match lost: ' || j; end if;
  r := pg_temp.r(uo, format('select string_agg(concat_ws('' '', x.name, x.line, x.amount_pence), '', '' order by x.amount_pence) from public.fin_link_read_accounts(%L, %L) x where x.line = ''wages''', a, j ->> 'read')); if r <> 'Payroll and more wages -641000, Payroll and more wages -210000' then v := v || ' accounts: ' || r; end if;
  r := pg_temp.use(uo, a, l, m1); if r::jsonb ->> 'imported' <> '1' or pg_temp.profit(uo, a, null, m1) <> '289000' then v := v || ' used: ' || r; end if;
  if (select count(*) from private.fin_imports z where z.organisation_id = a and z.month = m1 and z.replaced_by is not null) <> 1 then v := v || ' earlier version gone'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('6' || v); end if;

  -- 7 an account nobody has matched counts in the total, says so, and the month can't be closed: D5
  v := '';
  r := pg_temp.read(l, m1, xs || ', linen expenses opt-h 7000'); r := pg_temp.use(uo, a, l, m1);
  if pg_temp.profit(uo, a, null, m1) <> '283000' or pg_temp.pl(uo, a, house, m1, 'accounts_not%') <> 'accounts_not_matched 7000' then v := v || ' ' || r || ' ' || pg_temp.pl(uo, a, house, m1); end if;
  r := pg_temp.status(uo, a, house, m1, 'locked'); if r not like 'ERR 22023 This month cannot be closed yet%accounts_not_matched%' then v := v || ' closed: ' || r; end if;
  if pg_temp.pl(un, a, house, m1, 'accounts_not%') <> 'accounts_not_matched hidden' then v := v || ' shown without pay access'; end if;
  r := pg_temp.use(uo, a, l, m1, pg_temp.matches('H linen laundry rooms', house, bras)); if r::jsonb ->> 'matched' <> '1' or r::jsonb ->> 'imported' <> '0' then v := v || ' match alone: ' || r; end if;
  r := pg_temp.status(uo, a, house, m1, 'locked'); if r <> 'ok' then v := v || ' not closed: ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('7' || v); end if;

  -- 8 a closed month is compared and never changed: D2
  v := '';
  r := pg_temp.pl(uo, a, null, m1);
  q := pg_temp.read(l, m1, xs || ', linen expenses opt-h 11500'); if q <> 'changed' then v := v || ' ' || q; end if;
  j := pg_temp.month(uo, a, l, m1); if j ->> 'state' <> 'locked' or (select p ->> 'difference_pence' from jsonb_array_elements(j -> 'parts') p where p ->> 'location' = house::text) <> '-4500' then v := v || ' difference: ' || j; end if;
  q := pg_temp.use(uo, a, l, m1); if q not like 'ERR 22023 House: this month is closed there%' then v := v || ' used: ' || q; end if;
  -- the other places alone would no longer be Xero's total: money that moved between two places would count twice
  q := pg_temp.read(l, m1, replace(xs, 'food income opt-b 300000', 'food income opt-b 310000') || ', linen expenses opt-h 17000'); q := pg_temp.use(uo, a, l, m1); if q not like 'ERR 22023 House: this month%' then v := v || ' the rest used: ' || q; end if;
  if pg_temp.pl(uo, a, null, m1) <> r then v := v || ' changed'; end if;
  -- closed and the same there: the others can change
  q := pg_temp.read(l, m1, replace(xs, 'food income opt-b 300000', 'food income opt-b 310000') || ', linen expenses opt-h 7000'); q := pg_temp.use(uo, a, l, m1); if q not like '{%' or q::jsonb ->> 'imported' <> '1' or pg_temp.profit(uo, a, null, m1) <> '293000' then v := v || ' brasserie: ' || q; end if;
  -- a person without pay access opens nothing by it, and the closed month doesn't say "changed"
  q := pg_temp.r(un, format('select bool_or(x.changed_since_lock) from public.fin_profit_and_loss(%L, %L, %L, %L) x', a, house, m1, m1)); if q <> 'false' then v := v || ' changed since: ' || q; end if;
  -- closed on Taventra Hub's own figures: the difference is from what was closed
  insert into private.fin_months (organisation_id, location_id, month, version, status, rows) values (a, null, m5, 1, 'locked', jsonb_build_array(jsonb_build_object('location_id', null, 'month', m5, 'area', 'shared', 'line', 'energy', 'amount_pence', 45000, 'status', 'ok', 'source', 'regular')));
  q := pg_temp.read(l, m5, xs); j := pg_temp.month(uo, a, l, m5); if (select p ->> 'difference_pence' from jsonb_array_elements(j -> 'parts') p where p ->> 'location' is null) <> '-15000' then v := v || ' own figures: ' || j; end if;
  update private.fin_link_reads z set read_at = now() - interval '9 days' where z.link_id = l and z.month = m5;
  if pg_temp.claim(l)::jsonb #>> '{months,13}' = to_char(m5, 'YYYY-MM') then v := v || ' half closed is asked last'; end if; perform pg_temp.done(l);
  insert into private.fin_months (organisation_id, location_id, month, version, status, rows) select a, y, m5, 1, 'locked', '[]' from unnest(array[house, bras]) y;
  if pg_temp.claim(l)::jsonb #>> '{months,13}' <> to_char(m5, 'YYYY-MM') then v := v || ' closed is not asked last'; end if; perform pg_temp.done(l);
  if v = '' then passed := passed + 1; else fails := fails || ('8' || v); end if;

  -- 9 a spreadsheet and a read for one month never add up: D6
  v := '';
  r := pg_temp.file(uo, a, house, m2, 123400); if r not like '{%' then v := v || ' file: ' || r; end if;
  perform pg_temp.read(l, m2, xs); j := pg_temp.month(uo, a, l, m2); if (select p ->> 'state' || ' ' || (p ->> 'now_source') || ' ' || (p ->> 'now_pence') from jsonb_array_elements(j -> 'parts') p where p ->> 'location' = house::text) <> 'replaces file 123400' then v := v || ' said: ' || j; end if;
  if pg_temp.counting(a, m2) <> 'House file 123400' then v := v || ' by itself: ' || pg_temp.counting(a, m2); end if;
  r := pg_temp.use(uo, a, l, m2); if pg_temp.counting(a, m2) <> 'Brasserie link 90000, House link 260000, business link part -60000' or pg_temp.profit(uo, a, null, m2) <> '290000' then v := v || ' used: ' || r || pg_temp.counting(a, m2); end if;
  -- a spreadsheet of the whole business takes the place of the part, and stands for the properties
  r := pg_temp.file(uo, a, null, m2, 500000); if r not like '{%' or pg_temp.counting(a, m2) <> 'Brasserie link 90000, House link 260000, business file 500000' or pg_temp.profit(uo, a, null, m2) <> '500000' then v := v || ' over it: ' || r || pg_temp.counting(a, m2); end if;
  r := pg_temp.use(uo, a, l, m2); if pg_temp.counting(a, m2) <> 'Brasserie link 90000, House link 260000, business link part -60000' or pg_temp.profit(uo, a, null, m2) <> '290000' then v := v || ' back: ' || r || pg_temp.counting(a, m2); end if;
  r := pg_temp.file(uo, a, bras, m2, 1000); if pg_temp.counting(a, m2) not like 'Brasserie file 1000, House link%' or pg_temp.month(uo, a, l, m2) ->> 'state' <> 'waiting' then v := v || ' one property: ' || pg_temp.counting(a, m2); end if;
  if exists (select 1 from private.fin_imports z where z.organisation_id = a and z.ended_at is null group by z.location_id, z.month having count(*) > 1) then v := v || ' two count'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('9' || v); end if;

  -- 10 without pay access: no month, row, total, count, difference or reason that gives one away: D7
  v := '';
  j := pg_temp.waiting(un, a); if j ->> 'hidden' <> 'true' or j::text ~ 'months|pence|accounts|not_matched|difference|does_not' or j #>> '{links,0,read_at}' is null or j #>> '{links,0,split,name}' <> 'Property' then v := v || ' waiting: ' || j; end if;
  perform pg_temp.read(l, m3, xs, 1); if pg_temp.waiting(un, a) #- '{links,0,read_at}' <> j #- '{links,0,read_at}' then v := v || ' a problem shows: ' || pg_temp.waiting(un, a); end if;
  r := (pg_temp.month(uo, a, l, m2) ->> 'read'); q := pg_temp.month(uo, a, l, m2) ->> 'seen';
  foreach u in array array[un, up, uv, ub] loop
    n := array_position(array[un, up, uv, ub], u);
    r2 := pg_temp.r(u, format('select public.fin_use_read(%L, %L, %L)', a, r, q)); if r2 not like nope then v := v || format(' %s uses: ', n) || r2; end if;
    r2 := pg_temp.r(u, format('select count(*) from public.fin_link_read_accounts(%L, %L)', a, r)); if r2 not like nope then v := v || format(' %s reads accounts: ', n) || r2; end if;
    if u <> un then r2 := pg_temp.r(u, format('select public.fin_link_waiting(%L)', a)); if r2 not like nope then v := v || format(' %s sees: ', n) || r2; end if;
      r2 := pg_temp.r(u, format('select public.fin_link_read_now(%L, %L)', a, l)); if r2 not like nope then v := v || format(' %s reads now: ', n) || r2; end if; end if;
  end loop;
  foreach q in array array[format('public.fin_link_waiting(%L)', a), format('public.fin_use_read(%L, %L, '''')', a, r), format('public.fin_link_read_accounts(%L, %L)', a, r), format('public.fin_link_places(%L)', a), format('public.fin_link_read_now(%L, %L)', a, l)] loop
    r2 := pg_temp.r(uo, 'select count(*) from ' || q, 'aal1'); if r2 not like nope then v := v || ' without two-step ' || q || ': ' || r2; end if;
    r2 := pg_temp.r(null, 'select count(*) from ' || q, 'aal1', 'anon'); if r2 not like nope then v := v || ' anon ' || q || ': ' || r2; end if;
  end loop;
  if pg_temp.pl(un, a, null, m2) ~ 'wages [0-9]' or pg_temp.pl(un, a, null, m2) ~ '640000|210000|850000' then v := v || ' wages: ' || pg_temp.pl(un, a, null, m2); end if;
  r2 := pg_temp.r(un, format('select string_agg(concat_ws('','', x.accounts, x.not_matched, x.total_pence, x.own_pence, x.file_name), '';'') from public.fin_imports(%L, null) x', a)); if r2 ~ '[0-9a-z]' then v := v || ' list of imports: ' || r2; end if;
  -- where it came from is no secret, for one's own places
  r2 := pg_temp.r(un, format('select string_agg(distinct x.source || '' '' || x.status, '', '' order by x.source || '' '' || x.status) from public.fin_imports(%L, %L) x', a, house)); if r2 <> 'file replaced, link counts, link replaced' then v := v || ' sources: ' || r2; end if;
  r2 := pg_temp.r(up, format('select string_agg(concat_ws('' '', x.location_id, x.month, x.provider, x.live), '', '') from public.fin_link_places(%L, %L) x', a, m2)); if r2 <> format('%s %s xero t', house, m2) then v := v || ' places: ' || r2; end if;
  r2 := pg_temp.r(ub, format('select count(*) from public.fin_link_places(%L)', a)); if r2 not like nope then v := v || ' another business: ' || r2; end if;
  r2 := pg_temp.r(ub, format('select public.fin_use_read(%L, %L, '''')', b, r)); if r2 not like 'ERR 22023 Those figures were not found%' then v := v || ' another business uses: ' || r2; end if;
  r2 := pg_temp.r(ub, format('select count(*) from public.fin_link_read_accounts(%L, %L)', b, r)); if r2 <> '0' then v := v || ' another business reads: ' || r2; end if;
  delete from public.organisation_modules where organisation_id = a and module_key = 'finance';
  foreach q in array array[format('public.fin_link_waiting(%L)', a), format('public.fin_use_read(%L, %L, '''')', a, r), format('public.fin_link_read_accounts(%L, %L)', a, r), format('public.fin_link_places(%L)', a), format('public.fin_link_read_now(%L, %L)', a, l)] loop
    r2 := pg_temp.r(uo, 'select count(*) from ' || q); if r2 not like nope then v := v || ' module off ' || q || ': ' || r2; end if;
  end loop;
  insert into public.organisation_modules (organisation_id, module_key) values (a, 'finance');
  if v = '' then passed := passed + 1; else fails := fails || ('10' || v); end if;

  -- 11 a page that is out of date uses nothing
  v := '';
  perform pg_temp.read(l, m3, xs); j := pg_temp.month(uo, a, l, m3); q := format('select public.fin_use_read(%L, %L, %L, %%L)', a, j ->> 'read', j ->> 'seen');
  perform pg_temp.read(l, m3, xs || ', gas expenses - 100'); r := pg_temp.r(uo, format(q, '[]')); if r not like 'ERR 22023 These figures, their matches%' then v := v || ' new figures: ' || r; end if;
  j := pg_temp.month(uo, a, l, m3); q := format('select public.fin_use_read(%L, %L, %L, %%L)', a, j ->> 'read', j ->> 'seen');
  perform pg_temp.use(uo, a, l, m2, pg_temp.matches('- gas energy shared', house, bras)); r := pg_temp.r(uo, format(q, '[]')); if r not like 'ERR 22023 These figures, their matches%' then v := v || ' new matches: ' || r; end if;
  j := pg_temp.month(uo, a, l, m3);
  for x in select * from (values ('[{"location": "x", "key": "k", "line": "rent"}]'), (format('[{"location": "%s", "key": "k", "line": "rent"}]', c1)), ('[{"key": "x-gas", "line": "nonsense"}]'), ('{}'), ('[{"location": null, "key": "x-gas", "line": "tax"}, {"location": null, "key": "x-gas", "line": "rent"}]')) y(bad) loop
    r := pg_temp.r(uo, format('select public.fin_use_read(%L, %L, %L, %L)', a, j ->> 'read', j ->> 'seen', x.bad)); if r not like 'ERR 22023%' then v := v || ' took ' || x.bad || ': ' || r; end if;
  end loop;
  foreach q in array array['{"business": 0}', '{"business": "x"}', '{"nobody": 5}'] loop r := pg_temp.r(uo, format('select public.fin_use_read(%L, %L, %L, ''[]'', %L)', a, j ->> 'read', j ->> 'seen', q)); if r not like 'ERR 22023%' then v := v || ' people ' || q || ': ' || r; end if; end loop;
  if pg_temp.counting(a, m3) <> 'none' then v := v || ' something was used'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('11' || v); end if;

  -- 12 figures that are used by themselves: only when chosen, after a person, for a month that has ended, and never over a spreadsheet, a closed month or what a person took away
  v := '';
  if pg_temp.read(l, m3, xs) <> 'changed' or pg_temp.counting(a, m3) <> 'none' then v := v || ' without being asked'; end if;
  r := pg_temp.r(uo, format('select public.fin_link_options(%L, %L, %L, ''{"use_figures": "open_months"}'')', a, l, (select z.updated_at::text from private.fin_links z where z.id = l))); if r like 'ERR%' then v := v || ' ' || r; end if;
  update private.fin_links set used_at = null where id = l; r := pg_temp.read(l, m3, xs); if r <> 'same' then v := v || ' before a person: ' || r; end if;
  update private.fin_links set used_at = now() where id = l; r := pg_temp.read(l, m3, xs); if r <> 'used' or pg_temp.profit(uo, a, null, m3) <> '290000' then v := v || ' ' || r || pg_temp.profit(uo, a, null, m3); end if;
  r := pg_temp.read(l, m3, xs || ', gas expenses - 100'); if r <> 'used' or pg_temp.profit(uo, a, null, m3) <> '289900' then v := v || ' later: ' || r; end if;
  r := pg_temp.read(l, m3, xs || ', gas expenses - 100'); if r <> 'same' then v := v || ' nothing new: ' || r; end if;
  r := pg_temp.read(l, m0, xs); if r <> 'changed' or pg_temp.counting(a, m0) <> 'none' then v := v || ' this month: ' || r; end if;
  perform pg_temp.file(uo, a, bras, m2, 1000); r := pg_temp.read(l, m2, xs || ', gas expenses - 300'); if r <> 'changed' or pg_temp.counting(a, m2) not like 'Brasserie file 1000%' then v := v || ' over a spreadsheet: ' || r || pg_temp.counting(a, m2); end if;
  perform pg_temp.file(uo, a, null, m4, 42); r := pg_temp.read(l, m4, xs); if pg_temp.counting(a, m4) <> 'business file 42' then v := v || ' over the business''s: ' || r || pg_temp.counting(a, m4); end if;
  r := pg_temp.read(l, m1, xs); if r <> 'changed' or pg_temp.counting(a, m1) not like '%House link 253000%' then v := v || ' closed: ' || r || pg_temp.counting(a, m1); end if;
  select z.id into i from private.fin_imports z where z.organisation_id = a and z.month = m3 and z.location_id = house and z.ended_at is null;
  r := pg_temp.r(up, format('select public.fin_remove_import(%L, %L)', a, i)); if r not like nope then v := v || ' one property takes it away: ' || r; end if;
  r := pg_temp.r(uo, format('select public.fin_remove_import(%L, %L)', a, i)); if r like 'ERR%' or pg_temp.counting(a, m3) <> 'none' then v := v || ' taken away: ' || r || pg_temp.counting(a, m3); end if;
  r := pg_temp.read(l, m3, xs || ', gas expenses - 500'); if r <> 'changed' or pg_temp.counting(a, m3) <> 'none' then v := v || ' back by itself: ' || r || pg_temp.counting(a, m3); end if;
  r := pg_temp.use(uo, a, l, m3); if pg_temp.profit(uo, a, null, m3) <> '289500' then v := v || ' a person again: ' || r; end if;
  if exists (select 1 from public.audit_logs z where z.organisation_id = a and z.entity_type in ('fin_imports', 'fin_link_reads') and z.changes::text ~ '[0-9]{3}|gas|Pay') then v := v || ' amounts in the log'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('12' || v); end if;

  -- 13 the people behind a wage total: told for each place, kept only while nothing that is or could be pay has changed
  v := '';
  update private.fin_links set use_figures = 'ask' where id = l;
  r := pg_temp.use(uo, a, l, m3, '[]', jsonb_build_object(house, 11, 'business', null)); if (select z.people from private.fin_imports z where z.organisation_id = a and z.month = m3 and z.location_id = house and z.ended_at is null) is distinct from 11 then v := v || ' not kept: ' || r; end if;
  perform pg_temp.read(l, m3, replace(xs, 'rooms income opt-h 900000', 'rooms income opt-h 910000')); r := pg_temp.use(uo, a, l, m3); if private.fin_account_people(a, house, m3) is distinct from 11 then v := v || ' lost with sales: ' || r; end if;
  perform pg_temp.read(l, m3, replace(xs, 'pay expenses opt-h 640000', 'pay expenses opt-h 650000')); r := pg_temp.use(uo, a, l, m3); if private.fin_account_people(a, house, m3) is not null then v := v || ' kept with new pay'; end if;
  perform pg_temp.use(uo, a, l, m3, '[]', jsonb_build_object(house, 11)); perform pg_temp.read(l, m3, replace(xs, 'pay expenses opt-h 640000', 'pay expenses opt-h 650000') || ', bonus expenses opt-h 1000'); r := pg_temp.use(uo, a, l, m3); if private.fin_account_people(a, house, m3) is not null then v := v || ' kept with an account nobody knows'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('13' || v); end if;

  -- 14 a month without accounts is missing, never £0, and a corrected month that has none can still be used
  v := '';
  r := pg_temp.read(l, m4, ''); j := pg_temp.month(uo, a, l, m4); if r <> 'empty' or j ->> 'state' <> 'empty' or j -> 'parts' <> '[]' then v := v || ' empty: ' || r || j; end if;
  r := pg_temp.use(uo, a, l, m4); if r not like 'ERR 22023 There are no accounts for this month%' or pg_temp.counting(a, m4) <> 'business file 42' then v := v || ' used: ' || r; end if;
  r := pg_temp.read(l, m3, ''); j := pg_temp.month(uo, a, l, m3); if j ->> 'state' <> 'waiting' or j::text not like '%"ends"%' or j::text not like '%"pence": null%' then v := v || ' corrected: ' || j; end if;
  r := pg_temp.use(uo, a, l, m3); if r not like '{%' or r::jsonb ->> 'ended' <> '3' or pg_temp.counting(a, m3) <> 'none' or pg_temp.pl(uo, a, house, m3, 'sales_rooms') <> 'sales_rooms 777700' then v := v || ' then: ' || r || pg_temp.pl(uo, a, house, m3); end if;
  -- one property without anything in a month that has accounts: its sales are missing, and its takings do not stand in for them
  r := pg_temp.read(l, m3, 'rooms income opt-h 900000, food income opt-b 0, power expenses - 50000'); r := pg_temp.use(uo, a, l, m3);
  if pg_temp.pl(uo, a, bras, m3, 'sales%') <> 'sales_rooms missing' or pg_temp.pl(uo, a, bras, m3) ~ ' 0' or pg_temp.profit(uo, a, null, m3) <> '850000' then v := v || ' brasserie: ' || r || pg_temp.pl(uo, a, bras, m3) || pg_temp.profit(uo, a, null, m3); end if;
  r := pg_temp.status(uo, a, bras, m3, 'locked'); if r not like 'ERR 22023 This month cannot be closed yet%' then v := v || ' closed: ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('14' || v); end if;

  -- 15 another split: what was read goes, what counts stays until a person uses the new figures, and then the old places end
  v := '';
  perform pg_temp.claim(l); r := pg_temp.split(uo, a, l, '{}'); if r like 'ERR%' or exists (select 1 from private.fin_link_reads z where z.link_id = l) or (select z.used_at from private.fin_links z where z.id = l) is not null then v := v || ' ' || r; end if;
  if pg_temp.save(l, m3, 'rooms income - 900000') <> 'gone' then v := v || ' an answer for the old split'; end if;
  if pg_temp.counting(a, m3) not like 'Brasserie link empty, House link 900000, business link part -50000' then v := v || ' at once: ' || pg_temp.counting(a, m3); end if;
  r := pg_temp.read(l, m3, 'rooms income - 1200000, refund income - 0, power expenses - 50000'); if r <> 'changed' then v := v || ' read: ' || r; end if;
  if pg_temp.r(uo, format('select count(*) from public.fin_link_read_accounts(%L, %L)', a, pg_temp.month(uo, a, l, m3) ->> 'read')) <> '3' then v := v || ' an account at 0.00 is in the report'; end if;
  r := pg_temp.use(uo, a, l, m3, pg_temp.matches('- rooms sales_rooms, - refund sales_rooms', house, bras)); if pg_temp.counting(a, m3) <> 'business link 1150000' or pg_temp.profit(uo, a, null, m3) <> '1150000' then v := v || ' whole: ' || r || pg_temp.counting(a, m3); end if;
  -- all at one property: when the company has no other in that month. The business then has accounts too, and nothing in them
  update public.locations set archived_at = m3 - interval '5 days' where id = bras;
  r := pg_temp.split(uo, a, l, jsonb_build_object('location', house)); perform pg_temp.read(l, m3, 'rooms income - 1200000, power expenses - 50000'); r := r || pg_temp.use(uo, a, l, m3);
  update public.locations set archived_at = null where id = bras;
  if pg_temp.counting(a, m3) <> 'House link 1150000, business link part empty' then v := v || ' one property: ' || r || pg_temp.counting(a, m3); end if;
  if v = '' then passed := passed + 1; else fails := fails || ('15' || v); end if;

  -- 16 two companies in one business: each its own, side by side, and neither is the whole business
  v := '';
  perform pg_temp.read(lc1, m1, 'rooms income - 500000'); r := pg_temp.use(uc, c, lc1, m1); if r not like 'ERR 22023 C t% does not belong to Cee One Ltd%' or pg_temp.waiting(uc, c) #>> '{links,0,blocked}' is null then v := v || ' whole business: ' || r; end if;
  r := pg_temp.split(uc, c, lc1, jsonb_build_object('location', c1)); perform pg_temp.read(lc1, m1, 'rooms income - 500000'); r := pg_temp.use(uc, c, lc1, m1); if r not like '{%' then v := v || ' one: ' || r; end if;
  r := pg_temp.split(uc, c, lc2, jsonb_build_object('id', 'cat', 'name', 'Hotel', 'options', jsonb_build_array(jsonb_build_object('id', 'o2', 'name', 'Two', 'location', c2), jsonb_build_object('id', 'o3', 'name', 'Three', 'location', c3))));
  perform pg_temp.read(lc2, m1, 'rooms income o2 300000, rooms income o3 200000, pay expenses - 40000'); r := pg_temp.use(uc, c, lc2, m1, pg_temp.matches('- pay wages shared', null, null), '{"business": 9}');
  if pg_temp.counting(c, m1) <> 'C one link 500000, C three link 200000, C two link 300000, business link part -40000, business link part empty' or pg_temp.profit(uc, c, null, m1) <> '960000' then v := v || ' both: ' || r || pg_temp.counting(c, m1); end if;
  -- the first company gets a part of its own: two parts beside each other, and replacing one leaves the other
  r := pg_temp.split(uc, c, lc1, jsonb_build_object('id', 'cat', 'name', 'Hotel', 'options', jsonb_build_array(jsonb_build_object('id', 'o1', 'name', 'One', 'location', c1))));
  perform pg_temp.read(lc1, m1, 'rooms income o1 500000, power expenses - 7000, pay expenses - 1000'); r := pg_temp.use(uc, c, lc1, m1); if r not like '{%' then v := v || ' second part: ' || r; end if;
  if pg_temp.profit(uc, c, null, m1) <> '952000' or (select count(*) from private.fin_imports z where z.organisation_id = c and z.month = m1 and z.location_id is null and z.ended_at is null) <> 2 then v := v || ' parts: ' || pg_temp.counting(c, m1); end if;
  if private.fin_account_people(c, null, m1) is not null then v := v || ' people of one for both'; end if;
  r := pg_temp.use(uc, c, lc1, m1, '[]', '{"business": 12}'); if private.fin_account_people(c, null, m1) is distinct from 12 then v := v || ' people: ' || r || coalesce(private.fin_account_people(c, null, m1)::text, 'none'); end if;
  if pg_temp.month(uc, c, lc1, m1) ->> 'state' <> 'same' or pg_temp.month(uc, c, lc2, m1) ->> 'state' <> 'same' then v := v || ' compared: ' || pg_temp.month(uc, c, lc2, m1); end if;
  perform pg_temp.read(lc2, m1, 'rooms income o2 300000, rooms income o3 200000, pay expenses - 41000'); r := pg_temp.use(uc, c, lc2, m1); if pg_temp.profit(uc, c, null, m1) <> '951000' then v := v || ' one again: ' || r || pg_temp.counting(c, m1); end if;
  select z.id into i from private.fin_imports z where z.organisation_id = c and z.month = m1 and z.location_id = c2 and z.ended_at is null; perform pg_temp.r(uc, format('select public.fin_remove_import(%L, %L)', c, i));
  if pg_temp.counting(c, m1) <> 'C one link 500000, business link part -8000' then v := v || ' taken away: ' || pg_temp.counting(c, m1); end if;
  -- a file of the business ends both parts
  perform pg_temp.use(uc, c, lc2, m1); r := pg_temp.file(uc, c, null, m1, 5); if r not like '{%' or pg_temp.profit(uc, c, null, m1) <> '5' or pg_temp.counting(c, m1) not like '%business file 5' then v := v || ' file: ' || r || pg_temp.counting(c, m1); end if;
  -- the property goes to the other company
  update private.fin_location_companies set company_id = comp2 where location_id = c1; r := pg_temp.use(uc, c, lc1, m1); if r not like 'ERR 22023 C one no longer belongs to Cee One Ltd%' then v := v || ' moved: ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('16' || v); end if;

  -- 17 a cost that the business was said to hold for a property is asked about beside a spreadsheet, never between two parts of one split
  v := '';
  r := pg_temp.split(uo, a, l, jsonb_build_object('id', 'cat-1', 'name', 'Property', 'options', jsonb_build_array(jsonb_build_object('id', 'opt-h', 'name', 'House', 'location', house), jsonb_build_object('id', 'opt-b', 'name', 'Brasserie', 'location', bras))));
  perform pg_temp.r(uo, format('select public.fin_set_not_used(%L, %L, ''energy'', ''business_wide'')', a, house));
  perform pg_temp.read(l, m3, xs || ', power expenses opt-h 3000'); r := pg_temp.use(uo, a, l, m3, pg_temp.matches('H power energy shared', house, bras));
  if pg_temp.pl(uo, a, house, m3, 'energy') <> 'energy 3000' or pg_temp.profit(uo, a, null, m3) <> '287000' then v := v || r || ' ' || pg_temp.pl(uo, a, house, m3) || pg_temp.profit(uo, a, null, m3); end if;
  if v = '' then passed := passed + 1; else fails := fails || ('17' || v); end if;

  -- 18 a property that closed: nothing is asked of it afterwards, and accounts there are refused with the reason
  v := '';
  update public.locations set archived_at = m2 + interval '10 days' where id = bras;
  perform pg_temp.read(l, m4, 'rooms income opt-h 900000, power expenses - 50000'); j := pg_temp.month(uo, a, l, m4); if jsonb_array_length(j -> 'parts') <> 2 then v := v || ' asked: ' || j; end if;
  perform pg_temp.read(l, m4, xs); r := pg_temp.use(uo, a, l, m4); if r not like 'ERR 22023 Brasserie closed in%' then v := v || ' used: ' || r; end if;
  update public.locations set archived_at = null where id = bras;
  if v = '' then passed := passed + 1; else fails := fails || ('18' || v); end if;

  -- 19 "Read now": every 10 minutes, by who manages Finance, and it says when
  v := '';
  r := pg_temp.r(un, format('select public.fin_link_read_now(%L, %L)', a, l)); if r <> '' then v := v || ' first: ' || r; end if;
  r := pg_temp.r(uo, format('select public.fin_link_read_now(%L, %L)', a, l)); if r not like 'ERR 22023 The accounts were read a moment ago. You can read them again at __:__.' then v := v || ' again: ' || r; end if;
  update private.fin_links set asked_at = now() - interval '10 minutes' where id = l; r := pg_temp.r(uo, format('select public.fin_link_read_now(%L, %L)', a, l)); if r <> '' then v := v || ' later: ' || r; end if;
  r := pg_temp.r(ub, format('select public.fin_link_read_now(%L, %L)', b, l)); if r not like 'ERR 22023 That connection was not found%' then v := v || ' another business: ' || r; end if;
  update private.integration_providers set enabled = false where key = 'xero'; r := pg_temp.r(uc, format('select public.fin_link_read_now(%L, %L)', c, lc1)); if r not like 'ERR 22023 Connecting to Xero is not available yet%' then v := v || ' switched off: ' || r; end if; update private.integration_providers set enabled = true where key = 'xero';
  if v = '' then passed := passed + 1; else fails := fails || ('19' || v); end if;

  -- 20 demos: their own practice works; the one that visitors share shows it and nobody changes it, but the night may read it
  v := '';
  r := pg_temp.read(ld, m1, 'rooms income - 500000, pay expenses - 100000'); r := pg_temp.use(ud, d, ld, m1, pg_temp.matches('- rooms sales_rooms, - pay wages shared', null, null)); if r not like '{%' or pg_temp.profit(ud, d, null, m1) <> '400000' then v := v || ' demo: ' || r; end if;
  r := pg_temp.read(ls, m1, 'rooms income - 500000'); if r <> 'changed' then v := v || ' the night: ' || r; end if;
  if pg_temp.month(us, s, ls, m1) ->> 'state' <> 'waiting' then v := v || ' shown: ' || pg_temp.waiting(us, s); end if;
  foreach r in array array[pg_temp.use(us, s, ls, m1), pg_temp.r(us, format('select public.fin_link_read_now(%L, %L)', s, ls)), pg_temp.split(us, s, ls, '{}')] loop if r not like 'ERR P0001 This example business is shared%' then v := v || ' shared: ' || r; end if; end loop;
  if pg_temp.counting(s, m1) <> 'none' then v := v || ' used there'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('20' || v); end if;

  -- 21 ending the link: the figures stay, what was only read goes, and the page says that nothing updates them: D8
  v := '';
  perform pg_temp.read(l, m4, xs); perform pg_temp.use(uo, a, l, m4); r := pg_temp.pl(uo, a, null, m4) || pg_temp.pl(uo, a, null, m3);
  perform pg_temp.claim(l); q := pg_temp.r(uo, format('select public.fin_link_end(%L, %L)', a, l)); if q like 'ERR%' then v := v || ' ' || q; end if;
  if pg_temp.save(l, m4, xs) <> 'gone' then v := v || ' an answer that came too late'; end if;
  if pg_temp.pl(uo, a, null, m4) || pg_temp.pl(uo, a, null, m3) <> r then v := v || ' figures changed'; end if;
  if exists (select 1 from private.fin_link_reads z where z.link_id = l) then v := v || ' reads stay'; end if;
  q := pg_temp.r(uo, format('select string_agg(distinct x.live::text, '','') from public.fin_link_places(%L) x', a)); if q <> 'false' then v := v || ' still says live: ' || q; end if;
  if pg_temp.claim(l) <> '' or pg_temp.waiting(uo, a) -> 'links' <> '[]' then v := v || ' still there'; end if;
  -- connected again: the same accounts go on, without a second copy
  l2 := pg_temp.link(a, (select z.company_id from private.fin_links z where z.id = l), uo, 'alpha-' || sfx);
  q := pg_temp.r(uo, format('select string_agg(distinct x.live::text, '','') from public.fin_link_places(%L) x', a)); if q <> 'true' then v := v || ' connected again: ' || q; end if;
  perform pg_temp.split(uo, a, l2, jsonb_build_object('id', 'cat-1', 'name', 'Property', 'options', jsonb_build_array(jsonb_build_object('id', 'opt-h', 'name', 'House', 'location', house), jsonb_build_object('id', 'opt-b', 'name', 'Brasserie', 'location', bras))));
  perform pg_temp.read(l2, m4, xs); if pg_temp.month(uo, a, l2, m4) ->> 'state' <> 'same' then v := v || ' compared: ' || pg_temp.month(uo, a, l2, m4); end if;
  perform pg_temp.read(l2, m4, replace(xs, 'bank expenses - 10000', 'bank expenses - 12000')); q := pg_temp.use(uo, a, l2, m4); if pg_temp.profit(uo, a, null, m4) <> '288000' or (select count(*) from private.fin_imports z where z.organisation_id = a and z.month = m4 and z.ended_at is null) <> 3 then v := v || ' used: ' || q || pg_temp.counting(a, m4); end if;
  -- to another organisation of Xero: the old figures are no longer kept up to date
  perform pg_temp.r(uo, format('select public.fin_link_end(%L, %L)', a, l2)); l2 := pg_temp.link(a, (select z.company_id from private.fin_links z where z.id = l), uo, 'other-' || sfx);
  q := pg_temp.r(uo, format('select string_agg(distinct x.live::text, '','') from public.fin_link_places(%L) x', a)); if q <> 'false' then v := v || ' another organisation: ' || q; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('21' || v); end if;

  -- 22 no message names an amount, an account or a key
  v := '';
  perform pg_temp.split(uo, a, l2, '{}'); perform pg_temp.read(l2, m4, 'secretpay expenses - 7654321', 1); perform pg_temp.read(l2, m2, 'secretpay expenses - 7654321'); j := pg_temp.month(uo, a, l2, m2);
  foreach r in array array[pg_temp.use(uo, a, l2, m4), pg_temp.r(uo, format('select public.fin_use_read(%L, %L, ''x'')', a, j ->> 'read')), pg_temp.r(un, format('select public.fin_use_read(%L, %L, ''x'')', a, j ->> 'read')),
      pg_temp.svc(format('select public.fin_link_save_read(%L, ''nobody'', %L, %L, 1)', l2, m2, pg_temp.rows('secretpay expenses - 7654321')))] loop
    if r !~ '^(ERR|gone)' or r ~* '7654|secret' then v := v || ' ' || r; end if;
  end loop;
  if v = '' then passed := passed + 1; else fails := fails || ('22' || v); end if;

  -- 23 a deleted business or person takes along what it should
  v := '';
  delete from public.organisations where id = c; if exists (select 1 from private.fin_link_reads z where z.organisation_id = c) or exists (select 1 from private.fin_link_splits z where z.organisation_id = c) then v := v || ' reads of a deleted business'; end if;
  if (select count(*) from private.fin_link_reads z where z.organisation_id = d) <> 1 then v := v || ' another business lost one'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('23' || v); end if;

  -- 24 nobody reaches the tables, anon nothing, and the function's part is for the service role alone
  v := '';
  foreach q in array array['private.fin_link_reads', 'private.fin_link_splits'] loop
    if not (select relrowsecurity from pg_class where oid = q::regclass) or exists (select 1 from unnest(array['anon', 'authenticated', 'service_role']) g, unnest(array['select', 'insert', 'update', 'delete']) k where has_table_privilege(g, q, k)) then v := v || ' ' || q; end if;
    if not exists (select 1 from pg_trigger t where t.tgrelid = q::regclass and t.tgname = 'aa_shared_demo') then v := v || ' no demo trigger ' || q; end if;
  end loop;
  select string_agg(p.proname, ', ') into r from pg_proc p where p.pronamespace in ('public'::regnamespace, 'private'::regnamespace) and p.proname in ('fin_link_claim', 'fin_link_save_read', 'fin_link_read_done', 'fin_use_read', 'fin_link_waiting', 'fin_link_read_accounts', 'fin_link_places', 'fin_link_split', 'fin_link_read_now',
      'fin_import_run', 'fin_link_apply', 'fin_link_use_alone', 'fin_link_parts', 'fin_link_seen', 'fin_link_blocked', 'fin_import_current', 'fin_accounts_are_part')
    and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute') <> (p.pronamespace = 'public'::regnamespace and p.proname !~ 'claim|save_read|read_done')
      or has_function_privilege('service_role', p.oid, 'execute') <> (p.proname ~ 'claim|save_read|read_done') or not p.prosecdef or p.proconfig::text !~ 'search_path');
  if r is not null then v := v || ' functions: ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('24' || v); end if;

  -- 25 nothing is scheduled by this part, and nothing calls anybody
  select string_agg(z.jobname, ', ') into r from cron.job z where z.command ~ 'fin_link_(claim|save|read|night)|fin-accounts'; if r is null then passed := passed + 1; else fails := fails || ('25 scheduled: ' || r); end if;

  -- 26 14 months of 400 accounts: read and kept in under 2 seconds, and the page opens in under 2
  v := '';
  select jsonb_agg(jsonb_build_object('id', 'x-acc-' || g, 'name', 'Account ' || g, 'section', case when g % 4 = 0 then 'income' else 'expenses' end, 'option', null, 'pence', (1000 + g)::text)) into big from generate_series(1, 400) g;
  select sum(case when g % 4 = 0 then 1 else -1 end * (1000 + g)) into n from generate_series(1, 400) g;
  perform pg_temp.claim(l2); perform set_config('request.jwt.claims', '{"role": "service_role"}', true), set_config('role', 'service_role', true);
  t0 := clock_timestamp();
  for ms in select g::date from generate_series(m0 - interval '13 months', m0, interval '1 month') g loop perform public.fin_link_save_read(l2, 'w1', ms, big, n); end loop;
  r := extract(epoch from clock_timestamp() - t0)::numeric(6, 2)::text; perform set_config('role', 'none', true); if r::numeric > 2 then v := v || ' saved in ' || r || ' s'; end if;
  t0 := clock_timestamp(); j := pg_temp.waiting(uo, a); q := extract(epoch from clock_timestamp() - t0)::numeric(6, 2)::text; if q::numeric > 2 then v := v || ' opened in ' || q || ' s'; end if;
  if jsonb_array_length(j #> '{links,0,months}') <> 14 then v := v || ' months: ' || left(j::text, 300); end if;
  t0 := clock_timestamp(); r2 := pg_temp.use(uo, a, l2, m2); q := q || ' / ' || extract(epoch from clock_timestamp() - t0)::numeric(6, 2); if r2 not like '{%' then v := v || ' used: ' || r2; end if;
  raise notice 'saved in % s, opened / used in % s', r, q;
  if v = '' then passed := passed + 1; else fails := fails || ('26' || v); end if;

  -- 27 the night: the schedule leaves a job with an id of its own; whoever calls the function presents only that id and nothing secret. A wrong, used or old id
  --    does nothing, and many calls make no more work than one
  v := '';
  update private.fin_links set read_on = (now() at time zone 'Europe/London')::date; update private.fin_links set read_on = null, tried_on = null, tries = 0, reading_until = null, read_worker = null, job_id = null, job_at = null where id in (ld, ls);
  select coalesce(max(z.id), 0) into n from net.http_request_queue z;
  if private.fin_link_night() <> 2 then v := v || ' jobs'; end if;
  if private.fin_link_night() <> 0 then v := v || ' a second job while the first waits'; end if;
  select string_agg(z.url || ' ' || z.headers || ' ' || convert_from(z.body, 'UTF8'), ', ' order by z.id) into r from net.http_request_queue z where z.id > n;
  if (select count(*) from net.http_request_queue z where z.id > n) <> 2 or (select count(*) from private.fin_links z where z.job_id is not null and strpos(r, format('{"job": "%s", "action": "nightly"}', z.job_id)) > 0) <> 2 or r ~* 'bearer|key|author' then v := v || ' asked: ' || r; end if;
  select z.job_id into u from private.fin_links z where z.id = ld; select z.job_id into i from private.fin_links z where z.id = ls;
  if pg_temp.job(gen_random_uuid()) <> '' then v := v || ' a wrong id'; end if;
  if pg_temp.svc('select public.fin_link_claim(''w1'')') <> '' or pg_temp.svc('select public.fin_link_claim(''w1'', null, null)') <> '' then v := v || ' no id'; end if;
  r := pg_temp.job(u); if r not like '{%' or r::jsonb ->> 'link' <> ld::text then v := v || ' the id: ' || r; end if;
  foreach r in array array['a', 'b', 'c'] loop if pg_temp.job(u, r) <> '' then v := v || ' used ' || r; end if; end loop;
  perform pg_temp.done(ld, 'busy'); update private.fin_links set reading_until = null where id = ld; if pg_temp.job(u) <> '' then v := v || ' used, and free again'; end if;
  if (select z.tries from private.fin_links z where z.id = ld) <> 1 then v := v || ' calls that count as tries'; end if;
  update private.fin_links set job_at = now() - interval '5 minutes' where id = ls; if pg_temp.job(i) <> '' then v := v || ' old'; end if;
  if private.fin_link_night() <> 2 or pg_temp.job(i) <> '' then v := v || ' an old id after a new one'; end if;
  select z.job_id into i from private.fin_links z where z.id = ls;
  update private.app_settings set value = 'off' where key = 'integrations_enabled'; if pg_temp.job(i) <> '' then v := v || ' switched off since'; end if; if private.fin_link_night() <> 0 then v := v || ' a job while it is off'; end if;
  update private.app_settings set value = 'on' where key = 'integrations_enabled';
  -- a person who reads at this moment keeps the company
  update private.fin_links set job_at = null, job_id = null; perform private.fin_link_night(); select z.job_id into i from private.fin_links z where z.id = ls; perform pg_temp.claim(ls, 'person'); if pg_temp.job(i) <> '' then v := v || ' two readers'; end if; perform pg_temp.done(ls, null, 'person');
  delete from private.app_settings where key = 'functions_base_url'; update private.fin_links set job_at = null, job_id = null, read_on = null, reading_until = null; if private.fin_link_night() <> 0 or exists (select 1 from private.fin_links z where z.job_id is not null) then v := v || ' without an address'; end if;
  foreach r in array array['anon', 'authenticated', 'service_role'] loop if has_function_privilege(r, 'private.fin_link_night()', 'execute') then v := v || ' called by ' || r; end if; end loop;
  if v = '' then passed := passed + 1; else fails := fails || ('27' || v); end if;

  if cardinality(fails) > 0 then raise exception E'FINANCE LINK READS TESTS FAILED (%/27):\n%', passed, array_to_string(fails, E'\n'); end if;
  raise exception 'FINANCE LINK READS TESTS PASSED (%/27)', passed;
end $t$;
