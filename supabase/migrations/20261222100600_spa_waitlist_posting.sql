-- Spa booking Phase 1, Task 5: waitlist and the "to post to rooms" list.
--  * spa_waitlist: guests waiting for a day (and optionally a treatment or package and a time window).
--    Staff contact them; nothing is sent. Department-scoped like the diary.
--  * spa_to_post / spa_mark_posted: completed room-charge bookings not yet posted to the guest's room.
--    Posting itself happens in the property system by hand; this only records that it was done.

create table public.spa_waitlist (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  location_id uuid not null,
  department_id uuid,
  on_date date not null,
  treatment_id uuid,
  package_id uuid,
  earliest time,
  latest time,
  guest_name text not null check (char_length(btrim(guest_name)) between 1 and 80),
  guest_email text check (guest_email is null or (char_length(guest_email) <= 254 and guest_email ~ '^[^@\s]+@[^@\s]+$')),
  guest_phone text check (guest_phone is null or char_length(guest_phone) between 5 and 30),
  notes text check (notes is null or char_length(notes) <= 500),
  status text not null default 'open' check (status in ('open', 'offered', 'booked', 'closed')),
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (earliest is null or latest is null or latest > earliest),
  check (treatment_id is null or package_id is null),
  foreign key (location_id, organisation_id) references public.locations (id, organisation_id) on delete cascade,
  foreign key (department_id, organisation_id) references public.departments (id, organisation_id)
    on delete set null (department_id),
  foreign key (treatment_id, location_id) references public.spa_treatments (id, location_id),
  foreign key (package_id, location_id) references public.spa_packages (id, location_id)
);
comment on table public.spa_waitlist is
  'Guests waiting for a spa slot. Staff contact them; no health details. Cleared 30 days after the date.';
create index spa_waitlist_location_idx on public.spa_waitlist (location_id, on_date, status);
create index spa_waitlist_org_idx on public.spa_waitlist (organisation_id);
create index spa_waitlist_location_org_idx on public.spa_waitlist (location_id, organisation_id);
create index spa_waitlist_department_idx on public.spa_waitlist (department_id, organisation_id);
create index spa_waitlist_treatment_idx on public.spa_waitlist (treatment_id, location_id);
create index spa_waitlist_package_idx on public.spa_waitlist (package_id, location_id);
create index spa_waitlist_created_by_idx on public.spa_waitlist (created_by);

alter table public.spa_waitlist enable row level security;
revoke all on public.spa_waitlist from anon, authenticated;
grant select on public.spa_waitlist to authenticated;
create policy "Spa staff can view the waitlist at their properties and departments"
  on public.spa_waitlist for select to authenticated
  using (
    coalesce(organisation_id in (select private.rls_module_orgs('spa')), false)
    and (coalesce(organisation_id in (select private.rls_permission_orgs('spa.view')), false)
         or coalesce(organisation_id in (select private.rls_permission_orgs('spa.book')), false)
         or coalesce(organisation_id in (select private.rls_permission_orgs('spa.manage')), false))
    and (coalesce(organisation_id in (select private.rls_permission_orgs('locations.access_all')), false)
         or coalesce((organisation_id, location_id) in (select a.organisation_id, a.location_id from private.rls_assigned_locations() a), false))
    and (department_id IS NULL
         OR COALESCE((organisation_id IN (SELECT private.rls_all_department_orgs())), false)
         OR COALESCE(((organisation_id, location_id) IN (SELECT a.organisation_id, a.location_id FROM private.rls_department_assignments() a WHERE a.department_id IS NULL)), false)
         OR COALESCE(((organisation_id, location_id, department_id) IN (SELECT a.organisation_id, a.location_id, a.department_id FROM private.rls_department_assignments() a)), false))
  );
create index spa_bookings_to_post_idx on public.spa_bookings (location_id, organisation_id)
  where payment = 'room_charge' and status = 'completed' and posted_to_room_at is null;

