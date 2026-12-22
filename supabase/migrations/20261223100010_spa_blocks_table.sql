-- Taventra Hub · Spa diary board, S1 (2/8): blocked time in the spa diary.
-- Plan: docs/superpowers/plans/2026-12-22-spa-diary-board.md (decision 3).
--
--  * spa_blocks: one row blocks one room or one therapist at a property, from starts_at until ends_at. department_id is
--    copied from spa_settings, as on spa_appointments. A day has 25 hours when the clocks go back, so the row allows 25;
--    public.spa_block_time measures the 24-hour limit on the London clock.
--  * Read under exactly the rule of spa_appointments (20261216100300 with 20261222200010). Signed-in people have SELECT
--    only: writes go through spa_block_time and spa_unblock_time.
--  * A removed therapist's blocks go with them (a block must name somebody); a removed member who made one is unnamed.
--  * The audit log records every change without the reason: it is free text, and audit.view holders need not be people
--    who may open that spa.
-- Tests: supabase/tests/spa_diary_board_test.sql (T, X, R).

create table public.spa_blocks (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  location_id uuid not null,
  department_id uuid,
  room_id uuid,
  therapist_id uuid,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  reason text check (reason is null or char_length(btrim(reason)) between 1 and 80),
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  check (num_nonnulls(room_id, therapist_id) = 1),
  check (ends_at - starts_at between interval '5 minutes' and interval '25 hours'),
  foreign key (location_id, organisation_id) references public.locations (id, organisation_id) on delete cascade,
  foreign key (department_id, organisation_id) references public.departments (id, organisation_id)
    on delete set null (department_id),
  foreign key (room_id, location_id) references public.spa_rooms (id, location_id) on delete cascade,
  foreign key (therapist_id, organisation_id) references public.memberships (id, organisation_id) on delete cascade
);
comment on table public.spa_blocks is
  'Time a spa room or therapist cannot be booked. The reason never names a guest or holds health details.';
-- ends_at first: a day's blocks and the slot rule ask for "ends after …", which skips everything already past
create index spa_blocks_window_idx on public.spa_blocks (location_id, ends_at, starts_at);
create index spa_blocks_org_idx on public.spa_blocks (organisation_id);
create index spa_blocks_location_idx on public.spa_blocks (location_id, organisation_id);
create index spa_blocks_department_idx on public.spa_blocks (department_id, organisation_id);
create index spa_blocks_room_idx on public.spa_blocks (room_id, location_id);
create index spa_blocks_therapist_idx on public.spa_blocks (therapist_id, organisation_id);
create index spa_blocks_created_by_idx on public.spa_blocks (created_by);

create trigger spa_blocks_audit after insert or update or delete on public.spa_blocks
  for each row execute function private.audit_row_change('organisation_id', 'reason');

alter table public.spa_blocks enable row level security;
revoke all on public.spa_blocks from anon, authenticated;
grant select on public.spa_blocks to authenticated;

create policy "Spa users can view blocked time at their properties"
  on public.spa_blocks for select to authenticated
  using (
    coalesce(organisation_id in (select private.rls_module_orgs('spa')), false)
    and (coalesce(organisation_id in (select private.rls_permission_orgs('spa.view')), false)
         or coalesce(organisation_id in (select private.rls_permission_orgs('spa.book')), false)
         or coalesce(organisation_id in (select private.rls_permission_orgs('spa.manage')), false)
         or coalesce(organisation_id in (select private.rls_permission_orgs('spa.consult')), false))
    and (coalesce(organisation_id in (select private.rls_permission_orgs('locations.access_all')), false)
         or coalesce((organisation_id, location_id) in (select a.organisation_id, a.location_id from private.rls_assigned_locations() a), false))
    and (department_id is null
         or coalesce((organisation_id in (select private.rls_all_department_orgs())), false)
         or coalesce(((organisation_id, location_id) in (select a.organisation_id, a.location_id from private.rls_department_assignments() a where a.department_id is null)), false)
         or coalesce(((organisation_id, location_id, department_id) in (select a.organisation_id, a.location_id, a.department_id from private.rls_department_assignments() a)), false)
         or (location_id is null and (coalesce((organisation_id in (select a.organisation_id from private.rls_department_assignments() a where a.department_id is null)), false)
             or coalesce(((organisation_id, department_id) in (select a.organisation_id, a.department_id from private.rls_department_assignments() a)), false))))
    and coalesce((organisation_id, location_id) in (select s.organisation_id, s.location_id from private.rls_spa_locations() s), false)
  );
