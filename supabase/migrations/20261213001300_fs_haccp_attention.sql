-- Taventra Hub · HACCP and suppliers in the Action Centre, the document expiry sweep, the report's
-- download log and the AI Core tools (HACCP and supplier approval, task 4; 10/12/2026).
-- Design: docs/superpowers/specs/2026-12-10-haccp-supplier-approval-design.md §5.5 and §7.
--
--   * private.action_items_for: started from the latest definition
--     (20261211000000_action_centre_prologue.sql), copied exactly; the changes are six new kinds and
--     the permission/module checks they need:
--       haccp_no_plan (2)               property with Food safety and no published plan
--                                       (food_safety.record or .manage, at a property I can access)
--       haccp_review_due (2, 1 overdue)  plan review within 30 days              (food_safety.manage)
--       haccp_change_recorded (2)       changes since the plan in force was published  (manage)
--       supplier_review_due (2, 1)      supplier review within 30 days                 (manage)
--       supplier_document_expiring (2, 1 expired)  unless replaced by a later one      (manage)
--       delivery_unapproved_supplier (2)  deliveries in the last 7 days with a reason  (manage)
--     If another branch changes this function, merge both changes into one new definition.
--   * private.fs_supplier_doc_sweep(): emits supplier.document_expiring once per document when it
--     is within 30 days of expiry (expiry_event_sent_on records it). pg_cron job
--     supplier-docs-sweep, daily at 03:17 UTC.
--   * log_export: started from the latest definition (20261213000900_export_audit_more_reports.sql),
--     copied exactly; adds kind haccp (the "HACCP and suppliers" report: Food safety on and
--     food_safety.record or .manage).
--   * private.ai_core_tools: haccp_plan_status and suppliers_attention (operational, read, Level 1).
-- Tests: supabase/tests/haccp_suppliers_test.sql (A1-A4), export_audit_test.sql (E14),
-- action_centre_test.sql, action_centre_speed_test.sql.

create or replace function private.action_items_for(p_organisation_id uuid, p_kinds text[])
returns table (kind text, severity integer, title text, detail text, due_at timestamptz,
               link text, ref_id uuid, location_id uuid)
language plpgsql
stable
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_all boolean := p_kinds is null;
  v_today date;
  v_mid uuid;
  v_can_approve_allergens boolean;
  v_p_actions_resolve boolean;
  v_p_audits_conduct boolean;
  v_p_audits_manage boolean;
  v_p_checklists_complete boolean;
  v_p_checklists_manage boolean;
  v_p_events_manage boolean;
  v_p_food_safety_record boolean;
  v_p_food_safety_manage boolean;
  v_p_locations_all boolean;
  v_p_handovers_acknowledge boolean;
  v_p_incidents_manage boolean;
  v_p_maintenance_manage boolean;
  v_p_rota_manage boolean;
  v_p_sops_approve boolean;
  v_p_stock_manage boolean;
  v_p_time_manage boolean;
  v_m_allergens boolean;
  v_m_audits boolean;
  v_m_events boolean;
  v_m_food_safety boolean;
  v_m_maintenance boolean;
  v_m_rota boolean;
  v_m_stock boolean;
  v_m_time_attendance boolean;
  v_perms text[];
  v_need_modules text[] := '{}';
  v_modules text[];