create or replace function public.spa_save_waitlist(p_org uuid, p_id uuid, p_location uuid, p_payload jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_location uuid := p_location;
  v_dept uuid;
  v_id uuid := p_id;
  v_on date; v_earliest time; v_latest time;
  v_treat uuid := nullif(p_payload ->> 'treatment_id', '')::uuid;
  v_pkg uuid := nullif(p_payload ->> 'package_id', '')::uuid;
  v_name text := btrim(coalesce(p_payload ->> 'guest_name', ''));
  v_email text := nullif(lower(btrim(coalesce(p_payload ->> 'guest_email', ''))), '');
  v_phone text := nullif(btrim(coalesce(p_payload ->> 'guest_phone', '')), '');
  v_notes text := nullif(btrim(coalesce(p_payload ->> 'notes', '')), '');
begin
  if p_id is not null then
    select w.location_id, w.department_id into v_location, v_dept from public.spa_waitlist w
    where w.id = p_id and w.organisation_id = p_org;
  else
    select s.department_id into v_dept from public.spa_settings s
    where s.location_id = v_location and s.organisation_id = p_org;
  end if;
  if v_location is null or not coalesce(private.spa_can_at(p_org, v_location, v_dept, 'spa.book'), false) then
    raise exception 'You cannot change the spa waitlist.' using errcode = '42501';
  end if;
  begin
    v_on := (p_payload ->> 'on_date')::date;
    v_earliest := nullif(p_payload ->> 'earliest', '')::time;
    v_latest := nullif(p_payload ->> 'latest', '')::time;
  exception when others then
    raise exception 'Check the date and times.' using errcode = '22023';
  end;
  if v_on is null then
    raise exception 'Choose the day the guest wants.' using errcode = '22023';
  end if;
  if v_earliest is not null and v_latest is not null and v_latest <= v_earliest then
    raise exception 'The latest time must be after the earliest.' using errcode = '22023';
  end if;
  if char_length(v_name) not between 1 and 80 then
    raise exception 'Give the guest''s name (up to 80 characters).' using errcode = '22023';
  end if;
  if v_email is not null and (char_length(v_email) > 254 or v_email !~ '^[^@\s]+@[^@\s]+$') then
    raise exception 'The email address does not look right.' using errcode = '22023';
  end if;
  if v_phone is not null and char_length(v_phone) not between 5 and 30 then
    raise exception 'The phone number does not look right.' using errcode = '22023';
  end if;
  if char_length(coalesce(v_notes, '')) > 500 then
    raise exception 'Notes are up to 500 characters.' using errcode = '22023';
  end if;
  if v_treat is not null and v_pkg is not null then
    raise exception 'Choose a treatment or a package, not both.' using errcode = '22023';
  end if;
  if v_treat is not null and not exists (select 1 from public.spa_treatments t where t.id = v_treat
       and t.organisation_id = p_org and t.location_id = v_location) then
    raise exception 'Choose a treatment at this property.' using errcode = '22023';
  end if;
  if v_pkg is not null and not exists (select 1 from public.spa_packages k where k.id = v_pkg
       and k.organisation_id = p_org and k.location_id = v_location) then
    raise exception 'Choose a package at this property.' using errcode = '22023';
  end if;
  if v_id is null then
    insert into public.spa_waitlist (organisation_id, location_id, department_id, on_date, treatment_id, package_id,
      earliest, latest, guest_name, guest_email, guest_phone, notes, created_by)
    values (p_org, v_location, v_dept, v_on, v_treat, v_pkg, v_earliest, v_latest, v_name, v_email, v_phone, v_notes,
            (select auth.uid()))
    returning id into v_id;
  else
    update public.spa_waitlist
    set on_date = v_on, treatment_id = v_treat, package_id = v_pkg, earliest = v_earliest, latest = v_latest,
        guest_name = v_name, guest_email = v_email, guest_phone = v_phone, notes = v_notes, updated_at = now()
    where id = v_id;
  end if;
  return v_id;
end;
$$;
revoke all on function public.spa_save_waitlist(uuid, uuid, uuid, jsonb) from public, anon;
grant execute on function public.spa_save_waitlist(uuid, uuid, uuid, jsonb) to authenticated;

create or replace function public.spa_set_waitlist_status(p_org uuid, p_id uuid, p_status text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  w public.spa_waitlist;
begin
  select * into w from public.spa_waitlist x where x.id = p_id and x.organisation_id = p_org;
  if w.id is null or not coalesce(private.spa_can_at(p_org, w.location_id, w.department_id, 'spa.book'), false) then
    raise exception 'You cannot change the spa waitlist.' using errcode = '42501';
  end if;
  if coalesce(p_status, '') not in ('open', 'offered', 'booked', 'closed') then
    raise exception 'That change is not allowed.' using errcode = '22023';
  end if;
  update public.spa_waitlist set status = p_status, updated_at = now() where id = p_id;
end;
$$;
revoke all on function public.spa_set_waitlist_status(uuid, uuid, text) from public, anon;
grant execute on function public.spa_set_waitlist_status(uuid, uuid, text) to authenticated;

-- Completed room-charge bookings not yet posted. No guest name: the stay reference is what the desk needs.
create or replace function public.spa_to_post(p_org uuid, p_location uuid)
returns table (booking_id uuid, ref text, guest_stay_ref text, total_pence integer, completed_on date)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not coalesce(private.spa_can(p_org, p_location, 'spa.book'), false) then
    raise exception 'You cannot see this spa.' using errcode = '42501';
  end if;
  return query
  select b.id, b.ref, b.guest_stay_ref, b.total_pence,
         (select max(a.ends_at at time zone 'Europe/London')::date from public.spa_appointments a
          where a.booking_id = b.id)
  from public.spa_bookings b
  where b.organisation_id = p_org and b.location_id = p_location
    and b.payment = 'room_charge' and b.status = 'completed' and b.posted_to_room_at is null
    and private.spa_can_at(p_org, b.location_id, b.department_id, 'spa.book')
  order by 5, b.ref;
end;
$$;
revoke all on function public.spa_to_post(uuid, uuid) from public, anon;
grant execute on function public.spa_to_post(uuid, uuid) to authenticated;

create or replace function public.spa_mark_posted(p_org uuid, p_booking uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  b public.spa_bookings;
begin
  select * into b from public.spa_bookings x where x.id = p_booking and x.organisation_id = p_org for update;
  if b.id is null or not coalesce(private.spa_can_at(p_org, b.location_id, b.department_id, 'spa.book'), false) then
    raise exception 'You cannot change this booking.' using errcode = '42501';
  end if;
  if b.payment <> 'room_charge' or b.status <> 'completed' then
    raise exception 'Only a completed room charge can be marked as posted.' using errcode = '22023';
  end if;
  if b.posted_to_room_at is null then
    update public.spa_bookings set posted_to_room_at = now(), updated_at = now() where id = p_booking;
  end if;
end;
$$;
revoke all on function public.spa_mark_posted(uuid, uuid) from public, anon;
grant execute on function public.spa_mark_posted(uuid, uuid) to authenticated;
