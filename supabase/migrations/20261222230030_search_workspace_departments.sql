-- Taventra Hub · Search: department managers find their departments' records.
--
-- Search returned every repair, stock item, supplier and licence at the property to people whose home
-- is a department. For them it now follows the Action Centre's list
-- (private.action_kind_departments(), 20261222230010): repairs for maintenance (or
-- for everyone at a property with no maintenance department), stock and suppliers for
-- kitchen and bar, licences for management; plus repairs they reported or were given and licences
-- they hold. Everyone else gets the same results as before.
-- Spa treatments, events and rooms are limited by their tables' own rules, not here.
--
-- Previous definition: 20261217110000_search_workspace.sql.
-- Roll back: docs/rollback/2026-12-22-department-home-action-centre.sql.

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
$function$;
