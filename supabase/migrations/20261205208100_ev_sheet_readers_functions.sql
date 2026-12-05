-- Taventra Hub · Events: choosing sheet readers, notifying them, and auditing shares (05/12/2026).
--
--  * private.ev_sheet_reader_people(event): everyone who reads an event's sheet as a reader
--    (named people, and people assigned to a reader department at the event's property), with
--    an active membership. Internal: used for notifications only.
--  * ev_set_sheet_readers: sheet writers and managers replace an event's reader departments
--    and people. Departments must be active and at the event's property or business-wide;
--    people must work at the property. Up to 20 departments and 50 people. Once a sheet has
--    been issued, people who become readers are told (events.sheet_issued).
--  * ev_reader_options: the departments and people that can be chosen for an event, with
--    whether Events is open to each department (the person_module_ok department rule).
--  * ev_issue_sheet (live definition from 20261205203300, snapshot unchanged): readers are
--    notified too, once each, alongside the coordinator and open task owners.
--  * log_export (live definition from 20261203232604): new kind event_sheet, written when a
--    sheet writer or manager presses Email sheet or Print or save as PDF. Records only the
--    event, the version and how (email or pdf), never the contents. Existing kinds unchanged.
-- User-facing refusals are validated up front and raised as P0001 without detail (42501 when
-- not allowed), so no constraint error can echo a row.

create or replace function private.ev_sheet_reader_people(p_event_id uuid)
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select r.user_id
  from public.ev_sheet_readers r
  join public.ev_events e on e.id = r.event_id
  where r.event_id = p_event_id and r.user_id is not null
    and private.can_own_incident(r.organisation_id, e.location_id, r.user_id)
  union
  select m.user_id
  from public.ev_sheet_readers r
  join public.departments d on d.id = r.department_id and d.archived_at is null
  join public.ev_events e on e.id = r.event_id
  join public.employee_assignments ea
    on ea.department_id = r.department_id and ea.location_id = e.location_id
   and ea.organisation_id = r.organisation_id
  join public.memberships m on m.id = ea.membership_id and m.status = 'active'
  where r.event_id = p_event_id;
$$;
revoke all on function private.ev_sheet_reader_people(uuid) from public, anon, authenticated;

create or replace function public.ev_set_sheet_readers(
  p_organisation_id uuid, p_event_id uuid, p_department_ids uuid[], p_user_ids uuid[]
)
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
  where id = p_event_id and organisation_id = p_organisation_id for update;
  if e.id is null or not private.ev_can_write_sheet(p_organisation_id, e.location_id) then
    raise exception 'You cannot change this event.' using errcode = '42501';
  end if;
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

  -- Once a sheet has been issued, tell the people who have just become readers.
  -- (private.notify skips the caller and anyone Events is closed to.)
  if e.sheet_version > 0 then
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

create or replace function public.ev_reader_options(p_organisation_id uuid, p_event_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_loc uuid;
  v_scoped boolean := coalesce((select md.department_scoped from public.modules md where md.key = 'events'), true);
begin
  select e.location_id into v_loc from public.ev_events e
  where e.id = p_event_id and e.organisation_id = p_organisation_id;
  if v_loc is null or not private.ev_can_write_sheet(p_organisation_id, v_loc) then
    raise exception 'You cannot change this event.' using errcode = '42501';
  end if;

  return jsonb_build_object(
    'departments', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', d.id, 'name', d.name,
               'events_open', not v_scoped
                 or not exists (select 1 from public.department_modules dm where dm.department_id = d.id)
                 or exists (select 1 from public.department_modules dm
                            where dm.department_id = d.id and dm.module_key = 'events'))
             order by lower(d.name), d.id)
      from public.departments d
      where d.organisation_id = p_organisation_id and d.archived_at is null
        and (d.location_id is null or d.location_id = v_loc)), '[]'::jsonb),
    'people', coalesce((
      select jsonb_agg(jsonb_build_object('id', x.id, 'name', x.name, 'departments', x.departments)
             order by lower(x.name), x.id)
      from (
        select p.id, coalesce(nullif(btrim(p.preferred_name), ''), nullif(btrim(p.full_name), ''), 'Team member') as name,
               coalesce((
                 select jsonb_agg(distinct d.name order by d.name)
                 from public.employee_assignments ea
                 join public.departments d on d.id = ea.department_id and d.archived_at is null
                 where ea.membership_id = m.id and ea.location_id = v_loc), '[]'::jsonb) as departments
        from public.memberships m
        join public.profiles p on p.id = m.user_id
        where m.organisation_id = p_organisation_id and m.status = 'active'
          and private.can_own_incident(p_organisation_id, v_loc, m.user_id)
      ) x), '[]'::jsonb));
