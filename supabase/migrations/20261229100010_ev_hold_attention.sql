-- Taventra Hub · Events calendar 2/2: a hold that ends today or has ended (event_hold_due) in the Action Centre.
-- Plan: docs/superpowers/plans/2026-12-25-events-calendar.md. Tests: supabase/tests/events_calendar_test.sql (C5, C6).
-- Both functions are the newest versions (20261225100040) with only the new kind added.

CREATE OR REPLACE FUNCTION private.action_items_for(p_organisation_id uuid, p_kinds text[])
 RETURNS TABLE(kind text, severity integer, title text, detail text, due_at timestamp with time zone, link text, ref_id uuid, location_id uuid)
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
#variable_conflict use_column
declare
  v_all boolean := p_kinds is null;
  v_today date;
  v_tz text;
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
  v_p_fnb_prep_manage boolean;
  v_p_fnb_refusals_view boolean;
  v_p_locations_all boolean;
  v_p_handovers_acknowledge boolean;
  v_p_housekeeping_inspect boolean;
  v_p_housekeeping_lost_dispose boolean;
  v_p_housekeeping_manage boolean;
  v_p_spa_book boolean;
  v_p_spa_consult boolean;
  v_p_spa_manage boolean;
  v_p_incidents_manage boolean;
  v_p_maintenance_manage boolean;
  v_p_regulatory_assess boolean;
  v_p_regulatory_licences boolean;
  v_p_rota_manage boolean;
  v_p_sops_approve boolean;
  v_p_stock_manage boolean;
  v_p_time_manage boolean;
  v_m_allergens boolean;
  v_m_audits boolean;
  v_m_daily_operations boolean;
  v_m_events boolean;
  v_m_food_safety boolean;
  v_m_housekeeping boolean;
  v_m_maintenance boolean;
  v_m_regulatory_intelligence boolean;
  v_m_rota boolean;
  v_m_spa boolean;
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
    'audit_due', 'stock_low', 'event_numbers_due', 'event_hold_due', 'event_task_mine',
    'haccp_no_plan', 'haccp_review_due', 'haccp_change_recorded', 'supplier_review_due',
    'supplier_document_expiring', 'delivery_unapproved_supplier', 'prep_open', 'reg_licence_due',
    'lost_item_due'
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
    'event_numbers_due', 'event_hold_due', 'event_sheet_unissued'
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
    'prep_open'
  ]::text[] then
    v_perms := coalesce(v_perms, private.my_permission_keys(p_organisation_id));
    v_p_fnb_prep_manage := 'fnb.prep_manage' = any (v_perms);
  end if;
  if v_all or p_kinds && array[
    'refusal_review'
  ]::text[] then
    v_perms := coalesce(v_perms, private.my_permission_keys(p_organisation_id));
    v_p_fnb_refusals_view := 'fnb.refusals_view' = any (v_perms);
  end if;
  if v_all or p_kinds && array[
    'reg_assessment'
  ]::text[] then
    v_perms := coalesce(v_perms, private.my_permission_keys(p_organisation_id));
    v_p_regulatory_assess := 'regulatory.assess' = any (v_perms);
  end if;
  if v_all or p_kinds && array[
    'reg_licence_due'
  ]::text[] then
    v_perms := coalesce(v_perms, private.my_permission_keys(p_organisation_id));
    v_p_regulatory_licences := 'regulatory.licences' = any (v_perms);
  end if;
  if v_all or p_kinds && array[
    'room_not_ready'
  ]::text[] then
    v_perms := coalesce(v_perms, private.my_permission_keys(p_organisation_id));
    v_p_housekeeping_inspect := 'housekeeping.inspect' = any (v_perms) or 'housekeeping.manage' = any (v_perms);
  end if;
  if v_all or p_kinds && array[
    'room_out_of_order', 'lost_item_due'
  ]::text[] then
    v_perms := coalesce(v_perms, private.my_permission_keys(p_organisation_id));
    v_p_housekeeping_manage := 'housekeeping.manage' = any (v_perms);
  end if;
  if v_all or p_kinds && array[
    'lost_item_due'
  ]::text[] then
    v_perms := coalesce(v_perms, private.my_permission_keys(p_organisation_id));
    v_p_housekeeping_lost_dispose := 'housekeeping.lost_dispose' = any (v_perms);
  end if;
  if v_all or p_kinds && array[
    'spa_consent_missing', 'spa_consult_undecided', 'spa_clash', 'spa_waitlist_match', 'spa_online_request'
  ]::text[] then
    v_perms := coalesce(v_perms, private.my_permission_keys(p_organisation_id));
    v_p_spa_book := 'spa.book' = any (v_perms) or 'spa.manage' = any (v_perms);
  end if;
  if v_all or p_kinds && array[
    'spa_consult_undecided'
  ]::text[] then
    v_perms := coalesce(v_perms, private.my_permission_keys(p_organisation_id));
    v_p_spa_consult := 'spa.consult' = any (v_perms);
  end if;
  if v_all or p_kinds && array[
    'spa_unmapped_code'
  ]::text[] then
    v_perms := coalesce(v_perms, private.my_permission_keys(p_organisation_id));
    v_p_spa_manage := 'spa.manage' = any (v_perms);
  end if;
  if v_all or p_kinds && array[
    'haccp_no_plan', 'prep_open', 'refusal_review', 'reg_licence_due'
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
    'event_numbers_due', 'event_hold_due', 'event_sheet_unissued', 'event_task_mine'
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

  if v_all or p_kinds && array[
    'prep_open', 'refusal_review'
  ]::text[] then
    v_need_modules := v_need_modules || 'daily_operations'::text;
  end if;
  if v_all or p_kinds && array[
    'reg_assessment', 'reg_licence_due'
  ]::text[] then
    v_need_modules := v_need_modules || 'regulatory_intelligence'::text;
  end if;
  if v_all or p_kinds && array[
    'room_not_ready', 'room_out_of_order', 'lost_item_due'
  ]::text[] then
    v_need_modules := v_need_modules || 'housekeeping'::text;
  end if;
  if v_all or p_kinds && array[
    'spa_consent_missing', 'spa_consult_undecided', 'spa_clash', 'spa_unmapped_code', 'spa_waitlist_match',
    'spa_online_request'
  ]::text[] then
    v_need_modules := v_need_modules || 'spa'::text;
  end if;
  if cardinality(v_need_modules) > 0 then
    v_modules := private.my_modules(p_organisation_id, v_need_modules);
    v_m_allergens := case when 'allergens' = any (v_need_modules) then 'allergens' = any (v_modules) end;
    v_m_audits := case when 'audits' = any (v_need_modules) then 'audits' = any (v_modules) end;
    v_m_daily_operations := case when 'daily_operations' = any (v_need_modules) then 'daily_operations' = any (v_modules) end;
    v_m_events := case when 'events' = any (v_need_modules) then 'events' = any (v_modules) end;
    v_m_food_safety := case when 'food_safety' = any (v_need_modules) then 'food_safety' = any (v_modules) end;
    v_m_housekeeping := case when 'housekeeping' = any (v_need_modules) then 'housekeeping' = any (v_modules) end;
    v_m_maintenance := case when 'maintenance' = any (v_need_modules) then 'maintenance' = any (v_modules) end;
    v_m_regulatory_intelligence := case when 'regulatory_intelligence' = any (v_need_modules)
                                        then 'regulatory_intelligence' = any (v_modules) end;
    v_m_rota := case when 'rota' = any (v_need_modules) then 'rota' = any (v_modules) end;
    v_m_spa := case when 'spa' = any (v_need_modules) then 'spa' = any (v_modules) end;
    v_m_stock := case when 'stock' = any (v_need_modules) then 'stock' = any (v_modules) end;
    v_m_time_attendance := case when 'time_attendance' = any (v_need_modules) then 'time_attendance' = any (v_modules) end;
  end if;

  -- The business's time zone, as the caller may read it; without it (another business) every part
  -- that needs it returns nothing.
  select coalesce(o.timezone, 'Europe/London') into v_tz
  from public.organisations o where o.id = p_organisation_id;

  if (v_all or 'checklist_countersign' = any (p_kinds)) and v_p_checklists_manage then
    return query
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
      and v_p_checklists_manage);
  end if;

  if (v_all or 'checklist_overdue' = any (p_kinds)) and (v_p_checklists_complete or v_p_checklists_manage) then
    return query
    select 'checklist_overdue', case when tc.category = 'food_safety' then 1 else 2 end,
           tc.template_name, tc.location_name,
           ((v_today + tc.due_time) at time zone org.tz),
           '/checklists',
           md5('checklist_overdue:' || tc.template_id || ':' || tc.location_id || ':'
               || v_today)::uuid,
           tc.location_id
    from public.todays_checklists(p_organisation_id) tc
    cross join (select v_tz as tz where v_tz is not null) org
    where (v_all or 'checklist_overdue' = any (p_kinds))
      and (tc.is_overdue
      and (v_p_checklists_complete
           or v_p_checklists_manage));
  end if;

  if (v_all or 'corrective_action' = any (p_kinds)) and v_p_actions_resolve then
    return query
    select 'corrective_action', 1, ca.title, coalesce(l.name, ''), ca.due_at, '/actions', ca.id, ca.location_id
    from public.corrective_actions ca
    left join public.locations l on l.id = ca.location_id
    where (v_all or 'corrective_action' = any (p_kinds))
      and (ca.organisation_id = p_organisation_id and ca.status = 'open'
      and v_p_actions_resolve);
  end if;

  if v_all or 'sop_acknowledgement' = any (p_kinds) then
    return query
    select 'sop_acknowledgement', 3, d.title, coalesce(v.change_summary, ''), v.published_at,
           '/sops/' || d.id, v.id, null::uuid
    from public.sop_documents d
    join public.sop_versions v on v.id = d.current_version_id
    where (v_all or 'sop_acknowledgement' = any (p_kinds))
      and (d.organisation_id = p_organisation_id and d.archived_at is null
      and private.sop_ack_required(v.id, (select auth.uid()))
      and not exists (select 1 from public.sop_acknowledgements a
                      where a.version_id = v.id and a.user_id = (select auth.uid())));
  end if;

  if (v_all or 'sop_review' = any (p_kinds)) and v_p_sops_approve then
    return query
    select 'sop_review', 2, d.title, coalesce(v.change_summary, ''), v.submitted_at, '/sops/' || d.id, v.id, null::uuid
    from public.sop_versions v
    join public.sop_documents d on d.id = v.document_id
    where (v_all or 'sop_review' = any (p_kinds))
      and (v.organisation_id = p_organisation_id and v.status = 'in_review'
      and v_p_sops_approve);
  end if;

  if v_all or 'task_overdue' = any (p_kinds) then
    return query
    select 'task_overdue', case when t.priority in ('urgent', 'high') then 1 else 2 end,
           t.title, coalesce(l.name, ''), t.due_at, '/tasks/' || t.id, t.id, t.location_id
    from public.tasks t
    left join public.locations l on l.id = t.location_id
    where (v_all or 'task_overdue' = any (p_kinds))
      and (t.organisation_id = p_organisation_id and t.status = 'open' and t.due_at < now());
  end if;

  if (v_all or 'handover_unacknowledged' = any (p_kinds)) and v_p_handovers_acknowledge then
    return query
    select 'handover_unacknowledged', 2, h.shift_label, l.name, h.submitted_at, '/handovers/' || h.id, h.id, h.location_id
    from public.handovers h
    join public.locations l on l.id = h.location_id
    where (v_all or 'handover_unacknowledged' = any (p_kinds))
      and (h.organisation_id = p_organisation_id and h.acknowledged_at is null
      and h.submitted_at > now() - interval '48 hours'
      and h.author_id <> (select auth.uid())
      and v_p_handovers_acknowledge);
  end if;

  -- Certificates expired or expiring within 30 days (mine, or my team's via RLS);
  -- ignored when a later certificate with the same name exists.
  if v_all or p_kinds && array[
    'certificate_expiring', 'qualification_missing', 'qualification_expired'
  ]::text[] then
    return query
    with comp as materialized (
      select ci.membership_id, ci.qualification_type_id, ci.qualification_name, ci.status,
             ci.certificate_id, ci.expires_on
      from public.competency_compliance_items(p_organisation_id, 30) ci
    )
    select 'certificate_expiring', case when ce.expires_on < v_today then 1 else 2 end,
           ce.name, private.person_name(p.preferred_name, p.full_name),
           (ce.expires_on::timestamp at time zone org.tz), '/staff/' || ce.membership_id, ce.id, null::uuid
    from public.certificates ce
    join public.memberships m on m.id = ce.membership_id and m.status = 'active'
    left join public.profiles p on p.id = m.user_id
    cross join (select v_tz as tz where v_tz is not null) org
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
           ci.qualification_name, private.person_name(p.preferred_name, p.full_name),
           (ci.expires_on::timestamp at time zone org.tz), '/staff/' || ci.membership_id,
           md5(case when ci.status = 'missing' then 'qualification_missing:' else 'qualification_expired:' end
               || ci.membership_id || ':' || ci.qualification_type_id)::uuid,
           null::uuid
    from comp ci
    join public.memberships m on m.id = ci.membership_id
    left join public.profiles p on p.id = m.user_id
    cross join (select v_tz as tz where v_tz is not null) org
    where (v_all or p_kinds && array['qualification_missing', 'qualification_expired']::text[])
      and ((ci.status = 'missing' and (v_all or 'qualification_missing' = any (p_kinds)))
        or (ci.status = 'expired' and (v_all or 'qualification_expired' = any (p_kinds))));
  end if;

  -- Issues: open ones for managers at the property, and anything assigned to me.
  if v_all or 'incident_open' = any (p_kinds) then
    return query
    select 'incident_open', case when r.severity in ('high', 'critical') then 1 else 2 end,
           r.title, l.name, r.reported_at, '/issues/' || r.id, r.id, r.location_id
    from public.incident_reports r
    join public.locations l on l.id = r.location_id
    where (v_all or 'incident_open' = any (p_kinds))
      and (r.organisation_id = p_organisation_id and r.status <> 'resolved'
      and (r.assigned_to = (select auth.uid())
           or (r.assigned_to is null and v_p_incidents_manage)));
  end if;

  -- Briefings for today or yesterday that I still need to read.
  if v_all or 'briefing_unread' = any (p_kinds) then
    return query
    select 'briefing_unread', 2, b.title, coalesce(l.name, ''), b.published_at, '/briefings/' || b.id, b.id, b.location_id
    from public.briefings b
    left join public.locations l on l.id = b.location_id
    where (v_all or 'briefing_unread' = any (p_kinds))
      and (b.organisation_id = p_organisation_id and b.archived_at is null and b.requires_ack
      and b.briefing_date between v_today - 1 and v_today
      and b.published_by <> (select auth.uid())
      and private.briefing_audience(p_organisation_id, b.location_id, b.department_id, (select auth.uid()))
      and not exists (select 1 from public.briefing_acknowledgements a
                      where a.briefing_id = b.id and a.user_id = (select auth.uid())));
  end if;

  -- Approved dishes whose recipe or ingredients changed: the approver must review.
  if (v_all or 'allergen_review' = any (p_kinds)) and v_m_allergens and v_can_approve_allergens then
    return query
    select 'allergen_review', 1, r.name, coalesce(r.review_subject, ''), r.review_since,
           '/allergens/dishes/' || r.id, r.id, null::uuid
    from public.allergen_recipes r
    where (v_all or 'allergen_review' = any (p_kinds))
      and (r.organisation_id = p_organisation_id and r.archived_at is null
      and r.review_since is not null
      and v_m_allergens
      and v_can_approve_allergens);
  end if;

  -- Dishes never approved yet.
  if (v_all or 'allergen_unapproved' = any (p_kinds)) and v_m_allergens and v_can_approve_allergens then
    return query
    select 'allergen_unapproved', 2, r.name, coalesce(r.category, ''), r.created_at,
           '/allergens/dishes/' || r.id, r.id, null::uuid
    from public.allergen_recipes r
    where (v_all or 'allergen_unapproved' = any (p_kinds))
      and (r.organisation_id = p_organisation_id and r.archived_at is null
      and not r.is_sub_recipe and r.approved_version_id is null
      and v_m_allergens
      and v_can_approve_allergens);
  end if;

  -- Changed allergen information I have not confirmed reading (one line each).
  if (v_all or 'allergen_unread' = any (p_kinds)) and v_m_allergens then
    return query
    select 'allergen_unread', 2, v.name, '', v.approved_at, '/allergens/dishes/' || r.id, v.id, null::uuid
    from public.allergen_recipes r
    join public.allergen_dish_versions v on v.id = r.approved_version_id
    where (v_all or 'allergen_unread' = any (p_kinds))
      and (r.organisation_id = p_organisation_id and r.archived_at is null
      and v.version_no > 1
      and v.approved_by is distinct from (select auth.uid())
      and v_m_allergens
      and not exists (select 1 from public.allergen_acknowledgements a
                      where a.version_id = v.id and a.user_id = (select auth.uid())));
  end if;

  -- Cleaning periods that ended in the last 7 days without a sign-off (can still be signed off late).
  if (v_all or 'cleaning_missed' = any (p_kinds)) and v_m_food_safety and v_p_food_safety_record then
    return query
    select 'cleaning_missed', 2, c.title, coalesce(l.name, ''),
           ((c.period_end + 1)::timestamp at time zone org.tz), '/food-safety/cleaning',
           md5('cleaning_missed:' || c.task_id || ':' || c.period_start)::uuid, c.location_id
    from public.fs_cleaning_schedule(p_organisation_id, v_today - 7,
                                     v_today) c
    join public.locations l on l.id = c.location_id
    cross join (select v_tz as tz where v_tz is not null) org
    where (v_all or 'cleaning_missed' = any (p_kinds))
      and (c.status = 'missed'
      and c.period_end >= v_today - 7
      and v_m_food_safety
      and v_p_food_safety_record);
  end if;

  -- Equipment with no temperature reading today, once it is past midday.
  if (v_all or 'temperature_missing' = any (p_kinds)) and v_m_food_safety and v_p_food_safety_record then
    return query
    select 'temperature_missing', 2, e.name, l.name,
           ((v_today + time '12:00') at time zone org.tz), '/food-safety',
           md5('temperature_missing:' || e.id || ':' || v_today)::uuid, e.location_id
    from public.fs_equipment e
    join public.locations l on l.id = e.location_id
    cross join (select v_tz as tz where v_tz is not null) org
    where (v_all or 'temperature_missing' = any (p_kinds))
      and (e.organisation_id = p_organisation_id and e.archived_at is null
      and (now() at time zone org.tz)::time >= time '12:00'
      and v_m_food_safety
      and v_p_food_safety_record
      and not exists (select 1 from public.fs_temperature_logs tl
                      where tl.equipment_id = e.id
                        and tl.recorded_at >= (v_today::timestamp at time zone org.tz)));
  end if;

  -- Someone in my team whose published shift started over 15 minutes ago and who
  -- has not clocked in (ignoring people on approved leave that day).
  if (v_all or 'clock_in_missing' = any (p_kinds)) and v_m_time_attendance and v_p_time_manage then
    return query
    select 'clock_in_missing', 1, private.person_name(p.preferred_name, p.full_name), l.name, s.starts_at,
           '/rota?week=' || to_char(date_trunc('week', (s.starts_at at time zone org.tz))::date, 'YYYY-MM-DD')
             || '&view=day&day=' || to_char((s.starts_at at time zone org.tz)::date, 'YYYY-MM-DD'),
           s.id, s.location_id
    from public.shifts s
    join public.memberships m on m.id = s.membership_id and m.status = 'active'
    left join public.profiles p on p.id = m.user_id
    join public.locations l on l.id = s.location_id
    cross join (select v_tz as tz where v_tz is not null) org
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
                        and (s.starts_at at time zone org.tz)::date between lr.starts_on and lr.ends_on));
  end if;

  -- Open shifts in departments I plan, starting in the next 48 hours.
  if (v_all or 'open_shift_soon' = any (p_kinds)) and v_m_rota and v_p_rota_manage then
    return query
    select 'open_shift_soon', case when s.starts_at < now() + interval '12 hours' then 1 else 2 end,
           coalesce(nullif(s.role_label, ''), d.name, ''), l.name, s.starts_at,
           '/rota?week=' || to_char(date_trunc('week', (s.starts_at at time zone org.tz))::date, 'YYYY-MM-DD')
             || '&view=day&day=' || to_char((s.starts_at at time zone org.tz)::date, 'YYYY-MM-DD'),
           s.id, s.location_id
    from public.shifts s
    join public.locations l on l.id = s.location_id
    left join public.departments d on d.id = s.department_id
    cross join (select v_tz as tz where v_tz is not null) org
    where (v_all or 'open_shift_soon' = any (p_kinds))
      and (s.organisation_id = p_organisation_id and s.membership_id is null and s.status = 'published'
      and s.starts_at > now() and s.starts_at < now() + interval '48 hours'
      and v_m_rota
      and v_p_rota_manage
      and private.can_manage_department(p_organisation_id, s.location_id, s.department_id));
  end if;

  -- Leave waiting for my decision (urgent when it starts within three days).
  if (v_all or 'leave_pending' = any (p_kinds)) and v_m_rota and v_p_rota_manage then
    return query
    select 'leave_pending', case when lr.starts_on <= v_today + 3 then 1 else 2 end,
           private.person_name(p.preferred_name, p.full_name),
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
      and lr.membership_id is distinct from v_mid);
  end if;

  -- Open-shift claims waiting for my decision.
  if (v_all or 'claim_pending' = any (p_kinds)) and v_m_rota and v_p_rota_manage then
    return query
    select 'claim_pending', case when s.starts_at < now() + interval '24 hours' then 1 else 2 end,
           private.person_name(p.preferred_name, p.full_name), l.name, c.created_at, '/approvals', c.id, s.location_id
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
      and c.membership_id is distinct from v_mid);
  end if;

  -- Shift swaps both people agreed, waiting for my approval.
  if (v_all or 'swap_pending' = any (p_kinds)) and v_m_rota and v_p_rota_manage then
    return query
    select 'swap_pending', case when s.starts_at < now() + interval '24 hours' then 1 else 2 end,
           private.person_name(p.preferred_name, p.full_name), l.name, sw.created_at, '/approvals', sw.id, s.location_id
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
      and sw.taker_membership_id is distinct from v_mid);
  end if;

  -- Availability changes waiting for my approval.
  if (v_all or 'availability_pending' = any (p_kinds)) and v_m_rota and v_p_rota_manage then
    return query
    select 'availability_pending', 3, private.person_name(p.preferred_name, p.full_name), '',
           av.created_at, '/approvals', av.id, null::uuid
    from public.availability av
    join public.memberships m on m.id = av.membership_id
    left join public.profiles p on p.id = m.user_id
    where (v_all or 'availability_pending' = any (p_kinds))
      and (av.organisation_id = p_organisation_id and av.status = 'pending'
      and v_m_rota
      and v_p_rota_manage
      and av.membership_id in (select private.rls_manageable_members('rota.manage'))
      and av.membership_id is distinct from v_mid);
  end if;

  -- Finished timesheets waiting for approval: one line per property, with the count.
  if (v_all or 'timesheets_to_approve' = any (p_kinds)) and v_m_time_attendance and v_p_time_manage then
    return query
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
    group by te.location_id, l.name;
  end if;

  -- Open urgent or high-priority repair jobs at my properties (managers).
  if (v_all or 'maintenance_urgent' = any (p_kinds)) and v_m_maintenance and v_p_maintenance_manage then
    return query
    select 'maintenance_urgent', case when j.priority = 'urgent' then 1 else 2 end, j.title, l.name,
           coalesce((j.due_on::timestamp at time zone org.tz), j.reported_at), '/maintenance/' || j.id, j.id, j.location_id
    from public.mt_jobs j
    join public.locations l on l.id = j.location_id
    cross join (select v_tz as tz where v_tz is not null) org
    where (v_all or 'maintenance_urgent' = any (p_kinds))
      and (j.organisation_id = p_organisation_id and j.status in ('reported', 'assigned', 'waiting')
      and j.priority in ('urgent', 'high')
      and j.assigned_to is distinct from (select auth.uid())
      and v_m_maintenance
      and v_p_maintenance_manage);
  end if;

  -- Other open repair jobs past their due date (managers).
  if (v_all or 'maintenance_overdue' = any (p_kinds)) and v_m_maintenance and v_p_maintenance_manage then
    return query
    select 'maintenance_overdue', 2, j.title, l.name, (j.due_on::timestamp at time zone org.tz),
           '/maintenance/' || j.id, j.id, j.location_id
    from public.mt_jobs j
    join public.locations l on l.id = j.location_id
    cross join (select v_tz as tz where v_tz is not null) org
    where (v_all or 'maintenance_overdue' = any (p_kinds))
      and (j.organisation_id = p_organisation_id and j.status in ('reported', 'assigned', 'waiting')
      and j.priority not in ('urgent', 'high')
      and j.due_on < v_today
      and j.assigned_to is distinct from (select auth.uid())
      and v_m_maintenance
      and v_p_maintenance_manage);
  end if;

  -- Repair jobs assigned to me that are not finished.
  if (v_all or 'maintenance_mine' = any (p_kinds)) and v_m_maintenance then
    return query
    select 'maintenance_mine',
           case when j.priority = 'urgent' or j.due_on < v_today then 1
                when j.priority = 'high' then 2 else 3 end,
           j.title, l.name, coalesce((j.due_on::timestamp at time zone org.tz), j.reported_at),
           '/maintenance/' || j.id, j.id, j.location_id
    from public.mt_jobs j
    join public.locations l on l.id = j.location_id
    cross join (select v_tz as tz where v_tz is not null) org
    where (v_all or 'maintenance_mine' = any (p_kinds))
      and (j.organisation_id = p_organisation_id and j.status in ('assigned', 'waiting')
      and j.assigned_to = (select auth.uid())
      and v_m_maintenance);
  end if;

  -- Equipment due a service in the next 14 days (or overdue) with no open service job.
  if (v_all or 'service_due' = any (p_kinds)) and v_m_maintenance and v_p_maintenance_manage then
    return query
    select 'service_due', case when a.next_service_on < v_today then 2 else 3 end,
           a.name, l.name, (a.next_service_on::timestamp at time zone org.tz), '/maintenance/equipment/' || a.id,
           md5('service_due:' || a.id || ':' || a.next_service_on)::uuid, a.location_id
    from public.mt_assets a
    join public.locations l on l.id = a.location_id
    cross join (select v_tz as tz where v_tz is not null) org
    where (v_all or 'service_due' = any (p_kinds))
      and (a.organisation_id = p_organisation_id and a.archived_at is null
      and a.next_service_on <= v_today + 14
      and v_m_maintenance
      and v_p_maintenance_manage
      and not exists (select 1 from public.mt_jobs j where j.asset_id = a.id and j.kind = 'service'
                      and j.status in ('reported', 'assigned', 'waiting')));
  end if;

  -- Warranties ending in the next 30 days.
  if (v_all or 'warranty_expiring' = any (p_kinds)) and v_m_maintenance and v_p_maintenance_manage then
    return query
    select 'warranty_expiring', 3, a.name, l.name, (a.warranty_until::timestamp at time zone org.tz),
           '/maintenance/equipment/' || a.id,
           md5('warranty_expiring:' || a.id || ':' || a.warranty_until)::uuid, a.location_id
    from public.mt_assets a
    join public.locations l on l.id = a.location_id
    cross join (select v_tz as tz where v_tz is not null) org
    where (v_all or 'warranty_expiring' = any (p_kinds))
      and (a.organisation_id = p_organisation_id and a.archived_at is null
      and a.warranty_until between v_today and v_today + 30
      and v_m_maintenance
      and v_p_maintenance_manage);
  end if;

  -- Submitted audits waiting for sign-off by a manager who did not carry them out.
  if (v_all or 'audit_approval' = any (p_kinds)) and v_m_audits and v_p_audits_manage then
    return query
    select 'audit_approval', case when r.passed then 3 else 2 end, t.name, l.name, r.submitted_at,
           '/audits/runs/' || r.id, r.id, r.location_id
    from public.au_runs r
    join public.au_templates t on t.id = r.template_id
    join public.locations l on l.id = r.location_id
    where (v_all or 'audit_approval' = any (p_kinds))
      and (r.organisation_id = p_organisation_id and r.status = 'submitted'
      and r.started_by is distinct from (select auth.uid())
      and v_m_audits
      and v_p_audits_manage);
  end if;

  -- Corrective actions from audits past their due date, owned by someone else (managers).
  if (v_all or 'audit_action_overdue' = any (p_kinds)) and v_m_audits and v_p_audits_manage then
    return query
    select 'audit_action_overdue', case when a.critical then 1 else 2 end, a.title, l.name,
           (a.due_on::timestamp at time zone org.tz), '/audits/actions/' || a.id, a.id, a.location_id
    from public.au_actions a
    join public.locations l on l.id = a.location_id
    cross join (select v_tz as tz where v_tz is not null) org
    where (v_all or 'audit_action_overdue' = any (p_kinds))
      and (a.organisation_id = p_organisation_id and a.status = 'open'
      and a.due_on < v_today
      and a.assigned_to is distinct from (select auth.uid())
      and v_m_audits
      and v_p_audits_manage);
  end if;

  -- Corrective actions from audits that I own.
  if (v_all or 'audit_action_mine' = any (p_kinds)) and v_m_audits then
    return query
    select 'audit_action_mine',
           case when a.critical or a.due_on < v_today then 1
                when a.due_on <= v_today + 2 then 2 else 3 end,
           a.title, l.name, (a.due_on::timestamp at time zone org.tz), '/audits/actions/' || a.id, a.id, a.location_id
    from public.au_actions a
    join public.locations l on l.id = a.location_id
    cross join (select v_tz as tz where v_tz is not null) org
    where (v_all or 'audit_action_mine' = any (p_kinds))
      and (a.organisation_id = p_organisation_id and a.status = 'open'
      and a.assigned_to = (select auth.uid())
      and v_m_audits);
  end if;

  -- Audits due in the next 3 days or overdue, with none in progress (auditors).
  if (v_all or 'audit_due' = any (p_kinds)) and v_m_audits and (v_p_audits_conduct or v_p_audits_manage) then
    return query
    select 'audit_due', case when s.next_due_on < v_today then 2 else 3 end,
           s.template_name, s.location_name, (s.next_due_on::timestamp at time zone org.tz),
           '/audits', md5('audit_due:' || s.template_id || ':' || s.location_id || ':' || s.next_due_on)::uuid,
           s.location_id
    from public.au_schedule(p_organisation_id) s
    cross join (select v_tz as tz where v_tz is not null) org
    where (v_all or 'audit_due' = any (p_kinds))
      and (s.in_progress_run is null
      and s.next_due_on <= v_today + 3
      and v_m_audits
      and (v_p_audits_conduct
           or v_p_audits_manage));
  end if;

  -- Stock at or below its reorder level: one line per property, with the count (managers).
  if (v_all or 'stock_low' = any (p_kinds)) and v_m_stock and v_p_stock_manage then
    return query
    select 'stock_low', case when bool_or(i.on_hand <= 0) then 2 else 3 end,
           l.name, count(*)::text, (v_today::timestamp at time zone org.tz),
           '/stock/order', md5('stock_low:' || i.location_id || ':' || v_today)::uuid,
           i.location_id
    from public.st_items i
    join public.locations l on l.id = i.location_id
    cross join (select v_tz as tz where v_tz is not null) org
    where (v_all or 'stock_low' = any (p_kinds))
      and (i.organisation_id = p_organisation_id and i.archived_at is null
      and i.reorder_level is not null and i.on_hand <= i.reorder_level
      and v_m_stock
      and v_p_stock_manage)
    group by i.location_id, l.name, org.tz;
  end if;

  -- Submitted stocktakes waiting for a manager to sign them off.
  if (v_all or 'stocktake_approval' = any (p_kinds)) and v_m_stock and v_p_stock_manage then
    return query
    select 'stocktake_approval', 3, l.name, coalesce(s.category, ''), s.submitted_at,
           '/stock/stocktakes/' || s.id, s.id, s.location_id
    from public.st_stocktakes s
    join public.locations l on l.id = s.location_id
    where (v_all or 'stocktake_approval' = any (p_kinds))
      and (s.organisation_id = p_organisation_id and s.status = 'submitted'
      and v_m_stock
      and v_p_stock_manage);
  end if;

  -- A stocktake left in progress for more than 12 hours (who started it, or managers).
  if (v_all or 'stocktake_open' = any (p_kinds)) and v_m_stock then
    return query
    select 'stocktake_open', 3, l.name, coalesce(s.category, ''), s.started_at,
           '/stock/stocktakes/' || s.id, s.id, s.location_id
    from public.st_stocktakes s
    join public.locations l on l.id = s.location_id
    where (v_all or 'stocktake_open' = any (p_kinds))
      and (s.organisation_id = p_organisation_id and s.status = 'in_progress'
      and s.started_at < now() - interval '12 hours'
      and v_m_stock
      and (s.started_by = (select auth.uid()) or v_p_stock_manage));
  end if;

  -- Final numbers due within 3 days (or overdue) and not yet recorded (managers).
  if (v_all or 'event_numbers_due' = any (p_kinds)) and v_m_events and v_p_events_manage then
    return query
    select 'event_numbers_due',
           case when e.final_numbers_due < v_today then 2 else 3 end,
           e.title, l.name, (e.final_numbers_due::timestamp at time zone org.tz),
           '/events/' || e.id, e.id, e.location_id
    from public.ev_events e
    join public.locations l on l.id = e.location_id
    cross join (select v_tz as tz where v_tz is not null) org
    where (v_all or 'event_numbers_due' = any (p_kinds))
      and (e.organisation_id = p_organisation_id and e.status in ('provisional', 'confirmed')
      and e.final_guests is null and e.final_numbers_due is not null
      and e.final_numbers_due <= v_today + 3
      and e.ends_at > now()
      and v_m_events
      and v_p_events_manage);
  end if;

  -- Provisional bookings whose hold ends today or has ended: confirm or release (managers).
  if (v_all or 'event_hold_due' = any (p_kinds)) and v_m_events and v_p_events_manage then
    return query
    select 'event_hold_due',
           case when e.hold_until < v_today then 2 else 3 end,
           e.title, l.name, ((e.hold_until + time '23:59') at time zone org.tz),
           '/events/' || e.id, e.id, e.location_id
    from public.ev_events e
    join public.locations l on l.id = e.location_id
    cross join (select v_tz as tz where v_tz is not null) org
    where (v_all or 'event_hold_due' = any (p_kinds))
      and (e.organisation_id = p_organisation_id and e.status = 'provisional'
      and e.hold_until <= v_today
      and e.ends_at > now()
      and v_m_events
      and v_p_events_manage);
  end if;

  -- Confirmed events in the next 7 days with no issued function sheet, or with changes
  -- since it was issued (managers).
  if (v_all or 'event_sheet_unissued' = any (p_kinds)) and v_m_events and v_p_events_manage then
    return query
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
      and v_p_events_manage);
  end if;

  -- My open event tasks due within 2 days or overdue.
  if (v_all or 'event_task_mine' = any (p_kinds)) and v_m_events then
    return query
    select 'event_task_mine',
           case when t.due_on < v_today then 2 else 3 end,
           t.title, e.title, (t.due_on::timestamp at time zone org.tz),
           '/events/' || e.id, t.id, e.location_id
    from public.ev_tasks t
    join public.ev_events e on e.id = t.event_id
    cross join (select v_tz as tz where v_tz is not null) org
    where (v_all or 'event_task_mine' = any (p_kinds))
      and (t.organisation_id = p_organisation_id and t.done_at is null
      and t.assignee_id = (select auth.uid())
      and e.status not in ('cancelled', 'completed')
      and t.due_on <= v_today + 2
      and v_m_events);
  end if;

  -- Properties with Food safety and no published HACCP plan (food safety staff at the property).
  if (v_all or 'haccp_no_plan' = any (p_kinds)) and v_m_food_safety and (v_p_food_safety_record or v_p_food_safety_manage) then
    return query
    select 'haccp_no_plan', 2, l.name, '', (v_today::timestamp at time zone org.tz),
           '/food-safety/haccp?location=' || l.id, md5('haccp_no_plan:' || l.id)::uuid, l.id
    from public.locations l
    cross join (select v_tz as tz where v_tz is not null) org
    where (v_all or 'haccp_no_plan' = any (p_kinds))
      and (l.organisation_id = p_organisation_id and l.archived_at is null
      and v_m_food_safety
      and (v_p_food_safety_record or v_p_food_safety_manage)
      and (v_p_locations_all
           or l.id in (select a.location_id from private.rls_assigned_locations() a
                       where a.organisation_id = p_organisation_id))
      and not exists (select 1 from public.fs_haccp_versions hv
                      where hv.location_id = l.id and hv.status = 'published'));
  end if;

  -- HACCP plans due for review within 30 days, or overdue (food safety managers).
  if (v_all or 'haccp_review_due' = any (p_kinds)) and v_m_food_safety and v_p_food_safety_manage then
    return query
    select 'haccp_review_due', case when hv.review_due_on < v_today then 1 else 2 end,
           l.name, to_char(hv.review_due_on, 'YYYY-MM-DD'), (hv.review_due_on::timestamp at time zone org.tz),
           '/food-safety/haccp?location=' || hv.location_id,
           md5('haccp_review_due:' || hv.id)::uuid, hv.location_id
    from public.fs_haccp_versions hv
    join public.locations l on l.id = hv.location_id
    cross join (select v_tz as tz where v_tz is not null) org
    where (v_all or 'haccp_review_due' = any (p_kinds))
      and (hv.organisation_id = p_organisation_id and hv.status = 'published'
      and hv.review_due_on <= v_today + 30
      and v_m_food_safety
      and v_p_food_safety_manage);
  end if;

  -- Changes recorded since the plan in force was published: one line per plan, with the count.
  if (v_all or 'haccp_change_recorded' = any (p_kinds)) and v_m_food_safety and v_p_food_safety_manage then
    return query
    select 'haccp_change_recorded', 2, l.name, count(*)::text, max(hc.recorded_at),
           '/food-safety/haccp?location=' || hv.location_id,
           md5('haccp_change_recorded:' || hv.id)::uuid, hv.location_id
    from public.fs_haccp_versions hv
    join public.fs_haccp_changes hc on hc.plan_id = hv.plan_id and hc.recorded_at > hv.published_at
    join public.locations l on l.id = hv.location_id
    cross join (select v_tz as tz where v_tz is not null) org
    where (v_all or 'haccp_change_recorded' = any (p_kinds))
      and (hv.organisation_id = p_organisation_id and hv.status = 'published'
      and v_m_food_safety
      and v_p_food_safety_manage)
    group by hv.id, hv.location_id, l.name;
  end if;

  -- Suppliers due for review within 30 days, or overdue (food safety managers).
  if (v_all or 'supplier_review_due' = any (p_kinds)) and v_m_food_safety and v_p_food_safety_manage then
    return query
    select 'supplier_review_due', case when sc.review_due_on < v_today then 1 else 2 end,
           sc.name, to_char(sc.review_due_on, 'YYYY-MM-DD'), (sc.review_due_on::timestamp at time zone org.tz),
           '/food-safety/suppliers/' || sc.supplier_id,
           md5('supplier_review_due:' || sc.supplier_id || ':' || sc.review_due_on)::uuid, null::uuid
    from public.fs_supplier_current sc
    cross join (select v_tz as tz where v_tz is not null) org
    where (v_all or 'supplier_review_due' = any (p_kinds))
      and (sc.organisation_id = p_organisation_id and sc.archived_at is null
      and sc.status in ('approved', 'conditional')
      and sc.review_due_on <= v_today + 30
      and v_m_food_safety
      and v_p_food_safety_manage);
  end if;

  -- Supplier documents expiring within 30 days, or expired, unless a later one of the same type
  -- runs past that (food safety managers).
  if (v_all or 'supplier_document_expiring' = any (p_kinds)) and v_m_food_safety and v_p_food_safety_manage then
    return query
    select 'supplier_document_expiring', case when sd.expires_on < v_today then 1 else 2 end,
           s.name, sd.title, (sd.expires_on::timestamp at time zone org.tz),
           '/food-safety/suppliers/' || s.id, sd.id, null::uuid
    from public.fs_supplier_documents sd
    join public.suppliers s on s.id = sd.supplier_id
    cross join (select v_tz as tz where v_tz is not null) org
    where (v_all or 'supplier_document_expiring' = any (p_kinds))
      and (sd.organisation_id = p_organisation_id and s.archived_at is null
      and sd.expires_on <= v_today + 30
      and v_m_food_safety
      and v_p_food_safety_manage
      and not exists (select 1 from public.fs_supplier_documents nx
                      where nx.supplier_id = sd.supplier_id and nx.doc_type = sd.doc_type
                        and nx.expires_on > v_today + 30));
  end if;

  -- Deliveries in the last 7 days from a supplier that was not approved (food safety managers).
  if (v_all or 'delivery_unapproved_supplier' = any (p_kinds)) and v_m_food_safety and v_p_food_safety_manage then
    return query
    select 'delivery_unapproved_supplier', 2, dl.supplier_name, l.name, dl.recorded_at,
           '/food-safety/deliveries', dl.id, dl.location_id
    from public.fs_deliveries dl
    join public.locations l on l.id = dl.location_id
    cross join (select v_tz as tz where v_tz is not null) org
    where (v_all or 'delivery_unapproved_supplier' = any (p_kinds))
      and (dl.organisation_id = p_organisation_id and dl.unapproved_reason is not null
      and dl.recorded_at >= (v_today - 7)::timestamp at time zone org.tz
      and v_m_food_safety
      and v_p_food_safety_manage);
  end if;

  -- Prep lists with tasks still to do: yesterday's open list, or today's from 30 minutes before its
  -- period ends (morning 12:00, all day and evening 22:00). Prep managers at the property.
  if (v_all or 'prep_open' = any (p_kinds)) and v_m_daily_operations and v_p_fnb_prep_manage then
    return query
    select 'prep_open', 2, l.name, count(*)::text,
           ((pl.service_date + case pl.period when 'morning' then time '12:00' else time '22:00' end)::timestamp
             at time zone org.tz),
           '/kitchen/prep?list=' || pl.id, pl.id, pl.location_id
    from public.fnb_prep_lists pl
    join public.fnb_prep_tasks pt on pt.list_id = pl.id and pt.status in ('to_do', 'doing')
    join public.locations l on l.id = pl.location_id
    cross join (select v_tz as tz where v_tz is not null) org
    where (v_all or 'prep_open' = any (p_kinds))
      and (pl.organisation_id = p_organisation_id and pl.status = 'open'
      and pl.service_date between v_today - 1 and v_today
      and (pl.service_date < v_today
           or now() >= ((pl.service_date + case pl.period when 'morning' then time '11:30' else time '21:30' end)::timestamp
                        at time zone org.tz))
      and v_m_daily_operations
      and v_p_fnb_prep_manage
      and (v_p_locations_all
           or pl.location_id in (select a.location_id from private.rls_assigned_locations() a
                                 where a.organisation_id = p_organisation_id)))
    group by pl.id, pl.location_id, pl.service_date, pl.period, l.name, org.tz;
  end if;

  -- Refusals not yet reviewed by a manager (fnb.refusals_view at the property).
  if (v_all or 'refusal_review' = any (p_kinds)) and v_m_daily_operations and v_p_fnb_refusals_view then
    return query
    select 'refusal_review', 3, l.name, rf.reason, rf.occurred_at,
           '/bar/refusals?refusal=' || rf.id, rf.id, rf.location_id
    from public.fnb_refusals rf
    join public.locations l on l.id = rf.location_id
    where (v_all or 'refusal_review' = any (p_kinds))
      and (rf.organisation_id = p_organisation_id and rf.reviewed_at is null
      and v_m_daily_operations
      and v_p_fnb_refusals_view
      and (v_p_locations_all
           or rf.location_id in (select a.location_id from private.rls_assigned_locations() a
                                 where a.organisation_id = p_organisation_id)));
  end if;

  if (v_all or 'reg_assessment' = any (p_kinds)) and v_m_regulatory_intelligence and v_p_regulatory_assess then
    return query
    select 'reg_assessment', 3, i.title, i.authority,
           (select max(vf.created_at) from public.reg_verifications vf
            join public.reg_item_versions iv on iv.id = vf.version_id
            where iv.item_id = i.id and vf.decision = 'verified'),
           '/regulatory/item/' || i.id, i.id, null::uuid
    from public.reg_items i
    where (v_all or 'reg_assessment' = any (p_kinds))
      and (i.status = 'verified'
      and v_m_regulatory_intelligence
      and v_p_regulatory_assess
      and (cardinality(i.jurisdictions) = 0
           or exists (select 1 from public.locations l
                      where l.organisation_id = p_organisation_id and l.archived_at is null
                        and (l.nation is null or l.nation = any (i.jurisdictions)))
           or not exists (select 1 from public.locations l
                          where l.organisation_id = p_organisation_id and l.archived_at is null))
      and not exists (select 1 from public.reg_assessments a
                      where a.organisation_id = p_organisation_id and a.item_id = i.id));
  end if;

  if (v_all or 'reg_licence_due' = any (p_kinds)) and v_m_regulatory_intelligence and v_p_regulatory_licences then
    return query
    select 'reg_licence_due', case when d.on_date - v_today <= 14 then 2 else 3 end,
           coalesce(nullif(rl.reference, ''), initcap(replace(rl.type, '_', ' '))),
           coalesce(l.name, ''), (d.on_date::timestamp at time zone org.tz),
           '/regulatory/licences/' || rl.id, rl.id, rl.location_id
    from public.reg_licences rl
    left join public.locations l on l.id = rl.location_id
    cross join (select v_tz as tz where v_tz is not null) org
    cross join lateral (select min(x.on_date) as on_date
                        from (values (rl.expires_on),
                                     (case when rl.next_date_on >= v_today then rl.next_date_on end)) x(on_date)) d
    where (v_all or 'reg_licence_due' = any (p_kinds))
      and (rl.organisation_id = p_organisation_id
      and rl.status not in ('surrendered', 'expired')
      and d.on_date is not null and d.on_date <= v_today + 60
      and v_m_regulatory_intelligence
      and v_p_regulatory_licences
      and (rl.location_id is null
           or v_p_locations_all
           or rl.location_id in (select a.location_id from private.rls_assigned_locations() a
                                 where a.organisation_id = p_organisation_id)));
  end if;

  -- Arriving rooms not ready once check-in time has passed (rows the caller can see: RLS).
  if (v_all or 'room_not_ready' = any (p_kinds)) and v_m_housekeeping and v_p_housekeeping_inspect then
    return query
    select 'room_not_ready', 2, 'Room ' || r.number, l.name,
           ((now() at time zone org.tz)::date + coalesce(s.check_in_time, '15:00'::time)) at time zone org.tz,
           '/housekeeping/rooms/' || r.id, r.id, r.location_id
    -- The org is passed only when the module and permission allow, so nobody else pays for the scan.
    from private.hk_not_ready_rooms(case when v_m_housekeeping and v_p_housekeeping_inspect
                                         then p_organisation_id end, now()) nr(room_id)
    join public.hk_rooms r on r.id = nr.room_id
    join public.locations l on l.id = r.location_id
    left join public.hk_settings s on s.location_id = r.location_id
    cross join (select v_tz as tz where v_tz is not null) org
    where (v_all or 'room_not_ready' = any (p_kinds))
      and v_m_housekeeping
      and v_p_housekeeping_inspect;
  end if;

  -- Rooms out of order for more than a day.
  if (v_all or 'room_out_of_order' = any (p_kinds)) and v_m_housekeeping and v_p_housekeeping_manage then
    return query
    select 'room_out_of_order', 3, 'Room ' || r.number, l.name, st.service_since + interval '1 day',
           '/housekeeping/rooms/' || r.id, r.id, r.location_id
    from public.hk_room_status st
    join public.hk_rooms r on r.id = st.room_id
    join public.locations l on l.id = r.location_id
    where (v_all or 'room_out_of_order' = any (p_kinds))
      and (st.organisation_id = p_organisation_id and st.service = 'out_of_order'
      and st.service_since < now() - interval '1 day'
      and r.archived_at is null
      and v_m_housekeeping
      and v_p_housekeeping_manage);
  end if;

  -- Lost property still held after its keeping date.
  if (v_all or 'lost_item_due' = any (p_kinds)) and v_m_housekeeping and (v_p_housekeeping_manage or v_p_housekeeping_lost_dispose) then
    return query
    select 'lost_item_due', 3, li.description, l.name, (li.dispose_after::timestamp at time zone org.tz),
           '/housekeeping/lost/' || li.id, li.id, li.location_id
    from public.hk_lost_items li
    join public.locations l on l.id = li.location_id
    cross join (select v_tz as tz where v_tz is not null) org
    where (v_all or 'lost_item_due' = any (p_kinds))
      and (li.organisation_id = p_organisation_id and li.status = 'held'
      and li.dispose_after < v_today
      and v_m_housekeeping
      and (v_p_housekeeping_manage or v_p_housekeeping_lost_dispose));
  end if;

  -- Spa: consent missing or consultation not decided from 15 minutes before the start, clashes
  -- and imported treatment codes with no match. Appointments come through RLS (department
  -- scope); the text is the treatment and time only, never the guest or any answer.
  if (v_all or p_kinds && array[
    'spa_consent_missing', 'spa_consult_undecided', 'spa_clash', 'spa_unmapped_code'
  ]::text[]) and v_m_spa and (v_p_spa_book or v_p_spa_consult or v_p_spa_manage) then
    return query
    select sa.kind,
           case sa.kind when 'spa_clash' then 3 else 2 end,
           case when sa.kind = 'spa_unmapped_code' then a.unmapped_code
                else coalesce(t.name, 'Spa booking') end
             || ' · ' || to_char(a.starts_at at time zone org.tz, 'DD/MM HH24:MI'),
           l.name,
           a.starts_at,
           '/spa/appointments/' || a.id, a.id, a.location_id
    -- The org is passed only when the module and a spa permission allow, so nobody else pays for the scan.
    from private.spa_attention(case when v_m_spa and (v_p_spa_book or v_p_spa_consult or v_p_spa_manage)
                                    then p_organisation_id end, now()) sa
    join public.spa_appointments a on a.id = sa.appointment_id
    join public.locations l on l.id = a.location_id
    left join public.spa_treatments t on t.id = a.treatment_id
    cross join (select v_tz as tz where v_tz is not null) org
    where (v_all or sa.kind = any (p_kinds))
      and v_m_spa
      and case sa.kind
            when 'spa_consent_missing' then v_p_spa_book
            when 'spa_consult_undecided' then v_p_spa_book or v_p_spa_consult
            when 'spa_clash' then v_p_spa_book
            when 'spa_unmapped_code' then v_p_spa_manage
            else false
          end;
  end if;

  -- Spa waitlist: an open entry whose day (and time window, treatment or package) matches an appointment
  -- that was cancelled and whose slot is still free. One item per entry, at the earliest such slot.
  -- Entries and appointments come through RLS (department scope); the text is the treatment and time only.
  if (v_all or 'spa_waitlist_match' = any (p_kinds)) and v_m_spa and v_p_spa_book then
    return query
    select 'spa_waitlist_match', 2, wm.title, l.name, wm.starts_at, '/spa/waitlist', wm.id, wm.location_id
    from (
      select distinct on (w.id) w.id, w.location_id, a.starts_at,
             coalesce(t.name, 'Spa booking') || ' · ' || to_char(a.starts_at at time zone org.tz, 'DD/MM HH24:MI') as title
      from public.spa_waitlist w
      cross join (select v_tz as tz where v_tz is not null) org
      join public.spa_appointments a
        on a.location_id = w.location_id and a.organisation_id = w.organisation_id
       and a.status = 'cancelled' and a.starts_at > now()
       and (a.starts_at at time zone org.tz)::date = w.on_date
       and (w.earliest is null or (a.starts_at at time zone org.tz)::time >= w.earliest)
       and (w.latest is null or (a.starts_at at time zone org.tz)::time <= w.latest)
      left join public.spa_treatments t on t.id = a.treatment_id
      where (v_all or 'spa_waitlist_match' = any (p_kinds))
        and v_m_spa and v_p_spa_book
        and w.organisation_id = p_organisation_id and w.status = 'open'
        and ((w.treatment_id is null and w.package_id is null)
             or a.treatment_id = w.treatment_id
             or exists (select 1 from public.spa_package_items pi
                        where pi.package_id = w.package_id and pi.treatment_id = a.treatment_id))
        and not exists (select 1 from public.spa_appointments b
                        where b.location_id = a.location_id and b.status in ('booked', 'checked_in')
                          and b.starts_at < a.ends_at and b.ends_at > a.starts_at
                          and (b.therapist_id = a.therapist_id or (a.therapist_id is null and b.room_id = a.room_id)))
        and not exists (select 1 from public.spa_blocks bl
                        where bl.location_id = a.location_id
                          and bl.starts_at < a.ends_at and bl.ends_at > a.starts_at
                          and (bl.therapist_id = a.therapist_id or bl.room_id = a.room_id))
      order by w.id, a.starts_at
    ) wm
    join public.locations l on l.id = wm.location_id;
  end if;

  -- Spa: a booking request from the website that nobody has accepted or declined. Critical once it is a day old or
  -- starts within a day. Bookings and appointments come through RLS (department scope); never the guest's name.
  if (v_all or 'spa_online_request' = any (p_kinds)) and v_m_spa and v_p_spa_book then
    return query
    select 'spa_online_request',
           case when b.created_at < now() - interval '1 day' or f.starts_at < now() + interval '1 day' then 1 else 2 end,
           coalesce(f.name, 'Spa booking') || ' · ' || to_char(f.starts_at at time zone org.tz, 'DD/MM HH24:MI'),
           l.name, f.starts_at, '/spa/bookings/' || b.id, b.id, b.location_id
    from public.spa_bookings b
    join public.locations l on l.id = b.location_id
    cross join (select v_tz as tz where v_tz is not null) org
    cross join lateral (
      select a.starts_at, t.name from public.spa_appointments a left join public.spa_treatments t on t.id = a.treatment_id
      where a.booking_id = b.id and a.status = 'booked' order by a.starts_at, a.id limit 1) f
    where (v_all or 'spa_online_request' = any (p_kinds))
      and v_m_spa and v_p_spa_book
      and b.organisation_id = p_organisation_id and b.status = 'requested' and f.starts_at > now();
  end if;

  -- First 90 days: the earliest check-in due today or earlier and not done, for each new starter
  -- the caller manages (staff.new_starters, Staff module); text is the day and the person's name.
  -- The org is passed only when the kind is asked for, so nobody else pays for the scan.
  if v_all or 'new_starter_checkin' = any (p_kinds) then
    return query
    select 'new_starter_checkin', case when na.overdue_days > 7 then 2 else 3 end,
           'Day ' || na.day || ' check-in', na.person,
           (na.due_on::timestamp at time zone org.tz), '/staff/' || na.membership_id, na.membership_id, na.location_id
    from private.ns_attention(case when v_all or 'new_starter_checkin' = any (p_kinds)
                                   then p_organisation_id end) na
    cross join (select v_tz as tz where v_tz is not null) org;
  end if;

  -- Martyn's Law: a drill is due for a procedure at a site with the pack (regulatory.protect,
  -- Regulatory Intelligence module); text is the procedure and the site.
  -- The org is passed only when the kind is asked for, so nobody else pays for the scan.
  if v_all or 'mlaw_drill_due' = any (p_kinds) then
    return query
    select 'mlaw_drill_due', 3,
           'Martyn''s Law drill due: ' || (array['evacuation', 'invacuation', 'lockdown', 'communication'])[ma.procedure + 1],
           ma.location_name,
           (ma.due_on::timestamp at time zone org.tz), '/regulatory/martyns-law',
           md5('mlaw_drill_due:' || ma.location_id || ':' || ma.procedure || ':' || ma.due_on)::uuid, ma.location_id
    from private.mlaw_attention(case when v_all or 'mlaw_drill_due' = any (p_kinds)
                                     then p_organisation_id end) ma
    cross join (select v_tz as tz where v_tz is not null) org;
  end if;

  -- Recipe costing: a priced dish whose expected GP at a site is below its target (stock.manage,
  -- Stock and Allergens modules); text is the dish, its GP against the target and the site.
  -- The org is passed only when the kind is asked for, so nobody else pays for the costing.
  if v_all or 'dish_gp_below_target' = any (p_kinds) then
    return query
    select 'dish_gp_below_target', 3,
           'Dish below target GP: ' || ra.name,
           ra.gp_pct || '% (target ' || ra.target_gp_pct || '%) · ' || ra.location_name,
           null::timestamptz, '/stock/costing?site=' || ra.location_id,
           md5('dish_gp_below_target:' || ra.recipe_id || ':' || ra.location_id)::uuid, ra.location_id
    from private.rc_attention(case when v_all or 'dish_gp_below_target' = any (p_kinds)
                                   then p_organisation_id end) ra;
  end if;
