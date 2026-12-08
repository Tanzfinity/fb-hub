-- Taventra Hub · Business event spine (09/12/2026).
--
-- public.business_events is one shape of "what happened" across modules: written by triggers in
-- the same transaction as the change (20261209100200), read by rollups, automation, AI context
-- and notifications. It is append-only:
--   * no INSERT, UPDATE or DELETE grant for anyone but the owner; rows come only from
--     private.emit_business_event() (SECURITY DEFINER, no grants), called by trigger functions;
--   * partitioned by month on occurred_at; partitions live in the private schema (not exposed,
--     RLS on, no grants), so the only way to read events is the parent table under its policy;
--   * the payload holds identifiers, codes and counts only: never names, free text, health,
--     pay or contact details (each trigger lists exactly which fields it copies).
--
-- Who can read (SELECT, signed-in users only, set-based helpers, SECURITY.md §1u): per kind,
-- the source table's module, permission and scope rules applied to the event's own columns, i.e.
-- who could read the record as it was when the event was written (see the policy). An event
-- outlives its source: a deleted published shift's events stay readable to its old assignee and
-- rota.view holders (20261209100200, known behaviour). Sensitivity 'restricted' and unknown kinds: nobody directly (definer functions only).
-- 'personal' marks events about one person (leave) for consumers such as AI context.
--
-- Partitions: private.business_events_ensure_partitions(months_ahead) creates the current month
-- and the next months (run now and monthly by pg_cron). A default partition catches anything
-- outside them (for example back-dated records); ensure_partitions moves those rows into a new
-- month's partition when it creates one, so no insert ever fails for want of a partition.

create table public.business_events (
  id uuid not null default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  location_id uuid,
  department_id uuid,
  occurred_at timestamptz not null default now(),
  recorded_at timestamptz not null default now(),
  kind text not null check (kind ~ '^[a-z][a-z_]*\.[a-z_]+$' and char_length(kind) <= 64),
  entity_type text not null check (entity_type ~ '^[a-z][a-z_]*$' and char_length(entity_type) <= 64),
  entity_id uuid,
  actor_membership_id uuid,
  subject_membership_id uuid,
  sensitivity text not null default 'operational'
    check (sensitivity in ('operational', 'personal', 'restricted')),
  payload jsonb not null default '{}'::jsonb
    check (jsonb_typeof(payload) = 'object' and pg_column_size(payload) <= 4096),
  primary key (id, occurred_at)
) partition by range (occurred_at);

create index business_events_org_time_idx on public.business_events (organisation_id, occurred_at desc);
create index business_events_org_location_time_idx
  on public.business_events (organisation_id, location_id, occurred_at desc);
create index business_events_org_kind_time_idx on public.business_events (organisation_id, kind, occurred_at desc);
create index business_events_entity_idx on public.business_events (entity_id) where entity_id is not null;
create index business_events_subject_idx
  on public.business_events (subject_membership_id) where subject_membership_id is not null;
create index business_events_actor_idx
  on public.business_events (actor_membership_id) where actor_membership_id is not null;

alter table public.business_events enable row level security;
revoke all on table public.business_events from public, anon, authenticated;
grant select on table public.business_events to authenticated;

comment on table public.business_events is
  'Append-only business event spine, written only by triggers through private.emit_business_event(). Partitioned by month (partitions in private). Payloads hold identifiers, codes and counts only.';
comment on column public.business_events.sensitivity is
  'operational or personal (about one person) are read under the per-kind rules of the policy; restricted: definer functions only.';
comment on column public.business_events.location_id is
  'Soft reference to public.locations (no foreign key, so history survives an archived or deleted property).';

