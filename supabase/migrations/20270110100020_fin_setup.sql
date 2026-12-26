-- Taventra Hub · Finance Part 1 (2/6): set-up, companies, cost lines and who counts each figure (26/12/2026).
-- Plan: docs/superpowers/plans/2026-12-26-finance-part-1.md, task 2.
--
--  * Every table is in schema private with no grants: only the public.fin_* functions reach them.
--  * Nothing about a business is fixed here: a missing row means "as it starts" (private.fin_source,
--    private.fin_department_area and private.fin_settings_of work out the default each time, so a
--    module switched on later is picked up).
--  * One owner per figure and property: the till ("takings"), a Taventra module, or bills. "none" means
--    the property does not have it.
--  * Pay privacy: min_pay_group is 5 or more, checked by the table itself.
--  * Moving a department between areas needs pay access too: comparing an area before and after the
--    move would show what that department's people earn.
--  * The audit log gets the names of the settings that changed, never a value or an amount.
-- Tests: supabase/tests/fin_setup_test.sql.

create table private.fin_lines (
  key text primary key,
  section text not null check (section in ('sales', 'stock', 'wages', 'direct', 'shared', 'property', 'below', 'memo')),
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
  -- Shown beside the profit and loss and never added: waste is already inside stock, one-off costs inside
  -- their own lines (they are added back for the adjusted EBITDA only).
  ('memo_waste', 'memo', 36), ('memo_one_off', 'memo', 37)) x(key, section, ord);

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
  figure text not null check (figure in ('sales_rooms', 'sales_food_drink', 'sales_events', 'sales_spa', 'sales_other', 'stock', 'repairs', 'wages')),
  owner text not null,
  provider text,
  primary key (location_id, figure),
  foreign key (location_id, organisation_id) references public.locations (id, organisation_id) on delete cascade,
  constraint fin_sources_owner_check check (
    owner = 'none'
    or (figure like 'sales\_%' and owner = 'takings')
    or (figure = 'sales_events' and owner = 'events')
    or (figure = 'sales_spa' and owner = 'spa')
    or (figure = 'stock' and owner in ('stock', 'bills'))
    or (figure = 'repairs' and owner in ('maintenance', 'bills'))
    or (figure = 'wages' and owner in ('clock', 'bills'))),
  -- a real system only: practice data never enters Finance
  constraint fin_sources_provider_check check (
    provider is null
    or (owner = 'takings' and provider ~ '^[a-z][a-z0-9_]{1,40}$' and provider !~ '^mock_' and provider <> 'manual'))
);
create index fin_sources_location_idx on private.fin_sources (location_id, organisation_id);

create table private.fin_not_used (
  organisation_id uuid not null,
  location_id uuid not null,
  line text not null references private.fin_lines (key),
  primary key (location_id, line),
  foreign key (location_id, organisation_id) references public.locations (id, organisation_id) on delete cascade
);
create index fin_not_used_location_idx on private.fin_not_used (location_id, organisation_id);
create index fin_not_used_line_idx on private.fin_not_used (line);

-- Which months have been worked out, and when. No row: work it out again before anyone reads it.
create table private.fin_month_runs (
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  location_id uuid,                       -- null = costs of the whole business
  month date not null check (extract(day from month) = 1),
  worked_out_at timestamptz not null default now(),
  unique nulls not distinct (organisation_id, location_id, month),
  foreign key (location_id, organisation_id) references public.locations (id, organisation_id) on delete cascade
);
create index fin_month_runs_location_idx on private.fin_month_runs (location_id, organisation_id);

alter table private.fin_lines enable row level security;
alter table private.fin_settings enable row level security;
alter table private.fin_companies enable row level security;
alter table private.fin_location_companies enable row level security;
alter table private.fin_department_areas enable row level security;
alter table private.fin_sources enable row level security;
alter table private.fin_not_used enable row level security;
alter table private.fin_month_runs enable row level security;
revoke all on private.fin_lines, private.fin_settings, private.fin_companies, private.fin_location_companies,
  private.fin_department_areas, private.fin_sources, private.fin_not_used, private.fin_month_runs
  from public, anon, authenticated;

-- Who may see one person's pay. Without the HR & Pay module the permission and two-step sign-in still count,
-- so a business that has Finance only can read the wages it typed in.
create function private.fin_sees_pay(p_org uuid)
returns boolean
language sql stable security definer set search_path = '' as $$
  select case when private.module_enabled(p_org, 'hr_pay') then private.hr_can(p_org, 'pay.manage')
              else private.is_org_member(p_org) and private.has_permission(p_org, 'pay.manage') and private.session_is_aal2() end;
