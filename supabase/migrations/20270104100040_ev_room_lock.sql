-- One room, one booking, also when two people press at the same moment (security check 25/12/2026, F3).
-- The clash check read the diary without a lock, so two bookings could both find the room free. It now
-- takes a lock for the room first, as the spa diary does, held until the caller commits. Every way to
-- hold a room goes through this check: ev_set_status (provisional, confirmed, reopened) and
-- ev_save_event (new time or room). It must be volatile: a stable function would still read the diary
-- as it was before the wait. No exclusion constraint: older rows might already overlap.
-- Two-session check: scripts/db-local/races.sh, R1 and R2.
-- Previous version: 20261204201946_p7d_event_functions.
create or replace function private.ev_check_clash(p_event uuid, p_space uuid, p_starts timestamp with time zone, p_ends timestamp with time zone)
 RETURNS void
 LANGUAGE plpgsql
 VOLATILE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  c public.ev_events;
begin
  if p_space is null then
    return;
  end if;
  perform pg_advisory_xact_lock(hashtextextended('ev_room:' || p_space::text, 0));
  select * into c from public.ev_events e
  where e.space_id = p_space and e.id is distinct from p_event
    and e.status in ('provisional', 'confirmed')
    and e.starts_at < p_ends and e.ends_at > p_starts
  order by e.starts_at
  limit 1;
  if c.id is not null then
    raise exception 'This room is already booked for "%" from % to %.', c.title,
      to_char(c.starts_at at time zone 'Europe/London', 'DD/MM/YYYY HH24:MI'),
      to_char(c.ends_at at time zone 'Europe/London', 'DD/MM/YYYY HH24:MI')
      using errcode = 'P0001';
  end if;
end;
$function$;