end;
$$;

do $grants$
declare f text;
begin
  foreach f in array array['ev_set_sheet_readers(uuid, uuid, uuid[], uuid[])', 'ev_reader_options(uuid, uuid)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $grants$;

-- Issue: the live definition with readers added to the people told (snapshot unchanged)
create or replace function public.ev_issue_sheet(p_organisation_id uuid, p_event_id uuid, p_change_note text)
returns integer
language plpgsql
security definer
set search_path = ''
as $function$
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

  -- Tell the coordinator, the owners of open tasks and the sheet's readers, once each
  -- (not the person issuing it).
  for r in
    select distinct u from (
      select e.coordinator_id u
      union select t.assignee_id from public.ev_tasks t where t.event_id = e.id and t.done_at is null
      union select rp.u from private.ev_sheet_reader_people(e.id) rp(u)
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
$function$;
revoke all on function public.ev_issue_sheet(uuid, uuid, text) from public, anon;
grant execute on function public.ev_issue_sheet(uuid, uuid, text) to authenticated;

-- Export audit: the live definition plus kind event_sheet
create or replace function public.log_export(p_org uuid, p_kind text, p_detail jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_allowed boolean;
  v_detail jsonb := jsonb_build_object('kind', p_kind);
  v_location uuid;
  k text;
  v text;
  ev public.ev_events;
  v_version integer;
begin
  if (select auth.uid()) is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;

  -- A function sheet sent by email or printed / saved as PDF: who, which event and version,
  -- and how. Sheet writers and managers of the event's property only.
  if p_kind = 'event_sheet' then
    v := p_detail ->> 'event_id';
    if v ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      select * into ev from public.ev_events e where e.id = v::uuid and e.organisation_id = p_org;
    end if;
    if ev.id is null or not private.ev_can_write_sheet(p_org, ev.location_id) then
      raise exception 'not allowed' using errcode = '42501';
    end if;
    v := p_detail ->> 'version';
    if v is null or v !~ '^\d{1,6}$' or v::integer < 1 or v::integer > ev.sheet_version then
      raise exception 'Choose an issued version of this sheet.' using errcode = 'P0001';
    end if;
    v_version := v::integer;
    v := p_detail ->> 'via';
    if v is null or v not in ('email', 'pdf') then
      raise exception 'Choose email or PDF.' using errcode = 'P0001';
    end if;
    insert into public.audit_logs (organisation_id, actor_id, action, entity_type, entity_id, changes)
    values (p_org, (select auth.uid()), 'event', 'export', ev.id,
            jsonb_build_object('kind', 'event_sheet', 'event_id', ev.id, 'version', v_version, 'via', v));
    return;
  end if;

  v_allowed := case p_kind
    when 'rota' then private.module_member(p_org, 'rota')
      and private.has_permission(p_org, 'rota.manage')
    when 'timesheets' then private.module_member(p_org, 'time_attendance')
      and private.has_permission(p_org, 'time.manage')
    when 'payroll' then private.module_member(p_org, 'time_attendance')
      and private.hr_can(p_org, 'pay.manage')
    else false
  end;
  if not coalesce(v_allowed, false) then
    raise exception 'not allowed' using errcode = '42501';
  end if;

  for k in select jsonb_object_keys(coalesce(p_detail, '{}'::jsonb)) loop
    v := p_detail ->> k;
    if k in ('week', 'from', 'to') and v ~ '^\d{4}-\d{2}-\d{2}$' then
      v_detail := v_detail || jsonb_build_object(k, v);
    elsif k = 'format' and v in ('csv', 'xlsx') then
      v_detail := v_detail || jsonb_build_object(k, v);
    elsif k = 'rows' and v ~ '^\d{1,6}$' then
      v_detail := v_detail || jsonb_build_object(k, v::integer);
    elsif k = 'location_id' and v ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      select l.id into v_location from public.locations l
       where l.id = v::uuid and l.organisation_id = p_org;
      if v_location is not null then
        v_detail := v_detail || jsonb_build_object(k, v_location);
      end if;
    end if;
  end loop;

  insert into public.audit_logs (organisation_id, actor_id, action, entity_type, entity_id, changes)
  values (p_org, (select auth.uid()), 'event', 'export', v_location, v_detail);
end;
$function$;
revoke all on function public.log_export(uuid, text, jsonb) from public, anon;
grant execute on function public.log_export(uuid, text, jsonb) to authenticated;
