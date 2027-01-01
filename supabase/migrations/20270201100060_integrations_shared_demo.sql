-- Taventra Hub · The connections of the example business that visitors share are read-only for them, as its records of staff, pay and finance are (20270118030060).
-- Until now a visitor could switch a connection on or off, change its settings, add one, remove one and ask for a sync, for everybody who visits after them. A key could
-- not be stored: private.demo_stays_inside refuses that in every demo.
-- Refused twice: where a person's change of a connection begins, and on the table, which also covers a new connection and every other function. The builder, the jobs of the
-- service role and demos of one's own are as before: private.shared_demo_read_only looks at the person and at the mark of the shared demo.
-- It needs nothing of Finance Part 5, so it can go live before it, or without it. Roll back: docs/rollback/2027-02-01-integrations-shared-demo.sql

create trigger aa_shared_demo before insert or update or delete on public.integration_connections for each row execute function private.shared_demo_read_only();

-- before anything is written: a key is changed in the vault, where no trigger of ours stands
do $p$
declare
  d text := pg_get_functiondef('private.require_integration_connection(uuid)'::regprocedure);
  was constant text := E'  return v;\n';
begin
  if (length(d) - length(replace(d, was, ''))) / length(was) <> 1 then raise exception 'private.require_integration_connection has changed: read it again.'; end if;
  execute replace(d, was, $q$  if v.organisation_id = private.shared_demo() then
    raise exception 'This example business is shared by many visitors, so this can''t be changed here. Ask Taventra Hub for a demo of your own to try it.' using errcode = 'P0001', hint = 'shared_demo';
  end if;
$q$ || was);
end $p$;
