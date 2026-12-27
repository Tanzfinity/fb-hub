-- Taventra Hub · Finance Part 2 (4/9): big purchases (CAPEX), from the request to the last bill (27/12/2026).
-- Plan: docs/superpowers/plans/2026-12-27-finance-part-2-capex-cash.md, task 3.
--
--  * A purchase is asked for, approved, ordered, put to use and closed. private.fin_purchase_may() lists every move. It can be changed while it is a
--    draft only, and every move and change carries the revision that the person was shown.
--  * Nobody approves their own. Whoever made, changed or sent it is in authors; the one exception is a business where nobody else can approve there:
--    then the person confirms, and approved_alone says so. The same holds for more money (more_*), asked for after the approval.
--  * Approval fixes approved_pence: the cost and what was set aside for surprises. Orders and bills together can't go over it; a bill that does is a
--    fact and is linked all the same.
--  * Where the money stands (private.fin_purchase_cost): bills + orders not billed yet + what is still needed = expected final cost. Still needed is
--    the cost less the other two, never below £0. A person can type another amount: kept as the total they expect (expected_pence), so that the next
--    order comes out of it and is not counted twice. It is £0 once the item is in use.
--  * A bill linked to a purchase is CAPEX (is_capital), so it is never in the profit. private.fin_guard_purchase_bill() keeps it so, whatever changes
--    the bill. Taking it off the purchase leaves it CAPEX: a person decides that on the bill.
--  * Figures are without VAT. paid is the part of the payments that is not VAT; null when the business does not record payments.
--  * fin_purchase_steps is the history: never changed or deleted.
-- Taventra never says whether something is CAPEX for tax: the answers and the person's reason are kept for the accountant.
-- Tests: supabase/tests/fin_purchases_test.sql, src/modules/finance/purchases.test.ts.

-- The most VAT that an amount can have: 20%, and £1 for the rounding of its lines.
create function private.fin_most_vat(p_net bigint)
returns bigint
language sql immutable set search_path = '' as $$ select ceil(p_net * 0.2)::bigint + 100 $$;

create table private.fin_purchases (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  location_id uuid,                       -- null = the whole business
  company_id uuid,
  name text not null check (char_length(btrim(name)) between 2 and 120),
  area text not null default 'shared' check (area in ('rooms', 'food_drink', 'events', 'spa', 'other', 'shared')),
  reason text check (char_length(btrim(reason)) between 2 and 1000),
  kind text not null check (kind in ('safety', 'upkeep', 'saving', 'growth')),
  stage text not null default 'draft' check (stage in ('draft', 'asked', 'approved', 'refused', 'ordered', 'in_use', 'closed', 'cancelled')),
  planned_month date not null check (extract(day from planned_month) = 1),   -- the year of the budget that it belongs to
  needed_by date,
  cost_pence bigint not null check (cost_pence between 1 and 100000000000),
  vat_pence bigint,
  contingency_pence bigint not null default 0 check (contingency_pence between 0 and 100000000000),
  yearly_benefit_pence bigint check (yearly_benefit_pence between 1 and 100000000000),
  benefit_how text check (char_length(btrim(benefit_how)) between 2 and 500),
  today_pence bigint check (today_pence between 0 and 100000000000),         -- the figure that it should change, as it is a year now
  life_months integer check (life_months between 1 and 600),
  budget_item_id uuid references private.fin_budget_capital (id) on delete set null,
  repair_answers jsonb check (jsonb_typeof(repair_answers) = 'object' and char_length(repair_answers::text) <= 500),
  repair_choice_reason text check (char_length(btrim(repair_choice_reason)) between 2 and 500),
  look_back_by uuid references public.profiles (id) on delete set null,
  approved_pence bigint,
  approved_by uuid references public.profiles (id) on delete set null,
  approved_at timestamptz,
  approved_alone boolean not null default false,
  more_pence bigint check (more_pence between 1 and 100000000000),
  more_reason text check (char_length(btrim(more_reason)) between 2 and 500),
  more_by uuid references public.profiles (id) on delete set null,
  expected_pence bigint check (expected_pence between 0 and 1000000000000),  -- typed: the total that somebody expects
  expected_by uuid references public.profiles (id) on delete set null,
  expected_at timestamptz,
  in_use_from date,
  asked_by uuid references public.profiles (id) on delete set null,
  asked_at timestamptz,
  authors uuid[] not null default '{}',
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  revision bigint not null default 1,
  constraint fin_purchases_more_check check ((more_pence is null) = (more_reason is null)),
  constraint fin_purchases_approved_check check (stage not in ('approved', 'ordered', 'in_use', 'closed') or approved_pence is not null),
  foreign key (location_id, organisation_id) references public.locations (id, organisation_id),
  foreign key (company_id, organisation_id) references private.fin_companies (id, organisation_id)
);
create index fin_purchases_org_idx on private.fin_purchases (organisation_id, planned_month);
create index fin_purchases_location_idx on private.fin_purchases (location_id, organisation_id);
create index fin_purchases_company_idx on private.fin_purchases (company_id, organisation_id);
create index fin_purchases_budget_item_idx on private.fin_purchases (budget_item_id);
create index fin_purchases_look_back_by_idx on private.fin_purchases (look_back_by);
create index fin_purchases_approved_by_idx on private.fin_purchases (approved_by);
create index fin_purchases_more_by_idx on private.fin_purchases (more_by);
create index fin_purchases_expected_by_idx on private.fin_purchases (expected_by);
create index fin_purchases_asked_by_idx on private.fin_purchases (asked_by);
create index fin_purchases_created_by_idx on private.fin_purchases (created_by);

create table private.fin_purchase_quotes (
  id uuid primary key default gen_random_uuid(),
  purchase_id uuid not null references private.fin_purchases (id) on delete cascade,
  position integer not null check (position between 1 and 10),
  supplier_name text not null check (char_length(btrim(supplier_name)) between 2 and 120),
  net_pence bigint not null check (net_pence between 1 and 100000000000),
  note text check (char_length(btrim(note)) between 1 and 300),
  chosen boolean not null default false,
  constraint fin_purchase_quotes_place unique (purchase_id, position)
);
create unique index fin_purchase_quotes_one_chosen on private.fin_purchase_quotes (purchase_id) where chosen;

create table private.fin_purchase_orders (
  id uuid primary key default gen_random_uuid(),
  purchase_id uuid not null references private.fin_purchases (id) on delete cascade,
  supplier_name text not null check (char_length(btrim(supplier_name)) between 2 and 120),
  net_pence bigint not null check (net_pence between 1 and 100000000000),
  vat_pence bigint not null default 0 check (vat_pence between 0 and private.fin_most_vat(net_pence)),
  ordered_on date not null,
  pay_on date,                            -- when it is expected to be paid: for the cash flow, until the bill is in
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  ended_at timestamptz,                   -- nothing more will be billed on it
  ended_how text check (ended_how in ('finished', 'cancelled')),
  constraint fin_purchase_orders_ended_check check ((ended_at is null) = (ended_how is null)),
  constraint fin_purchase_orders_place unique (id, purchase_id)
);
create index fin_purchase_orders_purchase_idx on private.fin_purchase_orders (purchase_id);
create index fin_purchase_orders_created_by_idx on private.fin_purchase_orders (created_by);

