-- Spa booking Phase 1, Task 3: one booking header over its diary lines; packages; price snapshots.
--  * spa_packages / spa_package_items: set-up (spa.manage writes through spa_save_package).
--  * spa_bookings: the guest's booking. Every diary row belongs to one (booking_id is filled on insert
--    when the caller gives none, so older code paths and imports keep working).
--  * spa_appointments gains booking_id, guest_label and a price/VAT snapshot taken from the treatment
--    when the row is written; a later price change never alters a booked price.
--  * The header's status, total and VAT follow its lines (trigger).

create table public.spa_packages (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  location_id uuid not null,
  name text not null check (char_length(btrim(name)) between 1 and 80),
  description text check (description is null or char_length(description) <= 500),
  inclusions text check (inclusions is null or char_length(inclusions) <= 500),
  price_pence integer not null check (price_pence between 0 and 10000000),
  vat_rate_bp integer not null default 2000 check (vat_rate_bp between 0 and 10000),
  online boolean not null default false,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, organisation_id),
  unique (id, location_id),
  foreign key (location_id, organisation_id) references public.locations (id, organisation_id) on delete cascade
);
create index spa_packages_location_idx on public.spa_packages (location_id, organisation_id);
create index spa_packages_org_idx on public.spa_packages (organisation_id);

create table public.spa_package_items (
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  package_id uuid not null,
  treatment_id uuid not null references public.spa_treatments (id) on delete cascade,
  sort smallint not null default 0 check (sort between 0 and 20),
  primary key (package_id, sort),
  foreign key (package_id, organisation_id) references public.spa_packages (id, organisation_id) on delete cascade
);
create index spa_package_items_package_idx on public.spa_package_items (package_id, organisation_id);
create index spa_package_items_org_idx on public.spa_package_items (organisation_id);
create index spa_package_items_treatment_idx on public.spa_package_items (treatment_id);

create table public.spa_bookings (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  location_id uuid not null,
  department_id uuid,
  ref text not null check (ref ~ '^SPA-[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{5}$'),
  status text not null default 'confirmed'
    check (status in ('requested', 'confirmed', 'cancelled', 'completed', 'no_show')),
  source text not null default 'desk' check (source in ('desk', 'phone', 'online', 'import')),
  guest_name text check (guest_name is null or char_length(btrim(guest_name)) between 1 and 80),
  guest_email text check (guest_email is null or (char_length(guest_email) <= 254 and guest_email ~ '^[^@\s]+@[^@\s]+$')),
  guest_phone text check (guest_phone is null or char_length(guest_phone) between 5 and 30),
  guest_stay_ref text check (guest_stay_ref is null or char_length(btrim(guest_stay_ref)) between 1 and 20),
  party_size smallint not null default 1 check (party_size between 1 and 20),
  package_id uuid,
  notes text check (notes is null or char_length(notes) <= 500),
  payment text not null default 'unpaid' check (payment in ('unpaid', 'desk', 'room_charge', 'voucher', 'mixed')),
  total_pence integer not null default 0 check (total_pence >= 0),
  vat_pence integer not null default 0 check (vat_pence >= 0),
  voucher_id uuid,
  posted_to_room_at timestamptz,
  cancel_token_hash text,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organisation_id, ref),
  unique (id, organisation_id),
  check (payment <> 'room_charge' or guest_stay_ref is not null),
  foreign key (location_id, organisation_id) references public.locations (id, organisation_id) on delete cascade,
  foreign key (department_id, organisation_id) references public.departments (id, organisation_id)
    on delete set null (department_id),
  foreign key (package_id, location_id) references public.spa_packages (id, location_id)
);
comment on table public.spa_bookings is
  'A spa booking: the guest and how they pay, over one or more diary lines. Health answers are never stored here.';
create index spa_bookings_location_idx on public.spa_bookings (location_id, organisation_id, created_at);
create index spa_bookings_department_idx on public.spa_bookings (department_id, organisation_id);
create index spa_bookings_created_by_idx on public.spa_bookings (created_by);
create index spa_bookings_package_idx on public.spa_bookings (package_id, location_id);

