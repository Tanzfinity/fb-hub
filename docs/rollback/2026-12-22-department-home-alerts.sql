-- ROLLBACK ORDER for the department home work of 22/12/2026. Put the previous version of the app back
-- first, then run only as far down this list as needed, always from the top:
--   0. 2026-12-22-action-centre-one-part-at-a-time.sql (only if that migration is live)
--   1. 2026-12-22-department-home-audits-food-safety.sql
--   2. 2026-12-22-department-home-rota-templates.sql
--   3. 2026-12-22-department-home-security-fixes.sql
--   4. 2026-12-22-department-home-alerts.sql
--   5. 2026-12-22-department-home-checklists.sql
--   6. 2026-12-22-spa-diary-board.sql
--   7. 2026-12-22-department-home-other-limits.sql
--   8. 2026-12-22-department-home-action-centre.sql
--   9. 2026-12-22-department-home-events-housekeeping.sql
--  10. 2026-12-22-department-home-rota-privacy.sql
--  11. 2026-12-22-department-home-spa.sql
-- This file is number 4.
--
-- Taventra Hub · Roll back of:
--   20261223210000_alerts_match_limits.sql
--   20261223210010_demo_stocktake_sign_off.sql
-- Puts back the earlier definitions exactly and drops what it added; no data is touched. Run it before
-- 2026-12-22-department-home-checklists.sql, -other-limits.sql and -action-centre.sql: they put back
-- older definitions of the same functions. Run it in one transaction, and only when no later
-- migration changes these functions. With the limits of 20261222235030 still in place, the demo stops
-- building after this: roll that back too (-other-limits.sql).

begin;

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
$function$

;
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
$function$

;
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
begin
  for v_user in select u from private.members_with_permission(p_org, p_perm, p_loc) u loop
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
$function$

;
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
  from public.locations l
  cross join lateral public.rc_costing(p_org, l.id) c
  where l.organisation_id = p_org and l.archived_at is null
    and exists (select 1 from public.rc_prices p where p.organisation_id = p_org and p.location_id = l.id)
    and private.can_access_location(p_org, l.id)
    and c.below_target;
end;
$function$

;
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
    select p.kind, p.location_id from private.my_uncovered_places(p_org) p where p.kind = 'maintenance_urgent'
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
     and (not exists (select 1 from mine) or exists (select 1 from places p where p.kind = 'supplier_review_due'))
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
$function$

;

drop function private.checklist_readings_of(uuid, uuid[]);
drop function private.person_work_locations(uuid, uuid, text);
drop function private.action_kind_area(text);

-- The demo's bar count, signed off by the Brasserie Manager again.
CREATE OR REPLACE FUNCTION private.demo_stock(p_org uuid, p_a uuid, p_b uuid, p_users jsonb, p_today date)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_login uuid := (p_users ->> 'login')::uuid;
  v_gm uuid := coalesce(p_users ->> 'gm', p_users ->> 'login')::uuid;
  v_bmgr uuid := coalesce(p_users ->> 'bmgr', p_users ->> 'login')::uuid;
  v_chef uuid := coalesce(p_users ->> 'chef', p_users ->> 'login')::uuid;
  v_bsup uuid := coalesce(p_users ->> 'bsup', p_users ->> 'login')::uuid;
  v_fresh uuid; v_fish uuid; v_drinks uuid; v_clean uuid; v_dairy uuid;
  v_item jsonb;
  v_ids jsonb := '{}'::jsonb;
  v_take uuid;
  r record;
  -- [key, property (a/b), name, category, unit, area, supplier key, code, cost pence, par, reorder, opening]
  c_items constant jsonb := $j$[
    ["a_beef", "a", "Beef rump (dry-aged)", "food", "kg", "Walk-in fridge", "fresh", "BR-28", 2450, 12, 5, 9.4],
    ["a_salmon", "a", "Salmon fillet", "food", "kg", "Walk-in fridge", "fish", "SF-1", 1890, 8, 3, 2.2],
    ["a_cream", "a", "Double cream", "food", "litre", "Walk-in fridge", "dairy", "DC-2L", 420, 12, 4, 9],
    ["a_butter", "a", "Unsalted butter", "food", "kg", "Walk-in fridge", "dairy", "UB-250", 880, 6, 2, 4.5],
    ["a_eggs", "a", "Free-range eggs (tray of 30)", "food", "each", "Dry store", "dairy", "EG-30", 690, 8, 3, 6],
    ["a_flour", "a", "Plain flour", "food", "kg", "Dry store", "fresh", "PF-16", 95, 32, 10, 24],
    ["a_potato", "a", "Maris Piper potatoes", "food", "kg", "Veg store", "fresh", "MP-25", 78, 50, 20, 14],
    ["a_shallot", "a", "Banana shallots", "food", "kg", "Veg store", "fresh", "BS-5", 310, 6, 2, 3.5],
    ["a_house_red", "a", "House red (Merlot)", "alcohol", "bottle", "Cellar", "drinks", "HR-75", 640, 36, 12, 30],
    ["a_prosecco", "a", "Prosecco DOC", "alcohol", "bottle", "Cellar", "drinks", "PR-75", 780, 24, 8, 7],
    ["a_tonic", "a", "Premium tonic (200ml)", "soft_drinks", "case", "Bar store", "drinks", "TN-24", 1650, 6, 2, 3],
    ["a_blue_roll", "a", "Blue roll", "cleaning", "pack", "Chemical store", "clean", "BL-6", 1150, 4, 1, 0],
    ["a_sanitiser", "a", "Food-safe sanitiser (5 litres)", "cleaning", "each", "Chemical store", "clean", "SN-5", 1495, 4, 1, 3],
    ["b_chicken", "b", "Chicken thighs (boneless)", "food", "kg", "Kitchen fridge", "fresh", "CT-5", 690, 15, 6, 11],
    ["b_burger", "b", "Burger patties (6oz)", "food", "each", "Freezer", "fresh", "BP-6", 145, 120, 40, 96],
    ["b_brioche", "b", "Brioche buns", "food", "each", "Dry store", "fresh", "BB-12", 38, 120, 40, 35],
    ["b_fries", "b", "Skin-on fries (2.5kg)", "food", "pack", "Freezer", "fresh", "FR-25", 520, 16, 6, 12],
    ["b_lager", "b", "Draught lager (50 litre keg)", "alcohol", "each", "Cellar", "drinks", "LG-50", 11800, 6, 2, 4],
    ["b_gin", "b", "London dry gin (70cl)", "alcohol", "bottle", "Back bar", "drinks", "GN-70", 1680, 6, 2, 5],
    ["b_cola", "b", "Cola (330ml)", "soft_drinks", "case", "Bar store", "drinks", "CL-24", 1290, 8, 3, 6],
    ["b_takeaway", "b", "Takeaway boxes (medium)", "packaging", "box", "Dry store", "clean", "TB-M", 2850, 4, 1, 1],
    ["b_degreaser", "b", "Kitchen degreaser (5 litres)", "cleaning", "each", "Chemical store", "clean", "DG-5", 1375, 3, 1, 2]
  ]$j$::jsonb;
