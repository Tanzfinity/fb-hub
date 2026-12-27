-- Taventra Hub · Finance Part 2 (5/9): what the business owns, and its depreciation (27/12/2026).
-- Plan: docs/superpowers/plans/2026-12-27-finance-part-2-capex-cash.md, task 4.
--
--  * From fin_settings.assets_from the depreciation (amortisation for software) of every month comes from this list. What was typed on those lines
--    is not counted from then on, and nothing new can be typed there: never both. A month that comes from the accounts still does.
--  * Same amount each month, to the penny: (cost - end value - written down before) shared over the months left, so the months add back exactly.
--    It starts in the month the item is put to use, and stops in the month before it goes.
--  * starts: the first month the list writes it off: the month it was put to use, or assets_from when that was earlier. Months before assets_from were
--    typed or in the accounts, so they are in written_down_pence and are never caught up.
--  * counts_from: the first month that this item is in the profit. Later than starts only when months were closed before it was entered: what was due then
--    is in counts_from. No closed month ever changes. Both are fixed when the item is saved.
--  * When it goes, money received less the value left is on its own line, asset_sales, below EBITDA: a gain adds, a loss takes away.
--  * Once there is an item, every property and the business itself have an answer for depreciation (a £0 row): without items there is none, it isn't missing.
-- An estimate for managing the business: the accountant decides lives, values and tax.
-- Tests: supabase/tests/fin_assets_test.sql, src/modules/finance/assets.test.ts.

insert into private.fin_lines (key, section, sort, by_area, needed) values ('asset_sales', 'below', 325, false, false);

create table private.fin_assets (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  location_id uuid,                       -- null = the whole business
  company_id uuid,
  purchase_id uuid references private.fin_purchases (id) on delete set null,
  equipment_id uuid references public.fs_equipment (id) on delete set null,
  name text not null check (char_length(btrim(name)) between 2 and 120),
  area text not null default 'shared' check (area in ('rooms', 'food_drink', 'events', 'spa', 'other', 'shared')),
  bought_on date,
  in_use_from date not null,
  cost_pence bigint not null check (cost_pence between 1 and 100000000000),
  end_value_pence bigint not null default 0 check (end_value_pence >= 0),
  life_months integer not null check (life_months between 1 and 600),
  written_down_pence bigint not null default 0 check (written_down_pence >= 0),   -- before starts
  intangible boolean not null default false,                                      -- software: amortisation
  starts date not null check (extract(day from starts) = 1),
  counts_from date not null check (extract(day from counts_from) = 1),
  by_accounts_pence bigint not null default 0 check (by_accounts_pence >= 0),     -- of the months before counts_from, what the accounts of those months had already
  gone_on date,
  gone_reason text check (gone_reason in ('sold', 'scrapped', 'lost')),
  sold_pence bigint check (sold_pence between 0 and 100000000000),
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint fin_assets_value_check check (end_value_pence + written_down_pence <= cost_pence),
  constraint fin_assets_counts_check check (counts_from >= starts),
  constraint fin_assets_gone_check check ((gone_on is null) = (gone_reason is null) and (gone_on is null) = (sold_pence is null)),
  foreign key (location_id, organisation_id) references public.locations (id, organisation_id),
  foreign key (company_id, organisation_id) references private.fin_companies (id, organisation_id)
);
create index fin_assets_org_idx on private.fin_assets (organisation_id, location_id);
create index fin_assets_location_idx on private.fin_assets (location_id, organisation_id);
create index fin_assets_company_idx on private.fin_assets (company_id, organisation_id);
create unique index fin_assets_purchase_idx on private.fin_assets (purchase_id);
create index fin_assets_equipment_idx on private.fin_assets (equipment_id);
create index fin_assets_created_by_idx on private.fin_assets (created_by);