$$;

create function private.fin_audit(p_org uuid, p_action text, p_entity text, p_id uuid, p_fields text[])
returns void
language sql security definer set search_path = '' as $$
  insert into public.audit_logs (organisation_id, actor_id, action, entity_type, entity_id, changes)
  values (p_org, (select auth.uid()), p_action, p_entity, p_id, jsonb_build_object('fields', to_jsonb(coalesce(p_fields, '{}'::text[]))));
$$;

-- One writer at a time per business: a month is never stored from half-changed records.
create function private.fin_lock(p_org uuid)
returns void
language sql security definer set search_path = '' as $$
  select pg_advisory_xact_lock(hashtextextended('finance:' || p_org::text, 0));
$$;

-- Call after a change: the months are worked out again before they are read. Null dates: every month.
-- p_everywhere: every property and the business itself; otherwise only p_location (null = the business itself).
create function private.fin_mark_stale(p_org uuid, p_everywhere boolean, p_location uuid, p_from date, p_to date)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.fin_lock(p_org);
  delete from private.fin_month_runs r
  where r.organisation_id = p_org and (p_everywhere or r.location_id is not distinct from p_location)
    and (p_from is null or r.month >= date_trunc('month', p_from)::date) and (p_to is null or r.month <= p_to);
end;
$$;

create function private.fin_settings_of(p_org uuid)
returns private.fin_settings
language plpgsql stable security definer set search_path = '' as $$
declare s private.fin_settings;
begin
  select * into s from private.fin_settings x where x.organisation_id = p_org;
  if not found then
    s.organisation_id := p_org; s.data_in := 'typed'; s.year_start_month := 1; s.day_ends_at := '05:00';
    s.min_pay_group := 5; s.pension_bp := 300;
  end if;
  return s;
end;
$$;

create function private.fin_department_area(p_department uuid)
returns text
language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select a.area from private.fin_department_areas a where a.department_id = d.id),
    case when exists (select 1 from public.spa_settings s where s.department_id = d.id) then 'spa'
         when d.kind in ('foh', 'bar', 'kitchen') then 'food_drink'
         when d.kind in ('housekeeping', 'reception') then 'rooms'
         when d.kind = 'events' then 'events'
         else 'shared' end)
  from public.departments d where d.id = p_department;
$$;

-- Who counts a figure at a property. connected is false when the owner is a module that is not switched on.
create function private.fin_source(p_org uuid, p_location uuid, p_figure text)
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
  left join private.fin_sources s on s.organisation_id = p_org and s.location_id = p_location and s.figure = p_figure
  cross join lateral (select coalesce(s.owner, case
      when p_figure = 'sales_events' and private.module_enabled(p_org, 'events') then 'events'
      when p_figure = 'sales_spa' and private.module_enabled(p_org, 'spa') then 'spa'
      when p_figure like 'sales\_%' then 'takings'
      when p_figure = 'stock' and private.module_enabled(p_org, 'stock') then 'stock'
      when p_figure = 'repairs' and private.module_enabled(p_org, 'maintenance') then 'maintenance'
      when p_figure = 'wages' and private.module_enabled(p_org, 'hr_pay') and private.module_enabled(p_org, 'time_attendance') then 'clock'
      else 'bills' end) as owner) o;
