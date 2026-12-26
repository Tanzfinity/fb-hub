-- Taventra Hub · Finance Part 1 (2/8): set-up, companies, cost lines and who counts each figure (26/12/2026).
-- Plan: docs/superpowers/plans/2026-12-26-finance-part-1.md, task 2.
--
--  * Every table is in schema private with no grants: only the public.fin_* functions reach them.
--  * Nothing about a business is fixed here: a missing row means "as it starts" (private.fin_source,
--    private.fin_department_area and private.fin_settings_of work out the default each time, so a
--    module switched on later is picked up).
--  * One owner per figure, property and day: the till ("takings"), a Taventra module, bills, or for sales one amount
--    typed for the month ("typed"). "none" means the property does not have it. A choice has a first day (the 1st of a month, except for a change of till),
--    and the months before keep the source they had.
--  * A cost line at a property can be "not used", or "business_wide": then a cost entered for the whole business
--    covers it in the months that have one. Only the business says so; it is never assumed. For the business
--    itself, depreciation, interest and tax can be "not used": that is a £0 somebody has confirmed. Each choice has a
--    first month, and the months before keep the one they had (private.fin_line_state).
--  * A new owner that would stop bills, regular costs or typed sales from counting is refused with the list of them, until
--    it is confirmed. Somebody without pay access is told that typed wages are among them, not which.
--  * Saving never waits for a month being worked out. A change writes a number in private.fin_month_changes; a
--    month remembers the last number it had seen when it started, and is out of date once there is a later one.
--  * Pay privacy: min_pay_group is 5 or more, checked by the table itself. Managing Finance is enough to
--    raise it; lowering it shows more pay, so it needs pay access (fin_save_settings).
--  * Moving a department between areas needs pay access too: comparing an area before and after the
--    move would show what that department's people earn.
--  * The audit log gets the names of the settings that changed, never a value or an amount.
-- Tests: supabase/tests/fin_setup_test.sql.

create table private.fin_lines (
  key text primary key,
  section text not null check (section in ('sales', 'stock', 'wages', 'direct', 'shared', 'property', 'below', 'unmatched', 'memo')),
  sort integer not null unique,
  by_area boolean not null,
  needed boolean not null default false
);
insert into private.fin_lines (key, section, sort, by_area, needed)
select x.key, x.section, x.ord * 10, x.section in ('sales', 'stock', 'wages', 'direct', 'memo'),
       x.key in ('wages', 'energy', 'rent', 'business_rates', 'insurance')
from (values
  ('sales_rooms', 'sales', 1), ('sales_food_drink', 'sales', 2), ('sales_events', 'sales', 3), ('sales_spa', 'sales', 4),
  ('sales_other', 'sales', 5), ('stock_food', 'stock', 6), ('stock_drink', 'stock', 7), ('stock_other', 'stock', 8),
  ('wages', 'wages', 9), ('employer_costs', 'wages', 10), ('agency', 'wages', 11),
  ('laundry', 'direct', 12), ('guest_supplies', 'direct', 13), ('commissions', 'direct', 14), ('card_fees', 'direct', 15),
  ('music_entertainment', 'direct', 16), ('other_direct', 'direct', 17),
  ('admin', 'shared', 18), ('it', 'shared', 19), ('marketing', 'shared', 20), ('repairs', 'shared', 21), ('energy', 'shared', 22),
  ('cleaning', 'shared', 23), ('professional_fees', 'shared', 24), ('training', 'shared', 25), ('other_shared', 'shared', 26),
  ('rent', 'property', 27), ('business_rates', 'property', 28), ('insurance', 'property', 29), ('management_fees', 'property', 30),
  ('depreciation', 'below', 31), ('amortisation', 'below', 32), ('interest_paid', 'below', 33), ('interest_received', 'below', 34),
  ('tax', 'below', 35),
  -- accounts from a file that nobody has matched to a line yet, kept as a cost (7/7): only they can fill it
  ('accounts_not_matched', 'unmatched', 36),
  -- Shown beside the profit and loss and never added: waste is already inside stock, one-off costs inside
  -- their own lines (they are added back for the adjusted EBITDA only).
  ('memo_waste', 'memo', 37), ('memo_one_off', 'memo', 38)) x(key, section, ord);

create table private.fin_settings (
  organisation_id uuid primary key references public.organisations (id) on delete cascade,
  accounts_in text check (accounts_in in ('xero', 'quickbooks', 'sage', 'sage_50', 'other', 'accountant', 'spreadsheet', 'none')),
  data_in text not null default 'typed' check (data_in in ('typed', 'spreadsheet')),
  year_start_month integer not null default 1 check (year_start_month between 1 and 12),
  day_ends_at time not null default '05:00',
  capex_min_pence bigint check (capex_min_pence between 0 and 100000000000),
  min_pay_group integer not null default 5 check (min_pay_group between 5 and 1000),
  pension_bp integer not null default 300 check (pension_bp between 0 and 10000),
  set_up_at timestamptz,
  -- the steps of the set-up somebody has answered: a value that is still as it starts does not say whether it was looked at
  steps_done text[] not null default '{}'
    check (steps_done <@ array['accounts', 'figures', 'year', 'day', 'sources', 'costs', 'capex', 'pay', 'people']),
  updated_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now()
);
create index fin_settings_updated_by_idx on private.fin_settings (updated_by);