-- Four figures from the accounts of one company's year, typed by a person, to compare with the list.
create table private.fin_capex_checks (
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  company_id uuid not null,
  year_start date not null check (extract(day from year_start) = 1),
  opening_pence bigint not null check (opening_pence between 0 and 1000000000000),
  closing_pence bigint not null check (closing_pence between 0 and 1000000000000),
  depreciation_pence bigint not null check (depreciation_pence between 0 and 1000000000000),
  gone_pence bigint not null check (gone_pence between 0 and 1000000000000),   -- the value in the accounts of what was sold or scrapped
  saved_by uuid references public.profiles (id) on delete set null,
  saved_at timestamptz not null default now(),
  primary key (company_id, year_start),
  foreign key (company_id, organisation_id) references private.fin_companies (id, organisation_id) on delete cascade
);
create index fin_capex_checks_company_idx on private.fin_capex_checks (company_id, organisation_id);
create index fin_capex_checks_org_idx on private.fin_capex_checks (organisation_id);
create index fin_capex_checks_saved_by_idx on private.fin_capex_checks (saved_by);

alter table private.fin_assets enable row level security;
alter table private.fin_capex_checks enable row level security;
revoke all on private.fin_assets, private.fin_capex_checks from public, anon, authenticated;

create function private.fin_months_between(p_from date, p_to date)
returns integer
language sql immutable set search_path = '' as $$
  select ((extract(year from p_to) - extract(year from p_from)) * 12 + extract(month from p_to) - extract(month from p_from))::integer;
$$;

create or replace function private.fin_assets_started(p_org uuid)
returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from private.fin_assets a where a.organisation_id = p_org);
$$;

-- Written off by the list up to the end of a month, without what was written down before. The same sum as private.fin_spread().
create function private.fin_asset_written(a private.fin_assets, p_month date)
returns bigint
language sql immutable set search_path = '' as $$
  select round((a.cost_pence - a.end_value_pence - a.written_down_pence)::numeric * greatest(0, least(n.left_months, private.fin_months_between(a.starts, p_month) + 1,
    case when a.gone_on is not null then private.fin_months_between(a.starts, a.gone_on) end)) / n.left_months)::bigint
  -- a life that is over by the time the list starts: the rest goes in one month
  from (select greatest(1, a.life_months - private.fin_months_between(a.in_use_from, a.starts)) as left_months) n;
$$;

create function private.fin_asset_month(a private.fin_assets, p_month date)
returns bigint
language sql immutable set search_path = '' as $$
  select case when p_month < a.counts_from then 0 when p_month = a.counts_from then private.fin_asset_written(a, p_month) - a.by_accounts_pence
              else private.fin_asset_written(a, p_month) - private.fin_asset_written(a, (p_month - interval '1 month')::date) end;
$$;

-- What it is worth in the books at the end of a month: £0 once it has gone.
create function private.fin_asset_value(a private.fin_assets, p_month date)
returns bigint
language sql immutable set search_path = '' as $$
  select case when a.gone_on is not null and date_trunc('month', a.gone_on)::date <= p_month then 0 else a.cost_pence - a.written_down_pence - private.fin_asset_written(a, p_month) end;
$$;

-- What selling or losing it brought, against its value: only in the month it went.
create function private.fin_asset_result(a private.fin_assets)
returns bigint
language sql immutable set search_path = '' as $$
  select case when a.gone_on is not null then a.sold_pence - (a.cost_pence - a.written_down_pence - private.fin_asset_written(a, date_trunc('month', a.gone_on)::date)) end;
$$;

