-- Taventra Hub · Alerts match access: an Action Centre item, a notification or a search result about
-- repairs, stock, refusals or licences goes only to people whose work it is (20261222235000-235060),
-- and always reaches someone (22/12/2026, docs/superpowers/plans/2026-12-22-department-home.md, task 10).
--
-- What was wrong, found by supabase/tests/department_alerts_match_test.sql:
--  * someone who runs one whole property and works in a department of another could not open the
--    Action Centre at all once a dish was priced there: private.rc_attention() asked for its costs
--    and was refused;
--  * people with the permission but outside the department, whom the Action Centre does not treat as
--    a department's manager, were still listed and told about repairs, stock and licences they
--    are refused;
--  * a management department was told of a licence for the whole business, which it cannot open;
--  * at a property with neither a kitchen nor a bar, its managers run the stock but were not told;
--  * a reading out of range in a department's checklist was notified to that department, but the action
--    it raises was in the Action Centre of the kitchen, front of house and bar only.
-- Who reads the refusals log is wider (bar and restaurant) than who is told of one to review (bar):
-- unchanged.
--
-- Previous definitions: private.action_kind_departments, private.action_items_scoped in
-- 20261223200010; private.members_to_tell in 20261222230020; public.search_workspace in
-- 20261222230030; private.rc_attention in 20261218210100.
-- Rollback: docs/rollback/2026-12-22-department-home-alerts.sql.

-- 1. The same rule as private.rls_*_locations() (20261222235000), asked about any person: for
-- notifications, which are sent by triggers and jobs. The test compares the two for every person.
create function private.person_work_locations(p_org uuid, p_person uuid, p_area text)
returns setof uuid
language plpgsql stable security definer set search_path = '' as $$
declare
  v_member uuid; v_role uuid; v_all boolean; v_every_department boolean;
  v_kinds text[] := case p_area when 'stock' then array['kitchen', 'bar'] when 'maintenance' then array['maintenance']
    when 'refusals' then array['bar', 'foh'] when 'licences' then array['management'] else '{}' end;
  -- Where the property has no department of these kinds, everyone assigned there does the work.
  v_absent boolean := p_area in ('stock', 'maintenance');
begin
  select m.id, m.role_id into v_member, v_role
  from public.memberships m join public.organisations o on o.id = m.organisation_id
  where m.organisation_id = p_org and m.user_id = p_person and m.status = 'active'
    and o.archived_at is null and o.suspended_at is null;
  if v_member is null then return; end if;
  select coalesce(bool_or(rp.permission_key = 'locations.access_all'), false), count(*) > 0 into v_all, v_every_department
  from public.role_permissions rp
  where rp.role_id = v_role and rp.permission_key in ('locations.access_all', 'departments.access_all');
  if v_all then
    return query select l.id from public.locations l where l.organisation_id = p_org;
    return;
  end if;
  return query
  select distinct ea.location_id
  from public.employee_assignments ea
  left join public.departments d on d.id = ea.department_id
  where ea.membership_id = v_member and ea.location_id is not null
    and (ea.department_id is null or v_every_department
         or (d.kind = any (v_kinds) and d.archived_at is null)
         or (v_absent and not exists (
               select 1 from public.departments x
               where x.organisation_id = p_org and x.archived_at is null and x.kind = any (v_kinds)
                 and (x.location_id is null or x.location_id = ea.location_id))));
end;
$$;
revoke all on function private.person_work_locations(uuid, uuid, text) from public, anon, authenticated;

-- Which of those areas an Action Centre kind belongs to; null: no such limit.
create function private.action_kind_area(p_kind text)
returns text
language sql immutable set search_path = '' as $$
  select case
    when p_kind in ('maintenance_urgent', 'maintenance_overdue', 'service_due', 'warranty_expiring') then 'maintenance'
    when p_kind in ('stock_low', 'stocktake_approval', 'stocktake_open', 'dish_gp_below_target') then 'stock'
    when p_kind = 'refusal_review' then 'refusals'
    when p_kind = 'reg_licence_due' then 'licences'
  end;
$$;
revoke all on function private.action_kind_area(text) from public, anon;
grant execute on function private.action_kind_area(text) to authenticated;

-- 2. Stock and dishes reach a small property's managers when it has neither a kitchen nor a bar
-- (a kitchen, for dishes); part 3 leaves out anyone the rules refuse.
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
    -- Food safety records: wherever food and drink are served; a reading out of range in a
    -- department's checklist is also for that department ('check')
    ('corrective_action',            array['kitchen', 'foh', 'bar', 'fallback', 'check']),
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
$$;