-- Each kind is readable by the rules of its source record as it was when the event was written: the same module and
-- the same permission and property/department scope as the source table's SELECT policy (where
-- the source also lets an assignee or creator read, the event shows only the manager and
-- reporter/subject paths, a subset). Kinds not listed, and sensitivity 'restricted', are read by
-- nobody directly. All checks are set-based (SECURITY.md §1u).
create policy business_events_read on public.business_events
  for select to authenticated
  using (
    sensitivity <> 'restricted'
    and organisation_id in (select private.rls_member_orgs())
    and (
      -- checklist_runs: Daily operations, at a property I can access
      (kind = 'checklist.completed'
       and organisation_id in (select private.rls_module_orgs('daily_operations'))
       and (organisation_id in (select private.rls_permission_orgs('locations.access_all'))
              or (organisation_id, location_id) in
                 (select a.organisation_id, a.location_id from private.rls_assigned_locations() a)))
      -- fs_temperature_logs: Food safety, at a property I can access
      or (kind = 'temperature.out_of_range'
          and organisation_id in (select private.rls_module_orgs('food_safety'))
          and (organisation_id in (select private.rls_permission_orgs('locations.access_all'))
              or (organisation_id, location_id) in
                 (select a.organisation_id, a.location_id from private.rls_assigned_locations() a)))
      -- incident_reports: Incidents; the reporter, or incidents.manage in scope
      or (kind = 'incident.reported'
          and organisation_id in (select private.rls_module_orgs('incidents'))
          and ((organisation_id, actor_membership_id) in
              (select a.organisation_id, a.membership_id from private.rls_my_memberships() a)
               or (organisation_id in (select private.rls_permission_orgs('incidents.manage'))
                   and (organisation_id in (select private.rls_permission_orgs('locations.access_all'))
              or (organisation_id, location_id) in
                 (select a.organisation_id, a.location_id from private.rls_assigned_locations() a))
                   and (department_id is null
              or organisation_id in (select private.rls_all_department_orgs())
              or (organisation_id, location_id) in
                 (select a.organisation_id, a.location_id from private.rls_department_assignments() a
                  where a.department_id is null)
              or (organisation_id, location_id, department_id) in
                 (select a.organisation_id, a.location_id, a.department_id from private.rls_department_assignments() a)
              or (location_id is null
                  and (organisation_id in (select a.organisation_id from private.rls_department_assignments() a
                                           where a.department_id is null)
                       or (organisation_id, department_id) in
                          (select a.organisation_id, a.department_id from private.rls_department_assignments() a)))))))
      -- tasks: Tasks; tasks.manage in scope
      or (kind = 'task.completed'
          and organisation_id in (select private.rls_module_orgs('tasks'))
          and (location_id is null or (organisation_id in (select private.rls_permission_orgs('locations.access_all'))
              or (organisation_id, location_id) in
                 (select a.organisation_id, a.location_id from private.rls_assigned_locations() a)))
          and organisation_id in (select private.rls_permission_orgs('tasks.manage'))
          and (department_id is null
              or organisation_id in (select private.rls_all_department_orgs())
              or (organisation_id, location_id) in
                 (select a.organisation_id, a.location_id from private.rls_department_assignments() a
                  where a.department_id is null)
              or (organisation_id, location_id, department_id) in
                 (select a.organisation_id, a.location_id, a.department_id from private.rls_department_assignments() a)
              or (location_id is null
                  and (organisation_id in (select a.organisation_id from private.rls_department_assignments() a
                                           where a.department_id is null)
                       or (organisation_id, department_id) in
                          (select a.organisation_id, a.department_id from private.rls_department_assignments() a)))))
      -- shifts: Rota; rota.manage in scope, the person on the shift, or rota.view in scope
      or (kind in ('shift.published', 'shift.unpublished')
          and organisation_id in (select private.rls_module_orgs('rota'))
          and ((organisation_id in (select private.rls_permission_orgs('rota.manage'))
                and (organisation_id in (select private.rls_permission_orgs('locations.access_all'))
              or (organisation_id, location_id) in
                 (select a.organisation_id, a.location_id from private.rls_assigned_locations() a))
                and (organisation_id in (select private.rls_all_department_orgs())
              or (organisation_id, location_id) in
                 (select a.organisation_id, a.location_id from private.rls_department_assignments() a
                  where a.department_id is null)
              or (organisation_id, location_id, department_id) in
                 (select a.organisation_id, a.location_id, a.department_id from private.rls_department_assignments() a)))
               or (organisation_id, subject_membership_id) in
              (select a.organisation_id, a.membership_id from private.rls_my_memberships() a)
               or (organisation_id in (select private.rls_permission_orgs('rota.view'))
                   and (organisation_id in (select private.rls_permission_orgs('locations.access_all'))
              or (organisation_id, location_id) in
                 (select a.organisation_id, a.location_id from private.rls_assigned_locations() a))
                   and (department_id is null
              or organisation_id in (select private.rls_all_department_orgs())
              or (organisation_id, location_id) in
                 (select a.organisation_id, a.location_id from private.rls_department_assignments() a
                  where a.department_id is null)
              or (organisation_id, location_id, department_id) in
                 (select a.organisation_id, a.location_id, a.department_id from private.rls_department_assignments() a)
              or (location_id is null
                  and (organisation_id in (select a.organisation_id from private.rls_department_assignments() a
                                           where a.department_id is null)
                       or (organisation_id, department_id) in
                          (select a.organisation_id, a.department_id from private.rls_department_assignments() a)))))))
      -- leave_requests: Rota; the person, or rota.manage over them
      or (kind in ('leave.approved', 'leave.cancelled')
          and organisation_id in (select private.rls_module_orgs('rota'))
          and ((organisation_id, subject_membership_id) in
              (select a.organisation_id, a.membership_id from private.rls_my_memberships() a)
               or (organisation_id in (select private.rls_permission_orgs('rota.manage'))
                   and subject_membership_id in (select private.rls_viewable_members('rota.manage')))))
    )
  );

