-- Taventra Hub · Forgotten hours of somebody who left can be added, for the days up to their last one.
-- Before: only active people, so the last pay could not be put right. Somebody suspended without a last day is still refused.
-- Needs private.member_works_on() of 20270207100010.
-- Roll back: docs/rollback/2027-02-07-hours-of-leavers.sql
CREATE OR REPLACE FUNCTION public.add_time_entry(p_membership uuid, p_location uuid, p_in timestamp with time zone, p_out timestamp with time zone, p_break_minutes integer, p_note text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_org uuid := private.require_time_worker(p_location);
  v_id uuid;
  v_day date;
  v_last date;
begin
  select (p_in at time zone coalesce(o.timezone, 'Europe/London'))::date into v_day from public.organisations o where o.id = v_org;
  if not (private.can_manage_member(p_membership, 'time.manage')
          or private.can_manage_visitor(p_membership, 'time.manage', p_location))
     or not private.time_in_scope(p_membership, p_location, null, private.time_departments(v_org, p_location))
     -- somebody who left: the days up to their last one
     or not (private.member_at_location(p_membership, p_location) or private.member_works_on(p_membership, p_location, least(v_day, (select m.ends_on from public.memberships m where m.id = p_membership)))) then
    raise exception 'You cannot add time for this person here.' using errcode = 'P0001';
  end if;
  select m.ends_on into v_last from public.memberships m where m.id = p_membership and m.status <> 'active';
  if v_day > v_last then
    raise exception 'Their last day was %. Choose a day up to then.', to_char(v_last, 'DD/MM/YYYY') using errcode = 'P0001';
  end if;
  if p_out <= p_in or p_out - p_in > interval '24 hours' or p_out > now() then
    raise exception 'Check the start and finish times.' using errcode = 'P0001';
  end if;
  if coalesce(p_break_minutes, 0) > 0 and p_break_minutes >= round(extract(epoch from p_out - p_in) / 60) then
    raise exception 'The break must be shorter than the time worked.' using errcode = 'P0001';
  end if;
  perform private.time_no_overlap(p_membership, null, p_in, p_out);
  insert into public.time_entries (organisation_id, location_id, membership_id, clock_in_at, clock_out_at, method,
    status, break_minutes_override, manager_note, edited_by, edited_at)
  values (v_org, p_location, p_membership, p_in, p_out, 'manager', 'completed',
    greatest(0, least(coalesce(p_break_minutes, 0), 600)), nullif(trim(coalesce(p_note, '')), ''),
    (select auth.uid()), now())
  returning id into v_id;
  return v_id;
end;
$function$
;
