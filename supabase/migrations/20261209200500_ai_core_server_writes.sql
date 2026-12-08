-- Taventra Hub · AI Core v0 review fix (I1): only the server writes AI accounting and audit.
--
-- Before: ai_run_tool_call() and ai_run_finish() accepted whatever cost, provider, model, tool
-- name and sequence a signed-in person sent for their own running run, so anyone with the
-- Copilot could fill the business's monthly budget or close a run with a false cost.
--
-- Now:
--   * ai_run_begin() returns a per-run key with the run id. Only its SHA-256 hash is stored
--     (private.ai_run_keys, no grants). The server keeps the key in memory for the run and
--     never sends it to the browser; ai_run_tool_call() and ai_run_finish() require it, so a
--     person cannot write into or close a run the server started.
--   * A tool call must name a registered tool (private.ai_core_tools, mirrored by the code's
--     registry and checked by a Vitest test); its sensitivity and access class come from that
--     list, not from the caller. The sequence must go up by exactly one. The module and the
--     assistant.copilot permission are checked again.
--   * ai_run_finish(): cost and tokens are 0 for practice runs; cost is capped at the per-run
--     limit (20,000 millipence = 20p); a practice run cannot claim a live provider; the model
--     must look like a provider model id (claude-…) or a test model (mock…). The key is
--     deleted when the run closes.
-- Model ids are deliberately not listed here: they live in one file (src/core/ai/models.ts).

create table private.ai_core_tools (
  name text primary key check (name ~ '^[a-z][a-z0-9_]{0,47}$'),
  -- null only for the "unknown_tool" placeholder (a name the model made up).
  sensitivity text check (sensitivity is null or sensitivity in ('operational', 'personal')),
  access text check (access is null or access in ('read', 'write'))
);
alter table private.ai_core_tools enable row level security;
revoke all on private.ai_core_tools from public, anon, authenticated;

insert into private.ai_core_tools (name, sensitivity, access) values
  ('action_centre_items', 'operational', 'read'),
  ('checklists_today', 'operational', 'read'),
  ('food_safety_today', 'operational', 'read'),
  ('maintenance_open_jobs', 'operational', 'read'),
  ('certificates_expiring', 'personal', 'read'),
  ('labour_summary', 'operational', 'read'),
  ('approvals_waiting', 'operational', 'read'),
  ('incidents_open', 'operational', 'read'),
  ('unknown_tool', null, null);

create table private.ai_run_keys (
  run_id uuid primary key references public.ai_runs (id) on delete cascade,
  key_hash bytea not null,
  created_at timestamptz not null default now()
);
alter table private.ai_run_keys enable row level security;
revoke all on private.ai_run_keys from public, anon, authenticated;

create or replace function private.ai_run_key_ok(p_run_id uuid, p_run_key text)
returns boolean
language sql
stable
set search_path = ''
as $$
  select p_run_key is not null and exists (
    select 1 from private.ai_run_keys k
    where k.run_id = p_run_id and k.key_hash = pg_catalog.sha256(pg_catalog.convert_to(p_run_key, 'UTF8'))
  );
$$;
revoke all on function private.ai_run_key_ok(uuid, text) from public;

-- The return type changes, so the old functions are dropped (nothing else calls them).
drop function public.ai_run_begin(uuid, text, uuid, text, text, integer, uuid);
drop function public.ai_run_tool_call(uuid, uuid, integer, text, text, text, text, text, jsonb, jsonb, integer);
drop function public.ai_run_finish(uuid, uuid, text, text, text, integer, integer, bigint, boolean, integer, jsonb);

