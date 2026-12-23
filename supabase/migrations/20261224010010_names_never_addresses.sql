-- Taventra Hub · Staff email addresses, release 1 of 2: nobody is named by their address (24/12/2026).
-- These functions gave the email address (or the part before the @) as the name of somebody with no
-- name: in lists, exports, the action centre, the clock-in tablet and notifications. They now say
-- "Unnamed colleague", the same words as common.unnamedColleague in the app's messages. Two of them
-- run with the caller's own rights (action_items_for, sop_acknowledgement_status), so they would stop
-- working when release 2 removes the column's grant.
-- Each is the newest definition with only that changed, and the membership id added to the sort order
-- where names decide it, so two unnamed people stay apart. sop_acknowledgement_status keeps its email
-- column, always empty, because the app already in use names it. No data changes.

create or replace function private.person_name(p_first text, p_second text)
returns text
language sql
immutable
set search_path = ''
as $$
  select coalesce(nullif(btrim(p_first), ''), nullif(btrim(p_second), ''), 'Unnamed colleague');
$$;
comment on function private.person_name(text, text) is
  'The first name given that is not blank, else "Unnamed colleague". Never pass an email address.';
revoke all on function private.person_name(text, text) from public, anon;
grant execute on function private.person_name(text, text) to authenticated;

CREATE OR REPLACE FUNCTION private.action_centre_for(p_org uuid, p_kinds text[])
 RETURNS TABLE(kind text, base_severity integer, severity integer, escalated boolean, title text, detail text, due_at timestamp with time zone, link text, ref_id uuid, location_id uuid, owner_id uuid, owner_name text, snoozed_until timestamp with time zone, snooze_note text)
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
#variable_conflict use_column
begin
  return query
  with cfg as (
    select coalesce((select s.raise_after_hours from public.action_settings s where s.organisation_id = p_org), 4) as raise_h
  )
  select i.kind, i.severity,
         case when e.esc then greatest(i.severity - 1, 1) else i.severity end,
         e.esc, i.title, i.detail, i.due_at, i.link, i.ref_id, i.location_id,
         st.owner_id, case when p.id is not null then private.person_name(p.preferred_name, p.full_name) end,
         case when st.snoozed_until > now() then st.snoozed_until end,
         case when st.snoozed_until > now() then st.snooze_note end
  from private.action_items_scoped(p_org, p_kinds) i
  cross join cfg
  left join private.action_item_states_of(p_org) st
    on st.kind = i.kind and st.ref_id = i.ref_id
  left join public.profiles p on p.id = st.owner_id
  cross join lateral (
    select i.severity > 1
       and i.kind = any (private.action_operational_kinds())
       and i.due_at is not null
       and i.due_at <= now() - make_interval(hours => cfg.raise_h)
       and not coalesce(st.snoozed_until > now(), false) as esc
  ) e
  order by 3, 4 desc, 7 nulls last;
end;
$function$;
revoke all on function private.action_centre_for(uuid,text[]) from public, anon, authenticated;
grant execute on function private.action_centre_for(uuid,text[]) to authenticated;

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
    'audit_due', 'stock_low', 'event_numbers_due', 'event_task_mine',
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
    'spa_consent_missing', 'spa_consult_undecided', 'spa_clash', 'spa_waitlist_match'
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
    'spa_consent_missing', 'spa_consult_undecided', 'spa_clash', 'spa_unmapped_code', 'spa_waitlist_match'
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
revoke all on function private.action_items_for(uuid,text[]) from public, anon, authenticated;
grant execute on function private.action_items_for(uuid,text[]) to authenticated;

CREATE OR REPLACE FUNCTION private.availability_after_insert()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_user uuid;
  v_name text;
  v_what text := private.availability_describe(new.weekday, new.starts_on, new.ends_on);
  v_actor uuid := private.my_membership(new.organisation_id);
  v_note text := nullif(btrim(coalesce(current_setting('fbhub.request_note', true), '')), '');
  v_internal text := nullif(btrim(coalesce(current_setting('fbhub.request_internal', true), '')), '');
begin
  if tg_op = 'UPDATE' and new.status = old.status then
    return new;
  end if;
  select user_id into v_user from public.memberships where id = new.membership_id;
  select private.person_name(p.preferred_name, p.full_name) into v_name
  from public.memberships m join public.profiles p on p.id = m.user_id where m.id = new.membership_id;
  v_name := coalesce(v_name, 'A team member');

  if tg_op = 'INSERT' then
    perform private.leave_request_log(new.organisation_id, new.membership_id, 'unavailability', new.id,
                                      'submitted', new.membership_id);
    if new.status = 'approved' then
      perform private.leave_request_log(new.organisation_id, new.membership_id, 'unavailability', new.id,
                                        'auto_approved', null);
      perform private.notify(new.organisation_id, v_user, 'availability.submitted',
        'Unavailability saved: ' || v_what, '', '/requests', true);
      return new;
    end if;
    perform private.notify(new.organisation_id, v_user, 'availability.submitted',
      'Unavailability request sent: ' || v_what, '', '/requests', true);
    perform private.leave_request_tell_managers(new.organisation_id, new.membership_id, 'availability.requested',
      format('Unavailability to approve from %s: %s', v_name, v_what), coalesce(new.note, ''), '/approvals/requests');
    return new;
  end if;

  if new.status in ('approved', 'declined') then
    perform private.leave_request_log(new.organisation_id, new.membership_id, 'unavailability', new.id,
                                      new.status, v_actor, new.decision_note);
    if v_internal is not null then
      perform private.leave_request_log(new.organisation_id, new.membership_id, 'unavailability', new.id,
                                        'internal_note', v_actor, v_internal, true);
    end if;
    perform private.notify(new.organisation_id, v_user, 'availability.decided',
      case when new.status = 'approved' then 'Unavailability approved: ' else 'Unavailability not approved: ' end || v_what,
      coalesce(new.decision_note, ''), '/requests');
  elsif new.status = 'clarification_requested' then
    perform private.leave_request_log(new.organisation_id, new.membership_id, 'unavailability', new.id,
                                      'clarification_requested', v_actor, v_note);
    if v_internal is not null then
      perform private.leave_request_log(new.organisation_id, new.membership_id, 'unavailability', new.id,
                                        'internal_note', v_actor, v_internal, true);
    end if;
    perform private.notify(new.organisation_id, v_user, 'availability.clarification',
      'Question about your unavailability: ' || v_what, coalesce(v_note, ''), '/requests');
  elsif new.status = 'pending' then
    perform private.leave_request_log(new.organisation_id, new.membership_id, 'unavailability', new.id,
                                      'clarification_answered', v_actor, v_note);
    perform private.leave_request_tell_managers(new.organisation_id, new.membership_id, 'availability.changed',
      format('%s answered your question: %s', v_name, v_what), coalesce(v_note, ''), '/approvals/requests');
  elsif new.status in ('withdrawn', 'cancelled') then
    perform private.leave_request_log(new.organisation_id, new.membership_id, 'unavailability', new.id,
                                      new.status, v_actor);
    perform private.notify(new.organisation_id, v_user, 'availability.withdrawn',
      case when new.status = 'withdrawn' then 'Unavailability request withdrawn: ' else 'Unavailability ended: ' end
      || v_what, '', '/requests', true);
    perform private.leave_request_tell_managers(new.organisation_id, new.membership_id, 'availability.withdrawn',
      case when new.status = 'withdrawn'
           then format('%s withdrew an unavailability request: %s', v_name, v_what)
           else format('%s is available again: %s', v_name, v_what) end,
      '', '/approvals/requests');
  end if;
  return new;