begin
  if v_login is null then
    return;
  end if;
  insert into public.organisation_modules (organisation_id, module_key)
  values (p_org, 'stock') on conflict do nothing;

  -- Suppliers and items (as the owner).
  perform set_config('request.jwt.claims', json_build_object('sub', v_login, 'role', 'authenticated')::text, true);
  v_fresh := public.st_save_supplier(p_org, null, 'Fenland Fresh Foods', 'Priya Shah', '01632 960 118',
    'orders@fenlandfresh.example', 'OAK-2210', 'Order by 2pm for next-day delivery, Monday to Saturday', null);
  v_fish := public.st_save_supplier(p_org, null, 'Harbourside Fish', 'Tom Ellery', '01632 960 442',
    null, 'OAKM01', 'Order by 11am. Delivers Tuesday, Thursday and Saturday', 'Ask for the day-boat list on Mondays.');
  v_dairy := public.st_save_supplier(p_org, null, 'Meadow Dairy', null, '01632 960 905',
    'hello@meadowdairy.example', null, 'Delivers daily before 8am', null);
  v_drinks := public.st_save_supplier(p_org, null, 'Northgate Drinks', 'Lewis Grant', '01632 960 377',
    'trade@northgatedrinks.example', 'NG-48817', 'Order by Wednesday for Friday delivery', null);
  v_clean := public.st_save_supplier(p_org, null, 'CleanLine Supplies', null, '01632 960 610',
    'sales@cleanline.example', 'CL-0193', 'Fortnightly, Mondays', null);

  for v_item in select value from jsonb_array_elements(c_items) loop
    v_ids := v_ids || jsonb_build_object(v_item ->> 0, public.st_save_item(
      p_org, null, case v_item ->> 1 when 'a' then p_a else p_b end,
      v_item ->> 2, v_item ->> 3, v_item ->> 4, v_item ->> 5,
      case v_item ->> 6 when 'fresh' then v_fresh when 'fish' then v_fish when 'dairy' then v_dairy
                        when 'drinks' then v_drinks else v_clean end,
      v_item ->> 7, (v_item ->> 8)::integer, (v_item ->> 9)::numeric, (v_item ->> 10)::numeric,
      (v_item ->> 11)::numeric));
  end loop;

  -- Deliveries over the past week (managers book them in, with costs).
  perform set_config('request.jwt.claims', json_build_object('sub', v_gm, 'role', 'authenticated')::text, true);
  perform public.st_book_delivery(p_org, p_a, v_fresh, 'INV-58841', jsonb_build_array(
      jsonb_build_object('item_id', v_ids ->> 'a_beef', 'quantity', 4),
      jsonb_build_object('item_id', v_ids ->> 'a_potato', 'quantity', 25),
      jsonb_build_object('item_id', v_ids ->> 'a_flour', 'quantity', 16)),
    gen_random_uuid(), now() - interval '5 days');
  perform public.st_book_delivery(p_org, p_a, v_dairy, 'DN-2231', jsonb_build_array(
      jsonb_build_object('item_id', v_ids ->> 'a_cream', 'quantity', 6),
      jsonb_build_object('item_id', v_ids ->> 'a_butter', 'quantity', 2, 'unit_cost_pence', 920)),
    gen_random_uuid(), now() - interval '2 days');
  perform set_config('request.jwt.claims', json_build_object('sub', v_bmgr, 'role', 'authenticated')::text, true);
  perform public.st_book_delivery(p_org, p_b, v_drinks, 'NG-771204', jsonb_build_array(
      jsonb_build_object('item_id', v_ids ->> 'b_lager', 'quantity', 2),
      jsonb_build_object('item_id', v_ids ->> 'b_cola', 'quantity', 4),
      jsonb_build_object('item_id', v_ids ->> 'b_gin', 'quantity', 3)),
    gen_random_uuid(), now() - interval '4 days');
  perform public.st_book_delivery(p_org, p_b, v_fresh, 'INV-58902', jsonb_build_array(
      jsonb_build_object('item_id', v_ids ->> 'b_burger', 'quantity', 48),
      jsonb_build_object('item_id', v_ids ->> 'b_chicken', 'quantity', 5)),
    gen_random_uuid(), now() - interval '1 day');

  -- Waste recorded by the teams.
  perform set_config('request.jwt.claims', json_build_object('sub', v_chef, 'role', 'authenticated')::text, true);
  perform public.st_record_waste(p_org, (v_ids ->> 'a_salmon')::uuid, 0.8, 'out_of_date', null, gen_random_uuid(), now() - interval '4 days');
  perform public.st_record_waste(p_org, (v_ids ->> 'a_cream')::uuid, 2, 'spoiled', 'Fridge door left ajar overnight', gen_random_uuid(), now() - interval '3 days');
  perform public.st_record_waste(p_org, (v_ids ->> 'a_potato')::uuid, 4, 'over_production', null, gen_random_uuid(), now() - interval '1 day');
  perform public.st_record_waste(p_org, (v_ids ->> 'a_eggs')::uuid, 1, 'damaged', null, gen_random_uuid(), now() - interval '6 hours');
  perform set_config('request.jwt.claims', json_build_object('sub', v_bsup, 'role', 'authenticated')::text, true);
  perform public.st_record_waste(p_org, (v_ids ->> 'b_brioche')::uuid, 12, 'out_of_date', null, gen_random_uuid(), now() - interval '3 days');
  perform public.st_record_waste(p_org, (v_ids ->> 'b_fries')::uuid, 1, 'over_production', null, gen_random_uuid(), now() - interval '2 days');
  perform public.st_record_waste(p_org, (v_ids ->> 'b_gin')::uuid, 1, 'damaged', 'Bottle dropped during the Friday rush', gen_random_uuid(), now() - interval '1 day');
  perform public.st_record_waste(p_org, (v_ids ->> 'b_burger')::uuid, 6, 'returned', null, gen_random_uuid(), now() - interval '5 hours');

  -- A bar stocktake at the Brasserie: counted by the supervisor, signed off by the manager.
  v_take := public.st_start_stocktake(p_org, p_b, 'alcohol', gen_random_uuid());
  for r in select * from (values ('b_lager', 5::numeric), ('b_gin', 6::numeric)) as x(k, q) loop
    perform public.st_record_count(p_org, v_take, (v_ids ->> r.k)::uuid, r.q, gen_random_uuid(), now() - interval '20 hours');
  end loop;
  perform public.st_submit_stocktake(p_org, v_take, 'Gin count includes the open bottle on the back bar.');
  perform set_config('request.jwt.claims', json_build_object('sub', v_bmgr, 'role', 'authenticated')::text, true);
  perform public.st_approve_stocktake(p_org, v_take, 'Lager is one keg under. Checked the cellar log: no returns booked.');

  -- A dry-store and fridge count at the House, waiting for sign-off.
  perform set_config('request.jwt.claims', json_build_object('sub', v_chef, 'role', 'authenticated')::text, true);
  v_take := public.st_start_stocktake(p_org, p_a, 'food', gen_random_uuid());
  for r in select * from (values ('a_beef', 12.6::numeric), ('a_salmon', 1.2::numeric), ('a_cream', 12::numeric),
                                 ('a_butter', 6::numeric), ('a_eggs', 5::numeric), ('a_flour', 39::numeric),
                                 ('a_potato', 33::numeric)) as x(k, q) loop
    perform public.st_record_count(p_org, v_take, (v_ids ->> r.k)::uuid, r.q, gen_random_uuid(), now() - interval '3 hours');
  end loop;
  perform public.st_submit_stocktake(p_org, v_take, 'Shallots not counted: delivery still being put away.');
end;
$function$;

commit;
