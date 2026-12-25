-- Taventra Hub · Events proposals and contracts: a page left open cannot undo an acceptance.
-- Plan: docs/superpowers/plans/2026-12-25-events-contracts.md. Tests: supabase/tests/events_contracts_test.sql (C20, C21).
-- Accepting a contract fills in the booking's price and deposit, and its lines can be copied to the function sheet. Both
-- forms used to save everything they held, so one opened earlier wiped that.
--  * ev_save_event: p_details may hold 'seen', the time the details on the page were saved. Left out: saves as before.
--  * ev_save_sheet: p_seen, the lines on the page. Left out: saves as before, so the app and the database can go live apart.
-- To undo: run ev_save_event from 20261204201946 and the four-argument ev_save_sheet from 20261206100300 again.

CREATE OR REPLACE FUNCTION public.ev_save_event(p_organisation_id uuid, p_event_id uuid, p_location_id uuid, p_space_id uuid, p_title text, p_event_type text, p_starts_at timestamp with time zone, p_ends_at timestamp with time zone, p_guests integer, p_final_numbers_due date, p_layout text, p_team_notes text, p_coordinator_id uuid, p_details jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  e public.ev_events;
  sp public.ev_spaces;
  v_loc uuid;
  v_id uuid;
  d jsonb := coalesce(p_details, '{}'::jsonb);
  v_sheet_relevant boolean;
begin
  if p_event_id is not null then
    select * into e from public.ev_events where id = p_event_id and organisation_id = p_organisation_id for update;
    if e.id is null then
      raise exception 'You cannot change this event.' using errcode = '42501';
    end if;
  end if;
  v_loc := coalesce(e.location_id, p_location_id);
  if not private.ev_can(p_organisation_id, v_loc, 'events.manage') then
    raise exception 'You cannot manage events at this property.' using errcode = '42501';
  end if;
  if e.status in ('completed', 'cancelled') then
    raise exception 'This event is closed. Reopen it before changing it.' using errcode = 'P0001';
  end if;
  if p_space_id is not null then
    select * into sp from public.ev_spaces where id = p_space_id and organisation_id = p_organisation_id;
    if sp.id is null or sp.location_id <> v_loc or (sp.archived_at is not null and p_space_id is distinct from e.space_id) then
      raise exception 'Choose a room at this property.' using errcode = 'P0001';
    end if;
  end if;
  if p_coordinator_id is not null and p_coordinator_id is distinct from e.coordinator_id
     and not private.can_own_incident(p_organisation_id, v_loc, p_coordinator_id) then
    raise exception 'The coordinator must work at this property.' using errcode = 'P0001';
  end if;
  if p_ends_at is null or p_starts_at is null or p_ends_at <= p_starts_at then
    raise exception 'The event must finish after it starts.' using errcode = 'P0001';
  end if;
  if p_ends_at > p_starts_at + interval '7 days' then
    raise exception 'An event can last up to 7 days.' using errcode = 'P0001';
  end if;
  if e.status in ('provisional', 'confirmed') then
    perform private.ev_check_clash(e.id, p_space_id, p_starts_at, p_ends_at);
  end if;

  if e.id is null then
    insert into public.ev_events (organisation_id, location_id, space_id, title, event_type, starts_at, ends_at,
      guests, final_numbers_due, layout, team_notes, coordinator_id, created_by)
    values (p_organisation_id, v_loc, p_space_id, btrim(p_title), p_event_type, p_starts_at, p_ends_at, p_guests,
      p_final_numbers_due, p_layout, nullif(btrim(coalesce(p_team_notes, '')), ''), p_coordinator_id, (select auth.uid()))
    returning id into v_id;
  else
    v_sheet_relevant := e.space_id is distinct from p_space_id or e.title <> btrim(p_title)
      or e.starts_at <> p_starts_at or e.ends_at <> p_ends_at or e.guests <> p_guests
      or e.layout is distinct from p_layout
      or e.team_notes is distinct from nullif(btrim(coalesce(p_team_notes, '')), '');
    update public.ev_events set space_id = p_space_id, title = btrim(p_title), event_type = p_event_type,
      starts_at = p_starts_at, ends_at = p_ends_at, guests = p_guests, final_numbers_due = p_final_numbers_due,
      layout = p_layout, team_notes = nullif(btrim(coalesce(p_team_notes, '')), ''), coordinator_id = p_coordinator_id,
      sheet_changed_at = case when v_sheet_relevant then now() else sheet_changed_at end,
      updated_at = now()
    where id = e.id;
    v_id := e.id;
  end if;

  -- 'seen': when the details on the page were saved. An accepted contract may have filled in the price and deposit since.
  if e.id is not null and d ? 'seen' and (d ->> 'seen')::timestamptz is distinct from
     (select x.updated_at from public.ev_event_details x where x.event_id = e.id) then
    raise exception 'The contact, price or deposit details changed since you opened this page, for example because a contract was accepted. Open the page again, then make your change.' using errcode = 'P0001';
  end if;
  insert into public.ev_event_details as x (event_id, organisation_id, contact_name, company, phone, email,
    quoted_total_pence, deposit_pence, deposit_due_on, deposit_paid_on, sales_notes)
  values (v_id, p_organisation_id,
    nullif(btrim(d ->> 'contact_name'), ''), nullif(btrim(d ->> 'company'), ''), nullif(btrim(d ->> 'phone'), ''),
    nullif(btrim(d ->> 'email'), ''), (d ->> 'quoted_total_pence')::integer, (d ->> 'deposit_pence')::integer,
    (d ->> 'deposit_due_on')::date, (d ->> 'deposit_paid_on')::date, nullif(btrim(d ->> 'sales_notes'), ''))
  on conflict (event_id) do update set contact_name = excluded.contact_name, company = excluded.company,
    phone = excluded.phone, email = excluded.email, quoted_total_pence = excluded.quoted_total_pence,
    deposit_pence = excluded.deposit_pence, deposit_due_on = excluded.deposit_due_on,
    deposit_paid_on = excluded.deposit_paid_on, sales_notes = excluded.sales_notes, updated_at = now();

  if p_coordinator_id is not null and p_coordinator_id is distinct from e.coordinator_id
     and p_coordinator_id <> (select auth.uid()) then
    perform private.notify(p_organisation_id, p_coordinator_id, 'events.coordinator',
      'Event to coordinate', btrim(p_title) || ' on ' || to_char(p_starts_at at time zone 'Europe/London', 'DD/MM/YYYY'),
      '/events/' || v_id);
  end if;
  return v_id;
end;
$function$;

drop function public.ev_save_sheet(uuid, uuid, jsonb, jsonb);
CREATE OR REPLACE FUNCTION public.ev_save_sheet(p_organisation_id uuid, p_event_id uuid, p_lines jsonb, p_dietary jsonb, p_seen uuid[] DEFAULT NULL)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
  -- p_seen: the lines the page was opened with. A line added since (a contract's, or a colleague's) is never deleted unseen.
  if p_seen is not null and exists (select 1 from public.ev_sheet_lines s where s.event_id = e.id and s.id <> all (p_seen)) then
    raise exception 'Lines were added to this sheet while you were editing. Open the page again, then make your changes.' using errcode = 'P0001';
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
revoke all on function public.ev_save_sheet(uuid, uuid, jsonb, jsonb, uuid[]) from public, anon;
grant execute on function public.ev_save_sheet(uuid, uuid, jsonb, jsonb, uuid[]) to authenticated;
