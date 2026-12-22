-- Taventra Hub · Spa diary board, S1 (1/8): the permission to block time in the diary.
-- Plan: docs/superpowers/plans/2026-12-22-spa-diary-board.md (decision 3).
--
-- spa.block goes to every role that holds spa.book and also plans a rota (rota.manage) or manages the spa (spa.manage).
-- Templates (for new businesses) follow that rule. Existing roles get it by what each one holds today, custom roles
-- included, not by its template: since 20261222120000 a business can change its standard roles, and a role that no
-- longer books must not start blocking. Which spa a person may block is decided at every call by private.spa_can().
-- Reverse: docs/rollback/2026-12-22-spa-diary-board.sql. Tests: supabase/tests/spa_diary_board_test.sql (P).

insert into public.permissions (key, module_key, description) values
  ('spa.block', 'spa', 'Block time in the spa diary for a room or a therapist')
on conflict (key) do nothing;

insert into public.role_template_permissions (role_key, permission_key)
select b.role_key, 'spa.block'
from public.role_template_permissions b
where b.permission_key = 'spa.book'
  and exists (select 1 from public.role_template_permissions x
              where x.role_key = b.role_key and x.permission_key in ('rota.manage', 'spa.manage'))
on conflict do nothing;

insert into public.role_permissions (organisation_id, role_id, permission_key)
select b.organisation_id, b.role_id, 'spa.block'
from public.role_permissions b
where b.permission_key = 'spa.book'
  and exists (select 1 from public.role_permissions x
              where x.role_id = b.role_id and x.permission_key in ('rota.manage', 'spa.manage'))
on conflict do nothing;
