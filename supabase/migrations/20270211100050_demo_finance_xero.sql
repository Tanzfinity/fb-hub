-- Taventra Hub · Finance Part 5, 5/5: the example business has a practice Xero, so that everything of it can be shown.
-- Plan: docs/superpowers/plans/2026-12-31-finance-part-5-xero.md, task 9. Roll back: docs/rollback/2027-02-11-demo-finance-xero.sql.
--
-- 1. The Oakmere builder has one more last step, private.demo_finance_xero(). It does nothing unless the practice is switched on (private.fin_link_off), so that a demo
--    is the same as before while it is off. Every day in it is counted from today. No demo is rebuilt here. Demos that businesses start themselves are empty and stay so.
-- 2. What is in the books of that practice Xero is kept with the connection (fin_links.practice_books) and read from there (fin_link_practice_books, service role): the
--    practice of the Edge Function has the books of a small made-up café, and the first night would put those amounts in the place of Oakmere's.
-- 3. What changes in the demo, and nothing else:
--    - three closed months are opened, their figures come from the accounts, and they are closed again. The amounts are the same to the penny, by line and by department;
--      stock, which was an estimate without a count, is now as the accounts say, and a line of £0.00 is not in accounts.
--    - both bank balances of today are read instead of typed: the same amounts on the same day.
--    - one bill of last month (Cleaning materials, Oakmere Brasserie) is paid, because it was paid in the practice Xero. It is no longer owed, and not in the cash flow.
--    - a demo that is built in the first days of some months expects a few hundred pounds more to go out: a month closed on accounts can still lack a bill here, so the
--      cash flow also expects what its budget has more than what was entered. That is how Finance works for everybody.

alter table private.fin_links add column practice_books jsonb check (practice_books is null or (provider = 'mock_xero' and jsonb_typeof(practice_books) = 'object'));
comment on column private.fin_links.practice_books is 'Only of an example business: what its practice Xero answers (PracticeBooks in src/core/integrations/accounts/mock-xero.ts). Never of a real one.';

create function public.fin_link_practice_books(p_link uuid)
returns jsonb
language sql stable security definer set search_path = '' as $$
  select l.practice_books from private.fin_links l join public.organisations o on o.id = l.organisation_id and o.is_demo where l.id = p_link and l.provider = 'mock_xero';
$$;
revoke all on function public.fin_link_practice_books(uuid) from public, anon, authenticated;
grant execute on function public.fin_link_practice_books(uuid) to service_role;

-- What a month is here, as accounts of the practice Xero: one for each line and department. The amounts as a report shows them: a cost is positive among the costs.
create function private.demo_xero_accounts(p_org uuid, p_location uuid, p_month date)
returns table (id text, name text, section text, option text, pence bigint, line text, area text, tax text)
language sql stable security definer set search_path = '' as $$
  select 'oak-' || r.line || '-' || r.area, n.name || case when r.line in ('wages', 'employer_costs', 'card_fees') then case r.area when 'rooms' then ', rooms' when 'food_drink' then ', restaurant and bar' when 'events' then ', events' when 'spa' then ', spa' else ', shared' end else '' end,
    case when r.line like 'sales\_%' then 'income' when r.line like 'stock\_%' then 'cost_of_sales' when r.line in ('interest_received', 'asset_sales') then 'other_income' else 'expenses' end,
    p_location::text, sum(r.amount_pence)::bigint, r.line, r.area, case when r.line = 'stock_food' then 'ZERORATEDINPUT' else 'INPUT2' end
  from private.fin_rows_of(p_org, p_location, p_month) r
  join (values ('sales_rooms', 'Room sales'), ('sales_food_drink', 'Restaurant and bar sales'), ('sales_events', 'Function sales'), ('sales_spa', 'Spa sales'), ('sales_other', 'Other sales'),
    ('stock_food', 'Food purchases'), ('stock_drink', 'Drinks purchases'), ('stock_other', 'Spa products'), ('wages', 'Wages and salaries'), ('employer_costs', 'Employer National Insurance and pension'), ('agency', 'Agency staff'),
    ('laundry', 'Linen hire'), ('guest_supplies', 'Guest supplies'), ('commissions', 'Agents'' commission'), ('card_fees', 'Merchant fees'), ('music_entertainment', 'Entertainers'), ('other_direct', 'Sundry department costs'),
    ('admin', 'Office and telephone'), ('it', 'Subscriptions'), ('marketing', 'Advertising'), ('repairs', 'Repairs and maintenance'), ('energy', 'Light, heat and water'), ('cleaning', 'Cleaning materials'), ('professional_fees', 'Accountancy'),
    ('training', 'Staff training'), ('other_shared', 'General expenses'), ('rent', 'Rent'), ('business_rates', 'Rates'), ('insurance', 'Insurance'), ('management_fees', 'Management charges'), ('depreciation', 'Depreciation'), ('amortisation', 'Amortisation'),
    ('asset_sales', 'Profit on sale of assets'), ('interest_paid', 'Bank loan interest'), ('interest_received', 'Interest received'), ('tax', 'Corporation tax')) n(line, name) on n.line = r.line
  where r.amount_pence is not null
  group by r.line, r.area, n.name having sum(r.amount_pence) <> 0;