create function private.fin_asset_rows(p_org uuid, p_location uuid, p_month date)
returns table (line text, pence bigint)
language sql stable security definer set search_path = '' as $$
  with a as (select x, x.location_id as place from private.fin_assets x where x.organisation_id = p_org)
  select case when (a.x).intangible then 'amortisation' else 'depreciation' end, private.fin_asset_month(a.x, p_month)
  from a where a.place is not distinct from p_location and private.fin_asset_month(a.x, p_month) <> 0
  union all
  select 'asset_sales', private.fin_asset_result(a.x) from a where a.place is not distinct from p_location and date_trunc('month', (a.x).gone_on)::date = p_month
  union all
  -- a property without items has none. The business itself says so too, but not beside accounts of a property with depreciation: that would ask which one counts.
  select 'depreciation', 0 where p_month >= (private.fin_settings_of(p_org)).assets_from and exists (select 1 from a)
    and (p_location is not null or not exists (
      select 1 from private.fin_imports i join private.fin_import_rows r on r.import_id = i.id
      join private.fin_account_map m on m.organisation_id = i.organisation_id and m.location_id is not distinct from i.location_id and m.account_key = r.account_key
      where i.organisation_id = p_org and i.location_id is not null and i.month = p_month and i.ended_at is null and m.line = 'depreciation' and not coalesce(m.left_out, false)));
$$;

-- As before (3/7), with the list of what the business owns, and without what was typed on its lines once the list has started.
create or replace function private.fin_cost_rows(p_org uuid, p_location uuid, p_month date)
returns table (line text, area text, pence bigint, source text, one_off_pence bigint, credit_pence bigint, bills integer)
language sql stable security definer set search_path = '' as $$
  with listed as (select coalesce(p_month >= (select s.assets_from from private.fin_settings s where s.organisation_id = p_org), false) as yes),
  parts as (
    select b.line, b.area, case when b.is_credit then -s.pence else s.pence end as pence, 'bills' as kind, b.one_off, b.is_credit
    from private.fin_bills b cross join lateral private.fin_spread(b.net_pence, b.from_month, b.to_month) s
    where b.organisation_id = p_org and b.location_id is not distinct from p_location and b.voided_at is null and not b.is_capital
      and p_month between b.from_month and b.to_month and s.month = p_month
    union all
    select c.line, c.area, c.net_pence, 'regular', false, false
    from private.fin_regular_costs c
    where c.organisation_id = p_org and c.location_id is not distinct from p_location
      and c.from_month <= p_month and (c.to_month is null or c.to_month >= p_month)
  ),
  every as (
    select x.* from parts x cross join listed l where not (l.yes and x.line in ('depreciation', 'amortisation'))
    union all
    select r.line, 'shared', r.pence, 'assets', false, false from listed l cross join lateral private.fin_asset_rows(p_org, p_location, p_month) r where l.yes
  )
  select x.line, x.area, sum(x.pence)::bigint, case when count(distinct x.kind) = 2 then 'bills_and_regular' else min(x.kind) end,
         sum(x.pence) filter (where x.one_off)::bigint, coalesce(sum(x.pence) filter (where x.is_credit), 0)::bigint,
         count(*) filter (where not x.is_credit)::integer
  from every x
  group by x.line, x.area;
$$;

-- Nothing is typed on the lines that the list answers. What was typed before can still be ended, moved earlier or voided.
create function private.fin_guard_listed_line()
returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_from date;
begin
  if new.line = 'asset_sales' then
    raise exception 'What selling something brought comes from the list of what the business owns.' using errcode = '22023';
  end if;
  if tg_op = 'UPDATE' and (new.line, new.net_pence, new.from_month) is not distinct from (old.line, old.net_pence, old.from_month) and coalesce(new.to_month, 'infinity') <= coalesce(old.to_month, 'infinity') then
    return new;
  end if;
  select s.assets_from into v_from from private.fin_settings s where s.organisation_id = new.organisation_id;
  if coalesce(new.to_month, 'infinity') >= v_from then
    raise exception 'From % depreciation comes from the list of what the business owns. Add the item there.', to_char(v_from, 'FMMonth YYYY') using errcode = '22023';
  end if;
  return new;
end;
$$;
create trigger fin_bills_listed_line before insert or update on private.fin_bills for each row when (new.line in ('depreciation', 'amortisation', 'asset_sales')) execute function private.fin_guard_listed_line();
create trigger fin_regular_costs_listed_line before insert or update on private.fin_regular_costs for each row when (new.line in ('depreciation', 'amortisation', 'asset_sales')) execute function private.fin_guard_listed_line();