create table private.fin_companies (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 2 and 120),
  year_start_month integer check (year_start_month between 1 and 12),
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  unique (id, organisation_id)
);
create unique index fin_companies_name_idx on private.fin_companies (organisation_id, lower(btrim(name))) where archived_at is null;
create index fin_companies_org_idx on private.fin_companies (organisation_id);

create table private.fin_location_companies (
  location_id uuid primary key,
  organisation_id uuid not null,
  company_id uuid not null,
  foreign key (location_id, organisation_id) references public.locations (id, organisation_id) on delete cascade,
  foreign key (company_id, organisation_id) references private.fin_companies (id, organisation_id) on delete cascade
);
create index fin_location_companies_company_idx on private.fin_location_companies (company_id, organisation_id);
create index fin_location_companies_location_idx on private.fin_location_companies (location_id, organisation_id);

create table private.fin_department_areas (
  department_id uuid primary key references public.departments (id) on delete cascade,
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  area text not null check (area in ('rooms', 'food_drink', 'events', 'spa', 'other', 'shared'))
);
create index fin_department_areas_org_idx on private.fin_department_areas (organisation_id);

create table private.fin_sources (
  organisation_id uuid not null,
  location_id uuid not null,
  figure text not null check (figure in ('sales_rooms', 'sales_food_drink', 'sales_events', 'sales_spa', 'sales_other', 'stock', 'cleaning', 'repairs', 'wages', 'agency')),
  from_day date not null default '2000-01-01',   -- until the next choice for the same figure
  owner text not null,
  provider text,
  primary key (location_id, figure, from_day),
  foreign key (location_id, organisation_id) references public.locations (id, organisation_id) on delete cascade,
  constraint fin_sources_owner_check check (
    owner = 'none'
    or (figure like 'sales\_%' and owner in ('takings', 'typed'))
    or (figure = 'sales_events' and owner = 'events')
    or (figure = 'sales_spa' and owner = 'spa')
    or (figure in ('stock', 'cleaning') and owner in ('stock', 'bills'))
    or (figure = 'repairs' and owner in ('maintenance', 'bills'))
    or (figure in ('wages', 'agency') and owner in ('clock', 'bills'))),
  -- only a till changes in the middle of a month: its takings are kept by day
  constraint fin_sources_day_check check (extract(day from from_day) = 1 or owner = 'takings'),
  -- a real system only: practice data never enters Finance
  constraint fin_sources_provider_check check (
    provider is null
    or (owner = 'takings' and provider ~ '^[a-z][a-z0-9_]{1,40}$' and provider !~ '^mock_' and provider <> 'manual'))
);
create index fin_sources_location_idx on private.fin_sources (location_id, organisation_id);

create table private.fin_not_used (
  organisation_id uuid not null,
  location_id uuid,                       -- null = the business itself (depreciation, interest and tax only)
  line text not null references private.fin_lines (key),
  from_month date not null default '2000-01-01' check (extract(day from from_month) = 1),   -- until the next choice for the same line
  state text not null default 'not_used' check (state in ('used', 'not_used', 'business_wide', 'both')),
  constraint fin_not_used_once unique nulls not distinct (organisation_id, location_id, line, from_month),
  constraint fin_not_used_business_check check (
    location_id is not null or (state in ('used', 'not_used') and line in ('depreciation', 'amortisation', 'interest_paid', 'interest_received', 'tax'))),
  constraint fin_not_used_tax_check check (line <> 'tax' or location_id is null),
  foreign key (location_id, organisation_id) references public.locations (id, organisation_id) on delete cascade
);
create index fin_not_used_location_idx on private.fin_not_used (location_id, organisation_id);
create index fin_not_used_line_idx on private.fin_not_used (line);

-- Which months have been worked out, when, and the last change they had seen when they started.
create table private.fin_month_runs (
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  location_id uuid,                       -- null = costs of the whole business
  month date not null check (extract(day from month) = 1),
  worked_out_at timestamptz not null default now(),
  pay_people integer[],                   -- how many people the pay is for: private.fin_pay_people()
  seen bigint not null default 0,
  records text not null default '',       -- private.fin_records_stamp() when it started
  unique nulls not distinct (organisation_id, location_id, month),
  foreign key (location_id, organisation_id) references public.locations (id, organisation_id) on delete cascade
);
create index fin_month_runs_location_idx on private.fin_month_runs (location_id, organisation_id);

-- The last change to each range of months. Savers hold private.fin_lock until they commit, so the numbers of one
-- business become visible in order.
create sequence private.fin_change_numbers;
create table private.fin_month_changes (
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  location_id uuid,                       -- null = the business itself, or everywhere
  everywhere boolean not null,
  from_month date not null,
  to_month date not null,
  number bigint not null default nextval('private.fin_change_numbers'),
  constraint fin_month_changes_once unique nulls not distinct (organisation_id, location_id, everywhere, from_month, to_month),
  foreign key (location_id, organisation_id) references public.locations (id, organisation_id) on delete cascade
);
create index fin_month_changes_location_idx on private.fin_month_changes (location_id, organisation_id);

alter table private.fin_lines enable row level security;
alter table private.fin_settings enable row level security;
alter table private.fin_companies enable row level security;
alter table private.fin_location_companies enable row level security;
alter table private.fin_department_areas enable row level security;
alter table private.fin_sources enable row level security;
alter table private.fin_not_used enable row level security;
alter table private.fin_month_runs enable row level security;
alter table private.fin_month_changes enable row level security;
revoke all on private.fin_lines, private.fin_settings, private.fin_companies, private.fin_location_companies,
  private.fin_department_areas, private.fin_sources, private.fin_not_used, private.fin_month_runs,
  private.fin_month_changes from public, anon, authenticated;
