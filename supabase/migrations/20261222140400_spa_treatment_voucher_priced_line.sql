-- Taventra Hub · A treatment voucher on a couples package pays for the priced line (review fix, 21/12/2026)
--
-- private.spa_redeem_voucher (20261222101400, and 101200 before it) picked the covered line with
-- `order by a.starts_at, a.id limit 1`. A couples line of a package booking is stored as two rows at the same
-- time, the second priced 0, so about half the time the voucher landed on the £0 row and the booking failed
-- with "There is nothing to pay with this voucher". Now it takes the first line of the voucher's treatment
-- with price_pence > 0 that no voucher covers yet (net redemptions on it <= 0), highest price first, then
-- starts_at, id. Body as in 20261222101400 otherwise. Tests: supabase/tests/spa_booking_test.sql (V7).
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
    if not exists (select 1 from public.spa_appointments a
                   where a.booking_id = p_booking and a.treatment_id = v.treatment_id and a.status <> 'cancelled') then
      raise exception 'This voucher is for a different treatment.' using errcode = '22023';
    end if;
    -- The line it pays for: a priced line of that treatment no voucher covers yet (the second guest's line of a
    -- couples package is priced 0 and starts at the same time, so starts_at alone could pick it).
    select a.id, a.price_pence into v_appt, v_amount from public.spa_appointments a
    where a.booking_id = p_booking and a.treatment_id = v.treatment_id and a.status <> 'cancelled'
      and a.price_pence > 0
      and coalesce((select sum(r.amount_pence) from public.spa_voucher_redemptions r
                    where r.appointment_id = a.id), 0) <= 0
    order by a.price_pence desc, a.starts_at, a.id limit 1;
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
