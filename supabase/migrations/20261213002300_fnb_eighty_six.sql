-- Taventra Hub · Food & Beverage tools 3/6: the 86 board.
-- Design: docs/superpowers/specs/2026-12-11-fnb-prep-86-refusals-design.md §3 (approved 11/12/2026).
--
--   * fnb_eighty_six: a dish or drink that has run out at a property (kitchen or bar). Active while
--     back_at is null and expires_at > now(). expires_at defaults to the next 04:00 Europe/London
--     (private.fnb_next_reset), so the board starts clean each morning. History is kept 12 months
--     (retention job, 6/6).
--   * Reading: everyone at the property with Daily Operations. Writing: fnb.eighty_six, only
--     through fnb_eighty_six_mark / fnb_eighty_six_back.
--   * Optional links to an Allergens dish or a Stock item, only while that module is on.
-- Tests: supabase/tests/fnb_test.sql (F2, F9, F10, F16).

-- The next 04:00 in London after a moment (a moment at exactly 04:00 rolls to the next day).
create function private.fnb_next_reset(p_at timestamptz)
returns timestamptz
language plpgsql
stable
set search_path = ''
as $$
declare
  v_local timestamp := p_at at time zone 'Europe/London';
  v_day date := v_local::date + case when v_local::time >= time '04:00' then 1 else 0 end;
begin
  return (v_day + time '04:00') at time zone 'Europe/London';
end;
$$;
revoke all on function private.fnb_next_reset(timestamptz) from public, anon;
grant execute on function private.fnb_next_reset(timestamptz) to authenticated;

create table public.fnb_eighty_six (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  location_id uuid not null,
  name text not null check (char_length(btrim(name)) between 2 and 120),
  area text not null check (area in ('kitchen', 'bar')),
  reason text not null check (reason in ('ran_out', 'quality', 'supplier', 'equipment', 'other')),
  note text check (note is null or char_length(note) <= 200),
  recipe_id uuid references public.allergen_recipes (id) on delete set null,
  stock_item_id uuid references public.st_items (id) on delete set null,
  marked_by uuid references auth.users (id) on delete set null,
  marked_at timestamptz not null default now(),
  back_by uuid references auth.users (id) on delete set null,
  back_at timestamptz,
  expires_at timestamptz not null default private.fnb_next_reset(now()),
  check (expires_at > marked_at),
  foreign key (location_id, organisation_id) references public.locations (id, organisation_id) on delete cascade
);
create index fnb_eighty_six_org_loc_idx on public.fnb_eighty_six (organisation_id, location_id, marked_at desc);
create index fnb_eighty_six_active_idx on public.fnb_eighty_six (location_id, expires_at) where back_at is null;
create index fnb_eighty_six_recipe_idx on public.fnb_eighty_six (recipe_id);
create index fnb_eighty_six_stock_idx on public.fnb_eighty_six (stock_item_id);
create index fnb_eighty_six_marked_by_idx on public.fnb_eighty_six (marked_by);
create index fnb_eighty_six_back_by_idx on public.fnb_eighty_six (back_by);

comment on table public.fnb_eighty_six is
  '86 board: dishes and drinks that have run out. Active while back_at is null and expires_at > now().';

alter table public.fnb_eighty_six enable row level security;
revoke all on public.fnb_eighty_six from public, anon, authenticated;
grant select on public.fnb_eighty_six to authenticated;

create policy "Staff can view the 86 board at their properties"
  on public.fnb_eighty_six for select to authenticated
  using (
    coalesce(organisation_id in (select private.rls_module_orgs('daily_operations')), false)
    and (coalesce(organisation_id in (select private.rls_permission_orgs('locations.access_all')), false)
         or coalesce((organisation_id, location_id) in
                     (select a.organisation_id, a.location_id from private.rls_assigned_locations() a), false))
  );

create function public.fnb_eighty_six_mark(
  p_org uuid, p_location uuid, p_name text, p_area text, p_reason text, p_note text,
  p_recipe uuid, p_stock_item uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_name text := btrim(coalesce(p_name, ''));
begin
  if not private.fnb_can(p_org, p_location, 'fnb.eighty_six') then
    raise exception 'You cannot change the 86 board here.' using errcode = '42501';
  end if;
  if char_length(v_name) not between 2 and 120 then
    raise exception 'invalid_name' using errcode = 'P0001';
  end if;
  if p_area is null or p_area not in ('kitchen', 'bar') then
    raise exception 'invalid_area' using errcode = 'P0001';
  end if;
  if p_reason is null or p_reason not in ('ran_out', 'quality', 'supplier', 'equipment', 'other') then
    raise exception 'invalid_reason' using errcode = 'P0001';
  end if;
  if p_note is not null and char_length(p_note) > 200 then
    raise exception 'invalid_note' using errcode = 'P0001';
  end if;
  perform private.fnb_check_links(p_org, p_location, p_recipe, p_stock_item);
  -- One active entry per name and area at a property; the lock stops two people adding it at once.
  perform pg_advisory_xact_lock(hashtextextended('fnb_86:' || p_location || ':' || p_area || ':' || lower(v_name), 0));
  if exists (select 1 from public.fnb_eighty_six e
             where e.location_id = p_location and e.area = p_area and lower(btrim(e.name)) = lower(v_name)
               and e.back_at is null and e.expires_at > now()) then
    raise exception 'already_86' using errcode = 'P0001';
  end if;
  insert into public.fnb_eighty_six (organisation_id, location_id, name, area, reason, note, recipe_id,
                                     stock_item_id, marked_by)
  values (p_org, p_location, v_name, p_area, p_reason, nullif(btrim(coalesce(p_note, '')), ''), p_recipe,
          p_stock_item, (select auth.uid()))
  returning id into v_id;
  return v_id;
end;
$$;

create function public.fnb_eighty_six_back(p_org uuid, p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.fnb_eighty_six;
begin
  select * into v from public.fnb_eighty_six e where e.id = p_id and e.organisation_id = p_org;
  if v.id is null then
    raise exception 'Not on the 86 board.' using errcode = 'P0002';
  end if;
  if not private.fnb_can(p_org, v.location_id, 'fnb.eighty_six') then
    raise exception 'You cannot change the 86 board here.' using errcode = '42501';
  end if;
  if v.back_at is not null or v.expires_at <= now() then
    raise exception 'not_active' using errcode = 'P0001';
  end if;
  update public.fnb_eighty_six set back_by = (select auth.uid()), back_at = now() where id = p_id;
end;
$$;

do $$
declare f text;
begin
  foreach f in array array[
    'public.fnb_eighty_six_mark(uuid, uuid, text, text, text, text, uuid, uuid)',
    'public.fnb_eighty_six_back(uuid, uuid)'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end;
$$;