revoke all on sequence private.fin_change_numbers from public, anon, authenticated;

-- Who may see one person's pay. Without the HR & Pay module the permission and two-step sign-in still count,
-- so a business that has Finance only can read the wages it typed in.
create function private.fin_sees_pay(p_org uuid)
returns boolean
language sql stable security definer set search_path = '' as $$
  select case when private.module_enabled(p_org, 'hr_pay') then private.hr_can(p_org, 'pay.manage')
              else private.is_org_member(p_org) and private.has_permission(p_org, 'pay.manage') and private.session_is_aal2() end;
$$;

-- Who may see wages as totals of enough people (private.fin_hide_pay). They need Finance itself too: require_finance.
create function private.fin_sees_wage_totals(p_org uuid)
returns boolean
language sql stable security definer set search_path = '' as $$
  select private.fin_can(p_org, 'finance.view') and private.has_permission(p_org, 'finance.wage_totals');
$$;

create function private.fin_audit(p_org uuid, p_action text, p_entity text, p_id uuid, p_fields text[])
returns void
language sql security definer set search_path = '' as $$
  insert into public.audit_logs (organisation_id, actor_id, action, entity_type, entity_id, changes)
  values (p_org, (select auth.uid()), p_action, p_entity, p_id, jsonb_build_object('fields', to_jsonb(coalesce(p_fields, '{}'::text[]))));
$$;

-- A real day: from 2000 to ten years from now. "infinity" and the year 0001 are dates to the database. Null passes.
create function private.fin_check_day(p_day date)
returns void
language plpgsql stable set search_path = '' as $$
begin
  if p_day is not null and (not isfinite(p_day) or p_day < date '2000-01-01' or p_day > (now() + interval '10 years')::date) then
    raise exception 'That date is too far away. Check the year.' using errcode = '22023';
  end if;
end;
$$;

-- How many months from now a cost can be entered for. The screens read it from public.fin_setup().
create function private.fin_months_ahead()
returns integer
language sql immutable set search_path = '' as $$ select 36; $$;

-- One saver at a time per business. Working a month out does not take this lock (private.fin_refresh_lock does).
create function private.fin_lock(p_org uuid)
returns void
language sql security definer set search_path = '' as $$
  select pg_advisory_xact_lock(hashtextextended('finance:' || p_org::text, 0));
$$;

create function private.fin_refresh_key(p_org uuid)
returns bigint
language sql immutable set search_path = '' as $$ select hashtextextended('finance refresh:' || p_org::text, 0); $$;

-- Call after a change: the months are worked out again before they are read. Null dates: every month.
-- p_everywhere: every property and the business itself; otherwise only p_location (null = the business itself).
create function private.fin_mark_stale(p_org uuid, p_everywhere boolean, p_location uuid, p_from date, p_to date)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.fin_lock(p_org);
  insert into private.fin_month_changes (organisation_id, location_id, everywhere, from_month, to_month)
  values (p_org, case when not p_everywhere then p_location end, p_everywhere,
          date_trunc('month', coalesce(p_from, date '2000-01-01'))::date, date_trunc('month', coalesce(p_to, date '2100-01-01'))::date)
  on conflict (organisation_id, location_id, everywhere, from_month, to_month) do update set number = excluded.number;
end;
$$;

-- What the takings, stock, events, treatments and repairs of a month were, in a few numbers: any new, changed or removed
-- record gives other ones. They are saved in other parts of Taventra, which know nothing about Finance and mark nothing.
-- p_location null: every property. Hours and pay are left out: people clock in all day, and 15 minutes is soon enough.
create function private.fin_records_stamp(p_org uuid, p_location uuid, p_month date)
returns text
language sql stable security definer set search_path = '' as $$
  with t as (
    select date_trunc('month', p_month)::date as m0, (date_trunc('month', p_month) + interval '1 month')::date as m1,
           date_trunc('month', p_month)::date::timestamp at time zone 'Europe/London' as t0,
           (date_trunc('month', p_month) + interval '1 month')::date::timestamp at time zone 'Europe/London' as t1
  ), x as (
    select concat_ws('|', r.id, r.day, r.starts_at, r.stream, r.source, r.net_pence) as v
    from t join public.sales_records r on r.organisation_id = p_org and r.day between t.m0 - 1 and t.m1
    where p_location is null or r.location_id = p_location
    union all
    select concat_ws('|', m.id, m.quantity_change, m.unit_cost_pence)
    from t join public.st_movements m on m.organisation_id = p_org and m.occurred_at >= t.t0 and m.occurred_at < t.t1
    where m.kind in ('delivery', 'waste') and (p_location is null or m.location_id = p_location)
    union all
    select concat_ws('|', e.id, e.status, d.quoted_total_pence, md5(f.content::text),
                     (select sum(i.total_pence) || '/' || count(*) from public.ev_invoices i where i.event_id = e.id and i.organisation_id = p_org))
    from t join public.ev_events e on e.organisation_id = p_org and e.starts_at >= t.t0 and e.starts_at < t.t1
    left join public.ev_event_details d on d.event_id = e.id
    left join public.ev_invoice_drafts f on f.event_id = e.id and f.kind = 'final'
    where p_location is null or e.location_id = p_location
    union all
    select concat_ws('|', a.id, a.status, a.price_pence, 'vat', a.vat_rate_bp)
    from t join public.spa_appointments a on a.organisation_id = p_org and a.starts_at >= t.t0 and a.starts_at < t.t1
    where p_location is null or a.location_id = p_location
    union all
    select concat_ws('|', j.id, c.id, c.cost_pence)
    from t join public.mt_jobs j on j.organisation_id = p_org and j.fixed_at >= t.t0 and j.fixed_at < t.t1
    join public.mt_job_costs c on c.job_id = j.id
    where j.status = 'fixed' and (p_location is null or j.location_id = p_location)
  )
  select count(*) || ' ' || coalesce(sum(hashtextextended(x.v, 0)::numeric), 0) from x;
