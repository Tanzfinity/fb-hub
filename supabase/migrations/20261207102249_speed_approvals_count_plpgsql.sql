-- Taventra Hub · Approvals badge: keep its plan for the session (07/12/2026).
--
-- public.approvals_count() runs on every page (the menu badge). As LANGUAGE sql it was planned
-- again on every call, including the row-level security of the seven tables it counts. The
-- query below is the one from 20261204125211_speed_approvals_count word for word; only the
-- language changes, so PL/pgSQL keeps the plan for the session. Still SECURITY INVOKER: every
-- table is read under the caller's RLS, with the same module and permission gates.

create or replace function public.approvals_count(p_org uuid)
returns integer
language plpgsql
stable
set search_path = ''
as $$
begin
  return (
  with me as (
    select (select auth.uid()) as uid, private.my_membership(p_org) as mid,
           private.module_member(p_org, 'rota') and private.has_permission(p_org, 'rota.manage') as rota
  )
  select
    (case when private.module_member(p_org, 'sop_library') and private.has_permission(p_org, 'sops.approve')
       then (select count(*) from (select 1 from public.sop_versions v
              where v.organisation_id = p_org and v.status = 'in_review' limit 50) x) else 0 end
   + case when private.module_member(p_org, 'handovers') and private.has_permission(p_org, 'handovers.acknowledge')
       then (select count(*) from (select 1 from public.handovers h
              where h.organisation_id = p_org and h.acknowledged_at is null
                and h.author_id <> me.uid and h.submitted_at >= now() - interval '48 hours' limit 50) x) else 0 end
   + case when private.module_member(p_org, 'incidents') and private.has_permission(p_org, 'incidents.manage')
       then (select count(*) from (select 1 from public.incident_reports r
              where r.organisation_id = p_org and r.assigned_to is null and r.status <> 'resolved' limit 50) x) else 0 end
   + case when me.rota then
       (select count(*) from (select 1 from public.leave_requests l
         where l.organisation_id = p_org and l.status = 'pending' and l.membership_id <> me.mid limit 50) x)
     + (select count(*) from (select 1 from public.shift_claims c
         join public.shifts s on s.id = c.shift_id
         where c.organisation_id = p_org and c.status = 'pending' and c.membership_id <> me.mid limit 50) x)
     + (select count(*) from (select 1 from public.shift_swaps w
         join public.shifts s on s.id = w.shift_id
         where w.organisation_id = p_org and w.status = 'accepted' and w.taker_membership_id is not null
           and w.from_membership_id <> me.mid and w.taker_membership_id <> me.mid limit 50) x)
     + (select count(*) from (select 1 from public.availability a
         where a.organisation_id = p_org and a.status = 'pending' and a.membership_id <> me.mid limit 100) x)
     else 0 end)::integer
  from me
  );
end;
$$;
revoke all on function public.approvals_count(uuid) from public, anon;
grant execute on function public.approvals_count(uuid) to authenticated;
