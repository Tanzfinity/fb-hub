-- Taventra Hub · Rota R5 · Planning calendar for each property: opening hours,
-- time bands (Breakfast, Lunch …), weekly labour budgets, a demand forecast
-- typed in by the manager, events and blackout dates, comments on days, and
-- locking a week so nobody changes it.
--
-- Who sees what: opening hours, time bands, events and blackout dates are
-- not personal and are shown to everyone at the property who uses the rota
-- (staff need to know blackout dates before asking for leave). Budgets,
-- forecasts, comments and locks are for rota managers at that property.
-- Nothing here is calculated from or sent to any outside service.

-- The properties where the signed-in person plans the rota (set-based, for RLS).
create or replace function private.rota_managed_locations()
returns table (organisation_id uuid, location_id uuid)
language sql stable security definer set search_path = '' as $$
  select l.organisation_id, l.id
  from public.locations l
  where l.organisation_id in (select private.rls_module_orgs('rota'))
    and l.organisation_id in (select private.rls_permission_orgs('rota.manage'))
    and (l.organisation_id in (select private.rls_permission_orgs('locations.access_all'))
         or (l.organisation_id, l.id) in (select a.organisation_id, a.location_id from private.rls_assigned_locations() a));
$$;
revoke all on function private.rota_managed_locations() from public, anon;
grant execute on function private.rota_managed_locations() to authenticated;

-- Opening hours: one row per weekday (1 = Monday); no row means not set.
create table public.rota_opening_hours (
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  location_id uuid not null,
  weekday smallint not null check (weekday between 1 and 7),
  closed boolean not null default false,
  opens_at time,
  closes_at time,
  primary key (location_id, weekday),
  foreign key (location_id, organisation_id) references public.locations (id, organisation_id) on delete cascade,
  check (closed or (opens_at is not null and closes_at is not null))
);
create index rota_opening_hours_org_idx on public.rota_opening_hours (organisation_id);

-- Time bands: named parts of the day used to count who is on.
create table public.rota_time_bands (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  location_id uuid not null,
  name text not null check (char_length(btrim(name)) between 1 and 40),
  starts_at time not null,
  ends_at time not null,
  sort_order smallint not null default 0,
  created_at timestamptz not null default now(),
  foreign key (location_id, organisation_id) references public.locations (id, organisation_id) on delete cascade,
  check (starts_at <> ends_at)
);
create index rota_time_bands_loc_idx on public.rota_time_bands (organisation_id, location_id);

