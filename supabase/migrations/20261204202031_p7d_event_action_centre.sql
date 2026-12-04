-- Taventra Hub · Phase 7D · Action Centre items for events.
-- Adds, for events managers: provisional or confirmed events whose final numbers are due
-- within 3 days (or overdue) and not yet recorded; and confirmed events in the next 7 days
-- whose function sheet has never been issued or has changed since it was issued. For
-- anyone: their own open event tasks due within 2 days or overdue. The rest of
-- public.action_items is unchanged from 20261204191106_p7c_stock_action_centre.sql: the
-- new branches are added before its final ORDER BY, and the migration stops if that line
-- is not found.
do $m$
declare
  d text;
  marker text := E'\n  order by 2, 5 nulls last;';
  addition text := $add$

  union all
  -- Final numbers due within 3 days (or overdue) and not yet recorded (managers).
  select 'event_numbers_due',
         case when e.final_numbers_due < private.org_today(p_organisation_id) then 2 else 3 end,
         e.title, l.name, (e.final_numbers_due::timestamp at time zone org.tz),
         '/events/' || e.id, e.id, e.location_id
  from public.ev_events e
  join public.locations l on l.id = e.location_id
  cross join org
  where e.organisation_id = p_organisation_id and e.status in ('provisional', 'confirmed')
    and e.final_guests is null and e.final_numbers_due is not null
    and e.final_numbers_due <= private.org_today(p_organisation_id) + 3
    and e.ends_at > now()
    and private.module_member(p_organisation_id, 'events')
    and private.has_permission(p_organisation_id, 'events.manage')

  union all
  -- Confirmed events in the next 7 days with no issued function sheet, or with changes
  -- since it was issued (managers).
  select 'event_sheet_unissued',
         case when e.starts_at < now() + interval '2 days' then 2 else 3 end,
         e.title, case when e.sheet_version = 0 then 'new' else 'changed' end, e.starts_at,
         '/events/' || e.id || '/sheet/edit', e.id, e.location_id
  from public.ev_events e
  where e.organisation_id = p_organisation_id and e.status = 'confirmed'
    and e.starts_at > now() and e.starts_at < now() + interval '7 days'
    and (e.sheet_version = 0 or e.sheet_changed_at is not null)
    and private.module_member(p_organisation_id, 'events')
    and private.has_permission(p_organisation_id, 'events.manage')

  union all
  -- My open event tasks due within 2 days or overdue.
  select 'event_task_mine',
         case when t.due_on < private.org_today(p_organisation_id) then 2 else 3 end,
         t.title, e.title, (t.due_on::timestamp at time zone org.tz),
         '/events/' || e.id, t.id, e.location_id
  from public.ev_tasks t
  join public.ev_events e on e.id = t.event_id
  cross join org
  where t.organisation_id = p_organisation_id and t.done_at is null
    and t.assignee_id = (select auth.uid())
    and e.status not in ('cancelled', 'completed')
    and t.due_on <= private.org_today(p_organisation_id) + 2
    and private.module_member(p_organisation_id, 'events')
$add$;
begin
  d := pg_get_functiondef('public.action_items(uuid)'::regprocedure);
  if position(marker in d) = 0 then
    raise exception 'action_items: final ORDER BY not found';
  end if;
  if position('event_numbers_due' in d) > 0 then
    raise exception 'action_items: event items already present';
  end if;
  execute replace(d, marker, addition || marker);
end;
$m$;