-- As before (7/7), and what selling something brought adds, like income: a loss in the accounts is below £0. When a file doesn't say whether an
-- account is income or a cost, fin_account_effect() keeps it as a cost: a profit or a loss, nobody can tell.
create or replace function private.fin_account_rows(p_org uuid, p_location uuid, p_month date)
returns setof private.fin_row
language sql stable security definer set search_path = '' set enable_nestloop = 'off' as $$
  select i.location_id, i.month, coalesce(m.area, 'shared'), coalesce(m.line, 'accounts_not_matched'),
         sum(case when m.line like 'sales\_%' or m.line in ('interest_received', 'asset_sales') then 1 else -1 end
             * private.fin_account_effect(r.amount_pence, r.assumed, m.line, false))::bigint, 'ok', 'accounts'
  from private.fin_imports i join private.fin_import_rows r on r.import_id = i.id
  left join private.fin_account_map m on m.organisation_id = i.organisation_id and m.location_id is not distinct from i.location_id and m.account_key = r.account_key
  where i.organisation_id = p_org and i.location_id is not distinct from p_location and i.month = date_trunc('month', p_month)::date and i.ended_at is null
    and not coalesce(m.left_out, false)
  group by i.location_id, i.month, coalesce(m.area, 'shared'), coalesce(m.line, 'accounts_not_matched');
$$;

-- As before (budgets), without what selling something brought: a new budget must not expect it again.
create or replace function private.fin_budget_records(p_org uuid, p_location uuid, p_month date)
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
  where l.section not in ('memo', 'unmatched') and l.key <> 'asset_sales' and r.status <> 'held_by_business'
    and (p_location is not null or r.place is null or not exists (select 1 from r a where a.place is null and (a.source ~ '^accounts' or a.source = 'not_in_accounts')))
  group by r.area, r.line;
$$;

create function private.fin_asset_can(a private.fin_assets, p_perm text)
returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(a.id is not null and private.fin_can(a.organisation_id, p_perm)
    and case when a.location_id is null then private.fin_whole_business(a.organisation_id) else a.location_id in (select private.fin_locations(a.organisation_id)) end, false);
$$;

-- Has a month that counted it been closed: then its amounts stay as they are.
create function private.fin_asset_fixed(a private.fin_assets)
returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from private.fin_latest_months(a.organisation_id) m where m.location_id is not distinct from a.location_id and m.status = 'locked' and m.month >= a.counts_from);
$$;

create function private.require_asset(p_org uuid, p_id uuid, p_seen text, p_check boolean default true)
returns private.fin_assets
language plpgsql security definer set search_path = '' as $$
declare a private.fin_assets;
begin
  if not coalesce(private.fin_can(p_org, 'finance.capex'), false) then
    raise exception 'You do not have permission to do that.' using errcode = '42501';
  end if;
  perform private.fin_lock(p_org);
  select * into a from private.fin_assets x where x.id = p_id and x.organisation_id = p_org for update;
  if not private.fin_asset_can(a, 'finance.capex') then raise exception 'That item was not found.' using errcode = '22023'; end if;
  if p_check and p_seen is distinct from a.updated_at::text then
    raise exception 'Somebody else has changed this since you opened it. Load the page again to see it.' using errcode = '22023';
  end if;
  return a;
end;
$$;

-- p: id and seen (to change one), and the fields below. written_down_pence left out: as if it had been written off evenly until the list started.
create function public.fin_save_asset(p_org uuid, p jsonb)
returns uuid
language plpgsql security definer set search_path = '' set lock_timeout = '5s' as $$
declare
  o private.fin_assets;
  n private.fin_assets;
  v_from date;
  v_before integer;
  v_keys constant text[] := array['id', 'seen', 'location_id', 'company_id', 'purchase_id', 'equipment_id', 'name', 'area', 'bought_on', 'in_use_from', 'cost_pence', 'end_value_pence', 'life_months',
    'written_down_pence', 'intangible'];
