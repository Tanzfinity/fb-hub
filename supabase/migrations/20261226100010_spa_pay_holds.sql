-- Taventra Hub · Spa online payments 2/4: the card step and the 35-minute hold.
-- Plan: docs/superpowers/plans/2026-12-23-spa-online-payments.md. Tests: supabase/tests/spa_pay_test.sql (P5–P10).
--  * A guest who has to give a card holds the time (private.spa_pay_holds) and has no booking until Stripe confirms.
--    So nothing unpaid can reach a staff list, a report or the Action Centre. The slot rule counts held times.
--  * Stripe's page cannot be set to close sooner than 30 minutes after it opens, so a time is held for 35.
--  * private.spa_pay_quote decides every amount and the exact words the guest agrees to; the request must send both back.
--  * public.spa_payments: what was agreed, paid, saved, refunded and charged. Card numbers never reach us.

create table private.spa_pay_holds (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  location_id uuid not null references public.locations (id) on delete cascade,
  -- SHA-256 of the guest's private link; the booking made later keeps the same link
  token_hash text not null unique,
  -- what private.spa_book_core is given once Stripe confirms; blanked after a day, or when the booking is made
  details jsonb,
  guest_email text,
  item_key text not null,
  item_name text not null,
  party integer not null,
  starts_at timestamptz not null,
  minutes integer not null,
  total_pence integer not null check (total_pence > 0),
  mode text not null check (mode in ('guarantee', 'deposit', 'full')),
  -- taken now: 0 for a card guarantee
  amount_pence integer not null check (amount_pence >= 0 and amount_pence <= total_pence),
  terms_amount_pence integer not null check (terms_amount_pence between 30 and total_pence),
  terms_text text not null,
  terms_notice_hours integer not null,
  agreed_at timestamptz not null default now(),
  stripe_account text not null,
  stripe_session text unique,
  hold_until timestamptz not null,
  created_at timestamptz not null default now(),
  outcome text check (outcome in ('booked', 'refunded', 'ended')),
  booking_id uuid references public.spa_bookings (id) on delete cascade,
  check ((mode = 'guarantee') = (amount_pence = 0)),
  check (coalesce(outcome, '') <> 'booked' or booking_id is not null)
);
create index spa_pay_holds_location_idx on private.spa_pay_holds (location_id, created_at);
create index spa_pay_holds_org_idx on private.spa_pay_holds (organisation_id);
create index spa_pay_holds_booking_idx on private.spa_pay_holds (booking_id);
alter table private.spa_pay_holds enable row level security;
revoke all on private.spa_pay_holds from public, anon, authenticated;

-- The therapists and rooms a held time uses: one row for each appointment it would become.
create table private.spa_pay_hold_lines (
  id uuid primary key default gen_random_uuid(),
  hold_id uuid not null references private.spa_pay_holds (id) on delete cascade,
  location_id uuid not null,
  treatment_id uuid not null,
  therapist_id uuid,
  room_id uuid not null,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  turnover_minutes integer not null,
  hold_until timestamptz not null
);
create index spa_pay_hold_lines_hold_idx on private.spa_pay_hold_lines (hold_id);
create index spa_pay_hold_lines_location_idx on private.spa_pay_hold_lines (location_id, starts_at);
alter table private.spa_pay_hold_lines enable row level security;
revoke all on private.spa_pay_hold_lines from public, anon, authenticated;

-- Everything that takes a place in the diary: live appointments, and times held for a payment.
create view private.spa_diary_use as
  select a.id, a.location_id, a.treatment_id, a.therapist_id, a.room_id, a.starts_at, a.ends_at, a.turnover_minutes
  from public.spa_appointments a where a.status in ('booked', 'checked_in')
  union all
  select h.id, h.location_id, h.treatment_id, h.therapist_id, h.room_id, h.starts_at, h.ends_at, h.turnover_minutes
  from private.spa_pay_hold_lines h where h.hold_until > now();
revoke all on private.spa_diary_use from public, anon, authenticated;

create table public.spa_payments (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  location_id uuid not null,
  department_id uuid,
  -- null only when the money came after the time had gone and is being refunded
  booking_id uuid references public.spa_bookings (id) on delete cascade,
  -- a fee or refund belongs to the row the guest agreed to
  parent_id uuid references public.spa_payments (id) on delete cascade,
  kind text not null check (kind in ('guarantee', 'deposit', 'full', 'fee', 'refund')),
  amount_pence integer not null check (amount_pence >= 0),
  state text not null check (state in ('waiting', 'paid', 'saved', 'failed')),
  reason text check (char_length(reason) <= 300),
  failure_code text check (char_length(failure_code) <= 60),
  terms_text text,
  terms_amount_pence integer,
  terms_notice_hours integer,
  agreed_at timestamptz,
  -- when the visit was to start: bringing it forward must not take away the guest's right to cancel
  agreed_starts_at timestamptz,
  card_brand text check (char_length(card_brand) <= 30),
  card_last4 text check (card_last4 ~ '^[0-9]{4}$'),
  card_exp_month integer,
  card_exp_year integer,
  stripe_account text not null,
  stripe_session text unique,
  stripe_payment_intent text,
  stripe_customer text,
  stripe_payment_method text,
  stripe_refund text,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (location_id, organisation_id) references public.locations (id, organisation_id) on delete cascade,
  check ((kind in ('fee', 'refund')) = (parent_id is not null)),
  check (kind in ('fee', 'refund') or (terms_text is not null and terms_amount_pence is not null
         and terms_notice_hours is not null and agreed_at is not null and agreed_starts_at is not null))
);
comment on table public.spa_payments is
  'Card guarantees, payments, fees and refunds for online spa bookings. Written only by functions. Never holds a card number.';
