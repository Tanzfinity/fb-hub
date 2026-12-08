-- Taventra Hub · AI Core second review fix (N1): only the server can start a live run.
--
-- Before: ai_run_begin() returned a run key to whoever called it, so a person with the Copilot
-- could start live runs directly, close each one with a claimed 20p and use up the business's
-- monthly live budget within the hourly rate limit, writing audit rows of their own making.
--
-- Now:
--   * private.ai_server_secret holds the SHA-256 hash of a secret that only the server knows
--     (the server-only environment variable AI_CORE_RUN_SECRET). It has no grants and no
--     policies; the owner sets it once (docs/AI_CORE.md, Activation). No secret is stored here.
--   * ai_run_begin(..., p_server_proof) refuses a live run unless the SHA-256 of the proof
--     matches that hash. It fails closed: while no hash is stored, no live run can start.
--     Practice runs need no proof: they cost nothing, so they cannot touch the budget.
--   * ai_run_finish(): the provider and model must match the run's mode. A live run closes as
--     the live provider ('anthropic', with a provider model id or none if no call was made),
--     never as practice or mock; a practice run closes as practice or mock, never live.

create table private.ai_server_secret (
  -- One row at most.
  id boolean primary key default true check (id),
  secret_hash bytea not null check (octet_length(secret_hash) = 32),
  set_at timestamptz not null default now()
);
alter table private.ai_server_secret enable row level security;
revoke all on private.ai_server_secret from public, anon, authenticated;

create or replace function private.ai_server_proof_ok(p_proof text)
returns boolean
language sql
stable
set search_path = ''
as $$
  select p_proof is not null and char_length(p_proof) >= 32 and exists (
    select 1 from private.ai_server_secret s
    where s.secret_hash = pg_catalog.sha256(pg_catalog.convert_to(p_proof, 'UTF8'))
  );
$$;
revoke all on function private.ai_server_proof_ok(text) from public;

-- A new argument, so the old signature is dropped (only the server's audit store calls it).
drop function public.ai_run_begin(uuid, text, uuid, text, text, integer, uuid);

create function public.ai_run_begin(
  p_organisation_id uuid, p_kind text, p_location_id uuid, p_question text, p_mode text,
  p_authority_level integer, p_request_id uuid, p_server_proof text default null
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
  if p_mode = 'live' and not private.ai_server_proof_ok(p_server_proof) then
    -- Only the server holds the proof; with no secret set, live runs are off.
    raise exception 'Live answers can only be started by the server.' using errcode = '42501';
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

revoke all on function public.ai_run_begin(uuid, text, uuid, text, text, integer, uuid, text) from public, anon;
grant execute on function public.ai_run_begin(uuid, text, uuid, text, text, integer, uuid, text) to authenticated;

create or replace function public.ai_run_finish(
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
  -- The provider must match the run's mode: a live run is closed as the live provider (with
  -- fallback = true when the answer came from practice), a practice run never as live.
  if p_provider is null
     or (r.mode = 'live' and p_provider <> 'anthropic')
     or (r.mode = 'practice' and p_provider not in ('practice', 'mock')) then
    raise exception 'Unknown provider for this run.' using errcode = 'P0001';
  end if;
  if p_model is not null and not (
       (r.mode = 'live' and p_model ~ '^claude-[a-z0-9.-]{1,60}$')
       or (r.mode = 'practice' and p_model ~ '^mock[a-z0-9.-]{0,40}$')) then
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
