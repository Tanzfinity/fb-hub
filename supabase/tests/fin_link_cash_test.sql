-- Taventra Hub · Finance Part 5, 3/5: bank balances, and bills that are kept in Xero (20270211100030).
-- Plan: docs/superpowers/plans/2026-12-31-finance-part-5-xero.md, task 6 (C1 to C6) and its review (23 to 29); faults of the first build: 2027-01-01-finance-part-5-rebuild-notes.md.
-- LOCAL HARNESS AND CI ONLY: it sets the day and turns the switches on (rolled back); never run it on live.
-- Every check runs; the message lists all that fail.
-- Self-rolling-back. success → "FINANCE LINK CASH TESTS PASSED (31/31)".
do $t$
declare
  sfx text := substr(md5(random()::text), 1, 8);
  -- Olive owns A; Nora manages Finance, its bills and its connections for all of A, and can't see pay; Hal has the cash flow for House only; Bo owns B; Dee has a demo
  uo uuid := gen_random_uuid(); un uuid := gen_random_uuid(); uh uuid := gen_random_uuid(); ub uuid := gen_random_uuid(); ud uuid := gen_random_uuid();
  a uuid; b uuid; d uuid; house uuid; co uuid; co2 uuid; cob uuid; cod uuid; l uuid; lb uuid; ld uuid; a1 uuid; a2 uuid;
  v text := ''; r text; q text; st text; j jsonb; u uuid; i uuid; n bigint; x record;
  passed int := 0; fails text[] := '{}';
  nope constant text := 'ERR 42501%';
  today constant date := '2027-01-04';   -- a Monday, inside this transaction only
