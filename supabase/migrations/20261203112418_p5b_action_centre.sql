-- F&B Hub · Phase 5b · Action Centre: missed cleaning and equipment not checked today.

create or replace function public.action_items(p_organisation_id uuid)
returns table (kind text, severity integer, title text, detail text, due_at timestamptz, link text, ref_id uuid)
language sql
stable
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

  union all
  -- Approved dishes whose recipe or ingredients changed: the approver must review.
  select 'allergen_review', 1, r.name, coalesce(r.review_subject, ''), r.review_since,
         '/allergens/dishes/' || r.id, r.id
  from public.allergen_recipes r
  where r.organisation_id = p_organisation_id and r.archived_at is null
    and r.review_since is not null
    and private.module_member(p_organisation_id, 'allergens')
    and private.can_approve_allergens(p_organisation_id)

  union all
  -- Dishes never approved yet.
  select 'allergen_unapproved', 2, r.name, coalesce(r.category, ''), r.created_at,
         '/allergens/dishes/' || r.id, r.id
  from public.allergen_recipes r
  where r.organisation_id = p_organisation_id and r.archived_at is null
    and not r.is_sub_recipe and r.approved_version_id is null
    and private.module_member(p_organisation_id, 'allergens')
    and private.can_approve_allergens(p_organisation_id)

  union all
  -- Changed allergen information I have not confirmed reading (one line each).
  select 'allergen_unread', 2, v.name, '', v.approved_at, '/allergens/dishes/' || r.id, v.id
  from public.allergen_recipes r
  join public.allergen_dish_versions v on v.id = r.approved_version_id
  where r.organisation_id = p_organisation_id and r.archived_at is null
    and v.version_no > 1
    and v.approved_by is distinct from (select auth.uid())
    and private.module_member(p_organisation_id, 'allergens')
    and not exists (select 1 from public.allergen_acknowledgements a
                    where a.version_id = v.id and a.user_id = (select auth.uid()))
  union all
  -- Cleaning periods that ended in the last 7 days without a sign-off (can still be signed off late).
  select 'cleaning_missed', 2, c.title, coalesce(l.name, ''),
         ((c.period_end + 1)::timestamp at time zone org.tz), '/food-safety/cleaning', c.task_id
  from public.fs_cleaning_schedule(p_organisation_id, private.org_today(p_organisation_id) - 7,
                                   private.org_today(p_organisation_id)) c
  join public.locations l on l.id = c.location_id
  cross join org
  where c.status = 'missed'
    and c.period_end >= private.org_today(p_organisation_id) - 7
    and private.module_member(p_organisation_id, 'food_safety')
    and private.has_permission(p_organisation_id, 'food_safety.record')

  union all
  -- Equipment with no temperature reading today, once it is past midday.
  select 'temperature_missing', 2, e.name, l.name,
         ((private.org_today(p_organisation_id) + time '12:00') at time zone org.tz), '/food-safety', e.id
  from public.fs_equipment e
  join public.locations l on l.id = e.location_id
  cross join org
  where e.organisation_id = p_organisation_id and e.archived_at is null
    and (now() at time zone org.tz)::time >= time '12:00'
    and private.module_member(p_organisation_id, 'food_safety')
    and private.has_permission(p_organisation_id, 'food_safety.record')
    and not exists (select 1 from public.fs_temperature_logs tl
                    where tl.equipment_id = e.id
                      and tl.recorded_at >= (private.org_today(p_organisation_id)::timestamp at time zone org.tz))

  order by 2, 5 nulls last;
$$;
