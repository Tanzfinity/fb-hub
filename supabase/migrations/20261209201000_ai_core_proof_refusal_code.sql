-- Taventra Hub · AI Core third review fix (R1): a missing or wrong server proof has its own code.
--
-- Before: ai_run_begin() refused a live run without a valid server proof with 42501, the same
-- code as "no permission", so the server could not tell an activation slip (the environment
-- secret set but its hash not stored, or a rotation half done) from a real refusal, and the
-- Copilot refused every question instead of answering in practice mode.
--
-- Now: that refusal raises SQLSTATE 'AIP01' (and nothing else does). The server falls back to
-- a practice run on it and logs it. Everything else in the function is unchanged from
-- 20261209200800_ai_core_live_run_proof.sql.

create or replace function public.ai_run_begin(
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
    -- Only the server holds the proof; with no secret set, live runs are off. Its own code,
    -- so the server answers in practice mode instead of refusing.
    raise exception 'Live answers can only be started by the server.' using errcode = 'AIP01';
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
