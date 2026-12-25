-- A demo never reaches the live AI service (security check 25/12/2026, F7). Anyone can open a demo
-- without an account and is its owner there, so once live answers are switched on for the product a
-- visitor could have chosen them and spent the budget of a new demo each time.
--   ai_save_settings   refuses live for a demo;
--   ai_core_status     reports a demo as not live, so the gate answers in practice mode;
--   ai_live_proof_ok   says no for a demo (live SOP answers);
--   ai_run_begin       refuses a live run with AIP01, so the server falls back to practice;
--   ai_begin_request   refuses a live request.
-- Previous versions: 20261204222424_p8a_assistant_audit_fix, 20261209200600_ai_core_status_access,
-- 20261209201100_ai_core_sop_live_proof, 20261209201000_ai_core_proof_refusal_code, 20261204222023_p8a_assistant.
create or replace function public.ai_save_settings(p_organisation_id uuid, p_mode text, p_automation_level text, p_monthly_limit integer)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not (private.module_member(p_organisation_id, 'assistant')
          and private.has_permission(p_organisation_id, 'assistant.manage')) then
    raise exception 'You do not have permission to change the assistant settings.' using errcode = '42501';
  end if;
  if p_mode not in ('practice', 'live') or p_automation_level not in ('suggest', 'draft', 'routine')
     or p_monthly_limit is null or p_monthly_limit not between 0 and 100000 then
    raise exception 'Check the assistant settings and try again.' using errcode = 'P0001';
  end if;
  if p_mode = 'live' and exists (select 1 from public.organisations o where o.id = p_organisation_id and o.is_demo) then
    raise exception 'The demo uses practice answers only.' using errcode = 'P0001';
  end if;
  insert into public.ai_settings (organisation_id, mode, automation_level, monthly_limit, updated_by, updated_at)
  values (p_organisation_id, p_mode, p_automation_level, p_monthly_limit, auth.uid(), now())
  on conflict (organisation_id) do update
    set mode = excluded.mode, automation_level = excluded.automation_level,
        monthly_limit = excluded.monthly_limit, updated_by = excluded.updated_by, updated_at = now();
  insert into public.audit_logs (organisation_id, actor_id, action, entity_type, entity_id, changes)
  values (p_organisation_id, auth.uid(), 'event', 'assistant_settings', p_organisation_id,
          jsonb_build_object('mode', p_mode, 'automation_level', p_automation_level, 'monthly_limit', p_monthly_limit));
end;
$function$;

create or replace function public.ai_core_status(p_organisation_id uuid)
 RETURNS TABLE(paused boolean, live_mode boolean, budget_left boolean, monthly_budget_pence integer, used_millipence bigint)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_manager boolean;
  v_budget integer;
  v_used bigint;
  s public.ai_settings;
begin
  if not (private.module_member(p_organisation_id, 'assistant')
          and (private.has_permission(p_organisation_id, 'assistant.ask')
               or private.has_permission(p_organisation_id, 'assistant.copilot')
               or private.has_permission(p_organisation_id, 'assistant.manage'))) then
    raise exception 'You do not have permission to use the assistant.' using errcode = '42501';
  end if;
  v_manager := private.has_permission(p_organisation_id, 'assistant.manage');
  select * into s from public.ai_settings where organisation_id = p_organisation_id;
  v_budget := coalesce(s.monthly_budget_pence, 500);
  select coalesce(sum(r.cost_millipence), 0)::bigint into v_used from public.ai_runs r
  where r.organisation_id = p_organisation_id and r.mode = 'live'
    and r.started_at >= (date_trunc('month', now() at time zone 'Europe/London') at time zone 'Europe/London');
  return query select
    coalesce(s.core_paused, false),
    coalesce(s.mode, 'practice') = 'live'
      and not exists (select 1 from public.organisations o where o.id = p_organisation_id and o.is_demo),
    v_used < v_budget::bigint * 1000,
    case when v_manager then v_budget end,
    case when v_manager then v_used end;
end;
$function$;

create or replace function public.ai_live_proof_ok(p_organisation_id uuid, p_server_proof text)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if auth.uid() is null
     or not private.module_member(p_organisation_id, 'assistant')
     or not (private.has_permission(p_organisation_id, 'assistant.ask')
             or private.has_permission(p_organisation_id, 'assistant.copilot')
             or private.has_permission(p_organisation_id, 'assistant.manage')) then
    raise exception 'You do not have permission to use the assistant.' using errcode = '42501';
  end if;
  return private.ai_server_proof_ok(p_server_proof)
    and not exists (select 1 from public.organisations o where o.id = p_organisation_id and o.is_demo);
end;
$function$;

create or replace function public.ai_run_begin(p_organisation_id uuid, p_kind text, p_location_id uuid, p_question text, p_mode text, p_authority_level integer, p_request_id uuid, p_server_proof text DEFAULT NULL::text)
 RETURNS TABLE(run_id uuid, run_key text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
  if p_mode = 'live' and exists (select 1 from public.organisations o where o.id = p_organisation_id and o.is_demo) then
    raise exception 'The demo uses practice answers only.' using errcode = 'AIP01';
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
$function$;

create or replace function public.ai_begin_request(p_organisation_id uuid, p_kind text, p_location_id uuid, p_question text, p_mode text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  s public.ai_settings;
  used integer;
  new_id uuid;
begin
  if p_kind not in ('sop', 'copilot') or p_mode not in ('practice', 'live') then
    raise exception 'Unknown kind of question.' using errcode = 'P0001';
  end if;
  if not (private.module_member(p_organisation_id, 'assistant')
          and private.has_permission(p_organisation_id,
                case when p_kind = 'sop' then 'assistant.ask' else 'assistant.copilot' end)) then
    raise exception 'You do not have permission to use the assistant.' using errcode = '42501';
  end if;
  if p_location_id is not null and not private.can_access_location(p_organisation_id, p_location_id) then
    raise exception 'You do not have access to that property.' using errcode = '42501';
  end if;
  if p_question is null or char_length(btrim(p_question)) not between 2 and 500 then
    raise exception 'Ask a question between 2 and 500 characters long.' using errcode = 'P0001';
  end if;
  select * into s from public.ai_settings where organisation_id = p_organisation_id;
  if p_mode = 'live' then
    if coalesce(s.mode, 'practice') <> 'live'
       or exists (select 1 from public.organisations o where o.id = p_organisation_id and o.is_demo) then
      raise exception 'Live answers are switched off for this business.' using errcode = 'P0001';
    end if;
    select count(*) into used from public.ai_requests r
    where r.organisation_id = p_organisation_id and r.mode = 'live'
      and r.created_at >= (date_trunc('month', now() at time zone 'Europe/London') at time zone 'Europe/London');
    if used >= coalesce(s.monthly_limit, 300) then
      raise exception 'This business has reached its assistant limit for this month.' using errcode = 'P0001';
    end if;
  end if;
  insert into public.ai_requests (organisation_id, user_id, location_id, kind, mode, question)
  values (p_organisation_id, auth.uid(), p_location_id, p_kind, p_mode, btrim(p_question))
  returning id into new_id;
  return new_id;
end;
$function$;
