-- F&B Hub · Redesign Stage H1 · Rota, open shifts, leave and availability
--
-- Shifts are drafted by managers and published per property and week; staff see
-- published shifts at the properties (and departments) they work at. Working
-- Time checks are calculated in the app and shown as warnings only.

insert into public.modules (key, name, description, category, depends_on, sort_order, status) values
  ('rota', 'Rota', 'Weekly rota with open shifts, leave requests, availability and Working Time warnings.',
   'people', '{}', 65, 'available')
on conflict (key) do nothing;

insert into public.permissions (key, module_key, description) values
  ('rota.view', 'rota', 'See the published rota at the properties they work at'),
  ('rota.manage', 'rota', 'Plan and publish the rota, and approve leave and open-shift claims');

insert into public.role_template_permissions (role_key, permission_key)
select r.role_key, k.key
from (values
  ('owner', array['rota.view','rota.manage']),
  ('admin', array['rota.view','rota.manage']),
  ('manager', array['rota.view','rota.manage']),
  ('general_manager', array['rota.view','rota.manage']),
  ('department_manager', array['rota.view','rota.manage']),
  ('duty_manager', array['rota.view','rota.manage']),
  ('supervisor', array['rota.view']),
  ('team_member', array['rota.view'])
) as r(role_key, keys)
cross join lateral unnest(r.keys) as k(key);

insert into public.role_permissions (organisation_id, role_id, permission_key)
select r.organisation_id, r.id, rtp.permission_key
from public.roles r
join public.role_template_permissions rtp on rtp.role_key = r.key
where r.is_system and rtp.permission_key in ('rota.view', 'rota.manage')
on conflict do nothing;

-- The caller's membership id in an organisation (null if none).
create or replace function private.my_membership(org uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select id from public.memberships
  where organisation_id = org and user_id = (select auth.uid()) and status = 'active';
$$;

-- Does this membership work at the property (or can it see every property)?
create or replace function private.member_at_location(p_membership uuid, loc uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.memberships m
    where m.id = p_membership and m.status = 'active'
      and (
        exists (select 1 from public.role_permissions a where a.role_id = m.role_id and a.permission_key = 'locations.access_all')
        or exists (select 1 from public.employee_assignments ea where ea.membership_id = m.id and ea.location_id = loc)
      )
  );
$$;

revoke all on function private.my_membership(uuid) from public;
revoke all on function private.member_at_location(uuid, uuid) from public;
grant execute on function private.my_membership(uuid) to authenticated;
grant execute on function private.member_at_location(uuid, uuid) to authenticated;

-- Shifts ------------------------------------------------------------------------
create table public.shifts (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  location_id uuid not null,
  department_id uuid,
  membership_id uuid, -- null = open shift
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  break_minutes int not null default 0 check (break_minutes between 0 and 180),
  role_label text check (role_label is null or char_length(role_label) <= 60),
  notes text check (notes is null or char_length(notes) <= 300),
  status text not null default 'draft' check (status in ('draft', 'published')),
  published_at timestamptz,
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, organisation_id),
  check (ends_at > starts_at and ends_at - starts_at <= interval '16 hours'),
  foreign key (location_id, organisation_id) references public.locations (id, organisation_id) on delete cascade,
  foreign key (department_id, organisation_id) references public.departments (id, organisation_id) on delete set null (department_id),
  foreign key (membership_id, organisation_id) references public.memberships (id, organisation_id) on delete set null (membership_id)
);

create index shifts_org_location_start_idx on public.shifts (organisation_id, location_id, starts_at);
create index shifts_membership_start_idx on public.shifts (membership_id, starts_at);
create index shifts_location_idx on public.shifts (location_id);
create index shifts_department_idx on public.shifts (department_id);

create or replace function private.shift_before_write()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.membership_id is not null and not private.member_at_location(new.membership_id, new.location_id) then
    raise exception 'That person does not work at this property.' using errcode = 'P0001';
  end if;
  if new.department_id is not null and not exists (
    select 1 from public.departments d where d.id = new.department_id and d.location_id = new.location_id
  ) then
    raise exception 'That department is not at the chosen property.' using errcode = 'P0001';
  end if;
  if new.membership_id is not null and exists (
    select 1 from public.shifts s
    where s.membership_id = new.membership_id and s.id <> new.id
      and tstzrange(s.starts_at, s.ends_at) && tstzrange(new.starts_at, new.ends_at)
  ) then
    raise exception 'This person already has a shift at that time.' using errcode = 'P0001';
  end if;
  if tg_op = 'INSERT' then
    new.status := 'draft';
    new.published_at := null;
  end if;
  new.updated_at := now();
  return new;
