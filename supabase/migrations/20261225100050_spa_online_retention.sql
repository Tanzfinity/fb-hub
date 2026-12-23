-- Taventra Hub · Spa online booking 6/6: retention.
-- Plan: docs/superpowers/plans/2026-12-23-spa-online-booking.md. Tests: supabase/tests/spa_online_test.sql (O15–O18).
--  * Erasing or purging a guest also ends their private link. Runs in the nightly job that exists already.
-- Newest versions (20261222101400 and 20261223100090) with only that added.

CREATE OR REPLACE FUNCTION private.spa_blank_booking_guest(p_booking uuid)
 RETURNS void
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
  update public.spa_bookings b
     set guest_name = '—', guest_email = null, guest_phone = null, notes = null, cancel_token_hash = null,
         -- a room charge (whole or the balance) must keep a stay reference, so it is blanked to the same mark
         guest_stay_ref = case when b.payment = 'room_charge' or b.balance_method = 'room_charge' then '—' end,
         updated_at = now()
   where b.id = p_booking;
  update public.spa_appointments a
     set guest_name = case when a.guest_name is null then null else '—' end,
         guest_label = null, guest_stay_ref = null, updated_at = now()
   where a.booking_id = p_booking;
$function$;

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
  -- worked-out times for the website: useful for a minute, no guest data
  delete from private.spa_public_slots c where c.computed_at < now() - interval '1 day';
  return n;
end;
$function$;