begin
  if not coalesce(private.fin_can(p_org, 'finance.capex'), false) then
    raise exception 'You do not have permission to do that.' using errcode = '42501';
  end if;
  if jsonb_typeof(p) is distinct from 'object' or exists (select 1 from jsonb_object_keys(p) k where k <> all (v_keys)) then
    raise exception 'This item is not valid.' using errcode = '22023';
  end if;
  if nullif(p ->> 'id', '') is not null then o := private.require_asset(p_org, (p ->> 'id')::uuid, p ->> 'seen'); end if;
  if o.gone_on is not null then raise exception 'This item has gone. Undo that first.' using errcode = '22023'; end if;
  n := jsonb_populate_record(null::private.fin_assets, p - 'id' - 'seen');
  perform private.require_finance(p_org, 'finance.capex', n.location_id);
  perform private.fin_lock(p_org);
  v_from := (private.fin_settings_of(p_org)).assets_from;
  if v_from is null then raise exception 'Choose first, in Finance set-up, the month from which you keep a list of what the business owns.' using errcode = '22023'; end if;
  perform private.fin_check_day(d) from unnest(array[n.bought_on, n.in_use_from]) d;
  if n.in_use_from > private.org_today(p_org) then raise exception 'Add an item once it is in use.' using errcode = '22023'; end if;
  perform private.fin_check_closed(p_org, n.location_id, date_trunc('month', n.in_use_from)::date);
  perform private.fin_ensure_company(p_org);
  n.company_id := coalesce(n.company_id, private.fin_company_of(p_org, n.location_id));
  n.end_value_pence := coalesce(n.end_value_pence, 0);
  if n.purchase_id is not null and n.purchase_id is distinct from o.purchase_id and not exists (
       select 1 from private.fin_purchases q where q.id = n.purchase_id and q.organisation_id = p_org and q.location_id is not distinct from n.location_id and q.stage in ('in_use', 'closed')) then
    raise exception 'Choose a purchase of this property that is in use.' using errcode = '22023';
  end if;
  if exists (select 1 from private.fin_assets a where a.purchase_id = n.purchase_id and a.id is distinct from o.id) then
    raise exception 'This purchase is already in the list. Add the rest as an item without a purchase.' using errcode = '22023';
  end if;
  if n.equipment_id is not null and not exists (select 1 from public.fs_equipment e where e.id = n.equipment_id and e.organisation_id = p_org and (n.location_id is null or e.location_id = n.location_id)) then
    raise exception 'That equipment was not found at this property.' using errcode = '22023';
  end if;
  n.starts := greatest(date_trunc('month', n.in_use_from)::date, v_from);
  v_before := private.fin_months_between(n.in_use_from, n.starts);
  if v_before = 0 and coalesce(n.written_down_pence, 0) <> 0 then
    raise exception 'It was put to use after the list started, so nothing was written down before.' using errcode = '22023';
  end if;
  if n.life_months between 1 and 600 then
    n.written_down_pence := coalesce(n.written_down_pence, round((n.cost_pence - n.end_value_pence)::numeric * least(v_before, n.life_months) / n.life_months)::bigint);
  end if;
  -- after the last closed month
  select greatest(n.starts, coalesce(max(m.month) + interval '1 month', n.starts)::date) into n.counts_from
  from private.fin_latest_months(p_org) m where m.location_id is not distinct from n.location_id and m.status = 'locked' and m.month >= n.starts;
  perform private.fin_check_closed(p_org, n.location_id, n.counts_from);
  -- months whose figures came from the accounts had their depreciation there: only the others are caught up
  if n.life_months between 1 and 600 then
    select coalesce(sum(private.fin_asset_written(n, q.m::date) - private.fin_asset_written(n, (q.m - interval '1 month')::date)), 0) into n.by_accounts_pence
    from generate_series(n.starts, n.counts_from - interval '1 month', interval '1 month') q(m)
    where private.fin_has_accounts(p_org, n.location_id, q.m::date);
  end if;
  n.by_accounts_pence := greatest(0, coalesce(n.by_accounts_pence, 0));   -- the check of the row answers for amounts that make no sense

  if o.id is null then
    insert into private.fin_assets (organisation_id, location_id, company_id, purchase_id, equipment_id, name, area, bought_on, in_use_from, cost_pence, end_value_pence, life_months, written_down_pence, intangible,
      starts, counts_from, by_accounts_pence, created_by)
    values (p_org, n.location_id, n.company_id, n.purchase_id, n.equipment_id, btrim(n.name), coalesce(n.area, 'shared'), n.bought_on, n.in_use_from, n.cost_pence, n.end_value_pence, n.life_months,
      n.written_down_pence, coalesce(n.intangible, false), n.starts, n.counts_from, n.by_accounts_pence, (select auth.uid()))
    returning id into n.id;
  else
    n.id := o.id;
    if private.fin_asset_fixed(o) then
      if (n.location_id, n.company_id, n.in_use_from, n.cost_pence, n.end_value_pence, n.life_months, n.written_down_pence, coalesce(n.intangible, false))
         is distinct from (o.location_id, o.company_id, o.in_use_from, o.cost_pence, o.end_value_pence, o.life_months, o.written_down_pence, o.intangible) then
        raise exception 'A closed month already counted this item, so its amounts and dates stay. You can change its name, or record that it has gone.' using errcode = '22023';
      end if;
      n.counts_from := o.counts_from;
      n.by_accounts_pence := o.by_accounts_pence;
    end if;
    update private.fin_assets x set location_id = n.location_id, company_id = n.company_id, purchase_id = n.purchase_id, equipment_id = n.equipment_id, name = btrim(n.name), area = coalesce(n.area, 'shared'),
      bought_on = n.bought_on, in_use_from = n.in_use_from, cost_pence = n.cost_pence, end_value_pence = n.end_value_pence, life_months = n.life_months, written_down_pence = n.written_down_pence,
      intangible = coalesce(n.intangible, false), starts = n.starts, counts_from = n.counts_from, by_accounts_pence = n.by_accounts_pence, updated_at = clock_timestamp()
    where x.id = o.id;
  end if;
  perform private.fin_mark_stale(p_org, true, null, least(n.counts_from, o.counts_from), null);
  perform private.fin_audit(p_org, case when o.id is null then 'insert' else 'update' end, 'fin_assets', n.id, array(select k from jsonb_object_keys(p) k where k not in ('id', 'seen') order by k));
  return n.id;
