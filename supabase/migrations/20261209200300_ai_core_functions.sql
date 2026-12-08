-- Taventra Hub · AI Core v0 (4/5): the only way to write AI audit rows.
--
--   ai_run_begin()      starts a run for the signed-in person. Checks the module, the
--                       assistant.copilot permission, the property, the authority level (only
--                       Level 1 is active), the per-person rate limit (30 runs an hour) and, for
--                       live runs, the business's live setting, pause switch and monthly budget.
--   ai_run_tool_call()  records one tool call of a running run (the person's own, at most 8).
--   ai_run_finish()     closes a run once; after that the run is immutable.
--   ai_core_status()    pause switch, budget and this month's estimated live spend.
--
-- All SECURITY DEFINER with search_path '' and an explicit caller check.

create or replace function public.ai_run_begin(
  p_organisation_id uuid, p_kind text, p_location_id uuid, p_question text, p_mode text,
  p_authority_level integer, p_request_id uuid
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.ai_settings;
  v_uid uuid := auth.uid();
  v_recent integer;
  v_used bigint;
  new_id uuid;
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
  returning id into new_id;
  return new_id;
end;
$$;

create or replace function public.ai_run_tool_call(
  p_organisation_id uuid, p_run_id uuid, p_seq integer, p_tool text, p_status text,
  p_reason text, p_sensitivity text, p_access text, p_input jsonb, p_sources jsonb,
  p_duration_ms integer
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.ai_runs r
    where r.id = p_run_id and r.organisation_id = p_organisation_id
      and r.user_id = auth.uid() and r.status = 'running'
  ) then
    raise exception 'That assistant run cannot be updated.' using errcode = '42501';
  end if;
  insert into public.ai_tool_calls (organisation_id, run_id, user_id, seq, tool, status, reason,
                                    sensitivity, access, input, sources, duration_ms)
  values (p_organisation_id, p_run_id, auth.uid(), p_seq, p_tool, p_status, left(p_reason, 40),
          p_sensitivity, p_access,
          case when jsonb_typeof(p_input) = 'object' then p_input else '{}'::jsonb end,
          case when jsonb_typeof(p_sources) = 'array' then p_sources else '[]'::jsonb end,
          least(greatest(coalesce(p_duration_ms, 0), 0), 600000));
end;
$$;

create or replace function public.ai_run_finish(
  p_organisation_id uuid, p_run_id uuid, p_outcome text, p_provider text, p_model text,
  p_input_tokens integer, p_output_tokens integer, p_cost_millipence bigint, p_fallback boolean,
  p_guard_removed integer, p_answer jsonb
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_outcome not in ('answered', 'partial', 'safety', 'refused', 'error') then
    raise exception 'Unknown outcome.' using errcode = 'P0001';
  end if;
  update public.ai_runs r
  set status = 'closed',
      outcome = p_outcome,
      provider = p_provider,
      model = left(p_model, 80),
      input_tokens = greatest(coalesce(p_input_tokens, 0), 0),
      output_tokens = greatest(coalesce(p_output_tokens, 0), 0),
      cost_millipence = greatest(coalesce(p_cost_millipence, 0), 0),
      fallback = coalesce(p_fallback, false),
      guard_removed = least(greatest(coalesce(p_guard_removed, 0), 0), 40),
      answer = case when jsonb_typeof(p_answer) = 'array' then p_answer else '[]'::jsonb end,
      tool_calls = (select count(*) from public.ai_tool_calls c where c.run_id = r.id),
      finished_at = now()
  where r.id = p_run_id and r.organisation_id = p_organisation_id
    and r.user_id = auth.uid() and r.status = 'running';
  if not found then
    raise exception 'That assistant run cannot be updated.' using errcode = '42501';
  end if;
end;
$$;

create or replace function public.ai_core_status(p_organisation_id uuid)
returns table (paused boolean, live_mode boolean, monthly_budget_pence integer, used_millipence bigint)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.module_member(p_organisation_id, 'assistant') then
    raise exception 'The assistant is not switched on for this business.' using errcode = '42501';
  end if;
  return query
  select
    coalesce(s.core_paused, false),
    coalesce(s.mode, 'practice') = 'live',
    coalesce(s.monthly_budget_pence, 500),
    coalesce((
      select sum(r.cost_millipence) from public.ai_runs r
      where r.organisation_id = p_organisation_id and r.mode = 'live'
        and r.started_at >= (date_trunc('month', now() at time zone 'Europe/London') at time zone 'Europe/London')
    ), 0)::bigint
  from (select 1) one
  left join public.ai_settings s on s.organisation_id = p_organisation_id;
end;
$$;

revoke all on function public.ai_run_begin(uuid, text, uuid, text, text, integer, uuid) from public, anon;
revoke all on function public.ai_run_tool_call(uuid, uuid, integer, text, text, text, text, text, jsonb, jsonb, integer) from public, anon;
revoke all on function public.ai_run_finish(uuid, uuid, text, text, text, integer, integer, bigint, boolean, integer, jsonb) from public, anon;
revoke all on function public.ai_core_status(uuid) from public, anon;
grant execute on function public.ai_run_begin(uuid, text, uuid, text, text, integer, uuid) to authenticated;
grant execute on function public.ai_run_tool_call(uuid, uuid, integer, text, text, text, text, text, jsonb, jsonb, integer) to authenticated;
grant execute on function public.ai_run_finish(uuid, uuid, text, text, text, integer, integer, bigint, boolean, integer, jsonb) to authenticated;
grant execute on function public.ai_core_status(uuid) to authenticated;