create function public.ai_run_begin(
  p_organisation_id uuid, p_kind text, p_location_id uuid, p_question text, p_mode text,
  p_authority_level integer, p_request_id uuid
)
returns table (run_id uuid, run_key text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.ai_settings;
  v_uid uuid := auth.uid();
  v_recent integer;
  v_used bigint;
  v_id uuid;
  v_key text;
begin
  if v_uid is null then
    raise exception 'Sign in to use the assistant.' using errcode = '42501';
  end if;
  if p_kind not in ('copilot', 'briefing') or p_mode not in ('practice', 'live') then
    raise exception 'Unknown kind of assistant run.' using errcode = 'P0001';
  end if;
  if not (private.module_member(p_organisation_id, 'assistant')
          and private.has_permission(p_organisation_id, 'assistant.copilot')) then
    raise exception 'You do not have permission to use the assistant.' using errcode = '42501';
  end if;
  if p_location_id is not null and not private.can_access_location(p_organisation_id, p_location_id) then
    raise exception 'You do not have access to that property.' using errcode = '42501';
  end if;
  if p_authority_level is null or p_authority_level <> 1 then
    -- Level 2 (Prepare) and Level 3 (Execute) are not switched on.
    raise exception 'The assistant can only recommend for now.' using errcode = '42501';
  end if;
  if p_kind = 'copilot' and (p_question is null or char_length(btrim(p_question)) not between 2 and 500) then
    raise exception 'Ask a question between 2 and 500 characters long.' using errcode = 'P0001';
  end if;
  if p_request_id is not null and not exists (
    select 1 from public.ai_requests r
    where r.id = p_request_id and r.organisation_id = p_organisation_id and r.user_id = v_uid
  ) then
    raise exception 'That request cannot be linked.' using errcode = 'P0001';
  end if;

  select count(*) into v_recent from public.ai_runs r
  where r.user_id = v_uid and r.started_at > now() - interval '1 hour';
  if v_recent >= 30 then
    raise exception 'You have asked the assistant a lot in the last hour. Try again shortly.' using errcode = 'P0001';
  end if;

  if p_mode = 'live' then
    select * into s from public.ai_settings where organisation_id = p_organisation_id;
    if coalesce(s.mode, 'practice') <> 'live' then
      raise exception 'Live answers are switched off for this business.' using errcode = 'P0001';
    end if;
    if coalesce(s.core_paused, false) then
      raise exception 'The assistant is paused for this business.' using errcode = 'P0001';
    end if;
    select coalesce(sum(r.cost_millipence), 0) into v_used from public.ai_runs r
    where r.organisation_id = p_organisation_id and r.mode = 'live'
      and r.started_at >= (date_trunc('month', now() at time zone 'Europe/London') at time zone 'Europe/London');
    if v_used >= coalesce(s.monthly_budget_pence, 500)::bigint * 1000 then
      raise exception 'This business has reached its assistant budget for this month.' using errcode = 'P0001';
    end if;
  end if;

  insert into public.ai_runs (organisation_id, user_id, location_id, request_id, kind, mode, authority_level, question)
  values (p_organisation_id, v_uid, p_location_id, p_request_id, p_kind, p_mode, p_authority_level,
          case when p_question is null then null else btrim(p_question) end)
  returning id into v_id;
  -- 244 random bits from two version-4 UUIDs; only the hash is kept.
  v_key := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  insert into private.ai_run_keys (run_id, key_hash)
  values (v_id, pg_catalog.sha256(pg_catalog.convert_to(v_key, 'UTF8')));
  return query select v_id, v_key;
end;
$$;

create function public.ai_run_tool_call(
  p_organisation_id uuid, p_run_id uuid, p_run_key text, p_seq integer, p_tool text,
  p_status text, p_reason text, p_input jsonb, p_sources jsonb, p_duration_ms integer
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  t private.ai_core_tools;
  v_next integer;
begin
  if not (private.module_member(p_organisation_id, 'assistant')
          and private.has_permission(p_organisation_id, 'assistant.copilot'))
     or not exists (
       select 1 from public.ai_runs r
       where r.id = p_run_id and r.organisation_id = p_organisation_id
         and r.user_id = auth.uid() and r.status = 'running')
     or not private.ai_run_key_ok(p_run_id, p_run_key) then
    raise exception 'That assistant run cannot be updated.' using errcode = '42501';
  end if;
  select * into t from private.ai_core_tools where name = p_tool;
  if not found then
    raise exception 'Unknown assistant tool.' using errcode = 'P0001';
  end if;
  if t.name = 'unknown_tool' and p_status <> 'not_permitted' then
    raise exception 'An unknown tool can only be recorded as refused.' using errcode = 'P0001';
  end if;
  select coalesce(max(c.seq), 0) + 1 into v_next from public.ai_tool_calls c where c.run_id = p_run_id;
  if p_seq is distinct from v_next then
    raise exception 'Tool calls must be recorded in order.' using errcode = 'P0001';
  end if;
  insert into public.ai_tool_calls (organisation_id, run_id, user_id, seq, tool, status, reason,
                                    sensitivity, access, input, sources, duration_ms)
  values (p_organisation_id, p_run_id, auth.uid(), p_seq, t.name, p_status, left(p_reason, 40),
          t.sensitivity, t.access,
          case when jsonb_typeof(p_input) = 'object' then p_input else '{}'::jsonb end,
          case when jsonb_typeof(p_sources) = 'array' then p_sources else '[]'::jsonb end,
          least(greatest(coalesce(p_duration_ms, 0), 0), 600000));
end;
$$;

create function public.ai_run_finish(
  p_organisation_id uuid, p_run_id uuid, p_run_key text, p_outcome text, p_provider text,
  p_model text, p_input_tokens integer, p_output_tokens integer, p_cost_millipence bigint,
  p_fallback boolean, p_guard_removed integer, p_answer jsonb
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.ai_runs;
  v_cost bigint;
  v_in integer;
  v_out integer;
begin
  select * into r from public.ai_runs x
  where x.id = p_run_id and x.organisation_id = p_organisation_id
    and x.user_id = auth.uid() and x.status = 'running';
  if not found or not private.ai_run_key_ok(p_run_id, p_run_key) then
    raise exception 'That assistant run cannot be updated.' using errcode = '42501';
  end if;
  if p_outcome is null or p_outcome not in ('answered', 'partial', 'safety', 'refused', 'error') then
    raise exception 'Unknown outcome.' using errcode = 'P0001';
  end if;
  if p_provider is null or p_provider not in ('practice', 'mock', 'anthropic')
     or (r.mode = 'practice' and p_provider = 'anthropic') then
    raise exception 'Unknown provider for this run.' using errcode = 'P0001';
  end if;
  if p_model is not null and not (p_model ~ '^claude-[a-z0-9.-]{1,60}$' or p_model ~ '^mock[a-z0-9.-]{0,40}$') then
    raise exception 'Unknown model.' using errcode = 'P0001';
  end if;
  if r.mode = 'practice' then
    -- Practice runs never reach a provider: nothing to pay for.
    v_cost := 0; v_in := 0; v_out := 0;
  else
    v_cost := least(greatest(coalesce(p_cost_millipence, 0), 0), 20000);
    v_in := least(greatest(coalesce(p_input_tokens, 0), 0), 2000000);
    v_out := least(greatest(coalesce(p_output_tokens, 0), 0), 200000);
  end if;
  update public.ai_runs x
  set status = 'closed',
      outcome = p_outcome,
      provider = p_provider,
      model = case when r.mode = 'practice' then null else p_model end,
      input_tokens = v_in,
      output_tokens = v_out,
      cost_millipence = v_cost,
      fallback = coalesce(p_fallback, false),
      guard_removed = least(greatest(coalesce(p_guard_removed, 0), 0), 40),
      answer = case when jsonb_typeof(p_answer) = 'array' and jsonb_array_length(p_answer) <= 40
                    then p_answer else '[]'::jsonb end,
      tool_calls = (select count(*) from public.ai_tool_calls c where c.run_id = x.id),
      finished_at = now()
  where x.id = p_run_id;
  delete from private.ai_run_keys k where k.run_id = p_run_id;
end;
$$;

revoke all on function public.ai_run_begin(uuid, text, uuid, text, text, integer, uuid) from public, anon;
revoke all on function public.ai_run_tool_call(uuid, uuid, text, integer, text, text, text, jsonb, jsonb, integer) from public, anon;
revoke all on function public.ai_run_finish(uuid, uuid, text, text, text, text, integer, integer, bigint, boolean, integer, jsonb) from public, anon;
grant execute on function public.ai_run_begin(uuid, text, uuid, text, text, integer, uuid) to authenticated;
grant execute on function public.ai_run_tool_call(uuid, uuid, text, integer, text, text, text, jsonb, jsonb, integer) to authenticated;
grant execute on function public.ai_run_finish(uuid, uuid, text, text, text, text, integer, integer, bigint, boolean, integer, jsonb) to authenticated;