alter table public.spa_appointments
  add column booking_id uuid,
  add column guest_label text check (guest_label is null or char_length(btrim(guest_label)) between 1 and 40),
  add column price_pence integer check (price_pence is null or price_pence between 0 and 10000000),
  add column vat_rate_bp integer check (vat_rate_bp is null or vat_rate_bp between 0 and 10000),
  add constraint spa_appointments_booking_fk foreign key (booking_id, organisation_id)
    references public.spa_bookings (id, organisation_id) on delete cascade;
create index spa_appointments_booking_idx on public.spa_appointments (booking_id, organisation_id);

-- A fresh booking reference ('SPA-' and five characters with no 0/O, 1/I/L).
create or replace function private.spa_new_ref(p_org uuid)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_chars constant text := '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
  v_ref text;
  i int;
begin
  loop
    v_ref := 'SPA-';
    for i in 1..5 loop
      v_ref := v_ref || substr(v_chars, 1 + floor(random() * char_length(v_chars))::int, 1);
    end loop;
    exit when not exists (select 1 from public.spa_bookings b where b.organisation_id = p_org and b.ref = v_ref);
  end loop;
  return v_ref;
end;
$$;
revoke all on function private.spa_new_ref(uuid) from public;

-- Before a diary row is written: snapshot the treatment's price and VAT rate, and give it a booking
-- header when the caller did not (spa_book, imports, older paths).
create or replace function private.spa_appointment_before_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.treatment_id is not null and new.price_pence is null then
    select t.price_pence, t.vat_rate_bp into new.price_pence, new.vat_rate_bp
    from public.spa_treatments t where t.id = new.treatment_id;
  end if;
  if new.booking_id is null then
    insert into public.spa_bookings (organisation_id, location_id, department_id, ref, source, guest_name,
      guest_stay_ref, created_by)
    values (new.organisation_id, new.location_id, new.department_id, private.spa_new_ref(new.organisation_id),
            case when new.source = 'integration' then 'import' else 'desk' end,
            new.guest_name, new.guest_stay_ref, new.created_by)
    returning id into new.booking_id;
  end if;
  return new;
end;
$$;
revoke all on function private.spa_appointment_before_insert() from public;
create trigger spa_appointments_before_insert before insert on public.spa_appointments
  for each row execute function private.spa_appointment_before_insert();

