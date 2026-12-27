-- Taventra Hub · the Finance example, part 2: big purchases, what the business owns, payments and the cash flow of Fernhill Hotels.
-- LOCAL TEST ONLY, never live. Runs after seed-finance.sql, in the same way. The check at the end counts one week by hand:
-- docs/FINANCE_EXAMPLE_MONTH.md, "The week of 04/01/2027 in the bank".
\set ON_ERROR_STOP on
begin;
create function pg_temp.a(p_uid uuid) returns void language sql as $$ select set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated', 'aal', 'aal2')::text, true) $$;

-- Next year's budgets: this year's with 3% more, so that the 13 weeks of the cash flow have something to go by.
with made as (
  insert into private.fin_budgets (organisation_id, location_id, year_start, name, version, status, started_from, based_on, author, authors, approved_by, approved_at)
  select b.organisation_id, b.location_id, (b.year_start + interval '1 year')::date, replace(b.name, '2026', '2027'), 1, 'approved', b.started_from, b.id, b.author, b.authors, b.approved_by, b.approved_at
    from private.fin_budgets b join public.organisations o on o.id = b.organisation_id and o.slug = 'fernhill'
   where b.status = 'approved'
     and not exists (select 1 from private.fin_budgets nb where nb.based_on = b.id)
  returning id, based_on)
insert into private.fin_budget_lines (budget_id, month, area, line, how, amount_pence, pay)
select made.id, (l.month + interval '1 year')::date, l.area, l.line, 'typed', round(l.amount_pence * 1.03), l.pay
  from made join private.fin_budget_lines l on l.budget_id = made.based_on;

-- Purchases at every stage, and what the business owns
do $$
declare
 org uuid := (select id from public.organisations where slug = 'fernhill');
 h uuid := (select id from public.locations where organisation_id = org and name = 'Fernhill House');
 k uuid := (select id from public.locations where organisation_id = org and name = 'Fernhill Kitchen');
 u uuid := (select id from auth.users where email = 'owner@fernhill.test');
 g uuid := (select id from auth.users where email = 'manager@fernhill.test');
 bh uuid; bk uuid; p uuid; o uuid; b uuid; r int; i record;