end;
$function$;
revoke all on function private.availability_after_insert() from public, anon, authenticated;

CREATE OR REPLACE FUNCTION private.clock_do(p_org uuid, p_location uuid, p_membership uuid, p_action text, p_method text, p_lat double precision, p_lng double precision, p_accuracy double precision)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_settings public.clock_settings;
  v_entry public.time_entries;
  v_shift public.shifts;
  v_distance int;
  v_outside boolean := false;
  v_user uuid;
  v_name text;
  v_place text;
  v_late int;
  v_breaks int;
  v_worked numeric;
begin
  if not private.module_enabled(p_org, 'time_attendance') then
    raise exception 'Clocking is not switched on for this business.' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.memberships m where m.id = p_membership and m.organisation_id = p_org and m.status = 'active')
     or not private.member_at_location(p_membership, p_location) then
    raise exception 'You do not work at this property.' using errcode = 'P0001';
  end if;
  if not exists (
    select 1 from public.memberships m join public.role_permissions rp on rp.role_id = m.role_id
    where m.id = p_membership and rp.permission_key = 'time.clock'
  ) then
    raise exception 'Your role does not use clocking.' using errcode = 'P0001';
  end if;
  select * into v_settings from public.clock_settings where location_id = p_location and organisation_id = p_org;
  if v_settings.location_id is null or v_settings.method <> p_method then
    raise exception 'Clocking is set up differently at this property.' using errcode = 'P0001';
  end if;
  if p_lat is not null and p_lng is not null and v_settings.latitude is not null then
    v_distance := private.distance_m(p_lat, p_lng, v_settings.latitude, v_settings.longitude);
    v_outside := v_distance > v_settings.radius_m + least(coalesce(p_accuracy, 0), 500);
  end if;
  select private.person_name(p.preferred_name, p.full_name) into v_name
    from public.memberships m join public.profiles p on p.id = m.user_id where m.id = p_membership;
  select name into v_place from public.locations where id = p_location;
  select * into v_entry from public.time_entries where membership_id = p_membership and clock_out_at is null;

  perform set_config('fbhub.clocking', 'on', true);

  if p_action = 'in' then
    if v_entry.id is not null then
      raise exception 'You are already clocked in.' using errcode = 'P0001';
    end if;
    select s.* into v_shift from public.shifts s
    where s.membership_id = p_membership and s.location_id = p_location and s.status = 'published'
      and s.starts_at between now() - interval '4 hours' and now() + interval '4 hours'
      and not exists (select 1 from public.time_entries t where t.shift_id = s.id)
    order by abs(extract(epoch from s.starts_at - now()))
    limit 1;
    insert into public.time_entries (organisation_id, location_id, membership_id, shift_id, clock_in_at, method,
      in_latitude, in_longitude, in_accuracy_m, in_distance_m, in_outside)
    values (p_org, p_location, p_membership, v_shift.id, now(), p_method,
      p_lat, p_lng, round(p_accuracy)::int, v_distance, v_outside)
    returning * into v_entry;
    v_late := case when v_shift.id is not null then floor(extract(epoch from now() - v_shift.starts_at) / 60)::int end;
    if v_late is not null and v_late > 5 then
      for v_user in select * from private.members_with_permission_in(p_org, 'time.manage', p_location, v_shift.department_id) loop
        perform private.notify(p_org, v_user, 'time.late',
          format('%s clocked in %s minutes late at %s', coalesce(v_name, 'A team member'), v_late, v_place), '', '/rota/timesheets');
      end loop;
    end if;
    if v_outside then
      for v_user in select * from private.members_with_permission_in(p_org, 'time.manage', p_location, v_shift.department_id) loop
        perform private.notify(p_org, v_user, 'time.outside',
          format('%s clocked in %s m away from %s', coalesce(v_name, 'A team member'), v_distance, v_place), '', '/rota/timesheets');
      end loop;
    end if;
  elsif p_action in ('break_start', 'break_end', 'out') then
    if v_entry.id is null then
      raise exception 'You are not clocked in.' using errcode = 'P0001';
    end if;
    if v_entry.location_id <> p_location then
      raise exception 'You are clocked in at another property.' using errcode = 'P0001';
    end if;
    if p_action = 'break_start' then
      if exists (select 1 from public.time_breaks where entry_id = v_entry.id and ended_at is null) then
        raise exception 'You are already on a break.' using errcode = 'P0001';
      end if;
      insert into public.time_breaks (organisation_id, entry_id, started_at) values (p_org, v_entry.id, now());
    elsif p_action = 'break_end' then
      update public.time_breaks set ended_at = now() where entry_id = v_entry.id and ended_at is null;
      if not found then
        raise exception 'You are not on a break.' using errcode = 'P0001';
      end if;
    else
      update public.time_breaks set ended_at = now() where entry_id = v_entry.id and ended_at is null;
      update public.time_entries set clock_out_at = now(), status = 'completed',
        out_latitude = p_lat, out_longitude = p_lng, out_accuracy_m = round(p_accuracy)::int,
        out_distance_m = v_distance, out_outside = v_outside
      where id = v_entry.id;
      select coalesce(sum(extract(epoch from b.ended_at - b.started_at)) / 60, 0)::int into v_breaks
        from public.time_breaks b where b.entry_id = v_entry.id;
      v_worked := extract(epoch from now() - v_entry.clock_in_at) / 3600.0;
      if v_worked > 6 and v_breaks < 20 then
        select * into v_shift from public.shifts where id = v_entry.shift_id;
        for v_user in select * from private.members_with_permission_in(p_org, 'time.manage', p_location, v_shift.department_id) loop
          perform private.notify(p_org, v_user, 'time.missed_break',
            format('%s worked %s hours with %s minutes of break at %s', coalesce(v_name, 'A team member'),
                   round(v_worked, 1), v_breaks, v_place), '', '/rota/timesheets');
        end loop;
      end if;
    end if;
  else
    raise exception 'Unknown clock action.' using errcode = 'P0001';
  end if;

  perform set_config('fbhub.clocking', 'off', true);
  return private.clock_state(p_membership)
    || jsonb_build_object('name', v_name, 'distance_m', v_distance, 'outside', v_outside);
end;
$function$;
revoke all on function private.clock_do(uuid,uuid,uuid,text,text,double precision,double precision,double precision) from public, anon, authenticated;

CREATE OR REPLACE FUNCTION private.leave_after_write()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_user uuid;
  v_dates text := to_char(new.starts_on, 'DD/MM/YYYY') ||
    case when new.ends_on <> new.starts_on then ' – ' || to_char(new.ends_on, 'DD/MM/YYYY') else '' end;
  v_name text;
  v_type text;
  v_actor uuid := private.my_membership(new.organisation_id);
  v_note text := nullif(btrim(coalesce(current_setting('fbhub.request_note', true), '')), '');
  v_internal text := nullif(btrim(coalesce(current_setting('fbhub.request_internal', true), '')), '');
