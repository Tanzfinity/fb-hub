-- Taventra Hub · Action Centre: people whose home is a department see their departments' work.
--
-- Department managers saw every item at their property (repairs, stock, spa, licences, events ...),
-- whichever department it belonged to. Now, for them only:
--   * something given or addressed to them personally always shows;
--   * a record tagged with a department shows only when the department is one of theirs;
--   * an item that carries no department shows when its kind belongs to a kind of department they
--     are in at that property (private.action_kind_departments(), one readable list);
--   * a kind missing from the list is hidden from them (and fails department_action_centre_test).
-- Everyone else (owners, general and duty managers, anyone covering a whole property or every
-- department, and staff) gets exactly the rows they got before.
--
-- The filter wraps private.action_items_for(), which is unchanged. It sits in one place,
-- private.action_items_scoped(), used by public.action_items() (and so set_action_item) and
-- private.action_centre_for() (and so public.action_centre(), the escalation sweep and the AI
-- tools). The person's departments are read once per call, and only the kinds they can be shown
-- are asked for, so the other parts of the list are not run at all.
--
-- Previous definitions: public.action_items in 20261209100600_report_action_plan_settings.sql,
-- private.action_centre_for in 20261207032226_speed_action_centre.sql.
-- Roll back: docs/rollback/2026-12-22-department-home-action-centre.sql.

-- 1. The departments of a person whose home is a department; no rows for anyone else.
-- Same rule as private.workspace_level() = 'department', less anyone who sees every property or
-- every department, or who is assigned to a whole property. One row per place and kind, plus:
--   'spa'       the department chosen in the spa settings (never recognised by its name);
--   'rooms'     a department that hotel rooms are tagged with, whatever its kind;
--   'therapist' the person gives treatments (no place: only their own appointments count).
create or replace function private.person_department_scope(p_org uuid, p_person uuid)
returns table (location_id uuid, department_id uuid, kind text)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_member uuid;
  v_role uuid;
  v_keys text[];
begin
  select m.id, m.role_id into v_member, v_role
  from public.memberships m
  join public.organisations o on o.id = m.organisation_id and o.archived_at is null
  where m.organisation_id = p_org and m.user_id = p_person and m.status = 'active';
  if v_member is null then
    return;
  end if;
  v_keys := array(select rp.permission_key from public.role_permissions rp where rp.role_id = v_role);
  if v_keys && array['locations.access_all', 'departments.access_all']::text[]
     or not 'reports.view' = any (v_keys)
     or not v_keys && (private.workspace_management_permissions() || private.workspace_supervisor_permissions())
     or exists (select 1 from public.employee_assignments ea
                where ea.membership_id = v_member and ea.department_id is null) then
    return;
  end if;
  return query
  with mine as materialized (
    select ea.location_id, d.id, d.kind
    from public.employee_assignments ea
    join public.departments d on d.id = ea.department_id and d.archived_at is null
    where ea.membership_id = v_member
      and (d.location_id is null
           or exists (select 1 from public.employee_assignments x
                      where x.membership_id = v_member and x.location_id = d.location_id))
  )
  select mine.location_id, mine.id, mine.kind from mine
  union all
  select s.location_id, s.department_id, 'spa'
  from public.spa_settings s
  where s.organisation_id = p_org and s.department_id in (select mine.id from mine)
  union all
  select mine.location_id, mine.id, 'rooms' from mine
  where exists (select 1 from public.hk_rooms r where r.department_id = mine.id)
  union all
  select null::uuid, null::uuid, 'therapist'
  where exists (select 1 from mine)
    and exists (select 1 from public.spa_therapist_treatments tt where tt.membership_id = v_member);
end;
$$;
revoke all on function private.person_department_scope(uuid, uuid) from public, anon, authenticated;

create or replace function private.my_department_scope(p_org uuid)
returns table (location_id uuid, department_id uuid, kind text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  return query select * from private.person_department_scope(p_org, (select auth.uid()));
end;
$$;
revoke all on function private.my_department_scope(uuid) from public, anon;
grant execute on function private.my_department_scope(uuid) to authenticated;

-- 2. Which kinds of department each Action Centre item belongs to. Add a line for every new kind.
-- Department kinds: kitchen, foh, bar, housekeeping, events, maintenance, management, reception,
-- other. Markers:
--   mine      the item is only ever listed for the person it is addressed to;
--   team      it follows who the person manages (leave, timesheets, certificates ...);
--   tagged    the table's own rules limit a tagged record to its department; with no department
--             it is for the whole property;
--   everyone  it belongs to the whole business and a permission decides who deals with it;
--   check     the record is looked up: one of their departments, no department, or theirs;
--   spa, rooms, therapist   see private.person_department_scope().
create or replace function private.action_kind_departments()
returns table (kind text, departments text[])
language sql
immutable
set search_path = ''
as $$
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
    -- The whole business; the approver is chosen by permission
    ('sop_review',                   array['everyone']),
    ('allergen_review',              array['everyone']),
    ('allergen_unapproved',          array['everyone']),
    -- Checklists and food safety records: wherever food and drink are served
    ('checklist_countersign',        array['kitchen', 'foh', 'bar']),
    ('checklist_overdue',            array['kitchen', 'foh', 'bar']),
    ('corrective_action',            array['kitchen', 'foh', 'bar']),
    ('cleaning_missed',              array['kitchen', 'foh', 'bar']),
    ('temperature_missing',          array['kitchen', 'foh', 'bar']),
    ('haccp_no_plan',                array['kitchen']),
    ('haccp_review_due',             array['kitchen']),
    ('haccp_change_recorded',        array['kitchen']),
    ('supplier_review_due',          array['kitchen', 'bar']),
    ('supplier_document_expiring',   array['kitchen', 'bar']),
    ('delivery_unapproved_supplier', array['kitchen', 'bar']),
    -- Kitchen, bar and stock
    ('prep_open',                    array['kitchen']),
    ('dish_gp_below_target',         array['kitchen']),
    ('refusal_review',               array['bar']),
    ('stock_low',                    array['kitchen', 'bar']),
    ('stocktake_approval',           array['kitchen', 'bar']),
    ('stocktake_open',               array['kitchen', 'bar', 'check']),
    -- Maintenance
    ('maintenance_urgent',           array['maintenance']),
    ('maintenance_overdue',          array['maintenance']),
    ('service_due',                  array['maintenance']),
    ('warranty_expiring',            array['maintenance']),
    -- Events
    ('event_numbers_due',            array['events']),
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
    -- Compliance for the whole property
    ('audit_approval',               array['management']),
    ('audit_action_overdue',         array['management']),
    ('audit_due',                    array['management']),
    ('reg_assessment',               array['management']),
    ('reg_licence_due',              array['management']),
    ('mlaw_drill_due',               array['management'])
  ) x(kind, departments);
