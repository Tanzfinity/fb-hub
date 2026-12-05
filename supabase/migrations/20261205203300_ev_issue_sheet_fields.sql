-- Taventra Hub · Events: issued function sheets carry the event's extra fields (05/12/2026).
--
-- ev_issue_sheet (same signature, from the live definition): the snapshot gains `fields`, every
-- answered field on the event (archived fields included) as {"name", "value"}, with the field's
-- name at the moment of issue, ordered by field position then name. Nothing else changes.

create or replace function public.ev_issue_sheet(p_organisation_id uuid, p_event_id uuid, p_change_note text)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  e public.ev_events;
  v_version integer;
  v_snapshot jsonb;
  v_note text := nullif(btrim(coalesce(p_change_note, '')), '');
  r record;
begin
  select * into e from public.ev_events where id = p_event_id and organisation_id = p_organisation_id for update;
  if e.id is null or not private.ev_can(p_organisation_id, e.location_id, 'events.manage') then
    raise exception 'You cannot change this event.' using errcode = '42501';
  end if;
  if e.status <> 'confirmed' then
    raise exception 'Confirm the event before you issue its function sheet.' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.ev_sheet_lines where event_id = e.id) then
    raise exception 'Add at least one line to the function sheet first.' using errcode = 'P0001';
  end if;
  if e.sheet_version > 0 and v_note is null then
    raise exception 'Say what changed since the last version.' using errcode = 'P0001';
  end if;
  if char_length(v_note) > 500 then
    raise exception 'The note must be 500 characters or fewer.' using errcode = 'P0001';
  end if;

  select jsonb_build_object(
    'title', e.title, 'event_type', e.event_type, 'starts_at', e.starts_at, 'ends_at', e.ends_at,
    'guests', e.guests, 'final_guests', e.final_guests, 'layout', e.layout, 'team_notes', e.team_notes,
    'location', (select l.name from public.locations l where l.id = e.location_id),
    'space', (select s.name from public.ev_spaces s where s.id = e.space_id),
    'coordinator', (select coalesce(p.preferred_name, p.full_name) from public.profiles p where p.id = e.coordinator_id),
    'lines', coalesce((select jsonb_agg(jsonb_build_object('section', l.section, 'at_time', to_char(l.at_time, 'HH24:MI'),
                'description', l.description, 'quantity', l.quantity, 'notes', l.notes) order by l.position)
              from public.ev_sheet_lines l where l.event_id = e.id), '[]'),
    'dietary', coalesce((select jsonb_agg(jsonb_build_object('guest_label', d.guest_label, 'guests', d.guests,
                'requirement', d.requirement, 'allergens', to_jsonb(d.allergens)) order by d.position)
              from public.ev_dietary d where d.event_id = e.id), '[]'),
    'fields', coalesce((select jsonb_agg(jsonb_build_object('name', f.name, 'value', fv.value) order by f.position, f.name)
              from public.ev_event_field_values fv
              join public.ev_fields f on f.id = fv.field_id and f.organisation_id = fv.organisation_id
              where fv.event_id = e.id), '[]'))
  into v_snapshot;

  v_version := e.sheet_version + 1;
  insert into public.ev_sheet_versions (organisation_id, event_id, version, snapshot, change_note, issued_by)
  values (p_organisation_id, e.id, v_version, v_snapshot, v_note, (select auth.uid()));
  update public.ev_events set sheet_version = v_version, sheet_issued_at = now(), sheet_changed_at = null, updated_at = now()
  where id = e.id;

  -- Tell the coordinator and the owners of open tasks (not the person issuing it).
  for r in
    select distinct u from (
      select e.coordinator_id u
      union select t.assignee_id from public.ev_tasks t where t.event_id = e.id and t.done_at is null
    ) x
    where u is not null and u <> (select auth.uid())
  loop
    perform private.notify(p_organisation_id, r.u, 'events.sheet_issued',
      case when v_version = 1 then 'Function sheet issued' else 'Function sheet updated (version ' || v_version || ')' end,
      e.title || ' on ' || to_char(e.starts_at at time zone 'Europe/London', 'DD/MM/YYYY'),
      '/events/' || e.id || '/sheet');
  end loop;
  return v_version;
end;
$$;

revoke all on function public.ev_issue_sheet(uuid, uuid, text) from public, anon;
grant execute on function public.ev_issue_sheet(uuid, uuid, text) to authenticated;