$$;

-- Worked out, and nothing in Finance has changed since it started. With p_older also: no longer ago than that, and no
-- new records in the other parts of Taventra.
create function private.fin_is_fresh(p_org uuid, p_location uuid, p_month date, p_older interval)
returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from private.fin_month_runs r
    where r.organisation_id = p_org and r.location_id is not distinct from p_location and r.month = p_month
      and (p_older is null or (r.worked_out_at > now() - p_older and r.records = private.fin_records_stamp(p_org, p_location, p_month)))
      and not exists (select 1 from private.fin_month_changes c
                      where c.organisation_id = p_org and c.number > r.seen and p_month between c.from_month and c.to_month
                        and (c.everywhere or c.location_id is not distinct from p_location)));
$$;

create function private.fin_settings_of(p_org uuid)
returns private.fin_settings
language plpgsql stable security definer set search_path = '' as $$
declare s private.fin_settings;
begin
  select * into s from private.fin_settings x where x.organisation_id = p_org;
  if not found then
    s.organisation_id := p_org; s.data_in := 'typed'; s.year_start_month := 1; s.day_ends_at := '05:00';
    s.min_pay_group := 5; s.pension_bp := 300; s.steps_done := '{}';
  end if;
  return s;
end;
$$;

create function private.fin_area_of_kind(p_kind text)
returns text
language sql immutable set search_path = '' as $$
  select case when p_kind in ('foh', 'bar', 'kitchen') then 'food_drink'
              when p_kind in ('housekeeping', 'reception') then 'rooms'
              when p_kind = 'events' then 'events'
              else 'shared' end;
$$;

create function private.fin_department_area(p_department uuid)
returns text
language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select a.area from private.fin_department_areas a where a.department_id = d.id),
    case when exists (select 1 from public.spa_settings s where s.department_id = d.id) then 'spa'
         else private.fin_area_of_kind(d.kind) end)
  from public.departments d where d.id = p_department;
$$;

-- What a department is, and which one is the Spa, are changed outside Finance by people who may not see pay. Moving a department
-- moves its pay to another part, and one total less another could be one person's. So for them it stays where it was in Finance;
-- somebody with pay access moves it with fin_set_department_area().
create function private.fin_keep_department_area()
returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_departments uuid[];
begin
  if tg_table_name = 'departments' then
    v_departments := array[new.id];
  elsif tg_op = 'INSERT' then
    v_departments := array[new.department_id];
  else
    v_departments := array[old.department_id, new.department_id];
  end if;
  if (select auth.uid()) is not null and coalesce(private.module_enabled(new.organisation_id, 'finance'), false)
     and not coalesce(private.fin_sees_pay(new.organisation_id), false) then
    insert into private.fin_department_areas (department_id, organisation_id, area)
    select d.id, d.organisation_id, private.fin_department_area(d.id) from public.departments d
    where d.id = any (v_departments) and d.organisation_id = new.organisation_id
      -- a department that nobody works in has no pay to move
      and (exists (select 1 from public.employee_assignments a where a.department_id = d.id) or exists (select 1 from public.shifts s where s.department_id = d.id))
    on conflict (department_id) do nothing;
  end if;
  return new;
end;
$$;
create trigger fin_keep_department_area before update of kind on public.departments
  for each row when (old.kind is distinct from new.kind) execute function private.fin_keep_department_area();
create trigger fin_keep_spa_area before insert on public.spa_settings
  for each row when (new.department_id is not null) execute function private.fin_keep_department_area();
create trigger fin_keep_spa_area_changed before update of department_id on public.spa_settings
  for each row when (old.department_id is distinct from new.department_id) execute function private.fin_keep_department_area();

-- 'used' (it must be entered), 'not_used', 'business_wide' or 'both': what the business has said about a cost line in a month.
-- 'both' is 'used', and says that the whole business has another cost on the same line: both count (4/7).
create function private.fin_line_state(p_org uuid, p_location uuid, p_line text, p_month date)
returns text
language sql stable security definer set search_path = '' as $$
  select coalesce((select u.state from private.fin_not_used u
                   where u.organisation_id = p_org and u.location_id is not distinct from p_location and u.line = p_line and u.from_month <= p_month
                   order by u.from_month desc limit 1), 'used');
$$;

