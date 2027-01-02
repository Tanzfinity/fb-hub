-- Roll back 20270211100025_fin_link_asked.sql, before 20270211100020_fin_link_reads.sql. No data is touched.
do $p$
declare s text := pg_get_functiondef('public.fin_unentered(uuid,uuid,date,date)'::regprocedure);
  a constant text := E'      and (b.anywhere or b.location_id is not null or not private.fin_accounts_are_part(p_org, null, b.month))\n'; b constant text := '';
begin
  if (length(s) - length(replace(s, a, ''))) <> length(a) then raise exception 'public.fin_unentered has changed: read it again.'; end if;
  execute replace(s, a, b);
end $p$;
