-- Taventra Hub · Finance Part 3, 2/8: counting a till.
-- Plan: docs/superpowers/plans/2026-12-27-finance-part-3-daily-close-gross-profit.md, task 2.
-- Self-rolling-back. success → "FINANCE TILL COUNTS TESTS PASSED (8/8)". Local database only.
do $t$
declare
  sfx text := substr(md5(random()::text), 1, 8);
  org uuid; org_b uuid; loc uuid; loc2 uuid; loc_b uuid; r_bills uuid; r_manage uuid; r_count uuid; till uuid; till2 uuid; till3 uuid; cid uuid; id1 uuid; id2 uuid; today date; j jsonb;
  v text; r text; k text; passed int := 0; fails text[] := '{}';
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
        perform set_config('role', 'none', true);
        return coalesce(r, '');
      exception when others then
        perform set_config('role', 'none', true);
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

  today := private.fin_trading_day(now(), '05:00');
  perform pg_temp.as_user(uo, format('select public.fin_save_close_setup(%L, %L, %L)', org, loc, jsonb_build_object('from_day', today - 20)));
  perform pg_temp.as_user(uo, format('select public.fin_save_close_setup(%L, %L, %L)', org, loc2, jsonb_build_object('from_day', today - 20)));
  till := pg_temp.as_user(uo, format('select public.fin_save_till(%L, %L, null, %L, 20000, false)', org, loc, 'Bar till'))::uuid;
  till2 := pg_temp.as_user(uo, format('select public.fin_save_till(%L, %L, null, %L, 5000, false)', org, loc, 'Reception'))::uuid;
  till3 := pg_temp.as_user(uo, format('select public.fin_save_till(%L, %L, null, %L, 5000, false)', org, loc2, 'Other site'))::uuid;
  insert into public.sales_records (organisation_id, location_id, stream, day, net_pence, source) values (org, loc, 'food_drink', today, 7654321, 'manual');
  execute $f$ create function pg_temp.hand(p_uid uuid, p_org uuid, p_till uuid, p_day date, p_payload jsonb, p_client uuid default gen_random_uuid(), p_aal text default 'aal1') returns text language sql as $b$
    select pg_temp.as_user(p_uid, format('select public.fin_hand_in_count(%L, %L, %L, %L, %L)', p_org, p_till, p_day, p_client, p_payload), p_aal) $b$ $f$;

  -- C1 a counter without two-step sign-in hands in the drawing's count, and gets back nothing about sales or other people's counts
  v := ''; cid := gen_random_uuid();
  j := pg_temp.as_user(uc, format('select public.fin_my_tills(%L)', org), 'aal1')::jsonb;
  if (j ->> 'day')::date is distinct from today or jsonb_array_length(j -> 'properties') <> 1 or jsonb_array_length(j #> '{properties,0,tills}') <> 2 or (j #>> '{properties,0,tills,0,float_pence}')::bigint <> 20000
    then v := v || ' tills ' || j::text; end if;
  if j::text ~ '7654321|Other site|Site Two' then v := v || ' shows too much ' || j::text; end if;
  r := pg_temp.hand(uc, org, till, today, '{"notes": {"5000": 2, "2000": 31, "1000": 24, "500": 9}, "coins_pence": 4650, "card_pence": 431020, "paid_out": [{"what": "Milk and lemons", "pence": 4500}]}', cid);
  if r like 'ERR%' then v := v || ' hand in ' || r; else id1 := r::uuid; end if;
  select to_jsonb(c) into j from private.fin_till_counts c where c.id = id1;
  if (j ->> 'counted_pence')::bigint is distinct from 105150 or (j ->> 'float_pence')::bigint is distinct from 20000 or (j ->> 'version')::int is distinct from 1 or (j ->> 'counted_by')::uuid is distinct from uc then v := v || ' saved ' || coalesce(j::text, 'none'); end if;
  if (select string_agg(o.what || o.pence, ',') from private.fin_paid_out o where o.count_id = id1) is distinct from 'Milk and lemons4500' then v := v || ' paid out'; end if;
  j := pg_temp.as_user(uc2, format('select public.fin_my_tills(%L)', org), 'aal1')::jsonb;
  if (j #>> '{properties,0,tills,0,counted}')::boolean is distinct from true or j #> '{properties,0,tills,0,mine}' is distinct from 'null'::jsonb or j::text ~ '105150|431020|Milk' then v := v || ' somebody else''s count shows ' || j::text; end if;
  j := pg_temp.as_user(uc, format('select public.fin_my_tills(%L)', org), 'aal1')::jsonb;
  if (j #>> '{properties,0,tills,0,mine,counted_pence}')::bigint is distinct from 105150 then v := v || ' own count ' || j::text; end if;
  foreach k in array array[format('select public.fin_close_setup(%L, %L)', org, loc), format('select public.fin_setup(%L)', org)] loop
    r := pg_temp.as_user(uc, k); if r not like 'ERR:42501%' then v := v || ' opens ' || k || ' ' || r; end if;
  end loop;
  r := pg_temp.hand(ubills, org, till, today, '{"notes": {}, "coins_pence": 0}'); if r not like 'ERR:42501%' then v := v || ' without the permission ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('C1' || v); end if;

  -- C2 the same count sent twice is one count; another person cannot use its number
  v := '';
  r := pg_temp.hand(uc, org, till, today, '{"notes": {"5000": 1}, "coins_pence": 0}', cid); if r is distinct from id1::text then v := v || ' again ' || r; end if;
  if (select count(*) from private.fin_till_counts c where c.till_id = till) <> 1 then v := v || ' made another'; end if;
  r := pg_temp.hand(uc2, org, till, today, '{"notes": {"5000": 1}, "coins_pence": 0}', cid); if r not like 'ERR:22023%' then v := v || ' another person ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('C2' || v); end if;

  -- C3 a second count is version 2 and the first stays; one that was made before it, and arrives after it, does not take its place
  v := '';
  r := pg_temp.hand(uc2, org, till, today, '{"notes": {"5000": 3}, "coins_pence": 100, "reason": "Two notes were stuck together"}'); if r like 'ERR%' then v := v || ' second ' || r; else id2 := r::uuid; end if;
  if (select string_agg(c.version || ':' || c.counted_pence, ' ' order by c.version) from private.fin_till_counts c where c.till_id = till) is distinct from '1:105150 2:15100' then v := v || ' versions'; end if;
  r := pg_temp.hand(uc, org, till, today, jsonb_build_object('notes', '{"5000": 9}'::jsonb, 'coins_pence', 0, 'counted_at', now() - interval '3 hours')); if r not like 'ERR:22023%counted again%' then v := v || ' older ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('C3' || v); end if;

  -- C4 a day in a closed month, a day before daily close began, and a till put away are refused
  v := '';
  insert into private.fin_months (organisation_id, location_id, month, version, status, rows, closed_by) values (org, loc, date_trunc('month', today - 19)::date, 1, 'locked', '[]', uo)
    on conflict do nothing;
  r := pg_temp.hand(uc, org, till2, today - 19, '{"notes": {"5000": 1}, "coins_pence": 0}'); if r not like 'ERR:22023%closed%' then v := v || ' closed month ' || r; end if;
  delete from private.fin_months where organisation_id = org;
  r := pg_temp.hand(uc, org, till2, today - 21, '{"notes": {"5000": 1}, "coins_pence": 0}'); if r not like 'ERR:22023%' then v := v || ' before it began ' || r; end if;
  perform pg_temp.as_user(uo, format('select public.fin_save_till(%L, %L, %L, %L, 5000, true)', org, loc, till2, 'Reception'));
  r := pg_temp.hand(uc, org, till2, today, '{"notes": {"5000": 1}, "coins_pence": 0}'); if r not like 'ERR:22023%' then v := v || ' put away ' || r; end if;
  perform pg_temp.as_user(uo, format('select public.fin_save_till(%L, %L, %L, %L, 5000, false)', org, loc, till2, 'Reception'));
  if v = '' then passed := passed + 1; else fails := fails || ('C4' || v); end if;

  -- C5 a till of another property, or of another business, and Finance switched off
  v := '';
  r := pg_temp.hand(uc, org, till3, today, '{"notes": {"5000": 1}, "coins_pence": 0}'); if r not like 'ERR:42501%' then v := v || ' other property ' || r; end if;
  r := pg_temp.hand(ub, org, till, today, '{"notes": {"5000": 1}, "coins_pence": 0}', p_aal => 'aal2'); if r not like 'ERR:42501%' then v := v || ' other business ' || r; end if;
  r := pg_temp.hand(ub, org_b, till, today, '{"notes": {"5000": 1}, "coins_pence": 0}', p_aal => 'aal2'); if r not like 'ERR:42501%' then v := v || ' our till in their business ' || r; end if;
  update public.organisation_modules m set disabled_at = now() where m.organisation_id = org and m.module_key = 'finance';
  r := pg_temp.hand(uc, org, till, today, '{"notes": {"5000": 1}, "coins_pence": 0}'); if r not like 'ERR:42501%' then v := v || ' switched off ' || r; end if;
  r := pg_temp.as_user(uc, format('select public.fin_my_tills(%L)', org), 'aal1'); if r not like 'ERR:42501%' then v := v || ' reads when off ' || r; end if;
  update public.organisation_modules m set disabled_at = null where m.organisation_id = org and m.module_key = 'finance';
  if v = '' then passed := passed + 1; else fails := fails || ('C5' || v); end if;

  -- C6 tomorrow is refused, and 01:30 belongs to the day before
  v := '';
  r := pg_temp.hand(uc, org, till, today + 1, '{"notes": {"5000": 1}, "coins_pence": 0}'); if r not like 'ERR:22023%' then v := v || ' tomorrow ' || r; end if;
  if private.fin_trading_day('2026-11-14 01:30+00', '05:00') <> date '2026-11-13' or private.fin_trading_day('2026-11-14 05:00+00', '05:00') <> date '2026-11-14' then v := v || ' trading day'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('C6' || v); end if;

  -- C7 what was paid out needs words and an amount, and a count needs whole numbers of notes that exist
  v := '';
  foreach k in array array['{"notes": {}, "coins_pence": 0, "paid_out": [{"what": " ", "pence": 100}]}', '{"notes": {}, "coins_pence": 0, "paid_out": [{"what": "Milk", "pence": 0}]}', '{"notes": {}, "coins_pence": 0, "paid_out": [{"what": "Milk"}]}',
      '{"notes": {"5000": -1}, "coins_pence": 0}', '{"notes": {"5000": 1.5}, "coins_pence": 0}', '{"notes": {"5000": "x"}, "coins_pence": 0}', '{"notes": {"10000": 1}, "coins_pence": 0}', '{"notes": {}}', '{"coins_pence": 0}', '{"notes": {}, "coins_pence": -1}',
      '{"notes": {}, "coins_pence": 0, "card_pence": 0.5}', '{"notes": {}, "coins_pence": 0, "other": 1}', '{"notes": {}, "coins_pence": 0, "counted_at": "yesterday evening"}', '{"notes": {}, "coins_pence": 0, "billed": "1"}', '[]', 'null'] loop
    r := pg_temp.hand(uc, org, till2, today, k::jsonb); if r not like 'ERR:22023%' then v := v || ' ' || k || ' ' || r; end if;
  end loop;
  if exists (select 1 from private.fin_till_counts c where c.till_id = till2) then v := v || ' something was saved'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('C7' || v); end if;

  -- C8 the counter's answer has only these keys; nobody reads the tables; signed-out people have nothing; the log has no amounts
  v := '';
  j := pg_temp.as_user(uc, format('select public.fin_my_tills(%L)', org), 'aal1')::jsonb;
  select string_agg(distinct x, ' ' order by x) into r from (select jsonb_object_keys(j #> '{properties,0}') x union all select jsonb_object_keys(j #> '{properties,0,tills,0}') union all select jsonb_object_keys(j #> '{properties,0,tills,1}') union all select jsonb_object_keys(j)) q;
  if r is distinct from 'billed closed counted day float_pence id mine name properties tills today' then v := v || ' keys ' || coalesce(r, 'none'); end if;
  foreach k in array array['fin_till_counts', 'fin_paid_out'] loop
    r := pg_temp.as_user(uo, format('select count(*) from private.%I', k)); if r not like 'ERR:42501%' then v := v || ' reads ' || k; end if;
  end loop;
  if has_function_privilege('anon', 'public.fin_my_tills(uuid, date)', 'execute') or has_function_privilege('anon', 'public.fin_hand_in_count(uuid, uuid, date, uuid, jsonb)', 'execute') then v := v || ' anon'; end if;
  select string_agg(a.changes::text, ' ') into r from public.audit_logs a where a.organisation_id = org and a.entity_type = 'fin_till_counts';
  if r is null or r ~ '105150|Milk' then v := v || ' log ' || coalesce(r, 'none'); end if;
  if v = '' then passed := passed + 1; else fails := fails || ('C8' || v); end if;

  if cardinality(fails) = 0 and passed = 8 then raise exception 'FINANCE TILL COUNTS TESTS PASSED (8/8)';
  else raise exception 'FINANCE TILL COUNTS TESTS FAILED (%/8): %', passed, array_to_string(fails, ' | '); end if;
end $t$;
