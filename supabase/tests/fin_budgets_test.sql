-- Taventra Hub · Finance 9: yearly budgets.
-- Plan: docs/superpowers/plans/2026-12-26-finance-part-1.md, task 10.
-- Every check runs; the message lists all that fail.
-- Self-rolling-back. success → "FINANCE BUDGETS TESTS PASSED (37/38)". Development database only.
do $t$
declare
  sfx text := substr(md5(random()::text), 1, 8);
  org uuid; org_b uuid; loc uuid; loc2 uuid; loc_b uuid; d_kt uuid; d_rc uuid;
  v text; r text; k text; n bigint; b1 uuid; passed int := 0; fails text[] := '{}';
  uo uuid := gen_random_uuid(); ug uuid := gen_random_uuid(); ud uuid := gen_random_uuid(); ub uuid := gen_random_uuid(); ua uuid := gen_random_uuid(); uw uuid := gen_random_uuid(); uv uuid := gen_random_uuid();
  y int := extract(year from now())::int + 1; y0 date; d1 uuid; d2 uuid; d3 uuid; d4 uuid; d5 uuid; d6 uuid; ds uuid; dc uuid; r_w uuid; r_v uuid; j jsonb; tab oid;
begin
  execute $f$
    create function pg_temp.as_user(p_uid uuid, p_sql text, p_aal text default 'aal2') returns text language plpgsql as $b$
    declare r text;
    begin
      perform set_config('request.jwt.claims',
        json_build_object('sub', p_uid, 'role', 'authenticated', 'aal', p_aal)::text, true);
      begin
        perform set_config('role', 'authenticated', true);
        execute p_sql into r;
        perform set_config('role', 'none', true);
        return coalesce(r, '');
      exception when others then
        perform set_config('role', 'none', true);
        return 'ERR:' || sqlstate || ':' || sqlerrm;
      end;
    end $b$ $f$;

  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select u, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'fin-' || substr(u::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[uo, ug, ud, ub, ua, uw, uv]) u;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;

  perform pg_temp.as_user(uo, format('select id from public.create_organisation(%L, %L, %L, %L)', 'Fin Org A', 'fin-a-' || sfx, '{hotel}', 'Site A'));
  perform pg_temp.as_user(ub, format('select id from public.create_organisation(%L, %L, %L, %L)', 'Fin Org B', 'fin-b-' || sfx, '{hotel}', 'Site B'));
  select id into org from public.organisations where slug = 'fin-a-' || sfx;
  select id into org_b from public.organisations where slug = 'fin-b-' || sfx;
  select id into loc from public.locations where organisation_id = org;
  select id into loc_b from public.locations where organisation_id = org_b;
  insert into public.locations (organisation_id, name) values (org, 'Site Two') returning id into loc2;
  delete from public.departments where organisation_id in (org, org_b);
  insert into public.departments (organisation_id, location_id, name, kind) values (org, loc, 'Fin kitchen', 'kitchen') returning id into d_kt;

  -- People: ug is the general manager of Site A only; ud is a department manager in its kitchen.
  insert into public.memberships (organisation_id, user_id, role_id)
  select org, x.u, r.id from (values (ug, 'general_manager'), (ud, 'department_manager')) x(u, k)
  join public.roles r on r.organisation_id = org and r.key = x.k;
  insert into public.employee_assignments (organisation_id, membership_id, location_id, department_id)
  select org, m.id, loc, case when m.user_id = ud then d_kt end
  from public.memberships m where m.organisation_id = org and m.user_id in (ug, ud);

  execute $f$
    -- A person with a rate (and a date of birth) at a property and department.
    create function pg_temp.person(p_org uuid, p_loc uuid, p_dep uuid, p_type text, p_pence int, p_dob date default null, p_emp text default 'full_time', p_start date default null)
    returns uuid language plpgsql as $b$
    declare u uuid := gen_random_uuid(); m uuid;
    begin
      insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
      values (u, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'finp-' || u || '@example.test', now(), now(), now());
      insert into public.memberships (organisation_id, user_id, role_id)
      select p_org, u, r.id from public.roles r where r.organisation_id = p_org and r.key = 'team_member' returning id into m;
      insert into public.employee_assignments (organisation_id, membership_id, location_id, department_id, is_primary) values (p_org, m, p_loc, p_dep, true);
      insert into public.staff_profiles (membership_id, organisation_id, employment_type, start_date) values (m, p_org, p_emp, p_start)
      on conflict (membership_id) do update set employment_type = excluded.employment_type, start_date = excluded.start_date;
      if p_dob is not null then
        insert into private.staff_personal (membership_id, organisation_id, date_of_birth) values (m, p_org, p_dob)
        on conflict (membership_id) do update set date_of_birth = excluded.date_of_birth;
      end if;
      if p_type is not null then
        insert into private.pay_rates (organisation_id, membership_id, pay_type, amount_pence, effective_from) values (p_org, m, p_type, p_pence, '2024-01-01');
      end if;
      return m;
    end $b$;
    create function pg_temp.js(t text) returns jsonb language sql as $b$ select case when t like 'ERR%' or t = '' then jsonb_build_object('error', t, 'lines', '[]'::jsonb) else t::jsonb end $b$;
    create function pg_temp.id(t text) returns uuid language sql as $b$ select case when t not like 'ERR%' then t::uuid end $b$;
    -- Twelve times the same amount, as a saved line.
    create function pg_temp.months(p bigint) returns jsonb language sql as $b$ select jsonb_agg(p) from generate_series(1, 12) $b$;
    create function pg_temp.budget(p_uid uuid, p_org uuid, p_id uuid, p_aal text default 'aal2') returns text language sql as $b$
      select pg_temp.as_user(p_uid, format('select public.fin_budget(%L, %L)::text', p_org, p_id), p_aal);
    $b$;
    create function pg_temp.start(p_uid uuid, p_org uuid, p jsonb) returns text language sql as $b$
      select pg_temp.as_user(p_uid, format('select public.fin_start_budget(%L, %L)', p_org, p));
    $b$;
    -- Saves one line with the revision it has now.
    create function pg_temp.save(p_uid uuid, p_org uuid, p_id uuid, p_area text, p_line text, p jsonb, p_replace boolean default false) returns text language plpgsql as $b$
    declare v bigint;
    begin
      select max(l.revision) into v from private.fin_budget_lines l where l.budget_id = p_id and l.area = p_area and l.line = p_line;
      return pg_temp.as_user(p_uid, format('select public.fin_save_budget_lines(%L, %L, %L, %L)', p_org, p_id,
        jsonb_build_array(jsonb_build_object('area', p_area, 'line', p_line, 'seen', v) || p), p_replace));
    end $b$;
    -- With the revision it has now, unless another one is given.
    create function pg_temp.move(p_uid uuid, p_org uuid, p_id uuid, p_to text, p_reason text default null, p_confirm boolean default false, p_seen bigint default null) returns text language sql as $b$
      select pg_temp.as_user(p_uid, format('select public.fin_move_budget(%L, %L, %L, %L, %L, %L)', p_org, p_id, p_to, p_reason, p_confirm, coalesce(p_seen, (select b.revision from private.fin_budgets b where b.id = p_id))));
    $b$;
    create function pg_temp.del(p_uid uuid, p_org uuid, p_id uuid) returns text language sql as $b$
      select pg_temp.as_user(p_uid, format('select public.fin_delete_budget(%L, %L, %L)', p_org, p_id, (select b.revision from private.fin_budgets b where b.id = p_id)));
    $b$;
    create function pg_temp.ready(p_uid uuid, p_org uuid, p_id uuid, p_area text, p_ready boolean) returns text language sql as $b$
      select pg_temp.as_user(p_uid, format('select public.fin_ready_budget_part(%L, %L, %L, %L, %L)', p_org, p_id, p_area, p_ready, (select q.revision from private.fin_budget_parts q where q.budget_id = p_id and q.area = p_area)));
    $b$;
    -- A draft becomes the approved budget of its place without anybody, to look at it as one. Undo with pg_temp.draft().
    create function pg_temp.approved(p_id uuid) returns void language sql as $b$ update private.fin_budgets set status = 'approved', approved_at = now() where id = p_id $b$;
    create function pg_temp.draft(p_id uuid) returns void language sql as $b$ update private.fin_budgets set status = 'draft', approved_at = null where id = p_id $b$;
    -- "area line month amount-or-status source" as this person reads it.
    create function pg_temp.seen(p_uid uuid, p_org uuid, p_id uuid, p_line text, p_month int) returns text language plpgsql as $b$
    declare t text := pg_temp.budget(p_uid, p_org, p_id);
    begin
      if t like 'ERR%' then return t; end if;
      return (select coalesce(string_agg((x ->> 'area') || ' ' || coalesce(x ->> 'amount_pence', x ->> 'status') || case when x ->> 'status' = 'hidden' then ' ' || (x ->> 'source') else '' end, ', ' order by x ->> 'area'), 'none')
              from jsonb_array_elements(t::jsonb -> 'lines') x where x ->> 'line' = p_line and extract(month from (x ->> 'month')::date) = p_month);
    end $b$;
    create function pg_temp.assume(p_uid uuid, p_org uuid, p_id uuid, p jsonb) returns text language sql as $b$
      select pg_temp.as_user(p_uid, format('select public.fin_save_budget_assumptions(%L, %L, %L)', p_org, p_id, p || jsonb_build_object('seen', (select b.assumed_at from private.fin_budgets b where b.id = p_id))));
    $b$ $f$;

  insert into public.subscription_entitlements (organisation_id, kind, module_key, source)
  select org, 'module', key, 'manual' from public.modules where status = 'available';
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source) values (org_b, 'module', 'finance', 'manual');
  foreach k in array array['staff', 'rota', 'time_attendance', 'hr_pay', 'finance'] loop
    insert into public.organisation_modules (organisation_id, module_key) values (org, k) on conflict do nothing;
  end loop;
  insert into public.organisation_modules (organisation_id, module_key) values (org_b, 'finance');
  insert into public.departments (organisation_id, location_id, name, kind) values (org, loc, 'Fin desk', 'reception') returning id into d_rc;
  insert into private.fin_department_areas (organisation_id, department_id, area) values (org, d_kt, 'food_drink'), (org, d_rc, 'rooms')
  on conflict (department_id) do update set area = excluded.area;
  y0 := make_date(y, 1, 1);
  perform set_config('request.jwt.claims', '', true);

  -- More people: ua is an admin (approves, cannot see pay); uw sees wage totals at Site A and drafts budgets; uv only views Site A.
  insert into public.roles (organisation_id, name, key) values (org, 'Totals', 'fin_totals_' || sfx) returning id into r_w;
  insert into public.roles (organisation_id, name, key) values (org, 'Viewer', 'fin_viewer_' || sfx) returning id into r_v;
  insert into public.role_permissions (organisation_id, role_id, permission_key)
  select org, r_w, p from unnest(array['finance.view', 'finance.budget', 'finance.wage_totals']) p union all select org, r_v, 'finance.view';
  insert into public.role_permissions (organisation_id, role_id, permission_key)
  select org, r2.id, 'finance.budget' from public.roles r2 where r2.organisation_id = org and r2.key = 'department_manager' on conflict do nothing;
  delete from public.role_permissions rp using public.roles r2 where r2.id = rp.role_id and r2.organisation_id = org and r2.key = 'admin' and rp.permission_key = 'pay.manage';
  insert into public.memberships (organisation_id, user_id, role_id)
  select org, ua, r2.id from public.roles r2 where r2.organisation_id = org and r2.key = 'admin' union all select org, uw, r_w union all select org, uv, r_v;
  insert into public.employee_assignments (organisation_id, membership_id, location_id)
  select org, m.id, loc from public.memberships m where m.organisation_id = org and m.user_id in (uw, uv);
  update public.profiles set full_name = 'Gm Person' where id = ug;

  -- Records, last year and this year, every month: rooms £50,000, food £20,000; £1,800 rent. Six salaried people in the kitchen
  -- (£1,000 a month each) and one in no department (£3,000).
  insert into public.sales_records (organisation_id, location_id, day, stream, source, net_pence)
  select org, loc, make_date(yy, mm, 1), s.s, 'manual', s.p from generate_series(y - 3, y - 1) yy, generate_series(1, 12) mm, (values ('rooms', 5000000), ('food_drink', 2000000)) s(s, p)
  where make_date(yy, mm, 1) <= now()::date;
  perform pg_temp.person(org, loc, d_kt, 'salary', 1200000) from generate_series(1, 6);
  perform pg_temp.person(org, loc, null, 'salary', 3600000);
  perform pg_temp.as_user(uo, format('select public.fin_set_not_used(%L, %L, %L, ''not_used'')', org, loc, x)) from unnest(array['energy', 'business_rates', 'insurance', 'stock_food']) x;
  perform pg_temp.as_user(uo, format('select public.fin_save_regular_cost(%L, %L)', org,
    jsonb_build_object('location_id', loc, 'name', 'Rent', 'line', 'rent', 'net_pence', 180000, 'from_month', make_date(y - 3, 1, 1))));

  -- (Employer costs are missing in months without published rates, so the owner takes that line out before the other checks.)
  -- B1 a budget starts from the year before; months that have not ended come from a year earlier; nothing is blank or £0 by accident
  v := '';
  r := pg_temp.start(uo, org, jsonb_build_object('location_id', loc, 'year', y, 'name', 'Expected', 'from', 'year_before'));
  if r like 'ERR%' then v := v || ' start ' || r; else d1 := r::uuid; end if;
  foreach n in array array[1, 6, 12]::bigint[] loop
    r := pg_temp.seen(uo, org, d1, 'sales_rooms', n::int); if r <> 'rooms 5000000' then v := v || ' rooms ' || n || ' ' || r; end if;
    r := pg_temp.seen(uo, org, d1, 'rent', n::int); if r <> 'shared 180000' then v := v || ' rent ' || n || ' ' || r; end if;
    r := pg_temp.seen(uo, org, d1, 'wages', n::int); if r <> 'food_drink 600000, shared 300000' then v := v || ' wages ' || n || ' ' || r; end if;
  end loop;
  r := pg_temp.seen(uo, org, d1, 'energy', 1); if r <> 'none' then v := v || ' energy not used ' || r; end if;
  if (select count(*) from private.fin_budget_lines l where l.budget_id = d1 and l.amount_pence is null and l.line <> 'employer_costs') <> 0 then v := v || ' gaps ' || (select string_agg(l.area || l.line || l.month, ' ') from private.fin_budget_lines l where l.budget_id = d1 and l.amount_pence is null); end if;
  perform pg_temp.save(uo, org, d1, x, 'employer_costs', '{"remove": true}') from unnest(array['food_drink', 'shared']) x;
  if v = '' then passed := passed + 1; else fails := fails || ('B1' || v); end if;

  -- B2 a general manager who starts from the same records gets the pay hidden: no wage amount anywhere in what they are sent
  v := '';
  r := pg_temp.start(ug, org, jsonb_build_object('location_id', loc, 'year', y, 'name', 'Cautious', 'from', 'year_before'));
  if r like 'ERR%' then v := v || ' start ' || r; else d2 := r::uuid; end if;
  r := pg_temp.seen(ug, org, d2, 'wages', 3); if r <> 'food_drink hidden budget_wages, shared hidden budget_wages' then v := v || ' wages ' || r; end if;
  r := pg_temp.budget(ug, org, d2);
  if r ~ '600000|300000|900000|69000' or r !~ '5000000' then v := v || ' payload;'; end if;
  if (pg_temp.js(r) ->> 'wage_people') is not null or pg_temp.js(r) ->> 'sees_pay' <> 'false' then v := v || ' people;'; end if;
  -- the owner's draft hides the same from them
  r := pg_temp.budget(ug, org, d1); if r ~ '600000|300000|900000' or r like 'ERR%' then v := v || ' the owner''s draft;'; end if;
  perform pg_temp.save(uo, org, d2, x, 'employer_costs', '{"remove": true}') from unnest(array['food_drink', 'shared']) x;
  if v = '' then passed := passed + 1; else fails := fails || ('B2' || v); end if;

  -- B3 a pay rise hides itself, and never lands on wages typed by somebody who cannot see pay
  v := '';
  if pg_temp.assume(ug, org, d2, jsonb_build_object('pay_rise_bp', 400, 'pay_rise_from', y0)) not like 'ERR:42501%' then v := v || ' set without pay access;'; end if;
  r := pg_temp.assume(uo, org, d2, jsonb_build_object('pay_rise_bp', 400, 'pay_rise_from', make_date(y, 4, 1), 'wage_people', 7)); if r <> '' then v := v || ' rise ' || r; end if;
  r := pg_temp.seen(uo, org, d2, 'wages', 3) || '; ' || pg_temp.seen(uo, org, d2, 'wages', 4);
  if r <> 'food_drink 600000, shared 300000; food_drink 624000, shared 312000' then v := v || ' amounts ' || r; end if;
  r := pg_temp.budget(ug, org, d2); if r ~ 'pay_rise|624000|312000' then v := v || ' the rise shows;'; end if;
  r := pg_temp.save(ug, org, d2, 'shared', 'wages', jsonb_build_object('months', pg_temp.months(250000)));
  if r not like 'ERR:22023%' then v := v || ' replaced hidden wages without asking ' || r; end if;
  r := pg_temp.save(ug, org, d2, 'shared', 'wages', jsonb_build_object('months', pg_temp.months(250000)), true); if r <> '' then v := v || ' replace ' || r; end if;
  r := pg_temp.seen(ug, org, d2, 'wages', 4); if r <> 'food_drink hidden budget_wages, shared 250000' then v := v || ' own amount ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('B3' || v); end if;

  -- B4 what one of them typed is not shown to the others without pay access; the owner sees it
  v := '';
  if pg_temp.budget(uw, org, d2) ~ '250000' then v := v || ' to a reader of totals;'; end if;
  r := pg_temp.seen(uw, org, d2, 'wages', 4); if r <> 'food_drink hidden budget_wages, shared hidden budget_wages' then v := v || ' draft ' || r; end if;
  perform pg_temp.approved(d2);
  r := pg_temp.seen(uw, org, d2, 'wages', 4); if r <> 'food_drink hidden budget_wages, shared hidden budget_wages' then v := v || ' approved ' || r; end if;
  -- nor to whoever typed it, once it isn't a draft
  r := pg_temp.seen(ug, org, d2, 'wages', 4); if r <> 'food_drink hidden budget_wages, shared hidden budget_wages' then v := v || ' their own, approved ' || r; end if;
  perform pg_temp.draft(d2);
  r := pg_temp.seen(uo, org, d2, 'wages', 4); if r <> 'food_drink 624000, shared 250000' then v := v || ' owner ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('B4' || v); end if;

  -- B5 no wages of a budget for anybody without pay access, at any status, whoever they are for
  v := '';
  perform pg_temp.assume(uo, org, d1, '{"wage_people": 7}');
  foreach k in array array['draft', 'sent', 'replaced', 'approved'] loop
    update private.fin_budgets b set status = k, approved_at = case when k in ('replaced', 'approved') then now() end where b.id = d1;
    r := pg_temp.seen(uw, org, d1, 'wages', 1); if r <> 'food_drink hidden budget_wages, shared hidden budget_wages' then v := v || ' ' || k || ' ' || r; end if;
  end loop;
  if pg_temp.budget(uw, org, d1) ~ '600000|300000' then v := v || ' parts;'; end if;
  if pg_temp.budget(ug, org, d1) ~ '900000' then v := v || ' the general manager reads the total;'; end if;
  perform pg_temp.draft(d1);
  -- take away all but one: a copy, their own amounts or a line taken out
  r := pg_temp.start(uw, org, jsonb_build_object('location_id', loc, 'year', y, 'name', 'Probe', 'from', 'budget', 'budget_id', d1));
  if r like 'ERR%' then v := v || ' copy ' || r; else d3 := r::uuid; end if;
  r := pg_temp.save(uw, org, d3, 'food_drink', 'wages', '{"remove": true}', true); if r not like 'ERR:22023%' then v := v || ' took a line out ' || r; end if;
  r := pg_temp.save(uw, org, d3, 'food_drink', 'wages', jsonb_build_object('months', pg_temp.months(1)), true); if r <> '' then v := v || ' probe ' || r; end if;
  r := pg_temp.budget(uw, org, d3); if r ~ '300001|300000|900000' then v := v || ' the difference shows;'; end if;
  r := pg_temp.save(uw, org, d3, 'rooms', 'wages', jsonb_build_object('months', pg_temp.months(5))); if r <> '' then v := v || ' new line ' || r; end if;
  r := pg_temp.save(uw, org, d3, 'rooms', 'wages', '{"remove": true}'); if r not like 'ERR:22023%' then v := v || ' own line out ' || r; end if;
  if pg_temp.assume(uw, org, d3, '{"wage_people": 50}') not like 'ERR:42501%' then v := v || ' number of people;'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('B5' || v); end if;
  perform pg_temp.del(uw, org, d3);

  -- B6 the arithmetic, by hand: a leap February, one rounding, rises and shares
  v := '';
  insert into private.fin_budgets (organisation_id, location_id, year_start, name, version, started_from, author) values (org, loc2, '2028-01-01', 'Sums', 1, 'empty', uo) returning id into ds;
  insert into private.fin_budget_lines (budget_id, month, area, line, how, base_pence, share_bp, pay)
  select ds, g, x.a, x.l, x.h, x.b, x.s, x.l = 'wages' from private.fin_budget_months('2028-01-01') g,
    (values ('rooms', 'sales_rooms', 'drivers', null, null), ('food_drink', 'sales_food_drink', 'typed', 1000001, null), ('food_drink', 'stock_food', 'share', null, 2850), ('shared', 'admin', 'typed', 50, null),
            ('shared', 'wages', 'typed', 100001, null), ('shared', 'energy', 'typed', 150, null), ('shared', 'rent', 'typed', 777, null), ('food_drink', 'laundry', 'typed', -50, null)) x(a, l, h, b, s);
  insert into private.fin_budget_drivers (budget_id, month, driver, value) values
    (ds, '2028-02-01', 'rooms_available', 40), (ds, '2028-02-01', 'rooms_sold_bp', 7250), (ds, '2028-02-01', 'room_rate', 9555),
    (ds, '2028-03-01', 'rooms_available', 7), (ds, '2028-03-01', 'rooms_sold_bp', 3333), (ds, '2028-03-01', 'room_rate', 10101),
    (ds, '2028-04-01', 'pay_rise', 400), (ds, '2028-02-01', 'price_rise', 100), (ds, '2028-03-01', 'energy_rise', 100);
  perform private.fin_budget_work_out(ds);
  select string_agg(l.line || ' ' || extract(month from l.month) || ' ' || coalesce(l.amount_pence::text, '-'), ', ' order by l.line, l.month) into r
  from private.fin_budget_lines l where l.budget_id = ds and (l.line, extract(month from l.month)) in (('sales_rooms', 1), ('sales_rooms', 2), ('sales_rooms', 3), ('stock_food', 2), ('admin', 1), ('admin', 2), ('wages', 3), ('wages', 4), ('energy', 2), ('energy', 3), ('rent', 12), ('laundry', 2));
  -- 40 rooms x 29 nights x 72.5% x £95.55; 7 x 31 x 33.33% x £101.01 = £7,305.6594...; 28.5% of £10,000.01
  if r <> 'admin 1 50, admin 2 51, energy 2 150, energy 3 152, laundry 2 -51, rent 12 777, sales_rooms 1 -, sales_rooms 2 8035755, sales_rooms 3 730566, stock_food 2 285000, wages 3 100001, wages 4 104001' then v := v || ' ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('B6' || v); end if;

  -- B7 what drives sales, through the front door; a month without all of them is not filled in, and a share of it neither
  v := '';
  r := pg_temp.save(ug, org, d2, 'food_drink', 'sales_food_drink', jsonb_build_object('how', 'drivers', 'drivers', jsonb_build_object('covers', '[100, null, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1]'::jsonb, 'spend_per_head', pg_temp.months(1850))));
  if r <> '' then v := v || ' save ' || r; end if;
  r := pg_temp.save(ug, org, d2, 'food_drink', 'stock_food', '{"how": "share", "share_bp": 3000}'); if r <> '' then v := v || ' share ' || r; end if;
  r := pg_temp.seen(ug, org, d2, 'sales_food_drink', 1) || ' ' || pg_temp.seen(ug, org, d2, 'sales_food_drink', 2) || ' ' || pg_temp.seen(ug, org, d2, 'sales_food_drink', 3) || ' ' || pg_temp.seen(ug, org, d2, 'stock_food', 1) || ' ' || pg_temp.seen(ug, org, d2, 'stock_food', 2);
  if r <> 'food_drink 185000 food_drink missing food_drink 0 food_drink 55500 food_drink missing' then v := v || ' amounts ' || r; end if;
  r := pg_temp.move(ug, org, d2, 'sent'); if r not like 'ERR:22023%' then v := v || ' sent with a gap ' || r; end if;
  r := pg_temp.save(ug, org, d2, 'food_drink', 'sales_food_drink', jsonb_build_object('months', pg_temp.months(2100000))); if r <> '' then v := v || ' typed again ' || r; end if;
  if exists (select 1 from private.fin_budget_drivers x where x.budget_id = d2 and x.driver = 'covers') then v := v || ' covers stay;'; end if;
  foreach k in array array['{"months": [1, 2]}', '{"months": [1.5, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1]}', '{"months": ["1", 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1]}', '{"months": [1e15, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1]}', '{"how": "share", "share_bp": 10}'] loop
    r := pg_temp.save(ug, org, d2, 'food_drink', 'sales_food_drink', k::jsonb); if r not like 'ERR:22023%' then v := v || ' accepted ' || k; end if;
  end loop;
  if pg_temp.save(ug, org, d2, 'spa', 'sales_rooms', jsonb_build_object('months', pg_temp.months(1))) not like 'ERR:22023%' then v := v || ' rooms in the spa;'; end if;
  if pg_temp.save(ug, org, d2, 'shared', 'memo_waste', jsonb_build_object('months', pg_temp.months(1))) not like 'ERR:22023%' then v := v || ' a memo line;'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('B7' || v); end if;

  -- B8 two people on one line: the second is told
  v := '';
  r := pg_temp.as_user(ug, format('select public.fin_save_budget_lines(%L, %L, %L)', org, d2, jsonb_build_array(jsonb_build_object('area', 'shared', 'line', 'rent', 'seen', 0, 'months', pg_temp.months(1)))));
  if r not like 'ERR:22023:Somebody else%' then v := v || ' old revision ' || r; end if;
  r := pg_temp.as_user(ug, format('select public.fin_save_budget_lines(%L, %L, %L)', org, d2, jsonb_build_array(jsonb_build_object('area', 'shared', 'line', 'rent', 'months', pg_temp.months(1)))));
  if r not like 'ERR:22023:Somebody else%' then v := v || ' no revision ' || r; end if;
  r := pg_temp.seen(ug, org, d2, 'rent', 1); if r <> 'shared 180000' then v := v || ' changed ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('B8' || v); end if;

  -- B9 a department manager: their part only, no other line, no wages, no totals; nothing before they are asked
  v := '';
  if pg_temp.budget(ud, org, d2) not like 'ERR:42501%' then v := v || ' before being asked;'; end if;
  if pg_temp.as_user(ud, format('select public.fin_budget_list(%L)', org)) <> '[]' then v := v || ' list before;'; end if;
  if pg_temp.start(ud, org, jsonb_build_object('location_id', loc, 'year', y, 'name', 'Mine', 'from', 'empty')) not like 'ERR:42501%' then v := v || ' started one;'; end if;
  if pg_temp.as_user(ug, format('select public.fin_ask_budget_part(%L, %L, %L, %L, %L)', org, d2, 'rooms', d_kt, ud)) not like 'ERR:22023%' then v := v || ' asked for another part;'; end if;
  r := pg_temp.as_user(ug, format('select public.fin_ask_budget_part(%L, %L, %L, %L, %L)', org, d2, 'food_drink', d_kt, ud)); if r <> '' then v := v || ' ask ' || r; end if;
  r := pg_temp.budget(ud, org, d2);
  if r like 'ERR%' or r ~ '5000000|180000|624000|600000|250000|purchases|wage_people|pay_rise' then v := v || ' payload ' || left(r, 300); end if;
  if exists (select 1 from jsonb_array_elements(pg_temp.js(r) -> 'lines') q where q ->> 'area' <> 'food_drink') then v := v || ' other parts;'; end if;
  r := pg_temp.seen(ud, org, d2, 'wages', 4); if r <> 'food_drink hidden budget_wages' then v := v || ' wages ' || r; end if;
  r := pg_temp.save(ud, org, d2, 'food_drink', 'laundry', jsonb_build_object('months', pg_temp.months(7000))); if r <> '' then v := v || ' own line ' || r; end if;
  if pg_temp.save(ud, org, d2, 'rooms', 'laundry', jsonb_build_object('months', pg_temp.months(1))) not like 'ERR:42501%' then v := v || ' the rooms;'; end if;
  if pg_temp.save(ud, org, d2, 'shared', 'admin', jsonb_build_object('months', pg_temp.months(1))) not like 'ERR:42501%' then v := v || ' shared costs;'; end if;
  if pg_temp.assume(ud, org, d2, '{"name": "Theirs"}') not like 'ERR:42501%' then v := v || ' the name;'; end if;
  if pg_temp.move(ud, org, d2, 'sent') not like 'ERR:42501%' then v := v || ' sent it;'; end if;
  if pg_temp.budget(ud, org, d1) not like 'ERR:42501%' then v := v || ' another budget;'; end if;
  r := pg_temp.ready(ud, org, d2, 'food_drink', true); if r <> '' then v := v || ' ready ' || r; end if;
  if pg_temp.save(ud, org, d2, 'food_drink', 'laundry', jsonb_build_object('months', pg_temp.months(1))) not like 'ERR:22023%' then v := v || ' changed after ready;'; end if;
  if pg_temp.ready(ud, org, d2, 'rooms', true) not like 'ERR:42501%' then v := v || ' another part ready;'; end if;
  if (select count(*) from public.notifications q where q.organisation_id = org and q.recipient_id = ud and q.kind = 'finance.budget_part' and q.body !~ '[0-9]') <> 1 then v := v || ' told;'; end if;
  -- leaving the department ends it
  update public.employee_assignments a set department_id = d_rc from public.memberships m where m.id = a.membership_id and m.user_id = ud and m.organisation_id = org;
  if pg_temp.budget(ud, org, d2) not like 'ERR:42501%' then v := v || ' after leaving the department;'; end if;
  update public.employee_assignments a set department_id = d_kt from public.memberships m where m.id = a.membership_id and m.user_id = ud and m.organisation_id = org;
  if v = '' then passed := passed + 1; else fails := fails || ('B9' || v); end if;

  -- B10 purchases stay beside the budget
  v := '';
  select count(*) || ' ' || sum(l.amount_pence) into k from private.fin_budget_lines l where l.budget_id = d2;
  r := pg_temp.as_user(ug, format('select public.fin_save_budget_purchase(%L, %L, %L)', org, d2, jsonb_build_object('name', 'Oven', 'month', make_date(y, 5, 1), 'area', 'food_drink', 'amount_pence', 1200000))); if r <> '' then v := v || ' save ' || r; end if;
  select count(*) || ' ' || sum(l.amount_pence) into r from private.fin_budget_lines l where l.budget_id = d2; if r <> k then v := v || ' in the lines;'; end if;
  if pg_temp.as_user(ug, format('select public.fin_save_budget_purchase(%L, %L, %L)', org, d2, jsonb_build_object('name', 'Late', 'month', make_date(y + 1, 1, 1), 'amount_pence', 1))) not like 'ERR:22023%' then v := v || ' another year;'; end if;
  if pg_temp.as_user(ug, format('select public.fin_save_budget_purchase(%L, %L, %L)', org, d2, jsonb_build_object('name', 'Free', 'month', make_date(y, 1, 1)))) not like 'ERR:22023%' then v := v || ' without an amount;'; end if;
  if jsonb_array_length(pg_temp.js(pg_temp.budget(ug, org, d2)) -> 'purchases') <> 1 then v := v || ' list;'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('B10' || v); end if;

  -- B11 sending: who may read a draft, and nobody changes it after
  v := '';
  if pg_temp.budget(uv, org, d2) not like 'ERR:42501%' then v := v || ' a viewer reads a draft;'; end if;
  if pg_temp.move(ug, org, d2, 'approved') not like 'ERR:42501%' then v := v || ' approved without the permission;'; end if;
  if pg_temp.move(uo, org, d2, 'approved') not like 'ERR:22023%' then v := v || ' approved a draft;'; end if;
  r := pg_temp.move(ug, org, d2, 'sent'); if r <> '' then v := v || ' send ' || r; end if;
  if pg_temp.save(ug, org, d2, 'shared', 'rent', jsonb_build_object('months', pg_temp.months(1))) not like 'ERR:22023%' then v := v || ' changed a line;'; end if;
  if pg_temp.save(uo, org, d2, 'shared', 'rent', jsonb_build_object('months', pg_temp.months(1))) not like 'ERR:22023%' then v := v || ' the owner changed a line;'; end if;
  if pg_temp.assume(uo, org, d2, '{"name": "Other"}') not like 'ERR:22023%' then v := v || ' changed the name;'; end if;
  if (select count(*) from public.notifications q where q.organisation_id = org and q.recipient_id in (uo, ua) and q.kind = 'finance.budget_sent') <> 2 then v := v || ' approvers told;'; end if;
  if pg_temp.move(uo, org, d2, 'draft') not like 'ERR:22023%' then v := v || ' returned without a reason;'; end if;
  r := pg_temp.move(uo, org, d2, 'draft', 'Rent goes up in June'); if r <> '' then v := v || ' return ' || r; end if;
  if pg_temp.js(pg_temp.budget(ug, org, d2)) ->> 'returned_reason' <> 'Rent goes up in June' then v := v || ' reason;'; end if;
  r := pg_temp.move(ug, org, d2, 'sent') || pg_temp.move(ug, org, d2, 'draft') || pg_temp.move(ug, org, d2, 'sent'); if r <> '' then v := v || ' taken back ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('B11' || v); end if;

  -- B12 approving: the approver who changed it, or cannot see its wages, confirms, and the record says so
  v := '';
  r := pg_temp.move(ua, org, d2, 'approved'); if r not like 'ERR:22023:Confirm%' then v := v || ' unseen not asked ' || r; end if;
  if pg_temp.js(pg_temp.budget(uo, org, d2)) ->> 'approve' <> 'yes' then v := v || ' owner may;'; end if;
  r := pg_temp.move(uo, org, d2, 'approved'); if r not like 'ERR:22023:Confirm%' then v := v || ' changed not asked ' || r; end if;
  r := pg_temp.move(uo, org, d2, 'approved', null, true); if r <> '' then v := v || ' approve ' || r; end if;
  j := pg_temp.js(pg_temp.budget(ug, org, d2));
  if j ->> 'status' <> 'approved' or j ->> 'approved_alone' <> 'false' or j ->> 'approved_changed' <> 'true' or j ->> 'approved_unseen' <> 'false' then v := v || ' record ' || (j - 'lines' - 'drivers')::text; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('B12' || v); end if;

  -- B13 an approved budget never changes, for anybody
  v := '';
  select md5(string_agg(l::text, '|' order by l.area, l.line, l.month)) into k from private.fin_budget_lines l where l.budget_id = d2;
  if pg_temp.save(uo, org, d2, 'shared', 'rent', jsonb_build_object('months', pg_temp.months(1))) not like 'ERR:22023%' then v := v || ' line;'; end if;
  if pg_temp.assume(uo, org, d2, '{"wage_people": 9}') not like 'ERR:22023%' then v := v || ' people;'; end if;
  if pg_temp.as_user(uo, format('select public.fin_save_budget_purchase(%L, %L, %L)', org, d2, jsonb_build_object('name', 'Late', 'month', y0, 'amount_pence', 1))) not like 'ERR:22023%' then v := v || ' purchase;'; end if;
  if pg_temp.as_user(ug, format('select public.fin_ask_budget_part(%L, %L, %L, %L, %L)', org, d2, 'food_drink', d_kt, ud)) not like 'ERR:22023%' then v := v || ' part;'; end if;
  if pg_temp.ready(ud, org, d2, 'food_drink', false) not like 'ERR:22023%' then v := v || ' ready;'; end if;
  if pg_temp.del(uo, org, d2) not like 'ERR:22023%' then v := v || ' deleted;'; end if;
  if pg_temp.move(uo, org, d2, 'draft', 'Again') not like 'ERR:22023%' then v := v || ' reopened;'; end if;
  select md5(string_agg(l::text, '|' order by l.area, l.line, l.month)) into r from private.fin_budget_lines l where l.budget_id = d2; if r <> k then v := v || ' lines differ;'; end if;
  if pg_temp.budget(uv, org, d2) like 'ERR%' then v := v || ' a viewer cannot read it;'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('B13' || v); end if;

  -- B14 a change is a new version with a reason, and only one is approved
  v := '';
  if pg_temp.start(ug, org, jsonb_build_object('location_id', loc, 'year', y, 'name', 'Expected 2', 'from', 'budget', 'budget_id', d2)) not like 'ERR:22023%' then v := v || ' without a reason;'; end if;
  r := pg_temp.start(ug, org, jsonb_build_object('location_id', loc, 'year', y, 'name', 'Expected 2', 'from', 'budget', 'budget_id', d2, 'reason', 'New rent'));
  if r like 'ERR%' then v := v || ' start ' || r; else d3 := r::uuid; end if;
  if (select b.version from private.fin_budgets b where b.id = d3) <= (select b.version from private.fin_budgets b where b.id = d2) then v := v || ' version;'; end if;
  -- the copy hides the same, and the rise still counts once
  r := pg_temp.seen(uo, org, d3, 'wages', 4) || '; ' || pg_temp.seen(ug, org, d3, 'wages', 4);
  if r <> 'food_drink 624000, shared 250000; food_drink hidden budget_wages, shared 250000' then v := v || ' copy ' || r; end if;
  r := pg_temp.save(ug, org, d3, 'shared', 'rent', jsonb_build_object('months', pg_temp.months(200000))) || pg_temp.move(ug, org, d3, 'sent'); if r <> '' then v := v || ' send ' || r; end if;
  -- the owner had changed the budget that this one is a copy of
  if pg_temp.move(uo, org, d3, 'approved') not like 'ERR:22023:Confirm%' then v := v || ' changed before the copy;'; end if;
  r := pg_temp.move(uo, org, d3, 'approved', null, true); if r <> '' then v := v || ' approve ' || r; end if;
  if pg_temp.js(pg_temp.budget(uo, org, d3)) ->> 'approved_changed' <> 'true' then v := v || ' changed on the record;'; end if;
  select string_agg(b.status, ' ' order by b.version) into r from private.fin_budgets b where b.id in (d2, d3); if r <> 'replaced approved' then v := v || ' ' || r; end if;
  -- another draft that did not say why it replaces the approved one
  r := pg_temp.move(uo, org, d1, 'sent') || pg_temp.move(ua, org, d1, 'approved', null, true); if r not like 'ERR:22023:There is an approved budget%' then v := v || ' second approved ' || r; end if;
  if pg_temp.move(uo, org, d1, 'draft') <> '' then v := v || ' back;'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('B14' || v); end if;

  -- B15 nobody approves their own, unless nobody else can; then the record says so
  v := '';
  perform pg_temp.move(uo, org, d1, 'sent');
  if pg_temp.js(pg_temp.budget(uo, org, d1)) ->> 'approve' <> 'someone_else' then v := v || ' says;'; end if;
  if pg_temp.move(uo, org, d1, 'approved', 'Better', true) not like 'ERR:22023:You made or sent%' then v := v || ' own approved;'; end if;
  update public.memberships m set status = 'suspended' where m.organisation_id = org and m.user_id = ua;
  if pg_temp.js(pg_temp.budget(uo, org, d1)) ->> 'approve' <> 'alone' then v := v || ' alone says;'; end if;
  if pg_temp.move(uo, org, d1, 'approved', 'Better') not like 'ERR:22023:Confirm%' then v := v || ' alone not asked;'; end if;
  r := pg_temp.move(uo, org, d1, 'approved', 'Better', true); if r <> '' then v := v || ' alone ' || r; end if;
  j := pg_temp.js(pg_temp.budget(uo, org, d1)); if j ->> 'approved_alone' <> 'true' or j ->> 'reason' <> 'Better' then v := v || ' record;'; end if;
  update public.memberships m set status = 'active' where m.organisation_id = org and m.user_id = ua;
  -- whoever sends a colleague's draft does not approve it either
  r := pg_temp.start(ug, org, jsonb_build_object('location_id', loc, 'year', y, 'name', 'Sent by the owner', 'from', 'budget', 'budget_id', d1, 'reason', 'Try')); dc := pg_temp.id(r); if r like 'ERR%' then v := v || ' start ' || r; end if;
  perform pg_temp.move(uo, org, dc, 'sent');
  if pg_temp.move(uo, org, dc, 'approved', null, true) not like 'ERR:22023:You made or sent%' then v := v || ' sent and approved;'; end if;
  perform pg_temp.move(uo, org, dc, 'draft');
  if v = '' then passed := passed + 1; else fails := fails || ('B15' || v); end if;

  -- B16 for the profit and loss: the approved budget only, with the same hiding
  v := '';
  k := format('select public.fin_budget_rows(%L, %L, %L, %L)::text', org, loc, y0, make_date(y, 2, 1));
  r := pg_temp.as_user(uo, k); j := pg_temp.js(r);
  if j #>> '{budgets,0,id}' <> d1::text or jsonb_array_length(j -> 'budgets') <> 1 or r !~ '600000' then v := v || ' owner ' || left(r, 200); end if;
  if exists (select 1 from jsonb_array_elements(j -> 'rows') q where (q ->> 'month')::date > make_date(y, 2, 1)) then v := v || ' months;'; end if;
  r := pg_temp.as_user(uv, k); if r like 'ERR%' or r ~ '600000|300000|900000' or r !~ 'hidden' then v := v || ' viewer ' || left(r, 200); end if;
  r := pg_temp.as_user(uw, k); if r ~ '600000|300000|900000' or r !~ 'budget_wages' then v := v || ' totals ' || left(r, 200); end if;
  if pg_temp.as_user(ud, k) not like 'ERR:42501%' then v := v || ' department manager;'; end if;
  r := pg_temp.as_user(uo, format('select public.fin_budget_rows(%L, %L, %L, %L)::text', org, loc2, y0, y0)); if pg_temp.js(r) <> '{"rows": [], "placed": [], "budgets": [], "drivers": []}' then v := v || ' none ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('B16' || v); end if;

  -- B17 the whole business: from the approved budgets of every property, named when one is missing
  v := '';
  k := jsonb_build_object('year', y, 'name', 'Everything', 'from', 'properties');
  if pg_temp.start(ug, org, k::jsonb) not like 'ERR:42501%' then v := v || ' a general manager of one property;'; end if;
  if pg_temp.start(uo, org, k::jsonb) not like 'ERR:22023:%Site Two%' then v := v || ' missing property;'; end if;
  r := pg_temp.start(uo, org, jsonb_build_object('location_id', loc2, 'year', y, 'name', 'Two', 'from', 'empty')); if r like 'ERR%' then v := v || ' empty ' || r; else d4 := r::uuid; end if;
  -- empty is not £0: everything asks to be filled in
  r := pg_temp.seen(uo, org, d4, 'rent', 1) || ', ' || pg_temp.seen(uo, org, d4, 'wages', 1) || ', ' || pg_temp.seen(uo, org, d4, 'sales_rooms', 1); if r <> 'shared missing, shared missing, rooms missing' then v := v || ' empty lines ' || r; end if;
  if pg_temp.move(uo, org, d4, 'sent') not like 'ERR:22023%' then v := v || ' empty sent;'; end if;
  for r, k in select distinct l.area, l.line from private.fin_budget_lines l where l.budget_id = d4 loop
    v := v || pg_temp.save(uo, org, d4, r, k, case when k in ('sales_rooms', 'wages') then jsonb_build_object('months', pg_temp.months(1000)) else '{"remove": true}' end);
  end loop;
  r := pg_temp.move(uo, org, d4, 'sent') || pg_temp.move(ua, org, d4, 'approved', null, true); if r <> '' then v := v || ' approve two ' || r; end if;
  if pg_temp.js(pg_temp.budget(uo, org, d4)) ->> 'approved_unseen' <> 'true' then v := v || ' unseen on the record;'; end if;
  r := pg_temp.start(ua, org, jsonb_build_object('year', y, 'name', 'Everything', 'from', 'properties')); if r like 'ERR%' then v := v || ' start ' || r; else dc := r::uuid; end if;
  if not (select b.from_records from private.fin_budgets b where b.id = dc) or (select b.from_records from private.fin_budgets b where b.id = d4) then v := v || ' what came from the records;'; end if;
  r := pg_temp.seen(uo, org, dc, 'sales_rooms', 1) || ' ' || pg_temp.seen(uo, org, dc, 'wages', 1); if r <> 'rooms 5001000 food_drink 600000, shared 301000' then v := v || ' sums ' || r; end if;
  if pg_temp.budget(ua, org, dc) ~ '600000|301000' then v := v || ' the admin reads pay;'; end if;
  if pg_temp.budget(ug, org, dc) not like 'ERR:42501%' then v := v || ' the general manager reads it;'; end if;
  perform pg_temp.assume(uo, org, dc, '{"wage_people": 12}');
  insert into public.role_permissions (organisation_id, role_id, permission_key) values (org, r_w, 'locations.access_all');
  r := pg_temp.seen(uw, org, dc, 'wages', 1); if r <> 'food_drink hidden budget_wages, shared hidden budget_wages' then v := v || ' total of the business ' || r; end if;
  delete from public.role_permissions rp where rp.role_id = r_w and rp.permission_key = 'locations.access_all';
  if v = '' then passed := passed + 1; else fails := fails || ('B17' || v); end if;

  -- B18 another year from a budget: the same calendar months, at the level after its rises, which are in force by then
  v := '';
  r := pg_temp.start(uo, org, jsonb_build_object('location_id', loc, 'year', y + 1, 'name', 'After', 'from', 'budget', 'budget_id', d3)); if r like 'ERR%' then v := v || ' start ' || r; else dc := r::uuid; end if;
  r := pg_temp.seen(uo, org, dc, 'wages', 3) || '; ' || pg_temp.seen(uo, org, dc, 'wages', 4); if r <> 'food_drink 624000, shared 250000; food_drink 624000, shared 250000' then v := v || ' ' || r; end if;
  if (select min(l.month) from private.fin_budget_lines l where l.budget_id = dc) <> make_date(y + 1, 1, 1) or (select count(distinct l.month) from private.fin_budget_lines l where l.budget_id = dc) <> 12 then v := v || ' months;'; end if;
  if exists (select 1 from private.fin_budget_drivers x where x.budget_id = dc and x.driver like '%rise') then v := v || ' rises;'; end if;
  if pg_temp.start(uo, org, jsonb_build_object('location_id', loc, 'year', y + 9, 'name', 'Far', 'from', 'empty')) not like 'ERR:22023%' then v := v || ' far away;'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('B18' || v); end if;

  -- B19 the business's own year: a budget that starts in April
  v := '';
  update private.fin_settings s set year_start_month = 4 where s.organisation_id = org;
  if not found then insert into private.fin_settings (organisation_id, year_start_month) values (org, 4); end if;
  r := pg_temp.start(uo, org, jsonb_build_object('location_id', loc, 'year', y, 'name', 'April', 'from', 'budget', 'budget_id', d3)); if r like 'ERR%' then v := v || ' start ' || r; else dc := r::uuid; end if;
  select min(l.month) || ' ' || max(l.month) || ' ' || count(distinct l.month) into r from private.fin_budget_lines l where l.budget_id = dc; if r <> y || '-04-01 ' || y + 1 || '-03-01 12' then v := v || ' ' || r; end if;
  r := pg_temp.seen(uo, org, dc, 'wages', 3); if r <> 'food_drink 624000, shared 250000' then v := v || ' the March after the rise ' || r; end if;
  update private.fin_settings s set year_start_month = 1 where s.organisation_id = org;
  if v = '' then passed := passed + 1; else fails := fails || ('B19' || v); end if;

  -- B23 another place starts without a number of people: the one of the whole business would pass the wages of one property on to the Rota
  v := '';
  r := pg_temp.start(uo, org, jsonb_build_object('year', y, 'name', 'Sixty', 'from', 'properties')); if r like 'ERR%' then v := v || ' start ' || r; end if; dc := pg_temp.id(r);
  perform pg_temp.assume(uo, org, dc, '{"wage_people": 60}');
  insert into public.role_permissions (organisation_id, role_id, permission_key) values (org, r_w, 'locations.access_all');
  r := pg_temp.start(uw, org, jsonb_build_object('location_id', loc, 'year', y, 'name', 'Small', 'from', 'budget', 'budget_id', dc, 'reason', 'Look')); if r like 'ERR%' then v := v || ' copy ' || r; end if; d5 := pg_temp.id(r);
  if (select b.wage_people from private.fin_budgets b where b.id = d5) is not null then v := v || ' the number came along;'; end if;
  if pg_temp.assume(uw, org, d5, '{"wage_people": 60}') not like 'ERR:42501%' then v := v || ' typed the number;'; end if;
  perform pg_temp.draft(d1); perform pg_temp.approved(d5);
  r := pg_temp.seen(uw, org, d5, 'wages', 1); if r <> 'food_drink hidden budget_wages, shared hidden budget_wages' then v := v || ' shows ' || r; end if;
  perform pg_temp.draft(d5); perform pg_temp.approved(d1);
  r := pg_temp.start(uw, org, jsonb_build_object('year', y, 'name', 'Same place', 'from', 'budget', 'budget_id', dc)); if (select b.wage_people from private.fin_budgets b where b.id = pg_temp.id(r)) is distinct from 60 then v := v || ' the same place ' || r; end if;
  delete from public.role_permissions rp where rp.role_id = r_w and rp.permission_key = 'locations.access_all';
  if v = '' then passed := passed + 1; else fails := fails || ('B23' || v); end if;

  -- B24 whoever made or changed the figures stays known in every copy, however many people copy it
  v := '';
  r := pg_temp.start(ua, org, jsonb_build_object('location_id', loc, 'year', y + 1, 'name', 'By the admin', 'from', 'empty')); if r like 'ERR%' then v := v || ' start ' || r; end if; d5 := pg_temp.id(r);
  delete from private.fin_budget_lines l where l.budget_id = d5 and l.line <> 'sales_rooms';
  v := v || pg_temp.save(ua, org, d5, 'rooms', 'sales_rooms', jsonb_build_object('months', pg_temp.months(1000)));
  v := v || pg_temp.save(uo, org, d5, 'shared', 'rent', jsonb_build_object('months', pg_temp.months(500)));
  r := pg_temp.start(ug, org, jsonb_build_object('location_id', loc, 'year', y + 1, 'name', 'Copy', 'from', 'budget', 'budget_id', d5)); d6 := pg_temp.id(r);
  r := pg_temp.start(ug, org, jsonb_build_object('location_id', loc, 'year', y + 1, 'name', 'Copy of the copy', 'from', 'budget', 'budget_id', d6)); if r like 'ERR%' then v := v || ' copies ' || r; end if; d6 := pg_temp.id(r);
  r := pg_temp.del(ua, org, d5); if r <> '' then v := v || ' delete ' || r; end if;
  r := pg_temp.move(ug, org, d6, 'sent'); if r <> '' then v := v || ' send ' || r; end if;
  if pg_temp.js(pg_temp.budget(ua, org, d6)) ->> 'approve' <> 'someone_else' then v := v || ' the page offers it;'; end if;
  r := pg_temp.move(ua, org, d6, 'approved', null, true); if r not like 'ERR:22023:You made or sent%' then v := v || ' approved their own figures ' || r; end if;
  if pg_temp.js(pg_temp.budget(uo, org, d6)) ->> 'approver_changed' <> 'true' then v := v || ' changed says;'; end if;
  if pg_temp.move(uo, org, d6, 'approved') not like 'ERR:22023:Confirm%' then v := v || ' changed not asked;'; end if;
  r := pg_temp.move(uo, org, d6, 'approved', null, true); if r <> '' then v := v || ' approve ' || r; end if;
  if (select b.approved_changed from private.fin_budgets b where b.id = d6) is not true then v := v || ' record;'; end if;
  -- everybody who can approve made some of it: then one of them does, on the record
  r := pg_temp.start(ua, org, jsonb_build_object('location_id', loc2, 'year', y, 'name', 'Two again', 'from', 'budget', 'budget_id', d4, 'reason', 'Rent')); d5 := pg_temp.id(r);
  r := pg_temp.start(uo, org, jsonb_build_object('location_id', loc2, 'year', y, 'name', 'Two again', 'from', 'budget', 'budget_id', d5, 'reason', 'Rent')); d5 := pg_temp.id(r);
  r := pg_temp.move(uo, org, d5, 'sent') || pg_temp.move(ua, org, d5, 'approved', null, true); if r <> '' then v := v || ' nobody else ' || r; end if;
  if (select b.approved_alone from private.fin_budgets b where b.id = d5) is not true then v := v || ' alone on the record;'; end if;
  -- the approved budgets of the properties, added up by somebody else
  insert into public.role_permissions (organisation_id, role_id, permission_key) values (org, r_w, 'locations.access_all');
  r := pg_temp.start(uw, org, jsonb_build_object('year', y, 'name', 'Added up', 'from', 'properties')); if r like 'ERR%' then v := v || ' properties ' || r; end if;
  if not (select array[uo, ua, uw] <@ b.authors from private.fin_budgets b where b.id = pg_temp.id(r)) then v := v || ' authors of the properties;'; end if;
  delete from public.role_permissions rp where rp.role_id = r_w and rp.permission_key = 'locations.access_all';
  if v = '' then passed := passed + 1; else fails := fails || ('B24' || v); end if;

  -- B25 a page that has gone stale: nobody approves, returns, sends or deletes other figures than they were shown
  v := '';
  r := pg_temp.start(ug, org, jsonb_build_object('location_id', loc, 'year', y - 1, 'name', 'Stale', 'from', 'empty')); if r like 'ERR%' then v := v || ' start ' || r; end if; d5 := pg_temp.id(r);
  delete from private.fin_budget_lines l where l.budget_id = d5 and l.line <> 'sales_rooms';
  v := v || pg_temp.save(ug, org, d5, 'rooms', 'sales_rooms', jsonb_build_object('months', pg_temp.months(9000000)));
  n := (pg_temp.js(pg_temp.budget(uo, org, d5)) ->> 'revision')::bigint; if n is null then v := v || ' no revision on the page;'; end if;
  v := v || pg_temp.save(ug, org, d5, 'rooms', 'sales_rooms', jsonb_build_object('months', pg_temp.months(8000000)));
  if pg_temp.move(uo, org, d5, 'sent', null, false, n) not like 'ERR:22023:This budget has changed%' then v := v || ' sent;'; end if;
  if pg_temp.as_user(uo, format('select public.fin_delete_budget(%L, %L, %L)', org, d5, n)) not like 'ERR:22023:This budget has changed%' then v := v || ' deleted;'; end if;
  r := pg_temp.move(ug, org, d5, 'sent'); if r <> '' then v := v || ' send ' || r; end if;
  n := (pg_temp.js(pg_temp.budget(uo, org, d5)) ->> 'revision')::bigint;
  v := v || pg_temp.move(ug, org, d5, 'draft') || pg_temp.save(ug, org, d5, 'rooms', 'sales_rooms', jsonb_build_object('months', pg_temp.months(4000000))) || pg_temp.move(ug, org, d5, 'sent');
  r := pg_temp.move(uo, org, d5, 'approved', null, true, n); if r not like 'ERR:22023:This budget has changed%' then v := v || ' approved ' || r; end if;
  r := pg_temp.move(uo, org, d5, 'draft', 'Too high', false, n); if r not like 'ERR:22023:This budget has changed%' then v := v || ' returned ' || r; end if;
  if pg_temp.as_user(uo, format('select public.fin_move_budget(%L, %L, %L)', org, d5, 'approved')) not like 'ERR:22023:This budget has changed%' then v := v || ' without a revision;'; end if;
  r := pg_temp.move(uo, org, d5, 'approved'); if r <> '' then v := v || ' the new one ' || r; end if;
  -- a part that somebody else changed since is not marked ready by the old page
  r := pg_temp.start(ug, org, jsonb_build_object('location_id', loc, 'year', y - 1, 'name', 'Part', 'from', 'budget', 'budget_id', d5, 'reason', 'Part')); d5 := pg_temp.id(r);
  v := v || pg_temp.save(ug, org, d5, 'food_drink', 'laundry', jsonb_build_object('months', pg_temp.months(10))) || pg_temp.as_user(ug, format('select public.fin_ask_budget_part(%L, %L, %L, %L, %L)', org, d5, 'food_drink', d_kt, ud));
  select max(l.revision) into n from private.fin_budget_lines l where l.budget_id = d5 and l.area = 'food_drink';
  v := v || pg_temp.save(ug, org, d5, 'food_drink', 'laundry', jsonb_build_object('months', pg_temp.months(20)));
  if pg_temp.as_user(ud, format('select public.fin_ready_budget_part(%L, %L, %L, true, %L)', org, d5, 'food_drink', n)) not like 'ERR:22023:This budget has changed%' then v := v || ' part ready;'; end if;
  r := pg_temp.ready(ud, org, d5, 'food_drink', true); if r <> '' then v := v || ' ready ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('B25' || v); end if;

  -- B26 the Rota shows a total too: wages that different people typed are not passed on, because one of them could take their own away
  v := '';
  r := pg_temp.start(ug, org, jsonb_build_object('location_id', loc, 'year', y, 'name', 'Mixed', 'from', 'budget', 'budget_id', d1, 'reason', 'Mix')); if r like 'ERR%' then v := v || ' start ' || r; end if; d5 := pg_temp.id(r);
  v := v || pg_temp.save(ug, org, d5, 'food_drink', 'wages', jsonb_build_object('months', pg_temp.months(100)), true) || pg_temp.move(ug, org, d5, 'sent') || pg_temp.move(ua, org, d5, 'approved', null, true);
  k := format('select count(*) from public.fin_budget_to_rota(%L, %L, %%L)', org, d5);
  -- what came from the records is typed by nobody, and never goes
  if pg_temp.as_user(uo, format(k, true)) not like 'ERR:22023:%started from the records%' then v := v || ' from the records ' || pg_temp.as_user(uo, format(k, false)); end if;
  perform set_config('request.jwt.claims', '', true); update private.fin_budget_lines l set typed_by = uo where l.budget_id = d5 and l.typed_by is null; update private.fin_budgets b set from_records = false where b.id = d5;
  if pg_temp.as_user(uo, format(k, false)) not like 'ERR:22023:%typed by different people%' then v := v || ' offered ' || pg_temp.as_user(uo, format(k, false)); end if;
  if pg_temp.as_user(uo, format(k, true)) not like 'ERR:22023:%typed by different people%' or exists (select 1 from public.rota_budgets q where q.organisation_id = org) then v := v || ' accepted;'; end if;
  -- typed again by somebody who can see pay, it can go
  r := pg_temp.start(uo, org, jsonb_build_object('location_id', loc, 'year', y, 'name', 'One hand', 'from', 'budget', 'budget_id', d5, 'reason', 'Mix')); d5 := pg_temp.id(r);
  -- the same amounts sent again are still theirs; taken out and added, they are new
  v := v || pg_temp.save(uo, org, d5, 'food_drink', 'wages', jsonb_build_object('months', pg_temp.months(100)));
  if exists (select 1 from private.fin_budget_lines l where l.budget_id = d5 and l.area = 'food_drink' and l.line = 'wages' and (l.pay or l.typed_by <> ug)) then v := v || ' the same amounts are somebody else''s;'; end if;
  v := v || pg_temp.save(uo, org, d5, 'food_drink', 'wages', '{"remove": true}') || pg_temp.save(uo, org, d5, 'food_drink', 'wages', jsonb_build_object('months', pg_temp.months(100))) || pg_temp.move(uo, org, d5, 'sent') || pg_temp.move(ua, org, d5, 'approved', null, true);
  r := pg_temp.as_user(uo, format('select count(*) from public.fin_budget_to_rota(%L, %L, false)', org, d5)); if r !~ '^5[12]$' then v := v || ' one hand ' || r; end if;
  delete from public.rota_budgets q where q.organisation_id = org;
  if v = '' then passed := passed + 1; else fails := fails || ('B26' || v); end if;

  -- B27 a budget of a place that is not theirs says the same as one that does not exist, whatever its status and whatever is asked
  v := '';
  k := pg_temp.as_user(ug, format('select public.fin_move_budget(%L, %L, %L)', org, gen_random_uuid(), 'draft')); if k not like 'ERR:42501%' then v := v || ' not found ' || k; end if;
  for r in select x from unnest(array['draft', 'sent', 'approved', 'nonsense']) x loop
    if pg_temp.move(ug, org, d4, r) <> k then v := v || ' ' || r || ' ' || pg_temp.move(ug, org, d4, r); end if;
    if pg_temp.move(ug, org, d4, r, 'x', true, 0) <> k then v := v || ' ' || r || ' with a short reason;'; end if;
  end loop;
  if v = '' then passed := passed + 1; else fails := fails || ('B27' || v); end if;

  -- B28 the approved budgets of the properties hold nothing of what the business pays itself: that is a line of its own beside theirs, empty and named until
  -- somebody fills it in. What the properties have stays
  v := '';
  perform pg_temp.as_user(uo, format('select public.fin_set_not_used(%L, %L, %L, %L)', org, q.l, q.x, q.s)) from (values
    (loc, 'insurance', 'business_wide'), (loc2, 'insurance', 'business_wide'), (loc, 'it', 'business_wide'), (loc2, 'marketing', 'both')) q(l, x, s);
  select b.id into d5 from private.fin_budgets b where b.location_id = loc2 and b.year_start = y0 and b.status = 'approved';
  insert into private.fin_budget_lines (budget_id, month, area, line, base_pence, amount_pence) select d5, m, 'shared', x, 700, 700 from private.fin_budget_months(y0) m, unnest(array['it', 'marketing', 'training']) x;
  r := pg_temp.start(uo, org, jsonb_build_object('year', y, 'name', 'Paid by the business', 'from', 'properties')); if r like 'ERR%' then v := v || ' start ' || r; end if; dc := pg_temp.id(r);
  r := pg_temp.seen(uo, org, dc, 'insurance', 5) || '; ' || pg_temp.seen(uo, org, dc, 'it', 5) || '; ' || pg_temp.seen(uo, org, dc, 'marketing', 5);
  if r <> 'business missing; business missing, shared 700; business missing, shared 700' then v := v || ' lines ' || r; end if;
  r := pg_temp.seen(uo, org, dc, 'training', 5); if r <> 'shared 700' then v := v || ' training ' || r; end if;
  r := pg_temp.js(pg_temp.budget(uo, org, dc)) #>> '{notes,to_fill}'; if r is distinct from '["it", "marketing", "insurance"]' then v := v || ' named ' || coalesce(r, 'none'); end if;
  if pg_temp.move(uo, org, dc, 'sent') not like 'ERR:22023:Some lines are not filled in%' then v := v || ' sent;'; end if;
  for r, k in select distinct l.area, l.line from private.fin_budget_lines l where l.budget_id = dc and l.amount_pence is null and l.line <> 'insurance' loop
    v := v || pg_temp.save(uo, org, dc, r, k, jsonb_build_object('months', pg_temp.months(1000)));
  end loop;
  if pg_temp.move(uo, org, dc, 'sent') not like 'ERR:22023:Some lines are not filled in%' then v := v || ' sent without insurance;'; end if;
  v := v || pg_temp.save(uo, org, dc, 'business', 'insurance', jsonb_build_object('months', pg_temp.months(1000))) || pg_temp.move(uo, org, dc, 'sent') || pg_temp.move(uo, org, dc, 'draft');
  if v = '' then passed := passed + 1; else fails := fails || ('B28' || v); end if;

  -- B29 only the whole business has company tax: a copy for one property goes without it, and says so
  v := '';
  v := v || pg_temp.save(uo, org, dc, 'shared', 'tax', jsonb_build_object('months', pg_temp.months(900)));
  r := pg_temp.start(uo, org, jsonb_build_object('location_id', loc, 'year', y, 'name', 'From the whole', 'from', 'budget', 'budget_id', dc, 'reason', 'Look')); if r like 'ERR%' then v := v || ' start ' || r; end if; d5 := pg_temp.id(r);
  r := pg_temp.seen(uo, org, d5, 'tax', 1); if r <> 'none' then v := v || ' tax ' || r; end if;
  r := pg_temp.js(pg_temp.budget(uo, org, d5)) #>> '{notes,left_out}'; if r is distinct from '["it", "marketing", "insurance", "tax"]' then v := v || ' says ' || coalesce(r, 'nothing'); end if;
  if pg_temp.seen(uo, org, d5, 'it', 1) <> 'shared 700' then v := v || ' the rest;'; end if;
  r := pg_temp.start(uo, org, jsonb_build_object('year', y, 'name', 'Whole again', 'from', 'budget', 'budget_id', dc)); d6 := pg_temp.id(r);
  if pg_temp.seen(uo, org, d6, 'tax', 1) <> 'shared 900' or pg_temp.js(pg_temp.budget(uo, org, d6)) #> '{notes,left_out}' is not null then v := v || ' the whole business keeps it;'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('B29' || v); end if;

  -- B30 which months came from an earlier year, for whoever approves; a copy for the same year still has them, one for another year not
  v := '';
  select jsonb_agg(jsonb_build_object('month', m, 'from', (m - interval '2 years')::date) order by m) into j from private.fin_budget_months(y0) m where m - interval '1 year' >= date_trunc('month', private.org_today(org));
  r := pg_temp.start(ug, org, jsonb_build_object('location_id', loc, 'year', y, 'name', 'Months', 'from', 'year_before')); if r like 'ERR%' then v := v || ' start ' || r; end if; d5 := pg_temp.id(r);
  if pg_temp.js(pg_temp.budget(ua, org, d5)) #> '{notes,older}' is distinct from j then v := v || ' months ' || coalesce(pg_temp.js(pg_temp.budget(ua, org, d5)) #>> '{notes,older}', 'none') || ' not ' || coalesce(j::text, 'none'); end if;
  r := pg_temp.start(ug, org, jsonb_build_object('location_id', loc, 'year', y, 'name', 'Months 2', 'from', 'budget', 'budget_id', d5)); if pg_temp.js(pg_temp.budget(ua, org, pg_temp.id(r))) #> '{notes,older}' is distinct from j then v := v || ' the copy;'; end if;
  r := pg_temp.start(ug, org, jsonb_build_object('location_id', loc, 'year', y + 1, 'name', 'Months 3', 'from', 'budget', 'budget_id', d5)); if pg_temp.js(pg_temp.budget(ua, org, pg_temp.id(r))) #> '{notes,older}' is not null then v := v || ' another year;'; end if;
  -- the records of December 2025 stand in for those of a December that has not ended
  if private.fin_budget_older(org, y0, 'two_years_before') is not null then v := v || ' two years before;'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('B30' || v); end if;

  -- B31 rises that start during a year are in force in every month of a later one; a copy for the same year keeps its months
  v := '';
  r := pg_temp.start(uo, org, jsonb_build_object('location_id', loc, 'year', y, 'name', 'Rises', 'from', 'empty')); if r like 'ERR%' then v := v || ' start ' || r; end if; d5 := pg_temp.id(r);
  delete from private.fin_budget_lines l where l.budget_id = d5;
  v := v || pg_temp.save(uo, org, d5, 'rooms', 'sales_rooms', jsonb_build_object('months', pg_temp.months(50000))) || pg_temp.save(uo, org, d5, 'rooms', 'laundry', jsonb_build_object('months', pg_temp.months(10001)))
         || pg_temp.save(uo, org, d5, 'shared', 'energy', jsonb_build_object('months', pg_temp.months(333))) || pg_temp.save(uo, org, d5, 'shared', 'wages', jsonb_build_object('months', pg_temp.months(20050)))
         || pg_temp.save(uo, org, d5, 'rooms', 'commissions', '{"how": "share", "share_bp": 1500}')
         || pg_temp.assume(uo, org, d5, jsonb_build_object('price_rise_bp', 250, 'price_rise_from', make_date(y, 4, 1), 'energy_rise_bp', 700, 'energy_rise_from', make_date(y, 10, 1), 'pay_rise_bp', 300, 'pay_rise_from', make_date(y, 4, 1)));
  r := pg_temp.start(uo, org, jsonb_build_object('location_id', loc, 'year', y + 1, 'name', 'Risen', 'from', 'budget', 'budget_id', d5)); if r like 'ERR%' then v := v || ' copy ' || r; end if; d6 := pg_temp.id(r);
  -- 10,001 x 1.025 = 10,251.025; 333 x 1.07 = 356.31; 20,050 x 1.03 = 20,651.5, a half goes up; 15% of 50,000 stays 7,500
  foreach n in array array[1, 3, 4, 12]::bigint[] loop
    select string_agg(l.line || ' ' || l.amount_pence, ', ' order by l.line) into r from private.fin_budget_lines l where l.budget_id = d6 and l.month = make_date(y + 1, n::int, 1);
    if r <> 'commissions 7500, energy 356, laundry 10251, sales_rooms 50000, wages 20652' then v := v || ' month ' || n || ' ' || r; end if;
  end loop;
  if exists (select 1 from private.fin_budget_drivers x where x.budget_id = d6) then v := v || ' a rise again;'; end if;
  r := pg_temp.js(pg_temp.budget(uo, org, d6)) #>> '{notes,rises}';
  if r::jsonb is distinct from jsonb_build_array(jsonb_build_object('rise', 'energy_rise', 'from', make_date(y, 10, 1)), jsonb_build_object('rise', 'pay_rise', 'from', make_date(y, 4, 1)), jsonb_build_object('rise', 'price_rise', 'from', make_date(y, 4, 1))) then v := v || ' says ' || coalesce(r, 'nothing'); end if;
  r := pg_temp.budget(ug, org, d6); if r like 'ERR%' or r ~ 'pay_rise' or r !~ 'price_rise' then v := v || ' the pay rise is told;'; end if;
  r := pg_temp.start(uo, org, jsonb_build_object('location_id', loc, 'year', y, 'name', 'Same year', 'from', 'budget', 'budget_id', d5)); d6 := pg_temp.id(r);
  select string_agg(l.amount_pence::text, ' ' order by l.month) into r from private.fin_budget_lines l where l.budget_id = d6 and l.line = 'laundry' and extract(month from l.month) in (3, 4); if r <> '10001 10251' then v := v || ' same year ' || r; end if;
  if (select count(*) from private.fin_budget_drivers x where x.budget_id = d6) <> 3 or pg_temp.js(pg_temp.budget(uo, org, d6)) #> '{notes,rises}' is not null then v := v || ' rises of the same year;'; end if;
  -- an earlier year is before the rise
  r := pg_temp.start(uo, org, jsonb_build_object('location_id', loc, 'year', y - 1, 'name', 'Before', 'from', 'budget', 'budget_id', d5)); d6 := pg_temp.id(r);
  select string_agg(distinct l.amount_pence::text, ' ') into r from private.fin_budget_lines l where l.budget_id = d6 and l.line = 'laundry'; if r <> '10001' then v := v || ' an earlier year ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('B31' || v); end if;

  -- B32 the first month of the year changes: for each place and month one approved budget counts, the one approved last
  v := '';
  select b.id into d5 from private.fin_budgets b where b.location_id = loc and b.year_start = y0 and b.status = 'approved';
  update private.fin_budgets b set approved_at = now() - interval '1 day' where b.id = d5;
  update private.fin_settings s set year_start_month = 4 where s.organisation_id = org;
  r := pg_temp.start(uo, org, jsonb_build_object('location_id', loc, 'year', y, 'name', 'From April', 'from', 'budget', 'budget_id', d5)); if r like 'ERR%' then v := v || ' start ' || r; end if; d6 := pg_temp.id(r);
  v := v || pg_temp.move(uo, org, d6, 'sent') || pg_temp.move(ua, org, d6, 'approved', null, true);
  if (select b.status from private.fin_budgets b where b.id = d5) <> 'approved' then v := v || ' the old one is not approved any more;'; end if;
  k := 'select public.fin_budget_rows(%L, %L, %L, %L)::text';
  j := pg_temp.js(pg_temp.as_user(uo, format(k, org, loc, make_date(y, 5, 1), make_date(y, 5, 1))));
  if j #>> '{budgets,0,id}' <> d6::text or jsonb_array_length(j -> 'budgets') <> 1 then v := v || ' May has ' || (j ->> 'budgets'); end if;
  if (select count(*) from jsonb_array_elements(j -> 'rows') q where q ->> 'line' = 'sales_rooms') <> 1 then v := v || ' twice in May;'; end if;
  j := pg_temp.js(pg_temp.as_user(uo, format(k, org, loc, make_date(y, 1, 1), make_date(y, 4, 1))));
  if (select count(*) from jsonb_array_elements(j -> 'rows') q where q ->> 'line' = 'sales_rooms') <> 4 or jsonb_array_length(j -> 'budgets') <> 2 then v := v || ' January to April;'; end if;
  -- both pages say which months each is used for
  foreach dc in array array[d5, d6] loop
    select string_agg(coalesce(q.x ->> 'month', '?') || case when q.x ->> 'id' = d5::text then 'o' else 'n' end, ' ' order by q.x ->> 'month') into r from jsonb_array_elements(pg_temp.js(pg_temp.budget(ug, org, dc)) -> 'used') q(x);
    if r is distinct from (select string_agg(m || case when m < make_date(y, 4, 1) then 'o' else 'n' end, ' ' order by m) from private.fin_budget_months(case when dc = d5 then y0 else make_date(y, 4, 1) end) m) then v := v || ' used ' || coalesce(r, 'nothing'); end if;
  end loop;
  -- no wages for the reader of totals; and only the weeks of the months that a budget counts for go to the Rota
  update private.fin_budgets b set wage_people = 60 where b.id in (d5, d6);
  if pg_temp.seen(uw, org, d5, 'wages', 3) ~ '[0-9]' or pg_temp.seen(uw, org, d5, 'wages', 5) ~ '[0-9]' then v := v || ' totals ' || pg_temp.seen(uw, org, d5, 'wages', 3); end if;
  perform set_config('request.jwt.claims', '', true); update private.fin_budget_lines l set typed_by = uo where l.budget_id = d5 and l.typed_by is null;
  r := pg_temp.as_user(uo, format('select max(q.week_start) + 6 from public.fin_budget_to_rota(%L, %L, false) q', org, d5)); if r like 'ERR%' or r = '' or r::date >= make_date(y, 4, 1) then v := v || ' the rota until ' || r; end if;
  -- approved again later, the other way round
  update private.fin_budgets b set approved_at = now() + interval '1 hour' where b.id = d5;
  j := pg_temp.js(pg_temp.as_user(uo, format(k, org, loc, make_date(y, 5, 1), make_date(y, 5, 1)))); if j #>> '{budgets,0,id}' <> d5::text or jsonb_array_length(j -> 'budgets') <> 1 then v := v || ' the last approved;'; end if;
  -- one budget alone says nothing about months
  update private.fin_budgets b set status = 'replaced' where b.id = d6;
  if pg_temp.js(pg_temp.budget(uo, org, d5)) #> '{used}' <> 'null' then v := v || ' alone;'; end if;
  update private.fin_settings s set year_start_month = 1 where s.organisation_id = org;
  if v = '' then passed := passed + 1; else fails := fails || ('B32' || v); end if;

  -- B33 a cost that the property and the business each pay: nothing of the properties is lost or counted twice, and only the business's part is asked for
  v := '';
  perform pg_temp.as_user(uo, format('select public.fin_set_not_used(%L, %L, %L, %L)', org, loc2, x, 'both')) from unnest(array['laundry', 'wages', 'energy']) x;
  select b.id into d5 from private.fin_budgets b where b.location_id = loc2 and b.year_start = y0 and b.status = 'approved';
  insert into private.fin_budget_lines (budget_id, month, area, line, base_pence, amount_pence, pay, typed_by)
  select d5, m, x.a, x.l, 200000, 200000, x.l = 'wages', uo from private.fin_budget_months(y0) m, (values ('rooms', 'laundry'), ('rooms', 'wages'), ('shared', 'energy')) x(a, l);
  select string_agg(q.line || ' ' || q.pence, ', ' order by q.line) into k from (select l.line, sum(l.amount_pence) as pence from private.fin_budget_lines l join private.fin_budgets b on b.id = l.budget_id
    where b.organisation_id = org and b.location_id is not null and b.year_start = y0 and b.status = 'approved' and l.month = y0 and l.line in ('laundry', 'wages', 'energy') group by l.line) q;
  r := pg_temp.start(uo, org, jsonb_build_object('year', y, 'name', 'Both', 'from', 'properties')); if r like 'ERR%' then v := v || ' start ' || r; end if; dc := pg_temp.id(r);
  select string_agg(q.line || ' ' || q.pence, ', ' order by q.line) into r from (select l.line, sum(l.amount_pence) as pence from private.fin_budget_lines l where l.budget_id = dc and l.month = y0 and l.line in ('laundry', 'wages', 'energy') group by l.line) q;
  if r is distinct from k then v := v || ' the properties have ' || k || ', here ' || coalesce(r, 'nothing'); end if;
  if (select string_agg(distinct l.line, ' ' order by l.line) from private.fin_budget_lines l where l.budget_id = dc and l.amount_pence is null and l.line in ('laundry', 'wages', 'energy') and l.area = 'business') is distinct from 'energy laundry wages'
     or exists (select 1 from private.fin_budget_lines l where l.budget_id = dc and l.amount_pence is null and l.area <> 'business') then v := v || ' asked for;'; end if;
  -- the admin may not see pay: their own part of the wages, and nothing of the properties' in it
  v := v || pg_temp.save(ua, org, dc, 'business', 'wages', jsonb_build_object('months', pg_temp.months(4321)));
  r := pg_temp.seen(ua, org, dc, 'wages', 1); if r !~ 'business 4321' or r !~ 'rooms hidden' then v := v || ' the admin reads ' || r; end if;
  -- the profit and loss gets the business's part as shared, and all of it once
  foreach k in array array['it', 'marketing', 'insurance', 'laundry', 'energy'] loop v := v || pg_temp.save(uo, org, dc, 'business', k, jsonb_build_object('months', pg_temp.months(100))); end loop;
  update private.fin_budgets b set status = 'replaced' where b.location_id is null and b.organisation_id = org and b.status = 'approved'; perform pg_temp.approved(dc);
  select string_agg((q ->> 'area') || ' ' || (q ->> 'amount_pence'), ', ' order by q ->> 'area', (q ->> 'amount_pence')::bigint) into r
  from jsonb_array_elements(pg_temp.js(pg_temp.as_user(uo, format('select public.fin_budget_rows(%L, null, %L, %L)::text', org, y0, y0))) -> 'rows') q where q ->> 'line' = 'laundry' and q ->> 'amount_pence' in ('100', '200000');
  if r is distinct from 'rooms 200000, shared 100' then v := v || ' rows ' || coalesce(r, 'none'); end if;
  perform pg_temp.draft(dc);
  -- only a budget of the whole business has it, and no sales
  if pg_temp.save(uo, org, dc, 'business', 'sales_rooms', jsonb_build_object('months', pg_temp.months(1))) not like 'ERR:22023:That line is not part%' then v := v || ' sales;'; end if;
  r := pg_temp.start(uo, org, jsonb_build_object('location_id', loc, 'year', y, 'name', 'For one', 'from', 'budget', 'budget_id', dc, 'reason', 'Look')); d6 := pg_temp.id(r);
  if exists (select 1 from private.fin_budget_lines l where l.budget_id = d6 and l.area = 'business') then v := v || ' a property has it;'; end if;
  if pg_temp.save(uo, org, d6, 'business', 'it', jsonb_build_object('months', pg_temp.months(1))) not like 'ERR:22023:That line is not part%' then v := v || ' saved at a property;'; end if;
  perform pg_temp.as_user(uo, format('select public.fin_set_not_used(%L, %L, %L, %L)', org, loc2, x, 'used')) from unnest(array['laundry', 'wages', 'energy']) x;
  if v = '' then passed := passed + 1; else fails := fails || ('B33' || v); end if;

  -- B36 the whole business, added up: which part of the business each property's budget has a cost in, without amounts, and pay only for whoever may see it
  v := '';
  perform pg_temp.approved(dc);
  j := pg_temp.js(pg_temp.as_user(uo, format('select public.fin_budget_rows(%L, null, %L, %L)::text', org, y0, y0)));
  select string_agg(distinct format('%s %s %s', b.location_id, l.line, l.area), ', ' order by format('%s %s %s', b.location_id, l.line, l.area)) into k from private.fin_budgets b join private.fin_budget_lines l on l.budget_id = b.id
    join private.fin_lines n on n.key = l.line where b.organisation_id = org and b.location_id is not null and b.status = 'approved' and b.year_start = y0 and l.month = y0 and l.amount_pence <> 0 and n.section in ('stock', 'wages', 'direct');
  select string_agg(format('%s %s %s', x ->> 'location_id', x ->> 'line', x ->> 'area'), ', ' order by format('%s %s %s', x ->> 'location_id', x ->> 'line', x ->> 'area')) into r from jsonb_array_elements(j -> 'placed') x;
  if k is null or k not like '%wages%' or r is distinct from k then v := v || ' placed ' || coalesce(r, 'nothing') || ' not ' || coalesce(k, 'nothing'); end if;
  j := pg_temp.js(pg_temp.as_user(ua, format('select public.fin_budget_rows(%L, null, %L, %L)::text', org, y0, y0)));
  if jsonb_array_length(j -> 'placed') = 0 or (j ->> 'placed') ~ 'wages|employer|agency' then v := v || ' pay without permission ' || (j ->> 'placed'); end if;
  j := pg_temp.js(pg_temp.as_user(uo, format('select public.fin_budget_rows(%L, %L, %L, %L)::text', org, loc2, y0, y0)));
  if j ->> 'placed' <> '[]' then v := v || ' one property;'; end if;
  perform pg_temp.draft(dc);
  if v = '' then passed := passed + 1; else fails := fails || ('B36' || v); end if;

  -- B34 April to March, copied to an earlier January to December, copied to the next one: a rise is never lost on the way, whichever year it falls in
  v := '';
  update private.fin_settings s set year_start_month = 4 where s.organisation_id = org;
  r := pg_temp.start(uo, org, jsonb_build_object('location_id', loc, 'year', y - 1, 'name', 'April year', 'from', 'empty')); if r like 'ERR%' then v := v || ' start ' || r; end if; d5 := pg_temp.id(r);
  delete from private.fin_budget_lines l where l.budget_id = d5;
  v := v || pg_temp.save(uo, org, d5, 'rooms', 'laundry', jsonb_build_object('months', pg_temp.months(10001))) || pg_temp.save(uo, org, d5, 'shared', 'energy', jsonb_build_object('months', pg_temp.months(333)))
         || pg_temp.save(uo, org, d5, 'shared', 'wages', jsonb_build_object('months', pg_temp.months(20050)))
         -- one rise in the calendar year, one after it
         || pg_temp.assume(uo, org, d5, jsonb_build_object('price_rise_bp', 250, 'price_rise_from', make_date(y - 1, 6, 1), 'energy_rise_bp', 700, 'energy_rise_from', make_date(y, 2, 1), 'pay_rise_bp', 300, 'pay_rise_from', make_date(y, 1, 1)));
  update private.fin_settings s set year_start_month = 1 where s.organisation_id = org;
  r := pg_temp.start(uo, org, jsonb_build_object('location_id', loc, 'year', y - 1, 'name', 'Calendar', 'from', 'budget', 'budget_id', d5)); if r like 'ERR%' then v := v || ' first copy ' || r; end if; d6 := pg_temp.id(r);
  select string_agg(q.line || ' ' || q.p, ', ' order by q.line) into r from (select l.line, string_agg(l.amount_pence::text, ' ' order by l.month) filter (where extract(month from l.month) in (1, 5, 6, 12)) as p from private.fin_budget_lines l where l.budget_id = d6 group by l.line) q;
  if r <> 'energy 333 333 333 333, laundry 10001 10001 10251 10251, wages 20050 20050 20050 20050' then v := v || ' first copy ' || r; end if;
  j := pg_temp.js(pg_temp.budget(uo, org, d6));
  if (select string_agg(x ->> 'driver', ' ') from jsonb_array_elements(j -> 'drivers') x) is distinct from 'price_rise' then v := v || ' drivers ' || (j ->> 'drivers'); end if;
  if j #> '{notes,later}' is distinct from jsonb_build_array(jsonb_build_object('rise', 'energy_rise', 'from', make_date(y, 2, 1)), jsonb_build_object('rise', 'pay_rise', 'from', make_date(y, 1, 1))) then v := v || ' later ' || coalesce(j #>> '{notes,later}', 'none'); end if;
  if pg_temp.budget(ug, org, d6) ~ 'pay_rise' then v := v || ' the pay rise is told;'; end if;
  -- changing the name keeps the later ones
  v := v || pg_temp.assume(uo, org, d6, '{"name": "Calendar year", "energy_rise_bp": null, "pay_rise_bp": null}');
  r := pg_temp.start(uo, org, jsonb_build_object('location_id', loc, 'year', y, 'name', 'Next', 'from', 'budget', 'budget_id', d6)); if r like 'ERR%' then v := v || ' second copy ' || r; end if; d6 := pg_temp.id(r);
  select string_agg(q.line || ' ' || q.p, ', ' order by q.line) into r from (select l.line, string_agg(l.amount_pence::text, ' ' order by l.month) filter (where extract(month from l.month) in (1, 2, 3, 12)) as p from private.fin_budget_lines l where l.budget_id = d6 group by l.line) q;
  if r <> 'energy 333 356 356 356, laundry 10251 10251 10251 10251, wages 20652 20652 20652 20652' then v := v || ' second copy ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('B34' || v); end if;

  -- B35 a part is not marked ready from a page that still shows a line that was taken out, or that has other prices
  v := '';
  r := pg_temp.start(uo, org, jsonb_build_object('location_id', loc, 'year', y, 'name', 'Ready', 'from', 'empty')); d5 := pg_temp.id(r);
  v := v || pg_temp.save(uo, org, d5, 'food_drink', 'sales_food_drink', jsonb_build_object('months', pg_temp.months(5000))) || pg_temp.save(uo, org, d5, 'food_drink', 'stock_food', jsonb_build_object('months', pg_temp.months(900)))
         || pg_temp.save(uo, org, d5, 'food_drink', 'laundry', jsonb_build_object('months', pg_temp.months(300)))
         || pg_temp.as_user(uo, format('select public.fin_ask_budget_part(%L, %L, %L, %L, %L)', org, d5, 'food_drink', d_kt, ud));
  k := 'select public.fin_ready_budget_part(%L, %L, %L, true, %L)';
  n := (pg_temp.js(pg_temp.budget(ud, org, d5)) #>> '{part_list,0,revision}')::bigint; if n is null then v := v || ' no revision;'; end if;
  v := v || pg_temp.save(uo, org, d5, 'food_drink', 'stock_food', '{"remove": true}');
  if pg_temp.as_user(ud, format(k, org, d5, 'food_drink', n)) not like 'ERR:22023:This budget has changed%' then v := v || ' after a removal;'; end if;
  n := (pg_temp.js(pg_temp.budget(ud, org, d5)) #>> '{part_list,0,revision}')::bigint;
  -- a change in another part is no reason to refuse
  v := v || pg_temp.save(uo, org, d5, 'shared', 'rent', jsonb_build_object('months', pg_temp.months(5)));
  r := pg_temp.as_user(ud, format(k, org, d5, 'food_drink', n)); if r <> '' then v := v || ' another part ' || r; end if;
  v := v || pg_temp.assume(uo, org, d5, jsonb_build_object('price_rise_bp', 250, 'price_rise_from', make_date(y, 4, 1)));
  if pg_temp.as_user(ud, format(k, org, d5, 'food_drink', n)) not like 'ERR:22023:This budget has changed%' then v := v || ' after a rise;'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('B35' || v); end if;

  -- B20 the Rota: an offer that somebody who can see pay accepts, for enough people, whole weeks that have not started
  v := '';
  r := pg_temp.start(uo, org, jsonb_build_object('location_id', loc, 'year', y, 'name', 'For the rota', 'from', 'budget', 'budget_id', d1, 'reason', 'Days')); dc := pg_temp.id(r); if r like 'ERR%' then v := v || ' start ' || r; end if;
  -- as if nothing in it had come from the records: B38 tests that
  perform set_config('request.jwt.claims', '', true); update private.fin_budgets b set from_records = false where b.id = dc;
  for r, k in select distinct l.area, l.line from private.fin_budget_lines l where l.budget_id = dc and l.line in ('wages', 'employer_costs') loop
    v := v || pg_temp.save(uo, org, dc, r, k, '{"remove": true}');
  end loop;
  -- £1,000 for every day of the month, so £7,000 a week in any month
  v := v || pg_temp.save(uo, org, dc, 'shared', 'wages', jsonb_build_object('months', (select jsonb_agg(100000 * extract(day from g + interval '1 month - 1 day')::int order by g) from private.fin_budget_months(y0) g)));
  k := format('select count(*) || %L || min(x.amount_pence) || %L || max(x.amount_pence) from public.fin_budget_to_rota(%L, %L, %%L, %%L) x', ' ', ' ', org, dc);
  if pg_temp.as_user(uo, format(k, false, false)) not like 'ERR:22023%' then v := v || ' a draft;'; end if;
  v := v || pg_temp.move(uo, org, dc, 'sent') || pg_temp.move(ua, org, dc, 'approved', null, true);
  if pg_temp.as_user(ug, format(k, false, false)) not like 'ERR:42501%' then v := v || ' without pay access;'; end if;
  if pg_temp.as_user(uw, format(k, true, false)) not like 'ERR:42501%' then v := v || ' with wage totals only;'; end if;
  r := pg_temp.as_user(uo, format(k, false, false)); if r !~ '^5[12] 700000 700000$' then v := v || ' weeks ' || r; end if;
  if exists (select 1 from public.rota_budgets q where q.organisation_id = org) then v := v || ' written without accepting;'; end if;
  insert into public.rota_budgets (organisation_id, location_id, week_start, hours_budget, cost_budget_pence) values (org, loc, date_trunc('week', make_date(y, 6, 10))::date, 40, 5), (org, loc, date_trunc('week', make_date(y, 7, 10))::date, 41, null);
  r := pg_temp.as_user(uo, format(k, true, false)); if r like 'ERR%' then v := v || ' accept ' || r; end if;
  select count(*) filter (where q.cost_budget_pence = 700000) || ' ' || count(*) filter (where q.cost_budget_pence = 5) || ' ' || sum(q.hours_budget) into r from public.rota_budgets q where q.organisation_id = org;
  if r !~ '^5[01] 1 81.00$' then v := v || ' kept ' || r; end if;
  perform pg_temp.as_user(uo, format(k, true, true)); if exists (select 1 from public.rota_budgets q where q.organisation_id = org and q.cost_budget_pence = 5) then v := v || ' replace;'; end if;
  update private.fin_budgets b set wage_people = 4 where b.id = dc; if pg_temp.as_user(uo, format(k, true, true)) not like 'ERR:22023%at least 5%' then v := v || ' four people;'; end if;
  update private.fin_budgets b set wage_people = 7 where b.id = dc;
  delete from public.organisation_modules q where q.organisation_id = org and q.module_key = 'rota';
  if pg_temp.as_user(uo, format(k, true, true)) not like 'ERR:22023:Rota is not connected%' then v := v || ' without Rota;'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('B20' || v); end if;

  -- B21 another business, one-step sign-in, somebody signed out, and no way round the functions
  v := '';
  for r in select x from unnest(array[
      format('select public.fin_budget(%L, %L)', org, d1), format('select public.fin_budget_list(%L)', org), format('select public.fin_budget_rows(%L, %L, %L, %L)', org, loc, y0, y0),
      format('select public.fin_start_budget(%L, %L)', org, jsonb_build_object('location_id', loc, 'year', y, 'name', 'Mine', 'from', 'empty')),
      format('select public.fin_save_budget_lines(%L, %L, %L)', org, d1, '[{}]'), format('select public.fin_save_budget_assumptions(%L, %L, %L)', org, d1, '{}'),
      format('select public.fin_save_budget_purchase(%L, %L, %L)', org, d1, '{}'), format('select public.fin_ask_budget_part(%L, %L, %L, %L, %L)', org, d1, 'rooms', d_rc, ud),
      format('select public.fin_ready_budget_part(%L, %L, %L, true)', org, d1, 'rooms'), format('select public.fin_move_budget(%L, %L, %L)', org, d1, 'draft'),
      format('select public.fin_delete_budget(%L, %L)', org, d1), format('select * from public.fin_budget_to_rota(%L, %L, true)', org, d1)]) x loop
    if pg_temp.as_user(ub, r) not like 'ERR:42501%' then v := v || ' other business: ' || left(r, 60); end if;
    if pg_temp.as_user(uo, r, 'aal1') not like 'ERR:42501%' then v := v || ' one step: ' || left(r, 60); end if;
    perform set_config('request.jwt.claims', '{"role": "anon"}', true); perform set_config('role', 'anon', true);
    begin execute r; v := v || ' anon: ' || left(r, 60); exception when insufficient_privilege then null; end;
    perform set_config('role', 'none', true);
  end loop;
  -- their own business with our budget's id
  if pg_temp.budget(ub, org_b, d1) not like 'ERR:42501%' or pg_temp.move(ub, org_b, d1, 'approved', null, true) not like 'ERR:42501%' then v := v || ' id of another business;'; end if;
  if pg_temp.start(ub, org_b, jsonb_build_object('location_id', loc_b, 'year', y, 'name', 'Theirs', 'from', 'budget', 'budget_id', d1)) not like 'ERR:42501%' then v := v || ' started from ours;'; end if;
  if pg_temp.start(ub, org_b, jsonb_build_object('location_id', loc, 'year', y, 'name', 'Theirs', 'from', 'empty')) not like 'ERR:42501%' then v := v || ' at our property;'; end if;
  if pg_temp.start(ug, org, jsonb_build_object('location_id', loc2, 'year', y, 'name', 'Not mine', 'from', 'empty')) not like 'ERR:42501%' or pg_temp.budget(ug, org, d4) not like 'ERR:42501%' then v := v || ' another property;'; end if;
  for tab in select c.oid from pg_class c where c.relnamespace = 'private'::regnamespace and c.relname like 'fin\_budget%' and c.relkind = 'r' loop
    if has_table_privilege('authenticated', tab, 'select, insert, update, delete') or has_table_privilege('anon', tab, 'select') or not (select c.relrowsecurity from pg_class c where c.oid = tab) then v := v || ' table ' || tab::regclass; end if;
  end loop;
  if exists (select 1 from pg_proc p where p.proname like 'fin\_%budget%' and (has_function_privilege('anon', p.oid, 'execute') or (p.pronamespace = 'private'::regnamespace and has_function_privilege('authenticated', p.oid, 'execute')))) then v := v || ' functions;'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('B21' || v); end if;

  -- B22 Finance alone: a business without Rota, Stock or HR & Pay, and no amounts in the audit log or messages
  v := '';
  r := pg_temp.start(ub, org_b, jsonb_build_object('location_id', loc_b, 'year', y, 'name', 'Alone', 'from', 'year_before')); if r like 'ERR%' then v := v || ' start ' || r; else dc := r::uuid; end if;
  r := pg_temp.seen(ub, org_b, dc, 'wages', 1) || ', ' || pg_temp.seen(ub, org_b, dc, 'sales_rooms', 1) || ', ' || pg_temp.seen(ub, org_b, dc, 'rent', 1);
  if r <> 'shared missing, rooms missing, shared missing' then v := v || ' ' || r; end if;
  if exists (select 1 from private.fin_budget_lines l where l.budget_id = dc and l.amount_pence is not null) then v := v || ' an amount from nothing;'; end if;
  if not exists (select 1 from public.audit_logs a where a.organisation_id = org and a.entity_type = 'fin_budgets' and a.changes::text like '%approved_alone%') then v := v || ' audit;'; end if;
  if exists (select 1 from public.audit_logs a where a.organisation_id in (org, org_b) and a.entity_type in ('fin_budgets', 'rota_budgets') and a.changes::text ~ '[0-9]') then v := v || ' amounts in the audit log;'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('B22' || v); end if;

  -- B37 budgeted costs that nobody entered: by place, and for the business where nobody can say which place
  v := '';
  perform set_config('request.jwt.claims', '', true);
  delete from private.fin_budgets where organisation_id = org; delete from private.fin_not_used where organisation_id = org; delete from private.fin_sources where organisation_id = org;
  insert into private.fin_budgets (organisation_id, location_id, year_start, name, version, started_from, status, approved_at, wage_people, author, authors)
  select org, l, '2025-01-01', 'Shown', 1, 'empty', 'approved', now(), 11, uo, array[uo] from unnest(array[loc, null]) l;
  insert into private.fin_budget_lines (budget_id, month, area, line, base_pence, amount_pence, pay, typed_by)
  select b.id, '2025-03-01', x.a, x.l, x.p, x.p, x.l in ('wages', 'agency'), uo from private.fin_budgets b join (values (true, 'shared', 'marketing', 500), (true, 'shared', 'laundry', 0), (true, 'shared', 'rent', 100), (true, 'rooms', 'agency', 70), (true, 'food_drink', 'sales_food_drink', 9),
      (false, 'business', 'insurance', 40), (false, 'shared', 'marketing', 500), (false, 'shared', 'cleaning', 5)) x(own, a, l, p) on x.own = (b.location_id is not null) where b.organisation_id = org;
  k := 'select coalesce(string_agg(concat_ws(%L, case when x.anywhere then %L when x.location_id is null then %L else %L end, x.line), %L order by x.anywhere, x.location_id nulls first, x.line), %L) from public.fin_unentered(%L, %L, %L, %L) x';
  perform private.fin_ensure(org, null, '2025-03-01', '2025-03-01', null);
  r := pg_temp.as_user(uo, format(k, ' ', 'any', 'business', 'place', ', ', 'none', org, loc, '2025-03-01', '2025-03-01')); if r <> 'place agency, place marketing' then v := v || ' one property: ' || r; end if;
  r := pg_temp.as_user(ug, format(k, ' ', 'any', 'business', 'place', ', ', 'none', org, loc, '2025-03-01', '2025-03-01')); if r <> 'place marketing' then v := v || ' without pay access: ' || r; end if;
  r := pg_temp.as_user(uo, format(k, ' ', 'any', 'business', 'place', ', ', 'none', org, null, '2025-03-01', '2025-04-01')); if r <> 'business insurance, place agency, place marketing, any cleaning' then v := v || ' the business: ' || r; end if;
  -- said, entered elsewhere, not used, no source, from the accounts
  r := pg_temp.as_user(uo, format('select public.fin_set_nothing_spent(%L, %L, %L, %L)', org, loc, 'marketing', '2025-03-01')) || pg_temp.as_user(uo, format('select public.fin_set_nothing_spent(%L, null, %L, %L)', org, 'insurance', '2025-03-01')); if r <> '' then v := v || ' say ' || r; end if;
  insert into private.fin_not_used (organisation_id, location_id, line, from_month, state) select org, l, 'cleaning', '2025-01-01', 'not_used' from unnest(array[loc, loc2]) l;
  insert into private.fin_sources (organisation_id, location_id, figure, owner) values (org, loc, 'agency', 'none');
  perform private.fin_work_out_month(org, loc, '2025-03-01'); perform private.fin_work_out_month(org, null, '2025-03-01');
  r := pg_temp.as_user(uo, format(k, ' ', 'any', 'business', 'place', ', ', 'none', org, null, '2025-03-01', '2025-03-01')); if r <> 'none' then v := v || ' all said: ' || r; end if;
  delete from private.fin_nothing_spent where organisation_id = org; delete from private.fin_not_used where organisation_id = org; delete from private.fin_sources where organisation_id = org;
  perform private.fin_work_out_month(org, loc, '2025-03-01'); perform private.fin_work_out_month(org, null, '2025-03-01');
  r := pg_temp.as_user(uo, format('select public.fin_save_bill(%L, %L)', org, jsonb_build_object('location_id', loc2, 'supplier_name', 'Mops', 'bill_date', '2025-03-05', 'line', 'cleaning', 'area', 'shared', 'net_pence', 5))); if r like 'ERR%' then v := v || ' bill ' || r; end if;
  perform private.fin_work_out_month(org, loc2, '2025-03-01');
  r := pg_temp.as_user(uo, format(k, ' ', 'any', 'business', 'place', ', ', 'none', org, null, '2025-03-01', '2025-03-01')); if r <> 'business insurance, place agency, place marketing' then v := v || ' entered at the other: ' || r; end if;
  r := pg_temp.as_user(uo, format('select public.fin_import(p_org => %L, p_location => %L, p_file_name => %L, p_accounts => %L, p_matches => %L, p_seen => %L)', org, loc, 'accounts.xlsx',
    '[{"key": "1", "code": "1", "name": "Rent", "amounts": {"2025-03-01": -63}}]', '[{"key": "1", "line": "rent", "area": "shared"}]', private.fin_import_seen(org, loc))); if r like 'ERR%' then v := v || ' accounts ' || r; end if;
  perform private.fin_work_out_month(org, loc, '2025-03-01');
  r := pg_temp.as_user(uo, format(k, ' ', 'any', 'business', 'place', ', ', 'none', org, loc, '2025-03-01', '2025-03-01')); if r <> 'none' then v := v || ' accounts are whole: ' || r; end if;
  foreach r in array array[format('%L, %L', org, loc2), format('%L, null', org)] loop
    if pg_temp.as_user(ug, format('select count(*) from public.fin_unentered(%s, %L, %L)', r, '2025-03-01', '2025-03-01')) not like 'ERR:42501%' then v := v || ' another place;'; end if;
  end loop;
  if pg_temp.as_user(ub, format('select count(*) from public.fin_unentered(%L, %L, %L, %L)', org, loc, '2025-03-01', '2025-03-01')) not like 'ERR:42501%' or has_function_privilege('anon', 'public.fin_unentered(uuid, uuid, date, date)', 'execute') then v := v || ' another business;'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('B37' || v); end if;

  -- B38 a budget that started from the records never sends wages to the Rota, whatever is typed in it later, in every copy, also when the first one is gone.
  -- A month that was not changed is not marked as typed; whoever cannot see pay replaces them all, and is told nothing.
  v := '';
  r := pg_temp.start(uo, org, jsonb_build_object('location_id', loc, 'year', y, 'name', 'Records', 'from', 'year_before')); if r like 'ERR%' then v := v || ' start ' || r; end if; d5 := pg_temp.id(r);
  select l.area into k from private.fin_budget_lines l where l.budget_id = d5 and l.line = 'wages' and l.amount_pence > 0 limit 1;
  if k is null then v := v || ' no wages in the records;'; end if;
  select jsonb_agg(case when l.month = y0 then 123456 else l.base_pence end order by l.month) into j from private.fin_budget_lines l where l.budget_id = d5 and l.area = k and l.line = 'wages';
  v := v || pg_temp.save(uo, org, d5, k, 'wages', jsonb_build_object('months', j));
  select count(*) filter (where l.typed_by is null and l.pay) || ' ' || count(*) filter (where l.typed_by = uo and l.pay and l.month = y0) into r from private.fin_budget_lines l where l.budget_id = d5 and l.area = k and l.line = 'wages';
  if r <> '11 1' then v := v || ' marked as typed ' || r; end if;
  -- a reader sends the very same amounts: they are asked first, and then every month is theirs, so nothing says which ones were right
  if pg_temp.save(ug, org, d5, k, 'wages', jsonb_build_object('months', j)) not like 'ERR:22023:This line has wages that you cannot see%' then v := v || ' not asked;'; end if;
  v := v || pg_temp.save(ug, org, d5, k, 'wages', jsonb_build_object('months', j), true);
  select count(*) into n from private.fin_budget_lines l where l.budget_id = d5 and l.area = k and l.line = 'wages' and l.typed_by = ug and not l.pay; if n <> 12 then v := v || ' months of the reader ' || n; end if;
  insert into public.organisation_modules (organisation_id, module_key) values (org, 'rota') on conflict do nothing;
  -- every wage typed anew by pay access, in the budget, its copy, and the copy of the next year; the one before is deleted
  d6 := d5;
  for i in 1..3 loop
    delete from private.fin_budget_lines l where l.budget_id = d6 and private.fin_is_wage_line(l.line);
    v := v || pg_temp.save(uo, org, d6, 'shared', 'wages', jsonb_build_object('months', pg_temp.months(900000 + i)));
    if exists (select 1 from private.fin_budget_lines l where l.budget_id = d6 and l.line = 'wages' and l.typed_by is distinct from uo) then v := v || ' not typed;'; end if;
    update private.fin_budgets b set status = 'replaced' where b.location_id = loc and b.status = 'approved';
    -- the number of people is not asked for first: giving it would not help
    update private.fin_budgets b set wage_people = case when i > 1 then 9 end where b.id = d6; perform pg_temp.approved(d6);
    r := pg_temp.as_user(uo, format('select count(*) from public.fin_budget_to_rota(%L, %L, true, true)', org, d6));
    if r not like 'ERR:22023:%started from the records%weekly labour budget in the Rota%' then v := v || format(' copy %s %s', i, r); end if;
    dc := d6; r := pg_temp.start(uo, org, jsonb_build_object('location_id', loc, 'year', y + case when i = 2 then 1 else 0 end, 'name', 'Copy', 'from', 'budget', 'budget_id', d6, 'reason', 'Copy')); if r like 'ERR%' then v := v || r; end if; d6 := pg_temp.id(r);
    perform set_config('request.jwt.claims', '', true); delete from private.fin_budgets b where b.id = dc;
  end loop;
  if v = '' then passed := passed + 1; else fails := fails || ('B38' || v); end if;

  if cardinality(fails) > 0 then
    raise exception 'FINANCE BUDGETS TESTS FAILED (%/38): %', passed, array_to_string(fails, ' | ');
  end if;
  raise exception 'FINANCE BUDGETS TESTS PASSED (%/38)', passed;
end $t$;