exception
  when check_violation or not_null_violation or foreign_key_violation or data_exception then
    if sqlstate = '22023' then raise; end if;
    raise exception 'Check the item: a name, the day it was put to use, a cost above £0, a life of 1 to 600 months, and a value at the end that is not above the cost.' using errcode = '22023';
end;
$$;

-- p_reason: sold (p_sold_pence is what was received), scrapped, lost, or mistake: it should never have been on the list.
create function public.fin_remove_asset(p_org uuid, p_id uuid, p_on date, p_sold_pence bigint, p_reason text, p_seen text)
returns void
language plpgsql security definer set search_path = '' set lock_timeout = '5s' as $$
declare a private.fin_assets := private.require_asset(p_org, p_id, p_seen);
begin
  if p_reason = 'mistake' then
    if private.fin_asset_fixed(a) then raise exception 'A closed month already counted this item, so it can''t be deleted. Record that it was scrapped instead.' using errcode = '22023'; end if;
    delete from private.fin_assets x where x.id = p_id;
    perform private.fin_mark_stale(p_org, true, null, a.counts_from, null);
    perform private.fin_audit(p_org, 'delete', 'fin_assets', p_id, array['mistake']);
    return;
  end if;
  if p_reason is null or p_reason not in ('sold', 'scrapped', 'lost') then raise exception 'Say whether it was sold, scrapped or lost.' using errcode = '22023'; end if;
  if a.gone_on is not null then raise exception 'This item has already gone.' using errcode = '22023'; end if;
  perform private.fin_check_day(p_on);
  if p_on is null or p_on > private.org_today(p_org) or p_on < a.in_use_from then raise exception 'Choose the day it went: after it was put to use, and not after today.' using errcode = '22023'; end if;
  if p_reason = 'sold' and p_sold_pence is null then raise exception 'Enter what was received for it.' using errcode = '22023'; end if;
  if p_sold_pence is not null and p_sold_pence not between 0 and 100000000000 then raise exception 'Enter £0 or more.' using errcode = '22023'; end if;
  perform private.fin_check_closed(p_org, a.location_id, date_trunc('month', p_on)::date);
  perform private.fin_check_open(p_org, a.location_id, date_trunc('month', p_on)::date, date_trunc('month', p_on)::date);
  -- closed months after it went counted it, or it is not in the profit yet
  if date_trunc('month', p_on)::date < a.counts_from or private.fin_month_locked(p_org, a.location_id, p_on, date '9999-12-01') then
    raise exception 'A later month is closed. Choose a day after the last closed month.' using errcode = '22023';
  end if;
  update private.fin_assets x set gone_on = p_on, gone_reason = p_reason, sold_pence = coalesce(p_sold_pence, 0), updated_at = clock_timestamp() where x.id = p_id;
  perform private.fin_mark_stale(p_org, true, null, date_trunc('month', p_on)::date, null);
  perform private.fin_audit(p_org, 'update', 'fin_assets', p_id, array['gone_on', 'gone_reason']);
