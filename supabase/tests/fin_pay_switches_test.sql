-- Taventra Hub · Finance: nothing that somebody without pay access does changes what they are shown about pay.
-- Plan: docs/superpowers/plans/2026-12-26-finance-part-1.md ("See wage totals").
-- One reader has every permission that touches Finance, people, hours, modules and properties, except pay. They only ever read a release: what
-- somebody with pay access gave out when the month was closed. So:
--  S1 every public.fin_* and pms_* function that changes something is tried below (a new one fails here), and what needs pay access says no.
--  S2 the review's four findings, with wages large enough for National Insurance and pension.
--  S3 random pay, a released month, a closed month without a release and an open month, at three properties and the business itself. After every
--     action, one at a time and then a few hundred after one another, each month says the same about pay as before.
--  S4 people with pay access act in between at random (raises, moves, reopening, closing, releasing, budgets from the records) and the reader closes
--     what they may. Everything they ever read about one month is kept as whose pay is in it, and added and subtracted in every way: no result may
--     be the pay of one to four people.
--  S5 the budget: nobody without pay access reads its wages, at any status, however it was made, and the Rota takes no wages copied from the records.
-- setseed() makes the random parts the same in every run; other seeds: select set_config('fin.seed', '0.3', false) first.
-- Parts: 3
-- Three parts can run beside each other, each in its own database: set test.part to 1 (S1, S2, S4 and S5), 2 or 3 (S3: every action is in one of the two).
-- Without it everything runs. scripts/db-local/test.sh does this when it runs several suites at once.
-- Self-rolling-back. success → "FINANCE PAY SWITCHES TESTS PASSED (5/5), … actions tried"; in parts 4/4, 1/1 and 1/1. Development database only.
do $t$
declare
  part int := nullif(current_setting('test.part', true), '')::int; tried int := 0;
  sfx text := substr(md5(random()::text), 1, 8);
  ppl4 uuid[]; org uuid; v text; r text; k text; passed int := 0; fails text[] := '{}';
  uo uuid := gen_random_uuid(); u2 uuid := gen_random_uuid(); ug uuid := gen_random_uuid();
  m0 constant date := '2026-06-01'; sites uuid[]; sp uuid; dk uuid; dr uuid; df uuid; bud uuid; bill uuid; cost uuid; imp uuid;
  acts text[]; a text; n int; done text[]; bit_no int; allowed text[] := '{}'; was jsonb; ppl uuid[]; places uuid[]; mo date; lim int; x record; bars uuid[]; must text[]; desks uuid[]; com uuid;
