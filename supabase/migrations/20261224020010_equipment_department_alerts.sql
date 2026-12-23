-- Alerts about equipment that belongs to a department (20261224020000) go to that department and to the
-- people who see the whole property: the notification, the Action Centre item and the department cards.
-- With no department nothing changes. Who may read or record temperatures does not change either.
-- The app that is live when this runs calls none of the changed functions by their arguments.

-- Whose equipment, when that counts: the department is current, is at the equipment's property (or covers
-- every property), and somebody in it there can deal with an alert. Otherwise there is no row and everyone
-- is told, so an alert is never lost with an archived or empty department. can_check: somebody of these may
-- also record a reading, without which nobody in the department is shown a missing one.
create function private.fs_equipment_homes(p_org uuid)
returns table (equipment_id uuid, location_id uuid, department_id uuid, department_kind text, can_check boolean, in_use boolean)
language sql
stable security definer
set search_path = ''
as $$
  select e.id, e.location_id, d.id, d.kind, who.can_check, e.archived_at is null
  from public.fs_equipment e
  join public.departments d on d.id = e.department_id and d.organisation_id = e.organisation_id
    and d.archived_at is null and (d.location_id is null or d.location_id = e.location_id)
  cross join lateral (
    select count(*) > 0 as anyone, coalesce(bool_or(exists (
      select 1 from public.role_permissions rc
      where rc.role_id = m.role_id and rc.permission_key = 'food_safety.record')), false) as can_check
    from public.employee_assignments ea
    join public.memberships m on m.id = ea.membership_id and m.status = 'active'
    join public.role_permissions rp on rp.role_id = m.role_id and rp.permission_key = 'actions.resolve'
    where ea.department_id = d.id and ea.location_id = e.location_id) who
  where e.organisation_id = p_org and who.anyone
$$;
revoke all on function private.fs_equipment_homes(uuid) from public, anon, authenticated;

-- The same for the app's department pages, limited to the equipment the person may already read.
create function public.fs_equipment_departments(p_organisation_id uuid)
returns table (equipment_id uuid, department_id uuid, department_kind text, in_use boolean)
language sql
stable security definer
set search_path = ''
as $$
  select h.equipment_id, h.department_id, h.department_kind, h.in_use
  from private.fs_equipment_homes(p_organisation_id) h
  where p_organisation_id in (select private.rls_module_orgs('food_safety'))
    and (p_organisation_id in (select private.rls_permission_orgs('locations.access_all'))
         or (p_organisation_id, h.location_id) in (
           select a.organisation_id, a.location_id from private.rls_assigned_locations() a))
$$;
revoke all on function public.fs_equipment_departments(uuid) from public, anon;
grant execute on function public.fs_equipment_departments(uuid) to authenticated;

-- Who is told about a reading out of range.
create function private.members_to_tell_equipment(p_org uuid, p_equipment uuid, p_loc uuid)
returns setof uuid
language plpgsql
stable security definer
set search_path = ''
as $$
declare
  v_department uuid;
begin
  if p_equipment is not null then
    select h.department_id into v_department
    from private.fs_equipment_homes(p_org) h where h.equipment_id = p_equipment;
  end if;
  if v_department is null then
    return query select * from private.members_to_tell(p_org, 'actions.resolve', p_loc, 'corrective_action');
    return;
  end if;
  return query
  select u from private.members_with_permission(p_org, 'actions.resolve', p_loc) u
  where not exists (select 1 from private.person_department_scope(p_org, u))
     or exists (select 1 from private.person_department_scope(p_org, u) s
                where s.department_id = v_department and s.location_id = p_loc);
end;
$$;
revoke all on function private.members_to_tell_equipment(uuid, uuid, uuid) from public, anon, authenticated;