end;
$$;

-- It has not gone after all.
create function public.fin_keep_asset(p_org uuid, p_id uuid)
returns void
language plpgsql security definer set search_path = '' set lock_timeout = '5s' as $$
declare a private.fin_assets := private.require_asset(p_org, p_id, null, false);
begin
  if a.gone_on is null then return; end if;
  if private.fin_month_locked(p_org, a.location_id, a.gone_on, date '9999-12-01') then
    raise exception 'This would change a month that is closed. Reopen the month first.' using errcode = '22023';
  end if;
  update private.fin_assets x set gone_on = null, gone_reason = null, sold_pence = null, updated_at = clock_timestamp() where x.id = p_id;
  perform private.fin_mark_stale(p_org, true, null, date_trunc('month', a.gone_on)::date, null);
  perform private.fin_audit(p_org, 'update', 'fin_assets', p_id, array['gone_on']);
end;
$$;

-- As it is at the end of this month. p_location null: all that the caller covers.
create function public.fin_assets(p_org uuid, p_location uuid)
returns table (id uuid, location_id uuid, company_id uuid, purchase_id uuid, equipment_id uuid, name text, area text, bought_on date, in_use_from date, cost_pence bigint, end_value_pence bigint, life_months integer,
  written_down_pence bigint, intangible boolean, value_pence bigint, month_pence bigint, months_left integer, caught_up_in date, gone_on date, gone_reason text, sold_pence bigint, result_pence bigint, fixed boolean, seen text)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare
  v_whole boolean;
  v_mine uuid[];
  v_month date;
  v_closed jsonb;
begin
  perform private.require_purchase_reader(p_org);
  v_whole := private.fin_whole_business(p_org);
  v_mine := array(select private.fin_locations(p_org));
  v_month := date_trunc('month', private.org_today(p_org))::date;
  -- the last closed month of each place, once and not for every item
  select coalesce(jsonb_object_agg(coalesce(m.location_id::text, '-'), m.last), '{}') into v_closed
  from (select x.location_id, max(x.month) as last from private.fin_latest_months(p_org) x where x.status = 'locked' group by x.location_id) m;
  return query
  select a.id, a.location_id, a.company_id, a.purchase_id, a.equipment_id, a.name, a.area, a.bought_on, a.in_use_from, a.cost_pence, a.end_value_pence, a.life_months, a.written_down_pence, a.intangible,
    private.fin_asset_value(a, v_month), case when a.gone_on is null then private.fin_asset_written(a, v_month) - private.fin_asset_written(a, (v_month - interval '1 month')::date) else 0 end,
    case when a.gone_on is null then greatest(0, a.life_months - private.fin_months_between(a.in_use_from, v_month) - 1) else 0 end,
    case when a.counts_from > a.starts then a.counts_from end, a.gone_on, a.gone_reason, a.sold_pence, private.fin_asset_result(a),
    coalesce((v_closed ->> coalesce(a.location_id::text, '-'))::date >= a.counts_from, false), a.updated_at::text
  from private.fin_assets a
  where a.organisation_id = p_org and case when a.location_id is null then v_whole else a.location_id = any (v_mine) end and (p_location is null or a.location_id = p_location)
  order by a.gone_on is not null, a.in_use_from desc, a.name, a.id;