end;
$$;

-- People are told when a published shift of theirs changes or is removed.
create or replace function private.shift_after_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid;
  v_when text;
begin
  if tg_op = 'UPDATE' and old.status = 'published' and new.status = 'published' and (
       new.starts_at is distinct from old.starts_at or new.ends_at is distinct from old.ends_at
       or new.membership_id is distinct from old.membership_id or new.location_id is distinct from old.location_id) then
    v_when := to_char(new.starts_at at time zone 'Europe/London', 'Dy DD/MM HH24:MI') || '–'
              || to_char(new.ends_at at time zone 'Europe/London', 'HH24:MI');
    -- (Filling an open shift is announced by the claim decision instead.)
    if new.membership_id is not null and old.membership_id is not null then
      select user_id into v_user from public.memberships where id = new.membership_id;
      perform private.notify(new.organisation_id, v_user, 'shift.changed', 'Your shift has changed: ' || v_when, '', '/rota/me');
    end if;
    if old.membership_id is not null and old.membership_id is distinct from new.membership_id then
      select user_id into v_user from public.memberships where id = old.membership_id;
      perform private.notify(new.organisation_id, v_user, 'shift.removed',
        'A shift has been taken off your rota: ' || to_char(old.starts_at at time zone 'Europe/London', 'Dy DD/MM HH24:MI'),
        '', '/rota/me');
    end if;
  elsif tg_op = 'DELETE' and old.status = 'published' and old.membership_id is not null then
    select user_id into v_user from public.memberships where id = old.membership_id;
    perform private.notify(old.organisation_id, v_user, 'shift.removed',
      'A shift has been taken off your rota: ' || to_char(old.starts_at at time zone 'Europe/London', 'Dy DD/MM HH24:MI'),
      '', '/rota/me');
  end if;
  return coalesce(new, old);
end;
$$;

revoke all on function private.shift_before_write() from public;
revoke all on function private.shift_after_change() from public;

create trigger shifts_before_write before insert or update on public.shifts
  for each row execute function private.shift_before_write();
create trigger shifts_after_change after update or delete on public.shifts
  for each row execute function private.shift_after_change();
create trigger shifts_audit after insert or update or delete on public.shifts
  for each row execute function private.audit_row_change('organisation_id');

alter table public.shifts enable row level security;
revoke all on public.shifts from anon, authenticated;
grant select, delete on public.shifts to authenticated;
grant insert (organisation_id, location_id, department_id, membership_id, starts_at, ends_at, break_minutes,
              role_label, notes) on public.shifts to authenticated;
grant update (location_id, department_id, membership_id, starts_at, ends_at, break_minutes, role_label, notes)
  on public.shifts to authenticated;

create policy "Rota managers see every shift; staff see the published rota where they work"
  on public.shifts for select to authenticated
  using (
    (select private.module_member(organisation_id, 'rota'))
    and (
      ((select private.has_permission(organisation_id, 'rota.manage'))
        and (select private.can_access_location(organisation_id, location_id))
        and private.can_access_department(organisation_id, location_id, department_id))
      or (status = 'published' and (
        membership_id = (select private.my_membership(organisation_id))
        or ((select private.has_permission(organisation_id, 'rota.view'))
            and (select private.can_access_location(organisation_id, location_id))
            and private.can_access_department(organisation_id, location_id, department_id))))
    )
  );
create policy "Rota managers add shifts"
  on public.shifts for insert to authenticated
  with check (
    (select private.module_member(organisation_id, 'rota'))
    and (select private.has_permission(organisation_id, 'rota.manage'))
    and (select private.can_access_location(organisation_id, location_id))
    and private.can_access_department(organisation_id, location_id, department_id)
  );
create policy "Rota managers change shifts"
  on public.shifts for update to authenticated
  using (
    (select private.module_member(organisation_id, 'rota'))
    and (select private.has_permission(organisation_id, 'rota.manage'))
    and (select private.can_access_location(organisation_id, location_id))
    and private.can_access_department(organisation_id, location_id, department_id)
  )
  with check (
    (select private.can_access_location(organisation_id, location_id))
    and private.can_access_department(organisation_id, location_id, department_id)
  );
