-- F&B Hub · Redesign Stage D · Role templates and department-level access
--
-- Department scoping rule (one helper, used everywhere):
--   A record with no department is property-wide.
--   A record with a department is visible to managers who can see every
--   property (locations.access_all) or every department (departments.access_all),
--   or whose assignment at that property is either whole-property (no
--   department) or that same department.
-- Every existing assignment has no department, so nobody loses access today;
-- scoping starts when an owner assigns someone to a department.

insert into public.permissions (key, module_key, description) values
  ('departments.access_all', null, 'See every department at the properties they work at');

insert into public.role_templates (key, name, description, sort_order) values
  ('general_manager', 'General Manager', 'Runs a property: every department, approvals, people and briefings.', 25),
  ('department_manager', 'Department Manager', 'Runs one department: its tasks, checks, issues, team and briefings.', 35),
  ('duty_manager', 'Duty Manager', 'Runs a shift across the property: issues, handovers, tasks and briefings.', 38);

insert into public.role_template_permissions (role_key, permission_key)
select r.role_key, k.key
from (values
  ('owner', array['departments.access_all']),
  ('admin', array['departments.access_all']),
  ('manager', array['departments.access_all']),
  ('general_manager', array['departments.access_all','actions.resolve','briefings.publish','checklists.complete',
    'checklists.manage','handovers.acknowledge','handovers.write','incidents.manage','incidents.report',
    'people.manage','people.view','sops.approve','sops.edit','staff.manage','staff.view','tasks.manage']),
  ('department_manager', array['actions.resolve','briefings.publish','checklists.complete','checklists.manage',
    'handovers.acknowledge','handovers.write','incidents.manage','incidents.report','people.view',
    'sops.approve','sops.edit','staff.manage','staff.view','tasks.manage']),
  ('duty_manager', array['departments.access_all','actions.resolve','briefings.publish','checklists.complete',
    'handovers.acknowledge','handovers.write','incidents.manage','incidents.report','people.view',
    'staff.view','tasks.manage'])
) as r(role_key, keys)
cross join lateral unnest(r.keys) as k(key);

-- Existing organisations get the new roles and permissions too.
insert into public.roles (organisation_id, key, name, description, is_system)
select o.id, rt.key, rt.name, rt.description, true
from public.organisations o
cross join public.role_templates rt
where rt.key in ('general_manager', 'department_manager', 'duty_manager')
on conflict (organisation_id, key) do nothing;

insert into public.role_permissions (organisation_id, role_id, permission_key)
select r.organisation_id, r.id, rtp.permission_key
from public.roles r
join public.role_template_permissions rtp on rtp.role_key = r.key
where r.is_system
  and (r.key in ('general_manager', 'department_manager', 'duty_manager')
       or rtp.permission_key = 'departments.access_all')
on conflict do nothing;