begin
  if tg_op = 'UPDATE' and new.status = old.status then
    return new;
  end if;
  select name into v_type from public.leave_types where id = new.leave_type_id;
  select user_id into v_user from public.memberships where id = new.membership_id;
  select private.person_name(p.preferred_name, p.full_name) into v_name
  from public.memberships m join public.profiles p on p.id = m.user_id where m.id = new.membership_id;
  v_name := coalesce(v_name, 'A team member');

  if tg_op = 'INSERT' then
    if new.recorded_by is not null then
      perform private.leave_request_log(new.organisation_id, new.membership_id, 'leave', new.id, 'recorded', v_actor);
      perform private.notify(new.organisation_id, v_user, 'leave.decided',
        format('%s recorded: %s', coalesce(v_type, 'Leave'), v_dates), '', '/requests');
      return new;
    end if;
    perform private.leave_request_log(new.organisation_id, new.membership_id, 'leave', new.id, 'submitted',
                                      new.membership_id);
    if new.status = 'approved' then
      perform private.leave_request_log(new.organisation_id, new.membership_id, 'leave', new.id, 'auto_approved', null);
      perform private.notify(new.organisation_id, v_user, 'leave.submitted',
        format('%s booked: %s', coalesce(v_type, 'Leave'), v_dates), '', '/requests', true);
      return new;
    end if;
    perform private.notify(new.organisation_id, v_user, 'leave.submitted',
      format('%s request sent: %s', coalesce(v_type, 'Leave'), v_dates), '', '/requests', true);
    perform private.leave_request_tell_managers(new.organisation_id, new.membership_id, 'leave.requested',
      format('Leave request from %s: %s', v_name, v_dates), '', '/approvals/requests');
    return new;
  end if;

  if new.status in ('approved', 'declined') then
    perform private.leave_request_log(new.organisation_id, new.membership_id, 'leave', new.id, new.status,
                                      v_actor, new.decision_note);
    if v_internal is not null then
      perform private.leave_request_log(new.organisation_id, new.membership_id, 'leave', new.id, 'internal_note',
                                        v_actor, v_internal, true);
    end if;
    perform private.notify(new.organisation_id, v_user, 'leave.decided',
      case when new.status = 'approved' then 'Leave approved: ' else 'Leave not approved: ' end || v_dates,
      coalesce(new.decision_note, ''), '/requests');
  elsif new.status = 'clarification_requested' then
    perform private.leave_request_log(new.organisation_id, new.membership_id, 'leave', new.id,
                                      'clarification_requested', v_actor, v_note);
    if v_internal is not null then
      perform private.leave_request_log(new.organisation_id, new.membership_id, 'leave', new.id, 'internal_note',
                                        v_actor, v_internal, true);
    end if;
    perform private.notify(new.organisation_id, v_user, 'leave.clarification',
      format('Question about your %s request: %s', lower(coalesce(v_type, 'leave')), v_dates),
      coalesce(v_note, ''), '/requests');
  elsif new.status = 'pending' then
    perform private.leave_request_log(new.organisation_id, new.membership_id, 'leave', new.id,
                                      'clarification_answered', v_actor, v_note);
    perform private.leave_request_tell_managers(new.organisation_id, new.membership_id, 'leave.changed',
      format('%s answered your question: %s', v_name, v_dates), coalesce(v_note, ''), '/approvals/requests');
  elsif new.status = 'withdrawn' then
    perform private.leave_request_log(new.organisation_id, new.membership_id, 'leave', new.id, 'withdrawn', v_actor);
    perform private.notify(new.organisation_id, v_user, 'leave.withdrawn',
      format('%s request withdrawn: %s', coalesce(v_type, 'Leave'), v_dates), '', '/requests', true);
    perform private.leave_request_tell_managers(new.organisation_id, new.membership_id, 'leave.withdrawn',
      format('%s withdrew a leave request: %s', v_name, v_dates), '', '/approvals/requests');
  elsif new.status = 'cancelled' then
    perform private.leave_request_log(new.organisation_id, new.membership_id, 'leave', new.id, 'cancelled', v_actor);
    if v_actor is not distinct from new.membership_id then
      perform private.leave_request_tell_managers(new.organisation_id, new.membership_id, 'leave.withdrawn',
        case when old.status = 'approved'
             then format('%s cancelled approved leave: %s', v_name, v_dates)
             else format('%s withdrew a leave request: %s', v_name, v_dates) end,
        '', '/approvals/requests');
    else
      -- A manager deleted it: tell the person.
      perform private.notify(new.organisation_id, v_user, 'leave.decided',
        format('%s deleted by a manager: %s', coalesce(v_type, 'Leave'), v_dates), '', '/requests');
    end if;
  end if;
  return new;
end;
$function$;
revoke all on function private.leave_after_write() from public, anon, authenticated;

CREATE OR REPLACE FUNCTION private.ns_attention(p_org uuid)
 RETURNS TABLE(membership_id uuid, day integer, due_on date, overdue_days integer, person text, location_id uuid)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
#variable_conflict use_column
declare
  v_today date;
begin
  if p_org is null or not private.ns_can(p_org) then
    return;
  end if;
  v_today := private.org_today(p_org);
  return query
  select distinct on (p.membership_id) p.membership_id, d.day, p.starts_on + d.day, v_today - (p.starts_on + d.day),
         private.person_name(pr.preferred_name, pr.full_name),
         (select ea.location_id from public.employee_assignments ea
          where ea.membership_id = p.membership_id order by ea.is_primary desc, ea.created_at, ea.id limit 1)
  from private.ns_people(p_org, 120, false) p
  cross join unnest(array[7, 30, 60, 90]) d(day)
  join public.memberships m on m.id = p.membership_id
  left join public.profiles pr on pr.id = m.user_id
  where p.starts_on + d.day <= v_today
    and p.membership_id <> coalesce(private.my_membership(p_org), '00000000-0000-0000-0000-000000000000'::uuid)
    and not exists (select 1 from public.ns_checkins c where c.membership_id = p.membership_id and c.day = d.day)
  order by p.membership_id, d.day;
end;
$function$;
revoke all on function private.ns_attention(uuid) from public, anon, authenticated;
grant execute on function private.ns_attention(uuid) to authenticated;

CREATE OR REPLACE FUNCTION private.shift_notice_sweep(p_now timestamp with time zone DEFAULT now())
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  r record;
  v_sent int := 0;
  v_time text;
  v_when text;
  v_where text;
  v_manager uuid;
