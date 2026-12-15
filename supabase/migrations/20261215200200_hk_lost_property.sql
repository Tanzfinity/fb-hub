-- Taventra Hub · Housekeeping: lost property log (15/12/2026, owner answer Q3; spec §10).
--  * hk_lost_items: what was found, where and when, where it is kept, and what happened to it.
--    Anyone who cleans, inspects or manages rooms at the property logs items; everyone with a
--    housekeeping key there sees them. Each item is kept until dispose_after: the London date it
--    was found plus the property's keeping period (hk_settings.lost_keep_days, default 90).
--  * Outcomes: claimed (still open), returned and handed to the police need housekeeping.manage;
--    disposed needs housekeeping.lost_dispose and a reason. A closed item is final.
--  * The owner's name and contact are personal data: they live in private.hk_lost_owners,
--    reachable only through hk_set_lost_owner / hk_lost_owner (housekeeping.manage), never in
--    the item row, reports, AI tools, the room history or the audit log, and are deleted 90 days
--    after the item closed (cron hk-lost-owner-purge, 04:29 daily).
--  * hk_save_settings gains a 6-argument form with the keeping period; the 5-argument form stays
--    and leaves it unchanged, so the app works before and after its deploy.
-- Tests: supabase/tests/housekeeping_ops_test.sql (O10–O14).

alter table public.hk_settings
  add column lost_keep_days integer not null default 90 check (lost_keep_days between 1 and 3650);

create table public.hk_lost_items (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  location_id uuid not null,
  room_id uuid,
  found_at timestamptz not null default now(),
  found_by uuid references public.profiles (id) on delete set null,
  description text not null check (char_length(description) between 3 and 300),
  category text not null default 'other'
    check (category in ('clothing', 'electronics', 'jewellery', 'documents', 'money', 'keys', 'bag', 'other')),
  storage_location text check (storage_location is null or char_length(storage_location) <= 120),
  status text not null default 'held' check (status in ('held', 'claimed', 'returned', 'disposed', 'handed_to_police')),
  dispose_after date not null,
  closed_at timestamptz,
  closed_by uuid references public.profiles (id) on delete set null,
  close_note text check (close_note is null or char_length(close_note) <= 500),
  client_id uuid,
  created_at timestamptz not null default now(),
  unique (id, organisation_id),
  unique (organisation_id, client_id),
  foreign key (location_id, organisation_id) references public.locations (id, organisation_id) on delete cascade,
  foreign key (room_id, organisation_id) references public.hk_rooms (id, organisation_id) on delete set null (room_id),
  check ((status in ('returned', 'disposed', 'handed_to_police')) = (closed_at is not null))
);
create index hk_lost_items_location_idx on public.hk_lost_items (location_id, organisation_id, status, dispose_after);
create index hk_lost_items_room_idx on public.hk_lost_items (room_id, organisation_id) where room_id is not null;
create index hk_lost_items_found_by_idx on public.hk_lost_items (found_by) where found_by is not null;
create index hk_lost_items_closed_by_idx on public.hk_lost_items (closed_by) where closed_by is not null;

alter table public.hk_lost_items enable row level security;
revoke all on public.hk_lost_items from anon, authenticated;
grant select on public.hk_lost_items to authenticated;

create policy "Housekeeping users can view lost property at their properties"
  on public.hk_lost_items for select to authenticated
  using (
    coalesce(organisation_id in (select private.rls_module_orgs('housekeeping')), false)
    and (coalesce(organisation_id in (select private.rls_permission_orgs('housekeeping.view')), false)
      or coalesce(organisation_id in (select private.rls_permission_orgs('housekeeping.clean')), false)
      or coalesce(organisation_id in (select private.rls_permission_orgs('housekeeping.inspect')), false)
      or coalesce(organisation_id in (select private.rls_permission_orgs('housekeeping.manage')), false))
    and (coalesce(organisation_id in (select private.rls_permission_orgs('locations.access_all')), false)
      or coalesce((organisation_id, location_id) in
           (select a.organisation_id, a.location_id from private.rls_assigned_locations() a), false))
  );

create trigger hk_lost_items_audit
after insert or update or delete on public.hk_lost_items
for each row execute function private.audit_row_change();

create table private.hk_lost_owners (
  item_id uuid primary key,
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  owner_name text check (owner_name is null or char_length(owner_name) <= 120),
  owner_contact text check (owner_contact is null or char_length(owner_contact) <= 200),
  updated_at timestamptz not null default now(),
  foreign key (item_id, organisation_id) references public.hk_lost_items (id, organisation_id) on delete cascade
);
create index hk_lost_owners_org_idx on private.hk_lost_owners (organisation_id);
create index hk_lost_owners_item_org_idx on private.hk_lost_owners (item_id, organisation_id);
alter table private.hk_lost_owners enable row level security;
revoke all on private.hk_lost_owners from public, anon, authenticated;

