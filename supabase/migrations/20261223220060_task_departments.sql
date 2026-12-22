-- Taventra Hub · A task is put in a department by people of that department (22/12/2026).
-- Before: anyone could file a task they gave themselves under any department at the property, and a
-- task manager who was also the assignee could move a task into any department.
-- Now the department has to be one the person works in or runs, or they cover the whole property. A
-- task without a department, or for the whole property, is not affected. A handover to another
-- department stays open to everyone: create_handover does not go through this policy.
-- The next copy of a repeating task is made by private.task_after_write as its owner, so finishing one
-- works for every assignee, whatever department it is in.
-- Previous definitions: policy 20261202121504_stage_d_roles_and_departments (set-based since
-- private.rls_rewrite()), private.task_before_write the same file.
-- Rollback: docs/rollback/2026-12-22-department-home-security-fixes.sql.

do $p$
begin
  execute 'alter policy "Members can create tasks" on public.tasks with check (' || private.rls_rewrite(
    'private.module_member(organisation_id, ''tasks''::text)'
    || ' AND (location_id IS NULL OR private.can_access_location(organisation_id, location_id))'
    || ' AND private.can_access_department(organisation_id, location_id, department_id)'
    || ' AND (private.has_permission(organisation_id, ''tasks.manage''::text)'
    || ' OR (assignee_id = (SELECT auth.uid()) AND assigned_role_id IS NULL))') || ')';
end;
$p$;

do $p$
declare
  v_def text := pg_get_functiondef('private.task_before_write()'::regprocedure);
  c_old constant text := '    if new.status = ''done'' and old.status <> ''done'' then';
begin
  if (length(v_def) - length(replace(v_def, c_old, ''))) <> length(c_old) then
    raise exception 'private.task_before_write has changed: the place for the check was not found once';
  end if;
  execute replace(v_def, c_old, '    -- Moving a task into a department takes someone who works in it, runs it or covers the property.
    if (select auth.uid()) is not null and new.department_id is not null
       and (new.department_id is distinct from old.department_id or new.location_id is distinct from old.location_id)
       and not coalesce(private.can_access_department(new.organisation_id, new.location_id, new.department_id), false) then
      raise exception ''Choose a department you work in or run.'' using errcode = ''42501'';
    end if;
' || c_old);
end;
$p$;