begin
  -- What staff were last shown: the published version when a change is not yet announced.
  for r in
    with seen as (
      select s.id, s.organisation_id,
        coalesce((s.published_version ->> 'membership_id')::uuid, s.membership_id) as membership_id,
        coalesce((s.published_version ->> 'location_id')::uuid, s.location_id) as location_id,
        case when s.published_version is null then s.department_id
             else (s.published_version ->> 'department_id')::uuid end as department_id,
        coalesce((s.published_version ->> 'starts_at')::timestamptz, s.starts_at) as starts_at
      from public.shifts s
      where s.status = 'published'
        and (s.starts_at between p_now - interval '6 hours' and p_now + interval '12 hours'
             or (s.changed_since_publish
                 and (s.published_version ->> 'starts_at')::timestamptz between p_now - interval '6 hours' and p_now + interval '12 hours'))
    )
    select v.*, m.user_id,
      coalesce(rs.reminder_hours, 2) as reminder_hours,
      coalesce(rs.late_alert_minutes, 15) as late_minutes,
      coalesce(ns.shift_reminders, true) as wants,
      l.name as location_name, d.name as department_name,
      private.person_name(p.preferred_name, p.full_name) as person_name
    from seen v
    join public.memberships m on m.id = v.membership_id and m.status = 'active'
    join public.locations l on l.id = v.location_id
    left join public.departments d on d.id = v.department_id
    left join public.profiles p on p.id = m.user_id
    left join public.rota_settings rs on rs.organisation_id = v.organisation_id
    left join public.member_notification_settings ns on ns.membership_id = v.membership_id
    where private.module_enabled(v.organisation_id, 'rota')
      and not exists (
        select 1 from public.leave_requests lr
        where lr.membership_id = v.membership_id and lr.status = 'approved'
          and (v.starts_at at time zone 'Europe/London')::date between lr.starts_on and lr.ends_on)
    order by v.starts_at
  loop
    v_time := to_char(r.starts_at at time zone 'Europe/London', 'HH24:MI');
    v_where := concat_ws(', ', r.department_name, r.location_name);

    -- Reminder: start still ahead and within the business's window.
    if r.reminder_hours > 0 and r.wants
       and r.starts_at > p_now and r.starts_at <= p_now + make_interval(hours => r.reminder_hours) then
      insert into private.shift_notices_sent (shift_id, kind, starts_at)
      values (r.id, 'reminder', r.starts_at) on conflict do nothing;
      if found then
        v_when := case (r.starts_at at time zone 'Europe/London')::date - (p_now at time zone 'Europe/London')::date
          when 0 then 'at ' || v_time
          when 1 then 'tomorrow at ' || v_time
          else 'on ' || to_char(r.starts_at at time zone 'Europe/London', 'DD/MM/YYYY') || ' at ' || v_time end;
        perform private.notify(r.organisation_id, r.user_id, 'rota.reminder',
          'Your shift starts ' || v_when,
          'Your shift starts ' || v_when || ' (' || v_where || ').',
          '/rota/me', true);
        v_sent := v_sent + 1;
      end if;
    end if;

    -- Not clocked in: started between late_minutes and 6 hours ago, no clock-in from 2 hours before
    -- and not still on the clock at the start.
    if r.late_minutes > 0
       and r.starts_at <= p_now - make_interval(mins => r.late_minutes)
       and r.starts_at >= p_now - interval '6 hours'
       and private.module_enabled(r.organisation_id, 'time_attendance')
       and not exists (
         select 1 from public.time_entries te
         where te.membership_id = r.membership_id
           and (te.clock_in_at between r.starts_at - interval '2 hours' and p_now
                -- still on the clock from earlier (back-to-back shifts)
                or (te.clock_in_at <= r.starts_at and coalesce(te.clock_out_at, p_now) >= r.starts_at))) then
      insert into private.shift_notices_sent (shift_id, kind, starts_at)
      values (r.id, 'late', r.starts_at) on conflict do nothing;
      if found then
        if r.wants then
          perform private.notify(r.organisation_id, r.user_id, 'rota.late',
            'You haven''t clocked in',
            'You haven''t clocked in for your ' || v_time || ' shift (' || v_where || ').',
            '/rota/me', true);
        end if;
        for v_manager in
          select u from private.members_with_permission_in(r.organisation_id, 'time.manage', r.location_id, r.department_id) u
          where u <> r.user_id
        loop
          perform private.notify(r.organisation_id, v_manager, 'rota.late_manager',
            r.person_name || ' hasn''t clocked in',
            r.person_name || ' hasn''t clocked in for their ' || v_time || ' shift (' || v_where || ').',
            '/rota/timesheets', true);
        end loop;
        v_sent := v_sent + 1;
      end if;
    end if;
  end loop;

  delete from private.shift_notices_sent where starts_at < p_now - interval '14 days';
  return v_sent;
end;
$function$;
revoke all on function private.shift_notice_sweep(timestamp with time zone) from public, anon, authenticated;

CREATE OR REPLACE FUNCTION private.shift_swap_after_write()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_shift record;
  v_return record;
  v_user uuid;
  v_when text;
  v_name text;
begin
  select * into v_shift from public.shifts where id = new.shift_id;
  v_when := to_char(v_shift.starts_at at time zone 'Europe/London', 'Dy DD/MM HH24:MI') || '–'
            || to_char(v_shift.ends_at at time zone 'Europe/London', 'HH24:MI');
  select private.person_name(p.preferred_name, p.full_name) into v_name
  from public.memberships m join public.profiles p on p.id = m.user_id
  where m.id = case when new.status = 'offered' then new.from_membership_id else new.taker_membership_id end;

  if tg_op = 'INSERT' then
    if new.to_membership_id is not null then
      select user_id into v_user from public.memberships where id = new.to_membership_id;
      perform private.notify(new.organisation_id, v_user, 'shift.swap_offered',
        format('%s offered you a shift: %s', coalesce(v_name, 'A colleague'), v_when), coalesce(new.note, ''), '/rota/me');
    else
      for v_user in
        select distinct m.user_id from public.memberships m
        join public.employee_assignments ea on ea.membership_id = m.id and ea.location_id = v_shift.location_id
        where m.organisation_id = new.organisation_id and m.status = 'active' and m.id <> new.from_membership_id
          and private.person_can_access_department(new.organisation_id, m.user_id, v_shift.location_id, v_shift.department_id)
      loop
        perform private.notify(new.organisation_id, v_user, 'shift.swap_offered',
          format('Can you cover %s? %s', v_when, coalesce(v_name, 'A colleague') || ' needs cover.'),
          coalesce(new.note, ''), '/rota/me');
      end loop;
    end if;
    return new;
  end if;

  if new.status = 'accepted' then
    select user_id into v_user from public.memberships where id = new.from_membership_id;
    perform private.notify(new.organisation_id, v_user, 'shift.swap_accepted',
      format('%s will take your shift %s once a manager approves', coalesce(v_name, 'A colleague'), v_when), '', '/rota/me');
    for v_user in select * from private.members_with_permission_in(new.organisation_id, 'rota.manage',
                                                                  v_shift.location_id, v_shift.department_id) loop
      perform private.notify(new.organisation_id, v_user, 'shift.swap_requested',
        'A shift swap is waiting for approval: ' || v_when, '', '/approvals');
    end loop;
  elsif new.status = 'approved' then
    -- Re-check that both people still hold the shifts, then move them quietly.
    if v_shift.membership_id is distinct from new.from_membership_id then
      raise exception 'This shift has changed since it was offered.' using errcode = 'P0001';
    end if;
    if new.return_shift_id is not null then
      select * into v_return from public.shifts where id = new.return_shift_id;
      if v_return.membership_id is distinct from new.taker_membership_id then
        raise exception 'The shift given back has changed since the swap was agreed.' using errcode = 'P0001';
      end if;
      perform set_config('fbhub.rota_quiet', 'on', true);
      update public.shifts set membership_id = null where id = new.return_shift_id;
      update public.shifts set membership_id = new.taker_membership_id where id = new.shift_id;
      update public.shifts set membership_id = new.from_membership_id where id = new.return_shift_id;
      perform set_config('fbhub.rota_quiet', 'off', true);
    else
      perform set_config('fbhub.rota_quiet', 'on', true);
      update public.shifts set membership_id = new.taker_membership_id where id = new.shift_id;
      perform set_config('fbhub.rota_quiet', 'off', true);
    end if;
    update public.shift_claims set status = 'declined', decided_by = (select auth.uid()), decided_at = now()
      where shift_id in (new.shift_id, new.return_shift_id) and status = 'pending';
    for v_user in select user_id from public.memberships where id in (new.from_membership_id, new.taker_membership_id) loop
      perform private.notify(new.organisation_id, v_user, 'shift.swap_decided',
        'Shift swap approved: ' || v_when, '', '/rota/me');
    end loop;
  elsif new.status = 'declined' then
    for v_user in select user_id from public.memberships where id in (new.from_membership_id, new.taker_membership_id) loop
      perform private.notify(new.organisation_id, v_user, 'shift.swap_decided',
        'Shift swap not approved: ' || v_when, '', '/rota/me');
    end loop;
  elsif new.status = 'cancelled' and old.status = 'accepted' then
    select user_id into v_user from public.memberships where id = old.taker_membership_id;
    perform private.notify(new.organisation_id, v_user, 'shift.swap_decided',
      'A shift offer was withdrawn: ' || v_when, '', '/rota/me');
  end if;
  return new;