begin
  execute $f$
    create function pg_temp.as_user(p_uid uuid, p_sql text, p_aal text default 'aal2') returns text language plpgsql as $b$
    declare r text; d text;
    begin
      perform set_config('request.jwt.claims',
        json_build_object('sub', p_uid, 'role', 'authenticated', 'aal', p_aal)::text, true);
      begin
        perform set_config('role', 'authenticated', true);
        execute p_sql into r;
        perform set_config('role', 'none', true);
        return coalesce(r, '');
      exception when others then
        get stacked diagnostics d = pg_exception_detail;
        perform set_config('role', 'none', true);
        return 'ERR:' || sqlstate || ':' || sqlerrm || case when d ~ '^wages_hidden:' then ' ' || d else '' end;
      end;
    end $b$;
    -- For closing a month or giving out its wages: a warning that they would stay hidden is confirmed.
    create function pg_temp.accept(p_uid uuid, p_sql text) returns text language plpgsql as $b$
    declare r text := pg_temp.as_user(p_uid, p_sql);
    begin
      return case when r ~ 'wages_hidden:' then pg_temp.as_user(p_uid, regexp_replace(p_sql, '[)]$', format(', p_hidden => %L)', split_part(r, 'wages_hidden:', 2)))) else r end;
    end $b$ $f$;

  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select u, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'fin-' || substr(u::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[uo, u2, ug]) u;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;
  execute $f$
    -- A business whose general manager (the reader) may do everything but see pay. Nothing stops its months from being closed.
    create function pg_temp.biz(p_owner uuid, p_reader uuid, p_name text) returns uuid language plpgsql as $b$
    declare o uuid; c uuid := gen_random_uuid();
    begin
      -- a person can start a few businesses only, so somebody else starts it and hands it over
      insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
      values (c, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'finc-' || c || '@example.test', now(), now(), now());
      insert into public.access_grants (email) values ('finc-' || c || '@example.test');
      perform pg_temp.as_user(c, format('select id from public.create_organisation(%L, %L, %L, %L)', p_name, p_name, '{hotel}', 'Home'));
      perform set_config('request.jwt.claims', '', true);
      select id into strict o from public.organisations where slug = p_name;
      insert into public.memberships (organisation_id, user_id, role_id) select o, p_owner, m.role_id from public.memberships m where m.organisation_id = o and m.user_id = c;
      delete from public.memberships where organisation_id = o and user_id = c;
      insert into public.memberships (organisation_id, user_id, role_id) select o, p_reader, id from public.roles where organisation_id = o and key = 'general_manager';
      insert into public.subscription_entitlements (organisation_id, kind, module_key, source) select o, 'module', key, 'manual' from public.modules where status = 'available';
      insert into public.organisation_modules (organisation_id, module_key) select o, x from unnest(array['staff', 'rota', 'time_attendance', 'hr_pay', 'finance', 'pms']) x on conflict do nothing;
      insert into public.role_permissions (organisation_id, role_id, permission_key)
      select o, ro.id, x from public.roles ro cross join unnest(array['finance.view', 'finance.bills', 'finance.manage', 'finance.budget', 'finance.approve_budget', 'finance.wage_totals', 'finance.capex', 'finance.approve_capex', 'locations.access_all', 'departments.access_all',
        'locations.manage', 'modules.manage', 'people.view', 'people.manage', 'staff.view', 'staff.manage', 'time.manage', 'rota.view', 'rota.manage', 'pms.manage']) x
      where ro.organisation_id = o and ro.key = 'general_manager' on conflict do nothing;
      delete from public.role_permissions rp using public.roles ro where ro.id = rp.role_id and ro.organisation_id = o and ro.key = 'general_manager' and rp.permission_key = 'pay.manage';
      delete from public.locations where organisation_id = o;
      return o;
    end $b$ $f$;

  execute $f$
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
    create function pg_temp.worked(p_m uuid, p_loc uuid, p_from timestamptz, p_hours numeric, p_status text default 'approved') returns void language sql as $b$
      insert into public.time_entries (organisation_id, location_id, membership_id, clock_in_at, clock_out_at, status, method)
      select m.organisation_id, p_loc, m.id, p_from, p_from + make_interval(mins => (p_hours * 60)::int), p_status, 'manager' from public.memberships m where m.id = p_m;
    $b$;
    create function pg_temp.site(p_org uuid, p_gm uuid, p_name text) returns uuid language plpgsql as $b$
    declare l uuid;
    begin
      insert into public.locations (organisation_id, name) values (p_org, p_name) returning id into l;
      insert into public.employee_assignments (organisation_id, membership_id, location_id) select p_org, m.id, l from public.memberships m where m.organisation_id = p_org and m.user_id = p_gm;
      insert into public.departments (organisation_id, location_id, name, kind) values (p_org, l, 'Kit ' || p_name, 'kitchen'), (p_org, l, 'Desk ' || p_name, 'reception'), (p_org, l, 'Bar ' || p_name, 'bar');
      insert into private.fin_not_used (organisation_id, location_id, line) select p_org, l, x from unnest(array['energy', 'rent', 'business_rates', 'insurance']) x;
      insert into private.fin_sources (organisation_id, location_id, figure, owner) select p_org, l, x, 'none'
      from unnest(array['sales_rooms', 'sales_food_drink', 'sales_events', 'sales_spa', 'sales_other', 'stock', 'repairs']) x;
      return l;
    end $b$;
    create function pg_temp.dep(p_loc uuid, p_kind text) returns uuid language sql as $b$ select id from public.departments where location_id = p_loc and kind = p_kind $b$;
    -- Everything this person is told about pay in one month: an amount, or the word "hidden" for the whole; the hours; the budget's wages.
    create function pg_temp.told(p_uid uuid, p_org uuid, p_loc uuid, p_month date) returns text language plpgsql as $b$
    begin
      return pg_temp.as_user(p_uid, format('select string_agg(coalesce(p.area || %L || p.line || %L || coalesce(p.amount_pence::text, p.source), %L), %L order by p.area, p.line) from public.fin_profit_and_loss(%L, %L, %L, %L) p
          where p.location_id is not distinct from %L and (p.amount_pence is not null and (p.line in (%L, %L, %L) or (p.line = %L and p.source ~ %L)) or (p.status = %L and p.area = %L))',
          ' ', ' ', '', ', ', p_org, p_loc, p_month, p_month, p_loc, 'wages', 'employer_costs', 'accounts_not_matched', 'agency', '^(clock|accounts)|combined', 'hidden', 'all'))
        || case when p_loc is null then '' else ' / ' || pg_temp.as_user(p_uid, format('select hours_state || coalesce(minutes::text, %L) from public.fin_key_counts(%L, %L, %L)', '', p_org, p_loc, p_month))
        || ' / ' || pg_temp.as_user(p_uid, format('select string_agg(distinct coalesce(b ->> %L, b ->> %L), %L) from jsonb_array_elements(public.fin_budget_rows(%L, %L, %L, %L) -> %L) b where b ->> %L in (%L, %L, %L)',
          'amount_pence', 'source', ' ', p_org, p_loc, p_month, p_month, 'rows', 'line', 'wages', 'employer_costs', 'agency')) end;
    end $b$;
    -- Keeps every amount of pay that the reader is told now, with the pay of each person in it. It has to add up to the amount.
    create function pg_temp.keep(p_uid uuid, p_org uuid, p_loc uuid, p_month date, p_people uuid[]) returns text language plpgsql as $b$
    declare t text; x record; w bigint[]; o text := '';
    begin
      t := pg_temp.as_user(p_uid, format('select jsonb_agg(jsonb_build_object(%L, area, %L, amount_pence)) from public.fin_profit_and_loss(%L, %L, %L, %L) where line in (%L, %L, %L) and amount_pence <> 0', 'a', 'p', p_org, p_loc, p_month, p_month, 'wages', 'employer_costs', 'agency'));
      if t like 'ERR%' then return ' reading ' || t; end if;
      for x in select a.a, a.p from jsonb_to_recordset(coalesce(nullif(t, ''), '[]')::jsonb) a(a text, p bigint) where not exists (select 1 from seen s where s.org = p_org and s.loc = p_loc and s.a = a.a and s.p = a.p) loop
        w := array(select coalesce(sum(f.wages_pence + f.employer_pence), 0)::bigint from unnest(p_people) with ordinality y(m, n)
                   left join private.fin_wage_parts(p_org, p_month) f on f.membership_id = y.m and f.location_id = p_loc
                     and (f.area = x.a or (x.a = 'all' and f.area <> all (array(select b ->> 'a' from jsonb_array_elements(t::jsonb) b)))) group by y.n order by y.n);
        if (select sum(y) from unnest(w) y) <> x.p then o := o || format(' %s %s is not the pay at the moment', x.a, x.p); end if;
        insert into seen values (p_org, p_loc, x.a, x.p, w);
      end loop;
      return o;
    end $b$;
    -- Everything that adding and subtracting them gives: the one with the fewest people, when those are fewer than five.
    create function pg_temp.small(p_org uuid) returns text language plpgsql as $b$
    declare n integer; c integer; o text;
    begin
      select count(*) into n from seen s where s.org = p_org;
      c := case when n <= 5 then 2 else 1 end;   -- each amount from -c to c times
      with s as materialized (select row_number() over (order by s.loc, s.a, s.p) - 1 as i, s.* from seen s where s.org = p_org),
      k as materialized (select g from generate_series(1, power(2 * c + 1, least(n, 9))::integer - 1) g),
      f as materialized (select k.g, s.i, (k.g / power(2 * c + 1, s.i % 9)::integer) % (2 * c + 1) - c as f from k cross join s),
      v as (select f.g, count(*) as people from (select f.g, u.n, sum(f.f * u.v) as v from f join s on s.i = f.i cross join lateral unnest(s.v) with ordinality u(v, n) where f.f <> 0 group by f.g, u.n) f where f.v <> 0 group by f.g having count(*) < 5 order by count(*), f.g limit 1)
      select format('%s people: %s', v.people, (select string_agg(f.f || ' x ' || s.a || ' ' || s.p, ', ') from f join s on s.i = f.i where f.g = v.g and f.f <> 0)) into o from v;
      return o;
    end $b$; $f$;
  create temp table seen (org uuid, loc uuid, a text, p bigint, v bigint[]) on commit drop;


  execute $f$
    create function pg_temp.close(p_uid uuid, p_org uuid, p_loc uuid, p_month date, p_status text default 'locked') returns text language sql as $b$
      select pg_temp.accept(p_uid, format('select public.fin_set_month_status(%L, %L, %L, %L, %L, true)', p_org, p_loc, p_month, p_status, 'because')) $b$;
    -- Closed again, or for the first time, by somebody.
    create function pg_temp.again(p_uid uuid, p_org uuid, p_loc uuid, p_month date) returns text language plpgsql as $b$
    declare r text;
    begin
      r := pg_temp.close(p_uid, p_org, p_loc, p_month, 'open');
      if r like 'ERR%' and r not like '%already has this status%' then return r; end if;
      return pg_temp.close(p_uid, p_org, p_loc, p_month);
    end $b$ $f$;
  -- The random business: rows of the employer rates and pension as they are. Three properties, and five people without a property.
  perform setseed(coalesce(nullif(current_setting('fin.seed', true), '')::double precision, 0.42));
  org := pg_temp.biz(uo, ug, 'fin-s-' || sfx);
  perform pg_temp.as_user(uo, format('select public.fin_save_settings(%L, %L)', org, '{"pension_bp": 300}'));
  for n in 1..3 loop
    sp := pg_temp.site(org, ug, 'Switch ' || n); sites := sites || sp; bars := bars || pg_temp.dep(sp, 'bar'); desks := desks || pg_temp.dep(sp, 'reception');
    for i in 1..(array[14, 7, 9])[n] loop
      -- the first property has two agency workers, the third six
      k := case when i <= (array[2, 0, 6])[n] then 'agency' when random() < 0.2 then 'apprentice' else 'full_time' end;
      bill := pg_temp.person(org, sp, case when random() < 0.15 then null else pg_temp.dep(sp, (array['kitchen', 'bar', 'reception'])[1 + floor(random() * 3)::int]) end,
        case when k <> 'agency' and random() < 0.5 then 'salary' else 'hourly' end, 1, null, k);
      update private.pay_rates set amount_pence = case pay_type when 'salary' then 400000 + floor(random() * 5000000)::int else 900 + floor(random() * 4000)::int end where membership_id = bill;
      ppl := ppl || bill;
      for x in select generate_series(date '2026-05-04', date '2026-07-20', interval '9 days') as d loop perform pg_temp.worked(bill, sp, x.d::timestamptz + interval '9 hours', 4 + floor(random() * 12)::int, 'completed'); end loop;
    end loop;
  end loop;
  for i in 1..5 loop bill := pg_temp.person(org, sites[1], null, 'salary', 3000000 + i); delete from public.employee_assignments where membership_id = bill; end loop;
  -- two companies, and each property belongs to one, so that a bill of a property needs no choice
  com := pg_temp.as_user(uo, format('select public.fin_save_company(%L, null, %L, 4)', org, 'First Ltd'))::uuid;
  foreach sp in array sites loop perform pg_temp.as_user(uo, format('select public.fin_set_location_company(%L, %L, %L)', org, sp, com)), pg_temp.as_user(uo, format('select public.pms_save_connection(%L, %L, null, null, null, null, null, 20)', sp, 'practice')); end loop;
  -- May is closed and released everywhere; June is closed at the first property by the reader, so nothing is released; July is open
  foreach sp in array sites || null::uuid loop r := pg_temp.close(uo, org, sp, '2026-05-01'); if r <> '' then fails := fails || ('S3 May ' || r); end if; end loop;
  r := pg_temp.close(ug, org, sites[1], m0); if r <> '' then fails := fails || ('S3 June ' || r); end if;
  -- an approved budget whose wages are for enough people
  insert into private.fin_budgets (organisation_id, location_id, year_start, name, version, started_from, status, wage_people, author, authors, sent_by, sent_at)
  values (org, sites[1], '2026-01-01', 'Shown', 1, 'empty', 'sent', 11, ug, array[ug], ug, now()) returning id into bud;
  insert into private.fin_budget_lines (budget_id, month, area, line, base_pence, amount_pence, pay, typed_by)
  select bud, mo.mo, y.a, y.l, y.p, y.p, true, uo from private.fin_budget_months('2026-01-01') mo(mo), (values ('food_drink', 'wages', 2047), ('food_drink', 'sales_food_drink', 9000)) y(a, l, p);
  r := pg_temp.as_user(uo, format('select public.fin_move_budget(%L, %L, %L, null, true, 1)', org, bud, 'approved')); if r <> '' then fails := fails || ('S5 approve ' || r); end if;
  -- big purchases that are approved, so that bills can be moved onto them and off again
  insert into private.fin_purchases (organisation_id, location_id, name, kind, planned_month, cost_pence, stage, approved_pence, authors)
  select org, l, 'Big purchase', 'upkeep', m0, 50000000000, 'approved', 50000000000, array[uo] from unnest(sites || null::uuid) l;
  update private.fin_settings q set assets_from = '2026-05-01' where q.organisation_id = org;
  if not found then fails := fails || 'S1 no settings'::text; end if;
  -- S1 everything that changes something in Finance is tried below
  acts := array[
    -- a bill or a cost beside the clock, a credit note, and taking them away again
    'fin_save_bill select public.fin_save_bill(@org, jsonb_build_object(''location_id'', @loc, ''supplier_name'', ''Any Agency'', ''bill_date'', ''2026-06-02'', ''line'', ''agency'', ''area'', ''food_drink'', ''net_pence'', 1073741824))',
    'fin_save_bill select public.fin_save_bill(@org, jsonb_build_object(''location_id'', @loc, ''supplier_name'', ''Any Agency'', ''bill_date'', ''2026-06-02'', ''line'', ''agency'', ''area'', ''rooms'', ''net_pence'', 1073741824))',
    'fin_save_bill select public.fin_save_bill(@org, jsonb_build_object(''supplier_name'', ''Any Agency'', ''bill_date'', ''2026-06-02'', ''line'', ''agency'', ''area'', ''shared'', ''net_pence'', 1073741824))',
    'fin_save_bill select public.fin_save_bill(@org, jsonb_build_object(''location_id'', @loc, ''supplier_name'', ''Payroll'', ''bill_date'', ''2026-06-02'', ''line'', ''wages'', ''area'', ''shared'', ''net_pence'', 1073741824, ''people'', 9))',
    'fin_save_regular_cost select public.fin_save_regular_cost(@org, jsonb_build_object(''location_id'', @loc, ''name'', ''Temps'', ''line'', ''agency'', ''area'', ''spa'', ''net_pence'', 1073741824, ''from_month'', ''2026-06-01''))',
    'fin_save_regular_cost select public.fin_save_regular_cost(@org, jsonb_build_object(''name'', ''Temps'', ''line'', ''agency'', ''area'', ''shared'', ''net_pence'', 1073741824, ''from_month'', ''2026-06-01''))',
    'fin_void_bill select public.fin_void_bill(@org, @bill, ''not ours'')',
    -- what is paid never moves a figure
    'fin_save_settings select public.fin_save_settings(@org, ''{"payments_from": "2026-05-01"}'')',
    'fin_pay_bills select public.fin_pay_bills(@org, ''2026-06-02'', ''bank'', null, (select jsonb_agg(jsonb_build_object(''bill_id'', b.id, ''amount_pence'', 1000, ''seen'', b.seen)) from (select * from public.fin_bills(@org, null, null, null, ''owed'') order by random() limit 1) b))',
    'fin_use_credit select public.fin_use_credit(@org, @bill, @bill, 1000, ''x'', ''x'')', 'fin_mark_unpaid select public.fin_mark_unpaid(@org, @bill)',
    -- big purchases: a bill moved onto one leaves the profit, as voiding it does
    'fin_save_purchase select public.fin_save_purchase(@org, jsonb_build_object(''location_id'', @loc, ''name'', ''Oven'', ''kind'', ''safety'', ''reason'', ''Old'', ''planned_month'', ''2026-06-01'', ''cost_pence'', 1073741824, ''repair_answers'', ''{"whole": true}''::jsonb, ''repair_choice_reason'', ''New one''))',
    'fin_move_purchase select public.fin_move_purchase(@org, x.id, ''asked'', null, x.seen, true) from (select q.id, (public.fin_purchase(@org, q.id) ->> ''revision'')::bigint as seen from public.fin_purchases(@org, null, ''2026-01-01'') q where q.stage = ''draft'' order by random() limit 1) x',
    'fin_link_bill select public.fin_link_bill(@org, @bill, x.id) from (select q.id, (public.fin_purchase(@org, q.id) ->> ''revision'')::bigint as seen from public.fin_purchases(@org, null, ''2026-01-01'') q where q.stage in (''approved'', ''ordered'', ''in_use'') order by random() limit 1) x',
    'fin_link_bill select public.fin_link_bill(@org, @bill, null)',
    'fin_save_order select public.fin_save_order(@org, x.id, jsonb_build_object(''supplier_name'', ''Any'', ''net_pence'', 1000, ''ordered_on'', ''2026-06-02'', ''seen'', x.seen)) from (select q.id, (public.fin_purchase(@org, q.id) ->> ''revision'')::bigint as seen from public.fin_purchases(@org, null, ''2026-01-01'') q where q.stage in (''approved'', ''ordered'') order by random() limit 1) x',
    'fin_ask_more select public.fin_ask_more(@org, x.id, 1000, ''More'', x.seen) from (select q.id, (public.fin_purchase(@org, q.id) ->> ''revision'')::bigint as seen from public.fin_purchases(@org, null, ''2026-01-01'') q where q.stage in (''approved'', ''ordered'') order by random() limit 1) x',
    'fin_decide_more select public.fin_decide_more(@org, x.id, true, null, x.seen, true) from (select q.id, (public.fin_purchase(@org, q.id) ->> ''revision'')::bigint as seen from public.fin_purchases(@org, null, ''2026-01-01'') q where q.more_pence is not null order by random() limit 1) x',
    'fin_set_still_needed select public.fin_set_still_needed(@org, x.id, 1000, x.seen) from (select q.id, (public.fin_purchase(@org, q.id) ->> ''revision'')::bigint as seen from public.fin_purchases(@org, null, ''2026-01-01'') q where q.stage in (''approved'', ''ordered'') order by random() limit 1) x',
    'fin_save_review select public.fin_save_review(@org, x.id, 6, 1000, null) from (select q.id, (public.fin_purchase(@org, q.id) ->> ''revision'')::bigint as seen from public.fin_purchases(@org, null, ''2026-01-01'') q  order by random() limit 1) x',
    'fin_end_order select public.fin_end_order(@org, (public.fin_purchase(@org, x.id) -> ''orders'' -> 0 ->> ''id'')::uuid, ''cancelled'') from public.fin_purchases(@org, null, ''2026-01-01'') x where x.stage = ''ordered'' limit 1',
    -- what the business owns: its depreciation and what selling it brought
    'fin_save_asset select public.fin_save_asset(@org, jsonb_build_object(''location_id'', @loc, ''name'', ''Oven'', ''in_use_from'', ''2026-06-01'', ''cost_pence'', 2147483648, ''life_months'', 1))',
    'fin_remove_asset select public.fin_remove_asset(@org, x.id, ''2026-06-20'', 1000, ''sold'', x.seen) from (select * from public.fin_assets(@org, null) q where q.gone_on is null order by random() limit 1) x',
    'fin_keep_asset select public.fin_keep_asset(@org, x.id) from (select * from public.fin_assets(@org, null) q where q.gone_on is not null order by random() limit 1) x',
    'fin_save_capex_check select public.fin_save_capex_check(@org, (public.fin_setup(@org) -> ''companies'' -> 0 ->> ''id'')::uuid, ''2026-01-01'', 1000, 1000, 0, 0)',
    -- the cash flow: nothing of it moves a figure of the profit
    'fin_save_cash_settings select public.fin_save_cash_settings(@org, (public.fin_setup(@org) -> ''companies'' -> 0 ->> ''id'')::uuid, ''{"card_days": 3}'')',
    'fin_save_bank_account select public.fin_save_bank_account(@org, (public.fin_setup(@org) -> ''companies'' -> 0 ->> ''id'')::uuid, null, ''Main account'', 0)',
    'fin_save_balances select public.fin_save_balances(@org, (public.fin_setup(@org) -> ''companies'' -> 0 ->> ''id'')::uuid, ''2026-06-02'', (select jsonb_agg(jsonb_build_object(''account_id'', a ->> ''id'', ''amount_pence'', 1)) from jsonb_array_elements(public.fin_cash_setup(@org) -> ''accounts'') a), true)',
    'fin_save_cash_plan select public.fin_save_cash_plan(@org, (public.fin_setup(@org) -> ''companies'' -> 0 ->> ''id'')::uuid, ''{"name": "Loan", "kind": "loan", "money_in": false, "amount_pence": 1, "first_on": "2026-06-02"}'')',
    'fin_end_cash_plan select public.fin_end_cash_plan(@org, (public.fin_cash_setup(@org) -> ''plans'' -> 0 ->> ''id'')::uuid)', 'fin_expect_invoice select public.fin_expect_invoice(@org, @bill, null)',
    'fin_tick_cash select public.fin_tick_cash(@org, (public.fin_setup(@org) -> ''companies'' -> 0 ->> ''id'')::uuid, ''wages'', ''2026-06-02'', true)', 'fin_cash_flow select public.fin_cash_flow(@org) ->> ''today''',
    -- the gross profit: what stock was worth, and how much of the sales was food
    'fin_save_stock_value select public.fin_save_stock_value(@org, @loc, ''stock_food'', ''2026-05-31'', 100000)', 'fin_save_stock_value select public.fin_save_stock_value(@org, @loc, ''stock_food'', ''2026-06-30'', 1)',
    'fin_save_food_split select public.fin_save_food_split(@org, @loc, ''2026-06-01'', null, null)', 'fin_gross_profit select public.fin_gross_profit(@org, @loc, ''2026-06-01'') ->> ''month''',
    'fin_money_held select public.fin_money_held(@org, @loc, ''2026-06-01'') ->> ''month''', 'fin_save_held select public.fin_save_held(@org, @loc, ''tips'', ''2026-06-01'', null)',
    -- the daily close: how a property counts its tills
    'fin_save_close_setup select public.fin_save_close_setup(@org, @loc, ''{"from_day": "2026-07-01", "count_window_days": 3}'')',
    'fin_hand_in_count select public.fin_hand_in_count(@org, t.id, ''2026-07-02'', gen_random_uuid(), ''{"notes": {"5000": 3}, "coins_pence": 100, "paid_out": [{"what": "Temp", "pence": 500}]}'') from (select (x ->> ''id'')::uuid as id from jsonb_array_elements(public.fin_close_setup(@org, @loc) -> ''tills'') x limit 1) t',
    'fin_save_day select public.fin_save_day(@org, @loc, ''2026-07-02'', ''{"sales": {"food_drink": {"net_pence": 14900, "vat_pence": 0}}, "payments": [], "reasons": [{"reason": "Tested"}]}'', (public.fin_day(@org, @loc, ''2026-07-02'') ->> ''revision'')::int)',
    'fin_hand_in_day select public.fin_hand_in_day(@org, @loc, ''2026-07-02'', (public.fin_day(@org, @loc, ''2026-07-02'') ->> ''revision'')::int)', 'fin_send_back_day select public.fin_send_back_day(@org, @loc, ''2026-07-02'', ''Look again'', (public.fin_day(@org, @loc, ''2026-07-02'') ->> ''revision'')::int)',
    'fin_close_day select public.fin_close_day(@org, @loc, ''2026-07-02'', (public.fin_day(@org, @loc, ''2026-07-02'') ->> ''revision'')::int, public.fin_day(@org, @loc, ''2026-07-02'') ->> ''seen'')', 'fin_reopen_day select public.fin_reopen_day(@org, @loc, ''2026-07-02'', ''Look again'', (public.fin_day(@org, @loc, ''2026-07-02'') ->> ''revision'')::int)',
    'fin_save_banking select public.fin_save_banking(@org, @loc, null, ''2026-07-02'', 100, null)',
    'fin_bill_paid_out select public.fin_bill_paid_out(@org, (public.fin_day(@org, @loc, ''2026-07-02'') #>> ''{figures,tills,0,paid_out,0,id}'')::uuid, ''{"supplier_name": "Any Agency", "line": "agency", "area": "food_drink", "net_pence": 500}'')',
    'fin_save_till select public.fin_save_till(@org, @loc, null, ''Till '' || md5(random()::text), 100, false)',
    'fin_reverse_payment select public.fin_reverse_payment(@org, (select p.id from public.fin_bill_payments(@org, @bill) p where p.reversed_at is null limit 1), ''not paid'')',
    'fin_end_regular_cost select public.fin_end_regular_cost(@org, @cost, ''2026-05-01'')',
    'fin_save_sales select public.fin_save_sales(@org, @loc, ''sales_food_drink'', ''2026-06-01'', 500000)',
    'fin_set_nothing_spent select public.fin_set_nothing_spent(@org, @loc, ''laundry'', ''2026-06-01'')', 'fin_set_nothing_spent select public.fin_set_nothing_spent(@org, @loc, ''agency'', ''2026-06-01'')',
    'fin_set_closed_day select public.fin_set_closed_day(@org, @loc, ''2026-06-03'', ''closed'')',
    'fin_refresh select public.fin_refresh(@org, @loc, ''2026-06-01'', true)',
    'fin_save_settings select public.fin_save_settings(@org, ''{"min_pay_group": 6}'')', 'fin_save_settings select public.fin_save_settings(@org, ''{"min_pay_group": 7}'')',
    'fin_save_settings select public.fin_save_settings(@org, ''{"min_pay_group": 12}'')', 'fin_save_settings select public.fin_save_settings(@org, ''{"min_pay_group": 4}'')',
    'fin_save_settings select public.fin_save_settings(@org, ''{"pension_bp": 0}'')', 'fin_save_settings select public.fin_save_settings(@org, ''{"day_ends_at": "00:00", "year_start_month": 4}'')',
    'fin_save_company select public.fin_save_company(@org, null, ''Other Ltd'', 4)',
    'fin_set_location_company select public.fin_set_location_company(@org, @loc, @com)',
    'fin_set_month_status select public.fin_set_month_status(@org, @loc, ''2026-06-01'', ''locked'', ''because'', true)', 'fin_set_month_status select public.fin_set_month_status(@org, @loc, ''2026-06-01'', ''provisional'', ''because'')',
    'fin_set_import_people select public.fin_set_import_people(@org, @imp, 50, null)', 'fin_remove_import select public.fin_remove_import(@org, @imp)',
    'fin_import select public.fin_import(p_org => @org, p_location => @loc, p_file_name => ''a.xlsx'', p_accounts => ''[{"key": "9", "code": "9", "name": "Agency", "amounts": {"2026-06-01": 1}}]'', p_matches => ''[{"key": "9", "line": "agency", "area": "shared"}]'')',
    'fin_match_accounts select public.fin_match_accounts(@org, @loc, ''[{"key": "2", "line": "laundry", "area": "rooms"}]'', null)',
    -- a budget of its own is not in the profit and loss; S4 looks at what an approved one shows
    'fin_start_budget select public.fin_start_budget(@org, jsonb_build_object(''location_id'', @loc, ''year'', 2027, ''name'', ''Look'', ''from'', ''year_before''))',
    'fin_save_budget_lines select public.fin_save_budget_lines(@org, @bud, ''[{"area": "food_drink", "line": "agency", "remove": true, "seen": 1}]'')',
    'fin_save_budget_lines select public.fin_save_budget_lines(@org, @bud, ''[{"area": "food_drink", "line": "agency", "how": "typed", "months": [0,0,0,0,0,0,0,0,0,0,0,0], "seen": 1}]'', true)',
    'fin_save_budget_assumptions select public.fin_save_budget_assumptions(@org, @bud, ''{"wage_people": 50}'')', 'fin_save_budget_purchase select public.fin_save_budget_purchase(@org, @bud, ''{"name": "Oven", "month": "2026-06-01", "pence": 1}'')',
    'fin_ask_budget_part select public.fin_ask_budget_part(@org, @bud, ''food_drink'', null, null)', 'fin_ready_budget_part select public.fin_ready_budget_part(@org, @bud, ''food_drink'', true)',
    'fin_move_budget select public.fin_move_budget(@org, @bud, ''draft'')', 'fin_delete_budget select public.fin_delete_budget(@org, @bud)', 'fin_budget_to_rota select count(*) from public.fin_budget_to_rota(@org, @bud, true, true)',
    -- a bill beside its delivery, and the credits that were asked for
    'fin_check_bill select public.fin_check_bill(@org, @bill, null, ''{"lines": []}'')', 'fin_save_bill_setup select public.fin_save_bill_setup(@org, ''{"remind_days": 7}'')', 'fin_decide_line select public.fin_decide_line(@org, @bill, null, gen_random_uuid(), ''short'', ''credit'')',
    'fin_join_credit select public.fin_join_credit(@org, @bill, null, null)',
    'fin_decide_bill select public.fin_decide_bill(@org, @bill, null, ''approve'')',
    -- a photo of a bill has no amount
    'fin_send_bill select public.fin_send_bill(@org, @loc, gen_random_uuid(), ''{"pages": []}'')', 'fin_set_photo_aside select public.fin_set_photo_aside(@org, gen_random_uuid(), null)',
    -- a company and its accounting software: no amount (stage 5A)
    'fin_link_start select public.fin_link_start(@org, @com, ''xero'')', 'fin_link_found select public.fin_link_found(@org, gen_random_uuid())', 'fin_link_choose select public.fin_link_choose(@org, gen_random_uuid(), ''x'')',
    'fin_link_options select public.fin_link_options(@org, gen_random_uuid(), null, ''{"can_send": true}'')', 'fin_links_switch select public.fin_links_switch(@org, false)', 'fin_link_check select public.fin_link_check(@org, gen_random_uuid())',
    'fin_link_may_end select public.fin_link_may_end(@org, gen_random_uuid())', 'fin_link_end select public.fin_link_end(@org, gen_random_uuid())',
    'fin_link_split select public.fin_link_split(@org, gen_random_uuid(), null, ''{}'')', 'fin_link_read_now select public.fin_link_read_now(@org, gen_random_uuid())', 'fin_use_read select public.fin_use_read(@org, gen_random_uuid(), null)', 'fin_bills_kept select public.fin_bills_kept(@org)', 'fin_link_accounts select public.fin_link_accounts(@org)', 'fin_link_sort_accounts select public.fin_link_sort_accounts(@org, gen_random_uuid(), ''[]'')',
    -- a bill on its way to the accounting software (stage 5C)
    'fin_send_bills select public.fin_send_bills(@org, array[@bill::uuid])', 'fin_send_again select public.fin_send_again(@org, @bill)', 'fin_send_answer select public.fin_send_answer(@org, @bill, null, ''{"not_same": true}'')',
    'fin_send_close select public.fin_send_close(@org, @bill, null)', 'fin_send_looked select public.fin_send_looked(@org, @bill, ''differs'', ''x'')',
    -- outside Finance: what a department is, which decides the part of the business it starts in
    'departments update public.departments set archived_at = now() where id = @bar returning id', 'departments update public.departments set name = ''Renamed'' where id = @bar returning id',
    'fin_release_wages select public.fin_release_wages(@org, @loc, ''2026-06-01'')', 'fin_set_month_status select public.fin_set_month_status(@org, @loc, ''2026-06-01'', ''open'', ''because'')',
    'fin_set_month_status select public.fin_set_month_status(@org, null, ''2026-06-01'', ''locked'', ''because'')',
    'fin_save_settings select public.fin_save_settings(@org, ''{"pension_bp": 10000}'')', 'fin_save_settings select public.fin_save_settings(@org, ''{"pension_bp": 300}'')',
    -- properties, modules, people and hours
    'locations update public.locations set archived_at = ''2026-01-01'' where id = @loc returning id', 'locations update public.locations set archived_at = ''2026-06-15'' where id = @loc returning id',
    'locations update public.locations set archived_at = null where id = @loc returning id', 'locations insert into public.locations (organisation_id, name) values (@org, ''Another'') returning name',
    'locations update public.locations set archived_at = ''2026-01-01'' where organisation_id = @org and id <> @loc returning ''all but one''',
    'employee_assignments update public.employee_assignments set department_id = @bar where membership_id = @one and location_id = @loc returning id',
    'employee_assignments update public.employee_assignments set department_id = @desk where membership_id = @one and location_id = @loc returning id',
    'employee_assignments delete from public.employee_assignments where membership_id = @one returning id',
    'staff_profiles update public.staff_profiles set employment_type = ''agency'' where membership_id = @one returning 1', 'staff_profiles update public.staff_profiles set employment_type = ''full_time'' where membership_id = @one returning 1',
    'staff_profiles update public.staff_profiles set start_date = ''2026-06-12'' where membership_id = @one returning 1',
    'time_entries update public.time_entries set clock_out_at = clock_in_at + interval ''1 hour'' where membership_id = @one returning ''changed''',
    'time_entries update public.time_entries set status = ''approved'' where membership_id = @one returning ''changed''',
    'pms_save_connection select public.pms_save_connection(@loc, ''practice'', null, null, null, null, null, 20)', 'pms_set_rooms select public.pms_set_rooms(@loc, 30)',
    'pms_set_rooms_from select public.pms_set_rooms_from(@loc, 40, ''2026-05-10'')', 'pms_remove_rooms_from select public.pms_remove_rooms_from(@loc, ''2026-05-10'')', 'pms_request_sync select public.pms_request_sync(@loc)', 'pms_disconnect select public.pms_disconnect(@loc)'];
  acts := acts || array(select format('organisation_modules update public.organisation_modules set disabled_at = %s where organisation_id = @org and module_key = %L returning module_key', d, m)
    from unnest(array['now()', 'null']) d, unnest(array['finance', 'hr_pay', 'time_attendance', 'rota', 'pms']) m);
  acts := acts || array(select format('fin_set_source select public.fin_set_source(@org, @loc, %L, %L, null, %s, true)', f, o, d) from unnest(array['wages', 'agency', 'cleaning', 'repairs', 'stock', 'sales_food_drink']) f,
      unnest(array['none', 'bills', 'clock', 'typed']) o, unnest(array['null', quote_literal('2026-06-01')]) d where (o <> 'typed' or f like 'sales%') and (f in ('wages', 'agency') or d = 'null'))
    || array(select format('fin_set_source select public.fin_set_source(@org, @loc, %L, null, null, null, true)', f) from unnest(array['wages', 'agency']) f)
    || array(select format('fin_set_not_used select public.fin_set_not_used(@org, @loc, %L, %L, null, true)', f, o) from unnest(array['wages', 'agency', 'employer_costs', 'laundry']) f, unnest(array['used', 'not_used', 'business_wide', 'both']) o)
    || array(select format('fin_set_department_area select public.fin_set_department_area(@org, @%s, %L)', d, o) from unnest(array['bar', 'desk']) d, unnest(array['rooms', 'spa', 'shared']) o)
    || array(select format('departments update public.departments set kind = %L where id = @%s returning id', o, d) from unnest(array['bar', 'desk']) d, unnest(array['housekeeping', 'events', 'other', 'kitchen']) o);
  if coalesce(part, 1) = 1 then
  v := '';
  done := array(select distinct split_part(y, ' ', 1) from unnest(acts) y);
  select string_agg(p.proname, ', ' order by p.proname) into r from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname ~ '^(fin|pms)_' and p.provolatile = 'v'
    and has_function_privilege('authenticated', p.oid, 'execute') and p.proname <> all (done) and p.proname not in ('fin_profit_and_loss', 'fin_key_counts');
  if r is not null then v := ' not tried: ' || r; end if;
  -- what needs pay access says so by itself, whatever else would catch it
  foreach a in array array(select format('select public.fin_set_source(%L, %L, %L, %s, null, null, true)', org, sites[2], f, o) from unnest(array['wages', 'agency']) f, unnest(array['null', '''none''', '''bills''', '''clock''']) o)
      || array[format('select public.fin_set_department_area(%L, %L, %L)', org, pg_temp.dep(sites[2], 'bar'), 'spa'), format('select public.fin_set_not_used(%L, %L, %L, %L, null, true)', org, sites[2], 'wages', 'not_used'),
               format('select public.fin_release_wages(%L, %L, %L)', org, sites[1], m0), format('select public.fin_set_month_status(%L, %L, %L, %L, %L)', org, sites[2], '2026-05-01', 'open', 'because'),
               format('select public.fin_save_settings(%L, %L)', org, '{"min_pay_group": 4}')] loop
    r := pg_temp.as_user(ug, a);
    if r not like 'ERR:42501%' and not (a like '%min_pay_group%' and r like 'ERR:22023%') then v := v || ' allowed: ' || a || ' ' || r; end if;
  end loop;
  if v = '' then passed := passed + 1; else fails := fails || ('S1' || v); end if;

  -- S2 the four findings
  v := '';
  -- agency staff without a rate made up the numbers
  org := pg_temp.biz(uo, ug, 'fin-f-' || sfx); sp := pg_temp.site(org, ug, 'Agency');
  for i in 1..5 loop
    bill := pg_temp.person(org, sp, pg_temp.dep(sp, 'kitchen'), case when i = 1 then 'hourly' end, 2345, null, 'agency'); perform pg_temp.worked(bill, sp, '2026-06-03 09:00+01', 10);
    perform pg_temp.person(org, sp, pg_temp.dep(sp, 'reception'), 'salary', 2400000);
  end loop;
  r := pg_temp.told(ug, org, sp, m0); if r <> 'all wages not_released / hidden / ' then v := v || ' agency without rates: ' || r; end if;
  -- a property of one person, archived: their pay went to the only property left, open or closed, before and after a refresh
  org := pg_temp.biz(uo, ug, 'fin-g-' || sfx); sp := pg_temp.site(org, ug, 'One'); df := pg_temp.site(org, ug, 'Six');
  bill := pg_temp.person(org, sp, null, 'hourly', 3000); perform pg_temp.worked(bill, sp, d::timestamptz + interval '4 hours', 15) from unnest(array[date '2026-05-06', '2026-06-06']) d;
  for i in 1..6 loop bill := pg_temp.person(org, df, pg_temp.dep(df, 'kitchen'), 'hourly', 1500 + i); perform pg_temp.worked(bill, df, d::timestamptz + interval '4 hours', 15) from unnest(array[date '2026-05-06', '2026-06-06']) d; end loop;
  r := pg_temp.close(uo, org, df, '2026-05-01') || pg_temp.close(uo, org, sp, '2026-05-01'); if r <> '' then v := v || ' close ' || r; end if;
  was := jsonb_build_array(pg_temp.told(ug, org, df, '2026-05-01'), pg_temp.told(ug, org, df, m0));
  if was ->> 0 !~ '^food_drink wages [0-9]+ / known5400 / $' or was ->> 1 <> 'all wages not_released / hidden / ' then v := v || ' two properties: ' || was::text; end if;
  r := pg_temp.as_user(ug, format('update public.locations set archived_at = %L where id = %L returning 1', '2026-01-01', sp)); if r <> '1' then v := v || ' archive ' || r; end if;
  perform private.fin_work_out_month(org, df, '2026-05-01'), private.fin_work_out_month(org, df, m0);
  if was <> jsonb_build_array(pg_temp.told(ug, org, df, '2026-05-01'), pg_temp.told(ug, org, df, m0)) then v := v || ' archived: ' || pg_temp.told(ug, org, df, '2026-05-01') || ' ; ' || pg_temp.told(ug, org, df, m0); end if;
  -- the owner takes the change in: the month was given out once, so nothing is shown any more
  r := pg_temp.again(uo, org, df, '2026-05-01') || pg_temp.told(ug, org, df, '2026-05-01'); if r <> 'all wages reopened / hidden / ' then v := v || ' closed again: ' || r; end if;
  -- the other way round: adding a property
  r := pg_temp.as_user(ug, format('insert into public.locations (organisation_id, name) values (%L, %L) returning name', org, 'Seven'));
  r := pg_temp.told(ug, org, df, '2026-05-01'); if r <> 'all wages reopened / hidden / ' then v := v || ' added: ' || r; end if;
  -- pension for one person above the limit
  org := pg_temp.biz(uo, ug, 'fin-h-' || sfx); sp := pg_temp.site(org, ug, 'Pension'); perform pg_temp.as_user(uo, format('select public.fin_save_settings(%L, %L)', org, '{"pension_bp": 0}'));
  perform pg_temp.person(org, sp, null, 'salary', 480000) from generate_series(1, 5); perform pg_temp.person(org, sp, null, 'salary', 4800000);
  r := pg_temp.close(uo, org, sp, '2026-05-01'); if r <> '' then v := v || ' close ' || r; end if;
  was := jsonb_build_array(pg_temp.told(ug, org, sp, '2026-05-01'), pg_temp.told(ug, org, sp, m0));
  if was ->> 0 !~ '^shared wages [0-9]+ / ' then v := v || ' pension at 0: ' || was::text; end if;
  r := format('select public.fin_save_settings(%L, %L)', org, '{"pension_bp": 10000}'); if pg_temp.as_user(ug, r) not like 'ERR:22023:Only%' then v := v || ' the reader changed the pension;'; end if;
  r := pg_temp.as_user(uo, r); if r <> '' then v := v || ' pension ' || r; end if;
  perform private.fin_work_out_month(org, sp, '2026-05-01'), private.fin_work_out_month(org, sp, m0);
  if was <> jsonb_build_array(pg_temp.told(ug, org, sp, '2026-05-01'), pg_temp.told(ug, org, sp, m0)) then v := v || ' pension at 100%: ' || pg_temp.told(ug, org, sp, m0); end if;
  r := pg_temp.again(uo, org, sp, '2026-05-01') || pg_temp.told(ug, org, sp, '2026-05-01'); if r <> 'all wages reopened / hidden / ' then v := v || ' pension, closed again: ' || r; end if;
  -- Three properties, closed one after another. Another pension percentage in between is nobody's pay: the later ones show. It says nothing new, because the
  -- released amounts are compared with the percentage they were closed with. So two people who earn the same and change places are still found, by the
  -- National Insurance that only one of them has: the sums of wages alone would not find them.
  org := pg_temp.biz(uo, ug, 'fin-q-' || sfx); places := array[pg_temp.site(org, ug, 'One'), pg_temp.site(org, ug, 'Two'), pg_temp.site(org, ug, 'Three')];
  perform pg_temp.person(org, y.l, null, 'salary', 2400000) from unnest(places) y(l), generate_series(1, 7);
  select m.membership_id into bill from public.employee_assignments m join private.pay_rates p on p.membership_id = m.membership_id where m.location_id = places[1] limit 1;
  insert into private.staff_personal (membership_id, organisation_id, date_of_birth) values (bill, org, '2008-01-01') on conflict (membership_id) do update set date_of_birth = excluded.date_of_birth;
  r := pg_temp.close(uo, org, places[1], '2026-05-01') || pg_temp.as_user(uo, format('select public.fin_save_settings(%L, %L)', org, '{"pension_bp": 800}')) || pg_temp.close(uo, org, places[2], '2026-05-01'); if r <> '' then v := v || ' percentage: ' || r; end if;
  r := pg_temp.told(ug, org, places[2], '2026-05-01'); if r !~ '^shared wages [0-9]+ / ' then v := v || ' after another percentage: ' || r; end if;
  perform set_config('request.jwt.claims', '', true);
  update public.employee_assignments m set location_id = places[3] where m.membership_id = bill;
  update public.employee_assignments m set location_id = places[1] where m.id = (select o.id from public.employee_assignments o join private.pay_rates p on p.membership_id = o.membership_id where o.location_id = places[3] and o.membership_id <> bill limit 1);
  r := pg_temp.close(uo, org, places[3], '2026-05-01') || pg_temp.told(ug, org, places[3], '2026-05-01'); if r !~ '^all wages pay_changed' then v := v || ' two who changed places: ' || r; end if;
  -- a department changes while Finance is switched off
  org := pg_temp.biz(uo, ug, 'fin-i-' || sfx); sp := pg_temp.site(org, ug, 'Switched');
  perform pg_temp.person(org, sp, pg_temp.dep(sp, 'kitchen'), 'salary', 2400000 + i) from generate_series(1, 6) i; perform pg_temp.person(org, sp, pg_temp.dep(sp, 'reception'), 'salary', 2500000 + i) from generate_series(1, 5) i;
  perform pg_temp.person(org, sp, pg_temp.dep(sp, 'bar'), 'salary', 5000000);
  r := pg_temp.close(uo, org, sp, '2026-05-01'); if r <> '' then v := v || ' close ' || r; end if;
  was := jsonb_build_array(pg_temp.told(ug, org, sp, '2026-05-01'), pg_temp.told(ug, org, sp, m0));
  if was ->> 0 !~ '^food_drink wages [0-9]+, rooms wages [0-9]+ / ' then v := v || ' two parts: ' || was::text; end if;
  foreach a in array array['disabled_at = now()', 'kind', 'disabled_at = null'] loop
    r := pg_temp.as_user(ug, case when a = 'kind' then format('update public.departments set kind = %L where id = %L returning 1', 'reception', pg_temp.dep(sp, 'bar'))
      else format('update public.organisation_modules set %s where organisation_id = %L and module_key = %L returning 1', a, org, 'finance') end); if r <> '1' then v := v || ' ' || a || ' ' || r; end if;
  end loop;
  perform private.fin_work_out_month(org, sp, '2026-05-01'), private.fin_work_out_month(org, sp, m0);
  if was <> jsonb_build_array(pg_temp.told(ug, org, sp, '2026-05-01'), pg_temp.told(ug, org, sp, m0)) then v := v || ' switched: ' || pg_temp.told(ug, org, sp, m0); end if;
  r := pg_temp.again(uo, org, sp, '2026-05-01') || pg_temp.told(ug, org, sp, '2026-05-01');
  if r <> 'all wages reopened / hidden / ' then v := v || ' switched, closed again: ' || r; end if;
  -- four releases, each with the pay of five people or more changed: R4 - R2 - R3 + R1 was one person's raise
  org := pg_temp.biz(uo, ug, 'fin-j-' || sfx); sp := pg_temp.site(org, ug, 'Four'); ppl4 := '{}';
  for i in 1..12 loop ppl4 := ppl4 || pg_temp.person(org, sp, null, 'hourly', 1000 + i); perform pg_temp.worked(ppl4[i], sp, '2026-05-06 09:00+01', 10); end loop;
  r := ''; k := '';
  foreach a in array array['', '{1,2,3,4,5}', '{6,7,8,9,10}', '{1,2,3,4,5,6,7,8,9,10,12}'] loop
    perform set_config('request.jwt.claims', '', true);
    update private.pay_rates p set amount_pence = 1000 + y.n + case when y.n = any (coalesce(nullif(a, ''), '{}')::int[]) then 100 * y.n else 0 end from unnest(ppl4) with ordinality y(m, n) where p.membership_id = y.m;
    r := r || pg_temp.again(uo, org, sp, '2026-05-01'); k := k || pg_temp.told(ug, org, sp, '2026-05-01') || '; ';
  end loop;
  if r <> '' or k !~ '^shared wages [0-9]+ / known7200 / ; (all wages reopened / hidden / ; ){3}$' then v := v || ' four releases: ' || r || k; end if;
  -- nothing starts it afresh: giving out again, other sources of pay, the module, the property
  foreach a in array array[format('select public.fin_release_wages(%L, %L, %L)', org, sp, '2026-05-01'), format('select public.fin_set_month_status(%L, %L, %L, %L, %L)', org, sp, '2026-05-01', 'open', 'because'),
      format('select public.fin_set_source(%L, %L, %L, %L, null, null, true)', org, sp, 'wages', 'bills'),
      format('select public.fin_save_bill(%L, %L)', org, jsonb_build_object('location_id', sp, 'supplier_name', 'Payroll', 'bill_date', '2026-05-02', 'line', 'wages', 'area', 'shared', 'net_pence', 900000, 'people', 12)),
      'close', 'open', format('update public.organisation_modules set disabled_at = now() where organisation_id = %L and module_key = %L returning 1', org, 'finance'),
      format('update public.organisation_modules set disabled_at = null where organisation_id = %L and module_key = %L returning 1', org, 'finance'),
      format('update public.locations set archived_at = now() where id = %L returning 1', sp), format('update public.locations set archived_at = null where id = %L returning 1', sp),
      format('select public.fin_set_source(%L, %L, %L, %L, null, null, true)', org, sp, 'wages', 'clock'), 'close'] loop
    r := case when a in ('open', 'close') then pg_temp.close(uo, org, sp, '2026-05-01', case a when 'open' then a else 'locked' end) else pg_temp.as_user(uo, a) end;
    if (r like 'ERR%') <> (a like '%fin_release_wages%') then v := v || format(' afresh, %s: %s', left(a, 90), r); end if;
    if a like '%disabled_at = now()%' then continue; end if;
    r := pg_temp.told(ug, org, sp, '2026-05-01'); if r <> 'all wages reopened / hidden / ' then v := v || format(' after %s: %s', left(a, 90), r); end if;
  end loop;
  -- the total of the business and of the year so far have no wages of that month either: the whole row says hidden
  r := pg_temp.as_user(ug, format('select string_agg(distinct source || coalesce(amount_pence::text, %L), %L) from public.fin_profit_and_loss(%L, null, %L, %L) where line = %L and location_id = %L and month = %L', '', ' ', org, '2026-04-01', '2026-05-01', 'wages', sp, '2026-05-01'));
  if r <> 'reopened' then v := v || ' in the year: ' || r; end if;
  -- people given out at one property and then counted at another: the difference was the one who was there already
  org := pg_temp.biz(uo, ug, 'fin-k-' || sfx); sp := pg_temp.site(org, ug, 'First'); df := pg_temp.site(org, ug, 'Second'); ppl4 := '{}';
  for i in 1..5 loop ppl4 := ppl4 || pg_temp.person(org, sp, null, 'salary', 2400000 + i); end loop; perform pg_temp.person(org, df, null, 'salary', 3600000);
  r := pg_temp.close(uo, org, sp, '2026-05-01'); perform set_config('request.jwt.claims', '', true);
  update public.employee_assignments set location_id = df where membership_id = any (ppl4);
  r := r || pg_temp.close(uo, org, df, '2026-05-01') || pg_temp.told(ug, org, sp, '2026-05-01') || pg_temp.told(ug, org, df, '2026-05-01');
  if r !~ '^shared wages [0-9]+ / known0 / all wages pay_changed / hidden / $' then v := v || ' moved after a release: ' || r; end if;
  -- half their time at each: the same pay at both, so the difference is the sixth person
  org := pg_temp.biz(uo, ug, 'fin-l-' || sfx); sp := pg_temp.site(org, ug, 'Half'); df := pg_temp.site(org, ug, 'Other half');
  for i in 1..6 loop bill := pg_temp.person(org, df, null, 'hourly', 1500 + i); perform pg_temp.worked(bill, df, '2026-05-06 09:00+01', 5); if i < 6 then perform pg_temp.worked(bill, sp, '2026-05-07 09:00+01', 5); end if; end loop;
  r := pg_temp.close(uo, org, sp, '2026-05-01') || pg_temp.close(uo, org, df, '2026-05-01') || pg_temp.told(ug, org, sp, '2026-05-01') || pg_temp.told(ug, org, df, '2026-05-01');
  if r <> 'all wages few_people / hidden / all wages few_people / hidden / ' then v := v || ' half at each: ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('S2' || v); end if;

  end if;

  -- S3 nothing the reader does changes what any month says about pay
  -- this one transaction made most of the people: with statistics from before it, private.rls_manageable_members() can take minutes
  analyze public.memberships, public.employee_assignments, public.time_entries;
  if part is distinct from 1 then
  v := ''; org := (select organisation_id from public.locations where id = sites[1]);
  acts := acts || array(select y from unnest(acts) y cross join generate_series(1, 4) where y ~ '^(fin_void_bill|fin_end_regular_cost|pms_)');
  imp := gen_random_uuid(); places := sites || null::uuid; was := '{}';
  foreach sp in array places loop foreach mo in array array[date '2026-05-01', '2026-06-01', '2026-07-01'] loop was := was || jsonb_build_object(coalesce(sp::text, '-') || mo, pg_temp.told(ug, org, sp, mo)); end loop; end loop;
  if (select count(*) from jsonb_each_text(was) y where y.value ~ '[0-9]{5}') < 3 then v := v || ' too little is shown: ' || was::text; end if;
  if exists (select 1 from jsonb_each_text(was) y where y.key !~ '05-01$' and y.value !~ '^all wages not_released') then v := v || ' shown without a release: ' || was::text; end if;
  acts := acts || array(select replace(y, '2026-06', '2026-05') from unnest(acts) y where y like '%2026-06%') || array(select replace(y, '2026-06', '2026-07') from unnest(acts) y where y like '%2026-06%');
  must := array['fin_save_bill', 'fin_void_bill', 'fin_link_bill', 'fin_save_order', 'fin_save_regular_cost', 'fin_end_regular_cost', 'fin_save_settings', 'fin_set_source', 'fin_set_not_used', 'fin_set_month_status', 'fin_set_closed_day',
    'departments', 'locations', 'employee_assignments', 'staff_profiles', 'time_entries', 'organisation_modules', 'pms_save_connection', 'pms_set_rooms', 'pms_set_rooms_from'];
  -- everything once; then again what chance had refused each time (many rounds: they cost nothing once everything was allowed)
  for n in 1..120 loop
    for a in select y from unnest(acts) with ordinality q(y, i) where n = 1 and (part is null or i % 2 = part - 2) or n > 1 and split_part(y, ' ', 1) = any (must) and split_part(y, ' ', 1) <> all (allowed)
        or n > 1 and split_part(y, ' ', 1) = 'fin_save_regular_cost' and 'fin_end_regular_cost' <> all (allowed)
        or n > 1 and split_part(y, ' ', 1) = 'fin_save_bill' and 'fin_link_bill' <> all (allowed) order by random() loop
      exit when v <> '';
      sp := sites[1 + floor(random() * 3)::int]; k := split_part(a, ' ', 1); a := substr(a, length(k) + 2);
      select b.id, case when k = 'fin_void_bill' then b.location_id else sp end into bill, sp from (select 1) z left join private.fin_bills b on b.organisation_id = org and b.location_id is not null and b.voided_at is null order by random() limit 1;
      select c.id, case when k = 'fin_end_regular_cost' then c.location_id else sp end into cost, sp from (select 1) z left join private.fin_regular_costs c on c.organisation_id = org and c.location_id is not null order by random() limit 1;
      sp := coalesce(sp, sites[1]);
      foreach r in array array['@org=' || org, '@loc=' || sp, '@bill=' || coalesce(bill, imp), '@cost=' || coalesce(cost, imp), '@imp=' || imp, '@com=' || com, '@bud=' || bud, '@one=' || ppl[1 + floor(random() * cardinality(ppl))::int],
          '@bar=' || bars[array_position(sites, sp)], '@desk=' || desks[array_position(sites, sp)]] loop
        a := replace(a, split_part(r, '=', 1), quote_literal(split_part(r, '=', 2)));
      end loop;
      if a is null then v := ' no action for ' || k; end if;
      tried := tried + 1; r := pg_temp.as_user(ug, a);
      if r not like 'ERR%' and (r <> '' or k like 'fin%' or k like 'pms%') then allowed := allowed || k; end if;
      if r ~ '^ERR' and r !~ '^ERR:(42501|22023|22P02|23514|23505|P0001)' then v := v || ' ' || a || ': ' || left(r, 200); end if;
      foreach mo in array array[date '2026-05-01', '2026-06-01', '2026-07-01'] loop
        foreach df in array array[sp, null::uuid] loop
          perform private.fin_work_out_month(org, df, mo);
          r := pg_temp.told(ug, org, df, mo);
          -- refused, or not a property of that month any more: nothing is told
          if r ~ 'ERR:42501' or r ~ '^( /|$)' then continue; end if;
          -- the budget is told by another path; a line of it can be switched off, never changed
          if r <> was ->> (coalesce(df::text, '-') || mo) then v := v || format(' after "%s" %s %s said "%s" and says "%s"', left(a, 160), case when df is null then 'the business' else 'the property' end, mo, was ->> (coalesce(df::text, '-') || mo), r); end if;
        end loop;
      end loop;
      if random() < 0.6 then
        perform pg_temp.as_user(ug, format('update public.organisation_modules set disabled_at = null where organisation_id = %L and module_key = %L returning 1', org, m)) from unnest(array['staff', 'time_attendance', 'rota', 'hr_pay', 'finance', 'pms']) m;
        perform pg_temp.as_user(ug, format('update public.locations set archived_at = null where id = any (%L) returning 1', sites));
        perform pg_temp.close(ug, org, sp, d, 'open') from unnest(array[m0, date '2026-07-01']) d;
      end if;
    end loop;
  end loop;
  -- the test does something only if most of them are allowed
  select string_agg(y, ', ') into r from unnest(must) y where y <> all (allowed) and not (y ~ '^pms_set_rooms' and allowed && array['pms_set_rooms', 'pms_set_rooms_from']);
  if v = '' and r is not null then v := ' never allowed: ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('S3' || v); end if;

  end if;

  -- S4 two properties, sixteen people (some at both, or in two parts, for the same time), without National Insurance and pension
  if coalesce(part, 1) = 1 then
  v := '';
  bit_no := 0; update private.fin_employer_rates set ni_bp = 0;
  for n in 1..26 loop
    exit when v <> '';
    org := pg_temp.biz(u2, ug, 'fin-r' || n || '-' || sfx); perform pg_temp.as_user(u2, format('select public.fin_save_settings(%L, %L)', org, '{"pension_bp": 0}'));
    places := array[pg_temp.site(org, ug, 'Left'), pg_temp.site(org, ug, 'Right')]; ppl := '{}';
    for i in 1..16 loop
      sp := places[case when i <= 12 then 1 else 2 end];
      ppl := ppl || pg_temp.person(org, sp, pg_temp.dep(sp, case when random() < 0.6 then 'kitchen' else 'reception' end), 'hourly', 1000 + floor(random() * 3000)::int);
      perform pg_temp.worked(ppl[i], sp, '2026-06-03 09:00+01', 2, 'completed');
      if random() < (case when n % 3 = 0 then 0.9 else 0.15 end) then perform pg_temp.worked(ppl[i], places[case when n % 3 = 0 then case when i <= 12 then 2 else 1 end else 1 + floor(random() * 2)::int end], '2026-06-04 09:00+01', 2, 'completed'); end if;
    end loop;
    for i in 1..7 loop
      perform set_config('request.jwt.claims', '', true);
      -- a few changes at once: a rate, a department, a property, or gone and back
      for x in select ppl[q.p] as m, q.p, q.w from (select p, random() as w, random() as o from generate_series(1, 16) p offset 0) q order by q.o limit case when random() < 0.5 then 1 + floor(random() * 3)::int else 5 + floor(random() * 4)::int end loop
        if i = 1 then exit; end if;
        if x.w < 0.4 then update private.pay_rates set amount_pence = 1000 + floor(random() * 3000)::int where membership_id = x.m;
        elsif x.w < 0.6 then update public.employee_assignments e set department_id = pg_temp.dep(e.location_id, case when random() < 0.5 then 'kitchen' else 'reception' end) where e.membership_id = x.m;
        elsif x.w < 0.85 then
          sp := places[1 + floor(random() * 2)::int];
          update public.time_entries set location_id = sp where membership_id = x.m;
          update public.employee_assignments e set location_id = sp, department_id = pg_temp.dep(sp, 'kitchen') where e.membership_id = x.m;
        else update public.time_entries t set clock_in_at = t.clock_in_at + d.i, clock_out_at = t.clock_out_at + d.i from (select case when bool_or(clock_in_at < '2026-07-01') then interval '92 days' else interval '-92 days' end as i from public.time_entries where membership_id = x.m) d where membership_id = x.m; end if;
      end loop;
      -- or everybody goes to one of the properties
      if i > 1 and random() < 0.15 then
        sp := places[1 + floor(random() * 2)::int];
        update public.time_entries set location_id = sp where membership_id = any (ppl);
        update public.employee_assignments e set location_id = sp, department_id = pg_temp.dep(sp, 'kitchen') where e.membership_id = any (ppl);
      end if;
      foreach sp in array places loop
        k := (array['again', 'again', 'close', 'reader closes', 'give out', 'reopen', 'budget', 'nothing'])[1 + floor(random() * 8)::int];
        r := case k when 'again' then pg_temp.again(u2, org, sp, m0) when 'close' then pg_temp.close(u2, org, sp, m0) when 'reader closes' then pg_temp.close(ug, org, sp, m0)
          when 'give out' then pg_temp.accept(u2, format('select public.fin_release_wages(%L, %L, %L)', org, sp, m0)) when 'reopen' then pg_temp.close(u2, org, sp, m0, 'open')
          when 'budget' then pg_temp.as_user(case when random() < 0.5 then u2 else ug end, format('select public.fin_start_budget(%L, %L)', org, jsonb_build_object('location_id', sp, 'year', 2027, 'name', 'From June', 'from', 'year_before'))) else '' end;
        if r like 'ERR%' and r !~ 'cannot be closed yet|already has this status|Close the month first|given out|were decided' then v := v || ' ' || k || ' ' || r; end if;
        if k = 'budget' and random() < 0.7 then
          perform set_config('request.jwt.claims', '', true);
          update private.fin_budgets set status = 'replaced' where organisation_id = org and location_id = sp and status = 'approved';
          update private.fin_budgets set status = 'approved', approved_at = now() where id = r::uuid;
        end if;
        v := v || pg_temp.keep(ug, org, sp, m0, ppl);
      end loop;
      -- no budget says anything about pay
      for x in select b.id, b.location_id from private.fin_budgets b where b.organisation_id = org loop
        r := pg_temp.as_user(ug, format('select string_agg(coalesce(y ->> %L, y ->> %L), %L) from jsonb_array_elements((public.fin_budget(%L, %L) -> %L) || (public.fin_budget_rows(%L, %L, %L, %L) -> %L)) y where y ->> %L in (%L, %L, %L)',
          'amount_pence', 'base_pence', ' ', org, x.id, 'lines', org, x.location_id, '2027-06-01', '2027-06-01', 'rows', 'line', 'wages', 'employer_costs', 'agency'));
        if r <> '' then v := v || ' a budget says ' || left(r, 200); end if;
      end loop;
      exit when v <> '';
    end loop;
    r := pg_temp.small(org); if r is not null then v := v || format(' round %s: %s', n, r); end if;
  end loop;
  select count(*) into bit_no from seen;
  if v = '' and bit_no < 12 then v := ' too little is shown: ' || bit_no; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('S4' || v); end if;

  -- S5 a release that hides one agency worker, beside a budget that started from the same records
  v := ''; org := pg_temp.biz(uo, ug, 'fin-m-' || sfx); sp := pg_temp.site(org, ug, 'Budgets');
  for i in 1..6 loop bill := pg_temp.person(org, sp, pg_temp.dep(sp, 'kitchen'), 'hourly', 1500 + i); perform pg_temp.worked(bill, sp, '2026-05-06 09:00+01', 10); end loop;
  bill := pg_temp.person(org, sp, pg_temp.dep(sp, 'kitchen'), 'hourly', 2600, null, 'agency'); perform pg_temp.worked(bill, sp, '2026-05-06 09:00+01', 10);
  r := pg_temp.close(uo, org, sp, '2026-05-01') || pg_temp.told(ug, org, sp, '2026-05-01'); if r !~ '^all wages few_agency, food_drink wages [0-9]+ / hidden / $' then v := v || ' release ' || r; end if;
  k := format('select string_agg(distinct coalesce(y ->> %L, y ->> %L), %L) from jsonb_array_elements((public.fin_budget(%L, %%L) -> %L) || (public.fin_budget_rows(%L, %L, %L, %L) -> %L)) y where y ->> %L in (%L, %L, %L) and y ->> %L = %L',
    'amount_pence', 'source', ' ', org, 'lines', org, sp, '2027-05-01', '2027-05-01', 'rows', 'line', 'wages', 'employer_costs', 'agency', 'month', '2027-05-01');
  bud := pg_temp.as_user(uo, format('select public.fin_start_budget(%L, %L)', org, jsonb_build_object('location_id', sp, 'year', 2027, 'name', 'From the records', 'from', 'year_before')))::uuid;
  r := pg_temp.as_user(ug, format(k, bud)); if r <> 'budget_not_filled_in budget_wages' then v := v || ' a draft: ' || r; end if;
  perform set_config('request.jwt.claims', '', true); update private.fin_budgets set wage_people = 9, status = 'sent', sent_by = author, sent_at = now() where id = bud;
  update private.fin_budget_lines set amount_pence = coalesce(amount_pence, 0), base_pence = coalesce(base_pence, 0) where budget_id = bud;
  r := pg_temp.as_user(ug, format(k, bud)); if r <> 'budget_wages' then v := v || ' waiting: ' || r; end if;
  r := pg_temp.as_user(ug, format('select public.fin_move_budget(%L, %L, %L, null, true, %s)', org, bud, 'approved', (select revision from private.fin_budgets where id = bud))); if r <> '' then v := v || ' approve ' || r; end if;
  r := pg_temp.as_user(ug, format(k, bud)); if r <> 'budget_wages' then v := v || ' approved: ' || r; end if;
  -- the Rota shows its weekly amounts to everybody who plans it
  r := pg_temp.as_user(uo, format('select count(*) from public.fin_budget_to_rota(%L, %L, true, true)', org, bud)); if r not like 'ERR:22023%records%' then v := v || ' to the Rota: ' || r; end if;
  -- the reader copies it, and starts one of their own: their own amounts, in the budget they are writing, and no others
  bud := pg_temp.as_user(ug, format('select public.fin_start_budget(%L, %L)', org, jsonb_build_object('location_id', sp, 'year', 2027, 'name', 'Mine', 'from', 'budget', 'budget_id', bud, 'reason', 'Mine')))::uuid;
  r := pg_temp.as_user(ug, format(k, bud)); if r <> 'budget_wages' then v := v || ' a copy: ' || r; end if;
  bud := pg_temp.as_user(ug, format('select public.fin_start_budget(%L, %L)', org, jsonb_build_object('location_id', sp, 'year', 2027, 'name', 'Records', 'from', 'year_before')))::uuid;
  r := pg_temp.as_user(ug, format(k, bud)); if r <> 'budget_not_filled_in budget_wages' then v := v || ' from the records: ' || r; end if;
  bud := pg_temp.as_user(ug, format('select public.fin_start_budget(%L, %L)', org, jsonb_build_object('location_id', sp, 'year', 2027, 'name', 'Empty', 'from', 'empty')))::uuid;
  r := pg_temp.as_user(ug, format('select public.fin_save_budget_lines(%L, %L, %L)', org, bud, format('[{"area": "food_drink", "line": "wages", "how": "typed", "months": [7,7,7,7,7,7,7,7,7,7,7,7]}, {"area": "shared", "line": "wages", "remove": true, "seen": %s}]',
    (select max(l.revision) from private.fin_budget_lines l where l.budget_id = bud and l.line = 'wages'))));
  if r <> '' then v := v || ' typing: ' || r; end if;
  r := pg_temp.as_user(ug, format(k, bud)); if r <> '7 budget_wages' then v := v || ' typed by themselves: ' || r; end if;
  perform set_config('request.jwt.claims', '', true); update private.fin_budgets set status = 'replaced' where organisation_id = org and status = 'approved';
  update private.fin_budgets set status = 'approved', approved_at = now() where id = bud;
  r := pg_temp.as_user(ug, format(k, bud)); if r <> 'budget_wages' then v := v || ' typed, and approved: ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('S5' || v); end if;

  end if;

  n := case part when 1 then 4 when 2 then 1 when 3 then 1 else 5 end;
  if cardinality(fails) > 0 or passed <> n then raise exception 'FINANCE PAY SWITCHES TESTS FAILED (%/%): %', passed, n, array_to_string(fails, ' | '); end if;
  raise exception 'FINANCE PAY SWITCHES TESTS PASSED (%/%), % actions tried', passed, n, tried;
end;
$t$;