create policy "Rota managers remove shifts"
  on public.shifts for delete to authenticated
  using (
    (select private.module_member(organisation_id, 'rota'))
    and (select private.has_permission(organisation_id, 'rota.manage'))
    and (select private.can_access_location(organisation_id, location_id))
    and private.can_access_department(organisation_id, location_id, department_id)
  );

-- Publishing a week: drafts become published and each person is told once.
create or replace function public.publish_rota(p_organisation_id uuid, p_location_id uuid, p_week_start date)
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tz text;
  v_from timestamptz;
  v_to timestamptz;
  v_count int;
  v_user uuid;
  v_location text;
begin
  if not (private.module_member(p_organisation_id, 'rota')
          and private.has_permission(p_organisation_id, 'rota.manage')
          and private.can_access_location(p_organisation_id, p_location_id)) then
    raise exception 'You cannot publish this rota.' using errcode = '42501';
  end if;
  select coalesce(timezone, 'Europe/London') into v_tz from public.organisations where id = p_organisation_id;
  v_from := (p_week_start::timestamp) at time zone v_tz;
  v_to := ((p_week_start + 7)::timestamp) at time zone v_tz;
  select name into v_location from public.locations where id = p_location_id;

  with published as (
    update public.shifts s set status = 'published', published_at = now()
    where s.organisation_id = p_organisation_id and s.location_id = p_location_id
      and s.status = 'draft' and s.starts_at >= v_from and s.starts_at < v_to
      and private.can_access_department(p_organisation_id, p_location_id, s.department_id)
    returning s.id
  )
  select count(*) into v_count from published;

  for v_user in
    select distinct m.user_id
    from public.shifts s join public.memberships m on m.id = s.membership_id
    where s.organisation_id = p_organisation_id and s.location_id = p_location_id
      and s.status = 'published' and s.published_at = now()  -- published by this call
      and s.starts_at >= v_from and s.starts_at < v_to
  loop
    perform private.notify(p_organisation_id, v_user, 'rota.published',
      format('Your rota for the week of %s is out · %s', to_char(p_week_start, 'DD/MM'), v_location),
      '', '/rota/me');
  end loop;
  return v_count;
end;
$$;

revoke all on function public.publish_rota(uuid, uuid, date) from public, anon;
grant execute on function public.publish_rota(uuid, uuid, date) to authenticated;

-- Open-shift claims --------------------------------------------------------------
create table public.shift_claims (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  shift_id uuid not null,
  membership_id uuid not null default gen_random_uuid(), -- replaced by the claimant's membership
  status text not null default 'pending' check (status in ('pending', 'approved', 'declined')),
  decided_by uuid references auth.users (id) on delete set null,
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  foreign key (shift_id, organisation_id) references public.shifts (id, organisation_id) on delete cascade,
  foreign key (membership_id, organisation_id) references public.memberships (id, organisation_id) on delete cascade
);
create unique index shift_claims_one_pending_idx on public.shift_claims (shift_id, membership_id) where status = 'pending';
create index shift_claims_shift_idx on public.shift_claims (shift_id);
create index shift_claims_membership_idx on public.shift_claims (membership_id);
create index shift_claims_org_status_idx on public.shift_claims (organisation_id, status);

create or replace function private.shift_claim_before_write()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_shift record;
begin
  select * into v_shift from public.shifts where id = new.shift_id;
  if tg_op = 'INSERT' then
    new.membership_id := private.my_membership(new.organisation_id);
    new.status := 'pending';
    new.decided_by := null;
    new.decided_at := null;
    if new.membership_id is null or v_shift.status <> 'published' or v_shift.membership_id is not null
       or v_shift.starts_at < now() then
      raise exception 'This shift is no longer open.' using errcode = 'P0001';
    end if;
    if not private.member_at_location(new.membership_id, v_shift.location_id) then
      raise exception 'You do not work at this property.' using errcode = 'P0001';
    end if;
    return new;
  end if;
  -- Deciding a claim
  if old.status <> 'pending' then
    raise exception 'This request has already been decided.' using errcode = 'P0001';
  end if;
  if new.status = 'approved' and v_shift.membership_id is not null then
    raise exception 'This shift has already been filled.' using errcode = 'P0001';
  end if;
  new.decided_by := (select auth.uid());
  new.decided_at := now();
  return new;
end;
$$;

