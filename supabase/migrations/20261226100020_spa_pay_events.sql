-- Taventra Hub · Spa online payments 3/4: what Stripe tells us.
-- Plan: docs/superpowers/plans/2026-12-23-spa-online-payments.md. Tests: supabase/tests/spa_pay_test.sql (P11–P15).
--  * public.spa_pay_result turns a finished Stripe page into a booking and a payment, once, whatever arrives and in
--    whatever order. Money that comes when the time has gone goes back in full: never paid with no booking and no refund.

-- Stripe sends a message again until it is answered, and sometimes twice. Kept 90 days (private.spa_guest_purge).
create table private.spa_pay_events (
  event_id text primary key check (char_length(event_id) <= 100),
  type text not null,
  received_at timestamptz not null default now()
);
create index spa_pay_events_received_idx on private.spa_pay_events (received_at);
alter table private.spa_pay_events enable row level security;
revoke all on private.spa_pay_events from public, anon, authenticated;

-- p_type: completed or expired. p_event is null when we asked Stripe ourselves.
-- done, repeat, unknown (not a page of ours on that account), or refund (a refund is waiting to be sent).
create function public.spa_pay_result(p_event text, p_account text, p_session text, p_type text, p_details jsonb)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  h private.spa_pay_holds;
  s public.spa_settings;
  v_lines jsonb;
  v_made jsonb;
  v_booking uuid;
  v_payment uuid;
begin
  if coalesce(p_type, '') not in ('completed', 'expired') then
    raise exception 'Unknown result.' using errcode = '22023';
  end if;
  select * into h from private.spa_pay_holds x where x.stripe_session = p_session and x.stripe_account = p_account;
  if h.id is null then
    return 'unknown';
  end if;
  -- the diary first and the hold second, as everywhere else
  perform pg_advisory_xact_lock(hashtextextended('spa_diary:' || h.location_id::text, 0));
  select * into h from private.spa_pay_holds x where x.id = h.id for update;
  if p_event is not null then
    insert into private.spa_pay_events (event_id, type) values (p_event, p_type) on conflict do nothing;
    if not found then
      return 'repeat';
    end if;
  end if;
  if h.id is null or h.outcome is not null then
    return 'repeat';
  end if;

  delete from private.spa_pay_hold_lines l where l.hold_id = h.id;
  delete from private.spa_public_slots c where c.location_id = h.location_id
    and c.on_date = (h.starts_at at time zone 'Europe/London')::date;
  if p_type = 'expired' then
    update private.spa_pay_holds set outcome = 'ended', details = null, hold_until = least(hold_until, now()) where id = h.id;
    return 'done';
  end if;
  if (p_details ->> 'amount_pence')::integer is distinct from h.amount_pence then
    raise exception 'The amount is not what was asked for.' using errcode = '22023';
  end if;

  -- The held therapist and room, then any that are free. No details: the guest let the time go, or it is over a day old.
  if h.details is not null and h.starts_at > now() then
    select * into s from public.spa_settings x where x.location_id = h.location_id;
    for i in 1..2 loop
      begin
        v_lines := case when i = 1 then h.details -> 'lines'
                        else private.spa_online_allot(h.organisation_id, h.location_id, h.item_key, h.party, h.starts_at) end;
        exit when v_lines is null;
        v_made := private.spa_book_core(h.organisation_id, h.location_id, h.details || jsonb_build_object('lines', v_lines), 'online',
          case when s.online_auto_confirm then 'confirmed' else 'requested' end);
        exit;
      exception when sqlstate '23P01' or sqlstate '22023' then
        v_made := null;
      end;
    end loop;
    v_booking := (v_made ->> 'booking_id')::uuid;
  end if;
  if v_booking is not null then
    -- the price the guest agreed to, even if the spa has changed it since
    if (select b.total_pence from public.spa_bookings b where b.id = v_booking) <> h.total_pence then
      update public.spa_appointments a set price_pence = n.price
      from (select x.id, h.total_pence / count(*) over () + case when row_number() over (order by x.id) <= h.total_pence % count(*) over () then 1 else 0 end as price
            from public.spa_appointments x where x.booking_id = v_booking) n
      where a.id = n.id;
    end if;
    update public.spa_bookings set cancel_token_hash = h.token_hash where id = v_booking;
  end if;

  insert into public.spa_payments (organisation_id, location_id, department_id, booking_id, kind, amount_pence, state, terms_text,
    terms_amount_pence, terms_notice_hours, agreed_at, agreed_starts_at, card_brand, card_last4, card_exp_month, card_exp_year, stripe_account,
    stripe_session, stripe_payment_intent, stripe_customer, stripe_payment_method)
  values (h.organisation_id, h.location_id, (select x.department_id from public.spa_settings x where x.location_id = h.location_id),
    v_booking, h.mode, h.amount_pence, case when h.mode = 'guarantee' then 'saved' else 'paid' end, h.terms_text, h.terms_amount_pence,
    h.terms_notice_hours, h.agreed_at, h.starts_at, left(p_details ->> 'card_brand', 30), p_details ->> 'card_last4',
    (p_details ->> 'card_exp_month')::integer, (p_details ->> 'card_exp_year')::integer, h.stripe_account, p_session,
    p_details ->> 'payment_intent', p_details ->> 'customer', p_details ->> 'payment_method')
  returning id into v_payment;
  update private.spa_pay_holds set outcome = case when v_booking is null then 'refunded' else 'booked' end, booking_id = v_booking,
    details = null, hold_until = least(hold_until, now()) where id = h.id;
  if v_booking is null and h.amount_pence > 0 then
    insert into public.spa_payments (organisation_id, location_id, department_id, parent_id, kind, amount_pence, state, reason, stripe_account)
    select p.organisation_id, p.location_id, p.department_id, p.id, 'refund', p.amount_pence, 'waiting',
           'Paid after the time had gone', p.stripe_account
    from public.spa_payments p where p.id = v_payment;
    return 'refund';
  end if;
  return 'done';
end;
$$;

-- The Stripe page behind a guest's link, so that a message which never came cannot leave a guest waiting.
create function public.spa_pay_check_claim(p_token text)
returns table (stripe_account text, stripe_session text)
language sql
stable
security definer
set search_path = ''
as $$
  select h.stripe_account, h.stripe_session from private.spa_pay_holds h
  where p_token ~ '^[A-Za-z0-9_-]{43}$' and h.token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex')
    and h.stripe_session is not null and h.outcome is null;
$$;
revoke all on function public.spa_pay_result(text, text, text, text, jsonb) from public, anon, authenticated;
revoke all on function public.spa_pay_check_claim(text) from public, anon, authenticated;
grant execute on function public.spa_pay_result(text, text, text, text, jsonb) to service_role;
grant execute on function public.spa_pay_check_claim(text) to service_role;
