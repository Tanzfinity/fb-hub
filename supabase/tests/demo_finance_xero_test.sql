-- Taventra Hub · Finance Part 5, 5/5: the practice Xero of the example business (20270211100050).
-- LOCAL HARNESS AND CI ONLY: it builds a whole demo and turns the switches on (rolled back); never run it on live.
-- Self-rolling-back. success → "DEMO FINANCE XERO TESTS PASSED (9/9)".
do $t$
declare
  v_login uuid := gen_random_uuid(); o uuid; co uuid; l uuid; v text; r text; j jsonb; b jsonb; n bigint; x record; before jsonb; after jsonb; v_bill private.fin_bills; passed int := 0; fails text[] := '{}';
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
    create function pg_temp.svc(p_sql text) returns text language sql as $b$ select pg_temp.r(null, p_sql, 'service_role') $b$;
    -- everything that Finance says: 12 months line by line (stock without its "estimate"), the months, the cash flow and what is owed
    create function pg_temp.figures(p_user uuid, p_org uuid, p_co uuid) returns jsonb language plpgsql as $b$
    declare m1 date := date_trunc('month', private.org_today(p_org)); j jsonb; c jsonb := pg_temp.r(p_user, format('select public.fin_cash_flow(%L, %L)', p_org, p_co))::jsonb;
    begin
      j := pg_temp.r(p_user, format($q$select jsonb_agg(concat_ws(' ', x.month, x.location_id, x.area, x.line, x.amount_pence, case when x.line like 'stock%%' then '-' else x.status end, x.month_status, x.changed_since_lock) order by x.month, x.location_id, x.area, x.line, x.amount_pence) from public.fin_profit_and_loss(%L, null, %L, %L) x where x.amount_pence is distinct from 0$q$, p_org, (m1 - interval '11 months')::date, m1))::jsonb;
      return jsonb_build_object('months', j, 'balance', (c #>> '{balance,pence}') || ' ' || (c #>> '{balance,on_day}') || ' ' || (c #>> '{balance,has_day}'), 'gaps', c -> 'gaps', 'moves', (select jsonb_agg(concat_ws(' ', m ->> 'source_kind', m ->> 'what', m ->> 'on_day', m ->> 'pence', m ->> 'state') order by m ->> 'on_day', m ->> 'source_kind', m ->> 'what', (m ->> 'pence')::bigint) from jsonb_array_elements(c -> 'moves') m),
        'owed', (select jsonb_agg(b.supplier_name || ' ' || b.bill_date || ' ' || b.left_pence order by b.supplier_name, b.bill_date, b.left_pence) from private.fin_bills z cross join lateral (select z.supplier_name, z.bill_date, z.net_pence + z.vat_pence - coalesce((select sum(p.amount_pence) from private.fin_bill_payments p where p.bill_id = z.id and p.reversed_at is null), 0) as left_pence) b where z.organisation_id = p_org and z.voided_at is null and b.left_pence <> 0),
        'approval', (select jsonb_agg(z.supplier_name || ' ' || z.approval order by z.supplier_name, z.approval) from private.fin_bills z where z.organisation_id = p_org and z.approval <> 'not_needed'));
    end $b$;
    create function pg_temp.gone(a jsonb, b jsonb) returns text language sql as $b$ select coalesce(string_agg(y, ' | '), 'nothing') from (select jsonb_array_elements_text(a) y except all select jsonb_array_elements_text(b)) z $b$;
  $f$;
  execute regexp_replace(pg_get_functiondef('private.demo_checklist_departments(uuid, uuid)'::regprocedure), 'raise\s+warning', 'raise exception', 'gi');
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  values (v_login, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'dx-' || substr(v_login::text, 1, 8) || '@example.test', now(), '{}', '{"full_name":"Alex Taylor"}', now(), now());
  insert into private.showcase_demo (login_user_id) values (v_login) on conflict (singleton) do update set login_user_id = excluded.login_user_id;

  -- 1 as it is now: the practice is off, the demo is built without it and nothing fails
  if coalesce((select s.value from private.app_settings s where s.key = 'integrations_enabled'), 'off') = 'on' or (select p.enabled from private.integration_providers p where p.key = 'mock_xero') then fails := fails || '1 the practice is on before anybody switched it on'::text; end if;
  perform private.build_showcase_demo();
  select s.organisation_id into o from private.showcase_demo s;
  select c.id into co from private.fin_companies c where c.organisation_id = o order by c.created_at, c.id limit 1;
  if co is not null and not exists (select 1 from private.fin_links z where z.organisation_id = o) and not exists (select 1 from private.fin_imports z where z.organisation_id = o) and not exists (select 1 from public.integration_connections z where z.organisation_id = o and z.provider = 'mock_xero') then passed := passed + 1;
  else fails := fails || '1 a Xero while the practice is off'::text; end if;
  before := pg_temp.figures(v_login, o, co);

  -- 2 each switch alone keeps it away
  v := '';
  insert into private.app_settings (key, value) values ('integrations_enabled', 'on'), ('integrations_allow_mocks', 'on') on conflict (key) do update set value = 'on';
  update private.integration_providers set enabled = true where key = 'mock_xero';
  for x in select * from (values ('platform', 'update private.app_settings set value = ''off'' where key = ''integrations_enabled''', 'update private.app_settings set value = ''on'' where key = ''integrations_enabled'''), ('practice', 'update private.app_settings set value = ''off'' where key = ''integrations_allow_mocks''', 'update private.app_settings set value = ''on'' where key = ''integrations_allow_mocks'''),
      ('provider', 'update private.integration_providers set enabled = false where key = ''mock_xero''', 'update private.integration_providers set enabled = true where key = ''mock_xero''')) y(k, off, on_) loop
    execute x.off; perform private.demo_finance_xero(o, v_login); if exists (select 1 from private.fin_links z where z.organisation_id = o) then v := v || ' ' || x.k; end if; execute x.on_;
  end loop;
  if v = '' then passed := passed + 1; else fails := fails || ('2 built with off:' || v); end if;

  -- 3 on: three months in use and one to look at, in which a repair of £185.00 and £12.10 that nobody matched are different
  v := ''; update private.showcase_demo set organisation_id = null;   -- as while it is built: not shared yet
  perform private.demo_finance_xero(o, v_login);
  update private.showcase_demo set organisation_id = o;
  select z.id into l from private.fin_links z where z.organisation_id = o;
  j := pg_temp.r(v_login, format('select public.fin_link_waiting(%L)', o))::jsonb #> '{links,0}';
  if jsonb_path_query_array(j, '$.months[*].state') <> '["waiting", "same", "same", "same"]' or j ->> 'blocked' is not null or j ->> 'problem' is not null or not (j -> 'used')::boolean then v := v || ' ' || (j - 'months')::text || jsonb_path_query_array(j, '$.months[*].state')::text; end if;
  select sum((p ->> 'not_matched')::int) into n from jsonb_array_elements(j -> 'months') m cross join lateral jsonb_array_elements(m -> 'parts') p; if n <> 1 then v := v || ' not matched: ' || n; end if;
  select sum(case when y.line like 'memo%' then 0 when y.line like 'sales\_%' or y.line in ('interest_received', 'asset_sales') then y.amount_pence else -y.amount_pence end) into n
  from (select null::uuid as id union all select z.id from public.locations z where z.organisation_id = o) p cross join lateral private.fin_rows_of(o, p.id, (date_trunc('month', private.org_today(o)) - interval '1 month')::date) y;
  if (j #>> '{months,0,own_pence}')::bigint - n <> -18500 - 1210 then v := v || ' last month: ' || (j #>> '{months,0,own_pence}') || ' beside ' || n; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('3' || v); end if;

  -- 4 the other figures of Finance are what they were. One bill was paid in the practice Xero, and nothing else is different
  v := ''; after := pg_temp.figures(v_login, o, co);
  if before -> 'months' is null or jsonb_array_length(before -> 'months') < 300 or before -> 'moves' is null then v := v || ' nothing to compare'; end if;
  foreach r in array array['months', 'approval'] loop if before -> r is distinct from after -> r then v := v || format(' %s: %s → %s', r, left(pg_temp.gone(before -> r, after -> r), 500), left(pg_temp.gone(after -> r, before -> r), 500)); end if; end loop;
  if before -> 'balance' is distinct from after -> 'balance' or before -> 'gaps' is distinct from after -> 'gaps' then v := v || ' ' || (before -> 'balance')::text || (before -> 'gaps')::text || ' → ' || (after -> 'balance')::text || (after -> 'gaps')::text; end if;
  select z.* into v_bill from private.fin_bills z join private.fin_bill_payments p on p.bill_id = z.id and p.method = 'xero' where z.organisation_id = o;
  if pg_temp.gone(before -> 'owed', after -> 'owed') is distinct from v_bill.supplier_name || ' ' || v_bill.bill_date || ' ' || v_bill.net_pence + v_bill.vat_pence or pg_temp.gone(after -> 'owed', before -> 'owed') <> 'nothing' then v := v || ' owed: ' || pg_temp.gone(before -> 'owed', after -> 'owed') || ' → ' || pg_temp.gone(after -> 'owed', before -> 'owed'); end if;
  if pg_temp.gone(before -> 'moves', after -> 'moves') !~ ('^bill ' || v_bill.supplier_name || ' \S+ -' || v_bill.net_pence + v_bill.vat_pence || ' \S+$') 
    -- in the first days of a month: a month closed on accounts can still lack a bill here, so what its budget has more is expected (private.fin_cash_moves)
    or not (pg_temp.gone(after -> 'moves', before -> 'moves') = 'nothing' or extract(day from private.org_today(o)) <= 3 and pg_temp.gone(after -> 'moves', before -> 'moves') ~ '^budget [^|]+(\| budget [^|]+)*$') then v := v || ' cash flow: ' || pg_temp.gone(before -> 'moves', after -> 'moves') || ' → ' || pg_temp.gone(after -> 'moves', before -> 'moves'); end if;
  if v = '' then passed := passed + 1; else fails := fails || ('4' || v); end if;

  -- 5 the bank is read; five bills, one in each state
  v := '';
  r := pg_temp.r(v_login, format('select public.fin_cash_flow(%L, %L) ->> ''balance_from''', o, co)); if r <> 'xero' then v := v || ' balance from ' || r; end if;
  select string_agg(b.supplier_name || ' ' || concat_ws(' ', s.state, s.reason, s.there ->> 'status'), ', ' order by b.supplier_name) into r from private.fin_link_sends s join private.fin_bills b on b.id = s.bill_id where s.link_id = l;
  if r is distinct from 'Cleaning materials sent paid, Guest supplies waiting, Laundry service sent draft, Marlow Butchers sent approved, Wine and bar suppliers needs_you same' then v := v || ' ' || coalesce(r, '-'); end if;
  if not exists (select 1 from private.fin_link_sends s where s.link_id = l and s.reason = 'same' and jsonb_array_length(s.detail -> 'candidates') = 1) then v := v || ' no question'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('5' || v); end if;

  -- 6 the night reads what the practice answers (mock-xero.ts reads the same books): nothing changes, and a month that is not in its books stays out
  v := ''; b := pg_temp.svc(format('select public.fin_link_practice_books(%L)', l))::jsonb;
  if (select count(*) from jsonb_object_keys(b -> 'months')) <> 4 or jsonb_array_length(b -> 'bank') <> 2 or jsonb_array_length(b -> 'bills') <> 1 or jsonb_array_length(b -> 'accounts') < 30 then v := v || ' books'; end if;
  perform pg_temp.svc(format('select public.fin_link_claim(''night'', %L)', l));
  for x in select e.key, e.value, (select sum(case when y.section in ('income', 'other_income') then y.pence else -y.pence end) from jsonb_to_recordset(e.value) y(section text, pence bigint)) as own from jsonb_each(b -> 'months') e loop
    r := pg_temp.svc(format('select public.fin_link_save_read(%L, ''night'', %L, %L, %s)', l, x.key || '-01', x.value, x.own)); if r <> 'same' then v := v || ' ' || x.key || ' ' || r; end if;
  end loop;
  r := pg_temp.svc(format('select public.fin_link_save_bank(%L, ''night'', %L, %L)', l, private.org_today(o), b -> 'bank')); if r <> 'saved' then v := v || ' bank ' || r; end if;
  perform pg_temp.svc(format('select public.fin_link_read_done(%L, ''night'')', l));
  if pg_temp.figures(v_login, o, co) is distinct from after then v := v || ' the figures changed'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('6' || v); end if;

  -- 7 it is the shared demo now: a visitor looks at everything and changes nothing of it
  v := '';
  for x in select * from (values (format('select public.fin_link_options(%L, %L, (select ''x''), ''{"use_figures": "open_months"}'')', o, l)), (format('select public.fin_link_split(%L, %L, ''x'', ''{"location": null}'')', o, l)), (format('select public.fin_link_read_now(%L, %L)', o, l)), (format('select public.fin_link_end(%L, %L)', o, l)),
      (format('select public.fin_link_check(%L, %L)', o, l)), (format('select public.fin_link_start(%L, %L, ''mock_xero'')', o, co)), (format('select public.fin_send_bills(%L, %L)', o, array(select s.bill_id from private.fin_link_sends s where s.link_id = l and s.state = 'needs_you'))), (format('select public.fin_use_read(%L, %L, %L)', o, j #>> '{months,0,read}', j #>> '{months,0,seen}'))) y(q) loop
    r := pg_temp.r(v_login, x.q); if r !~ '^ERR .*(shared by many visitors|can''t be changed here|example business)' then v := v || ' ' || left(x.q, 50) || ': ' || left(r, 200); end if;
  end loop;
  foreach r in array array['fin_links', 'fin_link_waiting', 'fin_sends'] loop if pg_temp.r(v_login, format('select public.%I(%L)', r, o)) like 'ERR%' then v := v || ' can''t look: ' || r; end if; end loop;
  if v = '' then passed := passed + 1; else fails := fails || ('7' || v); end if;

  -- 8 only a demo has such books, and only the service role reads them
  v := '';
  if has_function_privilege('authenticated', 'public.fin_link_practice_books(uuid)', 'execute') or has_function_privilege('anon', 'public.fin_link_practice_books(uuid)', 'execute') then v := v || ' anybody reads'; end if;
  for x in select p.oid::regprocedure::text as f from pg_proc p where p.pronamespace = 'private'::regnamespace and p.proname in ('demo_finance_xero', 'demo_xero_accounts') and (has_function_privilege('authenticated', p.oid, 'execute') or has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('service_role', p.oid, 'execute')) loop v := v || ' ' || x.f; end loop;
  begin update private.fin_links z set provider = 'xero' where z.id = l; v := v || ' a real connection with books'; exception when check_violation then null; end;
  begin   -- what is done in here is undone
    update public.organisations z set is_demo = false where z.id = o;
    if pg_temp.svc(format('select public.fin_link_practice_books(%L)', l)) <> '' then v := v || ' a real business'; end if;
    begin perform private.demo_finance_xero(o, v_login); v := v || ' built in a real business'; exception when raise_exception then null; end;
    raise exception 'undo';
  exception when raise_exception then if sqlerrm <> 'undo' then raise; end if;
  end;
  if v = '' then passed := passed + 1; else fails := fails || ('8' || v); end if;

  -- 9 one step of the builder calls it, and nothing else: a demo that a business starts itself stays empty
  select string_agg(p.proname, ', ' order by p.proname) into r from pg_proc p where p.pronamespace in ('private'::regnamespace, 'public'::regnamespace) and p.prosrc ~ 'demo_finance_xero\(';
  select string_agg(p.proname, ', ' order by p.proname) into v from pg_proc p where p.pronamespace in ('private'::regnamespace, 'public'::regnamespace) and p.prosrc ~ 'demo_checklist_departments\(';
  if r = 'demo_checklist_departments' and v = 'build_oakmere' then passed := passed + 1; else fails := fails || format('9 called by %s, and that by %s', r, v); end if;

  if fails = '{}' then raise exception 'DEMO FINANCE XERO TESTS PASSED (%/9)', passed; end if;
  raise exception 'DEMO FINANCE XERO TESTS FAILED (% of 9 passed): %', passed, array_to_string(fails, ' | ');
end $t$;