create table private.fin_purchase_steps (
  id uuid primary key default gen_random_uuid(),
  purchase_id uuid not null references private.fin_purchases (id) on delete cascade,
  step text not null check (step in ('created', 'asked', 'draft', 'approved', 'refused', 'order_added', 'order_finished', 'order_cancelled', 'more_asked', 'more_approved', 'more_refused',
                                     'still_needed', 'bill_linked', 'bill_unlinked', 'in_use', 'closed', 'reopened', 'cancelled', 'review')),
  by_person uuid references public.profiles (id) on delete set null,
  at timestamptz not null default clock_timestamp(),
  reason text,
  amount_pence bigint
);
create index fin_purchase_steps_purchase_idx on private.fin_purchase_steps (purchase_id, at);
create index fin_purchase_steps_by_person_idx on private.fin_purchase_steps (by_person);

create table private.fin_purchase_reviews (
  id uuid primary key default gen_random_uuid(),
  purchase_id uuid not null references private.fin_purchases (id) on delete cascade,
  months integer not null check (months in (6, 12)),
  benefit_pence bigint not null check (benefit_pence between -100000000000 and 100000000000),   -- since it was put to use
  note text check (char_length(btrim(note)) between 1 and 500),
  by_person uuid references public.profiles (id) on delete set null,
  at timestamptz not null default now(),
  constraint fin_purchase_reviews_once unique (purchase_id, months)
);
create index fin_purchase_reviews_by_person_idx on private.fin_purchase_reviews (by_person);

alter table private.fin_bills
  add column purchase_id uuid references private.fin_purchases (id) on delete set null,
  add column order_id uuid,
  add constraint fin_bills_order_fkey foreign key (order_id, purchase_id) references private.fin_purchase_orders (id, purchase_id) on delete set null,
  add constraint fin_bills_order_check check (order_id is null or purchase_id is not null);
create index fin_bills_purchase_idx on private.fin_bills (purchase_id);
create index fin_bills_order_idx on private.fin_bills (order_id, purchase_id);

alter table private.fin_purchases enable row level security;
alter table private.fin_purchase_quotes enable row level security;
alter table private.fin_purchase_orders enable row level security;
alter table private.fin_purchase_steps enable row level security;
alter table private.fin_purchase_reviews enable row level security;
revoke all on private.fin_purchases, private.fin_purchase_quotes, private.fin_purchase_orders, private.fin_purchase_steps, private.fin_purchase_reviews from public, anon, authenticated;

-- The history stays as it was written. It goes only with its purchase, and a person who is deleted leaves an empty name.
create function private.fin_guard_purchase_steps()
returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and new.by_person is null
     and (new.id, new.purchase_id, new.step, new.at, new.reason, new.amount_pence) is not distinct from (old.id, old.purchase_id, old.step, old.at, old.reason, old.amount_pence) then
    return new;
  end if;
  if tg_op = 'DELETE' and not exists (select 1 from private.fin_purchases p where p.id = old.purchase_id) then return old; end if;
  raise exception 'The history of a purchase can''t be changed.' using errcode = '22023';
end;
$$;
create trigger fin_purchase_steps_guard before update or delete on private.fin_purchase_steps for each row execute function private.fin_guard_purchase_steps();

create function private.fin_guard_purchase_bill()
returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.purchase_id is not null and (not new.is_capital
     or not exists (select 1 from private.fin_purchases p where p.id = new.purchase_id and p.organisation_id = new.organisation_id and p.location_id is not distinct from new.location_id)) then
    raise exception 'This bill belongs to a big purchase, so it stays CAPEX and at the same property. Take it off the purchase first.' using errcode = '22023';
  end if;
  if private.fin_line_figure(new.line) is not distinct from 'wages' or exists (select 1 from private.fin_lines l where l.key = new.line and l.section = 'below') then
    raise exception 'Wages, depreciation, interest and tax are not part of a purchase. Take the bill off the purchase first.' using errcode = '22023';
  end if;
  return new;
end;
$$;
create trigger fin_bills_purchase before insert or update on private.fin_bills for each row when (new.purchase_id is not null) execute function private.fin_guard_purchase_bill();

create function private.fin_purchase_may(p_from text, p_to text)
returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(p_from || '>' || p_to = any (array['draft>asked', 'draft>cancelled', 'asked>approved', 'asked>refused', 'asked>draft', 'asked>cancelled', 'refused>draft', 'refused>cancelled',
    'approved>in_use', 'approved>cancelled', 'ordered>in_use', 'ordered>cancelled', 'in_use>closed', 'closed>in_use']), false);
$$;

create function private.fin_purchase_can(p private.fin_purchases, p_perm text)
returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(p.id is not null and private.fin_can(p.organisation_id, p_perm)
    and case when p.location_id is null then private.fin_whole_business(p.organisation_id) else p.location_id in (select private.fin_locations(p.organisation_id)) end, false);
$$;

-- People other than p_not who may approve big purchases for this place. The same rule as for budgets.
create function private.fin_purchase_approvers(p private.fin_purchases, p_not uuid[])
returns setof uuid
language sql stable security definer set search_path = '' as $$
  select m.user_id from public.memberships m
  where m.organisation_id = p.organisation_id and m.status = 'active' and m.user_id <> all (array_remove(p_not, null))
    and exists (select 1 from public.role_permissions rp where rp.role_id = m.role_id and rp.permission_key = 'finance.approve_capex')
    and (exists (select 1 from public.role_permissions rp where rp.role_id = m.role_id and rp.permission_key = 'locations.access_all')
         or not exists (
           select 1 from public.locations l
           where l.organisation_id = p.organisation_id and (l.id = p.location_id or (p.location_id is null and l.archived_at is null))
             and not exists (select 1 from public.employee_assignments a where a.membership_id = m.id and a.location_id = l.id
                             and (a.department_id is null or exists (select 1 from public.role_permissions rp where rp.role_id = m.role_id and rp.permission_key = 'departments.access_all')))));
$$;

-- Which of these people may still open it: only they are told about it. Somebody who left, or works somewhere else now, isn't.
create function private.fin_purchase_told(p private.fin_purchases, p_people uuid[])
returns setof uuid
language sql stable security definer set search_path = '' as $$
  select m.user_id from public.memberships m
  where m.organisation_id = p.organisation_id and m.status = 'active' and m.user_id = any (p_people)
    and exists (select 1 from public.role_permissions rp where rp.role_id = m.role_id and rp.permission_key in ('finance.capex', 'finance.approve_capex'))
    and (exists (select 1 from public.role_permissions rp where rp.role_id = m.role_id and rp.permission_key = 'locations.access_all')
         or not exists (
           select 1 from public.locations l
           where l.organisation_id = p.organisation_id and (l.id = p.location_id or (p.location_id is null and l.archived_at is null))
             and not exists (select 1 from public.employee_assignments a where a.membership_id = m.id and a.location_id = l.id
                             and (a.department_id is null or exists (select 1 from public.role_permissions rp where rp.role_id = m.role_id and rp.permission_key = 'departments.access_all')))));
$$;