create or replace function private.shift_claim_after_write()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid;
  v_shift record;
  v_when text;
begin
  select * into v_shift from public.shifts where id = new.shift_id;
  v_when := to_char(v_shift.starts_at at time zone 'Europe/London', 'Dy DD/MM HH24:MI') || '–'
            || to_char(v_shift.ends_at at time zone 'Europe/London', 'HH24:MI');
  if tg_op = 'INSERT' then
    for v_user in select * from private.members_with_permission_in(new.organisation_id, 'rota.manage',
                                                                  v_shift.location_id, v_shift.department_id) loop
      perform private.notify(new.organisation_id, v_user, 'shift.claim_requested',
        'Someone wants to pick up the open shift ' || v_when, '', '/approvals');
    end loop;
    return new;
  end if;
  select user_id into v_user from public.memberships where id = new.membership_id;
  if new.status = 'approved' then
    update public.shifts set membership_id = new.membership_id where id = new.shift_id;
    update public.shift_claims set status = 'declined', decided_by = (select auth.uid()), decided_at = now()
      where shift_id = new.shift_id and id <> new.id and status = 'pending';
    perform private.notify(new.organisation_id, v_user, 'shift.claim_decided', 'The shift is yours: ' || v_when, '', '/rota/me');
  elsif new.status = 'declined' then
    perform private.notify(new.organisation_id, v_user, 'shift.claim_decided',
      'Your request for the open shift was not approved: ' || v_when, '', '/rota/me');
  end if;
  return new;
end;
$$;

revoke all on function private.shift_claim_before_write() from public;
revoke all on function private.shift_claim_after_write() from public;

create trigger shift_claims_before_write before insert or update on public.shift_claims
  for each row execute function private.shift_claim_before_write();
create trigger shift_claims_after_write after insert or update on public.shift_claims
  for each row execute function private.shift_claim_after_write();
create trigger shift_claims_audit after insert or update on public.shift_claims
  for each row execute function private.audit_row_change('organisation_id');

alter table public.shift_claims enable row level security;
revoke all on public.shift_claims from anon, authenticated;
grant select on public.shift_claims to authenticated;
grant insert (organisation_id, shift_id) on public.shift_claims to authenticated;
grant update (status) on public.shift_claims to authenticated;

create policy "People see their own claims; rota managers see claims on shifts they manage"
  on public.shift_claims for select to authenticated
  using (
    membership_id = (select private.my_membership(organisation_id))
    or ((select private.has_permission(organisation_id, 'rota.manage'))
        and exists (select 1 from public.shifts s where s.id = shift_id))
  );
create policy "Staff claim open shifts they can see"
  on public.shift_claims for insert to authenticated
  with check (
    (select private.module_member(organisation_id, 'rota'))
    and exists (select 1 from public.shifts s where s.id = shift_id and s.organisation_id = shift_claims.organisation_id)
  );
create policy "Rota managers decide claims"
  on public.shift_claims for update to authenticated
  using (
    (select private.has_permission(organisation_id, 'rota.manage'))
    and exists (select 1 from public.shifts s where s.id = shift_id)
  )
  with check (status in ('approved', 'declined'));

-- Leave requests -----------------------------------------------------------------
create table public.leave_requests (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  membership_id uuid not null default gen_random_uuid(), -- replaced by the requester's membership
  kind text not null default 'annual_leave' check (kind in ('annual_leave', 'unpaid', 'other')),
  starts_on date not null,
  ends_on date not null,
  note text check (note is null or char_length(note) <= 300),
  status text not null default 'pending' check (status in ('pending', 'approved', 'declined', 'cancelled')),
  decision_note text check (decision_note is null or char_length(decision_note) <= 300),
  decided_by uuid references auth.users (id) on delete set null,
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  check (ends_on >= starts_on and ends_on - starts_on <= 60),
  foreign key (membership_id, organisation_id) references public.memberships (id, organisation_id) on delete cascade
);
comment on column public.leave_requests.note is 'Optional. Staff are asked not to include health or other sensitive details.';
create index leave_requests_membership_idx on public.leave_requests (membership_id, starts_on);
create index leave_requests_org_status_idx on public.leave_requests (organisation_id, status, starts_on);

