-- Taventra Hub · Phase 8A fix: the audit log only accepts insert/update/delete/event, so a
-- change to the assistant settings is logged as an 'event' on 'assistant_settings'.

create or replace function public.ai_save_settings(
  p_organisation_id uuid, p_mode text, p_automation_level text, p_monthly_limit integer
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
  if p_mode not in ('practice', 'live') or p_automation_level not in ('suggest', 'draft', 'routine')
     or p_monthly_limit is null or p_monthly_limit not between 0 and 100000 then
    raise exception 'Check the assistant settings and try again.' using errcode = 'P0001';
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
$$;
