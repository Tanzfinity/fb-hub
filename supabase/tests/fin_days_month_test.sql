-- Taventra Hub · Finance Part 3, 4/8: the days and their month.
-- Plan: docs/superpowers/plans/2026-12-27-finance-part-3-daily-close-gross-profit.md, task 4.
-- Self-rolling-back. success → "FINANCE MONTH OF DAYS TESTS PASSED (8/8)". Local database only.
do $t$
declare
  sfx text := substr(md5(random()::text), 1, 8);
  org uuid; org_b uuid; loc uuid; loc2 uuid; loc_b uuid; r_bills uuid; r_manage uuid; r_count uuid; till uuid; till2 uuid; ev uuid; tr uuid; j jsonb;
  v text; r text; k text; n int; d date; due bigint; passed int := 0; fails text[] := '{}';
  uo uuid := gen_random_uuid(); ug uuid := gen_random_uuid(); ubills uuid := gen_random_uuid(); um uuid := gen_random_uuid(); ub uuid := gen_random_uuid(); uc uuid := gen_random_uuid(); uc2 uuid := gen_random_uuid();
begin
  execute $f$
    create function pg_temp.as_user(p_uid uuid, p_sql text, p_aal text default 'aal2') returns text language plpgsql as $b$
    declare r text;
    begin
      perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated', 'aal', p_aal)::text, true);
      begin
        perform set_config('role', 'authenticated', true);
        execute p_sql into r;
        perform set_config('role', 'none', true), set_config('request.jwt.claims', '', true);
        return coalesce(r, '');
      exception when others then
        perform set_config('role', 'none', true), set_config('request.jwt.claims', '', true);
        get stacked diagnostics r = pg_exception_detail; return 'ERR:' || sqlstate || ':' || sqlerrm || r;
      end;
    end $b$;
  $f$;
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select u, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'fin-' || substr(u::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[uo, ug, ubills, um, ub, uc, uc2]) u;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;
  perform pg_temp.as_user(uo, format('select id from public.create_organisation(%L, %L, %L, %L)', 'Fin Org A', 'fin-a-' || sfx, '{hotel}', 'Site A'));
  perform pg_temp.as_user(ub, format('select id from public.create_organisation(%L, %L, %L, %L)', 'Fin Org B', 'fin-b-' || sfx, '{hotel}', 'Site B'));
  select id into org from public.organisations where slug = 'fin-a-' || sfx;
  select id into org_b from public.organisations where slug = 'fin-b-' || sfx;
  select id into loc from public.locations where organisation_id = org;
  select id into loc_b from public.locations where organisation_id = org_b;
  insert into public.locations (organisation_id, name) values (org, 'Site Two') returning id into loc2;
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source) values (org, 'module', 'finance', 'manual'), (org_b, 'module', 'finance', 'manual');
  insert into public.organisation_modules (organisation_id, module_key) values (org, 'finance'), (org_b, 'finance');
  insert into public.roles (organisation_id, key, name) values (org, 'fin_bills_' || sfx, 'Bills only') returning id into r_bills;
  insert into public.roles (organisation_id, key, name) values (org, 'fin_manage_' || sfx, 'Manages one property') returning id into r_manage;
  insert into public.roles (organisation_id, key, name) values (org, 'fin_count_' || sfx, 'Counts tills') returning id into r_count;
  insert into public.role_permissions (organisation_id, role_id, permission_key)
  select org, r_bills, x from unnest(array['finance.view', 'finance.bills', 'locations.access_all']) x
  union all select org, r_manage, x from unnest(array['finance.view', 'finance.manage']) x
  union all select org, r_count, 'finance.count_till';
  insert into public.memberships (organisation_id, user_id, role_id)
  select org, ug, r2.id from public.roles r2 where r2.organisation_id = org and r2.key = 'general_manager' union all select org, ubills, r_bills union all select org, um, r_manage
  union all select org, uc, r_count union all select org, uc2, r_count;
  insert into public.employee_assignments (organisation_id, membership_id, location_id)
  select org, m.id, loc from public.memberships m where m.organisation_id = org and m.user_id in (ug, um, uc, uc2);


  update public.profiles p set full_name = x.name from (values (ug, 'Gita'), (ubills, 'Priya'), (uc, 'Jack')) x(id, name) where p.id = x.id;
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source) values (org, 'module', 'events', 'manual');
  insert into public.organisation_modules (organisation_id, module_key) values (org, 'events');
  perform pg_temp.as_user(uo, format('select public.fin_save_close_setup(%L, %L, %L)', org, loc, '{"from_day": "2026-03-01", "pay_types": [], "second_person": false}'));
  till := pg_temp.as_user(uo, format('select public.fin_save_till(%L, %L, null, %L, 20000, false)', org, loc, 'Restaurant till'))::uuid;
  till2 := pg_temp.as_user(uo, format('select public.fin_save_till(%L, %L, null, %L, 5000, false)', org, loc, 'Bar till'))::uuid;
  update private.fin_tills t set created_at = date '2026-02-01' + case when t.id = till then 0 else 1 end where organisation_id = org;
  execute $f$
    create function pg_temp.hand(p_uid uuid, p_org uuid, p_till uuid, p_day date, p_payload jsonb) returns text language sql as $b$
      select pg_temp.as_user(p_uid, format('select public.fin_hand_in_count(%L, %L, %L, gen_random_uuid(), %L)', p_org, p_till, p_day, p_payload), 'aal1') $b$;
    create function pg_temp.day(p_uid uuid, p_org uuid, p_loc uuid, p_day date) returns jsonb language plpgsql as $b$
      declare r text := pg_temp.as_user(p_uid, format('select public.fin_day(%L, %L, %L)', p_org, p_loc, p_day));
      begin return case when r like 'ERR%' then jsonb_build_object('error', r) else r::jsonb end; end $b$;
    -- what a screen does: opens the day, then sends what it showed
    create function pg_temp.act(p_uid uuid, p_org uuid, p_loc uuid, p_day date, p_what text, p_with text default null) returns text language plpgsql as $b$
      declare j jsonb := pg_temp.day(p_uid, p_org, p_loc, p_day); r text;
      begin
        r := pg_temp.as_user(p_uid, case p_what
          when 'save' then format('select public.fin_save_day(%L, %L, %L, %L, %L)', p_org, p_loc, p_day, p_with, j ->> 'revision')
          when 'hand' then format('select public.fin_hand_in_day(%L, %L, %L, %L)', p_org, p_loc, p_day, j ->> 'revision')
          when 'back' then format('select public.fin_send_back_day(%L, %L, %L, %L, %L)', p_org, p_loc, p_day, p_with, j ->> 'revision')
          when 'close' then format('select public.fin_close_day(%L, %L, %L, %L, %L)', p_org, p_loc, p_day, j ->> 'revision', j ->> 'seen')
          when 'open' then format('select public.fin_reopen_day(%L, %L, %L, %L, %L)', p_org, p_loc, p_day, p_with, j ->> 'revision') end);
        return r;
      end $b$ $f$;
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source) values (org, 'module', 'spa', 'manual'); insert into public.organisation_modules (organisation_id, module_key) values (org, 'spa');
  execute $f$
    create function pg_temp.lock(p_uid uuid, p_org uuid, p_loc uuid, p_month date, p_status text, p_more text default ', p_hidden => ''hidden people_not_typed''') returns text language sql as $b$
      select pg_temp.as_user(p_uid, format('select public.fin_set_month_status(%L, %L, %L, %L, ''because''%s)', p_org, p_loc, p_month, p_status, p_more)) $b$;
    create function pg_temp.f(p_org uuid, p_loc uuid, p_month date, p_line text) returns bigint language plpgsql as $b$
      begin perform private.fin_work_out_month(p_org, p_loc, p_month); return (select sum(x.amount_pence) from private.fin_month_rows x where x.location_id = p_loc and x.month = p_month and x.line = p_line); end $b$;
    -- the whole of a day by one person: sales, tills, sign
    create function pg_temp.whole_day(p_uid uuid, p_org uuid, p_loc uuid, p_t1 uuid, p_t2 uuid, p_day date, p_sales jsonb) returns text language plpgsql as $b$
      declare r text; due bigint;
      begin
        r := pg_temp.act(p_uid, p_org, p_loc, p_day, 'save', jsonb_build_object('sales', p_sales)::text); if r like 'ERR%' then return r; end if;
        due := (pg_temp.day(p_uid, p_org, p_loc, p_day) #>> '{figures,totals,to_account_for}')::bigint;
        r := pg_temp.act(p_uid, p_org, p_loc, p_day, 'save', jsonb_build_object('payments', jsonb_build_array(jsonb_build_object('kind', 'cash', 'till_id', p_t1, 'pence', due), jsonb_build_object('kind', 'cash', 'till_id', p_t2, 'pence', 0)))::text); if r like 'ERR%' then return r; end if;
        r := pg_temp.hand(p_uid, p_org, p_t1, p_day, jsonb_build_object('notes', '{}'::jsonb, 'coins_pence', due + 20000)); if r like 'ERR%' then return r; end if;
        r := pg_temp.hand(p_uid, p_org, p_t2, p_day, '{"notes": {}, "coins_pence": 5000}'); if r like 'ERR%' then return r; end if;
        return pg_temp.act(p_uid, p_org, p_loc, p_day, 'close');
      end $b$ $f$;
  perform pg_temp.as_user(uo, format('select public.fin_set_not_used(%L, %L, %L, ''not_used'')', org, l, x.key)) from unnest(array[loc, loc2]) l, private.fin_lines x where x.section in ('stock', 'wages', 'direct', 'shared', 'property');
  perform pg_temp.as_user(uo, format('select public.fin_set_source(%L, %L, %L, %L, null, null, true)', org, l, 'wages', 'bills')) from unnest(array[loc, loc2]) l;
  perform pg_temp.as_user(uo, format('select public.fin_save_regular_cost(%L, %L)', org, jsonb_build_object('location_id', l, 'name', 'Payroll', 'line', 'wages', 'area', 'shared', 'net_pence', 100000, 'from_month', '2026-01-01'))) from unnest(array[loc, loc2]) l;
  perform pg_temp.as_user(uo, format('select public.fin_save_sales(%L, %L, %L, %L, 5000)', org, loc, x, '2026-03-01')) from unnest(array['sales_food_drink', 'sales_rooms']) x;
  insert into public.spa_treatments (organisation_id, location_id, name, minutes, price_pence, vat_rate_bp) values (org, loc, 'Facial', 60, 3333, 2000) returning id into tr;

  -- M1 thirty closed days are the month, by type of sale, to the penny; the hours after midnight, a treatment late on the last day and an event too
  v := '';
  for i in 0..29 loop
    d := date '2026-04-01' + i;
    insert into public.spa_appointments (organisation_id, location_id, treatment_id, guest_name, starts_at, ends_at, status, price_pence, vat_rate_bp, source)
    select org, loc, tr, 'Ann', (d + time '23:15' - g * interval '1 hour') at time zone 'Europe/London', (d + time '23:55' - g * interval '1 hour') at time zone 'Europe/London', 'completed', 3333 + 7 * i, 2000, 'manual' from generate_series(0, i % 4) g;
    if i % 7 = 3 then
      insert into public.ev_events (organisation_id, location_id, title, event_type, status, starts_at, ends_at, guests, completed_at) values (org, loc, 'Party', 'party', 'completed', d + time '18:00', d + time '23:00', 20, now()) returning id into ev;
      insert into public.ev_invoices (organisation_id, location_id, event_id, kind, seq, number, content, total_pence, issued_on, due_on) values (org, loc, ev, 'final', 100 + i, 'M-' || i, jsonb_build_object('vat', jsonb_build_object('net_pence', 83333 + i)), 100000 + i, d, d);
    end if;
    insert into public.sales_records (organisation_id, location_id, day, starts_at, stream, source, net_pence) values (org, loc, d + 1, (d + 1 + time '01:00') at time zone 'Europe/London', 'rooms', 'square', 5001 + i);
    r := pg_temp.whole_day(uo, org, loc, till, till2, d, jsonb_build_object('food_drink', jsonb_build_object('net_pence', 100001 + 13 * i, 'vat_pence', 20000), 'rooms', '{"vat_pence": 1000}'::jsonb));
    if r <> '1' then v := v || ' ' || d || ' ' || r; exit; end if;
  end loop;
  for k, due in select e ->> 'stream', sum((e ->> 'net_pence')::bigint) from private.fin_day_closes z cross join lateral jsonb_array_elements(z.figures -> 'sales') e where z.location_id = loc and e ->> 'net_pence' is not null group by 1 loop
    n := pg_temp.f(org, loc, '2026-04-01', 'sales_' || k);
    if n is distinct from due then v := v || format(' %s: days %s, month %s', k, due, n); end if;
    v := v || case when due = 0 then ' none of ' || k else '' end;
  end loop;
  if (select count(distinct e ->> 'stream') from private.fin_day_closes z cross join lateral jsonb_array_elements(z.figures -> 'sales') e where z.location_id = loc and e ->> 'net_pence' is not null) <> 4 then v := v || ' not four types'; end if;
  if exists (select 1 from private.fin_days_changed(org, loc, '2026-04-01', '2026-04-30')) then v := v || ' changed'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('M1' || v); end if;

  -- M2 three treatments of £33.33 with VAT are £27.78 each: the same by day and by month
  v := '';
  insert into public.spa_appointments (organisation_id, location_id, treatment_id, guest_name, starts_at, ends_at, status, price_pence, vat_rate_bp, source)
  select org, loc, tr, 'Bea', date '2026-03-10' + g + time '10:00', date '2026-03-10' + g + time '11:00', 'completed', 3333, 2000, 'manual' from generate_series(0, 2) g;
  n := pg_temp.f(org, loc, '2026-03-01', 'sales_spa'); if n is distinct from 8334 then v := v || ' month ' || coalesce(n, -1); end if;
  select sum(s.net_pence) into n from private.fin_sales_of_days(org, loc, '2026-03-01', '2026-03-31') s where s.stream = 'spa'; if n <> 8334 then v := v || ' days ' || n; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('M2' || v); end if;

  -- M4 a closed day whose sales changed stops the month, by name; opened, looked at and closed again, the month closes
  v := '';
  insert into public.sales_records (organisation_id, location_id, day, starts_at, stream, source, net_pence) values (org, loc, '2026-04-10', '2026-04-10 12:00+01', 'rooms', 'square', 700);
  r := pg_temp.lock(uo, org, loc, '2026-04-01', 'locked', ', true, ''hidden people_not_typed'', true'); if r not like 'ERR:22023%changed after%10/04/2026%' or r ~ '11/04' then v := v || ' locked ' || r; end if;
  j := pg_temp.as_user(uo, format('select public.fin_close_left(%L, %L)', org, '2026-04-01'))::jsonb;
  if j #> '{0,changed}' is distinct from '["2026-04-10"]' or j #> '{0,open}' <> '[]' or jsonb_array_length(j) <> 1 then v := v || ' left ' || j::text; end if;
  r := pg_temp.lock(uo, org, loc, '2026-04-01', 'provisional'); if r <> '' then v := v || ' provisional ' || r; end if;
  r := pg_temp.act(uo, org, loc, '2026-04-10', 'open', 'A late sale'); if r like 'ERR%' then v := v || ' open ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('M4' || v); end if;

  -- M3 a month with days that are not closed names them and asks; a day on which the property was closed is not one of them
  v := '';
  r := pg_temp.lock(uo, org, loc, '2026-04-01', 'locked', ', true'); if r not like 'ERR:22023%not closed%10/04/2026%' or r ~ '09/04' then v := v || ' not asked ' || r; end if;
  r := pg_temp.lock(uo, org, loc, '2026-04-01', 'locked', ', true, ''hidden people_not_typed'', true'); if r <> '' then v := v || ' said yes ' || r; end if;
  if (select m.open_days from private.fin_latest_months(org) m where m.location_id = loc and m.month = '2026-04-01') is distinct from '{2026-04-10}'::date[] then v := v || ' not kept'; end if;
  j := pg_temp.as_user(uo, format('select public.fin_close_left(%L, %L)', org, '2026-04-01'))::jsonb; if j #>> '{0,confirmed}' is distinct from '1' or j #> '{0,open}' <> '[]' then v := v || ' reads ' || j::text; end if;
  -- before the first day of daily close nothing is asked
  perform pg_temp.as_user(uo, format('select public.fin_save_close_setup(%L, %L, %L)', org, loc, '{"from_day": "2026-03-30"}'));
  perform pg_temp.as_user(uo, format('select public.fin_set_closed_day(%L, %L, %L, %L)', org, loc, '2026-03-30', 'Refit'));
  r := pg_temp.lock(uo, org, loc, '2026-03-01', 'locked', ', true'); if r not like 'ERR:22023%not closed: 31/03/2026.%' then v := v || ' March ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('M3' || v); end if;

  -- M5 a property without daily close is asked nothing new, and is not listed
  v := '';
  perform pg_temp.as_user(uo, format('select public.fin_save_sales(%L, %L, %L, %L, 5000)', org, loc2, 'sales_other', '2026-05-01'));
  r := pg_temp.lock(uo, org, loc2, '2026-05-01', 'locked'); if r <> '' then v := v || ' ' || r; end if;
  if (select m.open_days from private.fin_latest_months(org) m where m.location_id = loc2) is not null then v := v || ' days'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('M5' || v); end if;

  -- M6 a closed month keeps its figures, whatever comes later
  v := '';
  select m.rows::text into k from private.fin_latest_months(org) m where m.location_id = loc and m.month = '2026-04-01';
  update public.spa_appointments s set price_pence = 1 where s.organisation_id = org; perform pg_temp.f(org, loc, '2026-04-01', 'sales_spa');
  if (select m.rows::text from private.fin_latest_months(org) m where m.location_id = loc and m.month = '2026-04-01') is distinct from k then v := v || ' changed'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('M6' || v); end if;

  -- M7 a day that is handed in is told to who may sign there: once on one day, no amount, not to who counted, who handed it in, who may not sign or another property
  v := ''; d := '2026-05-05';
  perform pg_temp.as_user(uo, format('select public.fin_save_close_setup(%L, %L, %L)', org, loc, '{"second_person": true}'));
  insert into public.role_permissions (organisation_id, role_id, permission_key) select org, m.role_id, x from public.memberships m cross join unnest(array['finance.view', 'finance.close_day']) x where m.organisation_id = org and m.user_id = uc;
  delete from public.notifications q where q.organisation_id = org;
  r := pg_temp.act(ubills, org, loc, d, 'save', jsonb_build_object('sales', '{"food_drink": {"net_pence": 10000, "vat_pence": 2000}, "rooms": {"net_pence": 0}}'::jsonb, 'payments', jsonb_build_array(jsonb_build_object('kind', 'cash', 'till_id', till, 'pence', 12000), jsonb_build_object('kind', 'cash', 'till_id', till2, 'pence', 0)))::text);
  perform pg_temp.hand(uc, org, till, d, '{"notes": {}, "coins_pence": 32000}'), pg_temp.hand(uc, org, till2, d, '{"notes": {}, "coins_pence": 5000}');
  r := pg_temp.act(ubills, org, loc, d, 'hand'); if r like 'ERR%' then v := v || ' hand in ' || r; end if;
  select string_agg(p.x, ' ' order by p.x) into r from public.notifications q join (values (uo, 'owner'), (ug, 'gm'), (ubills, 'bills'), (um, 'manage'), (uc, 'counter'), (uc2, 'counter2')) p(id, x) on p.id = q.recipient_id where q.organisation_id = org;
  if r is distinct from 'counter2 gm owner' then v := v || ' told ' || coalesce(r, 'nobody'); end if;
  if exists (select 1 from public.notifications q where q.organisation_id = org and (q.title <> 'Tuesday 05/05/2026 is ready to sign' or q.body <> 'Site A' or q.link not like '%/finance/daily-close/' || loc || '/2026-05-05')) then v := v || ' words ' || (select q.title || q.body || q.link from public.notifications q where q.organisation_id = org limit 1); end if;
  r := pg_temp.act(ug, org, loc, d, 'back', 'Look again'); r := pg_temp.act(ubills, org, loc, d, 'hand'); if r like 'ERR%' then v := v || ' again ' || r; end if;
  if (select count(*) from public.notifications q where q.organisation_id = org and q.recipient_id = ug) <> 1 then v := v || ' told twice'; end if;
  j := pg_temp.as_user(ug, format('select public.fin_close_left(%L, %L)', org, '2026-05-01'))::jsonb;
  if j #> '{0,to_sign}' is distinct from '[{"day": "2026-05-05", "mine": true}]' then v := v || ' to sign ' || j::text; end if;
  j := pg_temp.as_user(uc, format('select public.fin_close_left(%L, %L)', org, '2026-05-01'))::jsonb; if j #> '{0,to_sign,0,mine}' is distinct from 'false' then v := v || ' the counter ' || j::text; end if;
  r := pg_temp.as_user(ub, format('select public.fin_close_left(%L, %L)', org, '2026-05-01')); if r not like 'ERR:42501%' then v := v || ' another business ' || r; end if;
  r := pg_temp.as_user(ug, format('select public.fin_close_left(%L, %L)', org, '2026-05-01'), 'aal1'); if r not like 'ERR:42501%' then v := v || ' one step ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('M7' || v); end if;

  -- M8 a business that shows the till report while somebody counts: the counter reads the amount expected, and nobody does where it is hidden
  v := '';
  j := pg_temp.as_user(uc, format('select public.fin_my_tills(%L, %L)', org, d), 'aal1')::jsonb; if j::text ~ 'expected' then v := v || ' shown while hidden'; end if;
  perform pg_temp.as_user(uo, format('select public.fin_save_close_setup(%L, %L, %L)', org, loc, '{"hide_report": false}'));
  j := pg_temp.as_user(uc, format('select public.fin_my_tills(%L, %L)', org, d), 'aal1')::jsonb;
  if jsonb_path_query_array(j, '$.properties[*].tills[*].expected_pence') <> '[32000, 5000]' then v := v || ' ' || j::text; end if;
  j := pg_temp.as_user(uc, format('select public.fin_my_tills(%L, %L)', org, d + 1), 'aal1')::jsonb; if j::text ~ 'expected' then v := v || ' before a report is typed'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('M8' || v); end if;

  if cardinality(fails) = 0 and passed = 8 then raise exception 'FINANCE MONTH OF DAYS TESTS PASSED (8/8)';
  else raise exception 'FINANCE MONTH OF DAYS TESTS FAILED (%/8): %', passed, array_to_string(fails, ' | '); end if;
end $t$;