-- Who counts a figure at a property on a day (null: the latest choice). connected is false when the owner is a module
-- that is not switched on. chosen is false when the business has not said: then whichever has figures counts, and if
-- two have them the business is asked (private.fin_work_out_month).
create function private.fin_source(p_org uuid, p_location uuid, p_figure text, p_day date default null)
returns table (owner text, provider text, connected boolean, chosen boolean)
language sql stable security definer set search_path = '' as $$
  select o.owner, s.provider,
    case o.owner
      when 'takings' then private.module_enabled(p_org, 'rota')
      when 'events' then private.module_enabled(p_org, 'events')
      when 'spa' then private.module_enabled(p_org, 'spa')
      when 'stock' then private.module_enabled(p_org, 'stock')
      when 'maintenance' then private.module_enabled(p_org, 'maintenance')
      when 'clock' then private.module_enabled(p_org, 'hr_pay') and private.module_enabled(p_org, 'time_attendance')
      else true end,
    s.owner is not null
  from (select 1) one
  left join lateral (select x.owner, x.provider from private.fin_sources x
                     where x.organisation_id = p_org and x.location_id = p_location and x.figure = p_figure and (p_day is null or x.from_day <= p_day)
                     order by x.from_day desc limit 1) s on true
  cross join lateral (select coalesce(s.owner, case
      when p_figure = 'sales_events' and private.module_enabled(p_org, 'events') then 'events'
      when p_figure = 'sales_spa' and private.module_enabled(p_org, 'spa') then 'spa'
      -- takings are typed or sent by a till in the Rota module; without it, a month's sales are typed here
      when p_figure like 'sales\_%' then case when private.module_enabled(p_org, 'rota') then 'takings' else 'typed' end
      when p_figure in ('stock', 'cleaning') and private.module_enabled(p_org, 'stock') then 'stock'
      when p_figure = 'repairs' and private.module_enabled(p_org, 'maintenance') then 'maintenance'
      when p_figure = 'wages' and private.module_enabled(p_org, 'hr_pay') and private.module_enabled(p_org, 'time_attendance') then 'clock'
      -- a business that types its wages is taken to type its agency costs too, until it says otherwise
      when p_figure = 'agency' and private.module_enabled(p_org, 'hr_pay') and private.module_enabled(p_org, 'time_attendance')
           and coalesce((select x.owner from private.fin_sources x where x.location_id = p_location and x.figure = 'wages'
                         and (p_day is null or x.from_day <= p_day) order by x.from_day desc limit 1), 'clock') = 'clock' then 'clock'
      else 'bills' end) as owner) o;
$$;

-- Something typed in that counts now: 'bill', 'regular' or 'sales' (private.fin_counting, 3/7).
create type private.fin_counted as (kind text, id uuid, name text, reference text, line text, from_month date, to_month date, is_credit boolean);
revoke all on type private.fin_counted from public;

create function private.fin_ensure_company(p_org uuid)
returns void
language sql security definer set search_path = '' as $$
  insert into private.fin_companies (organisation_id, name)
  select o.id, left(case when char_length(btrim(o.name)) < 2 then 'My company' else btrim(o.name) end, 120)
  from public.organisations o
  where o.id = p_org and not exists (select 1 from private.fin_companies c where c.organisation_id = p_org);
$$;

-- The company of a property, or of a business-wide cost: the one chosen, else the only one there is.
create function private.fin_company_of(p_org uuid, p_location uuid)
returns uuid
language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select lc.company_id from private.fin_location_companies lc where lc.location_id = p_location and lc.organisation_id = p_org),
    (select (array_agg(c.id))[1] from private.fin_companies c where c.organisation_id = p_org and c.archived_at is null having count(*) = 1));
$$;

create function public.fin_setup(p_org uuid)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  s private.fin_settings;
  v_whole boolean := private.fin_whole_business(p_org);
  v_mine uuid[] := array(select private.fin_locations(p_org));
  v_today date := private.org_today(p_org);
  v_open jsonb;
  v_closed jsonb;
