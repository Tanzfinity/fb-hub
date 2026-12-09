-- Leave requests v3 (owner decision 09/12/2026): managers' internal notes are included when a
-- person asks for a copy of their data (subject access request).
-- public.leave_request_history_export(org, membership) returns one person's whole leave and
-- unavailability request history, one line per history event (a request with no history gets
-- one line), with the request's current status, notes, the manager's internal note and the
-- internal history notes. It is for answering a subject access request, so:
-- * only people.manage holders who can manage that person (private.can_manage_member), never
--   for their own membership (the managers' notes about them stay with other managers);
-- * every call is written to audit_logs in the same transaction, as the other downloads are
--   (action 'event', entity_type 'export', kind 'leave_history', the person, the row count;
--   never the contents), so no history leaves without a trace;
-- * it works whether or not the Rota module is switched on (the data is the person's either way).

create or replace function public.leave_request_history_export(p_org uuid, p_membership uuid)
returns table (
  request_kind text,
  request_id uuid,
  leave_type text,
  starts_on date,
  ends_on date,
  weekday smallint,
  start_time time,
  end_time time,
  status text,
  note text,
  decision_note text,
  internal_note text,
  requested_at timestamptz,
  event text,
  event_at timestamptz,
  event_by text,
  event_note text,
  event_internal boolean
)
language plpgsql
security definer
set search_path = ''
as $$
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
         coalesce(p.preferred_name, p.full_name, p.email::text),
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
$$;
revoke all on function public.leave_request_history_export(uuid, uuid) from public, anon;
grant execute on function public.leave_request_history_export(uuid, uuid) to authenticated;
