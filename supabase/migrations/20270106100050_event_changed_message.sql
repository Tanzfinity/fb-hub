-- The message when an event's details were saved by someone else since the page was opened named only a contract as the
-- cause, so two people editing at once were told the wrong thing (functional test, 25/12/2026). Wording only.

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
    raise exception 'This event was saved again since you opened this page, by you in another tab, by someone else or because a contract was accepted. Nothing you typed here was saved. Open the page again, then make your change.' using errcode = 'P0001';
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
$function$

;
