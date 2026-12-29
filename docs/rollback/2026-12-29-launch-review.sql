-- Undo of 20270118010110 to 20270118020210 (independent check of the launch fixes). Run as the migrations' owner, app of
-- before first: it does not send p_lines_seen. After this two managers can again make the same timesheets at one moment,
-- and an old function sheet page can again write over a colleague's line.
-- 20270118020100: only possible while no two nameless rows are the same; if it stops here, leave this part as it is.
-- 20270118020210
drop trigger hr_case_handler_gone on private.hr_case_handlers;
drop function private.tg_hr_case_handler_gone();
-- 20270118020200
CREATE OR REPLACE FUNCTION private.purge_deleted_members()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  r record;
  n integer := 0;
begin
  for r in
    select d.id, d.membership_id, d.user_id
    from public.deleted_members d
    join public.memberships m on m.id = d.membership_id
    where d.retain_until <= (now() at time zone 'Europe/London')::date
      and d.restored_at is null and m.deleted_at is not null
      -- a person whose records are kept for a claim stays until the hold ends
      and not exists (select 1 from private.hr_holds h where h.membership_id = m.id and h.released_at is null)
  loop
    delete from public.memberships where id = r.membership_id; -- cascades to the archive row
    n := n + 1;
    if not exists (select 1 from public.memberships where user_id = r.user_id)
       and not exists (select 1 from private.platform_admins where user_id = r.user_id) then
      delete from auth.users where id = r.user_id;
    end if;
  end loop;
  -- Archive rows of people who came back are history only; drop them on the same clock.
  delete from public.deleted_members
  where restored_at is not null and retain_until <= (now() at time zone 'Europe/London')::date;
  return n;
end;
$function$;

drop index if exists public.legal_acceptances_once;
alter table public.legal_acceptances add constraint legal_acceptances_once
  unique nulls not distinct (user_id, organisation_id, document, version);