-- 3. The Action Centre leaves out work the person would be refused. The properties are looked up only
-- when an item of the kind is there, and never for people with access to every property.
-- Open actions raised by readings in the checklists of the given departments, under the rule of
-- private.checklists_elsewhere(): an archived department, or one that no longer fits the checklist's
-- property, counts as none. Ids only, for a member of the business; the Action Centre still leaves
-- out properties they cannot open.
create function private.checklist_readings_of(p_org uuid, p_departments uuid[])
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
  select ca.id from public.corrective_actions ca
  join public.checklist_responses cr on cr.id = ca.source_id
  join public.checklist_runs r on r.id = cr.run_id
  join public.checklist_templates ct on ct.id = r.template_id
  join public.departments d on d.id = ct.department_id and d.archived_at is null
    and (d.location_id is null or d.location_id = ct.location_id)
  where ca.organisation_id = p_org and ca.status = 'open' and ca.source_type = 'checklist'
    and ct.department_id = any (p_departments);
end;
$$;
revoke all on function private.checklist_readings_of(uuid, uuid[]) from public, anon;
grant execute on function private.checklist_readings_of(uuid, uuid[]) to authenticated;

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
  v_readings uuid[];  -- open actions from readings in their departments' checklists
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
          when 'corrective_action' then i.ref_id = any (v_readings)
          when 'stocktake_open' then exists (
            select 1 from public.st_stocktakes s
            where s.id = i.ref_id and s.started_by = (select auth.uid()))
          when 'spa_consent_missing' then v_mid = (select a.therapist_id from public.spa_appointments a where a.id = i.ref_id)
          when 'spa_consult_undecided' then v_mid = (select a.therapist_id from public.spa_appointments a where a.id = i.ref_id)
          when 'spa_clash' then v_mid = (select a.therapist_id from public.spa_appointments a where a.id = i.ref_id)
          else false
        end)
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
$$;

-- 4. Notifications: the same rule for the person who would be told. A licence for the whole business
-- is for people who run a whole property.
CREATE OR REPLACE FUNCTION private.members_to_tell(p_org uuid, p_perm text, p_loc uuid, p_item_kind text)
 RETURNS SETOF uuid
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_user uuid;
  v_departments text[] := coalesce(
    (select k.departments from private.action_kind_departments() k where k.kind = p_item_kind), '{}');
  v_scoped boolean;
  v_deals boolean;
  v_closed boolean;
  v_places uuid[];
  v_area text := private.action_kind_area(p_item_kind);
begin
  for v_user in select u from private.members_with_permission(p_org, p_perm, p_loc) u loop
    continue when v_area is not null and not exists (
      select 1 from private.person_work_locations(p_org, v_user, case when p_loc is null and v_area = 'licences' then 'whole_property' else v_area end) w
      where p_loc is null or w = p_loc);
    select count(*) > 0,
           coalesce(bool_or(s.kind = any (v_departments) and (p_loc is null or s.location_id = p_loc)), false),
           coalesce(bool_or(s.kind = 'none'), false), array_agg(distinct s.location_id)
      into v_scoped, v_deals, v_closed, v_places
    from private.person_department_scope(p_org, v_user) s;
    if v_scoped and not v_deals and not v_closed and 'fallback' = any (v_departments) then
      v_deals := exists (select 1 from private.uncovered_places(p_org, v_places) p
                         where p.kind = p_item_kind and (p_loc is null or p.location_id = p_loc));
    end if;
    if not v_scoped or v_deals then
      return next v_user;
    end if;
  end loop;
end;
$function$;

-- 5. Dishes below their target: only at the properties whose costs the person may see.
CREATE OR REPLACE FUNCTION private.rc_attention(p_org uuid)
 RETURNS TABLE(recipe_id uuid, name text, location_id uuid, location_name text, gp_pct numeric, target_gp_pct numeric)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
 SET jit TO 'off'
AS $function$
#variable_conflict use_column
begin
  if p_org is null or not private.rc_can(p_org, null) then
    return;
  end if;
  return query
  select c.recipe_id, c.name, l.id, l.name, c.gp_pct, c.target_gp_pct
  from (
    -- Materialised, so that costs are asked for only where they are allowed.
    select x.id, x.name from public.locations x
    where x.organisation_id = p_org and x.archived_at is null
      and x.id in (select k.location_id from private.rls_stock_locations() k)
      and exists (select 1 from public.rc_prices p where p.organisation_id = p_org and p.location_id = x.id)
      and private.can_access_location(p_org, x.id)
    offset 0
  ) l
  cross join lateral public.rc_costing(p_org, l.id) c
  where c.below_target;
end;
$function$;

