-- Taventra Hub · Finance: bills, payments and deliveries are found by their keys whatever the database's statistics say (20270210100050).
-- The worst that statistics can say is made on purpose: tables that were emptied, and counted then, are taken to hold no rows however many come.
-- What is measured is the rows that were read, not the time, so a busy computer changes nothing.
-- Self-rolling-back. success → "FINANCE STATISTICS TESTS PASSED (7/7)". Local database only.
do $t$
declare
  sfx text := substr(md5(random()::text), 1, 8);
  uo uuid := gen_random_uuid(); uv uuid := gen_random_uuid(); org uuid; loc uuid; loc2 uuid; co uuid; item uuid; sup uuid; b uuid; x record; v text; w text;
  many constant integer := 1500; d constant date := date_trunc('month', current_date)::date - 20;
  passed int := 0; fails text[] := '{}'; bad jsonb := '{}'; good jsonb := '{}';
begin
  execute $f$
    -- runs as this person: what it read of the four big tables, and a mark of the answer
    create function pg_temp.go(p_user uuid, p_sql text) returns jsonb language plpgsql volatile as $b$
    declare n bigint := pg_temp.reads(); r text;
    begin
      perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated', 'aal', 'aal2')::text, true);
      begin execute p_sql into r; exception when others then r := 'ERR ' || sqlerrm; end;
      perform set_config('request.jwt.claims', '', true);
      return jsonb_build_object('reads', pg_temp.reads() - n, 'answer', case when r like 'ERR%' then r else md5(coalesce(r, 'none')) end, 'size', length(r));
    end $b$;
    create function pg_temp.reads() returns bigint language sql volatile as $b$
      -- rows read one after another count with the table, those found through an index with that index
      select sum(pg_stat_get_xact_tuples_returned(t) + pg_stat_get_xact_tuples_fetched(t) + (select coalesce(sum(pg_stat_get_xact_tuples_fetched(i.indexrelid)), 0) from pg_index i where i.indrelid = t))::bigint
      from unnest(array['private.fin_bills', 'private.fin_bill_lines', 'private.fin_bill_payments', 'public.st_movements']::regclass[]) t $b$;
  $f$;
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select u, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'fs-' || substr(u::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now() from unnest(array[uo, uv]) u;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;
  perform set_config('request.jwt.claims', json_build_object('sub', uo, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  perform public.create_organisation('Org A', 'fs-' || sfx, '{hotel}', 'Site A');
  perform set_config('request.jwt.claims', '', true);
  select id into org from public.organisations where slug = 'fs-' || sfx; select id into loc from public.locations where organisation_id = org;
  insert into public.locations (organisation_id, name) values (org, 'Site Two') returning id into loc2;
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source) select org, 'module', k, 'manual' from unnest(array['finance', 'stock']) k;
  insert into public.organisation_modules (organisation_id, module_key) select org, k from unnest(array['finance', 'stock']) k;
  insert into public.memberships (organisation_id, user_id, role_id) select org, uv, r.id from public.roles r where r.organisation_id = org and r.key = 'general_manager';
  delete from public.role_permissions rp using public.roles r where r.id = rp.role_id and r.organisation_id = org and r.key = 'general_manager' and rp.permission_key = 'locations.access_all';
  insert into public.employee_assignments (organisation_id, membership_id, location_id) select org, m.id, loc2 from public.memberships m where m.organisation_id = org and m.user_id = uv;
  perform private.fin_ensure_company(org); select id into co from private.fin_companies c where c.organisation_id = org;
  insert into public.suppliers (organisation_id, name) values (org, 'Green Grocer') returning id into sup;
  insert into public.st_items (organisation_id, location_id, name, category, unit, supplier_id, unit_cost_exact) values (org, loc, 'Beef', 'food', 'kg', sup, 1000) returning id into item;

  for x in select g from generate_series(1, 2) g loop
    insert into private.fin_bills (organisation_id, location_id, supplier_name, reference, bill_date, due_date, from_month, to_month, line, area, net_pence, approval, created_by)
    select org, loc, 'Supplier ' || y % 40, 'S-' || y, d, d + 10, date_trunc('month', d), date_trunc('month', d), 'stock_food', 'food_drink', 1000, 'not_needed', uo from generate_series(1, many) y;
    insert into public.st_movements (organisation_id, location_id, item_id, kind, quantity_change, quantity_after, unit_cost_pence, unit_cost_exact, supplier_id, reference, batch_id, occurred_at)
    select org, loc, item, 'delivery', 1, 1, 1000, 1000, sup, 'S-' || y, gen_random_uuid(), d + interval '12 hours' + make_interval(secs => y) from generate_series(1, many) y;
    insert into private.fin_bill_lines (organisation_id, bill_id, movement_id, item_id, quantity, unit_cost_exact, net_pence, counts_in)
    select org, z.id, m.id, item, 1, 1000, 1000, date_trunc('month', d) from private.fin_bills z join public.st_movements m on m.reference = z.reference and m.organisation_id = org where z.organisation_id = org and substr(z.reference, 3)::integer % 2 = 0;
    insert into private.fin_bill_payments (organisation_id, bill_id, paid_on, amount_pence, method) select org, z.id, d + 5, 1000, 'bank' from private.fin_bills z where z.organisation_id = org and substr(z.reference, 3)::integer % 3 = 0;
    exit when x.g = 2;
    delete from private.fin_bill_payments z where z.organisation_id = org; delete from private.fin_bill_lines z where z.organisation_id = org; delete from private.fin_bills z where z.organisation_id = org; delete from public.st_movements z where z.organisation_id = org;
    analyze private.fin_bill_payments; analyze private.fin_bill_lines; analyze private.fin_bills; analyze public.st_movements;
  end loop;
  select z.id into b from private.fin_bills z where z.organisation_id = org and z.reference = 'S-7';

  -- 1 the state is what it has to be, or the rest proves nothing
  select string_agg(c.relname || ' ' || c.reltuples || '/' || c.relpages, ', ') into v from pg_class c
  where c.oid = any (array['private.fin_bills', 'private.fin_bill_lines', 'private.fin_bill_payments', 'public.st_movements']::regclass[]) and (c.reltuples > many / 10 or c.relpages = 0);
  if v is null then passed := passed + 1; else fails := fails || ('1 statistics ' || v); end if;

  for x in select * from (values
    (2, 'unbilled', format('select string_agg(u::text, '','' order by u::text) from private.fin_unbilled(%L, array[%L]::uuid[]) u', org, loc), 12),
    (3, 'counted lines', format('select string_agg(u::text, '','' order by u::text) from private.fin_counted_lines(%L, %L, array(select z.id from private.fin_bills z where z.organisation_id = %L)) u', org, loc, org), 12),
    (4, 'delivered', format('select string_agg(u::text, '','' order by u::text) from private.fin_delivered(%L, %L, %L) u', org, loc, date_trunc('month', d)::date), 40),
    (5, 'cash flow', format('select string_agg(u::text, '','' order by u::text) from private.fin_cash_moves(%L, %L) u', org, co), 250),
    (6, 'one bill', format('select public.fin_bill(%L, %L)::text', org, b), 7),
    (7, 'asked back', format('select public.fin_credits_to_chase(%L)::text', org), 4)
  ) q(n, what, sql, most) order by q.n loop
    bad := bad || jsonb_build_object(x.what, pg_temp.go(uo, x.sql));
    bad := bad || jsonb_build_object(x.what || ' elsewhere', pg_temp.go(uv, x.sql));
  end loop;
  analyze private.fin_bill_payments; analyze private.fin_bill_lines; analyze private.fin_bills; analyze public.st_movements;
  for x in select * from (values
    (2, 'unbilled', format('select string_agg(u::text, '','' order by u::text) from private.fin_unbilled(%L, array[%L]::uuid[]) u', org, loc), 12),
    (3, 'counted lines', format('select string_agg(u::text, '','' order by u::text) from private.fin_counted_lines(%L, %L, array(select z.id from private.fin_bills z where z.organisation_id = %L)) u', org, loc, org), 12),
    (4, 'delivered', format('select string_agg(u::text, '','' order by u::text) from private.fin_delivered(%L, %L, %L) u', org, loc, date_trunc('month', d)::date), 40),
    (5, 'cash flow', format('select string_agg(u::text, '','' order by u::text) from private.fin_cash_moves(%L, %L) u', org, co), 250),
    (6, 'one bill', format('select public.fin_bill(%L, %L)::text', org, b), 7),
    (7, 'asked back', format('select public.fin_credits_to_chase(%L)::text', org), 4)
  ) q(n, what, sql, most) order by q.n loop
    v := '';
    good := good || jsonb_build_object(x.what, pg_temp.go(uo, x.sql)); good := good || jsonb_build_object(x.what || ' elsewhere', pg_temp.go(uv, x.sql));
    foreach w in array array[x.what, x.what || ' elsewhere'] loop
      raise notice '%: % then %', w, bad -> w, good -> w;
      if (bad -> w ->> 'reads')::bigint > x.most * many then v := v || ' read ' || (bad -> w ->> 'reads') || ' rows'; end if;
      if bad -> w ->> 'answer' is distinct from good -> w ->> 'answer' then v := v || ' another answer'; end if;
    end loop;
    if bad -> x.what ->> 'answer' like 'ERR%' then v := v || ' ' || (bad -> x.what ->> 'answer'); end if;
    if v = '' then passed := passed + 1; else fails := fails || (x.n || ' ' || x.what || v); end if;
  end loop;

  if cardinality(fails) > 0 then raise exception 'FINANCE STATISTICS TESTS FAILED (%/7): %', passed, array_to_string(fails, ' || '); end if;
  raise exception 'FINANCE STATISTICS TESTS PASSED (%/7)', passed;
end $t$;