-- The rule, for any person (used for notifications) ...
create or replace function private.person_can_access_department(org uuid, person uuid, loc uuid, dept uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select dept is null
    or exists (
      select 1
      from public.memberships m
      where m.organisation_id = org and m.user_id = person and m.status = 'active'
        and (
          exists (select 1 from public.role_permissions rp where rp.role_id = m.role_id
                  and rp.permission_key in ('locations.access_all', 'departments.access_all'))
          or exists (select 1 from public.employee_assignments ea
                     where ea.membership_id = m.id
                       and (loc is null or ea.location_id = loc)
                       and (ea.department_id is null or ea.department_id = dept))
        )
    );
$$;

-- ... and for the signed-in user (used by RLS).
create or replace function private.can_access_department(org uuid, loc uuid, dept uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.person_can_access_department(org, (select auth.uid()), loc, dept);
$$;

-- Notification recipients holding a permission who can see that property and department.
create or replace function private.members_with_permission_in(org uuid, perm text, loc uuid, dept uuid)
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select u from private.members_with_permission(org, perm, loc) as u
  where private.person_can_access_department(org, u, loc, dept);
$$;

revoke all on function private.person_can_access_department(uuid, uuid, uuid, uuid) from public;
revoke all on function private.can_access_department(uuid, uuid, uuid) from public;
revoke all on function private.members_with_permission_in(uuid, text, uuid, uuid) from public;
grant execute on function private.can_access_department(uuid, uuid, uuid) to authenticated;

-- Staff records: a manager without departments.access_all whose assignment is
-- for one department sees only people in that department at that property.
create or replace function private.can_view_member(p_membership uuid, p_perm text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.memberships target
    where target.id = p_membership
      and (
        target.user_id = (select auth.uid())
        or (
          private.has_permission(target.organisation_id, p_perm)
          and (
            private.has_permission(target.organisation_id, 'locations.access_all')
            or exists (
              select 1
              from public.employee_assignments mine
              join public.memberships me on me.id = mine.membership_id
                and me.user_id = (select auth.uid()) and me.status = 'active'
              join public.employee_assignments theirs on theirs.location_id = mine.location_id
              where theirs.membership_id = target.id
                and (mine.department_id is null
                     or theirs.department_id = mine.department_id
                     or private.has_permission(target.organisation_id, 'departments.access_all'))
            )
          )
        )
      )
  );
$$;

create or replace function private.can_manage_member(p_membership uuid, p_perm text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.memberships target
    where target.id = p_membership
      and private.has_permission(target.organisation_id, p_perm)
      and (
        private.has_permission(target.organisation_id, 'locations.access_all')
        or exists (
          select 1
          from public.employee_assignments mine
          join public.memberships me on me.id = mine.membership_id
            and me.user_id = (select auth.uid()) and me.status = 'active'
          join public.employee_assignments theirs on theirs.location_id = mine.location_id
          where theirs.membership_id = target.id
            and (mine.department_id is null
                 or theirs.department_id = mine.department_id
                 or private.has_permission(target.organisation_id, 'departments.access_all'))
        )
      )
  );
$$;

-- Tasks: optional department ------------------------------------------------------
alter table public.tasks add column department_id uuid;
alter table public.tasks add constraint tasks_department_fk
  foreign key (department_id, organisation_id) references public.departments (id, organisation_id)
  on delete set null (department_id);
create index tasks_department_idx on public.tasks (department_id);
grant insert (department_id), update (department_id) on public.tasks to authenticated;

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
  if new.department_id is not null and not exists (
    select 1 from public.departments d
    where d.id = new.department_id and d.location_id is not distinct from new.location_id
  ) then
    raise exception 'That department is not at the chosen property.' using errcode = 'P0001';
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
      or new.location_id is distinct from old.location_id or new.department_id is distinct from old.department_id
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

create or replace function private.task_after_write()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and new.status = 'done' and old.status = 'open' and new.recurrence <> 'none' then
    insert into public.tasks (organisation_id, location_id, department_id, title, description, priority, due_at,
      assignee_id, assigned_role_id, recurrence, source_type, source_id, created_by)
    values (new.organisation_id, new.location_id, new.department_id, new.title, new.description, new.priority,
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

drop policy "Members can view relevant tasks" on public.tasks;
drop policy "Members can create tasks" on public.tasks;
drop policy "Managers and assignees can update tasks" on public.tasks;

create policy "Members can view relevant tasks"
  on public.tasks for select to authenticated
  using (
    (select private.module_member(organisation_id, 'tasks'))
    and (location_id is null or (select private.can_access_location(organisation_id, location_id)))
    and (
      ((select private.has_permission(organisation_id, 'tasks.manage'))
       and private.can_access_department(organisation_id, location_id, department_id))
      or private.is_task_assignee(assignee_id, assigned_role_id)
      or created_by = (select auth.uid())
    )
  );
create policy "Members can create tasks"
  on public.tasks for insert to authenticated
  with check (
    (select private.module_member(organisation_id, 'tasks'))
    and (location_id is null or (select private.can_access_location(organisation_id, location_id)))
    and (
      ((select private.has_permission(organisation_id, 'tasks.manage'))
       and private.can_access_department(organisation_id, location_id, department_id))
      or (assignee_id = (select auth.uid()) and assigned_role_id is null)
    )
  );
create policy "Managers and assignees can update tasks"
  on public.tasks for update to authenticated
  using (
    (select private.module_member(organisation_id, 'tasks'))
    and (
      ((select private.has_permission(organisation_id, 'tasks.manage'))
       and private.can_access_department(organisation_id, location_id, department_id))
      or private.is_task_assignee(assignee_id, assigned_role_id)
    )
  )
  with check (
    (select private.module_member(organisation_id, 'tasks'))
    and (not (select private.has_permission(organisation_id, 'tasks.manage'))
         or private.is_task_assignee(assignee_id, assigned_role_id)
         or private.can_access_department(organisation_id, location_id, department_id))
  );

-- Handovers ------------------------------------------------------------------------
drop policy "Members can view handovers at their locations" on public.handovers;
drop policy "Incoming managers can acknowledge handovers" on public.handovers;

create policy "Members can view handovers at their locations"
  on public.handovers for select to authenticated
  using ((select private.module_member(organisation_id, 'handovers'))
         and (select private.can_access_location(organisation_id, location_id))
         and (author_id = (select auth.uid())
              or private.can_access_department(organisation_id, location_id, department_id)));
create policy "Incoming managers can acknowledge handovers"
  on public.handovers for update to authenticated
  using ((select private.module_member(organisation_id, 'handovers'))
         and (select private.has_permission(organisation_id, 'handovers.acknowledge'))
         and (select private.can_access_location(organisation_id, location_id))
         and private.can_access_department(organisation_id, location_id, department_id))
  with check ((select private.has_permission(organisation_id, 'handovers.acknowledge')));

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
  for v_user in select * from private.members_with_permission_in(new.organisation_id, 'handovers.acknowledge',
                                                                new.location_id, new.department_id) loop
    perform private.notify(new.organisation_id, v_user, 'handover.submitted',
      format('Handover: %s · %s', new.shift_label, v_location), coalesce(new.notes, ''), '/handovers/' || new.id);
  end loop;
  return new;
end;
$$;

-- Issues -----------------------------------------------------------------------------
drop policy "Reporters, owners and managers can view issues" on public.incident_reports;
drop policy "Managers and owners can update issues" on public.incident_reports;

create policy "Reporters, owners and managers can view issues"
  on public.incident_reports for select to authenticated
  using (
    (select private.module_member(organisation_id, 'incidents'))
    and (
      reported_by = (select auth.uid())
      or assigned_to = (select auth.uid())
      or ((select private.has_permission(organisation_id, 'incidents.manage'))
          and (select private.can_access_location(organisation_id, location_id))
          and private.can_access_department(organisation_id, location_id, department_id))
    )
  );
create policy "Managers and owners can update issues"
  on public.incident_reports for update to authenticated
  using (
    (select private.module_member(organisation_id, 'incidents'))
    and (
      assigned_to = (select auth.uid())
      or ((select private.has_permission(organisation_id, 'incidents.manage'))
          and (select private.can_access_location(organisation_id, location_id))
          and private.can_access_department(organisation_id, location_id, department_id))
    )
  )
  with check ((select private.module_member(organisation_id, 'incidents')));

create or replace function private.incident_after_insert()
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
  for v_user in select * from private.members_with_permission_in(new.organisation_id, 'incidents.manage',
                                                                new.location_id, new.department_id) loop
    perform private.notify(new.organisation_id, v_user,
      case when new.severity in ('high', 'critical') then 'incident.reported_urgent' else 'incident.reported' end,
      format('%sNew issue at %s: %s', case when new.severity in ('high', 'critical') then 'Urgent · ' else '' end,
             v_location, new.title),
      coalesce(new.description, ''), '/issues/' || new.id);
  end loop;
  return new;
end;
$$;
