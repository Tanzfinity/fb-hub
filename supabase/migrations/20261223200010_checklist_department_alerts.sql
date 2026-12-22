-- Taventra Hub · Checklists with a department alert that department's managers only.
--
-- For people whose home is a department (private.person_department_scope()):
--   * an overdue checklist or one waiting for a countersignature shows when its template names one of
--     their departments, names none, or the item was given to them;
--   * an out-of-range reading in a checklist that names a department is notified to that department;
--     with none, it follows the kinds of department that deal with food safety, as before.
-- An archived department, or one that no longer fits the checklist's property, counts as none, so
-- an alert is never lost. Everyone else (owners, general and duty managers, whole-property people
-- and staff) sees and is told exactly what they were. Notifications already sent are not touched.
--
-- Previous definitions: action_kind_departments and action_items_scoped in
-- 20261222230010_action_centre_departments.sql, checklist_response_after_insert in
-- 20261222230020_department_notifications.sql.
-- Roll back: docs/rollback/2026-12-22-department-home-checklists.sql.

-- 1. Checklists are looked up ('check'), no longer for every department ('tagged').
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
    ('checklist_countersign',        array['check']),
    ('checklist_overdue',            array['check']),
    -- The whole business; the approver is chosen by permission
    ('sop_review',                   array['everyone']),
    ('allergen_review',              array['everyone']),
    ('allergen_unapproved',          array['everyone']),
    -- Food safety records: wherever food and drink are served
    ('corrective_action',            array['kitchen', 'foh', 'bar', 'fallback']),
    ('cleaning_missed',              array['kitchen', 'foh', 'bar', 'fallback']),
    ('temperature_missing',          array['kitchen', 'foh', 'bar', 'fallback']),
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
    ('maintenance_urgent',           array['maintenance', 'fallback']),
    ('maintenance_overdue',          array['maintenance', 'fallback']),
    ('service_due',                  array['maintenance', 'fallback']),
    ('warranty_expiring',            array['maintenance', 'fallback']),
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

-- 2. The filter, with the two checklist kinds.
-- Checklist templates of departments other than the given ones. An archived department, or one that
-- no longer fits the checklist's property, counts as none, so the alert goes to everyone there.
-- Ids only, for a member of the business; it reads past row level security because this runs at
-- every opening of the Action Centre and the policies' helpers took longer than the query.
create function private.checklists_elsewhere(p_org uuid, p_departments uuid[])
returns setof uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.is_org_member(p_org) then
    return;
  end if;
  return query
  select ct.id from public.checklist_templates ct
  join public.departments d on d.id = ct.department_id and d.archived_at is null
    and (d.location_id is null or d.location_id = ct.location_id)
  where ct.organisation_id = p_org and ct.department_id <> all (p_departments);
