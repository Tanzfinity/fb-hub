-- Taventra Hub · Finance Part 1 (9/9): yearly budgets (26/12/2026).
-- Plan: docs/superpowers/plans/2026-12-26-finance-part-1.md, task 10. Design: 2026-12-26-finance-commercial-design.md, 4b.
--
--  * A budget is for one property, or for the whole business in one (location_id null), and for twelve months from the month
--    the business's year starts in. It starts from the records of the year before or two years before, from another budget,
--    from the approved budgets of every property (whole business only), from a file, or empty. Several drafts can stand side by side.
--  * A line has twelve months. Its amounts are typed, worked out from what drives the sales (rooms, covers, events,
--    treatments), or a share of sales. base_pence is what was typed; amount_pence is what counts, after pay and price
--    rises, rounded once for each month, half away from zero (private.fin_budget_work_out). An amount that nobody filled in is
--    null and says "missing": never £0, and it cannot be sent for approval.
--  * What the business pays itself for a cost that its properties do not pay, or pay only in part, is a line of its own (area business) beside the
--    lines of the properties, in a budget of the whole business only. Nothing of a property is lost or counted twice; the profit and loss reads it as shared.
--  * draft -> sent -> approved, or back to draft with a reason. A person sends and a person approves. Only a draft can be
--    changed. An approved budget never changes: a new version starts from it, with a reason, and replaces it when it is
--    approved. One approved budget for each place and year. When the first month of the business's year changes, two approved
--    ones can cover the same month: then the one approved last counts for it, and nothing approved is altered (private.fin_budget_of).
--  * The person who made or sent a budget cannot approve it, unless nobody else can approve budgets there: then
--    approved_alone says so. Whoever made or changed the figures of a budget stays known in every copy of it (authors, changed_by),
--    so a copy made by somebody else changes nothing. An approver who changed it, or who cannot see its wages, is asked first, and the record says so.
--  * One department can fill in one part of the business (rooms, food and drink, events, spa, other). The person asked needs
--    finance.budget and that department, sees and changes the lines of that part only, and sees nothing else of the budget.
--  * Purchases are a list beside the budget. They are in no line, so never in EBITDA.
--
-- Pay privacy: the same three readers as public.fin_profit_and_loss().
--  * Every wage line (wages, employer costs, agency) remembers whether its amounts may hold real pay (pay = true: copied from
--    the records, or typed by somebody who can see pay). Nobody without pay access is given those amounts:
--    their row says "hidden".
--  * Somebody without pay access can plan wages: amounts they typed themselves are shown to them, and to nobody else without pay
--    access. No pay rise is added to them, because the difference would give the rise away.
--  * finance.wage_totals: one amount a month for all wages of the APPROVED budget, decided once, when it is approved, and only when the
--    approver can see pay (wage_months, wages_why). Somebody who can see pay has said that it is for at least min_pay_group employees,
--    and every wage row is theirs. As soon as anybody else has typed or emptied one of them there is no total: they could take
--    their own amounts from it. Drafts, waiting and replaced budgets have none. A month whose wages differ from those that an approved
--    budget of the same place already showed stays hidden, because the difference could be one person: nobody records whose pay a
--    budget changes. The number of people stays behind when a budget is copied to another place.
--    A budget of the whole business never gives that total: less the totals of its properties it would be the pay of the business itself.
--  * The pay rise is shown to pay access only. Starting from the records copies pay as "may hold real pay", unseen.
--  * The Rota shows its weekly budget to everybody who plans that property, so only somebody who can see pay can pass the wages on,
--    and only when they are for at least min_pay_group people and nobody could take their own typed amounts from the total.
--  * Moves carry the revision that the person was shown, so an old page never approves, returns, sends or deletes other figures.
--  * NOT covered, as in the profit and loss: comparing months. A budget that starts from last year's records can be compared with them.
-- Tests: supabase/tests/fin_budgets_test.sql, src/modules/finance/budget.test.ts.

create table private.fin_budgets (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  location_id uuid,                       -- null = the whole business in one
  year_start date not null check (extract(day from year_start) = 1),
  name text not null check (char_length(btrim(name)) between 2 and 80),
  version integer not null check (version >= 1),
  status text not null default 'draft' check (status in ('draft', 'sent', 'approved', 'replaced')),
  started_from text not null check (started_from in ('year_before', 'two_years_before', 'budget', 'properties', 'file', 'empty')),
  based_on uuid references private.fin_budgets (id) on delete set null,
  author uuid references public.profiles (id) on delete set null,
  authors uuid[] not null default '{}',      -- the author, and those of the budgets it was copied from
  created_at timestamptz not null default now(),
  changed_by uuid[] not null default '{}',   -- everybody who changed an amount, here or in a budget it was copied from
  sent_by uuid references public.profiles (id) on delete set null,
  sent_at timestamptz,
  returned_reason text check (char_length(btrim(returned_reason)) between 2 and 300),
  approved_by uuid references public.profiles (id) on delete set null,
  approved_at timestamptz,
  approved_alone boolean not null default false,    -- by the person who made it: nobody else could
  approved_changed boolean not null default false,  -- by somebody who had changed it
  approved_unseen boolean not null default false,   -- by somebody who could not see all its wages
  reason text check (char_length(btrim(reason)) between 2 and 300),   -- why it changes an approved budget
  notes jsonb not null default '{}',      -- what starting it did: older, rises, left_out, to_fill (fin_start_budget)
  wage_people integer check (wage_people between 1 and 100000),
  wage_months date[] not null default '{}',   -- the months whose wage total readers with finance.wage_totals are shown, decided when it was approved
  wages_why text,                         -- why the others are hidden
  revision bigint not null default 1,
  assumed_at bigint not null default 1,   -- the revision of the name, the rises and the number of people
  constraint fin_budgets_version unique nulls not distinct (organisation_id, location_id, year_start, version),
  constraint fin_budgets_approved_check check ((status in ('approved', 'replaced')) = (approved_at is not null)),
  foreign key (location_id, organisation_id) references public.locations (id, organisation_id) on delete cascade
);
create unique index fin_budgets_one_approved on private.fin_budgets (organisation_id, location_id, year_start) nulls not distinct where status = 'approved';
create index fin_budgets_location_idx on private.fin_budgets (location_id, organisation_id);
create index fin_budgets_based_on_idx on private.fin_budgets (based_on);
create index fin_budgets_author_idx on private.fin_budgets (author);
create index fin_budgets_sent_by_idx on private.fin_budgets (sent_by);
create index fin_budgets_approved_by_idx on private.fin_budgets (approved_by);

create table private.fin_budget_lines (
  budget_id uuid not null references private.fin_budgets (id) on delete cascade,
  month date not null check (extract(day from month) = 1),
  area text not null check (area in ('rooms', 'food_drink', 'events', 'spa', 'other', 'shared', 'business')),   -- business: what the business pays itself
  line text not null references private.fin_lines (key),
  how text not null default 'typed' check (how in ('typed', 'drivers', 'share')),
  base_pence bigint check (base_pence between -100000000000 and 100000000000),   -- typed or copied, before any rise
  share_bp integer check (share_bp between 0 and 10000),
  amount_pence bigint check (amount_pence between -1000000000000 and 1000000000000),
  pay boolean not null default false,     -- may hold real pay: only pay access reads it
  typed_by uuid references public.profiles (id) on delete set null,
  revision bigint not null default 1,
  primary key (budget_id, area, line, month),
  constraint fin_budget_lines_share_check check ((how = 'share') = (share_bp is not null))
);
create index fin_budget_lines_line_idx on private.fin_budget_lines (line);
create index fin_budget_lines_typed_by_idx on private.fin_budget_lines (typed_by);

-- Whole numbers: rooms, covers, events and treatments; pence without VAT; hundredths of a per cent for shares and rises.
-- rooms_available is a night: the nights of the month are counted, so a leap year has one more. For a rise, month is where it starts: in
-- a copy for an earlier year it can be after the year, so that a later copy still has it.
create table private.fin_budget_drivers (
  budget_id uuid not null references private.fin_budgets (id) on delete cascade,
  month date not null check (extract(day from month) = 1),
  driver text not null check (driver in ('rooms_available', 'rooms_sold_bp', 'room_rate', 'covers', 'spend_per_head', 'events', 'value_per_event',
                                         'treatments', 'value_per_treatment', 'pay_rise', 'price_rise', 'energy_rise')),
  value bigint not null check (value >= 0),
  primary key (budget_id, driver, month),
  constraint fin_budget_drivers_most_check check (value <= case when driver in ('rooms_sold_bp', 'pay_rise', 'price_rise', 'energy_rise') then 10000
                                                                 when driver in ('room_rate', 'spend_per_head', 'value_per_event', 'value_per_treatment') then 100000000 else 1000000 end)
);
create unique index fin_budget_drivers_one_rise on private.fin_budget_drivers (budget_id, driver) where driver in ('pay_rise', 'price_rise', 'energy_rise');

create table private.fin_budget_parts (
  budget_id uuid not null references private.fin_budgets (id) on delete cascade,
  area text not null check (area in ('rooms', 'food_drink', 'events', 'spa', 'other')),
  department_id uuid not null references public.departments (id) on delete cascade,
  assigned_to uuid not null references public.profiles (id) on delete cascade,
  ready_at timestamptz,
  revision bigint not null default 1,      -- the budget's revision when anything of this part changed last: a line saved or taken out, or a rise
  primary key (budget_id, area)
);
create index fin_budget_parts_department_idx on private.fin_budget_parts (department_id);
create index fin_budget_parts_assigned_idx on private.fin_budget_parts (assigned_to);

create table private.fin_budget_capital (
  id uuid primary key default gen_random_uuid(),
  budget_id uuid not null references private.fin_budgets (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 2 and 120),
  month date not null check (extract(day from month) = 1),
  area text not null default 'shared' check (area in ('rooms', 'food_drink', 'events', 'spa', 'other', 'shared')),
  amount_pence bigint not null check (amount_pence between 1 and 100000000000)
);
create index fin_budget_capital_budget_idx on private.fin_budget_capital (budget_id);