$$;
revoke all on function private.action_kind_departments() from public, anon;
grant execute on function private.action_kind_departments() to authenticated;

-- 3. The Action Centre's items for the caller, limited to their departments where that applies.
create or replace function private.action_items_scoped(p_org uuid, p_kinds text[])
returns table (kind text, severity integer, title text, detail text, due_at timestamptz,
               link text, ref_id uuid, location_id uuid)
language plpgsql
stable
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_departments uuid[];
  v_areas text[];   -- the kinds of department the person is in
  v_places text[];  -- the same with the property: '<location> <kind>'
  v_given text[];   -- items given to the person in the Action Centre: '<kind> <ref>'
  v_ask text[];
  v_mid uuid;
begin
  select array_agg(distinct s.department_id), array_agg(distinct s.kind),
         array_agg(distinct s.location_id || ' ' || s.kind)
    into v_departments, v_areas, v_places
  from private.my_department_scope(p_org) s;

  -- Not a department's manager: everything, as before.
  if v_areas is null then
    return query select * from private.action_items_for(p_org, p_kinds);
    return;
  end if;

  v_given := array(select st.kind || ' ' || st.ref_id from public.action_item_states st
                   where st.organisation_id = p_org and st.owner_id = (select auth.uid()));
  -- Ask only for kinds that can be shown to them; a kind with no line in the list is never asked for.
  v_ask := array(
    select k.kind from private.action_kind_departments() k
    where (k.departments && (v_areas || array['mine', 'team', 'tagged', 'everyone', 'check'])
           or k.kind in (select split_part(g, ' ', 1) from unnest(v_given) g))
      and (p_kinds is null or k.kind = any (p_kinds)));
  if 'therapist' = any (v_areas) then
    v_mid := private.my_membership(p_org);
  end if;

  return query
  select i.*
  from private.action_items_for(p_org, v_ask) i
  join private.action_kind_departments() k on k.kind = i.kind
  where k.departments && array['mine', 'team', 'tagged', 'everyone']
     or (i.kind || ' ' || i.ref_id) = any (v_given)
     -- The kind belongs to one of their departments, at the item's property (or the whole business).
     or (i.location_id is null and k.departments && array_remove(v_areas, 'therapist'))
     or exists (select 1 from unnest(k.departments) d where i.location_id || ' ' || d = any (v_places))
     or case i.kind
          when 'task_overdue' then exists (
            select 1 from public.tasks t
            where t.id = i.ref_id
              and (t.department_id is null or t.department_id = any (v_departments)
                   or private.is_task_assignee(t.assignee_id, t.assigned_role_id)))
          when 'incident_open' then exists (
            select 1 from public.incident_reports r
            where r.id = i.ref_id
              and (r.department_id is null or r.department_id = any (v_departments)
                   or r.assigned_to = (select auth.uid())))
          when 'stocktake_open' then exists (
            select 1 from public.st_stocktakes s
            where s.id = i.ref_id and s.started_by = (select auth.uid()))
          when 'spa_consent_missing' then v_mid = (select a.therapist_id from public.spa_appointments a where a.id = i.ref_id)
          when 'spa_consult_undecided' then v_mid = (select a.therapist_id from public.spa_appointments a where a.id = i.ref_id)
          when 'spa_clash' then v_mid = (select a.therapist_id from public.spa_appointments a where a.id = i.ref_id)
          else false
        end
  order by 2, 5 nulls last;
end;
$$;
revoke all on function private.action_items_scoped(uuid, text[]) from public, anon;
grant execute on function private.action_items_scoped(uuid, text[]) to authenticated;

-- 4. The two readers of the list go through the filter. Only the name of the function they read changes.
CREATE OR REPLACE FUNCTION public.action_items(p_organisation_id uuid)
 RETURNS TABLE(kind text, severity integer, title text, detail text, due_at timestamp with time zone, link text, ref_id uuid, location_id uuid)
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
 SET jit TO 'off'
 SET plan_cache_mode TO 'force_generic_plan'
AS $function$
begin
  return query select * from private.action_items_scoped(p_organisation_id, null);
end;
$function$;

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
         st.owner_id, coalesce(p.preferred_name, p.full_name, p.email),
         case when st.snoozed_until > now() then st.snoozed_until end,
         case when st.snoozed_until > now() then st.snooze_note end
  from private.action_items_scoped(p_org, p_kinds) i
  cross join cfg
  left join public.action_item_states st
    on st.organisation_id = p_org and st.kind = i.kind and st.ref_id = i.ref_id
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