-- The purchase, locked for a change, or the same refusal whether it is somebody else's or does not exist. p_seen: the revision the person was shown;
-- p_check false where an old page can do no harm.
create function private.require_purchase(p_org uuid, p_id uuid, p_perm text, p_seen bigint, p_check boolean default true)
returns private.fin_purchases
language plpgsql security definer set search_path = '' as $$
declare p private.fin_purchases;
begin
  if not coalesce(private.fin_can(p_org, 'finance.capex') or private.fin_can(p_org, 'finance.approve_capex'), false) then
    raise exception 'You do not have permission to do that.' using errcode = '42501';
  end if;
  perform private.fin_lock(p_org);
  select * into p from private.fin_purchases x where x.id = p_id and x.organisation_id = p_org for update;
  if not (private.fin_purchase_can(p, 'finance.capex') or private.fin_purchase_can(p, 'finance.approve_capex')) then
    raise exception 'That purchase was not found.' using errcode = '22023';
  end if;
  if not private.fin_purchase_can(p, p_perm) then raise exception 'You do not have permission to do that.' using errcode = '42501'; end if;
  if p_check and p_seen is distinct from p.revision then
    raise exception 'Somebody else has changed this since you opened it. Load the page again to see it.' using errcode = '22023';
  end if;
  return p;
end;
$$;

create function private.fin_purchase_step(p_id uuid, p_step text, p_reason text, p_pence bigint)
returns void
language sql security definer set search_path = '' as $$
  insert into private.fin_purchase_steps (purchase_id, step, by_person, reason, amount_pence) values (p_id, p_step, (select auth.uid()), nullif(btrim(p_reason), ''), p_pence);
$$;

-- All without VAT. paid: null when payments are not recorded. In use with an order or a bill: nothing more is needed; with neither, the bill is still to come.
-- What is still to be billed of each open order. A bill of the purchase from the order's supplier that nobody put on an order is taken off too, the oldest
-- order first, unless it is older than the order. A credit note puts nothing back on order.
create function private.fin_order_left(p_purchase uuid)
returns table (order_id uuid, net bigint)
language sql stable security definer set search_path = '' as $$
  with o as (
    select x.id, lower(btrim(x.supplier_name)) as supplier, x.ordered_on,
      greatest(0, x.net_pence - coalesce((select sum(b.net_pence) from private.fin_bills b where b.order_id = x.id and b.voided_at is null and not b.is_credit), 0)) as net
    from private.fin_purchase_orders x where x.purchase_id = p_purchase and x.ended_at is null),
  -- all: the orders up to this one; most: what the bills can take off them, when a later order takes only later bills
  q as (
    select o.*, sum(o.net) over w as every, min(o.before + (select coalesce(sum(b.net_pence), 0) from private.fin_bills b
        where b.purchase_id = p_purchase and b.order_id is null and b.voided_at is null and not b.is_credit and lower(btrim(b.supplier_name)) = o.supplier and b.bill_date >= o.ordered_on)) over w as most
    from (select x.*, sum(x.net) over (partition by x.supplier order by x.ordered_on, x.id) - x.net as before from o x) o
    window w as (partition by o.supplier order by o.ordered_on, o.id)),
  t as (select q.*, least(q.every, q.most) as taken from q)
  select t.id, (t.net - t.taken + coalesce(lag(t.taken) over (partition by t.supplier order by t.ordered_on, t.id), 0))::bigint from t;
$$;

create function private.fin_purchase_cost(p private.fin_purchases)
returns table (billed bigint, on_order bigint, still_needed bigint, expected bigint, paid bigint)
language sql stable security definer set search_path = '' as $$
  with s as (select (private.fin_settings_of(p.organisation_id)).payments_from as pay_from, private.org_today(p.organisation_id) as today),
  bills as (
    select b.order_id, case when b.is_credit then -1 else 1 end * b.net_pence as net,
      case when b.is_credit then -1 else 1 end * case when q.state = 'before' then b.net_pence else round(q.paid::numeric * b.net_pence / (b.net_pence + b.vat_pence))::bigint end as paid
    from private.fin_bills b cross join s cross join lateral private.fin_bill_state(b, s.pay_from, s.today) q
    where b.purchase_id = p.id and b.voided_at is null
  ),
  t as (
    select coalesce((select sum(b.net) from bills b), 0)::bigint as billed,
      -- what was billed before anything came off: money back makes a purchase cheaper, it doesn't have to be spent again. A bill that was taken back in full does
      coalesce((select case when sum(b.net) > 0 then sum(b.net) filter (where b.net > 0) end from bills b), 0)::bigint as gross,
      coalesce((select sum(q.net) from private.fin_order_left(p.id) q), 0)::bigint as on_order,
      case when s.pay_from is not null then coalesce((select sum(b.paid) from bills b), 0)::bigint end as paid
    from s
  )
  select t.billed, t.on_order, n.needed, t.billed + t.on_order + n.needed, t.paid
  from t cross join lateral (select case when p.stage in ('closed', 'cancelled') or (p.stage = 'in_use' and t.billed + t.on_order <> 0) then 0
                                         else greatest(0, coalesce(p.expected_pence, p.cost_pence) - t.gross - t.on_order) end::bigint as needed) n;
$$;

-- p: id and seen (to change one), the fields below, quotes [{supplier_name, net_pence, note, chosen}].
create function public.fin_save_purchase(p_org uuid, p jsonb)
returns uuid
language plpgsql security definer set search_path = '' set lock_timeout = '5s' as $$
declare
  o private.fin_purchases;
  n private.fin_purchases;
  v_me constant uuid := (select auth.uid());
  v_item record;
  v_keys constant text[] := array['id', 'seen', 'location_id', 'company_id', 'name', 'area', 'reason', 'kind', 'planned_month', 'needed_by', 'cost_pence', 'vat_pence', 'contingency_pence',
    'yearly_benefit_pence', 'benefit_how', 'today_pence', 'life_months', 'budget_item_id', 'repair_answers', 'repair_choice_reason', 'look_back_by', 'quotes'];