alter table private.fin_budgets enable row level security;
alter table private.fin_budget_lines enable row level security;
alter table private.fin_budget_drivers enable row level security;
alter table private.fin_budget_parts enable row level security;
alter table private.fin_budget_capital enable row level security;
revoke all on private.fin_budgets, private.fin_budget_lines, private.fin_budget_drivers, private.fin_budget_parts, private.fin_budget_capital
  from public, anon, authenticated;

insert into private.notification_kind_modules (kind_prefix, module_key) values ('finance', 'finance') on conflict do nothing;

-- Who may do what ----------------------------------------------------------------------------------------------------------

-- The permission, and the whole property (or the whole business).
create function private.fin_budget_can(b private.fin_budgets, p_perm text)
returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(private.fin_can(b.organisation_id, p_perm)
    and case when b.location_id is null then private.fin_whole_business(b.organisation_id)
             else b.location_id in (select private.fin_locations(b.organisation_id)) end, false);
$$;

-- The parts the caller was asked to fill in, while they still have the permission and the department.
create function private.fin_budget_my_parts(b private.fin_budgets)
returns text[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(p.area order by p.area), '{}') from private.fin_budget_parts p
  join public.departments d on d.id = p.department_id and d.organisation_id = b.organisation_id and d.archived_at is null
  where p.budget_id = b.id and p.assigned_to = (select auth.uid()) and private.fin_can(b.organisation_id, 'finance.budget')
    and (d.location_id in (select private.fin_locations(b.organisation_id))
         or exists (select 1 from private.rls_department_assignments() a where a.organisation_id = b.organisation_id and a.department_id = d.id));
$$;

-- The caller made it, made a budget it was copied from, or sent it.
create function private.fin_budget_own(b private.fin_budgets)
returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select auth.uid()) = any (b.authors) or (select auth.uid()) in (b.author, b.sent_by), false);
$$;

-- The page was opened before the latest change.
create function private.fin_budget_check_seen(p_now bigint, p_seen bigint)
returns void
language plpgsql immutable set search_path = '' as $$
begin
  if p_now is distinct from p_seen then raise exception 'This budget has changed since you opened it. Load the page again to see it.' using errcode = '22023'; end if;
end;
$$;

-- Another person who can approve this budget: an active member with the permission who covers the place.
create function private.fin_budget_other_approver(b private.fin_budgets)
returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.memberships m
    where m.organisation_id = b.organisation_id and m.status = 'active' and m.user_id not in (select u from unnest(b.authors || array[b.author, b.sent_by]) u where u is not null)
      and exists (select 1 from public.role_permissions rp where rp.role_id = m.role_id and rp.permission_key = 'finance.approve_budget')
      and (exists (select 1 from public.role_permissions rp where rp.role_id = m.role_id and rp.permission_key = 'locations.access_all')
           or not exists (
             select 1 from public.locations l
             where l.organisation_id = b.organisation_id and (l.id = b.location_id or (b.location_id is null and l.archived_at is null))
               and not exists (select 1 from public.employee_assignments a where a.membership_id = m.id and a.location_id = l.id
                               and (a.department_id is null or exists (select 1 from public.role_permissions rp where rp.role_id = m.role_id and rp.permission_key = 'departments.access_all'))))));
$$;

-- The budget, or the same refusal whether it is somebody else's or does not exist. Locks it for a change.
create function private.require_budget(p_org uuid, p_id uuid)
returns private.fin_budgets
language plpgsql security definer set search_path = '' as $$
declare b private.fin_budgets;
begin
  if coalesce(private.fin_can(p_org, 'finance.budget') or private.fin_can(p_org, 'finance.approve_budget'), false) then
    perform private.fin_lock(p_org);
    select * into b from private.fin_budgets x where x.id = p_id and x.organisation_id = p_org for update;
  end if;
  if b.id is null then raise exception 'You do not have permission to do that.' using errcode = '42501'; end if;
  return b;
end;
$$;

-- For somebody who covers the place and drafts budgets, while it is a draft.
create function private.require_budget_draft(p_org uuid, p_id uuid)
returns private.fin_budgets
language plpgsql security definer set search_path = '' as $$
declare b private.fin_budgets := private.require_budget(p_org, p_id);
begin
  if not private.fin_budget_can(b, 'finance.budget') then raise exception 'You do not have permission to do that.' using errcode = '42501'; end if;
  if b.status <> 'draft' then
    raise exception '%', case b.status when 'sent' then 'This budget has been sent for approval. Take it back to change it.'
      else 'This budget has been approved, so it cannot be changed. Start a new version.' end using errcode = '22023';
  end if;
  return b;
end;
$$;

-- The figures --------------------------------------------------------------------------------------------------------------

create function private.fin_is_wage_line(p_line text)
returns boolean
language sql immutable set search_path = '' as $$ select p_line in ('wages', 'employer_costs', 'agency'); $$;

-- The approved budget that counts for a place in a month: the one approved last of those that cover it.
create function private.fin_budget_of(p_org uuid, p_location uuid, p_month date)
returns uuid
language sql stable security definer set search_path = '' as $$
  select b.id from private.fin_budgets b
  where b.organisation_id = p_org and b.location_id is not distinct from p_location and b.status = 'approved'
    and p_month >= b.year_start and p_month < b.year_start + interval '1 year'
  order by b.approved_at desc, b.created_at desc, b.version desc, b.id limit 1;
$$;

-- The rise that a typed line follows.
create function private.fin_budget_rise(p_line text, p_section text, p_pay boolean)
returns text
language sql immutable set search_path = '' as $$
  select case when p_line in ('wages', 'employer_costs') then case when p_pay then 'pay_rise' end
              when p_line = 'energy' then 'energy_rise'
              when p_section in ('stock', 'direct', 'shared') then 'price_rise' end;
$$;

create function private.fin_budget_months(p_year date)
returns setof date
language sql immutable set search_path = '' as $$ select (p_year + make_interval(months => g))::date from generate_series(0, 11) g; $$;

