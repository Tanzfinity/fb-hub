-- Taventra Hub · Events: template answers to real fields are checked, not dropped (05/12/2026).
--
-- ev_save_template (same signature, from the live definition): an answer for a key that is a
-- field of this business must be text of up to 500 characters after trimming; anything else is
-- refused with "An answer can be up to 500 characters." instead of being dropped silently.
-- Keys that are not fields of this business are still dropped silently, and empty answers are
-- still left out. Nothing else changes.

create or replace function public.ev_save_template(p_organisation_id uuid, p_template_id uuid, p_name text,
  p_event_type text, p_field_values jsonb, p_lines jsonb)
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
  if exists (
    select 1 from jsonb_each(coalesce(p_field_values, '{}'::jsonb)) kv
    join public.ev_fields f on f.id::text = kv.key and f.organisation_id = p_organisation_id
    where jsonb_typeof(kv.value) <> 'string' or char_length(btrim(kv.value #>> '{}')) > 500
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
$$;

revoke all on function public.ev_save_template(uuid, uuid, text, text, jsonb, jsonb) from public, anon;
grant execute on function public.ev_save_template(uuid, uuid, text, text, jsonb, jsonb) to authenticated;