-- For the caller, whose home is a department: the Action Centre items about equipment that has one, and
-- whether it is theirs. References are made as private.action_items_for() makes them.
create function private.equipment_alerts(p_org uuid)
returns table (ref_id uuid, theirs boolean)
language plpgsql
stable security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_today date;
begin
  if not private.is_org_member(p_org) or not exists (
    select 1 from public.fs_equipment e where e.organisation_id = p_org and e.department_id is not null) then
    return;
  end if;
  v_today := private.org_today(p_org);
  return query
  with homes as materialized (
    select h.equipment_id, h.can_check, exists (
      select 1 from private.my_department_scope(p_org) s
      where s.department_id = h.department_id and s.location_id = h.location_id) as theirs
    from private.fs_equipment_homes(p_org) h
  )
  select md5('temperature_missing:' || h.equipment_id || ':' || v_today)::uuid, h.theirs from homes h where h.can_check
  union all
  select ca.id, h.theirs
  from public.corrective_actions ca
  join public.fs_temperature_logs l on l.id = ca.source_id and l.organisation_id = p_org
  join homes h on h.equipment_id = l.equipment_id
  where ca.organisation_id = p_org and ca.status = 'open' and ca.source_type = 'temperature';
end;
$$;
revoke all on function private.equipment_alerts(uuid) from public, anon;
grant execute on function private.equipment_alerts(uuid) to authenticated;

