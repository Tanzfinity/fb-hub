-- Taventra Hub · Events: event menus kept with the function sheet (05/12/2026).
--
-- Owner request: the Head Chef attaches the event's menu and it is kept on the event page with
-- the function sheet.
--  * private.ev_can_attach_menu(org, location): events.manage or events.menu at the property.
--  * ev_menus: one row per uploaded version (PDF, JPEG, PNG or WebP, up to 10 MB, up to 20 per
--    event). Versions are never changed; a version can only be withdrawn (hidden from the team,
--    file and row kept for the record). Signed-in users have SELECT only; writes go through
--    ev_add_menu / ev_withdraw_menu. Insert and withdrawal go to the audit log.
--    Who sees rows: anyone who can see the event and holds events.manage, events.sheets or
--    events.menu sees every version; anyone else who can see the event (events.view, and the
--    named and department readers that the ev_events policy admits through
--    private.rls_reader_events()) sees current (not withdrawn) versions once it is confirmed or
--    completed.
--  * Bucket event-menus: private, 10 MB, the four types. Paths are
--    <organisation id>/<event id>/<uploader id>/<file>. Upload only into your own folder, for an
--    open event you may attach menus to. A file can be opened (signed URL) only when it is the
--    file of an ev_menus row the caller can see. No update or delete policies: files are kept.
--  * ev_add_menu: records an uploaded file as the event's next menu version. The type and size
--    come from what Storage recorded for the object (storage.objects.metadata), not from the
--    caller; the object must be in the caller's folder for this business and event.
--  * ev_withdraw_menu: the uploader (still allowed to attach menus) or an events manager.
--  * Both mark the sheet "changed since issued" (sheet_changed_at).
--  * ev_issue_sheet (live definition from 20261205208100): the snapshot gains
--    menu: {id, version, file_name} for the newest current version at issue, or null. Fields and
--    reader notifications unchanged; the event row is now locked after the permission check.
-- User-facing refusals are raised as P0001 without detail (42501 when not allowed).
-- Supabase free plan storage is used; no new cost.

