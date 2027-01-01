-- Taventra Hub · Days of earlier months that nobody signed (idea 1, approved by the owner on 01/01/2027).
-- The daily close shows one month, so on the 1st the last day of the month before was out of sight: "0 waiting", and nothing in My work or on the overview.
--  * private.fin_unsigned_rows(): the days, for a person who may open Finance and sign. Only where the daily close is switched on, from the day it counts from,
--    days that are over, in the last six ended months (the same six that the overview looks at for months to close), and not in a closed month.
--    Also, as in private.fin_closes_days(), a day before that one that was handed in or closed before: it still holds its month open.
--    mine = false: the person counted a till or handed in that day, and the property wants a second person, so somebody else has to sign.
--  * public.fin_unsigned_days(): the same for the screens, added up for each property. Same permission and two-step rules as the daily close page.
--  * private.fin_days_attention(): one line for each property in My work (Action Centre kind day_unsigned), with a link to the oldest day.
-- Rolling back: docs/rollback/2027-02-10-unsigned-days.sql. Test: fin_unsigned_days_test.sql.
create function private.fin_may_sign_days(p_org uuid)
returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(private.fin_can(p_org, 'finance.close_day') and private.has_permission(p_org, 'finance.view'), false);
$$;

create function private.fin_unsigned_rows(p_org uuid, p_location uuid default null, p_except date default null, p_at timestamptz default now())
returns table (location_id uuid, name text, day date, status text, mine boolean)
language sql stable security definer set search_path = '' as $$
  with t as materialized (
    select date_trunc('month', p_at at time zone 'Europe/London')::date as m1, private.fin_trading_day(p_at, (private.fin_settings_of(p_org)).day_ends_at) as running
  ), places as materialized (
    select l.id, l.name, s.second_person, greatest(s.from_day, (t.m1 - interval '6 months')::date) as a, least(t.m1, t.running) - 1 as b
    from t cross join private.fin_close_settings s join public.locations l on l.id = s.location_id
    where s.organisation_id = p_org and s.from_day < t.m1 and l.archived_at is null and (p_location is null or l.id = p_location)
      and l.id in (select private.fin_locations(p_org))
  ), open_months as materialized (   -- first the months that are not closed (a hashed comparison), then their days
    select p.*, g.month::date as month from places p cross join lateral generate_series(date_trunc('month', p.a), p.b, interval '1 month') g(month)
    where g.month::date is distinct from date_trunc('month', p_except)::date
      and (p.id, g.month::date) not in (select m.location_id, m.month from private.fin_latest_months(p_org) m where m.status = 'locked' and m.location_id is not null)
  )
  select p.id, p.name, d.day, coalesce(d.status, 'not_started'),
         d.status is distinct from 'handed_in' or not p.second_person or private.fin_day_part(p.id, d.day, (select auth.uid())) is null
  from open_months p
  cross join lateral (values (greatest(p.a, p.month), least(p.b, (p.month + interval '1 month - 1 day')::date))) r(a, b)
  cross join lateral (   -- a month of one property at a time, by index, so other years and other businesses cost nothing
    select g::date as day, x.status from generate_series(r.a, r.b, interval '1 day') g
    left join (select y.day, y.status from private.fin_days y where y.location_id = p.id and y.day between r.a and r.b offset 0) x on x.day = g::date) d
  where d.status is distinct from 'closed'
    -- a day that was shut has nothing to sign, unless it was handed in or closed before
    and (d.status is not distinct from 'handed_in' or not exists (select 1 from private.fin_closed_days c where c.location_id = p.id and c.day = d.day)
         or exists (select 1 from private.fin_day_closes z where z.location_id = p.id and z.day = d.day))
  union all
  select l.id, l.name, y.day, y.status, y.status <> 'handed_in' or not s.second_person or private.fin_day_part(l.id, y.day, (select auth.uid())) is null
  from t cross join private.fin_close_settings s join public.locations l on l.id = s.location_id
  join private.fin_days y on y.location_id = l.id and y.day >= (t.m1 - interval '6 months')::date and y.day < least(t.m1, t.running) and (s.from_day is null or y.day < s.from_day)
  where s.organisation_id = p_org and l.archived_at is null and (p_location is null or l.id = p_location) and l.id in (select private.fin_locations(p_org))
    and y.status <> 'closed' and (y.status = 'handed_in' or exists (select 1 from private.fin_day_closes z where z.location_id = l.id and z.day = y.day))
    and date_trunc('month', y.day)::date is distinct from date_trunc('month', p_except)::date
    and (l.id, date_trunc('month', y.day)::date) not in (select m.location_id, m.month from private.fin_latest_months(p_org) m where m.status = 'locked' and m.location_id is not null);
