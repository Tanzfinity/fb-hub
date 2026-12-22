-- Spa booking Phase 1, Task 4: gift vouchers (sold in person), strict expiry with a logged manager override.
--  * spa_vouchers: value or treatment voucher, for one property or all (location_id null). purpose single/multi
--    is the VAT flag only (see help), not a usage limit. balance_pence: value left (a treatment voucher holds
--    its treatment's price when issued and goes to 0 when used).
--  * spa_voucher_redemptions: append-only money ledger. Positive = taken, negative = given back.
--  * spa_book_booking redeems via voucher_code (+ voucher_override, spa.manage only, logged).
--  * Cancelling a line gives back its share; cancelling the last live line gives back the rest.
--    A no-show keeps the redemption until spa_restore_voucher (spa.manage).

create table public.spa_vouchers (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  location_id uuid,
  department_id uuid,
  code text not null check (code ~ '^[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{8}$'),
  kind text not null check (kind in ('value', 'treatment')),
  value_pence integer check (value_pence is null or value_pence between 1 and 1000000),
  treatment_id uuid references public.spa_treatments (id),
  purpose text not null default 'multi' check (purpose in ('single', 'multi')),
  issued_at timestamptz not null default now(),
  expires_on date not null,
  buyer_name text check (buyer_name is null or char_length(btrim(buyer_name)) between 1 and 80),
  balance_pence integer not null check (balance_pence >= 0),
  status text not null default 'active' check (status in ('active', 'void', 'used')),
  voided_reason text check (voided_reason is null or char_length(voided_reason) <= 200),
  issued_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now(),
  unique (organisation_id, code),
  unique (id, organisation_id),
  check ((kind = 'value' and value_pence is not null and treatment_id is null)
         or (kind = 'treatment' and treatment_id is not null and value_pence is null)),
  foreign key (location_id, organisation_id) references public.locations (id, organisation_id) on delete cascade,
  foreign key (department_id, organisation_id) references public.departments (id, organisation_id)
    on delete set null (department_id)
);
comment on table public.spa_vouchers is 'Spa gift vouchers sold in person. Buyer name only; no contact details.';
create index spa_vouchers_location_idx on public.spa_vouchers (location_id, organisation_id);
create index spa_vouchers_department_idx on public.spa_vouchers (department_id, organisation_id);
create index spa_vouchers_treatment_idx on public.spa_vouchers (treatment_id);
create index spa_vouchers_issued_by_idx on public.spa_vouchers (issued_by);

create table public.spa_voucher_redemptions (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  voucher_id uuid not null,
  booking_id uuid,
  amount_pence integer not null check (amount_pence <> 0),
  reason text not null check (reason in ('redeem', 'cancel_reversal', 'manager_restore', 'expiry_override')),
  actor_id uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default clock_timestamp(),
  foreign key (voucher_id, organisation_id) references public.spa_vouchers (id, organisation_id) on delete cascade,
  foreign key (booking_id, organisation_id) references public.spa_bookings (id, organisation_id)
    on delete set null (booking_id)
);
comment on table public.spa_voucher_redemptions is 'Append-only voucher ledger: positive taken, negative given back.';
create index spa_voucher_redemptions_voucher_idx on public.spa_voucher_redemptions (voucher_id, organisation_id);
create index spa_voucher_redemptions_booking_idx on public.spa_voucher_redemptions (booking_id, organisation_id);
create index spa_voucher_redemptions_org_idx on public.spa_voucher_redemptions (organisation_id);
create index spa_voucher_redemptions_actor_idx on public.spa_voucher_redemptions (actor_id);

alter table public.spa_bookings
  add constraint spa_bookings_voucher_fk foreign key (voucher_id, organisation_id)
    references public.spa_vouchers (id, organisation_id) on delete set null (voucher_id);
create index spa_bookings_voucher_idx on public.spa_bookings (voucher_id, organisation_id);

-- The ledger is append-only. Cascades from deleting a business or a booking (depth > 1) still work.
create or replace function private.spa_redemptions_append_only()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if pg_trigger_depth() = 1 then
    raise exception 'Voucher history cannot be changed.' using errcode = '55000';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;
revoke all on function private.spa_redemptions_append_only() from public;
create trigger spa_voucher_redemptions_append_only before update or delete on public.spa_voucher_redemptions
  for each row execute function private.spa_redemptions_append_only();

create trigger spa_vouchers_audit after insert or update or delete on public.spa_vouchers
  for each row execute function private.audit_row_change('organisation_id');

alter table public.spa_vouchers enable row level security;
alter table public.spa_voucher_redemptions enable row level security;
revoke all on public.spa_vouchers, public.spa_voucher_redemptions from anon, authenticated;
grant select on public.spa_vouchers, public.spa_voucher_redemptions to authenticated;

create policy "Spa staff can view vouchers for all properties or theirs"
  on public.spa_vouchers for select to authenticated
  using (
    coalesce(organisation_id in (select private.rls_module_orgs('spa')), false)
    and (coalesce(organisation_id in (select private.rls_permission_orgs('spa.book')), false)
         or coalesce(organisation_id in (select private.rls_permission_orgs('spa.manage')), false))
    and (location_id is null
         or ((coalesce(organisation_id in (select private.rls_permission_orgs('locations.access_all')), false)
              or coalesce((organisation_id, location_id) in (select a.organisation_id, a.location_id from private.rls_assigned_locations() a), false))
             and (department_id IS NULL
                  OR COALESCE((organisation_id IN (SELECT private.rls_all_department_orgs())), false)
                  OR COALESCE(((organisation_id, location_id) IN (SELECT a.organisation_id, a.location_id FROM private.rls_department_assignments() a WHERE a.department_id IS NULL)), false)
                  OR COALESCE(((organisation_id, location_id, department_id) IN (SELECT a.organisation_id, a.location_id, a.department_id FROM private.rls_department_assignments() a)), false))))
  );
create policy "Spa staff can view the history of vouchers they can see"
  on public.spa_voucher_redemptions for select to authenticated
  using (voucher_id in (select v.id from public.spa_vouchers v));

-- spa.book (or spa.manage) for an all-properties voucher: anywhere in the business (owner ruling 21/12/2026);
-- a property voucher follows the spa's property and department access.
create or replace function private.spa_voucher_can(p_org uuid, p_location uuid, p_perm text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case when p_location is null
              then p_org is not null and private.module_member(p_org, 'spa') and private.has_permission(p_org, p_perm)
              else coalesce(private.spa_can(p_org, p_location, p_perm), false) end;
$$;
revoke all on function private.spa_voucher_can(uuid, uuid, text) from public;

create or replace function public.spa_issue_voucher(p_org uuid, p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_location uuid := nullif(p_payload ->> 'location_id', '')::uuid;
  v_kind text := coalesce(p_payload ->> 'kind', '');
  v_value integer;
  v_treat uuid := nullif(p_payload ->> 'treatment_id', '')::uuid;
  v_expires date;
  v_buyer text := nullif(btrim(coalesce(p_payload ->> 'buyer_name', '')), '');
  v_purpose text := coalesce(p_payload ->> 'purpose', 'multi');
  v_balance integer;
  v_code text;
  v_chars constant text := '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
  v_id uuid;
  i int;
begin
  if not private.spa_voucher_can(p_org, v_location, 'spa.manage')
     or (v_location is not null and not exists (select 1 from public.locations l
                                                where l.id = v_location and l.organisation_id = p_org)) then
    raise exception 'You cannot issue vouchers here.' using errcode = '42501';
  end if;
  if v_kind not in ('value', 'treatment') or v_purpose not in ('single', 'multi') then
    raise exception 'Choose a value or a treatment voucher.' using errcode = '22023';
  end if;
  begin
    v_expires := (p_payload ->> 'expires_on')::date;
    v_value := (p_payload ->> 'value_pence')::integer;
  exception when others then
    raise exception 'Check the value and expiry date.' using errcode = '22023';
  end;
  if v_expires is null or v_expires < (now() at time zone 'Europe/London')::date then
    raise exception 'Give an expiry date that is not in the past.' using errcode = '22023';
  end if;
  if char_length(coalesce(v_buyer, '')) > 80 then
    raise exception 'The buyer''s name is up to 80 characters.' using errcode = '22023';
  end if;
  if v_kind = 'value' then
    if v_value is null or v_value not between 1 and 1000000 then
      raise exception 'Give the voucher value.' using errcode = '22023';
    end if;
    v_treat := null;
    v_balance := v_value;
  else
    select t.price_pence into v_balance from public.spa_treatments t
    where t.id = v_treat and t.organisation_id = p_org and t.archived_at is null
      and (v_location is null or t.location_id = v_location);
    if v_balance is null then
      raise exception 'Choose a treatment for this voucher.' using errcode = '22023';
    end if;
    v_value := null;
  end if;
  loop
    v_code := '';
    for i in 1..8 loop
      v_code := v_code || substr(v_chars, 1 + floor(random() * char_length(v_chars))::int, 1);
    end loop;
    exit when not exists (select 1 from public.spa_vouchers v where v.organisation_id = p_org and v.code = v_code);
  end loop;
  insert into public.spa_vouchers (organisation_id, location_id, department_id, code, kind, value_pence, treatment_id,
    purpose, expires_on, buyer_name, balance_pence, issued_by)
  values (p_org, v_location,
          (select s.department_id from public.spa_settings s where s.location_id = v_location and s.organisation_id = p_org),
          v_code, v_kind, v_value, v_treat, v_purpose, v_expires, v_buyer, v_balance,
          (select auth.uid()))
  returning id into v_id;
  return jsonb_build_object('id', v_id, 'code', v_code);
end;
$$;
revoke all on function public.spa_issue_voucher(uuid, jsonb) from public, anon;
grant execute on function public.spa_issue_voucher(uuid, jsonb) to authenticated;

create or replace function public.spa_void_voucher(p_org uuid, p_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.spa_vouchers;
begin
  select * into v from public.spa_vouchers x where x.id = p_id and x.organisation_id = p_org for update;
  if v.id is null or not private.spa_voucher_can(p_org, v.location_id, 'spa.manage') then
    raise exception 'You cannot change this voucher.' using errcode = '42501';
  end if;
  if char_length(btrim(coalesce(p_reason, ''))) not between 1 and 200 then
    raise exception 'Give a reason (up to 200 characters).' using errcode = '22023';
  end if;
  if v.status = 'void' then
    return;
  end if;
  update public.spa_vouchers set status = 'void', voided_reason = btrim(p_reason), updated_at = now() where id = p_id;
end;
$$;
revoke all on function public.spa_void_voucher(uuid, uuid, text) from public, anon;
grant execute on function public.spa_void_voucher(uuid, uuid, text) to authenticated;

create or replace function private.spa_voucher_code(p_code text)
returns text
language sql
immutable
set search_path = ''
as $$
  select upper(regexp_replace(coalesce(p_code, ''), '[\s-]', '', 'g'));
$$;
revoke all on function private.spa_voucher_code(text) from public;

create or replace function public.spa_voucher_lookup(p_org uuid, p_code text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v public.spa_vouchers;
begin
  select * into v from public.spa_vouchers x
  where x.organisation_id = p_org and x.code = private.spa_voucher_code(p_code);
  if not private.spa_voucher_can(p_org, coalesce(v.location_id, null), 'spa.book')
     or (v.id is not null and not private.spa_voucher_can(p_org, v.location_id, 'spa.book')) then
    raise exception 'You cannot look vouchers up here.' using errcode = '42501';
  end if;
  if v.id is null then
    raise exception 'That voucher code was not found.' using errcode = 'P0002';
  end if;
  return jsonb_build_object('id', v.id, 'kind', v.kind, 'balance_pence', v.balance_pence, 'expires_on', v.expires_on,
    'status', v.status, 'treatment_id', v.treatment_id, 'location_id', v.location_id);
end;
$$;
revoke all on function public.spa_voucher_lookup(uuid, text) from public, anon;
grant execute on function public.spa_voucher_lookup(uuid, text) to authenticated;

-- Called by spa_book_booking (already under the diary lock and spa.book checked) after the lines are stored.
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
  if v.status = 'used' or v.balance_pence = 0 then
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
    select a.price_pence into v_amount from public.spa_appointments a
    where a.booking_id = p_booking and a.treatment_id = v.treatment_id and a.status <> 'cancelled'
    order by a.starts_at, a.id limit 1;
    if v_amount is null then
      raise exception 'This voucher is for a different treatment.' using errcode = '22023';
    end if;
  end if;
  if coalesce(v_amount, 0) <= 0 then
    raise exception 'There is nothing to pay with this voucher.' using errcode = '22023';
  end if;
  insert into public.spa_voucher_redemptions (organisation_id, voucher_id, booking_id, amount_pence, reason, actor_id)
  values (p_org, v.id, p_booking, v_amount, v_reason, (select auth.uid()));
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

-- Give value back to a voucher from a booking (cancel reversal or manager restore).
create or replace function private.spa_voucher_give_back(p_booking uuid, p_amount integer, p_reason text)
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
  insert into public.spa_voucher_redemptions (organisation_id, voucher_id, booking_id, amount_pence, reason, actor_id)
  values (b.organisation_id, b.voucher_id, p_booking, -p_amount, p_reason, (select auth.uid()));
  update public.spa_vouchers
  set balance_pence = balance_pence + p_amount, status = case when status = 'used' then 'active' else status end,
      updated_at = now()
  where id = b.voucher_id;
end;
$$;
revoke all on function private.spa_voucher_give_back(uuid, integer, text) from public;

-- When a line of a voucher-paid booking is cancelled: its share back, or all that is left once none are live.
create or replace function private.spa_voucher_on_cancel()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_voucher uuid;
  v_net bigint; v_taken bigint; v_all bigint; v_amount bigint;
begin
  select b.voucher_id into v_voucher from public.spa_bookings b where b.id = new.booking_id;
  if v_voucher is null then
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
create trigger spa_appointments_voucher_on_cancel after update of status on public.spa_appointments
  for each row when (new.status = 'cancelled' and old.status is distinct from 'cancelled')
  execute function private.spa_voucher_on_cancel();

create or replace function public.spa_restore_voucher(p_org uuid, p_booking uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  b public.spa_bookings;
  v_net bigint;
begin
  select * into b from public.spa_bookings x where x.id = p_booking and x.organisation_id = p_org;
  if b.id is null or not coalesce(private.spa_can(p_org, b.location_id, 'spa.manage'), false) then
    raise exception 'You cannot restore this voucher.' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('spa_diary:' || b.location_id::text, 0));
  if b.status <> 'no_show' then
    raise exception 'Only a no-show booking can have its voucher value restored.' using errcode = '22023';
  end if;
  select coalesce(sum(r.amount_pence), 0) into v_net from public.spa_voucher_redemptions r
  where r.booking_id = p_booking and r.voucher_id = b.voucher_id;
  if b.voucher_id is null or v_net <= 0 then
    raise exception 'There is no voucher value to restore.' using errcode = '22023';
  end if;
  perform private.spa_voucher_give_back(p_booking, v_net::int, 'manager_restore');
end;
$$;
revoke all on function public.spa_restore_voucher(uuid, uuid) from public, anon;
grant execute on function public.spa_restore_voucher(uuid, uuid) to authenticated;

-- spa_book_booking, as in 20261222100400, plus voucher redemption after the lines are stored.
create or replace function public.spa_book_booking(p_org uuid, p_location uuid, p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_guest text := btrim(coalesce(p_payload ->> 'guest_name', ''));
  v_email text := nullif(lower(btrim(coalesce(p_payload ->> 'guest_email', ''))), '');
  v_phone text := nullif(btrim(coalesce(p_payload ->> 'guest_phone', '')), '');
  v_stay text := nullif(btrim(coalesce(p_payload ->> 'guest_stay_ref', '')), '');
  v_notes text := nullif(btrim(coalesce(p_payload ->> 'notes', '')), '');
  v_payment text := coalesce(p_payload ->> 'payment', 'unpaid');
  v_source text := coalesce(p_payload ->> 'source', 'desk');
  v_package uuid := nullif(p_payload ->> 'package_id', '')::uuid;
  v_lines jsonb := p_payload -> 'lines';
  v_count int;
  v_booking uuid;
  v_ref text;
  v_party int;
  v_pkg_price integer; v_pkg_vat integer; v_pkg_items uuid[];
  v_list_total bigint := 0; v_alloc bigint := 0;
  l jsonb; i int := 0;
  v_treat uuid; v_room uuid; v_starts timestamptz; v_ends timestamptz; v_minutes int; v_guests int;
  v_therapists uuid[]; v_th uuid; v_price integer; v_vat integer; v_list integer; v_label text;
  v_msg text; v_state text;
  v_code text := nullif(btrim(coalesce(p_payload ->> 'voucher_code', '')), '');
  v_override boolean := coalesce((p_payload ->> 'voucher_override')::boolean, false);
begin
  if not coalesce(private.spa_can(p_org, p_location, 'spa.book'), false) then
    raise exception 'You cannot book at this spa.' using errcode = '42501';
  end if;
  if char_length(v_guest) not between 1 and 80 then
    raise exception 'Give the guest''s name (up to 80 characters).' using errcode = '22023';
  end if;
  if v_email is not null and (char_length(v_email) > 254 or v_email !~ '^[^@\s]+@[^@\s]+$') then
    raise exception 'The email address does not look right.' using errcode = '22023';
  end if;
  if v_phone is not null and char_length(v_phone) not between 5 and 30 then
    raise exception 'The phone number does not look right.' using errcode = '22023';
  end if;
  if char_length(coalesce(v_stay, '')) > 20 then
    raise exception 'The room number or stay reference is up to 20 characters.' using errcode = '22023';
  end if;
  if char_length(coalesce(v_notes, '')) > 500 then
    raise exception 'Notes are up to 500 characters.' using errcode = '22023';
  end if;
  if v_payment not in ('unpaid', 'desk', 'room_charge') then
    raise exception 'Choose how the guest will pay.' using errcode = '22023';
  end if;
  if v_payment = 'room_charge' and v_stay is null then
    raise exception 'Give the room number or stay reference to charge the room.' using errcode = '22023';
  end if;
  if v_source not in ('desk', 'phone') then
    raise exception 'That booking source is not allowed here.' using errcode = '22023';
  end if;
  if jsonb_typeof(v_lines) is distinct from 'array' or jsonb_array_length(v_lines) not between 1 and 20 then
    raise exception 'A booking has 1 to 20 treatments.' using errcode = '22023';
  end if;
  v_count := jsonb_array_length(v_lines);

  -- Package: each guest's treatments must be the package's; the package price is shared pro rata.
  if v_package is not null then
    select p.price_pence, p.vat_rate_bp into v_pkg_price, v_pkg_vat from public.spa_packages p
    where p.id = v_package and p.organisation_id = p_org and p.location_id = p_location and p.archived_at is null;
    if v_pkg_price is null then
      raise exception 'Choose a package at this property.' using errcode = '22023';
    end if;
    select array_agg(x.treatment_id order by x.treatment_id) into v_pkg_items
    from public.spa_package_items x where x.package_id = v_package;
    if exists (select 1 from (
                 select coalesce(btrim(e ->> 'guest_label'), '') g,
                        array_agg((e ->> 'treatment_id')::uuid order by (e ->> 'treatment_id')::uuid) t
                 from jsonb_array_elements(v_lines) e group by 1) s
               where s.t is distinct from v_pkg_items) then
      raise exception 'Each guest''s treatments must match the package.' using errcode = '22023';
    end if;
    select coalesce(sum(t.price_pence), 0) into v_list_total
    from jsonb_array_elements(v_lines) e join public.spa_treatments t on t.id = (e ->> 'treatment_id')::uuid;
  end if;

  select greatest(count(distinct coalesce(btrim(e ->> 'guest_label'), '')),
                  coalesce(max(t.guests), 1))
  into v_party
  from jsonb_array_elements(v_lines) e left join public.spa_treatments t on t.id = (e ->> 'treatment_id')::uuid;

  perform pg_advisory_xact_lock(hashtextextended('spa_diary:' || p_location::text, 0));
  v_ref := private.spa_new_ref(p_org);
  insert into public.spa_bookings (organisation_id, location_id, department_id, ref, source, guest_name, guest_email,
    guest_phone, guest_stay_ref, party_size, package_id, notes, payment, created_by)
  values (p_org, p_location,
          (select s.department_id from public.spa_settings s where s.location_id = p_location and s.organisation_id = p_org),
          v_ref, v_source, v_guest, v_email, v_phone, v_stay, least(v_party, 20), v_package, v_notes, v_payment,
          (select auth.uid()))
  returning id into v_booking;

  for l in select e from jsonb_array_elements(v_lines) e loop
    i := i + 1;
    begin
      v_treat := nullif(l ->> 'treatment_id', '')::uuid;
      v_room := nullif(l ->> 'room_id', '')::uuid;
      v_starts := nullif(l ->> 'starts_at', '')::timestamptz;
      v_label := nullif(btrim(coalesce(l ->> 'guest_label', '')), '');
      if char_length(coalesce(v_label, '')) > 40 then
        raise exception 'The guest label is up to 40 characters.' using errcode = '22023';
      end if;
      select t.guests, t.price_pence, t.vat_rate_bp into v_guests, v_list, v_vat
      from public.spa_treatments t where t.id = v_treat and t.organisation_id = p_org and t.location_id = p_location;
      v_guests := coalesce(v_guests, 1);
      if v_guests = 2 then
        if jsonb_typeof(l -> 'therapist_ids') is distinct from 'array' then
          v_therapists := array[nullif(l ->> 'therapist_id', '')::uuid, null];
        else
          select array_agg(nullif(x, '')::uuid order by o) into v_therapists
          from jsonb_array_elements_text(l -> 'therapist_ids') with ordinality e(x, o);
        end if;
        if coalesce(array_length(v_therapists, 1), 0) <> 2 or v_therapists[1] is null or v_therapists[2] is null
           or v_therapists[1] = v_therapists[2] then
          raise exception 'This treatment is for two guests: choose two therapists.' using errcode = '22023';
        end if;
      else
        v_therapists := array[nullif(l ->> 'therapist_id', '')::uuid];
      end if;
      foreach v_th in array v_therapists loop
        v_minutes := private.spa_check_booking_parts(p_org, p_location, v_treat, v_th, v_room);
      end loop;
      if v_starts is null then
        raise exception 'Choose a start time.' using errcode = '22023';
      end if;
      if (select r.capacity from public.spa_rooms r where r.id = v_room) < v_guests then
        raise exception 'This treatment is for two guests: choose a room for two.' using errcode = '22023';
      end if;
      v_ends := v_starts + make_interval(mins => v_minutes);
      if v_package is not null then
        if i = v_count then
          v_price := v_pkg_price - v_alloc;
        elsif v_list_total > 0 then
          v_price := floor(v_pkg_price::numeric * coalesce(v_list, 0) / v_list_total);
        else
          v_price := floor(v_pkg_price::numeric / v_count);
        end if;
        v_alloc := v_alloc + v_price;
        v_vat := v_pkg_vat;
      else
        v_price := v_list;
      end if;
      -- Couples: two rows, one per therapist, each at the per-person price; the second is checked with the first
      -- already in the room.
      foreach v_th in array v_therapists loop
        perform private.spa_require_slot(p_org, p_location, '{}', v_treat, v_th, v_room, v_starts, v_ends,
          private.spa_turnover(p_org, p_location, v_treat));
        perform private.spa_store_line(p_org, p_location, v_booking,
          case when v_guests = 2 and v_th = v_therapists[2] then coalesce(v_label, v_guest) || ' (2)' else v_label end,
          v_treat, v_th, v_room, v_starts, v_ends, v_guest, v_stay,
          case when v_package is not null and v_guests = 2 and v_th = v_therapists[2] then 0 else v_price end,
          v_vat);
      end loop;
    exception when others then
      get stacked diagnostics v_msg = message_text, v_state = returned_sqlstate;
      if v_count > 1 then
        v_msg := 'Line ' || i || ': ' || v_msg;
      end if;
      raise exception using message = v_msg, errcode = v_state;
    end;
  end loop;

  if v_code is not null then
    perform private.spa_redeem_voucher(p_org, p_location, v_booking, v_code, v_override);
  end if;
  return jsonb_build_object('booking_id', v_booking, 'ref', v_ref);
end;
$$;
revoke all on function public.spa_book_booking(uuid, uuid, jsonb) from public, anon;
grant execute on function public.spa_book_booking(uuid, uuid, jsonb) to authenticated;