begin
 select id into bh from private.fin_budgets where location_id=h and year_start='2026-01-01'; select id into bk from private.fin_budgets where location_id=k and year_start='2026-01-01';
 delete from private.fin_budget_capital where budget_id in (bh,bk);
 insert into private.fin_budget_capital(budget_id,name,month,area,amount_pence) values
  (bh,'Twelve bedrooms refreshed','2026-03-01','rooms',9600000),(bh,'New boilers','2026-09-01','shared',4200000),(bh,'Lift controller','2026-12-01','shared',1850000),
  (bk,'Combi oven for the main kitchen','2026-10-01','food_drink',1450000),(bk,'Terrace furniture','2026-12-01','food_drink',900000);
 perform pg_temp.a(u);
 perform public.fin_save_settings(org,'{"payments_from":"2026-11-01","assets_from":"2026-01-01","capex_min_pence":50000}');
 -- 1 combi oven: ordered, over
 p:=public.fin_save_purchase(org,jsonb_build_object('location_id',k,'name','Combi oven for the main kitchen','area','food_drink','kind','growth','reason',E'The old oven fails twice a week and we turn away two functions a month.','planned_month','2026-12-01','needed_by','2027-01-20','cost_pence',1520000,'contingency_pence',80000,'yearly_benefit_pence',400000,'benefit_how','Two more functions a month at £167 gross profit each','today_pence',0,'life_months',96,'look_back_by',u,
  'budget_item_id',(select id from private.fin_budget_capital where budget_id=bk and name like 'Combi%'),'repair_choice_reason','A whole new item, not a like-for-like repair','repair_answers','{"lasting":true,"whole":true,"better":true,"back":false,"half":true}'::jsonb,
  'quotes','[{"supplier_name":"Northgate Catering","net_pence":1520000,"note":"Fitted, two-year warranty","chosen":true},{"supplier_name":"Kitchen Supply Co","net_pence":1610000,"chosen":false}]'::jsonb));
 perform public.fin_move_purchase(org,p,'asked',null,(select revision from private.fin_purchases where id=p));
 perform pg_temp.a(g);
 begin perform public.fin_move_purchase(org,p,'approved',null,(select revision from private.fin_purchases where id=p),true); exception when others then perform pg_temp.a(u); perform public.fin_move_purchase(org,p,'approved',null,(select revision from private.fin_purchases where id=p),true); end;
 perform pg_temp.a(u);
 perform public.fin_save_order(org,p,jsonb_build_object('supplier_name','Northgate Catering','net_pence',1520000,'vat_pence',304000,'ordered_on','2026-12-10','pay_on','2027-01-31','seen',(select revision from private.fin_purchases where id=p)));
 b:=public.fin_save_bill(org,jsonb_build_object('location_id',k,'supplier_name','Northgate Catering','reference','NC-2210','bill_date','2026-12-12','net_pence',500000,'vat_pence',100000,'area','shared','line','repairs','is_capital',true));
 select id into o from private.fin_purchase_orders where purchase_id=p;
 perform public.fin_link_bill(org,b,p,o);
 -- 2 boilers asked
 p:=public.fin_save_purchase(org,jsonb_build_object('location_id',h,'name','New boilers','area','shared','kind','upkeep','reason','Both boilers are 22 years old.','planned_month','2026-12-01','cost_pence',4650000,'repair_choice_reason','A whole new item, not a like-for-like repair','repair_answers','{"lasting":true,"whole":true,"better":false,"back":true,"half":true}'::jsonb,'contingency_pence',0,'budget_item_id',(select id from private.fin_budget_capital where budget_id=bh and name like 'New b%')));
 perform public.fin_move_purchase(org,p,'asked',null,(select revision from private.fin_purchases where id=p));
 -- 3 not in budget asked by manager
 perform pg_temp.a(g);
 begin
 p:=public.fin_save_purchase(org,jsonb_build_object('location_id',k,'name','Card machines for the terrace','area','food_drink','kind','growth','reason','Guests wait to pay.','planned_month','2026-12-01','cost_pence',240000,'repair_choice_reason','A whole new item, not a like-for-like repair','repair_answers','{"lasting":true,"whole":true,"better":true,"back":false,"half":false}'::jsonb,'yearly_benefit_pence',90000,'benefit_how','Faster table turns','life_months',60));
 perform public.fin_move_purchase(org,p,'asked',null,(select revision from private.fin_purchases where id=p));
 exception when others then raise notice 'manager: %',sqlerrm; end;
 perform pg_temp.a(u);
 p:=public.fin_save_purchase(org,jsonb_build_object('location_id',h,'name','Gym equipment','area','shared','kind','growth','planned_month','2026-12-01','cost_pence',1800000));
 p:=public.fin_save_purchase(org,jsonb_build_object('location_id',h,'name','Fire doors on the second floor','area','shared','kind','safety','reason','The fire risk assessment asks for them.','planned_month','2026-12-01','cost_pence',620000,'repair_choice_reason','A whole new item, not a like-for-like repair','repair_answers','{"lasting":true,"whole":true,"better":true,"back":false,"half":true}'::jsonb,'contingency_pence',30000));
 perform public.fin_move_purchase(org,p,'asked',null,(select revision from private.fin_purchases where id=p));
 perform public.fin_move_purchase(org,p,'approved',null,(select revision from private.fin_purchases where id=p),true);
 perform public.fin_move_purchase(org,p,'in_use',null,(select revision from private.fin_purchases where id=p),false,'2026-12-15');
 for i in select * from (values ('Bedroom furniture, floors 1 and 2',h,'rooms','2023-04-01',9600000,120),('Walk-in fridge',k,'food_drink','2021-06-15',840000,120),('Lift',h,'shared','2012-02-01',4800000,240),('Coffee machine',k,'food_drink','2025-03-10',620000,60),('Booking software',h,'rooms','2024-01-05',450000,36),('Dishwasher',k,'food_drink','2015-05-01',380000,84)) t(n,l,a,d,c,m) loop
  perform public.fin_save_asset(org,jsonb_build_object('location_id',i.l,'name',i.n,'area',i.a,'bought_on',i.d,'in_use_from',i.d,'cost_pence',i.c,'life_months',i.m,'intangible',i.n like '%software'));
 end loop;
