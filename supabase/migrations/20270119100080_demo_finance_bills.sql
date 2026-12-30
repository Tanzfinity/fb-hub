-- Taventra Hub · Finance Part 4 in the example demo.
-- The builder also fills in: an order with its delivery and a bill that differs from it, a credit that is asked for, approval by amount,
-- and bills that wait for the owner, for the General Manager and for an answer.
-- Everything is made up. It is a step of its own: if it fails, it is left out with a warning and the rest of the demo stays as it is.
-- Nothing changes until the demo is rebuilt, and nobody who signs in can run any of it, as before.

create function private.demo_finance_bills(p_org uuid, p_login uuid)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  o constant uuid := p_org;
  a uuid; v_gm uuid; s_meat uuid; s_milk uuid; beef uuid; chicken uuid; lamb uuid; milk uuid; ord uuid; d uuid; v_bill uuid; r record;
  v_today constant date := private.org_today(p_org);
begin
  if not exists (select 1 from public.organisations g where g.id = o and g.is_demo) then raise exception 'Only for the demo'; end if;
  select l.id into strict a from public.locations l where l.organisation_id = o and l.name = 'Oakmere House';
  -- somebody else than the owner types the bills in, so that the owner approves
  select x.user_id into strict v_gm from public.memberships x join public.roles q on q.id = x.role_id
  where x.organisation_id = o and x.status = 'active' and q.key = 'general_manager' and x.user_id <> p_login order by x.created_at limit 1;
  perform set_config('request.jwt.claims', json_build_object('sub', p_login, 'role', 'authenticated', 'aal', 'aal2')::text, true);

  -- Approval from today: the General Manager up to £500. The photos of the demo's bills do not exist, so none is asked for.
  perform public.fin_save_bill_setup(o, jsonb_build_object('approve_from', v_today, 'needs_photo', false, 'limits', (
    select jsonb_agg(jsonb_build_object('role_id', q.id, 'allowed', q.key = 'general_manager', 'max_pence', case when q.key = 'general_manager' then 50000 end))
    from public.roles q where q.organisation_id = o and q.key in ('general_manager', 'department_manager')
      and exists (select 1 from public.role_permissions rp where rp.role_id = q.id and rp.permission_key = 'finance.approve_bills'))));

  s_meat := public.st_save_supplier(o, null, 'Marlow Butchers', null, '01632 960 731', 'orders@marlowbutchers.example', 'OAK-77', 'Order by noon for the next day', null);
  s_milk := public.st_save_supplier(o, null, 'Dale Dairy', null, '01632 960 264', 'hello@daledairy.example', null, 'Delivers daily before 8am', null);
  beef := public.st_save_item(o, null, a, 'Beef sirloin', 'food', 'kg', 'Walk-in fridge', s_meat, 'BS-10', 2400, 12, 4, 0);
  chicken := public.st_save_item(o, null, a, 'Chicken breast', 'food', 'kg', 'Walk-in fridge', s_meat, 'CB-5', 650, 20, 8, 0);
  lamb := public.st_save_item(o, null, a, 'Lamb shoulder', 'food', 'kg', 'Walk-in fridge', s_meat, 'LS-2', 1300, 8, 3, 0);
  milk := public.st_save_item(o, null, a, 'Whole milk', 'food', 'litre', 'Walk-in fridge', s_milk, 'WM-6', 100, 60, 20, 0);

  -- Stock takes a delivery up to seven days late, so all of this is of the last week.
  -- Two orders of meat that arrived 2 kg short, and one that is still to come
  for r in select * from (values (1, 6, '4790', 22, 20, 13.0), (2, 3, '4821', 20, 18, 13.8), (3, null, null, 15, null, null)) v(n, ago, ref, ordered, came, lamb_price) loop
    ord := public.st_save_order(o, a, s_meat, jsonb_build_array(jsonb_build_object('item_id', beef, 'quantity', '10'), jsonb_build_object('item_id', chicken, 'quantity', r.ordered::text), jsonb_build_object('item_id', lamb, 'quantity', '8')),
      case when r.n = 3 then v_today + 2 end, gen_random_uuid());
    continue when r.n = 3;
    update public.st_orders x set ordered_on = v_today - r.ago - 1 where x.id = ord;
    d := public.st_book_delivery(o, a, s_meat, r.ref, jsonb_build_array(jsonb_build_object('item_id', beef, 'quantity', 10), jsonb_build_object('item_id', chicken, 'quantity', r.came), jsonb_build_object('item_id', lamb, 'quantity', 8)),
      gen_random_uuid(), (v_today - r.ago + time '07:40') at time zone 'Europe/London', ord);
    perform set_config('request.jwt.claims', json_build_object('sub', v_gm, 'role', 'authenticated', 'aal', 'aal2')::text, true);
    v_bill := public.fin_save_bill(o, jsonb_build_object('location_id', a, 'supplier_name', 'Marlow Butchers', 'reference', r.ref, 'bill_date', v_today - r.ago, 'due_date', v_today - r.ago + 30, 'line', 'stock_food', 'area', 'food_drink',
      'net_pence', 24000 + r.ordered * 650 + round(r.lamb_price * 800)::int, 'vat_pence', 0, 'deliveries', jsonb_build_array(d)));
    perform public.fin_check_bill(o, v_bill, (select x.updated_at::text from private.fin_bills x where x.id = v_bill), jsonb_build_object('lines', (
      select jsonb_agg(jsonb_build_object('movement_id', q.id, 'quantity', case when q.item_id = chicken then r.ordered::text else q.quantity_change::text end,
        'unit_cost_exact', case when q.item_id = lamb then round(r.lamb_price * 100)::text else q.unit_cost_exact::text end)) from public.st_movements q where q.organisation_id = o and q.batch_id = d)));
    -- the credit of the first one is asked for instead of the 2 kg, so nothing is still to come, and the owner has approved it
    if r.n = 1 then
      update public.st_orders x set status = 'arrived', closed_at = now() where x.id = ord;
      perform public.fin_decide_line(o, v_bill, (select x.updated_at::text from private.fin_bills x where x.id = v_bill), c.line_id, 'short', 'credit', null, false) from private.fin_bill_checks(v_bill) c where c.short_pence > 0;
    end if;
    perform set_config('request.jwt.claims', json_build_object('sub', p_login, 'role', 'authenticated', 'aal', 'aal2')::text, true);
    if r.n = 1 then perform public.fin_decide_bill(o, v_bill, (select x.updated_at::text from private.fin_bills x where x.id = v_bill), 'approve'); end if;
  end loop;
  -- milk that has no bill yet
  for r in select * from (values (5, 60), (1, 45)) v(ago, litres) loop
    perform public.st_book_delivery(o, a, s_milk, null, jsonb_build_array(jsonb_build_object('item_id', milk, 'quantity', r.litres)), gen_random_uuid(), (v_today - r.ago + time '07:10') at time zone 'Europe/London');
  end loop;

  -- Bills without a delivery: over the General Manager's limit, one that the General Manager can approve, and one with a question
  for r in select * from (values (1, v_gm, 'City Power', '88120', 'energy', 'shared', 95000, 5, 5), (2, p_login, 'Northgate Linen', '611', 'laundry', 'rooms', 26000, 4, 9), (3, v_gm, 'Harbour Glass', '2207', 'other_shared', 'shared', 22000, 20, 1)) v(n, who, sup, ref, line, area, pence, ago, due) loop
    perform set_config('request.jwt.claims', json_build_object('sub', r.who, 'role', 'authenticated', 'aal', 'aal2')::text, true);
    v_bill := public.fin_save_bill(o, jsonb_build_object('location_id', a, 'supplier_name', r.sup, 'reference', r.ref, 'bill_date', v_today - r.ago, 'due_date', v_today + r.due, 'line', r.line, 'area', r.area, 'net_pence', r.pence, 'vat_pence', r.pence / 5));
  end loop;
  perform set_config('request.jwt.claims', json_build_object('sub', p_login, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  perform public.fin_decide_bill(o, v_bill, (select x.updated_at::text from private.fin_bills x where x.id = v_bill), 'send_back', 'Is this for the 40 glasses of the wedding, or did we order more?');
end;
$$;
revoke all on function private.demo_finance_bills(uuid, uuid) from public, anon, authenticated;

do $$
declare v_def text := pg_get_functiondef('private.demo_checklist_departments(uuid, uuid)'::regprocedure);
  v_old constant text := $q$    raise warning 'demo finance days skipped: %', sqlerrm;
  end;
$q$;
begin
  if (length(v_def) - length(replace(v_def, v_old, ''))) / length(v_old) <> 1 then raise exception 'demo_checklist_departments is not as expected'; end if;
  execute replace(v_def, v_old, v_old || $q$  begin
    perform private.demo_finance_bills(p_org, v_login);
  exception when others then
    raise warning 'demo finance bills skipped: %', sqlerrm;
  end;
$q$);
end $$;