begin
  if not coalesce(private.fin_can(p_org, 'finance.capex'), false) then
    raise exception 'You do not have permission to do that.' using errcode = '42501';
  end if;
  if jsonb_typeof(p) is distinct from 'object' or exists (select 1 from jsonb_object_keys(p) k where k <> all (v_keys))
     or (p ? 'quotes' and (jsonb_typeof(p -> 'quotes') <> 'array' or jsonb_array_length(p -> 'quotes') > 10)) then
    raise exception 'This purchase is not valid.' using errcode = '22023';
  end if;
  if nullif(p ->> 'id', '') is not null then
    o := private.require_purchase(p_org, (p ->> 'id')::uuid, 'finance.capex', (p ->> 'seen')::bigint);
    if o.stage <> 'draft' then raise exception 'Take the purchase back first. It can be changed only before it is sent for approval.' using errcode = '22023'; end if;
  end if;
  n := jsonb_populate_record(null::private.fin_purchases, p - 'id' - 'seen' - 'quotes' - 'repair_answers');
  n.repair_answers := nullif(p -> 'repair_answers', 'null'::jsonb);
  perform private.require_finance(p_org, 'finance.capex', n.location_id);
  perform private.fin_check_day(d) from unnest(array[n.planned_month, n.needed_by]) d;
  n.planned_month := date_trunc('month', n.planned_month)::date;
  perform private.fin_check_ahead(p_org, n.planned_month), private.fin_check_closed(p_org, n.location_id, n.planned_month);
  perform private.fin_lock(p_org);
  perform private.fin_ensure_company(p_org);
  if n.vat_pence is not null and (n.vat_pence < 0 or n.vat_pence > private.fin_most_vat(n.cost_pence)) then raise exception 'VAT can''t be more than 20%% of the cost.' using errcode = '22023'; end if;
  if n.company_id <> private.fin_company_of(p_org, n.location_id) then raise exception 'This property belongs to another company.' using errcode = '22023'; end if;
  n.company_id := coalesce(n.company_id, private.fin_company_of(p_org, n.location_id));
  if n.budget_item_id is not null then
    select b.location_id into v_item from private.fin_budget_capital c join private.fin_budgets b on b.id = c.budget_id
    where c.id = n.budget_item_id and b.organisation_id = p_org and b.status in ('approved', 'replaced') and (b.location_id is null or b.location_id = n.location_id);
    if not found then raise exception 'That line is not in an approved budget for this property.' using errcode = '22023'; end if;
  end if;
  if n.look_back_by is not null and not exists (select 1 from public.memberships m where m.organisation_id = p_org and m.user_id = n.look_back_by and m.status = 'active') then
    raise exception 'Choose somebody who works here to look back at it.' using errcode = '22023';
  end if;
  if o.id is null then
    insert into private.fin_purchases (organisation_id, location_id, company_id, name, area, reason, kind, planned_month, needed_by, cost_pence, vat_pence, contingency_pence, yearly_benefit_pence,
      benefit_how, today_pence, life_months, budget_item_id, repair_answers, repair_choice_reason, look_back_by, authors, created_by)
    values (p_org, n.location_id, n.company_id, btrim(n.name), coalesce(n.area, 'shared'), nullif(btrim(n.reason), ''), n.kind, n.planned_month, n.needed_by, n.cost_pence, n.vat_pence,
      coalesce(n.contingency_pence, 0), n.yearly_benefit_pence, nullif(btrim(n.benefit_how), ''), n.today_pence, n.life_months, n.budget_item_id, n.repair_answers, nullif(btrim(n.repair_choice_reason), ''),
      n.look_back_by, array[v_me], v_me)
    returning id into n.id;
    perform private.fin_purchase_step(n.id, 'created', null, null);
  else
    n.id := o.id;
    update private.fin_purchases x set location_id = n.location_id, company_id = n.company_id, name = btrim(n.name), area = coalesce(n.area, 'shared'), reason = nullif(btrim(n.reason), ''), kind = n.kind,
      planned_month = n.planned_month, needed_by = n.needed_by, cost_pence = n.cost_pence, vat_pence = n.vat_pence, contingency_pence = coalesce(n.contingency_pence, 0),
      yearly_benefit_pence = n.yearly_benefit_pence, benefit_how = nullif(btrim(n.benefit_how), ''), today_pence = n.today_pence, life_months = n.life_months, budget_item_id = n.budget_item_id,
      repair_answers = n.repair_answers, repair_choice_reason = nullif(btrim(n.repair_choice_reason), ''), look_back_by = n.look_back_by,
      authors = case when v_me = any (x.authors) then x.authors else x.authors || v_me end, revision = x.revision + 1
    where x.id = o.id;
  end if;
  if p ? 'quotes' then
    delete from private.fin_purchase_quotes q where q.purchase_id = n.id;
    insert into private.fin_purchase_quotes (purchase_id, position, supplier_name, net_pence, note, chosen)
    select n.id, q.ord, btrim(q.v ->> 'supplier_name'), (q.v ->> 'net_pence')::bigint, nullif(btrim(q.v ->> 'note'), ''), coalesce((q.v ->> 'chosen')::boolean, false)
    from jsonb_array_elements(p -> 'quotes') with ordinality q(v, ord);
  end if;
  perform private.fin_audit(p_org, case when o.id is null then 'insert' else 'update' end, 'fin_purchases', n.id, array(select k from jsonb_object_keys(p) k where k not in ('id', 'seen') order by k));
  return n.id;
exception
  when check_violation or not_null_violation or foreign_key_violation or unique_violation or data_exception then
    if sqlstate = '22023' then raise; end if;
    raise exception 'Check the purchase: a name, what it is for, the month, a cost above £0, and for each quote a supplier and an amount. Only one quote can be chosen.' using errcode = '22023';
end;
$$;

create function public.fin_move_purchase(p_org uuid, p_id uuid, p_to text, p_reason text, p_seen bigint, p_confirm boolean default false, p_on date default null)
returns void
language plpgsql security definer set search_path = '' set lock_timeout = '5s' as $$
declare
  v_deciding constant boolean := coalesce(p_to in ('approved', 'refused'), false);
  p private.fin_purchases := private.require_purchase(p_org, p_id, case when v_deciding then 'finance.approve_capex' else 'finance.capex' end, p_seen);
  v_me constant uuid := (select auth.uid());
  v_reason constant text := nullif(btrim(p_reason), '');
  v_on constant date := coalesce(p_on, private.org_today(p_org));
  v_alone boolean := false;
  v_link constant text := '/finance/capex/' || p_id;
begin
  if not private.fin_purchase_may(p.stage, p_to) then
    raise exception 'The purchase can''t move to that step from where it is now.' using errcode = '22023';
  end if;
  if char_length(v_reason) not between 2 and 500 then raise exception 'Give a reason of 2 to 500 letters.' using errcode = '22023'; end if;
  if v_reason is null and (p_to in ('refused', 'cancelled') or p.stage = 'closed') then raise exception 'Say why.' using errcode = '22023'; end if;
  if p_to = 'asked' then
    if p.reason is null then raise exception 'Say why it is needed before it is sent.' using errcode = '22023'; end if;
    if p.repair_answers is null or p.repair_choice_reason is null then raise exception 'Answer the questions about a repair before it is sent.' using errcode = '22023'; end if;
  elsif p_to = 'approved' then
    v_alone := v_me = any (p.authors || p.asked_by);
    if v_alone and exists (select 1 from private.fin_purchase_approvers(p, p.authors || p.asked_by)) then
      raise exception 'You asked for this purchase or changed it, so somebody else approves it.' using errcode = '22023';
    end if;
    if v_alone and not coalesce(p_confirm, false) then
      raise exception 'Confirm how this purchase is approved.' using errcode = '22023', detail = 'alone';
    end if;
  elsif p_to in ('cancelled', 'closed') and exists (select 1 from private.fin_purchase_orders o where o.purchase_id = p_id and o.ended_at is null) then
    raise exception 'It has an open order. Say first whether the order is finished or cancelled.' using errcode = '22023';
  elsif p_to = 'in_use' then
    perform private.fin_check_day(v_on);
    if v_on > private.org_today(p_org) then raise exception 'It can be put to use today or earlier.' using errcode = '22023'; end if;
  end if;
  if p_to in ('cancelled', 'in_use', 'closed') and p.more_pence is not null then
    raise exception 'More money was asked for and nobody has decided yet. That comes first.' using errcode = '22023';
  end if;
  update private.fin_purchases x set stage = p_to, revision = x.revision + 1,
    asked_by = case when p_to = 'asked' then v_me when p_to = 'draft' then null else x.asked_by end,
    authors = case when p_to = 'asked' and v_me <> all (x.authors) then x.authors || v_me else x.authors end,
    asked_at = case when p_to = 'asked' then now() when p_to = 'draft' then null else x.asked_at end,
    approved_pence = case when p_to = 'approved' then x.cost_pence + x.contingency_pence else x.approved_pence end,
    approved_by = case when p_to = 'approved' then v_me else x.approved_by end,
    approved_at = case when p_to = 'approved' then now() else x.approved_at end,
    approved_alone = case when p_to = 'approved' then v_alone else x.approved_alone end,
    in_use_from = case when p_to = 'in_use' then case when x.stage = 'closed' then x.in_use_from else v_on end else x.in_use_from end
  where x.id = p_id;
  perform private.fin_purchase_step(p_id, case when p.stage = 'closed' then 'reopened' else p_to end, v_reason, case when p_to = 'approved' then p.cost_pence + p.contingency_pence end);
  if p_to = 'asked' then
    perform private.notify(p_org, a, 'finance.purchase_asked', 'A purchase is waiting for approval', p.name, v_link)
    from private.fin_purchase_approvers(p, case when exists (select 1 from private.fin_purchase_approvers(p, p.authors || v_me)) then p.authors || v_me else array[v_me] end) a;
  elsif v_deciding then
    perform private.notify(p_org, u.u, 'finance.purchase_' || p_to, case p_to when 'approved' then 'A purchase was approved' else 'A purchase was refused' end, p.name, v_link)
    from private.fin_purchase_told(p, p.authors || p.asked_by) u(u);
  end if;
  perform private.fin_audit(p_org, 'update', 'fin_purchases', p_id, array['stage', p_to] || case when v_alone then array['approved_alone'] else '{}' end);