$$;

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
begin
  if not coalesce(private.fin_can(p_org, 'finance.view'), false) then
    raise exception 'You do not have permission to do that.' using errcode = '42501';
  end if;
  s := private.fin_settings_of(p_org);
  return jsonb_build_object(
    'whole_business', v_whole,
    'sees_pay', coalesce(private.fin_sees_pay(p_org), false),
    'settings', to_jsonb(s) - 'organisation_id' - 'updated_by' || jsonb_build_object('day_ends_at', to_char(s.day_ends_at, 'HH24:MI')),
    'companies', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'year_start_month', c.year_start_month,
                    'archived', c.archived_at is not null) order by c.created_at, c.id), '[]')
                  from private.fin_companies c where c.organisation_id = p_org),
    'locations', (select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'name', l.name,
                    'company_id', private.fin_company_of(p_org, l.id),
                    'not_used', (select coalesce(jsonb_agg(n.line order by n.line), '[]') from private.fin_not_used n where n.location_id = l.id),
                    'sources', (select jsonb_object_agg(f, jsonb_build_object('owner', x.owner, 'provider', x.provider,
                                         'connected', x.connected, 'chosen', x.chosen))
                                from unnest(array['sales_rooms', 'sales_food_drink', 'sales_events', 'sales_spa', 'sales_other', 'stock', 'repairs', 'wages']) f
                                cross join lateral private.fin_source(p_org, l.id, f) x),
                    -- the real systems that have sent sales, to choose from when two send the same figure
                    'providers', (select coalesce(jsonb_agg(distinct r.source), '[]') from public.sales_records r
                                  where r.organisation_id = p_org and r.location_id = l.id and r.source <> 'manual' and r.source !~ '^mock_'))
                    order by l.name, l.id), '[]')
                  from public.locations l where l.organisation_id = p_org and l.archived_at is null and l.id = any (v_mine)),
    'departments', (select coalesce(jsonb_agg(jsonb_build_object('id', d.id, 'name', d.name, 'location_id', d.location_id,
                      'area', private.fin_department_area(d.id),
                      'chosen', exists (select 1 from private.fin_department_areas a where a.department_id = d.id)) order by d.name, d.id), '[]')
                    from public.departments d
                    where d.organisation_id = p_org and d.archived_at is null
                      and case when d.location_id is null then v_whole else d.location_id = any (v_mine) end),
    'lines', (select jsonb_agg(jsonb_build_object('key', x.key, 'section', x.section, 'by_area', x.by_area, 'needed', x.needed) order by x.sort)
              from private.fin_lines x where x.section <> 'memo'));
end;
$$;

create function public.fin_save_settings(p_org uuid, p jsonb)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  s private.fin_settings;
  v_keys constant text[] := array['accounts_in', 'data_in', 'year_start_month', 'day_ends_at', 'capex_min_pence', 'min_pay_group', 'pension_bp', 'set_up'];
  v_changed text[];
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
      updated_by = (select auth.uid()), updated_at = now()
    where x.organisation_id = p_org;
  exception
    when check_violation or not_null_violation or data_exception then
      if p ? 'min_pay_group' and (p ->> 'min_pay_group') ~ '^-?[0-9]{1,6}$' and (p ->> 'min_pay_group')::integer < 5 then
        raise exception 'Wages are hidden for groups of fewer than 5 people. You can raise this number but not lower it.' using errcode = '22023';
      end if;
      raise exception 'Those settings are not valid.' using errcode = '22023';
  end;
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

-- p_owner null: back to how it starts.
create function public.fin_set_source(p_org uuid, p_location uuid, p_figure text, p_owner text, p_provider text)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_location is null then raise exception 'Choose a property.' using errcode = '22023'; end if;
  perform private.require_finance(p_org, 'finance.manage', p_location);
  if p_owner is null then
    delete from private.fin_sources s where s.location_id = p_location and s.figure = p_figure;
  else
    insert into private.fin_sources (organisation_id, location_id, figure, owner, provider)
    values (p_org, p_location, p_figure, p_owner, p_provider)
    on conflict (location_id, figure) do update set owner = excluded.owner, provider = excluded.provider;
  end if;
  perform private.fin_mark_stale(p_org, false, p_location, null, null);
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

create function public.fin_set_not_used(p_org uuid, p_location uuid, p_line text, p_not_used boolean)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_location is null then raise exception 'Choose a property.' using errcode = '22023'; end if;
  perform private.require_finance(p_org, 'finance.manage', p_location);
  if not exists (select 1 from private.fin_lines x where x.key = p_line and x.section not in ('sales', 'memo')) then
    raise exception 'That cost line was not found.' using errcode = '22023';
  end if;
  if coalesce(p_not_used, false) then
    insert into private.fin_not_used (organisation_id, location_id, line) values (p_org, p_location, p_line) on conflict do nothing;
  else
    delete from private.fin_not_used n where n.location_id = p_location and n.line = p_line;
  end if;
  perform private.fin_mark_stale(p_org, false, p_location, null, null);
  perform private.fin_audit(p_org, 'update', 'fin_not_used', p_location, array[p_line]);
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
  public.fin_set_location_company(uuid, uuid, uuid), public.fin_set_source(uuid, uuid, text, text, text),
  public.fin_set_department_area(uuid, uuid, text), public.fin_set_not_used(uuid, uuid, text, boolean) to authenticated;
