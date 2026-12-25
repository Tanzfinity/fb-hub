-- Taventra Hub · Events online enquiries 4/5: the report.
-- Plan: docs/superpowers/plans/2026-12-25-events-enquiries.md. Tests: supabase/tests/events_enquiries_test.sql (Q13).
-- Enquiries by the month they arrived and by type: answered, middle time to the first answer (hours) and won (the
-- booking is confirmed or completed). Spam is left out. Counts only. The same access as public.report_events.
create function public.report_event_enquiries(p_org uuid, p_from date, p_to date, p_location uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not (private.module_member(p_org, 'reporting') and private.has_permission(p_org, 'reports.view')) then
    raise exception 'You do not have access to reports.' using errcode = '42501';
  end if;
  if p_from is null or p_to is null or p_from > p_to or p_to - p_from > 3660 then
    raise exception 'Choose a period of up to ten years.' using errcode = 'P0001';
  end if;
  if not (private.module_member(p_org, 'events') and private.has_permission(p_org, 'events.manage')) then
    return jsonb_build_object('months', '[]'::jsonb, 'types', '[]'::jsonb);
  end if;
  if not exists (select 1 from private.rls_department_kind_or_absent_locations('events') k
                 where k.organisation_id = p_org and (p_location is null or k.location_id = p_location)) then
    raise exception 'Event figures are for the people who run events at this property.' using errcode = '42501';
  end if;
  return (
    with q as (
      select to_char(x.created_at at time zone 'Europe/London', 'YYYY-MM') as month, x.event_type,
             x.answered_at is not null as answered,
             case when x.answered_at is not null then extract(epoch from x.first_answered_at - x.created_at) / 3600.0 end as hours,
             coalesce(e.status in ('confirmed', 'completed'), false) as won
      from public.ev_enquiries x left join public.ev_events e on e.id = x.event_id
      where x.organisation_id = p_org and x.status <> 'spam'
        and (p_location is null or x.location_id = p_location)
        and (x.created_at at time zone 'Europe/London')::date between p_from and p_to
        and private.can_access_location(p_org, x.location_id)
        and (x.organisation_id, x.location_id) in (
              select k.organisation_id, k.location_id from private.rls_department_kind_or_absent_locations('events') k)
    )
    select jsonb_build_object(
      'months', coalesce((select jsonb_agg(to_jsonb(m) order by m.month) from (
        select month, count(*) as enquiries, count(*) filter (where answered) as answered,
               round((percentile_cont(0.5) within group (order by hours))::numeric, 1) as hours,
               count(*) filter (where won) as won
        from q group by month) m), '[]'::jsonb),
      'types', coalesce((select jsonb_agg(to_jsonb(y) order by y.enquiries desc, y.event_type) from (
        select event_type, count(*) as enquiries, count(*) filter (where won) as won
        from q group by event_type) y), '[]'::jsonb))
  );
end;
$$;
revoke all on function public.report_event_enquiries(uuid, date, date, uuid) from public, anon;
grant execute on function public.report_event_enquiries(uuid, date, date, uuid) to authenticated;