create or replace function private.leave_before_write()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_mine boolean;
begin
  if tg_op = 'INSERT' then
    new.membership_id := private.my_membership(new.organisation_id);
    if new.membership_id is null then
      raise exception 'You are not a member of this organisation.' using errcode = '42501';
    end if;
    new.status := 'pending';
    new.decided_by := null;
    new.decided_at := null;
    new.decision_note := null;
    return new;
  end if;
  v_mine := old.membership_id = private.my_membership(old.organisation_id);
  if new.status = old.status then
    raise exception 'Nothing to change.' using errcode = 'P0001';
  end if;
  if new.status = 'cancelled' then
    if not v_mine or old.status not in ('pending', 'approved') then
      raise exception 'Only the person who asked can cancel this request.' using errcode = 'P0001';
    end if;
  elsif new.status in ('approved', 'declined') then
    if v_mine or old.status <> 'pending'
       or not private.has_permission(old.organisation_id, 'rota.manage')
       or not private.can_manage_member(old.membership_id, 'rota.manage') then
      raise exception 'You cannot decide this request.' using errcode = 'P0001';
    end if;
    new.decided_by := (select auth.uid());
    new.decided_at := now();
  else
    raise exception 'That change is not allowed.' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

create or replace function private.leave_after_write()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid;
  v_dates text := to_char(new.starts_on, 'DD/MM/YYYY') ||
    case when new.ends_on <> new.starts_on then ' – ' || to_char(new.ends_on, 'DD/MM/YYYY') else '' end;
  v_name text;
begin
  if tg_op = 'INSERT' then
    select coalesce(p.preferred_name, p.full_name, p.email) into v_name
    from public.memberships m join public.profiles p on p.id = m.user_id where m.id = new.membership_id;
    for v_user in
      select distinct m.user_id from public.memberships m
      join public.role_permissions rp on rp.role_id = m.role_id and rp.permission_key = 'rota.manage'
      where m.organisation_id = new.organisation_id and m.status = 'active' and m.id <> new.membership_id
        and (exists (select 1 from public.role_permissions a where a.role_id = m.role_id and a.permission_key = 'locations.access_all')
             or exists (select 1 from public.employee_assignments mine
                        join public.employee_assignments theirs on theirs.location_id = mine.location_id
                        where mine.membership_id = m.id and theirs.membership_id = new.membership_id))
    loop
      perform private.notify(new.organisation_id, v_user, 'leave.requested',
        format('Leave request from %s: %s', coalesce(v_name, 'a team member'), v_dates), '', '/approvals');
    end loop;
  elsif new.status in ('approved', 'declined') and old.status = 'pending' then
    select user_id into v_user from public.memberships where id = new.membership_id;
    perform private.notify(new.organisation_id, v_user, 'leave.decided',
      case when new.status = 'approved' then 'Leave approved: ' else 'Leave not approved: ' end || v_dates,
      coalesce(new.decision_note, ''), '/rota/me');
  end if;
  return new;
end;
$$;

revoke all on function private.leave_before_write() from public;
revoke all on function private.leave_after_write() from public;

create trigger leave_requests_before_write before insert or update on public.leave_requests
  for each row execute function private.leave_before_write();
create trigger leave_requests_after_write after insert or update on public.leave_requests
  for each row execute function private.leave_after_write();
create trigger leave_requests_audit after insert or update on public.leave_requests
  for each row execute function private.audit_row_change('organisation_id');

alter table public.leave_requests enable row level security;
revoke all on public.leave_requests from anon, authenticated;
grant select on public.leave_requests to authenticated;
grant insert (organisation_id, kind, starts_on, ends_on, note) on public.leave_requests to authenticated;
grant update (status, decision_note) on public.leave_requests to authenticated;

create policy "People see their own leave; rota managers see their team's"
  on public.leave_requests for select to authenticated
  using (
    (select private.module_member(organisation_id, 'rota'))
    and (membership_id = (select private.my_membership(organisation_id))
         or ((select private.has_permission(organisation_id, 'rota.manage'))
             and private.can_view_member(membership_id, 'rota.manage')))
  );
create policy "Members request leave for themselves"
  on public.leave_requests for insert to authenticated
  with check ((select private.module_member(organisation_id, 'rota')));
create policy "Requesters cancel; rota managers decide"
  on public.leave_requests for update to authenticated
  using (
    (select private.module_member(organisation_id, 'rota'))
    and (membership_id = (select private.my_membership(organisation_id))
         or ((select private.has_permission(organisation_id, 'rota.manage'))
             and private.can_manage_member(membership_id, 'rota.manage')))
  )
  with check (true);

