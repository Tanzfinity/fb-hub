-- The Finance overview took 4 to 5 seconds on live. The same answers with less work:
--
--   * public.fin_unentered() asked private.fin_source() where each budgeted cost comes from, about 900 times for a year, and every
--     time that looks up which modules are on. It only needs to know whether the business chose "none", which is a row it wrote itself:
--     private.fin_source() never answers "none" by default.
--   * private.fin_asset_rows() worked out each item's month twice, for the amount and for the filter.
-- Both are patched from the versions in the database. No answer changes.
-- Test: supabase/tests/fin_overview_speed_test.sql

create function private.fin_source_none(p_org uuid, p_location uuid, p_figure text, p_day date) returns boolean
language sql stable security definer set search_path = ''
as $$
  -- the same row that private.fin_source() takes as chosen
  select coalesce((select x.owner from private.fin_sources x
                   where x.organisation_id = p_org and x.location_id = p_location and x.figure = p_figure and x.from_day <= p_day
                   order by x.from_day desc limit 1), '') = 'none';
$$;
revoke all on function private.fin_source_none(uuid, uuid, text, date) from public, anon, authenticated, service_role;

do $p$
declare s text; v text;
begin
  s := pg_get_functiondef('public.fin_unentered(uuid,uuid,date,date)'::regprocedure);
  v := replace(s, 'select 1 from z cross join lateral private.fin_source(p_org, z.location_id, coalesce(private.fin_line_figure(b.line), ''''), z.month) s
              where z.month = b.month and z.location_id is not null and s.owner <> ''none'' and',
    'select 1 from z
              where z.month = b.month and z.location_id is not null and not private.fin_source_none(p_org, z.location_id, private.fin_line_figure(b.line), z.month) and');
  if v = s then raise exception 'fin_unentered has changed: read it again (1).'; end if;
  s := v;
  v := replace(s, 'coalesce((select s.owner from private.fin_source(p_org, b.location_id, private.fin_line_figure(b.line), b.month) s), '''') <> ''none''',
    'not private.fin_source_none(p_org, b.location_id, private.fin_line_figure(b.line), b.month)');
  if v = s then raise exception 'fin_unentered has changed: read it again (2).'; end if;
  execute v;

  s := pg_get_functiondef('private.fin_asset_rows(uuid,uuid,date)'::regprocedure);
  v := replace(s, '''depreciation'' end, private.fin_asset_month(a.x, p_month)
  from a where a.place is not distinct from p_location and private.fin_asset_month(a.x, p_month) <> 0',
    '''depreciation'' end, k.pence
  from a cross join lateral (select private.fin_asset_month(a.x, p_month) as pence offset 0) k   -- offset 0: worked out once
  where a.place is not distinct from p_location and k.pence <> 0');
  if v = s then raise exception 'fin_asset_rows has changed: read it again.'; end if;
  execute v;
end $p$;