end;
$function$;

CREATE OR REPLACE FUNCTION private.action_kind_departments()
 RETURNS TABLE(kind text, departments text[])
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
  select x.kind, x.departments
  from (values
    -- Addressed to the person
    ('sop_acknowledgement',          array['mine']),
    ('briefing_unread',              array['mine']),
    ('allergen_unread',              array['mine']),
    ('maintenance_mine',             array['mine']),
    ('audit_action_mine',            array['mine']),
    ('event_task_mine',              array['mine']),
    -- The people they manage
    ('leave_pending',                array['team']),
    ('claim_pending',                array['team']),
    ('swap_pending',                 array['team']),
    ('availability_pending',         array['team']),
    ('timesheets_to_approve',        array['team']),
    ('clock_in_missing',             array['team']),
    ('open_shift_soon',              array['team']),
    ('certificate_expiring',         array['team']),
    ('qualification_missing',        array['team']),
    ('qualification_expired',        array['team']),
    ('new_starter_checkin',          array['team']),
    -- Records that can carry a department
    ('task_overdue',                 array['check']),
    ('incident_open',                array['check']),
    ('handover_unacknowledged',      array['tagged']),
    ('checklist_countersign',        array['check']),
    ('checklist_overdue',            array['check']),
    -- The whole business; the approver is chosen by permission
    ('sop_review',                   array['everyone']),
    ('allergen_review',              array['everyone']),
    ('allergen_unapproved',          array['everyone']),
    -- Food safety records: wherever food and drink are served; a reading out of range in a
    -- department's checklist, or about its equipment, is also for that department ('check')
    ('corrective_action',            array['kitchen', 'foh', 'bar', 'fallback', 'check']),
    ('cleaning_missed',              array['kitchen', 'foh', 'bar', 'fallback']),
    ('temperature_missing',          array['kitchen', 'foh', 'bar', 'fallback', 'check']),
    ('haccp_no_plan',                array['kitchen']),
    ('haccp_review_due',             array['kitchen']),
    ('haccp_change_recorded',        array['kitchen']),
    ('supplier_review_due',          array['kitchen', 'bar']),
    ('supplier_document_expiring',   array['kitchen', 'bar']),
    ('delivery_unapproved_supplier', array['kitchen', 'bar']),
    -- Kitchen, bar and stock
    ('prep_open',                    array['kitchen']),
    ('dish_gp_below_target',         array['kitchen', 'fallback']),
    ('refusal_review',               array['bar']),
    ('stock_low',                    array['kitchen', 'bar', 'fallback']),
    ('stocktake_approval',           array['kitchen', 'bar', 'fallback']),
    ('stocktake_open',               array['kitchen', 'bar', 'check', 'fallback']),
    -- Maintenance
    ('maintenance_urgent',           array['maintenance', 'fallback']),
    ('maintenance_overdue',          array['maintenance', 'fallback']),
    ('service_due',                  array['maintenance', 'fallback']),
    ('warranty_expiring',            array['maintenance', 'fallback']),
    -- Events
    ('event_numbers_due',            array['events']),
    ('event_hold_due',               array['events']),
    ('event_sheet_unissued',         array['events']),
    -- Rooms
    ('room_not_ready',               array['housekeeping', 'reception', 'rooms']),
    ('room_out_of_order',            array['housekeeping', 'reception', 'rooms']),
    ('lost_item_due',                array['housekeeping', 'reception']),
    -- Spa
    ('spa_consent_missing',          array['spa', 'therapist']),
    ('spa_consult_undecided',        array['spa', 'therapist']),
    ('spa_clash',                    array['spa', 'therapist']),
    ('spa_unmapped_code',            array['spa']),
    ('spa_waitlist_match',           array['spa']),
    ('spa_online_request',           array['spa']),
    -- Compliance for the whole property
    ('audit_approval',               array['management']),
    ('audit_action_overdue',         array['management']),
    ('audit_due',                    array['management']),
    ('reg_assessment',               array['management']),
    ('reg_licence_due',              array['management']),
    ('mlaw_drill_due',               array['management'])
  ) x(kind, departments);
$function$;
