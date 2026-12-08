-- Taventra Hub · AI Core v0 (2/5): per-organisation AI Core controls on ai_settings.
--
--   core_paused           per-organisation kill switch: no request reaches a model provider
--                         (practice answers still work).
--   monthly_budget_pence  estimated spend cap for live model calls in a calendar month
--                         (Europe/London). Default £5. Practice runs cost nothing.
--
-- ai_set_core_controls(): assistant managers only; audited.

alter table public.ai_settings
  add column core_paused boolean not null default false,
  add column monthly_budget_pence integer not null default 500
    check (monthly_budget_pence between 0 and 1000000);

create or replace function public.ai_set_core_controls(
  p_organisation_id uuid, p_paused boolean, p_monthly_budget_pence integer
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not (private.module_member(p_organisation_id, 'assistant')
          and private.has_permission(p_organisation_id, 'assistant.manage')) then
    raise exception 'You do not have permission to change the assistant settings.' using errcode = '42501';
  end if;
  if p_paused is null or p_monthly_budget_pence is null
     or p_monthly_budget_pence not between 0 and 1000000 then
    raise exception 'Check the assistant settings and try again.' using errcode = 'P0001';
  end if;
  insert into public.ai_settings (organisation_id, core_paused, monthly_budget_pence, updated_by, updated_at)
  values (p_organisation_id, p_paused, p_monthly_budget_pence, auth.uid(), now())
  on conflict (organisation_id) do update
    set core_paused = excluded.core_paused, monthly_budget_pence = excluded.monthly_budget_pence,
        updated_by = excluded.updated_by, updated_at = now();
  insert into public.audit_logs (organisation_id, actor_id, action, entity_type, entity_id, changes)
  values (p_organisation_id, auth.uid(), 'event', 'assistant_settings', p_organisation_id,
          jsonb_build_object('core_paused', p_paused, 'monthly_budget_pence', p_monthly_budget_pence));
end;
$$;

revoke all on function public.ai_set_core_controls(uuid, boolean, integer) from public, anon;
grant execute on function public.ai_set_core_controls(uuid, boolean, integer) to authenticated;
