-- Rollback of 20270210100010_unsigned_days.sql: days of earlier months that nobody signed are only on the daily close of their own month again.
-- Put the app back first: it asks for fin_unsigned_days().
do $p$
declare s text; v text;
begin
  s := pg_get_functiondef('private.action_items_for(uuid,text[])'::regprocedure);
  v := replace(s, '  -- Finance: days of earlier months that this person can sign. The function decides.
  if v_all or ''day_unsigned'' = any (p_kinds) then
    return query select da.* from private.fin_days_attention(p_organisation_id) da;
  end if;

', '');
  if v = s then raise exception 'action_items_for has changed: read it again.'; end if;
  execute v;
  s := pg_get_functiondef('private.action_kind_departments()'::regprocedure);
  v := replace(s, '
    (''day_unsigned'',                 array[''mine'']),', '');
  if v = s then raise exception 'action_kind_departments has changed: read it again.'; end if;
  execute v;
end $p$;
delete from private.action_kind_modules where kind = 'day_unsigned';
delete from public.action_item_states where kind = 'day_unsigned';
drop function public.fin_unsigned_days(uuid, uuid, date);
drop function private.fin_days_attention(uuid);
drop function private.fin_unsigned_rows(uuid, uuid, date, timestamptz);
drop function private.fin_may_sign_days(uuid);
