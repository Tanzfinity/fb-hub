-- Taventra Hub · AI readiness sweep, task 4 (10/12/2026): business events for audits, maintenance,
-- stock, briefings, handovers and SOPs, so the AI Core (and later automations) see these changes
-- as they happen. Design: docs/superpowers/specs/2026-12-10-ai-readiness-sweep-design.md §5.3.
--
--   audit.submitted          au_runs: status becomes submitted   run_id, template_id, passed, score_pct, critical_failed
--   audit.approved           au_runs: approved_at is set          run_id, passed
--   maintenance.job_reported mt_jobs: inserted                    job_id, kind, priority, asset_id
--   maintenance.job_fixed    mt_jobs: status becomes fixed        job_id, priority, days_open
--   stock.below_reorder      st_items: on hand falls to or below the reorder level   item_id, on_hand, reorder_level
--   stocktake.approved       st_stocktakes: approved_at is set   stocktake_id, items_counted, items_not_counted
--   briefing.published       briefings: published                 briefing_id, requires_ack, briefing_date
--   handover.submitted       handovers: submitted                 handover_id
--   sop.version_published    sop_versions: status becomes published   document_id, version_no, requires_acknowledgement
--
-- Payloads hold ids, counts and flags only: no titles, notes or names (data minimisation). Every
-- event is operational. Trigger functions are SECURITY DEFINER (emit_business_event is private),
-- search_path '' and not callable by anyone.
-- Read policy: extended, not copied (as 20261213001100). Each kind needs its module, and:
--   audits: audits.manage or audits.conduct, at a property I can access
--   maintenance: maintenance.report or maintenance.manage, at a property I can access
--   stock: stock.count or stock.manage, at a property I can access
--   briefings: any member, at a property I can access (or business-wide), in my department
--   handovers: handovers.write or handovers.acknowledge, at a property I can access, in my department
--   SOPs: any member (SOP versions are business-wide)
-- Tests: supabase/tests/ai_readiness_test.sql (E1-E13).

-- Audits ----------------------------------------------------------------------------------------

create function private.au_run_events()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.status is distinct from 'submitted' and new.status = 'submitted' then
    perform private.emit_business_event(new.organisation_id, 'audit.submitted', 'audit_run', new.id,
      p_location_id => new.location_id, p_occurred_at => coalesce(new.submitted_at, now()),
      p_payload => jsonb_build_object('run_id', new.id, 'template_id', new.template_id, 'passed', new.passed,
                                      'score_pct', new.score_pct, 'critical_failed', new.critical_failed));
  end if;
  if old.approved_at is null and new.approved_at is not null then
    perform private.emit_business_event(new.organisation_id, 'audit.approved', 'audit_run', new.id,
      p_location_id => new.location_id, p_occurred_at => new.approved_at,
      p_payload => jsonb_build_object('run_id', new.id, 'passed', new.passed));
  end if;
  return null;
end;
$$;
revoke all on function private.au_run_events() from public, anon, authenticated;

create trigger au_runs_events after update of status, approved_at on public.au_runs
  for each row execute function private.au_run_events();

-- Maintenance -----------------------------------------------------------------------------------

create function private.mt_job_events()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    perform private.emit_business_event(new.organisation_id, 'maintenance.job_reported', 'maintenance_job', new.id,
      p_location_id => new.location_id, p_occurred_at => new.reported_at,
      p_payload => jsonb_build_object('job_id', new.id, 'kind', new.kind, 'priority', new.priority,
                                      'asset_id', new.asset_id));
  elsif old.status is distinct from 'fixed' and new.status = 'fixed' then
    perform private.emit_business_event(new.organisation_id, 'maintenance.job_fixed', 'maintenance_job', new.id,
      p_location_id => new.location_id, p_occurred_at => coalesce(new.fixed_at, now()),
      p_payload => jsonb_build_object('job_id', new.id, 'priority', new.priority,
        'days_open', floor(extract(epoch from (coalesce(new.fixed_at, now()) - new.reported_at)) / 86400)::integer));
  end if;
  return null;
end;
$$;
revoke all on function private.mt_job_events() from public, anon, authenticated;

create trigger mt_jobs_events after insert or update of status on public.mt_jobs
  for each row execute function private.mt_job_events();

-- Stock -----------------------------------------------------------------------------------------

create function private.st_item_below_reorder_event()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.emit_business_event(new.organisation_id, 'stock.below_reorder', 'stock_item', new.id,
    p_location_id => new.location_id,
    p_payload => jsonb_build_object('item_id', new.id, 'on_hand', new.on_hand, 'reorder_level', new.reorder_level));
  return null;
end;
$$;
revoke all on function private.st_item_below_reorder_event() from public, anon, authenticated;

-- Once per crossing: only when on hand moves from above the level to at or below it.
create trigger st_items_below_reorder_event after update of on_hand on public.st_items
  for each row
  when (new.reorder_level is not null and old.on_hand > new.reorder_level and new.on_hand <= new.reorder_level)
  execute function private.st_item_below_reorder_event();

create function private.st_stocktake_approved_event()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.emit_business_event(new.organisation_id, 'stocktake.approved', 'stocktake', new.id,
    p_location_id => new.location_id, p_occurred_at => new.approved_at,
    p_payload => jsonb_build_object('stocktake_id', new.id, 'items_counted', new.items_counted,
                                    'items_not_counted', new.items_not_counted));
  return null;
end;
$$;
revoke all on function private.st_stocktake_approved_event() from public, anon, authenticated;