-- A whole number from a request: null stays null, anything else is refused.
create function private.fin_budget_number(p_value jsonb, p_least numeric, p_most numeric)
returns bigint
language plpgsql immutable set search_path = '' as $$
begin
  if p_value is null or jsonb_typeof(p_value) = 'null' then return null; end if;
  if jsonb_typeof(p_value) <> 'number' or (p_value #>> '{}')::numeric <> trunc((p_value #>> '{}')::numeric)
     or (p_value #>> '{}')::numeric not between p_least and p_most then
    raise exception 'One of the numbers is too large, too small or not a whole number.' using errcode = '22023';
  end if;
  return (p_value #>> '{}')::numeric::bigint;
end;
$$;

-- What every line comes to. Sales first: the shares are of them.
create function private.fin_budget_work_out(p_id uuid)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  with d as (
    select x.month,
      max(x.value) filter (where x.driver = 'rooms_available') as rooms, max(x.value) filter (where x.driver = 'rooms_sold_bp') as sold,
      max(x.value) filter (where x.driver = 'room_rate') as rate, max(x.value) filter (where x.driver = 'covers') as covers,
      max(x.value) filter (where x.driver = 'spend_per_head') as spend, max(x.value) filter (where x.driver = 'events') as events,
      max(x.value) filter (where x.driver = 'value_per_event') as event_value, max(x.value) filter (where x.driver = 'treatments') as treatments,
      max(x.value) filter (where x.driver = 'value_per_treatment') as treatment_value
    from private.fin_budget_drivers x where x.budget_id = p_id group by x.month)
  update private.fin_budget_lines l set amount_pence = case when l.how = 'typed' then l.base_pence else (
    select case l.line
      when 'sales_rooms' then round(d.rooms::numeric * extract(day from l.month + interval '1 month - 1 day') * d.sold * d.rate / 10000)
      when 'sales_food_drink' then d.covers::numeric * d.spend
      when 'sales_events' then d.events::numeric * d.event_value
      when 'sales_spa' then d.treatments::numeric * d.treatment_value end::bigint
    from d where d.month = l.month) end
  from private.fin_lines k where k.key = l.line and k.section = 'sales' and l.budget_id = p_id;

  update private.fin_budget_lines l set amount_pence = case
    when l.how = 'share' then (
      -- a month with sales nobody has filled in has no share of them
      select case when count(*) = count(s.amount_pence) and count(*) > 0 then round(sum(s.amount_pence) * l.share_bp / 10000.0)::bigint end
      from private.fin_budget_lines s join private.fin_lines sk on sk.key = s.line and sk.section = 'sales'
      where s.budget_id = l.budget_id and s.month = l.month and (l.area in ('shared', 'business') or s.area = l.area))
    else round(l.base_pence * (10000 + coalesce((
      select r.value from private.fin_budget_drivers r where r.budget_id = l.budget_id and r.month <= l.month
        and r.driver = private.fin_budget_rise(l.line, k.section, l.pay)), 0)) / 10000.0)::bigint end
  from private.fin_lines k where k.key = l.line and k.section <> 'sales' and l.budget_id = p_id;
end;
$$;

-- After every change of an amount.
create function private.fin_budget_changed(p_id uuid)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.fin_budget_work_out(p_id);
  update private.fin_budgets b set changed_by = case when (select auth.uid()) = any (b.changed_by) then b.changed_by else b.changed_by || (select auth.uid()) end
  where b.id = p_id;
end;
$$;

-- Why the wage total of this budget is hidden from readers with finance.wage_totals, and the months that it is shown for: worked out once, when it is approved.
create function private.fin_budget_wages(b private.fin_budgets, out why text, out months date[])
language plpgsql stable security definer set search_path = '' as $$
begin
  why := case
    when b.location_id is null then 'budget_whole_business'
    when not coalesce(private.fin_sees_pay(b.organisation_id), false) then 'budget_approved_unseen'
    when exists (select 1 from private.fin_budget_lines l where l.budget_id = b.id and private.fin_is_wage_line(l.line) and not l.pay) then 'budget_mixed'
    when b.wage_people is null then 'budget_people'
    when b.wage_people < (private.fin_settings_of(b.organisation_id)).min_pay_group then 'few_people'
    -- the Rota shows the wages alone, so the rest could be one agency worker: the budget has no number of agency staff
    when exists (select 1 from private.fin_budget_lines l where l.budget_id = b.id and l.line = 'agency' and l.pay and l.amount_pence <> 0) then 'budget_agency' end;
  months := case when why is not null then '{}' else array(
    select l.month from private.fin_budget_lines l where l.budget_id = b.id and private.fin_is_wage_line(l.line)
    group by l.month having count(*) = count(l.amount_pence) and not exists (
      select 1 from private.fin_budgets o where o.organisation_id = b.organisation_id and o.location_id = b.location_id and o.id <> b.id and l.month = any (o.wage_months)
        and (select sum(k.amount_pence) from private.fin_budget_lines k where k.budget_id = o.id and k.month = l.month and private.fin_is_wage_line(k.line)) is distinct from sum(l.amount_pence))) end;
  why := coalesce(why, 'budget_changed');
end;
$$;

-- The lines as the caller may read them. p_areas null: the whole budget; otherwise those parts and no more.
create function private.fin_budget_seen(p_id uuid, p_areas text[])
returns table (area text, line text, month date, amount_pence bigint, base_pence bigint, status text, source text, how text, share_bp integer, revision bigint, mine boolean)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare
  b private.fin_budgets;
  v_pay boolean; v_totals boolean;
begin
  select * into b from private.fin_budgets x where x.id = p_id;
  v_pay := coalesce(private.fin_sees_pay(b.organisation_id), false);
  v_totals := not v_pay and p_areas is null and coalesce(private.fin_sees_wage_totals(b.organisation_id), false);
  return query
  with l as (
    select x.*, private.fin_is_wage_line(x.line) and not v_pay and (x.pay or x.typed_by is distinct from (select auth.uid())) as hide
    from private.fin_budget_lines x where x.budget_id = p_id and (p_areas is null or x.area = any (p_areas))
  )
  select l.area, l.line, l.month, case when not l.hide then l.amount_pence end, case when not l.hide then l.base_pence end,
    case when l.amount_pence is null then 'missing' when l.hide then 'hidden' else 'ok' end,
    case when l.amount_pence is null then 'budget_not_filled_in' when not l.hide then 'budget' when not v_totals then 'no_wage_totals'
      when b.status <> 'approved' then case when b.location_id is null then 'budget_whole_business' else 'budget_not_approved' end
      -- another approved budget counts for this month: two of the same month are not compared
      when private.fin_budget_of(b.organisation_id, b.location_id, l.month) is distinct from b.id then 'budget_not_used'
      when l.month = any (b.wage_months) then 'hidden_with_others' else b.wages_why end,
    l.how, l.share_bp, l.revision, private.fin_is_wage_line(l.line) and not l.pay and l.typed_by is not distinct from (select auth.uid())
  from l
  union all
  select 'all', 'wages', l.month, sum(l.amount_pence)::bigint, null, 'ok', 'typed_combined', 'typed', null, null, false
  from l where v_totals and b.status = 'approved' and l.month = any (b.wage_months) and private.fin_budget_of(b.organisation_id, b.location_id, l.month) = b.id and l.hide group by l.month having count(*) = count(l.amount_pence);
end;
$$;

-- What the records say for one place and month: the copy of a closed month, and only the accounts where they are of the whole business.
create function private.fin_budget_records(p_org uuid, p_location uuid, p_month date)
returns table (area text, line text, pence bigint)
language sql stable security definer set search_path = '' as $$
  with z as (
    select s.location_id, m.status, m.rows from private.fin_scope(p_org, p_location, p_month, p_month) s
    left join private.fin_latest_months(p_org) m on m.location_id is not distinct from s.location_id and m.month = s.month
  ), r as (
    select z.location_id as place, k.* from z cross join lateral (
      select * from jsonb_populate_recordset(null::private.fin_row, case when z.status = 'locked' then z.rows else '[]' end)
      union all select * from private.fin_rows_of(p_org, z.location_id, p_month) where z.status is distinct from 'locked') k
  )
  select r.area, r.line, case when count(*) = count(r.amount_pence) then sum(r.amount_pence)::bigint end
  from r join private.fin_lines l on l.key = r.line
  where l.section not in ('memo', 'unmatched') and r.status <> 'held_by_business'
    and (p_location is not null or r.place is null or not exists (select 1 from r a where a.place is null and (a.source ~ '^accounts' or a.source = 'not_in_accounts')))
  group by r.area, r.line;
$$;

-- The month of the records that a budget month starts from. A month that has not ended has none, so the same month a year
-- earlier stands in for it.
create function private.fin_budget_source(p_org uuid, p_month date, p_from text)
returns date
language sql stable security definer set search_path = '' as $$
  select max(d.d) from (select (p_month - interval '1 year')::date as d where p_from = 'year_before' union all select (p_month - interval '2 years')::date) d
  where d.d < date_trunc('month', private.org_today(p_org));
$$;

-- The months that start from an earlier year than was asked for: [{month, from}], null when there are none.
create function private.fin_budget_older(p_org uuid, p_year date, p_from text)
returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_agg(jsonb_build_object('month', m.m, 'from', m.s) order by m.m)
  from (select g as m, private.fin_budget_source(p_org, g, p_from) as s from private.fin_budget_months(p_year) g) m
  where p_from = 'year_before' and m.s < m.m - interval '1 year';
$$;

-- The same calendar month in the budget year.
create function private.fin_budget_same_month(p_month date, p_year date)
returns date
language sql immutable set search_path = '' as $$
  select (p_year + make_interval(months => ((extract(month from p_month) - extract(month from p_year))::integer + 12) % 12))::date;
$$;

-- Making one --------------------------------------------------------------------------------------------------------------

-- p: location_id, year (the calendar year it starts in), name, from (started_from), budget_id (for 'budget'), reason.
create function public.fin_start_budget(p_org uuid, p jsonb)
returns uuid
language plpgsql security definer set search_path = '' set lock_timeout = '5s' as $$
declare
  v_loc constant uuid := nullif(p ->> 'location_id', '')::uuid;
  v_from constant text := p ->> 'from';
  v_me constant uuid := (select auth.uid());
  v_year date; v_id uuid; o private.fin_budgets; m date; x record; v_names text[];
  v_reason constant text := nullif(btrim(p ->> 'reason'), '');
  v_notes jsonb;
begin
  perform private.require_finance(p_org, 'finance.budget', v_loc);
  v_year := make_date(private.fin_budget_number(p -> 'year', 2000, 2100)::integer, (private.fin_settings_of(p_org)).year_start_month, 1);
  if v_year is null or v_year not between private.org_today(p_org) - interval '2 years' and private.org_today(p_org) + interval '2 years' then
    raise exception 'Choose a year within two years of now.' using errcode = '22023';
  end if;
  if v_from is null or v_from not in ('year_before', 'two_years_before', 'budget', 'properties', 'file', 'empty') or (v_from = 'properties' and v_loc is not null) then
    raise exception 'Choose what the budget starts from.' using errcode = '22023';
  end if;
  if coalesce(char_length(btrim(p ->> 'name')), 0) not between 2 and 80 then raise exception 'Give the budget a name of 2 to 80 letters.' using errcode = '22023'; end if;
  if v_loc is not null and exists (select 1 from public.locations l where l.id = v_loc and l.archived_at is not null) then
    raise exception 'This property is closed.' using errcode = '22023';
  end if;
  if v_from in ('year_before', 'two_years_before') then
    begin
      for m in select private.fin_budget_source(p_org, g, v_from) from private.fin_budget_months(v_year) g loop
        if m is not null then perform private.fin_ensure(p_org, v_loc, m, m, null); end if;
      end loop;
    exception when lock_not_available then
      raise exception 'Finance is working out these months. Try again in a moment.' using errcode = '55P03';
    end;
  end if;
  perform private.fin_lock(p_org);
  if v_from = 'budget' then
    select * into o from private.fin_budgets b where b.id = nullif(p ->> 'budget_id', '')::uuid and b.organisation_id = p_org;
    if o.id is null or not private.fin_budget_can(o, 'finance.budget') then raise exception 'You do not have permission to do that.' using errcode = '42501'; end if;
  end if;
  if (select count(*) from private.fin_budgets b where b.organisation_id = p_org and b.location_id is not distinct from v_loc and b.year_start = v_year and b.status in ('draft', 'sent')) >= 20 then
    raise exception 'There are 20 drafts for this year already. Delete one first.' using errcode = '22023';
  end if;
  -- a version that changes the approved budget says why from the start
  if o.status = 'approved' and o.location_id is not distinct from v_loc and o.year_start = v_year and v_reason is null then
    raise exception 'Say why the approved budget changes.' using errcode = '22023';
  end if;
  if char_length(v_reason) not between 2 and 300 then raise exception 'Give a reason of 2 to 300 letters.' using errcode = '22023'; end if;

  insert into private.fin_budgets (organisation_id, location_id, year_start, name, version, started_from, based_on, author, authors, changed_by, reason, wage_people)
  values (p_org, v_loc, v_year, btrim(p ->> 'name'),
          1 + coalesce((select max(b.version) from private.fin_budgets b where b.organisation_id = p_org and b.location_id is not distinct from v_loc and b.year_start = v_year), 0),
          v_from, o.id, v_me, array(select distinct u from unnest(coalesce(o.authors, '{}') || o.author || v_me) u where u is not null), coalesce(o.changed_by, '{}'), v_reason,
          case when o.location_id is not distinct from v_loc then o.wage_people end)
  returning id into v_id;

  if v_from = 'budget' then
    -- A rise that started before the new year is in every month's amount, rounded once, and is not a rise any more. One that starts in the year or after
    -- it stays a rise from its own month, so no copy loses it. A property has no company tax, and nothing that the business pays itself.
    insert into private.fin_budget_lines (budget_id, month, area, line, how, base_pence, share_bp, pay, typed_by)
    select v_id, n.m, l.area, l.line, l.how, case when l.how <> 'typed' then l.base_pence else
        round(l.base_pence * (10000 + coalesce((select r.value from private.fin_budget_drivers r where r.budget_id = o.id and r.month < v_year and r.driver = private.fin_budget_rise(l.line, k.section, l.pay)), 0)) / 10000.0)::bigint end,
      l.share_bp, l.pay, l.typed_by
    from private.fin_budget_lines l join private.fin_lines k on k.key = l.line cross join lateral (select private.fin_budget_same_month(l.month, v_year)) n(m)
    where l.budget_id = o.id and (v_loc is null or (l.line <> 'tax' and l.area <> 'business'));
    v_notes := jsonb_build_object(
      'left_out', (select jsonb_agg(q.line order by q.sort) from (select distinct l.line, k.sort from private.fin_budget_lines l join private.fin_lines k on k.key = l.line
                   where l.budget_id = o.id and v_loc is not null and (l.line = 'tax' or l.area = 'business')) q),
      'rises', (select jsonb_agg(jsonb_build_object('rise', d.driver, 'from', d.month) order by d.driver) from private.fin_budget_drivers d
                where d.budget_id = o.id and d.driver like '%\_rise' and d.value > 0 and d.month < v_year),
      'to_fill', case when v_loc is null then o.notes -> 'to_fill' end)
      || case when o.year_start = v_year then jsonb_strip_nulls(jsonb_build_object('older', o.notes -> 'older', 'rises', o.notes -> 'rises')) else '{}' end;
    insert into private.fin_budget_drivers (budget_id, month, driver, value)
    select v_id, case when d.driver like '%\_rise' then d.month else private.fin_budget_same_month(d.month, v_year) end, d.driver, d.value
    from private.fin_budget_drivers d where d.budget_id = o.id and (d.driver not like '%\_rise' or d.month >= v_year);
    if o.year_start = v_year then
      insert into private.fin_budget_capital (budget_id, name, month, area, amount_pence)
      select v_id, c.name, c.month, c.area, c.amount_pence from private.fin_budget_capital c where c.budget_id = o.id;
    end if;
  elsif v_from = 'properties' then
    select string_agg(l.name, ', ' order by l.name) as missing into x from public.locations l
    where l.organisation_id = p_org and l.archived_at is null
      and not exists (select 1 from private.fin_budgets b where b.location_id = l.id and b.organisation_id = p_org and b.year_start = v_year and b.status = 'approved');
    if x.missing is not null then
      raise exception 'These properties have no approved budget for this year yet: %.', x.missing using errcode = '22023';
    end if;
    insert into private.fin_budget_lines (budget_id, month, area, line, base_pence, pay)
    select v_id, l.month, l.area, l.line, case when count(*) = count(l.amount_pence) then sum(l.amount_pence) end, private.fin_is_wage_line(l.line)
    from private.fin_budget_lines l join private.fin_budgets b on b.id = l.budget_id
    where b.organisation_id = p_org and b.location_id is not null and b.year_start = v_year and b.status = 'approved'
    group by l.month, l.area, l.line;
    update private.fin_budgets c set
      authors = array(select distinct u from private.fin_budgets b cross join lateral unnest(b.authors || b.author || v_me) u
                      where u is not null and b.organisation_id = p_org and b.location_id is not null and b.year_start = v_year and b.status = 'approved'),
      changed_by = array(select distinct u from private.fin_budgets b cross join lateral unnest(b.changed_by) u
                         where b.organisation_id = p_org and b.location_id is not null and b.year_start = v_year and b.status = 'approved')
    where c.id = v_id;
    insert into private.fin_budget_capital (budget_id, name, month, area, amount_pence)
    select v_id, c.name, c.month, c.area, c.amount_pence from private.fin_budget_capital c join private.fin_budgets b on b.id = c.budget_id
    where b.organisation_id = p_org and b.location_id is not null and b.year_start = v_year and b.status = 'approved';
    -- What the business pays itself is in no budget of a property. It is asked for beside what the properties have, and is only its own part.
    v_names := array(select k.key from private.fin_lines k where k.section not in ('sales', 'memo', 'unmatched') and exists (select 1 from public.locations a
                 where a.organisation_id = p_org and a.archived_at is null and private.fin_line_state(p_org, a.id, k.key, v_year) in ('business_wide', 'both')) order by k.sort);
    insert into private.fin_budget_lines (budget_id, month, area, line, pay)
    select v_id, g, 'business', n, false from unnest(v_names) n cross join private.fin_budget_months(v_year) g;
    v_notes := jsonb_build_object(
      'to_fill', case when cardinality(v_names) > 0 then to_jsonb(v_names) end,
      'older', (select jsonb_agg(distinct n.older) from private.fin_budgets b cross join lateral jsonb_array_elements(b.notes -> 'older') n(older)
                where b.organisation_id = p_org and b.location_id is not null and b.year_start = v_year and b.status = 'approved'));
  elsif v_from in ('year_before', 'two_years_before') then
    v_notes := jsonb_build_object('older', private.fin_budget_older(p_org, v_year, v_from));
    -- In a month with sales, a line without a record had none. In a month without them nothing is known, and it stays empty.
    insert into private.fin_budget_lines (budget_id, month, area, line, base_pence, pay)
    with f as materialized (
      select g as month, q.area, q.line, q.pence from private.fin_budget_months(v_year) g
      cross join lateral private.fin_budget_records(p_org, v_loc, private.fin_budget_source(p_org, g, v_from)) q)
    select v_id, g, k.area, k.line,
      case when s.line is not null then s.pence when exists (select 1 from f w where w.month = g and w.line like 'sales\_%' and w.pence is not null) then 0 end,
      private.fin_is_wage_line(k.line)
    from (select distinct f.area, f.line from f) k cross join private.fin_budget_months(v_year) g
    left join f s on s.area = k.area and s.line = k.line and s.month = g;
    -- no wages in any month: one line to fill in, not one for each part
    if not exists (select 1 from private.fin_budget_lines l where l.budget_id = v_id and l.line = 'wages' and l.base_pence is not null) then
      delete from private.fin_budget_lines l where l.budget_id = v_id and l.line = 'wages' and l.area <> 'shared';
    end if;
  end if;

  -- What every business has, and the sales this place makes: empty until somebody fills them in or takes them out. The approved budgets of the
  -- properties have answered that already.
  if v_from not in ('budget', 'properties') then
    insert into private.fin_budget_lines (budget_id, month, area, line, pay)
    select v_id, g.g, case when k.section = 'sales' then substr(k.key, 7) else 'shared' end, k.key, false
    from private.fin_lines k cross join private.fin_budget_months(v_year) g(g)
    where (k.needed or k.section = 'sales')
      and not exists (select 1 from private.fin_budget_lines l where l.budget_id = v_id and l.line = k.key)
      and (k.section <> 'sales' or not exists (select 1 from private.fin_budget_lines l where l.budget_id = v_id and l.line like 'sales\_%'))
      and exists (select 1 from public.locations a where a.organisation_id = p_org and (a.id = v_loc or (v_loc is null and a.archived_at is null))
                  and private.fin_line_state(p_org, a.id, k.key, v_year) not in ('not_used', case when v_loc is null then '' else 'business_wide' end)
                  and (k.section <> 'sales' or (select f.owner from private.fin_source(p_org, a.id, k.key, v_year) f) <> 'none'));
  end if;
  update private.fin_budgets b set notes = jsonb_strip_nulls(coalesce(v_notes, '{}')) where b.id = v_id;
  perform private.fin_budget_work_out(v_id);
  perform private.fin_audit(p_org, 'insert', 'fin_budgets', v_id, array['lines']);
  return v_id;
end;
$$;

-- Changing a draft --------------------------------------------------------------------------------------------------------

-- p_lines: [{area, line, how, months: [12 whole numbers or null], share_bp, drivers: {driver: [12]}, seen, remove}], all or nothing.
-- A line is saved whole. seen: the revision the person was looking at (null: it was not there). Amounts of others that the person cannot see are replaced
-- only with p_replace_hidden.
create function public.fin_save_budget_lines(p_org uuid, p_id uuid, p_lines jsonb, p_replace_hidden boolean default false)
returns void
language plpgsql security definer set search_path = '' set lock_timeout = '5s' as $$
declare
  b private.fin_budgets := private.require_budget(p_org, p_id);
  v_me constant uuid := (select auth.uid());
  v_whole constant boolean := private.fin_budget_can(b, 'finance.budget');
  v_mine constant text[] := private.fin_budget_my_parts(b);
  v_pay constant boolean := coalesce(private.fin_sees_pay(p_org), false);
  x jsonb; k private.fin_lines; v_area text; v_how text; v_now bigint; v_names text[]; v_name text; v_wage boolean;
begin
  if not v_whole and cardinality(v_mine) = 0 then raise exception 'You do not have permission to do that.' using errcode = '42501'; end if;
  if b.status <> 'draft' then raise exception 'This budget is not a draft any more, so it cannot be changed.' using errcode = '22023'; end if;
  if jsonb_typeof(p_lines) is distinct from 'array' or jsonb_array_length(p_lines) not between 1 and 250 then raise exception 'Nothing to save.' using errcode = '22023'; end if;
  for x in select * from jsonb_array_elements(p_lines) loop
    v_area := x ->> 'area';
    select * into k from private.fin_lines f where f.key = x ->> 'line';
    if k.key is null or v_area is null or v_area not in ('rooms', 'food_drink', 'events', 'spa', 'other', 'shared', 'business') or k.section in ('memo', 'unmatched')
       or (k.section = 'sales' and v_area <> substr(k.key, 7)) or (not k.by_area and v_area not in ('shared', 'business'))
       or (v_area = 'business' and b.location_id is not null)
       or (k.key = 'tax' and b.location_id is not null) then
      raise exception 'That line is not part of a budget.' using errcode = '22023';
    end if;
    if not v_whole then
      if v_area <> all (v_mine) then raise exception 'You do not have permission to do that.' using errcode = '42501'; end if;
      if exists (select 1 from private.fin_budget_parts p where p.budget_id = p_id and p.area = v_area and p.ready_at is not null) then
        raise exception 'You said that your part is ready. Open it again to change it.' using errcode = '22023';
      end if;
    end if;
    v_wage := private.fin_is_wage_line(k.key);
    select max(l.revision) into v_now from private.fin_budget_lines l where l.budget_id = p_id and l.area = v_area and l.line = k.key;
    if v_now is distinct from private.fin_budget_number(x -> 'seen', 0, 1e15) then
      raise exception 'Somebody else has changed this line since you opened it. Load the page again to see it.' using errcode = '22023';
    end if;
    if v_wage and not v_pay and exists (select 1 from private.fin_budget_lines l where l.budget_id = p_id and l.area = v_area and l.line = k.key
                                          and l.amount_pence is not null and (l.pay or l.typed_by is distinct from v_me)) then
      if coalesce((x ->> 'remove')::boolean, false) then raise exception 'Only somebody who can see pay can take these wages out.' using errcode = '22023'; end if;
      if not coalesce(p_replace_hidden, false) then
        raise exception 'This line has wages that you cannot see. Confirm that yours replace them.' using errcode = '22023', detail = 'hidden_wages';
      end if;
    end if;
    -- a wage line that somebody without pay access takes out would show in the total of the others, so it stays without amounts
    if coalesce((x ->> 'remove')::boolean, false) then
      if v_wage and not v_pay and exists (select 1 from private.fin_budget_lines l where l.budget_id = p_id and private.fin_is_wage_line(l.line) and l.pay) then
        raise exception 'Only somebody who can see pay can take these wages out.' using errcode = '22023';
      end if;
      delete from private.fin_budget_lines l where l.budget_id = p_id and l.area = v_area and l.line = k.key;
      v_how := null;
    else
      v_how := coalesce(x ->> 'how', 'typed');
      if v_how not in ('typed', 'drivers', 'share') or (v_how = 'drivers' and k.key not in ('sales_rooms', 'sales_food_drink', 'sales_events', 'sales_spa'))
         or (v_how = 'share' and (k.section not in ('stock', 'direct', 'shared') or coalesce(x -> 'share_bp', 'null') = 'null')) then
        raise exception 'This line cannot be worked out that way.' using errcode = '22023';
      end if;
      if v_how = 'typed' and (jsonb_typeof(x -> 'months') is distinct from 'array' or jsonb_array_length(x -> 'months') <> 12) then
        raise exception 'A line needs its twelve months.' using errcode = '22023';
      end if;
      insert into private.fin_budget_lines as l (budget_id, month, area, line, how, base_pence, share_bp, pay, typed_by, revision)
      select p_id, g.g, v_area, k.key, v_how, case when v_how = 'typed' then private.fin_budget_number(x -> 'months' -> (g.n - 1)::integer, -1e11, 1e11) end,
        case when v_how = 'share' then private.fin_budget_number(x -> 'share_bp', 0, 10000) end, v_wage and v_pay, v_me, b.revision + 1
      from private.fin_budget_months(b.year_start) with ordinality g(g, n)
      on conflict (budget_id, area, line, month) do update set how = excluded.how, base_pence = excluded.base_pence, share_bp = excluded.share_bp,
        pay = excluded.pay, typed_by = excluded.typed_by, revision = excluded.revision;
    end if;
    -- what drives these sales goes with the line
    v_names := case k.key when 'sales_rooms' then array['rooms_available', 'rooms_sold_bp', 'room_rate'] when 'sales_food_drink' then array['covers', 'spend_per_head']
                          when 'sales_events' then array['events', 'value_per_event'] when 'sales_spa' then array['treatments', 'value_per_treatment'] else '{}' end;
    delete from private.fin_budget_drivers d where d.budget_id = p_id and d.driver = any (v_names);
    if v_how = 'drivers' then
      foreach v_name in array v_names loop
        if jsonb_typeof(x -> 'drivers' -> v_name) is distinct from 'array' or jsonb_array_length(x -> 'drivers' -> v_name) <> 12 then
          raise exception 'A line needs its twelve months.' using errcode = '22023';
        end if;
        insert into private.fin_budget_drivers (budget_id, month, driver, value)
        select p_id, y.month, v_name, y.value from (
          select g.g as month, private.fin_budget_number(x -> 'drivers' -> v_name -> (g.n - 1)::integer, 0,
                   case when v_name = 'rooms_sold_bp' then 10000 when v_name in ('room_rate', 'spend_per_head', 'value_per_event', 'value_per_treatment') then 100000000 else 1000000 end) as value
          from private.fin_budget_months(b.year_start) with ordinality g(g, n)) y where y.value is not null;
      end loop;
    end if;
  end loop;
  update private.fin_budgets c set revision = c.revision + 1 where c.id = p_id;
  update private.fin_budget_parts q set revision = b.revision + 1 where q.budget_id = p_id and q.area in (select y ->> 'area' from jsonb_array_elements(p_lines) y);
  perform private.fin_budget_changed(p_id);
  perform private.fin_audit(p_org, 'update', 'fin_budgets', p_id, array(select distinct (y ->> 'line') from jsonb_array_elements(p_lines) y));
exception
  when numeric_value_out_of_range or check_violation then raise exception 'One of the amounts is too large.' using errcode = '22023';
end;
$$;

-- p: name, price_rise_bp and price_rise_from, energy_rise_…, and for somebody who can see pay pay_rise_… and wage_people. Only the keys given are changed;
-- a rise of null takes it away. seen: assumed_at.
create function public.fin_save_budget_assumptions(p_org uuid, p_id uuid, p jsonb)
returns void
language plpgsql security definer set search_path = '' set lock_timeout = '5s' as $$
declare
  b private.fin_budgets := private.require_budget_draft(p_org, p_id);
  k text; v_bp bigint; v_month date;
begin
  if (p ? 'pay_rise_bp' or p ? 'wage_people') and not coalesce(private.fin_sees_pay(p_org), false) then
    raise exception 'Only somebody who can see pay can change that.' using errcode = '42501';
  end if;
  if b.assumed_at is distinct from private.fin_budget_number(p -> 'seen', 0, 1e15) then
    raise exception 'Somebody else has changed this since you opened it. Load the page again to see it.' using errcode = '22023';
  end if;
  if p ? 'name' and coalesce(char_length(btrim(p ->> 'name')), 0) not between 2 and 80 then raise exception 'Give the budget a name of 2 to 80 letters.' using errcode = '22023'; end if;
  foreach k in array array['pay_rise', 'price_rise', 'energy_rise'] loop
    if not p ? (k || '_bp') then continue; end if;
    v_bp := private.fin_budget_number(p -> (k || '_bp'), 0, 10000);
    -- a rise after this year is only kept for a later copy: it goes when another one takes its place
    delete from private.fin_budget_drivers d where d.budget_id = p_id and d.driver = k and (v_bp > 0 or d.month < b.year_start + interval '1 year');
    if coalesce(v_bp, 0) = 0 then continue; end if;
    v_month := (p ->> (k || '_from'))::date;
    if v_month is null or v_month not in (select private.fin_budget_months(b.year_start)) then raise exception 'Choose the month the rise starts in.' using errcode = '22023'; end if;
    insert into private.fin_budget_drivers (budget_id, month, driver, value) values (p_id, v_month, k, v_bp);
  end loop;
  update private.fin_budgets c set revision = c.revision + 1, assumed_at = c.revision + 1, name = coalesce(btrim(p ->> 'name'), c.name),
    wage_people = case when p ? 'wage_people' then private.fin_budget_number(p -> 'wage_people', 1, 100000) else c.wage_people end
  where c.id = p_id;
  update private.fin_budget_parts q set revision = b.revision + 1 where q.budget_id = p_id;   -- a rise changes the amounts of every part
  perform private.fin_budget_changed(p_id);
  perform private.fin_audit(p_org, 'update', 'fin_budgets', p_id, array(select f from jsonb_object_keys(p) f where f <> 'seen'));
end;
$$;

-- p: id (to change one), name, month, area, amount_pence, remove.
create function public.fin_save_budget_purchase(p_org uuid, p_id uuid, p jsonb)
returns void
language plpgsql security definer set search_path = '' set lock_timeout = '5s' as $$
declare
  b private.fin_budgets := private.require_budget_draft(p_org, p_id);
  v_item constant uuid := nullif(p ->> 'id', '')::uuid;
  v_month constant date := (p ->> 'month')::date;
begin
  if v_item is not null and not exists (select 1 from private.fin_budget_capital c where c.id = v_item and c.budget_id = p_id) then
    raise exception 'That purchase is no longer in the budget.' using errcode = '22023';
  end if;
  if coalesce((p ->> 'remove')::boolean, false) then
    delete from private.fin_budget_capital c where c.id = v_item;
  else
    if coalesce(char_length(btrim(p ->> 'name')), 0) not between 2 and 120 then raise exception 'Say what will be bought, in 2 to 120 letters.' using errcode = '22023'; end if;
    if v_month is null or v_month not in (select private.fin_budget_months(b.year_start)) then raise exception 'Choose a month of the budget year.' using errcode = '22023'; end if;
    if v_item is null and (select count(*) from private.fin_budget_capital c where c.budget_id = p_id) >= 200 then raise exception 'A budget can have up to 200 purchases.' using errcode = '22023'; end if;
    insert into private.fin_budget_capital (id, budget_id, name, month, area, amount_pence)
    values (coalesce(v_item, gen_random_uuid()), p_id, btrim(p ->> 'name'), v_month, coalesce(p ->> 'area', 'shared'), coalesce(private.fin_budget_number(p -> 'amount_pence', 1, 1e11), 0))
    on conflict (id) do update set name = excluded.name, month = excluded.month, area = excluded.area, amount_pence = excluded.amount_pence;
  end if;
  update private.fin_budgets c set revision = c.revision + 1 where c.id = p_id;
  perform private.fin_budget_changed(p_id);
  perform private.fin_audit(p_org, 'update', 'fin_budgets', p_id, array['purchases']);
exception
  when check_violation then raise exception 'Enter an amount above £0.' using errcode = '22023';
end;
$$;

-- Departments ----------------------------------------------------------------------------------------------------------------

-- Who can fill in a part: people with finance.budget who work in, or cover, a department of that part.
create function private.fin_budget_people(b private.fin_budgets)
returns table (area text, department_id uuid, department text, user_id uuid, person text)
language sql stable security definer set search_path = '' as $$
  select f.area, d.id, d.name, m.user_id, coalesce(nullif(btrim(pr.full_name), ''), 'No name')
  from private.fin_department_areas f
  join public.departments d on d.id = f.department_id and d.organisation_id = b.organisation_id and d.archived_at is null
    and (b.location_id is null or d.location_id = b.location_id)
  join public.memberships m on m.organisation_id = b.organisation_id and m.status = 'active'
  join public.profiles pr on pr.id = m.user_id
  where f.organisation_id = b.organisation_id and f.area <> 'shared'
    and exists (select 1 from public.role_permissions rp where rp.role_id = m.role_id and rp.permission_key = 'finance.budget')
    and exists (select 1 from public.employee_assignments a where a.membership_id = m.id and a.department_id = d.id);
$$;

create function public.fin_ask_budget_part(p_org uuid, p_id uuid, p_area text, p_department uuid, p_person uuid)
returns void
language plpgsql security definer set search_path = '' set lock_timeout = '5s' as $$
declare b private.fin_budgets := private.require_budget_draft(p_org, p_id);
begin
  if p_department is null then
    delete from private.fin_budget_parts p where p.budget_id = p_id and p.area = p_area;
  else
    if not exists (select 1 from private.fin_budget_people(b) q where q.area = p_area and q.department_id = p_department and q.user_id = p_person) then
      raise exception 'Choose somebody in that department whose role can draft budgets.' using errcode = '22023';
    end if;
    insert into private.fin_budget_parts (budget_id, area, department_id, assigned_to) values (p_id, p_area, p_department, p_person)
    on conflict (budget_id, area) do update set department_id = excluded.department_id, assigned_to = excluded.assigned_to, ready_at = null;
    perform private.notify(p_org, p_person, 'finance.budget_part', 'A budget needs your part', 'Fill in your department''s lines and mark them ready.', '/finance/budgets/' || p_id);
  end if;
  perform private.fin_audit(p_org, 'update', 'fin_budgets', p_id, array['parts']);
end;
$$;

-- p_seen: the revision of the part that the person was shown. It moves with every line saved or taken out, and with the rises.
create function public.fin_ready_budget_part(p_org uuid, p_id uuid, p_area text, p_ready boolean, p_seen bigint default null)
returns void
language plpgsql security definer set search_path = '' set lock_timeout = '5s' as $$
declare b private.fin_budgets := private.require_budget(p_org, p_id); v_now bigint;
begin
  if not private.fin_budget_can(b, 'finance.budget') and (p_area = any (private.fin_budget_my_parts(b))) is not true then
    raise exception 'You do not have permission to do that.' using errcode = '42501';
  end if;
  if b.status <> 'draft' then raise exception 'This budget cannot be changed now.' using errcode = '22023'; end if;
  select q.revision into v_now from private.fin_budget_parts q where q.budget_id = p_id and q.area = p_area;
  if v_now is null then raise exception 'Nobody was asked for this part.' using errcode = '22023'; end if;
  perform private.fin_budget_check_seen(v_now, p_seen);
  if p_ready and exists (select 1 from private.fin_budget_lines l where l.budget_id = p_id and l.area = p_area and l.amount_pence is null) then
    raise exception 'Fill in every month first, or take the line out.' using errcode = '22023';
  end if;
  update private.fin_budget_parts p set ready_at = case when p_ready then now() end where p.budget_id = p_id and p.area = p_area;
  if p_ready then
    perform private.notify(p_org, b.author, 'finance.budget_part', 'A part of your budget is ready', b.name, '/finance/budgets/' || p_id);
  end if;
  perform private.fin_audit(p_org, 'update', 'fin_budgets', p_id, array['parts']);
end;
$$;

-- Sending and approving ----------------------------------------------------------------------------------------------------

-- p_to: 'sent', 'draft' (taken back, or returned with a reason) or 'approved'.
-- p_seen: the budget's revision on the page the person was looking at.
-- p_confirm: needed when the approval has something to say for itself; the error's detail names what (alone, changed, unseen).
create function public.fin_move_budget(p_org uuid, p_id uuid, p_to text, p_reason text default null, p_confirm boolean default false, p_seen bigint default null)
returns void
language plpgsql security definer set search_path = '' set lock_timeout = '5s' as $$
declare
  b private.fin_budgets := private.require_budget(p_org, p_id);
  v_me constant uuid := (select auth.uid());
  v_reason constant text := nullif(btrim(p_reason), '');
  v_own constant boolean := private.fin_budget_own(b);
  v_back constant boolean := v_me in (b.author, b.sent_by) is true and private.fin_budget_can(b, 'finance.budget');
  v_names text; v_alone boolean; v_unseen boolean; v_changed boolean; o private.fin_budgets; x record;
begin
  -- the permission and the place first, with the same words as for a budget that does not exist
  if not (case p_to when 'sent' then private.fin_budget_can(b, 'finance.budget') when 'approved' then private.fin_budget_can(b, 'finance.approve_budget')
                   when 'draft' then v_back or private.fin_budget_can(b, 'finance.approve_budget')
                   else private.fin_budget_can(b, 'finance.budget') or private.fin_budget_can(b, 'finance.approve_budget') end) then
    raise exception 'You do not have permission to do that.' using errcode = '42501';
  end if;
  perform private.fin_budget_check_seen(b.revision, p_seen);
  if char_length(v_reason) not between 2 and 300 then raise exception 'Give a reason of 2 to 300 letters.' using errcode = '22023'; end if;
  if p_to = 'sent' then
    b := private.require_budget_draft(p_org, p_id);
    select string_agg(distinct l.line, ', ') into v_names from private.fin_budget_lines l where l.budget_id = p_id and l.amount_pence is null;
    if v_names is not null then
      raise exception 'Some lines are not filled in yet. Fill them in, or take them out.' using errcode = '22023', detail = v_names;
    end if;
    if not exists (select 1 from private.fin_budget_lines l where l.budget_id = p_id and l.line like 'sales\_%') then
      raise exception 'A budget needs sales.' using errcode = '22023';
    end if;
    update private.fin_budgets c set status = 'sent', sent_by = v_me, sent_at = now(), returned_reason = null, revision = c.revision + 1 where c.id = p_id returning * into b;
    for x in
      select m.user_id from public.memberships m
      where m.organisation_id = p_org and m.status = 'active' and m.user_id is distinct from b.author
        and (m.user_id <> all (b.authors) or not private.fin_budget_other_approver(b))   -- those who made some of it only when nobody else can
        and exists (select 1 from public.role_permissions rp where rp.role_id = m.role_id and rp.permission_key = 'finance.approve_budget')
        and (exists (select 1 from public.role_permissions rp where rp.role_id = m.role_id and rp.permission_key = 'locations.access_all')
             or (b.location_id is not null and exists (select 1 from public.employee_assignments a where a.membership_id = m.id and a.location_id = b.location_id
                 and (a.department_id is null or exists (select 1 from public.role_permissions rp where rp.role_id = m.role_id and rp.permission_key = 'departments.access_all')))))
    loop
      perform private.notify(p_org, x.user_id, 'finance.budget_sent', 'A budget is waiting for approval', b.name, '/finance/budgets/' || p_id);
    end loop;
  elsif p_to = 'draft' then
    if b.status <> 'sent' then raise exception 'Only a budget that is waiting for approval can go back.' using errcode = '22023'; end if;
    -- taking one's own back needs no reason
    if not v_back and v_reason is null then raise exception 'Say what needs to change.' using errcode = '22023'; end if;
    update private.fin_budgets c set status = 'draft', sent_by = null, sent_at = null, returned_reason = v_reason, revision = c.revision + 1 where c.id = p_id;
    perform private.notify(p_org, u.u, 'finance.budget_returned', 'Your budget was returned', b.name, '/finance/budgets/' || p_id)
    from (select distinct y as u from unnest(array[b.author, b.sent_by]) y where y is not null) u;
  elsif p_to = 'approved' then
    if b.status <> 'sent' then raise exception 'A budget is sent for approval first.' using errcode = '22023'; end if;
    if v_own and private.fin_budget_other_approver(b) then
      raise exception 'You made or sent this budget, or made one it was copied from, so somebody else approves it.' using errcode = '22023';
    end if;
    v_alone := v_own;
    v_changed := not v_own and v_me = any (b.changed_by);
    v_unseen := exists (select 1 from private.fin_budget_seen(p_id, null) s where s.status = 'hidden');
    if (v_alone or v_changed or v_unseen) and not coalesce(p_confirm, false) then
      raise exception 'Confirm how this budget is approved.' using errcode = '22023',
        detail = concat_ws(', ', case when v_alone then 'alone' end, case when v_changed then 'changed' end, case when v_unseen then 'unseen' end);
    end if;
    select * into o from private.fin_budgets c where c.organisation_id = p_org and c.location_id is not distinct from b.location_id and c.year_start = b.year_start and c.status = 'approved';
    if o.id is not null then
      if coalesce(b.reason, v_reason) is null then raise exception 'There is an approved budget for this year. Say why this one replaces it.' using errcode = '22023', detail = 'reason'; end if;
      update private.fin_budgets c set status = 'replaced' where c.id = o.id;
    end if;
    select w.why, w.months into x from private.fin_budget_wages(b) w;
    update private.fin_budgets c set status = 'approved', wages_why = x.why, wage_months = x.months, approved_by = v_me, approved_at = now(), approved_alone = v_alone, approved_changed = v_changed, approved_unseen = v_unseen,
      reason = case when o.id is not null then coalesce(c.reason, v_reason) else c.reason end, revision = c.revision + 1 where c.id = p_id;
    perform private.notify(p_org, u.u, 'finance.budget_approved', 'A budget was approved', b.name, '/finance/budgets/' || p_id)
    from (select distinct y as u from unnest(array[b.author, b.sent_by]) y where y is not null) u;
  else
    raise exception 'Choose what happens to the budget.' using errcode = '22023';
  end if;
  perform private.fin_audit(p_org, 'update', 'fin_budgets', p_id, array['status', p_to] || case when v_alone then array['approved_alone'] else '{}' end
    || case when v_changed then array['approved_changed'] else '{}' end || case when v_unseen then array['approved_unseen'] else '{}' end);
end;
$$;

-- A draft only: what was approved stays.
create function public.fin_delete_budget(p_org uuid, p_id uuid, p_seen bigint default null)
returns void
language plpgsql security definer set search_path = '' set lock_timeout = '5s' as $$
declare b private.fin_budgets := private.require_budget_draft(p_org, p_id);
begin
  perform private.fin_budget_check_seen(b.revision, p_seen);
  delete from private.fin_budgets c where c.id = b.id;
  perform private.fin_audit(p_org, 'delete', 'fin_budgets', b.id, array['draft']);
end;
$$;

-- Reading --------------------------------------------------------------------------------------------------------------------

create function private.fin_budget_head(b private.fin_budgets, p_whole boolean)
returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', b.id, 'location_id', b.location_id, 'year_start', b.year_start, 'name', b.name, 'version', b.version, 'status', b.status,
      'created_at', b.created_at, 'author', (select p.full_name from public.profiles p where p.id = b.author), 'whole', p_whole, 'my_parts', to_jsonb(private.fin_budget_my_parts(b)))
    || case when not p_whole then '{}' else jsonb_build_object('started_from', b.started_from, 'reason', b.reason, 'returned_reason', b.returned_reason,
      'sent_at', b.sent_at, 'sent_by', (select p.full_name from public.profiles p where p.id = b.sent_by),
      'approved_at', b.approved_at, 'approved_by', (select p.full_name from public.profiles p where p.id = b.approved_by),
      'approved_alone', b.approved_alone, 'approved_changed', b.approved_changed, 'approved_unseen', b.approved_unseen,
      'parts', (select count(*) from private.fin_budget_parts p where p.budget_id = b.id), 'ready', (select count(p.ready_at) from private.fin_budget_parts p where p.budget_id = b.id)) end;
$$;

-- Whether the caller reads the whole budget. Somebody who only has finance.view reads approved ones, not the drafts.
create function private.fin_budget_reads(b private.fin_budgets)
returns boolean
language sql stable security definer set search_path = '' as $$
  select private.fin_budget_can(b, 'finance.budget') or private.fin_budget_can(b, 'finance.approve_budget')
      or (b.status in ('approved', 'replaced') and private.fin_budget_can(b, 'finance.view'));
$$;

-- Every budget the caller can open, without amounts.
create function public.fin_budget_list(p_org uuid)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not coalesce(private.fin_can(p_org, 'finance.view') or private.fin_can(p_org, 'finance.budget') or private.fin_can(p_org, 'finance.approve_budget'), false) then
    raise exception 'You do not have permission to do that.' using errcode = '42501';
  end if;
  return (select coalesce(jsonb_agg(private.fin_budget_head(b, r.whole) order by b.year_start desc, b.version desc), '[]')
          from private.fin_budgets b cross join lateral (select private.fin_budget_reads(b) as whole) r
          where b.organisation_id = p_org and (r.whole or cardinality(private.fin_budget_my_parts(b)) > 0));
end;
$$;

create function public.fin_budget(p_org uuid, p_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  b private.fin_budgets; v_whole boolean; v_mine text[]; v_areas text[]; v_pay boolean; v_edit boolean; v_approve boolean;
begin
  select * into b from private.fin_budgets x where x.id = p_id and x.organisation_id = p_org;
  if b.id is not null then v_whole := private.fin_budget_reads(b); v_mine := private.fin_budget_my_parts(b); end if;
  if b.id is null or not (v_whole or cardinality(v_mine) > 0) then raise exception 'You do not have permission to do that.' using errcode = '42501'; end if;
  v_areas := case when not v_whole then v_mine end;
  v_pay := coalesce(private.fin_sees_pay(p_org), false);
  v_edit := private.fin_budget_can(b, 'finance.budget');
  v_approve := private.fin_budget_can(b, 'finance.approve_budget');
  return private.fin_budget_head(b, v_whole) || jsonb_build_object(
    'sees_pay', v_pay,
    'lines', (select coalesce(jsonb_agg(to_jsonb(s) order by k.sort, s.area, s.month), '[]') from private.fin_budget_seen(b.id, v_areas) s join private.fin_lines k on k.key = s.line),
    'drivers', (select coalesce(jsonb_agg(jsonb_build_object('driver', d.driver, 'month', d.month, 'value', d.value) order by d.driver, d.month), '[]')
                from private.fin_budget_drivers d where d.budget_id = b.id and (d.driver <> 'pay_rise' or v_pay) and d.month < b.year_start + interval '1 year'
                  and (v_whole or d.driver like '%\_rise' or case when d.driver like 'room%' then 'rooms' when d.driver in ('covers', 'spend_per_head') then 'food_drink'
                        when d.driver in ('events', 'value_per_event') then 'events' else 'spa' end = any (v_mine))),
    'part_list', (select coalesce(jsonb_agg(jsonb_build_object('area', p.area, 'department', d.name, 'person', pr.full_name, 'person_id', case when v_whole then p.assigned_to end, 'ready_at', p.ready_at, 'revision', p.revision) order by p.area), '[]')
              from private.fin_budget_parts p join public.departments d on d.id = p.department_id join public.profiles pr on pr.id = p.assigned_to
              where p.budget_id = b.id and (v_whole or p.area = any (v_mine))))
    || case when not v_whole then '{}' else jsonb_build_object(
      'purchases', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'month', c.month, 'area', c.area, 'amount_pence', c.amount_pence) order by c.month, c.name), '[]')
                    from private.fin_budget_capital c where c.budget_id = b.id),
      'assumed_at', b.assumed_at,
      'revision', b.revision,
      'notes', jsonb_strip_nulls(b.notes || jsonb_build_object(
        'rises', (select jsonb_agg(x) from jsonb_array_elements(b.notes -> 'rises') x where v_pay or x ->> 'rise' <> 'pay_rise'),
        'later', (select jsonb_agg(jsonb_build_object('rise', d.driver, 'from', d.month) order by d.driver) from private.fin_budget_drivers d
                  where d.budget_id = b.id and d.month >= b.year_start + interval '1 year' and (v_pay or d.driver <> 'pay_rise')))),
      -- which approved budget each month is used from, when another one covers some of the same months
      'used', case when b.status = 'approved' and exists (select 1 from private.fin_budgets c where c.organisation_id = p_org and c.location_id is not distinct from b.location_id and c.status = 'approved' and c.id <> b.id
                     and c.year_start < b.year_start + interval '1 year' and b.year_start < c.year_start + interval '1 year') then
        (select jsonb_agg(jsonb_build_object('month', g, 'id', c.id, 'name', c.name, 'version', c.version) order by g)
         from private.fin_budget_months(b.year_start) g join private.fin_budgets c on c.id = private.fin_budget_of(p_org, b.location_id, g)) end,
      'wage_people', case when v_pay then b.wage_people end,
      'can_edit', v_edit and b.status = 'draft',
      'can_take_back', v_edit and b.status = 'sent' and (select auth.uid()) in (b.author, b.sent_by) is true,
      'can_return', v_approve and b.status = 'sent',
      'approve', case when not v_approve or b.status <> 'sent' then 'no' when not private.fin_budget_own(b) then 'yes'
                      when private.fin_budget_other_approver(b) then 'someone_else' else 'alone' end,
      'approver_changed', (select auth.uid()) = any (b.changed_by),
      'replaces', b.status in ('draft', 'sent') and exists (select 1 from private.fin_budgets c where c.organisation_id = p_org and c.location_id is not distinct from b.location_id
                    and c.year_start = b.year_start and c.status = 'approved'),
      'people', case when v_edit and b.status = 'draft' then (select coalesce(jsonb_agg(to_jsonb(q) order by q.area, q.department, q.person), '[]') from private.fin_budget_people(b) q) else '[]' end) end;
