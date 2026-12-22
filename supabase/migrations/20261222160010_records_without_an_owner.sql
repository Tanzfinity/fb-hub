-- Taventra Hub · Records nobody owns are changed by managers only (22/12/2026).
--
-- The same fault as 20261222160000 (repairs), in six more functions. "assigned_to = auth.uid()" is null, not
-- false, when nobody is assigned (or the person's account has been deleted), and the check that follows does not
-- stop on null. So any member of the same business who called the function could act on a record without an owner,
-- at any property. Other businesses were always refused.
--   au_set_action_status  close an audit action nobody is assigned to
--   ev_set_task_done      tick an event task nobody is assigned to
--   au_cancel_run, st_cancel_stocktake, ev_withdraw_menu, fnb_add_refusal_note
--                         only when the account of the person who made the record has been deleted
-- Only that comparison changes, in the function as it stands; the patch stops if the text is not found once.
-- Grants, owners and search_path are kept by CREATE OR REPLACE.
-- Tests: supabase/tests/records_without_owner_test.sql.
do $patch$
declare
  r record;
  v_def text;
begin
  for r in select * from (values
    ('public.au_set_action_status(uuid, text, text, text)', 'a.assigned_to = (select auth.uid())'),
    ('public.ev_set_task_done(uuid, uuid, boolean)', 't.assignee_id = (select auth.uid())'),
    ('public.au_cancel_run(uuid)', 'r.started_by = (select auth.uid())'),
    ('public.st_cancel_stocktake(uuid, uuid)', 's.started_by = (select auth.uid())'),
    ('public.ev_withdraw_menu(uuid, uuid)', 'm.uploaded_by = v_uid'),
    ('public.fnb_add_refusal_note(uuid, uuid, text)', 'v.recorded_by = (select auth.uid())')
  ) v(fn, guard) loop
    v_def := pg_get_functiondef(r.fn::regprocedure);
    if length(v_def) - length(replace(v_def, r.guard, '')) <> length(r.guard) then
      raise exception '%: expected text not found once', r.fn;
    end if;
    execute replace(v_def, r.guard, 'coalesce(' || r.guard || ', false)');
  end loop;
end;
$patch$;
