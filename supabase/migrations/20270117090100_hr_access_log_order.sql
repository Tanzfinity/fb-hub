-- Taventra Hub · HR access log: lines written at the same moment always come in the same order, the newest first.
-- From 20270115200090 and 20270117042540; only the order changes.
do $$
declare
  f constant regprocedure := 'public.hr_access_log_list(uuid, integer)';
  o constant text := 'order by l.created_at desc';
  d text := pg_get_functiondef(f);
begin
  if position(o || E'\n' in d) = 0 then raise exception '% is not the expected version', f; end if;
  execute replace(d, o, 'order by l.created_at desc, l.id desc');
end;
$$;
