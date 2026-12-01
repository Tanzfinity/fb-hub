-- F&B Hub · Phase 3 · Tasks and shift handovers

-- Tasks -------------------------------------------------------------------------
create table public.tasks (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  location_id uuid,
  title text not null check (char_length(btrim(title)) between 2 and 200),
  description text check (description is null or char_length(description) <= 2000),
  priority text not null default 'normal' check (priority in ('low', 'normal', 'high', 'urgent')),
  due_at timestamptz,
  assignee_id uuid references public.profiles (id) on delete set null,
  assigned_role_id uuid,
  recurrence text not null default 'none' check (recurrence in ('none', 'daily', 'weekly')),
  status text not null default 'open' check (status in ('open', 'done', 'cancelled')),
  completed_by uuid references auth.users (id) on delete set null,
  completed_at timestamptz,
  source_type text not null default 'manual' check (source_type in ('manual', 'handover', 'corrective_action', 'recurrence')),
  source_id uuid,
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, organisation_id),
  foreign key (location_id, organisation_id) references public.locations (id, organisation_id) on delete set null (location_id),
  foreign key (assigned_role_id, organisation_id) references public.roles (id, organisation_id) on delete set null (assigned_role_id),
  check (recurrence = 'none' or due_at is not null)
);

create table public.task_comments (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  task_id uuid not null,
  author_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  body text not null check (char_length(btrim(body)) between 1 and 2000),
  created_at timestamptz not null default now(),
  foreign key (task_id, organisation_id) references public.tasks (id, organisation_id) on delete cascade
);

create index tasks_org_status_idx on public.tasks (organisation_id, status, due_at);
create index tasks_assignee_idx on public.tasks (assignee_id);
create index tasks_role_idx on public.tasks (assigned_role_id);
create index tasks_location_idx on public.tasks (location_id);
create index task_comments_task_idx on public.task_comments (task_id);
create index task_comments_org_idx on public.task_comments (organisation_id);
create index task_comments_author_idx on public.task_comments (author_id);

create trigger tasks_set_updated_at before update on public.tasks
  for each row execute function private.set_updated_at();

