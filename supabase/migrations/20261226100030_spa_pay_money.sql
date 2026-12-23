-- Taventra Hub · Spa online payments 4/4: refunds, and fees for a no-show or a late cancellation.
-- Plan: docs/superpowers/plans/2026-12-23-spa-online-payments.md. Tests: supabase/tests/spa_pay_test.sql (P16–P22).
--  * Nothing here talks to Stripe. A fee or refund is a row in state 'waiting'; the spa-pay Edge Function sends it with the
--    row's id as Stripe's idempotency key, so sending it twice moves the money once.
--  * A declined request, a cancellation by the spa and one by the guest in time refund in full by themselves and end the
--    right to a fee. A staff cancellation counts as the spa's, unless they say that the guest asked (spa_guest_cancel).
--  * A fee is always a person's decision: spa.charge, a reason, up to what the guest agreed to, once.

-- Set when the guest owes nothing: the request was declined or never answered, or they cancelled in time.
alter table public.spa_payments add column released_at timestamptz;
grant select (released_at) on public.spa_payments to authenticated;
-- Set when the guest told the spa too late: what was paid is kept, or a fee is allowed, until a person decides.
alter table public.spa_payments add column late_at timestamptz;

-- One fee for each booking. A refused card may be tried again; one we never got an answer about may not.
drop index public.spa_payments_one_fee_idx;
create unique index spa_payments_one_fee_idx on public.spa_payments (booking_id)
  where kind = 'fee' and (state <> 'failed' or failure_code = 'not_confirmed');
create index spa_payments_refund_idx on public.spa_payments (stripe_account, stripe_refund) where stripe_refund is not null;
create index spa_pay_holds_open_idx on private.spa_pay_holds (hold_until) where outcome is null and stripe_session is not null;
alter table private.spa_pay_holds add column checked_at timestamptz;

-- When a waiting row was last taken to be sent.
create table private.spa_pay_tries (
  payment_id uuid primary key references public.spa_payments (id) on delete cascade,
  tried_at timestamptz not null default now()
);
alter table private.spa_pay_tries enable row level security;
revoke all on private.spa_pay_tries from public, anon, authenticated;

insert into private.notification_kind_modules (kind_prefix, module_key) values ('spa', 'spa') on conflict do nothing;

