-- Taventra Hub · Finance Part 3 in the example demo (28/12/2026).
-- The builder also fills in what Part 3 added: the Brasserie counts its tills and closes its days since the first of last month (yesterday
-- waits for a signature), both properties count their stock at the month end, and Oakmere House holds deposits, tips and spa vouchers with a price.
-- And the Spa department is pink; it had the colour of a department without one.
-- Everything is made up. It is a step of its own: if it fails, it is left out with a warning and the rest of the demo stays as it is.
-- Nothing changes until the demo is rebuilt, and nobody who signs in can run any of it, as before.

create function private.demo_finance_days(p_org uuid, p_login uuid)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  o constant uuid := p_org;
  a uuid; b uuid; v_gm uuid; t1 uuid; t2 uuid; j jsonb; d date; r record; k int;
  v_today constant date := private.org_today(p_org);
  m1 constant date := date_trunc('month', v_today)::date;
  m0 constant date := (m1 - interval '1 month')::date;
  v_month bigint[]; v_net bigint; v_food bigint; v_vat bigint; v_tips bigint; v_all bigint; c1 bigint; c2 bigint; p1 bigint; v_short int; v_out int;
  -- Monday to Sunday: what a day sells beside an average day
  week constant numeric[] := array[0.68, 0.74, 0.84, 0.98, 1.36, 1.49, 0.91];
