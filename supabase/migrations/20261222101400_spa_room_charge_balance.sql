-- Taventra Hub · Spa booking review fix I4 (22/12/2026): a room charge part-paid by voucher still gets posted.
-- Before: a voucher smaller than the booking turned payment 'room_charge' into 'mixed', and the "to post to rooms"
-- list and spa_mark_posted only took payment = 'room_charge', so the rest was never posted.
--  * spa_bookings.balance_method: how the part a voucher does not cover is paid (unpaid / desk / room_charge),
--    set by private.spa_redeem_voucher when it makes a booking 'mixed'. A room-charge balance needs a stay ref.
--  * public.spa_to_post lists completed room charges, whole or as the balance of a mixed booking, with
--    total_pence = what to charge to the room (booking total less the voucher's net amount; nothing listed at 0).
--  * public.spa_mark_posted takes either. private.spa_blank_booking_guest keeps the stay-ref mark for both.
--  * The summary's to_post_count follows in 20261222101600 (spa_booking_summary is re-created there).
-- Tests: supabase/tests/spa_booking_test.sql (I4; W3 unchanged).

alter table public.spa_bookings
  add column balance_method text check (balance_method is null or balance_method in ('unpaid', 'desk', 'room_charge')),
  add constraint spa_bookings_balance_room_charge_check
    check (balance_method is distinct from 'room_charge' or guest_stay_ref is not null);

drop index public.spa_bookings_to_post_idx;
create index spa_bookings_to_post_idx on public.spa_bookings (location_id, organisation_id)
  where (payment = 'room_charge' or balance_method = 'room_charge') and status = 'completed'
    and posted_to_room_at is null;

create or replace function private.spa_redeem_voucher(p_org uuid, p_location uuid, p_booking uuid, p_code text,
  p_override boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.spa_vouchers;
  v_total integer;
  v_amount integer;
  v_appt uuid;
  v_reason text := 'redeem';
begin
  select * into v from public.spa_vouchers x
  where x.organisation_id = p_org and x.code = private.spa_voucher_code(p_code) for update;
  if v.id is null then
    raise exception 'That voucher code was not found.' using errcode = '22023';
  end if;
  if v.location_id is not null and v.location_id <> p_location then
    raise exception 'That voucher is for another property.' using errcode = '22023';
  end if;
  if v.status = 'void' then
    raise exception 'That voucher was cancelled.' using errcode = '22023';
  end if;
  if v.status = 'used' or v.balance_pence = 0
     or (v.kind = 'treatment' and coalesce((select sum(r.amount_pence) from public.spa_voucher_redemptions r
                                             where r.voucher_id = v.id), 0) <> 0) then
    raise exception 'That voucher has been used.' using errcode = '22023';
  end if;
  if v.expires_on < (now() at time zone 'Europe/London')::date then
    if not p_override then
      raise exception 'This voucher expired on %.', to_char(v.expires_on, 'DD/MM/YYYY') using errcode = '22023';
    end if;
    if not coalesce(private.spa_can(p_org, p_location, 'spa.manage'), false) then
      raise exception 'Only a spa manager can accept an expired voucher.' using errcode = '42501';
    end if;
    v_reason := 'expiry_override';
  end if;
  select b.total_pence into v_total from public.spa_bookings b where b.id = p_booking;
  if v.kind = 'value' then
    v_amount := least(v.balance_pence, v_total);
  else
    select a.id, a.price_pence into v_appt, v_amount from public.spa_appointments a
    where a.booking_id = p_booking and a.treatment_id = v.treatment_id and a.status <> 'cancelled'
    order by a.starts_at, a.id limit 1;
    if v_appt is null then
      raise exception 'This voucher is for a different treatment.' using errcode = '22023';
    end if;
  end if;
  if coalesce(v_amount, 0) <= 0 then
    raise exception 'There is nothing to pay with this voucher.' using errcode = '22023';
  end if;
  insert into public.spa_voucher_redemptions (organisation_id, voucher_id, booking_id, appointment_id, amount_pence,
    reason, actor_id)
  values (p_org, v.id, p_booking, v_appt, v_amount, v_reason, (select auth.uid()));
  update public.spa_vouchers
  set balance_pence = case when kind = 'treatment' then 0 else balance_pence - v_amount end,
      status = case when kind = 'treatment' or balance_pence - v_amount = 0 then 'used' else status end,
      updated_at = now()
  where id = v.id;
  -- part-paid: the rest is still paid the way the booking said (balance_method), e.g. charged to the room
  update public.spa_bookings
  set voucher_id = v.id, payment = case when v_amount >= v_total then 'voucher' else 'mixed' end,
      balance_method = case when v_amount >= v_total then null else payment end, updated_at = now()
  where id = p_booking;
end;
$$;
revoke all on function private.spa_redeem_voucher(uuid, uuid, uuid, text, boolean) from public;

-- What a booking leaves to charge to the room: 0 unless it is a room charge (whole or the balance of a mixed one).
create or replace function private.spa_room_charge_due(p_booking uuid)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select case when b.payment = 'room_charge' then b.total_pence
              when b.payment = 'mixed' and b.balance_method = 'room_charge' then
                greatest(b.total_pence - coalesce((select sum(r.amount_pence) from public.spa_voucher_redemptions r
                                                   where r.booking_id = b.id and r.voucher_id = b.voucher_id), 0), 0)::integer
              else 0 end
  from public.spa_bookings b where b.id = p_booking;
$$;
revoke all on function private.spa_room_charge_due(uuid) from public;

-- Completed room charges not yet posted. No guest name: the stay reference is what the desk needs.
-- total_pence: what to charge to the room (the booking total less any voucher).
create or replace function public.spa_to_post(p_org uuid, p_location uuid)
returns table (booking_id uuid, ref text, guest_stay_ref text, total_pence integer, completed_on date)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not coalesce(private.spa_can(p_org, p_location, 'spa.book'), false) then
    raise exception 'You cannot see this spa.' using errcode = '42501';
  end if;
  return query
  select x.id, x.ref, x.guest_stay_ref, x.due, x.completed_on
  from (
    select b.id, b.ref, b.guest_stay_ref, b.payment, private.spa_room_charge_due(b.id) as due,
           (select max(a.ends_at at time zone 'Europe/London')::date from public.spa_appointments a
            where a.booking_id = b.id) as completed_on
    from public.spa_bookings b
    where b.organisation_id = p_org and b.location_id = p_location
      and (b.payment = 'room_charge' or b.balance_method = 'room_charge')
      and b.status = 'completed' and b.posted_to_room_at is null
      and private.spa_can_at(p_org, b.location_id, b.department_id, 'spa.book')
  ) x
  -- a whole room charge is listed as before (even at £0); a voucher balance only while something is left
  where x.payment = 'room_charge' or x.due > 0
  order by x.completed_on, x.ref;
end;
$$;
revoke all on function public.spa_to_post(uuid, uuid) from public, anon;
grant execute on function public.spa_to_post(uuid, uuid) to authenticated;

create or replace function public.spa_mark_posted(p_org uuid, p_booking uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  b public.spa_bookings;
begin
  select * into b from public.spa_bookings x where x.id = p_booking and x.organisation_id = p_org for update;
  if b.id is null or not coalesce(private.spa_can_at(p_org, b.location_id, b.department_id, 'spa.book'), false) then
    raise exception 'You cannot change this booking.' using errcode = '42501';
  end if;
  if (b.payment <> 'room_charge' and b.balance_method is distinct from 'room_charge') or b.status <> 'completed' then
    raise exception 'Only a completed room charge can be marked as posted.' using errcode = '22023';
  end if;
  if b.posted_to_room_at is null then
    update public.spa_bookings set posted_to_room_at = now(), updated_at = now() where id = p_booking;
  end if;
end;
$$;
revoke all on function public.spa_mark_posted(uuid, uuid) from public, anon;
grant execute on function public.spa_mark_posted(uuid, uuid) to authenticated;

create or replace function private.spa_blank_booking_guest(p_booking uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.spa_bookings b
     set guest_name = '—', guest_email = null, guest_phone = null, notes = null,
         -- a room charge (whole or the balance) must keep a stay reference, so it is blanked to the same mark
         guest_stay_ref = case when b.payment = 'room_charge' or b.balance_method = 'room_charge' then '—' end,
         updated_at = now()
   where b.id = p_booking;
  update public.spa_appointments a
     set guest_name = case when a.guest_name is null then null else '—' end,
         guest_label = null, guest_stay_ref = null, updated_at = now()
   where a.booking_id = p_booking;
$$;
revoke all on function private.spa_blank_booking_guest(uuid) from public, anon, authenticated;