-- Can the caller see lost property at this property (any housekeeping key)?
create or replace function private.hk_lost_can_see(p_org uuid, p_location uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.hk_can_any(p_org, p_location, null,
    array['housekeeping.view', 'housekeeping.clean', 'housekeeping.inspect', 'housekeeping.manage']);
$$;
revoke all on function private.hk_lost_can_see(uuid, uuid) from public;

-- The item, locked, once the caller can see it; otherwise "not allowed".
create or replace function private.hk_lost_item(p_org uuid, p_item_id uuid)
returns public.hk_lost_items
language plpgsql
security definer
set search_path = ''
as $$
declare
  i public.hk_lost_items;
begin
  select * into i from public.hk_lost_items where id = p_item_id and organisation_id = p_org for update;
  if i.id is null or not private.hk_lost_can_see(p_org, i.location_id) then
    raise exception 'You cannot change this item.' using errcode = '42501';
  end if;
  return i;
end;
$$;
revoke all on function private.hk_lost_item(uuid, uuid) from public;

-- Log an item -------------------------------------------------------------------------------------
create or replace function public.hk_log_lost_item(
  p_org uuid, p_location_id uuid, p_room_id uuid, p_description text, p_category text,
  p_storage_location text, p_found_at timestamptz, p_client_id uuid
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.hk_rooms;
  v_id uuid;
  v_desc text := btrim(coalesce(p_description, ''));
  v_store text := nullif(btrim(coalesce(p_storage_location, '')), '');
  v_found timestamptz := coalesce(p_found_at, now());
  v_keep integer;
  v_tz text;
begin
  if p_location_id is null or not exists (
       select 1 from public.locations l where l.id = p_location_id and l.organisation_id = p_org)
     or not private.hk_can_any(p_org, p_location_id, null,
          array['housekeeping.clean', 'housekeeping.inspect', 'housekeeping.manage']) then
    raise exception 'You cannot log lost property at this property.' using errcode = '42501';
  end if;
  if p_room_id is not null then
    select * into r from public.hk_rooms where id = p_room_id and organisation_id = p_org;
    if r.id is null or r.location_id <> p_location_id then
      raise exception 'That room is at a different property.' using errcode = 'P0001';
    end if;
  end if;
  if p_client_id is not null then
    select id into v_id from public.hk_lost_items where organisation_id = p_org and client_id = p_client_id;
    if v_id is not null then
      return v_id;
    end if;
  end if;
  if char_length(v_desc) < 3 or char_length(v_desc) > 300 then
    raise exception 'Describe the item in 3 to 300 characters.' using errcode = 'P0001';
  end if;
  if p_category is null or p_category not in
       ('clothing', 'electronics', 'jewellery', 'documents', 'money', 'keys', 'bag', 'other') then
    raise exception 'Choose a category.' using errcode = 'P0001';
  end if;
  if char_length(coalesce(v_store, '')) > 120 then
    raise exception 'Keep where it is stored to 120 characters.' using errcode = 'P0001';
  end if;
  if v_found > now() + interval '5 minutes' then
    raise exception 'The time found cannot be in the future.' using errcode = 'P0001';
  end if;
  select coalesce((select s.lost_keep_days from public.hk_settings s where s.location_id = p_location_id), 90)
    into v_keep;
  select coalesce(o.timezone, 'Europe/London') into v_tz from public.organisations o where o.id = p_org;

  insert into public.hk_lost_items (organisation_id, location_id, room_id, found_at, found_by, description,
    category, storage_location, dispose_after, client_id)
  values (p_org, p_location_id, p_room_id, v_found, (select auth.uid()), v_desc, p_category, v_store,
    (v_found at time zone v_tz)::date + v_keep, p_client_id)
  returning id into v_id;
  return v_id;
end;
$$;

-- Record what happened ------------------------------------------------------------------------------
create or replace function public.hk_set_lost_status(p_org uuid, p_item_id uuid, p_status text, p_note text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  i public.hk_lost_items;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_closing boolean := p_status in ('returned', 'disposed', 'handed_to_police');
begin
  i := private.hk_lost_item(p_org, p_item_id);
  if p_status is null or p_status not in ('held', 'claimed', 'returned', 'disposed', 'handed_to_police') then
    raise exception 'Choose held, claimed, returned, disposed of or handed to the police.' using errcode = 'P0001';
  end if;
  if i.closed_at is not null then
    raise exception 'This item is closed.' using errcode = 'P0001';
  end if;
  if p_status = 'disposed' and (v_note is null or char_length(v_note) < 3) then
    raise exception 'Give a reason for disposing of this item.' using errcode = 'P0001';
  end if;
  if char_length(coalesce(v_note, '')) > 500 then
    raise exception 'Keep the note to 500 characters.' using errcode = 'P0001';
  end if;
  if p_status = 'disposed' then
    if not private.hk_can(p_org, i.location_id, null, 'housekeeping.lost_dispose') then
      raise exception 'You cannot dispose of lost property.' using errcode = '42501';
    end if;
  elsif not private.hk_can(p_org, i.location_id, null, 'housekeeping.manage') then
    raise exception 'You cannot change this item.' using errcode = '42501';
  end if;
  if i.status = p_status then
    return;
  end if;
  update public.hk_lost_items
  set status = p_status,
      closed_at = case when v_closing then now() end,
      closed_by = case when v_closing then (select auth.uid()) end,
      close_note = case when v_closing then v_note end
  where id = i.id;
end;
$$;

-- Owner details (housekeeping.manage only) ----------------------------------------------------------
create or replace function public.hk_set_lost_owner(p_org uuid, p_item_id uuid, p_owner_name text, p_owner_contact text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  i public.hk_lost_items;
  v_name text := nullif(btrim(coalesce(p_owner_name, '')), '');
  v_contact text := nullif(btrim(coalesce(p_owner_contact, '')), '');
begin
  i := private.hk_lost_item(p_org, p_item_id);
  if not private.hk_can(p_org, i.location_id, null, 'housekeeping.manage') then
    raise exception 'You cannot see or change the owner''s details.' using errcode = '42501';
  end if;
  if char_length(coalesce(v_name, '')) > 120 or char_length(coalesce(v_contact, '')) > 200 then
    raise exception 'Keep the name to 120 characters and the contact to 200.' using errcode = 'P0001';
  end if;
  if v_name is null and v_contact is null then
    delete from private.hk_lost_owners where item_id = i.id;
    return;
  end if;
  insert into private.hk_lost_owners (item_id, organisation_id, owner_name, owner_contact, updated_at)
  values (i.id, p_org, v_name, v_contact, now())
  on conflict (item_id) do update
    set owner_name = excluded.owner_name, owner_contact = excluded.owner_contact, updated_at = now();
end;
$$;

create or replace function public.hk_lost_owner(p_org uuid, p_item_id uuid)
returns table (owner_name text, owner_contact text)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_location uuid;
begin
  select i.location_id into v_location from public.hk_lost_items i where i.id = p_item_id and i.organisation_id = p_org;
  if v_location is null or not private.hk_can(p_org, v_location, null, 'housekeeping.manage') then
    raise exception 'You cannot see the owner''s details.' using errcode = '42501';
  end if;
  return query select o.owner_name, o.owner_contact from private.hk_lost_owners o where o.item_id = p_item_id;
end;
$$;

-- Settings with the keeping period --------------------------------------------------------------------
create or replace function public.hk_save_settings(
  p_org uuid, p_location_id uuid, p_inspection_required boolean, p_occupancy_by_view boolean,
  p_check_in_time time, p_lost_keep_days integer
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_location_id is null or not private.hk_can(p_org, p_location_id, null, 'housekeeping.manage') then
    raise exception 'You cannot change housekeeping settings at this property.' using errcode = '42501';
  end if;
  if p_lost_keep_days is null or p_lost_keep_days < 1 or p_lost_keep_days > 3650 then
    raise exception 'Keep lost property for 1 to 3,650 days.' using errcode = 'P0001';
  end if;
  perform public.hk_save_settings(p_org, p_location_id, p_inspection_required, p_occupancy_by_view, p_check_in_time);
  update public.hk_settings set lost_keep_days = p_lost_keep_days where location_id = p_location_id;
end;
$$;

revoke all on function public.hk_log_lost_item(uuid, uuid, uuid, text, text, text, timestamptz, uuid) from public, anon;
revoke all on function public.hk_set_lost_status(uuid, uuid, text, text) from public, anon;
revoke all on function public.hk_set_lost_owner(uuid, uuid, text, text) from public, anon;
revoke all on function public.hk_lost_owner(uuid, uuid) from public, anon;
revoke all on function public.hk_save_settings(uuid, uuid, boolean, boolean, time, integer) from public, anon;
grant execute on function public.hk_log_lost_item(uuid, uuid, uuid, text, text, text, timestamptz, uuid) to authenticated;
grant execute on function public.hk_set_lost_status(uuid, uuid, text, text) to authenticated;
grant execute on function public.hk_set_lost_owner(uuid, uuid, text, text) to authenticated;
grant execute on function public.hk_lost_owner(uuid, uuid) to authenticated;
grant execute on function public.hk_save_settings(uuid, uuid, boolean, boolean, time, integer) to authenticated;

-- Owner details go 90 days after the item closed ------------------------------------------------------
create or replace function private.hk_lost_owner_purge()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  n integer;
begin
  delete from private.hk_lost_owners o
  using public.hk_lost_items i
  where i.id = o.item_id and i.closed_at is not null and i.closed_at < now() - interval '90 days';
  get diagnostics n = row_count;
  return n;
end;
$$;
revoke all on function private.hk_lost_owner_purge() from public;

select cron.schedule('hk-lost-owner-purge', '29 4 * * *', 'select private.hk_lost_owner_purge()');
