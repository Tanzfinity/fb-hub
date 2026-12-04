-- Bug scan, second round (04/12/2026).
-- 7. Recurring tasks ---------------------------------------------------------------------
-- Done -> reopened -> done created a second next task each time; the next due time
-- was the old one plus a day (so a late task created one already overdue), and was
-- added in UTC, so a 09:00 task moved to 08:00 or 10:00 after a clock change.
create or replace function private.task_after_write()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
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
      v_next, new.assignee_id, new.assigned_role_id, new.recurrence, 'recurrence', new.id, new.created_by);
  end if;

  if new.assignee_id is not null and (tg_op = 'INSERT' or new.assignee_id is distinct from old.assignee_id) then
    perform private.notify(new.organisation_id, new.assignee_id, 'task.assigned',
      'New task: ' || new.title, coalesce(new.description, ''), '/tasks/' || new.id);
  end if;
  return new;
end;
$$;

