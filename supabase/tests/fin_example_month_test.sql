-- Taventra Hub · Finance Part 3: the example month of docs/FINANCE_EXAMPLE_MONTH.md ("Thirty days, two stock counts and the money held").
-- The amounts here were worked out by hand in that document first. If this suite fails, find out which of the two is wrong: never copy an amount from the code into the document.
-- Self-rolling-back. success → "FINANCE EXAMPLE MONTH TESTS PASSED (6/6)". Local database only.
do $t$
declare
  sfx text := substr(md5(random()::text), 1, 8);
  org uuid; loc uuid; r_count uuid; rest uuid; desk uuid; ev uuid; fin uuid; pay uuid; vo uuid; tr uuid; bk uuid; beef uuid; pots uuid; wine uuid; cola uuid; j jsonb; m jsonb;
  v text; r text; d date; n bigint; t int; x record; passed int := 0; fails text[] := '{}';
  uo uuid := gen_random_uuid(); ubills uuid := gen_random_uuid(); uc uuid := gen_random_uuid();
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
      end $b$;
    create function pg_temp.item(p_org uuid, p_loc uuid, p_name text, p_cat text, p_cost numeric, p_made timestamptz default '2026-01-01') returns uuid language sql as $b$
      insert into public.st_items (organisation_id, location_id, name, category, unit, unit_cost_exact, created_at) values (p_org, p_loc, p_name, p_cat, 'each', p_cost, p_made) returning id $b$;
    create function pg_temp.moves(p_item uuid, p_kind text, p_qty numeric, p_at timestamptz, p_reason text default null, p_cost numeric default null) returns uuid language sql as $b$
      insert into public.st_movements (organisation_id, location_id, item_id, kind, quantity_change, quantity_after, unit_cost_exact, reason, occurred_at, recorded_at)
      select i.organisation_id, i.location_id, i.id, p_kind, p_qty, 0, coalesce(p_cost, i.unit_cost_exact), p_reason, p_at, p_at from public.st_items i where i.id = p_item returning id $b$;
    -- a count by Stock's own functions, started, counted, handed in and signed as people do it; the clock is moved to p_at afterwards. Nobody named: an owner of the business
    create function pg_temp.counts(p_org uuid, p_loc uuid, p_cat text, p_at timestamptz, p_items jsonb, p_status text default 'approved', p_by uuid default null, p_signed uuid default null) returns uuid language plpgsql as $b$
      declare t uuid; e record; r text; q text; v_by uuid := coalesce(p_by, (select m.user_id from public.memberships m join public.roles x on x.id = m.role_id where m.organisation_id = p_org and x.key = 'owner' order by m.created_at limit 1));
      begin
        t := pg_temp.as_user(v_by, format('select public.st_start_stocktake(%L, %L, %L, gen_random_uuid())', p_org, p_loc, p_cat))::uuid;
        for e in select * from jsonb_each_text(p_items) loop
          r := pg_temp.as_user(v_by, format('select public.st_record_count(%L, %L, %L, %s, gen_random_uuid(), null)', p_org, t, e.key, e.value)); if r like 'ERR%' then raise exception 'count: %', r; end if;
        end loop;
        r := pg_temp.as_user(v_by, format('select public.st_submit_stocktake(%L, %L, null)', p_org, t)); if r like 'ERR%' then raise exception 'hand in: %', r; end if;
        if p_status = 'approved' then
          r := pg_temp.as_user(coalesce(p_signed, v_by), format('select public.st_approve_stocktake(%L, %L, null)', p_org, t)); if r like 'ERR%' then raise exception 'sign: %', r; end if;
        end if;
        update public.st_stocktakes set started_at = p_at, submitted_at = p_at, approved_at = case when p_status = 'approved' then p_at end where id = t;
        update public.st_stocktake_counts set counted_at = p_at, received_at = p_at where stocktake_id = t;
        update public.st_movements set occurred_at = p_at, recorded_at = p_at where stocktake_id = t;
        return t;
      end $b$;
    -- one kind: start + received - used - given back - ran out = end
    create function pg_temp.k(p jsonb, p_kind text) returns text language sql as $b$
      select coalesce(x ->> 'start_pence', '?') || case when x ->> 'opened_pence' <> '0' then ' first ' || (x ->> 'opened_pence') else '' end || ' + ' || (x ->> 'received_pence') || ' - ' || (x ->> 'used_pence') || ' - ' || (x ->> 'given_back_pence')
             || ' - ' || (x ->> 'ran_out_pence') || case when x ->> 'kept_pence' <> '0' then ' kept ' || (x ->> 'kept_pence') else '' end || case when x ->> 'no_show_pence' <> '0' then ' no-show ' || (x ->> 'no_show_pence') else '' end || ' = ' || coalesce(x ->> 'end_pence', '?') || case when x ->> 'state' <> 'ok' then ' ' || (x ->> 'state') else '' end
      from jsonb_array_elements(p -> 'kinds') x where x ->> 'kind' = p_kind $b$;
    create function pg_temp.voucher(p_org uuid, p_loc uuid, p_value int, p_paid int, p_on date, p_expires date) returns uuid language sql as $b$
      insert into public.spa_vouchers (organisation_id, location_id, code, kind, value_pence, expires_on, buyer_name, balance_pence, issued_at, paid_pence, paid_on, paid_by)
      values (p_org, p_loc, (select string_agg(substr('23456789ABCDEFGHJKMNPQRSTUVWXYZ', 1 + floor(random() * 31)::int, 1), '') from generate_series(1, 8)), 'value', p_value, p_expires, 'Robin Buyer', p_value, p_on + time '10:00', p_paid, p_on, 'card') returning id $b$;
    create function pg_temp.event(p_org uuid, p_loc uuid, p_day date, p_status text, p_deposit int, p_paid date) returns uuid language plpgsql as $b$
      declare e uuid; i uuid;
      begin
        insert into public.ev_events (organisation_id, location_id, title, event_type, status, starts_at, ends_at, guests, confirmed_at, cancelled_at)
        values (p_org, p_loc, 'Party', 'party', p_status, p_day + time '14:00', p_day + time '22:00', 60, now(), case when p_status = 'cancelled' then timestamptz '2026-11-04 10:00+00' end) returning id into e;
        insert into public.ev_invoices (organisation_id, location_id, event_id, kind, seq, number, content, total_pence, issued_on, due_on)
        select p_org, p_loc, e, 'deposit', count(*) + 1, 'E-' || count(*) + 1, jsonb_build_object('vat', jsonb_build_object('net_pence', round(p_deposit / 1.2))), p_deposit, p_paid, p_paid from public.ev_invoices q where q.location_id = p_loc returning id into i;
        insert into public.ev_invoice_payments (organisation_id, invoice_id, amount_pence, paid_on, method) values (p_org, i, p_deposit, p_paid, 'card');
        return e;
      end $b$;
  $f$;
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select u, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'exm-' || substr(u::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now() from unnest(array[uo, ubills, uc]) u;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;
  perform pg_temp.as_user(uo, format('select id from public.create_organisation(%L, %L, %L, %L)', 'Example Hotels', 'exm-' || sfx, '{hotel}', 'Example House'));
  select id into org from public.organisations where slug = 'exm-' || sfx; select id into loc from public.locations where organisation_id = org;
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source) select org, 'module', q, 'manual' from unnest(array['finance', 'events', 'spa', 'stock']) q;
  insert into public.organisation_modules (organisation_id, module_key) select org, q from unnest(array['finance', 'events', 'spa', 'stock']) q;
  insert into public.roles (organisation_id, key, name) values (org, 'exm_count_' || sfx, 'Counts tills') returning id into r_count;
  insert into public.role_permissions (organisation_id, role_id, permission_key) values (org, r_count, 'finance.count_till');
  insert into public.memberships (organisation_id, user_id, role_id) select org, uc, r_count union all select org, ubills, q.id from public.roles q where q.organisation_id = org and q.key = 'general_manager';
  insert into public.employee_assignments (organisation_id, membership_id, location_id) select org, q.id, loc from public.memberships q where q.organisation_id = org and q.user_id in (uc, ubills);
  r := pg_temp.as_user(uo, format('select public.fin_save_close_setup(%L, %L, %L)', org, loc, '{"from_day": "2026-11-01", "pay_types": ["voucher"], "second_person": true}')); if r like 'ERR%' then raise exception 'set-up %', r; end if;
  rest := pg_temp.as_user(uo, format('select public.fin_save_till(%L, %L, null, ''Restaurant'', 20000, false)', org, loc))::uuid;
  desk := pg_temp.as_user(uo, format('select public.fin_save_till(%L, %L, null, ''Reception'', 10000, false)', org, loc))::uuid;
  update private.fin_tills q set created_at = '2026-10-01' where q.organisation_id = org;

  -- what was there before the month, and what happened in it
  ev := pg_temp.event(org, loc, '2026-11-21', 'confirmed', 250000, '2026-10-05');
  insert into public.ev_invoices (organisation_id, location_id, event_id, kind, seq, number, content, total_pence, issued_on, due_on) values (org, loc, ev, 'final', 50, 'E-50', '{"vat": {"net_pence": 291667}}', 350000, '2026-11-21', '2026-12-05');
  update public.ev_events q set status = 'completed', completed_at = '2026-11-22 09:00+00' where q.id = ev;
  fin := pg_temp.event(org, loc, '2026-11-28', 'cancelled', 30000, '2026-10-20');
  insert into public.ev_invoice_payments (organisation_id, invoice_id, amount_pence, paid_on, method, refund) select org, q.id, 30000, '2026-11-09', 'card', true from public.ev_invoices q where q.event_id = fin;
  fin := pg_temp.event(org, loc, '2026-12-12', 'confirmed', 120000, '2026-11-10'); select q.id into pay from public.ev_invoice_payments q join public.ev_invoices i on i.id = q.invoice_id where i.event_id = fin;
  vo := pg_temp.voucher(org, loc, 15000, 15000, '2026-09-12', '2027-09-12'); perform pg_temp.voucher(org, loc, 5000, 4500, '2026-05-15', '2026-11-15'); perform pg_temp.voucher(org, loc, 25000, 25000, '2026-11-08', '2027-11-08');
  insert into public.spa_treatments (organisation_id, location_id, name, minutes, price_pence, vat_rate_bp) values (org, loc, 'Facial', 60, 6000, 2000) returning id into tr;
  insert into public.spa_bookings (organisation_id, location_id, ref, guest_name, payment, total_pence) select org, loc, 'SPA-' || left(q.code, 5), 'Robin', 'desk', 6000 from public.spa_vouchers q where q.id = vo returning id into bk;
  insert into public.spa_appointments (organisation_id, location_id, treatment_id, booking_id, guest_name, starts_at, ends_at, status, price_pence, vat_rate_bp, source) values (org, loc, tr, bk, 'Robin', '2026-11-14 11:00+00', '2026-11-14 12:00+00', 'completed', 6000, 2000, 'manual');
  insert into public.spa_voucher_redemptions (organisation_id, voucher_id, booking_id, amount_pence, reason, created_at) values (org, vo, bk, 6000, 'redeem', '2026-11-12 10:00+00'); update public.spa_vouchers q set balance_pence = 9000 where q.id = vo;
  for x in select * from (values ('room_deposits', '2026-10-31'::date, 340000), ('room_deposits', '2026-11-30', 295000), ('tips', '2026-10-31', 12000), ('tips', '2026-11-30', 9650)) q(kind, on_day, pence) loop
    r := pg_temp.as_user(uo, format('select public.fin_save_held(%L, %L, %L, %L, %s, null)', org, loc, x.kind, x.on_day, x.pence)); if r like 'ERR%' then raise exception 'held %', r; end if;
  end loop;

  -- E1 thirty days, typed, counted and signed by three people: each comes to the total, the difference and the money for the bank of its kind of day
  v := '';
  for i in 0..29 loop
    d := date '2026-11-01' + i; t := case extract(isodow from d) when 7 then 3 when 5 then 2 when 6 then 2 else 1 end;
    -- food, drink, rooms, their VAT, and the four amounts of the till reports
    select * into x from (values (1, 81240, 34735, 23195, 270000, 54000, 21500, 117670, 6000, 318000, 463170), (2, 148025, 90550, 47715, 350000, 70000, 64050, 227090, 12000, 408000, 711140), (3, 113015, 41250, 30853, 286000, 57200, 31025, 154093, 8000, 335200, 528318))
      q(sort, food, drink, fd_vat, rooms, r_vat, rest_cash, rest_card, desk_cash, desk_card, due) where q.sort = t;
    if i = 7 then x.desk_card := x.desk_card + 25000; x.due := x.due + 25000; elsif i = 9 then x.desk_card := x.desk_card + 120000; x.due := x.due + 120000; elsif i = 13 then x.due := x.due + 6000; end if;
    n := case i when 5 then -1000 when 17 then 250 else 0 end;   -- short or over
    r := pg_temp.hand(uc, org, rest, d, jsonb_build_object('notes', '{}'::jsonb, 'coins_pence', 20000 + x.rest_cash + n - case i when 13 then 1840 else 0 end, 'card_pence', x.rest_card)
      || case when i = 13 then '{"paid_out": [{"what": "Taxi for a guest", "pence": 1840}]}'::jsonb else '{}' end || case when n <> 0 then jsonb_build_object('reason', case when n < 0 then 'Wrong change given' else 'Not found' end) else '{}' end);
    if r not like 'ERR%' then r := pg_temp.hand(uc, org, desk, d, jsonb_build_object('notes', '{}'::jsonb, 'coins_pence', 10000 + x.desk_cash, 'card_pence', x.desk_card)); end if;
    if r not like 'ERR%' then r := pg_temp.act(ubills, org, loc, d, 'save', jsonb_build_object(
      'sales', jsonb_build_object('food_drink', jsonb_build_object('net_pence', x.food + x.drink, 'vat_pence', x.fd_vat, 'food_pence', x.food, 'drink_pence', x.drink), 'rooms', jsonb_build_object('net_pence', x.rooms, 'vat_pence', x.r_vat)),
      'other', case when t = 2 then '[{"kind": "tips", "pence": 4850}]' when i = 7 then '[{"kind": "vouchers_sold", "pence": 25000}]' else '[]' end::jsonb, 'events', case when i = 9 then jsonb_build_array(pay) else '[]' end,
      'payments', jsonb_build_array(jsonb_build_object('kind', 'cash', 'till_id', rest, 'pence', x.rest_cash), jsonb_build_object('kind', 'card', 'till_id', rest, 'pence', x.rest_card), jsonb_build_object('kind', 'cash', 'till_id', desk, 'pence', x.desk_cash),
        jsonb_build_object('kind', 'card', 'till_id', desk, 'pence', x.desk_card)) || jsonb_build_object('kind', 'voucher', 'pence', case when i = 13 then 6000 else 0 end))::text); end if;
    if r not like 'ERR%' then r := pg_temp.act(ubills, org, loc, d, 'hand'); end if;
    if r not like 'ERR%' then r := pg_temp.act(uo, org, loc, d, 'close'); end if;
    if r like 'ERR%' then v := v || ' ' || d || ' ' || r; exit; end if;
    j := pg_temp.day(uo, org, loc, d);
    if j ->> 'status' <> 'closed' or (j #>> '{figures,totals,to_account_for}', j #>> '{figures,totals,reported}', j #>> '{figures,totals,report_difference}', j #>> '{figures,totals,cash_difference}', j #>> '{figures,totals,card_difference}', j #>> '{figures,totals,to_bank}')
      is distinct from (x.due::text, x.due::text, '0', n::text, '0', (x.rest_cash + x.desk_cash + n - case i when 13 then 1840 else 0 end)::text) then v := v || ' ' || d || ' ' || (j #>> '{figures,totals}'); end if;
  end loop;
  if v = '' then passed := passed + 1; else fails := fails || ('E1' || v); end if;

  -- E2 what the thirty closed days add up to
  v := ''; m := pg_temp.as_user(uo, format('select public.fin_close_month(%L, %L, ''2026-11-01'')', org, loc))::jsonb;
  if (select count(*) from jsonb_array_elements(m -> 'days') q where q ->> 'status' = 'closed' and not (q ->> 'changed')::boolean) <> 30 then v := v || ' not thirty closed'; end if;
  select string_agg(format('%s %s', q.k, q.p), ', ' order by q.k) into r from (
    select e ->> 'stream' as k, sum((e ->> 'net_pence')::bigint) as p from private.fin_day_closes z cross join lateral jsonb_array_elements(z.figures -> 'sales') e where z.location_id = loc and e ->> 'net_pence' is not null and e ->> 'net_pence' <> '0' group by 1
    union all select 'to account for', sum((z.figures #>> '{totals,to_account_for}')::bigint) from private.fin_day_closes z where z.location_id = loc
    union all select 'reported', sum((z.figures #>> '{totals,reported}')::bigint) from private.fin_day_closes z where z.location_id = loc
    union all select 'other', sum((z.figures #>> '{totals,other}')::bigint) from private.fin_day_closes z where z.location_id = loc
    union all select 'difference', sum((z.figures #>> '{totals,cash_difference}')::bigint) from private.fin_day_closes z where z.location_id = loc
    union all select 'to bank', sum((z.figures #>> '{totals,to_bank}')::bigint) from private.fin_day_closes z where z.location_id = loc
    union all select 'food', sum(q.food_pence) from private.fin_day_sales q where q.location_id = loc union all select 'drink', sum(q.drink_pence) from private.fin_day_sales q where q.location_id = loc) q;
  if r is distinct from 'difference -750, drink 1521145, events 500000, food 3130355, food_drink 4651500, other 183800, reported 16355600, rooms 8820000, spa 5000, to account for 16355600, to bank 1268435' then v := v || ' ' || coalesce(r, 'nothing'); end if;
  for x in select * from (values ('2026-11-16'::date, 'First'), ('2026-11-30', 'Second')) q(day, ref) loop r := pg_temp.as_user(uo, format('select public.fin_save_banking(%L, %L, null, %L, 600000, %L)', org, loc, x.day, x.ref)); if r like 'ERR%' then v := v || ' banking ' || r; end if; end loop;
  r := pg_temp.as_user(uo, format('select public.fin_close_month(%L, %L, ''2026-11-01'') ->> ''not_banked_pence''', org, loc)); if r <> '68435' then v := v || ' not banked ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('E2' || v); end if;

  -- E3 the month has the same sales as its days: the deposit, the vouchers and the tips are in none of them, the wedding and the treatment are in once
  v := ''; perform private.fin_work_out_month(org, loc, '2026-11-01');
  select string_agg(format('%s %s %s', q.line, q.amount_pence, q.status), ', ' order by q.line) into r from private.fin_month_rows q where q.location_id = loc and q.month = '2026-11-01' and q.line like 'sales%' and q.amount_pence <> 0;
  if r is distinct from 'sales_events 500000 ok, sales_food_drink 4651500 ok, sales_rooms 8820000 ok, sales_spa 5000 ok' then v := v || ' ' || coalesce(r, 'nothing'); end if;
  if v = '' then passed := passed + 1; else fails := fails || ('E3' || v); end if;

  -- E4 food and drink used between two counts, and what is left of the sales
  v := '';
  beef := pg_temp.item(org, loc, 'Beef', 'food', 1250); pots := pg_temp.item(org, loc, 'Potatoes', 'food', 80); wine := pg_temp.item(org, loc, 'Wine', 'alcohol', 725); cola := pg_temp.item(org, loc, 'Cola', 'soft_drinks', 65);
  perform pg_temp.counts(org, loc, null, '2026-11-01 07:00+00', jsonb_build_object(beef, 96, pots, 250, wine, 320, cola, 400), 'approved', ubills, uo);
  perform pg_temp.moves(beef, 'delivery', 400, '2026-11-04 08:00+00'), pg_temp.moves(beef, 'delivery', 280, '2026-11-18 08:00+00'), pg_temp.moves(pots, 'delivery', 1500, '2026-11-04 08:00+00'), pg_temp.moves(wine, 'delivery', 480, '2026-11-05 08:00+00'), pg_temp.moves(cola, 'delivery', 900, '2026-11-05 08:00+00'),
    pg_temp.moves(beef, 'adjustment', -8, '2026-11-05 09:00+00', 'supplier_return'), pg_temp.moves(beef, 'waste', -14, '2026-11-11 21:00+00', 'spoiled'), pg_temp.moves(beef, 'waste', -6, '2026-11-12 15:00+00', 'staff_meal'), pg_temp.moves(beef, 'delivery', 40, '2026-12-01 07:00+00');
  perform pg_temp.counts(org, loc, null, '2026-12-01 08:30+00', jsonb_build_object(beef, 132, pots, 180, wine, 290, cola, 350), 'approved', ubills, uo);
  perform private.fin_work_out_month(org, loc, '2026-11-01');
  select string_agg(format('%s: %s + %s - %s - %s = %s %s, waste %s, given %s', q.line, u ->> 'start_pence', u ->> 'bought_pence', u ->> 'returned_pence', u ->> 'end_pence', u ->> 'used_pence', u ->> 'end_state', u ->> 'waste_pence', u ->> 'given_pence'), '; ' order by q.line desc) into r
  from unnest(array['stock_food', 'stock_drink']) q(line) cross join lateral (select private.fin_stock_month(org, loc, '2026-11-01') -> 'lines' -> q.line as u) w;
  if r is distinct from 'stock_food: 140000 + 970000 - 10000 - 129400 = 970600 counted, waste 17500, given 7500; stock_drink: 258000 + 406500 - 0 - 233000 = 431500 counted, waste 0, given 0' then v := v || ' ' || coalesce(r, 'nothing'); end if;
  select string_agg(format('%s %s %s', q.line, q.amount_pence, q.status), ', ' order by q.line) into r from private.fin_month_rows q where q.location_id = loc and q.month = '2026-11-01' and q.line in ('stock_food', 'stock_drink');
  if r is distinct from 'stock_drink 431500 ok, stock_food 970600 ok' then v := v || ' the month: ' || coalesce(r, 'nothing'); end if;
  j := pg_temp.as_user(uo, format('select public.fin_gross_profit(%L, %L, ''2026-11-01'')', org, loc))::jsonb;
  if (j #>> '{properties,0,split,food_pence}', j #>> '{properties,0,split,drink_pence}') is distinct from ('3130355', '1521145') then v := v || ' split ' || coalesce(j #>> '{properties,0,split}', j::text); end if;
  if v = '' then passed := passed + 1; else fails := fails || ('E4' || v); end if;

  -- E5 the money held, kind by kind
  v := ''; j := pg_temp.as_user(uo, format('select public.fin_money_held(%L, %L, ''2026-11-01'')', org, loc))::jsonb;
  for x in select * from (values ('event_deposits', '280000 + 120000 - 250000 - 30000 - 0 = 120000'), ('spa_vouchers', '19500 + 25000 - 6000 - 0 - 4500 = 34000'), ('room_deposits', '340000 + 0 - 45000 - 0 - 0 = 295000'), ('tips', '12000 + 38800 - 41150 - 0 - 0 = 9650')) q(kind, says) loop
    if pg_temp.k(j, x.kind) is distinct from x.says then v := v || ' ' || x.kind || ' ' || coalesce(pg_temp.k(j, x.kind), 'nothing'); end if;
  end loop;
  select format('%s %s', sum((q ->> 'start_pence')::bigint), sum((q ->> 'end_pence')::bigint)) into r from jsonb_array_elements(j -> 'kinds') q; if r <> '651500 458650' then v := v || ' together ' || r; end if;
  if j -> 'days' is distinct from '{"tips": 38800, "vouchers_sold": 25000, "deposits": 120000}'::jsonb or j -> 'ran_out' is distinct from '[{"day": "2026-11-15", "paid_pence": 4500, "unpriced_count": 0, "unpriced_pence": 0}]'::jsonb then v := v || ' beside it ' || (j ->> 'days') || (j ->> 'ran_out'); end if;
  if v = '' then passed := passed + 1; else fails := fails || ('E5' || v); end if;

  -- E6 none of it changed the days: they still say what was signed
  v := ''; if exists (select 1 from private.fin_days_changed(org, loc, '2026-11-01', '2026-11-30')) then v := v || ' changed'; end if;
  if (select count(*) from private.fin_day_closes z where z.location_id = loc) <> 30 then v := v || ' not one close a day'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('E6' || v); end if;

  if cardinality(fails) > 0 then raise exception 'FINANCE EXAMPLE MONTH TESTS % of %: %', passed, passed + cardinality(fails), array_to_string(fails, ' | '); end if;
  raise exception 'FINANCE EXAMPLE MONTH TESTS PASSED (%/%)', passed, passed;
end;
$t$;
