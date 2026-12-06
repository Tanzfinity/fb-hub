-- Taventra Hub · Events: template answers say what is wrong; the line cleaner runs as the caller
-- (06/12/2026).
--
-- ev_save_template reported a JSON null or a number given as an answer as "An answer can be up to
-- 500 characters." Now a null answer means no answer (it is dropped, as an empty one is), any
-- other non-text answer is "The answers are not valid.", and only text over 500 characters gets
-- the length message. Started from the live definition.
-- private.ev_clean_template_lines reads no table, so it no longer needs SECURITY DEFINER; it is
-- only called from ev_save_template (itself a definer function).

alter function private.ev_clean_template_lines(jsonb) security invoker;

create or replace function public.ev_save_template(p_organisation_id uuid, p_template_id uuid, p_name text, p_event_type text, p_field_values jsonb, p_lines jsonb)
 returns uuid
 language plpgsql
 security definer
 set search_path to ''
as $function$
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
  -- An answer to a real field is text (null means no answer); unknown keys are dropped below.
  if exists (
    select 1 from jsonb_each(coalesce(p_field_values, '{}'::jsonb)) kv
    join public.ev_fields f on f.id::text = kv.key and f.organisation_id = p_organisation_id
    where jsonb_typeof(kv.value) not in ('string', 'null')
  ) then
    raise exception 'The answers are not valid.' using errcode = 'P0001';
  end if;
  if exists (
    select 1 from jsonb_each(coalesce(p_field_values, '{}'::jsonb)) kv
    join public.ev_fields f on f.id::text = kv.key and f.organisation_id = p_organisation_id
    where jsonb_typeof(kv.value) = 'string' and char_length(btrim(kv.value #>> '{}')) > 500
  ) then
    raise exception 'An answer can be up to 500 characters.' using errcode = 'P0001';
  end if;
  v_lines := private.ev_clean_template_lines(p_lines);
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
$function$;