begin
  if not exists (select 1 from public.organisations g where g.id = o and g.is_demo) then raise exception 'Only for the demo'; end if;
  select l.id into strict a from public.locations l where l.organisation_id = o and l.name = 'Oakmere House';
  select l.id into strict b from public.locations l where l.organisation_id = o and l.name = 'Oakmere Brasserie';
  -- somebody else than the owner counts and hands in, so that the owner signs
  select x.user_id into strict v_gm from public.memberships x join public.roles q on q.id = x.role_id
  where x.organisation_id = o and x.status = 'active' and q.key = 'general_manager' and x.user_id <> p_login order by x.created_at limit 1;
  perform set_config('request.jwt.claims', json_build_object('sub', p_login, 'role', 'authenticated', 'aal', 'aal2')::text, true);

  -- The Brasserie's food and drink of these two months now come from its days, not from an amount for the month
  foreach d in array array[m0, m1] loop
    select v_month || coalesce(sum(s.net_pence), 0)::bigint into v_month from private.fin_sales s where s.location_id = b and s.figure = 'sales_food_drink' and s.month = d;
    perform public.fin_save_sales(o, b, 'sales_food_drink', d, null, (select s.net_pence from private.fin_sales s where s.location_id = b and s.figure = 'sales_food_drink' and s.month = d));
  end loop;
  perform public.fin_set_source(o, b, 'sales_food_drink', 'takings', null, m0, true);
  perform public.fin_save_close_setup(o, b, jsonb_build_object('from_day', m0, 'second_person', true, 'pay_types', '[]'::jsonb));
  t1 := public.fin_save_till(o, b, null, 'Restaurant', 20000, false);
  t2 := public.fin_save_till(o, b, null, 'Bar', 10000, false);
  update private.fin_tills t set created_at = m0::timestamp at time zone 'Europe/London' where t.organisation_id = o;

  for d in select g::date from generate_series(m0, v_today - 1, interval '1 day') g loop
    k := d - m0;
    v_net := round(v_month[case when d < m1 then 1 else 2 end] / extract(day from date_trunc('month', d) + interval '1 month - 1 day') * week[extract(isodow from d)::int] * (97 + (k * 5) % 7) / 100.0)::bigint;
    v_food := round(v_net * 0.71)::bigint; v_vat := round(v_net * 0.2)::bigint; v_tips := round(v_net * 0.035 / 100) * 100;
    v_all := v_net + v_vat + v_tips;
    c1 := round(v_all * 0.09 / 10) * 10; c2 := round(v_all * 0.05 / 10) * 10; p1 := round(v_all * 0.62)::bigint;
    v_short := case k when 5 then -1000 when 19 then 250 else 0 end; v_out := case when k % 13 = 8 then 1840 else 0 end;
    perform set_config('request.jwt.claims', json_build_object('sub', v_gm, 'role', 'authenticated', 'aal', 'aal2')::text, true);
    for r in select * from (values (1, t1, 20000 + c1 + v_short - v_out, p1), (2, t2, 10000 + c2, v_all - c1 - c2 - p1)) v(n, till, cash, card) loop
      perform public.fin_hand_in_count(o, r.till, d, gen_random_uuid(), jsonb_build_object(
          'notes', jsonb_build_object('2000', r.cash * 6 / 10 / 2000, '1000', r.cash * 2 / 10 / 1000, '500', r.cash / 10 / 500),
          'coins_pence', r.cash - r.cash * 6 / 10 / 2000 * 2000 - r.cash * 2 / 10 / 1000 * 1000 - r.cash / 10 / 500 * 500, 'card_pence', r.card,
          'counted_at', (d + time '23:20') at time zone 'Europe/London')
        || case when r.n = 1 and v_out > 0 then '{"paid_out": [{"what": "Lemons and milk from the corner shop", "pence": 1840}]}'::jsonb else '{}' end
        || case when r.n = 1 and v_short <> 0 then jsonb_build_object('reason', case when v_short < 0 then 'Wrong change given on a busy evening' else 'Not found. Counted twice' end) else '{}' end);
    end loop;
    perform public.fin_save_day(o, b, d, jsonb_build_object(
      'sales', jsonb_build_object('food_drink', jsonb_build_object('net_pence', v_net, 'was_pence', null, 'vat_pence', v_vat, 'food_pence', v_food, 'drink_pence', v_net - v_food)),
      'other', case when v_tips > 0 then jsonb_build_array(jsonb_build_object('kind', 'tips', 'pence', v_tips)) else '[]' end,
      'payments', jsonb_build_array(jsonb_build_object('kind', 'cash', 'till_id', t1, 'pence', c1), jsonb_build_object('kind', 'card', 'till_id', t1, 'pence', p1),
        jsonb_build_object('kind', 'cash', 'till_id', t2, 'pence', c2), jsonb_build_object('kind', 'card', 'till_id', t2, 'pence', v_all - c1 - c2 - p1))), 0);
    perform public.fin_hand_in_day(o, b, d, 1);
    perform set_config('request.jwt.claims', json_build_object('sub', p_login, 'role', 'authenticated', 'aal', 'aal2')::text, true);
    continue when d = v_today - 1;
    j := public.fin_day(o, b, d);
    perform public.fin_close_day(o, b, d, (j ->> 'revision')::int, j ->> 'seen');
    -- the cash of the week goes to the bank on Monday, in whole tens of pounds
    if extract(isodow from d) = 7 and private.fin_not_banked(o, b) >= 1000 then
      perform public.fin_save_banking(o, b, null, d + 1, private.fin_not_banked(o, b) / 1000 * 1000, 'Paying-in slip ' || to_char(d + 1, 'DD/MM'));
    end if;
  end loop;

  -- Stock at the end of the last two months, and the House's food beside its drink
  for r in select * from (values (a, 'stock_food', 912000, 874000), (a, 'stock_drink', 1486000, 1521000), (b, 'stock_food', 405000, 431000), (b, 'stock_drink', 688000, 652000)) v(loc, line, was, now_) loop
    perform public.fin_save_stock_value(o, r.loc, r.line, m0 - 1, r.was);
    perform public.fin_save_stock_value(o, r.loc, r.line, m1 - 1, r.now_);
  end loop;
  foreach d in array array[m0, m1] loop
    select s.net_pence into strict v_net from private.fin_sales s where s.location_id = a and s.figure = 'sales_food_drink' and s.month = d;
    perform public.fin_save_food_split(o, a, d, round(v_net * 0.68)::bigint, v_net - round(v_net * 0.68)::bigint);
  end loop;

  -- Money held for others
  for r in select * from (values (a, 'room_deposits', 1240000, 1385000, 1462500), (a, 'tips', 96400, 112250, 104800), (b, 'tips', 31000, 35500, 33200)) v(loc, kind, was, then_, now_) loop
    perform public.fin_save_held(o, r.loc, r.kind, m0 - 1, r.was);
    perform public.fin_save_held(o, r.loc, r.kind, m1 - 1, r.then_);
    if v_today > m1 then perform public.fin_save_held(o, r.loc, r.kind, v_today - 1, r.now_); end if;
  end loop;
  update public.spa_vouchers w set paid_pence = w.value_pence, paid_on = (w.issued_at at time zone 'Europe/London')::date, paid_by = 'card' where w.organisation_id = o and w.paid_pence is null and w.value_pence is not null;
  insert into public.spa_vouchers (organisation_id, location_id, code, kind, value_pence, expires_on, buyer_name, balance_pence, issued_at, paid_pence, paid_on, paid_by)
  select o, a, (select string_agg(substr('23456789ABCDEFGHJKMNPQRSTUVWXYZ', 1 + floor(random() * 31)::int, 1), '') from generate_series(1, 8) where v.n > 0),
    'value', v.pence, v.ends, v.buyer, v.pence, (v.sold + time '11:00') at time zone 'Europe/London', v.paid, v.sold, 'card'
  from (values (1, 10000, 10000, m0 - 48, (m0 - 48 + interval '1 year')::date, 'Helen Marsh'), (2, 15000, 15000, m0 + 9, (m0 + 9 + interval '1 year')::date, 'David Okoro'),
               (3, 7500, 7500, m0 + 17, (m0 + 17 + interval '1 year')::date, 'Grace Lin'), (4, 5000, 4500, (m0 + 14 - interval '6 months')::date, m0 + 14, 'Tom Avery')) v(n, pence, paid, sold, ends, buyer);
