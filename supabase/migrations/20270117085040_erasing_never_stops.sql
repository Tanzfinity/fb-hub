-- Erasing somebody ten years after they were deleted (private.purge_deleted_members) stopped, for every
-- business on that night, at the first record they once had a hand in and that is closed since: a shift in
-- a locked week, hours they had approved, a finished checklist, a leave request they had decided. The
-- database empties the person's name out of such a record itself, and these checks took that for somebody
-- changing it. Two records also changed: an unread handover became read, a live briefing was archived.
--
-- Now the one change let through is that one: a named column goes from somebody who is no longer there to
-- nobody, and nothing else in the record moves. With the person still there it is refused as before, so
-- nobody can use it to take a name out.
create function private.only_person_gone(p_old jsonb, p_new jsonb, p_columns text[])
returns boolean
language sql stable security definer set search_path = '' as $$
  select count(*) > 0 and bool_and(
      c.key = any (p_columns) and p_new -> c.key = 'null'::jsonb
      and private.try_uuid(c.value #>> '{}') is not null
      and not exists (select 1 from auth.users u where u.id = private.try_uuid(c.value #>> '{}'))
      and not exists (select 1 from public.memberships m where m.id = private.try_uuid(c.value #>> '{}')))
  from jsonb_each(p_old) c where p_new -> c.key is distinct from c.value;
$$;
revoke all on function private.only_person_gone(jsonb, jsonb, text[]) from public, anon, authenticated;

-- Each function keeps its latest text; the way out comes first in it. The two after-write functions would
-- otherwise carry out an old swap or claim again.
do $m$
declare r record; d text; e text;
begin
  for r in select * from (values
    ('shift_week_lock', '{membership_id,created_by}'), ('shift_before_write', '{membership_id,created_by}'),
    ('time_entry_before_update', '{approved_by,edited_by}'),
    ('shift_claim_before_write', '{decided_by}'), ('shift_claim_after_write', '{decided_by}'),
    ('shift_swap_before_write', '{decided_by}'), ('shift_swap_after_write', '{decided_by}'),
    ('leave_request_events_immutable', '{actor_membership_id}'),
    ('checklist_run_before_update', '{started_by,completed_by}'), ('corrective_action_before_update', '{created_by,resolved_by}'),
    ('handover_before_update', '{author_id,acknowledged_by}'), ('briefing_before_update', '{published_by}'),
    ('task_before_write', '{assignee_id,completed_by,created_by}'), ('incident_before_update', '{assigned_to,reported_by,resolved_by}'),
    ('fs_haccp_version_guard', '{created_by,published_by}'), ('fs_cleaning_task_before_write', '{created_by}'),
    ('spa_access_log_no_update', '{actor_id}')
  ) x(fn, cols) loop
    d := pg_get_functiondef(('private.' || r.fn || '()')::regprocedure);
    e := regexp_replace(d, E'\nbegin\n', E'\nbegin\n  -- Somebody was erased: only their name leaves the record.\n  if tg_op = ''UPDATE'' and private.only_person_gone(to_jsonb(old), to_jsonb(new), ''' || r.cols || E''') then return new; end if;\n');
    if e = d then raise exception '% is not the expected version; nothing changed.', r.fn; end if;
    execute e;
  end loop;
end;
$m$;