end;
$$;

create function public.fin_ask_more(p_org uuid, p_id uuid, p_pence bigint, p_reason text, p_seen bigint)
returns void
language plpgsql security definer set search_path = '' set lock_timeout = '5s' as $$
declare p private.fin_purchases := private.require_purchase(p_org, p_id, 'finance.capex', p_seen);
begin
  if p.stage not in ('approved', 'ordered', 'in_use') then raise exception 'More money can be asked for once the purchase is approved.' using errcode = '22023'; end if;
  if p.more_pence is not null then raise exception 'More money was asked for and nobody has decided yet. That comes first.' using errcode = '22023'; end if;
  if p_pence is null or p_pence not between 1 and 100000000000 then raise exception 'Enter an amount above £0.' using errcode = '22023'; end if;
  if greatest(p.approved_pence, p.cost_pence) + p_pence > 100000000000 then raise exception 'That is more than a purchase can cost here.' using errcode = '22023'; end if;
  if coalesce(char_length(btrim(p_reason)), 0) not between 2 and 500 then raise exception 'Say why.' using errcode = '22023'; end if;
  update private.fin_purchases x set more_pence = p_pence, more_reason = btrim(p_reason), more_by = (select auth.uid()), revision = x.revision + 1 where x.id = p_id;
  perform private.fin_purchase_step(p_id, 'more_asked', p_reason, p_pence);
  perform private.notify(p_org, a, 'finance.purchase_asked', 'More money for a purchase is waiting for approval', p.name, '/finance/capex/' || p_id)
  from private.fin_purchase_approvers(p, case when exists (select 1 from private.fin_purchase_approvers(p, p.authors || p.asked_by || (select auth.uid()))) then p.authors || p.asked_by || (select auth.uid())
                                              else array[(select auth.uid())] end) a;
  perform private.fin_audit(p_org, 'update', 'fin_purchases', p_id, array['more_asked']);
end;
$$;

create function public.fin_decide_more(p_org uuid, p_id uuid, p_yes boolean, p_reason text, p_seen bigint, p_confirm boolean default false)
returns void
language plpgsql security definer set search_path = '' set lock_timeout = '5s' as $$
declare
  p private.fin_purchases := private.require_purchase(p_org, p_id, 'finance.approve_capex', p_seen);
  v_alone boolean := false;
begin
  if p.more_pence is null then raise exception 'Nobody is asking for more money for this purchase.' using errcode = '22023'; end if;
  if p_yes is null then raise exception 'Choose yes or no.' using errcode = '22023'; end if;
  if p_yes then
    -- the purchase is still that of the people who asked for it, whoever asks for more
    v_alone := coalesce((select auth.uid()) = any (array_remove(p.authors || p.asked_by || p.more_by, null)), false);
    if v_alone and exists (select 1 from private.fin_purchase_approvers(p, p.authors || p.asked_by || p.more_by)) then
      raise exception 'You asked for this money or for this purchase, so somebody else decides.' using errcode = '22023';
    end if;
    if v_alone and not coalesce(p_confirm, false) then raise exception 'Confirm how this purchase is approved.' using errcode = '22023', detail = 'alone'; end if;
  elsif coalesce(char_length(btrim(p_reason)), 0) not between 2 and 500 then
    raise exception 'Say why.' using errcode = '22023';
  end if;
  update private.fin_purchases x set cost_pence = x.cost_pence + case when p_yes then p.more_pence else 0 end, approved_pence = x.approved_pence + case when p_yes then p.more_pence else 0 end,
    approved_by = case when p_yes then (select auth.uid()) else x.approved_by end, approved_at = case when p_yes then now() else x.approved_at end,
    approved_alone = x.approved_alone or v_alone, more_pence = null, more_reason = null, more_by = null, revision = x.revision + 1
  where x.id = p_id;
  perform private.fin_purchase_step(p_id, case when p_yes then 'more_approved' else 'more_refused' end, p_reason, p.more_pence);
  perform private.notify(p_org, u, case when p_yes then 'finance.purchase_approved' else 'finance.purchase_refused' end,
    case when p_yes then 'More money for a purchase was approved' else 'More money for a purchase was refused' end, p.name, '/finance/capex/' || p_id)
  from private.fin_purchase_told(p, array[p.more_by]) u;
  perform private.fin_audit(p_org, 'update', 'fin_purchases', p_id, array[case when p_yes then 'more_approved' else 'more_refused' end] || case when v_alone then array['approved_alone'] else '{}' end);
end;
$$;

-- p: supplier_name, net_pence, vat_pence, ordered_on, pay_on, seen.
create function public.fin_save_order(p_org uuid, p_id uuid, p jsonb)
returns uuid
language plpgsql security definer set search_path = '' set lock_timeout = '5s' as $$
declare
  q private.fin_purchases;
  n private.fin_purchase_orders;
  c record;
  v_orders bigint;
