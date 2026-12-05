-- Taventra Hub · Events: sheet writers save function sheets without seeing or changing prices
-- (05/12/2026).
--
--  * ev_save_sheet (same signature): open to events.manage or events.sheets at the event's
--    property (private.ev_can_write_sheet). Line ids are now stable: a line sent with the id of
--    one of this event's lines updates it, a line without an id is added, and a stored line left
--    out is deleted. An id that is not a line of this event (deleted meanwhile, another event's,
--    repeated or not a uuid) means the sheet changed under the person: nothing is saved.
--    Without events.manage, stored prices are kept whatever the payload says, new lines get no
--    price, and a priced line (unit_price_pence is not null) cannot be removed or have its
--    quantity changed. Managers save exactly as before (prices from the payload), ids kept.
--    The permission is checked before the event row is locked. Dietary needs are unchanged.
--  * ev_sheet_lines_for_editor: the lines for the sheet editor, with `priced` for every line and
--    the price only for events.manage, so prices never reach a sheet writer's browser.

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

  delete from public.ev_dietary where event_id = e.id;
  insert into public.ev_dietary (organisation_id, event_id, position, guest_label, guests, requirement, allergens)
  select p_organisation_id, e.id, (x.ord - 1)::integer, btrim(x.v ->> 'guest_label'),
         coalesce((x.v ->> 'guests')::integer, 1), btrim(x.v ->> 'requirement'),
         coalesce(array(select distinct jsonb_array_elements_text(coalesce(x.v -> 'allergens', '[]')) order by 1), '{}')
  from jsonb_array_elements(coalesce(p_dietary, '[]')) with ordinality as x(v, ord);

  update public.ev_events set sheet_changed_at = now(), updated_at = now() where id = e.id;
end;
$$;

create or replace function public.ev_sheet_lines_for_editor(p_organisation_id uuid, p_event_id uuid)
returns table (id uuid, "position" integer, section text, at_time time, description text, quantity integer,
  notes text, priced boolean, unit_price_pence integer)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_location uuid;
  v_manager boolean;
begin
  select ev.location_id into v_location from public.ev_events ev
  where ev.id = p_event_id and ev.organisation_id = p_organisation_id;
  if not found or not private.ev_can_write_sheet(p_organisation_id, v_location) then
    raise exception 'You cannot change this event.' using errcode = '42501';
  end if;
  v_manager := private.ev_can(p_organisation_id, v_location, 'events.manage');
  return query
  select l.id, l.position, l.section, l.at_time, l.description, l.quantity, l.notes,
         l.unit_price_pence is not null,
         case when v_manager then l.unit_price_pence end
  from public.ev_sheet_lines l
  where l.event_id = p_event_id and l.organisation_id = p_organisation_id
  order by l.position;
end;
$$;

revoke all on function public.ev_save_sheet(uuid, uuid, jsonb, jsonb) from public, anon;
grant execute on function public.ev_save_sheet(uuid, uuid, jsonb, jsonb) to authenticated;
revoke all on function public.ev_sheet_lines_for_editor(uuid, uuid) from public, anon;
grant execute on function public.ev_sheet_lines_for_editor(uuid, uuid) to authenticated;