-- Partitions -------------------------------------------------------------------------------------

create table private.business_events_default partition of public.business_events default;
alter table private.business_events_default enable row level security;
revoke all on table private.business_events_default from public, anon, authenticated;

create function private.business_events_ensure_partitions(p_months_ahead integer default 3)
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_month date;
  v_from timestamptz;
  v_to timestamptz;
  v_name text;
  v_created integer := 0;
begin
  for v_month in
    select generate_series(date_trunc('month', now() at time zone 'UTC')::date,
                           (date_trunc('month', now() at time zone 'UTC') + make_interval(months => greatest(p_months_ahead, 0)))::date,
                           interval '1 month')::date
  loop
    v_name := 'business_events_p' || to_char(v_month, 'YYYYMM');
    continue when to_regclass('private.' || v_name) is not null;
    v_from := v_month::timestamp at time zone 'UTC';
    v_to := (v_month + interval '1 month')::timestamp at time zone 'UTC';
    -- Build the month as a plain table, move any rows the default partition caught for it,
    -- then attach (attaching checks the default partition holds none of the month's rows).
    execute format('create table private.%I (like public.business_events including defaults including constraints)', v_name);
    execute format('alter table private.%I enable row level security', v_name);
    execute format('revoke all on table private.%I from public, anon, authenticated', v_name);
    execute format(
      'with moved as (delete from private.business_events_default where occurred_at >= $1 and occurred_at < $2 returning *)
       insert into private.%I select * from moved', v_name) using v_from, v_to;
    execute format('alter table public.business_events attach partition private.%I for values from (%L) to (%L)',
                   v_name, v_from, v_to);
    v_created := v_created + 1;
  end loop;
  return v_created;
end;
$$;
revoke all on function private.business_events_ensure_partitions(integer) from public, anon, authenticated;

select private.business_events_ensure_partitions(3);
select cron.schedule('business-events-partitions', '13 2 25 * *', 'select private.business_events_ensure_partitions(3)');

-- Writing ------------------------------------------------------------------------------------------

create function private.emit_business_event(
  p_organisation_id uuid,
  p_kind text,
  p_entity_type text,
  p_entity_id uuid,
  p_location_id uuid default null,
  p_department_id uuid default null,
  p_occurred_at timestamptz default null,
  p_payload jsonb default '{}'::jsonb,
  p_sensitivity text default 'operational',
  p_subject_membership_id uuid default null
)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_id uuid := gen_random_uuid();
  v_at timestamptz := coalesce(p_occurred_at, now());
  v_actor uuid;
begin
  if (select auth.uid()) is not null then
    v_actor := private.my_membership(p_organisation_id);
  end if;
  insert into public.business_events (id, organisation_id, location_id, department_id, occurred_at, kind,
                                      entity_type, entity_id, actor_membership_id, subject_membership_id,
                                      sensitivity, payload)
  values (v_id, p_organisation_id, p_location_id, p_department_id, v_at, p_kind, p_entity_type, p_entity_id,
          v_actor, p_subject_membership_id, coalesce(p_sensitivity, 'operational'),
          coalesce(p_payload, '{}'::jsonb));
  -- Outbox: queue the consumers of this kind in the same transaction (idempotent per event).
  insert into private.jobs (organisation_id, kind, payload, idempotency_key, max_attempts)
  select p_organisation_id, h.job_kind,
         jsonb_build_object('event_id', v_id, 'event_kind', p_kind, 'occurred_at', v_at),
         'event:' || v_id || ':' || h.job_kind, h.max_attempts
  from private.event_handlers h
  where h.enabled and h.event_kind = p_kind
  on conflict (idempotency_key) do nothing;
  return v_id;
end;
$$;
revoke all on function private.emit_business_event(uuid, text, text, uuid, uuid, uuid, timestamptz, jsonb, text, uuid)
  from public, anon, authenticated;