begin
  if not coalesce(private.fin_can(p_org, 'finance.view'), false) then
    raise exception 'You do not have permission to do that.' using errcode = '42501';
  end if;
  s := private.fin_settings_of(p_org);
  select coalesce(jsonb_agg(x.place order by x.name, x.id) filter (where x.last_month is null), '[]'),
         coalesce(jsonb_agg(x.place || jsonb_build_object('last_month', x.last_month) order by x.name, x.id) filter (where x.last_month is not null), '[]')
  into v_open, v_closed
  from (select l.id, l.name, date_trunc('month', l.archived_at)::date as last_month, jsonb_build_object('id', l.id, 'name', l.name,
            'company_id', private.fin_company_of(p_org, l.id),
            'not_used', (select coalesce(jsonb_agg(n.line order by n.line), '[]') from (select distinct u.line from private.fin_not_used u where u.location_id = l.id) n
                         where private.fin_line_state(p_org, l.id, n.line, v_today) = 'not_used'),
            'business_wide', (select coalesce(jsonb_agg(n.line order by n.line), '[]') from (select distinct u.line from private.fin_not_used u where u.location_id = l.id) n
                              where private.fin_line_state(p_org, l.id, n.line, v_today) = 'business_wide'),
            'line_choices', (select coalesce(jsonb_agg(jsonb_build_object('line', n.line, 'from_month', n.from_month, 'state', n.state) order by n.line, n.from_month), '[]')
                             from private.fin_not_used n where n.location_id = l.id),
            'sources', (select jsonb_object_agg(f, jsonb_build_object('owner', x.owner, 'provider', x.provider,
                                 'connected', x.connected, 'chosen', x.chosen))
                        from unnest(array['sales_rooms', 'sales_food_drink', 'sales_events', 'sales_spa', 'sales_other', 'stock', 'cleaning', 'repairs', 'wages', 'agency']) f
                        cross join lateral private.fin_source(p_org, l.id, f, private.org_today(p_org)) x),
            -- every choice with its first day (2000-01-01: from the beginning)
            'choices', (select coalesce(jsonb_agg(jsonb_build_object('figure', c.figure, 'from_day', c.from_day, 'owner', c.owner,
                                 'provider', c.provider) order by c.figure, c.from_day), '[]') from private.fin_sources c where c.location_id = l.id),
            -- the real systems that have sent sales, to choose from when two send the same figure
            'providers', (select coalesce(jsonb_agg(distinct r.source), '[]') from public.sales_records r
                          where r.organisation_id = p_org and r.location_id = l.id and r.source <> 'manual' and r.source !~ '^mock_')) as place
        from public.locations l where l.organisation_id = p_org and l.id = any (v_mine)) x;
  return jsonb_build_object(
    'whole_business', v_whole,
    'months_ahead', private.fin_months_ahead(),
    'sees_pay', coalesce(private.fin_sees_pay(p_org), false),
    'settings', to_jsonb(s) - 'organisation_id' - 'updated_by' || jsonb_build_object('day_ends_at', to_char(s.day_ends_at, 'HH24:MI')),
    'companies', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'year_start_month', c.year_start_month,
                    'archived', c.archived_at is not null) order by c.created_at, c.id), '[]')
                  from private.fin_companies c where c.organisation_id = p_org),
    -- depreciation, interest and tax that the business has said it does not have
    'not_used', (select coalesce(jsonb_agg(n.line order by n.line), '[]') from (select distinct u.line from private.fin_not_used u where u.organisation_id = p_org and u.location_id is null) n
                 where private.fin_line_state(p_org, null, n.line, v_today) = 'not_used'),
    -- every choice with its first month (2000-01-01: from the beginning)
    'line_choices', (select coalesce(jsonb_agg(jsonb_build_object('line', n.line, 'from_month', n.from_month, 'state', n.state) order by n.line, n.from_month), '[]')
                     from private.fin_not_used n where n.organisation_id = p_org and n.location_id is null),
    'locations', v_open,
    -- closed for good, with the last month that still counts (private.fin_scope)
    'closed_locations', v_closed,
    'departments', (select coalesce(jsonb_agg(jsonb_build_object('id', d.id, 'name', d.name, 'location_id', d.location_id,
                      'area', private.fin_department_area(d.id),
                      'chosen', exists (select 1 from private.fin_department_areas a where a.department_id = d.id)) order by d.name, d.id), '[]')
                    from public.departments d
                    where d.organisation_id = p_org and d.archived_at is null
                      and case when d.location_id is null then v_whole else d.location_id = any (v_mine) end),
    'lines', (select jsonb_agg(jsonb_build_object('key', x.key, 'section', x.section, 'by_area', x.by_area, 'needed', x.needed) order by x.sort)
              from private.fin_lines x where x.section not in ('unmatched', 'memo')));
end;
$$;

create function public.fin_save_settings(p_org uuid, p jsonb)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  s private.fin_settings;
  v_keys constant text[] := array['accounts_in', 'data_in', 'year_start_month', 'day_ends_at', 'capex_min_pence', 'min_pay_group', 'pension_bp', 'set_up', 'step_done'];
  v_changed text[];
  v_limit integer;
begin
  perform private.require_finance(p_org, 'finance.manage', null);
  if jsonb_typeof(p) is distinct from 'object' or exists (select 1 from jsonb_object_keys(p) k where k <> all (v_keys)) then
    raise exception 'Those settings are not valid.' using errcode = '22023';
  end if;
  perform private.fin_lock(p_org);
  perform private.fin_ensure_company(p_org);
  insert into private.fin_settings (organisation_id) values (p_org) on conflict do nothing;
  select * into s from private.fin_settings x where x.organisation_id = p_org for update;
  select array_agg(k order by k) into v_changed from jsonb_object_keys(p) k;
  begin
    update private.fin_settings x set
      accounts_in = case when p ? 'accounts_in' then p ->> 'accounts_in' else x.accounts_in end,
      data_in = case when p ? 'data_in' then p ->> 'data_in' else x.data_in end,
      year_start_month = case when p ? 'year_start_month' then (p ->> 'year_start_month')::integer else x.year_start_month end,
      day_ends_at = case when p ? 'day_ends_at' then (p ->> 'day_ends_at')::time else x.day_ends_at end,
      capex_min_pence = case when p ? 'capex_min_pence' then (p ->> 'capex_min_pence')::bigint else x.capex_min_pence end,
      min_pay_group = case when p ? 'min_pay_group' then (p ->> 'min_pay_group')::integer else x.min_pay_group end,
      pension_bp = case when p ? 'pension_bp' then (p ->> 'pension_bp')::integer else x.pension_bp end,
      set_up_at = case when coalesce((p ->> 'set_up')::boolean, false) then coalesce(x.set_up_at, now()) else x.set_up_at end,
      steps_done = case when p ? 'step_done' and p ->> 'step_done' <> all (x.steps_done) then x.steps_done || (p ->> 'step_done') else x.steps_done end,
      updated_by = (select auth.uid()), updated_at = now()
    where x.organisation_id = p_org returning x.min_pay_group into v_limit;
  exception
    when check_violation or not_null_violation or data_exception then
      raise exception 'Those settings are not valid.' using errcode = '22023';
  end;
  -- A lower number shows more pay. Compared as saved, so that no way of writing the number gets round it.
  if v_limit < s.min_pay_group and private.fin_sees_pay(p_org) is not true then
    raise exception 'Only somebody who can see pay can lower this number. It is % now.', s.min_pay_group using errcode = '22023';
  end if;
  if p ?| array['day_ends_at', 'pension_bp'] then
    perform private.fin_mark_stale(p_org, true, null, null, null);
  end if;
  perform private.fin_audit(p_org, 'update', 'fin_settings', null, v_changed);
