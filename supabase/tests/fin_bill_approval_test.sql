-- Taventra Hub · Finance Part 4, 7/8: approve a bill before it is paid.
-- Plan: docs/superpowers/plans/2026-12-29-finance-part-4-bills.md, task 7.
-- Every check runs; the message lists all that fail.
-- Self-rolling-back. success → "FINANCE BILL APPROVAL TESTS PASSED (14/14)". Local database only.
do $t$
declare
  sfx text := substr(md5(random()::text), 1, 8);
  org uuid; org_b uuid; loc uuid; loc2 uuid; v text; r text; j jsonb; today date; b uuid; b2 uuid; old_b uuid; seen text; n int; k uuid; m1 uuid; m2 uuid; item uuid; ba uuid := gen_random_uuid(); po uuid; till uuid; cnt uuid;
  r_admin uuid; r_gm uuid; r_acc uuid; r_only uuid;
  passed int := 0; fails text[] := '{}';
  uo uuid := gen_random_uuid(); ua uuid := gen_random_uuid(); ug uuid := gen_random_uuid(); ub uuid := gen_random_uuid(); ut uuid := gen_random_uuid(); ux uuid := gen_random_uuid();
begin
  execute $f$
    create function pg_temp.as_user(p_uid uuid, p_sql text, p_aal text default 'aal2', p_role text default 'authenticated') returns text language plpgsql as $b$
    declare r text;
    begin
      perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', p_role, 'aal', p_aal)::text, true);
      begin
        perform set_config('role', p_role, true);
        execute p_sql into r;
        perform set_config('role', 'none', true);
        return coalesce(r, '');
      exception when others then
        perform set_config('role', 'none', true);
        return 'ERR:' || sqlstate || ':' || sqlerrm;
      end;
    end $b$;
    create function pg_temp.bill(p_uid uuid, p_org uuid, p_loc uuid, p_supplier text, p_pence bigint, p_more jsonb default '{}') returns uuid language plpgsql as $b$
    declare r text := pg_temp.as_user(p_uid, format('select public.fin_save_bill(%L, %L)', p_org, jsonb_build_object('location_id', p_loc, 'supplier_name', p_supplier, 'bill_date', private.org_today(p_org), 'line', 'energy', 'area', 'shared', 'net_pence', p_pence, 'same_ok', true) || p_more));
    begin
      if r like 'ERR%' then raise exception 'bill of %: %', p_supplier, r; end if;
      return r::uuid;
    end $b$;
    -- added by the person who typed the bill in
    create function pg_temp.photo(p_bill uuid) returns uuid language sql as $b$
      select set_config('request.jwt.claims', json_build_object('sub', x.created_by, 'role', 'authenticated', 'aal', 'aal2')::text, true) from private.fin_bills x where x.id = p_bill; update private.fin_bills set pages = array['x/y/' || gen_random_uuid() || '.jpg'] where id = p_bill returning id $b$;
    create function pg_temp.seen(p_bill uuid) returns text language sql as $b$ select updated_at::text from private.fin_bills where id = p_bill $b$;
    create function pg_temp.state(p_bill uuid) returns text language sql as $b$ select approval || case when approved_alone then ' alone' else '' end from private.fin_bills where id = p_bill $b$;
    create function pg_temp.steps(p_bill uuid) returns text language sql as $b$ select string_agg(step, ',' order by at) from private.fin_bill_steps where bill_id = p_bill $b$;
    create function pg_temp.decide(p_uid uuid, p_org uuid, p_bill uuid, p_what text default 'approve', p_note text default null, p_seen text default null, p_aal text default 'aal2') returns text language sql as $b$
      select pg_temp.as_user(p_uid, format('select public.fin_decide_bill(%L, %L, %L, %L, %L)', p_org, p_bill, coalesce(p_seen, pg_temp.seen(p_bill)), p_what, p_note), p_aal) $b$;
    create function pg_temp.pay(p_uid uuid, p_org uuid, p_bill uuid, p_pence bigint) returns text language sql as $b$
      select pg_temp.as_user(p_uid, format('select public.fin_pay_bills(%L, %L, ''bank'', null, %L)', p_org, private.org_today(p_org), jsonb_build_array(jsonb_build_object('bill_id', p_bill, 'amount_pence', p_pence, 'seen', pg_temp.seen(p_bill))))) $b$;
    create function pg_temp.change(p_uid uuid, p_org uuid, p_bill uuid, p_more jsonb) returns text language sql as $b$
      select pg_temp.as_user(p_uid, format('select public.fin_save_bill(%L, %L)', p_org, (select to_jsonb(x) - array['organisation_id', 'created_by', 'created_at', 'updated_at', 'voided_at', 'voided_by', 'void_reason', 'still_owed', 'purchase_id', 'order_id', 'pages', 'approval', 'approved_alone']
        || jsonb_build_object('seen', x.updated_at::text, 'same_ok', true) || p_more from private.fin_bills x where x.id = p_bill))) $b$;
  $f$;
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select u, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'ba-' || substr(u::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[uo, ua, ug, ub, ut, ux]) u;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;
  perform pg_temp.as_user(uo, format('select id from public.create_organisation(%L, %L, %L, %L)', 'Org A', 'ba-a-' || sfx, '{hotel}', 'Site A'));
  perform pg_temp.as_user(ub, format('select id from public.create_organisation(%L, %L, %L, %L)', 'Org B', 'ba-b-' || sfx, '{hotel}', 'Site B'));
  select id into org from public.organisations where slug = 'ba-a-' || sfx;
  select id into org_b from public.organisations where slug = 'ba-b-' || sfx;
  select id into loc from public.locations where organisation_id = org;
  insert into public.locations (organisation_id, name) values (org, 'Site Two') returning id into loc2;
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source) select o, 'module', q, 'manual' from unnest(array[org, org_b]) o, unnest(array['finance', 'stock']) q;
  insert into public.organisation_modules (organisation_id, module_key) select o, q from unnest(array[org, org_b]) o, unnest(array['finance', 'stock']) q;
  today := private.org_today(org);
  select id into r_admin from public.roles where organisation_id = org and key = 'admin';
  select id into r_gm from public.roles where organisation_id = org and key = 'general_manager';
  insert into public.roles (organisation_id, key, name) values (org, 'bookkeeper', 'Bookkeeper') returning id into r_acc;
  insert into public.role_permissions (organisation_id, role_id, permission_key) select org, r_acc, q from unnest(array['finance.view', 'finance.bills', 'locations.access_all', 'departments.access_all']) q;
  insert into public.role_permissions (organisation_id, role_id, permission_key) select org, r_admin, q from unnest(array['locations.access_all', 'departments.access_all']) q on conflict do nothing;
  delete from public.role_permissions rp where rp.role_id = r_gm and rp.permission_key = 'locations.access_all';
  insert into public.memberships (organisation_id, user_id, role_id) values (org, ua, r_admin), (org, ug, r_gm), (org, ut, r_acc);
  insert into public.employee_assignments (organisation_id, membership_id, location_id) select org, m.id, loc from public.memberships m where m.organisation_id = org and m.user_id = ug;
  perform pg_temp.as_user(uo, format('select public.fin_save_settings(%L, %L)', org, jsonb_build_object('payments_from', date_trunc('month', today)::date)));
  -- in before approval was turned on
  old_b := pg_temp.bill(ut, org, loc, 'Old Bakery', 30000);
  r := pg_temp.as_user(uo, format('select public.fin_save_bill_setup(%L, %L)', org, jsonb_build_object('approve_from', today, 'needs_photo', false, 'limits', jsonb_build_array(
    jsonb_build_object('role_id', r_admin, 'allowed', true, 'max_pence', 100000), jsonb_build_object('role_id', r_gm, 'allowed', true, 'max_pence', 50000)))));
  if r <> '' then raise exception 'set-up: %', r; end if;

  -- A0 what is in stays as it is; a new one waits, is owed and counts, and the people who can approve it are told once a day without a name or an amount
  v := '';
  if pg_temp.state(old_b) <> 'not_needed' then v := v || ' the old one ' || pg_temp.state(old_b); end if;
  r := pg_temp.pay(uo, org, old_b, 10000); if r like 'ERR%' then v := v || ' the old one is not paid ' || r; end if;
  b := pg_temp.bill(ut, org, loc, 'Marlow Butchers', 40040, '{"vat_pence": 8000}');
  b2 := pg_temp.bill(ut, org, loc, 'Vale Energy', 5000);
  if pg_temp.state(b) <> 'waiting' or pg_temp.steps(b) <> 'sent' then v := v || ' ' || pg_temp.state(b) || ' ' || pg_temp.steps(b); end if;
  if (select x.pay_state || ':' || x.left_pence || ':' || x.approval from public.organisations o cross join lateral (select 1) z cross join lateral (select * from jsonb_to_record(pg_temp.as_user(uo, format('select to_jsonb(q) from public.fin_bills(%L, null, %L, %L) q where q.id = %L', org, today, today, b))::jsonb) as t(pay_state text, left_pence bigint, approval text)) x where o.id = org) is distinct from 'unpaid:48040:waiting' then v := v || ' not owed'; end if;
  select string_agg(case n1.recipient_id when uo then 'owner' when ua then 'admin' when ug then 'gm' else 'somebody else' end || ':' || q, ' ' order by case n1.recipient_id when ua then 1 when ug then 2 else 3 end) into r
  from (select recipient_id, count(*) as q from public.notifications where organisation_id = org and kind = 'finance.bills_to_approve' group by 1) n1;
  if r is distinct from 'admin:1 gm:1 owner:1' then v := v || ' told ' || coalesce(r, 'nobody'); end if;
  if exists (select 1 from public.notifications x where x.organisation_id = org and concat(x.title, x.body, x.link) ~* 'marlow|480|400|vale') then v := v || ' says too much'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('A0' || v); end if;

  -- A1 who typed, joined or changed it can't approve it
  v := '';
  k := pg_temp.bill(ua, org, loc, 'Typed Ltd', 1000);
  if pg_temp.decide(ua, org, k) not like 'ERR:22023:%somebody else approves%' then v := v || ' typed'; end if;
  r := pg_temp.change(ug, org, k, '{"due_date": "2027-02-01"}'); if r like 'ERR%' then v := v || ' ' || r; end if;
  if pg_temp.steps(k) <> 'sent,changed' then v := v || ' ' || pg_temp.steps(k); end if;
  if pg_temp.decide(ug, org, k) not like 'ERR:22023:%somebody else approves%' then v := v || ' changed'; end if;
  insert into public.suppliers (organisation_id, name) values (org, 'Joined Ltd');
  insert into private.fin_sources (organisation_id, location_id, figure, owner, from_day) values (org, loc, 'stock', 'bills', '2000-01-01') on conflict do nothing;
  insert into public.st_items (organisation_id, location_id, name, category, unit, unit_cost_exact) values (org, loc, 'Milk', 'food', 'litre', 100) returning id into item;
  insert into public.st_movements (organisation_id, location_id, item_id, kind, quantity_change, quantity_after, unit_cost_pence, unit_cost_exact, batch_id, occurred_at, recorded_by)
  values (org, loc, item, 'delivery', 10, 10, 100, 100, ba, now(), uo) returning id into m1;
  k := pg_temp.bill(ut, org, loc, 'Joined Ltd', 1000, '{"line": "stock_food", "area": "food_drink"}');
  if pg_temp.as_user(ug, format('select public.fin_check_bill(%L, %L, %L, %L)', org, k, pg_temp.seen(k), jsonb_build_object('deliveries', jsonb_build_array(ba)))) like 'ERR%' then v := v || ' not joined'; end if;
  if pg_temp.decide(ug, org, k) not like 'ERR:22023:%somebody else approves%' then v := v || ' joined'; end if;
  r := pg_temp.decide(ua, org, k); if r <> '' then v := v || ' another person ' || r; end if;
  if pg_temp.decide(ut, org, b) not like 'ERR:42501%' then v := v || ' without the permission'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('A1' || v); end if;

  -- A2 the limit is with VAT, up to and with the amount
  v := '';
  k := pg_temp.bill(ut, org, loc, 'Fifty One', 41667, '{"vat_pence": 8334}'); -- £500.01
  if pg_temp.decide(ug, org, k) not like 'ERR:22023:%limit is £500.00%' then v := v || ' a penny over ' || pg_temp.decide(ug, org, k); end if;
  k := pg_temp.bill(ut, org, loc, 'Fifty', 41667, '{"vat_pence": 8333}');
  r := pg_temp.decide(ug, org, k); if r <> '' or pg_temp.state(k) <> 'approved' then v := v || ' £500.00 ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('A2' || v); end if;

  -- A3 two at £400 from the same day need £800; spaces and capitals make no other supplier; another property is another bill
  v := '';
  k := pg_temp.bill(ut, org, loc, 'Split Foods', 40000, '{"reference": "1"}');
  b2 := pg_temp.bill(ut, org, loc, ' split  FOODS', 40000, jsonb_build_object('reference', '2', 'bill_date', today - 3)); -- added today
  if pg_temp.decide(ug, org, k) not like 'ERR:22023:%count together%' or pg_temp.decide(ug, org, b2) not like 'ERR:22023:%count together%' then v := v || ' split'; end if;
  r := pg_temp.decide(ua, org, k); if r <> '' then v := v || ' £1,000 ' || r; end if;
  update private.fin_bills set created_at = created_at - interval '3 days' where id = b2;
  update private.fin_bills set created_at = created_at - interval '9 days' where id = k;
  if pg_temp.decide(ug, org, b2) <> '' then v := v || ' another day'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('A3' || v); end if;

  -- A4 a change after approval waits again and keeps the step that was there; a note or the kind of cost does not
  v := '';
  k := pg_temp.bill(ut, org, loc, 'Changed Ltd', 10000);
  perform pg_temp.decide(ug, org, k);
  r := pg_temp.change(ut, org, k, '{"note": "Meter 2", "line": "rent"}'); if r like 'ERR%' or pg_temp.state(k) <> 'approved' then v := v || ' a note ' || r || pg_temp.state(k); end if;
  foreach j in array array['{"net_pence": 10001}', '{"vat_pence": 1}', '{"supplier_name": "Changed Two"}', '{"bill_date": "2026-01-02"}', '{"due_date": "2027-03-03"}', '{"is_credit": true}', '{"reference": "9"}']::jsonb[] loop
    r := pg_temp.change(ut, org, k, j || jsonb_build_object('from_month', date_trunc('month', today)::date, 'to_month', date_trunc('month', today)::date));
    if r like 'ERR%' or pg_temp.state(k) <> 'waiting' then v := v || ' ' || j || ' ' || r || ' ' || pg_temp.state(k); end if;
    r := pg_temp.decide(ug, org, k); if r <> '' then v := v || ' again ' || r; end if;
  end loop;
  perform pg_temp.photo(k); if pg_temp.state(k) <> 'waiting' then v := v || ' a photo'; end if;
  if pg_temp.steps(k) not like 'sent,approved,changed,approved,changed%' or (select z.figures ->> 'net_pence' from private.fin_bill_steps z where z.bill_id = k and z.step = 'approved' order by z.at limit 1) <> '10000' then v := v || ' steps ' || pg_temp.steps(k); end if;
  begin update private.fin_bill_steps z set step = 'sent' where z.bill_id = k; v := v || ' a step changes'; exception when sqlstate '22023' then null; end;
  begin delete from private.fin_bill_steps z where z.bill_id = k; v := v || ' a step goes'; exception when sqlstate '22023' then null; end;
  -- an older bill stays as it is until somebody changes it
  perform pg_temp.as_user(uo, format('select public.fin_reverse_payment(%L, %L, %L)', org, (select x.id from private.fin_bill_payments x where x.bill_id = old_b), 'Typed by mistake'));
  r := pg_temp.change(ut, org, old_b, '{"net_pence": 900000}'); if r like 'ERR%' or pg_temp.state(old_b) <> 'waiting' then v := v || ' the old one ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('A4' || v); end if;

  -- A5 somebody who is the only one that can: allowed, and the record says alone
  v := '';
  k := pg_temp.bill(uo, org, loc, 'Big Boiler', 100001);
  r := pg_temp.decide(uo, org, k); if r <> '' or pg_temp.state(k) <> 'approved alone' then v := v || ' ' || r || pg_temp.state(k); end if;
  k := pg_temp.bill(uo, org, loc, 'Small Boiler', 100000);
  if pg_temp.decide(uo, org, k) not like 'ERR:22023:%somebody else approves%' then v := v || ' somebody else could'; end if;
  if not exists (select 1 from public.audit_logs a where a.organisation_id = org and a.entity_type = 'fin_bills' and a.changes -> 'fields' ? 'approved_alone') then v := v || ' audit'; end if;
  if exists (select 1 from public.audit_logs a where a.organisation_id = org and a.entity_type = 'fin_bills' and a.changes::text ~ '100001|Boiler') then v := v || ' audit says too much'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('A5' || v); end if;

  -- A6, A7 one approval, and only of what the person saw
  v := '';
  seen := pg_temp.seen(b);
  r := pg_temp.decide(ug, org, b, 'approve', null, seen); if r <> '' then v := v || ' first ' || r; end if;
  if pg_temp.decide(ua, org, b, 'approve', null, seen) not like 'ERR:22023:%approved this bill already%' then v := v || ' twice'; end if;
  if (select count(*) from private.fin_bill_steps z where z.bill_id = b and z.step = 'approved') <> 1 then v := v || ' two steps'; end if;
  k := pg_temp.bill(ut, org, loc, 'Seen Ltd', 1000); seen := pg_temp.seen(k);
  perform pg_temp.change(ut, org, k, '{"net_pence": 2000}');
  if pg_temp.decide(ug, org, k, 'approve', null, seen) not like 'ERR:22023:Someone changed%' or pg_temp.as_user(ug, format('select public.fin_decide_bill(%L, %L, null, ''approve'')', org, k)) not like 'ERR:22023:Someone changed%' then v := v || ' an old page'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('A6/A7' || v); end if;

  -- A8 not paid before it is approved, nor with a credit note, nor from the till; the till's money is recorded when it is
  v := '';
  if pg_temp.pay(uo, org, k, 100) not like 'ERR:22023:%not approved yet%' then v := v || ' paid'; end if;
  b2 := pg_temp.bill(ut, org, loc, 'Seen Ltd', 500, '{"is_credit": true}');
  perform pg_temp.decide(ug, org, k);
  if pg_temp.as_user(uo, format('select public.fin_use_credit(%L, %L, %L, 500, %L, %L)', org, b2, k, pg_temp.seen(b2), pg_temp.seen(k))) not like 'ERR:22023:The credit note%not approved yet%' then v := v || ' a credit note'; end if;
  perform pg_temp.decide(ug, org, b2);
  r := pg_temp.as_user(uo, format('select public.fin_use_credit(%L, %L, %L, 500, %L, %L)', org, b2, k, pg_temp.seen(b2), pg_temp.seen(k))); if r like 'ERR%' then v := v || ' approved credit ' || r; end if;
  r := pg_temp.pay(uo, org, k, 1500); if r like 'ERR%' then v := v || ' approved ' || r; end if;
  insert into private.fin_tills (organisation_id, location_id, name) values (org, loc, 'Bar') returning id into till;
  insert into private.fin_till_counts (organisation_id, location_id, till_id, day, version, notes, coins_pence, counted_pence, float_pence, client_id, counted_by, counted_at)
  values (org, loc, till, today, 1, '{}', 0, 0, 0, gen_random_uuid(), uo, now()) returning id into cnt;
  insert into private.fin_paid_out (organisation_id, location_id, count_id, what, pence) values (org, loc, cnt, 'Ice', 2500) returning id into po;
  r := pg_temp.as_user(ut, format('select public.fin_bill_paid_out(%L, %L, %L)', org, po, '{"supplier_name": "Ice Van", "line": "energy", "area": "shared", "net_pence": 2500}'));
  if r like 'ERR%' then v := v || ' till ' || r;
  else
    k := r::uuid;
    if pg_temp.state(k) <> 'waiting' or private.fin_bill_paid(k) <> 0 or (select x.bill_id from private.fin_paid_out x where x.id = po) is distinct from k then v := v || ' till: ' || pg_temp.state(k); end if;
    r := pg_temp.decide(ug, org, k); if r <> '' then v := v || ' till approve ' || r; end if;
    if (select string_agg(x.paid_on || ':' || x.amount_pence || ':' || x.method, ' ') from private.fin_bill_payments x where x.bill_id = k) is distinct from today || ':2500:cash' then v := v || ' the cash is not recorded'; end if;
  end if;
  if v = '' then passed := passed + 1; else fails := fails || ('A8' || v); end if;

  -- A9 a photo, where the business asks for one
  v := '';
  perform pg_temp.as_user(uo, format('select public.fin_save_bill_setup(%L, ''{"needs_photo": true}'')', org));
  k := pg_temp.bill(ut, org, loc, 'Photo Ltd', 1000);
  if pg_temp.decide(ug, org, k) not like 'ERR:22023:Add a photo%' then v := v || ' without'; end if;
  perform pg_temp.photo(k);
  r := pg_temp.decide(ug, org, k); if r <> '' then v := v || ' with ' || r; end if;
  perform pg_temp.as_user(uo, format('select public.fin_save_bill_setup(%L, ''{"needs_photo": false}'')', org));
  if v = '' then passed := passed + 1; else fails := fails || ('A9' || v); end if;

  -- A10 two-step sign-in, the property, the business, anon; pay only with the permission for pay
  v := '';
  k := pg_temp.bill(ut, org, loc2, 'Far Away', 1000);
  if pg_temp.decide(ug, org, k) not like 'ERR:22023:That bill was not found%' then v := v || ' another property'; end if;
  if pg_temp.decide(uo, org, k, 'approve', null, null, 'aal1') not like 'ERR:42501%' then v := v || ' no two-step'; end if;
  if pg_temp.decide(ub, org, k) not like 'ERR:42501%' or pg_temp.decide(ub, org_b, k) not like 'ERR:22023:That bill was not found%' then v := v || ' another business'; end if;
  if pg_temp.as_user(uo, format('select public.fin_decide_bill(%L, %L, null, ''approve'')', org, k), 'aal2', 'anon') not like 'ERR:42501%' or pg_temp.as_user(uo, format('select public.fin_bills_to_approve(%L)', org), 'aal2', 'anon') not like 'ERR:42501%' then v := v || ' anon'; end if;
  if pg_temp.as_user(ug, format('select public.fin_bills_to_approve(%L)', org)) like '%Far Away%' or pg_temp.as_user(ug, format('select public.fin_bills_to_approve(%L, %L)', org, loc2)) not like 'ERR:42501%' or pg_temp.as_user(ub, format('select public.fin_bills_to_approve(%L)', org)) not like 'ERR:42501%' then v := v || ' the list'; end if;
  k := pg_temp.bill(uo, org, loc, 'Payroll', 1000, '{"line": "wages"}');
  if pg_temp.decide(ug, org, k) not like 'ERR:22023:That bill was not found%' or pg_temp.as_user(ug, format('select public.fin_bills_to_approve(%L)', org)) like '%Payroll%' then v := v || ' pay'; end if;
  -- somebody who only approves opens the bill and its photo, and not the rest of Finance
  insert into public.roles (organisation_id, key, name) values (org, 'approver', 'Approver') returning id into r_only;
  insert into public.role_permissions (organisation_id, role_id, permission_key) values (org, r_only, 'finance.approve_bills');
  insert into public.memberships (organisation_id, user_id, role_id) values (org, ux, r_only);
  insert into public.employee_assignments (organisation_id, membership_id, location_id) select org, m.id, loc from public.memberships m where m.organisation_id = org and m.user_id = ux;
  k := pg_temp.bill(ut, org, loc, 'Only Ltd', 1000);
  insert into private.fin_bill_photos (organisation_id, location_id, pages, sent_by, client_id, bill_id, status) values (org, loc, array[org || '/' || ut || '/' || k || '.jpg'], ut, gen_random_uuid(), k, 'typed_in');
  if pg_temp.as_user(ux, format('select private.rls_can_see_bill_file(%L)', org || '/' || ut || '/' || k || '.jpg')) <> 'true' then v := v || ' the photo'; end if;
  if pg_temp.as_user(ux, format('select private.rls_can_see_bill_file(%L)', org || '/' || ut || '/' || k || '.jpg'), 'aal1') <> 'false' then v := v || ' the photo without two-step'; end if;
  if pg_temp.as_user(ux, format('select public.fin_bill(%L, %L) ->> ''why''', org, k)) <> 'cant' then v := v || ' has no limit yet'; end if;
  perform pg_temp.as_user(uo, format('select public.fin_save_bill_setup(%L, %L)', org, jsonb_build_object('limits', jsonb_build_array(jsonb_build_object('role_id', r_only, 'allowed', true, 'max_pence', 1000)))));
  if pg_temp.as_user(ux, format('select public.fin_setup(%L)', org)) not like 'ERR:42501%' then v := v || ' sees the set-up'; end if;
  r := pg_temp.decide(ux, org, k); if r <> '' then v := v || ' only approves ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('A10' || v); end if;

  -- A11 sent back with a question: the author hears it, answers it or changes the bill, and it waits again
  v := '';
  k := pg_temp.bill(ut, org, loc, 'Question Ltd', 3000);
  if pg_temp.decide(ug, org, k, 'send_back') not like 'ERR:22023:Write your question%' then v := v || ' no question'; end if;
  if pg_temp.decide(uo, org, pg_temp.bill(uo, org, loc, 'Own Question', 100), 'send_back', 'Is this mine?') not like 'ERR:22023:%yourself%' then v := v || ' asks oneself'; end if;
  r := pg_temp.decide(ug, org, k, 'send_back', 'Which fridge is this for?'); if r <> '' or pg_temp.state(k) <> 'sent_back' then v := v || ' ' || r; end if;
  if (select count(*) from public.notifications x where x.recipient_id = ut and x.kind = 'finance.bill_question' and x.link like '%/finance/costs/' || k and x.body is null) <> 1 then v := v || ' not told'; end if;
  if pg_temp.pay(uo, org, k, 100) not like 'ERR:22023:%not approved yet%' then v := v || ' paid'; end if;
  if pg_temp.as_user(ut, format('select string_agg(q.kind || q.link, '','') from public.action_items(%L) q where q.kind = ''bill_question''', org)) not like '%bill_question/finance/costs/' || k || '%' then v := v || ' my work ' || pg_temp.as_user(ut, format('select string_agg(q.kind || q.link, '','') from public.action_items(%L) q where q.kind = ''bill_question''', org)); end if;
  discard plans; -- as in a new session: the first answer after a question must work too
  r := pg_temp.decide(ut, org, k, 'send', 'The one in the bar.'); if r <> '' then v := v || ' answer ' || r; end if;
  if pg_temp.state(k) <> 'waiting' then v := v || ' still ' || pg_temp.state(k); end if;
  r := pg_temp.decide(ua, org, k); if r <> '' then v := v || ' then ' || r; end if;
  r := pg_temp.decide(ua, org, k, 'send_back', 'Wait, look again.'); if r <> '' then v := v || ' taken back ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('A11' || v); end if;

  -- A12 small bills need none, unless several of one day add up; then all of them wait
  v := '';
  perform pg_temp.as_user(uo, format('select public.fin_save_bill_setup(%L, ''{"small_pence": 5000}'')', org));
  k := pg_temp.bill(ut, org, loc, 'Corner Shop', 5000, '{"reference": "a"}');
  if pg_temp.state(k) <> 'not_needed' then v := v || ' £50.00 ' || pg_temp.state(k); end if;
  b2 := pg_temp.bill(ut, org, loc, 'Corner Shop', 1, '{"reference": "b"}');
  if pg_temp.state(k) <> 'waiting' or pg_temp.state(b2) <> 'waiting' then v := v || ' split ' || pg_temp.state(k) || ' ' || pg_temp.state(b2); end if;
  if pg_temp.steps(k) <> 'sent' or (select z.by_person from private.fin_bill_steps z where z.bill_id = k) is distinct from ut then v := v || ' step'; end if;
  k := pg_temp.bill(ut, org, loc, 'Late Shop', 6000);
  r := pg_temp.change(ut, org, k, '{"net_pence": 4000}'); if r like 'ERR%' or pg_temp.state(k) <> 'not_needed' then v := v || ' made smaller ' || r; end if;
  r := pg_temp.change(ut, org, k, '{"net_pence": 6000}'); if pg_temp.state(k) <> 'waiting' then v := v || ' made larger'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('A12' || v); end if;

  -- A13 the list and My work: what each person can do, with a reason, and only bills that wait for them are counted
  v := '';
  update private.fin_bills x set voided_at = now(), void_reason = 'Test' where x.organisation_id = org and private.fin_bill_paid(x.id) = 0;
  k := pg_temp.bill(ut, org, loc, 'One', 10000, jsonb_build_object('due_date', today + 9)); b2 := pg_temp.bill(ut, org, loc, 'Two', 60000, jsonb_build_object('due_date', today + 2)); b := pg_temp.bill(ug, org, loc, 'Three', 10000, jsonb_build_object('due_date', today + 5));
  if pg_temp.as_user(ug, format('select jsonb_array_length(public.fin_bill(%L, %L) -> ''waits_for'')', org, pg_temp.bill(uo, org, loc, 'Only The Owner', 200000, jsonb_build_object('due_date', today + 30)))) <> '1' then v := v || ' the owner alone'; end if;
  update private.fin_bills x set voided_at = now(), void_reason = 'Test' where x.supplier_name = 'Only The Owner';
  j := pg_temp.as_user(ug, format('select public.fin_bills_to_approve(%L)', org))::jsonb;
  if (select string_agg(q ->> 'supplier_name' || ':' || (q ->> 'why'), ' ' order by o) from jsonb_array_elements(j) with ordinality e(q, o)) is distinct from 'Two:over Three:author One:yes' then v := v || ' ' || (select string_agg(q ->> 'supplier_name' || ':' || (q ->> 'why'), ' ' order by o) from jsonb_array_elements(j) with ordinality e(q, o)); end if;
  if jsonb_array_length(j -> 0 -> 'waits_for') <> 2 or j -> 2 -> 'waits_for' <> 'null' then v := v || ' waits for ' || (j -> 0 ->> 'waits_for'); end if;
  r := pg_temp.as_user(ug, format('select string_agg(q.title || ''|'' || q.link, '','') from public.action_items(%L) q where q.kind = ''bill_to_approve''', org)); if r not like '1 bill to approve|%/finance/costs/' || k then v := v || ' gm ' || r; end if;
  r := pg_temp.as_user(ua, format('select string_agg(q.title || ''|'' || q.link, '','') from public.action_items(%L) q where q.kind = ''bill_to_approve''', org)); if r not like '3 bills to approve|%/finance/costs' then v := v || ' admin ' || r; end if;
  if pg_temp.as_user(ut, format('select count(*) from public.action_items(%L) q where q.kind = ''bill_to_approve''', org)) <> '0' or pg_temp.as_user(ua, format('select count(*) from public.action_items(%L) q where q.kind = ''bill_to_approve''', org), 'aal1') <> '0' then v := v || ' somebody else'; end if;
  r := pg_temp.as_user(ug, format('select public.approvals_count(%L)', org)) || pg_temp.as_user(ua, format('select public.approvals_count(%L)', org)) || pg_temp.as_user(ua, format('select public.approvals_count(%L)', org), 'aal1') || pg_temp.as_user(ut, format('select public.approvals_count(%L)', org));
  if r <> '1300' then v := v || ' the number on the menu ' || r; end if;
  j := pg_temp.as_user(ug, format('select public.fin_bill(%L, %L)', org, b2))::jsonb;
  if (j ->> 'why', j ->> 'limit_pence', j ->> 'together_pence', j -> 'steps' -> 0 ->> 'step') is distinct from ('over', '50000', '60000', 'sent') then v := v || ' one bill ' || j; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('A13' || v); end if;

  -- A14 turned off: what waits is let go, and what was approved stays so
  v := '';
  perform pg_temp.decide(ug, org, k);
  r := pg_temp.as_user(uo, format('select public.fin_save_bill_setup(%L, ''{"approve_from": null}'')', org)); if r <> '' then v := v || ' ' || r; end if;
  if pg_temp.state(b2) <> 'not_needed' or pg_temp.state(k) <> 'approved' then v := v || ' ' || pg_temp.state(b2) || ' ' || pg_temp.state(k); end if;
  if pg_temp.state(pg_temp.bill(ut, org, loc, 'After', 10000)) <> 'not_needed' then v := v || ' a new one'; end if;
  begin
    delete from public.organisations o where o.id = org_b;
  exception when others then v := v || ' a business can''t be deleted ' || sqlerrm; end;
  if v = '' then passed := passed + 1; else fails := fails || ('A14' || v); end if;

  if cardinality(fails) > 0 then raise exception 'FINANCE BILL APPROVAL TESTS FAILED (%/14): %', passed, array_to_string(fails, ' | '); end if;
  raise exception 'FINANCE BILL APPROVAL TESTS PASSED (%/14)', passed;
end $t$;
