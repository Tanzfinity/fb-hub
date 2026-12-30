-- Taventra Hub · Undoes 20270123010020: the Finance overview is slow again. No record is touched.
do $p$
declare s text; v text;
begin
  s := pg_get_functiondef('public.fin_unentered(uuid,uuid,date,date)'::regprocedure);
  v := replace(s, 'select 1 from z
              where z.month = b.month and z.location_id is not null and not private.fin_source_none(p_org, z.location_id, private.fin_line_figure(b.line), z.month) and',
    'select 1 from z cross join lateral private.fin_source(p_org, z.location_id, coalesce(private.fin_line_figure(b.line), ''''), z.month) s
              where z.month = b.month and z.location_id is not null and s.owner <> ''none'' and');
  if v = s then raise exception 'fin_unentered has changed: read it again (1).'; end if;
  s := v;
  v := replace(s, 'not private.fin_source_none(p_org, b.location_id, private.fin_line_figure(b.line), b.month)',
    'coalesce((select s.owner from private.fin_source(p_org, b.location_id, private.fin_line_figure(b.line), b.month) s), '''') <> ''none''');
  if v = s then raise exception 'fin_unentered has changed: read it again (2).'; end if;
  execute v;

  s := pg_get_functiondef('private.fin_asset_rows(uuid,uuid,date)'::regprocedure);
  v := replace(s, '''depreciation'' end, k.pence
  from a cross join lateral (select private.fin_asset_month(a.x, p_month) as pence offset 0) k   -- offset 0: worked out once
  where a.place is not distinct from p_location and k.pence <> 0',
    '''depreciation'' end, private.fin_asset_month(a.x, p_month)
  from a where a.place is not distinct from p_location and private.fin_asset_month(a.x, p_month) <> 0');
  if v = s then raise exception 'fin_asset_rows has changed: read it again.'; end if;
  execute v;
end $p$;
drop function private.fin_source_none(uuid, uuid, text, date);