end $$;

-- The bank: £84,000 at the end of 03/01/2027, the VAT and pay of the business, and a loan
do $$
declare
  org uuid := (select id from public.organisations where slug = 'fernhill');
  u uuid := (select id from auth.users where email = 'owner@fernhill.test');
  c uuid; a uuid;
begin
  perform pg_temp.a(u);
  select id into c from private.fin_companies where organisation_id = org and archived_at is null order by created_at limit 1;
  perform public.fin_save_cash_settings(org, c, '{"lowest_pence": 6000000, "card_days": 2, "supplier_days": 30, "pay_every": "month", "pay_day": 28, "hmrc_share_bp": 2400, "vat_scheme": "standard", "vat_every": 3,
    "vat_quarter": 3, "vat_paid_by": "direct_debit", "sales_from": "budget", "sales_vat_bp": {"sales_rooms": 2000, "sales_food_drink": 2000, "sales_events": 2000}, "tips_owed_pence": 64000, "tips_on": "2026-12-27"}');
  a := public.fin_save_bank_account(org, c, null, 'Main account', 0);
  perform public.fin_save_balances(org, c, least('2026-12-27', private.org_today(org)), jsonb_build_array(jsonb_build_object('account_id', a, 'amount_pence', 8400000)), true);
  perform public.fin_save_cash_plan(org, c, '{"name": "Bank loan", "kind": "loan", "money_in": false, "amount_pence": 240000, "repeats": "month", "first_on": "2027-01-05"}');
end $$;
commit;

-- The check of the week by hand: as if today were 04/01/2027, with £84,000 at the end of the day before and everything that was due before it in that
-- balance. Rolled back, so nothing of it stays.
begin;
create or replace function private.org_today(org uuid) returns date language sql stable security definer set search_path = '' as $$ select date '2027-01-04' $$;
do $week$
declare
  o uuid := (select id from public.organisations where slug = 'fernhill');
  c uuid := (select id from private.fin_companies where organisation_id = (select id from public.organisations where slug = 'fernhill') and archived_at is null order by created_at limit 1);
  j jsonb; x jsonb; v_in bigint; v_out bigint; v_end bigint;
begin
  insert into private.fin_bank_balances (account_id, on_day, amount_pence, has_day) select a.id, '2027-01-03', 8400000, true from private.fin_bank_accounts a where a.company_id = c;
  perform pg_temp.a((select id from auth.users where email = 'owner@fernhill.test'));
  for x in select y from jsonb_array_elements(public.fin_cash_flow(o, c) -> 'moves') y where y ->> 'state' = 'ask' loop
    perform public.fin_tick_cash(o, c, x ->> 'item_key', (x ->> 'due_on')::date, true);
  end loop;
  j := public.fin_cash_flow(o, c);
  select coalesce(sum((y ->> 'pence')::bigint) filter (where (y ->> 'pence')::bigint > 0), 0), coalesce(-sum((y ->> 'pence')::bigint) filter (where (y ->> 'pence')::bigint < 0), 0) into v_in, v_out
  from jsonb_array_elements(j -> 'moves') y where y ->> 'state' <> 'left' and (y ->> 'on_day')::date <= '2027-01-10';
  v_end := (j #>> '{balance,pence}')::bigint + v_in - v_out;
  if (v_in, v_out, v_end) is distinct from (5361869::bigint, 4106665::bigint, 9655204::bigint) then raise exception 'finance example: the week of 04/01/2027 is % in, % out and % at its end', v_in, v_out, v_end; end if;
end;
$week$;
rollback;
select 'finance example: the week of 04/01/2027 in the bank is the same as the sheet to the penny';