end;
$$;
revoke all on function private.checklists_elsewhere(uuid, uuid[]) from public, anon;
grant execute on function private.checklists_elsewhere(uuid, uuid[]) to authenticated;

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
  v_uncovered text[]; -- safety kinds nobody deals with at one of their properties: '<kind> <location>'
  v_shared text[] := array['mine', 'team', 'tagged', 'everyone'];
  v_closed boolean;   -- no working department: only what is theirs
  v_ask text[];
  v_mid uuid;
  v_elsewhere uuid[]; -- checklist templates of other departments
  v_today date;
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

  v_closed := 'none' = any (v_areas);
  if v_closed then
    v_shared := array_remove(v_shared, 'tagged');
  else
    v_uncovered := array(select p.kind || ' ' || p.location_id from private.my_uncovered_places(p_org) p);
  end if;
  v_given := array(select st.kind || ' ' || st.ref_id from public.action_item_states st
                   where st.organisation_id = p_org and st.owner_id = (select auth.uid()));
  -- Ask only for kinds that can be shown to them; a kind with no line in the list is never asked for.
  v_ask := array(
    select k.kind from private.action_kind_departments() k
    where (k.departments && (v_areas || v_shared || 'check'::text)
           or k.kind in (select split_part(g, ' ', 1) from unnest(v_given || v_uncovered) g))
      and (p_kinds is null or k.kind = any (p_kinds)));
  if 'therapist' = any (v_areas) then
    v_mid := private.my_membership(p_org);
  end if;

  -- Checklists of a department that is not theirs.
  if v_ask && array['checklist_countersign', 'checklist_overdue'] then
    v_today := private.org_today(p_org);
    v_elsewhere := array(select private.checklists_elsewhere(p_org, v_departments));
  end if;

  return query
  select i.*
  from private.action_items_for(p_org, v_ask) i
  join private.action_kind_departments() k on k.kind = i.kind
  where k.departments && v_shared
     or (i.kind || ' ' || i.ref_id) = any (v_given)
     -- The kind belongs to one of their departments, at the item's property (or the whole business).
     or (i.location_id is null and k.departments && array_remove(v_areas, 'therapist'))
     or exists (select 1 from unnest(k.departments) d where i.location_id || ' ' || d = any (v_places))
     or (i.kind || ' ' || i.location_id) = any (v_uncovered)
     or (i.location_id is null and exists (select 1 from unnest(v_uncovered) p where split_part(p, ' ', 1) = i.kind))
     or case i.kind
          when 'task_overdue' then exists (
            select 1 from public.tasks t
            where t.id = i.ref_id
              and ((t.department_id is null and not v_closed) or t.department_id = any (v_departments)
                   or private.is_task_assignee(t.assignee_id, t.assigned_role_id)))
          when 'incident_open' then exists (
            select 1 from public.incident_reports r
            where r.id = i.ref_id
              and ((r.department_id is null and not v_closed) or r.department_id = any (v_departments)
                   or r.assigned_to = (select auth.uid())))
          when 'checklist_countersign' then not v_closed and not exists (
            select 1 from public.checklist_runs cr
            where cr.id = i.ref_id and cr.template_id = any (v_elsewhere))
          -- An overdue checklist has no record yet: its reference is made from the template, property and day.
          when 'checklist_overdue' then not v_closed and not exists (
            select 1 from unnest(v_elsewhere) e(template_id)
            where i.ref_id = md5('checklist_overdue:' || e.template_id || ':' || i.location_id || ':' || v_today)::uuid)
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

-- 3. Who is told about an out-of-range reading in a checklist.
create function private.members_to_tell_checklist(p_org uuid, p_template uuid, p_loc uuid)
returns setof uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_department uuid;
begin
  select d.id into v_department
  from public.checklist_templates ct
  join public.departments d on d.id = ct.department_id and d.archived_at is null
    and (d.location_id is null or d.location_id = ct.location_id)
  where ct.id = p_template and ct.organisation_id = p_org;
  if v_department is null then
    return query select * from private.members_to_tell(p_org, 'actions.resolve', p_loc, 'corrective_action');
    return;
  end if;
  return query
  select u from private.members_with_permission(p_org, 'actions.resolve', p_loc) u
  where not exists (select 1 from private.person_department_scope(p_org, u))
     or exists (select 1 from private.person_department_scope(p_org, u) s where s.department_id = v_department);
end;
$$;
revoke all on function private.members_to_tell_checklist(uuid, uuid, uuid) from public, anon, authenticated;

CREATE OR REPLACE FUNCTION private.checklist_response_after_insert()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_item public.checklist_items;
  v_run public.checklist_runs;
  v_template_name text;
  v_title text;
  v_action uuid;
  v_user uuid;
begin
  if not new.is_out_of_range then
    return new;
  end if;
  select * into v_item from public.checklist_items where id = new.item_id;
  select * into v_run from public.checklist_runs where id = new.run_id;
  select name into v_template_name from public.checklist_templates where id = v_run.template_id;

  v_title := left(format('%s: %s%s (safe range %s to %s%s)', v_item.label, new.value_number,
    coalesce(v_item.unit, ''), coalesce(v_item.min_value::text, '…'), coalesce(v_item.max_value::text, '…'),
    coalesce(v_item.unit, '')), 200);

  insert into public.corrective_actions (organisation_id, location_id, source_type, source_id, title, details, created_by)
  values (new.organisation_id, v_run.location_id, 'checklist', new.id, v_title,
          left(format('Recorded during "%s". %s', v_template_name, coalesce(new.comment, '')), 2000), new.responded_by)
  returning id into v_action;

  for v_user in select * from private.members_to_tell_checklist(new.organisation_id, v_run.template_id, v_run.location_id) loop
    perform private.notify(new.organisation_id, v_user, 'corrective_action.created',
      'Out-of-range reading', v_title, '/actions');
  end loop;
  return new;
end;
$function$;