create or replace function private.ev_can_attach_menu(p_org uuid, p_location uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  return private.ev_can(p_org, p_location, 'events.manage')
      or private.ev_can(p_org, p_location, 'events.menu');
end;
$$;
revoke all on function private.ev_can_attach_menu(uuid, uuid) from public, anon;
grant execute on function private.ev_can_attach_menu(uuid, uuid) to authenticated;

create table public.ev_menus (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  event_id uuid not null,
  version integer not null check (version between 1 and 20),
  file_path text not null unique,
  file_name text not null check (char_length(btrim(file_name)) between 1 and 200),
  mime_type text not null check (mime_type in ('application/pdf', 'image/jpeg', 'image/png', 'image/webp')),
  size_bytes integer not null check (size_bytes between 1 and 10485760),
  uploaded_by uuid references public.profiles (id) on delete set null,
  uploaded_at timestamptz not null default now(),
  withdrawn_at timestamptz,
  withdrawn_by uuid references public.profiles (id) on delete set null,
  check (withdrawn_by is null or withdrawn_at is not null),
  unique (event_id, version),
  foreign key (event_id, organisation_id) references public.ev_events (id, organisation_id) on delete cascade
);
create index ev_menus_org_idx on public.ev_menus (organisation_id);
create index ev_menus_event_org_idx on public.ev_menus (event_id, organisation_id);
create index ev_menus_uploaded_by_idx on public.ev_menus (uploaded_by);
create index ev_menus_withdrawn_by_idx on public.ev_menus (withdrawn_by);

-- A version is never rewritten: the only changes allowed are withdrawing it, once, and the
-- uploader / withdrawer becoming empty when their profile is deleted (on delete set null).
create or replace function private.ev_menus_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (new.id, new.organisation_id, new.event_id, new.version, new.file_path, new.file_name,
      new.mime_type, new.size_bytes, new.uploaded_at)
     is distinct from
     (old.id, old.organisation_id, old.event_id, old.version, old.file_path, old.file_name,
      old.mime_type, old.size_bytes, old.uploaded_at)
     or (new.uploaded_by is distinct from old.uploaded_by and new.uploaded_by is not null)
     or (old.withdrawn_at is not null
         and (new.withdrawn_at is distinct from old.withdrawn_at
              or (new.withdrawn_by is distinct from old.withdrawn_by and new.withdrawn_by is not null))) then
    raise exception 'A menu version cannot be changed.' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
revoke all on function private.ev_menus_guard() from public, anon, authenticated;
create trigger ev_menus_guard before update on public.ev_menus
  for each row execute function private.ev_menus_guard();

-- Audit log: versions are added and withdrawn
create trigger ev_menus_audit after insert or update on public.ev_menus
  for each row execute function private.audit_row_change('organisation_id');

alter table public.ev_menus enable row level security;
revoke all on public.ev_menus from anon, authenticated;
grant select on public.ev_menus to authenticated;

comment on table public.ev_menus is
  'Menu files attached to an event, one row per version; withdrawn versions are kept for the record.';

create policy "Events users can view the menus of events they can see"
  on public.ev_menus for select to authenticated
  using (
    event_id in (select e.id from public.ev_events e)
    and (coalesce(organisation_id in (select private.rls_permission_orgs('events.manage')), false)
         or coalesce(organisation_id in (select private.rls_permission_orgs('events.sheets')), false)
         or coalesce(organisation_id in (select private.rls_permission_orgs('events.menu')), false)
         or (withdrawn_at is null
             and event_id in (select e.id from public.ev_events e where e.status in ('confirmed', 'completed'))))
  );

-- Private menu bucket: {organisation_id}/{event_id}/{uploader_id}/{file} --------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('event-menus', 'event-menus', false, 10485760,
        array['application/pdf', 'image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

create policy "Menu uploaders can upload event menus to their own folder"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'event-menus'
    and array_length(storage.foldername(name), 1) = 3
    and (storage.foldername(name))[3] = (select auth.uid())::text
    and exists (
      select 1 from public.ev_events e
      where e.id = private.try_uuid((storage.foldername(name))[2])
        and e.organisation_id = private.try_uuid((storage.foldername(name))[1])
        and e.status not in ('cancelled', 'completed')
        and private.ev_can_attach_menu(e.organisation_id, e.location_id))
  );

create policy "People who can see an event menu can view its file"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'event-menus'
    and name in (select m.file_path from public.ev_menus m)
  );

-- Add a menu version ----------------------------------------------------------------------
create or replace function public.ev_add_menu(
  p_organisation_id uuid, p_event_id uuid, p_file_path text, p_file_name text
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  e public.ev_events;
  v_uid uuid := (select auth.uid());
  v_name text := btrim(coalesce(p_file_name, ''));
  v_meta jsonb;
  v_owner text;
  v_mime text;
  v_size bigint;
  v_count integer;
  v_version integer;
begin
  select * into e from public.ev_events where id = p_event_id and organisation_id = p_organisation_id;
  if e.id is null or v_uid is null or not private.ev_can_attach_menu(p_organisation_id, e.location_id) then
    raise exception 'You cannot change this event.' using errcode = '42501';
  end if;
  select * into e from public.ev_events where id = e.id for update;
  if e.status in ('cancelled', 'completed') then
    raise exception 'This event is closed. Reopen it before changing it.' using errcode = 'P0001';
  end if;
  if char_length(v_name) < 1 or char_length(v_name) > 200 then
    raise exception 'Give the menu a file name of up to 200 characters.' using errcode = 'P0001';
  end if;
  -- Only a file in the caller's own folder for this business and event (ids are hex and dashes)
  if p_file_path is null
     or p_file_path !~ ('^' || p_organisation_id::text || '/' || e.id::text || '/' || v_uid::text || '/[^/]{1,255}$') then
    raise exception 'This file was not uploaded for this event. Upload it again.' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.ev_menus m where m.file_path = p_file_path) then
    raise exception 'This file has already been added.' using errcode = 'P0001';
  end if;
  select o.metadata, o.owner_id into v_meta, v_owner
  from storage.objects o
  where o.bucket_id = 'event-menus' and o.name = p_file_path;
  if not found or (v_owner is not null and v_owner <> v_uid::text) then
    raise exception 'This file was not uploaded for this event. Upload it again.' using errcode = 'P0001';
  end if;
  v_mime := lower(v_meta ->> 'mimetype');
  v_size := case when (v_meta ->> 'size') ~ '^\d{1,12}$' then (v_meta ->> 'size')::bigint end;
  if v_mime is null or v_mime not in ('application/pdf', 'image/jpeg', 'image/png', 'image/webp')
     or v_size is null or v_size < 1 or v_size > 10485760 then
    raise exception 'Attach a PDF, JPEG, PNG or WebP file of up to 10 MB.' using errcode = 'P0001';
  end if;
  select count(*), coalesce(max(m.version), 0) into v_count, v_version
  from public.ev_menus m where m.event_id = e.id;
  if v_count >= 20 or v_version >= 20 then
    raise exception 'An event can have up to 20 menu versions.' using errcode = 'P0001';
  end if;

  v_version := v_version + 1;
  insert into public.ev_menus (organisation_id, event_id, version, file_path, file_name, mime_type, size_bytes, uploaded_by)
  values (p_organisation_id, e.id, v_version, p_file_path, v_name, v_mime, v_size::integer, v_uid);
  update public.ev_events set sheet_changed_at = now(), updated_at = now() where id = e.id;
  return v_version;
end;
$$;

-- Withdraw a menu version -----------------------------------------------------------------
create or replace function public.ev_withdraw_menu(p_organisation_id uuid, p_menu_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  m public.ev_menus;
  e public.ev_events;
  v_uid uuid := (select auth.uid());
begin
  select * into m from public.ev_menus where id = p_menu_id and organisation_id = p_organisation_id;
  if m.id is not null then
    select * into e from public.ev_events where id = m.event_id and organisation_id = p_organisation_id;
  end if;
  if m.id is null or e.id is null or v_uid is null
     or not (private.ev_can(p_organisation_id, e.location_id, 'events.manage')
             or (m.uploaded_by = v_uid and private.ev_can_attach_menu(p_organisation_id, e.location_id))) then
    raise exception 'You cannot change this menu.' using errcode = '42501';
  end if;
  select * into e from public.ev_events where id = e.id for update;
  if e.status in ('cancelled', 'completed') then
    raise exception 'This event is closed. Reopen it before changing it.' using errcode = 'P0001';
  end if;
  select * into m from public.ev_menus where id = m.id for update;
  if m.withdrawn_at is not null then
    raise exception 'This menu version is already withdrawn.' using errcode = 'P0001';
  end if;
  update public.ev_menus set withdrawn_at = now(), withdrawn_by = v_uid where id = m.id;
  update public.ev_events set sheet_changed_at = now(), updated_at = now() where id = e.id;
end;
$$;

do $grants$
declare f text;
begin
  foreach f in array array['ev_add_menu(uuid, uuid, text, text)', 'ev_withdraw_menu(uuid, uuid)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $grants$;

-- Issue: the live definition (20261205208100) with the current menu in the snapshot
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
  select * into e from public.ev_events where id = p_event_id and organisation_id = p_organisation_id;
  if e.id is null or not private.ev_can(p_organisation_id, e.location_id, 'events.manage') then
    raise exception 'You cannot change this event.' using errcode = '42501';
  end if;
  select * into e from public.ev_events where id = e.id for update;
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
              where fv.event_id = e.id), '[]'),
    'menu', (select jsonb_build_object('id', m.id, 'version', m.version, 'file_name', m.file_name)
             from public.ev_menus m
             where m.event_id = e.id and m.withdrawn_at is null
             order by m.version desc
             limit 1))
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