end;
$$;

-- The approved budgets for the months of the profit and loss: one for each month, its rows, and which budgets they come from.
create function public.fin_budget_rows(p_org uuid, p_location uuid, p_from date, p_to date)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_finance(p_org, 'finance.view', p_location);
  perform private.fin_check_day(p_from), private.fin_check_day(p_to);
  if p_from is null or p_to is null or p_to < p_from or p_to >= p_from + interval '13 months' then raise exception 'Choose up to 13 months.' using errcode = '22023'; end if;
  return (
    with m as (select g::date as month, private.fin_budget_of(p_org, p_location, g::date) as id from generate_series(date_trunc('month', p_from), p_to, interval '1 month') g),
    b as (select x.* from private.fin_budgets x where x.id in (select m.id from m))
    select jsonb_build_object(
      'budgets', (select coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'name', b.name, 'version', b.version, 'year_start', b.year_start) order by b.year_start), '[]') from b),
      'rows', (select coalesce(jsonb_agg(jsonb_build_object('month', s.month, 'area', case s.area when 'business' then 'shared' else s.area end, 'line', s.line, 'amount_pence', s.amount_pence, 'status', s.status, 'source', s.source) order by s.month, k.sort, s.area), '[]')
               from b cross join lateral private.fin_budget_seen(b.id, null) s join private.fin_lines k on k.key = s.line
               where (s.month, b.id) in (select m.month, m.id from m)),
      -- what the sales are worked out from, for the key figures; not once somebody typed the sales instead
      'drivers', (select coalesce(jsonb_agg(jsonb_build_object('month', d.month, 'driver', d.driver, 'value', d.value) order by d.month, d.driver), '[]')
                  from m join private.fin_budget_drivers d on d.budget_id = m.id and d.month = m.month and d.driver in ('rooms_available', 'rooms_sold_bp', 'covers')
                  where exists (select 1 from private.fin_budget_lines l where l.budget_id = m.id and l.month = m.month and l.how = 'drivers'
                                and l.line = case when d.driver = 'covers' then 'sales_food_drink' else 'sales_rooms' end)),
      -- a business's budget that was added up from its properties: the parts that each property's own budget has a cost in, without
      -- amounts, so that a part of the business is not compared when one property has that cost elsewhere
      'placed', (with recursive o as (select b.id, b.based_on, b.started_from from b where b.location_id is null
                                      union select x.id, x.based_on, x.started_from from o join private.fin_budgets x on x.id = o.based_on where o.started_from = 'budget')
                 select coalesce(jsonb_agg(distinct jsonb_build_object('location_id', x.location_id, 'line', l.line, 'area', l.area)), '[]')
                 from m join private.fin_budgets x on x.organisation_id = p_org and x.location_id is not null and x.status = 'approved' and private.fin_budget_of(p_org, x.location_id, m.month) = x.id
                 join private.fin_budget_lines l on l.budget_id = x.id and l.month = m.month and l.amount_pence <> 0
                 join private.fin_lines k on k.key = l.line and k.section in ('stock', 'wages', 'direct')
                 where p_location is null and exists (select 1 from o where o.started_from = 'properties')
                   and (k.section <> 'wages' or coalesce((select private.fin_sees_pay(p_org)), false)))));
