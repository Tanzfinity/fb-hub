-- Taventra Hub · AI Core v0 (3/5): audit and usage tables.
--
--   ai_runs        one row per Copilot question or briefing: who, where, mode, authority
--                  level, provider, model, tokens, estimated cost, fallback, outcome and the
--                  labels and sources of the answer (never the answer text).
--   ai_tool_calls  every tool call in a run: tool, outcome (ok / not_permitted / ...), data
--                  sensitivity class, read/write class, input and source references.
--   ai_proposals   Level 2 (Prepare) proposals. Present for the architecture; nothing writes
--                  to it yet (Level 2 is disabled).
--
-- Rules: RLS on; people see their own rows, holders of assistant.audit see their business's;
-- no direct writes by anyone (definer functions only, next migration); a closed run and its
-- tool calls are immutable; rows are deleted only by the 90-day purge or a cascade.
-- Health and HR & pay sensitivity classes cannot be stored: no such tool may exist.

create table public.ai_runs (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  user_id uuid references public.profiles (id) on delete set null,
  location_id uuid,
  request_id uuid references public.ai_requests (id) on delete set null,
  kind text not null check (kind in ('copilot', 'briefing')),
  mode text not null check (mode in ('practice', 'live')),
  authority_level smallint not null default 1 check (authority_level between 1 and 3),
  question text check (question is null or char_length(btrim(question)) between 2 and 500),
  status text not null default 'running' check (status in ('running', 'closed')),
  outcome text check (outcome is null or outcome in ('answered', 'partial', 'safety', 'refused', 'error')),
  provider text check (provider is null or provider in ('practice', 'mock', 'anthropic')),
  model text check (model is null or char_length(model) <= 80),
  input_tokens integer not null default 0 check (input_tokens >= 0),
  output_tokens integer not null default 0 check (output_tokens >= 0),
  cost_millipence bigint not null default 0 check (cost_millipence >= 0),
  tool_calls smallint not null default 0 check (tool_calls between 0 and 8),
  fallback boolean not null default false,
  guard_removed smallint not null default 0 check (guard_removed between 0 and 40),
  answer jsonb not null default '[]'::jsonb
    check (jsonb_typeof(answer) = 'array' and jsonb_array_length(answer) <= 40),
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  unique (id, organisation_id),
  check ((status = 'closed') = (finished_at is not null and outcome is not null)),
  foreign key (location_id, organisation_id) references public.locations (id, organisation_id)
    on delete set null (location_id)
);
create index ai_runs_org_idx on public.ai_runs (organisation_id, started_at desc);
create index ai_runs_user_idx on public.ai_runs (user_id, started_at desc);
create index ai_runs_location_idx on public.ai_runs (location_id, organisation_id);
create index ai_runs_request_idx on public.ai_runs (request_id);

create table public.ai_tool_calls (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  run_id uuid not null,
  -- Copied from the run so the select policy needs no join.
  user_id uuid references public.profiles (id) on delete set null,
  seq smallint not null check (seq between 1 and 8),
  tool text not null check (tool ~ '^[a-z][a-z0-9_]{0,47}$'),
  status text not null check (status in ('ok', 'not_permitted', 'invalid_input', 'error')),
  reason text check (reason is null or char_length(reason) <= 40),
  -- null for an unknown tool; hr_pay and health are impossible by design.
  sensitivity text check (sensitivity is null or sensitivity in ('operational', 'personal')),
  access text check (access is null or access in ('read', 'write')),
  input jsonb not null default '{}'::jsonb check (char_length(input::text) <= 2000),
  sources jsonb not null default '[]'::jsonb
    check (jsonb_typeof(sources) = 'array' and char_length(sources::text) <= 8000),
  duration_ms integer not null default 0 check (duration_ms between 0 and 600000),
  created_at timestamptz not null default now(),
  unique (run_id, seq),
  foreign key (run_id, organisation_id) references public.ai_runs (id, organisation_id) on delete cascade
);
create index ai_tool_calls_org_idx on public.ai_tool_calls (organisation_id, created_at desc);
create index ai_tool_calls_user_idx on public.ai_tool_calls (user_id);
create index ai_tool_calls_run_org_idx on public.ai_tool_calls (run_id, organisation_id);

create table public.ai_proposals (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  run_id uuid not null,
  user_id uuid references public.profiles (id) on delete set null,
  action_type text not null check (char_length(action_type) between 3 and 60),
  authority_level smallint not null check (authority_level between 2 and 3),
  payload jsonb not null default '{}'::jsonb check (char_length(payload::text) <= 8000),
  preview text not null check (char_length(btrim(preview)) between 1 and 2000),
  status text not null default 'proposed'
    check (status in ('proposed', 'approved', 'rejected', 'expired', 'executed', 'failed')),
  decided_by uuid references public.profiles (id) on delete set null,
  decided_at timestamptz,
  -- How to undo an executed action (a compensating action or the previous version).
  undo jsonb check (undo is null or char_length(undo::text) <= 8000),
  created_at timestamptz not null default now(),
  check ((status = 'proposed') = (decided_at is null)),
  foreign key (run_id, organisation_id) references public.ai_runs (id, organisation_id) on delete cascade
);
create index ai_proposals_org_idx on public.ai_proposals (organisation_id, created_at desc);
create index ai_proposals_user_idx on public.ai_proposals (user_id);
create index ai_proposals_decided_by_idx on public.ai_proposals (decided_by);
create index ai_proposals_run_org_idx on public.ai_proposals (run_id, organisation_id);

