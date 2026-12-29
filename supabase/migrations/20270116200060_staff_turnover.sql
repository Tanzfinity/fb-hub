-- Taventra Hub · staff turnover in the Workforce reports (owner, 29/12/2026).
-- Turnover = people whose last day was in the period ÷ the average of the people employed on its first and
-- its last day. The function gives the three counts; the page works out the rate and shows none when the
-- average is under 5 people, where one person moves it too far.
--   * Employed on a day: started on or before it (start date, else the day they were added), last day on or
--     after it. Someone deleted with no end date left on the day they were deleted.
--   * A period that runs into the future stops today; a leaving date still ahead is not a leaver.
--   * Scope: staff.view, for the people the caller manages (everybody with access to all properties).
--   * Someone who left and came back has no leaving date any more, so that earlier time is not counted.
-- team_leavers() now goes by the last day too. It read only audit entries of deleted membership rows, which
-- the app has not written since 04/12/2026 (deleted people are kept), so the list stayed empty.
-- Previous version: 20261224010010_names_never_addresses. Test: supabase/tests/leaving_test.sql.
create function public.staff_turnover(p_org uuid, p_from date, p_to date)
returns table (headcount_start integer, headcount_end integer, leavers integer)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_to date;
begin
  if not (private.module_member(p_org, 'staff') and private.has_permission(p_org, 'staff.view')) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 366 then
    raise exception 'Choose a period of up to a year.' using errcode = 'P0001';
  end if;
  v_to := least(p_to, private.org_today(p_org));
  return query
  with people as (
    select coalesce(m.starts_on, (m.joined_at at time zone 'Europe/London')::date) as first_day,
           coalesce(m.ends_on, (m.deleted_at at time zone 'Europe/London')::date) as last_day
    from public.memberships m
    where m.organisation_id = p_org and m.id in (select private.rls_manageable_members('staff.view'))
  )
  select count(*) filter (where p.first_day <= p_from and (p.last_day is null or p.last_day >= p_from))::int,
         count(*) filter (where p.first_day <= v_to and (p.last_day is null or p.last_day >= v_to))::int,
         count(*) filter (where p.last_day between p_from and v_to)::int
  from people p;
end;
$$;
revoke all on function public.staff_turnover(uuid, date, date) from public, anon;
grant execute on function public.staff_turnover(uuid, date, date) to authenticated;

create or replace function public.team_leavers(p_org uuid, p_from date, p_to date)
returns table (left_at timestamptz, full_name text, joined_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if not (private.module_member(p_org, 'staff')
          and private.has_permission(p_org, 'staff.view')
          and private.has_permission(p_org, 'locations.access_all')) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if p_to < p_from or p_to - p_from > 366 then
    raise exception 'Choose a period of up to a year.' using errcode = 'P0001';
  end if;
  return query
  with gone as (
    select (x.last_day::timestamp at time zone 'Europe/London') as gone_at, x.user_id, x.joined
    from (select m.user_id, m.joined_at as joined,
                 coalesce(m.ends_on, (m.deleted_at at time zone 'Europe/London')::date) as last_day
          from public.memberships m where m.organisation_id = p_org) x
    where x.last_day between p_from and least(p_to, private.org_today(p_org))
    union all
    -- Rows removed outright, before deleted people were kept.
    select al.occurred_at, private.try_uuid(al.changes ->> 'user_id'), nullif(al.changes ->> 'joined_at', '')::timestamptz
    from public.audit_logs al
    where al.organisation_id = p_org and al.entity_type = 'memberships' and al.action = 'delete'
      and (al.occurred_at at time zone 'Europe/London')::date between p_from and p_to
  )
  select g.gone_at,
    case when p.id is null then 'Former team member' else private.person_name(p.preferred_name, p.full_name) end,
    g.joined
  from gone g
  left join public.profiles p on p.id = g.user_id
  order by g.gone_at desc, g.user_id;
end;
$$;