end;
$$;

-- What an approved budget has and nobody has entered: costs with a budget above £0 in a month without any row for that line. It is not
-- £0, so it is never better than the budget. location_id null: the business itself; anywhere: the budget of the whole business does
-- not say where. Not asked for: a cost that the set-up says is not used or that the business pays, a month from accounts (they are
-- complete), a cost somebody said was nothing. Names of lines only; those of pay for
-- somebody who can see pay (for the others, everything that contains them comes from a release or is hidden).
create function public.fin_unentered(p_org uuid, p_location uuid, p_from date, p_to date)
returns table (location_id uuid, anywhere boolean, month date, line text, area text)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare v_pay boolean;
begin
  perform private.require_finance(p_org, 'finance.view', p_location);
  perform private.fin_check_months(p_org, p_from, p_to, 13);
  v_pay := coalesce(private.fin_sees_pay(p_org), false);
  return query
  with z as materialized (
    select s.location_id, s.month from private.fin_scope(p_org, p_location, p_from, p_to) s where s.month <= private.org_today(p_org)
  ), r as materialized (
    select z.location_id, z.month, k.line, k.source ~ '^accounts' or k.source = 'not_in_accounts' as accounts
    from z left join private.fin_latest_months(p_org) m on m.location_id is not distinct from z.location_id and m.month = z.month
    cross join lateral (
      select a.line, a.source from jsonb_populate_recordset(null::private.fin_row, case when m.status = 'locked' then m.rows else '[]' end) a
      union all select b.line, b.source from private.fin_rows_of(p_org, z.location_id, z.month) b where m.status is distinct from 'locked') k
  ), b as (
    select z.location_id, false as anywhere, z.month, l.line, l.area
    from z join private.fin_budget_lines l on l.budget_id = private.fin_budget_of(p_org, z.location_id, z.month) and l.month = z.month and l.amount_pence > 0
    where z.location_id is not null
    union all
    -- the budget of the whole business: its own costs, and those that it holds for its properties
    select null, l.area <> 'business', z.month, l.line, case l.area when 'business' then 'shared' else l.area end
    from z join private.fin_budget_lines l on l.budget_id = private.fin_budget_of(p_org, null, z.month) and l.month = z.month and l.amount_pence > 0
    where z.location_id is null
  ), o as (
    select distinct b.* from b join private.fin_lines k on k.key = b.line and k.section not in ('sales', 'memo', 'unmatched')
    where (k.section <> 'wages' or v_pay)
      and not exists (select 1 from r where r.month = b.month and r.accounts and (r.location_id is null or r.location_id is not distinct from b.location_id))
      and not exists (select 1 from r where r.month = b.month and r.line = b.line and (b.anywhere or r.location_id is not distinct from b.location_id))
      and case when b.anywhere
            -- somebody has to have it
            then not exists (select 1 from z where z.month = b.month and z.location_id is not null) or exists (
              select 1 from z cross join lateral private.fin_source(p_org, z.location_id, coalesce(private.fin_line_figure(b.line), ''), z.month) s
              where z.month = b.month and z.location_id is not null and s.owner <> 'none' and private.fin_line_state(p_org, z.location_id, b.line, z.month) <> 'not_used'
                and not exists (select 1 from r where r.month = b.month and r.accounts and r.location_id = z.location_id))
            when b.location_id is null then private.fin_line_state(p_org, null, b.line, b.month) = 'used'
            else private.fin_line_state(p_org, b.location_id, b.line, b.month) in ('used', 'both')
              and coalesce((select s.owner from private.fin_source(p_org, b.location_id, private.fin_line_figure(b.line), b.month) s), '') <> 'none' end
  )
  select o.location_id, o.anywhere, o.month, o.line, o.area from o
  where not (o.anywhere and exists (select 1 from o x where not x.anywhere and x.month = o.month and x.line = o.line))
  order by o.month, o.location_id nulls first, o.line, o.area;
