-- Taventra Hub · Spa diary board, S1 (5/8): the guest has confirmed.
-- Plan: docs/superpowers/plans/2026-12-22-spa-diary-board.md (decision 1).
--  * spa_bookings.confirmed_at / confirmed_by, for the whole booking. Existing bookings start unconfirmed: there is no
--    record that the guest confirmed. The booking's own status 'confirmed' only means "live", and appointment statuses
--    do not change. Both columns get their own SELECT grant (20261222101700 grants this table by column).
--  * public.spa_confirm_booking (spa.book where the booking is; imported bookings too): sets or clears it while at least
--    one guest is still to arrive (a line still 'booked'). A booking that was only requested is accepted by confirming.
--    Every live line's history says 'confirmed' or 'unconfirmed'. Saying the same twice changes nothing.
-- Tests: supabase/tests/spa_diary_board_test.sql (C, R).

alter table public.spa_bookings
  add column confirmed_at timestamptz,
  add column confirmed_by uuid references public.profiles (id) on delete set null;
create index spa_bookings_confirmed_by_idx on public.spa_bookings (confirmed_by);
grant select (confirmed_at, confirmed_by) on public.spa_bookings to authenticated;

alter table public.spa_appointment_events drop constraint spa_appointment_events_kind_check;
alter table public.spa_appointment_events add constraint spa_appointment_events_kind_check
  check (kind in ('created', 'moved', 'status', 'consent', 'assigned', 'imported', 'import_update', 'confirmed',
                  'unconfirmed'));

create function public.spa_confirm_booking(p_org uuid, p_booking uuid, p_confirmed boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  b public.spa_bookings;
begin
  select * into b from public.spa_bookings x where x.id = p_booking and x.organisation_id = p_org;
  if b.id is null or not coalesce(private.spa_can_at(p_org, b.location_id, b.department_id, 'spa.book'), false) then
    raise exception 'You cannot change this booking.' using errcode = '42501';
  end if;
  if p_confirmed is null then
    raise exception 'Say whether the guest has confirmed.' using errcode = '22023';
  end if;
  -- the diary lock, then the lines, then the booking: the order every status change takes them in
  perform pg_advisory_xact_lock(hashtextextended('spa_diary:' || b.location_id::text, 0));
  perform 1 from public.spa_appointments a where a.booking_id = b.id order by a.starts_at, a.id for update;
  select * into b from public.spa_bookings x where x.id = p_booking for update;
  if not exists (select 1 from public.spa_appointments a where a.booking_id = b.id and a.status = 'booked') then
    raise exception 'Only a booking that is still to come can be confirmed or unconfirmed.' using errcode = '22023';
  end if;
  if p_confirmed = (b.confirmed_at is not null) and not (p_confirmed and b.status = 'requested') then
    return;
  end if;
  update public.spa_bookings
  set confirmed_at = case when p_confirmed then now() end,
      confirmed_by = case when p_confirmed then (select auth.uid()) end,
      status = case when p_confirmed and status = 'requested' then 'confirmed' else status end,
      updated_at = now()
  where id = b.id;
  insert into public.spa_appointment_events (organisation_id, appointment_id, kind, actor_id)
  select p_org, a.id, case when p_confirmed then 'confirmed' else 'unconfirmed' end, (select auth.uid())
  from public.spa_appointments a where a.booking_id = b.id and a.status in ('booked', 'checked_in');
end;
$$;
revoke all on function public.spa_confirm_booking(uuid, uuid, boolean) from public, anon;
grant execute on function public.spa_confirm_booking(uuid, uuid, boolean) to authenticated;