-- The header follows its lines: all cancelled -> cancelled; any live -> confirmed (or still requested);
-- otherwise any completed -> completed, else no_show. Total and VAT are over lines not cancelled.
create or replace function private.spa_refresh_booking(p_booking uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_live int; v_done int; v_lines int; v_cancelled int; v_total bigint; v_vat bigint;
begin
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

create or replace function private.spa_appointment_after_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op in ('UPDATE', 'DELETE') and old.booking_id is not null then
    perform private.spa_refresh_booking(old.booking_id);
  end if;
  if tg_op in ('INSERT', 'UPDATE') and new.booking_id is not null
     and (tg_op = 'INSERT' or new.booking_id is distinct from old.booking_id) then
    perform private.spa_refresh_booking(new.booking_id);
  end if;
  return null;
end;
$$;
revoke all on function private.spa_appointment_after_change() from public;
create trigger spa_appointments_after_insert after insert on public.spa_appointments
  for each row execute function private.spa_appointment_after_change();
create trigger spa_appointments_after_update after update of status, price_pence, vat_rate_bp, booking_id
  on public.spa_appointments
  for each row execute function private.spa_appointment_after_change();
create trigger spa_appointments_after_delete after delete on public.spa_appointments
  for each row execute function private.spa_appointment_after_change();

-- Backfill: one header per existing diary row, with the treatment's current price as its snapshot.
do $$
declare
  r record;
  v_id uuid;
begin
  for r in select a.* from public.spa_appointments a where a.booking_id is null order by a.created_at, a.id loop
    insert into public.spa_bookings (organisation_id, location_id, department_id, ref, source, guest_name,
      guest_stay_ref, created_by, created_at)
    values (r.organisation_id, r.location_id, r.department_id, private.spa_new_ref(r.organisation_id),
            case when r.source = 'integration' then 'import' else 'desk' end,
            r.guest_name, r.guest_stay_ref, r.created_by, r.created_at)
    returning id into v_id;
    update public.spa_appointments a
    set booking_id = v_id,
        price_pence = coalesce(a.price_pence, (select t.price_pence from public.spa_treatments t where t.id = a.treatment_id)),
        vat_rate_bp = coalesce(a.vat_rate_bp, (select t.vat_rate_bp from public.spa_treatments t where t.id = a.treatment_id))
    where a.id = r.id;
  end loop;
end
$$;
alter table public.spa_appointments alter column booking_id set not null;

create trigger spa_packages_audit after insert or update or delete on public.spa_packages
  for each row execute function private.audit_row_change('organisation_id');
create trigger spa_bookings_audit after insert or update or delete on public.spa_bookings
  for each row execute function private.audit_row_change('organisation_id');

alter table public.spa_packages enable row level security;
alter table public.spa_package_items enable row level security;
alter table public.spa_bookings enable row level security;
revoke all on public.spa_packages, public.spa_package_items, public.spa_bookings from anon, authenticated;
grant select on public.spa_packages, public.spa_package_items, public.spa_bookings to authenticated;

create policy "Spa users can view spa_packages at their properties"
  on public.spa_packages for select to authenticated
  using (
    coalesce(organisation_id in (select private.rls_module_orgs('spa')), false)
    and (coalesce(organisation_id in (select private.rls_permission_orgs('spa.view')), false)
         or coalesce(organisation_id in (select private.rls_permission_orgs('spa.book')), false)
         or coalesce(organisation_id in (select private.rls_permission_orgs('spa.manage')), false)
         or coalesce(organisation_id in (select private.rls_permission_orgs('spa.consult')), false))
    and (coalesce(organisation_id in (select private.rls_permission_orgs('locations.access_all')), false)
         or coalesce((organisation_id, location_id) in (select a.organisation_id, a.location_id from private.rls_assigned_locations() a), false))
  );
create policy "Spa users can view what a package includes"
  on public.spa_package_items for select to authenticated
  using (package_id in (select p.id from public.spa_packages p));

create policy "Spa users can view bookings at their properties and departments"
  on public.spa_bookings for select to authenticated
  using (
    coalesce(organisation_id in (select private.rls_module_orgs('spa')), false)
    and (coalesce(organisation_id in (select private.rls_permission_orgs('spa.view')), false)
         or coalesce(organisation_id in (select private.rls_permission_orgs('spa.book')), false)
         or coalesce(organisation_id in (select private.rls_permission_orgs('spa.manage')), false)
         or coalesce(organisation_id in (select private.rls_permission_orgs('spa.consult')), false))
    and (coalesce(organisation_id in (select private.rls_permission_orgs('locations.access_all')), false)
         or coalesce((organisation_id, location_id) in (select a.organisation_id, a.location_id from private.rls_assigned_locations() a), false))
    and (department_id IS NULL
         OR COALESCE((organisation_id IN (SELECT private.rls_all_department_orgs())), false)
         OR COALESCE(((organisation_id, location_id) IN (SELECT a.organisation_id, a.location_id FROM private.rls_department_assignments() a WHERE a.department_id IS NULL)), false)
         OR COALESCE(((organisation_id, location_id, department_id) IN (SELECT a.organisation_id, a.location_id, a.department_id FROM private.rls_department_assignments() a)), false)
         OR (location_id IS NULL AND (COALESCE((organisation_id IN (SELECT a.organisation_id FROM private.rls_department_assignments() a WHERE a.department_id IS NULL)), false)
             OR COALESCE(((organisation_id, department_id) IN (SELECT a.organisation_id, a.department_id FROM private.rls_department_assignments() a)), false))))
  );
