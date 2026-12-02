-- F&B Hub · Redesign Stage C · Daily briefings
-- Managers publish a short pre-shift briefing; staff read it on their phone and
-- acknowledge it. Published briefings are immutable (they can only be archived).

insert into public.modules (key, name, description, category, depends_on, sort_order, status) values
  ('briefings', 'Daily Briefings',
   'Pre-shift briefings published by managers and acknowledged by staff on their phones.', 'operations', '{}', 84, 'available')
on conflict (key) do nothing;

insert into public.permissions (key, module_key, description) values
  ('briefings.publish', 'briefings', 'Publish daily briefings and see who has read them');

insert into public.role_template_permissions (role_key, permission_key)
select r.role_key, 'briefings.publish'
from (values ('owner'), ('admin'), ('manager'), ('supervisor')) as r(role_key);

insert into public.role_permissions (organisation_id, role_id, permission_key)
select r.organisation_id, r.id, 'briefings.publish'
from public.roles r
where r.is_system and r.key in ('owner', 'admin', 'manager', 'supervisor')
on conflict do nothing;

create table public.briefings (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  location_id uuid, -- null = every property
  department_id uuid, -- null = every department
  briefing_date date not null,
  title text not null check (char_length(btrim(title)) between 3 and 120),
  body text not null check (char_length(btrim(body)) between 1 and 4000),
  requires_ack boolean not null default true,
  published_by uuid not null default auth.uid() references public.profiles (id) on delete set null,
  published_at timestamptz not null default now(),
  archived_at timestamptz,
  unique (id, organisation_id),
  foreign key (location_id, organisation_id) references public.locations (id, organisation_id) on delete cascade,
  foreign key (department_id, organisation_id) references public.departments (id, organisation_id) on delete cascade
);

create table public.briefing_acknowledgements (
  briefing_id uuid not null,
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  acknowledged_at timestamptz not null default now(),
  primary key (briefing_id, user_id),
  foreign key (briefing_id, organisation_id) references public.briefings (id, organisation_id) on delete cascade
);

create index briefings_org_date_idx on public.briefings (organisation_id, briefing_date desc);
create index briefings_location_idx on public.briefings (location_id);
create index briefings_department_idx on public.briefings (department_id);
create index briefings_published_by_idx on public.briefings (published_by);
create index briefing_acks_org_idx on public.briefing_acknowledgements (organisation_id);
create index briefing_acks_user_idx on public.briefing_acknowledgements (user_id);

-- Is a briefing addressed to this person (by property and department)?
create or replace function private.briefing_audience(org uuid, loc uuid, dept uuid, person uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.memberships m
    where m.organisation_id = org and m.user_id = person and m.status = 'active'
      and (
        -- Whole-organisation briefing with no department: everyone.
        (loc is null and dept is null)
        -- Otherwise: people assigned there, plus anyone who can see every property
        -- (they need to know what their teams were told).
        or exists (select 1 from public.role_permissions a where a.role_id = m.role_id and a.permission_key = 'locations.access_all')
        or exists (
          select 1 from public.employee_assignments ea
          where ea.membership_id = m.id
            and (loc is null or ea.location_id = loc)
            and (dept is null or ea.department_id = dept)
        )
      )
  );
$$;

create or replace function private.briefing_before_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_today date := private.org_today(new.organisation_id);
begin
  new.published_by := (select auth.uid());
  new.published_at := now();
  new.archived_at := null;
  if new.briefing_date < v_today - 1 or new.briefing_date > v_today + 14 then
    raise exception 'Choose a date between yesterday and two weeks from today.' using errcode = 'P0001';
  end if;
  if new.department_id is not null and new.location_id is not null and not exists (
    select 1 from public.departments d where d.id = new.department_id and d.location_id = new.location_id
  ) then
    raise exception 'That department is not at the chosen property.' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

-- Only archiving is allowed after publication.
create or replace function private.briefing_before_update()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.archived_at is not null then
    raise exception 'This briefing has already been archived.' using errcode = 'P0001';
  end if;
  new.archived_at := now();
  return new;
end;
$$;

