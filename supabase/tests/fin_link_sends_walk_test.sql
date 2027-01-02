-- Taventra Hub · Finance Part 5, 4/5: a random sequence of bill changes, sends, payments and switches, held against a sum of its own (20270211100040).
-- After every few steps: no bill is in Xero twice, no payment counts twice or is lost without a flag, nothing is there that is not known here, and somebody who can't see pay
-- never reads a supplier or an amount of a bill on an account of pay. A table stands for Xero. LOCAL HARNESS AND CI ONLY (rolled back); never run it on live.
-- success → "FINANCE LINK SENDS WALK TESTS PASSED (600 steps)". Another sequence: set test.seed = '0.123'.
do $t$
declare
  sfx text := substr(md5(random()::text), 1, 8);
  uo uuid := gen_random_uuid(); un uuid := gen_random_uuid(); uv uuid := gen_random_uuid(); ub uuid := gen_random_uuid();
  a uuid; b uuid; house uuid; co uuid; co2 uuid; cob uuid; l uuid; lb uuid; i uuid; x record;
  v_bills uuid[] := '{}'; z uuid; k text; r text; s text; v_x record; v_log text := ''; n integer; v_seed float := coalesce(nullif(current_setting('test.seed', true), '')::float, 0.4711); v_done jsonb := '{}'; v_total bigint; v_here bigint; v_books bigint; v_there bigint; v_free bigint; v_on boolean := true; v_ids uuid[];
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
    -- a Xero of its own: what is in it is what was really made there
    create temporary table xe (id text primary key, credit boolean default false, supplier text, number text, bill_date date, total bigint, vat bigint, status text default 'draft', accounts jsonb default '["food"]', text text default '', credited bigint default 0, changed boolean default false, payments jsonb default '[]');
    create temporary sequence xe_n;
    create function pg_temp.there(x xe) returns jsonb language sql as $b$
      select jsonb_build_object('id', x.id, 'credit', x.credit, 'status', x.status, 'supplier', x.supplier, 'number', x.number, 'bill_date', x.bill_date, 'due_date', null, 'total', x.total, 'vat', x.vat, 'paid', p.sum, 'credited', x.credited, 'owed', x.total - p.sum - x.credited,
        'accounts', x.accounts, 'print', x.changed::text, 'payments', x.payments) from (select coalesce(sum((y ->> 'pence')::bigint), 0) as sum from jsonb_array_elements(x.payments) y) p $b$;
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
  perform pg_temp.opt(uo, a, l, '{"can_send": true, "send_from": "2026-12-01"}');
  perform setseed(v_seed); v_ids := '{}';
  for n in 1 .. 600 loop
    z := v_bills[1 + floor(random() * least(cardinality(v_bills), 12))::int + greatest(0, cardinality(v_bills) - 12)];
    k := (array['new', 'new', 'hand', 'round', 'round', 'round', 'round', 'round', 'back', 'back', 'back', 'made', 'lost', 'late', 'withdraw', 'approve', 'approve', 'edit', 'void', 'there_pay', 'there_pay', 'there_pay', 'there_unpay', 'there_approve', 'there_delete', 'there_credit', 'there_edit', 'there_new', 'pay', 'pay', 'undo', 'undo_xero', 'looked', 'looked', 'same', 'not_same', 'close', 'again', 'switch', 'reconnect'])[1 + floor(random() * 40)::int];
    if z is null and k not in ('new', 'hand') then continue; end if;
    select y.* into v_x from xe y join private.fin_link_sends q on q.external_id = y.id where q.bill_id = z;
    -- what the step before recorded, its reading at the end as well
    if exists (select 1 from private.fin_bill_payments p join private.fin_bill_payments t on t.bill_id = p.bill_id and t.amount_pence = p.amount_pence and t.method = 'bank' and t.reversed_at is null and t.in_books is distinct from false
      where p.method = 'xero' and p.reversed_at is null and p.id <> all (v_ids) and not exists (select 1 from private.fin_link_payments y where y.payment_id = t.id and y.removed_at is null)) then
      raise exception 'FINANCE LINK SENDS WALK TESTS FAILED at % (seed %): recorded again though it was typed here  %', n, v_seed, v_log; end if;
    r := ''; v_ids := array(select p.id from private.fin_bill_payments p where p.method = 'xero');
    case k
      when 'new', 'hand' then
        z := pg_temp.bill(a, co, uo, 'Walk ' || n, case when random() < 0.8 then 'W-' || n end, (array[1000, 2500, 5000])[1 + floor(random() * 3)::int], 0, case when random() < 0.1 then '{"is_credit": true}'::jsonb else '{}' end, case when k = 'new' then 'approved' else 'not_needed' end);
        v_bills := v_bills || z;
        if k = 'hand' then r := pg_temp.r(un, format('select public.fin_send_bills(%L, %L)', a, array[z])); end if;
        select y.* into v_x from xe y where false; if random() < 0.35 then k := 'there_new'; end if;   -- one in three was typed there first
      when 'round' then r := pg_temp.round(l); when 'made' then r := pg_temp.round(l, 'made'); when 'lost' then r := pg_temp.round(l, 'lost');
      when 'late' then update private.fin_link_sends q set started_at = q.started_at - interval '11 minutes' where q.started_at is not null;
      when 'back' then r := pg_temp.back(l);
      when 'withdraw' then perform pg_temp.approve(z, 'waiting'); when 'approve' then perform pg_temp.approve(z);
      when 'edit' then r := pg_temp.edit(uo, a, z, jsonb_build_object('net_pence', (array[1000, 2500, 5000])[1 + floor(random() * 3)::int])); if random() < 0.8 then perform pg_temp.approve(z); end if;
      when 'void' then if random() < 0.5 then r := pg_temp.void(uo, a, z); end if;
      when 'there_pay' then if v_x.status in ('draft', 'approved') then perform pg_temp.pay(v_x.id, 'p' || n, least((array[500, 1000, 5000])[1 + floor(random() * 3)::int], v_x.total - v_x.credited - (select coalesce(sum((y ->> 'pence')::bigint), 0) from jsonb_array_elements(v_x.payments) y))::bigint, '2026-12-15'::date + floor(random() * 15)::int); end if;
      when 'there_unpay' then if v_x.payments <> '[]' then perform pg_temp.unpay(v_x.id, v_x.payments -> 0 ->> 'id'); end if;
      when 'there_approve' then update xe y set status = 'approved' where y.id = v_x.id and y.status = 'draft';
      when 'there_delete' then update xe y set status = 'deleted' where y.id = v_x.id and y.status in ('draft', 'approved') and y.payments = '[]';
      when 'there_credit' then if v_x.status = 'approved' and v_x.credited = 0 and (select coalesce(sum((y ->> 'pence')::bigint), 0) from jsonb_array_elements(v_x.payments) y) <= v_x.total - 200 then update xe y set credited = 200 where y.id = v_x.id; end if;
      when 'there_edit' then update xe y set changed = true, total = y.total + 100 where y.id = v_x.id and y.status = 'draft';
      when 'there_new' then   -- somebody types it there as well, before or after us, on an account of any kind
        null;
      when 'pay' then r := pg_temp.pays(un, a, z, (array[500, 1000, 5000])[1 + floor(random() * 3)::int], '2026-12-15'::date + floor(random() * 15)::int, (array['null', 'true', 'false'])[1 + floor(random() * 3)::int]);
      when 'undo' then r := pg_temp.undo(un, a, z); when 'undo_xero' then if random() < 0.5 then r := pg_temp.undo(un, a, z, 'xero'); end if;
      when 'looked' then select q.kind into s from private.fin_send_problems(a, z) q where not q.looked order by random() limit 1; if s is not null then r := pg_temp.looked(case when random() < 0.5 then un else uo end, a, z, s); end if;
      when 'same' then r := pg_temp.answer(uo, a, z, jsonb_build_object('same', (select q.detail -> 'candidates' -> 0 -> 'id' from private.fin_link_sends q where q.bill_id = z)));
      when 'not_same' then   -- only said when it is true: a bill typed there for another day or total
        if exists (select 1 from private.fin_link_sends q join xe y on y.id = q.detail -> 'candidates' -> 0 ->> 'id' join private.fin_bills c on c.id = q.bill_id where q.bill_id = z and y.total <> c.net_pence) then r := pg_temp.answer(uo, a, z, '{"not_same": true}'); update xe y set supplier = y.supplier || ' other' from private.fin_link_sends q where q.bill_id = z and q.answers -> 'not_same' ? y.id; end if;
      when 'close' then if random() < 0.3 then r := pg_temp.r(uo, format('select public.fin_send_close(%L, %L, %L)', a, z, pg_temp.seen(z))); end if;
      when 'again' then r := pg_temp.r(un, format('select public.fin_send_again(%L, %L)', a, z));
      when 'switch' then v_on := not v_on or random() < 0.5; r := pg_temp.opt(uo, a, l, case when v_on then '{"can_send": true, "send_from": "2026-12-01"}' else '{"can_send": false}' end::jsonb);
      when 'reconnect' then if random() < 0.3 then
        update private.fin_links q set status = 'disconnected', ended_at = now(), connection_id = null where q.id = l; l := pg_temp.link(a, co, uo, 'alpha-' || sfx); v_on := true; r := pg_temp.opt(uo, a, l, '{"can_send": true, "send_from": "2026-12-01"}'); end if;
    end case;
    if k = 'there_new' then
        if v_x.id is null and not exists (select 1 from private.fin_link_sends q where q.bill_id = z and (q.started_at is not null or q.lost_figures is not null)) then insert into xe (id, supplier, number, bill_date, total, vat, accounts, credit, status) select 't' || n, c.supplier_name, case when random() < 0.6 then c.reference else replace(c.reference, 'W-', 'INV 00') end, c.bill_date, c.net_pence + case when random() < 0.7 then 0 else 7 end, 0, (array['["food"]', '["pay"]', '["odd"]', '[]'])[1 + floor(random() * 4)::int]::jsonb, c.is_credit, 'approved' from private.fin_bills c where c.id = z
          and not exists (select 1 from xe y where lower(y.supplier) = lower(c.supplier_name)); end if;
    end if;
    v_log := right(v_log || ' | ' || n || ' ' || k || ' ' || coalesce(right(z::text, 4), '') || ' ' || left(r, 60), 600);
    if r ~ '^ERR' and r !~ '^ERR (22023|42501)' then raise exception 'FINANCE LINK SENDS WALK TESTS FAILED at % (seed %): %', n, v_seed, v_log; end if;
    v_done := v_done || jsonb_build_object(k, coalesce((v_done ->> k)::int, 0) + case when r ~ '^ERR' then 0 else 1 end);
    continue when n % 5 <> 0 and n <> 600;

    -- once in Xero: what we made has our mark, what they typed has the supplier's name
    if exists (select 1 from xe y where y.status <> 'deleted' group by y.supplier having count(*) > 1) then raise exception 'FINANCE LINK SENDS WALK TESTS FAILED at % (seed %): twice in Xero %  %', n, v_seed, (select string_agg(y.supplier || ' ' || y.text || ' ' || y.status, ', ') from xe y where y.supplier in (select q.supplier from xe q where q.status <> 'deleted' group by 1 having count(*) > 1)), v_log; end if;
    -- what we made is known, or asked about
    if exists (select 1 from xe y where y.text <> '' and y.status <> 'deleted' and not exists (select 1 from private.fin_link_sends q where q.external_id = y.id or y.text = 'TH-' || upper(substr(replace(q.id::text, '-', ''), 1, 12)) and (q.started_at is not null or q.lost_figures is not null or q.reason = 'by_hand'))) then
      raise exception 'FINANCE LINK SENDS WALK TESTS FAILED at % (seed %): in Xero and not known here  %', n, v_seed, v_log; end if;
    if n % 50 = 0 then raise notice '% steps, % bills, %', n, cardinality(v_bills), clock_timestamp()::time(0); end if;
    perform pg_temp.back(l);
    foreach z in array v_bills loop
      select c.net_pence + c.vat_pence into v_total from private.fin_bills c where c.id = z;
      select coalesce(sum(p.amount_pence), 0), coalesce(sum(p.amount_pence) filter (where p.in_books is distinct from false), 0), coalesce(sum(p.amount_pence) filter (where p.method = 'xero'), 0) into v_here, v_books, v_free from private.fin_bill_payments p where p.bill_id = z and p.reversed_at is null;
      select coalesce(sum((p ->> 'pence')::bigint), 0) into v_there from private.fin_link_sends q join xe y on y.id = q.external_id and q.state = 'sent' and not y.credit cross join jsonb_array_elements(y.payments) p where q.bill_id = z;
      if v_here > v_total or v_free > v_there then raise exception 'FINANCE LINK SENDS WALK TESTS FAILED at % (seed %): % paid % of %, % of it from Xero, which has %  %', n, v_seed, right(z::text, 4), v_here, v_total, v_free, v_there, v_log; end if;
      if v_there > v_books and not exists (select 1 from private.fin_send_problems(a, z) q where q.kind in ('payment_missing', 'paid_there_owed_here')) and not exists (select 1 from private.fin_bills c where c.id = z and c.is_credit) then
        raise exception 'FINANCE LINK SENDS WALK TESTS FAILED at % (seed %): % of % in Xero is not here and nobody is told  %', n, v_seed, v_there - v_books, right(z::text, 4), v_log; end if;
      if exists (select 1 from private.fin_link_payments y where y.payment_id is not null and y.removed_at is null group by y.payment_id having count(*) > 1) then raise exception 'FINANCE LINK SENDS WALK TESTS FAILED at % (seed %): one payment for two  %', n, v_seed, v_log; end if;
    end loop;
    -- nobody without pay reads what is on an account of pay, one that is not matched, or without lines
    if exists (select 1 from private.fin_link_sends q join xe y on y.id = q.external_id where q.state = 'sent' and not q.ours and not q.joined_pay and y.accounts <> '["food"]') then
      raise exception 'FINANCE LINK SENDS WALK TESTS FAILED at % (seed %): joined to one on an account of pay, and nobody who sees pay said so  %', n, v_seed, v_log; end if;
    if n % 10 = 0 then
      r := pg_temp.r(un, format('select public.fin_sends(%L)', a)); foreach z in array v_bills loop r := r || pg_temp.r(un, format('select public.fin_bill_sending(%L, %L)', a, z)); end loop;
      if r ~ 'ERR' or exists (select 1 from xe y join private.fin_link_sends q on q.detail -> 'candidates' -> 0 ->> 'id' = y.id where y.accounts <> '["food"]' and position('"' || y.id || '"' in r) > 0) then raise exception 'FINANCE LINK SENDS WALK TESTS FAILED at % (seed %): Nora reads pay  %', n, v_seed, v_log; end if;
      if (select count(*) from jsonb_array_elements((select jsonb_agg(w) from private.fin_link_sends w where w.state = 'sending')) q) > 0 then raise exception 'FINANCE LINK SENDS WALK TESTS FAILED at %: a bill stays under way  %', n, v_log; end if;
    end if;
  end loop;
  raise notice 'done: %', v_done;
  raise notice 'problems: %', (select jsonb_object_agg(q.k, q.n) from (select f.kind || coalesce(' ' || (f.facts ->> 'why'), '') as k, count(*) as n from private.fin_send_problems(a) f group by 1) q);
  raise notice 'states: %', (select jsonb_object_agg(q.k, q.n) from (select concat_ws(' ', f.state, f.reason) as k, count(*) as n from private.fin_link_sends f group by 1) q);
  raise exception 'FINANCE LINK SENDS WALK TESTS PASSED (600 steps)';
end $t$;