$$;

create function public.fin_unsigned_days(p_org uuid, p_location uuid default null, p_except date default null)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not coalesce(private.fin_can(p_org, 'finance.view'), false) then raise exception 'You do not have permission to do that.' using errcode = '42501'; end if;
  perform private.fin_check_day(p_except);
  if not private.fin_may_sign_days(p_org) then return '[]'; end if;
  return (
    with r as materialized (select x.*, row_number() over (partition by x.location_id order by x.day) as n from private.fin_unsigned_rows(p_org, p_location, p_except) x),
    months as (select r.location_id, date_trunc('month', r.day)::date as month, count(*) as n from r group by 1, 2)
    select coalesce(jsonb_agg(y.o order by y.name, y.location_id), '[]') from (
      select r.location_id, r.name, jsonb_build_object('id', r.location_id, 'name', r.name, 'total', count(*), 'mine', count(*) filter (where r.mine),
        'first', coalesce(min(r.day) filter (where r.mine), min(r.day)),
        'days', jsonb_agg(jsonb_build_object('day', r.day, 'status', r.status, 'mine', r.mine) order by r.day) filter (where r.n <= 5),
        'months', (select jsonb_agg(jsonb_build_object('month', m.month, 'n', m.n) order by m.month) from months m where m.location_id = r.location_id)) as o
      from r group by r.location_id, r.name) y);
end;
$$;

create function private.fin_days_attention(p_org uuid)
returns table (kind text, severity integer, title text, detail text, due_at timestamptz, link text, ref_id uuid, location_id uuid)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
begin
  if not private.fin_may_sign_days(p_org) then return; end if;
  return query
  select 'day_unsigned', 2, case when count(*) = 1 then '1 day of an earlier month is not signed' else count(*) || ' days of earlier months are not signed' end,
    x.name || case when count(*) = 1 then ', ' || to_char(min(x.day), 'DD/MM/YYYY') else '. The oldest is ' || to_char(min(x.day), 'DD/MM/YYYY') || '.' end,
    (min(x.day) + 1)::timestamp at time zone 'Europe/London', '/finance/daily-close/' || x.location_id || '/' || min(x.day), x.location_id, x.location_id
  from private.fin_unsigned_rows(p_org) x where x.mine group by x.location_id, x.name;
end;
$$;

do $p$
declare s text; v text;
begin
  s := pg_get_functiondef('private.action_items_for(uuid,text[])'::regprocedure);
  v := replace(s, '  -- Recipe costing: a priced dish whose expected GP', '  -- Finance: days of earlier months that this person can sign. The function decides.
  if v_all or ''day_unsigned'' = any (p_kinds) then
    return query select da.* from private.fin_days_attention(p_organisation_id) da;
  end if;

  -- Recipe costing: a priced dish whose expected GP');
  if v = s then raise exception 'action_items_for has changed: read it again.'; end if;
  execute v;
  s := pg_get_functiondef('private.action_kind_departments()'::regprocedure);
  v := replace(s, '    (''bill_question'',                array[''mine'']),', '    (''bill_question'',                array[''mine'']),
    (''day_unsigned'',                 array[''mine'']),');
  if v = s then raise exception 'action_kind_departments has changed: read it again.'; end if;
  execute v;
end $p$;
insert into private.action_kind_modules (kind, module_key) values ('day_unsigned', 'finance');

revoke all on function private.fin_may_sign_days(uuid), private.fin_unsigned_rows(uuid, uuid, date, timestamptz), private.fin_days_attention(uuid) from public, anon, authenticated, service_role;
grant execute on function private.fin_days_attention(uuid) to authenticated;    -- called by action_items_for as the person; it checks for itself
revoke all on function public.fin_unsigned_days(uuid, uuid, date) from public, anon;
grant execute on function public.fin_unsigned_days(uuid, uuid, date) to authenticated;
