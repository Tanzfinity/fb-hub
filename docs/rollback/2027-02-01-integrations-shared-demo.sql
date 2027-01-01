-- Roll back 20270201100060_integrations_shared_demo.sql. No data is touched.
-- Afterwards a visitor of the shared example can change its connections again.
drop trigger if exists aa_shared_demo on public.integration_connections;

do $p$
declare
  d text := pg_get_functiondef('private.require_integration_connection(uuid)'::regprocedure);
  was constant text := $q$  if v.organisation_id = private.shared_demo() then
    raise exception 'This example business is shared by many visitors, so this can''t be changed here. Ask Taventra Hub for a demo of your own to try it.' using errcode = 'P0001', hint = 'shared_demo';
  end if;
$q$;
begin
  if (length(d) - length(replace(d, was, ''))) / length(was) <> 1 then raise exception 'private.require_integration_connection has changed: read it again.'; end if;
  execute replace(d, was, '');
end $p$;