begin
  if jsonb_typeof(p) is distinct from 'object' or exists (select 1 from jsonb_object_keys(p) k where k <> all (array['supplier_name', 'net_pence', 'vat_pence', 'ordered_on', 'pay_on', 'seen'])) then
    raise exception 'This order is not valid.' using errcode = '22023';
  end if;
  q := private.require_purchase(p_org, p_id, 'finance.capex', (p ->> 'seen')::bigint);
  if q.stage not in ('approved', 'ordered', 'in_use') then raise exception 'It can be ordered once it is approved.' using errcode = '22023'; end if;
  n := jsonb_populate_record(null::private.fin_purchase_orders, p - 'seen');
  perform private.fin_check_day(d) from unnest(array[n.ordered_on, n.pay_on]) d;
  select * into c from private.fin_purchase_cost(q);
  if n.vat_pence < 0 or n.vat_pence > private.fin_most_vat(n.net_pence) then raise exception 'VAT can''t be more than 20%% of the amount.' using errcode = '22023'; end if;
  -- the approved amount is for the whole of every order: also of one that was finished before all of it was billed, and of an open one with a bill
  -- that only looks like its own because nobody linked it
  select coalesce(sum(greatest(0, o.net_pence - coalesce((select sum(b.net_pence) from private.fin_bills b where b.order_id = o.id and b.voided_at is null and not b.is_credit), 0))), 0) into v_orders
  from private.fin_purchase_orders o where o.purchase_id = p_id and (o.ended_at is null or o.ended_how = 'finished');
  if c.billed + v_orders + n.net_pence > q.approved_pence then
    if c.billed + c.on_order + n.net_pence <= q.approved_pence then
      raise exception 'This goes over the approved amount: an order that is not billed in full still counts. Link its bills to it, or ask for more money.' using errcode = '22023', detail = 'over';
    end if;
    raise exception 'This order goes over the amount that was approved. Ask for more money first.' using errcode = '22023', detail = 'over';
  end if;
  insert into private.fin_purchase_orders (purchase_id, supplier_name, net_pence, vat_pence, ordered_on, pay_on, created_by)
  values (p_id, btrim(n.supplier_name), n.net_pence, coalesce(n.vat_pence, 0), n.ordered_on, n.pay_on, (select auth.uid())) returning id into n.id;
  update private.fin_purchases x set stage = case when x.stage = 'approved' then 'ordered' else x.stage end, revision = x.revision + 1 where x.id = p_id;
  perform private.fin_purchase_step(p_id, 'order_added', btrim(n.supplier_name), n.net_pence);
  perform private.fin_audit(p_org, 'insert', 'fin_purchase_orders', n.id, array(select k from jsonb_object_keys(p) k where k <> 'seen' order by k));
  return n.id;
exception
  when check_violation or not_null_violation or data_exception then
    if sqlstate = '22023' then raise; end if;
    raise exception 'Check the order: the supplier, an amount above £0 and the day it was ordered.' using errcode = '22023';
end;
$$;

-- finished: billed in full; what isn't billed still counts towards the approved amount. cancelled: nothing more will be billed, and who approved it is told. Either way nothing is left on order; its bills stay.
create function public.fin_end_order(p_org uuid, p_order uuid, p_how text)
returns void
language plpgsql security definer set search_path = '' set lock_timeout = '5s' as $$
declare
  o private.fin_purchase_orders;
  v_purchase constant uuid := (select x.purchase_id from private.fin_purchase_orders x where x.id = p_order);
begin
  perform private.require_purchase(p_org, v_purchase, 'finance.capex', null, false);
  if p_how is null or p_how not in ('finished', 'cancelled') then raise exception 'Say whether the order is finished or cancelled.' using errcode = '22023'; end if;
  update private.fin_purchase_orders x set ended_at = now(), ended_how = p_how where x.id = p_order and x.ended_at is null returning * into o;
  if o.id is null then raise exception 'This order has already ended.' using errcode = '22023'; end if;
  update private.fin_purchases x set revision = x.revision + 1 where x.id = v_purchase;
  perform private.fin_purchase_step(v_purchase, 'order_' || p_how, o.supplier_name, o.net_pence);
  if p_how = 'cancelled' then
    perform private.notify(p_org, u, 'finance.purchase_asked', 'An order for a purchase was cancelled', p.name, '/finance/capex/' || p.id)
    from private.fin_purchases p cross join lateral private.fin_purchase_told(p, array[p.approved_by]) u where p.id = v_purchase and u <> (select auth.uid());
  end if;
  perform private.fin_audit(p_org, 'update', 'fin_purchase_orders', p_order, array['ended_how']);
end;
$$;

-- What a person thinks is still needed, beside the bills and the open orders. null: back to the approved cost.
create function public.fin_set_still_needed(p_org uuid, p_id uuid, p_pence bigint, p_seen bigint)
returns void
language plpgsql security definer set search_path = '' set lock_timeout = '5s' as $$
declare
  p private.fin_purchases := private.require_purchase(p_org, p_id, 'finance.capex', p_seen);
  c record;
begin
  if p.stage not in ('approved', 'ordered') then raise exception 'This can be changed while the purchase is approved or ordered.' using errcode = '22023'; end if;
  if p_pence not between 0 and 100000000000 then raise exception 'Enter £0 or more.' using errcode = '22023'; end if;
  select * into c from private.fin_purchase_cost(p);
  update private.fin_purchases x set expected_pence = c.billed + c.on_order + p_pence, expected_by = case when p_pence is not null then (select auth.uid()) end,
    expected_at = case when p_pence is not null then now() end, revision = x.revision + 1 where x.id = p_id;
  perform private.fin_purchase_step(p_id, 'still_needed', null, p_pence);
  perform private.fin_audit(p_org, 'update', 'fin_purchases', p_id, array['still_needed']);
end;
$$;

-- p_purchase null: takes the bill off its purchase. It stays CAPEX.
create function public.fin_link_bill(p_org uuid, p_bill uuid, p_purchase uuid, p_order uuid default null)
returns void
language plpgsql security definer set search_path = '' set lock_timeout = '5s' as $$
declare
  b private.fin_bills;
  p private.fin_purchases;
begin
  if not coalesce(private.fin_can(p_org, 'finance.capex'), false) then
    raise exception 'You do not have permission to do that.' using errcode = '42501';
  end if;
  perform private.fin_lock(p_org);
  select * into b from private.fin_bills x where x.id = p_bill and x.organisation_id = p_org for update;
  if not private.fin_sees_bill(b) then raise exception 'That bill was not found.' using errcode = '22023'; end if;
  p := private.require_purchase(p_org, coalesce(p_purchase, b.purchase_id), 'finance.capex', null, false);
  if p.stage = 'closed' then raise exception 'This purchase is closed. Open it again first.' using errcode = '22023'; end if;
  if p_purchase is null then
    update private.fin_bills x set purchase_id = null, order_id = null, updated_at = clock_timestamp() where x.id = p_bill;
  else
    if b.voided_at is not null then raise exception 'This bill was voided.' using errcode = '22023'; end if;
    if b.purchase_id is not null and b.purchase_id <> p_purchase then raise exception 'This bill already belongs to another purchase.' using errcode = '22023'; end if;
    if p.stage not in ('approved', 'ordered', 'in_use', 'cancelled') then raise exception 'Bills can be added once the purchase is approved.' using errcode = '22023'; end if;
    if b.location_id is distinct from p.location_id then raise exception 'This bill belongs to another property.' using errcode = '22023'; end if;
    if private.fin_line_figure(b.line) = 'wages' or exists (select 1 from private.fin_lines l where l.key = b.line and l.section = 'below') then
      raise exception 'Wages, depreciation, interest and tax are not part of a purchase.' using errcode = '22023';
    end if;
    if p_order is not null and not exists (select 1 from private.fin_purchase_orders o where o.id = p_order and o.purchase_id = p_purchase) then
      raise exception 'That order was not found.' using errcode = '22023';
    end if;
    -- it was a running cost until now: that is for people who may change bills, and those months change
    if not b.is_capital and not coalesce(private.fin_can(p_org, 'finance.bills'), false) then raise exception 'You do not have permission to do that.' using errcode = '42501'; end if;
    if not b.is_capital then perform private.fin_check_open(p_org, b.location_id, b.from_month, b.to_month); end if;
    update private.fin_bills x set purchase_id = p_purchase, order_id = p_order, is_capital = true, updated_at = clock_timestamp() where x.id = p_bill;
    if not b.is_capital then perform private.fin_mark_stale(p_org, b.location_id is null, b.location_id, b.from_month, b.to_month); end if;
  end if;
  update private.fin_purchases x set revision = x.revision + 1 where x.id = p.id;
  perform private.fin_purchase_step(p.id, case when p_purchase is null then 'bill_unlinked' else 'bill_linked' end, b.supplier_name, case when b.is_credit then -b.net_pence else b.net_pence end);
  perform private.fin_audit(p_org, 'update', 'fin_bills', p_bill, array['purchase_id', 'order_id', 'is_capital']);