begin
  -- Each check runs only when every kind is asked for or a listed kind needs it. A check
  -- left unset (null) is read only by parts whose own kind guard is already false.
  if v_all or p_kinds && array[
    'checklist_overdue', 'certificate_expiring', 'briefing_unread', 'cleaning_missed',
    'temperature_missing', 'leave_pending', 'maintenance_overdue', 'maintenance_mine',
    'service_due', 'warranty_expiring', 'audit_action_overdue', 'audit_action_mine',
    'audit_due', 'stock_low', 'event_numbers_due', 'event_task_mine',
    'haccp_no_plan', 'haccp_review_due', 'haccp_change_recorded', 'supplier_review_due',
    'supplier_document_expiring', 'delivery_unapproved_supplier'
  ]::text[] then
    v_today := private.org_today(p_organisation_id);
  end if;
  if v_all or p_kinds && array[
    'clock_in_missing', 'leave_pending', 'claim_pending', 'swap_pending',
    'availability_pending', 'timesheets_to_approve'
  ]::text[] then
    v_mid := private.my_membership(p_organisation_id);
  end if;
  if v_all or p_kinds && array[
    'allergen_review', 'allergen_unapproved'
  ]::text[] then
    v_can_approve_allergens := private.can_approve_allergens(p_organisation_id);
  end if;
  if v_all or p_kinds && array[
    'corrective_action'
  ]::text[] then
    v_perms := coalesce(v_perms, private.my_permission_keys(p_organisation_id));
    v_p_actions_resolve := 'actions.resolve' = any (v_perms);
  end if;
  if v_all or p_kinds && array[
    'audit_due'
  ]::text[] then
    v_perms := coalesce(v_perms, private.my_permission_keys(p_organisation_id));
    v_p_audits_conduct := 'audits.conduct' = any (v_perms);
  end if;
  if v_all or p_kinds && array[
    'audit_approval', 'audit_action_overdue', 'audit_due'
  ]::text[] then
    v_perms := coalesce(v_perms, private.my_permission_keys(p_organisation_id));
    v_p_audits_manage := 'audits.manage' = any (v_perms);
  end if;
  if v_all or p_kinds && array[
    'checklist_overdue'
  ]::text[] then
    v_perms := coalesce(v_perms, private.my_permission_keys(p_organisation_id));
    v_p_checklists_complete := 'checklists.complete' = any (v_perms);
  end if;
  if v_all or p_kinds && array[
    'checklist_countersign', 'checklist_overdue'
  ]::text[] then
    v_perms := coalesce(v_perms, private.my_permission_keys(p_organisation_id));
    v_p_checklists_manage := 'checklists.manage' = any (v_perms);
  end if;
  if v_all or p_kinds && array[
    'event_numbers_due', 'event_sheet_unissued'
  ]::text[] then
    v_perms := coalesce(v_perms, private.my_permission_keys(p_organisation_id));
    v_p_events_manage := 'events.manage' = any (v_perms);
  end if;
  if v_all or p_kinds && array[
    'cleaning_missed', 'temperature_missing', 'haccp_no_plan'
  ]::text[] then
    v_perms := coalesce(v_perms, private.my_permission_keys(p_organisation_id));
    v_p_food_safety_record := 'food_safety.record' = any (v_perms);
  end if;
  if v_all or p_kinds && array[
    'haccp_no_plan', 'haccp_review_due', 'haccp_change_recorded', 'supplier_review_due',
    'supplier_document_expiring', 'delivery_unapproved_supplier'
  ]::text[] then
    v_perms := coalesce(v_perms, private.my_permission_keys(p_organisation_id));
    v_p_food_safety_manage := 'food_safety.manage' = any (v_perms);
  end if;
  if v_all or p_kinds && array[
    'haccp_no_plan'
  ]::text[] then
    v_perms := coalesce(v_perms, private.my_permission_keys(p_organisation_id));
    v_p_locations_all := 'locations.access_all' = any (v_perms);
  end if;
  if v_all or p_kinds && array[
    'handover_unacknowledged'
  ]::text[] then
    v_perms := coalesce(v_perms, private.my_permission_keys(p_organisation_id));
    v_p_handovers_acknowledge := 'handovers.acknowledge' = any (v_perms);
  end if;
  if v_all or p_kinds && array[
    'incident_open'
  ]::text[] then
    v_perms := coalesce(v_perms, private.my_permission_keys(p_organisation_id));
    v_p_incidents_manage := 'incidents.manage' = any (v_perms);
  end if;
  if v_all or p_kinds && array[
    'maintenance_urgent', 'maintenance_overdue', 'service_due', 'warranty_expiring'
  ]::text[] then
    v_perms := coalesce(v_perms, private.my_permission_keys(p_organisation_id));
    v_p_maintenance_manage := 'maintenance.manage' = any (v_perms);
  end if;
  if v_all or p_kinds && array[
    'open_shift_soon', 'leave_pending', 'claim_pending', 'swap_pending',
    'availability_pending'
  ]::text[] then
    v_perms := coalesce(v_perms, private.my_permission_keys(p_organisation_id));
    v_p_rota_manage := 'rota.manage' = any (v_perms);
  end if;
  if v_all or p_kinds && array[
    'sop_review'
  ]::text[] then
    v_perms := coalesce(v_perms, private.my_permission_keys(p_organisation_id));
    v_p_sops_approve := 'sops.approve' = any (v_perms);
  end if;
  if v_all or p_kinds && array[
    'stock_low', 'stocktake_approval', 'stocktake_open'
  ]::text[] then
    v_perms := coalesce(v_perms, private.my_permission_keys(p_organisation_id));
    v_p_stock_manage := 'stock.manage' = any (v_perms);
  end if;
  if v_all or p_kinds && array[
    'clock_in_missing', 'timesheets_to_approve'
  ]::text[] then
    v_perms := coalesce(v_perms, private.my_permission_keys(p_organisation_id));
    v_p_time_manage := 'time.manage' = any (v_perms);
  end if;
  if v_all or p_kinds && array[
    'allergen_review', 'allergen_unapproved', 'allergen_unread'
  ]::text[] then
    v_need_modules := v_need_modules || 'allergens'::text;
  end if;
  if v_all or p_kinds && array[
    'audit_approval', 'audit_action_overdue', 'audit_action_mine', 'audit_due'
  ]::text[] then
    v_need_modules := v_need_modules || 'audits'::text;
  end if;
  if v_all or p_kinds && array[
    'event_numbers_due', 'event_sheet_unissued', 'event_task_mine'
  ]::text[] then
    v_need_modules := v_need_modules || 'events'::text;
  end if;
  if v_all or p_kinds && array[
    'cleaning_missed', 'temperature_missing',
    'haccp_no_plan', 'haccp_review_due', 'haccp_change_recorded', 'supplier_review_due',
    'supplier_document_expiring', 'delivery_unapproved_supplier'
  ]::text[] then
    v_need_modules := v_need_modules || 'food_safety'::text;
  end if;
  if v_all or p_kinds && array[
    'maintenance_urgent', 'maintenance_overdue', 'maintenance_mine', 'service_due',
    'warranty_expiring'
  ]::text[] then
    v_need_modules := v_need_modules || 'maintenance'::text;
  end if;
  if v_all or p_kinds && array[
    'open_shift_soon', 'leave_pending', 'claim_pending', 'swap_pending',
    'availability_pending'
  ]::text[] then
    v_need_modules := v_need_modules || 'rota'::text;
  end if;
  if v_all or p_kinds && array[
    'stock_low', 'stocktake_approval', 'stocktake_open'
  ]::text[] then
    v_need_modules := v_need_modules || 'stock'::text;
  end if;
  if v_all or p_kinds && array[
    'clock_in_missing', 'timesheets_to_approve'
  ]::text[] then
    v_need_modules := v_need_modules || 'time_attendance'::text;
  end if;

  if cardinality(v_need_modules) > 0 then
    v_modules := private.my_modules(p_organisation_id, v_need_modules);
    v_m_allergens := case when 'allergens' = any (v_need_modules) then 'allergens' = any (v_modules) end;
    v_m_audits := case when 'audits' = any (v_need_modules) then 'audits' = any (v_modules) end;
    v_m_events := case when 'events' = any (v_need_modules) then 'events' = any (v_modules) end;
    v_m_food_safety := case when 'food_safety' = any (v_need_modules) then 'food_safety' = any (v_modules) end;
    v_m_maintenance := case when 'maintenance' = any (v_need_modules) then 'maintenance' = any (v_modules) end;
    v_m_rota := case when 'rota' = any (v_need_modules) then 'rota' = any (v_modules) end;
    v_m_stock := case when 'stock' = any (v_need_modules) then 'stock' = any (v_modules) end;
    v_m_time_attendance := case when 'time_attendance' = any (v_need_modules) then 'time_attendance' = any (v_modules) end;
  end if;

  return query

  with org as (
    select id, coalesce(timezone, 'Europe/London') as tz from public.organisations where id = p_organisation_id
  ),
  comp as materialized (
    select ci.membership_id, ci.qualification_type_id, ci.qualification_name, ci.status,
           ci.certificate_id, ci.expires_on
    from public.competency_compliance_items(p_organisation_id, 30) ci
    where (v_all or p_kinds && array['certificate_expiring', 'qualification_missing',
                                     'qualification_expired']::text[])
  )
  select 'checklist_countersign', 2, ct.name, l.name, cr.completed_at,
         '/checklists/runs/' || cr.id, cr.id, cr.location_id
  from public.checklist_runs cr
  join public.checklist_templates ct on ct.id = cr.template_id
  join public.locations l on l.id = cr.location_id
  where (v_all or 'checklist_countersign' = any (p_kinds))
    and (cr.organisation_id = p_organisation_id and cr.status = 'completed'
    and cr.completed_at > now() - interval '3 days'
    and cr.completed_by is distinct from (select auth.uid())
    and exists (select 1 from public.checklist_responses x where x.run_id = cr.id and x.is_out_of_range)
    and not exists (select 1 from public.checklist_verifications v where v.run_id = cr.id)
    and v_p_checklists_manage)

  union all
  select 'checklist_overdue', case when tc.category = 'food_safety' then 1 else 2 end,
         tc.template_name, tc.location_name,
         ((v_today + tc.due_time) at time zone org.tz),
         '/checklists',
         md5('checklist_overdue:' || tc.template_id || ':' || tc.location_id || ':'
             || v_today)::uuid,
         tc.location_id
  from public.todays_checklists(p_organisation_id) tc
  cross join org
  where (v_all or 'checklist_overdue' = any (p_kinds))
    and (tc.is_overdue
    and (v_p_checklists_complete
         or v_p_checklists_manage))

  union all
  select 'corrective_action', 1, ca.title, coalesce(l.name, ''), ca.due_at, '/actions', ca.id, ca.location_id
  from public.corrective_actions ca
  left join public.locations l on l.id = ca.location_id
  where (v_all or 'corrective_action' = any (p_kinds))
    and (ca.organisation_id = p_organisation_id and ca.status = 'open'
    and v_p_actions_resolve)

  union all
  select 'sop_acknowledgement', 3, d.title, coalesce(v.change_summary, ''), v.published_at,
         '/sops/' || d.id, v.id, null::uuid
  from public.sop_documents d
  join public.sop_versions v on v.id = d.current_version_id
  where (v_all or 'sop_acknowledgement' = any (p_kinds))
    and (d.organisation_id = p_organisation_id and d.archived_at is null
    and private.sop_ack_required(v.id, (select auth.uid()))
    and not exists (select 1 from public.sop_acknowledgements a
                    where a.version_id = v.id and a.user_id = (select auth.uid())))

  union all
  select 'sop_review', 2, d.title, coalesce(v.change_summary, ''), v.submitted_at, '/sops/' || d.id, v.id, null::uuid
  from public.sop_versions v
  join public.sop_documents d on d.id = v.document_id
  where (v_all or 'sop_review' = any (p_kinds))
    and (v.organisation_id = p_organisation_id and v.status = 'in_review'
    and v_p_sops_approve)

  union all
  select 'task_overdue', case when t.priority in ('urgent', 'high') then 1 else 2 end,
         t.title, coalesce(l.name, ''), t.due_at, '/tasks/' || t.id, t.id, t.location_id
  from public.tasks t
  left join public.locations l on l.id = t.location_id
  where (v_all or 'task_overdue' = any (p_kinds))
    and (t.organisation_id = p_organisation_id and t.status = 'open' and t.due_at < now())

  union all
  select 'handover_unacknowledged', 2, h.shift_label, l.name, h.submitted_at, '/handovers/' || h.id, h.id, h.location_id
  from public.handovers h
  join public.locations l on l.id = h.location_id
  where (v_all or 'handover_unacknowledged' = any (p_kinds))
    and (h.organisation_id = p_organisation_id and h.acknowledged_at is null
    and h.submitted_at > now() - interval '48 hours'
    and h.author_id <> (select auth.uid())
    and v_p_handovers_acknowledge)

  union all
  -- Certificates expired or expiring within 30 days (mine, or my team's via RLS);
  -- ignored when a later certificate with the same name exists.
  select 'certificate_expiring', case when ce.expires_on < v_today then 1 else 2 end,
         ce.name, coalesce(p.preferred_name, p.full_name, p.email, ''),
         (ce.expires_on::timestamp at time zone org.tz), '/staff/' || ce.membership_id, ce.id, null::uuid
  from public.certificates ce
  join public.memberships m on m.id = ce.membership_id and m.status = 'active'
  left join public.profiles p on p.id = m.user_id
  cross join org
  where (v_all or 'certificate_expiring' = any (p_kinds))
    and (ce.organisation_id = p_organisation_id
    and ce.expires_on is not null
    and ce.expires_on <= v_today + 30
    and not exists (
      select 1 from public.certificates newer
      where newer.membership_id = ce.membership_id and newer.name = ce.name
        and newer.id <> ce.id and (newer.expires_on is null or newer.expires_on > ce.expires_on))
    -- An expired certificate that a required qualification rests on shows as
    -- qualification_expired instead (20261209300300), so it is not listed twice.
    and not (ce.expires_on < v_today and ce.id in (
      select ci.certificate_id from comp ci
      where ci.status = 'expired' and ci.certificate_id is not null)))

  union all
  -- Required qualifications missing or expired (mine, or people I can see with staff.view;
  -- the function applies the Staff module, location and department scope).
  select case when ci.status = 'missing' then 'qualification_missing' else 'qualification_expired' end,
         case when ci.status = 'expired' then 1 else 2 end,
         ci.qualification_name, coalesce(p.preferred_name, p.full_name, p.email, ''),
         (ci.expires_on::timestamp at time zone org.tz), '/staff/' || ci.membership_id,
         md5(case when ci.status = 'missing' then 'qualification_missing:' else 'qualification_expired:' end
             || ci.membership_id || ':' || ci.qualification_type_id)::uuid,
         null::uuid
  from comp ci
  join public.memberships m on m.id = ci.membership_id
  left join public.profiles p on p.id = m.user_id
  cross join org
  where (v_all or p_kinds && array['qualification_missing', 'qualification_expired']::text[])
    and ((ci.status = 'missing' and (v_all or 'qualification_missing' = any (p_kinds)))
      or (ci.status = 'expired' and (v_all or 'qualification_expired' = any (p_kinds))))

  union all
  -- Issues: open ones for managers at the property, and anything assigned to me.
  select 'incident_open', case when r.severity in ('high', 'critical') then 1 else 2 end,
         r.title, l.name, r.reported_at, '/issues/' || r.id, r.id, r.location_id
  from public.incident_reports r
  join public.locations l on l.id = r.location_id
  where (v_all or 'incident_open' = any (p_kinds))
    and (r.organisation_id = p_organisation_id and r.status <> 'resolved'
    and (r.assigned_to = (select auth.uid())
         or (r.assigned_to is null and v_p_incidents_manage)))

  union all
  -- Briefings for today or yesterday that I still need to read.
  select 'briefing_unread', 2, b.title, coalesce(l.name, ''), b.published_at, '/briefings/' || b.id, b.id, b.location_id
  from public.briefings b
  left join public.locations l on l.id = b.location_id
  where (v_all or 'briefing_unread' = any (p_kinds))
    and (b.organisation_id = p_organisation_id and b.archived_at is null and b.requires_ack
    and b.briefing_date between v_today - 1 and v_today
    and b.published_by <> (select auth.uid())
    and private.briefing_audience(p_organisation_id, b.location_id, b.department_id, (select auth.uid()))
    and not exists (select 1 from public.briefing_acknowledgements a
                    where a.briefing_id = b.id and a.user_id = (select auth.uid())))

  union all
  -- Approved dishes whose recipe or ingredients changed: the approver must review.
  select 'allergen_review', 1, r.name, coalesce(r.review_subject, ''), r.review_since,
         '/allergens/dishes/' || r.id, r.id, null::uuid
  from public.allergen_recipes r
  where (v_all or 'allergen_review' = any (p_kinds))
    and (r.organisation_id = p_organisation_id and r.archived_at is null
    and r.review_since is not null
    and v_m_allergens
    and v_can_approve_allergens)

  union all
  -- Dishes never approved yet.
  select 'allergen_unapproved', 2, r.name, coalesce(r.category, ''), r.created_at,
         '/allergens/dishes/' || r.id, r.id, null::uuid
  from public.allergen_recipes r
  where (v_all or 'allergen_unapproved' = any (p_kinds))
    and (r.organisation_id = p_organisation_id and r.archived_at is null
    and not r.is_sub_recipe and r.approved_version_id is null
    and v_m_allergens
    and v_can_approve_allergens)

  union all
  -- Changed allergen information I have not confirmed reading (one line each).
  select 'allergen_unread', 2, v.name, '', v.approved_at, '/allergens/dishes/' || r.id, v.id, null::uuid
  from public.allergen_recipes r
  join public.allergen_dish_versions v on v.id = r.approved_version_id
  where (v_all or 'allergen_unread' = any (p_kinds))
    and (r.organisation_id = p_organisation_id and r.archived_at is null
    and v.version_no > 1
    and v.approved_by is distinct from (select auth.uid())
    and v_m_allergens
    and not exists (select 1 from public.allergen_acknowledgements a
                    where a.version_id = v.id and a.user_id = (select auth.uid())))

  union all
  -- Cleaning periods that ended in the last 7 days without a sign-off (can still be signed off late).
  select 'cleaning_missed', 2, c.title, coalesce(l.name, ''),
         ((c.period_end + 1)::timestamp at time zone org.tz), '/food-safety/cleaning',
         md5('cleaning_missed:' || c.task_id || ':' || c.period_start)::uuid, c.location_id
  from public.fs_cleaning_schedule(p_organisation_id, v_today - 7,
                                   v_today) c
  join public.locations l on l.id = c.location_id
  cross join org
  where (v_all or 'cleaning_missed' = any (p_kinds))
    and (c.status = 'missed'
    and c.period_end >= v_today - 7
    and v_m_food_safety
    and v_p_food_safety_record)

  union all
  -- Equipment with no temperature reading today, once it is past midday.
  select 'temperature_missing', 2, e.name, l.name,
         ((v_today + time '12:00') at time zone org.tz), '/food-safety',
         md5('temperature_missing:' || e.id || ':' || v_today)::uuid, e.location_id
  from public.fs_equipment e
  join public.locations l on l.id = e.location_id
  cross join org
  where (v_all or 'temperature_missing' = any (p_kinds))
    and (e.organisation_id = p_organisation_id and e.archived_at is null
    and (now() at time zone org.tz)::time >= time '12:00'
    and v_m_food_safety
    and v_p_food_safety_record
    and not exists (select 1 from public.fs_temperature_logs tl
                    where tl.equipment_id = e.id
                      and tl.recorded_at >= (v_today::timestamp at time zone org.tz)))

  union all
  -- Someone in my team whose published shift started over 15 minutes ago and who
  -- has not clocked in (ignoring people on approved leave that day).
  select 'clock_in_missing', 1, coalesce(p.preferred_name, p.full_name, p.email, ''), l.name, s.starts_at,
         '/rota?week=' || to_char(date_trunc('week', (s.starts_at at time zone org.tz))::date, 'YYYY-MM-DD')
           || '&view=day&day=' || to_char((s.starts_at at time zone org.tz)::date, 'YYYY-MM-DD'),
         s.id, s.location_id
  from public.shifts s
  join public.memberships m on m.id = s.membership_id and m.status = 'active'
  left join public.profiles p on p.id = m.user_id
  join public.locations l on l.id = s.location_id
  cross join org
  where (v_all or 'clock_in_missing' = any (p_kinds))
    and (s.organisation_id = p_organisation_id and s.status = 'published' and s.membership_id is not null
    and s.starts_at <= now() - interval '15 minutes'
    and s.starts_at > now() - interval '12 hours'
    and s.ends_at > now()
    and v_m_time_attendance
    and v_p_time_manage
    and s.membership_id in (select private.rls_viewable_members('time.manage'))
    and s.membership_id is distinct from v_mid
    and not exists (select 1 from public.time_entries te
                    where te.membership_id = s.membership_id
                      and (te.shift_id = s.id
                           or (te.clock_in_at >= s.starts_at - interval '3 hours' and te.clock_in_at < s.ends_at)))
    and not exists (select 1 from public.leave_requests lr
                    where lr.membership_id = s.membership_id and lr.status = 'approved'
                      and lr.start_time is null
                      and (s.starts_at at time zone org.tz)::date between lr.starts_on and lr.ends_on))

  union all
  -- Open shifts in departments I plan, starting in the next 48 hours.
  select 'open_shift_soon', case when s.starts_at < now() + interval '12 hours' then 1 else 2 end,
         coalesce(nullif(s.role_label, ''), d.name, ''), l.name, s.starts_at,
         '/rota?week=' || to_char(date_trunc('week', (s.starts_at at time zone org.tz))::date, 'YYYY-MM-DD')
           || '&view=day&day=' || to_char((s.starts_at at time zone org.tz)::date, 'YYYY-MM-DD'),
         s.id, s.location_id
  from public.shifts s
  join public.locations l on l.id = s.location_id
  left join public.departments d on d.id = s.department_id
  cross join org
  where (v_all or 'open_shift_soon' = any (p_kinds))
    and (s.organisation_id = p_organisation_id and s.membership_id is null and s.status = 'published'
    and s.starts_at > now() and s.starts_at < now() + interval '48 hours'
    and v_m_rota
    and v_p_rota_manage
    and private.can_manage_department(p_organisation_id, s.location_id, s.department_id))

  union all
  -- Leave waiting for my decision (urgent when it starts within three days).
  select 'leave_pending', case when lr.starts_on <= v_today + 3 then 1 else 2 end,
         coalesce(p.preferred_name, p.full_name, p.email, ''),
         to_char(lr.starts_on, 'DD/MM/YYYY')
           || case when lr.ends_on <> lr.starts_on then ' – ' || to_char(lr.ends_on, 'DD/MM/YYYY') else '' end,
         lr.created_at, '/approvals', lr.id, null::uuid
  from public.leave_requests lr
  join public.memberships m on m.id = lr.membership_id
  left join public.profiles p on p.id = m.user_id
  where (v_all or 'leave_pending' = any (p_kinds))
    and (lr.organisation_id = p_organisation_id and lr.status = 'pending'
    and v_m_rota
    and v_p_rota_manage
    and lr.membership_id in (select private.rls_manageable_members('rota.manage'))
    and lr.membership_id is distinct from v_mid)

  union all
  -- Open-shift claims waiting for my decision.
  select 'claim_pending', case when s.starts_at < now() + interval '24 hours' then 1 else 2 end,
         coalesce(p.preferred_name, p.full_name, p.email, ''), l.name, c.created_at, '/approvals', c.id, s.location_id
  from public.shift_claims c
  join public.shifts s on s.id = c.shift_id
  join public.locations l on l.id = s.location_id
  join public.memberships m on m.id = c.membership_id
  left join public.profiles p on p.id = m.user_id
  where (v_all or 'claim_pending' = any (p_kinds))
    and (c.organisation_id = p_organisation_id and c.status = 'pending'
    and v_m_rota
    and v_p_rota_manage
    and c.membership_id in (select private.rls_manageable_members('rota.manage'))
    and c.membership_id is distinct from v_mid)

  union all
  -- Shift swaps both people agreed, waiting for my approval.
  select 'swap_pending', case when s.starts_at < now() + interval '24 hours' then 1 else 2 end,
         coalesce(p.preferred_name, p.full_name, p.email, ''), l.name, sw.created_at, '/approvals', sw.id, s.location_id
  from public.shift_swaps sw
  join public.shifts s on s.id = sw.shift_id
  join public.locations l on l.id = s.location_id
  join public.memberships m on m.id = sw.from_membership_id
  left join public.profiles p on p.id = m.user_id
  where (v_all or 'swap_pending' = any (p_kinds))
    and (sw.organisation_id = p_organisation_id and sw.status = 'accepted'
    and v_m_rota
    and v_p_rota_manage
    and sw.from_membership_id in (select private.rls_manageable_members('rota.manage'))
    and sw.from_membership_id is distinct from v_mid
    and sw.taker_membership_id is distinct from v_mid)

  union all
  -- Availability changes waiting for my approval.
  select 'availability_pending', 3, coalesce(p.preferred_name, p.full_name, p.email, ''), '',
         av.created_at, '/approvals', av.id, null::uuid
  from public.availability av
  join public.memberships m on m.id = av.membership_id
  left join public.profiles p on p.id = m.user_id
  where (v_all or 'availability_pending' = any (p_kinds))
    and (av.organisation_id = p_organisation_id and av.status = 'pending'
    and v_m_rota
    and v_p_rota_manage
    and av.membership_id in (select private.rls_manageable_members('rota.manage'))
    and av.membership_id is distinct from v_mid)

  union all
  -- Finished timesheets waiting for approval: one line per property, with the count.
  select 'timesheets_to_approve', case when min(te.clock_out_at) < now() - interval '3 days' then 2 else 3 end,
         l.name, count(*)::text, min(te.clock_out_at), '/rota/timesheets', te.location_id, te.location_id
  from public.time_entries te
  join public.locations l on l.id = te.location_id
  where (v_all or 'timesheets_to_approve' = any (p_kinds))
    and (te.organisation_id = p_organisation_id and te.status = 'completed'
    and v_m_time_attendance
    and v_p_time_manage
    and te.membership_id in (select private.rls_viewable_members('time.manage'))
    and te.membership_id is distinct from v_mid)
  group by te.location_id, l.name

  union all
  -- Open urgent or high-priority repair jobs at my properties (managers).
  select 'maintenance_urgent', case when j.priority = 'urgent' then 1 else 2 end, j.title, l.name,
         coalesce((j.due_on::timestamp at time zone org.tz), j.reported_at), '/maintenance/' || j.id, j.id, j.location_id
  from public.mt_jobs j
  join public.locations l on l.id = j.location_id
  cross join org
  where (v_all or 'maintenance_urgent' = any (p_kinds))
    and (j.organisation_id = p_organisation_id and j.status in ('reported', 'assigned', 'waiting')
    and j.priority in ('urgent', 'high')
    and j.assigned_to is distinct from (select auth.uid())
    and v_m_maintenance
    and v_p_maintenance_manage)

  union all
  -- Other open repair jobs past their due date (managers).
  select 'maintenance_overdue', 2, j.title, l.name, (j.due_on::timestamp at time zone org.tz),
         '/maintenance/' || j.id, j.id, j.location_id
  from public.mt_jobs j
  join public.locations l on l.id = j.location_id
  cross join org
  where (v_all or 'maintenance_overdue' = any (p_kinds))
    and (j.organisation_id = p_organisation_id and j.status in ('reported', 'assigned', 'waiting')
    and j.priority not in ('urgent', 'high')
    and j.due_on < v_today
    and j.assigned_to is distinct from (select auth.uid())
    and v_m_maintenance
    and v_p_maintenance_manage)

  union all
  -- Repair jobs assigned to me that are not finished.
  select 'maintenance_mine',
         case when j.priority = 'urgent' or j.due_on < v_today then 1
              when j.priority = 'high' then 2 else 3 end,
         j.title, l.name, coalesce((j.due_on::timestamp at time zone org.tz), j.reported_at),
         '/maintenance/' || j.id, j.id, j.location_id
  from public.mt_jobs j
  join public.locations l on l.id = j.location_id
  cross join org
  where (v_all or 'maintenance_mine' = any (p_kinds))
    and (j.organisation_id = p_organisation_id and j.status in ('assigned', 'waiting')
    and j.assigned_to = (select auth.uid())
    and v_m_maintenance)

  union all
  -- Equipment due a service in the next 14 days (or overdue) with no open service job.
  select 'service_due', case when a.next_service_on < v_today then 2 else 3 end,
         a.name, l.name, (a.next_service_on::timestamp at time zone org.tz), '/maintenance/equipment/' || a.id,
         md5('service_due:' || a.id || ':' || a.next_service_on)::uuid, a.location_id
  from public.mt_assets a
  join public.locations l on l.id = a.location_id
  cross join org
  where (v_all or 'service_due' = any (p_kinds))
    and (a.organisation_id = p_organisation_id and a.archived_at is null
    and a.next_service_on <= v_today + 14
    and v_m_maintenance
    and v_p_maintenance_manage
    and not exists (select 1 from public.mt_jobs j where j.asset_id = a.id and j.kind = 'service'
                    and j.status in ('reported', 'assigned', 'waiting')))

  union all
  -- Warranties ending in the next 30 days.
  select 'warranty_expiring', 3, a.name, l.name, (a.warranty_until::timestamp at time zone org.tz),
         '/maintenance/equipment/' || a.id,
         md5('warranty_expiring:' || a.id || ':' || a.warranty_until)::uuid, a.location_id
  from public.mt_assets a
  join public.locations l on l.id = a.location_id
  cross join org
  where (v_all or 'warranty_expiring' = any (p_kinds))
    and (a.organisation_id = p_organisation_id and a.archived_at is null
    and a.warranty_until between v_today and v_today + 30
    and v_m_maintenance
    and v_p_maintenance_manage)

  union all
  -- Submitted audits waiting for sign-off by a manager who did not carry them out.
  select 'audit_approval', case when r.passed then 3 else 2 end, t.name, l.name, r.submitted_at,
         '/audits/runs/' || r.id, r.id, r.location_id
  from public.au_runs r
  join public.au_templates t on t.id = r.template_id
  join public.locations l on l.id = r.location_id
  where (v_all or 'audit_approval' = any (p_kinds))
    and (r.organisation_id = p_organisation_id and r.status = 'submitted'
    and r.started_by is distinct from (select auth.uid())
    and v_m_audits
    and v_p_audits_manage)

  union all
  -- Corrective actions from audits past their due date, owned by someone else (managers).
  select 'audit_action_overdue', case when a.critical then 1 else 2 end, a.title, l.name,
         (a.due_on::timestamp at time zone org.tz), '/audits/actions/' || a.id, a.id, a.location_id
  from public.au_actions a
  join public.locations l on l.id = a.location_id
  cross join org
  where (v_all or 'audit_action_overdue' = any (p_kinds))
    and (a.organisation_id = p_organisation_id and a.status = 'open'
    and a.due_on < v_today
    and a.assigned_to is distinct from (select auth.uid())
    and v_m_audits
    and v_p_audits_manage)

  union all
  -- Corrective actions from audits that I own.
  select 'audit_action_mine',
         case when a.critical or a.due_on < v_today then 1
              when a.due_on <= v_today + 2 then 2 else 3 end,
         a.title, l.name, (a.due_on::timestamp at time zone org.tz), '/audits/actions/' || a.id, a.id, a.location_id
  from public.au_actions a
  join public.locations l on l.id = a.location_id
  cross join org
  where (v_all or 'audit_action_mine' = any (p_kinds))
    and (a.organisation_id = p_organisation_id and a.status = 'open'
    and a.assigned_to = (select auth.uid())
    and v_m_audits)

  union all
  -- Audits due in the next 3 days or overdue, with none in progress (auditors).
  select 'audit_due', case when s.next_due_on < v_today then 2 else 3 end,
         s.template_name, s.location_name, (s.next_due_on::timestamp at time zone org.tz),
         '/audits', md5('audit_due:' || s.template_id || ':' || s.location_id || ':' || s.next_due_on)::uuid,
         s.location_id
  from public.au_schedule(p_organisation_id) s
  cross join org
  where (v_all or 'audit_due' = any (p_kinds))
    and (s.in_progress_run is null
    and s.next_due_on <= v_today + 3
    and v_m_audits
    and (v_p_audits_conduct
         or v_p_audits_manage))


  union all
  -- Stock at or below its reorder level: one line per property, with the count (managers).
  select 'stock_low', case when bool_or(i.on_hand <= 0) then 2 else 3 end,
         l.name, count(*)::text, (v_today::timestamp at time zone org.tz),
         '/stock/order', md5('stock_low:' || i.location_id || ':' || v_today)::uuid,
         i.location_id
  from public.st_items i
  join public.locations l on l.id = i.location_id
  cross join org
  where (v_all or 'stock_low' = any (p_kinds))
    and (i.organisation_id = p_organisation_id and i.archived_at is null
    and i.reorder_level is not null and i.on_hand <= i.reorder_level
    and v_m_stock
    and v_p_stock_manage)
  group by i.location_id, l.name, org.tz

  union all
  -- Submitted stocktakes waiting for a manager to sign them off.
  select 'stocktake_approval', 3, l.name, coalesce(s.category, ''), s.submitted_at,
         '/stock/stocktakes/' || s.id, s.id, s.location_id
  from public.st_stocktakes s
  join public.locations l on l.id = s.location_id
  where (v_all or 'stocktake_approval' = any (p_kinds))
    and (s.organisation_id = p_organisation_id and s.status = 'submitted'
    and v_m_stock
    and v_p_stock_manage)

  union all
  -- A stocktake left in progress for more than 12 hours (who started it, or managers).
  select 'stocktake_open', 3, l.name, coalesce(s.category, ''), s.started_at,
         '/stock/stocktakes/' || s.id, s.id, s.location_id
  from public.st_stocktakes s
  join public.locations l on l.id = s.location_id
  where (v_all or 'stocktake_open' = any (p_kinds))
    and (s.organisation_id = p_organisation_id and s.status = 'in_progress'
    and s.started_at < now() - interval '12 hours'
    and v_m_stock
    and (s.started_by = (select auth.uid()) or v_p_stock_manage))


  union all
  -- Final numbers due within 3 days (or overdue) and not yet recorded (managers).
  select 'event_numbers_due',
         case when e.final_numbers_due < v_today then 2 else 3 end,
         e.title, l.name, (e.final_numbers_due::timestamp at time zone org.tz),
         '/events/' || e.id, e.id, e.location_id
  from public.ev_events e
  join public.locations l on l.id = e.location_id
  cross join org
  where (v_all or 'event_numbers_due' = any (p_kinds))
    and (e.organisation_id = p_organisation_id and e.status in ('provisional', 'confirmed')
    and e.final_guests is null and e.final_numbers_due is not null
    and e.final_numbers_due <= v_today + 3
    and e.ends_at > now()
    and v_m_events
    and v_p_events_manage)

  union all
  -- Confirmed events in the next 7 days with no issued function sheet, or with changes
  -- since it was issued (managers).
  select 'event_sheet_unissued',
         case when e.starts_at < now() + interval '2 days' then 2 else 3 end,
         e.title, case when e.sheet_version = 0 then 'new' else 'changed' end, e.starts_at,
         '/events/' || e.id || '/sheet/edit', e.id, e.location_id
  from public.ev_events e
  where (v_all or 'event_sheet_unissued' = any (p_kinds))
    and (e.organisation_id = p_organisation_id and e.status = 'confirmed'
    and e.starts_at > now() and e.starts_at < now() + interval '7 days'
    and (e.sheet_version = 0 or e.sheet_changed_at is not null)
    and v_m_events
    and v_p_events_manage)

  union all
  -- My open event tasks due within 2 days or overdue.
  select 'event_task_mine',
         case when t.due_on < v_today then 2 else 3 end,
         t.title, e.title, (t.due_on::timestamp at time zone org.tz),
         '/events/' || e.id, t.id, e.location_id
  from public.ev_tasks t
  join public.ev_events e on e.id = t.event_id
  cross join org
  where (v_all or 'event_task_mine' = any (p_kinds))
    and (t.organisation_id = p_organisation_id and t.done_at is null
    and t.assignee_id = (select auth.uid())
    and e.status not in ('cancelled', 'completed')
    and t.due_on <= v_today + 2
    and v_m_events)
  union all
  -- Properties with Food safety and no published HACCP plan (food safety staff at the property).
  select 'haccp_no_plan', 2, l.name, '', (v_today::timestamp at time zone org.tz),
         '/food-safety/haccp?location=' || l.id, md5('haccp_no_plan:' || l.id)::uuid, l.id
  from public.locations l
  cross join org
  where (v_all or 'haccp_no_plan' = any (p_kinds))
    and (l.organisation_id = p_organisation_id and l.archived_at is null
    and v_m_food_safety
    and (v_p_food_safety_record or v_p_food_safety_manage)
    and (v_p_locations_all
         or l.id in (select a.location_id from private.rls_assigned_locations() a
                     where a.organisation_id = p_organisation_id))
    and not exists (select 1 from public.fs_haccp_versions hv
                    where hv.location_id = l.id and hv.status = 'published'))

  union all
  -- HACCP plans due for review within 30 days, or overdue (food safety managers).
  select 'haccp_review_due', case when hv.review_due_on < v_today then 1 else 2 end,
         l.name, to_char(hv.review_due_on, 'YYYY-MM-DD'), (hv.review_due_on::timestamp at time zone org.tz),
         '/food-safety/haccp?location=' || hv.location_id,
         md5('haccp_review_due:' || hv.id)::uuid, hv.location_id
  from public.fs_haccp_versions hv
  join public.locations l on l.id = hv.location_id
  cross join org
  where (v_all or 'haccp_review_due' = any (p_kinds))
    and (hv.organisation_id = p_organisation_id and hv.status = 'published'
    and hv.review_due_on <= v_today + 30
    and v_m_food_safety
    and v_p_food_safety_manage)

  union all
  -- Changes recorded since the plan in force was published: one line per plan, with the count.
  select 'haccp_change_recorded', 2, l.name, count(*)::text, max(hc.recorded_at),
         '/food-safety/haccp?location=' || hv.location_id,
         md5('haccp_change_recorded:' || hv.id)::uuid, hv.location_id
  from public.fs_haccp_versions hv
  join public.fs_haccp_changes hc on hc.plan_id = hv.plan_id and hc.recorded_at > hv.published_at
  join public.locations l on l.id = hv.location_id
  cross join org
  where (v_all or 'haccp_change_recorded' = any (p_kinds))
    and (hv.organisation_id = p_organisation_id and hv.status = 'published'
    and v_m_food_safety
    and v_p_food_safety_manage)
  group by hv.id, hv.location_id, l.name

  union all
  -- Suppliers due for review within 30 days, or overdue (food safety managers).
  select 'supplier_review_due', case when sc.review_due_on < v_today then 1 else 2 end,
         sc.name, to_char(sc.review_due_on, 'YYYY-MM-DD'), (sc.review_due_on::timestamp at time zone org.tz),
         '/food-safety/suppliers/' || sc.supplier_id,
         md5('supplier_review_due:' || sc.supplier_id || ':' || sc.review_due_on)::uuid, null::uuid
  from public.fs_supplier_current sc
  cross join org
  where (v_all or 'supplier_review_due' = any (p_kinds))
    and (sc.organisation_id = p_organisation_id and sc.archived_at is null
    and sc.status in ('approved', 'conditional')
    and sc.review_due_on <= v_today + 30
    and v_m_food_safety
    and v_p_food_safety_manage)

  union all
  -- Supplier documents expiring within 30 days, or expired, unless a later one of the same type
  -- runs past that (food safety managers).
  select 'supplier_document_expiring', case when sd.expires_on < v_today then 1 else 2 end,
         s.name, sd.title, (sd.expires_on::timestamp at time zone org.tz),
         '/food-safety/suppliers/' || s.id, sd.id, null::uuid
  from public.fs_supplier_documents sd
  join public.suppliers s on s.id = sd.supplier_id
  cross join org
  where (v_all or 'supplier_document_expiring' = any (p_kinds))
    and (sd.organisation_id = p_organisation_id and s.archived_at is null
    and sd.expires_on <= v_today + 30
    and v_m_food_safety
    and v_p_food_safety_manage
    and not exists (select 1 from public.fs_supplier_documents nx
                    where nx.supplier_id = sd.supplier_id and nx.doc_type = sd.doc_type
                      and nx.expires_on > v_today + 30))

  union all
  -- Deliveries in the last 7 days from a supplier that was not approved (food safety managers).
  select 'delivery_unapproved_supplier', 2, dl.supplier_name, l.name, dl.recorded_at,
         '/food-safety/deliveries', dl.id, dl.location_id
  from public.fs_deliveries dl
  join public.locations l on l.id = dl.location_id
  cross join org
  where (v_all or 'delivery_unapproved_supplier' = any (p_kinds))
    and (dl.organisation_id = p_organisation_id and dl.unapproved_reason is not null
    and dl.recorded_at >= (v_today - 7)::timestamp at time zone org.tz
    and v_m_food_safety
    and v_p_food_safety_manage)
  order by 2, 5 nulls last;
end;
$$;
revoke all on function private.action_items_for(uuid, text[]) from public, anon;
grant execute on function private.action_items_for(uuid, text[]) to authenticated;

create or replace function public.log_export(p_org uuid, p_kind text, p_detail jsonb)
 returns void
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  v_allowed boolean;
  v_detail jsonb := jsonb_build_object('kind', p_kind);
  v_location uuid;
  k text;
  v text;
  ev public.ev_events;
  v_version integer;
begin
  if (select auth.uid()) is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;

  -- A function sheet sent by email or printed / saved as PDF: who, which event and version,
  -- and how. Sheet writers and managers of the event's property only.
  if p_kind = 'event_sheet' then
    v := p_detail ->> 'event_id';
    if v ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      select * into ev from public.ev_events e where e.id = v::uuid and e.organisation_id = p_org;
    end if;
    if ev.id is null or not private.ev_can_write_sheet(p_org, ev.location_id) then
      raise exception 'not allowed' using errcode = '42501';
    end if;
    v := p_detail ->> 'version';
    if v is null or v !~ '^\d{1,6}$' then
      raise exception 'Choose an issued version of this sheet.' using errcode = 'P0001';
    end if;
    v_version := v::integer;
    if v_version < 1 or v_version > ev.sheet_version then
      raise exception 'Choose an issued version of this sheet.' using errcode = 'P0001';
    end if;
    v := p_detail ->> 'via';
    if v is null or v not in ('email', 'pdf') then
      raise exception 'Choose email or PDF.' using errcode = 'P0001';
    end if;
    insert into public.audit_logs (organisation_id, actor_id, action, entity_type, entity_id, changes)
    values (p_org, (select auth.uid()), 'event', 'export', ev.id,
            jsonb_build_object('kind', 'event_sheet', 'event_id', ev.id, 'version', v_version, 'via', v));
    return;
  end if;

  v_allowed := case p_kind
    when 'rota' then private.module_member(p_org, 'rota')
      and private.has_permission(p_org, 'rota.manage')
    when 'timesheets' then private.module_member(p_org, 'time_attendance')
      and private.has_permission(p_org, 'time.manage')
    when 'payroll' then private.module_member(p_org, 'time_attendance')
      and private.hr_can(p_org, 'pay.manage')
    when 'competency' then private.module_member(p_org, 'staff')
      and private.has_permission(p_org, 'staff.view')
    when 'operations' then private.module_member(p_org, 'reporting')
      and private.has_permission(p_org, 'reports.view')
    when 'allergens' then private.module_member(p_org, 'allergens')
    when 'workforce' then
      (private.module_member(p_org, 'time_attendance') and private.has_permission(p_org, 'time.manage'))
      or (private.module_member(p_org, 'rota') and private.has_permission(p_org, 'rota.manage'))
      or (private.module_member(p_org, 'staff') and private.has_permission(p_org, 'staff.view'))
    when 'labour_cost' then private.module_member(p_org, 'hr_pay')
      and private.hr_can(p_org, 'pay.manage')
    when 'maintenance' then private.module_member(p_org, 'maintenance')
      and private.has_permission(p_org, 'maintenance.manage')
    when 'audits' then private.module_member(p_org, 'audits')
      and private.has_permission(p_org, 'audits.manage')
    when 'housekeeping' then private.module_member(p_org, 'housekeeping')
      and private.has_permission(p_org, 'housekeeping.manage')
    when 'events' then private.module_member(p_org, 'events')
      and private.has_permission(p_org, 'events.manage')
    when 'stock' then private.module_member(p_org, 'stock')
      and private.has_permission(p_org, 'stock.manage')
    when 'leave' then private.module_member(p_org, 'rota')
      and private.has_permission(p_org, 'rota.manage')
    when 'labour_budget' then private.module_member(p_org, 'rota')
      and private.has_permission(p_org, 'rota.manage')
    when 'haccp' then private.module_member(p_org, 'food_safety')
      and (private.has_permission(p_org, 'food_safety.record')
           or private.has_permission(p_org, 'food_safety.manage'))
    else false
  end;
  if not coalesce(v_allowed, false) then
    raise exception 'not allowed' using errcode = '42501';
  end if;

  for k in select jsonb_object_keys(coalesce(p_detail, '{}'::jsonb)) loop
    v := p_detail ->> k;
    if k in ('week', 'from', 'to') and v ~ '^\d{4}-\d{2}-\d{2}$' then
      v_detail := v_detail || jsonb_build_object(k, v);
    elsif k = 'format' and v in ('csv', 'xlsx', 'pdf') then
      v_detail := v_detail || jsonb_build_object(k, v);
    elsif k = 'rows' and v ~ '^\d{1,6}$' then
      v_detail := v_detail || jsonb_build_object(k, v::integer);
    elsif k = 'location_id' and v ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      select l.id into v_location from public.locations l
       where l.id = v::uuid and l.organisation_id = p_org;
      if v_location is not null then
        v_detail := v_detail || jsonb_build_object(k, v_location);
      end if;
    end if;
  end loop;

  insert into public.audit_logs (organisation_id, actor_id, action, entity_type, entity_id, changes)
  values (p_org, (select auth.uid()), 'event', 'export', v_location, v_detail);
end;
$function$;

-- Supplier document expiry sweep -----------------------------------------------------------------

create function private.fs_supplier_doc_sweep()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
  n integer := 0;
begin
  for r in
    update public.fs_supplier_documents d set expiry_event_sent_on = current_date
    from public.suppliers s
    where s.id = d.supplier_id and s.archived_at is null
      and d.expiry_event_sent_on is null and d.expires_on is not null
      and d.expires_on between current_date and current_date + 30
    returning d.id, d.organisation_id, d.supplier_id, d.doc_type, d.expires_on
  loop
    perform private.emit_business_event(r.organisation_id, 'supplier.document_expiring', 'supplier_document', r.id,
      p_payload => jsonb_build_object('supplier_id', r.supplier_id, 'document_id', r.id, 'doc_type', r.doc_type,
                                      'expires_on', r.expires_on));
    n := n + 1;
  end loop;
  return n;
end;
$$;
revoke all on function private.fs_supplier_doc_sweep() from public, anon, authenticated;

select cron.schedule('supplier-docs-sweep', '17 3 * * *', 'select private.fs_supplier_doc_sweep()');

-- Who can read supplier.document_expiring: food safety managers (as the documents' files).
do $$
declare v_qual text;
begin
  select qual into v_qual from pg_policies
  where schemaname = 'public' and tablename = 'business_events' and policyname = 'business_events_read';
  if v_qual is null then
    raise exception 'fs_haccp_attention: business_events_read policy not found';
  end if;
  execute 'drop policy business_events_read on public.business_events';
  execute format($p$
    create policy business_events_read on public.business_events for select to authenticated
    using ((%s)
      or (sensitivity <> 'restricted'
          and kind = 'supplier.document_expiring'
          and organisation_id in (select private.rls_member_orgs())
          and organisation_id in (select private.rls_module_orgs('food_safety'))
          and organisation_id in (select private.rls_permission_orgs('food_safety.manage'))))
  $p$, v_qual);
end;
$$;

-- AI Core tools ----------------------------------------------------------------------------------

insert into private.ai_core_tools (name, sensitivity, access, permission, min_level) values
  ('haccp_plan_status', 'operational', 'read', 'food_safety.record', 'department'),
  ('suppliers_attention', 'operational', 'read', 'food_safety.manage', 'department');

update private.ai_core_tools t set modules = v.modules
from (values
  ('haccp_plan_status', array['food_safety']),
  ('suppliers_attention', array['food_safety'])
) as v(name, modules)
where t.name = v.name;