end;
$$;

create function public.fin_save_company(p_org uuid, p_id uuid, p_name text, p_year_start_month integer)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  perform private.require_finance(p_org, 'finance.manage', null);
  if p_id is null then
    insert into private.fin_companies (organisation_id, name, year_start_month)
    values (p_org, btrim(p_name), p_year_start_month) returning id into v_id;
  else
    update private.fin_companies c set name = btrim(p_name), year_start_month = p_year_start_month
    where c.id = p_id and c.organisation_id = p_org returning c.id into v_id;
    if v_id is null then raise exception 'That company was not found.' using errcode = '22023'; end if;
  end if;
  perform private.fin_audit(p_org, case when p_id is null then 'insert' else 'update' end, 'fin_companies', v_id, array['name', 'year_start_month']);
  return v_id;
exception
  when unique_violation then
    raise exception 'There is already a company with this name.' using errcode = '22023';
  when check_violation or not_null_violation then
    raise exception 'Give the company a name of 2 to 120 letters, and a month from 1 to 12 or none.' using errcode = '22023';
end;
$$;

create function public.fin_set_location_company(p_org uuid, p_location uuid, p_company uuid)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_finance(p_org, 'finance.manage', null);
  perform private.require_finance(p_org, 'finance.manage', p_location);
  if p_location is null or not exists (select 1 from private.fin_companies c
                                       where c.id = p_company and c.organisation_id = p_org and c.archived_at is null) then
    raise exception 'That company was not found.' using errcode = '22023';
  end if;
  insert into private.fin_location_companies (location_id, organisation_id, company_id) values (p_location, p_org, p_company)
  on conflict (location_id) do update set company_id = excluded.company_id;
  perform private.fin_audit(p_org, 'update', 'fin_location_companies', p_location, array['company_id']);
end;
$$;

-- From p_from on, this owner counts the figure; choices that start later are replaced. p_from null: for all time.
-- p_owner null: choices that start on p_from or later are taken back.
-- p_confirm_stops: needed when bills, regular costs or typed sales that count now would stop counting, or when choices with a later
-- start would be replaced by this one. Without it nothing changes and the error's detail lists them: {"bills": [...],
-- "regular_costs": [...], "sales_months": [...], "more": 0, "pay_costs": false, "later": [{"from": ..., "choice": ..., "provider": ...}]}.
create function public.fin_set_source(p_org uuid, p_location uuid, p_figure text, p_owner text, p_provider text, p_from date default null,
  p_confirm_stops boolean default false)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_from date := coalesce(p_from, date '2000-01-01');
  v_counted private.fin_counted[];
  v_stops jsonb;
  v_later jsonb;
begin
  if p_location is null then raise exception 'Choose a property.' using errcode = '22023'; end if;
  perform private.require_finance(p_org, 'finance.manage', p_location);
  -- before anything is stored or written to the audit log
  if p_figure is null or p_figure not in ('sales_rooms', 'sales_food_drink', 'sales_events', 'sales_spa', 'sales_other', 'stock', 'cleaning', 'repairs', 'wages', 'agency') then
    raise exception 'That figure was not found.' using errcode = '22023';
  end if;
  -- the total before and after would differ by exactly the pay that stops or starts counting
  if p_figure in ('wages', 'agency') and not coalesce(private.fin_sees_pay(p_org), false) then
    raise exception 'Only someone who can see pay can choose where wages and agency staff come from.' using errcode = '42501';
  end if;
  perform private.fin_check_day(p_from);
  perform private.fin_lock(p_org);
  if extract(day from v_from) <> 1 and (p_owner is distinct from 'takings'
      or (select s.owner from private.fin_source(p_org, p_location, p_figure, v_from - 1) s) <> 'takings') then
    raise exception 'Choose the first day of a month. Only a change from one till to another can be on any day.' using errcode = '22023';
  end if;
  if not coalesce(p_confirm_stops, false) then
    v_counted := array(select c from private.fin_counting(p_org, p_location, p_figure, v_from) c);
    if p_owner is not null then
      select jsonb_agg(jsonb_build_object('from', s.from_day, 'choice', s.owner, 'provider', s.provider) order by s.from_day) into v_later
      from private.fin_sources s where s.location_id = p_location and s.figure = p_figure and s.from_day > v_from;
    end if;
  end if;
  delete from private.fin_sources s where s.location_id = p_location and s.figure = p_figure and s.from_day >= v_from;
  if p_owner is not null then
    insert into private.fin_sources (organisation_id, location_id, figure, from_day, owner, provider)
    values (p_org, p_location, p_figure, v_from, p_owner, p_provider);
  end if;
  v_stops := private.fin_stops(p_org, p_location, p_figure, v_from, v_counted);
  if v_stops is not null or v_later is not null then
    raise exception '%', case when v_stops is null then 'This would replace choices with a later start. Check them, then confirm.'
                              else 'Some amounts that were typed in would stop counting. Check them, then confirm.' end
      using errcode = '22023', detail = (coalesce(v_stops, '{"bills": [], "regular_costs": [], "sales_months": [], "more": 0, "pay_costs": false}')
                                         || jsonb_build_object('later', coalesce(v_later, '[]')))::text;
  end if;
  -- the business's own figures depend on who counts what at its properties
  perform private.fin_mark_stale(p_org, false, x, p_from, null) from unnest(array[p_location, null]) x;
  perform private.fin_audit(p_org, 'update', 'fin_sources', p_location, array[p_figure]);