create function private.spa_pay_release(p_booking uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  p public.spa_payments;
  v_left integer;
begin
  select * into p from public.spa_payments x
  where x.booking_id = p_booking and x.kind in ('guarantee', 'deposit', 'full') for update;
  if p.id is null or p.released_at is not null then
    return;
  end if;
  update public.spa_payments set released_at = now(), updated_at = now() where id = p.id;
  v_left := p.amount_pence - (select coalesce(sum(x.amount_pence), 0) from public.spa_payments x
                              where x.parent_id = p.id and x.kind = 'refund'
                                and (x.state <> 'failed' or x.failure_code = 'not_confirmed'));
  if p.state = 'paid' and v_left > 0 then
    insert into public.spa_payments (organisation_id, location_id, department_id, booking_id, parent_id, kind, amount_pence, state,
      reason, stripe_account, created_by)
    values (p.organisation_id, p.location_id, p.department_id, p.booking_id, p.id, 'refund', v_left, 'waiting', p_reason,
      p.stripe_account, (select auth.uid()));
  end if;
end;
$$;

-- Declined, or cancelled by the spa or by the guest in time: all of it goes back. A guest who cancels late, or does not
-- come, is left to a person.
create function private.spa_pay_on_booking_end()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.status = 'requested' then
    perform private.spa_pay_release(new.id, 'The request was not accepted');
  elsif new.status = 'cancelled' and not exists (
          select 1 from public.spa_payments p where p.booking_id = new.id and p.late_at is not null) then
    perform private.spa_pay_release(new.id, case when new.guest_cancelled_at is null then 'The spa cancelled' else 'Cancelled in time' end);
  end if;
  return new;
end;
$$;
create trigger spa_bookings_pay_on_end after update of status on public.spa_bookings
  for each row when (new.status in ('cancelled', 'no_show') and old.status is distinct from new.status)
  execute function private.spa_pay_on_booking_end();

-- Asks the Edge Function to send what is waiting. It takes no instructions: it asks the database what to do.
create function private.spa_pay_wake()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_url text := (select s.value from private.app_settings s where s.key = 'functions_base_url');
begin
  if v_url is not null then
    perform net.http_post(url := v_url || '/spa-pay', body := '{"action":"run"}'::jsonb,
      headers := '{"Content-Type": "application/json"}'::jsonb, timeout_milliseconds := 5000);
  end if;
exception when others then
  -- the sweep tries again; a refund must never stop a cancellation
  raise warning 'spa_pay_wake failed (%)', sqlstate;
end;
$$;

create function private.spa_pay_refund_added()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.spa_pay_wake();
  return new;
end;
$$;
create trigger spa_payments_wake after insert on public.spa_payments
  for each row when (new.kind = 'refund' and new.state = 'waiting') execute function private.spa_pay_refund_added();

-- Money that did not move is told to the people who can deal with it.
create function private.spa_pay_failed()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ref text := (select b.ref from public.spa_bookings b where b.id = new.booking_id);
  v_path text := case when v_ref is null then '/spa/bookings' else '/spa/bookings/' || v_ref end;
  v_what text := private.spa_pay_pounds(new.amount_pence) || coalesce(' for ' || v_ref, ' for an online guest whose time had gone');
  v_user uuid;
begin
  if new.kind = 'refund' then
    for v_user in select u from private.members_with_permission(new.organisation_id, 'spa.charge', new.location_id) u loop
      perform private.notify(new.organisation_id, v_user, 'spa.refund_failed', 'A spa refund was not made',
        format('The refund of %s could not be made. Check it in your Stripe account.', v_what), v_path);
    end loop;
  elsif new.kind = 'fee' then
    perform private.notify(new.organisation_id, new.created_by, 'spa.fee_failed', 'A spa fee was not paid',
      format('The fee of %s was not paid. Open the booking to see why.', v_what), v_path);
  end if;
  return new;
end;
$$;
create trigger spa_payments_failed after update of state on public.spa_payments
  for each row when (new.state = 'failed' and old.state <> 'failed' and new.kind in ('fee', 'refund'))
  execute function private.spa_pay_failed();

-- The booking, locked, for someone who may charge and refund at its spa.
create function private.spa_require_charge(p_org uuid, p_booking uuid, p_reason text)
returns public.spa_bookings
language plpgsql
security definer
set search_path = ''
as $$
declare
  b public.spa_bookings;
begin
  select * into b from public.spa_bookings x where x.id = p_booking and x.organisation_id = p_org for update;
  if b.id is null or not coalesce(private.spa_can_at(p_org, b.location_id, b.department_id, 'spa.charge'), false) then
    raise exception 'You cannot charge or refund guests here.' using errcode = '42501';
  end if;
  if char_length(btrim(coalesce(p_reason, ''))) not between 1 and 300 then
    raise exception 'Give a reason (up to 300 characters).' using errcode = '22023';
  end if;
  return b;
end;
$$;

create function public.spa_pay_fee(p_org uuid, p_booking uuid, p_amount_pence integer, p_reason text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  b public.spa_bookings := private.spa_require_charge(p_org, p_booking, p_reason);
  p public.spa_payments;
  v_id uuid;
begin
  select * into p from public.spa_payments x where x.booking_id = b.id and x.kind = 'guarantee' and x.state = 'saved' for update;
  if p.stripe_customer is null or p.stripe_payment_method is null then
    raise exception 'There is no saved card for this booking.' using errcode = '22023';
  end if;
  if b.status not in ('no_show', 'cancelled') or p.released_at is not null then
    raise exception 'A fee is only for a guest who did not arrive or cancelled after the notice.' using errcode = '22023';
  end if;
  if b.status = 'no_show' and (select min(a.starts_at) from public.spa_appointments a where a.booking_id = b.id) > now() then
    raise exception 'The visit has not started yet.' using errcode = '22023';
  end if;
  if p_amount_pence is null or p_amount_pence not between 30 and p.terms_amount_pence then
    raise exception 'The guest agreed to a fee of up to %.', private.spa_pay_pounds(p.terms_amount_pence) using errcode = '22023';
  end if;
  if not exists (select 1 from public.spa_pay_accounts a where a.location_id = b.location_id
                 and a.stripe_account = p.stripe_account and a.charges_enabled) then
    raise exception 'Your Stripe account cannot take payments just now.' using errcode = '22023';
  end if;
  if exists (select 1 from public.spa_payments x where x.booking_id = b.id and x.kind = 'fee'
             and (x.state <> 'failed' or x.failure_code = 'not_confirmed')) then
    raise exception 'A fee has already been charged for this booking.' using errcode = '23505';
  end if;
  insert into public.spa_payments (organisation_id, location_id, department_id, booking_id, parent_id, kind, amount_pence, state,
    reason, stripe_account, created_by)
  values (b.organisation_id, b.location_id, b.department_id, b.id, p.id, 'fee', p_amount_pence, 'waiting', btrim(p_reason),
    p.stripe_account, (select auth.uid()))
  returning id into v_id;
  return v_id;
end;
$$;

-- The guest asked to cancel, by phone or in person. Too late, and the spa may keep what was paid or charge the fee.
create function public.spa_guest_cancel(p_org uuid, p_booking uuid, p_seen_arrived integer)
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
  perform pg_advisory_xact_lock(hashtextextended('spa_diary:' || b.location_id::text, 0));
  update public.spa_bookings set guest_cancelled_at = now(), updated_at = now() where id = b.id and status = 'confirmed';
  if not found then
    raise exception 'That change is not allowed.' using errcode = '22023';
  end if;
  update public.spa_payments set late_at = now(), updated_at = now()
  where booking_id = b.id and parent_id is null and now() >= private.spa_pay_free_until(b.id);
  perform public.spa_set_booking_status(p_org, b.id, 'cancelled', p_seen_arrived);
  if (select x.status from public.spa_bookings x where x.id = b.id) <> 'cancelled' then
    raise exception 'Part of this visit has already taken place.' using errcode = '22023';
  end if;
end;
$$;
revoke all on function public.spa_guest_cancel(uuid, uuid, integer) from public, anon;
grant execute on function public.spa_guest_cancel(uuid, uuid, integer) to authenticated;

-- Of a deposit, a full payment or a fee: whichever this booking has.
create function public.spa_pay_refund(p_org uuid, p_booking uuid, p_amount_pence integer, p_reason text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  b public.spa_bookings := private.spa_require_charge(p_org, p_booking, p_reason);
  p public.spa_payments;
  v_left integer;
  v_id uuid;
begin
  select * into p from public.spa_payments x
  where x.booking_id = b.id and x.kind in ('deposit', 'full', 'fee') and x.state = 'paid' for update;
  if p.id is null then
    raise exception 'Nothing has been paid online for this booking.' using errcode = '22023';
  end if;
  v_left := p.amount_pence - (select coalesce(sum(x.amount_pence), 0) from public.spa_payments x
                              where x.parent_id = p.id and x.kind = 'refund'
                                and (x.state <> 'failed' or x.failure_code = 'not_confirmed'));
  if p_amount_pence is null or p_amount_pence < 1 or p_amount_pence > v_left then
    raise exception 'You can refund up to %.', private.spa_pay_pounds(v_left) using errcode = '22023';
  end if;
  insert into public.spa_payments (organisation_id, location_id, department_id, booking_id, parent_id, kind, amount_pence, state,
    reason, stripe_account, created_by)
  values (b.organisation_id, b.location_id, b.department_id, b.id, p.id, 'refund', p_amount_pence, 'waiting', btrim(p_reason),
    p.stripe_account, (select auth.uid()))
  returning id into v_id;
  return v_id;
end;
$$;
revoke all on function public.spa_pay_fee(uuid, uuid, integer, text) from public, anon;
revoke all on function public.spa_pay_refund(uuid, uuid, integer, text) from public, anon;
grant execute on function public.spa_pay_fee(uuid, uuid, integer, text) to authenticated;
grant execute on function public.spa_pay_refund(uuid, uuid, integer, text) to authenticated;

-- For the spa-pay Edge Function (service role) only ------------------------------------------------------------------

-- Rows to send now: the one asked for, or up to 20 that are due. A row is taken once a minute at most. Stripe forgets an
-- idempotency key after a day, so nothing is sent again once it is 20 hours old.
create function public.spa_pay_run_claim(p_payment uuid)
returns table (payment_id uuid, kind text, amount_pence integer, stripe_account text, payment_intent text, customer text,
  payment_method text, booking_ref text)
language plpgsql
security definer
set search_path = ''
as $$
begin
  return query
  with due as (
    select w.id from public.spa_payments w
    where w.state = 'waiting' and w.created_at > now() - interval '20 hours' and (p_payment is null or w.id = p_payment)
      and not exists (select 1 from private.spa_pay_tries t where t.payment_id = w.id and t.tried_at > now() - interval '1 minute')
    order by w.created_at limit 20 for update of w skip locked
  ), taken as (
    insert into private.spa_pay_tries as t (payment_id, tried_at) select d.id, now() from due d
    on conflict on constraint spa_pay_tries_pkey do update set tried_at = excluded.tried_at
    returning t.payment_id
  )
  select w.id, w.kind, w.amount_pence, w.stripe_account, p.stripe_payment_intent, p.stripe_customer, p.stripe_payment_method, b.ref
  from taken k join public.spa_payments w on w.id = k.payment_id
  join public.spa_payments p on p.id = w.parent_id
  left join public.spa_bookings b on b.id = w.booking_id;
end;
$$;

-- p_ref: Stripe's id for the refund or the payment. Only a waiting row changes.
create function public.spa_pay_run_save(p_payment uuid, p_state text, p_ref text, p_code text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if coalesce(p_state, '') not in ('paid', 'failed') then
    raise exception 'Unknown result.' using errcode = '22023';
  end if;
  update public.spa_payments w set state = p_state, failure_code = case when p_state = 'failed' then left(coalesce(p_code, 'unknown'), 60) end,
    stripe_refund = case when w.kind = 'refund' then p_ref end, stripe_payment_intent = case when w.kind = 'fee' then p_ref end,
    updated_at = now()
  where w.id = p_payment and w.state = 'waiting';
end;
$$;

-- A bank can send a refund back days later.
create function public.spa_pay_refund_failed(p_account text, p_refund text, p_code text)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.spa_payments w set state = 'failed', failure_code = left(coalesce(p_code, 'unknown'), 60), updated_at = now()
  where w.stripe_account = p_account and w.stripe_refund = p_refund and w.kind = 'refund' and w.state <> 'failed';
$$;

-- Stripe pages that closed without a word to us: each is looked at every 10 minutes at most, for two days.
create function public.spa_pay_open_pages()
returns table (stripe_account text, stripe_session text)
language sql
security definer
set search_path = ''
as $$
  update private.spa_pay_holds h set checked_at = now()
  where h.id in (select x.id from private.spa_pay_holds x
                 where x.outcome is null and x.stripe_session is not null
                   and x.hold_until between now() - interval '2 days' and now()
                   and coalesce(x.checked_at, '-infinity') < now() - interval '10 minutes'
                 order by x.hold_until limit 20 for update skip locked)
  returning h.stripe_account, h.stripe_session;
$$;
revoke all on function public.spa_pay_run_claim(uuid) from public, anon, authenticated;
revoke all on function public.spa_pay_run_save(uuid, text, text, text) from public, anon, authenticated;
revoke all on function public.spa_pay_refund_failed(text, text, text) from public, anon, authenticated;
revoke all on function public.spa_pay_open_pages() from public, anon, authenticated;
grant execute on function public.spa_pay_run_claim(uuid) to service_role;
grant execute on function public.spa_pay_run_save(uuid, text, text, text) to service_role;
grant execute on function public.spa_pay_refund_failed(text, text, text) to service_role;
grant execute on function public.spa_pay_open_pages() to service_role;

-- Every 15 minutes. Usually finds nothing and calls nobody.
create function private.spa_pay_sweep()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
  v_line uuid;
begin
  -- a paid request that nobody answered, once the visit would be over: a guest who walks in late can still be checked in
  for r in select b.id, b.location_id from public.spa_bookings b
           where b.status = 'requested'
             and exists (select 1 from public.spa_payments p where p.booking_id = b.id and p.parent_id is null and p.released_at is null)
             and (select max(a.ends_at) from public.spa_appointments a where a.booking_id = b.id) < now() loop
    -- one that fails is tried again next time, and never stops the others
    begin
      perform pg_advisory_xact_lock(hashtextextended('spa_diary:' || r.location_id::text, 0));
      if exists (select 1 from public.spa_bookings b where b.id = r.id and b.status = 'requested') then
        for v_line in select a.id from public.spa_appointments a where a.booking_id = r.id and a.status = 'booked'
                      order by a.starts_at, a.id loop
          perform private.spa_apply_status(v_line, 'cancelled', null);
        end loop;
      end if;
    exception when others then
      raise warning 'spa_pay_sweep: a request was not closed (%)', sqlstate;
    end;
  end loop;
  -- never answered in 20 hours: a person has to look at Stripe
  update public.spa_payments w set state = 'failed', failure_code = 'not_confirmed', updated_at = now()
  where w.state = 'waiting' and w.created_at <= now() - interval '20 hours';
  if exists (select 1 from public.spa_payments w where w.state = 'waiting')
     or exists (select 1 from private.spa_pay_holds h where h.outcome is null and h.stripe_session is not null
                and h.hold_until between now() - interval '2 days' and now()) then
    perform private.spa_pay_wake();
  end if;
end;
$$;
select cron.schedule('spa-pay-sweep', '9,24,39,54 * * * *', 'select private.spa_pay_sweep()');

revoke all on function private.spa_pay_release(uuid, text) from public, anon, authenticated;
revoke all on function private.spa_pay_on_booking_end() from public, anon, authenticated;
revoke all on function private.spa_pay_wake() from public, anon, authenticated;
revoke all on function private.spa_pay_refund_added() from public, anon, authenticated;
revoke all on function private.spa_pay_failed() from public, anon, authenticated;
revoke all on function private.spa_require_charge(uuid, uuid, text) from public, anon, authenticated;
revoke all on function private.spa_pay_sweep() from public, anon, authenticated;

-- As before, except that checking a guest in accepts their request.
create or replace function private.spa_refresh_booking(p_booking uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_live int; v_done int; v_lines int; v_cancelled int; v_arrived int; v_total bigint; v_vat bigint; v_status text;
begin
  select b.status into v_status from public.spa_bookings b where b.id = p_booking for update;
  select count(*), count(*) filter (where a.status in ('booked', 'checked_in')),
         count(*) filter (where a.status = 'completed'), count(*) filter (where a.status = 'cancelled'),
         count(*) filter (where a.status in ('checked_in', 'completed')),
         coalesce(sum(a.price_pence) filter (where a.status <> 'cancelled'), 0),
         coalesce(sum(a.price_pence - round(a.price_pence * 10000.0 / (10000 + coalesce(a.vat_rate_bp, 0))))
                  filter (where a.status <> 'cancelled'), 0)
  into v_lines, v_live, v_done, v_cancelled, v_arrived, v_total, v_vat
  from public.spa_appointments a where a.booking_id = p_booking;
  if v_lines = 0 then
    delete from public.spa_bookings where id = p_booking;
    return;
  end if;
  v_status := case when v_cancelled = v_lines then 'cancelled'
                   when v_live > 0 then case when v_status = 'requested' and v_arrived = 0 then 'requested' else 'confirmed' end
                   when v_done > 0 then 'completed'
                   else 'no_show' end;
  update public.spa_bookings b set status = v_status, total_pence = v_total, vat_pence = v_vat, updated_at = now()
  where b.id = p_booking and (b.status, b.total_pence, b.vat_pence) is distinct from (v_status, v_total::int, v_vat::int);
end;
$$;

-- As 20261222…: erasing a guest also forgets their card, so it can no longer be charged.
create or replace function private.spa_blank_booking_guest(p_booking uuid)
returns void
language sql
security definer
set search_path = ''
as $$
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
  update public.spa_payments p
     set card_brand = null, card_last4 = null, card_exp_month = null, card_exp_year = null, stripe_customer = null,
         stripe_payment_method = null, reason = null, updated_at = now()
   where p.booking_id = p_booking;
$$;

-- As before, with what was agreed, paid, charged and refunded.
create or replace function public.spa_booking_export(p_org uuid, p_booking uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  b public.spa_bookings;
  lines jsonb;
begin
  b := private.spa_require_booking_manage(p_org, p_booking);
  select coalesce(jsonb_agg(jsonb_build_object(
           'treatment', t.name, 'guest_label', a.guest_label, 'starts_at', a.starts_at, 'ends_at', a.ends_at,
           'status', a.status, 'price_pence', a.price_pence) order by a.starts_at, a.id), '[]'::jsonb)
    into lines
  from public.spa_appointments a
  left join public.spa_treatments t on t.id = a.treatment_id
  where a.booking_id = b.id;
  insert into private.spa_access_log (organisation_id, booking_id, actor_id, action)
  values (p_org, b.id, (select auth.uid()), 'exported');
  return jsonb_build_object(
    'ref', b.ref, 'status', b.status, 'source', b.source, 'created_at', b.created_at,
    'guest_name', b.guest_name, 'guest_email', b.guest_email, 'guest_phone', b.guest_phone,
    'guest_stay_ref', b.guest_stay_ref, 'party_size', b.party_size, 'notes', b.notes,
    'payment', b.payment, 'total_pence', b.total_pence, 'vat_pence', b.vat_pence, 'confirmed_at', b.confirmed_at,
    'lines', lines,
    'online_payments', (select coalesce(jsonb_agg(jsonb_build_object('kind', p.kind, 'amount_pence', p.amount_pence, 'state', p.state,
        'reason', p.reason, 'terms', p.terms_text, 'agreed_at', p.agreed_at, 'card_brand', p.card_brand, 'card_last4', p.card_last4,
        'created_at', p.created_at) order by p.created_at, p.id), '[]'::jsonb)
      from public.spa_payments p where p.booking_id = b.id));
end;
$$;
