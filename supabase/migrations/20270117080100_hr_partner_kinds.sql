-- Taventra Hub · Companies that HR works with: four new kinds of integration, and sending (plan "HR: the 7 pillars", task 23).
--
--  * The integrations framework (20261209400000 onwards) knew payroll and hr. Now also pension, job_board, applicant_system and
--    health_scheme, in both lists.
--  * supports_sending: Taventra Hub can send to this one, not only read from it.
--  * Four practice (mock) companies, switched off like the ones of today. They call nobody and hold made-up people only. No real
--    company is named, chosen or contacted: each one needs its own reviewed migration.
-- Test: supabase/tests/hr_partners_test.sql. Rollback: docs/rollback/2027-01-17-hr-connections.sql.
alter table private.integration_providers drop constraint integration_providers_kind_check;
alter table private.integration_providers add constraint integration_providers_kind_check
  check (kind in ('pms', 'epos', 'reservations', 'spa_booking', 'accounting', 'payroll', 'hr', 'comms',
                  'pension', 'job_board', 'applicant_system', 'health_scheme'));
alter table public.integration_connections drop constraint integration_connections_kind_check;
alter table public.integration_connections add constraint integration_connections_kind_check
  check (kind in ('pms', 'epos', 'reservations', 'spa_booking', 'accounting', 'payroll', 'hr', 'comms',
                  'pension', 'job_board', 'applicant_system', 'health_scheme'));

alter table private.integration_providers add column supports_sending boolean not null default false;
update private.integration_providers set supports_sending = true where key = 'mock_payroll';
insert into private.integration_providers (key, kind, is_mock, supports_webhooks, supports_sending, enabled) values
  ('mock_pension', 'pension', true, false, true, false),
  ('mock_job_board', 'job_board', true, false, true, false),
  ('mock_applicant_system', 'applicant_system', true, false, true, false),
  ('mock_health_scheme', 'health_scheme', true, false, true, false)
on conflict (key) do nothing;
