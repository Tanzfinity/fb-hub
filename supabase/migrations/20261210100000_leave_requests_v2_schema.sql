-- Holiday and unavailability requests v2 (stream L), 1/6: schema.
-- * leave_requests and availability gain the statuses `withdrawn` (the person withdrew a
--   request before a decision) and `clarification_requested` (a manager asked a question;
--   answering returns it to `pending`). `cancelled` keeps its meaning (approved leave
--   cancelled by the person or deleted by a manager); availability gains it too (the person
--   ends an approved rule, keeping the history instead of deleting the row).
-- * `internal_note`: a manager's note that is never shown to the requester. Signed-in users
--   cannot read the column (column-level SELECT grants); managers read internal notes from
--   the request history, where RLS hides them from the requester.
-- * availability.weekday may be null: a one-off unavailability over specific dates
--   (starts_on to ends_on, at most 61 days), every day in the range.
-- * availability rows are no longer hard-deleted by the person (withdraw/cancel instead).
-- * leave_request_events: append-only request history for both kinds.

-- Leave requests ---------------------------------------------------------------------
alter table public.leave_requests drop constraint leave_requests_status_check;
alter table public.leave_requests add constraint leave_requests_status_check
  check (status in ('pending', 'approved', 'declined', 'cancelled', 'withdrawn', 'clarification_requested'));
alter table public.leave_requests add column internal_note text
  check (internal_note is null or char_length(internal_note) <= 500);
comment on column public.leave_requests.internal_note is
  'Manager-only decision note. Never shown to the requester or sent in their notifications.';

revoke select on public.leave_requests from authenticated;
grant select (id, organisation_id, membership_id, kind, starts_on, ends_on, note, status, decision_note,
              decided_by, decided_at, created_at, leave_type_id, hours_per_day, recorded_by,
              start_time, end_time, department_id)
  on public.leave_requests to authenticated;

-- Availability (unavailability requests) -------------------------------------------------
alter table public.availability alter column weekday drop not null;
alter table public.availability add constraint availability_once_range_check
  check (weekday is not null
         or (starts_on is not null and ends_on is not null and ends_on - starts_on <= 60));
alter table public.availability drop constraint availability_status_check;
alter table public.availability add constraint availability_status_check
  check (status in ('pending', 'approved', 'declined', 'cancelled', 'withdrawn', 'clarification_requested'));
alter table public.availability drop constraint availability_note_check;
alter table public.availability add constraint availability_note_check
  check (note is null or char_length(note) <= 300);
alter table public.availability drop constraint availability_decision_note_check;
alter table public.availability add constraint availability_decision_note_check
  check (decision_note is null or char_length(decision_note) <= 300);
alter table public.availability add column internal_note text
  check (internal_note is null or char_length(internal_note) <= 500);
comment on column public.availability.weekday is
  '1 = Monday. Null for a one-off unavailability: every day from starts_on to ends_on.';
comment on column public.availability.internal_note is
  'Manager-only decision note. Never shown to the requester or sent in their notifications.';
create index availability_org_status_idx on public.availability (organisation_id, status);

drop policy "People remove their own availability" on public.availability;
revoke delete on public.availability from authenticated;
revoke select on public.availability from authenticated;
grant select (id, organisation_id, membership_id, weekday, start_time, end_time, note, created_at, status,
              starts_on, ends_on, decided_by, decided_at, decision_note)
  on public.availability to authenticated;

-- Request history ---------------------------------------------------------------------------
create table public.leave_request_events (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  membership_id uuid not null, -- the requester
  request_kind text not null check (request_kind in ('leave', 'unavailability')),
  request_id uuid not null,    -- leave_requests.id or availability.id
  event text not null check (event in (
    'submitted', 'auto_approved', 'recorded', 'approved', 'declined', 'clarification_requested',
    'clarification_answered', 'withdrawn', 'cancelled', 'internal_note')),
  actor_membership_id uuid,    -- null: the system (auto-approval)
  note text check (note is null or char_length(note) <= 500),
  internal boolean not null default false,
  created_at timestamptz not null default now(),
  check (internal = (event = 'internal_note')),
  foreign key (membership_id, organisation_id) references public.memberships (id, organisation_id) on delete cascade,
  foreign key (actor_membership_id, organisation_id) references public.memberships (id, organisation_id)
    on delete set null (actor_membership_id)
);
comment on table public.leave_request_events is
  'Append-only history of holiday and unavailability requests. Written only by the request triggers; internal notes are hidden from the requester.';
create index leave_request_events_request_idx on public.leave_request_events (request_id, created_at);
create index leave_request_events_membership_idx on public.leave_request_events (membership_id, organisation_id);
create index leave_request_events_actor_idx on public.leave_request_events (actor_membership_id, organisation_id);
create index leave_request_events_org_idx on public.leave_request_events (organisation_id, created_at);

create or replace function private.leave_request_events_immutable()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'Request history cannot be changed.' using errcode = 'P0001';
end;
$$;
revoke all on function private.leave_request_events_immutable() from public;
create trigger leave_request_events_immutable before update on public.leave_request_events
  for each row execute function private.leave_request_events_immutable();

alter table public.leave_request_events enable row level security;
revoke all on public.leave_request_events from anon, authenticated;
grant select on public.leave_request_events to authenticated;

-- The person sees their own history without internal notes; rota managers who can manage
-- the person see all of it (never internal notes on their own requests).
create policy "People see their request history; managers their team's"
  on public.leave_request_events for select to authenticated
  using (
    coalesce(organisation_id in (select private.rls_module_orgs('rota')), false)
    and (
      (not internal
       and coalesce((organisation_id, membership_id) in
                     (select a.organisation_id, a.membership_id from private.rls_my_memberships() a), false))
      or (coalesce(organisation_id in (select private.rls_permission_orgs('rota.manage')), false)
          and coalesce(membership_id in (select private.rls_manageable_members('rota.manage')), false)
          and not coalesce((organisation_id, membership_id) in
                            (select a.organisation_id, a.membership_id from private.rls_my_memberships() a), false))
    )
  );
