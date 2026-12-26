-- Taventra Hub · Finance Part 1 (6/6): reading the profit and loss, and closing a month (26/12/2026).
-- Plan: docs/superpowers/plans/2026-12-26-finance-part-1.md, task 6.
--
--  * public.fin_profit_and_loss() is the only way out for the monthly rows. It works out any month that was never
--    worked out or is out of date before it answers, so an empty answer never looks like £0, and it applies the
--    pay-privacy rule for each reader: to locked months too, because those are stored whole.
--  * A reader without pay access who covers the whole business gets one answer, worked out from every property,
--    whichever property they ask for. See 20270110100050_fin_wages.sql.
--  * People counts are never returned.
--  * A month is open, provisional or locked. Locking keeps a copy of the rows; the month then shows that copy, and
--    "changed since locking" if its records would now give something else. A month with something missing, with a
--    system still to choose, or that has not ended cannot be locked. Reopening needs finance.manage and a reason.
--    Every change is a new version; none is removed. The business's own costs are locked apart from the properties'.
--  * A cost entered once for the whole business (one insurance bill, say) is not "missing" in the business's figures.
--    A property's own figures still say so until the business marks the cost as not used there.
--  * The database returns at most 1,000 rows at a time to a browser: a year for several properties can pass that, so
--    callers read it in pages. The order is fixed (month, property, line, part of the business).
--  * The first read of a long period works out every month in one go: 60 property-months with 200 staff took 3 s on the
--    local harness, and a signed-in request may take 8 s. A page that opens a year for the first time should call
--    fin_refresh() a month at a time first; months already worked out are read in hundredths of a second.
-- Tests: supabase/tests/fin_periods_test.sql, src/modules/finance/statement.test.ts.

create table private.fin_months (
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  location_id uuid,                       -- null = the business itself
  month date not null check (extract(day from month) = 1),
  version integer not null check (version >= 1),
  status text not null check (status in ('open', 'provisional', 'locked')),
  rows jsonb,
  closed_by uuid references public.profiles (id) on delete set null,
  closed_at timestamptz not null default now(),
  reason text check (char_length(btrim(reason)) between 2 and 300),
  constraint fin_months_once unique nulls not distinct (organisation_id, location_id, month, version),
  constraint fin_months_rows_check check ((status = 'locked') = (rows is not null)),
  foreign key (location_id, organisation_id) references public.locations (id, organisation_id) on delete cascade
);
create index fin_months_location_idx on private.fin_months (location_id, organisation_id);
create index fin_months_closed_by_idx on private.fin_months (closed_by);
alter table private.fin_months enable row level security;
revoke all on private.fin_months from public, anon, authenticated;

create function private.fin_latest_months(p_org uuid)
returns setof private.fin_months
language sql stable security definer set search_path = '' as $$
  select distinct on (m.location_id, m.month) m.* from private.fin_months m
  where m.organisation_id = p_org order by m.location_id, m.month, m.version desc;
$$;

create or replace function private.fin_month_locked(p_org uuid, p_location uuid, p_from date, p_to date)
returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from private.fin_latest_months(p_org) m
                 where m.location_id is not distinct from p_location and m.status = 'locked'
                   and m.month between date_trunc('month', p_from)::date and p_to);
$$;

create function private.fin_rows_of(p_org uuid, p_location uuid, p_month date)
returns setof private.fin_row
language sql stable security definer set search_path = '' as $$
  select r.location_id, r.month, r.area, r.line, r.amount_pence, r.people, r.status, r.source
  from private.fin_month_rows r
  where r.organisation_id = p_org and r.location_id is not distinct from p_location and r.month = p_month;
$$;

create function private.fin_whole_cost(p_org uuid, p_month date, p_line text)
returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from private.fin_month_rows r where r.organisation_id = p_org and r.location_id is null and r.month = p_month
                 and r.line = p_line and r.amount_pence is not null);
$$;

create function public.fin_profit_and_loss(p_org uuid, p_location uuid default null, p_from date default null, p_to date default null)
returns table (location_id uuid, month date, area text, line text, amount_pence bigint, status text, source text,
               month_status text, changed_since_lock boolean)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare
  v_pay boolean;
  v_whole boolean;
  v_scope uuid := p_location;
  v_rows private.fin_row[];
  v_states jsonb := '{}';
  s record;
