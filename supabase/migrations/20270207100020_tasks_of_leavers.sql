-- Taventra Hub · A task of somebody who left can be finished, cancelled or given to another person.
-- Before: every change checked that the person is active, so the task stayed open for good. The next copy of a repeating task is for nobody when they left.
-- Roll back: docs/rollback/2027-02-07-tasks-of-leavers.sql
do $p$
declare
  d text := pg_get_functiondef('private.task_before_write()'::regprocedure);
  was1 constant text := $q$  if new.assignee_id is not null and not exists ($q$;
  now1 constant text := $q$  -- Checked when the task is given to somebody: a task of a person who left can still be finished, cancelled or given to another.
  if new.assignee_id is not null and (tg_op = 'INSERT' or new.assignee_id is distinct from old.assignee_id) and not exists ($q$;
begin
  if (length(d) - length(replace(d, was1, ''))) / length(was1) <> 1 then raise exception 'private.task_before_write has changed: read it again.'; end if;
  d := replace(d, was1, now1);
  execute d;
end $p$;

do $p$
declare
  d text := pg_get_functiondef('private.task_after_write()'::regprocedure);
  was1 constant text := $q$v_next, new.assignee_id, new.assigned_role_id$q$;
  now1 constant text := $q$v_next,
      -- somebody who left doesn't get the next one: it is for nobody until a manager gives it to a person
      (select m.user_id from public.memberships m where m.organisation_id = new.organisation_id and m.user_id = new.assignee_id and m.status = 'active'),
      new.assigned_role_id$q$;
begin
  if (length(d) - length(replace(d, was1, ''))) / length(was1) <> 1 then raise exception 'private.task_after_write has changed: read it again.'; end if;
  d := replace(d, was1, now1);
  execute d;
end $p$;
