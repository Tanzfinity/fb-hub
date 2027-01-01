-- Rollback of 20270210100030_papers_reminder.sql: no reminder any more before papers that nobody checked are deleted. Nothing else changes.
do $p$
declare s text; v text;
begin
  s := pg_get_functiondef('private.action_items_for(uuid,text[])'::regprocedure);
  v := replace(s, '  -- HR: papers of new starters that nobody checked, soon deleted. The function decides who sees them.
  if v_all or ''starter_papers_unchecked'' = any (p_kinds) then
    return query select pa.* from private.hr_papers_attention(p_organisation_id) pa;
  end if;

', '');
  if v = s then raise exception 'action_items_for has changed: read it again.'; end if;
  execute v;
  s := pg_get_functiondef('private.action_kind_departments()'::regprocedure);
  v := replace(s, '
    (''starter_papers_unchecked'',     array[''team'']),', '');
  if v = s then raise exception 'action_kind_departments has changed: read it again.'; end if;
  execute v;
end $p$;
delete from private.action_kind_modules where kind = 'starter_papers_unchecked';
delete from public.action_item_states where kind = 'starter_papers_unchecked';
drop function private.hr_papers_attention(uuid);
drop function private.hr_paper_goes_on(timestamptz, date);