create unique index spa_payments_one_per_booking_idx on public.spa_payments (booking_id) where kind in ('guarantee', 'deposit', 'full');
create unique index spa_payments_one_fee_idx on public.spa_payments (booking_id) where kind = 'fee';
create index spa_payments_booking_idx on public.spa_payments (booking_id);
create index spa_payments_parent_idx on public.spa_payments (parent_id);
create index spa_payments_location_idx on public.spa_payments (location_id, organisation_id);
create index spa_payments_org_idx on public.spa_payments (organisation_id);
create index spa_payments_department_idx on public.spa_payments (department_id);
create index spa_payments_created_by_idx on public.spa_payments (created_by);
create index spa_payments_waiting_idx on public.spa_payments (created_at) where state = 'waiting';

-- the audit log says who, how much and why, and nothing about the card
create trigger spa_payments_audit after insert or update or delete on public.spa_payments
  for each row execute function private.audit_row_change('organisation_id', 'card_brand', 'card_last4', 'card_exp_month',
    'card_exp_year', 'stripe_account', 'stripe_session', 'stripe_payment_intent', 'stripe_customer', 'stripe_payment_method', 'stripe_refund');

create function private.spa_payment_fixed()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (new.organisation_id, new.location_id, new.parent_id, new.kind, new.amount_pence, new.terms_text, new.terms_amount_pence,
      new.terms_notice_hours, new.agreed_at, new.agreed_starts_at, new.stripe_account, new.created_at, new.booking_id)
     is distinct from (old.organisation_id, old.location_id, old.parent_id, old.kind, old.amount_pence, old.terms_text,
      old.terms_amount_pence, old.terms_notice_hours, old.agreed_at, old.agreed_starts_at, old.stripe_account, old.created_at, old.booking_id) then
    raise exception 'What was agreed and paid cannot be changed.' using errcode = '55000';
  end if;
  return new;
end;
$$;
revoke all on function private.spa_payment_fixed() from public, anon, authenticated;
create trigger spa_payments_fixed before update on public.spa_payments
  for each row execute function private.spa_payment_fixed();

alter table public.spa_payments enable row level security;
revoke all on public.spa_payments from anon, authenticated;
grant select (id, organisation_id, location_id, department_id, booking_id, parent_id, kind, amount_pence, state, reason,
  failure_code, terms_text, terms_amount_pence, terms_notice_hours, agreed_at, card_brand, card_last4, card_exp_month,
  card_exp_year, created_by, created_at, updated_at) on public.spa_payments to authenticated;
create policy "Spa booking staff can view payments at their properties"
  on public.spa_payments for select to authenticated
  using (
    coalesce(organisation_id in (select private.rls_module_orgs('spa')), false)
    and (coalesce(organisation_id in (select private.rls_permission_orgs('spa.book')), false)
         or coalesce(organisation_id in (select private.rls_permission_orgs('spa.manage')), false)
         or coalesce(organisation_id in (select private.rls_permission_orgs('spa.charge')), false))
    and coalesce((organisation_id, location_id) in (select x.organisation_id, x.location_id from private.rls_spa_locations() x), false)
  );

-- The slot rule, now with held times. Previous versions: 20261223100020_spa_slot_rule_blocks.sql.
create or replace function private.spa_slot_problem(p_org uuid, p_location uuid, p_except uuid[], p_treatment uuid,
  p_therapist uuid, p_room uuid, p_starts timestamptz, p_ends timestamptz, p_turnover integer, p_places integer)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_until timestamptz := p_ends + make_interval(mins => coalesce(p_turnover, 0));
  v_start_local timestamp := p_starts at time zone 'Europe/London';
  v_end_local timestamp := p_ends at time zone 'Europe/London';
  v_day date := (p_starts at time zone 'Europe/London')::date;
  v_kinds text[];
  v_capacity integer;
  v_room_kind text;
