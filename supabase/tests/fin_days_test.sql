-- Taventra Hub · Finance Part 3, 3/8: the day.
-- Plan: docs/superpowers/plans/2026-12-27-finance-part-3-daily-close-gross-profit.md, task 3.
-- The day of the drawing: Friday 13/11/2026. £13,020 of sales with VAT, £310 tips, £150 vouchers and a £1,200 event deposit make £14,680.
-- Self-rolling-back. success → "FINANCE DAYS TESTS PASSED (15/15)". Local database only.
do $t$
declare
  sfx text := substr(md5(random()::text), 1, 8);
  org uuid; org_b uuid; loc uuid; loc2 uuid; loc_b uuid; r_bills uuid; r_manage uuid; r_count uuid; till uuid; till2 uuid; ev uuid; inv uuid; pay uuid; out_id uuid; bill uuid; cn uuid; j jsonb; f jsonb; full_day jsonb;
  v text; r text; k text; n int; d date; passed int := 0; fails text[] := '{}';
  fri constant date := '2026-11-13';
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
        return 'ERR:' || sqlstate || ':' || sqlerrm;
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
  perform pg_temp.as_user(uo, format('select public.fin_save_close_setup(%L, %L, %L)', org, loc, '{"from_day": "2026-03-01", "pay_types": ["voucher", "guest_account"]}'));
  till := pg_temp.as_user(uo, format('select public.fin_save_till(%L, %L, null, %L, 20000, false)', org, loc, 'Restaurant till'))::uuid;
  till2 := pg_temp.as_user(uo, format('select public.fin_save_till(%L, %L, null, %L, 5000, false)', org, loc, 'Bar till'))::uuid;
  update private.fin_tills t set created_at = date '2026-02-01' + case when t.id = till then 0 else 1 end where organisation_id = org;
  insert into public.ev_events (organisation_id, location_id, title, event_type, status, starts_at, ends_at, guests, confirmed_at) values (org, loc, 'Secret Smith wedding', 'wedding', 'confirmed', '2030-02-20 14:00+00', '2030-02-20 23:00+00', 80, now()) returning id into ev;
  insert into public.ev_invoices (organisation_id, location_id, event_id, kind, seq, number, content, total_pence, issued_on, due_on) values (org, loc, ev, 'deposit', 1, 'INV-0042', '{"vat": {"net_pence": 100000}}', 120000, '2026-11-01', '2026-11-15') returning id into inv;
  insert into public.ev_invoice_payments (organisation_id, invoice_id, amount_pence, paid_on, method) values (org, inv, 120000, fri, 'card') returning id into pay;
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
  full_day := jsonb_build_object(
    'sales', '{"food_drink": {"net_pence": 625000, "vat_pence": 125000, "food_pence": 415000, "drink_pence": 210000}, "rooms": {"net_pence": 400000, "vat_pence": 80000}, "spa": {"net_pence": 60000, "vat_pence": 12000}}'::jsonb,
    'other', '[{"kind": "tips", "pence": 31000}, {"kind": "vouchers_sold", "pence": 15000}]'::jsonb, 'events', jsonb_build_array(pay),
    'payments', jsonb_build_array(jsonb_build_object('kind', 'cash', 'till_id', till, 'pence', 85150), jsonb_build_object('kind', 'card', 'till_id', till, 'pence', 762980),
      jsonb_build_object('kind', 'cash', 'till_id', till2, 'pence', 101850), jsonb_build_object('kind', 'card', 'till_id', till2, 'pence', 431020), '{"kind": "voucher", "pence": 9000}'::jsonb, '{"kind": "guest_account", "pence": 78000}'::jsonb));

  -- D1 the day of the drawing, to the penny; the copy that is kept says what the screen said
  v := '';
  r := pg_temp.hand(uc, org, till, fri, '{"notes": {"5000": 2, "2000": 31, "1000": 24, "500": 9}, "coins_pence": 4650, "card_pence": 762980}'); if r like 'ERR%' then v := v || ' count ' || r; end if;
  j := pg_temp.day(ubills, org, loc, fri);
  if j ->> 'status' <> 'not_started' or j #> '{offers,0,pence}' is distinct from '120000' or j::text ~ 'Smith' then v := v || ' start ' || j::text; end if;
  if j #>> '{figures,totals,to_account_for}' is not null or j #>> '{figures,totals,cash_difference}' is not null then v := v || ' knows too early ' || (j #>> '{figures,totals}'); end if;
  r := pg_temp.act(ubills, org, loc, fri, 'save', full_day::text); if r <> '1' then v := v || ' save ' || r; end if;
  r := pg_temp.hand(uc, org, till2, fri, '{"notes": {"5000": 1, "2000": 40, "1000": 10, "500": 4}, "coins_pence": 4350, "card_pence": 431020, "reason": "Wrong change given, about 21:00", "paid_out": [{"what": "Milk and lemons", "pence": 4500}]}'); if r like 'ERR%' then v := v || ' count 2 ' || r; end if;
  j := pg_temp.day(ubills, org, loc, fri); f := j -> 'figures';
  if f -> 'totals' is distinct from '{"net": 1085000, "vat": 217000, "gross": 1302000, "other": 166000, "to_account_for": 1468000, "reported": 1468000, "report_difference": 0, "cash_difference": -1000, "card_difference": 0, "paid_out": 4500, "to_bank": 181500}'::jsonb then v := v || ' totals ' || (f ->> 'totals'); end if;
  if f -> 'stops' <> '[]' then v := v || ' stops ' || (f ->> 'stops'); end if;
  if f #>> '{tills,1,counted_by}' is distinct from 'Jack' or f #>> '{tills,1,said}' not like 'Wrong change%' then v := v || ' till ' || (f #>> '{tills,1}'); end if;
  r := pg_temp.act(ubills, org, loc, fri, 'hand'); if r <> '2' then v := v || ' hand in ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('D1' || v); end if;

  -- D2 the counter, who handed it in, and somebody without finance.close_day cannot sign; nor anybody without two-step sign-in. Then somebody else does
  v := '';
  insert into public.role_permissions (organisation_id, role_id, permission_key) select org, m.role_id, x from public.memberships m cross join unnest(array['finance.view', 'finance.close_day']) x where m.organisation_id = org and m.user_id = uc;
  insert into public.role_permissions (organisation_id, role_id, permission_key) values (org, r_bills, 'finance.close_day');
  r := pg_temp.act(uc, org, loc, fri, 'close'); if r not like 'ERR:22023%counted a till%' then v := v || ' the counter ' || r; end if;
  r := pg_temp.act(ubills, org, loc, fri, 'close'); if r not like 'ERR:22023%handed in%' then v := v || ' who handed in ' || r; end if;
  r := pg_temp.act(um, org, loc, fri, 'close'); if r not like 'ERR:42501%' then v := v || ' without the permission ' || r; end if;
  j := pg_temp.day(ug, org, loc, fri);
  r := pg_temp.as_user(ug, format('select public.fin_close_day(%L, %L, %L, %L, %L)', org, loc, fri, j ->> 'revision', j ->> 'seen'), 'aal1'); if r not like 'ERR:42501%' then v := v || ' one step ' || r; end if;
  if private.fin_day_signed(loc, fri) then v := v || ' signed already'; end if;
  r := pg_temp.act(ug, org, loc, fri, 'close'); if r <> '1' then v := v || ' signs ' || r; end if;
  if not private.fin_day_signed(loc, fri) then v := v || ' not signed'; end if;
  if (select (z.figures - 'stops') - 'tills' = (f - 'stops') - 'tills' and not z.one_person and z.signed_by = ug and z.submitted_by = ubills from private.fin_day_closes z where z.location_id = loc and z.day = fri) is distinct from true then v := v || ' the copy'; end if;
  j := pg_temp.day(um, org, loc, fri); if j ->> 'signed_by' is distinct from 'Gita' or j -> 'changed' <> '[]' or j #>> '{figures,totals,to_bank}' <> '181500' then v := v || ' reads ' || j::text; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('D2' || v); end if;

  -- D5 the till's late sales are stored, the copy stays, and the day says so; a sale typed anywhere is refused
  v := '';
  insert into public.sales_records (organisation_id, location_id, day, stream, source, net_pence) values (org, loc, fri, 'food_drink', 'square', 630000);
  j := pg_temp.day(ug, org, loc, fri);
  if j -> 'changed' is distinct from '[{"stream": "food_drink", "was": 625000, "now": 630000}]'::jsonb or j #>> '{figures,totals,net}' <> '1085000' then v := v || ' changed ' || (j ->> 'changed'); end if;
  j := pg_temp.as_user(ug, format('select public.fin_close_month(%L, %L, %L)', org, loc, fri))::jsonb;
  if (select string_agg(e ->> 'day', ' ') from jsonb_array_elements(j -> 'days') e where (e ->> 'changed')::boolean) is distinct from fri::text or jsonb_array_length(j -> 'days') <> 30 then v := v || ' month ' || j::text; end if;
  if (j ->> 'not_banked_pence')::bigint <> 181500 then v := v || ' not banked ' || (j ->> 'not_banked_pence'); end if;
  delete from public.sales_records s where s.organisation_id = org and s.source = 'square';
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source) values (org, 'module', 'rota', 'manual'); insert into public.organisation_modules (organisation_id, module_key) values (org, 'rota');
  r := pg_temp.as_user(uo, format('select public.takings_save(%L, %L, %L, %L, 1, null, null)', org, loc, fri, 'food_drink')); if r not like 'ERR:P0001%closed in Finance%' then v := v || ' takings ' || r; end if;
  r := pg_temp.as_user(uo, format('select public.takings_save(%L, %L, %L, %L, null, null, null)', org, loc, fri, 'food_drink')); if r not like 'ERR:P0001%closed in Finance%' then v := v || ' takings emptied ' || r; end if;
  r := pg_temp.act(ubills, org, loc, fri, 'save', '{"other": []}'); if r not like 'ERR:22023%closed%' then v := v || ' save ' || r; end if;
  r := pg_temp.hand(uc, org, till, fri, '{"notes": {}, "coins_pence": 0}'); if r not like 'ERR:22023%closed%' then v := v || ' count ' || r; end if;
  update public.organisation_modules m set disabled_at = now() where m.organisation_id = org and m.module_key = 'finance';
  r := pg_temp.as_user(uo, format('select public.takings_save(%L, %L, %L, %L, 1, null, null)', org, loc, fri, 'food_drink')); if r <> '' then v := v || ' without Finance ' || r; end if;
  update public.sales_records s set net_pence = 625000 where s.organisation_id = org and s.stream = 'food_drink' and s.day = fri;
  update public.organisation_modules m set disabled_at = null where m.organisation_id = org and m.module_key = 'finance';
  delete from public.organisation_modules m where m.organisation_id = org and m.module_key = 'rota';
  if v = '' then passed := passed + 1; else fails := fails || ('D5' || v); end if;

  -- D11 one paid-out amount makes one bill, paid in cash from the till; the amount is the till's
  v := '';
  select o.id into out_id from private.fin_paid_out o where o.organisation_id = org;
  perform pg_temp.as_user(uo, format('select public.fin_save_settings(%L, %L)', org, '{"payments_from": "2026-10-01"}'));
  k := '{"supplier_name": "Corner shop", "line": "%s", "area": "food_drink", "net_pence": %s, "vat_pence": 0}';
  r := pg_temp.as_user(ubills, format('select public.fin_bill_paid_out(%L, %L, %L)', org, out_id, format(k, 'stock_food', 4000))); if r not like 'ERR:22023%£45.00%' then v := v || ' another amount ' || r; end if;
  r := pg_temp.as_user(ubills, format('select public.fin_bill_paid_out(%L, %L, %L)', org, out_id, format(k, 'stock_food', 4500))); if r like 'ERR%' then v := v || ' bill ' || r; else bill := r::uuid; end if;
  if (select string_agg(p.method || p.amount_pence || p.paid_on, ' ') from private.fin_bill_payments p where p.bill_id = bill) is distinct from 'cash45002026-11-13' then v := v || ' not paid'; end if;
  r := pg_temp.as_user(ubills, format('select public.fin_bill_paid_out(%L, %L, %L)', org, out_id, format(k, 'stock_food', 4500))); if r not like 'ERR:22023%already%' then v := v || ' twice ' || r; end if;
  r := pg_temp.as_user(ub, format('select public.fin_bill_paid_out(%L, %L, %L)', org_b, out_id, format(k, 'stock_food', 4500))); if r not like 'ERR:42501%' then v := v || ' another business ' || r; end if;
  if (select count(*) from private.fin_bills b where b.organisation_id = org) <> 1 then v := v || ' bills'; end if;
  j := pg_temp.day(ubills, org, loc, fri); if j #>> '{figures,tills,1,paid_out,0,bill_id}' is distinct from bill::text then v := v || ' the day ' || (j #>> '{figures,tills,1,paid_out}'); end if;
  if v = '' then passed := passed + 1; else fails := fails || ('D11' || v); end if;

  -- D8 opening it again needs finance.manage and a reason, and keeps the first copy; the next copy says who and why
  v := '';
  r := pg_temp.act(ug, org, loc, fri, 'open', 'Look again'); if r not like 'ERR:42501%' then v := v || ' general manager ' || r; end if;
  r := pg_temp.act(um, org, loc, fri, 'open', ' '); if r not like 'ERR:22023%' then v := v || ' no reason ' || r; end if;
  r := pg_temp.act(um, org, loc, fri, 'open', 'Tips were typed twice'); if r like 'ERR%' then v := v || ' open ' || r; end if;
  if private.fin_day_signed(loc, fri) then v := v || ' still signed'; end if;
  r := pg_temp.act(ubills, org, loc, fri, 'save', '{"other": [{"kind": "tips", "pence": 30000}, {"kind": "vouchers_sold", "pence": 15000}], "reasons": [{"reason": "One tip was typed twice"}]}'); if r like 'ERR%' then v := v || ' save ' || r; end if;
  r := pg_temp.act(ubills, org, loc, fri, 'hand'); if r like 'ERR%' then v := v || ' hand in ' || r; end if;
  r := pg_temp.act(ug, org, loc, fri, 'close'); if r <> '2' then v := v || ' close ' || r; end if;
  if (select string_agg(z.version || ':' || (z.figures #>> '{totals,other}') || ':' || coalesce(z.reopened_reason, '-'), ' ' order by z.version) from private.fin_day_closes z where z.location_id = loc and z.day = fri) is distinct from '1:166000:- 2:165000:Tips were typed twice' then v := v || ' copies'; end if;
  begin update private.fin_day_closes z set figures = '{}' where z.location_id = loc; v := v || ' a copy can be changed'; exception when insufficient_privilege then null; end;
  if v = '' then passed := passed + 1; else fails := fails || ('D8' || v); end if;

  -- D9 a day in a closed month stays closed
  v := '';
  insert into private.fin_months (organisation_id, location_id, month, version, status, rows, closed_by) values (org, loc, '2026-11-01', 1, 'locked', '[]', uo);
  r := pg_temp.act(um, org, loc, fri, 'open', 'Look again'); if r not like 'ERR:22023%month is closed%' then v := v || ' open ' || r; end if;
  r := pg_temp.act(ubills, org, loc, '2026-11-14', 'save', '{"other": []}'); if r not like 'ERR:22023%month is closed%' then v := v || ' save ' || r; end if;
  delete from private.fin_months where organisation_id = org;
  if v = '' then passed := passed + 1; else fails := fails || ('D9' || v); end if;

  -- D12 one event payment is counted once; undone in Events it stops the close, and only its own day may have it
  v := ''; d := '2026-11-20';
  insert into public.ev_invoice_payments (organisation_id, invoice_id, amount_pence, paid_on, method) values (org, inv, 5000, d, 'bank') returning id into pay;
  r := pg_temp.act(ubills, org, loc, d, 'save', jsonb_build_object('events', jsonb_build_array(pay, pay))::text); if r not like 'ERR:22023%twice%' then v := v || ' twice ' || r; end if;
  r := pg_temp.act(ubills, org, loc, '2026-11-21', 'save', jsonb_build_object('events', jsonb_build_array(pay))::text); if r not like 'ERR:22023%' then v := v || ' another day ' || r; end if;
  r := pg_temp.act(ubills, org, loc, d, 'save', jsonb_build_object('events', jsonb_build_array(pay))::text); if r like 'ERR%' then v := v || ' link ' || r; end if;
  j := pg_temp.day(ubills, org, loc, d); if j -> 'offers' <> '[]' or j #>> '{figures,totals,other}' <> '5000' then v := v || ' still offered ' || (j ->> 'offers'); end if;
  update public.ev_invoice_payments p set reversed_at = now(), reversed_reason = 'Wrong invoice' where p.id = pay;
  j := pg_temp.day(ubills, org, loc, d); if not j #> '{figures,stops}' @> '[{"code": "payment_undone"}]' or j #>> '{figures,totals,other}' <> '0' then v := v || ' undone ' || (j #>> '{figures,stops}'); end if;
  if v = '' then passed := passed + 1; else fails := fails || ('D12' || v); end if;

  -- D3 where one person may do it all, the record says so; and D4 what stops a day is named
  v := ''; d := '2026-11-16';
  perform pg_temp.as_user(uo, format('select public.fin_save_close_setup(%L, %L, %L)', org, loc, '{"second_person": false}'));
  r := pg_temp.act(uo, org, loc, d, 'close'); if r not like 'ERR:22023%Restaurant till is not counted%' or r not like '%sales of food and drink are missing%' then v := v || ' empty ' || r; end if;
  r := pg_temp.act(uo, org, loc, d, 'save', (full_day - 'events' - 'other')::text); if r like 'ERR%' then v := v || ' save ' || r; end if;
  r := pg_temp.hand(uo, org, till, d, '{"notes": {"5000": 21}, "coins_pence": 150, "card_pence": 762980}');
  r := pg_temp.act(uo, org, loc, d, 'close'); if r not like 'ERR:22023%Bar till is not counted%' or r ~ 'Restaurant' then v := v || ' not counted ' || r; end if;
  r := pg_temp.hand(uo, org, till2, d, '{"notes": {"5000": 21}, "coins_pence": 1850}');
  r := pg_temp.act(uo, org, loc, d, 'close'); if r not like 'ERR:22023%card machine total of Bar till is missing%' or r not like '%nobody said why%' then v := v || ' no slip ' || r; end if;
  r := pg_temp.hand(uo, org, till2, d, '{"notes": {"5000": 21}, "coins_pence": 1750, "card_pence": 431020}');
  r := pg_temp.act(uo, org, loc, d, 'save', '{"reasons": [{"reason": "The till was tested"}]}');
  r := pg_temp.act(uo, org, loc, d, 'close'); if r not like 'ERR:22023%difference at Bar till has no reason%' then v := v || ' no reason ' || r; end if;
  r := pg_temp.act(uo, org, loc, d, 'save', jsonb_build_object('reasons', jsonb_build_array('{"reason": "The till was tested"}'::jsonb, jsonb_build_object('till_id', till2, 'reason', 'Wrong change')))::text); if r like 'ERR%' then v := v || ' reasons ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('D4' || v); end if;
  -- a type of sale that is usual on that weekday is missed by name, and £0 answers it
  v := '';
  insert into public.sales_records (organisation_id, location_id, day, stream, source, net_pence) select org, loc, d - 7 * w, 'other', 'manual', 1000 from generate_series(1, 6) w;
  r := pg_temp.act(uo, org, loc, d, 'close'); if r not like 'ERR:22023%sales of other things are missing%' then v := v || ' usual sale ' || r; end if;
  if private.fin_day_needs(org, loc, d + 1) @> '{other}' then v := v || ' asked on a Tuesday'; end if;
  r := pg_temp.act(uo, org, loc, d, 'save', '{"sales": {"other": {"net_pence": 0}}}'); if r like 'ERR%' then v := v || ' none ' || r; end if;
  r := pg_temp.act(uo, org, loc, d, 'close'); if r <> '1' then v := v || ' close ' || r; end if;
  if (select z.one_person and z.signed_by = uo and z.submitted_by = uo from private.fin_day_closes z where z.location_id = loc and z.day = d) is distinct from true then v := v || ' does not say one person'; end if;
  delete from public.sales_records s where s.organisation_id = org and s.stream = 'other' and s.day < d;
  perform pg_temp.as_user(uo, format('select public.fin_save_close_setup(%L, %L, %L)', org, loc, '{"second_person": true}'));
  if v = '' then passed := passed + 1; else fails := fails || ('D3' || v); end if;

  -- D6 two people sign at once: one copy, and the other hears who was first (really at once: see the plan's ledger); D7 what changed since it was opened is refused
  v := ''; d := '2026-11-17';
  r := pg_temp.act(ubills, org, loc, d, 'save', (full_day - 'events' || '{"reasons": [{"reason": "Tested"}]}')::text); if r like 'ERR%' then v := v || ' save ' || r; end if;
  perform pg_temp.hand(uc, org, till, d, '{"notes": {"5000": 21}, "coins_pence": 150, "card_pence": 762980}'), pg_temp.hand(uc, org, till2, d, '{"notes": {"5000": 21}, "coins_pence": 1850, "card_pence": 431020}');
  r := pg_temp.act(ubills, org, loc, d, 'hand'); if r like 'ERR%' then v := v || ' hand in ' || r; end if;
  j := pg_temp.day(ug, org, loc, d);
  r := pg_temp.as_user(ubills, format('select public.fin_save_day(%L, %L, %L, %L, %L)', org, loc, d, '{"other": []}', (j ->> 'revision')::int - 1)); if r not like 'ERR:22023%after you opened it%' then v := v || ' old save ' || r; end if;
  perform pg_temp.hand(uc2, org, till2, d, '{"notes": {"5000": 20}, "coins_pence": 1850, "card_pence": 431020, "reason": "One note too many"}');
  r := pg_temp.as_user(ug, format('select public.fin_close_day(%L, %L, %L, %L, %L)', org, loc, d, j ->> 'revision', j ->> 'seen')); if r not like 'ERR:22023%a count came in%' then v := v || ' an unseen count ' || r; end if;
  r := pg_temp.as_user(ug, format('select public.fin_close_day(%L, %L, %L, %L, %L)', org, loc, d, (j ->> 'revision')::int - 1, j ->> 'seen')); if r not like 'ERR:22023%after you opened it%' then v := v || ' old version ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('D7' || v); end if;
  v := '';
  j := pg_temp.day(ug, org, loc, d); k := format('select public.fin_close_day(%L, %L, %L, %L, %L)', org, loc, d, j ->> 'revision', j ->> 'seen');
  r := pg_temp.as_user(ug, k); if r <> '1' then v := v || ' first ' || r; end if;
  r := pg_temp.as_user(uo, k); if r not like 'ERR:22023%closed already, by Gita%' then v := v || ' second ' || r; end if;
  if (select count(*) from private.fin_day_closes z where z.location_id = loc and z.day = d) <> 1 then v := v || ' copies'; end if;
  -- a change after it was handed in takes the hand-in back, and so does sending it back, with words
  d := '2026-11-18';
  r := pg_temp.act(ubills, org, loc, d, 'save', (full_day - 'events' || '{"reasons": [{"reason": "Tested"}]}')::text);
  perform pg_temp.hand(uc, org, till, d, '{"notes": {"5000": 21}, "coins_pence": 150, "card_pence": 762980}'), pg_temp.hand(uc, org, till2, d, '{"notes": {"5000": 21}, "coins_pence": 1850, "card_pence": 431020}');
  r := pg_temp.act(ubills, org, loc, d, 'hand'); r := pg_temp.act(ubills, org, loc, d, 'save', '{"reasons": [{"reason": "Tested twice"}]}');
  r := pg_temp.act(ug, org, loc, d, 'close'); if r not like 'ERR:22023%handed in before%' then v := v || ' changed ' || r; end if;
  r := pg_temp.act(ubills, org, loc, d, 'hand'); r := pg_temp.act(ug, org, loc, d, 'back', ''); if r not like 'ERR:22023%' then v := v || ' back without words ' || r; end if;
  r := pg_temp.act(ug, org, loc, d, 'back', 'Ask Jack about the card total'); if r like 'ERR%' then v := v || ' back ' || r; end if;
  j := pg_temp.day(ubills, org, loc, d); if j ->> 'status' <> 'draft' or j #>> '{sent_back,reason}' is distinct from 'Ask Jack about the card total' then v := v || ' reads ' || (j ->> 'sent_back'); end if;
  if v = '' then passed := passed + 1; else fails := fails || ('D6' || v); end if;

  -- D10 both nights the clocks change, by the hour: each sale is in one day, and the days add up to all of them. The day ends at 05:00
  v := '';
  foreach d in array array['2026-03-28', '2026-10-24']::date[] loop
    delete from public.sales_records s where s.organisation_id = org and s.stream = 'other';
    insert into public.sales_records (organisation_id, location_id, day, starts_at, stream, source, net_pence)
    select org, loc, (h at time zone 'Europe/London')::date, h, 'other', 'square', 100 from generate_series(d::timestamp at time zone 'Europe/London' + interval '5 hours', (d + 2)::timestamp at time zone 'Europe/London' + interval '4 hours', interval '1 hour') h;
    select string_agg(s.net_pence::text, ' ' order by s.day), sum(s.net_pence) into r, n from private.fin_sales_of_days(org, loc, d - 2, d + 3) s where s.stream = 'other' and s.net_pence is not null;
    if r is distinct from (case when d < '2026-06-01' then '2300 2400' else '2500 2400' end) or n <> (select sum(s.net_pence) from public.sales_records s where s.organisation_id = org and s.stream = 'other') then v := v || ' ' || d || ' ' || coalesce(r, 'none'); end if;
  end loop;
  delete from public.sales_records s where s.organisation_id = org and s.stream = 'other';
  if v = '' then passed := passed + 1; else fails := fails || ('D10' || v); end if;

  -- D13 without Rota a day is typed here, and the month reads it; a till's own sales are not typed over, and a month typed as one amount is not doubled
  v := '';
  perform pg_temp.as_user(uo, format('select public.fin_refresh(%L, %L, %L)', org, loc, fri));
  if (select r2.amount_pence from private.fin_month_rows r2 where r2.location_id = loc and r2.month = '2026-11-01' and r2.line = 'sales_rooms') is distinct from 1600000 then v := v || ' the month reads ' || coalesce((select r2.amount_pence || r2.status from private.fin_month_rows r2 where r2.location_id = loc and r2.month = '2026-11-01' and r2.line = 'sales_rooms'), 'nothing'); end if;
  insert into public.sales_records (organisation_id, location_id, day, stream, source, net_pence) values (org, loc, '2026-11-25', 'food_drink', 'square', 500);
  r := pg_temp.act(ubills, org, loc, '2026-11-25', 'save', '{"sales": {"food_drink": {"net_pence": 600}}}'); if r not like 'ERR:22023%connected till%' then v := v || ' typed over ' || r; end if;
  r := pg_temp.act(ubills, org, loc, '2026-11-25', 'save', '{"sales": {"food_drink": {"vat_pence": 100, "food_pence": 300, "drink_pence": 200}}}'); if r like 'ERR%' then v := v || ' VAT ' || r; end if;
  r := pg_temp.act(ubills, org, loc, '2026-11-25', 'save', '{"sales": {"food_drink": {"food_pence": 300, "drink_pence": 100}}}'); if r not like 'ERR:22023%£5.00%' then v := v || ' split ' || r; end if;
  r := pg_temp.as_user(uo, format('select public.fin_save_sales(%L, %L, %L, %L, 100000)', org, loc, 'sales_other', '2026-10-01')); if r <> '' then v := v || ' month amount ' || r; end if;
  r := pg_temp.act(ubills, org, loc, '2026-10-05', 'save', '{"sales": {"other": {"net_pence": 600}}}'); if r not like 'ERR:22023%once a month%' then v := v || ' doubled ' || r; end if;
  foreach k in array array['{}', '[]', '{"sales": []}', '{"sales": {"rooms": {"net_pence": -1}}}', '{"sales": {"rooms": {"net_pence": "x"}}}', '{"sales": {"rooms": {"gross": 1}}}', '{"sales": {"rooms": {"food_pence": 1, "drink_pence": 1, "net_pence": 2}}}', '{"sales": {"bitcoin": {"net_pence": 1}}}',
      '{"payments": [{"kind": "bank", "pence": 1}]}', '{"payments": [{"kind": "cash", "pence": 1}]}', '{"payments": [{"kind": "voucher", "pence": 1}, {"kind": "voucher", "pence": 1}]}', '{"other": [{"kind": "tips"}]}', '{"other": [{"kind": "tips", "pence": 0}]}', '{"other": [{"kind": "sales", "pence": 5}]}', '{"reasons": [{"reason": "x"}]}', '{"events": ["x"]}', '{"what": 1}'] loop
    r := pg_temp.act(ubills, org, loc, '2026-11-26', 'save', k); if r not like 'ERR:22023%' then v := v || ' ' || k || ' ' || r; end if;
  end loop;
  if exists (select 1 from private.fin_days q where q.location_id = loc and q.day = '2026-11-26') then v := v || ' something was saved'; end if;
  r := pg_temp.act(ubills, org, loc, '2026-02-10', 'save', '{"other": []}'); if r not like 'ERR:22023%does not close%' then v := v || ' before it began ' || r; end if;
  r := pg_temp.act(ubills, org, loc, private.org_today(org) + 2, 'save', '{"other": []}'); if r not like 'ERR:22023%not started%' then v := v || ' ahead ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('D13' || v); end if;

  -- what went to the bank
  v := '';
  j := pg_temp.as_user(ug, format('select public.fin_close_month(%L, %L, %L)', org, loc, fri))::jsonb; n := (j ->> 'not_banked_pence')::int;
  r := pg_temp.as_user(ubills, format('select public.fin_save_banking(%L, %L, null, %L, 100000, %L)', org, loc, '2026-11-17', 'Slip 12')); if r like 'ERR%' then v := v || ' bank ' || r; else bill := r::uuid; end if;
  j := pg_temp.as_user(ug, format('select public.fin_close_month(%L, %L, %L)', org, loc, fri))::jsonb; if (j ->> 'not_banked_pence')::int <> n - 100000 or j #>> '{bankings,0,reference}' <> 'Slip 12' then v := v || ' left ' || (j ->> 'not_banked_pence'); end if;
  r := pg_temp.as_user(ubills, format('select public.fin_save_banking(%L, %L, %L, null, null, null)', org, loc, bill)); if r like 'ERR%' then v := v || ' undo ' || r; end if;
  if private.fin_not_banked(org, loc) <> n then v := v || ' not undone'; end if;
  foreach k in array array['null, %L, 0, null', 'null, %L, -5, null', 'null, null, 5, null', 'null, ''2099-01-01'', 5, null'] loop
    r := pg_temp.as_user(ubills, format('select public.fin_save_banking(%L, %L, ', org, loc) || format(k, '2026-11-17') || ')'); if r not like 'ERR:22023%' then v := v || ' ' || k || ' ' || r; end if;
  end loop;

  -- D14 another business and another property see and change nothing; no table is read; nobody signed out
  foreach k in array array['fin_day(%L, %L, ''2026-11-13'')', 'fin_close_month(%L, %L, ''2026-11-01'')', 'fin_save_day(%L, %L, ''2026-11-13'', ''{"other": []}'', 0)', 'fin_hand_in_day(%L, %L, ''2026-11-13'', 0)', 'fin_send_back_day(%L, %L, ''2026-11-13'', ''Look'', 0)',
      'fin_close_day(%L, %L, ''2026-11-13'', 0, '''')', 'fin_reopen_day(%L, %L, ''2026-11-13'', ''Look'', 0)', 'fin_save_banking(%L, %L, null, ''2026-11-13'', 5, null)'] loop
    r := pg_temp.as_user(ub, format('select public.' || k, org, loc)); if r not like 'ERR:42501%' then v := v || ' other business ' || k || ' ' || r; end if;
    r := pg_temp.as_user(ub, format('select public.' || k, org_b, loc)); if r not like 'ERR:42501%' then v := v || ' our property in theirs ' || k || ' ' || r; end if;
    r := pg_temp.as_user(case when k like 'fin_save%' or k like 'fin_hand%' then ug else um end, format('select public.' || k, org, loc2)); if r not like 'ERR:42501%' then v := v || ' other property ' || k || ' ' || r; end if;
    r := pg_temp.as_user(uo, format('select public.' || k, org, loc), 'aal1'); if r not like 'ERR:42501%' then v := v || ' one step ' || k || ' ' || r; end if;
  end loop;
  foreach k in array array['fin_days', 'fin_day_closes', 'fin_day_sales', 'fin_day_payments', 'fin_day_other', 'fin_day_reasons', 'fin_bankings'] loop
    r := pg_temp.as_user(uo, format('select count(*) from private.%I', k)); if r not like 'ERR:42501%' then v := v || ' reads ' || k; end if;
  end loop;
  select string_agg(p.proname, ' ') into r from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname in ('public', 'private') and p.proname ~ '^fin_(day|close_|save_day|hand_in|send_back|reopen|save_bank|bill_paid_out|booked_items|sales_of|stop_words|person|not_banked)' and has_function_privilege('anon', p.oid, 'execute');
  if r is not null then v := v || ' anon ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('D14' || v); end if;

  -- D15 the record says who, what and which day, and no amounts or reasons
  v := '';
  select string_agg(distinct a.changes ->> 'status', ' ') into r from public.audit_logs a where a.organisation_id = org and a.entity_type = 'fin_days' and a.changes ->> 'day' = fri::text and a.actor_id is not null;
  if r is null or not (r ~ 'closed' and r ~ 'handed_in' and r ~ 'reopened') then v := v || ' ' || coalesce(r, 'none'); end if;
  if exists (select 1 from public.audit_logs a where a.organisation_id = org and a.entity_type in ('fin_days', 'fin_bankings') and a.changes::text ~ '625000|31000|15000|100000|Tips were|Ask Jack|Slip') then v := v || ' says an amount'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('D15' || v); end if;

  -- the guard of typed sales never stops a business, or one of its properties, from being deleted by a signed-in person
  delete from private.fin_bill_payments q where q.organisation_id = org; delete from private.fin_bills q where q.organisation_id = org; delete from public.ev_invoice_payments q where q.organisation_id = org; delete from public.ev_invoices q where q.organisation_id = org; delete from private.fin_sales q where q.organisation_id = org;
  perform set_config('request.jwt.claims', json_build_object('sub', uo, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  begin delete from public.ev_events q where q.organisation_id = org; delete from public.locations q where q.id = loc; if exists (select 1 from private.fin_day_closes q where q.location_id = loc) then fails := fails || 'delete left copies'::text; end if;
  exception when others then fails := fails || ('delete ' || sqlerrm); end;

  if cardinality(fails) = 0 and passed = 15 then raise exception 'FINANCE DAYS TESTS PASSED (15/15)';
  else raise exception 'FINANCE DAYS TESTS FAILED (%/15): %', passed, array_to_string(fails, ' | '); end if;
end $t$;
