-- Taventra Hub · Getting started: the Rota step counts any published shift (owner approved 17/12/2026)
-- A business whose shifts were published without a publish record (filled in by import or the
-- demo builder) showed the Rota step as not done. The step is now done when there is a publish
-- record or any published shift. Same function otherwise: SECURITY INVOKER, RLS is the boundary.

create or replace function public.setup_progress(p_org uuid)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select jsonb_build_object(
    'locations', exists (select 1 from public.locations where organisation_id = p_org),
    'team', (select count(*) from (select 1 from public.memberships
                                   where organisation_id = p_org and deleted_at is null limit 2) m) > 1
            or exists (select 1 from public.invitations where organisation_id = p_org),
    'daily_operations', exists (select 1 from public.checklist_templates where organisation_id = p_org),
    'rota', exists (select 1 from public.rota_publications where organisation_id = p_org)
            or exists (select 1 from public.shifts where organisation_id = p_org and status = 'published'),
    'food_safety', exists (select 1 from public.fs_temperature_logs where organisation_id = p_org),
    'stock', exists (select 1 from public.st_items where organisation_id = p_org),
    'events', exists (select 1 from public.ev_events where organisation_id = p_org),
    'tasks', exists (select 1 from public.tasks where organisation_id = p_org),
    'sop_library', exists (select 1 from public.sop_documents where organisation_id = p_org),
    'maintenance', exists (select 1 from public.mt_assets where organisation_id = p_org),
    'audits', exists (select 1 from public.au_templates where organisation_id = p_org),
    'handovers', exists (select 1 from public.handovers where organisation_id = p_org),
    'allergens', exists (select 1 from public.allergen_recipes where organisation_id = p_org)
  )
$$;
revoke all on function public.setup_progress(uuid) from public, anon;
grant execute on function public.setup_progress(uuid) to authenticated;