-- A new last argument, the equipment. Callers that leave it out (deliveries) work as before.
drop function private.fs_open_action(uuid, uuid, text, uuid, text, text);
CREATE OR REPLACE FUNCTION private.fs_open_action(p_org uuid, p_location uuid, p_source text, p_source_id uuid, p_title text, p_details text, p_equipment uuid DEFAULT NULL::uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_action uuid;
  v_user uuid;
begin
  insert into public.corrective_actions (organisation_id, location_id, source_type, source_id, title, details, created_by)
  values (p_org, p_location, p_source, p_source_id, left(p_title, 200), left(p_details, 2000), (select auth.uid()))
  returning id into v_action;
  for v_user in select * from private.members_to_tell_equipment(p_org, p_equipment, p_location) loop
    perform private.notify(p_org, v_user, 'corrective_action.created', left(p_title, 200),
      left(coalesce(p_details, ''), 2000), '/actions');
  end loop;
  return v_action;
end;
$function$;
revoke all on function private.fs_open_action(uuid, uuid, text, uuid, text, text, uuid) from public, anon, authenticated;

-- As 20261203120921, passing the equipment on.
CREATE OR REPLACE FUNCTION private.fs_temperature_before_insert()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  e public.fs_equipment;
  v_range text;
begin
  select * into e from public.fs_equipment
  where id = new.equipment_id and organisation_id = new.organisation_id;
  if e.id is null or e.archived_at is not null then
    raise exception 'That equipment is not in use.' using errcode = 'P0001';
  end if;
  new.location_id := e.location_id;
  new.min_c := e.min_c;
  new.max_c := e.max_c;
  new.in_range := (e.min_c is null or new.reading_c >= e.min_c) and (e.max_c is null or new.reading_c <= e.max_c);
  new.recorded_by := (select auth.uid());
  new.recorded_at := private.fs_device_time(new.recorded_at);
  new.corrective_action_id := null;
  new.note := nullif(btrim(new.note), '');
  new.action_taken := nullif(btrim(new.action_taken), '');
  if not new.in_range then
    v_range := case
      when e.min_c is not null and e.max_c is not null then format('%s°C to %s°C', e.min_c, e.max_c)
      when e.max_c is not null then format('%s°C or below', e.max_c)
      else format('%s°C or above', e.min_c) end;
    new.corrective_action_id := private.fs_open_action(new.organisation_id, e.location_id, 'temperature', new.id,
      format('%s: %s°C (limit %s)', e.name, new.reading_c, v_range),
      concat_ws(' ', 'Equipment temperature outside its limits.',
                case when new.action_taken is not null then 'Action taken: ' || new.action_taken end,
                new.note),
      e.id);
  end if;
  return new;
end;
$function$;

-- As 20261223210000, with 'check' on temperature_missing.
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
$function$;

-- As 20261223210000, with the equipment of a department.
CREATE OR REPLACE FUNCTION private.action_items_scoped(p_org uuid, p_kinds text[])
 RETURNS TABLE(kind text, severity integer, title text, detail text, due_at timestamp with time zone, link text, ref_id uuid, location_id uuid)
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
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
  v_readings uuid[];  -- open actions from readings in their departments' checklists
  v_equipment_mine uuid[];             -- alerts about their departments' equipment
  v_equipment_elsewhere uuid[] := '{}'; -- alerts about another department's equipment
begin
  select array_agg(distinct s.department_id), array_agg(distinct s.kind),
         array_agg(distinct s.location_id || ' ' || s.kind)
    into v_departments, v_areas, v_places
  from private.my_department_scope(p_org) s;

  -- Not a department's manager: everything they may open.
  if v_areas is null then
    if p_org in (select private.rls_permission_orgs('locations.access_all')) then
      return query select * from private.action_items_for(p_org, p_kinds);
      return;
    end if;
    v_given := array(select st.kind || ' ' || st.ref_id from public.action_item_states st
                     where st.organisation_id = p_org and st.owner_id = (select auth.uid()));
    return query
    select i.* from private.action_items_for(p_org, p_kinds) i
    where private.action_kind_area(i.kind) is null
      or case private.action_kind_area(i.kind)
           -- A repair given to them opens for everyone, so it stays; so does a stocktake they started.
           when 'maintenance' then i.location_id in (select w.location_id from private.rls_maintenance_locations() w)
             or (i.kind || ' ' || i.ref_id) = any (v_given)
           when 'stock' then i.location_id in (select w.location_id from private.rls_stock_locations() w)
             or (i.kind = 'stocktake_open' and exists (
                   select 1 from public.st_stocktakes s where s.id = i.ref_id and s.started_by = (select auth.uid())))
           when 'refusals' then i.location_id in (select w.location_id from private.rls_refusal_locations() w)
           -- Licences: the table's own rules already show only those the person may open.
           else true
         end
    order by 2, 5 nulls last;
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

  -- Readings out of range in the checklists of their departments.
  if v_departments is not null and 'corrective_action' = any (v_ask) then
    v_readings := array(select private.checklist_readings_of(p_org, v_departments));
  end if;

  -- Temperatures of equipment that belongs to a department.
  if v_ask && array['corrective_action', 'temperature_missing'] then
    select coalesce(array_agg(a.ref_id) filter (where a.theirs), '{}'),
           coalesce(array_agg(a.ref_id) filter (where not a.theirs), '{}')
      into v_equipment_mine, v_equipment_elsewhere
    from private.equipment_alerts(p_org) a;
  end if;

  return query
  select i.*
  from private.action_items_for(p_org, v_ask) i
  join private.action_kind_departments() k on k.kind = i.kind
  where (k.departments && v_shared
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
          when 'corrective_action' then i.ref_id = any (v_readings) or i.ref_id = any (v_equipment_mine)
          when 'temperature_missing' then i.ref_id = any (v_equipment_mine)
          when 'stocktake_open' then exists (
            select 1 from public.st_stocktakes s
            where s.id = i.ref_id and s.started_by = (select auth.uid()))
          when 'spa_consent_missing' then v_mid = (select a.therapist_id from public.spa_appointments a where a.id = i.ref_id)
          when 'spa_consult_undecided' then v_mid = (select a.therapist_id from public.spa_appointments a where a.id = i.ref_id)
          when 'spa_clash' then v_mid = (select a.therapist_id from public.spa_appointments a where a.id = i.ref_id)
          else false
        end)
    -- Another department's equipment, unless the item was given to them.
    and (i.ref_id <> all (v_equipment_elsewhere) or (i.kind || ' ' || i.ref_id) = any (v_given))
    and (private.action_kind_area(i.kind) is null
      or case private.action_kind_area(i.kind)
           -- A repair given to them opens for everyone, so it stays; so does a stocktake they started.
           when 'maintenance' then i.location_id in (select w.location_id from private.rls_maintenance_locations() w)
             or (i.kind || ' ' || i.ref_id) = any (v_given)
           when 'stock' then i.location_id in (select w.location_id from private.rls_stock_locations() w)
             or (i.kind = 'stocktake_open' and exists (
                   select 1 from public.st_stocktakes s where s.id = i.ref_id and s.started_by = (select auth.uid())))
           when 'refusals' then i.location_id in (select w.location_id from private.rls_refusal_locations() w)
           -- Licences: the table's own rules already show only those the person may open.
           else true
         end)
  order by 2, 5 nulls last;
end;
$function$;
