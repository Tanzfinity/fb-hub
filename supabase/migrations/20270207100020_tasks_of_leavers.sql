-- Taventra Hub · A task of somebody who left can be finished, cancelled or given to another person.
-- Before: every change checked that the person is active, so the task stayed open for good. The next copy of a repeating task is for nobody when they left.
-- Roll back: docs/rollback/2027-02-07-tasks-of-leavers.sql
CREATE OR REPLACE FUNCTION private.task_before_write()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_manager boolean := private.has_permission(new.organisation_id, 'tasks.manage');
begin
  -- Somebody was erased: only their name leaves the record.
  if tg_op = 'UPDATE' and private.only_person_gone(to_jsonb(old), to_jsonb(new), '{assignee_id,completed_by,created_by}') then return new; end if;
  -- Checked when the task is given to somebody: a task of a person who left can still be finished, cancelled or given to another.
  if new.assignee_id is not null and (tg_op = 'INSERT' or new.assignee_id is distinct from old.assignee_id) and not exists (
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
    -- Moving a task into a department takes someone who works in it, runs it or covers the property.
    if (select auth.uid()) is not null and new.department_id is not null
       and (new.department_id is distinct from old.department_id or new.location_id is distinct from old.location_id)
       and not coalesce(private.can_access_department(new.organisation_id, new.location_id, new.department_id), false) then
      raise exception 'Choose a department you work in or run.' using errcode = '42501';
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
$function$
;

CREATE OR REPLACE FUNCTION private.task_after_write()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_tz text;
  v_step interval;
  v_local timestamp;
  v_next timestamptz;
begin
  if tg_op = 'UPDATE' and new.status = 'done' and old.status = 'open' and new.recurrence <> 'none'
     and not exists (select 1 from public.tasks x
                     where x.source_type = 'recurrence' and x.source_id = new.id) then
    if new.due_at is not null then
      select coalesce(o.timezone, 'Europe/London') into v_tz from public.organisations o where o.id = new.organisation_id;
      v_step := case new.recurrence when 'daily' then interval '1 day' else interval '7 days' end;
      v_local := new.due_at at time zone v_tz;
      loop
        v_local := v_local + v_step; -- same local clock time, whatever the clocks did
        v_next := v_local at time zone v_tz;
        exit when v_next > now();
      end loop;
    end if;
    insert into public.tasks (organisation_id, location_id, department_id, title, description, priority, due_at,
      assignee_id, assigned_role_id, recurrence, source_type, source_id, created_by)
    values (new.organisation_id, new.location_id, new.department_id, new.title, new.description, new.priority,
      v_next,
      -- somebody who left doesn't get the next one: it is for nobody until a manager gives it to a person
      (select m.user_id from public.memberships m where m.organisation_id = new.organisation_id and m.user_id = new.assignee_id and m.status = 'active'),
      new.assigned_role_id, new.recurrence, 'recurrence', new.id, new.created_by);
  end if;
  if new.assignee_id is not null and (tg_op = 'INSERT' or new.assignee_id is distinct from old.assignee_id) then
    perform private.notify(new.organisation_id, new.assignee_id, 'task.assigned',
      'New task: ' || new.title, coalesce(new.description, ''), '/tasks/' || new.id);
  end if;
  return new;
end;
$function$
;
