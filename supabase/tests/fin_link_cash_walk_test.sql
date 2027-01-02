-- Taventra Hub · Finance Part 5, 3/5: a walk. What people do with bills, orders, deliveries, monthly costs, bank accounts and the connection, in a random order, here and in Xero.
-- After every step the cash flow is held against a sum of its own, made from what really happened: every bill, payment and account once.
-- LOCAL HARNESS AND CI ONLY: it sets the day and turns the switches on (rolled back); never run it on live. A failure names its seed and its steps: call run(seed, steps) to see it again.
-- Self-rolling-back. success → "FINANCE LINK CASH WALK TESTS PASSED (8/8)".
do $t$
declare
  sfx text := substr(md5(random()::text), 1, 8);
  seeds constant integer[] := array[1, 2, 3, 4, 5, 6, 7, 8]; steps constant integer := 42;
  s integer; r text; passed integer := 0; fails text[] := '{}';
begin
  execute $f$
    create function pg_temp.r(p_user uuid, p_sql text, p_role text default 'authenticated') returns text language plpgsql as $b$
    declare o text;
    begin
      perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', p_role, 'aal', 'aal2')::text, true), set_config('role', p_role, true);
      begin execute p_sql into o; exception when others then o := 'ERR ' || sqlstate || ' ' || sqlerrm; end;
      perform set_config('role', 'none', true), set_config('request.jwt.claims', '', true);
      return coalesce(o, '');
    end $b$;
    create function pg_temp.dice(n integer) returns integer language sql volatile as $b$ select 1 + floor(random() * n)::integer $b$;
  $f$;
  -- what really is: bills in Xero (x), what Taventra Hub was told of them at the last reading (seen), bills typed here (t), and the rest
  create temp table x_bills (id text primary key, kind text, supplier text, day date, due date, total bigint, vat bigint, owed bigint) on commit drop;
  create temp table x_pays (bill text, day date, seen date, pence bigint) on commit drop;
  create temp table seen_bills (like x_bills) on commit drop;
  create temp table seen_pays (like x_pays) on commit drop;
  create temp table t_bills (id uuid, day date, due date, total bigint, owed bigint, since integer) on commit drop;
  create temp table left_bills (like x_bills, since integer) on commit drop;   -- what was read, and no longer is since step
  create temp table t_pays (bill uuid, day date, pence bigint) on commit drop;
  create temp table others (kind text, price bigint, day date) on commit drop;   -- orders, monthly costs and deliveries
  -- a bank account is one row, whatever it is called and wherever it is known. known: the last balance that Taventra Hub was given
  create temp table banks (n integer, here text, there text, was text, real bigint, known bigint, known_on date, by_hand boolean default false, closed boolean default false) on commit drop;

  execute $f$
    -- the bills of Xero are no longer read from p_was on, or only from a later day: what the last reading had stays behind there
    create function pg_temp.leave(p_was date, p_now date, p_read boolean, p_step integer) returns void language plpgsql as $b$
    begin
      if p_was is null or coalesce(p_now, 'infinity') <= p_was then return; end if;
      if p_read then delete from left_bills z where z.day >= p_was and not exists (select 1 from seen_bills q where q.id = z.id and q.day >= p_was); end if;
      update left_bills z set day = q.day, total = q.total from seen_bills q where q.id = z.id and q.day >= p_was and q.day < coalesce(p_now, 'infinity');
      insert into left_bills select q.*, p_step from seen_bills q where q.day >= p_was and q.day < coalesce(p_now, 'infinity') and not exists (select 1 from left_bills z where z.id = q.id);
    end $b$;
  $f$;

  execute $f$
    create function pg_temp.run(p_seed integer, p_steps integer, p_sfx text) returns text language plpgsql as $b$
    declare
      u uuid := gen_random_uuid(); o uuid; c uuid; h uuid; l uuid; k uuid; i uuid; su uuid; it uuid; r text; op integer; n integer := 0; m integer; y record; did text := ''; x text;
      today date := '2027-01-04'; v_from date; on_ boolean := false; bank boolean := false; v_read date; v_open date; e date; j jsonb; b record; want bigint; got bigint; w text; v_answers jsonb; d date; p bigint; v_ext text; v_was date; v_read_ boolean := false;
    begin
      perform setseed(p_seed / 1000.0), set_config('test.today', today::text, true);
      truncate x_bills, x_pays, seen_bills, seen_pays, left_bills, t_bills, t_pays, others, banks;
      insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at) values (u, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'fw-' || p_seed || '-' || p_sfx || '@example.test', now(), now(), now());
      insert into public.access_grants (email) select email from auth.users where id = u on conflict do nothing;
      o := pg_temp.r(u, format('select id from public.create_organisation(''FW'', %L, ''{hotel}'', ''Inn'')', 'fw-' || p_seed || '-' || p_sfx))::uuid;
      insert into public.subscription_entitlements (organisation_id, kind, module_key, source) select o, 'module', q, 'manual' from unnest(array['finance', 'stock']) q;
      insert into public.organisation_modules (organisation_id, module_key) select o, q from unnest(array['finance', 'stock']) q on conflict do nothing;
      select z.id into h from public.locations z where z.organisation_id = o;
      insert into private.fin_companies (organisation_id, name) values (o, 'Inn Ltd') returning id into c;
      insert into private.fin_settings (organisation_id, payments_from) values (o, '2026-10-01') on conflict (organisation_id) do update set payments_from = '2026-10-01';
      insert into private.fin_account_map (organisation_id, account_key, line, area, left_out) values (o, 'food', 'stock_food', 'food_drink', false), (o, 'power', 'energy', 'shared', false), (o, 'office', 'admin', 'shared', false), (o, 'pay', 'wages', 'shared', false);
      insert into public.suppliers (organisation_id, name) values (o, 'Green Grocer') returning id into su;
      insert into public.st_items (organisation_id, location_id, name, category, unit, supplier_id, unit_cost_exact, created_at) values (o, h, 'Veg', 'food', 'each', su, 1, '2026-10-01') returning id into it;
      insert into public.integration_connections (organisation_id, provider, kind, status, created_by) values (o, 'xero', 'accounting', 'active', u) returning id into k;

      for step in 1..p_steps loop
        op := pg_temp.dice(22); w := '';
        if op <= 4 then   -- a bill is entered in Xero
          m := pg_temp.dice(6); d := '2026-11-20'::date + pg_temp.dice(today - '2026-11-20'::date);
          insert into x_bills values ('x' || step, (array['plain', 'power', 'order', 'food', 'pay', 'mixed'])[m], (array['Papers Ltd', 'Lift Co', 'Kitchen Supplies Limited', 'GREEN GROCER', 'Payroll Ltd', 'Agency'])[m], d, (case m when 2 then '2027-02-15'::date else d end) + pg_temp.dice(25),
            case m when 2 then 12000 * pg_temp.dice(2) when 3 then 600000 * pg_temp.dice(2) else 1000 + pg_temp.dice(90000) end, 0, 0) returning total into p;
          update x_bills z set vat = case z.kind when 'power' then z.total / 6 when 'order' then z.total / 6 when 'plain' then z.total / 6 else 0 end, owed = z.total where z.id = 'x' || step;
          w := 'x' || step || ' ' || (select z.kind || ' ' || z.day || ' ' || z.total from x_bills z where z.id = 'x' || step);
        elsif op <= 6 then   -- it is paid there, in full or in part, by its day or without one
          select * into y from x_bills z where z.owed > 0 order by md5(z.id || step) limit 1;
          if y.id is not null then
            p := case when random() < 0.5 then y.owed else greatest(1, y.owed / pg_temp.dice(4)) end;
            update x_bills z set owed = z.owed - p where z.id = y.id; insert into x_pays values (y.id, case when random() < 0.8 then today + 1 - pg_temp.dice(5) end, null, p); w := y.id || ' paid ' || p;
          end if;
        elsif op = 7 then   -- a credit note is used on it, or it is voided
          select * into y from x_bills z where z.owed > 1 order by md5(z.id || step) limit 1;
          if y.id is not null and random() < 0.5 then update x_bills z set owed = z.owed - z.owed / 2 where z.id = y.id; w := y.id || ' credited';
          elsif y.id is not null and y.owed = y.total then delete from x_bills z where z.id = y.id; w := y.id || ' voided'; end if;
        elsif op <= 10 then   -- a bill is typed here
          d := '2026-11-20'::date + pg_temp.dice(today - '2026-11-20'::date); p := 1000 + pg_temp.dice(90000);
          -- now and then one that was left behind in Xero
          if random() < 0.5 then select z.day, z.total into y from left_bills z order by md5(z.id || step) limit 1; if y.day is not null then d := y.day; p := y.total; end if; end if;
          r := pg_temp.r(u, format('select public.fin_save_bill(%L, %L)', o, jsonb_build_object('company_id', c, 'supplier_name', 'Typed ' || step, 'bill_date', d, 'due_date', d + 20, 'line', 'admin', 'net_pence', p)));
          if (r like 'ERR%') <> (d >= coalesce(v_from, 'infinity')) then return format('seed %s step %s: typing a bill of %s said %s%s', p_seed, step, d, r, did); end if;
          if r not like 'ERR%' then insert into t_bills values (r::uuid, d, d + 20, p, p, step); end if; w := 'typed ' || d || ' ' || p;
        elsif op = 11 then   -- and paid here
          select * into y from t_bills z where z.owed > 0 order by md5(z.total::text || step) limit 1;
          if y.id is not null then
            p := case when random() < 0.5 then y.owed else greatest(1, y.owed / 2) end; d := greatest(y.day, today + 1 - pg_temp.dice(4));
            r := pg_temp.r(u, format('select public.fin_pay_bills(%L, %L, ''bank'', null, %L)', o, d, jsonb_build_array(jsonb_build_object('bill_id', y.id, 'amount_pence', p, 'seen', (select f.updated_at::text from private.fin_bills f where f.id = y.id)))));
            if r like 'ERR%' then return format('seed %s step %s: paying said %s%s', p_seed, step, r, did); end if;
            update t_bills z set owed = z.owed - p where z.id = y.id; insert into t_pays values (y.id, d, p); w := 'typed one paid ' || p || ' on ' || d;
          end if;
        elsif op = 12 then   -- an order
          p := 500000 * pg_temp.dice(2); insert into private.fin_purchases (organisation_id, company_id, name, kind, planned_month, cost_pence, vat_pence, stage, approved_pence, authors) values (o, c, 'Oven', 'upkeep', '2027-02-01', p, p / 5, 'ordered', p, array[u]) returning id into i;
          insert into private.fin_purchase_orders (purchase_id, supplier_name, net_pence, vat_pence, ordered_on, pay_on) values (i, 'Kitchen Supplies Ltd', p, p / 5, '2026-11-20', '2027-02-10'); insert into others values ('order', p * 6 / 5); w := 'order ' || p;
        elsif op = 13 then   -- a delivery
          p := 1000 + pg_temp.dice(90000); d := today - pg_temp.dice(45);
          insert into public.st_movements (organisation_id, location_id, item_id, kind, quantity_change, quantity_after, unit_cost_pence, unit_cost_exact, supplier_id, batch_id, occurred_at, recorded_at) values (o, h, it, 'delivery', p, 0, 1, 1, su, gen_random_uuid(), d + interval '9 hours', d + interval '9 hours');
          insert into others values ('delivery', p, d); w := 'delivery ' || p;
        elsif op = 14 then   -- a monthly cost of February
          p := 10000 * pg_temp.dice(2); r := pg_temp.r(u, format('select public.fin_save_regular_cost(%L, %L)', o, jsonb_build_object('name', 'Lift ' || step, 'line', 'energy', 'net_pence', p, 'vat_pence', p / 5, 'from_month', '2027-02-01', 'to_month', '2027-02-01', 'pay_day', 24, 'company_id', c)));
          if r like 'ERR%' then return 'monthly: ' || r; end if; insert into others values ('regular', p * 6 / 5); w := 'monthly ' || p;
        elsif op = 15 and (select count(*) from banks) < 7 then   -- a bank account: here, there, or both, and then by one name or by two
          m := pg_temp.dice(4); insert into banks (n, here, there, real) values (step, case when m in (1, 3, 4) then 'Acc ' || step end, case m when 2 then 'Acc ' || step when 3 then 'ACC ' || step when 4 then 'Bank ' || step end, pg_temp.dice(900000) - 100000); update banks z set was = z.there where z.n = step;
          if m <> 2 then r := pg_temp.r(u, format('select public.fin_save_bank_account(%L, %L, null, %L, 0)', o, c, 'Acc ' || step)); if r like 'ERR%' then return 'account: ' || r; end if; end if; w := 'account ' || (select concat_ws('/', z.here, z.there) from banks z where z.n = step);
        elsif op = 16 then   -- one is closed in Xero, after its money went
          update banks z set there = null, real = 0 where z.n = (select q.n from banks q where q.there is not null and not q.closed order by md5(q.n || ' ' || step) limit 1) returning z.n into m; if found then w := 'account ' || m || ' closed in Xero'; end if;
        elsif op = 17 then   -- money moves between the accounts; people write down what is in all of them, or in those that are only here
          update banks z set real = z.real + pg_temp.dice(20000) - 10000 where not z.closed and (z.there is not null or z.here is not null) and z.real <> 0;
        elsif op = 18 then
          select jsonb_object_agg(a.id, z.real), count(*) into j, m from private.fin_bank_accounts a join banks z on a.name in (z.here, z.was) where a.company_id = c and a.archived_at is null;
          if m > 0 and not exists (select 1 from private.fin_accounts_open(c)) then
            r := pg_temp.r(u, format('select public.fin_save_balances(%L, %L, %L, %L, true)', o, c, today - 1, (select jsonb_agg(jsonb_build_object('account_id', q.key, 'amount_pence', q.value::text::bigint)) from jsonb_each(j) q)));
            if r <> '' then return format('seed %s step %s: balances said %s%s', p_seed, step, r, did); end if;
            update banks z set known = z.real, known_on = today - 1, by_hand = true where exists (select 1 from private.fin_bank_accounts a where a.company_id = c and a.archived_at is null and a.name in (z.here, z.was)); w := 'balances typed';
          end if;
        elsif op = 19 then   -- where bills and balances are kept
          if not on_ then
            l := null; insert into private.fin_links (organisation_id, company_id, connection_id, provider, external_id, external_name, connected_by, scopes) values (o, c, k, 'xero', 'inn-' || o, 'Inn', u, '{accounting.reports.banksummary.read,accounting.invoices.read}') returning id into l; on_ := true; w := 'connected';
          end if;
          v_was := v_from; bank := random() < 0.7; v_from := case when random() < 0.75 then (array['2026-11-15', '2026-12-01', '2026-12-20']::date[])[pg_temp.dice(3)] end;
          r := pg_temp.r(u, format('select public.fin_link_options(%L, %L, %L, %L)', o, l, (select z.updated_at::text from private.fin_links z where z.id = l), jsonb_build_object('reads_bank', bank, 'bills_in', case when v_from is null then 'taventra' else 'provider' end) || case when v_from is null then '{}' else jsonb_build_object('bills_from', v_from) end));
          if r like 'ERR%' then return format('seed %s step %s: options said %s%s', p_seed, step, r, did); end if;
          perform pg_temp.leave(v_was, v_from, v_read_, step); v_read_ := v_read_ and coalesce(v_from >= v_was, false);
          if v_from is null then truncate seen_bills, seen_pays; update x_pays z set seen = null; end if; w := w || ' bank ' || bank || ', bills from ' || coalesce(v_from::text, 'here');
        elsif op = 20 and on_ and random() < 0.5 then
          r := pg_temp.r(u, format('select public.fin_link_end(%L, %L)', o, l)); perform pg_temp.leave(v_from, null, v_read_, step); v_read_ := false; on_ := false; bank := false; v_from := null; truncate seen_bills, seen_pays; update x_pays z set seen = null; w := 'disconnected';
        else
          today := today + 1; perform set_config('test.today', today::text, true); w := 'day ' || today;
        end if;
        did := right(did || ' | ' || step || ' ' || w, 1500);

        -- a reading, most of the time: bills first, then the balances at the end of yesterday
        if on_ and random() < 0.7 then
          update private.fin_links z set read_worker = null, reading_until = null where z.id = l; r := pg_temp.r(null, format('select public.fin_link_claim(''w'', %L)', l), 'service_role'); did := did || ' (read)';
          if v_from is not null then
            r := pg_temp.r(null, format('select public.fin_link_save_bills(%L, ''w'', %L, 0)', l, (select coalesce(jsonb_agg(jsonb_build_object('id', z.id, 'supplier', z.supplier, 'bill_date', z.day, 'due_date', z.due, 'total_pence', z.total, 'vat_pence', z.vat, 'owed_pence', z.owed,
              'paid_pence', (select coalesce(sum(q.pence), 0) from x_pays q where q.bill = z.id), 'payments', (select coalesce(jsonb_agg(jsonb_build_object('on', q.day, 'pence', q.pence)) filter (where q.day is not null), '[]') from x_pays q where q.bill = z.id),
              'lines', case z.kind when 'mixed' then jsonb_build_array(jsonb_build_object('account', 'pay', 'pence', z.total - z.total / 2), jsonb_build_object('account', 'office', 'pence', z.total / 2))
                else jsonb_build_array(jsonb_build_object('account', case z.kind when 'plain' then 'office' when 'power' then 'power' when 'order' then 'nobody knows' when 'food' then 'food' else 'pay' end, 'pence', z.total - z.vat)) end)), '[]') from x_bills z where z.day >= v_from)), 'service_role');
            if r <> 'saved' then return format('seed %s step %s: bills %s%s', p_seed, step, r, did); end if; v_read_ := true;
            update x_pays z set seen = today where z.day is null and z.seen is null and exists (select 1 from x_bills q where q.id = z.bill and q.day >= v_from);
            truncate seen_bills, seen_pays; insert into seen_bills select * from x_bills z where z.day >= v_from; insert into seen_pays select z.* from x_pays z join seen_bills q on q.id = z.bill;
          end if;
          if bank then
            r := pg_temp.r(null, format('select public.fin_link_save_bank(%L, ''w'', %L, %L)', l, today - 1, (select coalesce(jsonb_agg(jsonb_build_object('id', 'e' || z.n, 'name', z.there, 'pence', z.real)), '[]') from banks z where z.there is not null and not z.closed)), 'service_role');
            if r <> 'saved' then return format('seed %s step %s: bank %s%s', p_seed, step, r, did); end if;
            -- what a person typed for that day stays
            update banks z set known = z.real, known_on = today - 1, by_hand = false where z.there is not null and not z.closed and not (z.by_hand and z.known_on = today - 1);
            update banks z set closed = true where z.there is null and z.here is null;
            select count(*) into m from private.fin_bank_accounts a where a.company_id = c and not a.from_link and a.archived_at is not null and not exists (select 1 from banks z where z.here = a.name and z.closed);
            if m > 0 then return format('seed %s step %s: a typed account was closed by a reading%s', p_seed, step, did); end if;
          end if;
        end if;

        -- the questions about the accounts: there must be a reason, and the true answer gives the figure
        select count(*) into m from private.fin_accounts_open(c);
        if m > 0 then
          select * into b from private.fin_cash_balance(c); if b.on_day is not null then return format('seed %s step %s: a figure before the answer%s', p_seed, step, did); end if;
          if random() < 0.6 then
            v_answers := '[]';
            for y in select a.id, z.* from private.fin_accounts_open(c) q join private.fin_bank_accounts a on a.id = q join banks z on z.here = a.name loop
              select a.id into i from private.fin_bank_accounts a where a.company_id = c and a.external_id = 'e' || y.n and a.from_link and a.archived_at is null;
              v_answers := v_answers || case when i is not null and y.there is not null then jsonb_build_object('account', y.id, 'is', 'there', 'there', i) when y.real = 0 and y.known is not null then jsonb_build_object('account', y.id, 'is', 'closed') else jsonb_build_object('account', y.id, 'is', 'not') end;
              if not (i is not null and y.there is not null) and y.real = 0 and y.known is not null then update banks z set closed = true where z.n = y.n; end if;
            end loop;
            r := pg_temp.r(u, format('select public.fin_link_sort_accounts(%L, %L, %L)', o, c, v_answers)); did := did || ' (answered)';
            if r <> '' or exists (select 1 from private.fin_accounts_open(c)) then return format('seed %s step %s: the answer said %s%s', p_seed, step, r, did); end if;
          end if;
        end if;

        -- held against what really is
        select * into b from private.fin_cash_balance(c);
        if b.on_day is not null then
          select sum(z.known) into want from banks z where not z.closed and exists (select 1 from private.fin_bank_accounts a where a.company_id = c and a.archived_at is null and (a.name in (z.here, z.was)));
          if b.pence is distinct from want then return format('seed %s step %s: the balance is %s, and really %s%s', p_seed, step, b.pence, want, did); end if;
        elsif not exists (select 1 from private.fin_accounts_open(c)) and not exists (select 1 from banks z where not z.closed and z.known is null and exists (select 1 from private.fin_bank_accounts a where a.company_id = c and a.archived_at is null and a.name in (z.here, z.was)))
              and bank and exists (select 1 from private.fin_bank_accounts a where a.link_id = l and a.archived_at is null)
              and (select count(distinct z.known_on) from banks z join private.fin_bank_accounts a on a.company_id = c and a.link_id = l and a.archived_at is null and a.name in (z.here, z.was)) = 1 then
          return format('seed %s step %s: no balance, and every account has one%s', p_seed, step, did);
        end if;
        v_open := coalesce(b.on_day, today - 1) + 1; e := date_trunc('week', today)::date + 90;
        for y in
          select q.what, q.want, (select coalesce(-sum(z.pence), 0) from private.fin_cash_moves(o, c) z where z.source_kind = q.what) as got from (values
            ('bill', (select coalesce(sum(z.owed), 0) from t_bills z where z.day < coalesce(v_from, 'infinity'))),
            ('payment', (select coalesce(sum(q.pence), 0) from t_bills z join t_pays q on q.bill = z.id where z.day < coalesce(v_from, 'infinity') and q.day >= v_open)),
            ('link_bill', (select coalesce(sum(case z.kind when 'mixed' then round(z.owed::numeric * (z.total / 2) / z.total) else z.owed end), 0) from seen_bills z where z.day >= v_from and z.kind <> 'pay')),
            ('link_payment', (select coalesce(sum(case z.kind when 'mixed' then round(q.pence::numeric * (z.total / 2) / z.total) else q.pence end), 0) from seen_bills z join seen_pays q on q.bill = z.id where z.day >= v_from and z.kind <> 'pay' and coalesce(q.day, q.seen) >= v_open)),
            -- of each price: what there is here, less the bills there
            ('purchase', (select coalesce(sum(z.price * greatest(0, z.n - (select count(*) from seen_bills q where q.kind = 'order' and q.total = z.price and q.day >= v_from))), 0) from (select q.price, count(*) as n from others q where q.kind = 'order' group by q.price) z)),
            ('regular', (select coalesce(sum(z.price * greatest(0, z.n - (select count(*) from seen_bills q where q.kind = 'power' and q.total = z.price and q.day >= v_from))), 0) from (select q.price, count(*) as n from others q where q.kind = 'regular' group by q.price) z)),
            -- the oldest first
            ('delivery', (select coalesce(sum(greatest(0, least(z.price, z.upto - (select coalesce(sum(q.total), 0) from seen_bills q where q.kind = 'food' and q.day >= v_from)))), 0)
              from (select q.price, q.day, sum(q.price) over (order by q.day, q.ctid) as upto from others q where q.kind = 'delivery') z))) q(what, want)
        loop
          if y.got <> y.want then return format('seed %s step %s: %s comes to %s, and really %s%s', p_seed, step, y.what, y.got, y.want, did); end if;
        end loop;
        -- the months that the profit is without: what was read and is not here, or was left behind and not typed since
        select coalesce(string_agg(to_char(q.m, 'YYYY-MM'), ',' order by q.m), '') into x from (
          select date_trunc('month', g.day) as m from (
            select z.day, z.total, (select min(q.since) from left_bills q where q.id = z.id) as since from seen_bills z where v_read_ and z.day >= v_from
            union all select z.day, z.total, z.since from left_bills z where z.day < coalesce(v_from, 'infinity')) g
          group by 1, g.total having count(*) > (select count(*) from t_bills t where t.total = g.total and date_trunc('month', t.day) = date_trunc('month', min(g.day)) and t.since > min(g.since))
          union select z from generate_series(date_trunc('month', v_from), today, interval '1 month') z where v_from is not null and not v_read_) q;
        r := pg_temp.r(u, format('select string_agg(distinct to_char(z.month, ''YYYY-MM''), '','') from public.fin_link_left_out(%L, ''2026-11-01'', %L) z', o, today));
        if r <> x then
          return format('seed %s step %s: without bills %s, and really %s%s', p_seed, step, r, x, did); end if;
        n := n + 1;
      end loop;
      return 'ok';
    end $b$;
  $f$;
  insert into private.app_settings (key, value) values ('integrations_enabled', 'on') on conflict (key) do update set value = 'on';
  update private.integration_providers set enabled = true where key = 'xero';
  create or replace function private.org_today(org uuid) returns date language sql stable security definer set search_path = '' as $b$ select coalesce(nullif(current_setting('test.today', true), '')::date, current_date) $b$;

  foreach s in array seeds loop
    begin r := pg_temp.run(s, steps, sfx); exception when others then r := format('seed %s: %s %s', s, sqlstate, sqlerrm); end;
    if r = 'ok' then passed := passed + 1; else fails := fails || r; end if;
  end loop;
  if cardinality(fails) > 0 then raise exception 'FINANCE LINK CASH WALK TESTS FAILED (%/8): %', passed, array_to_string(fails, ' || '); end if;
  raise exception 'FINANCE LINK CASH WALK TESTS PASSED (%/8)', passed;
end $t$;
