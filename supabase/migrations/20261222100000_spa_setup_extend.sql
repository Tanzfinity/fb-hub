-- Taventra Hub · Spa booking Phase 1, Task 1 (1/2): set-up tables and columns.
-- Design: docs/superpowers/specs/2026-12-21-spa-booking-design.md §4.1 and §7.
--  * spa_opening_hours: several rows per weekday allowed (split days). A property with no rows has no hours check.
--  * spa_closures: one-off closed dates (bank holidays, Christmas).
--  * spa_equipment / spa_treatment_equipment: shared items with a quantity, and how many units a treatment uses.
--  * Columns: room capacity; spa default turnover and guest retention; treatment price (pence, VAT included),
--    VAT rate (basis points), category, description, turnover, room kinds, online flag, guests (2 = couples),
--    needs_therapist (false = thermal or day-pass session, one guest per place).
-- Signed-in users have SELECT only (same rule as the v0 set-up tables); writes go through spa_* functions.
-- Tests: supabase/tests/spa_booking_test.sql (P1–P6).

alter table public.spa_rooms
  add column capacity integer not null default 1 check (capacity between 1 and 20);

alter table public.spa_settings
  add column default_turnover_minutes integer not null default 0 check (default_turnover_minutes between 0 and 60),
  add column guest_retention_months integer not null default 24 check (guest_retention_months between 1 and 84);

alter table public.spa_treatments
  add column price_pence integer not null default 0 check (price_pence between 0 and 1000000),
  add column vat_rate_bp integer not null default 2000 check (vat_rate_bp between 0 and 10000),
  add column category text check (category is null or char_length(btrim(category)) between 1 and 40),
  add column description text check (description is null or char_length(description) <= 500),
  add column turnover_minutes integer check (turnover_minutes is null or turnover_minutes between 0 and 60),
  add column room_kinds text[] not null default '{}'
    check (room_kinds <@ array['treatment', 'nail_bar', 'thermal', 'other']::text[]),
  add column online boolean not null default false,
  add column guests integer not null default 1 check (guests between 1 and 2),
  add column needs_therapist boolean not null default true,
  add constraint spa_treatments_couples_need_therapist check (needs_therapist or guests = 1);

create table public.spa_opening_hours (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  location_id uuid not null,
  weekday integer not null check (weekday between 1 and 7),
  opens time not null,
  closes time not null,
  check (closes > opens),
  foreign key (location_id, organisation_id) references public.locations (id, organisation_id) on delete cascade
);
create index spa_opening_hours_location_idx on public.spa_opening_hours (location_id, organisation_id, weekday);
create index spa_opening_hours_org_idx on public.spa_opening_hours (organisation_id);

create table public.spa_closures (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  location_id uuid not null,
  on_date date not null,
  reason text check (reason is null or char_length(btrim(reason)) between 1 and 80),
  unique (location_id, on_date),
  foreign key (location_id, organisation_id) references public.locations (id, organisation_id) on delete cascade
);
create index spa_closures_location_idx on public.spa_closures (location_id, organisation_id);
create index spa_closures_org_idx on public.spa_closures (organisation_id);

create table public.spa_equipment (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  location_id uuid not null,
  name text not null check (char_length(btrim(name)) between 1 and 60),
  quantity integer not null check (quantity between 1 and 50),
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, organisation_id),
  unique (id, location_id),
  foreign key (location_id, organisation_id) references public.locations (id, organisation_id) on delete cascade
);
create unique index spa_equipment_name_key on public.spa_equipment (location_id, lower(btrim(name))) where archived_at is null;
create index spa_equipment_location_idx on public.spa_equipment (location_id, organisation_id);
create index spa_equipment_org_idx on public.spa_equipment (organisation_id);

create table public.spa_treatment_equipment (
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  treatment_id uuid not null references public.spa_treatments (id) on delete cascade,
  equipment_id uuid not null references public.spa_equipment (id) on delete cascade,
  units integer not null check (units between 1 and 5),
  primary key (treatment_id, equipment_id)
);
create index spa_treatment_equipment_equipment_idx on public.spa_treatment_equipment (equipment_id);
create index spa_treatment_equipment_org_idx on public.spa_treatment_equipment (organisation_id);

alter table public.spa_opening_hours enable row level security;
alter table public.spa_closures enable row level security;
alter table public.spa_equipment enable row level security;
alter table public.spa_treatment_equipment enable row level security;
revoke all on public.spa_opening_hours, public.spa_closures, public.spa_equipment, public.spa_treatment_equipment
  from anon, authenticated;
grant select on public.spa_opening_hours, public.spa_closures, public.spa_equipment, public.spa_treatment_equipment
  to authenticated;

do $p$
declare
  t text;
begin
  foreach t in array array['spa_opening_hours', 'spa_closures', 'spa_equipment'] loop
    execute format($f$
      create policy "Spa users can view %1$s at their properties"
        on public.%1$I for select to authenticated
        using (
          coalesce(organisation_id in (select private.rls_module_orgs('spa')), false)
          and (coalesce(organisation_id in (select private.rls_permission_orgs('spa.view')), false)
               or coalesce(organisation_id in (select private.rls_permission_orgs('spa.book')), false)
               or coalesce(organisation_id in (select private.rls_permission_orgs('spa.manage')), false)
               or coalesce(organisation_id in (select private.rls_permission_orgs('spa.consult')), false))
          and (coalesce(organisation_id in (select private.rls_permission_orgs('locations.access_all')), false)
               or coalesce((organisation_id, location_id) in (select a.organisation_id, a.location_id from private.rls_assigned_locations() a), false))
        )$f$, t);
  end loop;
end
$p$;

create policy "Spa users can view which equipment a treatment uses"
  on public.spa_treatment_equipment for select to authenticated
  using (treatment_id in (select x.id from public.spa_treatments x));