begin
  -- blocked time comes first, so that a booking under a forced block is always a clash, whatever else is wrong with it;
  -- the treatment itself may not overlap a block, its turnover may
  if exists (select 1 from public.spa_blocks x
             where x.location_id = p_location and x.organisation_id = p_org
               and x.ends_at > p_starts and x.starts_at < p_ends
               and (x.room_id = p_room or x.therapist_id = p_therapist)) then
    return 'blocked';
  end if;
  -- closures and opening hours
  if exists (select 1 from public.spa_closures c where c.location_id = p_location and c.organisation_id = p_org
             and c.on_date in (v_day, v_end_local::date)) then
    return 'closed';
  end if;
  if exists (select 1 from public.spa_opening_hours h where h.location_id = p_location and h.organisation_id = p_org)
     and (v_end_local::date <> v_day
          or not exists (select 1 from public.spa_opening_hours h
                         where h.location_id = p_location and h.organisation_id = p_org
                           and h.weekday = extract(isodow from v_day)::integer
                           and h.opens <= v_start_local::time and v_end_local::time <= h.closes)) then
    return 'closed';
  end if;
  -- the room: kind and places
  if p_room is not null then
    select r.capacity, r.kind into v_capacity, v_room_kind from public.spa_rooms r
    where r.id = p_room and r.organisation_id = p_org and r.location_id = p_location;
    select t.room_kinds into v_kinds from public.spa_treatments t where t.id = p_treatment and t.organisation_id = p_org;
    if coalesce(cardinality(v_kinds), 0) > 0 and not (v_room_kind = any (v_kinds)) then
      return 'room_kind';
    end if;
    -- the most guests in the room at any one moment of [p_starts, v_until): the peak is at the window's start
    -- or where another appointment starts inside it
    if coalesce((
         with occ as (
           select b.starts_at as s, b.ends_at + make_interval(mins => b.turnover_minutes) as e
           from private.spa_diary_use b
           where b.location_id = p_location and b.room_id = p_room
             and not (b.id = any (coalesce(p_except, '{}')))
             and b.starts_at < v_until and b.ends_at + make_interval(mins => b.turnover_minutes) > p_starts)
         select max((select count(*) from occ o where o.s <= pt.t and o.e > pt.t))
         from (select p_starts as t union select o.s from occ o where o.s > p_starts) pt), 0)
       + coalesce(p_places, 1) > coalesce(v_capacity, 1) then
      return 'room_full';
    end if;
  end if;
  -- the therapist: other appointments, leave, shifts
  if p_therapist is not null then
    if exists (select 1 from private.spa_diary_use b
               where b.location_id = p_location and b.therapist_id = p_therapist
                 and not (b.id = any (coalesce(p_except, '{}')))
                 and b.starts_at < v_until and b.ends_at + make_interval(mins => b.turnover_minutes) > p_starts) then
      return 'therapist_busy';
    end if;
    if exists (select 1 from public.leave_requests l
               where l.organisation_id = p_org and l.membership_id = p_therapist and l.status = 'approved'
                 and v_day between l.starts_on and l.ends_on) then
      return 'on_leave';
    end if;
    if exists (select 1 from public.shifts s
               where s.organisation_id = p_org and s.membership_id = p_therapist and s.status = 'published'
                 and (s.starts_at at time zone 'Europe/London')::date = v_day)
       and not exists (select 1 from public.shifts s
                       where s.organisation_id = p_org and s.membership_id = p_therapist and s.status = 'published'
                         and s.starts_at <= p_starts and s.ends_at >= p_ends) then
      return 'outside_shift';
    end if;
  end if;
  -- shared equipment
  if p_treatment is not null and exists (
    select 1
    from public.spa_treatment_equipment need
    join public.spa_equipment q on q.id = need.equipment_id
    where need.treatment_id = p_treatment
      and need.units * coalesce(p_places, 1) + coalesce((
            -- the most units in use at any one moment of [p_starts, v_until), as for rooms
            with occ as (
              select b.starts_at as s, b.ends_at + make_interval(mins => b.turnover_minutes) as e, used.units
              from private.spa_diary_use b
              join public.spa_treatment_equipment used on used.treatment_id = b.treatment_id and used.equipment_id = need.equipment_id
              where b.location_id = p_location
                and not (b.id = any (coalesce(p_except, '{}')))
                and b.starts_at < v_until and b.ends_at + make_interval(mins => b.turnover_minutes) > p_starts)
            select max((select coalesce(sum(o.units), 0) from occ o where o.s <= pt.t and o.e > pt.t))
            from (select p_starts as t union select o.s from occ o where o.s > p_starts) pt), 0)
          > q.quantity) then
    return 'equipment_short';
  end if;
  return null;
end;
$$;

create or replace function private.spa_require_slot(p_org uuid, p_location uuid, p_except uuid[], p_treatment uuid,
  p_therapist uuid, p_room uuid, p_starts timestamptz, p_ends timestamptz, p_turnover integer)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_problem text := private.spa_slot_problem(p_org, p_location, p_except, p_treatment, p_therapist, p_room, p_starts,
    p_ends, p_turnover, 1);
  v_held uuid[];
begin
  -- nothing in the diary shows a time held for a guest who is on the payment page, so staff are told
  if v_problem in ('therapist_busy', 'room_full', 'equipment_short') then
    v_held := array(select h.id from private.spa_pay_hold_lines h where h.location_id = p_location and h.hold_until > now()
                    and h.starts_at < p_ends + interval '4 hours' and h.ends_at > p_starts - interval '4 hours');
    if cardinality(v_held) > 0 and private.spa_slot_problem(p_org, p_location, p_except || v_held, p_treatment, p_therapist,
         p_room, p_starts, p_ends, p_turnover, 1) is null then
      raise exception 'An online guest is on the payment page for that time. It is free again by % if they do not finish.',
        (select to_char(max(h.hold_until) at time zone 'Europe/London', 'HH24:MI') from private.spa_pay_hold_lines h
         where h.id = any (v_held)) using errcode = '23P01';
    end if;
  end if;
  case v_problem
    when 'blocked' then
      raise exception 'That time is blocked in the diary.' using errcode = '22023';
    when 'therapist_busy', 'room_full' then
      raise exception 'That clashes with another booking.' using errcode = '23P01';
    when 'equipment_short' then
      raise exception 'Not enough equipment is free then.' using errcode = '23P01';
    when 'closed' then
      raise exception 'The spa is closed then.' using errcode = '22023';
    when 'room_kind' then
      raise exception 'That treatment cannot go in that room.' using errcode = '22023';
    when 'on_leave' then
      raise exception 'They are on leave that day.' using errcode = '22023';
    when 'outside_shift' then
      raise exception 'Outside their shift.' using errcode = '22023';
    else
      null;
  end case;
