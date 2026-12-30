-- Taventra Hub · Finance Part 3: what a review of the daily close found (migrations 20270113100050 and 20270113100170).
-- Friday 13/11/2026 is the day of fin_days_test. Priya enters the day, Gita signs, Jack and a second person count.
-- Self-rolling-back. success → "FINANCE DAY FIXES TESTS PASSED (21/21)". Local database only.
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

  -- a whole day, counted by Jack and ready to hand in
  execute $f$
    create function pg_temp.full_day(p_enter uuid, p_count uuid, p_org uuid, p_loc uuid, p_day date, p_till uuid, p_till2 uuid, p_full jsonb) returns text language plpgsql as $b$
      declare r text;
      begin
        r := pg_temp.act(p_enter, p_org, p_loc, p_day, 'save', (p_full - 'events' || '{"reasons": [{"reason": "Tested"}]}')::text); if r like 'ERR%' then return ' save ' || r; end if;
        r := pg_temp.hand(p_count, p_org, p_till, p_day, '{"notes": {"5000": 21}, "coins_pence": 150, "card_pence": 762980}'); if r like 'ERR%' then return ' count ' || r; end if;
        r := pg_temp.hand(p_count, p_org, p_till2, p_day, '{"notes": {"5000": 21}, "coins_pence": 1850, "card_pence": 431020}'); if r like 'ERR%' then return ' count 2 ' || r; end if;
        return '';
      end $b$ $f$;
  update public.profiles p set full_name = 'Owen' where p.id = uo;
  insert into public.role_permissions (organisation_id, role_id, permission_key) values (org, r_bills, 'finance.close_day');

  -- F1 whoever handed a day in never signs it, whatever happened in between, and the copy says who that was
  v := ''; d := '2026-11-16';
  v := v || pg_temp.full_day(ubills, uc, org, loc, d, till, till2, full_day);
  r := pg_temp.act(ubills, org, loc, d, 'hand'); if r like 'ERR%' then v := v || ' hand in ' || r; end if;
  r := pg_temp.act(ug, org, loc, d, 'back', 'Look at the vouchers'); if r like 'ERR%' then v := v || ' back ' || r; end if;
  delete from public.notifications x where x.organisation_id = org; update private.fin_days y set told_on = null where y.location_id = loc;
  r := pg_temp.act(ug, org, loc, d, 'hand'); if r like 'ERR%' then v := v || ' the other hands in ' || r; end if;
  if (select count(*) from public.notifications x where x.organisation_id = org and x.recipient_id in (ug, ubills)) <> 0 or not exists (select 1 from public.notifications x where x.organisation_id = org and x.recipient_id = uo) then v := v || ' told the wrong people'; end if;
  if pg_temp.day(ubills, org, loc, d) ->> 'my_part' is distinct from 'handed_in' then v := v || ' the page says nothing'; end if;
  r := pg_temp.act(ubills, org, loc, d, 'close'); if r not like 'ERR:22023%handed in%' then v := v || ' the first one signs ' || r; end if;
  r := pg_temp.act(uo, org, loc, d, 'close'); if r <> '1' then v := v || ' sign ' || r; end if;
  j := pg_temp.day(um, org, loc, d);
  if (select string_agg(x ->> 'by', ' ' order by e.o) from jsonb_array_elements(j #> '{versions,0,hand_ins}') with ordinality e(x, o)) is distinct from 'Priya Gita' then v := v || ' the copy ' || (j ->> 'versions'); end if;
  r := pg_temp.act(um, org, loc, d, 'open', 'Vouchers again'); if r like 'ERR%' then v := v || ' open ' || r; end if;
  -- only Owen is left to sign, so somebody who already handed it in does so again
  r := pg_temp.act(uo, org, loc, d, 'hand'); if r not like 'ERR:22023%nobody else%Gita%Priya%' then v := v || ' leaves nobody ' || r; end if;
  r := pg_temp.act(ubills, org, loc, d, 'hand'); if r like 'ERR%' then v := v || ' again ' || r; end if;
  r := pg_temp.act(ug, org, loc, d, 'close'); if r not like 'ERR:22023%handed in%' then v := v || ' after reopening ' || r; end if;
  if (select string_agg(x ->> 'by', ' ' order by e.o) from jsonb_array_elements(pg_temp.day(uo, org, loc, d) -> 'hand_ins') with ordinality e(x, o)) is distinct from 'Priya Gita' then v := v || ' earlier'; end if;
  r := pg_temp.act(uo, org, loc, d, 'close'); if r <> '2' then v := v || ' sign 2 ' || r; end if;
  if pg_temp.day(um, org, loc, d) #>> '{versions,0,hand_ins,0,by}' is distinct from 'Priya' or jsonb_array_length(pg_temp.day(um, org, loc, d) #> '{versions,0,hand_ins}') is distinct from 1 then v := v || ' copy 2'; end if;
  begin update private.fin_day_hand_ins x set handed_in_at = now() where x.location_id = loc; v := v || ' a hand-in can be changed'; exception when others then if sqlstate <> '42501' then v := v || ' no hand-ins kept'; end if; end;
  if v = '' then passed := passed + 1; else fails := fails || ('F1' || v); end if;

  -- F2 a day that everybody touched is not handed in, and the words say what helps; one person may still do it all where the business chose that
  v := ''; d := '2026-11-17';
  v := v || pg_temp.full_day(ubills, uc, org, loc, d, till, till2, full_day);
  insert into private.fin_till_counts (organisation_id, location_id, till_id, day, version, notes, coins_pence, counted_pence, float_pence, card_pence, client_id, counted_by, counted_at)
  select c.organisation_id, c.location_id, c.till_id, c.day, 2 + u.n, c.notes, c.coins_pence, c.counted_pence, c.float_pence, c.card_pence, gen_random_uuid(), u.id, now()
  from private.fin_till_counts c cross join (values (1, uo), (2, ug), (3, ubills)) u(n, id) where c.till_id = till and c.day = d and c.version = 1;
  r := pg_temp.act(ubills, org, loc, d, 'hand'); if r not like 'ERR:22023%nobody else%' or r not like '%set-up%' then v := v || ' nobody left ' || r; end if;
  perform pg_temp.as_user(uo, format('select public.fin_save_close_setup(%L, %L, %L)', org, loc, '{"second_person": false}'));
  r := pg_temp.act(ubills, org, loc, d, 'hand'); if r like 'ERR%' then v := v || ' one person ' || r; end if;
  r := pg_temp.act(ubills, org, loc, d, 'close'); if r <> '1' then v := v || ' closes ' || r; end if;
  if (select z.one_person from private.fin_day_closes z where z.location_id = loc and z.day = d) is distinct from true then v := v || ' does not say one person'; end if;
  perform pg_temp.as_user(uo, format('select public.fin_save_close_setup(%L, %L, %L)', org, loc, '{"second_person": true}'));
  if v = '' then passed := passed + 1; else fails := fails || ('F2' || v); end if;

  -- F3 a day that was closed counts for the month whatever the first day to close says now, and also without daily close
  v := ''; d := '2026-11-18';
  v := v || pg_temp.full_day(ubills, uc, org, loc, d, till, till2, full_day);
  r := pg_temp.act(ubills, org, loc, d, 'hand'); r := pg_temp.act(ug, org, loc, d, 'close'); if r <> '1' then v := v || ' close ' || r; end if;
  n := private.fin_not_banked(org, loc);
  foreach k in array array['{"from_day": "2026-12-10"}', '{"from_day": null}'] loop
    perform pg_temp.as_user(uo, format('select public.fin_save_close_setup(%L, %L, %L)', org, loc, k));
    insert into public.sales_records (organisation_id, location_id, day, stream, source, net_pence) values (org, loc, d, 'other', 'square', 500);
    if (select d = any (x.changed) from private.fin_days_left(org, loc, d) x) is distinct from true then v := v || ' a changed day ' || k; end if;
    delete from public.sales_records s where s.organisation_id = org and s.source = 'square';
    j := pg_temp.as_user(ug, format('select public.fin_close_left(%L, %L)', org, d))::jsonb; if not j @> jsonb_build_array(jsonb_build_object('id', loc)) then v := v || ' to do ' || k; end if;
    r := pg_temp.act(um, org, loc, d, 'open', 'Look again'); if r like 'ERR%' then v := v || ' open ' || r; end if;
    if (select x.open from private.fin_days_left(org, loc, d) x) is distinct from array[d] then v := v || ' an open day ' || k || coalesce((select x.open from private.fin_days_left(org, loc, d) x)::text, 'none'); end if;
    j := pg_temp.as_user(ug, format('select public.fin_close_month(%L, %L, %L)', org, loc, d))::jsonb;
    if (select string_agg(e ->> 'day' || (e ->> 'status'), ' ') from jsonb_array_elements(j -> 'days') e) is distinct from '2026-11-16closed 2026-11-17closed 2026-11-18reopened' then v := v || ' the month ' || (j ->> 'days'); end if;
    if (j ->> 'not_banked_pence')::int <> n then v := v || ' banked more than counted ' || (j ->> 'not_banked_pence'); end if;
    if (pg_temp.day(ubills, org, loc, d) ->> 'closes')::boolean is distinct from true then v := v || ' the page'; end if;
    j := pg_temp.as_user(uc, format('select public.fin_my_tills(%L, %L)', org, d), 'aal1')::jsonb; if jsonb_array_length(j -> 'properties') <> 1 then v := v || ' nothing to count'; end if;
    r := pg_temp.hand(uc, org, till, d, '{"notes": {"5000": 21}, "coins_pence": 150, "card_pence": 762980}'); if r like 'ERR%' then v := v || ' count ' || r; end if;
    r := pg_temp.act(ubills, org, loc, d, 'hand'); if r like 'ERR%' then v := v || ' hand in ' || k || r; end if;
    r := pg_temp.act(ug, org, loc, d, 'close'); if r like 'ERR%' then v := v || ' sign ' || k || r; end if;
  end loop;
  r := pg_temp.act(ubills, org, loc, '2026-11-19', 'save', '{"other": []}'); if r not like 'ERR:22023%does not close%' then v := v || ' a new day ' || r; end if;
  perform pg_temp.as_user(uo, format('select public.fin_save_close_setup(%L, %L, %L)', org, loc, '{"from_day": "2026-03-01"}'));
  if v = '' then passed := passed + 1; else fails := fails || ('F3' || v); end if;

  -- F4 what became a bill belongs to the day: a recount adds only its own, and the counter is told how many without another person's words or amounts
  v := ''; d := '2026-11-20'; k := '{"supplier_name": "Corner shop", "line": "stock_food", "area": "food_drink", "net_pence": 4500, "vat_pence": 0}';
  r := pg_temp.hand(uc, org, till2, d, '{"notes": {"5000": 1}, "coins_pence": 0, "paid_out": [{"what": "Milk", "pence": 4500}, {"what": "Stamps", "pence": 900}]}');
  select o.id into out_id from private.fin_paid_out o where o.organisation_id = org and o.what = 'Milk';
  r := pg_temp.as_user(uo, format('select public.fin_bill_paid_out(%L, %L, %L)', org, out_id, k)); if r like 'ERR%' then v := v || ' bill ' || r; else bill := r::uuid; end if;
  j := pg_temp.as_user(uc, format('select public.fin_my_tills(%L, %L)', org, d), 'aal1')::jsonb #> '{properties,0,tills,1}';
  if (j ->> 'billed')::int is distinct from 1 or j #> '{mine,paid_out}' is distinct from '[{"what": "Stamps", "pence": 900}]'::jsonb then v := v || ' own form ' || j::text; end if;
  j := pg_temp.as_user(uc2, format('select public.fin_my_tills(%L, %L)', org, d), 'aal1')::jsonb #> '{properties,0,tills,1}';
  if (j ->> 'billed')::int is distinct from 1 or j::text ~ 'Milk|4500|Stamps|Jack' then v := v || ' the other form ' || j::text; end if;
  r := pg_temp.hand(uc2, org, till2, d, '{"notes": {"5000": 1}, "coins_pence": 0, "paid_out": [{"what": "Milk and lemons", "pence": 4500}]}'); if r not like 'ERR:22023%made into a bill%' then v := v || ' not told ' || r; end if;
  r := pg_temp.hand(uc2, org, till2, d, '{"notes": {"5000": 1}, "coins_pence": 0, "billed": 1, "paid_out": [{"what": "Lemons", "pence": 300}]}'); if r like 'ERR%' then v := v || ' recount ' || r; end if;
  j := pg_temp.day(uo, org, loc, d); if (j #>> '{figures,totals,paid_out}')::int <> 4800 then v := v || ' total ' || (j #>> '{figures,totals,paid_out}'); end if;
  j := pg_temp.as_user(uc2, format('select public.fin_my_tills(%L, %L)', org, d), 'aal1')::jsonb #> '{properties,0,tills,1}';
  if (j ->> 'billed')::int is distinct from 1 or j #> '{mine,paid_out}' is distinct from '[{"what": "Lemons", "pence": 300}]'::jsonb then v := v || ' the second counter ' || j::text; end if;
  r := pg_temp.hand(uc, org, till2, d, '{"notes": {"5000": 1}, "coins_pence": 0}'); if r like 'ERR%' then v := v || ' third ' || r; end if;
  j := pg_temp.day(uo, org, loc, d); if (j #>> '{figures,totals,paid_out}')::int <> 4500 then v := v || ' third total ' || (j #>> '{figures,totals,paid_out}'); end if;
  -- the bill is voided: the money left the till all the same, until somebody counts again and lists it
  update private.fin_bills b set voided_at = now(), voided_by = uo, void_reason = 'Wrong shop' where b.id = bill;
  j := pg_temp.day(uo, org, loc, d); if (j #>> '{figures,totals,paid_out}')::int <> 4500 then v := v || ' voided ' || (j #>> '{figures,totals,paid_out}'); end if;
  j := pg_temp.as_user(uc, format('select public.fin_my_tills(%L, %L)', org, d), 'aal1')::jsonb #> '{properties,0,tills,1}'; if (j ->> 'billed')::int is distinct from 0 then v := v || ' still told ' || j::text; end if;
  r := pg_temp.hand(uc, org, till2, d, '{"notes": {"5000": 1}, "coins_pence": 0, "billed": 0, "paid_out": [{"what": "Milk", "pence": 4400}]}');
  j := pg_temp.day(uo, org, loc, d); if (j #>> '{figures,totals,paid_out}')::int <> 4400 then v := v || ' corrected ' || (j #>> '{figures,totals,paid_out}'); end if;
  if v = '' then passed := passed + 1; else fails := fails || ('F4' || v); end if;

  -- F5 a till put away is still counted for the days before, or somebody says why it was not used; later days do not ask for it
  v := ''; d := '2026-11-23';
  update private.fin_tills t set archived_at = '2026-11-25 12:00+00' where t.id = till2;
  j := pg_temp.as_user(uc, format('select public.fin_my_tills(%L, %L)', org, d), 'aal1')::jsonb; if jsonb_array_length(j #> '{properties,0,tills}') <> 2 then v := v || ' not listed'; end if;
  j := pg_temp.as_user(uc, format('select public.fin_my_tills(%L, %L)', org, '2026-11-25'), 'aal1')::jsonb; if jsonb_array_length(j #> '{properties,0,tills}') <> 1 then v := v || ' listed later'; end if;
  v := v || pg_temp.full_day(ubills, uc, org, loc, d, till, till2, full_day);
  r := pg_temp.act(ubills, org, loc, d, 'hand'); if r like 'ERR%' then v := v || ' counted ' || r; end if;
  r := pg_temp.hand(uc, org, till2, '2026-11-25', '{"notes": {}, "coins_pence": 0}'); if r not like 'ERR:22023%not used any more%' then v := v || ' counted later ' || r; end if;
  if pg_temp.day(ubills, org, loc, '2026-11-25')::text ~ 'Bar till' then v := v || ' asked later'; end if;
  d := '2026-11-24';
  r := pg_temp.act(ubills, org, loc, d, 'save', jsonb_build_object('not_used', jsonb_build_array(jsonb_build_object('till_id', till2, 'reason', ' ')))::text); if r not like 'ERR:22023%' then v := v || ' no words ' || r; end if;
  r := pg_temp.act(ubills, org, loc, d, 'save', jsonb_build_object('not_used', jsonb_build_array(jsonb_build_object('till_id', till, 'reason', 'Quiet night')))::text); if r not like 'ERR:22023%put away%' then v := v || ' a till in use ' || r; end if;
  r := pg_temp.act(ubills, org, loc, d, 'save', jsonb_build_object('not_used', jsonb_build_array(jsonb_build_object('till_id', till2, 'reason', 'The bar was shut')))::text); if r like 'ERR%' then v := v || ' not used ' || r; end if;
  r := pg_temp.act(ubills, org, loc, d, 'save', jsonb_build_object('sales', '{"food_drink": {"net_pence": 70000, "vat_pence": 14000}, "rooms": {"net_pence": 0}, "spa": {"net_pence": 0}, "other": {"net_pence": 0}}'::jsonb,
    'payments', jsonb_build_array(jsonb_build_object('kind', 'cash', 'till_id', till, 'pence', 84000), '{"kind": "voucher", "pence": 0}'::jsonb, '{"kind": "guest_account", "pence": 0}'::jsonb), 'reasons', '[{"reason": "Tested"}]'::jsonb)::text); if r like 'ERR%' then v := v || ' save ' || r; end if;
  r := pg_temp.hand(uc, org, till, d, '{"notes": {"5000": 20}, "coins_pence": 4000}');
  r := pg_temp.act(ubills, org, loc, d, 'hand'); if r like 'ERR%' then v := v || ' hand in ' || r; end if;
  r := pg_temp.act(ug, org, loc, d, 'close'); if r <> '1' then v := v || ' sign ' || r; end if;
  j := pg_temp.day(um, org, loc, d) -> 'figures'; if j #>> '{tills,1,not_used}' is distinct from 'The bar was shut' or (j #>> '{tills,1,used}')::boolean is distinct from false or j #>> '{totals,to_bank}' <> '84000' then v := v || ' the copy ' || j::text; end if;
  -- a count that comes in after all is what counts
  r := pg_temp.act(um, org, loc, d, 'open', 'The bar was open'); r := pg_temp.hand(uc, org, till2, d, '{"notes": {}, "coins_pence": 5000}');
  j := pg_temp.day(um, org, loc, d) -> 'figures'; if j #>> '{tills,1,not_used}' is not null or (j #>> '{tills,1,used}')::boolean is distinct from true then v := v || ' counted after all ' || (j #>> '{tills,1}'); end if;
  r := pg_temp.act(ubills, org, loc, d, 'save', jsonb_build_object('not_used', jsonb_build_array(jsonb_build_object('till_id', till2, 'reason', 'The bar was shut')))::text); if r not like 'ERR:22023%counted%' then v := v || ' says not used of a counted till ' || r; end if;
  update private.fin_tills t set archived_at = null where t.id = till2;
  if v = '' then passed := passed + 1; else fails := fails || ('F5' || v); end if;

  -- F6 what was paid out of a till before payments were recorded is a paid bill too; an ordinary bill of that time still has to be marked first
  v := ''; d := '2026-11-26';
  perform pg_temp.as_user(uo, format('select public.fin_save_settings(%L, %L)', org, '{"payments_from": "2026-12-01"}'));
  r := pg_temp.hand(uc, org, till2, d, '{"notes": {"5000": 1}, "coins_pence": 0, "paid_out": [{"what": "Flour", "pence": 4500}]}');
  select o.id into out_id from private.fin_paid_out o where o.organisation_id = org and o.what = 'Flour';
  r := pg_temp.as_user(uo, format('select public.fin_bill_paid_out(%L, %L, %L)', org, out_id, k)); if r like 'ERR%' then v := v || ' bill ' || r; else bill := r::uuid; end if;
  if (select x.state || x.paid from private.fin_bills b cross join lateral private.fin_bill_state(b, '2026-12-01', '2026-12-27') x where b.id = bill) is distinct from 'paid4500' then v := v || ' not paid'; end if;
  r := pg_temp.as_user(uo, format('select public.fin_save_bill(%L, %L)', org, k::jsonb || jsonb_build_object('location_id', loc, 'bill_date', d, 'same_ok', true))); if r like 'ERR%' then v := v || ' ordinary ' || r; else bill := r::uuid; end if;
  r := pg_temp.as_user(uo, format('select public.fin_pay_bills(%L, %L, %L, null, %L)', org, d, 'cash', jsonb_build_array(jsonb_build_object('bill_id', bill, 'amount_pence', 4500, 'seen', (select b.updated_at::text from private.fin_bills b where b.id = bill))))); if r not like 'ERR:22023%before payments%' then v := v || ' pays an ordinary one ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('F6' || v); end if;

  -- F7 a page opened before Takings changed a sale never puts the old amount back
  v := ''; d := '2026-11-27';
  r := pg_temp.act(ubills, org, loc, d, 'save', '{"sales": {"rooms": {"net_pence": 9000, "was_pence": null}}}'); if r like 'ERR%' then v := v || ' first ' || r; end if;
  update public.sales_records s set net_pence = 10000 where s.organisation_id = org and s.day = d and s.stream = 'rooms';
  r := pg_temp.act(ubills, org, loc, d, 'save', '{"sales": {"rooms": {"net_pence": 9000, "was_pence": 9000, "vat_pence": 1800}}}'); if r not like 'ERR:22023%after you opened it%' then v := v || ' old page ' || r; end if;
  r := pg_temp.act(ubills, org, loc, d, 'save', '{"sales": {"rooms": {"net_pence": 9000}}}'); if r not like 'ERR:22023%after you opened it%' then v := v || ' says nothing ' || r; end if;
  if (select s.net_pence from public.sales_records s where s.organisation_id = org and s.day = d and s.stream = 'rooms') <> 10000 then v := v || ' put back'; end if;
  r := pg_temp.act(ubills, org, loc, d, 'save', '{"sales": {"rooms": {"net_pence": 9500, "was_pence": 10000, "vat_pence": 1900}}}'); if r like 'ERR%' then v := v || ' new page ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('F7' || v); end if;

  -- F8 phones with a wrong clock: a count is ordered by how long ago it was made, and a time ahead is now
  v := ''; d := private.fin_trading_day(now(), '05:00');
  r := pg_temp.hand(uc, org, till, d, jsonb_build_object('notes', '{"5000": 1}'::jsonb, 'coins_pence', 0, 'counted_at', now() + interval '3 hours')); if r like 'ERR%' then v := v || ' a fast clock ' || r; end if;
  if (select c.counted_at > clock_timestamp() from private.fin_till_counts c where c.till_id = till and c.day = d) then v := v || ' ahead of now'; end if;
  r := pg_temp.hand(uc2, org, till, d, jsonb_build_object('notes', '{"5000": 2}'::jsonb, 'coins_pence', 0)); if r like 'ERR%' then v := v || ' a colleague after it ' || r; end if;
  -- a slow phone counts now: its clock says an hour ago, and so does its sending
  r := pg_temp.hand(uc, org, till, d, jsonb_build_object('notes', '{"5000": 3}'::jsonb, 'coins_pence', 0, 'counted_at', now() - interval '1 hour', 'sent_at', now() - interval '1 hour')); if r like 'ERR%' then v := v || ' a slow clock ' || r; end if;
  -- a fast phone that counted two hours ago is older, whatever its clock says
  r := pg_temp.hand(uc2, org, till, d, jsonb_build_object('notes', '{"5000": 4}'::jsonb, 'coins_pence', 0, 'counted_at', now() + interval '1 hour', 'sent_at', now() + interval '3 hours')); if r not like 'ERR:22023%counted again%' then v := v || ' an old count ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('F8' || v); end if;

  -- F9 a day in a closed month is not to sign
  v := ''; d := '2026-11-23';
  if not pg_temp.as_user(uo, format('select public.fin_close_left(%L, %L)', org, d))::jsonb @> jsonb_build_array(jsonb_build_object('to_sign', jsonb_build_array(jsonb_build_object('day', d)))) then v := v || ' not to sign'; end if;
  insert into private.fin_months (organisation_id, location_id, month, version, status, rows, closed_by) values (org, loc, '2026-11-01', 1, 'locked', '[]', uo);
  j := pg_temp.as_user(uo, format('select public.fin_close_left(%L, %L)', org, d))::jsonb; if j #> '{0,to_sign}' <> '[]' then v := v || ' still to sign ' || (j #>> '{0,to_sign}'); end if;
  delete from private.fin_months m where m.organisation_id = org;
  if v = '' then passed := passed + 1; else fails := fails || ('F9' || v); end if;

  -- F10 a card slip below zero, when more was refunded than sold
  v := ''; d := '2026-11-28';
  r := pg_temp.hand(uc, org, till, d, '{"notes": {}, "coins_pence": 20000, "card_pence": -1250}'); if r like 'ERR%' then v := v || ' refunds ' || r; end if;
  if pg_temp.day(uo, org, loc, d) #>> '{figures,tills,0,card_pence}' is distinct from '-1250' then v := v || ' reads'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('F10' || v); end if;

  -- F11 a day with an amount for a way to pay that was switched off since can still be saved, and a new day cannot use it
  v := '';
  r := pg_temp.act(ubills, org, loc, d, 'save', '{"payments": [{"kind": "voucher", "pence": 9000}]}'); if r like 'ERR%' then v := v || ' before ' || r; end if;
  perform pg_temp.as_user(uo, format('select public.fin_save_close_setup(%L, %L, %L)', org, loc, '{"pay_types": ["guest_account"]}'));
  r := pg_temp.act(ubills, org, loc, d, 'save', '{"payments": [{"kind": "voucher", "pence": 9100}, {"kind": "guest_account", "pence": 0}]}'); if r like 'ERR%' then v := v || ' the same form ' || r; end if;
  r := pg_temp.act(ubills, org, loc, '2026-11-29', 'save', '{"payments": [{"kind": "voucher", "pence": 1}]}'); if r not like 'ERR:22023%' then v := v || ' a new day ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('F11' || v); end if;

  -- F12 no count at a property that is not used any more
  v := '';
  update public.locations l set archived_at = now() where l.id = loc;
  r := pg_temp.hand(uc, org, till, '2026-11-29', '{"notes": {}, "coins_pence": 0}'); if r not like 'ERR:22023%property is not used%' then v := v || ' archived ' || r; end if;
  update public.locations l set archived_at = null where l.id = loc;
  if v = '' then passed := passed + 1; else fails := fails || ('F12' || v); end if;

  -- F13 Takings takes the day before any row, like the day itself, so that the two never wait for each other
  v := '';
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source) values (org, 'module', 'rota', 'manual'); insert into public.organisation_modules (organisation_id, module_key) values (org, 'rota');
  r := pg_temp.as_user(uo, format('select public.takings_save(%L, %L, %L, %L, null, null, null)', org, loc, '2026-11-30', 'other')); if r like 'ERR%' then v := v || ' empty ' || r; end if;
  if not exists (select 1 from pg_locks l where l.locktype = 'advisory' and l.pid = pg_backend_pid()
                 and (l.classid::bigint << 32 | l.objid::bigint) = hashtextextended('finance day:' || loc::text || '2026-11-30', 0)) then v := v || ' the day is not taken first'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('F13' || v); end if;

  -- F14 what went to the bank is taken away and added again, never written over
  v := '';
  bill := pg_temp.as_user(ubills, format('select public.fin_save_banking(%L, %L, null, %L, 100000, null)', org, loc, '2026-11-17'))::uuid;
  r := pg_temp.as_user(ubills, format('select public.fin_save_banking(%L, %L, %L, %L, 90000, null)', org, loc, bill, '2026-11-17')); if r not like 'ERR:22023%Take it away%' then v := v || ' written over ' || r; end if;
  if (select b.pence from private.fin_bankings b where b.id = bill) <> 100000 then v := v || ' the amount'; end if;
  r := pg_temp.as_user(uo, 'select count(*) from private.fin_day_hand_ins'); if r not like 'ERR:42501%' then v := v || ' reads hand-ins'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('F14' || v); end if;

  -- F15 a refusal gives no sales to somebody who enters the day and may not see the figures
  v := ''; d := '2026-11-30'; insert into public.roles (organisation_id, key, name) values (org, 'fin_enter_' || sfx, 'Enters only') returning id into bill;
  insert into public.role_permissions (organisation_id, role_id, permission_key) select org, bill, x from unnest(array['finance.bills', 'locations.access_all']) x;
  update public.memberships m set role_id = bill where m.organisation_id = org and m.user_id = uc2;
  r := pg_temp.act(ubills, org, loc, d, 'save', '{"sales": {"food_drink": {"net_pence": 625000, "vat_pence": 125000}}}'); if r like 'ERR%' then v := v || ' sales ' || r; end if;
  r := pg_temp.as_user(uc2, format('select public.fin_save_day(%L, %L, %L, %L, %L)', org, loc, d, '{"sales": {"food_drink": {"vat_pence": 125000, "food_pence": 1, "drink_pence": 1}}}', (select y.revision from private.fin_days y where y.location_id = loc and y.day = d)));
  if r not like 'ERR:22023:Food and drink%' or r ~ '6,250|625000|£' then v := v || ' the amount ' || r; end if;
  r := pg_temp.act(ubills, org, loc, d, 'save', '{"sales": {"food_drink": {"net_pence": 625000, "was_pence": 625000, "vat_pence": 125000, "food_pence": 1, "drink_pence": 1}}}'); if r not like 'ERR:22023:%£6,250.00%' then v := v || ' the others ' || r; end if;
  update public.memberships m set role_id = r_count where m.organisation_id = org and m.user_id = uc2;
  if v = '' then passed := passed + 1; else fails := fails || ('F15' || v); end if;

  -- F16 people's pay is not billed from the till, and what the counter wrote about pay is only for people who may see pay
  v := ''; d := '2026-11-30'; r := pg_temp.hand(uc, org, till2, d, '{"notes": {"5000": 1}, "coins_pence": 0, "paid_out": [{"what": "Ana, kitchen shift", "pence": 6000}, {"what": "Temp agency", "pence": 7000}]}'); if r like 'ERR%' then v := v || r; end if;
  select o.id into out_id from private.fin_paid_out o where o.organisation_id = org and o.what like 'Ana%';
  foreach k in array array['wages', 'employer_costs'] loop
    r := pg_temp.as_user(uo, format('select public.fin_bill_paid_out(%L, %L, %L)', org, out_id, jsonb_build_object('supplier_name', 'Ana', 'line', k, 'area', 'food_drink', 'net_pence', 6000, 'people', 1))); if r not like 'ERR:22023:%pay%' then v := v || ' ' || k || ' ' || r; end if;
  end loop;
  update private.fin_paid_out o set bill_id = null where o.id = out_id;
  r := pg_temp.as_user(uo, format('select public.fin_bill_paid_out(%L, %L, %L)', org, out_id, '{"supplier_name": "Ana", "line": "stock_food", "area": "food_drink", "net_pence": 6000}'));
  if r like 'ERR%' then v := v || ' an ordinary bill ' || r; else update private.fin_bills b set line = 'wages', people = 1 where b.id = r::uuid; end if;   -- as when somebody changes the bill later on
  j := pg_temp.day(ubills, org, loc, d) #> '{figures,tills}'; if j::text ~ 'Ana' or j::text !~ 'Temp agency' or not j @> '[{"paid_out": [{"what": null, "pence": 6000, "pay": true}]}]' then v := v || ' words of pay ' || (j #>> '{1,paid_out}'); end if;
  if pg_temp.day(uo, org, loc, d)::text !~ 'Ana, kitchen shift' then v := v || ' the owner'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('F16' || v); end if;

  -- F21 the wage bill is voided: it was still pay. Not when the till is counted again either, and a person who can't see pay makes no other bill of it to read the words
  v := ''; delete from private.fin_bill_payments x where x.bill_id = (select o.bill_id from private.fin_paid_out o where o.id = out_id);
  update private.fin_bills b set voided_at = now(), void_reason = 'Typed twice' where b.id = (select o.bill_id from private.fin_paid_out o where o.id = out_id);
  j := pg_temp.day(ubills, org, loc, d) #> '{figures,tills}'; if j::text ~ 'Ana' or not j @> '[{"paid_out": [{"what": null, "bill_id": null, "pence": 6000, "pay": true}]}]' then v := v || ' words of pay ' || (j #>> '{1,paid_out}'); end if;
  j := pg_temp.day(uo, org, loc, d) #> '{figures,tills}'; if not j @> '[{"paid_out": [{"what": "Ana, kitchen shift", "bill_id": null}]}]' then v := v || ' the owner ' || (j #>> '{1,paid_out}'); end if;
  r := pg_temp.as_user(ubills, format('select public.fin_bill_paid_out(%L, %L, %L)', org, out_id, '{"supplier_name": "Something", "line": "stock_food", "area": "food_drink", "net_pence": 6000}')); if r not like 'ERR:22023:%pay%' or r ~ 'Ana' then v := v || ' another bill ' || r; end if;
  r := pg_temp.hand(uc, org, till2, d, '{"notes": {"5000": 1}, "coins_pence": 0, "paid_out": [{"what": "ana, kitchen shift", "pence": 6500}, {"what": "Temp agency", "pence": 7000}]}'); if r like 'ERR%' then v := v || r; end if;
  j := pg_temp.day(ubills, org, loc, d) #> '{figures,tills}'; if j::text ~* 'ana,' or j::text !~ 'Temp agency' or not j @> '[{"paid_out": [{"what": null, "pence": 6500, "pay": true}]}]' then v := v || ' counted again ' || (j #>> '{1,paid_out}'); end if;
  delete from private.fin_paid_out o where o.organisation_id = org and (o.what ilike 'Ana, kitchen shift' or o.what = 'Temp agency');
  if v = '' then passed := passed + 1; else fails := fails || ('F21' || v); end if;

  -- F17 the settings that decide who checks whom: the audit has what they were and are, for those that changed
  v := ''; perform pg_temp.as_user(uo, format('select public.fin_save_close_setup(%L, %L, %L)', org, loc, '{"second_person": true, "hide_report": true, "reason_over_pence": 500, "count_window_days": 2}'));
  delete from public.audit_logs a where a.organisation_id = org and a.entity_type = 'fin_close_settings';
  r := pg_temp.as_user(uo, format('select public.fin_save_close_setup(%L, %L, %L)', org, loc, '{"second_person": false, "hide_report": true, "reason_over_pence": 900, "count_window_days": 3}')); if r <> '' then v := v || r; end if;
  select a.changes into j from public.audit_logs a where a.organisation_id = org and a.entity_type = 'fin_close_settings';
  if j is distinct from '{"fields": ["count_window_days", "hide_report", "reason_over_pence", "second_person"], "second_person": {"old": true, "new": false}, "reason_over_pence": {"old": 500, "new": 900}}' then v := v || ' ' || coalesce(j::text, 'none'); end if;
  perform pg_temp.as_user(uo, format('select public.fin_save_close_setup(%L, %L, %L)', org, loc, '{"second_person": true, "hide_report": false}'));
  if not exists (select 1 from public.audit_logs a where a.organisation_id = org and a.changes @> '{"second_person": {"old": false, "new": true}, "hide_report": {"old": true, "new": false}}') then v := v || ' the second'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('F17' || v); end if;

  -- F18 a day that is handed in or signed, or a day of a closed month, can't be said to be shut, nor open again
  v := '';
  foreach d in array array['2026-11-16', '2026-11-23']::date[] loop
    k := (select y.status from private.fin_days y where y.location_id = loc and y.day = d); if k is distinct from (case when d = '2026-11-16' then 'closed' else 'handed_in' end) then v := v || ' ' || d || ' is ' || coalesce(k, 'none'); end if;
    r := pg_temp.as_user(uo, format('select public.fin_set_closed_day(%L, %L, %L, %L)', org, loc, d, 'Stocktake')); if r not like 'ERR:22023:%' or exists (select 1 from private.fin_closed_days x where x.location_id = loc and x.day = d) then v := v || ' ' || d || ' ' || r; end if;
  end loop;
  r := pg_temp.as_user(uo, format('select public.fin_set_closed_day(%L, %L, %L, %L)', org, loc, '2026-11-05', 'Stocktake')); if r <> '' then v := v || ' an ordinary day ' || r; end if;
  if not exists (select 1 from public.audit_logs a where a.organisation_id = org and a.entity_type = 'fin_closed_days' and a.changes ->> 'day' = '2026-11-05') then v := v || ' audit'; end if;
  insert into private.fin_months (organisation_id, location_id, month, version, status, rows, closed_by) values (org, loc, '2026-11-01', 1, 'locked', '[]', uo);
  foreach k in array array['Flood', null] loop
    r := pg_temp.as_user(uo, format('select public.fin_set_closed_day(%L, %L, %L, %L)', org, loc, '2026-11-05', k)); if r not like 'ERR:22023:%Reopen the month first%' then v := v || ' closed month ' || r; end if;
  end loop;
  if (select x.reason from private.fin_closed_days x where x.location_id = loc and x.day = '2026-11-05') is distinct from 'Stocktake' then v := v || ' it changed'; end if;
  r := pg_temp.as_user(uo, format('select public.fin_set_closed_day(%L, %L, %L, %L)', org, loc, '2026-12-05', 'Stocktake')); if r <> '' then v := v || ' the next month ' || r; end if;
  delete from private.fin_months m where m.organisation_id = org;
  r := pg_temp.as_user(uo, format('select public.fin_set_closed_day(%L, %L, %L, null)', org, loc, '2026-11-05')); if r <> '' then v := v || ' open again ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('F18' || v); end if;

  -- F19 who can sign follows the same rule as opening Finance: somebody whose departments have it off is not counted (Finance is not switched by department today)
  v := ''; insert into public.departments (organisation_id, location_id, name, colour) values (org, loc2, 'Bar', 'blue') returning id into inv;
  insert into public.department_modules (organisation_id, department_id, module_key) values (org, inv, 'events');
  insert into public.role_permissions (organisation_id, role_id, permission_key) values (org, r_manage, 'finance.close_day');
  insert into public.employee_assignments (organisation_id, membership_id, location_id, department_id) select org, m.id, loc2, inv from public.memberships m where m.organisation_id = org and m.user_id = um;
  if um not in (select private.fin_sign_people(org, loc)) then v := v || ' not at first'; end if;
  update public.modules x set department_scoped = true where x.key = 'finance'; update public.locations l set archived_at = now() where l.id = loc;
  if private.person_module_ok(org, um, 'finance') then v := v || ' it is on'; end if;
  if um in (select private.fin_sign_people(org, loc)) then v := v || ' counted with Finance off'; end if;
  if uo not in (select private.fin_sign_people(org, loc)) then v := v || ' the owner'; end if;
  update public.modules x set department_scoped = false where x.key = 'finance'; update public.locations l set archived_at = null where l.id = loc;
  if v = '' then passed := passed + 1; else fails := fails || ('F19' || v); end if;

  -- F20 what the daily close took in a month: event deposits that a day counts are in it, and a property that is not used any more keeps its past
  v := ''; insert into public.ev_invoice_payments (organisation_id, invoice_id, amount_pence, paid_on, method) select org, i.id, 5000, '2026-11-26', 'card' from public.ev_invoices i where i.organisation_id = org returning id into cn;
  r := pg_temp.act(ubills, org, loc, '2026-11-26', 'save', jsonb_build_object('other', '[{"kind": "tips", "pence": 700}, {"kind": "deposits", "pence": 300}]'::jsonb, 'events', jsonb_build_array(cn))::text); if r like 'ERR%' then v := v || ' save ' || r; end if;
  k := format('select public.fin_money_held(%L, null, %L) -> %L', org, '2026-11-01', 'days'); full_day := pg_temp.as_user(uo, k)::jsonb;
  if (full_day ->> 'deposits')::int is distinct from 5300 or (full_day ->> 'tips')::int is null then v := v || ' deposits ' || coalesce(full_day::text, 'null'); end if;
  r := format('select public.fin_money_held(%L, %L, %L) -> %L', org, loc, '2026-11-01', 'days'); if pg_temp.as_user(uo, r)::jsonb is distinct from full_day then v := v || ' the property'; end if;
  update public.locations l set archived_at = now() where l.id = loc;
  if pg_temp.as_user(uo, k)::jsonb is distinct from full_day then v := v || ' the business after archiving'; end if;
  foreach inv in array array[uo, ug] loop if pg_temp.as_user(inv, r)::jsonb is distinct from full_day then v := v || ' the property after archiving'; end if; end loop;
  update public.locations l set archived_at = null where l.id = loc;
  -- taken back in Events: it is not there any more
  update public.ev_invoice_payments x set reversed_at = now(), reversed_reason = 'Typed twice' where x.id = cn;
  if (pg_temp.as_user(uo, k)::jsonb ->> 'deposits')::int is distinct from 300 then v := v || ' taken back'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('F20' || v); end if;

  if cardinality(fails) = 0 and passed = 21 then raise exception 'FINANCE DAY FIXES TESTS PASSED (21/21)';
  else raise exception 'FINANCE DAY FIXES TESTS FAILED (%/21): %', passed, array_to_string(fails, E'\n | '); end if;
end $t$;