create trigger st_stocktakes_approved_event after update of approved_at on public.st_stocktakes
  for each row when (old.approved_at is null and new.approved_at is not null)
  execute function private.st_stocktake_approved_event();

-- Briefings and handovers -----------------------------------------------------------------------

create function private.briefing_published_event()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.published_at is not null and (tg_op = 'INSERT' or old.published_at is null) then
    perform private.emit_business_event(new.organisation_id, 'briefing.published', 'briefing', new.id,
      p_location_id => new.location_id, p_department_id => new.department_id, p_occurred_at => new.published_at,
      p_payload => jsonb_build_object('briefing_id', new.id, 'requires_ack', new.requires_ack,
                                      'briefing_date', new.briefing_date));
  end if;
  return null;
end;
$$;
revoke all on function private.briefing_published_event() from public, anon, authenticated;

create trigger briefings_published_event after insert or update of published_at on public.briefings
  for each row execute function private.briefing_published_event();

create function private.handover_submitted_event()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.submitted_at is not null and (tg_op = 'INSERT' or old.submitted_at is null) then
    perform private.emit_business_event(new.organisation_id, 'handover.submitted', 'handover', new.id,
      p_location_id => new.location_id, p_department_id => new.department_id, p_occurred_at => new.submitted_at,
      p_payload => jsonb_build_object('handover_id', new.id));
  end if;
  return null;
end;
$$;
revoke all on function private.handover_submitted_event() from public, anon, authenticated;

create trigger handovers_submitted_event after insert or update of submitted_at on public.handovers
  for each row execute function private.handover_submitted_event();

-- SOPs ------------------------------------------------------------------------------------------

create function private.sop_version_published_event()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = 'published' and (tg_op = 'INSERT' or old.status is distinct from 'published') then
    perform private.emit_business_event(new.organisation_id, 'sop.version_published', 'sop_version', new.id,
      p_occurred_at => coalesce(new.published_at, now()),
      p_payload => jsonb_build_object('document_id', new.document_id, 'version_no', new.version_no,
                                      'requires_acknowledgement', new.requires_acknowledgement));
  end if;
  return null;
end;
$$;
revoke all on function private.sop_version_published_event() from public, anon, authenticated;

create trigger sop_versions_published_event after insert or update of status on public.sop_versions
  for each row execute function private.sop_version_published_event();

-- Business events: who can read the new kinds ---------------------------------------------------

do $$
declare
  v_qual text;
  -- At a property I can access.
  v_prop constant text := $q$(organisation_id in (select private.rls_permission_orgs('locations.access_all'))
              or (organisation_id, location_id) in
                 (select a.organisation_id, a.location_id from private.rls_assigned_locations() a))$q$;
  -- In my department (as the shift and task events, 20261209100100).
  v_dept constant text := $q$(department_id is null
              or organisation_id in (select private.rls_all_department_orgs())
              or (organisation_id, location_id) in
                 (select a.organisation_id, a.location_id from private.rls_department_assignments() a
                  where a.department_id is null)
              or (organisation_id, location_id, department_id) in
                 (select a.organisation_id, a.location_id, a.department_id from private.rls_department_assignments() a)
              or (location_id is null
                  and (organisation_id in (select a.organisation_id from private.rls_department_assignments() a
                                           where a.department_id is null)
                       or (organisation_id, department_id) in
                          (select a.organisation_id, a.department_id from private.rls_department_assignments() a))))$q$;
begin
  select qual into v_qual from pg_policies
  where schemaname = 'public' and tablename = 'business_events' and policyname = 'business_events_read';
  if v_qual is null then
    raise exception 'ai_events_operations: business_events_read policy not found';
  end if;
  execute 'drop policy business_events_read on public.business_events';
  execute format($p$
    create policy business_events_read on public.business_events for select to authenticated
    using ((%1$s)
      or (sensitivity <> 'restricted'
          and organisation_id in (select private.rls_member_orgs())
          and ((kind in ('audit.submitted', 'audit.approved')
                and organisation_id in (select private.rls_module_orgs('audits'))
                and (organisation_id in (select private.rls_permission_orgs('audits.manage'))
                     or organisation_id in (select private.rls_permission_orgs('audits.conduct')))
                and %2$s)
               or (kind in ('maintenance.job_reported', 'maintenance.job_fixed')
                   and organisation_id in (select private.rls_module_orgs('maintenance'))
                   and (organisation_id in (select private.rls_permission_orgs('maintenance.report'))
                        or organisation_id in (select private.rls_permission_orgs('maintenance.manage')))
                   and %2$s)
               or (kind in ('stock.below_reorder', 'stocktake.approved')
                   and organisation_id in (select private.rls_module_orgs('stock'))
                   and (organisation_id in (select private.rls_permission_orgs('stock.count'))
                        or organisation_id in (select private.rls_permission_orgs('stock.manage')))
                   and %2$s)
               or (kind = 'briefing.published'
                   and organisation_id in (select private.rls_module_orgs('briefings'))
                   and (location_id is null or %2$s)
                   and %3$s)
               or (kind = 'handover.submitted'
                   and organisation_id in (select private.rls_module_orgs('handovers'))
                   and (organisation_id in (select private.rls_permission_orgs('handovers.write'))
                        or organisation_id in (select private.rls_permission_orgs('handovers.acknowledge')))
                   and %2$s
                   and %3$s)
               or (kind = 'sop.version_published'
                   and organisation_id in (select private.rls_module_orgs('sop_library'))))))
  $p$, v_qual, v_prop, v_dept);
end;
$$;
