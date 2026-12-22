-- Taventra Hub · Spa diary board, S1 follow-up: old blocks are deleted.
--  * private.spa_guest_purge, part of the existing nightly job (private.spa_consult_purge), also deletes blocks that ended
--    more than the spa's guest_retention_months (default 24) before the day it runs. No new job and no schedule change;
--    it still returns the number of bookings blanked. Previous definition: 20261222100800_spa_guest_retention.sql.
-- Reverse: docs/rollback/2026-12-22-spa-diary-board.sql. Tests: supabase/tests/spa_diary_board_test.sql (O).

CREATE OR REPLACE FUNCTION private.spa_guest_purge(p_today date)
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
    select b.id, b.organisation_id
    from public.spa_bookings b
    left join public.spa_settings s on s.location_id = b.location_id
    where (b.guest_name <> '—' or b.guest_email is not null or b.guest_phone is not null or b.notes is not null)
      and (select max(a.ends_at) from public.spa_appointments a where a.booking_id = b.id)
          < ((p_today - make_interval(months => coalesce(s.guest_retention_months, 24)))::timestamp
             at time zone 'Europe/London')
  loop
    perform private.spa_blank_booking_guest(r.id);
    insert into private.spa_access_log (organisation_id, booking_id, actor_id, action)
    values (r.organisation_id, r.id, null, 'purged');
    n := n + 1;
  end loop;
  delete from public.spa_waitlist w where w.on_date < p_today - 30;
  -- blocked time names a therapist or gives a reason, so it is kept no longer than the guests' details
  delete from public.spa_blocks x
  where x.ends_at < ((p_today - make_interval(months => coalesce((select s.guest_retention_months from public.spa_settings s
                       where s.location_id = x.location_id), 24)))::timestamp at time zone 'Europe/London');
  return n;
end;
$function$;
