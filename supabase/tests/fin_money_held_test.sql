-- Taventra Hub · Finance Part 3: money held for others: deposits, vouchers and tips (migrations 20270113100110 to 20270113100180).
-- Plan: docs/superpowers/plans/2026-12-27-finance-part-3-daily-close-gross-profit.md, task 8. Every check runs; the message lists all that fail.
-- Self-rolling-back. success → "FINANCE MONEY HELD TESTS PASSED (34/34)". Local database only.
do $t$
declare
  sfx text := substr(md5(random()::text), 1, 8);
  org uuid; org_b uuid; org_c uuid; org_d uuid; loc4 uuid; co3 uuid; loc uuid; loc2 uuid; loc3 uuid; co uuid; co2 uuid; ev uuid; ev2 uuid; inv uuid; inv2 uuid; vo uuid; tr uuid; bk uuid; ap uuid; j jsonb; k text; v text; r text; d date; n bigint; d1 bigint;
  passed int := 0; fails text[] := '{}';
  uo uuid := gen_random_uuid(); ug uuid := gen_random_uuid(); ub uuid := gen_random_uuid();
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
        return 'ERR:' || sqlstate || ':' || sqlerrm;
      end;
    end $b$;
    create function pg_temp.held(p_uid uuid, p_org uuid, p_loc uuid, p_month date, p_aal text default 'aal2') returns jsonb language plpgsql as $b$
    declare r text := pg_temp.as_user(p_uid, format('select public.fin_money_held(%L, %L, %L)', p_org, p_loc, p_month), p_aal);
    begin return case when r like 'ERR:%' or r = '' then jsonb_build_object('error', r) else r::jsonb end; end $b$;
    -- one kind: start + received - used - given back - ran out = end
    create function pg_temp.k(p jsonb, p_kind text) returns text language sql as $b$
      select coalesce(x ->> 'start_pence', '?') || case when x ->> 'opened_pence' <> '0' then ' first ' || (x ->> 'opened_pence') else '' end || ' + ' || (x ->> 'received_pence') || ' - ' || (x ->> 'used_pence') || ' - ' || (x ->> 'given_back_pence')
             || ' - ' || (x ->> 'ran_out_pence') || case when x ->> 'kept_pence' <> '0' then ' kept ' || (x ->> 'kept_pence') else '' end || case when x ->> 'no_show_pence' <> '0' then ' no-show ' || (x ->> 'no_show_pence') else '' end || ' = ' || coalesce(x ->> 'end_pence', '?') || case when x ->> 'state' <> 'ok' then ' ' || (x ->> 'state') else '' end
      from jsonb_array_elements(p -> 'kinds') x where x ->> 'kind' = p_kind $b$;
    create function pg_temp.x(p jsonb, p_kind text, p_key text) returns text language sql as $b$ select coalesce((select x ->> p_key from jsonb_array_elements(p -> 'kinds') x where x ->> 'kind' = p_kind), 'none') $b$;
    create function pg_temp.sum(p jsonb) returns bigint language sql as $b$ select coalesce(sum((x ->> 'end_pence')::bigint), 0)::bigint from jsonb_array_elements(p -> 'kinds') x $b$;
    -- what the cash flow holds back at the end of today
    create function pg_temp.flow(p_uid uuid, p_org uuid, p_co uuid, p_today date) returns bigint language plpgsql as $b$
    declare j jsonb;
    begin
      j := pg_temp.as_user(p_uid, format('select public.fin_cash_flow(%L, %L)', p_org, p_co))::jsonb;
      return (j ->> 'vouchers')::bigint + coalesce((j -> 'settings' ->> 'tips_owed_pence')::bigint, 0)
        + greatest(0, coalesce((select sum((x ->> 'pence')::bigint) from jsonb_array_elements(j -> 'deposits') x where (x ->> 'event_day')::date > p_today), 0)
          + coalesce((select sum((m ->> 'pence')::bigint) from jsonb_array_elements(j -> 'moves') m where m ->> 'state' not in ('left', 'back', 'unsure') and m ->> 'part' = 'events' and (m ->> 'on_day')::date <= p_today and (m ->> 'event_day')::date > p_today), 0));
    end $b$;
    -- the only amount that was typed for a company, or none
    create function pg_temp.tips(p_org uuid, p_co uuid, p_pence bigint default null, p_on date default null) returns void language sql as $b$
      delete from private.fin_company_tips x where x.company_id = p_co; insert into private.fin_company_tips (organisation_id, company_id, pence, on_day) select p_org, p_co, p_pence, p_on where p_pence is not null $b$;
    create function pg_temp.set(p_uid uuid, p_org uuid, p_co uuid, p jsonb) returns text language sql as $b$ select pg_temp.as_user(p_uid, format('select public.fin_save_cash_settings(%L, %L, %L)', p_org, p_co, p)) $b$;
    create function pg_temp.today(p date) returns void language sql as $b$ select set_config('test.today', p::text, true) $b$;
    create function pg_temp.code() returns text language sql as $b$ select string_agg(substr('23456789ABCDEFGHJKMNPQRSTUVWXYZ', 1 + floor(random() * 31)::int, 1), '') from generate_series(1, 8) $b$;
    create function pg_temp.voucher(p_org uuid, p_loc uuid, p_value int, p_paid int, p_on date, p_expires date) returns uuid language sql as $b$
      insert into public.spa_vouchers (organisation_id, location_id, code, kind, value_pence, expires_on, buyer_name, balance_pence, issued_at, paid_pence, paid_on)
      values (p_org, p_loc, pg_temp.code(), 'value', p_value, p_expires, 'Robin Buyer', p_value, p_on + time '10:00', p_paid, case when p_paid > 0 then p_on end) returning id $b$;
    create function pg_temp.use(p_voucher uuid, p_pence int, p_on date, p_booking uuid default null) returns void language sql as $b$
      insert into public.spa_voucher_redemptions (organisation_id, voucher_id, booking_id, amount_pence, reason, created_at) select x.organisation_id, x.id, p_booking, p_pence, case when p_pence > 0 then 'redeem' else 'cancel_reversal' end, p_on + time '10:00' from public.spa_vouchers x where x.id = p_voucher;
      update public.spa_vouchers x set balance_pence = x.balance_pence - p_pence where x.id = p_voucher $b$;
    create function pg_temp.event(p_org uuid, p_loc uuid, p_day date, p_status text default 'confirmed') returns uuid language sql as $b$
      insert into public.ev_events (organisation_id, location_id, title, event_type, status, starts_at, ends_at, guests, confirmed_at)
      values (p_org, p_loc, 'Sam and Alex wedding', 'wedding', p_status, p_day + time '14:00', p_day + time '23:00', 80, now()) returning id $b$;
    create function pg_temp.invoice(p_event uuid, p_seq int, p_pence int) returns uuid language sql as $b$
      insert into public.ev_invoices (organisation_id, location_id, event_id, kind, seq, number, content, total_pence, issued_on, due_on)
      select e.organisation_id, e.location_id, e.id, 'deposit', (select count(*) + 1 from public.ev_invoices i where i.location_id = e.location_id), 'D-' || p_seq || substr(e.id::text, 1, 4), jsonb_build_object('vat', jsonb_build_object('net_pence', round(p_pence / 1.2))), p_pence, '2026-10-01', '2026-10-10' from public.ev_events e where e.id = p_event returning id $b$;
    create function pg_temp.pay(p_invoice uuid, p_pence int, p_on date, p_method text default 'card', p_refund boolean default false) returns void language sql as $b$
      insert into public.ev_invoice_payments (organisation_id, invoice_id, amount_pence, paid_on, method, refund) select i.organisation_id, i.id, p_pence, p_on, p_method, p_refund from public.ev_invoices i where i.id = p_invoice $b$;
    create function pg_temp.save(p_uid uuid, p_org uuid, p_loc uuid, p_kind text, p_on date, p_pence bigint, p_was bigint default null) returns text language sql as $b$
      select pg_temp.as_user(p_uid, format('select public.fin_save_held(%L, %L, %L, %L, %L, %L)', p_org, p_loc, p_kind, p_on, p_pence, p_was)) $b$;
    create function pg_temp.keep(p_uid uuid, p_org uuid, p_invoice uuid, p_pence int, p_on date, p_seen int) returns text language sql as $b$
      select pg_temp.as_user(p_uid, format('select public.ev_keep_deposit(%L, %L, %L, %L, %L)', p_org, p_invoice, p_pence, p_on, p_seen)) $b$;
    -- a credit note as the page does it: a draft, a look and the press
    create function pg_temp.credit(p_uid uuid, p_org uuid, p_event uuid, p_invoice uuid, p_pence int) returns text language plpgsql as $b$
    declare r text;
    begin
      r := pg_temp.as_user(p_uid, format('select public.ev_save_invoice_draft(%L, %L, ''credit'', %L, null)', p_org, p_event, jsonb_build_object('client_name', 'Robin', 'client_company', '', 'client_address', '2 Low Road', 'reference', '', 'supply_on', null, 'due_on', null, 'notes', 'Agreed', 'credits', p_invoice,
        'lines', jsonb_build_array(jsonb_build_object('name', 'Deposit', 'note', '', 'quantity', 1, 'price_pence', p_pence, 'vat_bp', null)))));
      if r like 'ERR%' then return r; end if;
      r := pg_temp.as_user(p_uid, format('select public.ev_preview_invoice(%L, %L, ''credit'')', p_org, p_event));
      if r like 'ERR%' or r::jsonb -> 'missing' <> '[]' then return 'ERR:' || r; end if;
      return pg_temp.as_user(p_uid, format('select public.ev_issue_invoice(%L, %L, ''credit'', %L)', p_org, p_event, r::jsonb ->> 'check'));
    end $b$;
    create function pg_temp.gaps(p_uid uuid, p_org uuid, p_co uuid) returns text language sql as $b$
      select coalesce(string_agg((g ->> 'gap') || ' ' || (g ->> 'n'), ', '), '') from jsonb_array_elements(pg_temp.as_user(p_uid, format('select public.fin_cash_flow(%L, %L)', p_org, p_co))::jsonb -> 'gaps') g $b$;
    create function pg_temp.price(p_uid uuid, p_org uuid, p_voucher uuid, p_new jsonb, p_was jsonb default '{}') returns text language sql as $b$
      select pg_temp.as_user(p_uid, format('select public.spa_set_voucher_price(%L, %L, %L, %L)', p_org, p_voucher, p_new, p_was)) $b$;
    create function pg_temp.treat(p_org uuid, p_loc uuid, p_treatment uuid, p_booking uuid, p_on date, p_pence int, p_status text) returns uuid language sql as $b$
      insert into public.spa_appointments (organisation_id, location_id, starts_at, ends_at, booking_id, treatment_id, guest_name, price_pence, vat_rate_bp, status)
      values (p_org, p_loc, p_on + time '10:00', p_on + time '11:00', p_booking, p_treatment, 'Robin Guest', p_pence, 2000, p_status) returning id $b$;
    create function pg_temp.start(p_co uuid, p_org uuid, p_day date) returns void language plpgsql as $b$
    begin
      delete from private.fin_bank_balances b using private.fin_bank_accounts a where a.id = b.account_id and a.company_id = p_co;
      if not exists (select 1 from private.fin_bank_accounts a where a.company_id = p_co) then insert into private.fin_bank_accounts (organisation_id, company_id, name) values (p_org, p_co, 'Current'); end if;
      insert into private.fin_bank_balances (account_id, on_day, amount_pence, has_day) select a.id, p_day, 5000000, p_day < private.org_today(p_org) from private.fin_bank_accounts a where a.company_id = p_co;
    end $b$;
  $f$;
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select u, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'held-' || substr(u::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now() from unnest(array[uo, ug, ub]) u;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;
  perform pg_temp.as_user(uo, format('select id from public.create_organisation(%L, %L, %L, %L)', 'Held Org A', 'held-a-' || sfx, '{hotel}', 'Site A'));
  perform pg_temp.as_user(ub, format('select id from public.create_organisation(%L, %L, %L, %L)', 'Held Org B', 'held-b-' || sfx, '{hotel}', 'Site B'));
  select id into org from public.organisations where slug = 'held-a-' || sfx; select id into org_b from public.organisations where slug = 'held-b-' || sfx;
  select id into loc from public.locations where organisation_id = org;
  insert into public.locations (organisation_id, name) values (org, 'Site Two') returning id into loc2;
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source) select o, 'module', m, 'manual' from unnest(array[org, org_b]) o cross join unnest(array['finance', 'events', 'spa']) m;
  insert into public.organisation_modules (organisation_id, module_key) select o, m from unnest(array[org, org_b]) o cross join unnest(array['finance', 'events', 'spa']) m;
  insert into public.memberships (organisation_id, user_id, role_id) select org, ug, x.id from public.roles x where x.organisation_id = org and x.key = 'general_manager';
  insert into public.employee_assignments (organisation_id, membership_id, location_id) select org, x.id, loc from public.memberships x where x.organisation_id = org and x.user_id = ug;
  create or replace function private.org_today(org uuid) returns date language sql stable security definer set search_path = '' as $b$ select coalesce(nullif(current_setting('test.today', true), '')::date, current_date) $b$;
  perform pg_temp.today('2026-12-15');
  perform private.fin_ensure_company(org); select q.id into co from private.fin_companies q where q.organisation_id = org;
  -- before the first invoice, as the app asks
  r := pg_temp.as_user(uo, format('select public.ev_save_invoice_settings(%L, %L, %L)', org, loc, '{"legal_name":"Held Limited","address":"1 High Street","phone":"020 7946 0100","email":"a@example.com","company_number":"","vat_number":"","payment_days":14,"payment_note":"","bank_name":"","sort_code":"","account_number":"","prefix":"HL","first_number":500}')); if r like 'ERR%' then raise exception 'settings %', r; end if;

  -- H1 £1,200 for an event on 12/12 is held on 30/11 and gone on 12/12, when the event is a sale, once
  v := ''; ev := pg_temp.event(org, loc, '2026-12-12', 'completed'); inv := pg_temp.invoice(ev, 1, 120000); perform pg_temp.pay(inv, 120000, '2026-10-20');
  r := pg_temp.k(pg_temp.held(uo, org, loc, '2026-10-01'), 'event_deposits'); if r is distinct from '0 + 120000 - 0 - 0 - 0 = 120000' then v := v || ' oct ' || coalesce(r, 'null'); end if;
  r := pg_temp.k(pg_temp.held(uo, org, loc, '2026-11-01'), 'event_deposits'); if r is distinct from '120000 + 0 - 0 - 0 - 0 = 120000' then v := v || ' nov ' || coalesce(r, 'null'); end if;
  r := pg_temp.k(pg_temp.held(uo, org, loc, '2026-12-01'), 'event_deposits'); if r is distinct from '120000 + 0 - 120000 - 0 - 0 = 0' then v := v || ' dec ' || coalesce(r, 'null'); end if;
  perform pg_temp.today('2026-12-11'); r := pg_temp.k(pg_temp.held(uo, org, loc, '2026-12-01'), 'event_deposits'); if r is distinct from '120000 + 0 - 0 - 0 - 0 = 120000' then v := v || ' the day before ' || coalesce(r, 'null'); end if;
  perform pg_temp.today('2026-12-12'); r := pg_temp.k(pg_temp.held(uo, org, loc, '2026-12-01'), 'event_deposits'); if r not like '% = 0' then v := v || ' the day ' || r; end if;
  select string_agg(to_char(b.day, 'DD/MM') || ' ' || b.gross, ', ') into r from private.fin_booked_items(org, loc, '2026-10-01', '2026-12-31', 'events') b; if r is distinct from '12/12 120000' then v := v || ' sale ' || coalesce(r, 'null'); end if;
  perform pg_temp.today('2026-12-15');
  if v = '' then passed := passed + 1; else fails := fails || ('H1' || v); end if;

  -- H2 a £150 voucher of which £60 is used holds £90; sold with a discount, the same part of what was paid; a treatment that is booked but still to come is not used yet
  v := ''; vo := pg_temp.voucher(org, loc, 15000, 15000, '2026-10-05', '2027-12-31'); perform pg_temp.use(vo, 6000, '2026-11-20');
  r := pg_temp.k(pg_temp.held(uo, org, loc, '2026-11-01'), 'spa_vouchers'); if r is distinct from '15000 + 0 - 6000 - 0 - 0 = 9000' then v := v || ' ' || coalesce(r, 'null'); end if;
  vo := pg_temp.voucher(org, loc, 10000, 7999, '2026-11-02', '2027-12-31'); perform pg_temp.use(vo, 3333, '2026-11-20'), pg_temp.use(vo, 3333, '2026-11-21'), pg_temp.use(vo, 3334, '2026-12-01');
  r := pg_temp.k(pg_temp.held(uo, org, loc, '2026-11-01'), 'spa_vouchers'); if r is distinct from '15000 + 7999 - 11332 - 0 - 0 = 11667' then v := v || ' discount ' || coalesce(r, 'null'); end if;
  r := pg_temp.k(pg_temp.held(uo, org, loc, '2026-12-01'), 'spa_vouchers'); if r is distinct from '11667 + 0 - 2667 - 0 - 0 = 9000' then v := v || ' to the penny ' || coalesce(r, 'null'); end if;
  insert into public.spa_treatments (organisation_id, location_id, name, minutes, price_pence) values (org, loc, 'Massage', 60, 6000) returning id into tr;
  insert into public.spa_bookings (organisation_id, location_id, ref) values (org, loc, 'SPA-' || left(pg_temp.code(), 5)) returning id into bk;
  insert into public.spa_appointments (organisation_id, location_id, starts_at, ends_at, booking_id, treatment_id, guest_name, price_pence, vat_rate_bp)
  values (org, loc, '2026-12-14 10:00+00', '2026-12-14 11:00+00', bk, tr, 'Robin Guest', 6000, 2000) returning id into ap;
  vo := pg_temp.voucher(org, loc, 6000, 6000, '2026-11-03', '2027-12-31'); perform pg_temp.use(vo, 6000, '2026-11-25', bk);
  r := pg_temp.k(pg_temp.held(uo, org, loc, '2026-11-01'), 'spa_vouchers'); if r is distinct from '15000 + 13999 - 11332 - 0 - 0 = 17667' then v := v || ' booked ' || coalesce(r, 'null'); end if;
  r := pg_temp.k(pg_temp.held(uo, org, loc, '2026-12-01'), 'spa_vouchers'); if r is distinct from '17667 + 0 - 8667 - 0 - 0 = 9000' then v := v || ' treated ' || coalesce(r, 'null'); end if;
  if v = '' then passed := passed + 1; else fails := fails || ('H2' || v); end if;

  -- H3 a free voucher holds nothing, and is not one without a price; H4 one that ran out is listed and is no sale
  v := ''; perform pg_temp.voucher(org, loc, 5000, 0, '2026-10-05', '2027-12-31');
  j := pg_temp.held(uo, org, loc, '2026-12-01'); if pg_temp.k(j, 'spa_vouchers') not like '% = 9000' or j -> 'unpriced' is distinct from '{"count": 0, "pence": 0}' then v := v || ' ' || j::text; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('H3' || v); end if;
  v := ''; vo := pg_temp.voucher(org, loc, 10000, 8000, '2026-10-05', '2026-11-30'); perform pg_temp.use(vo, 5000, '2026-11-01');
  j := pg_temp.held(uo, org, loc, '2026-11-01'); if pg_temp.k(j, 'spa_vouchers') not like '% - 0 - 0 = 21667' or j -> 'ran_out' <> '[]' then v := v || ' last day ' || pg_temp.k(j, 'spa_vouchers'); end if;
  j := pg_temp.held(uo, org, loc, '2026-12-01');
  if pg_temp.k(j, 'spa_vouchers') is distinct from '21667 + 0 - 8667 - 0 - 4000 = 9000' then v := v || ' after ' || coalesce(pg_temp.k(j, 'spa_vouchers'), 'null'); end if;
  if j -> 'ran_out' is distinct from '[{"day": "2026-11-30", "paid_pence": 4000, "unpriced_count": 0, "unpriced_pence": 0}]' then v := v || ' list ' || (j -> 'ran_out')::text; end if;
  select coalesce(sum(b.gross), 0) into n from private.fin_booked_items(org, loc, '2026-10-01', '2026-12-31', 'spa') b where b.day <> '2026-12-14'; if n <> 0 then v := v || ' a sale'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('H4' || v); end if;

  -- H5 a refund is given back: all of it or a part, and a voucher that is cancelled
  v := ''; ev := pg_temp.event(org, loc, '2027-03-06'); inv := pg_temp.invoice(ev, 1, 100000); perform pg_temp.pay(inv, 100000, '2026-11-05'), pg_temp.pay(inv, 30000, '2026-12-03', 'bank', true);
  r := pg_temp.k(pg_temp.held(uo, org, loc, '2026-12-01'), 'event_deposits'); if r is distinct from '220000 + 0 - 120000 - 30000 - 0 = 70000' then v := v || ' ' || coalesce(r, 'null'); end if;
  vo := pg_temp.voucher(org, loc, 4000, 4000, '2026-11-05', '2027-12-31'); perform set_config('request.jwt.claims', '', true); update public.spa_vouchers x set status = 'void', voided_reason = 'Given back' where x.id = vo;
  if not exists (select 1 from public.spa_vouchers x where x.id = vo and x.voided_on = (now() at time zone 'Europe/London')::date) then v := v || ' day not kept'; end if;
  update public.spa_vouchers x set voided_on = '2026-12-04' where x.id = vo;
  r := pg_temp.k(pg_temp.held(uo, org, loc, '2026-12-01'), 'spa_vouchers'); if r is distinct from '25667 + 0 - 8667 - 4000 - 4000 = 9000' then v := v || ' voucher ' || coalesce(r, 'null'); end if;
  if v = '' then passed := passed + 1; else fails := fails || ('H5' || v); end if;

  -- T1 several deposits, one paid in part; money moved to another invoice came in once; a payment taken back never came
  v := ''; ev2 := pg_temp.event(org, loc2, '2027-02-20'); inv := pg_temp.invoice(ev2, 1, 50000); inv2 := pg_temp.invoice(ev2, 2, 70000);
  perform pg_temp.pay(inv, 50000, '2026-10-01'), pg_temp.pay(inv2, 20000, '2026-11-01'), pg_temp.pay(inv, 10000, '2026-11-02', 'moved', true), pg_temp.pay(inv2, 10000, '2026-11-02', 'moved'), pg_temp.pay(inv2, 5000, '2026-11-03', 'cash');
  update public.ev_invoice_payments x set reversed_at = now(), reversed_reason = 'Typed twice' where x.invoice_id = inv2 and x.method = 'cash';
  r := pg_temp.k(pg_temp.held(uo, org, loc2, '2026-11-01'), 'event_deposits'); if r is distinct from '50000 + 20000 - 0 - 0 - 0 = 70000' then v := v || ' ' || coalesce(r, 'null'); end if;
  -- T2 moved to another month, the deposits follow; cancelled, or never confirmed and over, it is no sale: still held, and named
  update public.ev_events x set starts_at = '2026-12-05 14:00+00', ends_at = '2026-12-05 23:00+00' where x.id = ev2; r := pg_temp.k(pg_temp.held(uo, org, loc2, '2026-12-01'), 'event_deposits'); if r is distinct from '70000 + 0 - 70000 - 0 - 0 = 0' then v := v || ' earlier ' || coalesce(r, 'null'); end if;
  update public.ev_events x set status = 'provisional' where x.id = ev2; j := pg_temp.held(uo, org, loc2, '2026-12-01'); if pg_temp.k(j, 'event_deposits') not like '% = 70000' or j -> 'no_sale' is distinct from '{"count": 1, "pence": 70000}' then v := v || ' not confirmed ' || pg_temp.k(j, 'event_deposits') || (j -> 'no_sale')::text; end if;
  update public.ev_events x set status = 'cancelled', cancelled_at = now(), starts_at = '2027-02-20 14:00+00', ends_at = '2027-02-20 23:00+00' where x.id = ev2; j := pg_temp.held(uo, org, loc2, '2026-12-01');
  if pg_temp.k(j, 'event_deposits') not like '% = 70000' or j -> 'no_sale' ->> 'count' <> '1' then v := v || ' cancelled ' || pg_temp.k(j, 'event_deposits'); end if;
  if v = '' then passed := passed + 1; else fails := fails || ('T1' || v); end if;

  -- T3 what is written down: the first is there, a later one shows only the change, £0 is none, nothing is not £0; tips of the daily close come on top
  v := ''; j := pg_temp.held(uo, org, loc, '2026-12-01');
  foreach k in array array['room_deposits', 'vouchers_other', 'tips', 'other'] loop if pg_temp.k(j, k) is distinct from '? + 0 - 0 - 0 - 0 = ? not_recorded' then v := v || ' ' || k || ' ' || coalesce(pg_temp.k(j, k), 'null'); end if; end loop;
  r := pg_temp.save(uo, org, loc, 'room_deposits', '2026-10-31', 40000) || pg_temp.save(uo, org, loc, 'room_deposits', '2026-11-30', 65000) || pg_temp.save(uo, org, loc, 'room_deposits', '2026-12-10', 0); if r <> '' then v := v || r; end if;
  r := pg_temp.k(pg_temp.held(uo, org, loc, '2026-10-01'), 'room_deposits'); if r is distinct from '? first 40000 + 0 - 0 - 0 - 0 = 40000' then v := v || ' first ' || coalesce(r, 'null'); end if;
  r := pg_temp.k(pg_temp.held(uo, org, loc, '2026-11-01'), 'room_deposits'); if r is distinct from '40000 + 25000 - 0 - 0 - 0 = 65000' then v := v || ' more ' || coalesce(r, 'null'); end if;
  r := pg_temp.k(pg_temp.held(uo, org, loc, '2026-12-01'), 'room_deposits'); if r is distinct from '65000 + 0 - 65000 - 0 - 0 = 0' then v := v || ' none ' || coalesce(r, 'null'); end if;
  if pg_temp.k(pg_temp.held(uo, org, null, '2026-12-01'), 'room_deposits') not like '% partly' then v := v || ' whole business not partly'; end if;
  insert into private.fin_day_other (organisation_id, location_id, day, kind, pence) values (org, loc, '2026-11-10', 'tips', 9000);
  if pg_temp.k(pg_temp.held(uo, org, loc, '2026-11-01'), 'tips') not like '%not_recorded' then v := v || ' tips guessed'; end if;
  r := pg_temp.save(uo, org, loc, 'tips', '2026-11-10', 20000); insert into private.fin_day_other (organisation_id, location_id, day, kind, pence) values (org, loc, '2026-11-20', 'tips', 5000), (org, loc, '2026-12-02', 'tips', 7000);
  r := pg_temp.k(pg_temp.held(uo, org, loc, '2026-11-01'), 'tips'); if r is distinct from '? first 20000 + 5000 - 0 - 0 - 0 = 25000' then v := v || ' tips ' || coalesce(r, 'null'); end if;
  r := pg_temp.save(uo, org, loc, 'tips', '2026-12-05', 2000); r := pg_temp.k(pg_temp.held(uo, org, loc, '2026-12-01'), 'tips'); if r is distinct from '25000 + 7000 - 30000 - 0 - 0 = 2000' then v := v || ' paid out ' || coalesce(r, 'null'); end if;
  r := pg_temp.save(uo, org, loc, 'tips', '2026-12-05', null, 2000); if r <> '' or pg_temp.k(pg_temp.held(uo, org, loc, '2026-12-01'), 'tips') not like '% = 32000' then v := v || ' taken away ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('T3' || v); end if;

  -- H6 every kind adds up over the months, and each month starts where the last one ended, for a property and the whole business
  v := '';
  for r, d in select coalesce(l::text, ''), m from unnest(array[loc, loc2, null]) l cross join unnest(array['2026-10-01', '2026-11-01', '2026-12-01']::date[]) m loop
    j := pg_temp.held(uo, org, nullif(r, '')::uuid, d);
    select v || coalesce(string_agg(' ' || (x ->> 'kind') || ' ' || d || ' ' || x::text, ''), '') into v from jsonb_array_elements(j -> 'kinds') x
    where x ->> 'end_pence' is not null and coalesce((x ->> 'start_pence')::bigint, 0) + (x ->> 'opened_pence')::bigint + (x ->> 'received_pence')::bigint - (x ->> 'used_pence')::bigint - (x ->> 'given_back_pence')::bigint - (x ->> 'ran_out_pence')::bigint - (x ->> 'kept_pence')::bigint - (x ->> 'no_show_pence')::bigint <> (x ->> 'end_pence')::bigint;
    if d < '2026-12-01' then
      select v || coalesce(string_agg(' next ' || (x ->> 'kind') || d, ''), '') into v from jsonb_array_elements(j -> 'kinds') x
      join jsonb_array_elements(pg_temp.held(uo, org, nullif(r, '')::uuid, (d + interval '1 month')::date) -> 'kinds') y on y ->> 'kind' = x ->> 'kind' where x ->> 'end_pence' is distinct from y ->> 'start_pence';
    end if;
  end loop;
  if v = '' then passed := passed + 1; else fails := fails || ('H6' || v); end if;

  -- H7 the cash flow holds back the same on the same day, whatever day the balance is from, with cash, a cancelled event and one that isn't confirmed
  v := ''; ev2 := pg_temp.event(org, loc2, '2026-12-28', 'provisional'); inv2 := pg_temp.invoice(ev2, 1, 25000); perform pg_temp.pay(inv2, 15000, '2026-12-09', 'cash'), pg_temp.pay(inv2, 10000, '2026-12-10');
  foreach d in array array['2026-11-01', '2026-12-08', '2026-12-10', '2026-12-15']::date[] loop
    perform pg_temp.start(co, org, d); r := pg_temp.sum(pg_temp.held(uo, org, null, '2026-12-01')) || ' ' || pg_temp.flow(uo, org, co, '2026-12-15');
    if split_part(r, ' ', 1) <> split_part(r, ' ', 2) then v := v || ' balance of ' || d || ': ' || r; end if;
  end loop;
  -- the day of the event, and the day after, when nobody confirmed it
  foreach d in array array['2026-12-28', '2026-12-29']::date[] loop perform pg_temp.today(d); r := pg_temp.sum(pg_temp.held(uo, org, null, '2026-12-01')) || ' ' || pg_temp.flow(uo, org, co, d); if split_part(r, ' ', 1) <> split_part(r, ' ', 2) then v := v || ' ' || d || ': ' || r; end if; end loop;
  perform pg_temp.today('2026-12-15');
  if r = '0 0' then v := v || ' nothing held'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('H7' || v); end if;

  -- T4 tips of the cash flow: a property that writes down its own takes its part out of the company's amount; the rest counts for the others, and never goes to £0 without a word
  v := ''; perform pg_temp.tips(org, co, 33000, '2026-12-01');
  -- this property had 25000 of it on that day, so 8000 is left for the other one
  j := pg_temp.held(uo, org, null, '2026-12-01'); if pg_temp.k(j, 'tips') is distinct from '25000 first 8000 + 7000 - 0 - 0 - 0 = 40000' or pg_temp.x(j, 'tips', 'company_pence') <> '8000' then v := v || ' the rest ' || pg_temp.k(j, 'tips') || ' ' || pg_temp.x(j, 'tips', 'company_pence'); end if;
  if pg_temp.sum(j) <> pg_temp.flow(uo, org, co, '2026-12-15') then v := v || ' not the same'; end if;
  j := pg_temp.as_user(uo, format('select public.fin_cash_flow(%L, %L)', org, co))::jsonb; if j -> 'tips_note' is distinct from '{"missing": 0, "company_pence": 8000}' or j ->> 'tips_use' is distinct from 'some' then v := v || ' flow ' || coalesce(j ->> 'tips_note', 'null') || coalesce(j ->> 'tips_use', 'null'); end if;
  -- it wrote £0 and nothing else: the £330 stays
  r := pg_temp.save(uo, org, loc, 'tips', '2026-11-10', null, 20000) || pg_temp.save(uo, org, loc, 'tips', '2026-11-30', 0); delete from private.fin_day_other x where x.location_id = loc and x.kind = 'tips' and x.day > '2026-11-30';
  j := pg_temp.held(uo, org, null, '2026-12-01'); if r <> '' or pg_temp.k(j, 'tips') is distinct from '0 first 33000 + 0 - 0 - 0 - 0 = 33000' or pg_temp.flow(uo, org, co, '2026-12-15') <> pg_temp.sum(j) then v := v || ' dropped ' || r || pg_temp.k(j, 'tips'); end if;
  -- the first amount after that day comes out of it, and when all have written, theirs is what counts
  r := pg_temp.save(uo, org, loc, 'tips', '2026-11-30', null, 0) || pg_temp.save(uo, org, loc, 'tips', '2026-12-05', 10000);
  r := r || pg_temp.k(pg_temp.held(uo, org, null, '2026-12-01'), 'tips'); if r is distinct from '? first 33000 + 0 - 0 - 0 - 0 = 33000' then v := v || ' after ' || coalesce(r, 'null'); end if;
  r := pg_temp.save(uo, org, loc2, 'tips', '2026-12-08', 5000) || pg_temp.k(pg_temp.held(uo, org, null, '2026-12-01'), 'tips'); if r is distinct from '? first 33000 + 0 - 18000 - 0 - 0 = 15000' then v := v || ' all ' || coalesce(r, 'null'); end if;
  j := pg_temp.held(uo, org, null, '2026-12-01'); if pg_temp.sum(j) <> pg_temp.flow(uo, org, co, '2026-12-15') or pg_temp.x(j, 'tips', 'company_pence') <> '0' or pg_temp.x(j, 'tips', 'written_on') <> '2026-12-05' then v := v || ' all: not the same'; end if;
  if pg_temp.as_user(uo, format('select public.fin_cash_setup(%L, %L) ->> ''tips_use''', org, co)) <> 'all' then v := v || ' setup'; end if;
  -- only one property wrote, and the company nothing: both pages can say that it isn't complete
  r := pg_temp.save(uo, org, loc2, 'tips', '2026-12-08', null, 5000); perform pg_temp.tips(org, co);
  if pg_temp.k(pg_temp.held(uo, org, null, '2026-12-01'), 'tips') not like '% = 10000 partly' or pg_temp.as_user(uo, format('select public.fin_cash_flow(%L, %L) ->> ''tips_note''', org, co)) <> '{"missing": 1, "company_pence": 0}' then v := v || ' partly'; end if;
  -- a company with one property: the newer of the two
  update public.locations x set archived_at = now() where x.id = loc2; perform pg_temp.tips(org, co, 33000, '2026-12-10');
  if pg_temp.k(pg_temp.held(uo, org, loc, '2026-12-01'), 'tips') not like '% = 33000' or pg_temp.as_user(uo, format('select public.fin_cash_setup(%L, %L) ->> ''tips_use''', org, co)) <> 'newest' then v := v || ' one property'; end if;
  update public.locations x set archived_at = null where x.id = loc2; r := pg_temp.save(uo, org, loc, 'tips', '2026-12-05', null, 10000);
  r := pg_temp.k(pg_temp.held(uo, org, null, '2026-12-01'), 'tips'); if r is distinct from '? first 33000 + 0 - 0 - 0 - 0 = 33000' or pg_temp.as_user(uo, format('select public.fin_cash_setup(%L, %L) ->> ''tips_use''', org, co)) <> '' then v := v || ' of the cash flow ' || coalesce(r, 'null'); end if;
  if v = '' then passed := passed + 1; else fails := fails || ('T4' || v); end if;

  -- T5 a voucher whose price nobody wrote down counts with the value that is left, on its own line, here and in the cash flow, and both say how many
  v := ''; n := pg_temp.sum(pg_temp.held(uo, org, null, '2026-12-01'));
  vo := pg_temp.voucher(org, loc, 20000, null, '2026-10-10', '2027-12-31'); perform pg_temp.use(vo, 5000, '2026-12-02'), pg_temp.voucher(org, loc, 3000, null, '2026-10-10', '2026-12-08');
  j := pg_temp.held(uo, org, loc, '2026-12-01'); if j -> 'unpriced' is distinct from '{"count": 1, "pence": 15000}' or not j -> 'ran_out' @> '[{"day": "2026-12-08", "paid_pence": 0, "unpriced_count": 1, "unpriced_pence": 3000}]' then v := v || ' ' || (j -> 'unpriced')::text || (j -> 'ran_out')::text; end if;
  if pg_temp.k(j, 'spa_unpriced') is distinct from '23000 + 0 - 5000 - 0 - 3000 = 15000' or pg_temp.k(j, 'spa_vouchers') not like '% = 9000' then v := v || ' line ' || coalesce(pg_temp.k(j, 'spa_unpriced'), 'none'); end if;
  if pg_temp.held(uo, org, loc, '2026-11-01') -> 'unpriced' is distinct from '{"count": 2, "pence": 23000}' then v := v || ' november'; end if;
  if pg_temp.sum(pg_temp.held(uo, org, null, '2026-12-01')) <> n + 15000 or pg_temp.flow(uo, org, co, '2026-12-15') <> n + 15000 then v := v || ' not in the total ' || pg_temp.flow(uo, org, co, '2026-12-15'); end if;
  if pg_temp.as_user(uo, format('select public.fin_cash_flow(%L, %L) -> ''vouchers_unpriced''', org, co)) <> '{"count": 1, "pence": 15000}' then v := v || ' flow'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('T5' || v); end if;

  -- F1 twenty unused £100 vouchers from before the price was asked: £2,000 of guest money, as it was before
  v := ''; n := pg_temp.flow(uo, org, co, '2026-12-15'); perform pg_temp.voucher(org, loc, 10000, null, '2026-11-30', '2027-11-30') from generate_series(1, 20);
  if pg_temp.flow(uo, org, co, '2026-12-15') <> n + 200000 or pg_temp.sum(pg_temp.held(uo, org, null, '2026-12-01')) <> n + 200000 then v := v || ' ' || pg_temp.flow(uo, org, co, '2026-12-15') - n; end if;
  delete from public.spa_vouchers x where x.organisation_id = org and x.paid_pence is null and x.balance_pence = 10000;
  if v = '' then passed := passed + 1; else fails := fails || ('F1' || v); end if;

  -- F2 the price is written down later, or put right, by somebody who may issue vouchers: it leaves the estimate, and both pages follow
  v := ''; r := pg_temp.price(uo, org, vo, '{"paid_pence": 16000, "paid_on": "2026-11-05", "paid_by": "card"}'); if r <> '' then v := v || ' refused ' || r; end if;
  j := pg_temp.held(uo, org, loc, '2026-12-01'); if pg_temp.k(j, 'spa_unpriced') not like '% = 0' or pg_temp.k(j, 'spa_vouchers') not like '% = 21000' or j -> 'unpriced' ->> 'count' <> '0' then v := v || ' ' || pg_temp.k(j, 'spa_vouchers'); end if;
  if pg_temp.k(pg_temp.held(uo, org, loc, '2026-10-01'), 'spa_unpriced') not like '% = 3000' then v := v || ' october'; end if;
  if pg_temp.sum(pg_temp.held(uo, org, null, '2026-12-01')) <> pg_temp.flow(uo, org, co, '2026-12-15') then v := v || ' not the same'; end if;
  k := '{"paid_pence": 16000, "paid_on": "2026-11-05", "paid_by": "card"}';
  -- somebody else changed it in the meantime; the same answer twice is no quarrel
  r := pg_temp.price(uo, org, vo, '{"paid_pence": 100, "paid_on": "2026-11-05", "paid_by": "card"}'); if r not like 'ERR:22023:%' then v := v || ' over somebody ' || r; end if;
  r := pg_temp.price(uo, org, vo, k::jsonb); if r <> '' then v := v || ' twice ' || r; end if;
  r := pg_temp.price(uo, org, vo, '{"paid_pence": 0}', k::jsonb); if r <> '' or not exists (select 1 from public.spa_vouchers x where x.id = vo and x.paid_pence = 0 and x.paid_on is null and x.paid_by is null) then v := v || ' free ' || r; end if;
  r := pg_temp.price(uo, org, vo, k::jsonb, '{"paid_pence": 0}'); if r <> '' then v := v || ' back ' || r; end if;
  foreach r in array array['{}', '{"paid_pence": null}', '{"paid_pence": -1}', '{"paid_pence": 1000001}', '{"paid_pence": "x"}', '{"paid_pence": 1, "paid_by": "card"}', '{"paid_pence": 1, "paid_on": "2099-01-01", "paid_by": "card"}', '{"paid_pence": 1, "paid_on": "2020-01-01", "paid_by": "card"}', '{"paid_pence": 1, "paid_on": "2026-11-05"}', '{"paid_pence": 1, "paid_on": "2026-11-05", "paid_by": "gold"}'] loop
    if pg_temp.price(uo, org, vo, r::jsonb, k::jsonb) not like 'ERR:22023:%' then v := v || ' accepted ' || r; end if;
  end loop;
  -- another business, somebody of the other property, and a person without the right
  insert into public.memberships (organisation_id, user_id, role_id) select org, ub, x.id from public.roles x where x.organisation_id = org and x.key = 'staff';
  insert into public.employee_assignments (organisation_id, membership_id, location_id) select org, x.id, loc from public.memberships x where x.organisation_id = org and x.user_id = ub;
  if pg_temp.price(ub, org, vo, '{"paid_pence": 0}', k::jsonb) not like 'ERR:42501:%' or pg_temp.price(ub, org_b, vo, '{"paid_pence": 0}', k::jsonb) not like 'ERR:42501:%' or has_function_privilege('anon', 'public.spa_set_voucher_price(uuid, uuid, jsonb, jsonb)', 'execute') then v := v || ' let in'; end if;
  delete from public.memberships x where x.organisation_id = org and x.user_id = ub;
  select string_agg(a.changes::text, ' ') into r from public.audit_logs a where a.organisation_id = org and a.entity_type = 'spa_vouchers' and a.action = 'update' and a.entity_id = vo and a.changes ? 'paid_pence' and a.actor_id = uo;
  if r is null or r ~* 'robin' or exists (select 1 from public.spa_vouchers x where x.id = vo and r like '%' || x.code || '%') then v := v || ' audit ' || coalesce(r, 'none'); end if;
  if v = '' then passed := passed + 1; else fails := fails || ('F2' || v); end if;

  -- F3 in a month that is locked too: its profit and loss stays as it was signed, and only the money held is worked out again
  v := ''; perform private.fin_work_out_month(org, loc, '2026-11-01');
  insert into private.fin_months (organisation_id, location_id, month, status, version, rows) values (org, loc, '2026-11-01', 'locked', 1, (select coalesce(jsonb_agg(to_jsonb(q)), '[]') from private.fin_rows_of(org, loc, '2026-11-01') q));
  if not private.fin_month_locked(org, loc, '2026-11-01', '2026-11-30') then v := v || ' not locked'; end if;
  select md5(string_agg(to_jsonb(x)::text, '' order by to_jsonb(x)::text)) into r from private.fin_rows_of(org, loc, '2026-11-01') x;
  if r is null then v := v || ' no month'; end if;
  if pg_temp.price(uo, org, vo, '{"paid_pence": 12000, "paid_on": "2026-11-06", "paid_by": "cash"}', k::jsonb) <> '' then v := v || ' refused'; end if;
  perform private.fin_ensure(org, null, '2026-11-01', '2026-11-30', null);
  if r is distinct from (select md5(string_agg(to_jsonb(x)::text, '' order by to_jsonb(x)::text)) from private.fin_rows_of(org, loc, '2026-11-01') x) then v := v || ' the month changed'; end if;
  if pg_temp.k(pg_temp.held(uo, org, loc, '2026-11-01'), 'spa_vouchers') not like '23000 + 29999 %' then v := v || ' held ' || pg_temp.k(pg_temp.held(uo, org, loc, '2026-11-01'), 'spa_vouchers'); end if;
  delete from private.fin_months x where x.organisation_id = org; if pg_temp.price(uo, org, vo, k::jsonb, '{"paid_pence": 12000, "paid_on": "2026-11-06", "paid_by": "cash"}') <> '' then v := v || ' back'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('F3' || v); end if;

  -- F4 a deposit that is kept after a cancellation: held and listed until somebody says so, then gone on that day, on a line of its own, and never a sale
  v := ''; ev2 := pg_temp.event(org, loc, '2026-10-10'); inv2 := pg_temp.invoice(ev2, 1, 200000); perform pg_temp.pay(inv2, 200000, '2026-10-02');
  r := pg_temp.keep(uo, org, inv2, 100, '2026-12-05', 200000); if r not like 'ERR:22023:%' then v := v || ' of a booking that is on ' || r; end if;
  update public.ev_events x set status = 'cancelled', cancelled_at = '2026-10-03' where x.id = ev2; j := pg_temp.held(uo, org, loc, '2026-12-01'); n := pg_temp.sum(pg_temp.held(uo, org, null, '2026-12-01'));
  if j -> 'no_sale' is distinct from '{"count": 1, "pence": 200000}' or j -> 'kept' <> '[]' then v := v || ' not listed ' || (j -> 'no_sale')::text; end if;
  if j -> 'to_answer' is distinct from jsonb_build_array(jsonb_build_object('id', inv2, 'pence', 200000)) then v := v || ' which invoice ' || coalesce((j -> 'to_answer')::text, 'null'); end if;
  r := pg_temp.as_user(uo, format('select public.ev_deposit_answers(%L, %L)', org, inv2)); if r not like '{%' or (r::jsonb ->> 'left_pence') is distinct from '200000' then v := v || ' to answer ' || r; end if;
  r := pg_temp.keep(uo, org, inv2, 150000, '2026-12-05', 200000); if r like 'ERR%' then v := v || ' ' || r; end if;
  j := pg_temp.held(uo, org, loc, '2026-12-01');
  if pg_temp.x(j, 'event_deposits', 'kept_pence') <> '150000' or j -> 'no_sale' is distinct from '{"count": 1, "pence": 50000}' or j -> 'kept' is distinct from '[{"day": "2026-12-05", "what": "deposit", "pence": 150000}]' then v := v || ' kept ' || pg_temp.k(j, 'event_deposits') || (j -> 'no_sale')::text || (j -> 'kept')::text; end if;
  if pg_temp.x(pg_temp.held(uo, org, loc, '2026-11-01'), 'event_deposits', 'kept_pence') <> '0' then v := v || ' too early'; end if;
  foreach d in array array['2026-09-01', '2026-12-04', '2026-12-10']::date[] loop perform pg_temp.start(co, org, d); if pg_temp.flow(uo, org, co, '2026-12-15') <> n - 150000 then v := v || ' flow with a balance of ' || d || ': ' || pg_temp.flow(uo, org, co, '2026-12-15') || ' not ' || n - 150000; end if; end loop;
  if exists (select 1 from private.fin_booked_items(org, loc, '2026-10-01', '2026-12-31', 'events') b where b.day in ('2026-10-10', '2026-12-05')) then v := v || ' a sale'; end if;
  -- no more than is there, not twice, not before it was paid, not in the future; and what is kept can't be given back or taken back
  foreach r in array array[pg_temp.keep(uo, org, inv2, 50001, '2026-12-05', 50000), pg_temp.keep(uo, org, inv2, 50000, '2026-12-05', 200000), pg_temp.keep(uo, org, inv2, 0, '2026-12-05', 50000), pg_temp.keep(uo, org, inv2, 100, '2026-10-01', 50000), pg_temp.keep(uo, org, inv2, 100, '2026-12-16', 50000), pg_temp.keep(uo, org, inv2, 100, null, 50000),
      pg_temp.as_user(uo, format('select public.ev_record_payment(%L, %L, 50001, %L, ''bank'', null, true, false, 0)', org, inv2, '2026-12-06')), pg_temp.as_user(uo, format('select public.ev_reverse_payment(%L, %L, ''Typed twice'')', org, (select x.id from public.ev_invoice_payments x where x.invoice_id = inv2)))] loop
    if r is null or r not like 'ERR:22023:%' and r not like 'ERR:P0001:%' then v := v || ' accepted ' || coalesce(r, 'null'); end if;
  end loop;
  r := pg_temp.as_user(uo, format('select public.ev_record_payment(%L, %L, 50000, %L, ''bank'', null, true, false, 0)', org, inv2, '2026-12-06')); if r like 'ERR%' then v := v || ' the rest back ' || r; end if;
  j := pg_temp.held(uo, org, loc, '2026-12-01'); if j -> 'no_sale' ->> 'count' <> '0' then v := v || ' still listed'; end if;
  -- the right of deposits and refunds, at the invoice's own property
  if pg_temp.keep(ub, org, inv2, 1, '2026-12-05', 0) not like 'ERR:42501:%' or pg_temp.keep(ub, org_b, inv2, 1, '2026-12-05', 0) not like 'ERR:42501:%' or pg_temp.as_user(ub, format('select public.ev_deposit_answers(%L, %L)', org_b, inv2)) not like 'ERR:42501:%' or pg_temp.as_user(uo, 'select count(*) from private.ev_kept') not like 'ERR:42501:%'
    or has_function_privilege('anon', 'public.ev_keep_deposit(uuid, uuid, integer, date, integer)', 'execute') or has_function_privilege('anon', 'public.ev_take_back_kept(uuid, uuid)', 'execute') or has_function_privilege('anon', 'public.ev_deposit_answers(uuid, uuid)', 'execute') then v := v || ' let in'; end if;
  -- the booking is on again: it is a sale after all, and the answer counts for nothing
  update public.ev_events x set status = 'confirmed', cancelled_at = null where x.id = ev2; if pg_temp.x(pg_temp.held(uo, org, loc, '2026-12-01'), 'event_deposits', 'kept_pence') <> '0' then v := v || ' kept and a sale'; end if;
  update public.ev_events x set status = 'cancelled', cancelled_at = now() where x.id = ev2;
  -- a wrong answer is taken back, once
  k := (select x.id::text from private.ev_kept x where x.invoice_id = inv2); if pg_temp.as_user(ub, format('select public.ev_take_back_kept(%L, %L)', org_b, k)) not like 'ERR:42501:%' then v := v || ' taken back by another business'; end if;
  r := pg_temp.as_user(uo, format('select public.ev_take_back_kept(%L, %L)', org, k)); if r <> '' or pg_temp.held(uo, org, loc, '2026-12-01') -> 'no_sale' ->> 'pence' <> '150000' then v := v || ' taken back ' || r; end if;
  if pg_temp.as_user(uo, format('select public.ev_take_back_kept(%L, %L)', org, k)) not like 'ERR:P0001:%' then v := v || ' twice'; end if;
  select string_agg(a.changes::text, ' ') into r from public.audit_logs a where a.organisation_id = org and a.entity_type = 'ev_kept'; if r is null or r ~ '150000' then v := v || ' audit ' || coalesce(r, 'none'); end if;
  -- money that a credit note says is owed back can't be kept
  insert into public.ev_invoices (organisation_id, location_id, event_id, kind, seq, number, content, total_pence, issued_on, credits_id) select org, loc, ev2, 'credit', 900, 'C-900', '{"vat": {"net_pence": 100000}}', 120000, '2026-12-07', inv2;
  r := pg_temp.as_user(uo, format('select public.ev_deposit_answers(%L, %L) ->> ''left_pence''', org, inv2)); if r <> '80000' then v := v || ' owed back ' || r; end if;
  if pg_temp.keep(uo, org, inv2, 80001, '2026-12-08', 80000) not like 'ERR:22023:%' then v := v || ' owed back is kept'; end if;
  delete from public.ev_invoices x where x.credits_id = inv2;
  if v = '' then passed := passed + 1; else fails := fails || ('F4' || v); end if;

  -- F5 a no-show that a voucher paid for: no sale, so a line of its own; the treatments of that booking that were given are used, and what is given back is held again
  v := ''; j := pg_temp.held(uo, org, loc, '2026-12-01'); n := pg_temp.x(j, 'spa_vouchers', 'end_pence')::bigint;
  insert into public.spa_bookings (organisation_id, location_id, ref) values (org, loc, 'SPA-' || left(pg_temp.code(), 5)) returning id into bk;
  perform pg_temp.treat(org, loc, tr, bk, '2026-12-11', 6000, 'no_show'), pg_temp.treat(org, loc, tr, bk, '2026-12-11', 3000, 'completed'), pg_temp.treat(org, loc, tr, bk, '2026-12-11', 5000, 'cancelled');
  vo := pg_temp.voucher(org, loc, 9000, 9000, '2026-11-03', '2027-12-31'); perform pg_temp.use(vo, 9000, '2026-12-01', bk); r := pg_temp.x(j, 'spa_vouchers', 'used_pence');
  j := pg_temp.held(uo, org, loc, '2026-12-01');
  if pg_temp.x(j, 'spa_vouchers', 'no_show_pence') <> '6000' or pg_temp.x(j, 'spa_vouchers', 'used_pence')::bigint - r::bigint <> 3000 or pg_temp.x(j, 'spa_vouchers', 'end_pence')::bigint <> n then v := v || ' ' || pg_temp.k(j, 'spa_vouchers'); end if;
  if not j -> 'kept' @> '[{"day": "2026-12-11", "what": "no_show", "pence": 6000}]' then v := v || ' not listed ' || (j -> 'kept')::text; end if;
  select coalesce(sum(b.gross), 0) into r from private.fin_booked_items(org, loc, '2026-12-11', '2026-12-11', 'spa') b; if r <> '3000' then v := v || ' sale ' || r; end if;
  if pg_temp.sum(pg_temp.held(uo, org, null, '2026-12-01')) <> pg_temp.flow(uo, org, co, '2026-12-15') then v := v || ' not the same'; end if;
  perform pg_temp.use(vo, -9000, '2026-12-12', bk); if pg_temp.x(pg_temp.held(uo, org, loc, '2026-12-01'), 'spa_vouchers', 'no_show_pence') <> '0' then v := v || ' given back'; end if;
  -- to the penny, with a discount and thirds
  insert into public.spa_bookings (organisation_id, location_id, ref) values (org, loc, 'SPA-' || left(pg_temp.code(), 5)) returning id into bk;
  perform pg_temp.treat(org, loc, tr, bk, x, 3333, y) from (values (date '2026-12-01', 'completed'), ('2026-12-02', 'no_show'), ('2026-12-03', 'completed')) q(x, y); vo := pg_temp.voucher(org, loc, 9999, 7000, '2026-11-03', '2027-12-31'); perform pg_temp.use(vo, 9999, '2026-11-20', bk);
  if (select string_agg(m.day || ' ' || m.what || ' ' || m.pence, ', ' order by m.day) from private.fin_held_moves(org) m where m.day in ('2026-12-01', '2026-12-03') and m.kind = 'spa_vouchers' and m.what = 'used' or m.day = '2026-12-02' and m.what = 'no_show') is distinct from '2026-12-01 used -5000, 2026-12-02 no_show -2334, 2026-12-03 used -2333' then
    v := v || ' thirds ' || (select string_agg(m.day || ' ' || m.what || ' ' || m.pence, ', ' order by m.day) from private.fin_held_moves(org) m where m.kind = 'spa_vouchers' and m.day between '2026-12-01' and '2026-12-03'); end if;
  if v = '' then passed := passed + 1; else fails := fails || ('F5' || v); end if;

  -- F6 money moved to another event after its day: not used after all, and it came in once
  v := ''; ev := pg_temp.event(org, loc2, '2026-12-03', 'completed'); inv := pg_temp.invoice(ev, 1, 80000); perform pg_temp.pay(inv, 80000, '2026-10-20'); ev2 := pg_temp.event(org, loc2, '2027-03-10'); inv2 := pg_temp.invoice(ev2, 1, 50000);
  j := pg_temp.held(uo, org, loc2, '2026-12-01'); perform pg_temp.pay(inv, 50000, '2026-12-13', 'moved', true), pg_temp.pay(inv2, 50000, '2026-12-13', 'moved');
  k := pg_temp.held(uo, org, loc2, '2026-12-01')::text;
  if pg_temp.x(k::jsonb, 'event_deposits', 'received_pence') <> pg_temp.x(j, 'event_deposits', 'received_pence') or pg_temp.x(k::jsonb, 'event_deposits', 'used_pence')::bigint <> pg_temp.x(j, 'event_deposits', 'used_pence')::bigint - 50000
    or pg_temp.x(k::jsonb, 'event_deposits', 'end_pence')::bigint <> pg_temp.x(j, 'event_deposits', 'end_pence')::bigint + 50000 then v := v || ' ' || pg_temp.k(j, 'event_deposits') || ' then ' || pg_temp.k(k::jsonb, 'event_deposits'); end if;
  if pg_temp.sum(pg_temp.held(uo, org, null, '2026-12-01')) <> pg_temp.flow(uo, org, co, '2026-12-15') then v := v || ' not the same'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('F6' || v); end if;

  -- F7 every pound that leaves is a sale, given back, ran out, kept or a no-show: nothing else is ever said
  v := ''; select string_agg(distinct m.what, ', ') into r from private.fin_held_moves(org) m where m.what not in ('opening', 'received', 'used', 'given_back', 'ran_out', 'kept', 'no_show'); if r is not null then v := v || ' ' || r; end if;
  -- what vouchers and deposits paid for by a day that is over, against the sales of those treatments and events
  if exists (select 1 from public.spa_appointments a where a.organisation_id = org and a.status = 'no_show' and exists (select 1 from private.fin_booked_items(org, a.location_id, (a.starts_at at time zone 'Europe/London')::date, (a.starts_at at time zone 'Europe/London')::date, 'spa') b where b.gross = a.price_pence
      and not exists (select 1 from public.spa_appointments c where c.organisation_id = org and c.id <> a.id and c.status <> 'no_show' and c.price_pence = a.price_pence and (c.starts_at at time zone 'Europe/London')::date = (a.starts_at at time zone 'Europe/London')::date))) then v := v || ' a no-show is a sale'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('F7' || v); end if;

  -- F8 the last item of a line is archived: £0 at the end of that month, unless somebody typed what was there
  v := ''; insert into public.locations (organisation_id, name) values (org, 'Site Three') returning id into loc3;
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source) values (org, 'module', 'stock', 'manual'); insert into public.organisation_modules (organisation_id, module_key) values (org, 'stock');
  insert into public.st_items (organisation_id, location_id, name, category, unit, unit_cost_exact, created_at) values (org, loc3, 'Wine', 'alcohol', 'each', 1000, '2026-01-05') returning id into ap;
  insert into public.st_stocktakes (organisation_id, location_id, status, started_at, submitted_at, approved_at) values (org, loc3, 'approved', '2026-02-28 20:00', '2026-02-28 21:00', '2026-02-28 22:00') returning id into bk;
  insert into public.st_stocktake_counts (client_id, organisation_id, stocktake_id, item_id, quantity, counted_at, received_at) values (gen_random_uuid(), org, bk, ap, 100, '2026-02-28 20:30', '2026-02-28 20:30');
  insert into private.fin_stock_values (organisation_id, location_id, line, on_day, pence) values (org, loc3, 'stock_drink', '2026-10-31', 500000), (org, loc3, 'stock_drink', '2026-11-30', 480000);
  update public.st_items x set archived_at = '2026-11-20' where x.id = ap;
  select x.state || ' ' || x.pence into r from private.fin_stock_ends(org, loc3, 'stock_drink', '2026-11-30') x; if r is distinct from 'typed 480000' then v := v || ' ' || coalesce(r, 'null'); end if;
  select x.used_pence into n from private.fin_stock_used(org, loc3, '2026-11-01', 'bills') x where x.line = 'stock_drink'; if n is distinct from 20000 then v := v || ' used ' || coalesce(n, -1); end if;
  delete from private.fin_stock_values x where x.location_id = loc3 and x.on_day = '2026-11-30'; select x.state || ' ' || x.pence into r from private.fin_stock_ends(org, loc3, 'stock_drink', '2026-11-30') x; if r is distinct from 'counted 0' then v := v || ' nothing typed ' || coalesce(r, 'null'); end if;
  update public.locations x set archived_at = now() where x.id = loc3;
  if v = '' then passed := passed + 1; else fails := fails || ('F8' || v); end if;

  -- F9 a credit note can't eat into what was kept, through the app's own functions: after the answer is taken back, or for the rest, it can; and one that is there already is money owed back, not kept
  v := ''; ev2 := pg_temp.event(org, loc, '2026-10-20'); update public.ev_events x set status = 'cancelled', cancelled_at = '2026-10-03' where x.id = ev2; 
  insert into public.ev_invoices (organisation_id, location_id, event_id, kind, seq, number, content, total_pence, issued_on, due_on)
  values (org, loc, ev2, 'deposit', 300, 'D-300', '{"vat": {"registered": false, "net_pence": 200000, "vat_pence": 0}, "rates": [{"vat_bp": null, "net_pence": 200000, "vat_pence": 0, "gross_pence": 200000}], "lines": [{"name": "Deposit", "quantity": 1, "price_pence": 200000}]}', 200000, '2026-10-01', '2026-10-10') returning id into inv2;
  perform pg_temp.pay(inv2, 200000, '2026-10-02'); perform pg_temp.start(co, org, '2026-12-10');
  j := pg_temp.held(uo, org, null, '2026-12-01'); n := pg_temp.sum(j); d1 := (j -> 'no_sale' ->> 'pence')::bigint - 200000; if coalesce(j ->> 'owed_back_pence', '0') <> '0' then v := v || ' owed before'; end if;
  r := pg_temp.keep(uo, org, inv2, 150000, '2026-12-05', 200000); if r like 'ERR%' then v := v || ' keep ' || r; end if;
  r := pg_temp.credit(uo, org, ev2, inv2, 50001); if r not like 'ERR:22023:%keep £1,500.00%£500.00%' then v := v || ' eats into it: ' || r; end if;
  if exists (select 1 from public.ev_invoices x where x.credits_id = inv2) or not exists (select 1 from public.ev_invoice_drafts x where x.event_id = ev2 and x.kind = 'credit') then v := v || ' issued, or the draft is gone'; end if;
  r := pg_temp.credit(uo, org, ev2, inv2, 50000); if r like 'ERR%' then v := v || ' the rest ' || r; end if;
  if pg_temp.credit(uo, org, ev2, inv2, 1) not like 'ERR:22023:%' then v := v || ' and more'; end if;
  r := pg_temp.as_user(uo, format('select public.ev_take_back_kept(%L, %L)', org, (select x.id from private.ev_kept x where x.invoice_id = inv2))); r := pg_temp.credit(uo, org, ev2, inv2, 150000); if r like 'ERR%' then v := v || ' after it was taken back ' || r; end if;
  -- credited, not given back and not kept: held until it is given back. The cash flow takes it as paid back today, and the page says how much that is
  j := pg_temp.held(uo, org, null, '2026-12-01'); if pg_temp.sum(j) <> n or (j -> 'no_sale' ->> 'pence')::bigint <> d1 + 200000 or j ->> 'to_answer' like '%' || inv2 || '%' or j ->> 'owed_back_pence' is distinct from '200000' then v := v || ' owed back ' || pg_temp.sum(j) || (j -> 'no_sale')::text || (j -> 'to_answer')::text || coalesce(j ->> 'owed_back_pence', 'nothing'); end if;
  if pg_temp.flow(uo, org, co, '2026-12-15') <> n - 200000 then v := v || ' flow ' || pg_temp.flow(uo, org, co, '2026-12-15'); end if;
  if pg_temp.held(uo, org, null, '2026-11-01') ->> 'owed_back_pence' <> '0' then v := v || ' owed on another day'; end if;
  -- an answer and a credit note from before this rule: what is owed back counts as held
  insert into private.ev_kept (organisation_id, invoice_id, amount_pence, kept_on, recorded_by) values (org, inv2, 150000, '2026-12-05', uo);
  k := pg_temp.sum(pg_temp.held(uo, org, null, '2026-12-01')) || ' ' || pg_temp.x(pg_temp.held(uo, org, null, '2026-12-01'), 'event_deposits', 'kept_pence') || ' ' || pg_temp.flow(uo, org, co, '2026-12-15'); if k <> n || ' 0 ' || n - 200000 then v := v || ' old rows: ' || k; end if;
  delete from public.ev_invoices x where x.credits_id = inv2 and x.total_pence = 150000;
  insert into public.ev_invoices (organisation_id, location_id, event_id, kind, seq, number, content, total_pence, issued_on, credits_id) values (org, loc, ev2, 'credit', 901, 'C-901', '{}', 100000, '2026-12-07', inv2);
  k := pg_temp.sum(pg_temp.held(uo, org, null, '2026-12-01')) || ' ' || pg_temp.x(pg_temp.held(uo, org, null, '2026-12-01'), 'event_deposits', 'kept_pence') || ' ' || pg_temp.flow(uo, org, co, '2026-12-15') || ' ' || ((pg_temp.held(uo, org, null, '2026-12-01') -> 'no_sale' ->> 'pence')::bigint - d1); if k <> n - 50000 || ' 50000 ' || n - 200000 || ' 150000' then v := v || ' old rows in part: ' || k; end if;
  delete from public.ev_invoice_payments x where x.invoice_id = inv2; delete from private.ev_kept x where x.invoice_id = inv2; delete from public.ev_invoices x where x.credits_id = inv2; delete from public.ev_invoices x where x.id = inv2; delete from public.ev_events x where x.id = ev2;
  if v = '' then passed := passed + 1; else fails := fails || ('F9' || v); end if;

  -- H8 no name, code or person in an answer, an error or the audit; no amount in the audit
  v := ''; j := pg_temp.held(uo, org, null, '2026-12-01');
  if regexp_replace(j::text, '[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}', '', 'g') ~* 'robin|sam and|wedding|D-1|SPA-' or exists (select 1 from public.spa_vouchers x where x.organisation_id = org and j::text like '%' || x.code || '%') then v := v || ' answer'; end if;
  select string_agg(a.action || ' ' || a.changes::text, ' ') into r from public.audit_logs a where a.organisation_id = org and a.entity_type = 'fin_held_typed'; if r is null or r not like '%insert {"day": "2026-1_-__", "fields": ["tips"]}%' or r not like '%delete%' or r ~ '000' then v := v || ' audit ' || coalesce(r, 'none'); end if;
  if v = '' then passed := passed + 1; else fails := fails || ('H8' || v); end if;

  -- H10 another business, another property and a session without the second step see nothing; nobody reaches the table
  v := '';
  foreach r in array array[pg_temp.held(ub, org, loc, '2026-12-01') ->> 'error', pg_temp.held(ug, org, loc2, '2026-12-01') ->> 'error', pg_temp.held(ug, org, null, '2026-12-01') ->> 'error', pg_temp.held(uo, org, loc, '2026-12-01', 'aal1') ->> 'error',
                           pg_temp.save(ub, org, loc, 'tips', '2026-12-01', 1), pg_temp.save(ug, org, loc2, 'tips', '2026-12-01', 1), pg_temp.as_user(uo, 'select count(*) from private.fin_held_typed')] loop
    if r is null or r not like 'ERR:42501%' then v := v || ' let in: ' || coalesce(r, 'null'); end if;
  end loop;
  if pg_temp.held(uo, org_b, null, '2026-12-01') ->> 'error' is null or pg_temp.sum(pg_temp.held(ub, org_b, null, '2026-12-01')) <> 0 then v := v || ' other business'; end if;
  if has_function_privilege('anon', 'public.fin_money_held(uuid, uuid, date)', 'execute') or has_function_privilege('anon', 'public.fin_save_held(uuid, uuid, text, date, bigint, bigint)', 'execute') then v := v || ' anon'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('H10' || v); end if;

  -- T6 what can't be saved is refused with words; two people at once
  v := '';
  foreach r in array array[pg_temp.save(uo, org, loc, 'tips', '2026-12-16', 1), pg_temp.save(uo, org, loc, 'tips', '2026-12-01', -1), pg_temp.save(uo, org, loc, 'bribes', '2026-12-01', 1), pg_temp.save(uo, org, null, 'tips', '2026-12-01', 1), pg_temp.save(uo, org, loc, 'tips', null, 1),
                           pg_temp.save(uo, org, loc, 'room_deposits', '2026-10-31', 1), pg_temp.held(uo, org, loc, '2027-01-01') ->> 'error', pg_temp.held(uo, org, loc, null) ->> 'error'] loop
    if r is null or r not like 'ERR:22023:%' then v := v || ' accepted: ' || coalesce(r, 'null'); end if;
  end loop;
  if v = '' then passed := passed + 1; else fails := fails || ('T6' || v); end if;

  -- T7 a second company has its own: vouchers that are good everywhere belong to the whole business only
  v := ''; insert into private.fin_companies (organisation_id, name) values (org, 'Second Ltd') returning id into co2; insert into private.fin_location_companies (organisation_id, location_id, company_id) values (org, loc, co), (org, loc2, co2) on conflict (location_id) do update set company_id = excluded.company_id;
  perform pg_temp.start(co, org, '2026-12-10'), pg_temp.start(co2, org, '2026-12-10'); r := pg_temp.save(uo, org, loc2, 'tips', '2026-12-02', 1100);
  if pg_temp.flow(uo, org, co2, '2026-12-15') <> pg_temp.sum(pg_temp.held(uo, org, loc2, '2026-12-01')) then v := v || ' two ' || pg_temp.flow(uo, org, co2, '2026-12-15'); end if;
  if pg_temp.flow(uo, org, co, '2026-12-15') <> pg_temp.sum(pg_temp.held(uo, org, loc, '2026-12-01')) then v := v || ' one ' || pg_temp.flow(uo, org, co, '2026-12-15') || ' ' || pg_temp.sum(pg_temp.held(uo, org, loc, '2026-12-01')); end if;
  n := pg_temp.sum(pg_temp.held(uo, org, null, '2026-12-01')); perform pg_temp.voucher(org, null, 5000, 5000, '2026-12-01', '2027-12-31');
  if pg_temp.sum(pg_temp.held(uo, org, null, '2026-12-01')) <> n + 5000 or (pg_temp.held(uo, org, loc, '2026-12-01') ->> 'elsewhere')::boolean is not true then v := v || ' elsewhere'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('T7' || v); end if;

  -- H11 a voucher is issued as before, without a word about the price; with one it is kept; free is £0; nonsense is refused
  v := '';
  k := format('select public.spa_issue_voucher(%L, %L::jsonb || ', org, jsonb_build_object('kind', 'value', 'value_pence', 5000, 'location_id', loc, 'expires_on', (now() at time zone 'Europe/London')::date + 365));
  r := pg_temp.as_user(uo, k || '''{}'')'); if r like 'ERR%' or not exists (select 1 from public.spa_vouchers x where x.id = (r::jsonb ->> 'id')::uuid and x.balance_pence = 5000 and x.paid_pence is null and x.paid_on is null and x.paid_by is null) then v := v || ' as before ' || r; end if;
  r := pg_temp.as_user(uo, k || '''{"paid_pence": 4000, "paid_by": "card"}'')'); if r like 'ERR%' or not exists (select 1 from public.spa_vouchers x where x.id = (r::jsonb ->> 'id')::uuid and x.paid_pence = 4000 and x.paid_on = (now() at time zone 'Europe/London')::date and x.paid_by = 'card') then v := v || ' paid ' || r; end if;
  r := pg_temp.as_user(uo, k || '''{"paid_pence": 0, "paid_by": "card"}'')'); if r like 'ERR%' or not exists (select 1 from public.spa_vouchers x where x.id = (r::jsonb ->> 'id')::uuid and x.paid_pence = 0 and x.paid_on is null and x.paid_by is null) then v := v || ' free ' || r; end if;
  foreach r in array array['{"paid_pence": -1}', '{"paid_pence": 1000001}', '{"paid_pence": "x"}', '{"paid_pence": 1, "paid_by": "gold"}', '{"paid_pence": 1, "paid_on": "2099-01-01"}'] loop if pg_temp.as_user(uo, k || quote_literal(r) || ')') not like 'ERR:22023:%' then v := v || ' accepted ' || r; end if; end loop;
  delete from public.organisation_modules x where x.organisation_id = org and x.module_key = 'finance';
  r := pg_temp.as_user(uo, k || '''{}'')'); if r like 'ERR%' then v := v || ' Finance off ' || r; end if;
  insert into public.organisation_modules (organisation_id, module_key) values (org, 'finance');
  if v = '' then passed := passed + 1; else fails := fails || ('H11' || v); end if;

  -- H12 the download is recorded, for a person who can see the page
  v := ''; r := pg_temp.as_user(ug, format('select public.log_export(%L, ''money_held'', %L)', org, jsonb_build_object('location_id', loc))); if r like 'ERR%' then v := v || ' ' || r; end if;
  if pg_temp.as_user(ug, format('select public.log_export(%L, ''money_held'', %L)', org, jsonb_build_object('location_id', loc2))) not like 'ERR:42501%' then v := v || ' another property'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('H12' || v); end if;

  -- F11 tips that somebody typed in the cash flow: an amount only for people who may see the cash flow; the others read that it is there, never how much, not from what is used either
  v := ''; insert into public.organisations (name, slug) values ('Held Org C', 'held-c-' || sfx) returning id into org_c;
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source) values (org_c, 'module', 'finance', 'manual'); insert into public.organisation_modules (organisation_id, module_key) values (org_c, 'finance');
  insert into public.locations (organisation_id, name) values (org_c, 'Only Site') returning id into loc3; perform private.fin_ensure_company(org_c); select q.id into co3 from private.fin_companies q where q.organisation_id = org_c;
  insert into public.roles (organisation_id, key, name, is_system) values (org_c, 'owner', 'Owner', true), (org_c, 'books', 'Books', false), (org_c, 'group', 'Group', false);
  insert into public.role_permissions (organisation_id, role_id, permission_key) select org_c, q.id, z.key from public.roles q cross join public.permissions z where q.organisation_id = org_c and (q.key = 'owner' or z.key in ('finance.view', 'finance.bills') or q.key = 'group' and z.key in ('locations.access_all', 'departments.access_all'));
  insert into public.memberships (organisation_id, user_id, role_id) select org_c, z.u, q.id from public.roles q join (values (uo, 'owner'), (ug, 'books'), (ub, 'group')) z(u, key) on z.key = q.key where q.organisation_id = org_c;
  insert into public.employee_assignments (organisation_id, membership_id, location_id) select org_c, x.id, loc3 from public.memberships x where x.organisation_id = org_c and x.user_id = ug;
  perform pg_temp.tips(org_c, co3, 777700, '2026-12-01');
  if pg_temp.k(pg_temp.held(uo, org_c, loc3, '2026-12-01'), 'tips') <> '? first 777700 + 0 - 0 - 0 - 0 = 777700' or pg_temp.x(pg_temp.held(uo, org_c, loc3, '2026-12-01'), 'tips', 'hidden') <> 'false' then v := v || ' the owner ' || pg_temp.k(pg_temp.held(uo, org_c, loc3, '2026-12-01'), 'tips'); end if;
  foreach j in array array[pg_temp.held(ug, org_c, loc3, '2026-12-01'), pg_temp.held(ub, org_c, null, '2026-12-01')] loop
    if j::text ~ '7777' or pg_temp.k(j, 'tips') is distinct from '? + 0 - 0 - 0 - 0 = ? not_recorded' or pg_temp.x(j, 'tips', 'hidden') <> 'true' then v := v || ' seen ' || coalesce(pg_temp.k(j, 'tips'), left(j::text, 200)); end if;
  end loop;
  if pg_temp.x(pg_temp.held(ub, org_c, null, '2026-11-01'), 'tips', 'hidden') <> 'false' then v := v || ' before it was typed'; end if;
  -- older than the company's: shown, not complete; newer: theirs is what counts, and the difference is not named
  r := pg_temp.save(ug, org_c, loc3, 'tips', '2026-11-20', 4000); j := pg_temp.held(ug, org_c, loc3, '2026-12-01');
  if r <> '' or j::text ~ '7777|7737' or pg_temp.k(j, 'tips') is distinct from '4000 + 0 - 0 - 0 - 0 = 4000 partly' or pg_temp.x(j, 'tips', 'hidden') <> 'true' then v := v || ' older ' || r || pg_temp.k(j, 'tips'); end if;
  r := pg_temp.save(ug, org_c, loc3, 'tips', '2026-12-04', 5000); j := pg_temp.held(ug, org_c, loc3, '2026-12-01');
  if r <> '' or j::text ~ '7777|7727' or pg_temp.k(j, 'tips') is distinct from '4000 + 1000 - 0 - 0 - 0 = 5000' or pg_temp.x(j, 'tips', 'hidden') <> 'false' then v := v || ' newer ' || r || pg_temp.k(j, 'tips'); end if;
  if pg_temp.k(pg_temp.held(uo, org_c, loc3, '2026-12-01'), 'tips') <> '4000 + 773700 - 772700 - 0 - 0 = 5000' then v := v || ' the owner after it ' || pg_temp.k(pg_temp.held(uo, org_c, loc3, '2026-12-01'), 'tips'); end if;
  -- a refusal doesn't give it either
  r := pg_temp.save(ug, org_c, loc3, 'tips', '2026-12-01', 6000, 1); if r not like 'ERR:22023:%' or r ~ '777' then v := v || ' refusal ' || r; end if;
  -- two properties: the company's own amount, for the ones that wrote nothing
  insert into public.locations (organisation_id, name) values (org_c, 'New Site'); j := pg_temp.held(ub, org_c, null, '2026-12-01');
  if j::text ~ '77[0-9]' or pg_temp.x(j, 'tips', 'hidden') <> 'true' or pg_temp.x(j, 'tips', 'state') <> 'partly' or pg_temp.x(j, 'tips', 'end_pence') <> '5000' or pg_temp.x(j, 'tips', 'company_pence') <> '0' then v := v || ' of the company ' || pg_temp.k(j, 'tips'); end if;
  if pg_temp.x(pg_temp.held(uo, org_c, null, '2026-12-01'), 'tips', 'company_pence')::bigint <= 0 then v := v || ' the owner: of the company'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('F11' || v); end if;

  -- F12 a month that is closed keeps what was written down for it, and what is written before it: reopen it first. The audit says the day, never the amount
  v := ''; insert into private.fin_months (organisation_id, location_id, month, status, version, rows) values (org, loc, '2026-11-01', 'locked', 1, (select coalesce(jsonb_agg(to_jsonb(q)), '[]') from private.fin_rows_of(org, loc, '2026-11-01') q));
  j := pg_temp.held(uo, org, loc, '2026-11-01'); select x.pence into n from private.fin_held_typed x where x.location_id = loc and x.kind = 'room_deposits' and x.on_day = '2026-11-30';
  foreach r in array array[pg_temp.save(uo, org, loc, 'room_deposits', '2026-11-30', 1, n), pg_temp.save(uo, org, loc, 'room_deposits', '2026-11-30', null, n), pg_temp.save(uo, org, loc, 'other', '2026-11-05', 500), pg_temp.save(uo, org, loc, 'other', '2026-10-05', 500),
                           pg_temp.as_user(uo, format('select public.fin_save_cash_settings(%L, %L, %L)', org, co, '{"tips_owed_pence": 900, "tips_on": "2026-11-20"}'))] loop
    if r not like 'ERR:22023:%Reopen the month first%' or r ~ '£|[0-9]{3,}\.' then v := v || ' let through: ' || coalesce(nullif(r, ''), 'saved'); end if;
  end loop;
  if pg_temp.held(uo, org, loc, '2026-11-01') is distinct from j then v := v || ' the month changed'; end if;
  r := pg_temp.save(uo, org, loc, 'other', '2026-12-03', 500) || pg_temp.save(uo, org, loc2, 'other', '2026-11-05', 500) || pg_temp.as_user(uo, format('select public.fin_save_cash_settings(%L, %L, %L)', org, co, '{"card_days": 3}'))
    || pg_temp.as_user(uo, format('select public.fin_save_cash_settings(%L, %L, %L)', org, co, '{"tips_owed_pence": 900, "tips_on": "2026-12-01"}')); if r <> '' then v := v || ' refused ' || r; end if;
  delete from private.fin_months x where x.organisation_id = org; r := pg_temp.save(uo, org, loc, 'other', '2026-11-05', 500); if r <> '' then v := v || ' reopened ' || r; end if;
  if (select count(*) from public.audit_logs a where a.organisation_id = org and a.entity_type = 'fin_held_typed' and a.changes = '{"day": "2026-11-05", "fields": ["other"]}') <> 2 then v := v || ' audit'; end if;
  r := pg_temp.save(uo, org, loc, 'other', '2026-11-05', null, 500) || pg_temp.save(uo, org, loc, 'other', '2026-12-03', null, 500) || pg_temp.save(uo, org, loc2, 'other', '2026-11-05', null, 500); delete from private.fin_months x where x.organisation_id = org; perform pg_temp.tips(org, co);
  if v = '' then passed := passed + 1; else fails := fails || ('F12' || v); end if;

  -- F13 a voucher that is good at every property, two companies: nobody knows whose it is, so each cash flow holds it back and says so, with the amount. One company: as before
  v := ''; select sum(x.pence) into n from private.fin_held_moves(org) x where x.location_id is null and x.kind like 'spa%' and x.day <= '2026-12-15';
  if n is distinct from 5000 then v := v || ' the voucher ' || coalesce(n::text, 'none'); end if;
  foreach d1 in array array[1, 2] loop
    k := case d1 when 1 then co else co2 end; r := pg_temp.gaps(uo, org, k::uuid); if r !~ 'vouchers_everywhere 5000' then v := v || ' not said ' || r; end if;
    if pg_temp.flow(uo, org, k::uuid, '2026-12-15') <> pg_temp.sum(pg_temp.held(uo, org, case d1 when 1 then loc else loc2 end, '2026-12-01')) + 5000 then v := v || ' not held back by ' || d1; end if;
  end loop;
  -- without a price: with its value, as an estimate, in both
  bk := pg_temp.voucher(org, null, 3000, null, '2026-12-01', '2027-12-31');
  if pg_temp.gaps(uo, org, co2) !~ 'vouchers_everywhere 8000' or pg_temp.as_user(uo, format('select public.fin_cash_flow(%L, %L) -> ''vouchers_unpriced'' ->> ''pence''', org, co2))::int < 3000 then v := v || ' no price'; end if;
  delete from public.spa_vouchers x where x.id = bk;
  -- the night check counts it as well: with that much less than the lowest, the week is low
  insert into private.fin_cash_settings (organisation_id, company_id, lowest_pence) values (org, co2, 0) on conflict (company_id) do update set lowest_pence = 0;
  update private.fin_cash_settings x set lowest_pence = 5000000 - pg_temp.flow(uo, org, co2, '2026-12-15') + 1 where x.company_id = co2; if private.fin_cash_low_week(org, co2) is null then v := v || ' a quiet night'; end if;
  update private.fin_cash_settings x set lowest_pence = null where x.company_id = co2;
  -- one company only: the same amount, and no word
  update private.fin_companies x set archived_at = now() where x.id = co2; delete from private.fin_location_companies x where x.organisation_id = org;
  if pg_temp.flow(uo, org, co, '2026-12-15') <> pg_temp.sum(pg_temp.held(uo, org, null, '2026-12-01')) or pg_temp.gaps(uo, org, co) ~ 'everywhere' then v := v || ' one company: ' || pg_temp.gaps(uo, org, co); end if;
  update private.fin_companies x set archived_at = null where x.id = co2; insert into private.fin_location_companies (organisation_id, location_id, company_id) values (org, loc, co), (org, loc2, co2);
  if v = '' then passed := passed + 1; else fails := fails || ('F13' || v); end if;

  -- F14 an event whose invoices are of two properties: a person sees the ones of their own property, no number, amount or way to the other
  v := ''; ev := pg_temp.event(org, loc, '2027-03-03'); inv := pg_temp.invoice(ev, 1, 11100); update public.ev_events x set location_id = loc2 where x.id = ev; inv2 := pg_temp.invoice(ev, 2, 22200);
  if (select count(distinct i.location_id) from public.ev_invoices i where i.event_id = ev) <> 2 then v := v || ' one property'; end if;
  perform pg_temp.pay(inv, 11100, '2026-12-01'), pg_temp.pay(inv2, 22200, '2026-12-02'); update public.ev_events x set status = 'cancelled', cancelled_at = now() where x.id = ev;
  j := pg_temp.held(ug, org, loc, '2026-12-01'); if j::text ~ (inv2::text || '|22200|33300') or j::text !~ inv::text then v := v || ' ' || (j -> 'to_answer')::text; end if;
  j := pg_temp.held(uo, org, null, '2026-12-01'); if j::text !~ inv::text or j::text !~ inv2::text then v := v || ' the owner'; end if;
  delete from public.ev_invoice_payments x where x.invoice_id in (inv, inv2);
  if v = '' then passed := passed + 1; else fails := fails || ('F14' || v); end if;

  -- F10 one of the two off: the cash flow says what it leaves out as long as something is held there, and the night check counts it
  v := ''; perform pg_temp.start(co, org, '2026-12-10'), pg_temp.start(co2, org, '2026-12-10');
  foreach k in array array['events', 'spa'] loop
    if pg_temp.gaps(uo, org, co) ~ '_off' then v := v || ' ' || k || ' on: ' || pg_temp.gaps(uo, org, co); end if;
    n := pg_temp.flow(uo, org, co, '2026-12-15'); update private.fin_cash_settings x set lowest_pence = 5000000 - n + 1 where x.company_id = co;   -- low by a penny, with everything that is held
    if private.fin_cash_low_week(org, co) is distinct from '2026-12-14' then v := v || ' ' || k || ' on: not low'; end if;
    delete from public.organisation_modules x where x.organisation_id = org and x.module_key = k;
    if pg_temp.gaps(uo, org, co) !~ (k || '_off 1') or pg_temp.flow(uo, org, co, '2026-12-15') >= n then v := v || ' ' || k || ' off: ' || pg_temp.gaps(uo, org, co); end if;
    if private.fin_cash_low_week(org, co) is distinct from '2026-12-14' then v := v || ' ' || k || ' off: a quiet night'; end if;
    delete from public.notifications x where x.organisation_id = org; perform set_config('request.jwt.claims', '', true); perform private.fin_cash_check();
    if not exists (select 1 from public.notifications x where x.organisation_id = org and x.recipient_id = uo and x.kind = 'finance.cash_low' and x.body like '%held in ' || initcap(k) || ', which is not connected%' and x.body !~ '£') then v := v || ' ' || k || ' off: told ' || coalesce((select string_agg(x.body, ' / ') from public.notifications x where x.organisation_id = org), 'nobody'); end if;
    insert into public.organisation_modules (organisation_id, module_key) values (org, k); update private.fin_cash_alerts x set told = '{}', low_week = null where x.organisation_id = org;
  end loop;
  -- the other company holds deposits and no vouchers, so only Events is named to it
  delete from public.spa_vouchers x where x.organisation_id = org and x.location_id is null;
  j := pg_temp.held(uo, org, loc2, '2026-12-01'); if pg_temp.x(j, 'event_deposits', 'end_pence')::bigint <= 0 or pg_temp.x(j, 'spa_vouchers', 'end_pence') || pg_temp.x(j, 'spa_unpriced', 'end_pence') <> '00' then v := v || ' the other company holds something else'; end if;
  delete from public.organisation_modules x where x.organisation_id = org and x.module_key in ('events', 'spa');
  if pg_temp.gaps(uo, org, co2) !~ 'events_off' or pg_temp.gaps(uo, org, co2) ~ 'spa_off' then v := v || ' the other company: ' || pg_temp.gaps(uo, org, co2); end if;
  insert into public.organisation_modules (organisation_id, module_key) values (org, 'events'), (org, 'spa');
  if v = '' then passed := passed + 1; else fails := fails || ('F10' || v); end if;

  -- H9 Events and Spa off: not connected, not £0, and nothing held back for them
  v := ''; delete from public.organisation_modules x where x.organisation_id = org and x.module_key in ('events', 'spa'); j := pg_temp.held(uo, org, null, '2026-12-01');
  foreach k in array array['event_deposits', 'spa_vouchers'] loop if pg_temp.k(j, k) is distinct from '? + 0 - 0 - 0 - 0 = ? not_connected' then v := v || ' ' || coalesce(pg_temp.k(j, k), 'null'); end if; end loop;
  if j -> 'unpriced' ->> 'count' <> '0' or j -> 'no_sale' ->> 'count' <> '0' or j -> 'ran_out' <> '[]' then v := v || ' the rest'; end if;
  if pg_temp.flow(uo, org, co, '2026-12-15') <> pg_temp.sum(pg_temp.held(uo, org, loc, '2026-12-01')) then v := v || ' flow'; end if;
  if pg_temp.k(j, 'spa_unpriced') is distinct from '? + 0 - 0 - 0 - 0 = ? not_connected' or j -> 'kept' <> '[]' then v := v || ' the new lines'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('H9' || v); end if;

  -- F21 the tips of a company, typed each month: every day keeps its amount, a closed month stays as it was, and the newest is what counts today
  v := ''; insert into public.organisations (name, slug) values ('Held Org D', 'held-d-' || sfx) returning id into org_d;
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source) values (org_d, 'module', 'finance', 'manual'); insert into public.organisation_modules (organisation_id, module_key) values (org_d, 'finance');
  insert into public.locations (organisation_id, name) values (org_d, 'Only Site') returning id into loc3; perform private.fin_ensure_company(org_d); select q.id into co3 from private.fin_companies q where q.organisation_id = org_d;
  insert into public.roles (organisation_id, key, name, is_system) values (org_d, 'owner', 'Owner', true), (org_d, 'group', 'Group', false);
  insert into public.role_permissions (organisation_id, role_id, permission_key) select org_d, q.id, z.key from public.roles q cross join public.permissions z where q.organisation_id = org_d and (q.key = 'owner' or z.key in ('finance.view', 'finance.bills', 'locations.access_all', 'departments.access_all'));
  insert into public.memberships (organisation_id, user_id, role_id) select org_d, z.u, q.id from public.roles q join (values (uo, 'owner'), (ub, 'group')) z(u, key) on z.key = q.key where q.organisation_id = org_d;
  r := pg_temp.set(uo, org_d, co3, '{"tips_owed_pence": 50000, "tips_on": "2026-11-30"}'); if r <> '' then v := v || ' first ' || r; end if;
  insert into private.fin_months (organisation_id, location_id, month, status, version, rows) values (org_d, loc3, '2026-11-01', 'locked', 1, '[]'); j := pg_temp.held(uo, org_d, loc3, '2026-11-01');
  if pg_temp.k(j, 'tips') is distinct from '? first 50000 + 0 - 0 - 0 - 0 = 50000' then v := v || ' november ' || pg_temp.k(j, 'tips'); end if;
  r := pg_temp.set(uo, org_d, co3, '{"tips_owed_pence": 60000, "tips_on": "2026-12-10"}'); if r <> '' then v := v || ' december ' || r; end if;
  if pg_temp.held(uo, org_d, loc3, '2026-11-01') is distinct from j then v := v || ' the closed month changed: ' || pg_temp.k(pg_temp.held(uo, org_d, loc3, '2026-11-01'), 'tips'); end if;
  if pg_temp.k(pg_temp.held(uo, org_d, loc3, '2026-12-01'), 'tips') is distinct from '50000 + 10000 - 0 - 0 - 0 = 60000' or pg_temp.x(pg_temp.held(uo, org_d, loc3, '2026-12-01'), 'tips', 'written_on') <> '2026-12-10' then v := v || ' december is ' || pg_temp.k(pg_temp.held(uo, org_d, loc3, '2026-12-01'), 'tips'); end if;
  if pg_temp.flow(uo, org_d, co3, '2026-12-15') <> 60000 then v := v || ' flow'; end if;
  -- the same day again corrects that day; the set-up has the newest
  r := pg_temp.set(uo, org_d, co3, '{"tips_owed_pence": 61000}') || pg_temp.as_user(uo, format('select (public.fin_cash_setup(%L, %L) -> ''settings'' ->> ''tips_owed_pence'') || '' '' || (public.fin_cash_setup(%L, %L) -> ''settings'' ->> ''tips_on'')', org_d, co3, org_d, co3));
  if r is distinct from '61000 2026-12-10' or (select count(*) from private.fin_company_tips x where x.company_id = co3) <> 2 then v := v || ' the same day ' || coalesce(r, 'null'); end if;
  foreach k in array array['{"tips_owed_pence": 50001, "tips_on": "2026-11-30"}', '{"tips_owed_pence": null, "tips_on": "2026-11-30"}', '{"tips_owed_pence": 1, "tips_on": "2026-10-05"}'] loop
    r := pg_temp.set(uo, org_d, co3, k::jsonb); if r not like 'ERR:22023:%Reopen the month first%' then v := v || ' let through ' || k || ' ' || r; end if;
  end loop;
  foreach k in array array['{"tips_owed_pence": 1, "tips_on": "2026-12-16"}', '{"tips_owed_pence": 1, "tips_on": null}', '{"tips_owed_pence": -1, "tips_on": "2026-12-11"}', '{"tips_owed_pence": null, "tips_on": "2026-12-11"}'] loop
    r := pg_temp.set(uo, org_d, co3, k::jsonb); if r not like 'ERR:22023:%' then v := v || ' accepted ' || k || ' ' || r; end if;
  end loop;
  -- another part of the set-up leaves them alone, and a person without the cash flow gets no amount of either day
  r := pg_temp.set(uo, org_d, co3, '{"card_days": 3}'); if r <> '' or (select sum(x.pence) from private.fin_company_tips x where x.company_id = co3) <> 111000 then v := v || ' another part ' || r; end if;
  foreach d in array array['2026-11-01', '2026-12-01']::date[] loop
    j := pg_temp.held(ub, org_d, loc3, d); if j::text ~ '50000|61000|11000|60000' or pg_temp.x(j, 'tips', 'hidden') <> 'true' then v := v || ' seen in ' || d || ' ' || coalesce(pg_temp.k(j, 'tips'), j::text); end if;
  end loop;
  if pg_temp.set(ub, org_d, co3, '{"tips_owed_pence": 1, "tips_on": "2026-12-11"}') not like 'ERR:42501%' or pg_temp.as_user(uo, 'select count(*) from private.fin_company_tips') not like 'ERR:42501%' then v := v || ' not refused'; end if;
  -- no amount: that day goes, and the one before it counts again. That one is of the closed month
  r := pg_temp.set(uo, org_d, co3, '{"tips_owed_pence": null, "tips_on": "2026-12-10"}'); if r <> '' or pg_temp.flow(uo, org_d, co3, '2026-12-15') <> 50000 then v := v || ' taken away ' || r; end if;
  r := pg_temp.set(uo, org_d, co3, '{"tips_owed_pence": null, "tips_on": null}'); if r not like 'ERR:22023:%Reopen the month first%' then v := v || ' the last one ' || r; end if;
  select string_agg(a.action || ' ' || a.changes::text, ', ' order by a.id) into r from public.audit_logs a where a.organisation_id = org_d and a.entity_type = 'fin_company_tips';
  if (select count(*) from public.audit_logs a where a.organisation_id = org_d and a.entity_type = 'fin_company_tips' and a.changes ? 'day' and a.changes -> 'fields' = '["tips"]' and a.changes::text !~ '[0-9]{5}') <> 4 then v := v || ' audit ' || coalesce(r, 'none'); end if;
  delete from private.fin_months x where x.organisation_id = org_d; r := pg_temp.set(uo, org_d, co3, '{"tips_owed_pence": null, "tips_on": null}') || pg_temp.set(uo, org_d, co3, '{"tips_owed_pence": null, "tips_on": "2026-12-15"}');
  if r <> '' or exists (select 1 from private.fin_company_tips x where x.company_id = co3) then v := v || ' opened again ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('F21' || v); end if;

  -- F22 the same with two properties: each amount less what the properties wrote themselves, until the next amount
  v := ''; insert into public.locations (organisation_id, name) values (org_d, 'Other Site') returning id into loc4;
  r := pg_temp.set(uo, org_d, co3, '{"tips_owed_pence": 33000, "tips_on": "2026-11-01"}') || pg_temp.save(uo, org_d, loc3, 'tips', '2026-11-05', 10000) || pg_temp.set(uo, org_d, co3, '{"tips_owed_pence": 50000, "tips_on": "2026-12-01"}'); if r <> '' then v := v || r; end if;
  r := pg_temp.k(pg_temp.held(uo, org_d, null, '2026-11-01'), 'tips') || ' | ' || pg_temp.k(pg_temp.held(uo, org_d, null, '2026-12-01'), 'tips');
  if r is distinct from '? first 33000 + 0 - 0 - 0 - 0 = 33000 | 33000 + 17000 - 0 - 0 - 0 = 50000' or pg_temp.x(pg_temp.held(uo, org_d, null, '2026-12-01'), 'tips', 'company_pence') <> '40000' or pg_temp.flow(uo, org_d, co3, '2026-12-15') <> 50000 then v := v || ' two amounts ' || r; end if;
  if pg_temp.x(pg_temp.held(ub, org_d, null, '2026-12-01'), 'tips', 'hidden') <> 'true' or pg_temp.held(ub, org_d, null, '2026-12-01')::text ~ '33000|23000|17000|40000|50000' then v := v || ' seen'; end if;
  -- the other one writes its own later: nothing is left of the company's; and the same on the very day of the second amount
  r := pg_temp.save(uo, org_d, loc4, 'tips', '2026-12-10', 6000) || pg_temp.k(pg_temp.held(uo, org_d, null, '2026-12-01'), 'tips'); if r is distinct from '33000 + 17000 - 34000 - 0 - 0 = 16000' or pg_temp.flow(uo, org_d, co3, '2026-12-15') <> 16000 then v := v || ' later ' || r; end if;
  if pg_temp.x(pg_temp.held(uo, org_d, null, '2026-12-01'), 'tips', 'state') <> 'ok' or pg_temp.x(pg_temp.held(ub, org_d, null, '2026-12-01'), 'tips', 'hidden') <> 'false' then v := v || ' still counted'; end if;
  r := pg_temp.save(uo, org_d, loc4, 'tips', '2026-12-10', null, 6000) || pg_temp.save(uo, org_d, loc4, 'tips', '2026-12-01', 6000) || pg_temp.k(pg_temp.held(uo, org_d, null, '2026-12-01'), 'tips');
  if r is distinct from '33000 + 0 - 17000 - 0 - 0 = 16000' or pg_temp.flow(uo, org_d, co3, '2026-12-15') <> 16000 then v := v || ' the same day ' || r; end if;
  if pg_temp.k(pg_temp.held(uo, org_d, null, '2026-11-01'), 'tips') is distinct from '? first 33000 + 0 - 0 - 0 - 0 = 33000' then v := v || ' november ' || pg_temp.k(pg_temp.held(uo, org_d, null, '2026-11-01'), 'tips'); end if;
  if v = '' then passed := passed + 1; else fails := fails || ('F22' || v); end if;

  if cardinality(fails) > 0 then raise exception 'FINANCE MONEY HELD TESTS % of %: %', passed, passed + cardinality(fails), array_to_string(fails, ' | '); end if;
  raise exception 'FINANCE MONEY HELD TESTS PASSED (%/%)', passed, passed;
end;
$t$;