create or replace function public.accept_legal_documents(
  p_documents text[], p_version text, p_organisation_id uuid default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := (select auth.uid());
begin
  if v_user is null or coalesce(((select auth.jwt()) ->> 'is_anonymous')::boolean, false) then
    raise exception 'Sign in to accept the terms.' using errcode = '42501';
  end if;
  if p_documents is null or cardinality(p_documents) = 0 or cardinality(p_documents) > 3 then
    raise exception 'Choose what to accept.' using errcode = '22023';
  end if;
  if p_organisation_id is not null and not private.has_permission(p_organisation_id, 'org.manage') then
    raise exception 'Only someone who manages this business can accept its terms.' using errcode = '42501';
  end if;
  if p_organisation_id is null and exists (
    select 1 from unnest(p_documents) d where d <> 'acceptable-use-policy'
  ) then
    raise exception 'The terms are accepted for a business.' using errcode = '22023';
  end if;

  insert into public.legal_acceptances (user_id, organisation_id, document, version)
  select v_user, p_organisation_id, d, p_version
  from (select distinct unnest(p_documents) as d) docs
  on conflict on constraint legal_acceptances_once do nothing;
end;
$$;

drop function public.ev_save_sheet(uuid, uuid, jsonb, jsonb, uuid[], jsonb, jsonb);
CREATE OR REPLACE FUNCTION public.ev_save_sheet(p_organisation_id uuid, p_event_id uuid, p_lines jsonb, p_dietary jsonb, p_seen uuid[] DEFAULT NULL::uuid[], p_dietary_seen jsonb DEFAULT NULL::jsonb)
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

  if coalesce(p_dietary_seen, '[]'::jsonb) <> private.ev_dietary_seen(e.id) then
    raise exception 'The guests'' dietary needs changed after this page was opened. Nothing was saved, and what you entered is still here. Open the page again to see the change, then make yours.'
      using errcode = 'P0001';
  end if;
  delete from public.ev_dietary where event_id = e.id;
  insert into public.ev_dietary (organisation_id, event_id, position, guest_label, guests, requirement, allergens)
  select p_organisation_id, e.id, (x.ord - 1)::integer, btrim(x.v ->> 'guest_label'),
         coalesce((x.v ->> 'guests')::integer, 1), btrim(x.v ->> 'requirement'),
         coalesce(array(select distinct jsonb_array_elements_text(coalesce(x.v -> 'allergens', '[]')) order by 1), '{}')
  from jsonb_array_elements(coalesce(p_dietary, '[]')) with ordinality as x(v, ord);

  update public.ev_events set sheet_changed_at = now(), updated_at = now() where id = e.id;
end;
$function$

;
revoke all on function public.ev_save_sheet(uuid, uuid, jsonb, jsonb, uuid[], jsonb) from public, anon;
grant execute on function public.ev_save_sheet(uuid, uuid, jsonb, jsonb, uuid[], jsonb) to authenticated;
drop function private.ev_lines_changed(uuid, jsonb, boolean);

CREATE OR REPLACE FUNCTION public.add_time_for_shift(p_shift uuid, p_note text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_shift public.shifts;
  v_org uuid;
  v_id uuid;
begin
  select * into v_shift from public.shifts where id = p_shift;
  if v_shift.id is null then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  v_org := private.require_time_worker(v_shift.location_id);
  if v_shift.status <> 'published' or v_shift.membership_id is null then
    raise exception 'Only published shifts with someone on them can be added.' using errcode = 'P0001';
  end if;
  if v_shift.ends_at > now() then
    raise exception 'Wait until the shift has finished.' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.time_entries t where t.shift_id = v_shift.id) then
    raise exception 'This shift already has time recorded.' using errcode = 'P0001';
  end if;
  if not (private.can_manage_member(v_shift.membership_id, 'time.manage')
          or private.can_manage_visitor(v_shift.membership_id, 'time.manage', v_shift.location_id))
     or not private.time_in_scope(v_shift.membership_id, v_shift.location_id, v_shift.department_id,
                                  private.time_departments(v_org, v_shift.location_id)) then
    raise exception 'You cannot add time for this person here.' using errcode = 'P0001';
  end if;
  if v_shift.membership_id = private.my_membership(v_org) then
    raise exception 'Someone else must add your own time.' using errcode = 'P0001';
  end if;
  perform private.time_no_overlap(v_shift.membership_id, null, v_shift.starts_at, v_shift.ends_at);
  insert into public.time_entries (organisation_id, location_id, membership_id, shift_id, clock_in_at, clock_out_at,
    method, status, break_minutes_override, manager_note, edited_by, edited_at)
  values (v_org, v_shift.location_id, v_shift.membership_id, v_shift.id, v_shift.starts_at, v_shift.ends_at,
    'manager', 'completed', v_shift.break_minutes,
    coalesce(nullif(trim(coalesce(p_note, '')), ''), 'Worked as rostered (added by a manager)'),
    (select auth.uid()), now())
  returning id into v_id;
  return v_id;
end;
$function$

;

create or replace function public.create_timesheets_from_shifts(p_location uuid, p_week date, p_shift_ids uuid[])
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_org uuid := private.require_time_worker(p_location);
  v_count integer := 0;
  r record;
begin
  if coalesce(array_length(p_shift_ids, 1), 0) > 500 then
    raise exception 'Choose up to 500 shifts at a time.' using errcode = 'P0001';
  end if;
  for r in
    select c.* from public.rota_timesheet_candidates(p_location, p_week) c
    where c.state = 'create' and c.shift_id = any (p_shift_ids)
  loop
    insert into public.time_entries (organisation_id, location_id, membership_id, shift_id, clock_in_at,
      clock_out_at, method, status, break_minutes_override, manager_note, edited_by, edited_at)
    values (v_org, p_location, r.membership_id, r.shift_id, r.starts_at, r.ends_at, 'manager', 'completed',
      r.break_minutes, 'From the published rota', (select auth.uid()), now());
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$function$;
