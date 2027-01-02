-- Taventra Hub · Finance Part 5: "The same month in a practice Xero" of docs/FINANCE_EXAMPLE_MONTH.md.
-- The amounts here were worked out by hand in that document first. If this suite fails, find out which of the two is wrong: never copy an amount from the code into the document.
-- The margins of the page itself: src/modules/finance/example-xero.test.ts.
-- LOCAL HARNESS AND CI ONLY: it sets the day and turns the switches on (rolled back); never run it on live.
-- Self-rolling-back. success → "FINANCE EXAMPLE XERO TESTS PASSED (7/7)".
do $t$
declare
  sfx text := substr(md5(random()::text), 1, 8);
  uo uuid := gen_random_uuid(); o uuid; house uuid; kitchen uuid; co uuid; k uuid; l uuid; b uuid; r text; v text; j jsonb; m jsonb; x record; rows jsonb; there jsonb;
  nov constant date := '2026-11-01'; passed int := 0; fails text[] := '{}';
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
    create function pg_temp.svc(p_sql text) returns text language plpgsql as $b$
    declare o text := pg_temp.r(null, p_sql, 'service_role'); begin if o like 'ERR%' then raise exception '% in %', o, p_sql; end if; return o; end $b$;
    create function pg_temp.must(p_user uuid, p_sql text) returns text language plpgsql as $b$
    declare o text := pg_temp.r(p_user, p_sql); begin if o like 'ERR%' then raise exception '% in %', o, p_sql; end if; return o; end $b$;
    -- pounds as they stand in the document
    create function pg_temp.p(p text) returns bigint language sql as $b$ select (replace(replace(p, ',', ''), '−', '-')::numeric * 100)::bigint $b$;
    -- "sales ebitda net" of one place or all, in pence, from what the page reads
    create function pg_temp.pl(p_user uuid, p_org uuid, p_loc uuid) returns text language sql as $b$
      select pg_temp.r(p_user, format($q$select concat_ws(' ', sum(z.pence) filter (where z.line like 'sales%%'), sum(z.pence) filter (where z.s not in ('below', 'unmatched')), sum(z.pence))
        from (select x.line, l.section as s, case when x.line like 'sales%%' or x.line in ('interest_received', 'asset_sales') then 1 else -1 end * x.amount_pence as pence from public.fin_profit_and_loss(%L, %L, '2026-11-01', '2026-11-30') x join lateral (values
          (case when x.line in ('depreciation', 'amortisation', 'asset_sales', 'interest_paid', 'interest_received', 'tax') then 'below' when x.line = 'accounts_not_matched' then 'unmatched' else 'in' end)) l(section) on true) z$q$, p_org, p_loc)) $b$;
    create function pg_temp.at(p_link uuid, p_on date, p_rows jsonb) returns text language plpgsql as $b$
    begin
      perform set_config('test.today', p_on::text, true);
      update private.fin_links z set read_worker = 'r', reading_until = now() + interval '5 minutes' where z.id = p_link;
      return pg_temp.svc(format('select public.fin_link_save_sent(%L, ''r'', %L, now())', p_link, p_rows));
    end $b$;
    create function pg_temp.owed(p_user uuid, p_org uuid, p_bill uuid) returns text language sql as $b$
      select pg_temp.r(p_user, format('select coalesce((select b.left_pence from public.fin_bills(%L, null, null, null, ''owed'') b where b.id = %L), 0)', p_org, p_bill)) $b$;
    create function pg_temp.cash(p_user uuid, p_org uuid, p_co uuid) returns text language plpgsql as $b$
    declare j jsonb := pg_temp.must(p_user, format('select public.fin_cash_flow(%L, %L)', p_org, p_co))::jsonb;
    begin return (select coalesce(string_agg(to_char((m ->> 'due_on')::date, 'DD/MM') || ' ' || (m ->> 'pence'), ', '), 'none') from jsonb_array_elements(j -> 'moves') m where m ->> 'source_kind' = 'bill' and m ->> 'due_on' >= '2026-12-01'); end $b$;
  $f$;
  create or replace function private.org_today(org uuid) returns date language sql stable security definer set search_path = '' as $b$ select coalesce(nullif(current_setting('test.today', true), '')::date, current_date) $b$;
  perform set_config('test.today', '2026-12-01', true);
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at) values (uo, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'fx-' || sfx || '@example.test', now(), now(), now());
  insert into public.access_grants (email) values ('fx-' || sfx || '@example.test') on conflict do nothing;
  o := pg_temp.must(uo, format('select id from public.create_organisation(''Fernhill Hotels'', %L, ''{hotel}'', ''Fernhill House'')', 'fx-' || sfx))::uuid;
  update public.organisations set is_demo = true where id = o;
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source) values (o, 'module', 'finance', 'manual');
  insert into public.organisation_modules (organisation_id, module_key) values (o, 'finance') on conflict do nothing;
  select id into house from public.locations where organisation_id = o; insert into public.locations (organisation_id, name) values (o, 'Fernhill Kitchen') returning id into kitchen;
  insert into private.fin_companies (organisation_id, name) values (o, 'Fernhill Hotels') returning id into co;
  insert into private.app_settings (key, value) values ('integrations_enabled', 'on'), ('integrations_allow_mocks', 'on') on conflict (key) do update set value = 'on';
  update private.integration_providers set enabled = true where key = 'mock_xero';
  perform pg_temp.must(uo, format('select public.fin_save_settings(%L, ''{"payments_from": "2026-10-01"}'')', o));

  -- the month as Taventra Hub has it ("From the sales down"), typed: where each amount comes from is not what this suite is about
  foreach k in array array[house, kitchen] loop
    for x in select unnest(array['sales_rooms', 'sales_food_drink', 'sales_events', 'sales_spa', 'sales_other', 'stock', 'cleaning', 'repairs', 'wages', 'agency']) as q loop
      perform pg_temp.must(uo, format('select public.fin_set_source(%L, %L, %L, %L, null, null, true)', o, k, x.q, case when x.q = 'sales_food_drink' or k = house and x.q in ('sales_rooms', 'sales_events') then 'typed' when x.q like 'sales%' then 'none' else 'bills' end));
    end loop;
  end loop;
  for x in select * from (values ('H', 'sales_rooms', '88,200.00'), ('H', 'sales_food_drink', '46,515.00'), ('H', 'sales_events', '6,400.00'), ('K', 'sales_food_drink', '59,400.00')) y(at, line, gbp) loop
    perform pg_temp.must(uo, format('select public.fin_save_sales(%L, %L, %L, %L, %s)', o, case x.at when 'H' then house else kitchen end, x.line, nov, pg_temp.p(x.gbp)));
  end loop;
  for x in select * from (values ('H', 'stock_food', 'food_drink', '11,240.35'), ('K', 'stock_food', 'food_drink', '14,850.00'), ('H', 'stock_drink', 'food_drink', '3,105.90'), ('K', 'stock_drink', 'food_drink', '4,455.00'),
      ('H', 'wages', 'shared', '43,940.00'), ('K', 'wages', 'food_drink', '23,660.00'), ('H', 'employer_costs', 'shared', '5,877.30'), ('K', 'employer_costs', 'food_drink', '3,164.70'), ('H', 'laundry', 'rooms', '2,960.00'), ('H', 'guest_supplies', 'rooms', '1,260.00'),
      ('H', 'commissions', 'rooms', '9,702.00'), ('H', 'card_fees', 'shared', '1,980.45'), ('K', 'card_fees', 'food_drink', '712.80'), ('H', 'energy', 'shared', '5,480.20'), ('K', 'energy', 'shared', '1,690.00'), ('H', 'marketing', 'shared', '1,900.00'), ('K', 'marketing', 'shared', '310.00'),
      ('H', 'it', 'shared', '620.00'), ('H', 'cleaning', 'shared', '840.00'), ('H', 'repairs', 'shared', '1,315.40'), ('B', 'professional_fees', 'shared', '2,400.00'), ('H', 'rent', 'shared', '9,500.00'), ('K', 'rent', 'shared', '5,200.00'), ('H', 'business_rates', 'shared', '3,250.00'), ('K', 'business_rates', 'shared', '1,480.00'),
      ('H', 'insurance', 'shared', '980.00'), ('K', 'insurance', 'shared', '410.00'), ('B', 'depreciation', 'shared', '6,250.00'), ('B', 'interest_paid', 'shared', '1,875.50'), ('B', 'tax', 'shared', '4,000.00')) y(at, line, area, gbp) loop
    perform pg_temp.must(uo, format('select public.fin_save_bill(%L, %L)', o, jsonb_strip_nulls(jsonb_build_object('location_id', case x.at when 'H' then house when 'K' then kitchen end, 'company_id', case x.at when 'B' then co end, 'supplier_name', 'Typed ' || x.line, 'line', x.line, 'area', x.area,
      'net_pence', pg_temp.p(x.gbp), 'vat_pence', 0, 'bill_date', '2026-11-20', 'due_date', '2026-11-27', 'people', case when x.line in ('wages', 'employer_costs') then case x.at when 'H' then 26 else 14 end end))));
  end loop;
  v := ''; r := pg_temp.pl(uo, o, house); if r <> concat_ws(' ', pg_temp.p('141,115.00'), pg_temp.p('37,163.40'), pg_temp.p('37,163.40')) then v := v || ' House ' || r; end if;
  r := pg_temp.pl(uo, o, kitchen); if r <> concat_ws(' ', pg_temp.p('59,400.00'), pg_temp.p('3,467.50'), pg_temp.p('3,467.50')) then v := v || ' Kitchen ' || r; end if;
  r := pg_temp.pl(uo, o, null); if r <> concat_ws(' ', pg_temp.p('200,515.00'), pg_temp.p('38,230.90'), pg_temp.p('26,105.40')) then v := v || ' all ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('1 Taventra Hub:' || v); end if;

  -- 2 the month as it is in the practice Xero, divided by property: three parts, and together what Xero calls its net profit
  insert into public.integration_connections (organisation_id, provider, kind, status, created_by) values (o, 'mock_xero', 'accounting', 'active', uo) returning id into k;
  insert into private.fin_links (organisation_id, company_id, connection_id, provider, external_id, external_name, connected_by, scopes) values (o, co, k, 'mock_xero', 'fernhill-' || sfx, 'Fernhill Hotels', uo,
    '{accounting.reports.banksummary.read,accounting.invoices,accounting.contacts,accounting.attachments}') returning id into l;
  perform pg_temp.must(uo, format('select public.fin_link_split(%L, %L, %L, %L)', o, l, (select z.updated_at::text from private.fin_links z where z.id = l), jsonb_build_object('id', 'property', 'name', 'Property', 'options', jsonb_build_array(
    jsonb_build_object('id', 'H', 'name', 'Fernhill House', 'location', house), jsonb_build_object('id', 'K', 'name', 'Fernhill Kitchen', 'location', kitchen)))));
  create temporary table acc on commit drop as select * from (values ('Room sales', 'income', '88,200.00', null, null, 'sales_rooms', 'rooms'), ('Restaurant and bar sales', 'income', '46,515.00', '59,400.00', null, 'sales_food_drink', 'food_drink'), ('Function sales', 'income', '6,400.00', null, null, 'sales_events', 'events'),
    ('Food purchases', 'cost_of_sales', '11,240.35', '15,062.40', null, 'stock_food', 'food_drink'), ('Drinks purchases', 'cost_of_sales', '3,105.90', '4,455.00', null, 'stock_drink', 'food_drink'), ('Wages and salaries', 'expenses', '43,940.00', '23,660.00', null, 'wages', 'shared'),
    ('Employer National Insurance and pension', 'expenses', '5,877.30', '3,164.70', null, 'employer_costs', 'shared'), ('Linen hire', 'expenses', '2,960.00', null, null, 'laundry', 'rooms'), ('Guest supplies', 'expenses', '1,260.00', null, null, 'guest_supplies', 'rooms'), ('Agents'' commission', 'expenses', '9,702.00', null, null, 'commissions', 'rooms'),
    ('Merchant fees', 'expenses', '1,980.45', '712.80', null, 'card_fees', 'shared'), ('Light and heat', 'expenses', '5,480.20', '1,690.00', null, 'energy', 'shared'), ('Advertising', 'expenses', '1,900.00', '310.00', null, 'marketing', 'shared'), ('Subscriptions', 'expenses', null, null, '620.00', 'it', 'shared'),
    ('Contract cleaning', 'expenses', '840.00', null, null, 'cleaning', 'shared'), ('Repairs and maintenance', 'expenses', '1,275.40', null, null, 'repairs', 'shared'), ('Accountancy', 'expenses', null, null, '2,400.00', 'professional_fees', 'shared'), ('Bank revaluations', 'other_income', null, null, '12.10', null, null),
    ('Rent', 'expenses', '9,500.00', '5,200.00', null, 'rent', 'shared'), ('Rates', 'expenses', '3,250.00', '1,480.00', null, 'business_rates', 'shared'), ('Insurance', 'expenses', '980.00', '410.00', null, 'insurance', 'shared'), ('Depreciation', 'expenses', null, null, '6,250.00', 'depreciation', 'shared'),
    ('Bank interest', 'expenses', null, null, '1,875.50', 'interest_paid', 'shared'), ('Corporation tax', 'expenses', null, null, '4,000.00', 'tax', 'shared')) y(name, section, h, kit, rest, line, area);
  select jsonb_agg(jsonb_build_object('id', md5(a.name), 'name', a.name, 'section', a.section, 'option', w.o, 'pence', pg_temp.p(w.gbp)::text)) into rows from acc a cross join lateral (values ('H', a.h), ('K', a.kit), (null, a.rest)) w(o, gbp) where w.gbp is not null;
  perform pg_temp.svc(format('select public.fin_link_claim(''w'', %L)', l));
  v := ''; r := pg_temp.svc(format('select public.fin_link_save_read(%L, ''w'', %L, %L, %s)', l, nov, rows, pg_temp.p('25,945.10'))); if r <> 'changed' then v := v || ' read: ' || r; end if;
  perform pg_temp.svc(format('select public.fin_link_read_done(%L, ''w'')', l));
  select q into m from jsonb_array_elements(pg_temp.must(uo, format('select public.fin_link_waiting(%L)', o))::jsonb #> '{links,0,months}') q;
  select string_agg((q ->> 'pence'), ' ' order by q ->> 'location' = house::text desc nulls last, q ->> 'location' nulls last) into r from jsonb_array_elements(m -> 'parts') q;
  if r is distinct from concat_ws(' ', pg_temp.p('37,823.40'), pg_temp.p('3,255.10'), pg_temp.p('−15,133.40')) then v := v || ' parts ' || coalesce(r, '-'); end if;
  if m ->> 'state' <> 'waiting' or (m ->> 'own_pence')::bigint <> pg_temp.p('25,945.10') or (m ->> 'own_pence')::bigint - pg_temp.p('26,105.40') <> pg_temp.p('−160.30') then v := v || ' net ' || (m ->> 'own_pence'); end if;
  if v = '' then passed := passed + 1; else fails := fails || ('2 Xero:' || v); end if;

  -- 3 reading alone changes nothing here
  r := pg_temp.pl(uo, o, null); if r = concat_ws(' ', pg_temp.p('200,515.00'), pg_temp.p('38,230.90'), pg_temp.p('26,105.40')) then passed := passed + 1; else fails := fails || ('3 changed by reading: ' || r); end if;

  -- 4 "Use these figures", with the gain as less of Other shared costs
  v := '';
  select jsonb_agg(jsonb_build_object('location', w.place, 'key', md5(a.name), 'line', coalesce(a.line, 'other_shared'), 'area', coalesce(a.area, 'shared'))) into j from acc a cross join lateral (values (house, a.h), (kitchen, a.kit), (null::uuid, a.rest)) w(place, gbp) where w.gbp is not null;
  r := pg_temp.r(uo, format('select public.fin_use_read(%L, %L, %L, %L, %L)', o, m ->> 'read', m ->> 'seen', j, jsonb_build_object(house, 26, kitchen, 14))); if r not like '{%' then v := v || ' ' || r; end if;
  r := pg_temp.pl(uo, o, house); if r <> concat_ws(' ', pg_temp.p('141,115.00'), pg_temp.p('37,823.40'), pg_temp.p('37,823.40')) then v := v || ' House ' || r; end if;
  r := pg_temp.pl(uo, o, kitchen); if r <> concat_ws(' ', pg_temp.p('59,400.00'), pg_temp.p('3,255.10'), pg_temp.p('3,255.10')) then v := v || ' Kitchen ' || r; end if;
  r := pg_temp.pl(uo, o, null); if r <> concat_ws(' ', pg_temp.p('200,515.00'), pg_temp.p('38,070.60'), pg_temp.p('25,945.10')) then v := v || ' all ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('4 used:' || v); end if;

  -- 5 the bank on the evening of 30/11
  perform pg_temp.must(uo, format('select public.fin_link_options(%L, %L, %L, ''{"reads_bank": true, "can_send": true, "send_from": "2026-12-01"}'')', o, l, (select z.updated_at::text from private.fin_links z where z.id = l)));
  perform pg_temp.must(uo, format('select public.fin_save_cash_settings(%L, %L, ''{"lowest_pence": 0, "card_days": 2, "supplier_days": 30}'')', o, co));
  perform pg_temp.svc(format('select public.fin_link_claim(''w'', %L)', l));
  perform pg_temp.svc(format('select public.fin_link_save_bank(%L, ''w'', ''2026-11-30'', %L)', l, jsonb_build_array(jsonb_build_object('id', 'cur', 'name', 'Current account', 'pence', pg_temp.p('62,410.75')::text), jsonb_build_object('id', 'sav', 'name', 'Savings account', 'pence', pg_temp.p('15,000.00')::text))));
  j := pg_temp.must(uo, format('select public.fin_cash_flow(%L, %L)', o, co))::jsonb;
  r := (select string_agg(q, ' ') from (select z.on_day || ' ' || z.pence as q from private.fin_cash_balance(co) z) y);
  if r = '2026-11-30 ' || pg_temp.p('77,410.75') then passed := passed + 1; else fails := fails || ('5 bank: ' || coalesce(r, '-')); end if;

  -- 6 the laundry bill goes as a draft, is approved there and paid: one payment here
  v := ''; perform set_config('test.today', '2026-12-02', true);
  b := pg_temp.must(uo, format('select public.fin_save_bill(%L, %L)', o, jsonb_build_object('location_id', house, 'supplier_name', 'Northgate Linen', 'reference', '733', 'line', 'laundry', 'area', 'rooms', 'net_pence', pg_temp.p('230.00'), 'vat_pence', pg_temp.p('46.00'), 'bill_date', '2026-12-01', 'due_date', '2026-12-18')))::uuid;
  update private.fin_bills z set approval = 'approved' where z.id = b;
  if pg_temp.owed(uo, o, b) <> pg_temp.p('276.00')::text or pg_temp.cash(uo, o, co) <> '18/12 ' || pg_temp.p('−276.00') then v := v || ' before: ' || pg_temp.owed(uo, o, b) || ' / ' || pg_temp.cash(uo, o, co); end if;
  perform pg_temp.svc(format('select public.fin_send_open(''w'', %L)', l)); j := pg_temp.svc(format('select public.fin_send_next(%L, ''w'')', l))::jsonb;
  if (j ->> 'bill')::uuid is distinct from b or (j ->> 'net')::bigint + (j ->> 'vat')::bigint <> pg_temp.p('276.00') or j #>> '{accounts,sure}' <> jsonb_build_array(md5('Linen hire'))::text then v := v || ' sent ' || j; end if;
  perform pg_temp.svc(format('select public.fin_send_start(%L, ''w'')', j ->> 'send'));
  there := jsonb_build_object('id', 'linen', 'credit', false, 'status', 'draft', 'supplier', 'Northgate Linen', 'number', '733', 'bill_date', '2026-12-01', 'due_date', '2026-12-18', 'total', 27600, 'vat', 4600, 'paid', 0, 'credited', 0, 'owed', 27600, 'accounts', j #> '{accounts,sure}', 'print', 'p', 'payments', '[]'::jsonb);
  r := pg_temp.svc(format('select public.fin_send_done(%L, ''w'', %L)', j ->> 'send', jsonb_build_object('outcome', 'sent', 'there', there))); if r <> 'sent' then v := v || ' done ' || r; end if;
  perform pg_temp.svc(format('select public.fin_send_close_round(%L, ''w'')', l));
  for x in select * from (values ('2026-12-02'::date, 'draft', false, '276.00'), ('2026-12-03', 'approved', false, '276.00'), ('2026-12-04', 'paid', true, '0.00'), ('2026-12-05', 'paid', true, '0.00')) y(day, status, paid, owed) loop
    there := there || jsonb_build_object('status', x.status) || case when x.paid then jsonb_build_object('paid', 27600, 'owed', 0, 'payments', jsonb_build_array(jsonb_build_object('id', 'pay', 'on', '2026-12-04', 'pence', 27600))) else '{}' end;
    perform pg_temp.at(l, x.day, jsonb_build_array(there));
    r := pg_temp.must(uo, format('select public.fin_bill_sending(%L, %L)', o, b)); if r !~ ('"status": "' || x.status || '"') then v := v || ' ' || x.day || ' ' || r; end if;
    r := pg_temp.owed(uo, o, b); if r <> pg_temp.p(x.owed)::text then v := v || ' ' || x.day || ' owed ' || r; end if;
  end loop;
  select string_agg(z.paid_on || ' ' || z.amount_pence || ' ' || z.method, ', ') into r from private.fin_bill_payments z where z.bill_id = b; if r is distinct from '2026-12-04 27600 xero' then v := v || ' payments ' || coalesce(r, 'none'); end if;
  if pg_temp.cash(uo, o, co) <> 'none' then v := v || ' still in the cash flow: ' || pg_temp.cash(uo, o, co); end if;
  if v = '' then passed := passed + 1; else fails := fails || ('6 bill:' || v); end if;

  -- 7 the bank that evening, and November is as it was
  v := ''; update private.fin_links z set read_worker = null, reading_until = null where z.id = l; perform pg_temp.svc(format('select public.fin_link_claim(''w'', %L)', l));
  perform pg_temp.svc(format('select public.fin_link_save_bank(%L, ''w'', ''2026-12-04'', %L)', l, jsonb_build_array(jsonb_build_object('id', 'cur', 'name', 'Current account', 'pence', pg_temp.p('62,134.75')::text), jsonb_build_object('id', 'sav', 'name', 'Savings account', 'pence', pg_temp.p('15,000.00')::text))));
  r := (select z.on_day || ' ' || z.pence from private.fin_cash_balance(co) z); if r is distinct from '2026-12-04 ' || pg_temp.p('77,134.75') then v := v || ' ' || coalesce(r, '-'); end if;
  r := pg_temp.pl(uo, o, null); if r <> concat_ws(' ', pg_temp.p('200,515.00'), pg_temp.p('38,070.60'), pg_temp.p('25,945.10')) then v := v || ' November ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('7' || v); end if;

  if fails = '{}' then raise exception 'FINANCE EXAMPLE XERO TESTS PASSED (%/7)', passed; end if;
  raise exception 'FINANCE EXAMPLE XERO TESTS FAILED (% of 7 passed): %', passed, array_to_string(fails, ' | ');
end $t$;