-- RLS and grants: read only, nothing to anon, no client writes at all.
alter table public.ai_runs enable row level security;
alter table public.ai_tool_calls enable row level security;
alter table public.ai_proposals enable row level security;
revoke all on public.ai_runs, public.ai_tool_calls, public.ai_proposals from anon, authenticated;
grant select on public.ai_runs, public.ai_tool_calls, public.ai_proposals to authenticated;

create policy "People see their own AI runs; AI auditors see their business's"
  on public.ai_runs for select to authenticated
  using (
    coalesce(organisation_id in (select private.rls_module_orgs('assistant')), false)
    and (user_id = (select auth.uid())
         or coalesce(organisation_id in (select private.rls_permission_orgs('assistant.audit')), false))
  );

create policy "People see their own AI tool calls; AI auditors see their business's"
  on public.ai_tool_calls for select to authenticated
  using (
    coalesce(organisation_id in (select private.rls_module_orgs('assistant')), false)
    and (user_id = (select auth.uid())
         or coalesce(organisation_id in (select private.rls_permission_orgs('assistant.audit')), false))
  );

create policy "People see their own AI proposals; AI auditors see their business's"
  on public.ai_proposals for select to authenticated
  using (
    coalesce(organisation_id in (select private.rls_module_orgs('assistant')), false)
    and (user_id = (select auth.uid())
         or coalesce(organisation_id in (select private.rls_permission_orgs('assistant.audit')), false))
  );

-- Immutability. A cascade from a parent row (organisation deleted, person removed, request
-- purged) runs inside the foreign key's own trigger, so pg_trigger_depth() > 1 lets it through.
create or replace function private.ai_runs_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if pg_trigger_depth() > 1 then
    return case when tg_op = 'DELETE' then old else new end;
  end if;
  if tg_op = 'DELETE' then
    if old.started_at >= now() - interval '90 days' then
      raise exception 'AI audit rows are kept for 90 days.' using errcode = '42501';
    end if;
    return old;
  end if;
  if old.status = 'closed' then
    raise exception 'A closed AI run cannot be changed.' using errcode = '42501';
  end if;
  if new.id <> old.id or new.organisation_id <> old.organisation_id
     or new.user_id is distinct from old.user_id or new.kind <> old.kind or new.mode <> old.mode
     or new.authority_level <> old.authority_level or new.question is distinct from old.question
     or new.started_at <> old.started_at or new.request_id is distinct from old.request_id
     or new.location_id is distinct from old.location_id then
    raise exception 'Only the outcome of an AI run can be recorded.' using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger ai_runs_guard before update or delete on public.ai_runs
  for each row execute function private.ai_runs_guard();

create or replace function private.ai_tool_calls_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if pg_trigger_depth() > 1 then
    return case when tg_op = 'DELETE' then old else new end;
  end if;
  if tg_op = 'DELETE' and old.created_at < now() - interval '90 days' then
    return old;
  end if;
  raise exception 'AI tool calls cannot be changed.' using errcode = '42501';
end;
$$;

create trigger ai_tool_calls_guard before update or delete on public.ai_tool_calls
  for each row execute function private.ai_tool_calls_guard();

create or replace function private.ai_proposals_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if pg_trigger_depth() > 1 then
    return case when tg_op = 'DELETE' then old else new end;
  end if;
  if tg_op = 'DELETE' then
    if old.created_at >= now() - interval '90 days' then
      raise exception 'AI audit rows are kept for 90 days.' using errcode = '42501';
    end if;
    return old;
  end if;
  if old.status <> 'proposed' then
    raise exception 'A decided proposal cannot be changed.' using errcode = '42501';
  end if;
  if new.id <> old.id or new.organisation_id <> old.organisation_id or new.run_id <> old.run_id
     or new.payload <> old.payload or new.action_type <> old.action_type
     or new.preview <> old.preview or new.created_at <> old.created_at then
    raise exception 'Only the decision on a proposal can be recorded.' using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger ai_proposals_guard before update or delete on public.ai_proposals
  for each row execute function private.ai_proposals_guard();

revoke all on function private.ai_runs_guard() from public;
revoke all on function private.ai_tool_calls_guard() from public;
revoke all on function private.ai_proposals_guard() from public;
