-- Taventra Hub · Finance Part 5, 4/5: approved bills go to Xero as drafts, and what happens there comes back (20270211100040).
-- Plan: docs/superpowers/plans/2026-12-31-finance-part-5-xero.md, tasks 7 and 8 (S1 to S8, B1 to B6); faults of the first build: 2027-01-01-finance-part-5-rebuild-notes.md.
-- A table stands for Xero, so "once" is counted there. LOCAL HARNESS AND CI ONLY: it sets the day and turns the switches on (rolled back); never run it on live.
-- Every check runs; the message lists all that fail. A random sequence of everything here is in fin_link_sends_walk_test.sql, races in scripts/db-local/races.sh.
-- Self-rolling-back. success → "FINANCE LINK SENDS TESTS PASSED (34/34)".
do $t$
declare
  sfx text := substr(md5(random()::text), 1, 8);
  -- Olive owns A; Nora manages Finance, its bills and its connections for all of A, and can't see pay; Vic only looks; Bo owns B
  uo uuid := gen_random_uuid(); un uuid := gen_random_uuid(); uv uuid := gen_random_uuid(); ub uuid := gen_random_uuid();
  a uuid; b uuid; house uuid; co uuid; co2 uuid; cob uuid; l uuid; lb uuid; l2 uuid; b1 uuid; b2 uuid; b3 uuid; b4 uuid; b5 uuid;
  v text := ''; d numeric[]; r text; q text; s text; j jsonb; u uuid; i uuid; n bigint; x record; t0 timestamptz;
  passed int := 0; fails text[] := '{}';
  nope constant text := 'ERR 42501%';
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
    create function pg_temp.ms(p_user uuid, p_sql text, p_org uuid) returns numeric language plpgsql volatile as $b$
    declare t timestamptz := clock_timestamp();
    begin
      perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated', 'aal', 'aal2')::text, true); execute format(p_sql, p_org); perform set_config('request.jwt.claims', '', true);
      return round(extract(epoch from clock_timestamp() - t) * 1000);
    end $b$;
    create function pg_temp.svc(p_sql text) returns text language sql as $b$ select pg_temp.r(null, p_sql, 'aal1', 'service_role') $b$;
    -- a Xero of its own: what is in it is what was really made there
    create temporary table xe (id text primary key, credit boolean default false, supplier text, number text, bill_date date, total bigint, vat bigint, status text default 'draft', accounts jsonb default '["food"]', text text default '', credited bigint default 0, changed boolean default false, payments jsonb default '[]');
    create temporary sequence xe_n;
    create function pg_temp.there(x xe) returns jsonb language sql as $b$
      select jsonb_build_object('id', x.id, 'credit', x.credit, 'status', x.status, 'supplier', x.supplier, 'number', x.number, 'bill_date', x.bill_date, 'due_date', null, 'total', x.total, 'vat', x.vat, 'paid', p.sum, 'credited', x.credited, 'owed', x.total - p.sum - x.credited,
        'accounts', x.accounts, 'print', x.changed::text, 'text', jsonb_build_array(x.text), 'payments', x.payments) from (select coalesce(sum((y ->> 'pence')::bigint), 0) as sum from jsonb_array_elements(x.payments) y) p $b$;
    -- a round of the worker, as the Edge Function does it. Modes: ok; made: it is made and the answer is lost; lost: neither; refuse
    create function pg_temp.round(p_link uuid, p_mode text default 'ok', p_bills uuid[] default null) returns text language plpgsql as $b$
    declare t jsonb; k text; x xe; o text := ''; a jsonb; j jsonb; v_id text; n integer := 0;
    begin
      update private.fin_link_sends s set next_at = null where s.link_id = p_link;
      if pg_temp.svc(format('select public.fin_send_open(''w'', %L)', p_link)) = '' then return 'shut'; end if;
      loop
        n := n + 1; if n > 200 then raise exception 'the round has no end: %', right(o, 300); end if;
        k := pg_temp.svc(format('select public.fin_send_next(%L, ''w'', %L)', p_link, p_bills)); if k like 'ERR%' then return o || k; end if;
        exit when k = ''; t := k::jsonb;
        if t ->> 'kind' = 'remove' then
          select * into x from xe where id = t ->> 'external_id';
          if x.status = 'draft' and x.changed::text = t ->> 'print' then update xe set status = 'deleted' where id = x.id returning * into x; end if;
          o := o || 'remove:' || coalesce(x.status, 'gone') || ' '; k := pg_temp.svc(format('select public.fin_send_removed(%L, ''w'', %L)', t ->> 'send', pg_temp.there(x)));
        elsif t ->> 'kind' = 'photo' then
          o := o || 'photo:' || (t ->> 'n') || ' '; k := pg_temp.svc(format('select public.fin_send_photo(%L, ''w'', %L, ''sent'')', t ->> 'send', t ->> 'path'));
        else
          select * into x from xe where status not in ('deleted', 'voided') and text like '%' || (t ->> 'mark') || '%' limit 1;
          if x.id is not null then j := jsonb_build_object('outcome', 'same', 'mine', true, 'there', pg_temp.there(x));
          elsif t ->> 'kind' = 'look' then j := '{"outcome": "not_there"}';
          else
            select jsonb_agg(pg_temp.there(e)) into a from xe e where e.status not in ('deleted', 'voided') and e.credit = (t ->> 'credit')::boolean and lower(e.supplier) = lower(t ->> 'supplier') and not t -> 'not_same' ? e.id
              and (ltrim(regexp_replace(e.number, '\D', '', 'g'), '0') = ltrim(regexp_replace(t ->> 'number', '\D', '', 'g'), '0') or ((e.number is null or t ->> 'number' is null) and e.bill_date = (t ->> 'bill_date')::date));
            if jsonb_array_length(a) = 1 and a -> 0 ->> 'number' = t ->> 'number' and a -> 0 ->> 'bill_date' = t ->> 'bill_date' and (a -> 0 ->> 'total')::bigint = (t ->> 'net')::bigint + (t ->> 'vat')::bigint then j := jsonb_build_object('outcome', 'same', 'mine', false, 'there', a -> 0);
            elsif a is not null then j := jsonb_build_object('outcome', 'ask', 'candidates', a);
            elsif t -> 'accounts' -> 'sure' = '[]' then j := '{"outcome": "stop", "reason": "account"}';
            else
              k := pg_temp.svc(format('select public.fin_send_start(%L, ''w'')', t ->> 'send'));
              if k = '' then o := o || 'held '; continue; end if;
              if p_mode = 'refuse' then j := '{"outcome": "refused"}';
              else
                if p_mode <> 'lost' then
                  insert into xe (id, credit, supplier, number, bill_date, total, vat, accounts, text) values ('x' || nextval('xe_n'), (t ->> 'credit')::boolean, t ->> 'supplier', t ->> 'number', (t ->> 'bill_date')::date, (t ->> 'net')::bigint + (t ->> 'vat')::bigint, (t ->> 'vat')::bigint, t -> 'accounts' -> 'sure', t ->> 'mark') returning * into x;
                end if;
                j := case when p_mode = 'ok' then jsonb_build_object('outcome', 'sent', 'there', pg_temp.there(x)) else '{"outcome": "lost"}' end;
              end if;
            end if;
          end if;
          k := pg_temp.svc(format('select public.fin_send_done(%L, ''w'', %L)', t ->> 'send', j)); if k like 'ERR%' then return o || k; end if;
          o := o || (j ->> 'outcome') || '>' || k || ' ';
        end if;
      end loop;
      perform pg_temp.svc(format('select public.fin_send_close_round(%L, ''w'')', p_link));
      return btrim(o);
    end $b$;
    -- the nightly reading of everything that went
    create function pg_temp.back(p_link uuid) returns text language plpgsql as $b$
    begin
      update private.fin_links z set read_worker = 'r', reading_until = now() + interval '5 minutes' where z.id = p_link;
      return pg_temp.svc(format('select public.fin_link_save_sent(%L, ''r'', %L, now())', p_link, (select coalesce(jsonb_agg(pg_temp.there(x)), '[]') from xe x)));
    end $b$;
    create function pg_temp.pay(p_id text, p_pay text, p_pence bigint, p_on date) returns void language sql as $b$
      update xe x set payments = x.payments || jsonb_build_object('id', p_pay, 'on', p_on, 'pence', p_pence), status = case when (select coalesce(sum((y ->> 'pence')::bigint), 0) from jsonb_array_elements(x.payments) y) + p_pence + x.credited >= x.total then 'paid' else 'approved' end where x.id = p_id $b$;
    create function pg_temp.unpay(p_id text, p_pay text) returns void language sql as $b$
      update xe x set payments = (select coalesce(jsonb_agg(y), '[]') from jsonb_array_elements(x.payments) y where y ->> 'id' <> p_pay), status = 'approved' where x.id = p_id $b$;
    -- payments here that count: "method pence", undone ones in brackets
    create function pg_temp.paid(p_bill uuid) returns text language sql as $b$
      select coalesce(string_agg(case when p.reversed_at is null then p.method || ' ' || p.amount_pence else '(' || p.method || ' ' || p.amount_pence || ')' end, ', ' order by p.reversed_at is not null, p.paid_on, p.amount_pence, p.method), 'none') from private.fin_bill_payments p where p.bill_id = p_bill $b$;
    create function pg_temp.what(p_bill uuid, p_looked boolean default false) returns text language sql as $b$
      select coalesce(string_agg(q.kind || coalesce(' ' || (q.facts ->> 'why'), ''), ', ' order by q.kind, q.stamp), 'none') from private.fin_send_problems((select b.organisation_id from private.fin_bills b where b.id = p_bill), p_bill) q where q.looked = p_looked $b$;
    create function pg_temp.st(p_bill uuid) returns text language sql as $b$ select coalesce((select concat_ws(' ', s.state, s.reason) from private.fin_link_sends s where s.bill_id = p_bill order by s.created_at desc limit 1), 'none') $b$;
    create function pg_temp.opt(p_user uuid, p_org uuid, p_link uuid, p jsonb, p_aal text default 'aal2') returns text language sql as $b$
      select pg_temp.r(p_user, format('select public.fin_link_options(%L, %L, %L, %L)', p_org, p_link, (select z.updated_at::text from private.fin_links z where z.id = p_link), p), p_aal) $b$;
    create function pg_temp.seen(p_bill uuid) returns text language sql as $b$ select s.updated_at::text from private.fin_link_sends s where s.bill_id = p_bill $b$;
    create function pg_temp.answer(p_user uuid, p_org uuid, p_bill uuid, p jsonb) returns text language sql as $b$ select pg_temp.r(p_user, format('select public.fin_send_answer(%L, %L, %L, %L)', p_org, p_bill, pg_temp.seen(p_bill), p)) $b$;
    create function pg_temp.looked(p_user uuid, p_org uuid, p_bill uuid, p_kind text) returns text language sql as $b$
      select pg_temp.r(p_user, format('select public.fin_send_looked(%L, %L, %L, %L)', p_org, p_bill, p_kind, (select q.stamp from private.fin_send_problems(p_org, p_bill) q where q.kind = p_kind and not q.looked order by q.stamp limit 1))) $b$;
    create function pg_temp.pays(p_user uuid, p_org uuid, p_bill uuid, p_pence bigint, p_on date, p_books text default 'null') returns text language sql as $b$
      select pg_temp.r(p_user, format('select public.fin_pay_bills(%L, %L, ''bank'', null, %L)', p_org, p_on, jsonb_build_array(jsonb_build_object('bill_id', p_bill, 'amount_pence', p_pence, 'seen', (select b.updated_at::text from private.fin_bills b where b.id = p_bill), 'in_books', p_books::jsonb)))) $b$;
    create function pg_temp.undo(p_user uuid, p_org uuid, p_bill uuid, p_method text default 'bank') returns text language sql as $b$
      select pg_temp.r(p_user, format('select public.fin_reverse_payment(%L, %L, ''wrong'')', p_org, (select p.id from private.fin_bill_payments p where p.bill_id = p_bill and p.reversed_at is null and p.method = p_method order by p.paid_on, p.id limit 1))) $b$;
    create function pg_temp.edit(p_user uuid, p_org uuid, p_bill uuid, p jsonb) returns text language sql as $b$
      select pg_temp.r(p_user, format('select public.fin_save_bill(%L, %L)', p_org, (select jsonb_build_object('id', b.id, 'seen', b.updated_at::text, 'company_id', b.company_id, 'location_id', b.location_id, 'supplier_name', b.supplier_name, 'reference', b.reference, 'bill_date', b.bill_date, 'due_date', b.due_date, 'line', b.line, 'area', b.area, 'net_pence', b.net_pence, 'vat_pence', b.vat_pence, 'is_credit', b.is_credit) from private.fin_bills b where b.id = p_bill) || p)) $b$;
    create function pg_temp.void(p_user uuid, p_org uuid, p_bill uuid) returns text language sql as $b$ select pg_temp.r(p_user, format('select public.fin_void_bill(%L, %L, ''twice'')', p_org, p_bill)) $b$;
    create function pg_temp.approve(p_bill uuid, p text default 'approved') returns void language sql as $b$ update private.fin_bills b set approval = p where b.id = p_bill $b$;
    create function pg_temp.link(p_org uuid, p_company uuid, p_user uuid, p_external text, p_provider text default 'xero') returns uuid language plpgsql as $b$
    declare k uuid; o uuid;
    begin
      insert into public.integration_connections (organisation_id, provider, kind, status, created_by) values (p_org, p_provider, 'accounting', 'active', p_user) on conflict do nothing;
      select z.id into k from public.integration_connections z where z.organisation_id = p_org and z.provider = p_provider and z.location_id is null;
      insert into private.fin_links (organisation_id, company_id, connection_id, provider, external_id, external_name, connected_by, scopes) values (p_org, p_company, k, p_provider, p_external, initcap(p_external), p_user,
        '{accounting.reports.banksummary.read,accounting.invoices,accounting.contacts,accounting.attachments}') returning id into o;
      return o;
    end $b$;
    -- a bill of a company, approved unless said otherwise
    create function pg_temp.bill(p_org uuid, p_company uuid, p_user uuid, p_name text, p_number text, p_net bigint, p_vat bigint default 0, p_more jsonb default '{}', p_approval text default 'approved') returns uuid language plpgsql as $b$
    declare o text := pg_temp.r(p_user, format('select public.fin_save_bill(%L, %L)', p_org, jsonb_build_object('company_id', p_company, 'supplier_name', p_name, 'reference', p_number, 'bill_date', '2026-12-10', 'due_date', '2027-01-20', 'line', 'stock_food', 'area', 'food_drink', 'net_pence', p_net, 'vat_pence', p_vat) || p_more));
    begin
      if o like 'ERR%' then raise exception 'bill %: %', p_name, o; end if;
      perform pg_temp.approve(o::uuid, p_approval);
      return o::uuid;
    end $b$;
  $f$;
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select y, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'fs-' || substr(y::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now() from unnest(array[uo, un, uv, ub]) y;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;
  a := pg_temp.r(uo, format('select id from public.create_organisation(''FS A'', %L, ''{hotel}'', ''House'')', 'fs-a-' || sfx))::uuid;
  b := pg_temp.r(ub, format('select id from public.create_organisation(''FS B'', %L, ''{hotel}'', ''B hotel'')', 'fs-b-' || sfx))::uuid;
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source) select o, 'module', 'finance', 'manual' from unnest(array[a, b]) o;
  insert into public.organisation_modules (organisation_id, module_key) select o, 'finance' from unnest(array[a, b]) o on conflict do nothing;
  select id into house from public.locations where organisation_id = a;
  insert into private.fin_companies (organisation_id, name) values (a, 'Alpha Ltd') returning id into co;
  insert into private.fin_companies (organisation_id, name) values (a, 'Gamma Ltd') returning id into co2;
  insert into private.fin_companies (organisation_id, name) values (b, 'Beta Ltd') returning id into cob;
  insert into private.app_settings (key, value) values ('integrations_enabled', 'on'), ('integrations_allow_mocks', 'on') on conflict (key) do update set value = 'on';
  update private.integration_providers set enabled = true where key in ('xero', 'mock_xero');
  insert into private.fin_settings (organisation_id, payments_from) values (a, '2026-10-01'), (b, '2026-10-01') on conflict (organisation_id) do update set payments_from = '2026-10-01';
  for x in select * from (values (un, 'no_pay', '{finance.view,finance.manage,finance.bills,integrations.manage,locations.access_all,departments.access_all}'::text[]), (uv, 'viewer', '{finance.view,finance.manage,locations.access_all,departments.access_all}')) y(who, k, perms) loop
    insert into public.roles (organisation_id, key, name) values (a, x.k, x.k) returning id into i;
    insert into public.role_permissions (organisation_id, role_id, permission_key) select a, i, p.key from public.permissions p where p.key = any (x.perms);
    insert into public.memberships (organisation_id, user_id, role_id) values (a, x.who, i);
  end loop;
  create or replace function private.org_today(org uuid) returns date language sql stable security definer set search_path = '' as $b$ select coalesce(nullif(current_setting('test.today', true), '')::date, current_date) $b$;
  perform set_config('test.today', '2027-01-04', true);
  insert into private.fin_account_map (organisation_id, location_id, account_key, line, area, left_out) values
    (a, null, 'food', 'stock_food', 'food_drink', false), (a, null, 'power', 'energy', 'shared', false), (a, null, 'pay', 'wages', 'shared', false), (a, null, 'out', null, null, true), (b, null, 'food', 'stock_food', 'food_drink', false);
  l := pg_temp.link(a, co, uo, 'alpha-' || sfx); lb := pg_temp.link(b, cob, ub, 'beta-' || sfx);
  -- the worst that statistics can say, for check 24: tables that were emptied but still have pages count as no rows, however many come
  insert into private.fin_bills (organisation_id, company_id, supplier_name, bill_date, from_month, to_month, line, area, net_pence, approval, created_by) select a, co, 'Gone', '2026-12-10', '2026-12-01', '2026-12-01', 'stock_food', 'food_drink', 100, 'not_needed', uo from generate_series(1, 300);
  insert into private.fin_link_sends (link_id, organisation_id, bill_id) select l, a, z.id from private.fin_bills z where z.organisation_id = a;
  insert into private.fin_bill_payments (organisation_id, bill_id, paid_on, amount_pence, method, in_books) select a, z.id, '2026-12-20', 100, 'xero', true from private.fin_bills z where z.organisation_id = a;
  insert into private.fin_link_payments (send_id, organisation_id, external_id, paid_on, amount_pence, payment_id, recorded) select y.id, a, 'gone-' || p.id, '2026-12-20', 100, p.id, true from private.fin_link_sends y join private.fin_bill_payments p on p.bill_id = y.bill_id;
  delete from private.fin_link_payments z where z.organisation_id = a; delete from private.fin_bill_payments z where z.organisation_id = a; delete from private.fin_link_sends z where z.organisation_id = a; delete from private.fin_bills z where z.organisation_id = a;
  analyze private.fin_bills; analyze private.fin_link_sends; analyze private.fin_bill_payments; analyze private.fin_link_payments;

  -- 1 who may: the worker's functions are the service role's, a person's are theirs, the tables are nobody's
  v := '';
  for x in select p.oid, p.oid::regprocedure::text as f, p.proname in ('fin_send_bills', 'fin_send_again', 'fin_send_answer', 'fin_send_close', 'fin_send_looked', 'fin_send_now', 'fin_bill_sending', 'fin_sends') as person, n.nspname = 'private' as inside
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('public', 'private') and (p.proname ~ '^fin_send' and p.proname not in ('fin_send_bill', 'fin_send_bill_choices', 'fin_send_back_day') or p.proname in ('fin_bill_sending', 'fin_link_practice_sent', 'fin_link_save_sent', 'require_fin_send')) loop
    if has_function_privilege('anon', x.oid, 'execute') or has_function_privilege('authenticated', x.oid, 'execute') <> x.person or has_function_privilege('service_role', x.oid, 'execute') <> (not x.person and not x.inside) then v := v || ' ' || x.f; end if;
  end loop;
  for x in select c.relname, c.relrowsecurity, c.oid from pg_class c where c.relnamespace = 'private'::regnamespace and c.relname in ('fin_link_sends', 'fin_link_payments', 'fin_link_suppliers', 'fin_link_accounts', 'fin_link_tax') loop
    if not x.relrowsecurity or not exists (select 1 from pg_trigger t where t.tgrelid = x.oid and t.tgname = 'aa_shared_demo') then v := v || ' ' || x.relname; end if;
    foreach q in array array['anon', 'authenticated', 'service_role'] loop if has_table_privilege(q, x.oid, 'select, insert, update, delete') then v := v || ' ' || x.relname || ' for ' || q; end if; end loop;
  end loop;
  if v = '' then passed := passed + 1; else fails := fails || ('1' || v); end if;

  -- 2 (S8) switching on asks from which day; with two steps, by who manages both; not together with bills that are kept there
  v := '';
  if pg_temp.opt(uo, a, l, '{"can_send": true}') not like 'ERR 22023 Choose the day from%' then v := v || ' no day'; end if;
  if pg_temp.opt(uo, a, l, '{"can_send": true, "send_from": "2024-01-01"}') not like 'ERR 22023 Choose the day from%' then v := v || ' an old day'; end if;
  if pg_temp.opt(uo, a, l, '{"send_from": "2026-12-01"}') not like 'ERR 22023%' then v := v || ' only a day'; end if;
  if pg_temp.opt(uv, a, l, '{"can_send": true, "send_from": "2026-12-01"}') not like nope then v := v || ' Vic'; end if;
  if pg_temp.opt(ub, a, l, '{"can_send": true, "send_from": "2026-12-01"}') not like nope then v := v || ' Bo'; end if;
  if pg_temp.opt(uo, a, l, '{"can_send": true, "send_from": "2026-12-01"}', 'aal1') not like nope then v := v || ' one step'; end if;
  if pg_temp.opt(uo, a, l, '{"can_send": true, "send_from": "2026-12-01", "bills_in": "provider", "bills_from": "2026-12-01"}') not like 'ERR 22023 The bills of a company are kept%' then v := v || ' both'; end if;
  r := pg_temp.opt(un, a, l, '{"can_send": true, "send_from": "2026-12-01"}'); if r like 'ERR%' then v := v || ' Nora can''t: ' || r; end if;
  if pg_temp.opt(uo, a, l, '{"bills_in": "provider", "bills_from": "2026-12-01"}') not like 'ERR 22023 The bills of a company are kept%' then v := v || ' kept as well'; end if;
  perform pg_temp.opt(ub, b, lb, '{"can_send": true, "send_from": "2026-12-01"}');
  if v = '' then passed := passed + 1; else fails := fails || ('2' || v); end if;

  -- 3 (S1) only an approved bill of this company, from that day on, goes by itself; never a wage. No note, no name of a person, no approver
  v := '';
  b1 := pg_temp.bill(a, co, uo, 'Fish One', 'F-1', 10000, 2000, '{"note": "secret note"}');
  perform pg_temp.bill(a, co, uo, 'Fish Waiting', 'F-2', 100, 0, '{}', 'waiting'); perform pg_temp.bill(a, co, uo, 'Fish Back', 'F-3', 100, 0, '{}', 'sent_back'); b2 := pg_temp.bill(a, co, uo, 'Fish Free', 'F-4', 100, 0, '{}', 'not_needed');
  perform pg_temp.bill(a, co2, uo, 'Fish Gamma', 'F-5', 100); perform pg_temp.bill(a, co, uo, 'Fish Old', 'F-6', 100, 0, '{"bill_date": "2026-11-30"}'); b3 := pg_temp.bill(a, co, uo, 'Payroll', 'P-1', 90000, 0, '{"line": "wages", "area": "shared"}');
  b4 := pg_temp.bill(a, co, uo, 'Fish Void', 'F-7', 100); perform pg_temp.void(uo, a, b4); perform pg_temp.bill(b, cob, ub, 'Fish B', 'F-8', 100);
  perform pg_temp.svc(format('select public.fin_send_open(''w'', %L)', l)); r := pg_temp.svc(format('select public.fin_send_next(%L, ''w'')', l));
  if r ~ 'secret|example.test' or r::jsonb ?| array['note', 'created_by', 'approved_by'] then v := v || ' too much: ' || r; end if;
  if (r::jsonb ->> 'supplier', r::jsonb ->> 'number', r::jsonb ->> 'net', r::jsonb ->> 'vat', r::jsonb ->> 'bill_date', r::jsonb -> 'accounts' ->> 'sure') is distinct from ('Fish One', 'F-1', '10000', '2000', '2026-12-10', '["food"]') then v := v || ' task: ' || r; end if;
  perform pg_temp.svc(format('select public.fin_send_close_round(%L, ''w'')', l));
  r := pg_temp.round(l); if r <> 'sent>sent' or (select string_agg(y.supplier, ',') from xe y) is distinct from 'Fish One' then v := v || ' went: ' || r || ' ' || (select string_agg(y.supplier, ',') from xe y); end if;
  r := pg_temp.round(l); if r <> '' then v := v || ' again: ' || r; end if;
  if (select count(*) from private.fin_link_sends s where s.organisation_id = b) <> 0 then v := v || ' B'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('3' || v); end if;

  -- 4 by hand: a bill that needs no approval, one or a list, all or none; not one that waits for approval; a wage only by who sees pay
  v := '';
  select z.id into i from private.fin_bills z where z.organisation_id = a and z.supplier_name = 'Fish Waiting';
  if pg_temp.r(un, format('select public.fin_send_bills(%L, %L)', a, array[b2, i])) not like 'ERR 22023 The bill from Fish Waiting is not approved yet%' or pg_temp.st(b2) <> 'none' then v := v || ' a list with one that waits'; end if;
  if pg_temp.r(un, format('select public.fin_send_bills(%L, %L)', a, array[b3])) not like 'ERR 22023 That bill was not found.' then v := v || ' Nora a wage'; end if;
  if pg_temp.r(uv, format('select public.fin_send_bills(%L, %L)', a, array[b2])) not like nope then v := v || ' Vic'; end if;
  if pg_temp.r(ub, format('select public.fin_send_bills(%L, %L)', a, array[b2])) not like nope or pg_temp.r(ub, format('select public.fin_send_bills(%L, %L)', b, array[b2])) not like 'ERR 22023%not found.' then v := v || ' Bo'; end if;
  if pg_temp.r(uo, format('select public.fin_send_bills(%L, %L)', a, array[b4])) not like 'ERR 22023 The bill from Fish Void was voided.' then v := v || ' voided'; end if;
  if pg_temp.r(uo, format('select public.fin_send_bills(%L, %L)', a, array[b1])) not like 'ERR 22023 The bill from Fish One is in Xero already.' then v := v || ' one that is there'; end if;
  select z.id into i from private.fin_bills z where z.organisation_id = a and z.supplier_name = 'Fish Gamma';
  if pg_temp.r(uo, format('select public.fin_send_bills(%L, %L)', a, array[i])) not like 'ERR 22023 Bills are not sent to Xero.%' then v := v || ' a company without'; end if;
  if pg_temp.r(un, format('select public.fin_send_bills(%L, %L)', a, array[b2])) <> '1' or pg_temp.r(uo, format('select public.fin_send_again(%L, %L)', a, b3)) <> '1' then v := v || ' not queued'; end if;
  if pg_temp.r(un, format('select public.fin_send_now(%L, %L)', a, array[b2, b3]))::jsonb <> jsonb_build_array(jsonb_build_object('link', l, 'provider', 'xero')) or pg_temp.r(ub, format('select public.fin_send_now(%L, %L)', b, array[b2])) <> '[]' then v := v || ' now'; end if;
  -- a visitor of the example that everybody shares sends nothing either, nor by asking the function itself
  begin
    insert into private.showcase_demo (organisation_id, login_user_id) values (a, uo) on conflict (singleton) do update set organisation_id = excluded.organisation_id, login_user_id = excluded.login_user_id;
    r := pg_temp.r(uo, format('select public.fin_send_now(%L, %L)', a, array[b2])); raise exception using errcode = 'T0001', message = r;
  exception when sqlstate 'T0001' then if sqlerrm not like 'ERR P0001 This example business is shared%' then v := v || ' the shared example: ' || sqlerrm; end if; end;
  -- a person who waits gets their own bill only
  r := pg_temp.round(l, 'ok', array[b2]); if r <> 'sent>sent' or pg_temp.st(b3) <> 'waiting' then v := v || ' only mine: ' || r; end if;
  r := pg_temp.round(l); if r <> 'sent>sent' or (select y.accounts from xe y where y.supplier = 'Payroll') is distinct from '["pay"]' then v := v || ' the wage: ' || r; end if;
  if pg_temp.r(un, format('select public.fin_bill_sending(%L, %L)', a, b3)) not like 'ERR 22023%not found.' or pg_temp.r(un, format('select public.fin_sends(%L)', a)) ~ 'Payroll|90000' then v := v || ' Nora reads the wage'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('4' || v); end if;

  -- 5 (S2) one worker for a company, one start for a try; a job's id once; a stopped worker's bill is not lost
  v := '';
  b1 := pg_temp.bill(a, co, uo, 'Two Workers', 'T-1', 5000);
  r := pg_temp.svc(format('select public.fin_send_open(''w1'', %L)', l)); if pg_temp.svc(format('select public.fin_send_open(''w2'', %L)', l)) <> '' then v := v || ' two open'; end if;
  j := pg_temp.svc(format('select public.fin_send_next(%L, ''w1'')', l))::jsonb;
  if pg_temp.svc(format('select public.fin_send_next(%L, ''w2'')', l)) <> '' or pg_temp.svc(format('select public.fin_send_start(%L, ''w2'')', j ->> 'send')) <> '' then v := v || ' the second works'; end if;
  r := pg_temp.svc(format('select public.fin_send_start(%L, ''w1'')', j ->> 'send')); if r not like 'th-' || (j ->> 'send') || '-%' or char_length(r) > 128 then v := v || ' key ' || r; end if;
  if pg_temp.svc(format('select public.fin_send_start(%L, ''w1'')', j ->> 'send')) <> '' then v := v || ' started twice'; end if;
  if pg_temp.svc(format('select public.fin_send_done(%L, ''w2'', ''{"outcome": "refused"}'')', j ->> 'send')) <> 'gone' then v := v || ' the other ends it'; end if;
  -- w1 is gone; its time is over
  update private.fin_links z set send_until = now() - interval '1 second' where z.id = l;
  r := pg_temp.round(l, 'ok'); if r <> 'not_there>waiting' then v := v || ' after w1: ' || r; end if;
  insert into xe (id, supplier, number, bill_date, total, vat, text) values ('xw1', 'Two Workers', 'T-1', '2026-12-10', 5000, 0, j ->> 'mark');
  r := pg_temp.round(l); if r <> 'same>sent' or (select count(*) from xe y where y.supplier = 'Two Workers') <> 1 then v := v || ' found: ' || r; end if;
  b1 := pg_temp.bill(a, co, uo, 'By Job', 'J-1', 5000); i := gen_random_uuid();
  update private.fin_links z set send_job_id = i, send_job_at = now() where z.id = l;
  if pg_temp.svc(format('select public.fin_send_open(''j'', null, %L)', gen_random_uuid())) <> '' or pg_temp.svc(format('select public.fin_send_open(''j'', null, %L)', i)) = '' or pg_temp.svc(format('select public.fin_send_open(''j2'', null, %L)', i)) <> '' then v := v || ' job'; end if;
  perform pg_temp.svc(format('select public.fin_send_close_round(%L, ''j'')', l)); perform pg_temp.round(l);
  if private.fin_send_due((select z from private.fin_links z where z.id = l)) then v := v || ' due with nothing to do'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('5' || v); end if;

  -- 6 (S3) the answer is lost. It is there: found, one bill. It is not: only looked for, then a person decides; a change meanwhile is looked for as it went
  v := '';
  b1 := pg_temp.bill(a, co, uo, 'Lost Made', 'L-1', 7000); b2 := pg_temp.bill(a, co, uo, 'Lost Changed', 'L-2', 7100);
  r := pg_temp.round(l, 'made'); if r !~ 'lost>waiting' then v := v || ' made: ' || r; end if;
  if (select count(*) from xe y where y.supplier ~ '^Lost') <> 2 then v := v || ' made ' || (select count(*) from xe y where y.supplier ~ '^Lost'); end if;
  r := pg_temp.edit(uo, a, b2, '{"reference": "L-22", "net_pence": 7200}'); if r like 'ERR%' then v := v || ' edit ' || r; end if; perform pg_temp.approve(b2);
  r := pg_temp.round(l); if r <> 'same>sent same>sent' or (select count(*) from xe y where y.supplier ~ '^Lost') <> 2 then v := v || ' found: ' || r; end if;
  if pg_temp.what(b1) <> 'none' or pg_temp.what(b2) <> 'differs' or (select f.facts -> 'fields' -> 0 from private.fin_send_problems(a, b2) f) is distinct from '{"what": "total", "here": 7200, "there": 7100}' then v := v || ' says: ' || pg_temp.what(b2) || ' ' || coalesce((select f.facts::text from private.fin_send_problems(a, b2) f), ''); end if;
  b3 := pg_temp.bill(a, co, uo, 'Lost Gone', 'L-3', 7300);
  r := pg_temp.round(l, 'lost') || ' ' || pg_temp.round(l) || ' ' || pg_temp.round(l); if r <> 'lost>waiting not_there>waiting not_there>waiting' then v := v || ' only looks: ' || r; end if;
  update private.fin_link_sends s set started_at = s.started_at - interval '11 minutes' where s.bill_id = b3;
  r := pg_temp.round(l); if r <> 'not_there>needs_you' or pg_temp.st(b3) <> 'needs_you lost' then v := v || ' asks: ' || r; end if;
  if pg_temp.round(l) <> '' then v := v || ' sent by itself after all'; end if;
  if pg_temp.r(un, format('select public.fin_send_again(%L, %L)', a, b3)) <> '1' then v := v || ' again'; end if;
  r := pg_temp.round(l); if r <> 'sent>sent' or (select count(*) from xe y where y.supplier = 'Lost Gone') <> 1 then v := v || ' then: ' || r; end if;
  -- refused for certain: a person, and no looking
  b4 := pg_temp.bill(a, co, uo, 'Refused', 'R-1', 100); r := pg_temp.round(l, 'refuse'); if r <> 'refused>needs_you' or (select s.started_at is not null or s.lost_figures is not null from private.fin_link_sends s where s.bill_id = b4) then v := v || ' refused ' || r; end if;
  -- a worker that says much later that it did send: that counts
  b5 := pg_temp.bill(a, co, uo, 'Late News', 'N-1', 100); perform pg_temp.round(l, 'lost'); select s.id into i from private.fin_link_sends s where s.bill_id = b5;
  r := pg_temp.svc(format('select public.fin_send_done(%L, ''long gone'', %L)', i, '{"outcome": "sent", "there": {"id": "late", "status": "draft", "total": 100, "vat": 0, "supplier": "Late News", "number": "N-1", "bill_date": "2026-12-10", "accounts": ["food"]}}')); if r <> 'sent' or pg_temp.round(l) <> '' then v := v || ' late: ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('6' || v); end if;

  -- 7 between taking a bill and sending it every switch and the approval are asked again
  v := '';
  b1 := pg_temp.bill(a, co, uo, 'Held', 'H-1', 4000); select z.connection_id into i from private.fin_links z where z.id = l;
  for x in select * from (values ('platform', $x$update private.app_settings set value = 'off' where key = 'integrations_enabled'$x$, $x$update private.app_settings set value = 'on' where key = 'integrations_enabled'$x$),
      ('provider', $x$update private.integration_providers set enabled = false where key = 'xero'$x$, $x$update private.integration_providers set enabled = true where key = 'xero'$x$),
      ('module', format('delete from public.organisation_modules where organisation_id = %L and module_key = ''finance''', a), format('insert into public.organisation_modules (organisation_id, module_key) values (%L, ''finance'')', a)),
      ('business', format('update public.integration_connections set status = ''disabled'' where id = %L', i), format('update public.integration_connections set status = ''active'' where id = %L', i)),
      ('archived', format('update private.fin_companies set archived_at = now() where id = %L', co), format('update private.fin_companies set archived_at = null where id = %L', co)),
      ('sign-in', format('update private.fin_links set status = ''sign_in_again'' where id = %L', l), format('update private.fin_links set status = ''connected'' where id = %L', l)),
      ('approval', format('update private.fin_bills set approval = ''waiting'' where id = %L', b1), format('update private.fin_bills set approval = ''approved'' where id = %L', b1)),
      ('a change', format('update private.fin_bills set line = ''energy'' where id = %L', b1), format('update private.fin_bills set line = ''stock_food'' where id = %L', b1))) y(what, off, back) loop
    perform pg_temp.svc(format('select public.fin_send_open(''w'', %L)', l)); j := nullif(pg_temp.svc(format('select public.fin_send_next(%L, ''w'')', l)), '')::jsonb;
    if j ->> 'supplier' is distinct from 'Held' then v := v || ' ' || x.what || ': not taken'; end if;
    execute x.off;
    if pg_temp.svc(format('select public.fin_send_start(%L, ''w'')', j ->> 'send')) <> '' then v := v || ' ' || x.what || ': sent'; end if;
    if x.what not in ('approval', 'a change') and pg_temp.svc(format('select public.fin_send_next(%L, ''w'')', l)) <> '' then v := v || ' ' || x.what || ': goes on'; end if;
    if x.what not in ('approval', 'a change') and private.fin_send_due((select z from private.fin_links z where z.id = l)) then v := v || ' ' || x.what || ': due'; end if;
    execute x.back;
    perform pg_temp.svc(format('select public.fin_send_close_round(%L, ''w'')', l));
  end loop;
  -- switched off: the queue is empty, and what waited doesn't go when it is switched on from a later day
  perform pg_temp.svc(format('select public.fin_send_open(''w'', %L)', l)); j := pg_temp.svc(format('select public.fin_send_next(%L, ''w'')', l))::jsonb;
  r := pg_temp.opt(uo, a, l, '{"can_send": false}'); if pg_temp.svc(format('select public.fin_send_start(%L, ''w'')', j ->> 'send')) <> '' or pg_temp.st(b1) <> 'none' then v := v || ' off: ' || pg_temp.st(b1); end if;
  if pg_temp.round(l) <> 'shut' or pg_temp.r(uo, format('select public.fin_send_bills(%L, %L)', a, array[b1])) not like 'ERR 22023 Bills are not sent%' then v := v || ' off and goes'; end if;
  perform pg_temp.svc(format('select public.fin_send_close_round(%L, ''w'')', l)); update private.fin_links z set send_until = null where z.id = l;
  perform pg_temp.opt(uo, a, l, '{"can_send": true, "send_from": "2026-12-20"}'); if pg_temp.round(l) <> '' or pg_temp.st(b1) <> 'none' then v := v || ' from a later day'; end if;
  perform pg_temp.opt(uo, a, l, '{"can_send": true, "send_from": "2026-12-01"}'); r := pg_temp.round(l); if r <> 'sent>sent' or (select count(*) from xe y where y.supplier = 'Held') <> 1 then v := v || ' on: ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('7' || v); end if;

  -- 8 it is there already: joined, or asked; on an account of pay, or one that is not matched, only who sees pay is told and answers
  v := '';
  insert into xe (id, supplier, number, bill_date, total, vat, status, accounts) values ('t1', 'Same Ltd', 'S-1', '2026-12-10', 1200, 200, 'approved', '["food"]'), ('t2', 'Same Ltd', 'S-2', '2026-12-10', 1300, 0, 'approved', '["pay"]'),
    ('t3', 'Same Ltd', 'S-3', '2026-12-10', 1400, 0, 'approved', '["odd"]'), ('t4', 'Same Ltd', 'INV-00044', '2026-12-10', 1499, 0, 'approved', '["food"]'), ('t5', 'Same Ltd', 'S-5', '2026-12-10', 1500, 0, 'approved', '[]'), ('t6', 'Same Ltd', 'INV-66', '2026-12-10', 1699, 0, 'approved', '["food"]');
  b1 := pg_temp.bill(a, co, uo, 'Same Ltd', 'S-1', 1000, 200); b2 := pg_temp.bill(a, co, uo, 'Same Ltd', 'S-2', 1300); b3 := pg_temp.bill(a, co, uo, 'Same Ltd', 'S-3', 1400); b4 := pg_temp.bill(a, co, uo, 'Same Ltd', '44', 1400); b5 := pg_temp.bill(a, co, uo, 'Same Ltd', 'S-5', 1500);
  r := pg_temp.round(l); n := (select count(*) from xe y where y.supplier = 'Same Ltd');
  if n <> 6 or pg_temp.st(b1) <> 'sent' or (select string_agg(pg_temp.st(y), ',') from unnest(array[b2, b3, b4, b5]) y) <> 'needs_you same,needs_you same,needs_you same,needs_you same' then v := v || ' ' || n || ': ' || r; end if;
  foreach i in array array[b2, b3, b5] loop
    r := pg_temp.r(un, format('select public.fin_bill_sending(%L, %L)', a, i));
    if (r::jsonb -> 'pay') <> 'true' or r::jsonb -> 'detail' <> '{}' then v := v || ' Nora reads ' || r; end if;
    if pg_temp.answer(un, a, i, '{"not_same": true}') not like 'ERR 42501 Somebody who can see pay%' or pg_temp.answer(un, a, i, '{"same": "t2"}') not like nope or pg_temp.r(un, format('select public.fin_send_close(%L, %L, %L)', a, i, pg_temp.seen(i))) not like nope then v := v || ' Nora answers'; end if;
  end loop;
  if pg_temp.r(un, format('select public.fin_sends(%L)', a)) ~ '"t2"|"t3"|"t5"' then v := v || ' Nora''s list'; end if;
  r := pg_temp.r(un, format('select public.fin_bill_sending(%L, %L)', a, b4)); if r::jsonb -> 'detail' -> 'candidates' -> 0 ->> 'number' is distinct from 'INV-00044' or r ~ 'accounts|print' then v := v || ' Nora can''t read hers: ' || r; end if;
  if pg_temp.r(uo, format('select public.fin_bill_sending(%L, %L)', a, b2))::jsonb -> 'detail' -> 'candidates' -> 0 ->> 'id' is distinct from 't2' then v := v || ' Olive can''t'; end if;
  if pg_temp.answer(un, a, b4, '{"same": "t1"}') not like 'ERR 22023 Choose from the list.' or pg_temp.answer(un, a, b4, '{"account": "food"}') not like 'ERR 22023 Choose from the list.' or pg_temp.answer(uv, a, b4, '{"not_same": true}') not like nope or pg_temp.answer(ub, a, b4, '{"not_same": true}') not like nope then v := v || ' odd answers'; end if;
  if pg_temp.r(un, format('select public.fin_send_answer(%L, %L, ''old'', ''{"not_same": true}'')', a, b4)) not like 'ERR 22023 This has changed%' then v := v || ' an old page'; end if;
  r := pg_temp.answer(un, a, b4, '{"not_same": true}'); r := r || pg_temp.round(l); if r <> 'sent>sent' or (select count(*) from xe y where y.supplier = 'Same Ltd' and y.number = '44') <> 1 then v := v || ' another one: ' || r; end if;
  r := pg_temp.answer(uo, a, b2, '{"same": "t2"}'); if r <> '' or (select (s.ours, s.joined_pay, s.external_id)::text from private.fin_link_sends s where s.bill_id = b2) <> '(f,t,t2)' then v := v || ' joined: ' || r; end if;
  if pg_temp.what(b2) <> 'none' then v := v || ' ' || pg_temp.what(b2); end if;
  -- an answer is about the bill as it was
  b4 := pg_temp.bill(a, co, uo, 'Same Ltd', '66', 1600); perform pg_temp.round(l); perform pg_temp.answer(un, a, b4, '{"not_same": true}'); r := pg_temp.edit(uo, a, b4, '{"net_pence": 1699}'); perform pg_temp.approve(b4); r := pg_temp.round(l); if r <> 'ask>needs_you' then v := v || ' after a change: ' || r; end if;
  -- the same bill typed twice here: asked, and not joined twice
  b5 := pg_temp.bill(a, co, uo, 'Same Ltd', 'S/1', 1000, 200); r := pg_temp.round(l); if r <> 'ask>needs_you' or pg_temp.st(b5) <> 'needs_you twice' then v := v || ' twice: ' || r; end if;
  if pg_temp.answer(uo, a, b5, '{"same": "t1"}') not like 'ERR 22023 That bill in Xero belongs to another%' then v := v || ' joined twice'; end if;
  -- "I have added it myself" ends it, and it never goes
  r := pg_temp.r(uo, format('select public.fin_send_close(%L, %L, %L)', a, b5, pg_temp.seen(b5))); if r <> '' or pg_temp.round(l) <> '' or pg_temp.st(b5) <> 'removed by_hand' then v := v || ' closed: ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('8' || v); end if;

  -- 9 (S6) an account, a supplier, a kind of no VAT: asked once, then known; the two parts of the VAT hold for this bill only
  v := '';
  insert into private.fin_account_map (organisation_id, location_id, account_key, line, area) values (a, null, 'gas', 'energy', 'shared');
  b1 := pg_temp.bill(a, co, uo, 'Ask Co', 'A-1', 10000, 1000, '{"line": "energy", "area": "shared"}'); perform pg_temp.svc(format('select public.fin_send_open(''w'', %L)', l)); j := pg_temp.svc(format('select public.fin_send_next(%L, ''w'')', l))::jsonb;
  if j -> 'accounts' -> 'sure' <> '["gas", "power"]' or j -> 'account' <> 'null' then v := v || ' accounts: ' || j; end if; u := (j ->> 'send')::uuid;
  for x in select * from (values ('which_account', '{"accounts": [{"id": "gas"}, {"id": "power"}]}', '{"account": "food"}', '{"account": "gas"}', 'account', '"gas"'), ('which_supplier', '{"suppliers": [{"id": "c1"}, {"id": "c2"}]}', '{"supplier": "c3"}', '{"supplier": "c2"}', 'known_supplier', '{"id": "c2"}'),
      ('no_vat', '{"account": "gas", "choices": ["EXEMPTINPUT", "NONE"]}', '{"no_vat": "INPUT2"}', '{"no_vat": "NONE"}', 'no_vat', '{"gas": "NONE"}'), ('which_part', '{"parts": [{"id": "o1"}, {"id": "o2"}]}', '{"part": "o3"}', '{"part": "o2"}', 'option', '"o2"'), ('mixed_vat', '{"at20": "5000", "rest": "5000"}', '{"mixed_vat": false}', '{"mixed_vat": true}', 'mixed_vat', 'true')) y(reason, detail, bad, good, k, becomes) loop
    r := pg_temp.svc(format('select public.fin_send_done(%L, ''w'', %L)', u, jsonb_build_object('outcome', 'stop', 'reason', x.reason, 'detail', x.detail::jsonb))); if r <> 'needs_you' then v := v || ' ' || x.reason || ' ' || r; end if;
    if pg_temp.answer(un, a, b1, x.bad::jsonb) not like 'ERR 22023 Choose from the list.' then v := v || ' ' || x.reason || ' takes anything'; end if;
    r := pg_temp.answer(un, a, b1, x.good::jsonb); if r <> '' then v := v || ' ' || x.reason || ' ' || r; end if;
    j := pg_temp.svc(format('select public.fin_send_next(%L, ''w'')', l))::jsonb; if j -> x.k is distinct from x.becomes::jsonb then v := v || ' ' || x.reason || ' → ' || coalesce((j -> x.k)::text, 'nothing'); end if;
  end loop;
  perform pg_temp.svc(format('select public.fin_send_done(%L, ''w'', ''{"outcome": "stop", "reason": "locked", "detail": {"to": "2026-12-31"}}'')', u)); perform pg_temp.svc(format('select public.fin_send_close_round(%L, ''w'')', l)); if pg_temp.st(b1) <> 'needs_you locked' then v := v || ' S5'; end if;
  b2 := pg_temp.bill(a, co, uo, 'Ask Co', 'A-2', 10000, 1000, '{"line": "energy", "area": "shared"}'); perform pg_temp.svc(format('select public.fin_send_open(''w'', %L)', l)); j := pg_temp.svc(format('select public.fin_send_next(%L, ''w'')', l))::jsonb; perform pg_temp.svc(format('select public.fin_send_close_round(%L, ''w'')', l));
  if (j ->> 'account', j -> 'known_supplier' ->> 'id', j -> 'no_vat' ->> 'gas', j ->> 'mixed_vat', j ->> 'option') is distinct from ('gas', 'c2', 'NONE', 'false', null) then v := v || ' the next one: ' || j; end if;
  perform pg_temp.round(l);
  if v = '' then passed := passed + 1; else fails := fails || ('9' || v); end if;

  -- 10 (S4) voided here: a draft there goes; one that somebody approved or changed stays, and a person is told; a joined one is never touched
  v := '';
  b1 := pg_temp.bill(a, co, uo, 'Void Draft', 'V-1', 100); b2 := pg_temp.bill(a, co, uo, 'Void Approved', 'V-2', 200); b3 := pg_temp.bill(a, co, uo, 'Void Changed', 'V-3', 300); b4 := pg_temp.bill(a, co, uo, 'Void Joined', 'V-4', 400);
  insert into xe (id, supplier, number, bill_date, total, vat) values ('v4', 'Void Joined', 'V-4', '2026-12-10', 400, 0); perform pg_temp.round(l);
  update xe set status = 'approved' where supplier = 'Void Approved'; update xe set changed = true where supplier = 'Void Changed';
  foreach i in array array[b1, b2, b3, b4] loop r := pg_temp.void(uo, a, i); if r <> '' then v := v || ' void ' || r; end if; end loop;
  if pg_temp.what(b1) <> 'none' or pg_temp.what(b4) <> 'void_here' then v := v || ' before: ' || pg_temp.what(b1) || pg_temp.what(b4); end if;
  r := pg_temp.round(l); if (select string_agg(y.status, ',' order by y.number) from xe y where y.supplier ~ '^Void') <> 'deleted,approved,draft,draft' then v := v || ' ' || r; end if;
  if (select string_agg(pg_temp.st(y) || ':' || pg_temp.what(y), ',') from unnest(array[b1, b2, b3, b4]) y) <> 'removed void:none,sent:void_here,sent:void_here,sent:void_here' then v := v || ' says ' || (select string_agg(pg_temp.st(y) || ':' || pg_temp.what(y), ',') from unnest(array[b1, b2, b3, b4]) y); end if;
  if pg_temp.round(l) <> '' then v := v || ' tries again'; end if;
  update xe set status = 'voided' where supplier = 'Void Approved'; perform pg_temp.back(l); if pg_temp.what(b2) <> 'none' then v := v || ' done there: ' || pg_temp.what(b2); end if;
  -- voided while nobody knows whether it is there: it is still asked, and can be closed. One that never went is not
  b1 := pg_temp.bill(a, co, uo, 'Void Lost', 'V-5', 500); perform pg_temp.round(l, 'lost'); b2 := pg_temp.bill(a, co, uo, 'Void Refused', 'V-6', 600); perform pg_temp.round(l, 'refuse'); perform pg_temp.void(uo, a, b1); perform pg_temp.void(uo, a, b2);
  update private.fin_link_sends s set started_at = s.started_at - interval '11 minutes' where s.bill_id = b1; perform pg_temp.round(l); r := pg_temp.r(un, format('select public.fin_sends(%L)', a)); if pg_temp.st(b1) <> 'needs_you lost' or r !~ 'Void Lost' or r ~ 'Void Refused' then v := v || ' lost and voided: ' || pg_temp.st(b1); end if;
  if pg_temp.r(un, format('select public.fin_send_close(%L, %L, %L)', a, b1, pg_temp.seen(b1))) <> '' or pg_temp.r(un, format('select public.fin_sends(%L)', a)) ~ 'Void Lost' then v := v || ' not closed'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('10' || v); end if;

  -- 11 photos: those of the moment it went, ten at most, each once; a later page doesn't go by itself; one that can't go can be closed
  v := '';
  b1 := pg_temp.bill(a, co, uo, 'Photos', 'PH-1', 100); update private.fin_bills z set pages = (select array_agg('p' || y) from generate_series(1, 12) y) where z.id = b1; perform pg_temp.approve(b1);
  r := pg_temp.round(l); if r <> 'sent>sent photo:1 photo:2 photo:3 photo:4 photo:5 photo:6 photo:7 photo:8 photo:9 photo:10' then v := v || ' ' || r; end if;
  if pg_temp.what(b1) <> 'photos' then v := v || ' two too many: ' || pg_temp.what(b1); end if;
  if pg_temp.looked(un, a, b1, 'photos') <> '' or pg_temp.what(b1) <> 'none' then v := v || ' closed'; end if;
  b2 := pg_temp.bill(a, co, uo, 'Photo Late', 'PH-2', 100); perform pg_temp.round(l); update private.fin_bills z set pages = '{late}' where z.id = b2; perform pg_temp.approve(b2); r := pg_temp.round(l); if r <> '' or pg_temp.what(b2) <> 'differs' then v := v || ' late: ' || r || pg_temp.what(b2); end if;
  -- not while the approval is withdrawn or sending is off; five failures end it
  b3 := pg_temp.bill(a, co, uo, 'Photo Held', 'PH-3', 100); update private.fin_bills z set pages = '{h1}' where z.id = b3; perform pg_temp.approve(b3);
  perform pg_temp.svc(format('select public.fin_send_open(''w'', %L)', l)); j := pg_temp.svc(format('select public.fin_send_next(%L, ''w'')', l))::jsonb; perform pg_temp.svc(format('select public.fin_send_start(%L, ''w'')', j ->> 'send'));
  perform pg_temp.svc(format('select public.fin_send_done(%L, ''w'', %L)', j ->> 'send', '{"outcome": "sent", "there": {"id": "ph3", "status": "draft", "total": 100, "vat": 0, "supplier": "Photo Held", "number": "PH-3", "bill_date": "2026-12-10", "accounts": ["food"]}}'));
  perform pg_temp.approve(b3, 'waiting'); if pg_temp.svc(format('select public.fin_send_next(%L, ''w'')', l)) <> '' then v := v || ' a photo without approval'; end if; perform pg_temp.approve(b3);
  for n in 1 .. 6 loop update private.fin_link_sends s set next_at = null where s.bill_id = b3; r := pg_temp.svc(format('select public.fin_send_next(%L, ''w'')', l)); if r::jsonb ->> 'path' is distinct from 'h1' then v := v || ' try ' || n || ': ' || r; end if; perform pg_temp.svc(format('select public.fin_send_photo(%L, ''w'', ''h1'', ''later'')', j ->> 'send')); end loop;
  if pg_temp.svc(format('select public.fin_send_next(%L, ''w'')', l)) <> '' or pg_temp.what(b3) <> 'photos' then v := v || ' for ever: ' || pg_temp.what(b3); end if; perform pg_temp.svc(format('select public.fin_send_close_round(%L, ''w'')', l));
  if v = '' then passed := passed + 1; else fails := fails || ('11' || v); end if;

  -- 12 (S7) a credit note goes as one, and its payments there are not read as payments of a bill
  v := '';
  b1 := pg_temp.bill(a, co, uo, 'Credit Co', 'CN-1', 500, 100, '{"is_credit": true}'); r := pg_temp.round(l); if r <> 'sent>sent' or not (select y.credit from xe y where y.supplier = 'Credit Co') then v := v || ' ' || r; end if;
  perform pg_temp.pay((select y.id from xe y where y.supplier = 'Credit Co'), 'refund', 600, '2026-12-20'); perform pg_temp.back(l); if pg_temp.paid(b1) <> 'none' or pg_temp.what(b1) <> 'none' then v := v || ' ' || pg_temp.paid(b1) || pg_temp.what(b1); end if;
  if v = '' then passed := passed + 1; else fails := fails || ('12' || v); end if;

  -- 13 (B1, B2, B3) a payment there is one here, once, by nobody; parts; removed there, undone here
  v := '';
  b1 := pg_temp.bill(a, co, uo, 'Paid There', 'B-1', 10000, 2000); perform pg_temp.round(l); q := (select y.id from xe y where y.supplier = 'Paid There');
  perform pg_temp.back(l); if pg_temp.paid(b1) <> 'none' then v := v || ' early'; end if;
  perform pg_temp.pay(q, 'p1', 5000, '2026-12-20'); perform pg_temp.back(l); perform pg_temp.back(l); if pg_temp.paid(b1) <> 'xero 5000' then v := v || ' a part: ' || pg_temp.paid(b1); end if;
  perform pg_temp.pay(q, 'p2', 7000, '2026-12-22'); perform pg_temp.back(l); perform pg_temp.back(l); if pg_temp.paid(b1) <> 'xero 5000, xero 7000' or pg_temp.what(b1) <> 'none' then v := v || ' all: ' || pg_temp.paid(b1) || pg_temp.what(b1); end if;
  if (select count(*) from private.fin_bill_payments p where p.bill_id = b1 and (p.recorded_by is not null or not p.in_books)) <> 0 or private.fin_bill_left((select z from private.fin_bills z where z.id = b1)) <> 0 then v := v || ' by whom'; end if;
  perform pg_temp.unpay(q, 'p2'); perform pg_temp.back(l); if pg_temp.paid(b1) <> 'xero 5000, (xero 7000)' or (select p.reversed_reason from private.fin_bill_payments p where p.bill_id = b1 and p.reversed_at is not null) <> 'Removed in Xero' or pg_temp.what(b1) <> 'none' then v := v || ' removed: ' || pg_temp.paid(b1) || pg_temp.what(b1); end if;
  perform pg_temp.pay(q, 'p3', 7000, '2026-12-23'); perform pg_temp.back(l); if pg_temp.paid(b1) <> 'xero 5000, xero 7000, (xero 7000)' then v := v || ' again: ' || pg_temp.paid(b1); end if;
  if (select (s.approved_on, s.there ->> 'status')::text from private.fin_link_sends s where s.bill_id = b1) <> '(2027-01-04,paid)' then v := v || ' steps'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('13' || v); end if;

  -- 14 (B4, B6) paid here and there is one payment: the nearest day first; what a person says is not in Xero is never the same one
  v := '';
  b1 := pg_temp.bill(a, co, uo, 'Paid Both', 'B-2', 9000); perform pg_temp.round(l); r := pg_temp.pays(un, a, b1, 9000, '2026-12-20'); if r <> '1' then v := v || ' ' || r; end if;
  perform pg_temp.pay((select y.id from xe y where y.supplier = 'Paid Both'), 'q1', 9000, '2026-12-28'); perform pg_temp.back(l); if pg_temp.paid(b1) <> 'bank 9000' or pg_temp.what(b1) <> 'none' then v := v || ' both: ' || pg_temp.paid(b1) || pg_temp.what(b1); end if;
  b2 := pg_temp.bill(a, co, uo, 'Paid Parts', 'B-3', 9000); perform pg_temp.round(l); q := (select y.id from xe y where y.supplier = 'Paid Parts');
  perform pg_temp.pays(un, a, b2, 3000, '2026-12-12'); perform pg_temp.pays(un, a, b2, 3000, '2026-12-28'); perform pg_temp.pay(q, 'q2', 3000, '2026-12-27'); perform pg_temp.back(l);
  if pg_temp.paid(b2) <> 'bank 3000, bank 3000' or (select p.paid_on from private.fin_link_payments y join private.fin_bill_payments p on p.id = y.payment_id where y.external_id = 'q2') <> '2026-12-28' then v := v || ' nearest: ' || pg_temp.paid(b2); end if;
  b3 := pg_temp.bill(a, co, uo, 'Paid Apart', 'B-4', 9000); perform pg_temp.round(l); q := (select y.id from xe y where y.supplier = 'Paid Apart');
  perform pg_temp.pays(un, a, b3, 3000, '2026-12-20', 'false'); perform pg_temp.pay(q, 'q3', 3000, '2026-12-20'); perform pg_temp.back(l); if pg_temp.paid(b3) <> 'bank 3000, xero 3000' then v := v || ' apart: ' || pg_temp.paid(b3); end if;
  -- all paid here "not in Xero", and then there as well: no third payment, and somebody is told
  perform pg_temp.pays(un, a, b3, 3000, '2026-12-21', 'false'); perform pg_temp.pay(q, 'q4', 6000, '2026-12-29'); perform pg_temp.back(l); if pg_temp.paid(b3) <> 'bank 3000, xero 3000, bank 3000' or pg_temp.what(b3) <> 'payment_missing more' then v := v || ' too much: ' || pg_temp.paid(b3) || pg_temp.what(b3); end if;
  -- "it is there as well", and it isn't
  b4 := pg_temp.bill(a, co, uo, 'Paid Said', 'B-5', 9000); perform pg_temp.round(l); perform pg_temp.pays(un, a, b4, 9000, '2026-12-20', 'true'); perform pg_temp.back(l); if pg_temp.what(b4) <> 'none' then v := v || ' too early: ' || pg_temp.what(b4); end if;
  update private.fin_bill_payments p set recorded_at = now() - interval '8 days' where p.bill_id = b4; if pg_temp.what(b4) <> 'not_there' then v := v || ' said: ' || pg_temp.what(b4); end if;
  b5 := pg_temp.bill(a, co, uo, 'Paid Bad', 'B-6', 9000); if pg_temp.pays(un, a, b5, 9000, '2026-12-20', '"yes"') not like 'ERR 22023 These payments are not valid.' then v := v || ' a word'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('14' || v); end if;

  -- 15 (B5) deleted there: said, and it can go again; its payments are undone
  v := '';
  b1 := pg_temp.bill(a, co, uo, 'Gone There', 'G-1', 800); perform pg_temp.round(l); update xe set status = 'deleted' where supplier = 'Gone There'; perform pg_temp.back(l);
  if pg_temp.what(b1) <> 'removed_there' or pg_temp.round(l) <> '' then v := v || ' ' || pg_temp.what(b1); end if;
  if pg_temp.r(un, format('select public.fin_send_again(%L, %L)', a, b1)) <> '1' then v := v || ' again'; end if; r := pg_temp.round(l); if r <> 'sent>sent' or (select count(*) from xe y where y.supplier = 'Gone There' and y.status <> 'deleted') <> 1 or pg_temp.what(b1) <> 'none' then v := v || ' ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('15' || v); end if;

  -- 16 why a payment is not recorded, and that it is once the reason is gone; "looked at" holds for these facts only
  v := '';
  b1 := pg_temp.bill(a, co, uo, 'Why Approval', 'W-1', 6000); perform pg_temp.round(l); q := (select y.id from xe y where y.supplier = 'Why Approval'); perform pg_temp.approve(b1, 'waiting'); perform pg_temp.pay(q, 'w1', 6000, '2026-12-20'); perform pg_temp.back(l);
  if pg_temp.paid(b1) <> 'none' or pg_temp.what(b1) <> 'paid_there_owed_here not_approved' then v := v || ' ' || pg_temp.paid(b1) || pg_temp.what(b1); end if;
  perform pg_temp.approve(b1); perform pg_temp.back(l); if pg_temp.paid(b1) <> 'xero 6000' or pg_temp.what(b1) <> 'none' then v := v || ' then ' || pg_temp.paid(b1) || pg_temp.what(b1); end if;
  b2 := pg_temp.bill(a, co, uo, 'Why Total', 'W-2', 6000); perform pg_temp.round(l); q := (select y.id from xe y where y.supplier = 'Why Total'); update xe set total = 5000 where id = q; perform pg_temp.pay(q, 'w2', 5000, '2026-12-20'); perform pg_temp.back(l);
  if pg_temp.paid(b2) <> 'none' or pg_temp.what(b2) <> 'differs, paid_there_owed_here lowered' then v := v || ' total: ' || pg_temp.what(b2); end if;
  if pg_temp.looked(uv, a, b2, 'differs') not like nope or pg_temp.looked(un, a, b2, 'differs') <> '' or pg_temp.what(b2) <> 'paid_there_owed_here lowered' then v := v || ' looked: ' || pg_temp.what(b2); end if;
  if pg_temp.r(un, format('select public.fin_send_looked(%L, %L, ''differs'', ''x'')', a, b2)) not like 'ERR 22023 This has changed%' then v := v || ' any stamp'; end if;
  update xe set total = 5500, payments = jsonb_set(payments, '{0,pence}', '5500') where id = q; perform pg_temp.back(l); if pg_temp.what(b2) <> 'differs, paid_there_owed_here lowered' then v := v || ' new facts: ' || pg_temp.what(b2); end if;
  -- a credit note there
  b3 := pg_temp.bill(a, co, uo, 'Why Credit', 'W-3', 6000); perform pg_temp.round(l); q := (select y.id from xe y where y.supplier = 'Why Credit'); update xe set credited = 1000 where id = q; perform pg_temp.pay(q, 'w3', 5000, '2026-12-20'); perform pg_temp.back(l);
  if pg_temp.paid(b3) <> 'xero 5000' or pg_temp.what(b3) <> 'paid_there_owed_here credit' or (select f.facts ->> 'pence' from private.fin_send_problems(a, b3) f) <> '1000' then v := v || ' credit: ' || pg_temp.paid(b3) || pg_temp.what(b3); end if;
  -- joined by nobody who sees pay, and moved to an account of pay there
  insert into xe (id, supplier, number, bill_date, total, vat) values ('w4', 'Why Pay', 'W-4', '2026-12-10', 6000, 0); b4 := pg_temp.bill(a, co, uo, 'Why Pay', 'W-4', 6000); perform pg_temp.round(l); update xe set accounts = '["pay"]' where id = 'w4'; perform pg_temp.pay('w4', 'w4', 2000, '2026-12-20'); perform pg_temp.back(l);
  if pg_temp.paid(b4) <> 'none' or pg_temp.what(b4) <> 'payment_missing account' then v := v || ' pay: ' || pg_temp.paid(b4) || pg_temp.what(b4); end if;
  r := pg_temp.r(un, format('select public.fin_bill_sending(%L, %L)', a, b4)); if r ~ '2000' or r::jsonb -> 'total' <> 'null' or r::jsonb -> 'problems' -> 0 -> 'pay' <> 'true' or pg_temp.looked(un, a, b4, 'payment_missing') not like 'ERR 42501 Somebody who can see pay%' then v := v || ' Nora: ' || r; end if;
  if pg_temp.looked(uo, a, b4, 'payment_missing') <> '' then v := v || ' Olive'; end if;
  -- a day that has not come
  b5 := pg_temp.bill(a, co, uo, 'Why Later', 'W-5', 6000); perform pg_temp.round(l); q := (select y.id from xe y where y.supplier = 'Why Later'); perform pg_temp.pay(q, 'w5', 6000, '2027-01-08'); perform pg_temp.back(l); r := pg_temp.paid(b5) || pg_temp.what(b5); perform set_config('test.today', '2027-01-08', true); perform pg_temp.back(l); r := r || ' ' || pg_temp.paid(b5); perform set_config('test.today', '2027-01-04', true);
  if r <> 'nonenone xero 6000' then v := v || ' later: ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('16' || v); end if;

  -- 17 what a person undoes stays undone, and is said; typed again it is that payment; "removed in Xero" goes once it is undone here
  v := '';
  b1 := pg_temp.bill(a, co, uo, 'Undo', 'U-1', 6000); perform pg_temp.round(l); q := (select y.id from xe y where y.supplier = 'Undo'); perform pg_temp.pay(q, 'u1', 6000, '2026-12-20'); perform pg_temp.back(l); r := pg_temp.undo(un, a, b1, 'xero'); perform pg_temp.back(l);
  if r <> '' or pg_temp.paid(b1) <> '(xero 6000)' or pg_temp.what(b1) <> 'paid_there_owed_here undone' then v := v || ' undone: ' || r || pg_temp.paid(b1) || pg_temp.what(b1); end if;
  perform pg_temp.pays(un, a, b1, 6000, '2026-12-21'); perform pg_temp.back(l); if pg_temp.paid(b1) <> 'bank 6000, (xero 6000)' or pg_temp.what(b1) <> 'none' then v := v || ' typed: ' || pg_temp.paid(b1) || pg_temp.what(b1); end if;
  perform pg_temp.unpay(q, 'u1'); perform pg_temp.back(l); if pg_temp.paid(b1) <> 'bank 6000, (xero 6000)' or pg_temp.what(b1) <> 'payment_gone' then v := v || ' gone: ' || pg_temp.paid(b1) || pg_temp.what(b1); end if;
  perform pg_temp.undo(un, a, b1); if pg_temp.what(b1) <> 'none' then v := v || ' after: ' || pg_temp.what(b1); end if;
  if v = '' then passed := passed + 1; else fails := fails || ('17' || v); end if;

  -- 18 My work counts what this person can answer, and nothing else
  v := '';
  n := (select count(*) from private.fin_link_sends s where s.organisation_id = a);
  r := pg_temp.r(un, format('select jsonb_agg(q.bill_id) from (select * from private.fin_send_asks(%L)) q', a)); -- as a person the private schema is closed
  if r not like 'ERR 42501%' then v := v || ' open: ' || left(r, 80); end if;
  perform set_config('request.jwt.claims', json_build_object('sub', un, 'role', 'authenticated', 'aal', 'aal2')::text, true); j := (select jsonb_agg(q.bill_id) from private.fin_send_asks(a) q); q := (select f.title from private.finance_attention(a) f where f.kind = 'bill_in_accounts');
  perform set_config('request.jwt.claims', json_build_object('sub', uv, 'role', 'authenticated', 'aal', 'aal2')::text, true); if exists (select 1 from private.finance_attention(a) f where f.kind = 'bill_in_accounts') then v := v || ' Vic'; end if;
  perform set_config('request.jwt.claims', '', true);
  select z.bill_id into i from private.fin_link_sends z where z.organisation_id = a and z.state = 'needs_you' and z.detail -> 'candidates' -> 0 ->> 'id' = 't3';
  if j @> to_jsonb(i) or j @> to_jsonb(b4) or jsonb_array_length(j) < 3 or q <> jsonb_array_length(j) || ' bills need you in Xero' then v := v || ' Nora: ' || coalesce(q, 'nothing') || ' of ' || n; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('18' || v); end if;

  -- 19 after disconnecting: since when nobody reads it; a draft of a voided bill is said; connecting again goes on where it was; another organisation gets nothing by itself
  v := '';
  b1 := pg_temp.bill(a, co, uo, 'Again One', 'C-1', 700); b2 := pg_temp.bill(a, co, uo, 'Again Void', 'C-2', 700); perform pg_temp.round(l); b3 := pg_temp.bill(a, co, uo, 'Again Lost', 'C-3', 700); perform pg_temp.round(l, 'made');
  update private.fin_links z set status = 'disconnected', ended_at = now(), connection_id = null where z.id = l; perform pg_temp.void(uo, a, b2);
  if pg_temp.what(b2) <> 'void_here' then v := v || ' the draft is still there: ' || pg_temp.what(b2); end if;
  r := pg_temp.r(un, format('select public.fin_bill_sending(%L, %L)', a, b1)); if r::jsonb ->> 'unread_since' is null or r::jsonb -> 'disconnected' <> 'true' then v := v || ' since: ' || r; end if;
  r := pg_temp.r(un, format('select public.fin_sends(%L)', a)); if r::jsonb -> 'unread' ->> 'since' is null or (r::jsonb -> 'unread' ->> 'bills')::int < 1 or r::jsonb -> 'in_books' @> to_jsonb(b1) then v := v || ' the list says nothing: ' || (r::jsonb -> 'unread')::text; end if;
  l2 := pg_temp.link(a, co, uo, 'other-' || sfx); perform pg_temp.opt(uo, a, l2, '{"can_send": true, "send_from": "2026-12-01"}'); perform pg_temp.svc(format('select public.fin_send_open(''w'', %L)', l2));
  if exists (select 1 from private.fin_link_sends s where s.link_id = l2 and s.bill_id in (b1, b3)) then v := v || ' another organisation gets them'; end if;
  update private.fin_links z set status = 'disconnected', ended_at = now(), connection_id = null where z.id = l2; delete from private.fin_link_sends s where s.link_id = l2;
  l2 := pg_temp.link(a, co, uo, 'alpha-' || sfx);
  if exists (select 1 from private.fin_link_sends s where s.link_id = l) or (select count(*) from private.fin_link_suppliers z where z.link_id = l2) <> 1 or (select z.sent_read_at is null or z.can_send from private.fin_links z where z.id = l2) then v := v || ' not carried over'; end if;
  perform pg_temp.pay((select y.id from xe y where y.supplier = 'Again One'), 'c1', 700, '2026-12-20'); perform pg_temp.back(l2); if pg_temp.paid(b1) <> 'xero 700' then v := v || ' read with sending off: ' || pg_temp.paid(b1); end if;
  update private.fin_links z set read_worker = null, reading_until = null where z.id = l2;
  if pg_temp.r(null, format('select public.fin_link_claim(''r2'', %L)', l2), 'aal1', 'service_role') not like '%"sent"%' then v := v || ' claim'; end if;
  perform pg_temp.opt(uo, a, l2, '{"can_send": true, "send_from": "2026-12-01"}'); perform pg_temp.round(l2); if (select string_agg(y.supplier || ' ' || y.status, ',' order by y.supplier) from xe y where y.supplier ~ '^Again') <> 'Again Lost draft,Again One paid,Again Void deleted' then v := v || ' ' || (select string_agg(y.supplier || ' ' || y.status, ',' order by y.supplier) from xe y where y.supplier ~ '^Again'); end if;
  l := l2;
  if v = '' then passed := passed + 1; else fails := fails || ('19' || v); end if;

  -- 20 no bill is there twice after all this, and every one that is there is known here
  v := (select coalesce(string_agg(' ' || q0.supplier || ' ' || coalesce(q0.number, '-'), ''), '') from (select y.supplier, y.number from xe y where y.status <> 'deleted' group by 1, 2 having count(*) > 1) q0);
  v := v || (select coalesce(string_agg(' unknown: ' || y.supplier, ''), '') from xe y where y.text <> '' and y.status <> 'deleted' and not exists (select 1 from private.fin_link_sends s where s.external_id = y.id));
  if v = '' then passed := passed + 1; else fails := fails || ('20' || v); end if;

  -- 21 the company moves its bills to Xero later: a bill that went there counts once, here by its day here
  v := '';
  b1 := pg_temp.bill(a, co, uo, 'Moved Later', 'M-1', 4400); perform pg_temp.round(l); q := (select y.id from xe y where y.supplier = 'Moved Later');
  perform pg_temp.opt(uo, a, l, '{"can_send": false}'); r := pg_temp.opt(uo, a, l, '{"bills_in": "provider", "bills_from": "2026-12-15"}'); if r like 'ERR%' then v := v || ' ' || r; end if;
  insert into private.fin_link_bills (link_id, organisation_id, external_id, supplier_name, number, bill_date, total_pence, vat_pence, owed_pence, lines, read_at) values (l, a, q, 'Moved Later', 'M-1', '2026-12-16', 4400, 0, 4400, '[{"account": "food", "pence": 4400}]', now()), (l, a, 'new', 'Only There', 'M-2', '2026-12-16', 100, 0, 100, '[{"account": "food", "pence": 100}]', now());
  if (select string_agg(p.supplier, ',') from private.fin_link_bill_parts(co, 30) p) is distinct from 'Only There' then v := v || ' counted: ' || coalesce((select string_agg(p.supplier, ',') from private.fin_link_bill_parts(co, 30) p), 'none'); end if;
  update private.fin_bills z set bill_date = '2026-12-16' where z.id = b1; if (select count(*) from private.fin_link_bill_parts(co, 30) p) <> 2 then v := v || ' not counted at all'; end if;
  -- what went there as a draft, or has an earlier day there, is not among the bills that are read: it goes on counting here, and nobody is asked about it
  create temporary table m21 on commit drop as select w.t, (select coalesce(string_agg(m.source_kind || ' ' || m.pence, ', ' order by m.source_kind), 'none') from private.fin_cash_moves(a, co) m where m.what = 'Moved Later') as got from (values ('both')) w(t);
  delete from private.fin_link_bills z where z.link_id = l and z.external_id = q; select string_agg(y.source_kind || ' ' || y.pence, ', ') into r from private.fin_cash_moves(a, co) y where y.what = 'Moved Later';
  if r is distinct from 'bill -4400' or (select got from m21) <> 'link_bill -4400' then v := v || ' a draft there: ' || coalesce(r, 'nowhere') || ' / ' || (select got from m21); end if;
  insert into private.fin_link_bills (link_id, organisation_id, external_id, supplier_name, number, bill_date, total_pence, vat_pence, owed_pence, lines, read_at) values (l, a, q, 'Moved Later', 'M-1', '2026-12-14', 4400, 0, 4400, '[{"account": "food", "pence": 4400}]', now());
  select string_agg(y.source_kind || ' ' || y.pence, ', ') into r from private.fin_cash_moves(a, co) y where y.what = 'Moved Later'; if r is distinct from 'bill -4400' then v := v || ' an earlier day there: ' || coalesce(r, 'nowhere'); end if;
  select g.n::text into r from private.fin_cash_gaps(a, co, '{}', '{}', 0) g where g.gap = 'link_typed'; select count(*)::text into s from private.fin_bills z where z.organisation_id = a and z.company_id = co and z.voided_at is null and z.bill_date >= '2026-12-15' and not exists (select 1 from private.fin_link_sends y where y.link_id = l and y.bill_id = z.id and y.state = 'sent' and y.there ->> 'status' not in ('deleted', 'voided'));
  if coalesce(r, '0') <> s then v := v || ' typed ' || coalesce(r, '0') || ' not ' || s; end if;
  update private.fin_link_sends y set there = y.there || '{"status": "deleted"}' where y.link_id = l and y.bill_id = b1; if exists (select 1 from private.fin_cash_moves(a, co) y where y.what = 'Moved Later') then v := v || ' deleted there and still counted'; end if;
  update private.fin_link_sends y set there = y.there || '{"status": "draft"}' where y.link_id = l and y.bill_id = b1;
  -- never sent, and typed in both with another day on each side: it says so
  b2 := pg_temp.bill(a, co, uo, 'Two Days', 'T-9', 5100, 0, '{"bill_date": "2026-12-14"}', 'waiting');
  if exists (select 1 from private.fin_cash_gaps(a, co, '{}', '{}', 0) g where g.gap = 'link_twice') then v := v || ' twice already'; end if;
  insert into private.fin_link_bills (link_id, organisation_id, external_id, supplier_name, number, bill_date, total_pence, vat_pence, owed_pence, lines, read_at) values (l, a, 'two', 'TWO DAYS', 'T-9', '2026-12-17', 5100, 0, 5100, '[{"account": "food", "pence": 5100}]', now());
  select g.detail || ' ' || g.n into r from private.fin_cash_gaps(a, co, '{}', '{}', 0) g where g.gap = 'link_twice'; if r is distinct from 'Two Days 1' then v := v || ' twice: ' || coalesce(r, 'nothing said'); end if;
  update private.fin_link_bills z set number = 'T-10' where z.link_id = l and z.external_id = 'two'; if exists (select 1 from private.fin_cash_gaps(a, co, '{}', '{}', 0) g where g.gap = 'link_twice') then v := v || ' another number'; end if;
  perform pg_temp.void(uo, a, b2);
  perform pg_temp.opt(uo, a, l, '{"bills_in": "taventra"}'); perform pg_temp.opt(uo, a, l, '{"can_send": true, "send_from": "2026-12-01"}');
  if v = '' then passed := passed + 1; else fails := fails || ('21' || v); end if;

  -- 21a (the last money review) bills that are only in Xero are no costs here until the figures of the month are used: the pages are told, by place, and nobody else's
  v := ''; perform pg_temp.opt(uo, a, l, '{"can_send": false}'); delete from private.fin_link_bills z where z.link_id = l; perform pg_temp.opt(uo, a, l, '{"bills_in": "provider", "bills_from": "2026-12-15"}');
  insert into private.fin_location_companies (location_id, organisation_id, company_id) values (house, a, co);
  s := format('select coalesce(string_agg(concat_ws('' '', x.location_id, x.month, x.bills), '', '' order by x.month), ''none'') from public.fin_link_left_out(%L, %L, %L) x where x.location_id = %L', a, '2026-11-01', '2027-01-31', house);
  update private.fin_links z set bills_read_at = now() where z.id = l; if pg_temp.r(uo, s) <> 'none' then v := v || ' nothing is there: ' || pg_temp.r(uo, s); end if;
  insert into private.fin_link_bills (link_id, organisation_id, external_id, supplier_name, number, bill_date, total_pence, vat_pence, owed_pence, lines, read_at) values (l, a, 'only1', 'Linen There', 'L-1', '2026-12-16', 355200, 59200, 355200, '[{"account": "food", "pence": 296000}]', now()), (l, a, q, 'Moved Later', 'M-1', '2026-12-16', 4400, 0, 4400, '[{"account": "food", "pence": 4400}]', now());
  -- the one that was sent is typed here: it is a cost already
  if pg_temp.r(uo, s) <> house || ' 2026-12-01 1' then v := v || ' one: ' || pg_temp.r(uo, s); end if;
  update private.fin_links z set bills_read_at = null where z.id = l; delete from private.fin_link_bills z where z.link_id = l; if pg_temp.r(uo, s) <> house || ' 2026-12-01, ' || house || ' 2027-01-01' then v := v || ' not read: ' || pg_temp.r(uo, s); end if;
  update private.fin_links z set bills_read_at = now() where z.id = l; insert into private.fin_link_bills (link_id, organisation_id, external_id, supplier_name, number, bill_date, total_pence, vat_pence, owed_pence, lines, read_at) values (l, a, 'only1', 'Linen There', 'L-1', '2026-12-16', 355200, 59200, 355200, '[]', now());
  insert into private.fin_imports (organisation_id, location_id, month, file_name, source, link_id) values (a, house, '2026-12-01', 'Xero', 'link', l) returning id into i; if pg_temp.r(uo, s) <> 'none' then v := v || ' used: ' || pg_temp.r(uo, s); end if; delete from private.fin_imports z where z.id = i;
  if pg_temp.r(uv, s) <> house || ' 2026-12-01 1' or pg_temp.r(ub, s) not like nope then v := v || ' who: ' || pg_temp.r(uv, s) || ' / ' || pg_temp.r(ub, s); end if;
  -- a later first day there, kept here again or disconnected: the bill is still only there, and is named for as long as that is true
  perform pg_temp.opt(uo, a, l, '{"bills_in": "provider", "bills_from": "2026-12-20"}'); if pg_temp.r(uo, s) <> house || ' 2026-12-01 1' then v := v || ' a later day: ' || pg_temp.r(uo, s); end if;
  perform pg_temp.opt(uo, a, l, '{"bills_in": "provider", "bills_from": "2026-12-15"}'); delete from private.fin_link_bills z where z.link_id = l; update private.fin_links z set bills_read_at = now() where z.id = l; if pg_temp.r(uo, s) <> 'none' then v := v || ' read again, and no longer there: ' || pg_temp.r(uo, s); end if;
  insert into private.fin_link_bills (link_id, organisation_id, external_id, supplier_name, number, bill_date, total_pence, vat_pence, owed_pence, lines, read_at) values (l, a, 'only1', 'Linen There', 'L-1', '2026-12-16', 355200, 59200, 355200, '[]', now()), (l, a, 'only2', 'Linen There', 'L-2', '2026-12-17', 355200, 59200, 0, '[]', now());
  perform pg_temp.opt(uo, a, l, '{"bills_in": "taventra"}'); if pg_temp.r(uo, s) <> house || ' 2026-12-01 2' then v := v || ' kept here again: ' || pg_temp.r(uo, s); end if;
  update private.fin_links z set bills_back_at = now() - interval '200 days' where z.id = l; update private.fin_link_left z set left_at = now() - interval '200 days'; if pg_temp.r(uo, s) <> house || ' 2026-12-01 2' then v := v || ' after 200 days: ' || pg_temp.r(uo, s); end if;
  i := pg_temp.bill(a, co, uo, 'Linen typed', 'L-1', 296000, 59200, '{"bill_date": "2026-12-16", "line": "laundry", "area": "rooms"}'); if pg_temp.r(uo, s) <> house || ' 2026-12-01 1' then v := v || ' one typed: ' || pg_temp.r(uo, s); end if;
  perform pg_temp.bill(a, co, uo, 'Linen other', 'L-9', 100, 0, '{"bill_date": "2026-12-16", "line": "laundry", "area": "rooms"}'); if pg_temp.r(uo, s) <> house || ' 2026-12-01 1' then v := v || ' another bill: ' || pg_temp.r(uo, s); end if;
  update private.fin_bills z set voided_at = now(), void_reason = 'not ours' where z.id = i; if pg_temp.r(uo, s) <> house || ' 2026-12-01 2' then v := v || ' voided: ' || pg_temp.r(uo, s); end if;
  -- one of them is typed here, and then the bills are kept there again: that one is a cost here, and one of the two is asked for, not both and not none
  i := pg_temp.bill(a, co, uo, 'LINEN THERE', 'L-1', 296000, 59200, '{"bill_date": "2026-12-18", "line": "laundry", "area": "rooms"}'); perform pg_temp.opt(uo, a, l, '{"bills_in": "provider", "bills_from": "2026-12-15"}'); update private.fin_links z set bills_read_at = now() where z.id = l;
  insert into private.fin_link_bills (link_id, organisation_id, external_id, supplier_name, number, bill_date, total_pence, vat_pence, owed_pence, lines, read_at) values (l, a, 'only1', 'Linen There', 'L-1', '2026-12-16', 355200, 59200, 355200, '[]', now()), (l, a, 'only2', 'Linen There', 'L-2', '2026-12-17', 355200, 59200, 0, '[]', now());
  if pg_temp.r(uo, s) <> house || ' 2026-12-01 1' then v := v || ' typed here and kept there again: ' || pg_temp.r(uo, s); end if;
  perform pg_temp.opt(uo, a, l, '{"bills_in": "taventra"}'); if pg_temp.r(uo, s) <> house || ' 2026-12-01 1' then v := v || ' and back: ' || pg_temp.r(uo, s); end if; update private.fin_bills z set voided_at = now(), void_reason = 'not ours' where z.id = i;
  insert into private.fin_imports (organisation_id, location_id, month, file_name, source) values (a, house, '2026-12-01', 'a.csv', 'file') returning id into i; if pg_temp.r(uo, s) <> 'none' then v := v || ' a spreadsheet: ' || pg_temp.r(uo, s); end if; delete from private.fin_imports z where z.id = i;
  -- an earlier first day that was not read yet, and then kept here again: what the last reading had is not forgotten
  delete from private.fin_link_left z where z.organisation_id = a; perform pg_temp.opt(uo, a, l, '{"bills_in": "provider", "bills_from": "2026-12-15"}'); update private.fin_links z set bills_read_at = now() where z.id = l;
  insert into private.fin_link_bills (link_id, organisation_id, external_id, supplier_name, number, bill_date, total_pence, vat_pence, owed_pence, lines, read_at) values (l, a, 'only1', 'Linen There', 'L-1', '2026-12-16', 355200, 59200, 0, '[]', now());
  perform pg_temp.opt(uo, a, l, '{"bills_in": "provider", "bills_from": "2026-12-10"}'); perform pg_temp.opt(uo, a, l, '{"bills_in": "taventra"}'); if pg_temp.r(uo, s) <> house || ' 2026-12-01 1' then v := v || ' an earlier day: ' || pg_temp.r(uo, s); end if;
  -- a supplier can be a person: the mark that stays is one of this business only, so no ready-made list of names fits it and two businesses can't be compared
  if (select count(*) from private.fin_link_left z where z.organisation_id = a) = 0 or exists (select 1 from private.fin_link_left z where z.organisation_id = a and z.supplier_mark = md5(private.fin_supplier_key('Linen There'))) then v := v || ' a mark that fits every business'; end if;
  -- paid and more than six months back: the reading doesn't have it any more, and its cost is still only there
  delete from private.fin_link_left z where z.organisation_id = a; perform pg_temp.opt(uo, a, l, '{"bills_in": "provider", "bills_from": "2026-12-15"}'); update private.fin_links z set bills_read_at = now() where z.id = l;
  insert into private.fin_link_bills (link_id, organisation_id, external_id, supplier_name, number, bill_date, total_pence, vat_pence, owed_pence, lines, read_at) values (l, a, 'only1', 'Linen There', 'L-1', '2026-12-16', 355200, 59200, 0, '[]', now());
  perform set_config('test.today', '2027-07-04', true); delete from private.fin_link_bills z where z.link_id = l; if pg_temp.r(uo, s) <> house || ' 2026-12-01 1' then v := v || ' paid long ago: ' || pg_temp.r(uo, s); end if;
  perform pg_temp.opt(uo, a, l, '{"bills_in": "taventra"}'); if pg_temp.r(uo, s) <> house || ' 2026-12-01 1' then v := v || ' and kept here again: ' || pg_temp.r(uo, s); end if; perform set_config('test.today', '2027-01-04', true);
  if exists (select 1 from private.fin_link_bills z where z.link_id = l) or pg_temp.r(ub, format('select count(*) from private.fin_link_left where organisation_id = %L', a)) not like 'ERR 42501%' then v := v || ' kept or read'; end if;
  delete from private.fin_link_left z where z.organisation_id = a; perform pg_temp.opt(uo, a, l, '{"can_send": true, "send_from": "2026-12-01"}');
  delete from private.fin_location_companies z where z.location_id = house;
  if v = '' then passed := passed + 1; else fails := fails || ('21a' || v); end if;

  -- 22 the permissions of the sign-in: without all three nothing goes and it says so; who signs in again with sending off still asks to read
  v := '';
  update private.fin_links z set scopes = '{accounting.invoices,accounting.contacts}' where z.id = l; if private.fin_link_lacks((select z from private.fin_links z where z.id = l)) <> '{send}' or pg_temp.round(l) <> 'shut' then v := v || ' two of three'; end if;
  update private.fin_links z set scopes = '{accounting.invoices,accounting.contacts,accounting.attachments}' where z.id = l; if private.fin_link_lacks((select z from private.fin_links z where z.id = l)) <> '{}' then v := v || ' all three'; end if;
  r := pg_temp.r(uo, format('select public.fin_links(%L)', a)); select y -> 'link' into j from jsonb_array_elements(r::jsonb -> 'companies') y where y ->> 'id' = co::text; if (j ->> 'has_sent', j ->> 'send_from') is distinct from ('true', '2026-12-01') then v := v || ' links ' || coalesce(j::text, r); end if;
  if v = '' then passed := passed + 1; else fails := fails || ('22' || v); end if;

  -- 23 the lists: what is on the way, what waits for approval, what goes by hand; only whole lists for who may
  v := '';
  perform pg_temp.bill(a, co, uo, 'List Way', 'LI-1', 100); perform pg_temp.bill(a, co, uo, 'List Hand', 'LI-2', 100, 0, '{}', 'not_needed');
  perform pg_temp.bill(a, co, uo, 'List Pay', 'LI-3', 100, 0, '{"line": "wages", "area": "shared"}', 'not_needed'); if pg_temp.r(uo, format('select public.fin_sends(%L)', a)) ~ 'List Pay' then v := v || ' wages in a list to tick'; end if;
  j := pg_temp.r(un, format('select public.fin_sends(%L)', a))::jsonb;
  if (j ->> 'on_the_way')::int < 1 or (j ->> 'not_approved')::int < 2 or not j -> 'to_send' @> '[{"supplier": "List Hand"}]' or j -> 'to_send' @> '[{"supplier": "List Way"}]' or jsonb_array_length(j -> 'rows') > 50 or (j -> 'rows' -> 0 -> 'needs') <> 'true' then v := v || ' ' || left(j::text, 400); end if;
  if not j -> 'in_books' @> jsonb_build_array((select z.bill_id from private.fin_link_sends z join private.fin_bills y on y.id = z.bill_id and y.voided_at is null join private.fin_links k on k.id = z.link_id and k.status <> 'disconnected' where private.fin_line_figure(y.line) is distinct from 'wages' and z.organisation_id = a and z.state = 'sent' and z.there ->> 'status' = 'draft' and not (z.sent_figures -> 'credit')::boolean order by z.created_at, z.id limit 1)) or j -> 'unread' <> 'null' then v := v || ' in the books'; end if;
  if j::text ~ 'print|accounts|joined_pay' then v := v || ' too much'; end if;
  if pg_temp.r(uv, format('select public.fin_sends(%L)', a))::jsonb -> 'to_send' <> '[]' or pg_temp.r(ub, format('select public.fin_sends(%L)', a)) not like nope then v := v || ' others'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('23' || v); end if;

  -- 23a (B) one that was paid there when it was joined is asked for once more: a payment may have gone between the question and the answer
  v := '';
  insert into xe (id, supplier, number, bill_date, total, vat, status, payments) values ('j1', 'Joined Paid', 'INV-0071', '2026-12-10', 7000, 0, 'paid', '[{"id": "jp1", "on": "2026-12-20", "pence": 7000}]');
  b1 := pg_temp.bill(a, co, uo, 'Joined Paid', '71', 7000); perform pg_temp.round(l); perform pg_temp.unpay('j1', 'jp1'); update private.fin_links z set sent_read_at = now() - interval '1 hour', read_worker = null, reading_until = null where z.id = l;
  r := pg_temp.answer(un, a, b1, '{"same": "j1"}'); j := pg_temp.svc(format('select public.fin_link_claim(''r3'', %L)', l))::jsonb -> 'sent' -> 'bills'; if r <> '' or not j ? 'j1' then v := v || ' ' || r || j; end if;
  perform pg_temp.back(l); if pg_temp.paid(b1) <> '(xero 7000)' then v := v || ' ' || pg_temp.paid(b1); end if;
  -- a payment that was gone and is there again counts again, and nobody here is named for it
  perform pg_temp.pay('j1', 'jp1', 7000, '2026-12-20'); perform pg_temp.back(l); perform pg_temp.back(l); if pg_temp.paid(b1) <> 'xero 7000, (xero 7000)' or pg_temp.what(b1) <> 'none' then v := v || ' back: ' || pg_temp.paid(b1) || pg_temp.what(b1); end if;
  if v = '' then passed := passed + 1; else fails := fails || ('23a' || v); end if;

  -- 23b another currency: never the same money. Its payments don't count as pounds, and it is said
  v := '';
  b1 := pg_temp.bill(a, co, uo, 'Euro Co', 'E-1', 9000); perform pg_temp.round(l); q := (select y.id from xe y where y.supplier = 'Euro Co'); perform pg_temp.pay(q, 'e1', 4000, '2026-12-20');
  update private.fin_links z set read_worker = 'r', reading_until = now() + interval '5 minutes' where z.id = l; r := pg_temp.svc(format('select public.fin_link_save_sent(%L, ''r'', %L, now())', l, (select jsonb_agg(pg_temp.there(y) || '{"currency": "EUR"}') from xe y where y.id = q)));
  if r <> 'saved' or pg_temp.paid(b1) <> 'none' or pg_temp.what(b1) <> 'differs, payment_missing currency' or (select f.facts -> 'fields' from private.fin_send_problems(a, b1) f where f.kind = 'differs') <> '[{"here": "GBP", "what": "currency", "there": "EUR"}]' then v := v || ' ' || pg_temp.paid(b1) || ' ' || pg_temp.what(b1); end if;
  perform pg_temp.pays(un, a, b1, 4000, '2026-12-20'); perform private.fin_send_settle((select s.id from private.fin_link_sends s where s.bill_id = b1)); if exists (select 1 from private.fin_link_payments y where y.external_id = 'e1' and y.payment_id is not null) then v := v || ' 40 euros are 40 pounds'; end if;
  r := pg_temp.r(un, format('select public.fin_bill_sending(%L, %L)', a, b1)); if r::jsonb ->> 'currency' is distinct from 'EUR' then v := v || ' not told'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('23b' || v); end if;

  -- 23c typed twice here: "twice", with no answer that can't be given. When the other is voided, this one is that bill
  v := '';
  insert into xe (id, supplier, number, bill_date, total, vat, status) values ('w1', 'Wrong Place', 'P-1', '2026-12-10', 5000, 0, 'approved');
  b1 := pg_temp.bill(a, co, uo, 'Wrong Place', 'P-1', 5000); perform pg_temp.round(l); b3 := pg_temp.bill(a, co, uo, 'Wrong Place', 'P/1', 5000); perform pg_temp.round(l);
  if pg_temp.st(b1) <> 'sent' or pg_temp.st(b3) <> 'needs_you twice' then v := v || ' ' || pg_temp.st(b1) || ', ' || pg_temp.st(b3); end if;
  perform pg_temp.void(uo, a, b3); perform pg_temp.void(uo, a, b1); b2 := pg_temp.bill(a, co, uo, 'Wrong Place', 'P-1', 5000); r := pg_temp.round(l);
  if r <> 'same>sent' or pg_temp.st(b2) <> 'sent' or pg_temp.what(b1) <> 'none' or (select count(*) from xe y where y.supplier = 'Wrong Place') <> 1 then v := v || ' then ' || r || ' ' || pg_temp.st(b2) || ' ' || pg_temp.what(b1); end if;
  if v = '' then passed := passed + 1; else fails := fails || ('23c' || v); end if;

  -- 23d a supplier that Xero refused is asked for anew: it may have been merged or archived there
  v := '';
  insert into private.fin_link_suppliers (link_id, organisation_id, supplier_key, contact_id) values (l, a, private.fin_supplier_key('Merged Co'), 'old'), (l, a, private.fin_supplier_key('Kept Co'), 'kept') ; b1 := pg_temp.bill(a, co, uo, 'Merged Co', 'R-1', 100); r := pg_temp.round(l, 'refuse');
  if pg_temp.st(b1) <> 'needs_you refused' or exists (select 1 from private.fin_link_suppliers z where z.contact_id = 'old') or not exists (select 1 from private.fin_link_suppliers z where z.contact_id = 'kept') then v := v || ' ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('23d' || v); end if;

  -- 23e who can't see pay isn't told the day either, when it could be pay there
  v := '';
  insert into xe (id, supplier, number, bill_date, total, vat) values ('k1', 'Masked', 'K-1', '2026-12-10', 6000, 0); b1 := pg_temp.bill(a, co, uo, 'Masked', 'K-1', 6000); perform pg_temp.round(l); perform pg_temp.pay('k1', 'kp', 6000, '2026-12-21'); update xe set accounts = '["pay"]' where id = 'k1'; perform pg_temp.back(l);
  if pg_temp.r(un, format('select public.fin_bill_sending(%L, %L)', a, b1)) like '%2026-12-21%' or pg_temp.r(uo, format('select public.fin_bill_sending(%L, %L)', a, b1)) not like '%2026-12-21%' then v := v || ' the day'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('23e' || v); end if;

  -- 23g the calls that Xero allows for a day are used up: no round for two hours, and it is no fault that somebody has to see to
  v := '';
  b1 := pg_temp.bill(a, co, uo, 'Day Full', 'D-1', 100); perform pg_temp.svc(format('select public.fin_send_open(''w'', %L)', l)); r := pg_temp.svc(format('select public.fin_send_close_round(%L, ''w'', ''day'')', l));
  if r not in ('t', 'true') or pg_temp.svc(format('select public.fin_send_open(''w'', %L)', l)) <> '' or private.fin_send_due((select z from private.fin_links z where z.id = l)) or (select z.send_problem from private.fin_links z where z.id = l) <> 'busy' then v := v || ' ' || r; end if;
  update private.fin_links z set send_until = now() - interval '1 minute' where z.id = l; r := pg_temp.round(l); if r <> 'sent>sent' then v := v || ' later: ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('23g' || v); end if;

  -- 23h somebody of one property: its bills only, in the list, on the page, and to send; without two steps, or as nobody, nothing
  v := '';
  insert into public.locations (organisation_id, name) values (a, 'Annexe') returning id into u; insert into private.fin_location_companies (organisation_id, location_id, company_id) select a, u, co on conflict do nothing;
  i := gen_random_uuid(); insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at) values (i, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'fs-one-' || sfx || '@example.test', now(), now(), now());
  insert into public.roles (organisation_id, key, name) values (a, 'one_place', 'one_place') returning id into b5; insert into public.role_permissions (organisation_id, role_id, permission_key) select a, b5, k from unnest(array['finance.view', 'finance.bills']) k;
  insert into public.memberships (organisation_id, user_id, role_id) values (a, i, b5) returning id into b4; insert into public.employee_assignments (organisation_id, membership_id, location_id) values (a, b4, u);
  b1 := pg_temp.bill(a, co, uo, 'Annexe Bill', 'AN-1', 100, 0, jsonb_build_object('location_id', u), 'not_needed'); b2 := pg_temp.bill(a, co, uo, 'House Bill', 'HO-1', 100, 0, jsonb_build_object('location_id', house), 'not_needed'); b3 := pg_temp.bill(a, co, uo, 'Shared Bill', 'SH-1', 100, 0, '{}', 'not_needed');
  r := pg_temp.r(i, format('select public.fin_sends(%L)', a)); if r !~ 'Annexe Bill' or r ~ 'House Bill|Shared Bill|Same Ltd' then v := v || ' the list: ' || left(r, 300); end if;
  foreach q in array array[b2::text, b3::text] loop if pg_temp.r(i, format('select public.fin_bill_sending(%L, %L)', a, q)) not like 'ERR 22023 That bill was not found%' or pg_temp.r(i, format('select public.fin_send_bills(%L, array[%L]::uuid[])', a, q)) not like 'ERR 22023 That bill was not found%' then v := v || ' others'; end if; end loop;
  if pg_temp.r(i, format('select public.fin_send_bills(%L, array[%L, %L]::uuid[])', a, b1, b2)) not like 'ERR%' or exists (select 1 from private.fin_link_sends s where s.bill_id = b1) then v := v || ' half a list'; end if;
  if pg_temp.r(i, format('select public.fin_send_bills(%L, array[%L]::uuid[])', a, b1)) <> '1' then v := v || ' its own'; end if;
  if pg_temp.r(null, format('select public.fin_sends(%L)', a), 'aal1', 'anon') not like nope or pg_temp.r(null, format('select public.fin_link_save_sent(%L, ''r'', ''[]'', now())', l), 'aal1', 'anon') not like nope or pg_temp.r(uo, format('select public.fin_send_start(%L, ''w'')', a)) not like nope then v := v || ' nobody'; end if;
  perform pg_temp.round(l);
  if v = '' then passed := passed + 1; else fails := fails || ('23h' || v); end if;

  -- 23i the practice is told of a bill that was joined as it was read, with its payments, so that it doesn't change by itself
  v := '';
  update private.fin_links z set provider = 'mock_xero' where z.id = l; j := (select x0 from jsonb_array_elements(pg_temp.svc(format('select public.fin_link_practice_sent(%L)', l))::jsonb) x0 where x0 ->> 'id' = 'j1');
  if j -> 'joined' -> 'payments' -> 0 ->> 'pence' is distinct from '7000' or j -> 'joined' ->> 'bill_date' <> '2026-12-10' then v := v || ' ' || coalesce(j::text, 'nothing'); end if; update private.fin_links z set provider = 'xero' where z.id = l;
  if v = '' then passed := passed + 1; else fails := fails || ('23i' || v); end if;

  -- 23j what people wrote on the lines there is never kept, and a question that nobody can answer after disconnecting goes, with the bills of Xero that it shows
  v := '';
  insert into xe (id, supplier, number, bill_date, total, vat, text) values ('q1', 'Left Open', 'LO-77', '2026-12-11', 900, 0, 'Cash for Jo Smith'), ('q2', 'Left Lost', 'LL-77', '2026-12-11', 900, 0, 'Cash for Jo Smith');
  b1 := pg_temp.bill(a, co, uo, 'Left Open', 'LO-77', 500); b2 := pg_temp.bill(a, co, uo, 'Left Lost', 'LL-77', 500); r := pg_temp.round(l); if r <> 'ask>needs_you ask>needs_you' then v := v || ' asked: ' || r; end if;
  if exists (select 1 from private.fin_link_sends z where z::text like '%Jo Smith%') then v := v || ' the words of a line are kept'; end if;
  begin
    -- this one was perhaps sent by an earlier try
    update private.fin_link_sends z set lost_figures = z.figures where z.bill_id = b2;
    n := (select count(*) from private.fin_link_sends s where s.link_id = l and s.state = 'sent');
    update private.fin_links z set status = 'disconnected', ended_at = now() where z.id = l;
    if exists (select 1 from private.fin_link_sends s where s.link_id = l and s.detail ? 'candidates') then v := v || ' bills of Xero stay'; end if;
    if pg_temp.st(b1) <> 'none' or pg_temp.st(b2) <> 'needs_you lost' then v := v || ' after: ' || pg_temp.st(b1) || ', ' || pg_temp.st(b2); end if;
    if (select count(*) from private.fin_link_sends s where s.link_id = l and s.state = 'sent') <> n then v := v || ' sent ones went'; end if;
    raise exception using errcode = 'T0001', message = v;
  exception when sqlstate 'T0001' then v := sqlerrm; end;
  perform pg_temp.void(uo, a, b1), pg_temp.void(uo, a, b2);
  if v = '' then passed := passed + 1; else fails := fails || ('23j' || v); end if;

  -- 23f another organisation: one that was perhaps sent to the first, or that somebody added there, doesn't go to the second by itself
  v := '';
  b1 := pg_temp.bill(a, co, uo, 'Move Lost', 'V-1', 700); perform pg_temp.round(l, 'made'); update private.fin_link_sends s set started_at = null, state = 'needs_you', reason = 'lost' where s.bill_id = b1;
  b2 := pg_temp.bill(a, co, uo, 'Move Hand', 'V-2', 700); perform pg_temp.round(l, 'refuse'); r := pg_temp.r(uo, format('select public.fin_send_close(%L, %L, %L)', a, b2, pg_temp.seen(b2))); b3 := pg_temp.bill(a, co, uo, 'Move Never', 'V-3', 700); perform pg_temp.svc(format('select public.fin_send_open(''w'', %L)', l)); perform pg_temp.svc(format('select public.fin_send_close_round(%L, ''w'')', l));
  update private.fin_links z set status = 'disconnected', ended_at = now(), connection_id = null where z.id = l; l2 := pg_temp.link(a, co, uo, 'third-' || sfx); perform pg_temp.opt(uo, a, l2, '{"can_send": true, "send_from": "2026-12-01"}'); perform pg_temp.svc(format('select public.fin_send_open(''w'', %L)', l2));
  r := (select string_agg(y.supplier_name, ',' order by y.supplier_name) from private.fin_link_sends s join private.fin_bills y on y.id = s.bill_id where s.link_id = l2 and y.supplier_name like 'Move%'); if r is distinct from 'Move Never' then v := v || ' ' || coalesce(r, 'none'); end if;
  if pg_temp.r(uo, format('select public.fin_bill_sending(%L, %L)', a, b2))::jsonb ->> 'state' <> 'removed' then v := v || ' said'; end if;
  -- there and back: a question from before is answered, and that doesn't send it to a second organisation; only "Send to Xero" does
  insert into private.fin_link_sends (link_id, organisation_id, bill_id, state, external_id, sent_figures, there, sent_at) select l, a, b3, 'sent', 'first', '{}', '{"status": "draft"}', now(); update private.fin_link_sends s set state = 'needs_you', reason = 'mixed_vat' where s.link_id = l2 and s.bill_id = b3;
  r := pg_temp.r(uo, format('select public.fin_send_answer(%L, %L, %L, ''{"mixed_vat": true}'')', a, b3, (select s.updated_at::text from private.fin_link_sends s where s.link_id = l2 and s.bill_id = b3))); j := pg_temp.r(uo, format('select public.fin_bill_sending(%L, %L)', a, b3))::jsonb; if r <> '' or (j ->> 'state', j ->> 'block') is distinct from ('waiting', 'elsewhere') then v := v || ' an answer sends it twice: ' || r || (j ->> 'state') || coalesce(j ->> 'block', ' goes'); end if;
  if pg_temp.r(uo, format('select public.fin_send_bills(%L, array[%L]::uuid[])', a, b3)) <> '1' or pg_temp.r(uo, format('select public.fin_bill_sending(%L, %L)', a, b3))::jsonb -> 'block' <> 'null' then v := v || ' pressed'; end if;
  delete from private.fin_link_sends s where s.link_id = l2 or s.external_id = 'first'; update private.fin_links z set status = 'disconnected', ended_at = now(), connection_id = null where z.id = l2; l := pg_temp.link(a, co, uo, 'alpha-' || sfx); perform pg_temp.opt(uo, a, l, '{"can_send": true, "send_from": "2026-12-01"}');
  if v = '' then passed := passed + 1; else fails := fails || ('23f' || v); end if;

  -- 24 somebody who leaves takes their name along; what was sent stays. And 3,000 bills don't make the page slow
  v := '';
  if (select count(*) from private.fin_link_sends s where s.asked_by = un) = 0 then v := v || ' nobody asked'; end if;
  n := (select count(*) from private.fin_link_sends s where s.organisation_id = a); delete from public.memberships z where z.user_id = un; delete from auth.users z where z.id = un; if (select count(*) from private.fin_link_sends s where s.organisation_id = a) <> n or exists (select 1 from private.fin_link_sends s where s.asked_by = un or s.looked_by = un) then v := v || ' erased'; end if;
  insert into private.fin_bills (organisation_id, company_id, supplier_name, reference, bill_date, from_month, to_month, line, area, net_pence, approval, created_by) select a, co, 'Many ' || y, 'MM-' || y, '2026-12-10', '2026-12-01', '2026-12-01', 'stock_food', 'food_drink', 100, 'not_needed', uo from generate_series(1, 3000) y;
  insert into private.fin_link_sends (link_id, organisation_id, bill_id, state, external_id, sent_figures, there, there_at, sent_at) select l, a, z.id, 'sent', 'm' || z.reference, private.fin_send_figures(z) || '{"there_vat": 0}' || jsonb_build_object('there_supplier', z.supplier_name),
    jsonb_build_object('status', 'approved', 'total', 100, 'vat', 0, 'paid', 0, 'supplier', z.supplier_name, 'number', z.reference, 'bill_date', z.bill_date, 'accounts', '["food"]'::jsonb), now(), now() from private.fin_bills z where z.organisation_id = a and z.reference like 'MM-%';
  insert into private.fin_bill_payments (organisation_id, bill_id, paid_on, amount_pence, method, in_books) select a, z.id, '2026-12-20', 100, 'xero', true from private.fin_bills z where z.organisation_id = a and z.reference like 'MM-%';
  insert into private.fin_link_payments (send_id, organisation_id, external_id, paid_on, amount_pence, payment_id, recorded) select s.id, a, 'mm' || p.id, '2026-12-20', 100, p.id, true from private.fin_link_sends s join private.fin_bill_payments p on p.bill_id = s.bill_id where s.external_id like 'mMM-%';
  -- also on the day of a large import, when the statistics know nothing of these bills yet: once this took minutes
  t0 := clock_timestamp(); r := pg_temp.r(uo, format('select public.fin_sends(%L)', a)); raise notice 'before analyze in %', clock_timestamp() - t0; if r like 'ERR%' or clock_timestamp() - t0 > interval '8 seconds' then v := v || ' slow with old statistics: ' || (clock_timestamp() - t0) || left(r, 100); end if;
  -- the same for My work, and for a company that kept its bills there: 3,000 that were read and 3,000 that were left. Once minutes as well
  t0 := clock_timestamp(); r := pg_temp.r(uo, format('select count(*) from public.action_items(%L)', a)); if r like 'ERR%' or clock_timestamp() - t0 > interval '8 seconds' then v := v || ' My work slow with old statistics: ' || (clock_timestamp() - t0) || left(r, 100); end if;
  begin
    update private.fin_links z set can_send = false, send_from = null, reads_bank = true, bills_in = 'provider', bills_from = '2026-12-01', bills_read_at = now() where z.id = l;
    insert into private.fin_link_bills (link_id, organisation_id, external_id, supplier_name, bill_date, total_pence, vat_pence, owed_pence, read_at) select l, a, case when y % 2 = 0 then 'mMM-' || y else 'kept-' || y end, 'Many ' || y, '2026-12-11', 100, 0, 100, now() from generate_series(1, 3000) y;
    insert into private.fin_link_left (company_id, organisation_id, books, external_id, bill_date, total_pence, supplier_mark, left_at) select co, a, 'xero:older', 'left-' || y, '2026-12-12', 100000 + y, md5(y::text), now() from generate_series(1, 3000) y;
    t0 := clock_timestamp(); r := pg_temp.r(uo, format('select sum(x.bills) from public.fin_link_left_out(%L, %L, %L) x', a, '2026-12-01', '2026-12-31')); if r is distinct from '4500' or clock_timestamp() - t0 > interval '4 seconds' then v := v || ' left out: ' || (clock_timestamp() - t0) || ' ' || left(r, 100); end if;
    t0 := clock_timestamp(); perform count(*) from private.fin_cash_moves(a, co); if clock_timestamp() - t0 > interval '6 seconds' then v := v || ' cash flow slow with old statistics: ' || (clock_timestamp() - t0); end if;
    -- and with statistics of today, for a year: a list whose guessed size is too large is not hashed, and is then walked for every bill
    insert into private.fin_bills (organisation_id, company_id, supplier_name, bill_date, from_month, to_month, line, area, net_pence, approval, created_by) select a, co, 'Only here ' || y, '2026-12-10', '2026-12-01', '2026-12-01', 'stock_food', 'food_drink', 900000 + y, 'not_needed', uo from generate_series(1, 4000) y;
    analyze private.fin_bills; analyze private.fin_link_sends; analyze private.fin_link_bills; analyze private.fin_link_left;
    t0 := clock_timestamp(); r := pg_temp.r(uo, format('select sum(x.bills) from public.fin_link_left_out(%L, %L, %L) x', a, '2026-02-01', '2026-12-31')); raise notice 'left out, a year, in %', clock_timestamp() - t0; if r is distinct from '4500' or clock_timestamp() - t0 > interval '1 second' then v := v || ' left out with fresh statistics: ' || (clock_timestamp() - t0) || ' ' || left(r, 100); end if;
    raise exception 'back' using errcode = 'ZZ001';
  exception when sqlstate 'ZZ001' then null; end;
  analyze private.fin_bills; analyze private.fin_link_sends;
  t0 := clock_timestamp(); r := pg_temp.r(uo, format('select public.fin_sends(%L)', a)); raise notice 'the list of 3,000 in %', clock_timestamp() - t0; if r like 'ERR%' or clock_timestamp() - t0 > interval '4 seconds' then v := v || ' slow: ' || (clock_timestamp() - t0) || left(r, 100); end if;
  -- My work asks on every page. Whether a person sees a bill is asked only of those that need somebody, not of all 3,000
  select array_agg(z.ms) into d from (select min(y.ms) as ms from (select g, pg_temp.ms(uo, case g when 1 then 'select count(*) from private.fin_send_problems(%L)' else 'select count(*) from private.fin_send_asks(%L)' end, a) as ms from generate_series(1, 2) g, generate_series(1, 3)) y group by y.g order by y.g) z;
  raise notice 'problems and asks in % ms', d; if d[2] > d[1] * 1.5 + 100 then v := v || ' My work asks of every bill: ' || d::text; end if;
  t0 := clock_timestamp(); r := pg_temp.r(uo, format('select public.fin_bill_sending(%L, %L)', a, b1)); raise notice 'one bill in %', clock_timestamp() - t0; if r like 'ERR%' or clock_timestamp() - t0 > interval '0.5 seconds' then v := v || ' one slow'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('24' || v); end if;

  if cardinality(fails) > 0 then raise exception 'FINANCE LINK SENDS TESTS FAILED (%/35): %', passed, array_to_string(fails, ' || '); end if;
  raise exception 'FINANCE LINK SENDS TESTS PASSED (%/35)', passed;
end $t$;
