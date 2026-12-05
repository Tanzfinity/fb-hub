-- Taventra Hub · Events: errors from saving sheet lines never show a price (05/12/2026).
--
-- Review fix for 20261205203100 / 203200. A failed table CHECK on ev_sheet_lines reports the
-- whole new row in its DETAIL, and a sheet writer's update keeps the stored unit price, so the
-- price could reach a writer's browser. Now:
--  * ev_save_sheet (same signature) checks every payload line before writing (section,
--    description 1–300 after trimming, quantity 0–100,000, price 0–10,000,000 for managers,
--    notes up to 500, time HH:MM) and refuses a bad one with "Line N is not valid: …" (P0001,
--    no detail). As defence in depth the line writes and the final position check are wrapped
--    so a constraint failure is re-raised as P0001 without the failing row.
--  * ev_apply_template (same signature) wraps its line writes the same way (template lines
--    carry prices), with "This template has a line that is not valid. Ask an events manager to
--    check it."
-- Everything else is as in 20261205203100 / 203200.

create or replace function public.ev_save_sheet(p_organisation_id uuid, p_event_id uuid, p_lines jsonb, p_dietary jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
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
  -- report the stored row (which holds the price) in its error detail.
  for r in select a.v, a.ord from jsonb_array_elements(v_lines) with ordinality as a(v, ord) loop
    if jsonb_typeof(r.v) is distinct from 'object'
       or jsonb_typeof(r.v -> 'section') is distinct from 'string'
       or (r.v ->> 'section') not in ('timings', 'food', 'drinks', 'room', 'equipment', 'staffing', 'other')
       or jsonb_typeof(r.v -> 'description') is distinct from 'string'
       or char_length(btrim(r.v ->> 'description')) not between 1 and 300
       or (coalesce(jsonb_typeof(r.v -> 'quantity'), 'null') <> 'null'
           and not (coalesce(r.v ->> 'quantity', '') ~ '^[0-9]{1,6}$' and (r.v ->> 'quantity')::integer <= 100000))
       or (v_manager and coalesce(jsonb_typeof(r.v -> 'unit_price_pence'), 'null') <> 'null'
           and not (coalesce(r.v ->> 'unit_price_pence', '') ~ '^[0-9]{1,8}$' and (r.v ->> 'unit_price_pence')::integer <= 10000000))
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
  set constraints public.ev_sheet_lines_event_id_position_key immediate;
  exception when check_violation or not_null_violation or unique_violation or foreign_key_violation then
    -- Defence in depth: re-raise without the failing row, which would show the price.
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
$$;


create or replace function public.ev_apply_template(p_organisation_id uuid, p_event_id uuid, p_template_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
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
    -- Close any gaps first so the new lines fit within positions 0 to 199.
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
$$;

revoke all on function public.ev_save_sheet(uuid, uuid, jsonb, jsonb) from public, anon;
grant execute on function public.ev_save_sheet(uuid, uuid, jsonb, jsonb) to authenticated;
revoke all on function public.ev_apply_template(uuid, uuid, uuid) from public, anon;
grant execute on function public.ev_apply_template(uuid, uuid, uuid) to authenticated;
