-- Taventra Hub · Finance Part 2, 3/9: which bills are paid.
-- Plan: docs/superpowers/plans/2026-12-27-finance-part-2-capex-cash.md, task 2.
-- Every check runs; the message lists all that fail.
-- Self-rolling-back. success → "FINANCE PAYMENTS TESTS PASSED (19/19)". Local database only.
do $t$
declare
  sfx text := substr(md5(random()::text), 1, 8);
  org uuid; org_b uuid; loc uuid; loc2 uuid; j jsonb; m date; today date; b uuid; c uuid; x uuid; w uuid; other uuid;
  v text; r text; k text; n bigint; passed int := 0; fails text[] := '{}';
  uo uuid := gen_random_uuid(); ug uuid := gen_random_uuid(); uc uuid := gen_random_uuid(); ub uuid := gen_random_uuid();
begin
  execute $f$
    create function pg_temp.as_user(p_uid uuid, p_sql text, p_aal text default 'aal2') returns text language plpgsql as $b$
    declare r text;
    begin
      perform set_config('request.jwt.claims',
        json_build_object('sub', p_uid, 'role', 'authenticated', 'aal', p_aal)::text, true);
      begin
        perform set_config('role', 'authenticated', true);
        execute p_sql into r;
        perform set_config('role', 'none', true);
        return coalesce(r, '');
      exception when others then
        perform set_config('role', 'none', true);
        return 'ERR:' || sqlstate || ':' || sqlerrm;
      end;
    end $b$;
  $f$;

  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select u, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'fin-' || substr(u::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[uo, ug, uc, ub]) u;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;
  perform pg_temp.as_user(uo, format('select id from public.create_organisation(%L, %L, %L, %L)', 'Fin Org A', 'fin-a-' || sfx, '{hotel}', 'Site A'));
  perform pg_temp.as_user(ub, format('select id from public.create_organisation(%L, %L, %L, %L)', 'Fin Org B', 'fin-b-' || sfx, '{hotel}', 'Site B'));
  select id into org from public.organisations where slug = 'fin-a-' || sfx;
  select id into org_b from public.organisations where slug = 'fin-b-' || sfx;
  select id into loc from public.locations where organisation_id = org;
  insert into public.locations (organisation_id, name) values (org, 'Site Two') returning id into loc2;
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source) values (org, 'module', 'finance', 'manual'), (org_b, 'module', 'finance', 'manual');
  insert into public.organisation_modules (organisation_id, module_key) values (org, 'finance'), (org_b, 'finance');
  insert into public.memberships (organisation_id, user_id, role_id) select org, ug, r.id from public.roles r where r.organisation_id = org and r.key = 'general_manager';
  insert into public.employee_assignments (organisation_id, membership_id, location_id) select org, x.id, loc from public.memberships x where x.organisation_id = org and x.user_id = ug;
  execute $f$
    create function pg_temp.bill(p_uid uuid, p_org uuid, p jsonb) returns uuid language plpgsql as $b$
    declare r text;
    begin
      r := pg_temp.as_user(p_uid, format('select public.fin_save_bill(%L, %L)', p_org, '{"supplier_name": "Acme", "area": "shared", "line": "marketing", "net_pence": 100000, "vat_pence": 20000, "same_ok": true}'::jsonb || p));
      if r like 'ERR:%' then raise exception 'bill: %', r; end if;
      return r::uuid;
    end $b$;
    create function pg_temp.one(p_uid uuid, p_org uuid, p_id uuid) returns jsonb language sql as $b$
      select coalesce(pg_temp.as_user(p_uid, format('select to_jsonb(b) from public.fin_bills(%L, null, ''2000-01-01'', ''2030-01-01'') b where b.id = %L', p_org, p_id)), '')::text::jsonb $b$;
    create function pg_temp.item(p_uid uuid, p_org uuid, p_id uuid, p_pence bigint) returns jsonb language sql as $b$
      select jsonb_build_object('bill_id', p_id, 'amount_pence', p_pence, 'seen', (select u.updated_at::text from private.fin_bills u where u.id = p_id)) $b$;
    create function pg_temp.pay(p_uid uuid, p_org uuid, p_on date, p_items jsonb, p_method text default 'bank', p_aal text default 'aal2') returns text language sql as $b$
      select pg_temp.as_user(p_uid, format('select public.fin_pay_bills(%L, %L, %L, %L, %L)', p_org, p_on, p_method, 'BACS 1', p_items), p_aal) $b$;
  $f$;
  execute $f$
    create function pg_temp.seen(p_id uuid) returns text language sql as $b$ select u.updated_at::text from private.fin_bills u where u.id = p_id $b$;
    create function pg_temp.use(p_uid uuid, p_org uuid, p_credit uuid, p_bill uuid, p_pence bigint) returns text language sql as $b$
      select pg_temp.as_user(p_uid, format('select public.fin_use_credit(%L, %L, %L, %L, %L, %L)', p_org, p_credit, p_bill, p_pence, pg_temp.seen(p_credit), pg_temp.seen(p_bill))) $b$;
    create function pg_temp.dues(p_id text) returns text language sql as $b$
      select string_agg(to_char(d.due, 'DD/MM') || ' ' || d.pence, ', ' order by d.due) from private.fin_regular_costs q cross join lateral private.fin_regular_due(q, '2026-01-01', '2026-12-31') d where q.id::text = p_id $b$;
  $f$;
  today := private.org_today(org);
  m := (date_trunc('month', today) - interval '2 months')::date;

  -- P0 nothing is recorded, or said, before the business chooses the month it starts
  v := '';
  b := pg_temp.bill(uo, org, jsonb_build_object('bill_date', m + 5, 'due_date', today + 5));
  j := pg_temp.one(uo, org, b);
  if j ->> 'pay_state' is not null or j ->> 'left_pence' is not null then v := v || ' state ' || j::text; end if;
  r := pg_temp.pay(uo, org, today, jsonb_build_array(pg_temp.item(uo, org, b, 1000))); if r not like 'ERR:22023%' then v := v || ' pay ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('P0' || v); end if;
  insert into private.fin_settings (organisation_id, payments_from) values (org, m), (org_b, m) on conflict (organisation_id) do update set payments_from = m;

  -- P1 £1,200: £500, then £700; a penny more is refused; the month payments start can't move any more
  v := '';
  j := pg_temp.one(uo, org, b); if j ->> 'pay_state' <> 'unpaid' or (j ->> 'left_pence')::bigint <> 120000 then v := v || ' unpaid ' || j::text; end if;
  r := pg_temp.pay(uo, org, today, jsonb_build_array(pg_temp.item(uo, org, b, 50000))); if r <> '1' then v := v || ' first ' || r; end if;
  j := pg_temp.one(uo, org, b); if j ->> 'pay_state' <> 'part_paid' or (j ->> 'left_pence')::bigint <> 70000 or (j ->> 'paid_pence')::bigint <> 50000 then v := v || ' part ' || j::text; end if;
  r := pg_temp.pay(uo, org, today, jsonb_build_array(pg_temp.item(uo, org, b, 70001))); if r not like 'ERR:22023%' then v := v || ' too much ' || r; end if;
  r := pg_temp.pay(uo, org, today, jsonb_build_array(pg_temp.item(uo, org, b, 70000))); if r <> '1' then v := v || ' second ' || r; end if;
  j := pg_temp.one(uo, org, b); if j ->> 'pay_state' <> 'paid' or (j ->> 'left_pence')::bigint <> 0 then v := v || ' paid ' || j::text; end if;
  r := pg_temp.pay(uo, org, today, jsonb_build_array(pg_temp.item(uo, org, b, 1))); if r not like 'ERR:22023%' then v := v || ' penny ' || r; end if;
  r := pg_temp.as_user(uo, format('select public.fin_save_settings(%L, %L)', org, jsonb_build_object('payments_from', (m + interval '1 month')::date))); if r not like 'ERR:22023%' then v := v || ' start moved ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('P1' || v); end if;

  -- P2 due before the start: "before", never late or listed as unpaid, not payable until somebody marks it unpaid; then it is late
  v := '';
  c := pg_temp.bill(uo, org, jsonb_build_object('bill_date', m - 40, 'due_date', m - 1));
  j := pg_temp.one(uo, org, c); if j ->> 'pay_state' <> 'before' or (j ->> 'left_pence')::bigint <> 0 then v := v || ' ' || j::text; end if;
  r := pg_temp.pay(uo, org, today, jsonb_build_array(pg_temp.item(uo, org, c, 1000))); if r not like 'ERR:22023%' then v := v || ' pay ' || r; end if;
  if pg_temp.as_user(uo, format('select count(*) from public.fin_bills(%L, null, null, null, ''owed'') where id = %L', org, c)) <> '0' then v := v || ' listed'; end if;
  r := pg_temp.as_user(uo, format('select public.fin_mark_unpaid(%L, %L)', org, c)); if r <> '' then v := v || ' mark ' || r; end if;
  j := pg_temp.one(uo, org, c); if j ->> 'pay_state' <> 'late' or (j ->> 'left_pence')::bigint <> 120000 then v := v || ' marked ' || j::text; end if;
  if pg_temp.as_user(uo, format('select count(*) from public.fin_bills(%L, null, null, null, ''owed'') where id = %L', org, c)) <> '1' then v := v || ' not listed'; end if;
  r := pg_temp.as_user(uo, format('select public.fin_mark_unpaid(%L, %L, false)', org, c)); if r <> '' then v := v || ' unmark ' || r; end if;
  -- no due date: its own date counts, and it is never late
  x := pg_temp.bill(uo, org, jsonb_build_object('bill_date', m - 1)); if pg_temp.one(uo, org, x) ->> 'pay_state' <> 'before' then v := v || ' undated before'; end if;
  x := pg_temp.bill(uo, org, jsonb_build_object('bill_date', m)); if pg_temp.one(uo, org, x) ->> 'pay_state' <> 'unpaid' then v := v || ' undated'; end if;
  -- the last day to pay is not late, the day after is
  x := pg_temp.bill(uo, org, jsonb_build_object('bill_date', m, 'due_date', today)); if pg_temp.one(uo, org, x) ->> 'pay_state' <> 'unpaid' then v := v || ' last day'; end if;
  x := pg_temp.bill(uo, org, jsonb_build_object('bill_date', m, 'due_date', today - 1)); if pg_temp.one(uo, org, x) ->> 'pay_state' <> 'late' then v := v || ' day after'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('P2' || v); end if;

  -- P3 all or nothing: the same bill twice, an old version, a wrong amount beside a good one, too many, none, a future day, a made-up way
  v := '';
  b := pg_temp.bill(uo, org, jsonb_build_object('bill_date', m + 5, 'due_date', today + 5));
  c := pg_temp.bill(uo, org, jsonb_build_object('bill_date', m + 6, 'due_date', today + 5));
  select count(*) into n from private.fin_bill_payments;
  r := pg_temp.pay(uo, org, today, jsonb_build_array(pg_temp.item(uo, org, b, 1000), pg_temp.item(uo, org, b, 1000))); if r not like 'ERR:22023%' then v := v || ' twice ' || r; end if;
  r := pg_temp.pay(uo, org, today, jsonb_build_array(pg_temp.item(uo, org, b, 1000), pg_temp.item(uo, org, c, 1000) || '{"seen": "2020-01-01"}')); if r not like 'ERR:22023%' then v := v || ' old ' || r; end if;
  foreach k in array array['0', '-5', '1.5', 'null', '"x"', '120001'] loop
    r := pg_temp.pay(uo, org, today, jsonb_build_array(pg_temp.item(uo, org, b, 1000), pg_temp.item(uo, org, c, 1) || ('{"amount_pence": ' || k || '}')::jsonb)); if r not like 'ERR:22%' then v := v || ' ' || k || ' ' || r; end if;
  end loop;
  foreach j in array array['[]', '{}', 'null', '[1]', '[{"bill_id": "x"}]']::jsonb[] loop
    r := pg_temp.pay(uo, org, today, j); if r not like 'ERR:22%' then v := v || ' ' || j::text || ' ' || r; end if;
  end loop;
  r := pg_temp.pay(uo, org, today, (select jsonb_agg(pg_temp.item(uo, org, b, 1)) from generate_series(1, 201))); if r not like 'ERR:22023%' then v := v || ' 201 ' || r; end if;
  r := pg_temp.pay(uo, org, today + 1, jsonb_build_array(pg_temp.item(uo, org, b, 1000))); if r not like 'ERR:22023%' then v := v || ' tomorrow ' || r; end if;
  foreach k in array array['credit', 'magic'] loop
    r := pg_temp.pay(uo, org, today, jsonb_build_array(pg_temp.item(uo, org, b, 1000)), k); if r not like 'ERR:22023%' then v := v || ' ' || k || ' ' || r; end if;
  end loop;
  if (select count(*) from private.fin_bill_payments) <> n then v := v || ' something was saved'; end if;
  r := pg_temp.pay(uo, org, today, jsonb_build_array(pg_temp.item(uo, org, b, 120000), pg_temp.item(uo, org, c, 120000))); if r <> '2' then v := v || ' both ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('P3' || v); end if;

  -- P4 a £100 credit on a £300 bill of the same supplier leaves £200; it can't be used again, nor for another supplier or company
  v := '';
  b := pg_temp.bill(uo, org, jsonb_build_object('bill_date', m + 5, 'net_pence', 30000, 'vat_pence', 0));
  c := pg_temp.bill(uo, org, jsonb_build_object('bill_date', m + 6, 'net_pence', 10000, 'vat_pence', 0, 'is_credit', true));
  x := pg_temp.bill(uo, org, jsonb_build_object('bill_date', m + 6, 'net_pence', 10000, 'vat_pence', 0, 'supplier_name', 'Somebody else'));
  r := pg_temp.use(uo, org, c, x, 10000); if r not like 'ERR:22023%' then v := v || ' other supplier ' || r; end if;
  r := pg_temp.use(uo, org, b, c, 10000); if r not like 'ERR:22023%' then v := v || ' the wrong way round ' || r; end if;
  r := pg_temp.use(uo, org, c, b, 10001); if r not like 'ERR:22023%' then v := v || ' too much ' || r; end if;
  r := pg_temp.use(uo, org, c, b, 10000); if r like 'ERR%' then v := v || ' use ' || r; end if;
  if (pg_temp.one(uo, org, b) ->> 'left_pence')::bigint <> 20000 or pg_temp.one(uo, org, c) ->> 'pay_state' <> 'paid' then v := v || ' ' || pg_temp.one(uo, org, b)::text; end if;
  r := pg_temp.use(uo, org, c, b, 1); if r not like 'ERR:22023%' then v := v || ' again ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('P4' || v); end if;

  -- P5 undoing needs a reason, keeps the row, gives the credit back, and is done once
  v := '';
  select p.id into x from private.fin_bill_payments p where p.credit_bill_id = c;
  r := pg_temp.as_user(uo, format('select public.fin_reverse_payment(%L, %L, %L)', org, x, ' ')); if r not like 'ERR:22023%' then v := v || ' no reason ' || r; end if;
  r := pg_temp.as_user(uo, format('select public.fin_reverse_payment(%L, %L, %L)', org, x, 'Wrong bill')); if r <> '' then v := v || ' undo ' || r; end if;
  if (pg_temp.one(uo, org, b) ->> 'left_pence')::bigint <> 30000 or (pg_temp.one(uo, org, c) ->> 'left_pence')::bigint <> 10000 then v := v || ' not back'; end if;
  if (select p.reversed_reason || (p.reversed_by = uo) from private.fin_bill_payments p where p.id = x) <> 'Wrong bill' || true then v := v || ' not kept'; end if;
  r := pg_temp.as_user(uo, format('select public.fin_reverse_payment(%L, %L, %L)', org, x, 'Again')); if r not like 'ERR:22023%' then v := v || ' twice ' || r; end if;
  r := pg_temp.as_user(uo, format('select string_agg(p.method || p.amount_pence || coalesce(p.reversed_reason, %L), %L) from public.fin_bill_payments(%L, %L) p', '', ',', org, b)); if r <> 'credit10000Wrong bill' then v := v || ' list ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('P5' || v); end if;

  -- P6 a bill with a payment, and a credit that is used, can't be voided or change in amount or kind; other facts can
  v := '';
  perform pg_temp.pay(uo, org, today, jsonb_build_array(pg_temp.item(uo, org, b, 5000)));
  perform pg_temp.use(uo, org, c, b, 5000);
  foreach x in array array[b, c] loop
    r := pg_temp.as_user(uo, format('select public.fin_void_bill(%L, %L, %L)', org, x, 'Mistake')); if r not like 'ERR:22023%' then v := v || ' void ' || r; end if;
  end loop;
  foreach k in array array['{"net_pence": 40000}', '{"vat_pence": 100}', '{"is_credit": true}', '{"supplier_name": "Beta"}'] loop
    r := pg_temp.as_user(uo, format('select public.fin_save_bill(%L, %L)', org, (select jsonb_build_object('id', b, 'seen', u.updated_at::text, 'supplier_name', 'Acme', 'bill_date', m + 5, 'area', 'shared', 'line', 'marketing', 'net_pence', 30000, 'vat_pence', 0) from private.fin_bills u where u.id = b) || k::jsonb));
    if r not like 'ERR:22023%' then v := v || ' ' || k || ' ' || r; end if;
  end loop;
  r := pg_temp.as_user(uo, format('select public.fin_save_bill(%L, %L)', org, (select jsonb_build_object('id', b, 'seen', u.updated_at::text, 'supplier_name', 'Acme', 'bill_date', m + 5, 'due_date', today + 9, 'area', 'shared', 'line', 'training', 'net_pence', 30000, 'vat_pence', 0) from private.fin_bills u where u.id = b)));
  if r <> b::text then v := v || ' due date ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('P6' || v); end if;

  -- P7 pay: a wages bill is not payable, listed, counted or named to a general manager who can't see pay, and says the same as no bill
  v := '';
  w := pg_temp.bill(uo, org, jsonb_build_object('bill_date', m + 5, 'line', 'wages', 'location_id', loc, 'due_date', today - 3, 'vat_pence', 0));
  if pg_temp.as_user(ug, format('select count(*) from public.fin_bills(%L, null, null, null, ''owed'') where line = %L', org, 'wages')) <> '0' then v := v || ' listed'; end if;
  r := pg_temp.pay(ug, org, today, jsonb_build_array(pg_temp.item(ug, org, w, 1000)));
  k := pg_temp.pay(ug, org, today, jsonb_build_array(pg_temp.item(ug, org, gen_random_uuid(), 1000) || '{"seen": "x"}'));
  if r not like 'ERR:22023%' or r <> k then v := v || ' pay ' || r || ' / ' || k; end if;
  r := pg_temp.as_user(ug, format('select public.fin_mark_unpaid(%L, %L)', org, w)); if r <> k then v := v || ' mark ' || r; end if;
  r := pg_temp.as_user(ug, format('select count(*) from public.fin_bill_payments(%L, %L)', org, w)); if r <> k then v := v || ' payments ' || r; end if;
  perform pg_temp.pay(uo, org, today, jsonb_build_array(pg_temp.item(uo, org, w, 1000)));
  select p.id into x from private.fin_bill_payments p where p.bill_id = w;
  if x is null then v := v || ' owner'; end if;
  r := pg_temp.as_user(ug, format('select public.fin_reverse_payment(%L, %L, %L)', org, x, 'Let me see')); if r not like 'ERR:22023:That payment was not found%' then v := v || ' undo ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('P7' || v); end if;

  -- P8 one property, the business itself, another business, one-step sign-in, nobody
  v := '';
  b := pg_temp.bill(uo, org, jsonb_build_object('bill_date', m + 5, 'location_id', loc)); c := pg_temp.bill(uo, org, jsonb_build_object('bill_date', m + 5, 'location_id', loc2)); x := pg_temp.bill(uo, org, jsonb_build_object('bill_date', m + 5));
  other := pg_temp.bill(ub, org_b, jsonb_build_object('bill_date', m + 5));
  if pg_temp.pay(ug, org, today, jsonb_build_array(pg_temp.item(ug, org, b, 1000))) <> '1' then v := v || ' own'; end if;
  foreach w in array array[c, x, other] loop
    r := pg_temp.pay(ug, org, today, jsonb_build_array(pg_temp.item(ug, org, w, 1000))); if r not like 'ERR:%' then v := v || ' gm ' || r; end if;
  end loop;
  r := pg_temp.pay(uo, org, today, jsonb_build_array(pg_temp.item(uo, org, other, 1000))); if r not like 'ERR:%' then v := v || ' other business ' || r; end if;
  r := pg_temp.pay(ub, org, today, jsonb_build_array(pg_temp.item(uo, org, b, 1000))); if r not like 'ERR:42501%' then v := v || ' outsider ' || r; end if;
  r := pg_temp.pay(uo, org, today, jsonb_build_array(pg_temp.item(uo, org, b, 1000)), 'bank', 'aal1'); if r not like 'ERR:42501%' then v := v || ' aal1 ' || r; end if;
  if pg_temp.as_user(ug, format('select count(*) from public.fin_bills(%L, null, null, null, ''owed'') where id = any (%L)', org, array[c, x, other])) <> '0' then v := v || ' lists others'; end if;
  foreach k in array array['public.fin_pay_bills(uuid, date, text, text, jsonb)', 'public.fin_use_credit(uuid, uuid, uuid, bigint, text, text)', 'public.fin_reverse_payment(uuid, uuid, text)', 'public.fin_mark_unpaid(uuid, uuid, boolean)',
                             'public.fin_bill_payments(uuid, uuid)', 'public.fin_bills(uuid, uuid, date, date, text)', 'public.fin_regular_costs(uuid, uuid)'] loop
    if has_function_privilege('anon', k, 'execute') or not has_function_privilege('authenticated', k, 'execute') then v := v || ' ' || k; end if;
  end loop;
  if has_table_privilege('authenticated', 'private.fin_bill_payments', 'select') then v := v || ' table open'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('P8' || v); end if;

  -- P9 paying changes no profit, also in a closed month, and marks no month as changed
  v := '';
  perform private.fin_work_out_month(org, loc, (m + interval '0 month')::date);
  select md5(string_agg(q::text, ',' order by q::text)) into k from private.fin_month_rows q where q.organisation_id = org;
  select coalesce(max(q.number), 0) into n from private.fin_month_changes q where q.organisation_id = org;
  r := pg_temp.pay(uo, org, today, jsonb_build_array(pg_temp.item(uo, org, b, 2000))); if r <> '1' then v := v || ' ' || r; end if;
  if n <> (select coalesce(max(q.number), 0) from private.fin_month_changes q where q.organisation_id = org) then v := v || ' marked'; end if;
  perform private.fin_work_out_month(org, loc, (m + interval '0 month')::date);
  if k is distinct from (select md5(string_agg(q::text, ',' order by q::text)) from private.fin_month_rows q where q.organisation_id = org) then v := v || ' profit moved'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('P9' || v); end if;

  -- P10 £3,000 a month paid every 3 months from March: £9,000 on 01/03, 01/06, 01/09, 01/12; on the 31st, the last day of a short month
  v := '';
  r := pg_temp.as_user(uo, format('select public.fin_save_regular_cost(%L, %L)', org, '{"name": "Rent", "line": "rent", "area": "shared", "net_pence": 300000, "vat_pence": 0, "from_month": "2026-01-01", "pay_every": 3, "pay_month": 3, "pay_day": 1}'));
  if r like 'ERR%' then v := v || ' ' || r; else
    select string_agg(to_char(d.due, 'DD/MM') || ' ' || d.pence, ', ' order by d.due) into k from private.fin_regular_costs q cross join lateral private.fin_regular_due(q, '2026-01-01', '2026-12-31') d where q.id = r::uuid;
    if k <> '01/01 600000, 01/03 900000, 01/06 900000, 01/09 900000, 01/12 900000' then v := v || ' ' || coalesce(k, 'none'); end if;
    if (select sum(q.pence) from private.fin_cost_rows(org, null, '2026-04-01') q where q.line = 'rent') <> 300000 then v := v || ' profit'; end if;
    -- a change without the new answers keeps them
    r := pg_temp.as_user(uo, format('select public.fin_save_regular_cost(%L, %L)', org, jsonb_build_object('id', r, 'name', 'Rent', 'line', 'rent', 'area', 'shared', 'net_pence', 310000, 'from_month', '2026-08-01')));
    if r like 'ERR%' or (select q.pay_every || '/' || q.pay_month from private.fin_regular_costs q where q.id::text = r) is distinct from '3/3' then v := v || ' kept ' || r; end if;
    -- £3,100 from August: June was paid up to August at the old price, so August owes £100. Every month is paid once: £42,700 up to February
    select q.id::text into k from private.fin_regular_costs q where q.replaced_by::text = r;
    if pg_temp.dues(k) <> '01/01 600000, 01/03 900000, 01/06 900000' then v := v || ' old ' || pg_temp.dues(k); end if;
    if pg_temp.dues(r) is distinct from '01/08 10000, 01/09 930000, 01/12 930000' then v := v || ' new ' || coalesce(pg_temp.dues(r), 'none'); end if;
    -- then every month from November, which September has paid: the first is December
    k := r;
    r := pg_temp.as_user(uo, format('select public.fin_save_regular_cost(%L, %L)', org, jsonb_build_object('id', r, 'name', 'Rent', 'line', 'rent', 'area', 'shared', 'net_pence', 310000, 'from_month', '2026-11-01', 'pay_every', 1)));
    if pg_temp.dues(k) is distinct from '01/08 10000, 01/09 930000' or pg_temp.dues(r) is distinct from '01/12 310000' then v := v || ' monthly ' || coalesce(pg_temp.dues(k), '-') || ' / ' || coalesce(pg_temp.dues(r), r); end if;
    -- it really ends: only the months it has
    r := pg_temp.as_user(uo, format('select public.fin_save_regular_cost(%L, %L)', org, '{"name": "Insurance", "line": "insurance", "area": "shared", "net_pence": 1000, "from_month": "2026-02-01", "to_month": "2026-05-01", "pay_every": 12, "pay_month": 2}'));
    if pg_temp.dues(r) is distinct from '01/02 4000' then v := v || ' ended ' || coalesce(pg_temp.dues(r), r); end if;
    -- nobody said when it is paid: nothing, not a guess
    if exists (select 1 from private.fin_regular_costs q where q.id::text = r and (q.pay_day is not null or q.vat_pence is not null)) then v := v || ' guessed'; end if;
  end if;
  r := pg_temp.as_user(uo, format('select public.fin_save_regular_cost(%L, %L)', org, '{"name": "Phones", "line": "it", "area": "shared", "net_pence": 10000, "vat_pence": 2000, "from_month": "2026-01-01", "to_month": "2026-04-01", "pay_day": 31}'));
  select string_agg(to_char(d.due, 'DD/MM') || ' ' || d.pence, ', ' order by d.due) into k from private.fin_regular_costs q cross join lateral private.fin_regular_due(q, '2026-01-31', '2026-12-31') d where q.id::text = r;
  if k is distinct from '31/01 12000, 28/02 12000, 31/03 12000, 30/04 12000' then v := v || ' phones ' || coalesce(k, r); end if;
  foreach k in array array['{"pay_every": 3}', '{"pay_every": 2}', '{"pay_day": 32}', '{"pay_day": 0}', '{"vat_pence": -1}', '{"pay_every": 12, "pay_month": 13}'] loop
    r := pg_temp.as_user(uo, format('select public.fin_save_regular_cost(%L, %L)', org, '{"name": "Bad", "line": "it", "area": "shared", "net_pence": 10000, "from_month": "2026-01-01"}'::jsonb || k::jsonb)); if r not like 'ERR:22023%' then v := v || ' ' || k || ' ' || r; end if;
  end loop;
  if v = '' then passed := passed + 1; else fails := fails || ('P10' || v); end if;

  -- P11 a credit note that the supplier pays back; capital bills are paid like others; voided ones never
  v := '';
  c := pg_temp.bill(uo, org, jsonb_build_object('bill_date', m + 6, 'net_pence', 10000, 'vat_pence', 2000, 'is_credit', true));
  r := pg_temp.pay(uo, org, today, jsonb_build_array(pg_temp.item(uo, org, c, 12000))); if r <> '1' or pg_temp.one(uo, org, c) ->> 'pay_state' <> 'paid' then v := v || ' refund ' || r; end if;
  c := pg_temp.bill(uo, org, jsonb_build_object('bill_date', m + 6, 'is_capital', true));
  r := pg_temp.pay(uo, org, today, jsonb_build_array(pg_temp.item(uo, org, c, 120000))); if r <> '1' then v := v || ' capital ' || r; end if;
  c := pg_temp.bill(uo, org, jsonb_build_object('bill_date', m + 6, 'reference', 'VOID1'));
  perform pg_temp.as_user(uo, format('select public.fin_void_bill(%L, %L, %L)', org, c, 'Twice'));
  if pg_temp.one(uo, org, c) ->> 'pay_state' is not null then v := v || ' voided state'; end if;
  r := pg_temp.pay(uo, org, today, jsonb_build_array(pg_temp.item(uo, org, c, 1000))); if r not like 'ERR:22023%' then v := v || ' voided ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('P11' || v); end if;

  -- P12 the record says who and what kind, never how much or to whom
  v := '';
  select count(*) into n from public.audit_logs a where a.organisation_id = org and a.entity_type = 'fin_bill_payments';
  if n < 5 then v := v || ' ' || n; end if;
  if exists (select 1 from public.audit_logs a where a.organisation_id = org and a.entity_type = 'fin_bill_payments' and (a.changes::text ~ '[0-9]{3}' or a.changes::text ilike '%acme%')) then v := v || ' amounts'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('P12' || v); end if;

  -- P13 the list of what is owed: every month, oldest due first, undated last
  v := '';
  select string_agg(q, ',') into k from (select pg_temp.as_user(uo, format('select string_agg(coalesce(b.due_date::text, %L), %L) from public.fin_bills(%L, null, null, null, ''owed'') b', 'z', ',', org)) as q) y;
  if k <> (select string_agg(e, ',' order by e) from unnest(string_to_array(k, ',')) e) then v := v || ' order ' || k; end if;
  if pg_temp.as_user(uo, format('select count(*) from public.fin_bills(%L, null, null, null, ''owed'') b where b.left_pence <= 0 or b.pay_state in (%L, %L) or b.voided_at is not null', org, 'paid', 'before')) <> '0' then v := v || ' settled ones'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('P13' || v); end if;

  -- P15 the list of what falls due between two days: whatever months it counts in, without what is paid or voided
  v := '';
  c := pg_temp.bill(uo, org, jsonb_build_object('bill_date', m + 6, 'due_date', today + 5, 'from_month', m - 700, 'to_month', m - 700, 'reference', 'DUE1'));
  x := pg_temp.bill(uo, org, jsonb_build_object('bill_date', m + 6, 'due_date', today + 5, 'reference', 'DUE2'));
  k := format('select count(*) from public.fin_bills(%L, null, %L, %L, ''due'') where id = any (%L)', org, today, today + 13, array[c, x]);
  r := pg_temp.as_user(uo, k); if r <> '2' then v := v || ' both ' || r; end if;
  r := pg_temp.pay(uo, org, today, jsonb_build_array(pg_temp.item(uo, org, c, (pg_temp.one(uo, org, c) ->> 'left_pence')::bigint))); if r <> '1' then v := v || ' ' || r; end if;
  r := pg_temp.as_user(uo, k); if r <> '1' then v := v || ' after paying ' || r; end if;
  r := pg_temp.as_user(uo, format('select count(*) from public.fin_bills(%L, null, %L, %L, ''due'') where id = %L', org, today + 6, today + 13, x)); if r <> '0' then v := v || ' other days ' || r; end if;
  r := pg_temp.as_user(uo, format('select count(*) from public.fin_bills(%L, null, null, null, ''all'')', org)); if r not like 'ERR:22023%' then v := v || ' any list ' || r; end if;
  -- payments not recorded: every bill that falls due
  update private.fin_settings set payments_from = null where organisation_id = org;
  r := pg_temp.as_user(uo, k); if r <> '2' then v := v || ' not recorded ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('P15' || v); end if;

  -- P16 a credit note used on a bill of another property, or on wages: somebody who can't see that bill is told nothing of it, and can't undo it
  v := '';
  update private.fin_settings set payments_from = m where organisation_id = org;
  c := pg_temp.bill(uo, org, jsonb_build_object('bill_date', m + 6, 'location_id', loc, 'is_credit', true, 'reference', 'CN-A'));
  b := pg_temp.bill(uo, org, jsonb_build_object('bill_date', m + 6, 'location_id', loc2, 'reference', 'SECRET-B'));
  w := pg_temp.bill(uo, org, jsonb_build_object('bill_date', m + 6, 'location_id', loc, 'line', 'wages', 'area', 'spa', 'people', 9, 'reference', 'SECRET-W'));
  x := pg_temp.bill(uo, org, jsonb_build_object('bill_date', m + 6, 'location_id', loc, 'reference', 'OPEN-A'));
  foreach other in array array[b, w, x] loop
    r := pg_temp.use(uo, org, c, other, 1000); if r like 'ERR%' then v := v || ' use ' || r; end if;
  end loop;
  k := format('select string_agg(concat_ws(''/'', p.hidden, p.other_reference, p.bill_id), '','' order by p.hidden, p.other_reference) from public.fin_bill_payments(%L, %L) p', org, c);
  r := pg_temp.as_user(ug, k); if r is distinct from 'f/OPEN-A/' || x || ',t,t' then v := v || ' told ' || r; end if;
  r := pg_temp.as_user(uo, k); if r not like '%SECRET-B%' or r not like '%SECRET-W%' or r like '%t/%' then v := v || ' owner ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('P16' || v); end if;

  -- P17 the same use sent twice is saved once
  v := '';
  k := format('select public.fin_use_credit(%L, %L, %L, 3000, %L, %L)', org, c, x, pg_temp.seen(c), pg_temp.seen(x));
  r := pg_temp.as_user(uo, k); if r like 'ERR%' then v := v || ' first ' || r; end if;
  r := pg_temp.as_user(uo, k); if r not like 'ERR:22023:Someone changed%' then v := v || ' second ' || r; end if;
  r := pg_temp.as_user(uo, format('select public.fin_use_credit(%L, %L, %L, 3000, null, null)', org, c, x)); if r not like 'ERR:22023%' then v := v || ' unseen ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('P17' || v); end if;

  -- P18 a cost below EBITDA is for the whole business only: not listed or opened for a manager of its property
  v := '';
  c := pg_temp.bill(uo, org, jsonb_build_object('bill_date', m + 6, 'due_date', today + 5, 'location_id', loc, 'line', 'depreciation'));
  foreach k in array array['null, null, ''owed''', format('%L, %L, ''due''', today, today + 9), format('%L, %L, ''months''', m, m)] loop
    if pg_temp.as_user(uo, format('select count(*) from public.fin_bills(%L, null, %s) where id = %L', org, k, c)) <> '1' then v := v || ' owner ' || k; end if;
    if pg_temp.as_user(ug, format('select count(*) from public.fin_bills(%L, null, %s) where id = %L', org, k, c)) <> '0' then v := v || ' gm ' || k; end if;
  end loop;
  r := pg_temp.as_user(ug, format('select count(*) from public.fin_bill_payments(%L, %L)', org, c)); if r not like 'ERR:22023%' then v := v || ' opened ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('P18' || v); end if;

  -- P19 a credit note from before payments started: said in words, and usable once somebody says it is still to be used
  v := '';
  c := pg_temp.bill(uo, org, jsonb_build_object('bill_date', m - 9, 'is_credit', true));
  b := pg_temp.bill(uo, org, jsonb_build_object('bill_date', m + 6));
  r := pg_temp.use(uo, org, c, b, 1000); if r not like 'ERR:22023:%before payments were recorded%' then v := v || ' ' || r; end if;
  r := pg_temp.as_user(uo, format('select public.fin_mark_unpaid(%L, %L)', org, c)); if r like 'ERR%' then v := v || ' mark ' || r; end if;
  r := pg_temp.use(uo, org, c, b, 1000); if r like 'ERR%' then v := v || ' after ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('P19' || v); end if;

  if cardinality(fails) > 0 then raise exception 'FINANCE PAYMENTS TESTS: % of 19 checks passed. Failed: %', passed, array_to_string(fails, ' | '); end if;
  raise exception 'FINANCE PAYMENTS TESTS PASSED (%/19)', passed;
end $t$;