-- Weekly labour budget: hours and, optionally, money (pence).
create table public.rota_budgets (
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  location_id uuid not null,
  week_start date not null check (extract(isodow from week_start) = 1),
  hours_budget numeric(7, 2) check (hours_budget is null or hours_budget >= 0),
  cost_budget_pence bigint check (cost_budget_pence is null or cost_budget_pence >= 0),
  updated_by uuid default auth.uid() references auth.users (id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (location_id, week_start),
  foreign key (location_id, organisation_id) references public.locations (id, organisation_id) on delete cascade
);
create index rota_budgets_org_idx on public.rota_budgets (organisation_id);
create index rota_budgets_updated_by_idx on public.rota_budgets (updated_by);

-- Demand forecast typed in by the manager: expected covers and sales per day.
create table public.rota_forecasts (
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  location_id uuid not null,
  day date not null,
  covers integer check (covers is null or covers between 0 and 100000),
  sales_pence bigint check (sales_pence is null or sales_pence >= 0),
  note text check (note is null or char_length(note) <= 200),
  updated_by uuid default auth.uid() references auth.users (id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (location_id, day),
  foreign key (location_id, organisation_id) references public.locations (id, organisation_id) on delete cascade
);
create index rota_forecasts_org_idx on public.rota_forecasts (organisation_id);
create index rota_forecasts_updated_by_idx on public.rota_forecasts (updated_by);

-- How many covers one hour of staff time serves, for the suggested hours.
alter table public.rota_settings
  add column covers_per_labour_hour numeric(6, 2)
  check (covers_per_labour_hour is null or covers_per_labour_hour > 0);
grant insert (covers_per_labour_hour), update (covers_per_labour_hour) on public.rota_settings to authenticated;

-- Events (busy days) and blackout dates (no leave).
create table public.rota_events (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  location_id uuid not null,
  kind text not null check (kind in ('event', 'blackout')),
  name text not null check (char_length(btrim(name)) between 1 and 80),
  starts_on date not null,
  ends_on date not null,
  note text check (note is null or char_length(note) <= 300),
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  foreign key (location_id, organisation_id) references public.locations (id, organisation_id) on delete cascade,
  check (ends_on >= starts_on and ends_on - starts_on <= 366)
);
create index rota_events_loc_idx on public.rota_events (organisation_id, location_id, starts_on);
create index rota_events_created_by_idx on public.rota_events (created_by);

-- Comments on a day (optionally about one person). Kept as written.
create table public.rota_comments (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  location_id uuid not null,
  day date not null,
  membership_id uuid,
  body text not null check (char_length(btrim(body)) between 1 and 500),
  author_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  foreign key (location_id, organisation_id) references public.locations (id, organisation_id) on delete cascade,
  foreign key (membership_id, organisation_id) references public.memberships (id, organisation_id) on delete cascade
);
create index rota_comments_loc_idx on public.rota_comments (organisation_id, location_id, day);
create index rota_comments_author_idx on public.rota_comments (author_id);
create index rota_comments_member_idx on public.rota_comments (membership_id);

-- Locked weeks: no shift in the week can be added, changed or removed.
create table public.rota_week_locks (
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  location_id uuid not null,
  week_start date not null check (extract(isodow from week_start) = 1),
  locked_by uuid default auth.uid() references auth.users (id) on delete set null,
  locked_at timestamptz not null default now(),
  primary key (location_id, week_start),
  foreign key (location_id, organisation_id) references public.locations (id, organisation_id) on delete cascade
);
create index rota_week_locks_org_idx on public.rota_week_locks (organisation_id);
create index rota_week_locks_locked_by_idx on public.rota_week_locks (locked_by);

-- Grants -------------------------------------------------------------------------
alter table public.rota_opening_hours enable row level security;
alter table public.rota_time_bands enable row level security;
alter table public.rota_budgets enable row level security;
alter table public.rota_forecasts enable row level security;
alter table public.rota_events enable row level security;
alter table public.rota_comments enable row level security;
alter table public.rota_week_locks enable row level security;
revoke all on public.rota_opening_hours, public.rota_time_bands, public.rota_budgets, public.rota_forecasts,
  public.rota_events, public.rota_comments, public.rota_week_locks from public, anon, authenticated;
grant select, delete on public.rota_opening_hours, public.rota_time_bands, public.rota_budgets,
  public.rota_forecasts, public.rota_events, public.rota_comments, public.rota_week_locks to authenticated;
grant insert (organisation_id, location_id, weekday, closed, opens_at, closes_at),
  update (closed, opens_at, closes_at) on public.rota_opening_hours to authenticated;
grant insert (organisation_id, location_id, name, starts_at, ends_at, sort_order),
  update (name, starts_at, ends_at, sort_order) on public.rota_time_bands to authenticated;
grant insert (organisation_id, location_id, week_start, hours_budget, cost_budget_pence),
  update (hours_budget, cost_budget_pence, updated_by, updated_at) on public.rota_budgets to authenticated;
grant insert (organisation_id, location_id, day, covers, sales_pence, note),
  update (covers, sales_pence, note, updated_by, updated_at) on public.rota_forecasts to authenticated;
grant insert (organisation_id, location_id, kind, name, starts_on, ends_on, note),
  update (kind, name, starts_on, ends_on, note) on public.rota_events to authenticated;
grant insert (organisation_id, location_id, day, membership_id, body) on public.rota_comments to authenticated;
grant insert (organisation_id, location_id, week_start) on public.rota_week_locks to authenticated;

-- Policies -----------------------------------------------------------------------
-- Visible to everyone at the property: opening hours, time bands, events.
create policy "People at the property see opening hours"
  on public.rota_opening_hours for select to authenticated
  using (
    coalesce(organisation_id in (select private.rls_module_orgs('rota')), false)
    and (coalesce(organisation_id in (select private.rls_permission_orgs('locations.access_all')), false)
         or coalesce((organisation_id, location_id) in (select a.organisation_id, a.location_id from private.rls_assigned_locations() a), false))
  );
create policy "People at the property see time bands"
  on public.rota_time_bands for select to authenticated
  using (
    coalesce(organisation_id in (select private.rls_module_orgs('rota')), false)
    and (coalesce(organisation_id in (select private.rls_permission_orgs('locations.access_all')), false)
         or coalesce((organisation_id, location_id) in (select a.organisation_id, a.location_id from private.rls_assigned_locations() a), false))
  );
create policy "People at the property see events and blackout dates"
  on public.rota_events for select to authenticated
  using (
    coalesce(organisation_id in (select private.rls_module_orgs('rota')), false)
    and (coalesce(organisation_id in (select private.rls_permission_orgs('locations.access_all')), false)
         or coalesce((organisation_id, location_id) in (select a.organisation_id, a.location_id from private.rls_assigned_locations() a), false))
  );

-- Managers only: budgets, forecasts, comments, locks (read).
create policy "Rota managers see budgets" on public.rota_budgets for select to authenticated
  using (coalesce((organisation_id, location_id) in (select o, l from private.rota_managed_locations() x(o, l)), false));
create policy "Rota managers see forecasts" on public.rota_forecasts for select to authenticated
  using (coalesce((organisation_id, location_id) in (select o, l from private.rota_managed_locations() x(o, l)), false));
create policy "Rota managers see comments" on public.rota_comments for select to authenticated
  using (coalesce((organisation_id, location_id) in (select o, l from private.rota_managed_locations() x(o, l)), false));
create policy "Rota managers see locked weeks" on public.rota_week_locks for select to authenticated
  using (coalesce((organisation_id, location_id) in (select o, l from private.rota_managed_locations() x(o, l)), false));

-- Managers change the property's planning calendar.
do $p$
declare tbl text;
begin
  foreach tbl in array array['rota_opening_hours', 'rota_time_bands', 'rota_budgets', 'rota_forecasts', 'rota_events'] loop
    execute format($f$
      create policy "Rota managers add to %1$s" on public.%1$I for insert to authenticated
        with check (coalesce((organisation_id, location_id) in (select o, l from private.rota_managed_locations() x(o, l)), false));
      create policy "Rota managers change %1$s" on public.%1$I for update to authenticated
        using (coalesce((organisation_id, location_id) in (select o, l from private.rota_managed_locations() x(o, l)), false))
        with check (coalesce((organisation_id, location_id) in (select o, l from private.rota_managed_locations() x(o, l)), false));
      create policy "Rota managers remove from %1$s" on public.%1$I for delete to authenticated
        using (coalesce((organisation_id, location_id) in (select o, l from private.rota_managed_locations() x(o, l)), false));
    $f$, tbl);
  end loop;
end;
$p$;

-- Comments: managers add them as themselves; only the author removes one.
create policy "Rota managers comment" on public.rota_comments for insert to authenticated
  with check (
    author_id = (select auth.uid())
    and coalesce((organisation_id, location_id) in (select o, l from private.rota_managed_locations() x(o, l)), false)
  );
create policy "Authors remove their own comments" on public.rota_comments for delete to authenticated
  using (
    author_id = (select auth.uid())
    and coalesce((organisation_id, location_id) in (select o, l from private.rota_managed_locations() x(o, l)), false)
  );

-- Locking and unlocking a week needs rota.lock as well.
create policy "People who can lock the rota lock weeks" on public.rota_week_locks for insert to authenticated
  with check (
    coalesce(organisation_id in (select private.rls_permission_orgs('rota.lock')), false)
    and coalesce((organisation_id, location_id) in (select o, l from private.rota_managed_locations() x(o, l)), false)
  );
create policy "People who can lock the rota unlock weeks" on public.rota_week_locks for delete to authenticated
  using (
    coalesce(organisation_id in (select private.rls_permission_orgs('rota.lock')), false)
    and coalesce((organisation_id, location_id) in (select o, l from private.rota_managed_locations() x(o, l)), false)
  );

-- Budgets and forecasts record who changed them last.
create or replace function private.rota_touch_updated()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_by := (select auth.uid());
  new.updated_at := now();
  return new;
end;
$$;
create trigger rota_budgets_touch before insert or update on public.rota_budgets
  for each row execute function private.rota_touch_updated();
create trigger rota_forecasts_touch before insert or update on public.rota_forecasts
  for each row execute function private.rota_touch_updated();

-- A locked week's shifts cannot be added, changed or removed (whoever asks).
-- Removals when the whole property or organisation is deleted still go through.
create or replace function private.rota_week_is_locked(p_location uuid, p_starts timestamptz)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.rota_week_locks k
    where k.location_id = p_location
      and k.week_start = date_trunc('week', p_starts at time zone 'Europe/London')::date
  );
$$;
revoke all on function private.rota_week_is_locked(uuid, timestamptz) from public, anon, authenticated;

create or replace function private.shift_week_lock()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    -- The property (or organisation) itself is being removed.
    if not exists (select 1 from public.locations where id = old.location_id) then
      return old;
    end if;
    if private.rota_week_is_locked(old.location_id, old.starts_at) then
      raise exception 'This week is locked. Ask someone who can lock the rota to unlock it first.'
        using errcode = 'P0001';
    end if;
    return old;
  end if;
  if private.rota_week_is_locked(new.location_id, new.starts_at)
     or (tg_op = 'UPDATE' and private.rota_week_is_locked(old.location_id, old.starts_at)) then
    raise exception 'This week is locked. Ask someone who can lock the rota to unlock it first.'
      using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger shift_week_lock before insert or update or delete on public.shifts
  for each row execute function private.shift_week_lock();