end;
$$;

create or replace function private.spa_refresh_clash(p_location uuid, p_from timestamptz, p_to timestamptz)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  -- a time held for a payment is not a booking: it never marks one as a clash
  v_held uuid[] := array(select h.id from private.spa_pay_hold_lines h where h.location_id = p_location);
begin
  update public.spa_appointments a
  set clash = v.should, updated_at = now()
  from (
    select x.id,
           x.status in ('booked', 'checked_in') and (
             (x.source = 'manual' and x.therapist_id is null and x.ends_at > now()
              and coalesce((select t.needs_therapist from public.spa_treatments t where t.id = x.treatment_id), true))
             or coalesce(private.spa_slot_problem(x.organisation_id, x.location_id, array[x.id] || v_held, x.treatment_id,
                  x.therapist_id, x.room_id, x.starts_at, x.ends_at, x.turnover_minutes, 1)
                in ('therapist_busy', 'room_full', 'equipment_short', 'blocked'), false)) as should
    from public.spa_appointments x
    where x.location_id = p_location and x.starts_at < p_to + interval '1 hour' and x.ends_at > p_from - interval '1 hour'
  ) v
  where a.id = v.id and a.clash is distinct from v.should;
end;
$$;

-- What a guest is asked for: the spa's choice, or nothing while Stripe cannot take its payments.
create function private.spa_pay_mode(p_location uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case when exists (select 1 from public.spa_pay_accounts a where a.location_id = s.location_id and a.charges_enabled)
              then s.online_pay else 'none' end
  from public.spa_settings s where s.location_id = p_location;
$$;

create function private.spa_pay_pounds(p_pence integer)
returns text
language sql
immutable
set search_path = ''
as $$
  select '£' || to_char(p_pence / 100.0, 'FM999,990.00');
$$;

-- The amounts and the words for a booking of p_total pence. Always rounded down. Stripe takes nothing under 30p, so a
-- booking that small needs no card. agreed_pence is the most the guest agrees to: the fee, or what is paid now.
create function private.spa_pay_quote(p_location uuid, p_total integer, out mode text, out amount_pence integer,
  out agreed_pence integer, out notice_hours integer, out terms text)
returns record
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  s public.spa_settings;
  v_who text;
  v_notice text;
begin
  select * into s from public.spa_settings x where x.location_id = p_location;
  mode := private.spa_pay_mode(p_location);
  notice_hours := s.online_cancel_hours;
  agreed_pence := case mode when 'guarantee' then p_total::bigint * s.online_fee_percent / 100
                            when 'deposit' then p_total::bigint * s.online_deposit_percent / 100
                            when 'full' then p_total end;
  if mode = 'none' or agreed_pence < 30 then
    mode := 'none';
    amount_pence := 0;
    agreed_pence := 0;
    return;
  end if;
  amount_pence := case when mode = 'guarantee' then 0 else agreed_pence end;
  select o.name into v_who from public.organisations o where o.id = s.organisation_id;
  v_notice := notice_hours || case when notice_hours = 1 then ' hour' else ' hours' end;
  if mode = 'guarantee' then
    terms := format('I agree that %s may charge my card up to %s if I %sdo not arrive. Nothing is taken now.', v_who,
      private.spa_pay_pounds(agreed_pence),
      case when notice_hours = 0 then '' else format('cancel with less than %s'' notice or ', v_notice) end);
  else
    terms := format('I agree to pay %s %s now%s. It is refunded in full if I cancel %s. After that, %s decides how much to refund.',
      v_who, private.spa_pay_pounds(agreed_pence),
      case when mode = 'deposit' and agreed_pence < p_total
           then format(' as a deposit, and the other %s at the spa', private.spa_pay_pounds(p_total - agreed_pence)) else '' end,
      case when notice_hours = 0 then 'before my visit starts' else format('at least %s before my visit', v_notice) end, v_who);
  end if;
end;
$$;

create function private.spa_pay_item(p_org uuid, p_location uuid, p_key text, out name text, out minutes integer)
returns record
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select t.name from public.spa_treatments t where p_key = 't:' || t.id),
                  (select p.name from public.spa_packages p where p_key = 'p:' || p.id)),
         sum(t.minutes + case when u.n < cardinality(i.treatment_ids) then private.spa_turnover(p_org, p_location, t.id) else 0 end)::integer
  from private.spa_online_item(p_org, p_location, p_key) i
  cross join lateral unnest(i.treatment_ids) with ordinality u(id, n)
  join public.spa_treatments t on t.id = u.id;
$$;

-- Until when the guest may cancel for nothing: the notice before the visit they agreed to, or before a later one it was
-- moved to, and never past its start. Null when nothing was agreed online.
create function private.spa_pay_free_until(p_booking uuid)
returns timestamptz
language sql
stable
security definer
set search_path = ''
as $$
  select least(greatest(p.agreed_starts_at, v.first_start) - make_interval(hours => p.terms_notice_hours), v.first_start)
  from public.spa_payments p
  cross join lateral (select min(a.starts_at) as first_start from public.spa_appointments a where a.booking_id = p.booking_id) v
  where p.booking_id = p_booking and p.parent_id is null;
$$;
revoke all on function private.spa_pay_free_until(uuid) from public, anon, authenticated;