-- Is the caller the assignee, or in the assigned role?
create or replace function private.is_task_assignee(p_assignee uuid, p_role uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_assignee = (select auth.uid())
    or (p_role is not null and exists (
      select 1 from public.memberships m
      where m.user_id = (select auth.uid()) and m.role_id = p_role and m.status = 'active'));
$$;
revoke all on function private.is_task_assignee(uuid, uuid) from public;
grant execute on function private.is_task_assignee(uuid, uuid) to authenticated;

create or replace function private.task_before_write()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_manager boolean := private.has_permission(new.organisation_id, 'tasks.manage');
begin
  if new.assignee_id is not null and not exists (
    select 1 from public.memberships
    where organisation_id = new.organisation_id and user_id = new.assignee_id and status = 'active'
  ) then
    raise exception 'The assignee must be an active member of this organisation.' using errcode = 'P0001';
  end if;

  if tg_op = 'UPDATE' then
    if old.status <> 'open' and new.status <> old.status and not v_manager then
      raise exception 'Only a manager can reopen a task.' using errcode = 'P0001';
    end if;
    -- Assignees who are not task managers may only change the status.
    if not v_manager and (
      new.title is distinct from old.title or new.description is distinct from old.description
      or new.priority is distinct from old.priority or new.due_at is distinct from old.due_at
      or new.assignee_id is distinct from old.assignee_id or new.assigned_role_id is distinct from old.assigned_role_id
      or new.location_id is distinct from old.location_id
    ) then
      raise exception 'You can only mark this task as done.' using errcode = 'P0001';
    end if;
    if new.status = 'done' and old.status <> 'done' then
      new.completed_by := (select auth.uid());
      new.completed_at := now();
    elsif new.status = 'open' then
      new.completed_by := null;
      new.completed_at := null;
    end if;
  end if;
  return new;
end;
$$;

-- Recurring tasks: completing one creates the next. Assignment notifies.
create or replace function private.task_after_write()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and new.status = 'done' and old.status = 'open' and new.recurrence <> 'none' then
    insert into public.tasks (organisation_id, location_id, title, description, priority, due_at,
      assignee_id, assigned_role_id, recurrence, source_type, source_id, created_by)
    values (new.organisation_id, new.location_id, new.title, new.description, new.priority,
      new.due_at + case new.recurrence when 'daily' then interval '1 day' else interval '7 days' end,
      new.assignee_id, new.assigned_role_id, new.recurrence, 'recurrence', new.id, new.created_by);
  end if;

  if new.assignee_id is not null and (tg_op = 'INSERT' or new.assignee_id is distinct from old.assignee_id) then
    perform private.notify(new.organisation_id, new.assignee_id, 'task.assigned',
      'New task: ' || new.title, coalesce(new.description, ''), '/tasks/' || new.id);
  end if;
  return new;
end;
$$;

revoke all on function private.task_before_write() from public;
revoke all on function private.task_after_write() from public;

create trigger tasks_before_write before insert or update on public.tasks
  for each row execute function private.task_before_write();
create trigger tasks_after_write after insert or update on public.tasks
  for each row execute function private.task_after_write();
create trigger tasks_audit after insert or update on public.tasks
  for each row execute function private.audit_row_change('organisation_id');

alter table public.tasks enable row level security;
alter table public.task_comments enable row level security;
revoke all on public.tasks, public.task_comments from anon, authenticated;
grant select on public.tasks, public.task_comments to authenticated;
grant insert (organisation_id, location_id, title, description, priority, due_at, assignee_id,
  assigned_role_id, recurrence, source_type, source_id) on public.tasks to authenticated;
grant update (location_id, title, description, priority, due_at, assignee_id, assigned_role_id,
  recurrence, status) on public.tasks to authenticated;
grant insert (organisation_id, task_id, body) on public.task_comments to authenticated;

-- Task managers see all tasks at their locations; others see tasks assigned to them
-- (directly or via role) and tasks they created.
create policy "Members can view relevant tasks"
  on public.tasks for select to authenticated
  using (
    (select private.module_member(organisation_id, 'tasks'))
    and (location_id is null or (select private.can_access_location(organisation_id, location_id)))
    and (
      (select private.has_permission(organisation_id, 'tasks.manage'))
      or private.is_task_assignee(assignee_id, assigned_role_id)
      or created_by = (select auth.uid())
    )
  );

-- Managers create any task; everyone else can only create a task for themselves.
create policy "Members can create tasks"
  on public.tasks for insert to authenticated
  with check (
    (select private.module_member(organisation_id, 'tasks'))
    and (location_id is null or (select private.can_access_location(organisation_id, location_id)))
    and (
      (select private.has_permission(organisation_id, 'tasks.manage'))
      or (assignee_id = (select auth.uid()) and assigned_role_id is null)
    )
  );

create policy "Managers and assignees can update tasks"
  on public.tasks for update to authenticated
  using (
    (select private.module_member(organisation_id, 'tasks'))
    and (
      (select private.has_permission(organisation_id, 'tasks.manage'))
      or private.is_task_assignee(assignee_id, assigned_role_id)
    )
  )
  with check ((select private.module_member(organisation_id, 'tasks')));

create policy "Members can read comments on tasks they can see"
  on public.task_comments for select to authenticated
  using (exists (select 1 from public.tasks t where t.id = task_id));
create policy "Members can comment on tasks they can see"
  on public.task_comments for insert to authenticated
  with check (author_id = (select auth.uid()) and exists (select 1 from public.tasks t where t.id = task_id));

-- Shift handovers ---------------------------------------------------------------
create table public.handovers (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  location_id uuid not null,
  department_id uuid,
  shift_label text not null check (char_length(btrim(shift_label)) between 1 and 60),
  notes text check (notes is null or char_length(notes) <= 2000),
  author_id uuid not null default auth.uid() references public.profiles (id) on delete set null,
  submitted_at timestamptz not null default now(),
  acknowledged_by uuid references auth.users (id) on delete set null,
  acknowledged_at timestamptz,
  unique (id, organisation_id),
  foreign key (location_id, organisation_id) references public.locations (id, organisation_id) on delete cascade,
  foreign key (department_id, organisation_id) references public.departments (id, organisation_id) on delete set null (department_id)
);

create table public.handover_items (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  handover_id uuid not null,
  kind text not null default 'note' check (kind in ('note', 'incident', 'maintenance', 'stock', 'guest', 'task')),
  body text not null check (char_length(btrim(body)) between 1 and 1000),
  severity text not null default 'normal' check (severity in ('normal', 'important', 'urgent')),
  status text not null default 'open' check (status in ('open', 'resolved')),
  resolved_by uuid references auth.users (id) on delete set null,
  resolved_at timestamptz,
  converted_task_id uuid,
  created_at timestamptz not null default now(),
  foreign key (handover_id, organisation_id) references public.handovers (id, organisation_id) on delete cascade,
  foreign key (converted_task_id, organisation_id) references public.tasks (id, organisation_id)
    on delete set null (converted_task_id)
);

create index handovers_org_location_idx on public.handovers (organisation_id, location_id, submitted_at desc);
create index handovers_location_idx on public.handovers (location_id);
create index handovers_department_idx on public.handovers (department_id);
create index handovers_author_idx on public.handovers (author_id);
create index handover_items_handover_idx on public.handover_items (handover_id);
create index handover_items_org_status_idx on public.handover_items (organisation_id, status);
create index handover_items_task_idx on public.handover_items (converted_task_id);

create or replace function private.handover_before_update()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.acknowledged_at is not null then
    raise exception 'This handover has already been acknowledged.' using errcode = 'P0001';
  end if;
  if old.author_id = (select auth.uid()) then
    raise exception 'The incoming manager must acknowledge the handover, not its author.' using errcode = 'P0001';
  end if;
  new.acknowledged_by := (select auth.uid());
  new.acknowledged_at := now();
  return new;
end;
$$;

create or replace function private.handover_item_before_update()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = 'resolved' and old.status = 'open' then
    new.resolved_by := (select auth.uid());
    new.resolved_at := now();
  elsif new.status = 'open' and old.status = 'resolved' then
    new.resolved_by := null;
    new.resolved_at := null;
  end if;
  return new;
end;
$$;

create or replace function private.handover_after_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid;
  v_location text;
begin
  select name into v_location from public.locations where id = new.location_id;
  for v_user in select * from private.members_with_permission(new.organisation_id, 'handovers.acknowledge', new.location_id) loop
    perform private.notify(new.organisation_id, v_user, 'handover.submitted',
      format('Handover: %s · %s', new.shift_label, v_location), coalesce(new.notes, ''), '/handovers/' || new.id);
  end loop;
  return new;
end;
$$;

revoke all on function private.handover_before_update() from public;
revoke all on function private.handover_item_before_update() from public;
revoke all on function private.handover_after_insert() from public;

create trigger handovers_before_update before update on public.handovers
  for each row execute function private.handover_before_update();
create trigger handovers_after_insert after insert on public.handovers
  for each row execute function private.handover_after_insert();
create trigger handover_items_before_update before update on public.handover_items
  for each row execute function private.handover_item_before_update();
create trigger handovers_audit after insert or update on public.handovers
  for each row execute function private.audit_row_change('organisation_id');
create trigger handover_items_audit after insert or update on public.handover_items
  for each row execute function private.audit_row_change('organisation_id');

alter table public.handovers enable row level security;
alter table public.handover_items enable row level security;
revoke all on public.handovers, public.handover_items from anon, authenticated;
grant select on public.handovers, public.handover_items to authenticated;
grant insert (organisation_id, location_id, department_id, shift_label, notes) on public.handovers to authenticated;
grant update (acknowledged_at) on public.handovers to authenticated;
grant insert (organisation_id, handover_id, kind, body, severity) on public.handover_items to authenticated;
grant update (status, converted_task_id) on public.handover_items to authenticated;

create policy "Members can view handovers at their locations"
  on public.handovers for select to authenticated
  using ((select private.module_member(organisation_id, 'handovers'))
         and (select private.can_access_location(organisation_id, location_id)));
create policy "Staff can write handovers at their locations"
  on public.handovers for insert to authenticated
  with check (
    (select private.module_member(organisation_id, 'handovers'))
    and (select private.has_permission(organisation_id, 'handovers.write'))
    and (select private.can_access_location(organisation_id, location_id))
  );
create policy "Incoming managers can acknowledge handovers"
  on public.handovers for update to authenticated
  using ((select private.module_member(organisation_id, 'handovers'))
         and (select private.has_permission(organisation_id, 'handovers.acknowledge'))
         and (select private.can_access_location(organisation_id, location_id)))
  with check ((select private.has_permission(organisation_id, 'handovers.acknowledge')));

create policy "Members can view items of visible handovers"
  on public.handover_items for select to authenticated
  using (exists (select 1 from public.handovers h where h.id = handover_id));
create policy "Authors can add items to their handovers"
  on public.handover_items for insert to authenticated
  with check (exists (
    select 1 from public.handovers h
    where h.id = handover_id and h.author_id = (select auth.uid()) and h.acknowledged_at is null
  ));
create policy "Shift staff can resolve handover items"
  on public.handover_items for update to authenticated
  using (
    ((select private.has_permission(organisation_id, 'handovers.write'))
     or (select private.has_permission(organisation_id, 'handovers.acknowledge')))
    and exists (select 1 from public.handovers h where h.id = handover_id)
  )
  with check (exists (select 1 from public.handovers h where h.id = handover_id));
