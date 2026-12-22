-- Guest complaint and recovery log (21/12/2026): weekly patterns for the Guest feedback page.
-- For the sites and departments the caller can reach, the period and the one of the same length
-- just before it: complaints (guest issues and food complaints), requests, recovery cost (complaints
-- and requests), outcomes, complaints by cause and area (where a recovery was recorded) and by day
-- of the week (Monday first, in the business's time zone). Needs Issues and incidents.manage.
-- Up to 366 days. Worked out when asked; nothing is stored.

create function public.guest_feedback_summary(p_org uuid, p_from date, p_to date)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_tz text;
  v_days int;
begin
  if not (private.module_member(p_org, 'incidents') and private.has_permission(p_org, 'incidents.manage')) then
    raise exception 'You do not have access to guest feedback.' using errcode = '42501';
  end if;
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 366 then
    raise exception 'Choose a period of up to a year.' using errcode = '22023';
  end if;
  select coalesce(o.timezone, 'Europe/London') into v_tz from public.organisations o where o.id = p_org;
  v_days := p_to - p_from + 1;

  return (
    with periods(name, d_from, d_to) as (
      values ('current', p_from, p_to), ('previous', p_from - v_days, p_from - 1)
    ),
    rows as (
      select pr.name,
             (ir.kind = 'guest_request') as is_request,
             (ir.reported_at at time zone v_tz)::date as day,
             g.area, g.cause, g.cost_pence, g.outcome
      from periods pr
      join public.incident_reports ir
        on ir.organisation_id = p_org
       and ir.reported_at >= (pr.d_from::timestamp at time zone v_tz)
       and ir.reported_at < ((pr.d_to + 1)::timestamp at time zone v_tz)
       and (ir.kind in ('guest', 'guest_request') or (ir.kind = 'food_safety' and ir.food_category = 'complaint'))
      left join public.guest_recoveries g on g.incident_id = ir.id
      where private.can_access_location(p_org, ir.location_id)
        and private.can_access_department(p_org, ir.location_id, ir.department_id)
    ),
    agg as (
      select pr.name,
        jsonb_build_object(
          'complaints', count(r.day) filter (where not r.is_request),
          'requests', count(r.day) filter (where r.is_request),
          'cost_pence', coalesce(sum(r.cost_pence), 0),
          'happy', count(*) filter (where not r.is_request and r.outcome = 'happy'),
          'not_happy', count(*) filter (where not r.is_request and r.outcome = 'not_happy'),
          'unknown', count(*) filter (where not r.is_request and r.outcome = 'unknown'),
          'by_cause', coalesce((select jsonb_object_agg(c.cause, c.n) from (
              select r2.cause, count(*) as n from rows r2
              where r2.name = pr.name and not r2.is_request and r2.cause is not null group by r2.cause) c), '{}'::jsonb),
          'by_area', coalesce((select jsonb_object_agg(a.area, a.n) from (
              select r2.area, count(*) as n from rows r2
              where r2.name = pr.name and not r2.is_request and r2.area is not null group by r2.area) a), '{}'::jsonb),
          'by_weekday', (select jsonb_agg(coalesce(w.n, 0) order by d.dow) from generate_series(1, 7) d(dow)
              left join (select extract(isodow from r2.day)::int as dow, count(*) as n from rows r2
                         where r2.name = pr.name and not r2.is_request group by 1) w on w.dow = d.dow)
        ) as figures
      from periods pr
      left join rows r on r.name = pr.name
      group by pr.name
    )
    select jsonb_object_agg(name, figures) from agg
  );
end;
$$;
revoke all on function public.guest_feedback_summary(uuid, date, date) from public, anon;
grant execute on function public.guest_feedback_summary(uuid, date, date) to authenticated;