end;
$$;

create function public.fin_save_review(p_org uuid, p_id uuid, p_months integer, p_benefit_pence bigint, p_note text)
returns void
language plpgsql security definer set search_path = '' set lock_timeout = '5s' as $$
declare p private.fin_purchases := private.require_purchase(p_org, p_id, 'finance.capex', null, false);
begin
  if p.stage not in ('in_use', 'closed') then raise exception 'You can look back once it is in use.' using errcode = '22023'; end if;
  insert into private.fin_purchase_reviews (purchase_id, months, benefit_pence, note, by_person) values (p_id, p_months, p_benefit_pence, nullif(btrim(p_note), ''), (select auth.uid()));
  perform private.fin_purchase_step(p_id, 'review', p_months::text, p_benefit_pence);
  perform private.fin_audit(p_org, 'insert', 'fin_purchase_reviews', p_id, array['months', 'benefit_pence', 'note']);
exception
  when unique_violation then raise exception 'This look back is already saved.' using errcode = '22023';
  when check_violation or not_null_violation then raise exception 'Choose 6 or 12 months and enter what it brought in or saved.' using errcode = '22023';
end;
$$;

-- What the caller may see. The same refusal for a purchase of another property as for one that does not exist.
create function private.require_purchase_reader(p_org uuid)
returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if not coalesce(private.fin_can(p_org, 'finance.view') or private.fin_can(p_org, 'finance.capex') or private.fin_can(p_org, 'finance.approve_capex'), false) then
    raise exception 'You do not have permission to do that.' using errcode = '42501';
  end if;
end;
$$;

-- Purchases planned in the year that starts at p_year, and older ones that are not finished. p_location null: all that the caller covers.
create function public.fin_purchases(p_org uuid, p_location uuid, p_year date)
returns table (id uuid, location_id uuid, name text, area text, kind text, stage text, planned_month date, needed_by date, cost_pence bigint, budget_pence bigint, approved_pence bigint, more_pence bigint,
  billed_pence bigint, on_order_pence bigint, still_needed_pence bigint, expected_pence bigint, paid_pence bigint, asked_at timestamptz, in_use_from date, earlier boolean)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare
  v_whole boolean;
  v_mine uuid[];
begin
  perform private.require_purchase_reader(p_org);
  perform private.fin_check_day(p_year);
  v_whole := private.fin_whole_business(p_org);
  v_mine := array(select private.fin_locations(p_org));
  return query
  select p.id, p.location_id, p.name, p.area, p.kind, p.stage, p.planned_month, p.needed_by, p.cost_pence, i.amount_pence, p.approved_pence, p.more_pence,
    c.billed, c.on_order, c.still_needed, c.expected, c.paid, p.asked_at, p.in_use_from, p.planned_month < p_year
  from private.fin_purchases p cross join lateral private.fin_purchase_cost(p) c left join private.fin_budget_capital i on i.id = p.budget_item_id
  where p.organisation_id = p_org and p.planned_month < p_year + interval '1 year'
    and (p.planned_month >= p_year or p.stage in ('draft', 'asked', 'approved', 'ordered') or p.more_pence is not null)
    and case when p.location_id is null then v_whole else p.location_id = any (v_mine) end
    and (p_location is null or p.location_id = p_location)
  order by p.planned_month, p.name, p.id;
end;
$$;

-- The purchases in the approved budget of the business's year that holds p_year (null: today), and what the pages of CAPEX need to know of the set-up:
-- somebody who only asks for or approves purchases can't read public.fin_setup(). For all: the budget of the whole business when there is one, else those of the properties; never
-- both, because one can be made from the other. total is null when there is no approved budget.
create function public.fin_purchase_budget(p_org uuid, p_location uuid, p_year date)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_ids uuid[];
  s private.fin_settings;
  v_year date;
  v_mine uuid[];
begin
  perform private.require_purchase_reader(p_org);
  perform private.fin_check_day(p_year);
  v_mine := array(select private.fin_locations(p_org));
  s := private.fin_settings_of(p_org);
  v_year := coalesce(p_year, private.org_today(p_org));
  v_year := (date_trunc('month', v_year) - make_interval(months => (extract(month from v_year)::integer - s.year_start_month + 12) % 12))::date;
  if p_location is null and private.fin_whole_business(p_org) then v_ids := array_remove(array[private.fin_budget_of(p_org, null, v_year)], null); end if;
  -- a budget of the whole business without one purchase in it does not hide the purchases that the properties planned
  if not exists (select 1 from private.fin_budget_capital c where c.budget_id = any (v_ids)) then
    v_ids := coalesce(v_ids, '{}') || array(select b from private.fin_locations(p_org) l cross join lateral private.fin_budget_of(p_org, l, v_year) b where b is not null and (p_location is null or l = p_location));
  end if;
  return jsonb_build_object(
    'year', v_year, 'whole', private.fin_whole_business(p_org), 'assets_from', s.assets_from, 'payments_from', s.payments_from, 'capex_min_pence', s.capex_min_pence, 'locations', to_jsonb(v_mine),
    -- for one property: the year has a budget, but of the whole business. For all of them: how many properties have none
    'whole_budget', p_location is not null and private.fin_budget_of(p_org, null, v_year) is not null and private.fin_budget_of(p_org, p_location, v_year) is null,
    'without', case when p_location is null and not (private.fin_whole_business(p_org) and private.fin_budget_of(p_org, null, v_year) is not null)
                 then (select count(*) from unnest(v_mine) l join public.locations q on q.id = l and q.archived_at is null where private.fin_budget_of(p_org, l, v_year) is null) else 0 end,
    'total', case when cardinality(v_ids) > 0 then (select coalesce(sum(c.amount_pence), 0) from private.fin_budget_capital c where c.budget_id = any (v_ids)) end,
    'items', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'month', c.month, 'area', c.area, 'amount_pence', c.amount_pence, 'location_id', b.location_id,
                -- a budget that was replaced has the same line under another id
                'purchase_id', (select p.id from private.fin_purchases p join private.fin_budget_capital k on k.id = p.budget_item_id join private.fin_budgets kb on kb.id = k.budget_id
                                where p.organisation_id = p_org and p.stage not in ('refused', 'cancelled') and (k.id = c.id or (lower(k.name), k.area, k.month) = (lower(c.name), c.area, c.month)
                                    and kb.year_start = b.year_start and (kb.location_id = b.location_id or kb.location_id is null or b.location_id is null))
                                  and (private.fin_purchase_can(p, 'finance.view') or private.fin_purchase_can(p, 'finance.capex') or private.fin_purchase_can(p, 'finance.approve_capex')) order by (k.id = c.id) desc, p.created_at limit 1)) order by c.month, c.name, c.id), '[]')
              from private.fin_budget_capital c join private.fin_budgets b on b.id = c.budget_id where c.budget_id = any (v_ids)));