begin
  perform private.require_finance(p_org, 'finance.view', p_location);
  perform private.fin_check_months(p_org, p_from, p_to, 13);
  v_pay := coalesce(private.fin_sees_pay(p_org), false);
  v_whole := coalesce(private.fin_whole_business(p_org), false);
  -- Hiding one property's pay can depend on the others, when this reader can see them all.
  if not v_pay and v_whole then v_scope := null; end if;
  perform private.fin_ensure(p_org, v_scope, p_from, p_to, null);

  with z as (
    select x.location_id, x.month, m.rows, coalesce(m.status, 'open') as status
    from private.fin_scope(p_org, v_scope, p_from, p_to) x
    left join private.fin_latest_months(p_org) m on m.location_id is not distinct from x.location_id and m.month = x.month
  ), w as (
    select z.location_id, z.month, z.status, r.kept, r.live
    from z cross join lateral (
      select case when z.status = 'locked' then array(select k from jsonb_populate_recordset(null::private.fin_row, z.rows) k) end as kept,
             array(select l from private.fin_rows_of(p_org, z.location_id, z.month) l) as live) r
  )
  select (select array_agg(u) from w cross join lateral unnest(coalesce(w.kept, w.live)) u),
         (select jsonb_object_agg(coalesce(w.location_id::text, '') || w.month, jsonb_build_object('status', w.status,
            'changed', w.status = 'locked' and (
              select count(*) from (select a.area, a.line, a.amount_pence, a.status from unnest(w.kept) a
                                    intersect select b.area, b.line, b.amount_pence, b.status from unnest(w.live) b) same
            ) <> greatest(cardinality(w.kept), cardinality(w.live)))) from w)
  into v_rows, v_states;

  return query
  select f.location_id, f.month, f.area, f.line, f.amount_pence, f.status, f.source,
    coalesce(v_states -> (coalesce(f.location_id::text, '') || f.month) ->> 'status', 'open'),
    coalesce((v_states -> (coalesce(f.location_id::text, '') || f.month) ->> 'changed')::boolean, false)
  from (
    select a.* from unnest(v_rows) a where v_pay
    union all
    select b.* from private.fin_apply_pay_privacy(coalesce(v_rows, '{}'), (private.fin_settings_of(p_org)).min_pay_group, v_whole, p_location) b where not v_pay
  ) f
  left join private.fin_lines l on l.key = f.line
  -- one cost for the whole business: the properties are not missing it here
  where not (p_location is null and f.location_id is not null and f.status = 'missing' and private.fin_whole_cost(p_org, f.month, f.line))
  order by f.month, f.location_id nulls last, l.sort, f.area;
end;
$$;

create function public.fin_set_month_status(p_org uuid, p_location uuid, p_month date, p_status text, p_reason text)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  m0 constant date := date_trunc('month', p_month)::date;
  o private.fin_months;
  v_from text;
  v_missing text;
  v_rows jsonb;
begin
  perform private.require_finance(p_org, 'finance.bills', p_location);
  if m0 is null or p_status is null or p_status not in ('open', 'provisional', 'locked') then
    raise exception 'Choose a month, and open, provisional or locked.' using errcode = '22023';
  end if;
  perform private.fin_lock(p_org);
  select * into o from private.fin_latest_months(p_org) m where m.location_id is not distinct from p_location and m.month = m0;
  v_from := coalesce(o.status, 'open');
  if v_from = p_status then raise exception 'The month already has this status.' using errcode = '22023'; end if;
  if v_from = 'locked' then
    perform private.require_finance(p_org, 'finance.manage', p_location);
    if char_length(btrim(coalesce(p_reason, ''))) not between 2 and 300 then
      raise exception 'Say why the month is reopened.' using errcode = '22023';
    end if;
  end if;
  if p_status = 'locked' then
    if m0 >= date_trunc('month', private.org_today(p_org)) then
      raise exception 'A month can be locked once it has ended.' using errcode = '22023';
    end if;
    perform private.fin_work_out_month(p_org, p_location, m0);
    -- the business's own costs decide whether a property is missing one
    perform private.fin_ensure(p_org, null, m0, m0, null);
    select string_agg(distinct r.line, ', ') into v_missing
    from private.fin_rows_of(p_org, p_location, m0) r
    where r.status = 'choose_source' or (r.status = 'missing' and not private.fin_whole_cost(p_org, m0, r.line));
    if v_missing is not null then
      raise exception 'This month cannot be locked yet: some figures are missing or need a choice.' using errcode = '22023', detail = v_missing;
    end if;
    select coalesce(jsonb_agg(to_jsonb(r)), '[]') into v_rows from private.fin_rows_of(p_org, p_location, m0) r;
  end if;
  insert into private.fin_months (organisation_id, location_id, month, version, status, rows, closed_by, reason)
  values (p_org, p_location, m0, coalesce(o.version, 0) + 1, p_status, v_rows, (select auth.uid()), nullif(btrim(p_reason), ''));
  perform private.fin_audit(p_org, 'update', 'fin_months', p_location, array['status']);
exception
  when check_violation then
    raise exception 'The reason can have up to 300 letters.' using errcode = '22023';
end;
$$;

revoke all on function private.fin_latest_months(uuid), private.fin_month_locked(uuid, uuid, date, date), private.fin_rows_of(uuid, uuid, date),
  private.fin_whole_cost(uuid, date, text), public.fin_profit_and_loss(uuid, uuid, date, date),
  public.fin_set_month_status(uuid, uuid, date, text, text) from public, anon, authenticated;
grant execute on function public.fin_profit_and_loss(uuid, uuid, date, date), public.fin_set_month_status(uuid, uuid, date, text, text) to authenticated;