end;
$$;

-- The Rota ------------------------------------------------------------------------------------------------------------------

-- The wages of an approved budget as weekly labour budgets, for a person to accept. Each month is spread over its days, so the
-- weeks add up to the months; only whole weeks that have not started, of the months that this budget is used for. Without p_accept nothing is changed.
-- Weeks that have a budget in the Rota keep it, unless p_replace. Employer costs and agency are not in it: the Rota does not count them.
create function public.fin_budget_to_rota(p_org uuid, p_id uuid, p_accept boolean default false, p_replace boolean default false)
returns table (week_start date, amount_pence bigint, now_pence bigint)
language plpgsql security definer set search_path = '' set lock_timeout = '5s' as $$
#variable_conflict use_column
declare b private.fin_budgets;
begin
  -- nobody else holds the business up
  if not coalesce(private.fin_can(p_org, 'finance.budget'), false) or not coalesce(private.fin_sees_pay(p_org), false) then
    raise exception 'You do not have permission to do that.' using errcode = '42501';
  end if;
  perform private.fin_lock(p_org);
  select * into b from private.fin_budgets x where x.id = p_id and x.organisation_id = p_org;
  if b.id is null or not private.fin_budget_can(b, 'finance.budget') or not coalesce(private.fin_sees_pay(p_org), false) then
    raise exception 'You do not have permission to do that.' using errcode = '42501';
  end if;
  if b.location_id is null or b.status <> 'approved' then raise exception 'Only the approved budget of one property can be passed on to the rota.' using errcode = '22023'; end if;
  if not private.module_member(p_org, 'rota') then raise exception 'Rota is not connected.' using errcode = '22023'; end if;
  if not exists (select 1 from private.rota_property_locations() l where l.organisation_id = p_org and l.location_id = b.location_id) then
    raise exception 'You do not plan the rota of this property.' using errcode = '42501';
  end if;
  if coalesce(b.wage_people, 0) < (private.fin_settings_of(p_org)).min_pay_group then
    raise exception 'Everybody who plans the rota would see these amounts, so the wages must be for at least % employees. Start a new version and enter for how many people they are.', (private.fin_settings_of(p_org)).min_pay_group using errcode = '22023';
  end if;
  -- somebody who typed some of them without pay access could take their own from the total
  if (select count(distinct case when l.pay then 'pay' else coalesce(l.typed_by::text, 'gone') end) from private.fin_budget_lines l where l.budget_id = p_id and l.line = 'wages') > 1 then
    raise exception 'These wages were typed by different people, and not all of them can see pay. They could take their own amounts from the weekly totals and work out the rest. Start a new version and have somebody who can see pay type all the wages.' using errcode = '22023';
  end if;
  return query
  with m as (
    select l.month, sum(l.amount_pence) as pence, extract(day from l.month + interval '1 month - 1 day')::integer as days
    from private.fin_budget_lines l where l.budget_id = p_id and l.line = 'wages' and private.fin_budget_of(p_org, b.location_id, l.month) = p_id group by l.month
  ), d as (
    select (m.month + g.g - 1) as day, round(m.pence * g.g / m.days) - round(m.pence * (g.g - 1) / m.days) as pence from m cross join lateral generate_series(1, m.days) g(g)
  ), w as (
    select date_trunc('week', d.day)::date as week, sum(d.pence)::bigint as pence from d group by 1 having count(*) = 7
  ), n as (
    select w.week, w.pence, r.cost_budget_pence as was from w left join public.rota_budgets r on r.location_id = b.location_id and r.week_start = w.week
    where w.week >= private.org_today(p_org)
  ), saved as (
    insert into public.rota_budgets as r (organisation_id, location_id, week_start, cost_budget_pence, updated_by)
    select p_org, b.location_id, n.week, n.pence, (select auth.uid()) from n where p_accept and (n.was is null or p_replace)
    on conflict (location_id, week_start) do update set cost_budget_pence = excluded.cost_budget_pence, updated_by = excluded.updated_by
    returning 1
  )
  select n.week, n.pence, n.was from n where (select count(*) from saved) >= 0 order by n.week;
  if p_accept then perform private.fin_audit(p_org, 'update', 'rota_budgets', p_id, array['cost_budget_pence']); end if;