end;
$$;
revoke all on function private.demo_finance_days(uuid, uuid) from public, anon, authenticated;

-- The Brasserie's sales of this month are now those of the days so far. So are its bills and wages, or the month would look like a loss.
do $$
declare v_def text := pg_get_functiondef('private.demo_finance(uuid, uuid)'::regprocedure);
  v_old constant text := $q$[i] else 1 end)::bigint;
      perform public.fin_save_bill($q$;
  v_new constant text := $q$[i] else 1 end * case when n = 11 and r.p = 'b' then greatest(1, v_today - m1) / extract(day from m1 + interval '1 month - 1 day') else 1 end)::bigint;
      perform public.fin_save_bill($q$;
begin
  if (length(v_def) - length(replace(v_def, v_old, ''))) / length(v_old) <> 1 then raise exception 'demo_finance is not as expected'; end if;
  execute replace(v_def, v_old, v_new);
end $$;

create or replace function private.demo_checklist_departments(p_org uuid, p_a uuid)
returns void
language plpgsql security definer set search_path = '' as $$
declare v_login uuid;
begin
  perform private.demo_checklist_tags(p_org, p_a);
  update public.departments d set colour = 'pink' where d.organisation_id = p_org and d.name = 'Spa' and exists (select 1 from public.organisations g where g.id = p_org and g.is_demo);
  select d.login_user_id into v_login from private.showcase_demo d;
  begin
    perform private.demo_finance(p_org, v_login);
  exception when others then
    raise warning 'demo finance skipped: %', sqlerrm;
  end;
  begin
    perform private.demo_finance_days(p_org, v_login);
  exception when others then
    raise warning 'demo finance days skipped: %', sqlerrm;
  end;
end;
$$;
revoke all on function private.demo_checklist_departments(uuid, uuid) from public, anon, authenticated;
