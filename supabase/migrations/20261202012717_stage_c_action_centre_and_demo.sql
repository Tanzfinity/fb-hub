-- F&B Hub · Redesign Stage C · Action Centre: open issues and unread briefings;
-- demo workspaces get sample issues and today's briefing.

create or replace function public.action_items(p_organisation_id uuid)
returns table (
  kind text, severity int, title text, detail text, due_at timestamptz, link text, ref_id uuid
)
language sql
stable
security invoker
set search_path = ''
as $$
  with org as (
    select id, coalesce(timezone, 'Europe/London') as tz from public.organisations where id = p_organisation_id
  )
  select 'checklist_overdue', case when tc.category = 'food_safety' then 1 else 2 end,
         tc.template_name, tc.location_name,
         ((private.org_today(p_organisation_id) + tc.due_time) at time zone org.tz),
         '/checklists', tc.template_id
  from public.todays_checklists(p_organisation_id) tc
  cross join org
  where tc.is_overdue
    and (private.has_permission(p_organisation_id, 'checklists.complete')
         or private.has_permission(p_organisation_id, 'checklists.manage'))

  union all
  select 'corrective_action', 1, ca.title, coalesce(l.name, ''), ca.due_at, '/actions', ca.id
  from public.corrective_actions ca
  left join public.locations l on l.id = ca.location_id
  where ca.organisation_id = p_organisation_id and ca.status = 'open'
    and private.has_permission(p_organisation_id, 'actions.resolve')

  union all
  select 'sop_acknowledgement', 3, d.title, coalesce(v.change_summary, ''), v.published_at,
         '/sops/' || d.id, v.id
  from public.sop_documents d
  join public.sop_versions v on v.id = d.current_version_id
  where d.organisation_id = p_organisation_id and d.archived_at is null
    and private.sop_ack_required(v.id, (select auth.uid()))
    and not exists (select 1 from public.sop_acknowledgements a
                    where a.version_id = v.id and a.user_id = (select auth.uid()))

  union all
  select 'sop_review', 2, d.title, coalesce(v.change_summary, ''), v.submitted_at, '/sops/' || d.id, v.id
  from public.sop_versions v
  join public.sop_documents d on d.id = v.document_id
  where v.organisation_id = p_organisation_id and v.status = 'in_review'
    and private.has_permission(p_organisation_id, 'sops.approve')

  union all
  select 'task_overdue', case when t.priority in ('urgent', 'high') then 1 else 2 end,
         t.title, coalesce(l.name, ''), t.due_at, '/tasks/' || t.id, t.id
  from public.tasks t
  left join public.locations l on l.id = t.location_id
  where t.organisation_id = p_organisation_id and t.status = 'open' and t.due_at < now()

  union all
  select 'handover_unacknowledged', 2, h.shift_label, l.name, h.submitted_at, '/handovers/' || h.id, h.id
  from public.handovers h
  join public.locations l on l.id = h.location_id
  where h.organisation_id = p_organisation_id and h.acknowledged_at is null
    and h.submitted_at > now() - interval '48 hours'
    and h.author_id <> (select auth.uid())
    and private.has_permission(p_organisation_id, 'handovers.acknowledge')

  union all
  -- Certificates expired or expiring within 30 days (mine, or my team's via RLS);
  -- ignored when a later certificate with the same name exists.
  select 'certificate_expiring', case when ce.expires_on < private.org_today(p_organisation_id) then 1 else 2 end,
         ce.name, coalesce(p.preferred_name, p.full_name, p.email, ''),
         (ce.expires_on::timestamp at time zone org.tz), '/staff/' || ce.membership_id, ce.id
  from public.certificates ce
  join public.memberships m on m.id = ce.membership_id and m.status = 'active'
  left join public.profiles p on p.id = m.user_id
  cross join org
  where ce.organisation_id = p_organisation_id
    and ce.expires_on is not null
    and ce.expires_on <= private.org_today(p_organisation_id) + 30
    and not exists (
      select 1 from public.certificates newer
      where newer.membership_id = ce.membership_id and newer.name = ce.name
        and newer.id <> ce.id and (newer.expires_on is null or newer.expires_on > ce.expires_on))

  union all
  -- Issues: open ones for managers at the property, and anything assigned to me.
  select 'incident_open', case when r.severity in ('high', 'critical') then 1 else 2 end,
         r.title, l.name, r.reported_at, '/issues/' || r.id, r.id
  from public.incident_reports r
  join public.locations l on l.id = r.location_id
  where r.organisation_id = p_organisation_id and r.status <> 'resolved'
    and (r.assigned_to = (select auth.uid())
         or (r.assigned_to is null and private.has_permission(p_organisation_id, 'incidents.manage')))

  union all
  -- Briefings for today or yesterday that I still need to read.
  select 'briefing_unread', 2, b.title, coalesce(l.name, ''), b.published_at, '/briefings/' || b.id, b.id
  from public.briefings b
  left join public.locations l on l.id = b.location_id
  where b.organisation_id = p_organisation_id and b.archived_at is null and b.requires_ack
    and b.briefing_date between private.org_today(p_organisation_id) - 1 and private.org_today(p_organisation_id)
    and b.published_by <> (select auth.uid())
    and private.briefing_audience(p_organisation_id, b.location_id, b.department_id, (select auth.uid()))
    and not exists (select 1 from public.briefing_acknowledgements a
                    where a.briefing_id = b.id and a.user_id = (select auth.uid()))

  order by 2, 5 nulls last;
$$;

revoke all on function public.action_items(uuid) from public, anon;
grant execute on function public.action_items(uuid) to authenticated;


-- Demo seed: keep the existing seed and add Stage C sample data after it.
alter function private.seed_demo(uuid, uuid) rename to seed_demo_base;

create or replace function private.seed_demo(p_org uuid, p_user uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_loc uuid;
  v_kitchen uuid;
begin
  perform private.seed_demo_base(p_org, p_user);
  insert into public.organisation_modules (organisation_id, module_key)
  values (p_org, 'incidents'), (p_org, 'briefings')
  on conflict do nothing;

  select id into v_loc from public.locations where organisation_id = p_org order by created_at limit 1;
  select id into v_kitchen from public.departments where location_id = v_loc and kind = 'kitchen' limit 1;

  insert into public.incident_reports (organisation_id, location_id, department_id, kind, severity, title, description) values
    (p_org, v_loc, v_kitchen, 'maintenance', 'high', 'Walk-in fridge reading 8°C',
     'Door seal looks damaged. Stock moved to the reach-in fridges for now.'),
    (p_org, v_loc, null, 'guest', 'medium', 'Room 7 reported a noisy radiator',
     'Guest asked to be moved if it is not fixed tonight.');

  insert into public.briefings (organisation_id, location_id, briefing_date, title, body) values
    (p_org, v_loc, private.org_today(p_org), 'Today: wedding party of 80 and a VIP lunch',
     E'**Covers:** 80 for the wedding breakfast at 14:00, 45 for lunch.\n\n- VIP on table 4 at 12:30: nut allergy, already marked on the booking.\n- The walk-in fridge is being repaired; use the reach-in fridges.\n- Specials: pan-fried hake, lemon tart.\n\nThanks all, have a great shift.');
end;
$$;

revoke all on function private.seed_demo(uuid, uuid) from public;
revoke all on function private.seed_demo_base(uuid, uuid) from public;
