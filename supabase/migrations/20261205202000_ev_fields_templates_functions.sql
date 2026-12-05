-- Taventra Hub · Events: functions for extra sheet fields, their answers and sheet templates (05/12/2026).
--
--  * ev_save_field / ev_set_field_archived / ev_move_field (events.manage): the business's own
--    questions on a function sheet. Up to 50 active fields; names unique among active fields.
--  * ev_save_field_values (events.manage or events.sheets at the event's property): an event's
--    answers. An empty answer deletes it. sheet_changed_at moves only when an answer changes.
--    Archived fields keep their answers: they can be changed or cleared, never newly answered.
--  * ev_save_template / ev_set_template_archived (events.manage): saved starting points,
--    lines included (prices too). Up to 50 templates.
--  * ev_template_choices (events.manage or events.sheets): active templates by name and line
--    count only, so sheet writers never see prices.
-- Every function is SECURITY DEFINER with an empty search_path; the permission and property
-- are checked before anything is written.

-- Validates and normalises template lines (same rules as ev_sheet_lines). Returns the clean array.
create or replace function private.ev_clean_template_lines(p_lines jsonb)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_in jsonb := coalesce(p_lines, '[]'::jsonb);
  x jsonb;
  o jsonb;
  v_out jsonb := '[]'::jsonb;
  v_desc text;
  v_notes text;
  v_time text;
begin
  if jsonb_typeof(v_in) <> 'array' then
    raise exception 'The template lines are not valid.' using errcode = 'P0001';
  end if;
  if jsonb_array_length(v_in) > 200 then
    raise exception 'A function sheet can have up to 200 lines.' using errcode = 'P0001';
  end if;
  for x in select e from jsonb_array_elements(v_in) e loop
    if jsonb_typeof(x) <> 'object' then
      raise exception 'The template lines are not valid.' using errcode = 'P0001';
    end if;
    if jsonb_typeof(x -> 'section') is distinct from 'string'
       or (x ->> 'section') not in ('timings', 'food', 'drinks', 'room', 'equipment', 'staffing', 'other') then
      raise exception 'Each line needs a valid section.' using errcode = 'P0001';
    end if;
    v_desc := case when jsonb_typeof(x -> 'description') = 'string' then btrim(x ->> 'description') end;
    if v_desc is null or char_length(v_desc) not between 1 and 300 then
      raise exception 'Each line needs a description of up to 300 characters.' using errcode = 'P0001';
    end if;
    o := jsonb_build_object('section', x ->> 'section', 'description', v_desc);
    if jsonb_typeof(x -> 'quantity') = 'number' then
      if (x ->> 'quantity')::numeric <> trunc((x ->> 'quantity')::numeric)
         or (x ->> 'quantity')::numeric not between 0 and 100000 then
        raise exception 'A quantity must be a whole number from 0 to 100,000.' using errcode = 'P0001';
      end if;
      o := o || jsonb_build_object('quantity', (x ->> 'quantity')::numeric::integer);
    elsif jsonb_typeof(x -> 'quantity') not in ('null') and x ? 'quantity' then
      raise exception 'A quantity must be a whole number from 0 to 100,000.' using errcode = 'P0001';
    end if;
    if jsonb_typeof(x -> 'unit_price_pence') = 'number' then
      if (x ->> 'unit_price_pence')::numeric <> trunc((x ->> 'unit_price_pence')::numeric)
         or (x ->> 'unit_price_pence')::numeric not between 0 and 10000000 then
        raise exception 'A price must be from £0.00 to £100,000.00.' using errcode = 'P0001';
      end if;
      o := o || jsonb_build_object('unit_price_pence', (x ->> 'unit_price_pence')::numeric::integer);
    elsif jsonb_typeof(x -> 'unit_price_pence') not in ('null') and x ? 'unit_price_pence' then
      raise exception 'A price must be from £0.00 to £100,000.00.' using errcode = 'P0001';
    end if;
    if jsonb_typeof(x -> 'notes') = 'string' then
      v_notes := nullif(btrim(x ->> 'notes'), '');
      if v_notes is not null then
        if char_length(v_notes) > 500 then
          raise exception 'Notes can be up to 500 characters.' using errcode = 'P0001';
        end if;
        o := o || jsonb_build_object('notes', v_notes);
      end if;
    elsif jsonb_typeof(x -> 'notes') not in ('null') and x ? 'notes' then
      raise exception 'Notes can be up to 500 characters.' using errcode = 'P0001';
    end if;
    if x ? 'at_time' and jsonb_typeof(x -> 'at_time') <> 'null' then
      v_time := case when jsonb_typeof(x -> 'at_time') = 'string' then btrim(x ->> 'at_time') end;
      if v_time = '' then
        v_time := null;
      elsif v_time is null or v_time !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' then
        raise exception 'A time must look like 18:30.' using errcode = 'P0001';
      end if;
      if v_time is not null then
        o := o || jsonb_build_object('at_time', v_time);
      end if;
    end if;
    v_out := v_out || jsonb_build_array(o);
  end loop;
  return v_out;
end;
$$;
revoke all on function private.ev_clean_template_lines(jsonb) from public, anon, authenticated;

-- Fields ----------------------------------------------------------------------------------
create or replace function public.ev_save_field(p_organisation_id uuid, p_field_id uuid, p_name text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  f public.ev_fields;
  v_id uuid;
  v_name text := btrim(coalesce(p_name, ''));
begin
  if not private.ev_can(p_organisation_id, null, 'events.manage') then
    raise exception 'You cannot manage events.' using errcode = '42501';
  end if;
  if char_length(v_name) not between 2 and 60 then
    raise exception 'Enter a name of 2 to 60 characters.' using errcode = 'P0001';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('ev_fields:' || p_organisation_id::text, 0));
  if p_field_id is not null then
    select * into f from public.ev_fields where id = p_field_id and organisation_id = p_organisation_id for update;
    if f.id is null then
      raise exception 'You cannot change this field.' using errcode = '42501';
    end if;
  elsif (select count(*) from public.ev_fields where organisation_id = p_organisation_id and archived_at is null) >= 50 then
    raise exception 'A business can have up to 50 extra fields.' using errcode = 'P0001';
  end if;
  begin
    if f.id is null then
      insert into public.ev_fields (organisation_id, name, position, created_by)
      values (p_organisation_id, v_name,
              coalesce((select max(x.position) + 1 from public.ev_fields x where x.organisation_id = p_organisation_id), 0),
              (select auth.uid()))
      returning id into v_id;
    else
      update public.ev_fields set name = v_name, updated_at = now() where id = f.id;
      v_id := f.id;
    end if;
  exception when unique_violation then
    raise exception 'There is already a field with this name.' using errcode = 'P0001';
  end;
  return v_id;
end;
$$;

create or replace function public.ev_set_field_archived(p_organisation_id uuid, p_field_id uuid, p_archived boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  f public.ev_fields;
begin
  if not private.ev_can(p_organisation_id, null, 'events.manage') then
    raise exception 'You cannot manage events.' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('ev_fields:' || p_organisation_id::text, 0));
  select * into f from public.ev_fields where id = p_field_id and organisation_id = p_organisation_id for update;
  if f.id is null then
    raise exception 'You cannot change this field.' using errcode = '42501';
  end if;
  if p_archived then
    update public.ev_fields set archived_at = coalesce(archived_at, now()), updated_at = now() where id = f.id;
    return;
  end if;
  if f.archived_at is null then
    return;
  end if;
  if (select count(*) from public.ev_fields where organisation_id = p_organisation_id and archived_at is null) >= 50 then
    raise exception 'A business can have up to 50 extra fields.' using errcode = 'P0001';
  end if;
  begin
    update public.ev_fields set archived_at = null, updated_at = now() where id = f.id;
  exception when unique_violation then
    raise exception 'There is already a field with this name.' using errcode = 'P0001';
  end;
end;
$$;

create or replace function public.ev_move_field(p_organisation_id uuid, p_field_id uuid, p_direction text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  f public.ev_fields;
  n public.ev_fields;
begin
  if not private.ev_can(p_organisation_id, null, 'events.manage') then
    raise exception 'You cannot manage events.' using errcode = '42501';
  end if;
  if p_direction not in ('up', 'down') then
    raise exception 'Choose up or down.' using errcode = 'P0001';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('ev_fields:' || p_organisation_id::text, 0));
  select * into f from public.ev_fields where id = p_field_id and organisation_id = p_organisation_id for update;
  if f.id is null then
    raise exception 'You cannot change this field.' using errcode = '42501';
  end if;
  if f.archived_at is not null then
    raise exception 'This field is no longer used.' using errcode = 'P0001';
  end if;
  if p_direction = 'up' then
    select * into n from public.ev_fields x
    where x.organisation_id = p_organisation_id and x.archived_at is null and x.position < f.position
    order by x.position desc limit 1 for update;
  else
    select * into n from public.ev_fields x
    where x.organisation_id = p_organisation_id and x.archived_at is null and x.position > f.position
    order by x.position asc limit 1 for update;
  end if;
  if n.id is null then
    return;
  end if;
  update public.ev_fields set position = n.position, updated_at = now() where id = f.id;
  update public.ev_fields set position = f.position, updated_at = now() where id = n.id;
end;
$$;

-- Answers ---------------------------------------------------------------------------------
create or replace function public.ev_save_field_values(p_organisation_id uuid, p_event_id uuid, p_values jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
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
  select * into e from public.ev_events where id = p_event_id and organisation_id = p_organisation_id for update;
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
$$;

-- Templates -------------------------------------------------------------------------------
create or replace function public.ev_save_template(
  p_organisation_id uuid, p_template_id uuid, p_name text, p_event_type text, p_field_values jsonb, p_lines jsonb
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  t public.ev_sheet_templates;
  v_id uuid;
  v_name text := btrim(coalesce(p_name, ''));
  v_type text := nullif(btrim(coalesce(p_event_type, '')), '');
  v_lines jsonb;
  v_values jsonb;
begin
  if not private.ev_can(p_organisation_id, null, 'events.manage') then
    raise exception 'You cannot manage events.' using errcode = '42501';
  end if;
  if char_length(v_name) not between 2 and 80 then
    raise exception 'Enter a name of 2 to 80 characters.' using errcode = 'P0001';
  end if;
  if v_type is not null and v_type not in ('wedding', 'private_dining', 'party', 'conference', 'meeting', 'funeral', 'christmas', 'other') then
    raise exception 'Choose a valid event type.' using errcode = 'P0001';
  end if;
  if jsonb_typeof(coalesce(p_field_values, '{}'::jsonb)) <> 'object' then
    raise exception 'The answers are not valid.' using errcode = 'P0001';
  end if;
  v_lines := private.ev_clean_template_lines(p_lines);
  -- Keep only answers to this business's fields (as text, 1 to 500 characters)
  select coalesce(jsonb_object_agg(f.id::text, to_jsonb(btrim(kv.value #>> '{}'))), '{}'::jsonb) into v_values
  from jsonb_each(coalesce(p_field_values, '{}'::jsonb)) kv
  join public.ev_fields f on f.id::text = kv.key and f.organisation_id = p_organisation_id
  where jsonb_typeof(kv.value) = 'string' and char_length(btrim(kv.value #>> '{}')) between 1 and 500;

  perform pg_advisory_xact_lock(hashtextextended('ev_templates:' || p_organisation_id::text, 0));
  if p_template_id is not null then
    select * into t from public.ev_sheet_templates where id = p_template_id and organisation_id = p_organisation_id for update;
    if t.id is null then
      raise exception 'You cannot change this template.' using errcode = '42501';
    end if;
  elsif (select count(*) from public.ev_sheet_templates where organisation_id = p_organisation_id and archived_at is null) >= 50 then
    raise exception 'A business can have up to 50 templates.' using errcode = 'P0001';
  end if;
  begin
    if t.id is null then
      insert into public.ev_sheet_templates (organisation_id, name, event_type, field_values, lines, created_by)
      values (p_organisation_id, v_name, v_type, v_values, v_lines, (select auth.uid()))
      returning id into v_id;
    else
      update public.ev_sheet_templates set name = v_name, event_type = v_type, field_values = v_values,
        lines = v_lines, updated_at = now()
      where id = t.id;
      v_id := t.id;
    end if;
  exception when unique_violation then
    raise exception 'There is already a template with this name.' using errcode = 'P0001';
  end;
  return v_id;
end;
$$;

create or replace function public.ev_set_template_archived(p_organisation_id uuid, p_template_id uuid, p_archived boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  t public.ev_sheet_templates;
begin
  if not private.ev_can(p_organisation_id, null, 'events.manage') then
    raise exception 'You cannot manage events.' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('ev_templates:' || p_organisation_id::text, 0));
  select * into t from public.ev_sheet_templates where id = p_template_id and organisation_id = p_organisation_id for update;
  if t.id is null then
    raise exception 'You cannot change this template.' using errcode = '42501';
  end if;
  if p_archived then
    update public.ev_sheet_templates set archived_at = coalesce(archived_at, now()), updated_at = now() where id = t.id;
    return;
  end if;
  if t.archived_at is null then
    return;
  end if;
  if (select count(*) from public.ev_sheet_templates where organisation_id = p_organisation_id and archived_at is null) >= 50 then
    raise exception 'A business can have up to 50 templates.' using errcode = 'P0001';
  end if;
  begin
    update public.ev_sheet_templates set archived_at = null, updated_at = now() where id = t.id;
  exception when unique_violation then
    raise exception 'There is already a template with this name.' using errcode = 'P0001';
  end;
end;
$$;

create or replace function public.ev_template_choices(p_organisation_id uuid)
returns table (id uuid, name text, event_type text, line_count integer)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.ev_can_write_sheet(p_organisation_id, null) then
    raise exception 'You cannot write function sheets.' using errcode = '42501';
  end if;
  return query
  select t.id, t.name, t.event_type, jsonb_array_length(t.lines)
  from public.ev_sheet_templates t
  where t.organisation_id = p_organisation_id and t.archived_at is null
  order by lower(t.name), t.id;
end;
$$;

do $g$
declare f text;
begin
  foreach f in array array[
    'ev_save_field(uuid, uuid, text)',
    'ev_set_field_archived(uuid, uuid, boolean)',
    'ev_move_field(uuid, uuid, text)',
    'ev_save_field_values(uuid, uuid, jsonb)',
    'ev_save_template(uuid, uuid, text, text, jsonb, jsonb)',
    'ev_set_template_archived(uuid, uuid, boolean)',
    'ev_template_choices(uuid)'
  ] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end
$g$;
