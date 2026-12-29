-- Taventra Hub · Roll back of 20270117085040_erasing_never_stops.
-- What comes back with it: nobody can be erased once somebody who ever approved hours, had a shift in a locked week or decided a leave request is due.
do $rb$
declare r record;
begin
  for r in select p.oid, pg_get_functiondef(p.oid) as d from pg_proc p where p.pronamespace = 'private'::regnamespace and p.prosrc like '%private.only_person_gone(to_jsonb(old)%' loop
    execute regexp_replace(r.d, E'  -- Somebody was erased: only their name leaves the record\\.\n  if tg_op = ''UPDATE'' and private\\.only_person_gone[^\n]*\n', '');
  end loop;
end;
$rb$;
drop function private.only_person_gone(jsonb, jsonb, text[]);
