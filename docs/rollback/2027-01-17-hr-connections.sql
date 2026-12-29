-- Taventra Hub · Roll back of HR Stage H "Connections to other companies" (20270117080100 to 20270117080400, and the review's 20270117085010 to 20270117085030).
-- Put the app back to its earlier version first: the new screens call these functions. Run from the top: the last migration comes off first.
-- What is lost: which details were allowed and by whom, the history of what was sent (counts only), and whatever waits to be accepted.
-- HR connections are deleted, with their credentials: disconnect them in the app first, so that nothing of theirs stays in Vault.

do $$
begin
  if exists (select 1 from public.integration_connections where kind in ('pension', 'job_board', 'applicant_system', 'health_scheme') and credential_secret_id is not null) then
    raise exception 'Disconnect the HR connections first: one still has a credential in Vault. Nothing changed.';
  end if;
end;
$$;

-- 20270117085030_hr_partner_old_batches, 20270117085020_hr_partner_one_answer and 20270117085010_hr_partner_given_before only replaced
-- functions that are dropped below, so they need nothing of their own.

-- 20270117080400_hr_partner_inbox and 20270117080300_hr_partner_outbox
create or replace function private.integration_purge()
returns void
language sql security definer set search_path = '' as $$
  delete from public.integration_webhook_events where received_at < now() - interval '30 days';
  delete from public.integration_sync_runs
  where finished_at is not null and finished_at < now() - interval '90 days';
$$;
do $rb$
declare d text := pg_get_functiondef('public.integration_retry_run(uuid,integer)'::regprocedure); e text;
begin
  e := replace(replace(replace(d, ' and n.hr_batch_id is not distinct from r.hr_batch_id', ''), 'retry_of, hr_batch_id)', 'retry_of)'), 'r.id, r.hr_batch_id)', 'r.id)');
  if position('hr_batch_id' in d) = 0 or position('hr_batch_id' in e) > 0 then raise exception 'integration_retry_run is not the expected version; nothing changed.'; end if;
  execute e;
end;
$rb$;
drop trigger hr_partner_disconnected on public.integration_connections;
alter table public.integration_sync_runs drop column hr_batch_id;
do $$
declare f regprocedure;
begin
  -- Functions first: some take a row of these tables. Those of the triggers go after the tables.
  for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname in ('public', 'private') and p.proname ~ '^(tg_|require_)?hr_partner' and p.prorettype <> 'trigger'::regtype loop
    execute format('drop function %s', f);
  end loop;
  drop table private.hr_partner_inbox, private.hr_partner_outbox, private.hr_partner_batches;
  -- 20270117080200_hr_partner_fields
  drop table private.hr_partner_choices, private.hr_partner_shape;
  for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'private' and p.proname ~ '^tg_hr_partner' loop
    execute format('drop function %s', f);
  end loop;
end;
$$;
drop function private.hr_uuid(text);
-- The access log's words stay: lines in the log use them.

-- 20270117080100_hr_partner_kinds
delete from public.integration_connections where kind in ('pension', 'job_board', 'applicant_system', 'health_scheme');
delete from private.integration_providers where key in ('mock_pension', 'mock_job_board', 'mock_applicant_system', 'mock_health_scheme');
alter table private.integration_providers drop column supports_sending;
alter table private.integration_providers drop constraint integration_providers_kind_check;
alter table private.integration_providers add constraint integration_providers_kind_check
  check (kind in ('pms', 'epos', 'reservations', 'spa_booking', 'accounting', 'payroll', 'hr', 'comms'));
alter table public.integration_connections drop constraint integration_connections_kind_check;
alter table public.integration_connections add constraint integration_connections_kind_check
  check (kind in ('pms', 'epos', 'reservations', 'spa_booking', 'accounting', 'payroll', 'hr', 'comms'));
