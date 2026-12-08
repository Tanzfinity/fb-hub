-- Taventra Hub · AI Core v0 review fix (M4): who may read the AI status and spend.
--
-- Before: any member of a business with the assistant switched on could read its monthly AI
-- budget and this month's spend.
-- Now: only people who can use the assistant (assistant.ask, assistant.copilot or
-- assistant.manage) can read the status; they see whether answers are live, paused and
-- whether budget is left. The budget and spend figures are returned only to assistant
-- managers (null for everyone else). The return type changes, so the function is replaced.

drop function public.ai_core_status(uuid);

create function public.ai_core_status(p_organisation_id uuid)
returns table (paused boolean, live_mode boolean, budget_left boolean,
               monthly_budget_pence integer, used_millipence bigint)
language plpgsql
stable
security definer
set search_path = ''
as $$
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
    coalesce(s.mode, 'practice') = 'live',
    v_used < v_budget::bigint * 1000,
    case when v_manager then v_budget end,
    case when v_manager then v_used end;
end;
$$;

revoke all on function public.ai_core_status(uuid) from public, anon;
grant execute on function public.ai_core_status(uuid) to authenticated;
