-- Events: choosing sheet readers no longer notifies new readers while the event is reopened
-- (enquiry or provisional). Readers can only open the issued sheet of a confirmed or completed
-- event, so a notification then would send the title and date to someone who cannot open it.
-- Also checks permission before taking the event-row lock (as ev_add_menu / ev_issue_sheet do),
-- so a caller without access cannot hold the lock. Started from the live definition.
create or replace function public.ev_set_sheet_readers(
  p_organisation_id uuid, p_event_id uuid, p_department_ids uuid[], p_user_ids uuid[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  e public.ev_events;
  v_depts uuid[] := array(select distinct x from unnest(coalesce(p_department_ids, '{}'::uuid[])) x where x is not null);
  v_users uuid[] := array(select distinct x from unnest(coalesce(p_user_ids, '{}'::uuid[])) x where x is not null);
  v_before uuid[];
  r record;
begin
  select * into e from public.ev_events
  where id = p_event_id and organisation_id = p_organisation_id;
  if e.id is null or not private.ev_can_write_sheet(p_organisation_id, e.location_id) then
    raise exception 'You cannot change this event.' using errcode = '42501';
  end if;
  select * into e from public.ev_events where id = e.id for update;
  if e.status = 'cancelled' then
    raise exception 'This event is cancelled. Reopen it before choosing who reads its sheet.' using errcode = 'P0001';
  end if;
  if cardinality(v_depts) > 20 or cardinality(v_users) > 50 then
    raise exception 'Choose up to 20 departments and 50 people.' using errcode = 'P0001';
  end if;
  if exists (
    select 1 from unnest(v_depts) x
    where not exists (
      select 1 from public.departments d
      where d.id = x and d.organisation_id = p_organisation_id and d.archived_at is null
        and (d.location_id is null or d.location_id = e.location_id))
  ) then
    raise exception 'Choose departments at this property.' using errcode = 'P0001';
  end if;
  if exists (select 1 from unnest(v_users) x where not private.can_own_incident(p_organisation_id, e.location_id, x)) then
    raise exception 'Choose people who work at this property.' using errcode = 'P0001';
  end if;

  v_before := array(select private.ev_sheet_reader_people(e.id));

  delete from public.ev_sheet_readers s
  where s.event_id = e.id
    and ((s.department_id is not null and s.department_id <> all (v_depts))
         or (s.user_id is not null and s.user_id <> all (v_users)));
  insert into public.ev_sheet_readers (organisation_id, event_id, department_id, added_by)
  select p_organisation_id, e.id, x, (select auth.uid()) from unnest(v_depts) x
  on conflict do nothing;
  insert into public.ev_sheet_readers (organisation_id, event_id, user_id, added_by)
  select p_organisation_id, e.id, x, (select auth.uid()) from unnest(v_users) x
  on conflict do nothing;

  -- Once a sheet has been issued, and while readers can open it (confirmed or completed), tell
  -- the people who have just become readers. (private.notify skips the caller and anyone Events
  -- is closed to.)
  if e.sheet_version > 0 and e.status in ('confirmed', 'completed') then
    for r in
      select p.u from private.ev_sheet_reader_people(e.id) p(u) where p.u <> all (v_before)
    loop
      perform private.notify(p_organisation_id, r.u, 'events.sheet_issued', 'Function sheet shared with you',
        e.title || ' on ' || to_char(e.starts_at at time zone 'Europe/London', 'DD/MM/YYYY'),
        '/events/' || e.id || '/sheet');
    end loop;
  end if;
end;
$$;

revoke all on function public.ev_set_sheet_readers(uuid, uuid, uuid[], uuid[]) from public, anon;
grant execute on function public.ev_set_sheet_readers(uuid, uuid, uuid[], uuid[]) to authenticated;
