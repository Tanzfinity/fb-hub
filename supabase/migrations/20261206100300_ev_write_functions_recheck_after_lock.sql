-- Taventra Hub · Events: write functions check, lock, then check again (06/12/2026).
--
-- Each function below checked permission on the unlocked event and then locked it, so an event
-- moved to another property in between was saved under the old property's permission
-- (ev_save_field_values locked before checking at all). They now check first (no lock is taken
-- for someone who may not write), lock the event, and check again on the locked row. Started
-- from the live definitions (pg_get_functiondef). Also in ev_save_sheet: the quantity and price
-- checks cast only inside CASE after the pattern matches (an AND gives no evaluation order).
-- ev_add_menu gains a comment on files with no owner.

create or replace function public.ev_save_sheet(p_organisation_id uuid, p_event_id uuid, p_lines jsonb, p_dietary jsonb)
 returns void
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  e public.ev_events;
  v_bad text;
  v_lines jsonb := coalesce(p_lines, '[]'::jsonb);
  v_manager boolean;
  v_ids uuid[] := '{}';
  v_seen uuid[] := '{}';
  v_id uuid;
  r record;
  l public.ev_sheet_lines;
begin
  select * into e from public.ev_events where id = p_event_id and organisation_id = p_organisation_id;
  if e.id is null or not private.ev_can_write_sheet(p_organisation_id, e.location_id) then
    raise exception 'You cannot change this event.' using errcode = '42501';
  end if;
  select * into e from public.ev_events where id = e.id for update;
  -- The event may have moved property (or gone) between the check and the lock: check again.
  if e.id is null or not private.ev_can_write_sheet(p_organisation_id, e.location_id) then
    raise exception 'You cannot change this event.' using errcode = '42501';
  end if;
  if e.status in ('cancelled', 'completed') then
    raise exception 'This event is closed. Reopen it before changing it.' using errcode = 'P0001';
  end if;
  if jsonb_typeof(v_lines) <> 'array' or jsonb_typeof(coalesce(p_dietary, '[]')) <> 'array'
     or jsonb_array_length(v_lines) > 200 or jsonb_array_length(coalesce(p_dietary, '[]')) > 200 then
    raise exception 'A function sheet can have up to 200 lines and 200 dietary needs.' using errcode = 'P0001';
  end if;
  select a into v_bad
  from jsonb_array_elements(coalesce(p_dietary, '[]')) x, jsonb_array_elements_text(coalesce(x -> 'allergens', '[]')) a
  where not exists (select 1 from public.allergens al where al.key = a)
  limit 1;
  if v_bad is not null then
    raise exception 'Unknown allergen: %.', v_bad using errcode = 'P0001';
  end if;

  v_manager := private.ev_can(p_organisation_id, e.location_id, 'events.manage');

  -- Check every line before anything is written, so no table constraint can fail later and
  -- report the stored row (which holds the price) in its error detail. Numbers are cast only
  -- inside CASE once the pattern has matched.
  for r in select a.v, a.ord from jsonb_array_elements(v_lines) with ordinality as a(v, ord) loop
    if jsonb_typeof(r.v) is distinct from 'object'
       or jsonb_typeof(r.v -> 'section') is distinct from 'string'
       or (r.v ->> 'section') not in ('timings', 'food', 'drinks', 'room', 'equipment', 'staffing', 'other')
       or jsonb_typeof(r.v -> 'description') is distinct from 'string'
       or char_length(btrim(r.v ->> 'description')) not between 1 and 300
       or (coalesce(jsonb_typeof(r.v -> 'quantity'), 'null') <> 'null'
           and case when coalesce(r.v ->> 'quantity', '') ~ '^[0-9]{1,6}$'
                    then (r.v ->> 'quantity')::integer > 100000 else true end)
       or (v_manager and coalesce(jsonb_typeof(r.v -> 'unit_price_pence'), 'null') <> 'null'
           and case when coalesce(r.v ->> 'unit_price_pence', '') ~ '^[0-9]{1,8}$'
                    then (r.v ->> 'unit_price_pence')::integer > 10000000 else true end)
       or (coalesce(jsonb_typeof(r.v -> 'notes'), 'null') not in ('null', 'string'))
       or char_length(btrim(coalesce(r.v ->> 'notes', ''))) > 500
       or (coalesce(jsonb_typeof(r.v -> 'at_time'), 'null') not in ('null', 'string'))
       or (nullif(r.v ->> 'at_time', '') is not null
           and (r.v ->> 'at_time') !~ '^([01][0-9]|2[0-3]):[0-5][0-9](:[0-5][0-9])?$') then
      raise exception 'Line % is not valid: check its section, description, quantity, price, time and notes.', r.ord
        using errcode = 'P0001';
    end if;
  end loop;

  -- Match the payload to the stored lines. v_ids[n] is the stored line for payload line n
  -- (null for a new line).
  for r in select a.v, a.ord from jsonb_array_elements(v_lines) with ordinality as a(v, ord) loop
    v_id := null;
    if jsonb_typeof(r.v -> 'id') is null or jsonb_typeof(r.v -> 'id') = 'null'
       or (jsonb_typeof(r.v -> 'id') = 'string' and btrim(r.v ->> 'id') = '') then
      v_ids := array_append(v_ids, null::uuid);
      continue;
    end if;
    if jsonb_typeof(r.v -> 'id') = 'string' then
      begin
        v_id := btrim(r.v ->> 'id')::uuid;
      exception when invalid_text_representation then
        v_id := null;
      end;
    end if;
    l := null;
    if v_id is not null and not (v_id = any (v_seen)) then
      select * into l from public.ev_sheet_lines where id = v_id and event_id = e.id;
    end if;
    if l.id is null then
      raise exception 'This sheet changed while you were editing. Reload it and try again.' using errcode = 'P0001';
    end if;
    if not v_manager and l.unit_price_pence is not null
       and (r.v ->> 'quantity')::integer is distinct from l.quantity then
      raise exception 'Only an events manager can remove a priced line or change its quantity.' using errcode = 'P0001';
    end if;
    v_seen := array_append(v_seen, v_id);
    v_ids := array_append(v_ids, v_id);
  end loop;
  if not v_manager and exists (
    select 1 from public.ev_sheet_lines s
    where s.event_id = e.id and s.unit_price_pence is not null and not (s.id = any (v_seen))
  ) then
    raise exception 'Only an events manager can remove a priced line or change its quantity.' using errcode = 'P0001';
  end if;

  begin
  set constraints public.ev_sheet_lines_event_id_position_key deferred;
  delete from public.ev_sheet_lines s where s.event_id = e.id and not (s.id = any (v_seen));
  update public.ev_sheet_lines s set
    position = (p.ord - 1)::integer,
    section = p.v ->> 'section',
    at_time = nullif(p.v ->> 'at_time', '')::time,
    description = btrim(p.v ->> 'description'),
    quantity = (p.v ->> 'quantity')::integer,
    unit_price_pence = case when v_manager then (p.v ->> 'unit_price_pence')::integer else s.unit_price_pence end,
    notes = nullif(btrim(coalesce(p.v ->> 'notes', '')), '')
  from jsonb_array_elements(v_lines) with ordinality as p(v, ord)
  where s.event_id = e.id and s.id = v_ids[p.ord::integer];
  insert into public.ev_sheet_lines (organisation_id, event_id, position, section, at_time, description, quantity,
    unit_price_pence, notes)
  select p_organisation_id, e.id, (p.ord - 1)::integer, p.v ->> 'section', nullif(p.v ->> 'at_time', '')::time,
         btrim(p.v ->> 'description'), (p.v ->> 'quantity')::integer,
         case when v_manager then (p.v ->> 'unit_price_pence')::integer end,
         nullif(btrim(coalesce(p.v ->> 'notes', '')), '')
  from jsonb_array_elements(v_lines) with ordinality as p(v, ord)
  where v_ids[p.ord::integer] is null;
  -- Back to the default (initially immediate): the check runs here, inside this save.
  set constraints public.ev_sheet_lines_event_id_position_key immediate;
  exception when check_violation or not_null_violation or unique_violation or foreign_key_violation then
    -- Defence in depth (not reachable after the checks above): re-raise without the failing
    -- row, which would show the price.
    raise exception 'Check the function sheet lines and try again.' using errcode = 'P0001';
  end;

  delete from public.ev_dietary where event_id = e.id;
  insert into public.ev_dietary (organisation_id, event_id, position, guest_label, guests, requirement, allergens)
  select p_organisation_id, e.id, (x.ord - 1)::integer, btrim(x.v ->> 'guest_label'),
         coalesce((x.v ->> 'guests')::integer, 1), btrim(x.v ->> 'requirement'),
         coalesce(array(select distinct jsonb_array_elements_text(coalesce(x.v -> 'allergens', '[]')) order by 1), '{}')
  from jsonb_array_elements(coalesce(p_dietary, '[]')) with ordinality as x(v, ord);

  update public.ev_events set sheet_changed_at = now(), updated_at = now() where id = e.id;