-- 6. Search: stock and its suppliers at a property with neither a kitchen nor a bar.
CREATE OR REPLACE FUNCTION public.search_workspace(p_org uuid, p_q text)
 RETURNS TABLE(kind text, id uuid, title text, detail text)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  with q as (
    select '%' || replace(replace(replace(left(btrim(coalesce(p_q, '')), 80), '\', '\\'), '%', '\%'), '_', '\_') || '%' as term
    where char_length(btrim(coalesce(p_q, ''))) >= 2
  ),
  -- The person's departments when their home is a department; no rows for everyone else.
  mine as materialized (select s.location_id, s.kind from private.my_department_scope(p_org) s),
  -- Where their departments deal with each kind of record (the Action Centre's list).
  places as materialized (
    select k.kind, mine.location_id
    from private.action_kind_departments() k join mine on mine.kind = any (k.departments)
    where k.kind in ('maintenance_urgent', 'stock_low', 'supplier_review_due', 'reg_licence_due')
    union all
    select p.kind, p.location_id from private.my_uncovered_places(p_org) p where p.kind in ('maintenance_urgent', 'stock_low')
  )
  (select 'tasks', t.id, t.title, t.status from public.tasks t, q
   where t.organisation_id = p_org and private.module_member(p_org, 'tasks') and t.title ilike q.term
   order by t.title limit 6)
  union all
  (select 'procedures', s.id, s.title, null from public.sop_documents s, q
   where s.organisation_id = p_org and s.archived_at is null and private.module_member(p_org, 'sop_library')
     and s.title ilike q.term
   order by s.title limit 6)
  union all
  (select 'checklists', c.id, c.name, null from public.checklist_templates c, q
   where c.organisation_id = p_org and c.archived_at is null and private.module_member(p_org, 'daily_operations')
     and c.name ilike q.term
   order by c.name limit 6)
  union all
  (select 'events', e.id, e.title, e.status from public.ev_events e, q
   where e.organisation_id = p_org and private.module_member(p_org, 'events') and e.title ilike q.term
   order by e.starts_at desc, e.id limit 6)
  union all
  (select 'maintenance', j.id, j.title, j.status from public.mt_jobs j, q
   where j.organisation_id = p_org and private.module_member(p_org, 'maintenance') and j.title ilike q.term
     and (not exists (select 1 from mine) or j.reported_by = (select auth.uid()) or j.assigned_to = (select auth.uid())
          or j.location_id in (select p.location_id from places p where p.kind = 'maintenance_urgent'))
   order by j.title limit 6)
  union all
  (select 'issues', i.id, i.title, i.status from public.incident_reports i, q
   where i.organisation_id = p_org and private.module_member(p_org, 'incidents') and i.title ilike q.term
   order by i.title limit 6)
  union all
  (select 'stock_items', s.id, s.name, null from public.st_items s, q
   where s.organisation_id = p_org and s.archived_at is null and private.module_member(p_org, 'stock')
     and s.name ilike q.term
     and (not exists (select 1 from mine)
          or s.location_id in (select p.location_id from places p where p.kind = 'stock_low'))
   order by s.name limit 6)
  union all
  (select 'suppliers', s.id, s.name, null from public.suppliers s, q
   where s.organisation_id = p_org and s.archived_at is null
     and (private.module_member(p_org, 'stock') or private.module_member(p_org, 'food_safety'))
     and s.name ilike q.term
     and (not exists (select 1 from mine) or exists (select 1 from places p where p.kind in ('supplier_review_due', 'stock_low')))
   order by s.name limit 6)
  union all
  (select 'audits', a.id, a.name, null from public.au_templates a, q
   where a.organisation_id = p_org and a.archived_at is null and private.module_member(p_org, 'audits')
     and a.name ilike q.term
   order by a.name limit 6)
  union all
  (select 'treatments', s.id, s.name, null from public.spa_treatments s, q
   where s.organisation_id = p_org and s.archived_at is null and private.module_member(p_org, 'spa')
     and s.name ilike q.term
   order by s.name limit 6)
  union all
  (select 'rooms', r.id, r.number, null from public.hk_rooms r, q
   where r.organisation_id = p_org and r.archived_at is null and private.module_member(p_org, 'housekeeping')
     and r.number ilike q.term
   order by r.number limit 6)
  union all
  (select 'licences', l.id, l.type, l.reference from public.reg_licences l, q
   where l.organisation_id = p_org and private.module_member(p_org, 'regulatory_intelligence')
     and (l.reference ilike q.term or l.type ilike q.term)
     and (not exists (select 1 from mine) or l.holder_membership_id = (select private.my_membership(p_org))
          or exists (select 1 from places p where p.kind = 'reg_licence_due'
                     and (l.location_id is null or p.location_id = l.location_id)))
   order by l.type, l.id limit 6)
$function$;
