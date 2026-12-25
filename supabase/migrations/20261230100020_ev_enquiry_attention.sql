-- Taventra Hub · Events online enquiries 3/5: an enquiry nobody has answered after 24 hours (event_enquiry_waiting).
-- Plan: docs/superpowers/plans/2026-12-25-events-enquiries.md. Tests: supabase/tests/events_enquiries_test.sql (Q11).
-- Both functions are patched in place from the versions in 20261229100010 (checked by md5), with only the new kind added.
-- The title is the enquiry's reference: nothing about the visitor appears in the Action Centre.
-- The link names the property, because the list can show items from every property.
do $mig$
declare
  d text;
  block constant text := $blk$  -- Online enquiries nobody has answered after 24 hours (managers).
  if (v_all or 'event_enquiry_waiting' = any (p_kinds)) and v_m_events and v_p_events_manage then
    return query
    select 'event_enquiry_waiting',
           case when q.created_at < now() - interval '72 hours' then 2 else 3 end,
           q.ref, l.name, q.created_at + interval '24 hours', '/events/enquiries?at=' || q.location_id, q.id, q.location_id
    from public.ev_enquiries q
    join public.locations l on l.id = q.location_id
    where q.organisation_id = p_organisation_id and v_m_events and v_p_events_manage
      and q.status = 'new' and q.created_at <= now() - interval '24 hours';
  end if;

$blk$;
begin
  if (select md5(prosrc) from pg_proc where oid = 'private.action_items_for(uuid,text[])'::regprocedure) <> '82379bb79583c1eb0c750607f1bc6ee3'
     or (select md5(prosrc) from pg_proc where oid = 'private.action_kind_departments()'::regprocedure) <> 'aa246b6892e06363f9021433d1cec6f5' then
    raise exception 'The Action Centre functions are not the expected versions; nothing changed.';
  end if;
  d := pg_get_functiondef('private.action_items_for(uuid,text[])'::regprocedure);
  d := replace(d, $q$'event_hold_due', 'event_sheet_unissued'$q$, $q$'event_hold_due', 'event_enquiry_waiting', 'event_sheet_unissued'$q$);
  d := replace(d, '  -- Confirmed events in the next 7 days with no issued function sheet', block || '  -- Confirmed events in the next 7 days with no issued function sheet');
  execute d;
  d := pg_get_functiondef('private.action_kind_departments()'::regprocedure);
  d := replace(d, $q$    ('event_hold_due',               array['events']),$q$, $q$    ('event_hold_due',               array['events']),
    ('event_enquiry_waiting',        array['events']),$q$);
  execute d;
  if (select md5(prosrc) from pg_proc where oid = 'private.action_items_for(uuid,text[])'::regprocedure) <> '2ee4f9a5c6afd0310099485bf5ab2dcb'
     or (select md5(prosrc) from pg_proc where oid = 'private.action_kind_departments()'::regprocedure) <> '250ba7394d2737ad9db6d3d206735f50' then
    raise exception 'The patched functions are not the tested versions; nothing changed.';
  end if;
end
$mig$;