end;
$function$;
revoke all on function private.shift_swap_after_write() from public, anon, authenticated;

CREATE OR REPLACE FUNCTION public.absence_report(p_org uuid, p_from date, p_to date)
 RETURNS TABLE(membership_id uuid, full_name text, leave_type_id uuid, type_name text, system_key text, occurrences integer, days integer)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_me uuid := private.my_membership(p_org);
begin
  if v_me is null or not private.module_member(p_org, 'rota') or not private.has_permission(p_org, 'rota.manage') then
    raise exception 'You do not have permission to do that.' using errcode = '42501';
  end if;
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 366 then
    raise exception 'Choose a period of up to a year.' using errcode = 'P0001';
  end if;
  return query
  with recs as (
    select lr.id, lr.membership_id, lr.leave_type_id, lr.starts_on, lr.ends_on
    from public.leave_requests lr
    join public.leave_types lt on lt.id = lr.leave_type_id
    where lr.organisation_id = p_org
      and lr.status = 'approved'
      and lr.starts_on <= p_to and lr.ends_on >= p_from
      and (lt.attendance_kind is not null or lt.system_key = 'sick')
      and lr.membership_id <> v_me
      and lr.membership_id in (select private.rls_manageable_members('rota.manage'))
  ),
  per_rec as (
    select r.membership_id, r.leave_type_id,
      (select count(*) from generate_series(greatest(r.starts_on, p_from), least(r.ends_on, p_to), interval '1 day') d
       left join lateral private.contract_on(r.membership_id, d::date) c on true
       where private.leave_counts_on(c.working_days, r.starts_on, r.ends_on, d::date))::int as days
    from recs r
  )
  select pr.membership_id,
    private.person_name(p.preferred_name, p.full_name),
    pr.leave_type_id, lt.name, lt.system_key,
    count(*)::int, sum(pr.days)::int
  from per_rec pr
  join public.leave_types lt on lt.id = pr.leave_type_id
  join public.memberships m on m.id = pr.membership_id
  join public.profiles p on p.id = m.user_id
  group by pr.membership_id, p.preferred_name, p.full_name, pr.leave_type_id, lt.name, lt.system_key, lt.sort_order
  order by 2, 1, lt.sort_order, lt.name;
end;
$function$;
revoke all on function public.absence_report(uuid,date,date) from public, anon, authenticated;
grant execute on function public.absence_report(uuid,date,date) to authenticated, service_role;

CREATE OR REPLACE FUNCTION public.action_assignees(p_org uuid, p_location uuid DEFAULT NULL::uuid)
 RETURNS TABLE(user_id uuid, name text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select u.u, private.person_name(p.preferred_name, p.full_name)
  from private.members_with_permission(p_org, 'actions.manage', p_location) u(u)
  left join public.profiles p on p.id = u.u
  where private.has_permission(p_org, 'actions.manage')
  order by 2, 1;
$function$;
revoke all on function public.action_assignees(uuid,uuid) from public, anon, authenticated;
grant execute on function public.action_assignees(uuid,uuid) to authenticated, service_role;

CREATE OR REPLACE FUNCTION public.allergen_approve(p_recipe uuid, p_note text DEFAULT NULL::text, p_expected text DEFAULT NULL::text)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v public.allergen_recipes;
  v_no int;
  v_unchecked text;
  v_allergens jsonb;
  v_components jsonb;
  v_version uuid;
  v_name text;
  v_member uuid;
begin
  select * into v from public.allergen_recipes where id = p_recipe for update;
  if not found or not private.module_member(v.organisation_id, 'allergens') then
    raise exception 'Dish not found.' using errcode = 'P0001';
  end if;
  if not private.can_approve_allergens(v.organisation_id) then
    raise exception 'You don''t have permission to approve allergen information.' using errcode = '42501';
  end if;
  if v.is_sub_recipe or v.archived_at is not null then
    raise exception 'Only current dishes can be approved.' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.allergen_recipe_items where recipe_id = v.id) then
    raise exception 'Add the dish''s ingredients first.' using errcode = 'P0001';
  end if;
  if char_length(coalesce(p_note, '')) > 500 then
    raise exception 'Keep the note under 500 characters.' using errcode = 'P0001';
  end if;

  select string_agg(distinct t.source_name, ', ' order by t.source_name) into v_unchecked
  from private.allergen_tree(v.id) t
  where t.status = 'not_checked';
  if v_unchecked is not null then
    raise exception 'These ingredients still have allergens that have not been checked: %', v_unchecked
      using errcode = 'P0001';
  end if;
  -- Same rule as the screen: every one of the 14 allergens needs a recorded
  -- answer somewhere in the dish (an allergen with no data is not checked).
  if exists (select 1 from public.allergen_suggestion(v.id) s where s.status = 'not_checked') then
    raise exception 'Some allergens have not been checked for this dish yet.' using errcode = 'P0001';
  end if;
  if p_expected is not null and p_expected is distinct from public.allergen_fingerprint(v.id) then
    raise exception 'The allergen information changed while you were checking it. Review it again before approving.'
      using errcode = 'P0001';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object('key', s.allergen_key, 'status', s.status,
                                               'kinds', to_jsonb(s.kinds), 'sources', to_jsonb(s.sources))
                            order by a.sort_order), '[]'::jsonb)
    into v_allergens
  from public.allergen_suggestion(v.id) s
  join public.allergens a on a.key = s.allergen_key
  where s.status in ('contains', 'may_contain');

  with tr as materialized (select * from private.allergen_tree(v.id)),
  lines as (
    select ri.id, ri.sort_order, ri.created_at,
           coalesce(nullif(btrim(ri.component), ''), i.name, r.name) as label
    from public.allergen_recipe_items ri
    left join public.allergen_ingredients i on i.id = ri.ingredient_id
    left join public.allergen_recipes r on r.id = ri.sub_recipe_id
    where ri.recipe_id = v.id
  ),
  per0 as (
    select t.top_item, t.allergen_key,
      case when bool_or(t.status = 'contains') then 'contains' else 'may_contain' end as status
    from tr t
    where t.top_item is not null and t.status in ('contains', 'may_contain')
    group by t.top_item, t.allergen_key
  ),
  per as (
    select p0.top_item, p0.allergen_key, p0.status,
      coalesce((select array_agg(distinct k order by k) from tr t2, unnest(t2.kinds) k
                where t2.top_item = p0.top_item and t2.allergen_key = p0.allergen_key
                  and t2.status = p0.status), '{}') as kinds
    from per0 p0
  )
  select coalesce(jsonb_agg(jsonb_build_object(
      'label', l.label,
      'contains', coalesce((select jsonb_agg(jsonb_build_object('key', p.allergen_key, 'kinds', to_jsonb(p.kinds)) order by a.sort_order)
                            from per p join public.allergens a on a.key = p.allergen_key
                            where p.top_item = l.id and p.status = 'contains'), '[]'::jsonb),
      'may_contain', coalesce((select jsonb_agg(jsonb_build_object('key', p.allergen_key, 'kinds', to_jsonb(p.kinds)) order by a.sort_order)
                               from per p join public.allergens a on a.key = p.allergen_key
                               where p.top_item = l.id and p.status = 'may_contain'), '[]'::jsonb)
    ) order by l.sort_order, l.created_at), '[]'::jsonb)
    into v_components
  from lines l;

  select coalesce(max(version_no), 0) + 1 into v_no from public.allergen_dish_versions where recipe_id = v.id;
  select private.person_name(p.preferred_name, p.full_name) into v_name
  from public.profiles p where p.id = (select auth.uid());

  insert into public.allergen_dish_versions
    (organisation_id, recipe_id, version_no, name, category, description, allergens, components,
     change_note, approved_by, approved_by_name)
  values (v.organisation_id, v.id, v_no, v.name, v.category, v.description, v_allergens, v_components,
          nullif(btrim(coalesce(p_note, '')), ''), (select auth.uid()), coalesce(v_name, ''))
  returning id into v_version;

  update public.allergen_recipes
    set approved_version_id = v_version, review_reason = null, review_subject = null, review_since = null
    where id = v.id;

  -- Tell everyone when approved information changes (first approvals show in
  -- the allergen list without a notification each).
  if v_no > 1 then
    for v_member in
      select m.user_id from public.memberships m
      where m.organisation_id = v.organisation_id and m.status = 'active'
    loop
      perform private.notify(v.organisation_id, v_member, 'allergen.updated',
        'Allergen information changed: ' || v.name,
        coalesce(nullif(btrim(coalesce(p_note, '')), ''), 'Please read the updated allergen information.'),
        '/allergens/dishes/' || v.id);
    end loop;
  end if;

  return v_no;