-- What the guest's link shows before there is a booking. payment_checking: the hold is over, but Stripe has not told us
-- how its page ended, so the guest may have paid.
create function private.spa_pay_hold_view(p_token text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object('spa', l.name, 'phone', s.online_contact_phone, 'policy', s.online_policy_text,
    'accent', s.online_accent, 'theme', s.online_theme, 'demo', o.is_demo, 'slug', s.online_slug, 'ref', null,
    'status', case when h.outcome = 'refunded' then 'payment_refunded' when h.hold_until > now() then 'awaiting_payment'
                   when h.outcome is null and h.stripe_session is not null and h.details is not null then 'payment_checking'
                   else 'payment_ended' end,
    'party', h.party, 'total_pence', h.total_pence,
    'items', jsonb_build_array(jsonb_build_object('name', h.item_name, 'starts_at', h.starts_at, 'minutes', h.minutes)),
    'cancel_by', h.starts_at - make_interval(hours => h.terms_notice_hours), 'can_cancel', false, 'cancelled_by', null,
    'hold_until', h.hold_until,
    'payment', jsonb_build_object('mode', h.mode, 'amount_pence', h.amount_pence, 'terms_amount_pence', h.terms_amount_pence,
      'terms', h.terms_text, 'refund_pence', case when h.outcome = 'refunded' then h.amount_pence else 0 end, 'fee_pence', 0))
  from private.spa_pay_holds h
  join public.locations l on l.id = h.location_id
  join public.organisations o on o.id = h.organisation_id
  left join public.spa_settings s on s.location_id = h.location_id
  where p_token ~ '^[A-Za-z0-9_-]{43}$' and h.token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex')
    and h.booking_id is null and h.starts_at > now();
$$;

revoke all on function private.spa_pay_mode(uuid) from public, anon, authenticated;
revoke all on function private.spa_pay_pounds(integer) from public, anon, authenticated;
revoke all on function private.spa_pay_quote(uuid, integer) from public, anon, authenticated;
revoke all on function private.spa_pay_item(uuid, uuid, text) from public, anon, authenticated;
revoke all on function private.spa_pay_hold_view(text) from public, anon, authenticated;

create function public.spa_public_quote(p_slug text, p_key text, p_party integer)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_org uuid;
  v_loc uuid;
  it record;
  q record;
begin
  select l.organisation_id, l.location_id into v_org, v_loc from private.spa_online_location(p_slug) l;
  if v_loc is null then
    raise exception 'Online booking is not open.' using errcode = 'SP404';
  end if;
  it := private.spa_online_item(v_org, v_loc, p_key);
  if it.treatment_ids is null or p_party is null or p_party not between it.party_min and it.party_max then
    raise exception 'Choose something this spa offers online.' using errcode = '22023';
  end if;
  q := private.spa_pay_quote(v_loc, it.price_pence * p_party);
  return jsonb_build_object('mode', q.mode, 'amount_pence', q.amount_pence, 'agreed_pence', q.agreed_pence, 'terms', q.terms);
end;
$$;
revoke all on function public.spa_public_quote(text, text, integer) from public;
grant execute on function public.spa_public_quote(text, text, integer) to anon, authenticated;

-- As 20261225100010, with the payment asked for.
create or replace function public.spa_public_menu(p_slug text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object('spa', l.name, 'business', o.name, 'phone', s.online_contact_phone, 'policy', s.online_policy_text,
    'privacy_url', s.online_privacy_url, 'accent', s.online_accent, 'theme', s.online_theme, 'days_ahead', s.online_days_ahead,
    'cancel_hours', s.online_cancel_hours, 'request', not s.online_auto_confirm, 'demo', o.is_demo, 'payment', private.spa_pay_mode(s.location_id),
    'items', coalesce((
      select jsonb_agg(jsonb_build_object('key', i.item_key, 'kind', i.kind, 'name', coalesce(t.name, p.name), 'category', t.category,
          'description', coalesce(t.description, p.description), 'inclusions', p.inclusions,
          'treatments', case when i.kind = 'package' then steps.names end,
          'minutes', steps.minutes, 'price_pence', d.price_pence, 'party_min', d.party_min, 'party_max', d.party_max,
          'consultation', steps.consultation)
        order by i.kind desc, t.category nulls last, coalesce(t.name, p.name), i.item_key)
      from private.spa_online_items(s.organisation_id, s.location_id) i
      cross join lateral private.spa_online_item(s.organisation_id, s.location_id, i.item_key) d
      left join public.spa_treatments t on i.kind = 'treatment' and t.id = i.id
      left join public.spa_packages p on i.kind = 'package' and p.id = i.id
      cross join lateral (
        select jsonb_agg(x.name order by u.n) as names, bool_or(x.needs_consultation) as consultation,
               sum(x.minutes + case when u.n < cardinality(d.treatment_ids)
                                    then private.spa_turnover(s.organisation_id, s.location_id, x.id) else 0 end) as minutes
        from unnest(d.treatment_ids) with ordinality u(id, n) join public.spa_treatments x on x.id = u.id) steps
    ), '[]'))
  from private.spa_online_location(p_slug) f
  join public.spa_settings s on s.location_id = f.location_id
  join public.locations l on l.id = f.location_id
  join public.organisations o on o.id = f.organisation_id;
$$;

-- As 20261225100020, with held times.
create or replace function private.spa_online_full(p_location uuid, p_limit integer)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select count(*) filter (where b.status <> 'cancelled' and b.created_at > now() - interval '1 day') >= p_limit
      or count(*) filter (where b.created_at > now() - interval '1 day') >= p_limit * 4
      or count(*) filter (where b.status = 'held' or b.status = 'requested' and exists (
           select 1 from public.spa_appointments a where a.booking_id = b.id and a.starts_at > now())) >= 20
  from (
    select x.id, x.status, x.created_at from public.spa_bookings x where x.location_id = p_location and x.source = 'online'
    union all
    -- times held for a payment count like bookings, and like cancelled ones once they have ended
    select h.id, case when h.hold_until > now() then 'held' else 'cancelled' end, h.created_at
    from private.spa_pay_holds h where h.location_id = p_location and h.booking_id is null) b
  where b.created_at > now() - interval '1 day' or b.status = 'requested';
$$;

-- As 20261225100020, with the agreed terms and the hold.
create or replace function public.spa_public_request(p_slug text, p_payload jsonb, p_challenge text, p_signature text, p_solution text)
returns jsonb
language plpgsql
security definer
set search_path = ''
set lock_timeout = '5s'
as $$
declare
  s public.spa_settings;
  it record;
  v_key text := p_payload ->> 'key';
  v_party integer;
  v_starts timestamptz;
  v_total integer;
  v_name text := btrim(coalesce(p_payload ->> 'name', ''));
  v_email text := lower(btrim(coalesce(p_payload ->> 'email', '')));
  v_phone text := btrim(coalesce(p_payload ->> 'phone', ''));
  v_today date := (now() at time zone 'Europe/London')::date;
  v_lines jsonb;
  v_made jsonb;
  v_status text;
  q record;
  v_hold uuid;
  v_until timestamptz := now() + interval '35 minutes';
  v_token text := translate(encode(extensions.gen_random_bytes(32), 'base64'), '+/=', '-_');
begin
  select x.* into s from public.spa_settings x join private.spa_online_location(p_slug) l on l.location_id = x.location_id;
  if s.location_id is null then
    raise exception 'Online booking is not open.' using errcode = 'SP404';
  end if;
  begin
    v_party := (p_payload ->> 'party')::integer;
    v_starts := (p_payload ->> 'starts_at')::timestamptz;
    v_total := (p_payload ->> 'total_pence')::integer;
  exception when data_exception then
    raise exception 'Choose a treatment, a time and a number of guests.' using errcode = '22023';
  end;
  if v_party is null or v_starts is null or v_total is null then
    raise exception 'Choose a treatment, a time and a number of guests.' using errcode = '22023';
  end if;
  if char_length(v_name) not between 1 and 80 or v_name ~ '[[:cntrl:]]' then
    raise exception 'Give your name (up to 80 characters).' using errcode = '22023';
  end if;
  if char_length(v_email) > 254 or v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'The email address does not look right.' using errcode = '22023';
  end if;
  if v_phone !~ '^[0-9+() ]{5,30}$' or char_length(regexp_replace(v_phone, '\D', '', 'g')) < 7 then
    raise exception 'The phone number does not look right.' using errcode = '22023';
  end if;
  perform private.challenge_spend(p_challenge, p_signature, p_solution, private.access_challenge_bits() + 1);

  -- From here a refusal is an answer, {"error": code}, and not an error: an error would undo the spent form check too,
  -- and one solved check could then be sent again and again.
  begin
    -- counted before the wait as well, so a flood of refused requests does not hold up the diary
    if private.spa_online_full(s.location_id, s.online_daily_limit) then
      raise exception 'The spa cannot take more online bookings just now.' using errcode = 'SP429';
    end if;
    -- one booking at a time for this spa, staff and guests alike
    begin
      perform pg_advisory_xact_lock(hashtextextended('spa_diary:' || s.location_id::text, 0));
    exception when lock_not_available then
      raise exception 'The spa is busy just now.' using errcode = 'SP429';
    end;
    if private.spa_online_full(s.location_id, s.online_daily_limit) then
      raise exception 'The spa cannot take more online bookings just now.' using errcode = 'SP429';
    end if;

    it := private.spa_online_item(s.organisation_id, s.location_id, v_key);
    if it.treatment_ids is null or v_party not between it.party_min and it.party_max then
      raise exception 'Choose something this spa offers online.' using errcode = '22023';
    end if;
    if it.price_pence * v_party <> v_total then
      raise exception 'The price has changed.' using errcode = 'SP409';
    end if;
    -- what the guest agreed to must be what the spa asks for now, to the penny and to the word
    q := private.spa_pay_quote(s.location_id, v_total);
    if q.mode <> 'none' and (p_payload ->> 'agreed_pence' is distinct from q.agreed_pence::text
         or p_payload ->> 'agreed_terms' is distinct from q.terms) then
      raise exception 'The terms have changed.' using errcode = 'SP409';
    end if;
    if v_starts < now() + make_interval(hours => s.online_min_notice_hours)
       or (v_starts at time zone 'Europe/London')::date > v_today + s.online_days_ahead
       or extract(epoch from v_starts)::bigint % 900 <> 0
       or not exists (select 1 from public.spa_opening_hours h where h.location_id = s.location_id) then
      raise exception 'That time has gone.' using errcode = 'SP410';
    end if;
    v_lines := private.spa_online_allot(s.organisation_id, s.location_id, v_key, v_party, v_starts);
    if v_lines is null then
      raise exception 'That time has gone.' using errcode = 'SP410';
    end if;
    -- last, so that a price or time made to fail never tells whether an address has bookings here
    if (select count(*) from public.spa_bookings b where b.location_id = s.location_id and b.source = 'online'
          and b.created_at > now() - interval '1 day' and b.guest_email = v_email)
       + (select count(*) from private.spa_pay_holds h where h.location_id = s.location_id and h.booking_id is null
          and h.guest_email = v_email and h.hold_until > now()) >= 3
       or (select count(*) from private.spa_pay_holds h where h.location_id = s.location_id and h.guest_email = v_email
          and h.created_at > now() - interval '1 day') >= 6 then
      raise exception 'The spa cannot take more online bookings just now.' using errcode = 'SP429';
    end if;

    -- only what is listed here is passed on: anything else in the form is dropped
    v_made := jsonb_build_object('guest_name', v_name, 'guest_email', v_email, 'guest_phone', v_phone, 'payment', 'unpaid',
      'lines', v_lines, 'package_id', case when v_key like 'p:%' then substr(v_key, 3) end);
    if q.mode <> 'none' then
      insert into private.spa_pay_holds (organisation_id, location_id, token_hash, details, guest_email, item_key, item_name,
        party, starts_at, minutes, total_pence, mode, amount_pence, terms_amount_pence, terms_text, terms_notice_hours,
        stripe_account, hold_until)
      select s.organisation_id, s.location_id, encode(extensions.digest(v_token, 'sha256'), 'hex'), v_made, v_email, v_key,
             i.name, v_party, v_starts, i.minutes, v_total, q.mode, q.amount_pence, q.agreed_pence, q.terms, q.notice_hours,
             a.stripe_account, v_until
      from public.spa_pay_accounts a, private.spa_pay_item(s.organisation_id, s.location_id, v_key) i
      where a.location_id = s.location_id
      returning id into v_hold;
      insert into private.spa_pay_hold_lines (hold_id, location_id, treatment_id, therapist_id, room_id, starts_at, ends_at,
        turnover_minutes, hold_until)
      select v_hold, s.location_id, t.id, th.id, (e ->> 'room_id')::uuid, (e ->> 'starts_at')::timestamptz,
             (e ->> 'starts_at')::timestamptz + make_interval(mins => t.minutes),
             private.spa_turnover(s.organisation_id, s.location_id, t.id), v_until
      from jsonb_array_elements(v_lines) e
      join public.spa_treatments t on t.id = (e ->> 'treatment_id')::uuid
      cross join lateral (
        select x::uuid as id from jsonb_array_elements_text(e -> 'therapist_ids') x
        union all select (e ->> 'therapist_id')::uuid where not e ? 'therapist_ids') th;
      delete from private.spa_public_slots c where c.location_id = s.location_id
        and c.on_date = (v_starts at time zone 'Europe/London')::date;
      return jsonb_build_object('status', 'awaiting_payment', 'token', v_token, 'hold_until', v_until);
    end if;
    -- a spa that asks for cards but cannot take them just now looks at each booking itself
    v_status := case when s.online_auto_confirm and (s.online_pay = 'none' or private.spa_pay_mode(s.location_id) <> 'none')
                     then 'confirmed' else 'requested' end;
    v_made := private.spa_book_core(s.organisation_id, s.location_id, v_made, 'online', v_status);
    update public.spa_bookings set cancel_token_hash = encode(extensions.digest(v_token, 'sha256'), 'hex')
    where id = (v_made ->> 'booking_id')::uuid;
    -- the time is no longer free: the next visitor's list is worked out afresh
    delete from private.spa_public_slots c where c.location_id = s.location_id
      and c.on_date = (v_starts at time zone 'Europe/London')::date;
  exception when sqlstate 'SP409' or sqlstate 'SP410' or sqlstate 'SP429' or sqlstate '22023' then
    return jsonb_build_object('error', sqlstate);
  end;
  return jsonb_build_object('ref', v_made ->> 'ref', 'status', v_status, 'token', v_token);
end;
$$;

-- As 20261225100030, with the payment, and the time held before there is a booking.
create or replace function public.spa_public_view(p_token text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
  select jsonb_build_object('spa', l.name, 'phone', s.online_contact_phone, 'policy', s.online_policy_text,
    'accent', s.online_accent, 'theme', s.online_theme, 'demo', o.is_demo, 'ref', b.ref, 'status', b.status,
    'party', b.party_size, 'total_pence', b.total_pence,
    'items', (select jsonb_agg(jsonb_build_object('name', x.name, 'starts_at', x.starts_at, 'minutes', x.minutes) order by x.starts_at, x.name)
              from (select distinct coalesce(t.name, 'Treatment') as name, a.starts_at,
                           (extract(epoch from a.ends_at - a.starts_at) / 60)::integer as minutes
                    from public.spa_appointments a left join public.spa_treatments t on t.id = a.treatment_id
                    where a.booking_id = b.id and (b.status = 'cancelled' or a.status <> 'cancelled')) x),
    'cancel_by', d.cancel_by,
    'can_cancel', b.status in ('requested', 'confirmed') and now() < d.cancel_by
      and not exists (select 1 from public.spa_appointments a where a.booking_id = b.id and a.status not in ('booked', 'cancelled')),
    'cancelled_by', case when b.status = 'cancelled' then case when b.guest_cancelled_at is null then 'spa' else 'guest' end end,
    'payment', case when pay.id is not null then jsonb_build_object('mode', pay.kind, 'amount_pence', pay.amount_pence,
      'terms_amount_pence', pay.terms_amount_pence, 'terms', pay.terms_text,
      'refund_pence', (select coalesce(sum(x.amount_pence), 0) from public.spa_payments x
                       where x.booking_id = b.id and x.kind = 'refund' and x.state in ('waiting', 'paid')),
      'fee_pence', (select coalesce(sum(x.amount_pence), 0) from public.spa_payments x
                    where x.booking_id = b.id and x.kind = 'fee' and x.state = 'paid')) end)
  from private.spa_booking_by_token(p_token) f
  join public.spa_bookings b on b.id = f.booking_id
  join public.locations l on l.id = b.location_id
  join public.organisations o on o.id = b.organisation_id
  left join public.spa_settings s on s.location_id = b.location_id
  left join public.spa_payments pay on pay.booking_id = b.id and pay.kind in ('guarantee', 'deposit', 'full')
  cross join lateral (select coalesce(private.spa_pay_free_until(b.id),
    f.first_start - make_interval(hours => coalesce(s.online_cancel_hours, 24))) as cancel_by) d),
  private.spa_pay_hold_view(p_token));
$$;

create or replace function public.spa_public_cancel(p_token text)
returns void
language plpgsql
security definer
set search_path = ''
set lock_timeout = '5s'
as $$
declare
  v_booking uuid;
  v_location uuid;
  r record;
begin
  select f.booking_id, b.location_id into v_booking, v_location
  from private.spa_booking_by_token(p_token) f join public.spa_bookings b on b.id = f.booking_id;
  if v_booking is null then
    -- a time held for a payment is let go; without its details a payment that still arrives is refunded, never booked
    update private.spa_pay_holds h set hold_until = now(), details = null
    where p_token ~ '^[A-Za-z0-9_-]{43}$' and h.token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex')
      and h.outcome is null and h.hold_until > now()
    returning h.id, h.location_id into v_booking, v_location;
    if v_booking is not null then
      delete from private.spa_pay_hold_lines x where x.hold_id = v_booking;
      delete from private.spa_public_slots c where c.location_id = v_location;
      return;
    end if;
    raise exception 'That booking was not found.' using errcode = 'SP404';
  end if;
  begin
    perform pg_advisory_xact_lock(hashtextextended('spa_diary:' || v_location::text, 0));
  exception when lock_not_available then
    raise exception 'The spa is busy just now.' using errcode = 'SP429';
  end;
  perform 1 from public.spa_bookings b where b.id = v_booking for update;
  -- read after the locks: staff may have checked the guest in or moved the booking
  if not coalesce((public.spa_public_view(p_token) ->> 'can_cancel')::boolean, false) then
    raise exception 'It is too late to cancel online.' using errcode = 'SP409';
  end if;
  update public.spa_bookings set guest_cancelled_at = now(), updated_at = now() where id = v_booking;
  for r in select a.id from public.spa_appointments a where a.booking_id = v_booking and a.status = 'booked'
           order by a.starts_at, a.id loop
    perform private.spa_apply_status(r.id, 'cancelled', null);
  end loop;
end;
$$;

-- As 20261225100050, with held times.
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
  -- a guest who never paid leaves no details after a day; what was agreed is kept 30 days in case a payment arrives late
  delete from private.spa_pay_hold_lines x where x.hold_until < now();
  update private.spa_pay_holds h set details = null, guest_email = null
  where h.created_at < now() - interval '1 day' and (h.details is not null or h.guest_email is not null);
  delete from private.spa_pay_holds h where h.created_at < now() - interval '30 days';
  delete from private.spa_pay_events e where e.received_at < now() - interval '90 days';
  -- a payment that came too late and went back has no booking to be blanked with
  update public.spa_payments p set card_brand = null, card_last4 = null, card_exp_month = null, card_exp_year = null,
    stripe_customer = null, stripe_payment_method = null, updated_at = now()
  where p.booking_id is null and p.created_at < now() - interval '30 days' and (p.card_last4 is not null or p.stripe_customer is not null);
  return n;
end;
$function$;

-- For the spa-pay Edge Function (service role) only ------------------------------------------------------------------

-- The held time behind a guest's link, with what Stripe is asked for. Nothing for an unknown, ended or settled one.
create function public.spa_pay_start_claim(p_token text)
returns table (hold_id uuid, stripe_account text, stripe_session text, mode text, amount_pence integer, item_name text,
  starts_at timestamptz, guest_email text, terms text, expires_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select h.id, h.stripe_account, h.stripe_session, h.mode, h.amount_pence, h.item_name, h.starts_at, h.guest_email,
         h.terms_text, h.hold_until - interval '3 minutes'
  from private.spa_pay_holds h
  join public.spa_pay_accounts a on a.location_id = h.location_id and a.stripe_account = h.stripe_account and a.charges_enabled
  where p_token ~ '^[A-Za-z0-9_-]{43}$' and h.token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex')
    and h.outcome is null and h.hold_until > now() and private.module_enabled(h.organisation_id, 'spa');
$$;

create function public.spa_pay_start_save(p_hold uuid, p_session text)
returns void
language sql
security definer
set search_path = ''
as $$
  update private.spa_pay_holds h set stripe_session = p_session where h.id = p_hold and h.stripe_session is null;
$$;
revoke all on function public.spa_pay_start_claim(text) from public, anon, authenticated;
revoke all on function public.spa_pay_start_save(uuid, text) from public, anon, authenticated;
grant execute on function public.spa_pay_start_claim(text) to service_role;
grant execute on function public.spa_pay_start_save(uuid, text) to service_role;
