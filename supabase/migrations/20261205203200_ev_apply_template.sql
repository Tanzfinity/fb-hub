-- Taventra Hub · Events: apply a sheet template to an event (05/12/2026).
--
-- ev_apply_template (events.manage or events.sheets at the event's property) runs on the server
-- so the template's prices never reach a sheet writer's browser. It appends the template's lines
-- after the event's last line, with the template's prices (set by a manager), and fills only the
-- answers that are still empty, for active fields of this business. Nothing is overwritten.
-- If the sheet would pass 200 lines nothing is applied and the person is told how many fit.
-- Archived templates and closed events are refused. The permission is checked before the event
-- row is locked. Returns {"lines_added": n, "answers_filled": n}.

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

revoke all on function public.ev_apply_template(uuid, uuid, uuid) from public, anon;
grant execute on function public.ev_apply_template(uuid, uuid, uuid) to authenticated;
