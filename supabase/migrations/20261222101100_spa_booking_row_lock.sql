-- Taventra Hub · Spa booking review fix I3 (22/12/2026): the booking header follows its lines under a row lock.
-- Two sessions cancelling different lines of one booking at once each recomputed the header from a snapshot that
-- did not yet hold the other's change, leaving a stale status and total. private.spa_refresh_booking now locks the
-- booking row first, so the second waits for the first to commit and then reads both changes (READ COMMITTED takes
-- a fresh snapshot for the statements after the lock). spa_voucher_on_cancel takes the same lock (20261222101200).
-- Tests: supabase/tests/spa_booking_test.sql (I3; the race itself needs two sessions).

create or replace function private.spa_refresh_booking(p_booking uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_live int; v_done int; v_lines int; v_cancelled int; v_total bigint; v_vat bigint;
begin
  perform 1 from public.spa_bookings b where b.id = p_booking for update;
  select count(*), count(*) filter (where a.status in ('booked', 'checked_in')),
         count(*) filter (where a.status = 'completed'), count(*) filter (where a.status = 'cancelled'),
         coalesce(sum(a.price_pence) filter (where a.status <> 'cancelled'), 0),
         coalesce(sum(a.price_pence - round(a.price_pence * 10000.0 / (10000 + coalesce(a.vat_rate_bp, 0))))
                  filter (where a.status <> 'cancelled'), 0)
  into v_lines, v_live, v_done, v_cancelled, v_total, v_vat
  from public.spa_appointments a where a.booking_id = p_booking;
  if v_lines = 0 then
    delete from public.spa_bookings where id = p_booking;
    return;
  end if;
  update public.spa_bookings b
  set status = case when v_cancelled = v_lines then 'cancelled'
                    when v_live > 0 then case when b.status = 'requested' then 'requested' else 'confirmed' end
                    when v_done > 0 then 'completed'
                    else 'no_show' end,
      total_pence = v_total, vat_pence = v_vat, updated_at = now()
  where b.id = p_booking
    and (b.status, b.total_pence, b.vat_pence) is distinct from
        (case when v_cancelled = v_lines then 'cancelled'
              when v_live > 0 then case when b.status = 'requested' then 'requested' else 'confirmed' end
              when v_done > 0 then 'completed'
              else 'no_show' end, v_total::int, v_vat::int);
end;
$$;
revoke all on function private.spa_refresh_booking(uuid) from public;