end;
$function$;
revoke all on function public.allergen_approve(uuid,text,text) from public, anon, authenticated;
grant execute on function public.allergen_approve(uuid,text,text) to authenticated, service_role;

CREATE OR REPLACE FUNCTION public.attendance_summary(p_location uuid, p_from date, p_to date, p_grace integer DEFAULT 5)
 RETURNS TABLE(membership_id uuid, full_name text, shifts integer, late_count integer, late_minutes integer, early_count integer, no_shows integer, recorded_absences integer)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_org uuid := private.require_time_manager(p_location);
begin
  if p_to < p_from or p_to - p_from > 92 then
    raise exception 'Choose a period of up to three months.' using errcode = 'P0001';
  end if;
  p_grace := least(greatest(coalesce(p_grace, 5), 0), 60);
  return query
  with s as (
    select sh.id, sh.membership_id, sh.starts_at, sh.ends_at,
      (select te.clock_in_at from public.time_entries te where te.shift_id = sh.id order by te.clock_in_at limit 1) as cin,
      (select te.clock_out_at from public.time_entries te where te.shift_id = sh.id order by te.clock_in_at desc limit 1) as cout,
      exists (select 1 from public.time_entries te where te.shift_id = sh.id) as clocked,
      exists (select 1 from public.leave_requests lr where lr.membership_id = sh.membership_id
              and lr.status = 'approved'
              and (sh.starts_at at time zone 'Europe/London')::date between lr.starts_on and lr.ends_on) as on_leave
    from public.shifts sh
    where sh.organisation_id = v_org and sh.location_id = p_location and sh.status = 'published'
      and sh.membership_id is not null and sh.ends_at < now()
      and (sh.starts_at at time zone 'Europe/London')::date between p_from and p_to
      and private.can_view_member(sh.membership_id, 'time.manage')
  ), agg as (
    select s.membership_id,
      count(*) filter (where not s.on_leave)::int as shifts,
      count(*) filter (where s.cin > s.starts_at + make_interval(mins => p_grace))::int as late_count,
      coalesce(sum(round(extract(epoch from (s.cin - s.starts_at)) / 60))
        filter (where s.cin > s.starts_at + make_interval(mins => p_grace)), 0)::int as late_minutes,
      count(*) filter (where s.cout is not null and s.cout < s.ends_at - make_interval(mins => p_grace))::int as early_count,
      count(*) filter (where not s.clocked and not s.on_leave)::int as no_shows
    from s group by s.membership_id
  )
  select agg.membership_id, private.person_name(p.preferred_name, p.full_name),
    agg.shifts, agg.late_count, agg.late_minutes, agg.early_count, agg.no_shows,
    (select count(*) from public.leave_requests lr join public.leave_types lt on lt.id = lr.leave_type_id
     where lr.membership_id = agg.membership_id and lr.status = 'approved' and lt.attendance_kind is not null
       and lr.starts_on <= p_to and lr.ends_on >= p_from)::int
  from agg
  join public.memberships m on m.id = agg.membership_id
  join public.profiles p on p.id = m.user_id
  order by agg.no_shows desc, agg.late_count desc, 2, 1;
end;
$function$;
revoke all on function public.attendance_summary(uuid,date,date,integer) from public, anon, authenticated;
grant execute on function public.attendance_summary(uuid,date,date,integer) to authenticated, service_role;

