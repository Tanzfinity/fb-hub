-- Taventra Hub · one search for records (Phase A2, owner approved 17/12/2026).
--
-- public.search_workspace(p_org, p_q) returns (kind, id, title, detail) for records whose title or
-- name contains the search text: tasks, procedures, checklist templates, events, maintenance jobs,
-- issues, stock items, suppliers, audit templates, spa treatments, housekeeping rooms and licences.
--  * SECURITY INVOKER: every row comes through the caller's own RLS, so a person finds only what
--    they can already open. Each source is also skipped unless its module is on for the caller.
--  * The text is trimmed, cut to 80 characters and needs at least two; \ % _ are escaped, so they
--    match themselves. At most six rows per kind, ordered by title.
--  * Never searched: people's HR or pay details, spa guests, appointments or consultations, and
--    lost property owner details. People are still found by the page from the team list.

create or replace function public.search_workspace(p_org uuid, p_q text)
returns table (kind text, id uuid, title text, detail text)
language sql
stable
security invoker
set search_path = ''
as $$
  with q as (
    select '%' || replace(replace(replace(left(btrim(coalesce(p_q, '')), 80), '\', '\\'), '%', '\%'), '_', '\_') || '%' as term
    where char_length(btrim(coalesce(p_q, ''))) >= 2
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
   order by j.title limit 6)
  union all
  (select 'issues', i.id, i.title, i.status from public.incident_reports i, q
   where i.organisation_id = p_org and private.module_member(p_org, 'incidents') and i.title ilike q.term
   order by i.title limit 6)
  union all
  (select 'stock_items', s.id, s.name, null from public.st_items s, q
   where s.organisation_id = p_org and s.archived_at is null and private.module_member(p_org, 'stock')
     and s.name ilike q.term
   order by s.name limit 6)
  union all
  (select 'suppliers', s.id, s.name, null from public.suppliers s, q
   where s.organisation_id = p_org and s.archived_at is null
     and (private.module_member(p_org, 'stock') or private.module_member(p_org, 'food_safety'))
     and s.name ilike q.term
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
   order by l.type, l.id limit 6)
$$;

revoke all on function public.search_workspace(uuid, text) from public, anon;
grant execute on function public.search_workspace(uuid, text) to authenticated;
