-- Taventra Hub · Food waste week tests (roadmap: food waste log). public.st_waste_week(org, site,
-- monday): per stock item at one site, the waste recorded in that week (Monday to Sunday in the
-- business's time zone) and in the week before, valued at the cost per unit at the time of each
-- record. Costs are for stock managers at that site only.
-- Fixed dates: weeks starting Monday 30/11/2026 and Monday 07/12/2026 (GMT).
-- Self-rolling-back. success → "WASTE WEEK TESTS PASSED (8/8)". Development database only.
do $t$
declare
  uo uuid := gen_random_uuid(); um uuid := gen_random_uuid(); us uuid := gen_random_uuid();
  ub uuid := gen_random_uuid();
  sfx text := substr(md5(random()::text), 1, 8);
  org_a uuid; org_b uuid; loc uuid; loc2 uuid; mm uuid; ms uuid;
  milk uuid; beans uuid; gin uuid; flour uuid; w uuid;
  passed int := 0; rec record; n int; v bigint;
  c_o text := json_build_object('sub', uo, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_m text := json_build_object('sub', um, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_s text := json_build_object('sub', us, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_b text := json_build_object('sub', ub, 'role', 'authenticated', 'aal', 'aal1')::text;
  wk date := date '2026-12-07';
begin
  -- W1 The function exists; signed-in users can call it, anonymous visitors cannot
  if to_regprocedure('public.st_waste_week(uuid, uuid, date)') is null then
    raise exception 'WASTE WEEK TEST FAILED: W1 public.st_waste_week(uuid, uuid, date) does not exist';
  end if;
  if has_function_privilege('anon', 'public.st_waste_week(uuid, uuid, date)', 'execute')
     or not has_function_privilege('authenticated', 'public.st_waste_week(uuid, uuid, date)', 'execute') then
    raise exception 'WASTE WEEK TEST FAILED: W1 wrong grants';
  end if;
  passed := passed + 1;

  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select x, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'ww-' || substr(x::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[uo, um, us, ub]) as x;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  select id into org_a from public.create_organisation('Waste A', 'ww-a-' || sfx, '{restaurant}', 'Site A');
  reset role;
  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  select id into org_b from public.create_organisation('Waste B', 'ww-b-' || sfx, '{restaurant}', 'Site B');
  reset role;
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source)
  select o, 'module', key, 'manual' from public.modules cross join unnest(array[org_a, org_b]) o where status = 'available';
  insert into public.organisation_modules (organisation_id, module_key)
  select o, 'stock' from unnest(array[org_a, org_b]) o on conflict do nothing;
  select id into loc from public.locations where organisation_id = org_a;
  insert into public.locations (organisation_id, name) values (org_a, 'Site A2') returning id into loc2;
  insert into public.memberships (organisation_id, user_id, role_id)
  select org_a, x.u, r.id from (values (um, 'manager'), (us, 'team_member')) x(u, k)
  join public.roles r on r.organisation_id = org_a and r.key = x.k;
  select id into mm from public.memberships where organisation_id = org_a and user_id = um;
  select id into ms from public.memberships where organisation_id = org_a and user_id = us;
  insert into public.employee_assignments (organisation_id, membership_id, location_id)
  values (org_a, mm, loc), (org_a, ms, loc);

  -- Items (cost per unit in pence) with opening stock, and waste moved onto fixed dates.
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  milk := public.st_save_item(org_a, null, loc, 'Oat milk', 'soft_drinks', 'litre', null, null, null, 180, null, null, 50);
  beans := public.st_save_item(org_a, null, loc, 'Coffee beans', 'food', 'kg', null, null, null, 1500, null, null, 20);
  gin := public.st_save_item(org_a, null, loc, 'London dry gin', 'alcohol', 'bottle', null, null, null, 2200, null, null, 10);
  flour := public.st_save_item(org_a, null, loc2, 'Flour', 'food', 'kg', null, null, null, 90, null, null, 50);
  w := public.st_record_waste(org_a, milk, 2, 'out_of_date', null, gen_random_uuid());
  reset role;
  update public.st_movements set occurred_at = timestamptz '2026-12-08 10:00 Europe/London' where id = w;
  update public.st_items set unit_cost_pence = 200 where id = milk;  -- price rise: later waste costs more
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  w := public.st_record_waste(org_a, milk, 1, 'spoiled', null, gen_random_uuid());
  reset role;
  update public.st_movements set occurred_at = timestamptz '2026-12-09 10:00 Europe/London' where id = w;
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  w := public.st_record_waste(org_a, beans, 0.5, 'damaged', null, gen_random_uuid());
  reset role;
  update public.st_movements set occurred_at = timestamptz '2026-12-10 15:00 Europe/London' where id = w;
  set local role authenticated;
  w := public.st_record_waste(org_a, gin, 1, 'damaged', null, gen_random_uuid());
  reset role;
  update public.st_movements set occurred_at = timestamptz '2026-12-06 23:30 Europe/London' where id = w;  -- Sunday night: week before
  set local role authenticated;
  w := public.st_record_waste(org_a, beans, 1, 'over_production', null, gen_random_uuid());
  reset role;
  update public.st_movements set occurred_at = timestamptz '2026-11-30 09:00 Europe/London' where id = w;
  set local role authenticated;
  w := public.st_record_waste(org_a, beans, 0.2, 'spoiled', null, gen_random_uuid());
  reset role;
  update public.st_movements set occurred_at = timestamptz '2026-12-14 00:10 Europe/London' where id = w;  -- next week
  set local role authenticated;
  w := public.st_record_waste(org_a, flour, 5, 'spoiled', null, gen_random_uuid());
  reset role;
  update public.st_movements set occurred_at = timestamptz '2026-12-08 10:00 Europe/London' where id = w;  -- other site

  -- W2 This week per item, valued at the cost at the time, highest value first
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  select count(*) into n from public.st_waste_week(org_a, loc, wk);
  select * into rec from public.st_waste_week(org_a, loc, wk) x where x.item_id = milk;
  reset role;
  if n <> 3 or rec.records <> 2 or rec.quantity <> 3 or rec.value_pence <> 560 or rec.prev_value_pence <> 0 then
    raise exception 'WASTE WEEK TEST FAILED: W2 milk wrong (% rows, %)', n, to_jsonb(rec);
  end if;
  set local role authenticated;
  select string_agg(i.name, ',' order by x.ord) into rec
  from (select y.item_id, row_number() over () as ord from public.st_waste_week(org_a, loc, wk) y) x
  join public.st_items i on i.id = x.item_id;
  reset role;
  if rec.string_agg <> 'Coffee beans,Oat milk,London dry gin' then
    raise exception 'WASTE WEEK TEST FAILED: W2 order wrong (%)', rec.string_agg;
  end if;
  passed := passed + 1;

  -- W3 The week before is given for comparison, including items wasted only then
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  select * into rec from public.st_waste_week(org_a, loc, wk) x where x.item_id = beans;
  if rec.records <> 1 or rec.quantity <> 0.5 or rec.value_pence <> 750 or rec.prev_value_pence <> 1500 then
    reset role;
    raise exception 'WASTE WEEK TEST FAILED: W3 beans wrong (%)', to_jsonb(rec);
  end if;
  select * into rec from public.st_waste_week(org_a, loc, wk) x where x.item_id = gin;
  reset role;
  if rec.records <> 0 or rec.value_pence <> 0 or rec.prev_value_pence <> 2200 then
    raise exception 'WASTE WEEK TEST FAILED: W3 gin wrong (%)', to_jsonb(rec);
  end if;
  passed := passed + 1;

  -- W4 Weeks run Monday to Sunday in the business's time zone; other sites are not included
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  select coalesce(sum(x.value_pence), 0) into v from public.st_waste_week(org_a, loc, wk + 7) x;
  reset role;
  if v <> 300 then  -- only the 0.2 kg of beans just after midnight on Monday 14/12 (0.2 × £15.00)
    raise exception 'WASTE WEEK TEST FAILED: W4 next week value %', v;
  end if;
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  select count(*) into n from public.st_waste_week(org_a, loc2, wk) x where x.item_id <> flour;
  reset role;
  if n <> 0 then raise exception 'WASTE WEEK TEST FAILED: W4 another site''s items included'; end if;
  passed := passed + 1;

  -- W5 Kitchen staff (stock.count) record waste but do not see costs
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  begin
    perform public.st_waste_week(org_a, loc, wk);
    raise exception 'WASTE WEEK TEST FAILED: W5 team member saw waste costs';
  exception when insufficient_privilege then null;
  end;
  reset role;
  passed := passed + 1;

  -- W6 A manager cannot read a site they are not at, nor can another business
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  begin
    perform public.st_waste_week(org_a, loc2, wk);
    raise exception 'WASTE WEEK TEST FAILED: W6 manager read another site';
  exception when insufficient_privilege then null;
  end;
  reset role;
  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  begin
    perform public.st_waste_week(org_a, loc, wk);
    raise exception 'WASTE WEEK TEST FAILED: W6 another business read waste costs';
  exception when insufficient_privilege then null;
  end;
  reset role;
  passed := passed + 1;

  -- W7 The week must start on a Monday
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  begin
    perform public.st_waste_week(org_a, loc, wk + 1);
    raise exception 'WASTE WEEK TEST FAILED: W7 a Tuesday was accepted';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.st_waste_week(org_a, loc, null);
    raise exception 'WASTE WEEK TEST FAILED: W7 no week was accepted';
  exception when invalid_parameter_value then null;
  end;
  reset role;
  passed := passed + 1;

  -- W8 With the Stock module off, nothing is shown
  delete from public.organisation_modules where organisation_id = org_a and module_key = 'stock';
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  begin
    perform public.st_waste_week(org_a, loc, wk);
    raise exception 'WASTE WEEK TEST FAILED: W8 read with Stock off';
  exception when insufficient_privilege then null;
  end;
  reset role;
  passed := passed + 1;

  raise exception 'WASTE WEEK TESTS PASSED (%/8)', passed;
end;
$t$;