CREATE OR REPLACE FUNCTION public.delete_member(p_membership uuid, p_reason text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_user uuid := (select auth.uid());
  m public.memberships;
  v_name text;
  v_email text;
  v_role text;
  v_props text[];
  v_by text;
begin
  if v_user is null then
    raise exception 'Not signed in.' using errcode = '28000';
  end if;
  select * into m from public.memberships where id = p_membership for update;
  if not found or m.deleted_at is not null then
    raise exception 'Person not found.' using errcode = 'P0002';
  end if;
  if m.user_id = v_user then
    raise exception 'You cannot delete yourself.' using errcode = '42501';
  end if;
  if not private.has_permission(m.organisation_id, 'people.manage')
     or not private.holds_all_role_permissions(m.role_id)
     or not private.can_manage_member(m.id, 'people.manage') then
    raise exception 'You do not have permission to delete this person.' using errcode = '42501';
  end if;
  if p_reason is not null and char_length(p_reason) > 500 then
    raise exception 'Reason is too long.' using errcode = '22023';
  end if;

  select private.person_name(p.full_name, p.preferred_name),
         p.email::text
    into v_name, v_email
  from public.profiles p where p.id = m.user_id;
  select r.name into v_role from public.roles r where r.id = m.role_id;
  select coalesce(array_agg(distinct l.name order by l.name), '{}') into v_props
  from public.employee_assignments a join public.locations l on l.id = a.location_id
  where a.membership_id = m.id;
  select private.person_name(p.full_name, p.preferred_name) into v_by
  from public.profiles p where p.id = v_user;

  -- protect_last_owner (status change) still applies: the last owner cannot be deleted.
  update public.memberships set status = 'suspended', deleted_at = now() where id = m.id;

  insert into public.deleted_members
    (organisation_id, membership_id, user_id, full_name, email, role_name, properties,
     joined_at, deleted_by, deleted_by_name, reason, retain_until)
  values
    (m.organisation_id, m.id, m.user_id, coalesce(v_name, '—'), v_email, v_role, v_props,
     m.joined_at, v_user, v_by, nullif(btrim(p_reason), ''),
     ((now() at time zone 'Europe/London')::date + interval '10 years')::date);

  delete from public.notifications where organisation_id = m.organisation_id and recipient_id = m.user_id;
  -- Open invitations for the same email would let them straight back in.
  update public.invitations set revoked_at = now()
  where organisation_id = m.organisation_id and accepted_at is null and revoked_at is null
    and lower(email::text) = lower(coalesce(v_email, ''));
end;
$function$;
revoke all on function public.delete_member(uuid,text) from public, anon, authenticated;
grant execute on function public.delete_member(uuid,text) to authenticated, service_role;

CREATE OR REPLACE FUNCTION public.hk_assignees(p_org uuid, p_location_id uuid)
 RETURNS TABLE(membership_id uuid, user_id uuid, name text, on_shift boolean)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select m.id, m.user_id, private.person_name(p.preferred_name, p.full_name),
         exists (select 1 from public.shifts s
                 where s.organisation_id = p_org and s.location_id = p_location_id and s.membership_id = m.id
                   and s.status = 'published'
                   and (s.starts_at at time zone 'Europe/London')::date = private.org_today(p_org))
  from public.memberships m
  left join public.profiles p on p.id = m.user_id
  where m.organisation_id = p_org and m.status = 'active'
    and private.hk_can_any(p_org, p_location_id, null, array['housekeeping.inspect', 'housekeeping.manage'])
    and private.can_access_location(p_org, p_location_id)
    and m.user_id in (select x from private.members_with_permission(p_org, 'housekeeping.clean', p_location_id) x)
    and private.person_module_ok(p_org, m.user_id, 'housekeeping')
    and exists (select 1 from public.employee_assignments ea
                left join public.departments d on d.id = ea.department_id
                where ea.membership_id = m.id and ea.location_id = p_location_id
                  and (ea.department_id is null or (d.kind = 'housekeeping' and d.archived_at is null)))
  order by 3, 1;
$function$;
revoke all on function public.hk_assignees(uuid,uuid) from public, anon, authenticated;
grant execute on function public.hk_assignees(uuid,uuid) to authenticated, service_role;

CREATE OR REPLACE FUNCTION public.leave_request_history_export(p_org uuid, p_membership uuid)
 RETURNS TABLE(request_kind text, request_id uuid, leave_type text, starts_on date, ends_on date, weekday smallint, start_time time without time zone, end_time time without time zone, status text, note text, decision_note text, internal_note text, requested_at timestamp with time zone, event text, event_at timestamp with time zone, event_by text, event_note text, event_internal boolean)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
#variable_conflict use_column
declare
  v_rows integer;
begin
  if (select auth.uid()) is null
     or not private.has_permission(p_org, 'people.manage')
     or not exists (select 1 from public.memberships m where m.id = p_membership and m.organisation_id = p_org)
     or not private.can_manage_member(p_membership, 'people.manage')
     or p_membership = private.my_membership(p_org) then
    raise exception 'You cannot download this person''s requests.' using errcode = '42501';
  end if;

  return query
  with requests as (
    select 'leave'::text as kind, l.id, t.name as type_name, l.starts_on, l.ends_on, null::smallint as weekday,
           l.start_time, l.end_time, l.status, l.note, l.decision_note, l.internal_note, l.created_at
    from public.leave_requests l
    left join public.leave_types t on t.id = l.leave_type_id
    where l.organisation_id = p_org and l.membership_id = p_membership
    union all
    select 'unavailability', a.id, null, a.starts_on, a.ends_on, a.weekday,
           a.start_time, a.end_time, a.status, a.note, a.decision_note, a.internal_note, a.created_at
    from public.availability a
    where a.organisation_id = p_org and a.membership_id = p_membership
  )
  select r.kind, r.id, r.type_name, r.starts_on, r.ends_on, r.weekday, r.start_time, r.end_time,
         r.status, r.note, r.decision_note, r.internal_note, r.created_at,
         e.event, e.created_at,
         case when p.id is not null then private.person_name(p.preferred_name, p.full_name) end,
         e.note, e.internal
  from requests r
  left join public.leave_request_events e
    on e.request_id = r.id and e.request_kind = r.kind and e.organisation_id = p_org
  left join public.memberships am on am.id = e.actor_membership_id
  left join public.profiles p on p.id = am.user_id
  order by r.created_at, r.id, e.created_at nulls first, e.id;
  get diagnostics v_rows = row_count;

  insert into public.audit_logs (organisation_id, actor_id, action, entity_type, entity_id, changes)
  values (p_org, (select auth.uid()), 'event', 'export', p_membership,
          jsonb_build_object('kind', 'leave_history', 'membership_id', p_membership,
                             'format', 'csv', 'rows', v_rows));

end;
$function$;
revoke all on function public.leave_request_history_export(uuid,uuid) from public, anon, authenticated;
grant execute on function public.leave_request_history_export(uuid,uuid) to authenticated, service_role;

CREATE OR REPLACE FUNCTION public.ns_my_plan(p_org uuid)
 RETURNS TABLE(starts_on date, buddy_name text, day integer, due_on date, done boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
#variable_conflict use_column
declare
  v_mid uuid := private.my_membership(p_org);
  v_today date;
begin
  if v_mid is null or not private.module_enabled(p_org, 'staff') then
    return;
  end if;
  v_today := private.org_today(p_org);
  return query
  select m.starts_on,
         (select private.person_name(pr.preferred_name, pr.full_name)
          from public.ns_plans pl
          join public.memberships b on b.id = pl.buddy_membership_id and b.status = 'active'
          join public.profiles pr on pr.id = b.user_id
          where pl.membership_id = m.id),
         d.day, m.starts_on + d.day,
         exists (select 1 from public.ns_checkins c where c.membership_id = m.id and c.day = d.day)
  from public.memberships m
  cross join unnest(array[7, 30, 60, 90]) d(day)
  where m.id = v_mid and m.starts_on is not null
    and m.starts_on <= v_today and m.starts_on >= v_today - 90
  order by d.day;
end;
$function$;
revoke all on function public.ns_my_plan(uuid) from public, anon, authenticated;
grant execute on function public.ns_my_plan(uuid) to authenticated, service_role;

CREATE OR REPLACE FUNCTION public.overtime_summary(p_location uuid, p_from date, p_to date)
 RETURNS TABLE(membership_id uuid, full_name text, week_start date, worked_minutes integer, contracted_hours numeric)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_org uuid := private.require_time_manager(p_location);
begin
  if p_to < p_from or p_to - p_from > 92 then
    raise exception 'Choose a period of up to three months.' using errcode = 'P0001';
  end if;
  return query
  with e as (
    select te.membership_id,
      date_trunc('week', (te.clock_in_at at time zone 'Europe/London'))::date as wk,
      greatest(0, round(extract(epoch from (te.clock_out_at - te.clock_in_at)) / 60)::int
        - coalesce(te.break_minutes_override,
            (select coalesce(sum(round(extract(epoch from (tb.ended_at - tb.started_at)) / 60)), 0)::int
             from public.time_breaks tb where tb.entry_id = te.id and tb.ended_at is not null))) as mins
    from public.time_entries te
    where te.organisation_id = v_org and te.location_id = p_location and te.clock_out_at is not null
      and (te.clock_in_at at time zone 'Europe/London')::date between p_from and p_to
      and private.can_view_member(te.membership_id, 'time.manage')
  )
  select e.membership_id, private.person_name(p.preferred_name, p.full_name), e.wk,
    sum(e.mins)::int, rp.contracted_hours
  from e
  join public.memberships m on m.id = e.membership_id
  join public.profiles p on p.id = m.user_id
  left join public.rota_people rp on rp.membership_id = e.membership_id
  group by e.membership_id, p.preferred_name, p.full_name, e.wk, rp.contracted_hours
  order by 3, 2, 1;
end;
$function$;
revoke all on function public.overtime_summary(uuid,date,date) from public, anon, authenticated;
grant execute on function public.overtime_summary(uuid,date,date) to authenticated, service_role;

CREATE OR REPLACE FUNCTION public.pay_rate_changes(p_org uuid, p_from date, p_to date)
 RETURNS TABLE(membership_id uuid, full_name text, pay_type text, amount_pence integer, previous_pay_type text, previous_pence integer, effective_from date, recorded_at timestamp with time zone, note text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not private.hr_can(p_org, 'pay.manage') then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if p_to < p_from or p_to - p_from > 366 then
    raise exception 'Choose a period of up to a year.' using errcode = 'P0001';
  end if;
  perform private.hr_log(p_org, null, 'view_pay_list',
    jsonb_build_object('report', 'pay_rate_changes', 'from', p_from, 'to', p_to));
  return query
  select pr.membership_id, private.person_name(p.preferred_name, p.full_name), pr.pay_type, pr.amount_pence,
    prev.pay_type, prev.amount_pence, pr.effective_from, pr.created_at, pr.note
  from private.pay_rates pr
  join public.memberships m on m.id = pr.membership_id
  join public.profiles p on p.id = m.user_id
  left join lateral (
    select x.pay_type, x.amount_pence from private.pay_rates x
    where x.membership_id = pr.membership_id
      and (x.effective_from, x.created_at) < (pr.effective_from, pr.created_at)
    order by x.effective_from desc, x.created_at desc limit 1
  ) prev on true
  where pr.organisation_id = p_org
    and (pr.created_at at time zone 'Europe/London')::date between p_from and p_to
    and private.can_view_member(pr.membership_id, 'pay.manage')
  order by pr.created_at desc;
end;
$function$;
revoke all on function public.pay_rate_changes(uuid,date,date) from public, anon, authenticated;
grant execute on function public.pay_rate_changes(uuid,date,date) to authenticated, service_role;

CREATE OR REPLACE FUNCTION public.set_sick_return(p_id uuid, p_back_on date)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  r public.leave_requests;
  v_me uuid;
  v_mine boolean;
  v_manager boolean;
  v_today date;
  v_name text;
  v_user uuid;
begin
  select * into r from public.leave_requests where id = p_id;
  if r.id is null or not private.module_member(r.organisation_id, 'rota') then
    raise exception 'You cannot change this record.' using errcode = '42501';
  end if;
  v_me := private.my_membership(r.organisation_id);
  v_mine := r.membership_id = v_me;
  v_manager := not v_mine and coalesce(private.request_manager_ok(r.organisation_id, r.membership_id), false);
  if not v_mine and not v_manager then
    raise exception 'You cannot change this record.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.leave_types t where t.id = r.leave_type_id and t.system_key = 'sick')
     or r.status not in ('pending', 'approved') then
    raise exception 'Only an open sickness record takes a return date.' using errcode = 'P0001';
  end if;
  if p_back_on is null or p_back_on <= r.starts_on then
    raise exception 'The return date must be after the first day off.' using errcode = 'P0001';
  end if;
  v_today := private.org_today(r.organisation_id);
  if v_mine then
    -- "I'm back": once, while the end is open, and the last day off is not after today.
    if not r.sick_open or p_back_on - 1 > v_today then
      raise exception 'Your manager records any other change to this absence.' using errcode = '42501';
    end if;
  elsif p_back_on - r.starts_on > 61 then
    raise exception 'A record covers up to 61 days. Record a further absence for the days after that.'
      using errcode = 'P0001';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('leave_request:' || r.membership_id::text, 0));
  if private.leave_overlaps(r.organisation_id, r.membership_id, r.starts_on, p_back_on - 1, null, null, r.id) then
    raise exception 'That overlaps other leave; ask a manager to change it.' using errcode = 'P0001';
  end if;
  perform set_config('fbhub.sick_return', 'on', true);
  update public.leave_requests set ends_on = p_back_on - 1, sick_open = false where id = r.id;
  perform set_config('fbhub.sick_return', '', true);
  insert into public.leave_request_events (organisation_id, membership_id, request_kind, request_id, event,
                                           actor_membership_id, note)
  values (r.organisation_id, r.membership_id, 'leave', r.id, 'dates_changed', v_me,
          format('Back on %s', to_char(p_back_on, 'DD/MM/YYYY')));
  if v_mine then
    select private.person_name(p.preferred_name, p.full_name) into v_name
    from public.memberships m join public.profiles p on p.id = m.user_id where m.id = r.membership_id;
    perform private.leave_request_tell_managers(r.organisation_id, r.membership_id, 'leave.updated',
      format('%s is back on %s', coalesce(v_name, 'A team member'), to_char(p_back_on, 'DD/MM/YYYY')),
      '', '/approvals/requests');
  else
    select user_id into v_user from public.memberships where id = r.membership_id;
    perform private.notify(r.organisation_id, v_user, 'leave.updated',
      format('Return date recorded: %s', to_char(p_back_on, 'DD/MM/YYYY')), '', '/requests');
  end if;
end;
$function$;
revoke all on function public.set_sick_return(uuid,date) from public, anon, authenticated;
grant execute on function public.set_sick_return(uuid,date) to authenticated, service_role;

CREATE OR REPLACE FUNCTION public.sop_acknowledgement_status(p_version_id uuid)
 RETURNS TABLE(user_id uuid, full_name text, email text, acknowledged_at timestamp with time zone)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select m.user_id, private.person_name(p.preferred_name, p.full_name), null::text, a.acknowledged_at
  from public.sop_versions v
  join public.memberships m on m.organisation_id = v.organisation_id and m.status = 'active'
  left join public.profiles p on p.id = m.user_id
  left join public.sop_acknowledgements a on a.version_id = v.id and a.user_id = m.user_id
  where v.id = p_version_id
    and (private.has_permission(v.organisation_id, 'sops.edit') or private.has_permission(v.organisation_id, 'sops.approve'))
    and private.sop_ack_required(v.id, m.user_id)
  order by a.acknowledged_at nulls first, p.full_name, m.user_id;
$function$;
revoke all on function public.sop_acknowledgement_status(uuid) from public, anon, authenticated;
grant execute on function public.sop_acknowledgement_status(uuid) to authenticated, service_role;

CREATE OR REPLACE FUNCTION public.team_leavers(p_org uuid, p_from date, p_to date)
 RETURNS TABLE(left_at timestamp with time zone, full_name text, joined_at timestamp with time zone)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not (private.module_member(p_org, 'staff')
          and private.has_permission(p_org, 'staff.view')
          and private.has_permission(p_org, 'locations.access_all')) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if p_to < p_from or p_to - p_from > 366 then
    raise exception 'Choose a period of up to a year.' using errcode = 'P0001';
  end if;
  return query
  select al.occurred_at,
    case when p.id is null then 'Former team member' else private.person_name(p.preferred_name, p.full_name) end,
    nullif(al.changes ->> 'joined_at', '')::timestamptz
  from public.audit_logs al
  left join public.profiles p on p.id = private.try_uuid(al.changes ->> 'user_id')
  where al.organisation_id = p_org and al.entity_type = 'memberships' and al.action = 'delete'
    and (al.occurred_at at time zone 'Europe/London')::date between p_from and p_to
  order by al.occurred_at desc;
end;
$function$;
revoke all on function public.team_leavers(uuid,date,date) from public, anon, authenticated;
grant execute on function public.team_leavers(uuid,date,date) to authenticated, service_role;