-- Availability (times someone cannot work, each week) -----------------------------
create table public.availability (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  membership_id uuid not null default gen_random_uuid(), -- replaced by the person's membership
  weekday smallint not null check (weekday between 1 and 7),
  start_time time, -- null with end_time null = all day
  end_time time,
  note text check (note is null or char_length(note) <= 120),
  created_at timestamptz not null default now(),
  check ((start_time is null and end_time is null) or (start_time is not null and end_time is not null and end_time > start_time)),
  foreign key (membership_id, organisation_id) references public.memberships (id, organisation_id) on delete cascade
);
create index availability_membership_idx on public.availability (membership_id);
create index availability_org_idx on public.availability (organisation_id);

create or replace function private.availability_before_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.membership_id := private.my_membership(new.organisation_id);
  if new.membership_id is null then
    raise exception 'You are not a member of this organisation.' using errcode = '42501';
  end if;
  return new;
end;
$$;
revoke all on function private.availability_before_insert() from public;
create trigger availability_before_insert before insert on public.availability
  for each row execute function private.availability_before_insert();

alter table public.availability enable row level security;
revoke all on public.availability from anon, authenticated;
grant select, delete on public.availability to authenticated;
grant insert (organisation_id, weekday, start_time, end_time, note) on public.availability to authenticated;

create policy "People see their own availability; rota managers see their team's"
  on public.availability for select to authenticated
  using (
    (select private.module_member(organisation_id, 'rota'))
    and (membership_id = (select private.my_membership(organisation_id))
         or ((select private.has_permission(organisation_id, 'rota.manage'))
             and private.can_view_member(membership_id, 'rota.manage')))
  );
create policy "People set their own availability"
  on public.availability for insert to authenticated
  with check ((select private.module_member(organisation_id, 'rota')));
create policy "People remove their own availability"
  on public.availability for delete to authenticated
  using (membership_id = (select private.my_membership(organisation_id)));

-- Working Time settings per person ------------------------------------------------
create table public.rota_people (
  membership_id uuid primary key,
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  wtr_opt_out boolean not null default false,
  opt_out_signed_on date,
  contracted_hours numeric(4, 1) check (contracted_hours is null or contracted_hours between 0 and 80),
  updated_at timestamptz not null default now(),
  foreign key (membership_id, organisation_id) references public.memberships (id, organisation_id) on delete cascade
);
comment on column public.rota_people.wtr_opt_out is
  'A written opt-out of the 48-hour average weekly limit has been signed (recorded by a manager; the document is kept outside F&B Hub).';
create index rota_people_org_idx on public.rota_people (organisation_id);
create trigger rota_people_audit after insert or update on public.rota_people
  for each row execute function private.audit_row_change('organisation_id');

alter table public.rota_people enable row level security;
revoke all on public.rota_people from anon, authenticated;
grant select on public.rota_people to authenticated;
grant insert (membership_id, organisation_id, wtr_opt_out, opt_out_signed_on, contracted_hours) on public.rota_people to authenticated;
grant update (wtr_opt_out, opt_out_signed_on, contracted_hours) on public.rota_people to authenticated;

create policy "People see their own settings; rota managers see their team's"
  on public.rota_people for select to authenticated
  using (
    (select private.module_member(organisation_id, 'rota'))
    and (membership_id = (select private.my_membership(organisation_id))
         or ((select private.has_permission(organisation_id, 'rota.manage'))
             and private.can_view_member(membership_id, 'rota.manage')))
  );
create policy "Rota managers record settings"
  on public.rota_people for insert to authenticated
  with check (
    (select private.module_member(organisation_id, 'rota'))
    and (select private.has_permission(organisation_id, 'rota.manage'))
    and private.can_manage_member(membership_id, 'rota.manage')
  );
create policy "Rota managers update settings"
  on public.rota_people for update to authenticated
  using (
    (select private.has_permission(organisation_id, 'rota.manage'))
    and private.can_manage_member(membership_id, 'rota.manage')
  )
  with check (true);

-- Switch the module on for existing workspaces and recommend it for all business types.
update public.business_templates
  set recommended_modules = array_append(recommended_modules, 'rota')
  where not ('rota' = any (recommended_modules));
insert into public.organisation_modules (organisation_id, module_key)
select o.id, 'rota' from public.organisations o
on conflict do nothing;