end;
$$;

create function public.fin_save_capex_check(p_org uuid, p_company uuid, p_year date, p_opening bigint, p_closing bigint, p_depreciation bigint, p_gone bigint)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_finance(p_org, 'finance.manage', null);
  perform private.fin_check_day(p_year);
  if not exists (select 1 from private.fin_companies c where c.id = p_company and c.organisation_id = p_org) then raise exception 'That company was not found.' using errcode = '22023'; end if;
  insert into private.fin_capex_checks (organisation_id, company_id, year_start, opening_pence, closing_pence, depreciation_pence, gone_pence, saved_by)
  values (p_org, p_company, p_year, p_opening, p_closing, p_depreciation, p_gone, (select auth.uid()))
  on conflict (company_id, year_start) do update set opening_pence = excluded.opening_pence, closing_pence = excluded.closing_pence, depreciation_pence = excluded.depreciation_pence, gone_pence = excluded.gone_pence,
    saved_by = excluded.saved_by, saved_at = now() where fin_capex_checks.organisation_id = p_org;
  perform private.fin_audit(p_org, 'update', 'fin_capex_checks', p_company, array['opening', 'closing', 'depreciation', 'gone']);
exception
  when check_violation or not_null_violation or foreign_key_violation then
    raise exception 'Enter the four amounts from the accounts, each £0 or more.' using errcode = '22023';
end;
$$;

-- closing - opening + depreciation + value of what went = what was bought, by the accounts. difference: the list less that.
create function public.fin_capex_check(p_org uuid, p_company uuid, p_year date)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  k private.fin_capex_checks;
  v_bought bigint;
  v_without integer;
begin
  perform private.require_finance(p_org, 'finance.view', null);
  perform private.fin_check_day(p_year);
  select coalesce(sum(a.cost_pence) filter (where a.bought_on >= p_year and a.bought_on < p_year + interval '1 year'), 0), count(*) filter (where a.bought_on is null) into v_bought, v_without
  from private.fin_assets a where a.organisation_id = p_org and a.company_id = p_company;
  select * into k from private.fin_capex_checks c where c.organisation_id = p_org and c.company_id = p_company and c.year_start = p_year;
  return jsonb_build_object('purchases', v_bought, 'without_day', v_without, 'opening', k.opening_pence, 'closing', k.closing_pence, 'depreciation', k.depreciation_pence, 'gone', k.gone_pence,
    'from_accounts', k.closing_pence - k.opening_pence + k.depreciation_pence + k.gone_pence, 'difference', v_bought - (k.closing_pence - k.opening_pence + k.depreciation_pence + k.gone_pence),
    'saved_at', k.saved_at, 'saved_by', (select f.full_name from public.profiles f where f.id = k.saved_by));
end;
$$;

do $g$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where (n.nspname = 'private' and (p.proname like 'fin\_asset%' or p.proname in ('require_asset', 'fin_months_between', 'fin_guard_listed_line', 'fin_cost_rows', 'fin_account_rows', 'fin_budget_records')))
              or (n.nspname = 'public' and p.proname in ('fin_save_asset', 'fin_remove_asset', 'fin_keep_asset', 'fin_assets', 'fin_save_capex_check', 'fin_capex_check')) loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    if f::text !~ '^private\.' then execute format('grant execute on function %s to authenticated', f); end if;
  end loop;
end;
$g$;