create or replace function private.briefing_after_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid;
begin
  for v_user in
    select m.user_id from public.memberships m
    where m.organisation_id = new.organisation_id and m.status = 'active'
      and private.briefing_audience(new.organisation_id, new.location_id, new.department_id, m.user_id)
  loop
    perform private.notify(new.organisation_id, v_user, 'briefing.published',
      'Briefing: ' || new.title, left(new.body, 300), '/briefings/' || new.id);
  end loop;
  return new;
end;
$$;

create or replace function private.briefing_ack_before_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.user_id := (select auth.uid());
  new.acknowledged_at := now();
  return new;
end;
$$;

revoke all on function private.briefing_audience(uuid, uuid, uuid, uuid) from public;
revoke all on function private.briefing_before_insert() from public;
revoke all on function private.briefing_before_update() from public;
revoke all on function private.briefing_after_insert() from public;
revoke all on function private.briefing_ack_before_insert() from public;
grant execute on function private.briefing_audience(uuid, uuid, uuid, uuid) to authenticated;

create trigger briefings_before_insert before insert on public.briefings
  for each row execute function private.briefing_before_insert();
create trigger briefings_before_update before update on public.briefings
  for each row execute function private.briefing_before_update();
create trigger briefings_after_insert after insert on public.briefings
  for each row execute function private.briefing_after_insert();
create trigger briefing_acks_before_insert before insert on public.briefing_acknowledgements
  for each row execute function private.briefing_ack_before_insert();
create trigger briefings_audit after insert or update on public.briefings
  for each row execute function private.audit_row_change('organisation_id');
create trigger briefing_acks_audit after insert on public.briefing_acknowledgements
  for each row execute function private.audit_row_change('organisation_id');

alter table public.briefings enable row level security;
alter table public.briefing_acknowledgements enable row level security;
revoke all on public.briefings, public.briefing_acknowledgements from anon, authenticated;
grant select on public.briefings, public.briefing_acknowledgements to authenticated;
grant insert (organisation_id, location_id, department_id, briefing_date, title, body, requires_ack)
  on public.briefings to authenticated;
grant update (archived_at) on public.briefings to authenticated;
grant insert (organisation_id, briefing_id) on public.briefing_acknowledgements to authenticated;

create policy "Staff can view briefings addressed to them"
  on public.briefings for select to authenticated
  using (
    (select private.module_member(organisation_id, 'briefings'))
    and (
      published_by = (select auth.uid())
      or (archived_at is null
          and (select private.briefing_audience(organisation_id, location_id, department_id, (select auth.uid()))))
      or ((select private.has_permission(organisation_id, 'briefings.publish'))
          and (location_id is null or (select private.can_access_location(organisation_id, location_id))))
    )
  );
create policy "Managers can publish briefings"
  on public.briefings for insert to authenticated
  with check (
    (select private.module_member(organisation_id, 'briefings'))
    and (select private.has_permission(organisation_id, 'briefings.publish'))
    and (case when location_id is null
              then (select private.has_permission(organisation_id, 'locations.access_all'))
              else (select private.can_access_location(organisation_id, location_id)) end)
  );
create policy "Managers can archive briefings"
  on public.briefings for update to authenticated
  using (
    (select private.module_member(organisation_id, 'briefings'))
    and (select private.has_permission(organisation_id, 'briefings.publish'))
    and (location_id is null or (select private.can_access_location(organisation_id, location_id)))
  )
  with check ((select private.has_permission(organisation_id, 'briefings.publish')));

create policy "People see their own acknowledgements; managers see who has read"
  on public.briefing_acknowledgements for select to authenticated
  using (
    user_id = (select auth.uid())
    or ((select private.has_permission(organisation_id, 'briefings.publish'))
        and exists (select 1 from public.briefings b where b.id = briefing_id))
  );
create policy "Staff can acknowledge briefings they can see"
  on public.briefing_acknowledgements for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and exists (
      select 1 from public.briefings b
      where b.id = briefing_id and b.organisation_id = briefing_acknowledgements.organisation_id
        and b.archived_at is null and b.requires_ack
    )
  );

update public.business_templates
  set recommended_modules = array_append(recommended_modules, 'briefings')
  where not ('briefings' = any (recommended_modules));
insert into public.organisation_modules (organisation_id, module_key)
select o.id, 'briefings' from public.organisations o
on conflict do nothing;