begin
  execute $f$
    create function pg_temp.r(p_user uuid, p_sql text, p_aal text default 'aal2', p_role text default 'authenticated') returns text language plpgsql as $b$
    declare o text;
    begin
      perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', p_role, 'aal', p_aal)::text, true), set_config('role', p_role, true);
      begin execute p_sql into o; exception when others then o := 'ERR ' || sqlstate || ' ' || sqlerrm; end;
      perform set_config('role', 'none', true), set_config('request.jwt.claims', '', true);
      return coalesce(o, '');
    end $b$;
    create function pg_temp.svc(p_sql text) returns text language sql as $b$ select pg_temp.r(null, p_sql, 'aal1', 'service_role') $b$;
    create function pg_temp.claim(p_link uuid) returns jsonb language plpgsql as $b$
    begin
      update private.fin_links z set read_worker = null, reading_until = null where z.id = p_link;
      return nullif(pg_temp.svc(format('select public.fin_link_claim(''w1'', %L)', p_link)), '')::jsonb;
    end $b$;
    -- "account pence name", as the Edge Function sends them; '-': Xero gives no balance
    create function pg_temp.bank(p_link uuid, p text, p_day date default private.org_today(null) - 1, p_worker text default 'w1') returns text language plpgsql as $b$
    begin
      if p_worker = 'w1' then perform pg_temp.claim(p_link); end if;
      return pg_temp.svc(format('select public.fin_link_save_bank(%L, %L, %L, %L)', p_link, p_worker, p_day, (
        select coalesce(jsonb_agg(jsonb_build_object('id', w[1], 'pence', nullif(w[2], '-'), 'name', coalesce(w[3], initcap(w[1])))), '[]') from unnest(string_to_array(nullif(p, ''), ', ')) y cross join lateral regexp_split_to_array(y, ' ') w0(w1) cross join lateral (select array[w1[1], w1[2], nullif(array_to_string(w1[3:], ' '), '')] as w) k)));
    end $b$;
    -- one bill: lines "account pence", payments "day pence" ('-': no day)
    create function pg_temp.b(p_id text, p_supplier text, p_day date, p_due date, p_total bigint, p_vat bigint, p_lines text, p_paid text default '', p_owed bigint default null) returns jsonb language sql as $b$
      with pay as (select coalesce(jsonb_agg(jsonb_build_object('on', nullif(w[1], '-'), 'pence', w[2])), '[]') as list, coalesce(sum(w[2]::bigint), 0) as sum from unnest(string_to_array(nullif(p_paid, ''), ', ')) y cross join lateral string_to_array(y, ' ') w)
      select jsonb_build_object('id', p_id, 'supplier', p_supplier, 'number', 'N-' || p_id, 'bill_date', p_day, 'due_date', p_due, 'total_pence', p_total::text, 'vat_pence', p_vat::text, 'owed_pence', coalesce(p_owed, p_total - pay.sum)::text, 'paid_pence', pay.sum::text,
        'payments', (select coalesce(jsonb_agg(z) filter (where z ->> 'on' is not null), '[]') from jsonb_array_elements(pay.list) z),
        'lines', (select coalesce(jsonb_agg(jsonb_build_object('account', w[1], 'pence', w[2])), '[]') from unnest(string_to_array(nullif(p_lines, ''), ', ')) y cross join lateral string_to_array(y, ' ') w)) from pay $b$;
    create function pg_temp.bills(p_link uuid, p jsonb, p_skipped integer default 0, p_worker text default 'w1') returns text language plpgsql as $b$
    begin
      if p_worker = 'w1' then perform pg_temp.claim(p_link); end if;
      return pg_temp.svc(format('select public.fin_link_save_bills(%L, %L, %L, %L)', p_link, p_worker, p, p_skipped));
    end $b$;
    -- what the forecast holds of some kinds: "kind what day pence"
    create function pg_temp.moves(p_org uuid, p_company uuid, p_kinds text default '^(link_bill|link_payment)$') returns text language sql as $b$
      select coalesce(string_agg(m.source_kind || ' ' || coalesce(m.what, '-') || ' ' || to_char(m.on_day, 'DD/MM') || ' ' || m.pence, ', ' order by m.on_day, m.source_kind, m.what, m.pence), 'none')
      from private.fin_cash_moves(p_org, p_company) m where m.source_kind ~ p_kinds and m.state <> 'left' $b$;
    create function pg_temp.flow(p_user uuid, p_org uuid, p_company uuid) returns jsonb language plpgsql as $b$
    declare o text := pg_temp.r(p_user, format('select public.fin_cash_flow(%L, %L)', p_org, p_company)); begin return case when o like '{%' then o::jsonb else jsonb_build_object('error', o) end; end $b$;
    create function pg_temp.gaps(p_user uuid, p_org uuid, p_company uuid) returns text language sql as $b$
      select coalesce(string_agg(concat_ws(' ', g ->> 'gap', g ->> 'detail', g ->> 'n'), ', ' order by g ->> 'gap', g ->> 'detail'), 'none') from jsonb_array_elements(pg_temp.flow(p_user, p_org, p_company) -> 'gaps') g where g ->> 'gap' ~ '^(link_|balance)' $b$;
    create function pg_temp.opt(p_user uuid, p_org uuid, p_link uuid, p jsonb) returns text language sql as $b$
      select pg_temp.r(p_user, format('select public.fin_link_options(%L, %L, %L, %L)', p_org, p_link, (select z.updated_at::text from private.fin_links z where z.id = p_link), p)) $b$;
    create function pg_temp.typed(p_user uuid, p_org uuid, p_company uuid, p_name text, p_day date, p_due date, p_net bigint, p_more jsonb default '{}') returns text language sql as $b$
      select pg_temp.r(p_user, format('select public.fin_save_bill(%L, %L)', p_org, jsonb_build_object('company_id', p_company, 'supplier_name', p_name, 'bill_date', p_day, 'due_date', p_due, 'line', 'admin', 'net_pence', p_net) || p_more)) $b$;
    -- answers: {"name here": "name in Xero" | "not" | "closed"}
    create function pg_temp.answer(p_user uuid, p_org uuid, p_company uuid, p jsonb, p_aal text default 'aal2') returns text language sql as $b$
      select pg_temp.r(p_user, format('select public.fin_link_sort_accounts(%L, %L, %L)', p_org, p_company, (
        select jsonb_agg(jsonb_build_object('account', a.id, 'is', case when e.value #>> '{}' in ('not', 'closed') then e.value #>> '{}' else 'there' end, 'there', t.id)) from jsonb_each(p) e join private.fin_bank_accounts a on a.company_id = p_company and a.name = e.key and a.archived_at is null
        left join private.fin_bank_accounts t on t.company_id = p_company and t.name = e.value #>> '{}' and t.archived_at is null)), p_aal) $b$;
    create function pg_temp.link(p_org uuid, p_company uuid, p_user uuid, p_external text, p_provider text default 'xero') returns uuid language plpgsql as $b$
    declare k uuid; o uuid;
    begin
      insert into public.integration_connections (organisation_id, provider, kind, status, created_by) values (p_org, p_provider, 'accounting', 'active', p_user) on conflict do nothing;
      select z.id into k from public.integration_connections z where z.organisation_id = p_org and z.provider = p_provider and z.location_id is null;
      insert into private.fin_links (organisation_id, company_id, connection_id, provider, external_id, external_name, connected_by, scopes) values (p_org, p_company, k, p_provider, p_external, initcap(p_external), p_user,
        '{accounting.reports.banksummary.read,accounting.invoices.read,accounting.contacts.read}') returning id into o;
      return o;
    end $b$;
  $f$;
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select y, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'fc-' || substr(y::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now() from unnest(array[uo, un, uh, ub, ud]) y;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;
  a := pg_temp.r(uo, format('select id from public.create_organisation(''FC A'', %L, ''{hotel}'', ''House'')', 'fc-a-' || sfx))::uuid;
  b := pg_temp.r(ub, format('select id from public.create_organisation(''FC B'', %L, ''{hotel}'', ''B hotel'')', 'fc-b-' || sfx))::uuid;
  d := pg_temp.r(ud, format('select id from public.create_organisation(''FC D'', %L, ''{hotel}'', ''D hotel'')', 'fc-d-' || sfx))::uuid;
  update public.organisations set is_demo = true where id = d;
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source) select o, 'module', 'finance', 'manual' from unnest(array[a, b, d]) o;
  insert into public.organisation_modules (organisation_id, module_key) select o, 'finance' from unnest(array[a, b, d]) o on conflict do nothing;
  select id into house from public.locations where organisation_id = a; insert into public.locations (organisation_id, name) values (a, 'Brasserie');
  insert into private.fin_companies (organisation_id, name) values (a, 'Alpha Ltd') returning id into co;
  insert into private.fin_companies (organisation_id, name) values (b, 'Beta Ltd') returning id into cob;
  insert into private.fin_companies (organisation_id, name) values (d, 'Demo Ltd') returning id into cod;
  insert into private.app_settings (key, value) values ('integrations_enabled', 'on'), ('integrations_allow_mocks', 'on') on conflict (key) do update set value = 'on';
  update private.integration_providers set enabled = true where key in ('xero', 'mock_xero');
  for x in select * from (values (un, 'no_pay', '{finance.view,finance.manage,finance.bills,finance.cash,finance.wage_totals,integrations.manage,locations.access_all,departments.access_all}'::text[], false),
      (uh, 'house_cash', '{finance.view,finance.bills,finance.cash,pay.manage}', true)) y(who, k, perms, one) loop
    insert into public.roles (organisation_id, key, name) values (a, x.k, x.k) returning id into i;
    insert into public.role_permissions (organisation_id, role_id, permission_key) select a, i, p.key from public.permissions p where p.key = any (x.perms);
    insert into public.memberships (organisation_id, user_id, role_id) values (a, x.who, i) returning id into i;
    if x.one then insert into public.employee_assignments (organisation_id, membership_id, location_id) values (a, i, house); end if;
  end loop;
  create or replace function private.org_today(org uuid) returns date language sql stable security definer set search_path = '' as $b$ select coalesce(nullif(current_setting('test.today', true), '')::date, current_date) $b$;
  perform set_config('test.today', today::text, true);
  insert into public.bank_holidays (organisation_id, holiday_on, name) select o, h::date, 'Bank holiday' from unnest(array[a, b, d]) o, unnest(array['2026-12-25', '2026-12-28', '2027-01-01']) h on conflict do nothing;
  insert into private.fin_account_map (organisation_id, location_id, account_key, line, area, left_out) values
    (a, null, 'food', 'stock_food', 'food_drink', false), (a, null, 'power', 'energy', 'shared', false), (a, null, 'office', 'admin', 'shared', false), (a, null, 'pay', 'wages', 'shared', false), (a, house, 'pay2', 'employer_costs', 'shared', false),
    (a, null, 'tax', 'tax', 'shared', false), (a, null, 'two', 'energy', 'shared', false), (a, house, 'two', 'admin', 'shared', false), (a, null, 'out', null, null, true), (b, null, 'odd', 'wages', 'shared', false);
  l := pg_temp.link(a, co, uo, 'alpha-' || sfx); lb := pg_temp.link(b, cob, ub, 'beta-' || sfx); ld := pg_temp.link(d, cod, ud, 'practice', 'mock_xero');

  -- 1 who may: the two that save are the service role's, the tables are nobody's
  v := '';
  foreach q in array array['fin_link_save_bank(uuid, text, date, jsonb, text)', 'fin_link_save_bills(uuid, text, jsonb, integer, text)'] loop
    if has_function_privilege('authenticated', 'public.' || q, 'execute') or has_function_privilege('anon', 'public.' || q, 'execute') or not has_function_privilege('service_role', 'public.' || q, 'execute') then v := v || ' ' || q; end if;
  end loop;
  if has_function_privilege('anon', 'public.fin_bills_kept(uuid)', 'execute') or not has_function_privilege('authenticated', 'public.fin_bills_kept(uuid)', 'execute') then v := v || ' fin_bills_kept'; end if;
  foreach q in array array['anon', 'authenticated', 'service_role'] loop if has_table_privilege(q, 'private.fin_link_bills', 'select, insert, update, delete') then v := v || ' table for ' || q; end if; end loop;
  if not (select c.relrowsecurity from pg_class c where c.oid = 'private.fin_link_bills'::regclass) then v := v || ' no RLS'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('1' || v); end if;

  -- 2 what is asked for: only what is switched on, and only with the permission that the sign-in gave
  v := '';
  j := pg_temp.claim(l); if j -> 'bank_day' <> 'null' or j -> 'bills_from' <> 'null' then v := v || ' before: ' || (j - 'months'); end if;
  r := pg_temp.opt(uo, a, l, '{"reads_bank": true}'); if r like 'ERR%' then v := v || ' ' || r; end if;
  j := pg_temp.claim(l); if j ->> 'bank_day' is distinct from '2027-01-03' or j -> 'bills_from' <> 'null' then v := v || ' bank: ' || (j - 'months'); end if;
  r := pg_temp.opt(uo, a, l, '{"bills_in": "provider", "bills_from": "2026-12-01"}'); if r like 'ERR%' then v := v || ' ' || r; end if;
  j := pg_temp.claim(l); if j ->> 'bills_from' is distinct from '2026-12-01' then v := v || ' bills: ' || (j - 'months'); end if;
  j := pg_temp.r(uo, format('select public.fin_links(%L) -> ''companies'' -> 0 -> ''link''', a))::jsonb; if j -> 'sign_in_for' <> '[]' or j ->> 'bills_from' <> '2026-12-01' then v := v || ' card: ' || j; end if;
  update private.fin_links set scopes = '{accounting.settings.read}' where id = l;
  j := pg_temp.claim(l); if j -> 'bank_day' <> 'null' or j -> 'bills_from' <> 'null' then v := v || ' without the permission: ' || (j - 'months'); end if;
  j := pg_temp.r(uo, format('select public.fin_links(%L) -> ''companies'' -> 0 -> ''link''', a))::jsonb; if j -> 'sign_in_for' <> '["bank", "bills"]' then v := v || ' card without: ' || j; end if;
  update private.fin_links set scopes = '{accounting.reports.banksummary.read,accounting.invoices}' where id = l;
  j := pg_temp.claim(l); if j ->> 'bank_day' is null or j ->> 'bills_from' is null then v := v || ' the wider permission: ' || (j - 'months'); end if;
  update private.fin_links set scopes = '{}', reads_bank = true where id = ld; j := pg_temp.claim(ld); if j ->> 'bank_day' is null then v := v || ' practice: ' || (j - 'months'); end if;
  if v = '' then passed := passed + 1; else fails := fails || ('2' || v); end if;

  -- 3 C4: where bills are kept changes with a date
  v := '';
  foreach q in array array['{"bills_in": "provider"}', '{"bills_in": "provider", "bills_from": null}', '{"bills_in": "provider", "bills_from": "soon"}', '{"bills_in": "provider", "bills_from": "2020-01-01"}', '{"bills_in": "provider", "bills_from": "2027-06-01"}', '{"bills_from": "2026-12-01"}', '{"bills_in": "taventra", "bills_from": "2026-12-01"}', '{"bills_in": "provider", "bills_from": 5}'] loop
    r := pg_temp.opt(uo, a, l, q::jsonb); if r not like 'ERR 22023%' then v := v || ' ' || q || ': ' || r; end if;
  end loop;
  r := pg_temp.opt(uo, a, l, '{"bills_in": "provider"}'); if r not like '%day%' then v := v || ' words: ' || r; end if;
  if (select bills_from from private.fin_links where id = l) is distinct from '2026-12-01' then v := v || ' changed by a refusal'; end if;
  if (select read_on from private.fin_links where id = l) is not null then v := v || ' waits for tomorrow'; end if;
  foreach u in array array[uh, ub] loop r := pg_temp.opt(u, a, l, '{"bills_in": "taventra"}'); if r not like nope then v := v || ' by another: ' || r; end if; end loop;
  if v = '' then passed := passed + 1; else fails := fails || ('3' || v); end if;

  -- 4 C1: a balance from Xero counts like a typed one and says where it came from. One with another name is asked about first
  v := '';
  r := pg_temp.r(uo, format('select public.fin_save_bank_account(%L, %L, null, ''My bank'', 50000)', a, co)); a1 := r::uuid;
  r := pg_temp.r(uo, format('select public.fin_save_balances(%L, %L, ''2026-12-20'', %L, true)', a, co, jsonb_build_array(jsonb_build_object('account_id', a1, 'amount_pence', 100)))); if r <> '' then v := v || ' typed: ' || r; end if;
  r := pg_temp.bank(l, 'x-1 1234567 Business Current 12345678'); if r <> 'saved' then v := v || ' ' || r; end if;
  r := pg_temp.answer(uo, a, co, '{"My bank": "Business Current"}'); if r <> '' then v := v || ' ' || r; end if;
  j := pg_temp.flow(uo, a, co);
  if j #> '{balance}' is null or j #>> '{balance,pence}' <> '1234567' or j #>> '{balance,on_day}' <> '2027-01-03' or j #>> '{balance,has_day}' <> 'true' or j #>> '{balance,overdraft}' <> '50000' or j ->> 'balance_from' is distinct from 'xero' then v := v || ' balance: ' || coalesce((j -> 'balance')::text, 'none') || coalesce(j ->> 'balance_from', ' null'); end if;
  if jsonb_array_length(j -> 'accounts') <> 1 or j #>> '{accounts,0,id}' <> a1::text or j #>> '{accounts,0,name}' <> 'My bank' or j #>> '{accounts,0,from}' is distinct from 'xero' then v := v || ' account: ' || (j -> 'accounts')::text; end if;
  if (select count(*) from private.fin_cash_copies z where z.company_id = co and z.made_on = today) <> 1 then v := v || ' no copy to compare with'; end if;
  -- the same again makes no second row; another amount does
  r := pg_temp.bank(l, 'x-1 1234567 Business Current'); if (select count(*) from private.fin_bank_balances z where z.account_id = a1) <> 2 then v := v || ' twice'; end if;
  r := pg_temp.bank(l, 'x-1 -2894 Business Current'); if pg_temp.flow(uo, a, co) #>> '{balance,pence}' <> '-2894' then v := v || ' overdrawn'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('4' || v); end if;

  -- 5 C2: what a person types for a day stays for that day, whatever is read after it; the next day is read again
  v := '';
  r := pg_temp.r(uo, format('select public.fin_save_balances(%L, %L, ''2027-01-03'', %L, true)', a, co, jsonb_build_array(jsonb_build_object('account_id', a1, 'amount_pence', 777)))); if r <> '' then v := v || r; end if;
  if pg_temp.flow(uo, a, co) #>> '{accounts,0,read}' is distinct from 'true' then v := v || ' typed once, and no longer known as read'; end if;
  if pg_temp.flow(uo, a, co) #>> '{balance,pence}' <> '777' then v := v || ' typed after'; end if;
  r := pg_temp.bank(l, 'x-1 5000'); j := pg_temp.flow(uo, a, co); if j #>> '{balance,pence}' <> '777' or j ->> 'balance_from' is not null then v := v || ' read after: ' || (j -> 'balance')::text; end if;
  r := pg_temp.r(uo, format('select public.fin_save_balances(%L, %L, ''2027-01-04'', %L, false)', a, co, jsonb_build_array(jsonb_build_object('account_id', a1, 'amount_pence', 888))));
  r := pg_temp.bank(l, 'x-1 5000'); if pg_temp.flow(uo, a, co) #>> '{balance,pence}' <> '888' then v := v || ' typed for today'; end if;
  perform set_config('test.today', '2027-01-06', true); r := pg_temp.bank(l, 'x-1 6000'); if pg_temp.flow(uo, a, co) #>> '{balance,pence}' <> '6000' then v := v || ' the next day: ' || (pg_temp.flow(uo, a, co) -> 'balance')::text; end if;
  perform set_config('test.today', today::text, true); delete from private.fin_bank_balances z where z.account_id = a1 and z.on_day >= '2027-01-03';
  if v = '' then passed := passed + 1; else fails := fails || ('5' || v); end if;

  -- 6 no balance from Xero is no balance, never £0, and never stays: type it, close the account, or Xero sends it again. A closed one stays closed
  v := '';
  r := pg_temp.bank(l, 'x-1 6000, x-2 - Savings'); j := pg_temp.flow(uo, a, co);
  if j -> 'balance' <> 'null' then v := v || ' a balance without one: ' || (j -> 'balance')::text; end if;
  if pg_temp.gaps(uo, a, co) !~ 'link_no_balance Savings 1' then v := v || ' not said: ' || pg_temp.gaps(uo, a, co); end if;
  select z.id into a2 from private.fin_bank_accounts z where z.company_id = co and z.external_id = 'x-2';
  r := pg_temp.bank(l, 'x-1 6000, x-2 0 Savings'); if pg_temp.flow(uo, a, co) #>> '{balance,pence}' <> '6000' or pg_temp.gaps(uo, a, co) ~ 'link_no_balance' then v := v || ' stuck when it is sent: ' || pg_temp.gaps(uo, a, co); end if;
  delete from private.fin_bank_balances z where z.account_id = a2; r := pg_temp.bank(l, 'x-1 6000, x-2 - Savings');
  r := pg_temp.r(uo, format('select public.fin_save_bank_account(%L, %L, %L, ''Savings'', 0, true)', a, co, a2)); if r like 'ERR%' then v := v || ' close: ' || r; end if;
  r := pg_temp.bank(l, 'x-1 6000, x-2 - Savings'); if pg_temp.flow(uo, a, co) #>> '{balance,pence}' <> '6000' or (select count(*) from private.fin_bank_accounts z where z.company_id = co and z.archived_at is null) <> 1 then v := v || ' closed here: ' || pg_temp.gaps(uo, a, co); end if;
  -- closed in Xero: gone here, and back as it was when Xero opens it again
  r := pg_temp.bank(l, 'x-1 6000, x-3 40 Petty'); r := pg_temp.bank(l, 'x-1 6000'); if pg_temp.flow(uo, a, co) #>> '{balance,pence}' <> '6000' then v := v || ' closed in Xero'; end if;
  r := pg_temp.bank(l, 'x-1 6000, x-3 50 Petty'); if pg_temp.flow(uo, a, co) #>> '{balance,pence}' <> '6050' then v := v || ' opened again: ' || (pg_temp.flow(uo, a, co) -> 'balance')::text; end if;
  r := pg_temp.bank(l, 'x-1 6000');
  -- an empty or broken answer changes nothing
  foreach q in array array['[]', '{}', '[{"id": "x-1", "pence": "much", "name": "B"}]', '[{"id": "x-1", "pence": "1", "name": "B"}, {"id": "x-1", "pence": "2", "name": "B"}]', '[{"pence": "1", "name": "B"}]'] loop
    perform pg_temp.claim(l); r := pg_temp.svc(format('select public.fin_link_save_bank(%L, ''w1'', ''2027-01-03'', %L)', l, q)); if r <> (case when q = '[]' then 'saved' else 'unreadable' end) then v := v || ' ' || q || ': ' || r; end if;
    if q = '[]' then
      if pg_temp.flow(uo, a, co) -> 'balance' <> 'null' then v := v || ' no accounts and a balance'; end if; r := pg_temp.bank(l, 'x-1 6000');
    end if;
    if pg_temp.flow(uo, a, co) #>> '{balance,pence}' is distinct from '6000' then v := v || ' changed by ' || q; end if;
  end loop;
  if (select z.bank_problem from private.fin_links z where z.id = l) is distinct from 'unreadable' then v := v || ' not written down'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('6' || v); end if;

  -- 7 several accounts typed before: each is joined or asked about, so that no money counts twice. One that a person adds later counts with its last balance
  v := '';
  foreach q in array array['Current', 'Deposit'] loop r := pg_temp.r(ub, format('select public.fin_save_bank_account(%L, %L, null, %L, 0)', b, cob, q)); end loop;
  select jsonb_agg(jsonb_build_object('account_id', z.id, 'amount_pence', 1000)) into j from private.fin_bank_accounts z where z.company_id = cob;
  r := pg_temp.r(ub, format('select public.fin_save_balances(%L, %L, ''2026-12-30'', %L, true)', b, cob, j)); r := pg_temp.opt(ub, b, lb, '{"reads_bank": true}');
  r := pg_temp.bank(lb, 'y-1 5000 Business, y-2 700 DEPOSIT'); r := pg_temp.answer(ub, b, cob, '{"Current": "Business"}'); if r <> '' then v := v || r; end if; j := pg_temp.flow(ub, b, cob); if j #>> '{balance,pence}' <> '5700' or jsonb_array_length(j -> 'accounts') <> 2 then v := v || ' twice: ' || (j -> 'balance')::text || (j -> 'accounts')::text; end if;
  r := pg_temp.r(ub, format('select public.fin_save_bank_account(%L, %L, null, ''Card machine'', 0)', b, cob));
  select jsonb_agg(jsonb_build_object('account_id', z.id, 'amount_pence', case when z.link_id is null then 30 else 1 end)) into j from private.fin_bank_accounts z where z.company_id = cob and z.archived_at is null;
  r := pg_temp.r(ub, format('select public.fin_save_balances(%L, %L, ''2027-01-02'', %L, true)', b, cob, j)); if r <> '' then v := v || r; end if;
  r := pg_temp.bank(lb, 'y-1 5000 Business, y-2 701 Deposit'); j := pg_temp.flow(ub, b, cob); if j #>> '{balance,pence}' is distinct from '5731' then v := v || ' one of their own: ' || (j -> 'balance')::text; end if;
  -- switched off: the accounts stay and are typed again
  r := pg_temp.opt(ub, b, lb, '{"reads_bank": false}'); if pg_temp.bank(lb, 'y-1 9 Business') <> 'gone' then v := v || ' read while off'; end if;
  if pg_temp.flow(ub, b, cob) #>> '{balance,pence}' is not distinct from '9' or jsonb_array_length(pg_temp.flow(ub, b, cob) -> 'accounts') <> 3 then v := v || ' off'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('7' || v); end if;

  -- 8 C3: open bills of Xero are in the cash flow once, and no bill of theirs can be typed here, with the reason
  v := '';
  r := pg_temp.typed(uo, a, co, 'Old Papers', '2026-11-20', '2027-01-15', 10000); if r like 'ERR%' then v := v || ' before the day: ' || r; end if; u := r::uuid;
  r := pg_temp.bills(l, jsonb_build_array(pg_temp.b('b1', 'Green Grocer', '2026-12-10', '2027-01-13', 12000, 2000, 'food 10000'), pg_temp.b('b2', 'Power Co', '2026-12-12', null, 24000, 4000, 'power 20000'),
    pg_temp.b('b3', 'Late Ltd', '2026-12-02', '2026-12-20', 6000, 1000, 'office 5000', '2026-12-28 1000'), pg_temp.b('b4', 'Before Ltd', '2026-11-30', '2027-01-20', 999, 0, 'office 999'), pg_temp.b('b5', 'Far Ltd', '2027-01-02', '2027-09-20', 999, 0, 'office 999')));
  if r <> 'saved' then v := v || ' ' || r; end if;
  r := pg_temp.moves(a, co, '^(link_|bill)'); if r <> 'link_bill Late Ltd 04/01 -5000, link_bill Power Co 11/01 -24000, link_bill Green Grocer 13/01 -12000, bill Old Papers 15/01 -10000' then v := v || ' moves: ' || r; end if;
  r := pg_temp.bills(l, jsonb_build_array(pg_temp.b('b1', 'Green Grocer', '2026-12-10', '2027-01-13', 12000, 2000, 'food 10000'))); if pg_temp.moves(a, co) <> 'link_bill Green Grocer 13/01 -12000' then v := v || ' read again: ' || pg_temp.moves(a, co); end if;
  foreach q in array array['2026-12-01', '2027-01-04'] loop r := pg_temp.typed(uo, a, co, 'New Ltd ' || q, q::date, null, 5000); if r not like 'ERR 22023 %Alpha Ltd%01/12/2026%Xero%' then v := v || ' typed: ' || r; end if; end loop;
  r := pg_temp.typed(uo, a, co, 'New Ltd', '2026-12-05', null, 5000, '{"is_credit": true}'); if r not like 'ERR 22023 %Xero%' then v := v || ' a credit note: ' || r; end if;
  r := pg_temp.typed(uo, a, null, 'New Ltd', '2026-12-05', null, 5000, jsonb_build_object('location_id', house)); if r not like 'ERR 22023 %Xero%' then v := v || ' by its property: ' || r; end if;
  -- an old one can be corrected, not moved to a day of Xero's
  r := pg_temp.typed(uo, a, co, 'Old Papers', '2026-11-21', '2027-01-15', 10000, jsonb_build_object('id', u, 'seen', (select z.updated_at::text from private.fin_bills z where z.id = u))); if r like 'ERR%' then v := v || ' corrected: ' || r; end if;
  r := pg_temp.typed(uo, a, co, 'Old Papers', '2026-12-21', '2027-01-15', 10000, jsonb_build_object('id', u, 'seen', (select z.updated_at::text from private.fin_bills z where z.id = u))); if r not like 'ERR 22023 %Xero%' then v := v || ' moved: ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('8' || v); end if;

  -- 9 C4: no bill on both sides. Typed bills of Xero's days don't count, nor do their payments, and the page says how many there are
  v := '';
  update private.fin_links set bills_in = 'taventra', bills_from = null where id = l; update private.fin_links set bills_back_at = null, bills_back = 0 where id = l;
  r := pg_temp.typed(uo, a, co, 'Both Ltd', '2026-12-15', '2027-01-18', 7000); if r like 'ERR%' then v := v || r; end if; i := r::uuid;
  if pg_temp.moves(a, co, '^(link_|bill)') <> 'bill Old Papers 15/01 -10000, bill Both Ltd 18/01 -7000' then v := v || ' kept here: ' || pg_temp.moves(a, co, '^(link_|bill)'); end if;
  r := pg_temp.opt(uo, a, l, '{"bills_in": "provider", "bills_from": "2026-12-01"}'); if r like 'ERR%' then v := v || r; end if;
  if pg_temp.gaps(uo, a, co) !~ 'link_not_read 1' then v := v || ' not read yet: ' || pg_temp.gaps(uo, a, co); end if;
  r := pg_temp.bills(l, jsonb_build_array(pg_temp.b('b9', 'Both Ltd', '2026-12-15', '2027-01-18', 7000, 0, 'office 7000')));
  if pg_temp.moves(a, co, '^(link_|bill)') <> 'bill Old Papers 15/01 -10000, link_bill Both Ltd 18/01 -7000' then v := v || ' both: ' || pg_temp.moves(a, co, '^(link_|bill)'); end if;
  if pg_temp.gaps(uo, a, co) !~ 'link_typed 2026-12-01 1' or pg_temp.gaps(uo, a, co) ~ 'link_not_read' then v := v || ' typed: ' || pg_temp.gaps(uo, a, co); end if;
  r := pg_temp.opt(uo, a, l, '{"bills_in": "provider", "bills_from": "2026-12-16"}'); if pg_temp.moves(a, co, '^(link_|bill)') <> 'bill Old Papers 15/01 -10000, bill Both Ltd 18/01 -7000' then v := v || ' a later day: ' || pg_temp.moves(a, co, '^(link_|bill)'); end if;
  r := pg_temp.opt(uo, a, l, '{"bills_in": "provider", "bills_from": "2026-12-01"}'); update private.fin_bills set voided_at = now(), voided_by = uo, void_reason = 'test' where id in (i, u);
  if v = '' then passed := passed + 1; else fails := fails || ('9' || v); end if;

  -- 10 C6: paid in Xero: off the list. What left the bank after the balance is taken off once, on its day; without a day on the day that it was first seen
  v := '';
  r := pg_temp.bills(l, jsonb_build_array(pg_temp.b('p1', 'Part Ltd', '2026-12-10', '2027-01-20', 10000, 0, 'office 10000', '2027-01-02 1000, 2027-01-04 2500'), pg_temp.b('p2', 'Undated Ltd', '2026-12-10', '2027-01-20', 5000, 0, 'office 5000', '- 2000')));
  if pg_temp.moves(a, co) <> 'link_payment Part Ltd 04/01 -2500, link_payment Undated Ltd 04/01 -2000, link_bill Part Ltd 20/01 -6500, link_bill Undated Ltd 20/01 -3000' then v := v || ' part: ' || pg_temp.moves(a, co); end if;
  perform set_config('test.today', '2027-01-06', true); r := pg_temp.bank(l, 'x-1 6000');
  r := pg_temp.bills(l, jsonb_build_array(pg_temp.b('p1', 'Part Ltd', '2026-12-10', '2027-01-20', 10000, 0, 'office 10000', '2027-01-02 1000, 2027-01-04 2500, 2027-01-06 6500'), pg_temp.b('p2', 'Undated Ltd', '2026-12-10', '2027-01-20', 5000, 0, 'office 5000', '- 2000')));
  if pg_temp.moves(a, co) <> 'link_payment Part Ltd 06/01 -6500, link_bill Undated Ltd 20/01 -3000' then v := v || ' the undated one keeps its day: ' || pg_temp.moves(a, co); end if;
  r := pg_temp.bills(l, jsonb_build_array(pg_temp.b('p2', 'Undated Ltd', '2026-12-10', '2027-01-20', 5000, 0, 'office 5000', '- 5000'))); if pg_temp.moves(a, co) <> 'link_payment Undated Ltd 06/01 -3000' then v := v || ' the rest of it: ' || pg_temp.moves(a, co); end if;
  -- a credit note used in Xero lowers what is owed, and no money left
  r := pg_temp.bills(l, jsonb_build_array(pg_temp.b('p3', 'Credited Ltd', '2026-12-10', '2027-01-20', 5000, 0, 'office 5000', '', 1500))); if pg_temp.moves(a, co) <> 'link_bill Credited Ltd 20/01 -1500' then v := v || ' credited: ' || pg_temp.moves(a, co); end if;
  r := pg_temp.bills(l, '[]'); if pg_temp.moves(a, co) <> 'none' then v := v || ' voided in Xero: ' || pg_temp.moves(a, co); end if;
  perform set_config('test.today', today::text, true); delete from private.fin_bank_balances z using private.fin_bank_accounts y where y.id = z.account_id and y.company_id = co and z.on_day > '2027-01-03';
  if v = '' then passed := passed + 1; else fails := fails || ('10' || v); end if;

  -- 11 by account: wages and company tax are in the forecast from elsewhere, so a bill of theirs is not; a mixed one counts without that part. Not matched: counted, and said when there is one
  v := '';
  r := pg_temp.bills(l, jsonb_build_array(pg_temp.b('w1', 'Payroll Ltd', '2026-12-10', '2027-01-20', 900000, 0, 'pay 900000'), pg_temp.b('w2', 'Pension Ltd', '2026-12-10', '2027-01-20', 80000, 0, 'pay2 80000'), pg_temp.b('w3', 'HMRC', '2026-12-10', '2027-01-20', 70000, 0, 'tax 70000'),
    pg_temp.b('w4', 'Mixed Ltd', '2026-12-10', '2027-01-20', 12001, 2000, 'pay 5000, office 5001')));
  if pg_temp.moves(a, co) <> 'link_bill Mixed Ltd 20/01 -6001' then v := v || ' wages: ' || pg_temp.moves(a, co); end if;
  if pg_temp.gaps(uo, a, co) ~ 'link_unmatched' then v := v || ' a notice for nothing'; end if;
  r := pg_temp.bills(l, jsonb_build_array(pg_temp.b('n1', 'New Account Ltd', '2026-12-10', '2027-01-20', 1000, 0, 'who 1000'), pg_temp.b('n2', 'Two Places Ltd', '2026-12-10', '2027-01-20', 1100, 0, 'two 1100'), pg_temp.b('n3', 'No Lines Ltd', '2026-12-10', '2027-01-20', 1200, 0, ''), pg_temp.b('n4', 'Left Out Ltd', '2026-12-10', '2027-01-20', 1300, 0, 'out 1300'),
    pg_temp.b('n5', 'Paid Ltd', '2026-12-10', '2027-01-20', 1400, 0, 'who 1400', '2026-12-20 1400')));
  if pg_temp.moves(a, co) <> 'link_bill Left Out Ltd 20/01 -1300, link_bill New Account Ltd 20/01 -1000, link_bill No Lines Ltd 20/01 -1200, link_bill Two Places Ltd 20/01 -1100' then v := v || ' not matched: ' || pg_temp.moves(a, co); end if;
  if pg_temp.gaps(uo, a, co) !~ 'link_unmatched 4' then v := v || ' not said: ' || pg_temp.gaps(uo, a, co); end if;
  if exists (select 1 from private.fin_cash_moves(a, co) m where m.source_kind = 'link_bill' and m.part is distinct from 'other') then v := v || ' part'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('11' || v); end if;

  -- 12 a monthly cost that was typed here and its bill in Xero are one cost: one bill takes off one of them, by line and price, the nearest day first, also when it is due next month
  v := '';
  foreach q in array array['Power A', 'Power B'] loop
    r := pg_temp.r(uo, format('select public.fin_save_regular_cost(%L, %L)', a, jsonb_build_object('name', q, 'line', 'energy', 'net_pence', 20000, 'vat_pence', 4000, 'from_month', '2027-01-01', 'to_month', '2027-02-01', 'pay_day', 20, 'company_id', co))); if r like 'ERR%' then v := v || ' ' || r; end if; end loop;
  if pg_temp.moves(a, co, '^regular$') <> 'regular Power A 20/01 -24000, regular Power B 20/01 -24000, regular Power A 19/02 -24000, regular Power B 19/02 -24000' then v := v || ' before: ' || pg_temp.moves(a, co, '^regular$'); end if;
  r := pg_temp.bills(l, jsonb_build_array(pg_temp.b('r1', 'Power Co', '2027-01-02', '2027-01-25', 24000, 4000, 'power 20000')));
  select count(*) into n from private.fin_cash_moves(a, co) m where m.source_kind = 'regular'; if n <> 3 or pg_temp.moves(a, co) <> 'link_bill Power Co 25/01 -24000' or pg_temp.moves(a, co, '^regular$') !~ '20/01 -24000, regular Power A 19/02' then v := v || ' one: ' || pg_temp.moves(a, co, '^regular$'); end if;
  r := pg_temp.bills(l, jsonb_build_array(pg_temp.b('r1', 'Power Co', '2027-01-02', '2027-02-15', 24000, 4000, 'power 20000'), pg_temp.b('r2', 'Power Co', '2027-01-03', '2027-02-16', 24000, 4000, 'power 20000'), pg_temp.b('r3', 'Power Co', '2027-01-03', '2027-02-17', 24000, 4000, 'power 20000')));
  select count(*) into n from private.fin_cash_moves(a, co) m where m.source_kind = 'regular'; if n <> 1 then v := v || ' due next month: ' || pg_temp.moves(a, co, '^regular$'); end if;
  -- already paid in Xero: the monthly cost doesn't come back
  r := pg_temp.bills(l, jsonb_build_array(pg_temp.b('r1', 'Power Co', '2027-01-02', '2027-01-20', 24000, 4000, 'power 20000', '2027-01-03 24000'))); select count(*) into n from private.fin_cash_moves(a, co) m where m.source_kind = 'regular'; if n <> 3 then v := v || ' paid: ' || n; end if;
  -- another price, another line, not matched, or a mixed bill: nothing is taken off
  r := pg_temp.bills(l, jsonb_build_array(pg_temp.b('r1', 'Power Co', '2027-01-02', '2027-01-20', 24001, 4000, 'power 20001'), pg_temp.b('r2', 'Power Co', '2027-01-02', '2027-01-20', 24000, 4000, 'office 20000'), pg_temp.b('r3', 'Power Co', '2027-01-02', '2027-01-20', 24000, 4000, 'who 20000'), pg_temp.b('r4', 'Power Co', '2027-01-02', '2027-01-20', 24000, 4000, 'power 10000, office 10000')));
  select count(*) into n from private.fin_cash_moves(a, co) m where m.source_kind = 'regular'; if n <> 4 then v := v || ' others: ' || n; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('12' || v); end if;

  -- 13 a budget: what Xero's bills cover is not expected once more, and a bill that stands for a monthly cost covers it once. Accounts that were read say more than the open bills
  v := '';
  insert into private.fin_bank_balances (account_id, on_day, amount_pence) select z.id, '2027-01-03', 0 from private.fin_bank_accounts z where z.company_id = co and z.archived_at is null and not exists (select 1 from private.fin_bank_balances y where y.account_id = z.id and y.on_day = '2027-01-03');
  r := pg_temp.bills(l, '[]');
  create or replace function private.fin_cash_budget(p_org uuid, p_company uuid, p_month date) returns table(location_id uuid, area text, line text, section text, pence bigint) language sql stable security definer set search_path = '' as $b$
    select null::uuid, 'shared', 'energy', 'overheads', 60000::bigint where p_month = '2027-01-01' $b$;
  if pg_temp.moves(a, co, '^budget$') <> 'budget energy 02/03 -20000' then v := v || ' before: ' || pg_temp.moves(a, co, '^budget$'); end if;   -- 600.00 less two monthly costs of 200.00
  r := pg_temp.bills(l, jsonb_build_array(pg_temp.b('g1', 'Power Co', '2027-01-02', '2027-01-20', 24000, 4000, 'power 20000'))); if pg_temp.moves(a, co, '^budget$') !~ 'budget energy 02/03 -20000' then v := v || ' stands for a monthly cost: ' || pg_temp.moves(a, co, '^budget$'); end if;
  r := pg_temp.bills(l, jsonb_build_array(pg_temp.b('g1', 'Oil Co', '2027-01-02', '2027-01-20', 18000, 3000, 'power 15000'))); if pg_temp.moves(a, co, '^budget$') !~ 'budget energy 02/03 -5000' then v := v || ' covered: ' || pg_temp.moves(a, co, '^budget$'); end if;
  r := pg_temp.bills(l, jsonb_build_array(pg_temp.b('g1', 'Oil Co', '2027-01-02', '2027-01-20', 18000, 3000, 'power 15000', '2027-01-03 18000'))); if pg_temp.moves(a, co, '^budget$') !~ 'budget energy 02/03 -5000' then v := v || ' covered and paid: ' || pg_temp.moves(a, co, '^budget$'); end if;
  q := pg_get_functiondef('private.fin_cash_records(uuid,uuid,date,date)'::regprocedure);
  create or replace function private.fin_cash_records(p_org uuid, p_company uuid, p_from date, p_to date) returns setof private.fin_row language sql stable security definer set search_path = '' as $b$
    select x from jsonb_populate_recordset(null::private.fin_row, '[{"line": "energy", "area": "shared", "amount_pence": 58000, "source": "accounts"}, {"line": "energy", "area": "shared", "amount_pence": 1, "source": "bills"}]') x where p_from = '2027-01-01' $b$;
  if pg_temp.moves(a, co, '^budget$') !~ 'budget energy 02/03 -2000$' then v := v || ' the books say more: ' || pg_temp.moves(a, co, '^budget$'); end if;
  execute q;
  if v = '' then passed := passed + 1; else fails := fails || ('13' || v); end if;

  -- 14 VAT: by the dates of the bills, or by what was paid and will be; the VAT of a monthly cost that is a bill of Xero counts once
  v := '';
  update private.fin_regular_costs set to_month = from_month - interval '1 month' where organisation_id = a;
  create or replace function private.fin_cash_budget(p_org uuid, p_company uuid, p_month date) returns table(location_id uuid, area text, line text, section text, pence bigint) language sql stable security definer set search_path = '' as $b$ select null::uuid, 'x', 'x', 'x', 0::bigint where false $b$;
  r := pg_temp.r(uo, format('select public.fin_save_cash_settings(%L, %L, %L)', a, co, '{"vat_scheme": "standard", "vat_every": 3, "vat_quarter": 3}')); if r like 'ERR%' then v := v || r; end if;
  r := pg_temp.bills(l, jsonb_build_array(pg_temp.b('v1', 'Green Grocer', '2026-12-10', '2027-01-20', 12000, 2000, 'food 10000', '2026-12-30 3000'), pg_temp.b('v2', 'Green Grocer', '2026-12-11', '2027-01-20', 6000, 1000, 'food 5000', '2026-12-30 6000'), pg_temp.b('v3', 'Green Grocer', '2027-01-02', '2027-01-20', 6000, 1000, 'food 5000')));
  select string_agg(m.what || ' ' || m.pence, ', ' order by m.what) into r from private.fin_cash_moves(a, co) m where m.source_kind = 'vat'; if r is distinct from '2026-12-01 3000' then v := v || ' by date: ' || coalesce(r, 'none'); end if;
  r := pg_temp.r(uo, format('select public.fin_save_cash_settings(%L, %L, %L)', a, co, '{"vat_scheme": "cash", "vat_every": 3, "vat_quarter": 3}')); if r like 'ERR%' then v := v || r; end if;
  select string_agg(m.what || ' ' || m.pence, ', ' order by m.what) into r from private.fin_cash_moves(a, co) m where m.source_kind = 'vat'; if r is distinct from '2026-12-01 1500' then v := v || ' by payment: ' || coalesce(r, 'none'); end if;
  if v = '' then passed := passed + 1; else fails := fails || ('14' || v); end if;

  -- 15 one bill that can't be read is left out and counted; credit notes are not read, and that is said; an old or a broken reading is said, and what was there stays
  v := '';
  r := pg_temp.bills(l, jsonb_build_array(pg_temp.b('s1', 'Good Ltd', '2026-12-10', '2027-01-20', 1000, 0, 'office 1000'), pg_temp.b('s2', 'No Day Ltd', null, '2027-01-20', 1000, 0, 'office 1000')), 2);
  if r <> 'saved' or pg_temp.moves(a, co) <> 'link_bill Good Ltd 20/01 -1000' or pg_temp.gaps(uo, a, co) !~ 'link_credits 1' or pg_temp.gaps(uo, a, co) !~ 'link_skipped 3' then v := v || ' skipped: ' || r || pg_temp.gaps(uo, a, co); end if;
  perform pg_temp.claim(l);
  foreach q in array array['{}', '"x"', '5'] loop r := pg_temp.svc(format('select public.fin_link_save_bills(%L, ''w1'', %L, 0)', l, q)); if r <> 'unreadable' or pg_temp.moves(a, co) <> 'link_bill Good Ltd 20/01 -1000' then v := v || ' ' || q || ': ' || r; end if; end loop;
  r := pg_temp.svc(format('select public.fin_link_save_bills(%L, ''w1'', null, 0, ''permission'')', l)); if r <> 'permission' or (select z.bills_problem from private.fin_links z where z.id = l) is distinct from 'permission' then v := v || ' permission: ' || r; end if;
  update private.fin_links set bills_read_at = now() - interval '3 days' where id = l; if pg_temp.gaps(uo, a, co) !~ 'link_old [0-9-]{10} 3' then v := v || ' old: ' || pg_temp.gaps(uo, a, co); end if;
  r := pg_temp.bills(l, jsonb_build_array(pg_temp.b('s1', 'Good Ltd', '2026-12-10', '2027-01-20', 1000, 0, 'office 1000'))); if pg_temp.gaps(uo, a, co) ~ 'link_(old|skipped)' or (select z.bills_problem from private.fin_links z where z.id = l) is not null then v := v || ' stays: ' || pg_temp.gaps(uo, a, co); end if;
  if v = '' then passed := passed + 1; else fails := fails || ('15' || v); end if;

  -- 16 C5: the cash flow's own rules stay: finance.cash, the whole business and pay
  v := '';
  r := pg_temp.bills(l, jsonb_build_array(pg_temp.b('h1', 'Payroll Ltd', '2026-12-10', '2027-01-20', 777111, 0, 'pay 777111'), pg_temp.b('h2', 'Secret Ltd', '2026-12-10', '2027-01-20', 888222, 0, 'who 888222')), 1);
  foreach u in array array[un, uh, ub, ud] loop
    r := pg_temp.r(u, format('select public.fin_cash_flow(%L, %L)', a, co)); if r not like nope then v := v || ' cash flow: ' || left(r, 80); end if;
    r := pg_temp.r(u, format('select public.fin_cash_setup(%L, %L)', a, co)); if r not like nope then v := v || ' set-up: ' || left(r, 80); end if;
  end loop;
  -- and she who manages the connection learns nothing from it: no amount, no name, no count
  r := pg_temp.r(un, format('select public.fin_links(%L)', a)) || pg_temp.r(un, format('select public.fin_link_waiting(%L)', a)) || pg_temp.r(un, format('select public.fin_bills_kept(%L)', a)) || pg_temp.typed(un, a, co, 'Payroll Ltd', '2026-12-10', null, 777111);
  if r ~ '777111|888222|Payroll|Secret|unmatched|skipped|bills_open|"n"' or r not like '%Alpha Ltd%' then v := v || ' she reads: ' || r; end if;
  j := pg_temp.r(un, format('select public.fin_links(%L) #> ''{companies,0,link}''', a))::jsonb; u := null;
  r := pg_temp.bills(l, '[]'); if pg_temp.r(un, format('select public.fin_links(%L) #> ''{companies,0,link}''', a))::jsonb - 'bills_read_at' is distinct from j - 'bills_read_at' then v := v || ' the card changes with the number of bills'; end if;
  if (pg_temp.r(un, 'select count(*) from private.fin_link_bills') || pg_temp.r(uo, 'select count(*) from private.fin_link_bills')) !~ '^ERR 42501.*ERR 42501' then v := v || ' table'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('16' || v); end if;

  -- 17 the reason on the form, for who may type bills
  v := '';
  r := pg_temp.r(uo, format('select public.fin_bills_kept(%L)', a)); if r::jsonb is distinct from jsonb_build_array(jsonb_build_object('company', co, 'name', 'Alpha Ltd', 'provider', 'xero', 'from', '2026-12-01')) then v := v || ' ' || r; end if;
  if pg_temp.r(uh, format('select public.fin_bills_kept(%L)', a)) like 'ERR%' then v := v || ' Hal'; end if;
  if pg_temp.r(ub, format('select public.fin_bills_kept(%L)', a)) not like nope or pg_temp.r(ub, format('select public.fin_bills_kept(%L)', b)) <> '[]' then v := v || ' another business'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('17' || v); end if;

  -- 18 moved back: Xero's bills no longer count, and "add your unpaid bills" counts down as they are typed
  v := '';
  r := pg_temp.bills(l, jsonb_build_array(pg_temp.b('m1', 'One Ltd', '2026-12-10', '2027-01-20', 1000, 0, 'office 1000'), pg_temp.b('m2', 'Two Ltd', '2026-12-10', '2027-01-20', 1000, 0, 'pay 1000'), pg_temp.b('m3', 'Three Ltd', '2026-12-10', '2027-01-20', 1000, 0, 'office 1000', '2026-12-20 1000')));
  r := pg_temp.opt(uo, a, l, '{"bills_in": "taventra"}'); if r like 'ERR%' then v := v || r; end if;
  if pg_temp.moves(a, co) <> 'none' or exists (select 1 from private.fin_link_bills z where z.link_id = l) then v := v || ' still count: ' || pg_temp.moves(a, co); end if;
  if pg_temp.gaps(uo, a, co) !~ 'link_back 2' or pg_temp.gaps(uo, a, co) ~ 'link_(credits|typed|not_read)' then v := v || ' said: ' || pg_temp.gaps(uo, a, co); end if;
  r := pg_temp.typed(uo, a, co, 'One Ltd', '2026-12-10', '2027-01-20', 1000); if r like 'ERR%' then v := v || ' typed again: ' || r; end if; if pg_temp.gaps(uo, a, co) !~ 'link_back 1' then v := v || ' one typed: ' || pg_temp.gaps(uo, a, co); end if;
  r := pg_temp.typed(uo, a, co, 'Two Ltd', '2026-12-11', '2027-01-20', 1000); if pg_temp.gaps(uo, a, co) ~ 'link_back' then v := v || ' stays: ' || pg_temp.gaps(uo, a, co); end if;
  if pg_temp.bills(l, '[]') <> 'gone' then v := v || ' read after'; end if;
  update private.fin_bills set voided_at = now(), voided_by = uo, void_reason = 'test' where organisation_id = a and voided_at is null;
  if v = '' then passed := passed + 1; else fails := fails || ('18' || v); end if;

  -- 19 sign in again: what was read last still counts and its age is said. Disconnected: nothing of Xero's stays, and the notice goes when what was unpaid is typed in
  v := '';
  r := pg_temp.opt(uo, a, l, '{"bills_in": "provider", "bills_from": "2026-12-01", "reads_bank": true}'); r := pg_temp.bank(l, 'x-1 6000'); r := pg_temp.bills(l, jsonb_build_array(pg_temp.b('e1', 'End Ltd', '2026-12-10', '2027-01-20', 1000, 0, 'office 1000')));
  update private.fin_links set status = 'sign_in_again', lost_at = now() where id = l; if pg_temp.moves(a, co) <> 'link_bill End Ltd 20/01 -1000' then v := v || ' sign in again: ' || pg_temp.moves(a, co); end if;
  r := pg_temp.r(uo, format('select public.fin_link_end(%L, %L)', a, l)); if r like 'ERR%' then v := v || r; end if;
  if pg_temp.moves(a, co) <> 'none' or exists (select 1 from private.fin_link_bills z where z.link_id = l) or exists (select 1 from private.fin_bank_accounts z where z.link_id = l) then v := v || ' stays'; end if;
  if pg_temp.r(uo, format('select public.fin_bills_kept(%L)', a)) <> '[]' or pg_temp.typed(uo, a, co, 'End Ltd', '2026-12-10', '2027-01-20', 1000) like 'ERR%' then v := v || ' can''t be typed'; end if;
  if pg_temp.gaps(uo, a, co) ~ 'link_' then v := v || ' notices: ' || pg_temp.gaps(uo, a, co); end if;
  j := pg_temp.flow(uo, a, co); if j #>> '{balance,pence}' <> '6000' then v := v || ' the last balance'; end if;
  r := pg_temp.r(uo, format('select public.fin_save_balances(%L, %L, ''2027-01-04'', (select jsonb_agg(jsonb_build_object(''account_id'', z ->> ''id'', ''amount_pence'', 5)) from jsonb_array_elements(%L::jsonb) z), true)', a, co, j -> 'accounts')); if r <> '' or pg_temp.flow(uo, a, co) #>> '{balance,pence}' <> '5' then v := v || ' typed again: ' || r; end if;
  -- connected again: the same accounts, not new ones
  l := pg_temp.link(a, co, uo, 'alpha-' || sfx); update private.fin_links set reads_bank = true where id = l; n := (select count(*) from private.fin_bank_accounts z where z.company_id = co);
  perform set_config('test.today', '2027-01-06', true); r := pg_temp.bank(l, 'x-1 7000'); if (select count(*) from private.fin_bank_accounts z where z.company_id = co) <> n or pg_temp.flow(uo, a, co) #>> '{balance,pence}' <> '7000' then v := v || ' connected again: ' || r || (pg_temp.flow(uo, a, co) -> 'accounts')::text; end if;
  perform set_config('test.today', today::text, true);
  if v = '' then passed := passed + 1; else fails := fails || ('19' || v); end if;

  -- 20 only the worker that has it, only while it is switched on and connected; nobody else's company
  v := '';
  perform pg_temp.opt(uo, a, l, '{"bills_in": "provider", "bills_from": "2026-12-01"}'); perform pg_temp.claim(l);
  if pg_temp.bank(l, 'x-1 1', '2027-01-03', 'w2') <> 'gone' or pg_temp.bills(l, '[]', 0, 'w2') <> 'gone' then v := v || ' another worker'; end if;
  update private.app_settings set value = 'off' where key = 'integrations_enabled'; if pg_temp.bank(l, 'x-1 1', '2027-01-03', 'w1 ') <> 'gone' or pg_temp.svc(format('select public.fin_link_save_bills(%L, ''w1'', ''[]'', 0)', l)) <> 'gone' then v := v || ' while off'; end if; update private.app_settings set value = 'on' where key = 'integrations_enabled';
  foreach q in array array['2027-01-05', '2026-11-01'] loop if pg_temp.svc(format('select public.fin_link_save_bank(%L, ''w1'', %L, ''[]'')', l, q)) not like 'ERR 22023%' then v := v || ' a day: ' || q; end if; end loop;
  r := pg_temp.bills(l, jsonb_build_array(pg_temp.b('same', 'Of A', '2026-12-10', '2027-01-20', 1000, 0, 'odd 1000'))); perform pg_temp.opt(ub, b, lb, '{"bills_in": "provider", "bills_from": "2026-12-01"}'); r := pg_temp.bills(lb, jsonb_build_array(pg_temp.b('same', 'Of B', '2026-12-10', '2027-01-20', 1000, 0, 'who 1000')));
  if pg_temp.moves(a, co) <> 'link_bill Of A 20/01 -1000' or pg_temp.moves(b, cob) <> 'link_bill Of B 20/01 -1000' then v := v || ' mixed up: ' || pg_temp.moves(a, co) || ' / ' || pg_temp.moves(b, cob); end if;   -- B's own matching of "odd" says nothing in A
  insert into private.fin_companies (organisation_id, name) values (a, 'Second Ltd') returning id into co2; if pg_temp.moves(a, co2) <> 'none' or pg_temp.typed(uo, a, co2, 'Mine', '2026-12-10', null, 500) like 'ERR%' then v := v || ' the second company'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('20' || v); end if;

  -- 21 the demo reads the practice system in the same way; nothing that is written down holds an amount, a supplier or an account
  v := '';
  r := pg_temp.opt(ud, d, ld, '{"bills_in": "provider", "bills_from": "2026-12-01", "reads_bank": true}'); if r like 'ERR%' then v := v || r; end if;
  r := pg_temp.bank(ld, 'x-1 4321') || pg_temp.bills(ld, jsonb_build_array(pg_temp.b('d1', 'Practice Ltd', '2026-12-10', '2027-01-20', 1000, 0, 'who 1000'))); if r <> 'savedsaved' or pg_temp.flow(ud, d, cod) #>> '{balance,pence}' <> '4321' or pg_temp.moves(d, cod) not like 'link_bill Practice%' then v := v || ' demo: ' || r; end if;
  if pg_temp.flow(ud, d, cod) ->> 'balance_from' is distinct from 'xero' then v := v || ' its name'; end if;
  if exists (select 1 from public.audit_logs z where z.organisation_id in (a, b, d) and z::text ~ 'Payroll Ltd|Secret|777111|888222|1234567|Green Grocer') then v := v || ' audit: ' || (select z::text from public.audit_logs z where z.organisation_id in (a, b, d) and z::text ~ 'Payroll Ltd|Secret|777111|888222|1234567|Green Grocer' limit 1); end if;
  if exists (select 1 from cron.job z where z.command ~ 'fin_link_(save|night)') then v := v || ' scheduled'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('21' || v); end if;

  -- 22 a year of a busy hotel: 2,500 bills in well under the time that a page has
  v := '';
  select jsonb_agg(pg_temp.b('k' || g, 'Supplier ' || g % 90, '2026-12-01'::date + g % 34, '2027-01-04'::date + g % 60, 12000 + g, 2000, 'food ' || 6000 + g || ', office 4000', case when g % 3 > 0 then '2026-12-20 ' || 12000 + g else '' end)) into j from generate_series(1, 2500) g;
  -- with the worst that statistics can say: a table that was emptied (everybody disconnected) counts as no rows, however many come
  perform pg_temp.bills(l, j); delete from private.fin_link_bills; analyze private.fin_link_bills;
  declare t0 timestamptz := clock_timestamp(); t1 timestamptz; begin
    r := pg_temp.bills(l, j); t1 := clock_timestamp(); perform pg_temp.flow(uo, a, co);
    if r <> 'saved' or t1 - t0 > interval '5 seconds' or clock_timestamp() - t1 > interval '4 seconds' then v := v || ' ' || r || ' saved in ' || (t1 - t0) || ', opened in ' || (clock_timestamp() - t1); end if;
    raise notice 'saved in %, opened in %', t1 - t0, clock_timestamp() - t1;
    -- the first reading can bring a year and a half of paid bills: once the time grew with the square of their number, and past the database's 8 seconds it would never have been saved
    begin
      t0 := clock_timestamp(); r := pg_temp.bills(l, (select jsonb_agg(z || jsonb_build_object('id', 'm' || g || (z ->> 'id'))) from generate_series(1, 4) g, jsonb_array_elements(j) z)); raise notice '10,000 saved in %', clock_timestamp() - t0;
      if r <> 'saved' or (select count(*) from private.fin_link_bills z where z.link_id = l) <> 10000 or clock_timestamp() - t0 > interval '4 seconds' then v := v || ' 10,000: ' || r || ' in ' || (clock_timestamp() - t0); end if;
      raise exception 'back' using errcode = 'ZZ001';
    exception when sqlstate 'ZZ001' then null; end;
  end;
  if v = '' then passed := passed + 1; else fails := fails || ('22' || v); end if;

  -- From here on each check has a business of its own: z.u owns z.o; company z.c, property z.h, connection z.l; balances and bills (from 01/12/2026) are read from Xero
  execute $f$
    create function pg_temp.biz(p_sfx text, out u uuid, out o uuid, out c uuid, out h uuid, out l uuid) language plpgsql as $b$
    begin
      u := gen_random_uuid();
      insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at) values (u, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'fx-' || substr(u::text, 1, 13) || '-' || p_sfx || '@example.test', now(), now(), now());
      insert into public.access_grants (email) select email from auth.users where id = u on conflict do nothing;
      o := pg_temp.r(u, format('select id from public.create_organisation(''FX'', %L, ''{hotel}'', ''Inn'')', 'fx-' || substr(u::text, 1, 13)))::uuid;
      insert into public.subscription_entitlements (organisation_id, kind, module_key, source) select o, 'module', m, 'manual' from unnest(array['finance', 'stock']) m;
      insert into public.organisation_modules (organisation_id, module_key) select o, m from unnest(array['finance', 'stock']) m on conflict do nothing;
      select z.id into h from public.locations z where z.organisation_id = o;
      insert into private.fin_companies (organisation_id, name) values (o, 'Inn Ltd') returning id into c;
      insert into public.bank_holidays (organisation_id, holiday_on, name) select o, d::date, 'Bank holiday' from unnest(array['2026-12-25', '2026-12-28', '2027-01-01']) d on conflict do nothing;
      insert into private.fin_account_map (organisation_id, location_id, account_key, line, area, left_out) values (o, null, 'food', 'stock_food', 'food_drink', false), (o, null, 'power', 'energy', 'shared', false), (o, null, 'office', 'admin', 'shared', false);
      l := pg_temp.link(o, c, u, 'inn-' || u);
      update private.fin_links z set reads_bank = true, bills_in = 'provider', bills_from = '2026-12-01' where z.id = l;
    end $b$;
    create function pg_temp.acc(p_user uuid, p_org uuid, p_company uuid, p_name text) returns uuid language sql as $b$ select pg_temp.r(p_user, format('select public.fin_save_bank_account(%L, %L, null, %L, 0)', p_org, p_company, p_name))::uuid $b$;
    -- "account pence" of one day, by the accounts' names
    create function pg_temp.bal(p_user uuid, p_org uuid, p_company uuid, p_day date, p jsonb, p_has boolean default true) returns text language sql as $b$
      select pg_temp.r(p_user, format('select public.fin_save_balances(%L, %L, %L, %L, %L)', p_org, p_company, p_day, (select jsonb_agg(jsonb_build_object('account_id', a.id, 'amount_pence', e.value::text::bigint)) from jsonb_each(p) e join private.fin_bank_accounts a on a.company_id = p_company and a.name = e.key and a.archived_at is null), p_has)) $b$;
    create function pg_temp.regular(p_user uuid, p_org uuid, p_company uuid, p_name text, p_net bigint, p_vat bigint, p_from date, p_to date, p_day integer) returns text language sql as $b$
      select pg_temp.r(p_user, format('select public.fin_save_regular_cost(%L, %L)', p_org, jsonb_build_object('name', p_name, 'line', 'energy', 'net_pence', p_net, 'vat_pence', p_vat, 'from_month', p_from, 'to_month', p_to, 'pay_day', p_day, 'company_id', p_company))) $b$;
    create function pg_temp.open_accounts(p_company uuid) returns text language plpgsql as $b$
    declare o text; begin
      execute 'select string_agg(a.name, '', '' order by a.name) from private.fin_accounts_open($1) x join private.fin_bank_accounts a on a.id = x' into o using p_company; return coalesce(o, 'none');
    exception when undefined_function then return 'nobody is asked'; end $b$;
  $f$;

  -- 23 nothing that was typed is closed by a reading. The same name joins; about the others a person is asked once, and until then there is no figure that may count money twice
  v := '';
  select * into x from pg_temp.biz(sfx);
  perform pg_temp.acc(x.u, x.o, x.c, q1) from unnest(array['Petty cash', 'Current', 'Deposit']) q1;
  r := pg_temp.bal(x.u, x.o, x.c, '2027-01-02', '{"Petty cash": 5000, "Current": 100, "Deposit": 200}'); if r <> '' then v := v || ' typed: ' || r; end if;
  if pg_temp.open_accounts(x.c) <> 'none' or pg_temp.flow(x.u, x.o, x.c) #>> '{balance,pence}' <> '5300' then v := v || ' asked before the first reading'; end if;
  r := pg_temp.bank(x.l, 'y-1 500000 CURRENT, y-2 250000 Savings pot');
  if r <> 'saved' or (select count(*) from private.fin_bank_accounts y where y.company_id = x.c and y.archived_at is null) <> 4 or exists (select 1 from private.fin_bank_accounts y where y.company_id = x.c and y.archived_at is not null) then
    v := v || ' closed: ' || coalesce((select string_agg(y.name, ', ' order by y.name) from private.fin_bank_accounts y where y.company_id = x.c and y.archived_at is not null), 'none'); end if;
  if pg_temp.open_accounts(x.c) <> 'Deposit, Petty cash' then v := v || ' to ask: ' || pg_temp.open_accounts(x.c); end if;
  j := pg_temp.flow(x.u, x.o, x.c); if j -> 'balance' is distinct from 'null' or pg_temp.gaps(x.u, x.o, x.c) !~ 'link_accounts Deposit, Petty cash 2' or pg_temp.gaps(x.u, x.o, x.c) ~ '(^|, )balance ' then v := v || ' a figure before the answer: ' || (j -> 'balance')::text || pg_temp.gaps(x.u, x.o, x.c); end if;
  if (select count(*) from private.fin_cash_copies y where y.company_id = x.c and y.days ->> '2027-01-04' <> '5300') > 0 then v := v || ' a copy with it'; end if;
  foreach q in array array['{"Deposit": "Savings pot"}', '{"Deposit": "Savings pot", "Petty cash": "Savings pot"}', '{"Deposit": "Current", "Petty cash": "not"}', '{"Deposit": "Petty cash", "Petty cash": "not"}', '{"Deposit": "Nowhere", "Petty cash": "not"}'] loop
    r := pg_temp.answer(x.u, x.o, x.c, q::jsonb); if r not like 'ERR 22023%' then v := v || ' ' || q || ': ' || r; end if; end loop;
  if pg_temp.answer(x.u, x.o, x.c, '{"Deposit": "Savings pot", "Petty cash": "not"}', 'aal1') not like nope or pg_temp.answer(uo, x.o, x.c, '{"Deposit": "Savings pot", "Petty cash": "not"}') not like nope or pg_temp.r(x.u, format('select public.fin_link_sort_accounts(%L, %L, ''[]'')', x.o, x.c), 'aal2', 'anon') not like nope then v := v || ' answered by another'; end if;
  if pg_temp.r(un, format('select public.fin_link_accounts(%L)', a)) not like nope or pg_temp.r(uh, format('select public.fin_link_accounts(%L)', a)) not like nope or pg_temp.r(x.u, format('select public.fin_link_accounts(%L)', x.o), 'aal1') not like nope or pg_temp.r(x.u, format('select public.fin_link_accounts(%L)', x.o), 'aal2', 'anon') not like nope then v := v || ' names for who has no cash flow'; end if;
  r := pg_temp.r(x.u, format('select public.fin_link_accounts(%L)', x.o)); if r !~ 'Deposit' or r !~ 'Savings pot' or r ~ 'CURRENT|500000|250000' then v := v || ' asks: ' || r; end if;
  r := pg_temp.answer(x.u, x.o, x.c, '{"Deposit": "Savings pot", "Petty cash": "not"}'); if r <> '' then v := v || ' answer: ' || r; end if;
  j := pg_temp.flow(x.u, x.o, x.c);
  if j #>> '{balance,pence}' is distinct from '755000' or jsonb_array_length(j -> 'accounts') <> 3 or pg_temp.gaps(x.u, x.o, x.c) ~ 'link_accounts' then v := v || ' answered: ' || (j -> 'balance')::text || (j -> 'accounts')::text; end if;
  if (select count(*) from private.fin_bank_balances y join private.fin_bank_accounts y2 on y2.id = y.account_id where y2.name = 'Deposit' and y2.company_id = x.c) <> 2 then v := v || ' its history'; end if;
  r := pg_temp.bank(x.l, 'y-1 500001 Current, y-2 250000 Savings pot'); if pg_temp.flow(x.u, x.o, x.c) #>> '{balance,pence}' is distinct from '755001' or pg_temp.open_accounts(x.c) <> 'none' then v := v || ' asked twice'; end if;
  -- only the tin is typed: Xero's own are left out. Its age is said
  r := pg_temp.bal(x.u, x.o, x.c, '2027-01-03', '{"Petty cash": 4000}'); if r <> '' or pg_temp.flow(x.u, x.o, x.c) #>> '{balance,pence}' is distinct from '754001' then v := v || ' the tin alone: ' || r; end if;
  r := pg_temp.bal(x.u, x.o, x.c, '2027-01-04', '{"Petty cash": 3000}', false); j := pg_temp.flow(x.u, x.o, x.c); if r <> '' or j #>> '{balance,on_day}' is distinct from '2027-01-03' or j #>> '{balance,pence}' is distinct from '754001' or j #>> '{balance,has_day}' is distinct from 'true' then v := v || ' the tin of today: ' || r || (j -> 'balance')::text; end if;
  r := pg_temp.bal(x.u, x.o, x.c, '2027-01-04', '{"Petty cash": 3000, "Current": 1}'); if r not like 'ERR 22023%' then v := v || ' half of Xero''s: ' || r; end if;
  perform set_config('test.today', '2027-01-20', true); r := pg_temp.bank(x.l, 'y-1 500001 Current, y-2 250000 Savings pot'); if pg_temp.flow(x.u, x.o, x.c) #>> '{balance,pence}' is distinct from '753001' or pg_temp.gaps(x.u, x.o, x.c) !~ 'link_beside Petty cash 16' then v := v || ' its age: ' || pg_temp.gaps(x.u, x.o, x.c); end if;
  -- a new account in Xero could be the tin: asked again. One that was typed and is closed there is asked about, not closed
  r := pg_temp.bank(x.l, 'y-1 500001 Current, y-2 250000 Savings pot, y-3 3000 Tin at reception'); if pg_temp.open_accounts(x.c) <> 'Petty cash' or pg_temp.flow(x.u, x.o, x.c) -> 'balance' is distinct from 'null' then v := v || ' a new one: ' || pg_temp.open_accounts(x.c); end if;
  r := pg_temp.answer(x.u, x.o, x.c, '{"Petty cash": "Tin at reception"}'); if r <> '' or pg_temp.flow(x.u, x.o, x.c) #>> '{balance,pence}' is distinct from '753001' then v := v || ' the tin is there: ' || r; end if;
  r := pg_temp.bank(x.l, 'y-1 750001 Current, y-3 3000 Tin at reception'); if pg_temp.open_accounts(x.c) <> 'Deposit' or pg_temp.flow(x.u, x.o, x.c) -> 'balance' is distinct from 'null' then v := v || ' gone there: ' || pg_temp.open_accounts(x.c); end if;
  r := pg_temp.answer(x.u, x.o, x.c, '{"Deposit": "closed"}'); if r <> '' or pg_temp.flow(x.u, x.o, x.c) #>> '{balance,pence}' is distinct from '753001' then v := v || ' closed by a person: ' || r; end if;
  r := pg_temp.bank(x.l, 'y-1 750001 Current, y-2 0 Savings pot, y-3 3000 Tin at reception'); if (select count(*) from private.fin_bank_accounts y where y.company_id = x.c and y.archived_at is null) <> 2 then v := v || ' opened what a person closed'; end if;
  if exists (select 1 from public.audit_logs y where y.organisation_id = x.o and y::text ~ 'Petty|Deposit|Savings|500001|250000') then v := v || ' audit'; end if;
  perform set_config('test.today', today::text, true);
  -- a balance that was typed today, and Xero's of last night: the newest day that all of Xero's have, not "no balance" until tomorrow
  select * into x from pg_temp.biz(sfx); perform pg_temp.acc(x.u, x.o, x.c, 'Old main'); r := pg_temp.bal(x.u, x.o, x.c, '2027-01-04', '{"Old main": 900}');
  r := pg_temp.bank(x.l, 'z-1 1000 Current, z-2 50 Savings pot'); r := pg_temp.answer(x.u, x.o, x.c, '{"Old main": "Current"}'); j := pg_temp.flow(x.u, x.o, x.c);
  if r <> '' or j #>> '{balance,pence}' is distinct from '1050' or j #>> '{balance,on_day}' is distinct from '2027-01-03' or pg_temp.gaps(x.u, x.o, x.c) ~ 'link_no_balance' then v := v || ' typed today: ' || r || (j -> 'balance')::text || pg_temp.gaps(x.u, x.o, x.c); end if;
  perform set_config('test.today', '2027-01-05', true); r := pg_temp.bank(x.l, 'z-1 1000 Current, z-2 60 Savings pot'); if pg_temp.flow(x.u, x.o, x.c) #>> '{balance,pence}' is distinct from '960' then v := v || ' the next night: ' || (pg_temp.flow(x.u, x.o, x.c) -> 'balance')::text; end if;
  -- but one that Xero no longer gives a balance for is never counted with an old one
  perform set_config('test.today', '2027-01-06', true); r := pg_temp.bank(x.l, 'z-1 1000 Current, z-2 - Savings pot'); if pg_temp.flow(x.u, x.o, x.c) -> 'balance' is distinct from 'null' or pg_temp.gaps(x.u, x.o, x.c) !~ 'link_no_balance Savings pot' then v := v || ' an old one: ' || (pg_temp.flow(x.u, x.o, x.c) -> 'balance')::text || pg_temp.gaps(x.u, x.o, x.c); end if;
  perform set_config('test.today', today::text, true);
  if v = '' then passed := passed + 1; else fails := fails || ('23' || v); end if;

  -- 24 an order here and its bill in Xero are one purchase: the same supplier and price, each once. For the others the forecast says what to do
  v := '';
  select * into x from pg_temp.biz(sfx); r := pg_temp.bank(x.l, 'y-1 0 Current');
  for n in 1..2 loop
    insert into private.fin_purchases (organisation_id, company_id, name, kind, planned_month, cost_pence, vat_pence, stage, approved_pence, authors) values (x.o, x.c, 'Oven ' || n, 'upkeep', '2027-01-01', 500000, 100000, 'ordered', 500000, array[x.u]) returning id into i;
    insert into private.fin_purchase_orders (purchase_id, supplier_name, net_pence, vat_pence, ordered_on, pay_on) values (i, 'Kitchen Supplies Ltd', 500000, 100000, '2026-12-10', '2027-01-22');
  end loop;
  if pg_temp.moves(x.o, x.c, '^(purchase|link_bill)$') <> 'purchase Oven 1 22/01 -600000, purchase Oven 2 22/01 -600000' then v := v || ' before: ' || pg_temp.moves(x.o, x.c, '^(purchase|link_bill)$'); end if;
  r := pg_temp.bills(x.l, jsonb_build_array(pg_temp.b('o1', 'KITCHEN SUPPLIES LIMITED', '2026-12-20', '2027-01-25', 600000, 100000, 'who 500000')));
  if (select sum(m.pence) from private.fin_cash_moves(x.o, x.c) m where m.source_kind in ('purchase', 'link_bill')) is distinct from -1200000 then v := v || ' twice: ' || pg_temp.moves(x.o, x.c, '^(purchase|link_bill)$'); end if;
  if pg_temp.gaps(x.u, x.o, x.c) !~ 'link_orders 1' then v := v || ' not said: ' || pg_temp.gaps(x.u, x.o, x.c); end if;
  r := pg_temp.bills(x.l, jsonb_build_array(pg_temp.b('o1', 'Kitchen Supplies', '2026-12-20', '2027-01-25', 600000, 100000, 'who 500000', '2027-01-02 600000'), pg_temp.b('o2', 'Kitchen Supplies', '2026-12-21', '2027-01-25', 600000, 100000, 'office 500000', '2027-01-04 200000')));
  if pg_temp.moves(x.o, x.c, '^(purchase|link_.*)$') <> 'link_payment Kitchen Supplies 04/01 -200000, link_bill Kitchen Supplies 25/01 -400000' or pg_temp.gaps(x.u, x.o, x.c) ~ 'link_orders' then v := v || ' both billed: ' || pg_temp.moves(x.o, x.c, '^(purchase|link_.*)$'); end if;
  -- another supplier, another price, a bill from long before the order: nothing is taken off
  r := pg_temp.bills(x.l, jsonb_build_array(pg_temp.b('o1', 'Somebody Else', '2026-12-20', '2027-01-25', 600000, 100000, 'office 500000'), pg_temp.b('o2', 'Kitchen Supplies', '2026-12-21', '2027-01-25', 599999, 100000, 'office 499999')));
  select count(*) into n from private.fin_cash_moves(x.o, x.c) m where m.source_kind = 'purchase'; if n <> 2 or pg_temp.gaps(x.u, x.o, x.c) !~ 'link_orders 2' then v := v || ' others: ' || n; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('24' || v); end if;

  -- 24b (the last money review) a bill that was sent there with its own order doesn't cover the next order of that supplier at that price as well
  v := '';
  select * into x from pg_temp.biz(sfx); r := pg_temp.bank(x.l, 'y-1 0 Current');
  for n in 1..2 loop
    insert into private.fin_purchases (organisation_id, company_id, name, kind, planned_month, cost_pence, vat_pence, stage, approved_pence, authors) values (x.o, x.c, 'Oven ' || n, 'upkeep', '2027-01-01', 500000, 100000, 'ordered', 500000, array[x.u]) returning id into i;
    insert into private.fin_purchase_orders (purchase_id, supplier_name, net_pence, vat_pence, ordered_on, pay_on) values (i, 'Kitchen Supplies Ltd', 500000, 100000, ('2026-12-1' || n)::date, '2027-01-22') returning id into u;
    if n = 1 then
      insert into private.fin_bills (organisation_id, company_id, supplier_name, reference, bill_date, due_date, from_month, to_month, line, area, net_pence, vat_pence, approval, created_by, purchase_id, order_id, is_capital)
      values (x.o, x.c, 'Kitchen Supplies Ltd', 'KS-1', '2026-12-20', '2027-01-25', '2026-12-01', '2026-12-01', 'repairs', 'shared', 500000, 100000, 'approved', x.u, i, u, true) returning id into u;
      insert into private.fin_link_sends (link_id, organisation_id, bill_id, state, external_id, sent_figures, there, there_at, sent_at) select x.l, x.o, z.id, 'sent', 'oven1', private.fin_send_figures(z), '{"status": "approved"}', now(), now() from private.fin_bills z where z.id = u;
    end if;
  end loop;
  r := pg_temp.bills(x.l, jsonb_build_array(pg_temp.b('oven1', 'Kitchen Supplies Ltd', '2026-12-20', '2027-01-25', 600000, 100000, 'office 500000')));
  if pg_temp.moves(x.o, x.c, '^(purchase|bill|link_bill)$') <> 'purchase Oven 2 22/01 -600000, link_bill Kitchen Supplies Ltd 25/01 -600000' then v := v || ' two orders of £6,000: ' || pg_temp.moves(x.o, x.c, '^(purchase|bill|link_bill)$'); end if;
  if v = '' then passed := passed + 1; else fails := fails || ('24b' || v); end if;

  -- 25 a delivery in Stock and its bill in Xero are one cost, for what there is to pay, its VAT and the budget. What the bills don't cover yet is still to pay
  v := '';
  select * into x from pg_temp.biz(sfx); r := pg_temp.bank(x.l, 'y-1 0 Current');
  insert into public.suppliers (organisation_id, name) values (x.o, 'Green Grocer Ltd') returning id into u;
  insert into public.st_items (organisation_id, location_id, name, category, unit, supplier_id, unit_cost_exact, created_at) values (x.o, x.h, 'Veg', 'food', 'each', u, 100, '2026-11-01') returning id into i;
  foreach q in array array['2026-12-08', '2026-12-15', '2026-12-22'] loop
    insert into public.st_movements (organisation_id, location_id, item_id, kind, quantity_change, quantity_after, unit_cost_pence, unit_cost_exact, supplier_id, batch_id, occurred_at, recorded_at) values (x.o, x.h, i, 'delivery', 2000, 0, 100, 100, u, gen_random_uuid(), (q || ' 09:00+00')::timestamptz, (q || ' 09:00+00')::timestamptz);
  end loop;
  if (select sum(m.pence) from private.fin_cash_moves(x.o, x.c) m where m.source_kind = 'delivery') is distinct from -600000 then v := v || ' before: ' || pg_temp.moves(x.o, x.c, '^delivery$'); end if;
  r := pg_temp.bills(x.l, jsonb_build_array(pg_temp.b('d1', 'Green Grocer', '2026-12-09', '2027-01-11', 200000, 0, 'food 200000'), pg_temp.b('d2', 'Green Grocer', '2026-12-16', '2027-01-15', 200000, 0, 'food 200000', '2027-01-02 200000'), pg_temp.b('d3', 'A Butcher', '2026-12-16', '2027-01-15', 300000, 0, 'food 300000')));
  if (select sum(m.pence) from private.fin_cash_moves(x.o, x.c) m where m.source_kind = 'delivery') is distinct from -200000 then v := v || ' billed and still expected: ' || pg_temp.moves(x.o, x.c, '^delivery$'); end if;
  if pg_temp.gaps(x.u, x.o, x.c) !~ 'link_deliveries 1' then v := v || ' not said: ' || pg_temp.gaps(x.u, x.o, x.c); end if;
  -- a budget of £10,000: £2,000 of deliveries and £7,000 of bills cover £9,000 of it
  q := pg_get_functiondef('private.fin_cash_budget(uuid,uuid,date)'::regprocedure);
  create or replace function private.fin_cash_budget(p_org uuid, p_company uuid, p_month date) returns table(location_id uuid, area text, line text, section text, pence bigint) language sql stable security definer set search_path = '' as $b$
    select (select z.id from public.locations z where z.organisation_id = p_org), 'food_drink', 'stock_food', 'cost_of_sales', 1000000::bigint where p_month = '2026-12-01'
    union all select null, 'shared', 'admin', 'overheads', 80000 where p_month = '2026-12-01' $b$;
  if pg_temp.moves(x.o, x.c, '^budget$') <> 'budget admin 29/01 -80000, budget stock_food 29/01 -100000' then v := v || ' budget: ' || pg_temp.moves(x.o, x.c, '^budget$'); end if;
  -- what was typed here for a day of Xero's covers nothing: it isn't counted either
  update private.fin_links z set bills_in = 'taventra', bills_from = null where z.id = x.l;
  r := pg_temp.typed(x.u, x.o, x.c, 'Typed Ltd', '2026-12-15', '2027-01-18', 50000); if r like 'ERR%' then v := v || r; end if;
  update private.fin_links z set bills_in = 'provider', bills_from = '2026-12-01' where z.id = x.l;
  r := pg_temp.bills(x.l, jsonb_build_array(pg_temp.b('d1', 'Green Grocer', '2026-12-09', '2027-01-11', 200000, 0, 'food 200000'), pg_temp.b('d2', 'Green Grocer', '2026-12-16', '2027-01-15', 200000, 0, 'food 200000'), pg_temp.b('d3', 'A Butcher', '2026-12-16', '2027-01-15', 300000, 0, 'food 300000')));
  if pg_temp.moves(x.o, x.c, '^budget$') <> 'budget admin 29/01 -80000, budget stock_food 29/01 -100000' then v := v || ' typed and not counted: ' || pg_temp.moves(x.o, x.c, '^budget$'); end if;
  execute q;
  if v = '' then passed := passed + 1; else fails := fails || ('25' || v); end if;

  -- 25b (the last money review) a bill that was sent there with its own delivery doesn't cover the next delivery of that supplier as well
  v := '';
  insert into public.suppliers (organisation_id, name) values (x.o, 'Veg Co') returning id into u; insert into public.st_items (organisation_id, location_id, name, category, unit, supplier_id, unit_cost_exact, created_at) values (x.o, x.h, 'Leeks', 'food', 'each', u, 100, '2026-11-01') returning id into i;
  insert into public.st_movements (organisation_id, location_id, item_id, kind, quantity_change, quantity_after, unit_cost_pence, unit_cost_exact, supplier_id, batch_id, occurred_at, recorded_at) select x.o, x.h, i, 'delivery', 100, 0, 100, 100, u, gen_random_uuid(), y.at, y.at from unnest('{2026-12-20 09:00+00,2026-12-27 09:00+00}'::timestamptz[]) y(at);
  insert into private.fin_bills (organisation_id, location_id, company_id, supplier_name, reference, bill_date, due_date, from_month, to_month, line, area, net_pence, approval, created_by) values (x.o, x.h, x.c, 'Veg Co', 'VC-1', '2026-12-20', '2027-01-20', '2026-12-01', '2026-12-01', 'stock_food', 'food_drink', 10000, 'approved', x.u) returning id into u;
  insert into private.fin_bill_lines (organisation_id, bill_id, movement_id, item_id, quantity, unit_cost_exact, net_pence, missing_pence, counts_in, live) select x.o, u, y.id, y.item_id, 100, 100, 10000, 0, '2026-12-01', true from public.st_movements y where y.item_id = i order by y.occurred_at limit 1;
  insert into private.fin_link_sends (link_id, organisation_id, bill_id, state, external_id, sent_figures, there, there_at, sent_at) select x.l, x.o, z.id, 'sent', 'veg1', private.fin_send_figures(z), '{"status": "approved"}', now(), now() from private.fin_bills z where z.id = u;
  r := pg_temp.bills(x.l, jsonb_build_array(pg_temp.b('veg1', 'Veg Co', '2026-12-20', '2027-01-20', 10000, 0, 'food 10000')));
  select string_agg(concat_ws(' ', m.source_kind, m.pence), ', ' order by m.source_kind) into r from private.fin_cash_moves(x.o, x.c) m where m.what = 'Veg Co'; if r is distinct from 'delivery -10000, link_bill -10000' then v := v || ' two deliveries of £100: ' || r; end if;
  -- one that was typed there for the second does cover it
  r := pg_temp.bills(x.l, jsonb_build_array(pg_temp.b('veg1', 'Veg Co', '2026-12-20', '2027-01-20', 10000, 0, 'food 10000'), pg_temp.b('veg2', 'Veg Co', '2026-12-28', '2027-01-28', 10000, 0, 'food 10000')));
  select string_agg(concat_ws(' ', m.source_kind, m.pence), ', ' order by m.source_kind) into r from private.fin_cash_moves(x.o, x.c) m where m.what = 'Veg Co'; if r is distinct from 'link_bill -10000, link_bill -10000' then v := v || ' both billed: ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('25b' || v); end if;

  -- 26 a monthly cost: a bill from before it began takes nothing off it; its VAT counts once in every period that is asked about; the same kind of cost at another price is said
  v := '';
  select * into x from pg_temp.biz(sfx); update private.fin_links z set bills_from = '2026-08-01' where z.id = x.l;
  r := pg_temp.bank(x.l, 'y-1 0 Current'); r := pg_temp.regular(x.u, x.o, x.c, 'Cleaner', 20000, 4000, '2027-01-01', '2027-01-01', 20); if r like 'ERR%' then v := v || r; end if;
  r := pg_temp.bills(x.l, jsonb_build_array(pg_temp.b('m1', 'Cleaner', '2026-12-10', '2026-12-22', 24000, 4000, 'power 20000', '2026-12-22 24000')));
  if pg_temp.moves(x.o, x.c, '^regular$') <> 'regular Cleaner 20/01 -24000' then v := v || ' lost: ' || pg_temp.moves(x.o, x.c, '^regular$'); end if;
  r := pg_temp.bills(x.l, jsonb_build_array(pg_temp.b('m1', 'Cleaner', '2026-12-20', '2027-01-04', 24000, 4000, 'power 20000'))); if pg_temp.moves(x.o, x.c, '^regular$') <> 'none' then v := v || ' January''s: ' || pg_temp.moves(x.o, x.c, '^regular$'); end if;
  r := pg_temp.bills(x.l, jsonb_build_array(pg_temp.b('m1', 'Cleaner', '2026-12-28', '2027-01-20', 25200, 4200, 'power 21000'))); if pg_temp.gaps(x.u, x.o, x.c) !~ 'link_monthly Cleaner 1' then v := v || ' another price: ' || pg_temp.gaps(x.u, x.o, x.c); end if;
  r := pg_temp.bills(x.l, jsonb_build_array(pg_temp.b('m1', 'Cleaner', '2026-12-28', '2027-01-20', 24000, 4000, 'power 20000'), pg_temp.b('m2', 'Oil', '2026-09-28', '2026-10-20', 25200, 4200, 'power 21000', '2026-10-20 25200'))); if pg_temp.gaps(x.u, x.o, x.c) ~ 'link_monthly' then v := v || ' said for nothing: ' || pg_temp.gaps(x.u, x.o, x.c); end if;
  update private.fin_regular_costs z set to_month = z.from_month - interval '1 month' where z.organisation_id = x.o;
  r := pg_temp.regular(x.u, x.o, x.c, 'Lift', 20000, 4000, '2026-08-01', '2026-08-01', 3); if r like 'ERR%' then v := v || r; end if;
  insert into private.fin_bank_balances (account_id, on_day, amount_pence) select z.id, '2026-09-01', 0 from private.fin_bank_accounts z where z.company_id = x.c;
  r := pg_temp.bills(x.l, jsonb_build_array(pg_temp.b('m1', 'Lift', '2026-08-01', '2026-08-03', 24000, 4000, 'power 20000', '2026-08-03 24000')));
  r := pg_temp.r(x.u, format('select public.fin_save_cash_settings(%L, %L, %L)', x.o, x.c, '{"vat_scheme": "standard", "vat_every": 3, "vat_quarter": 1}')); if r like 'ERR%' then v := v || r; end if;
  q := pg_get_functiondef('private.fin_cash_records(uuid,uuid,date,date)'::regprocedure);
  create or replace function private.fin_cash_records(p_org uuid, p_company uuid, p_from date, p_to date) returns setof private.fin_row language sql stable security definer set search_path = '' as $b$
    select y from jsonb_populate_recordset(null::private.fin_row, '[{"line": "sales_other", "area": "other", "amount_pence": 1000000, "source": "typed"}]') y where p_from = '2026-09-01' $b$;
  select string_agg(m.what || ' ' || m.pence, ', ' order by m.what) into r from private.fin_cash_moves(x.o, x.c) m where m.source_kind = 'vat';
  perform pg_temp.bills(x.l, '[]');
  select string_agg(m.what || ' ' || m.pence, ', ' order by m.what) into st from private.fin_cash_moves(x.o, x.c) m where m.source_kind = 'vat'; if st is null or r is distinct from st then v := v || ' VAT: ' || coalesce(r, 'none') || ', and with the monthly cost alone ' || coalesce(st, 'none'); end if;
  execute q;
  if v = '' then passed := passed + 1; else fails := fails || ('26' || v); end if;

  -- 27 an earlier first day: what lies between is not read yet, and that is said. A reading that began before the change brings nothing in
  v := '';
  select * into x from pg_temp.biz(sfx); r := pg_temp.bank(x.l, 'y-1 0 Current'); r := pg_temp.bills(x.l, '[]'); if pg_temp.gaps(x.u, x.o, x.c) ~ 'link_not_read' then v := v || ' read'; end if;
  -- the first reading asks for all that was paid since the first day there, so that no month is without its bills unsaid; later ones for six months
  update private.fin_links z set bills_from = '2026-03-01' where z.id = x.l; j := pg_temp.claim(x.l); if (j ->> 'paid_from')::date > '2026-03-01' then v := v || ' paid before the reading: ' || (j ->> 'paid_from'); end if;
  r := pg_temp.bills(x.l, '[]'); j := pg_temp.claim(x.l); if j ->> 'paid_from' is distinct from '2026-07-01' then v := v || ' every night: ' || coalesce(j ->> 'paid_from', '-'); end if; update private.fin_links z set bills_from = '2026-12-01' where z.id = x.l;
  perform pg_temp.claim(x.l); r := pg_temp.opt(x.u, x.o, x.l, '{"bills_in": "provider", "bills_from": "2026-11-01"}'); if r like 'ERR%' then v := v || r; end if;
  if pg_temp.gaps(x.u, x.o, x.c) !~ 'link_not_read' then v := v || ' not said: ' || pg_temp.gaps(x.u, x.o, x.c); end if;
  r := pg_temp.svc(format('select public.fin_link_save_bills(%L, ''w1'', ''[]'', 0)', x.l)); if r <> 'gone' then v := v || ' the old reading: ' || r; end if;
  r := pg_temp.bills(x.l, '[]'); r := pg_temp.opt(x.u, x.o, x.l, '{"bills_in": "provider", "bills_from": "2026-12-01"}'); if pg_temp.gaps(x.u, x.o, x.c) ~ 'link_not_read' then v := v || ' a later day needs no reading'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('27' || v); end if;

  -- 28 disconnected with unpaid bills: the forecast says how many it no longer counts, until they are typed in, or 30 days have passed, or it is connected again. One that was typed here as well is not asked for
  v := '';
  select * into x from pg_temp.biz(sfx); r := pg_temp.bank(x.l, 'y-1 0 Current');
  update private.fin_links z set bills_in = 'taventra', bills_from = null where z.id = x.l; r := pg_temp.typed(x.u, x.o, x.c, 'Both Ltd', '2026-12-15', '2027-01-18', 7000); if r like 'ERR%' then v := v || r; end if;
  update private.fin_bills z set created_at = now() - interval '9 days' where z.id = r::uuid;
  update private.fin_links z set bills_in = 'provider', bills_from = '2026-12-01' where z.id = x.l;
  j := jsonb_build_array(pg_temp.b('e1', 'Both', '2026-12-15', '2027-01-18', 7000, 0, 'office 7000'), pg_temp.b('e2', 'Two Ltd', '2026-12-15', '2027-01-18', 900000, 0, 'office 900000'), pg_temp.b('e3', 'Three Ltd', '2026-12-15', '2027-01-18', 1000, 0, 'office 1000'));
  r := pg_temp.bills(x.l, j); r := pg_temp.opt(x.u, x.o, x.l, '{"bills_in": "taventra"}'); if pg_temp.gaps(x.u, x.o, x.c) !~ 'link_back 2' then v := v || ' moved back: ' || pg_temp.gaps(x.u, x.o, x.c); end if;
  r := pg_temp.opt(x.u, x.o, x.l, '{"bills_in": "provider", "bills_from": "2026-12-01"}'); r := pg_temp.bills(x.l, j);
  r := pg_temp.r(x.u, format('select public.fin_link_end(%L, %L)', x.o, x.l)); if pg_temp.moves(x.o, x.c) <> 'none' or pg_temp.gaps(x.u, x.o, x.c) !~ 'link_back 2' then v := v || ' ended: ' || pg_temp.gaps(x.u, x.o, x.c); end if;
  r := pg_temp.typed(x.u, x.o, x.c, 'Two', '2026-12-15', '2027-01-18', 900000); if pg_temp.gaps(x.u, x.o, x.c) !~ 'link_back 1' then v := v || ' one typed: ' || pg_temp.gaps(x.u, x.o, x.c); end if;
  update private.fin_links z set bills_back_at = now() - interval '31 days' where z.id = x.l; if pg_temp.gaps(x.u, x.o, x.c) ~ 'link_' then v := v || ' for ever'; end if; update private.fin_links z set bills_back_at = now() where z.id = x.l;
  i := pg_temp.link(x.o, x.c, x.u, 'inn-' || x.u); update private.fin_links z set bills_in = 'provider', bills_from = '2026-12-01' where z.id = i; if pg_temp.gaps(x.u, x.o, x.c) ~ 'link_back' then v := v || ' connected again'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('28' || v); end if;

  -- 29 who works for one property reads only about its company; the whole business reads about all
  v := '';
  insert into private.fin_location_companies (location_id, organisation_id, company_id) values (house, a, co2) on conflict (location_id) do update set company_id = co2;
  if pg_temp.r(uh, format('select public.fin_bills_kept(%L)', a)) <> '[]' then v := v || ' Hal reads: ' || pg_temp.r(uh, format('select public.fin_bills_kept(%L)', a)); end if;
  r := pg_temp.typed(ub, b, co, 'Mine', '2026-12-10', null, 500); if r not like 'ERR%' or r ~ 'Alpha|Xero' then v := v || ' another business reads: ' || r; end if;
  if pg_temp.r(uo, format('select public.fin_bills_kept(%L)', a)) not like '%Alpha Ltd%' then v := v || ' Olive doesn''t'; end if;
  update private.fin_location_companies set company_id = co where location_id = house; if pg_temp.r(uh, format('select public.fin_bills_kept(%L)', a)) not like '%Alpha Ltd%' then v := v || ' Hal doesn''t know why'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('29' || v); end if;

  if cardinality(fails) > 0 then raise exception 'FINANCE LINK CASH TESTS FAILED (%/31): %', passed, array_to_string(fails, ' || '); end if;
  raise exception 'FINANCE LINK CASH TESTS PASSED (%/31)', passed;
end $t$;