end;
$function$;

create or replace function public.ev_apply_template(p_organisation_id uuid, p_event_id uuid, p_template_id uuid)
 returns jsonb
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  e public.ev_events;
  t public.ev_sheet_templates;
  v_count integer;
  v_existing integer;
  v_next integer;
  v_added integer := 0;
  v_filled integer := 0;
begin
  select * into e from public.ev_events where id = p_event_id and organisation_id = p_organisation_id;
  if e.id is null or not private.ev_can_write_sheet(p_organisation_id, e.location_id) then
    raise exception 'You cannot change this event.' using errcode = '42501';
  end if;
  select * into e from public.ev_events where id = e.id for update;
  -- The event may have moved property (or gone) between the check and the lock: check again.
  if e.id is null or not private.ev_can_write_sheet(p_organisation_id, e.location_id) then
    raise exception 'You cannot change this event.' using errcode = '42501';
  end if;
  if e.status in ('cancelled', 'completed') then
    raise exception 'This event is closed. Reopen it before changing it.' using errcode = 'P0001';
  end if;
  select * into t from public.ev_sheet_templates where id = p_template_id and organisation_id = p_organisation_id;
  if t.id is null then
    raise exception 'Unknown template.' using errcode = 'P0001';
  end if;
  if t.archived_at is not null then
    raise exception 'This template is no longer used.' using errcode = 'P0001';
  end if;

  v_count := jsonb_array_length(t.lines);
  select count(*), coalesce(max(position) + 1, 0) into v_existing, v_next
  from public.ev_sheet_lines where event_id = e.id;
  if v_existing + v_count > 200 then
    raise exception 'This template has % lines; the sheet has room for %.', v_count, 200 - v_existing using errcode = 'P0001';
  end if;

  if v_count > 0 then
    begin
    set constraints public.ev_sheet_lines_event_id_position_key deferred;
    -- Close any gaps first so the new lines fit within positions 0 to 199 (the order is kept).
    if v_next <> v_existing then
      update public.ev_sheet_lines s set position = o.rn - 1
      from (select l.id, row_number() over (order by l.position, l.id) as rn
            from public.ev_sheet_lines l where l.event_id = e.id) o
      where s.id = o.id and s.position <> o.rn - 1;
      v_next := v_existing;
    end if;
    insert into public.ev_sheet_lines (organisation_id, event_id, position, section, at_time, description, quantity,
      unit_price_pence, notes)
    select p_organisation_id, e.id, v_next + (x.ord - 1)::integer, x.v ->> 'section', nullif(x.v ->> 'at_time', '')::time,
           btrim(x.v ->> 'description'), (x.v ->> 'quantity')::integer, (x.v ->> 'unit_price_pence')::integer,
           nullif(btrim(coalesce(x.v ->> 'notes', '')), '')
    from jsonb_array_elements(t.lines) with ordinality as x(v, ord);
    get diagnostics v_added = row_count;
    -- Back to the default (initially immediate): the check runs here, inside this save.
    set constraints public.ev_sheet_lines_event_id_position_key immediate;
    exception when check_violation or not_null_violation or unique_violation or foreign_key_violation
                or invalid_text_representation or datetime_field_overflow or invalid_datetime_format
                or numeric_value_out_of_range then
      -- Never surface the failing row (it holds the template's price) to a sheet writer.
      raise exception 'This template has a line that is not valid. Ask an events manager to check it.' using errcode = 'P0001';
    end;
  end if;

  insert into public.ev_event_field_values (event_id, field_id, organisation_id, value)
  select e.id, f.id, p_organisation_id, btrim(kv.value #>> '{}')
  from jsonb_each(t.field_values) kv
  join public.ev_fields f on f.id::text = kv.key and f.organisation_id = p_organisation_id and f.archived_at is null
  where jsonb_typeof(kv.value) = 'string' and char_length(btrim(kv.value #>> '{}')) between 1 and 500
  on conflict (event_id, field_id) do nothing;
  get diagnostics v_filled = row_count;

  if v_added + v_filled > 0 then
    update public.ev_events set sheet_changed_at = now(), updated_at = now() where id = e.id;
  end if;
  return jsonb_build_object('lines_added', v_added, 'answers_filled', v_filled);
end;
$function$;

create or replace function public.ev_save_field_values(p_organisation_id uuid, p_event_id uuid, p_values jsonb)
 returns void
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  e public.ev_events;
  f public.ev_fields;
  x jsonb;
  v_fid uuid;
  v_val text;
  v_old text;
  v_changed boolean := false;
  v_n integer;
begin
  select * into e from public.ev_events where id = p_event_id and organisation_id = p_organisation_id;
  if e.id is null or not private.ev_can_write_sheet(p_organisation_id, e.location_id) then
    raise exception 'You cannot change this event.' using errcode = '42501';
  end if;
  select * into e from public.ev_events where id = e.id for update;
  -- The event may have moved property (or gone) between the check and the lock: check again.
  if e.id is null or not private.ev_can_write_sheet(p_organisation_id, e.location_id) then
    raise exception 'You cannot change this event.' using errcode = '42501';
  end if;
  if e.status in ('cancelled', 'completed') then
    raise exception 'This event is closed. Reopen it before changing it.' using errcode = 'P0001';
  end if;
  if jsonb_typeof(coalesce(p_values, '[]'::jsonb)) <> 'array' then
    raise exception 'The answers are not valid.' using errcode = 'P0001';
  end if;
  if jsonb_array_length(coalesce(p_values, '[]'::jsonb)) > 100 then
    raise exception 'There are too many answers.' using errcode = 'P0001';
  end if;
  for x in select a from jsonb_array_elements(coalesce(p_values, '[]'::jsonb)) a loop
    v_fid := null;
    if jsonb_typeof(x) = 'object' and jsonb_typeof(x -> 'field_id') = 'string' then
      begin
        v_fid := (x ->> 'field_id')::uuid;
      exception when invalid_text_representation then
        v_fid := null;
      end;
    end if;
    select * into f from public.ev_fields where id = v_fid and organisation_id = p_organisation_id;
    if f.id is null then
      raise exception 'Unknown field.' using errcode = 'P0001';
    end if;
    v_val := case when jsonb_typeof(x -> 'value') = 'string' then nullif(btrim(x ->> 'value'), '') end;
    if v_val is null then
      delete from public.ev_event_field_values where event_id = e.id and field_id = f.id;
      get diagnostics v_n = row_count;
      if v_n > 0 then v_changed := true; end if;
      continue;
    end if;
    if char_length(v_val) > 500 then
      raise exception 'An answer can be up to 500 characters.' using errcode = 'P0001';
    end if;
    select value into v_old from public.ev_event_field_values where event_id = e.id and field_id = f.id for update;
    if found then
      if v_old <> v_val then
        update public.ev_event_field_values set value = v_val, updated_at = now() where event_id = e.id and field_id = f.id;
        v_changed := true;
      end if;
    else
      if f.archived_at is not null then
        raise exception 'This field is no longer used.' using errcode = 'P0001';
      end if;
      insert into public.ev_event_field_values (event_id, field_id, organisation_id, value)
      values (e.id, f.id, p_organisation_id, v_val);
      v_changed := true;
    end if;
  end loop;
  if v_changed then
    update public.ev_events set sheet_changed_at = now(), updated_at = now() where id = e.id;
  end if;
end;
$function$;

create or replace function public.ev_add_menu(p_organisation_id uuid, p_event_id uuid, p_file_path text, p_file_name text)
 returns integer
 language plpgsql
 security definer
 set search_path to ''
as $function$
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
  -- The event may have moved property (or gone) between the check and the lock: check again.
  if e.id is null or not private.ev_can_attach_menu(p_organisation_id, e.location_id) then
    raise exception 'You cannot change this event.' using errcode = '42501';
  end if;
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
  -- An object with no owner_id is accepted: only the service role can create one (signed-in
  -- uploads always record their owner), and the bucket rule plus the path check above already
  -- tie the file to the caller's own folder for this event.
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
$function$;

create or replace function public.ev_set_sheet_readers(p_organisation_id uuid, p_event_id uuid, p_department_ids uuid[], p_user_ids uuid[])
 returns void
 language plpgsql
 security definer
 set search_path to ''
as $function$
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
  -- The event may have moved property (or gone) between the check and the lock: check again.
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

  -- Once a sheet has been issued, and while readers can open it (confirmed or completed), tell
  -- the people who have just become readers. (private.notify skips the caller and anyone Events
  -- is closed to.) A reader added while the event is reopened is not told now, nor when it is
  -- confirmed again: they are told when the next version is issued.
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
$function$;
