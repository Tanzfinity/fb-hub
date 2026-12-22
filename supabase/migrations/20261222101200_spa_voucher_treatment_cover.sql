-- Taventra Hub · Spa booking review fix C1 (22/12/2026): a treatment voucher covers one line of a booking.
-- Before: cancelling any other line of the booking gave a pro-rata share of the treatment's price back to the
-- voucher, which then showed a balance, stayed active and could be redeemed again for the whole treatment.
--  * spa_voucher_redemptions.appointment_id: the line a treatment-voucher redemption (or its reversal) covered.
--    Value vouchers leave it empty (they pay towards the booking, not a line).
--  * private.spa_redeem_voucher refuses a treatment voucher unless nothing of it is out (its ledger nets to 0,
--    so its balance is the full issued value), and records the line it covers.
--  * private.spa_voucher_on_cancel: a treatment voucher comes back in full only when its covered line is
--    cancelled; cancelling any other line gives nothing back. Value vouchers keep the share / rest rule.
--    It locks the booking row first (review fix I3, see 20261222101100).
--  * private.spa_voucher_give_back takes the line (optional) so the reversal names it too.
-- Tests: supabase/tests/spa_booking_test.sql (C1; V1–V6 unchanged).

alter table public.spa_voucher_redemptions add column appointment_id uuid;
alter table public.spa_voucher_redemptions
  add constraint spa_voucher_redemptions_appointment_fk foreign key (appointment_id, organisation_id)
    references public.spa_appointments (id, organisation_id) on delete set null (appointment_id);
create index spa_voucher_redemptions_appointment_idx
  on public.spa_voucher_redemptions (appointment_id, organisation_id);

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
  update public.spa_bookings
  set voucher_id = v.id, payment = case when v_amount >= v_total then 'voucher' else 'mixed' end, updated_at = now()
  where id = p_booking;
end;
$$;
revoke all on function private.spa_redeem_voucher(uuid, uuid, uuid, text, boolean) from public;

drop function private.spa_voucher_give_back(uuid, integer, text);
create function private.spa_voucher_give_back(p_booking uuid, p_amount integer, p_reason text,
  p_appointment uuid default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  b public.spa_bookings;
begin
  select * into b from public.spa_bookings x where x.id = p_booking;
  if b.voucher_id is null or coalesce(p_amount, 0) <= 0 then
    return;
  end if;
  insert into public.spa_voucher_redemptions (organisation_id, voucher_id, booking_id, appointment_id, amount_pence,
    reason, actor_id)
  values (b.organisation_id, b.voucher_id, p_booking, p_appointment, -p_amount, p_reason, (select auth.uid()));
  update public.spa_vouchers
  set balance_pence = balance_pence + p_amount, status = case when status = 'used' then 'active' else status end,
      updated_at = now()
  where id = b.voucher_id;
end;
$$;
revoke all on function private.spa_voucher_give_back(uuid, integer, text, uuid) from public;

create or replace function private.spa_voucher_on_cancel()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_voucher uuid;
  v_kind text;
  v_net bigint; v_taken bigint; v_all bigint; v_amount bigint;
begin
  -- one cancel at a time per booking (review fix I3)
  perform 1 from public.spa_bookings b where b.id = new.booking_id for update;
  select b.voucher_id, v.kind into v_voucher, v_kind
  from public.spa_bookings b join public.spa_vouchers v on v.id = b.voucher_id
  where b.id = new.booking_id;
  if v_voucher is null then
    return null;
  end if;
  if v_kind = 'treatment' then
    -- only the line the voucher covered brings it back, in full
    select coalesce(sum(r.amount_pence), 0) into v_net
    from public.spa_voucher_redemptions r
    where r.booking_id = new.booking_id and r.voucher_id = v_voucher and r.appointment_id = new.id;
    if v_net > 0 then
      perform private.spa_voucher_give_back(new.booking_id, v_net::int, 'cancel_reversal', new.id);
    end if;
    return null;
  end if;
  select coalesce(sum(r.amount_pence), 0), coalesce(sum(r.amount_pence) filter (where r.amount_pence > 0), 0)
  into v_net, v_taken
  from public.spa_voucher_redemptions r where r.booking_id = new.booking_id and r.voucher_id = v_voucher;
  if v_net <= 0 then
    return null;
  end if;
  if not exists (select 1 from public.spa_appointments a where a.booking_id = new.booking_id and a.status <> 'cancelled') then
    v_amount := v_net;
  else
    select coalesce(sum(a.price_pence), 0) into v_all from public.spa_appointments a where a.booking_id = new.booking_id;
    v_amount := case when v_all > 0 then least(v_net, round(v_taken::numeric * coalesce(new.price_pence, 0) / v_all)) else 0 end;
  end if;
  perform private.spa_voucher_give_back(new.booking_id, v_amount::int, 'cancel_reversal');
  return null;
end;
$$;
revoke all on function private.spa_voucher_on_cancel() from public;