end;
$$;

create function public.fin_purchase(p_org uuid, p_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  p private.fin_purchases;
  v_approve boolean;
  v_own boolean;
begin
  perform private.require_purchase_reader(p_org);
  select * into p from private.fin_purchases x where x.id = p_id and x.organisation_id = p_org;
  if not (private.fin_purchase_can(p, 'finance.view') or private.fin_purchase_can(p, 'finance.capex') or private.fin_purchase_can(p, 'finance.approve_capex')) then
    raise exception 'That purchase was not found.' using errcode = '22023';
  end if;
  v_approve := private.fin_purchase_can(p, 'finance.approve_capex');
  v_own := (select auth.uid()) = any (p.authors || p.asked_by);
  return (to_jsonb(p) - array['organisation_id', 'authors', 'created_by', 'asked_by', 'approved_by', 'more_by', 'expected_by', 'expected_pence']) || jsonb_build_object(
    'asked_by', (select f.full_name from public.profiles f where f.id = p.asked_by), 'approved_by', (select f.full_name from public.profiles f where f.id = p.approved_by),
    'more_by', (select f.full_name from public.profiles f where f.id = p.more_by), 'expected_by', (select f.full_name from public.profiles f where f.id = p.expected_by),
    'expected_typed', p.expected_pence is not null, 'look_back_name', (select f.full_name from public.profiles f where f.id = p.look_back_by),
    'budget_pence', (select c.amount_pence from private.fin_budget_capital c where c.id = p.budget_item_id),
    'cost', (select to_jsonb(c) from private.fin_purchase_cost(p) c),
    'can_change', private.fin_purchase_can(p, 'finance.capex'),
    -- yes: decide. alone: nobody else can. no: somebody else has to
    'can_approve', case when not v_approve then 'none' when not v_own then 'yes' when exists (select 1 from private.fin_purchase_approvers(p, p.authors || p.asked_by)) then 'own' else 'alone' end,
    'can_approve_more', case when not v_approve or p.more_pence is null then 'none' when not coalesce((select auth.uid()) = any (array_remove(p.authors || p.asked_by || p.more_by, null)), false) then 'yes'
                             when exists (select 1 from private.fin_purchase_approvers(p, p.authors || p.asked_by || p.more_by)) then 'own' else 'alone' end,
    'quotes', (select coalesce(jsonb_agg(jsonb_build_object('supplier_name', q.supplier_name, 'net_pence', q.net_pence, 'note', q.note, 'chosen', q.chosen) order by q.position), '[]') from private.fin_purchase_quotes q where q.purchase_id = p_id),
    'orders', (select coalesce(jsonb_agg(jsonb_build_object('id', o.id, 'supplier_name', o.supplier_name, 'net_pence', o.net_pence, 'vat_pence', o.vat_pence, 'ordered_on', o.ordered_on, 'pay_on', o.pay_on, 'ended_how', o.ended_how,
                 'billed_pence', (select coalesce(sum(case when b.is_credit then -b.net_pence else b.net_pence end), 0) from private.fin_bills b where b.order_id = o.id and b.voided_at is null)) order by o.ordered_on, o.created_at, o.id), '[]')
               from private.fin_purchase_orders o where o.purchase_id = p_id),
    'bills', (select coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'supplier_name', b.supplier_name, 'reference', b.reference, 'bill_date', b.bill_date, 'due_date', b.due_date, 'net_pence', b.net_pence, 'is_credit', b.is_credit,
                'order_id', b.order_id, 'pay_state', s.state) order by b.bill_date, b.created_at, b.id), '[]')
              from private.fin_bills b cross join lateral private.fin_bill_state(b, (private.fin_settings_of(p_org)).payments_from, private.org_today(p_org)) s where b.purchase_id = p_id and b.voided_at is null and private.fin_sees_bill(b)),
    'steps', (select coalesce(jsonb_agg(jsonb_build_object('step', s.step, 'at', s.at, 'by', (select f.full_name from public.profiles f where f.id = s.by_person), 'reason', s.reason, 'amount_pence', s.amount_pence) order by s.at desc, s.id), '[]')
              from private.fin_purchase_steps s where s.purchase_id = p_id),
    'reviews', (select coalesce(jsonb_agg(jsonb_build_object('months', r.months, 'benefit_pence', r.benefit_pence, 'note', r.note, 'at', r.at, 'by', (select f.full_name from public.profiles f where f.id = r.by_person)) order by r.months), '[]')
                from private.fin_purchase_reviews r where r.purchase_id = p_id));
end;
$$;

-- Bills that could belong to this purchase: the same property, on no purchase, from the last two years. Running costs only for people who may change bills.
create function public.fin_purchase_bills(p_org uuid, p_id uuid)
returns table (id uuid, supplier_name text, reference text, bill_date date, net_pence bigint, is_credit boolean, is_capital boolean)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare
  p private.fin_purchases;
  v_bills constant boolean := coalesce(private.fin_can(p_org, 'finance.bills'), false);
begin
  if not coalesce(private.fin_can(p_org, 'finance.capex'), false) then
    raise exception 'You do not have permission to do that.' using errcode = '42501';
  end if;
  select * into p from private.fin_purchases x where x.id = p_id and x.organisation_id = p_org;
  if not private.fin_purchase_can(p, 'finance.capex') then raise exception 'That purchase was not found.' using errcode = '22023'; end if;
  return query
  select b.id, b.supplier_name, b.reference, b.bill_date, b.net_pence, b.is_credit, b.is_capital
  from private.fin_bills b join private.fin_lines l on l.key = b.line
  where b.organisation_id = p_org and b.location_id is not distinct from p.location_id and b.purchase_id is null and b.voided_at is null and l.section <> 'below'
    and p.stage in ('approved', 'ordered', 'in_use', 'cancelled') and (b.is_capital or v_bills)
    and private.fin_line_figure(b.line) is distinct from 'wages' and b.bill_date >= private.org_today(p_org) - 730
  order by b.is_capital desc, b.bill_date desc, b.created_at desc, b.id limit 200;
end;
$$;

do $g$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where (n.nspname = 'private' and (p.proname like 'fin\_purchase%' or p.proname in ('require_purchase', 'require_purchase_reader', 'fin_order_left', 'fin_most_vat', 'fin_guard_purchase_steps', 'fin_guard_purchase_bill')))
              or (n.nspname = 'public' and p.proname in ('fin_save_purchase', 'fin_move_purchase', 'fin_ask_more', 'fin_decide_more', 'fin_save_order', 'fin_end_order', 'fin_set_still_needed', 'fin_link_bill',
                                                         'fin_save_review', 'fin_purchases', 'fin_purchase_budget', 'fin_purchase', 'fin_purchase_bills')) loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    if f::text !~ '^private\.' then execute format('grant execute on function %s to authenticated', f); end if;
  end loop;
end;
$g$;