exception
  when check_violation or not_null_violation then
    raise exception 'That system cannot count this figure.' using errcode = '22023';
end;
$$;

-- p_area null: back to how it starts. Needs pay access too (see the header).
create function public.fin_set_department_area(p_org uuid, p_department uuid, p_area text)
returns void
language plpgsql security definer set search_path = '' as $$
declare v_location uuid; v_found boolean;
begin
  select d.location_id, true into v_location, v_found from public.departments d where d.id = p_department and d.organisation_id = p_org;
  perform private.require_finance(p_org, 'finance.manage', v_location);
  if not coalesce(private.fin_sees_pay(p_org), false) then
    raise exception 'Only someone who can see pay can move a department to another part of the profit and loss.' using errcode = '42501';
  end if;
  if v_found is null then raise exception 'That department was not found.' using errcode = '22023'; end if;
  if p_area is null then
    delete from private.fin_department_areas a where a.department_id = p_department;
  else
    insert into private.fin_department_areas (department_id, organisation_id, area) values (p_department, p_org, p_area)
    on conflict (department_id) do update set area = excluded.area;
  end if;
  perform private.fin_mark_stale(p_org, true, null, null, null);
  perform private.fin_audit(p_org, 'update', 'fin_department_areas', p_department, array['area']);
exception
  when check_violation then
    raise exception 'That part of the business is not one Finance uses.' using errcode = '22023';
end;
$$;

-- p_state: 'used' (it must be entered), 'not_used', 'business_wide' (a cost of the whole business covers this property), or
-- 'both' (the property and the whole business each have this cost).
-- p_location null: depreciation, interest and tax of the business itself, 'used' or 'not_used'.
-- From p_from on (null: for all time); choices that start later are replaced, once p_confirm_later says so: without it nothing
-- changes and the error's detail lists them, {"later": [{"from": ..., "choice": ...}]}. Sales that a property does not have: the source 'none'.
create function public.fin_set_not_used(p_org uuid, p_location uuid, p_line text, p_state text, p_from date default null, p_confirm_later boolean default false)
returns void
language plpgsql security definer set search_path = '' as $$
declare v_from date := coalesce(p_from, date '2000-01-01'); v_later jsonb;
begin
  perform private.require_finance(p_org, 'finance.manage', p_location);
  if not exists (select 1 from private.fin_lines x where x.key = p_line and x.section not in ('sales', 'unmatched', 'memo')) then
    raise exception 'That cost line was not found.' using errcode = '22023';
  end if;
  if p_state is null or p_state not in ('used', 'not_used', 'business_wide', 'both') then
    raise exception 'Choose used, not used, paid by the whole business, or paid by both.' using errcode = '22023';
  end if;
  if p_line in ('wages', 'employer_costs', 'agency') then
    if not coalesce(private.fin_sees_pay(p_org), false) then
      raise exception 'Only someone who can see pay can say who pays wages.' using errcode = '42501';
    end if;
    -- where pay comes from is a source (fin_set_source); this only settles accounts beside a cost of the whole business
    if p_state not in ('used', 'both') then
      raise exception 'For pay, choose used or paid by both.' using errcode = '22023';
    end if;
  end if;
  perform private.fin_check_day(p_from);
  if extract(day from v_from) <> 1 then raise exception 'Choose the first day of a month.' using errcode = '22023'; end if;
  perform private.fin_lock(p_org);
  if not coalesce(p_confirm_later, false) then
    select jsonb_agg(jsonb_build_object('from', n.from_month, 'choice', n.state) order by n.from_month) into v_later from private.fin_not_used n
    where n.organisation_id = p_org and n.location_id is not distinct from p_location and n.line = p_line and n.from_month > v_from;
    if v_later is not null then
      raise exception 'This would replace choices with a later start. Check them, then confirm.' using errcode = '22023', detail = jsonb_build_object('later', v_later)::text;
    end if;
  end if;
  delete from private.fin_not_used n
  where n.organisation_id = p_org and n.location_id is not distinct from p_location and n.line = p_line and n.from_month >= v_from;
  if private.fin_line_state(p_org, p_location, p_line, v_from) <> p_state then
    insert into private.fin_not_used (organisation_id, location_id, line, from_month, state) values (p_org, p_location, p_line, v_from, p_state);
  end if;
  perform private.fin_mark_stale(p_org, false, p_location, p_from, null);
  -- the costs of the whole business ask about this answer
  if p_location is not null then perform private.fin_mark_stale(p_org, false, null, p_from, null); end if;
  perform private.fin_audit(p_org, 'update', 'fin_not_used', p_location, array[p_line]);
exception
  when check_violation then
    raise exception 'This cost line cannot be set like that here.' using errcode = '22023';
end;
$$;

do $g$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname in ('public', 'private') and p.proname like 'fin\_%' loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
end;
$g$;
grant execute on function public.fin_setup(uuid), public.fin_save_settings(uuid, jsonb), public.fin_save_company(uuid, uuid, text, integer),
  public.fin_set_location_company(uuid, uuid, uuid), public.fin_set_source(uuid, uuid, text, text, text, date, boolean),
  public.fin_set_department_area(uuid, uuid, text), public.fin_set_not_used(uuid, uuid, text, text, date, boolean) to authenticated;
