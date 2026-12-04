-- Taventra Hub · table grants regression test (bug fix, 04/12/2026).
-- No table in public or private may keep Supabase's default grants: anon gets
-- nothing, nobody but the owner can TRUNCATE (RLS does not stop it), and only
-- the listed tables grant UPDATE on the whole row to signed-in users.
-- Read-only. success → "TABLE GRANTS TESTS PASSED". Any database.
do $t$
declare bad text; passed int := 0;
begin
  -- T1 anon has no privilege on any table
  select string_agg(n.nspname || '.' || c.relname, ', ') into bad
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname in ('public', 'private') and c.relkind in ('r', 'v', 'm', 'p')
    and has_table_privilege('anon', c.oid, 'select,insert,update,delete,truncate,references,trigger');
  if bad is not null then raise exception 'TABLE GRANTS TEST FAILED: T1 anon can use %', bad; end if;
  passed := passed + 1;

  -- T2 signed-in users can't TRUNCATE, or add triggers/references, anywhere
  select string_agg(n.nspname || '.' || c.relname, ', ') into bad
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname in ('public', 'private') and c.relkind in ('r', 'p')
    and has_table_privilege('authenticated', c.oid, 'truncate,references,trigger');
  if bad is not null then raise exception 'TABLE GRANTS TEST FAILED: T2 authenticated can truncate %', bad; end if;
  passed := passed + 1;

  -- T3 whole-row UPDATE only where deliberately granted
  select string_agg(n.nspname || '.' || c.relname, ', ') into bad
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname in ('public', 'private') and c.relkind in ('r', 'p')
    and has_table_privilege('authenticated', c.oid, 'update')
    and c.relname not in ('action_item_states', 'action_settings');
  if bad is not null then raise exception 'TABLE GRANTS TEST FAILED: T3 whole-row update on %', bad; end if;
  passed := passed + 1;

  raise exception 'TABLE GRANTS TESTS PASSED (%/3)', passed;
end;
$t$;