end;
$$;

do $grants$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p where p.pronamespace in ('private'::regnamespace, 'public'::regnamespace)
             and (p.proname ~ '^(fin|require)_budget' or p.proname in ('fin_is_wage_line', 'fin_start_budget', 'fin_save_budget_lines', 'fin_save_budget_assumptions',
                  'fin_save_budget_purchase', 'fin_ask_budget_part', 'fin_ready_budget_part', 'fin_move_budget', 'fin_delete_budget', 'fin_unentered')) loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
end;
$grants$;
grant execute on function public.fin_start_budget(uuid, jsonb), public.fin_save_budget_lines(uuid, uuid, jsonb, boolean), public.fin_save_budget_assumptions(uuid, uuid, jsonb),
  public.fin_save_budget_purchase(uuid, uuid, jsonb), public.fin_ask_budget_part(uuid, uuid, text, uuid, uuid), public.fin_ready_budget_part(uuid, uuid, text, boolean, bigint),
  public.fin_move_budget(uuid, uuid, text, text, boolean, bigint), public.fin_delete_budget(uuid, uuid, bigint), public.fin_budget_list(uuid), public.fin_budget(uuid, uuid),
  public.fin_budget_rows(uuid, uuid, date, date), public.fin_unentered(uuid, uuid, date, date), public.fin_budget_to_rota(uuid, uuid, boolean, boolean) to authenticated;
