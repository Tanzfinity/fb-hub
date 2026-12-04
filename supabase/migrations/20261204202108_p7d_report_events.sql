-- Taventra Hub · Phase 7D · Events in Reports.
-- public.report_events(org, from, to, location): per property, the events that start in
-- the period (all, confirmed, completed, cancelled, open enquiries), the guests at
-- confirmed or completed events (final numbers where recorded) and the quoted value of
-- confirmed and completed events; plus the counts by event type. Quoted values are for
-- events managers only, so this runs as the definer and needs reports.view and
-- events.manage, and includes only the properties the caller can reach.
create or replace function public.report_events(p_org uuid, p_from date, p_to date, p_location uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_tz text;
begin
  if not (private.module_member(p_org, 'reporting') and private.has_permission(p_org, 'reports.view')) then
    raise exception 'You do not have access to reports.' using errcode = '42501';
  end if;
  if p_from is null or p_to is null or p_from > p_to or p_to - p_from > 3660 then
    raise exception 'Choose a period of up to ten years.' using errcode = 'P0001';
  end if;
  if not (private.module_member(p_org, 'events') and private.has_permission(p_org, 'events.manage')) then
    return jsonb_build_object('properties', '[]'::jsonb, 'types', '[]'::jsonb);
  end if;
  select coalesce(timezone, 'Europe/London') into v_tz from public.organisations where id = p_org;

  return (
    with locs as (
      select l.id, l.name from public.locations l
      where l.organisation_id = p_org and (p_location is null or l.id = p_location)
        and private.can_access_location(p_org, l.id)
    ),
    ev as (
      select e.location_id, e.event_type, e.status, coalesce(e.final_guests, e.guests) as guests,
             d.quoted_total_pence
      from public.ev_events e
      left join public.ev_event_details d on d.event_id = e.id
      where e.organisation_id = p_org and e.location_id in (select id from locs)
        and (e.starts_at at time zone v_tz)::date between p_from and p_to
    ),
    per_location as (
      select location_id, count(*) as events,
             count(*) filter (where status = 'confirmed') as confirmed,
             count(*) filter (where status = 'completed') as completed,
             count(*) filter (where status = 'cancelled') as cancelled,
             count(*) filter (where status in ('enquiry', 'provisional')) as pending,
             coalesce(sum(guests) filter (where status in ('confirmed', 'completed')), 0) as guests,
             coalesce(sum(quoted_total_pence) filter (where status in ('confirmed', 'completed')), 0) as value
      from ev group by location_id
    )
    select jsonb_build_object(
      'properties', coalesce((
        select jsonb_agg(jsonb_build_object(
                 'location_id', l.id, 'name', l.name, 'events', p.events, 'confirmed', p.confirmed,
                 'completed', p.completed, 'cancelled', p.cancelled, 'pending', p.pending,
                 'guests', p.guests, 'quoted_pence', p.value)
               order by l.name)
        from locs l join per_location p on p.location_id = l.id), '[]'::jsonb),
      'types', coalesce((
        select jsonb_agg(jsonb_build_object('event_type', t.event_type, 'events', t.events, 'guests', t.guests)
               order by t.events desc, t.event_type)
        from (select event_type, count(*) as events,
                     coalesce(sum(guests) filter (where status in ('confirmed', 'completed')), 0) as guests
              from ev where status <> 'cancelled' group by event_type) t), '[]'::jsonb)
    )
  );
end;
$$;
revoke all on function public.report_events(uuid, date, date, uuid) from public, anon;
grant execute on function public.report_events(uuid, date, date, uuid) to authenticated;
