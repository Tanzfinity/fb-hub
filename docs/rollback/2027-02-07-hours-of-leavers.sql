-- Rollback of 20270207100050_hours_of_leavers.sql: hours can only be added for active people again.
CREATE OR REPLACE FUNCTION public.add_time_entry(p_membership uuid, p_location uuid, p_in timestamp with time zone, p_out timestamp with time zone, p_break_minutes integer, p_note text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_org uuid := private.require_time_worker(p_location);
  v_id uuid;
begin
  if not (private.can_manage_member(p_membership, 'time.manage')
          or private.can_manage_visitor(p_membership, 'time.manage', p_location))
     or not private.time_in_scope(p_membership, p_location, null, private.time_departments(v_org, p_location))
     or not private.member_at_location(p_membership, p_location) then
    raise exception 'You cannot add time for this person here.' using errcode = 'P0001';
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