$$;
revoke all on function private.demo_xero_accounts(uuid, uuid, date) from public, anon, authenticated, service_role;

create function private.demo_finance_xero(p_org uuid, p_login uuid)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  o constant uuid := p_org;
  a uuid; b uuid; v_company uuid; v_connection uuid; l uuid; m date; v_place uuid; r record; j jsonb; v_rows jsonb; v_own bigint; v_read uuid; v_bill uuid; v_send uuid; v_there jsonb; v_all jsonb := '[]';
  v_today constant date := private.org_today(p_org);
  m1 constant date := date_trunc('month', v_today)::date;
  v_last constant date := (m1 - interval '1 month')::date;
  v_books jsonb; v_months jsonb := '{}'; v_worker constant text := 'example';
  login_claims constant text := json_build_object('sub', p_login, 'role', 'authenticated', 'aal', 'aal2')::text;
begin
  if not exists (select 1 from public.organisations g where g.id = o and g.is_demo) then raise exception 'Only for the demo'; end if;
  -- "business": there is no connection yet. Any other word: the practice is switched off, and this demo has no Xero
  if coalesce(private.fin_link_off(o, 'mock_xero'), 'business') <> 'business' then return; end if;
  select y.id into strict a from public.locations y where y.organisation_id = o and y.name = 'Oakmere House';
  select y.id into strict b from public.locations y where y.organisation_id = o and y.name = 'Oakmere Brasserie';
  select c.id into strict v_company from private.fin_companies c where c.organisation_id = o and c.archived_at is null order by c.created_at, c.id limit 1;
  perform set_config('request.jwt.claims', login_claims, true);

  insert into public.integration_connections (organisation_id, provider, kind, status, created_by) values (o, 'mock_xero', 'accounting', 'active', p_login) returning id into v_connection;
  insert into private.fin_links (organisation_id, company_id, connection_id, provider, external_id, external_name, connected_by, connected_at, scopes)
  values (o, v_company, v_connection, 'mock_xero', 'example', 'Oakmere (practice Xero)', p_login, now() - interval '100 days',
    '{offline_access,accounting.settings.read,accounting.reports.profitandloss.read,accounting.reports.banksummary.read,accounting.invoices,accounting.contacts,accounting.attachments}') returning id into l;
  j := jsonb_build_object('id', 'property', 'name', 'Property', 'options', jsonb_build_array(jsonb_build_object('id', a, 'name', 'Oakmere House', 'location', a), jsonb_build_object('id', b, 'name', 'Oakmere Brasserie', 'location', b)));
  perform public.fin_link_split(o, l, (select x.updated_at::text from private.fin_links x where x.id = l), j);

  -- Three months in use, and last month to look at. In that one the practice Xero has a repair of £185.00 that is not here, and £12.10 that nobody has matched.
  for m in select g::date from generate_series(m1 - interval '4 months', v_last, interval '1 month') g loop
    if m <> v_last then
      foreach v_place in array array[a, b, null]::uuid[] loop perform public.fin_set_month_status(o, v_place, m, 'open', 'To use the figures of the accounts'); end loop;
    end if;
    foreach v_place in array array[a, b, null]::uuid[] loop perform private.fin_work_out_month(o, v_place, m); end loop;
    select jsonb_agg(to_jsonb(x)) into v_rows from (
      select y.id, y.name, y.section, y.option, y.pence + case when m = v_last and y.line = 'repairs' and y.option = b::text then 18500 else 0 end as pence, y.line, y.area, y.tax
      from unnest(array[a, b, null]::uuid[]) p(place) cross join lateral private.demo_xero_accounts(o, p.place, m) y
      union all select 'oak-bank-revaluations', 'Bank revaluations', 'expenses', null, 1210, null, null, 'NONE' where m = v_last) x;
    select sum(case when x.section in ('income', 'other_income') then x.pence else -x.pence end) into v_own from jsonb_to_recordset(v_rows) x(section text, pence bigint);
    v_all := v_all || v_rows;
    v_months := v_months || jsonb_build_object(to_char(m, 'YYYY-MM'), (select jsonb_agg(jsonb_build_object('id', x.id, 'name', x.name, 'section', x.section, 'option', x.option, 'pence', x.pence::text)) from jsonb_to_recordset(v_rows) x(id text, name text, section text, option text, pence bigint)));
    perform public.fin_link_claim(v_worker, l);
    perform public.fin_link_save_read(l, v_worker, m, v_rows, v_own);
    perform public.fin_link_read_done(l, v_worker);
    if m = v_last then
      -- somebody has matched whatever else is new in it, so that one account is left to match
      insert into private.fin_account_map (organisation_id, location_id, account_key, line, area) select o, x.option, x.id, x.line, x.area from jsonb_to_recordset(v_rows) x(id text, option uuid, line text, area text)
      where x.line is not null and not exists (select 1 from private.fin_account_map y where y.organisation_id = o and y.location_id is not distinct from x.option and y.account_key = x.id);
      continue;
    end if;
    select x.id into strict v_read from private.fin_link_reads x where x.link_id = l and x.month = m and x.problem is null;
    perform public.fin_use_read(o, v_read, (select s.seen from private.fin_link_seen(l) s where s.read_id = v_read),
      (select jsonb_agg(jsonb_build_object('location', x.option, 'key', x.id, 'line', x.line, 'area', x.area)) from jsonb_to_recordset(v_rows) x(id text, option text, line text, area text)),
      jsonb_build_object(a, 60, b, 15));
    foreach v_place in array array[a, b, null]::uuid[] loop perform public.fin_set_month_status(o, v_place, m, 'locked', null, true, null, true); end loop;
  end loop;

  -- The bank: both accounts are read instead of typed, the same amounts on the same day. Approved bills go from last week on
  perform public.fin_link_options(o, l, (select x.updated_at::text from private.fin_links x where x.id = l), jsonb_build_object('reads_bank', true, 'can_send', true, 'send_from', v_today - 7));
  select jsonb_agg(jsonb_build_object('id', 'oak-bank-' || z.n, 'name', z.name, 'pence', z.pence::text)) into j from (
    select row_number() over (order by x.name) as n, x.name, (select q.amount_pence from private.fin_bank_balances q where q.account_id = x.id order by q.on_day desc, q.number desc limit 1) as pence
    from private.fin_bank_accounts x where x.company_id = v_company and x.archived_at is null) z;
  delete from private.fin_bank_balances q using private.fin_bank_accounts x where x.id = q.account_id and x.company_id = v_company and q.on_day = v_today;
  perform public.fin_link_claim(v_worker, l);
  perform public.fin_link_save_bank(l, v_worker, v_today, j);
  perform public.fin_link_read_done(l, v_worker);

  -- Its books, as they will be read again: what is above, and one bill that somebody typed there
  select jsonb_build_object('name', 'Oakmere (practice Xero)', 'split', jsonb_build_object('id', 'property', 'name', 'Property', 'options', jsonb_build_array(jsonb_build_object('id', a, 'name', 'Oakmere House'), jsonb_build_object('id', b, 'name', 'Oakmere Brasserie'))),
    'accounts', (select jsonb_agg(jsonb_build_object('id', x.id, 'name', x.name, 'tax', x.tax) order by x.id) from (select distinct on (y.id) y.id, y.name, y.tax from jsonb_to_recordset(v_all) y(id text, name text, tax text) order by y.id) x),
    'months', v_months, 'bank', j, 'bills', jsonb_agg(jsonb_build_object('id', 'oak-typed-there', 'supplier', x.supplier_name, 'number', 'WB-3381', 'bill_date', x.bill_date, 'due_date', x.due_date, 'total', (x.net_pence + x.vat_pence - 1440)::text, 'vat', (x.vat_pence - 240)::text, 'accounts', '["oak-stock_drink-food_drink"]'::jsonb)))
  into v_books from private.fin_bills x where x.organisation_id = o and x.location_id = a and x.supplier_name = 'Wine and bar suppliers' and x.from_month = v_last and x.voided_at is null;
  update private.fin_links x set practice_books = v_books where x.id = l;

  -- Five bills, one in each state: paid there, approved there, a draft, a question, and one that goes with the next round. The practice approves after a day and pays after two
  for r in select * from (values (1, b, 'Cleaning materials', 3), (2, a, 'Marlow Butchers', 1), (3, a, 'Laundry service', 0), (4, a, 'Wine and bar suppliers', null), (5, a, 'Guest supplies', null)) v(n, place, supplier, ago) order by n loop
    select x.id into strict v_bill from private.fin_bills x where x.organisation_id = o and x.location_id = r.place and x.supplier_name = r.supplier and x.voided_at is null and case when r.n = 2 then x.reference = '4790' else x.from_month = v_last end;
    perform public.fin_send_bills(o, array[v_bill]);
    continue when r.n = 5;
    perform public.fin_send_open(v_worker, l);
    j := public.fin_send_next(l, v_worker, array[v_bill]);
    v_send := (j ->> 'send')::uuid;
    if r.n = 4 then
      perform public.fin_send_done(v_send, v_worker, jsonb_build_object('outcome', 'ask', 'candidates', (select jsonb_agg(z || jsonb_build_object('credit', false, 'status', 'approved', 'paid', '0', 'credited', '0', 'owed', z ->> 'total', 'print', 'practice', 'payments', '[]'::jsonb)) from jsonb_array_elements(v_books -> 'bills') z)));
    else
      perform public.fin_send_start(v_send, v_worker);
      v_there := jsonb_build_object('id', gen_random_uuid(), 'credit', false, 'status', 'draft', 'supplier', j ->> 'supplier', 'number', j ->> 'number', 'bill_date', j ->> 'bill_date', 'due_date', j ->> 'due_date', 'total', ((j ->> 'net')::bigint + (j ->> 'vat')::bigint)::text, 'vat', j ->> 'vat',
        'paid', '0', 'credited', '0', 'owed', ((j ->> 'net')::bigint + (j ->> 'vat')::bigint)::text, 'accounts', jsonb_build_array(j #>> '{accounts,sure,0}'), 'print', 'practice', 'text', '[]'::jsonb, 'payments', '[]'::jsonb);
      perform public.fin_send_done(v_send, v_worker, jsonb_build_object('outcome', 'sent', 'there', v_there));
      update private.fin_link_sends x set sent_at = x.sent_at - make_interval(days => r.ago), created_at = x.created_at - make_interval(days => r.ago) where x.id = v_send;
      if r.ago > 0 then
        v_there := v_there || jsonb_build_object('status', case when r.n = 1 then 'paid' else 'approved' end) || case when r.n = 1 then jsonb_build_object('paid', v_there ->> 'total', 'owed', '0',
          'payments', jsonb_build_array(jsonb_build_object('id', 'practice-' || (v_there ->> 'id'), 'on', v_today - 1, 'pence', v_there ->> 'total'))) else '{}' end;
        perform public.fin_link_claim(v_worker, l);
        perform public.fin_link_save_sent(l, v_worker, jsonb_build_array(v_there), now());
        perform public.fin_link_read_done(l, v_worker);
      end if;
    end if;
    perform public.fin_send_close_round(l, v_worker);
  end loop;
end;
$$;
revoke all on function private.demo_finance_xero(uuid, uuid) from public, anon, authenticated, service_role;

do $$
declare v_def text := pg_get_functiondef('private.demo_checklist_departments(uuid, uuid)'::regprocedure);
  v_old constant text := $q$    raise warning 'demo finance bills skipped: %', sqlerrm;
  end;
$q$;
begin
  if (length(v_def) - length(replace(v_def, v_old, ''))) / length(v_old) <> 1 then raise exception 'demo_checklist_departments is not as expected'; end if;
  execute replace(v_def, v_old, v_old || $q$  begin
    perform private.demo_finance_xero(p_org, v_login);
  exception when others then
    raise warning 'demo finance Xero skipped: %', sqlerrm;
  end;
$q$);
end $$;
