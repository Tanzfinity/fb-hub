-- F&B Hub · Phase 3 · Evidence photo storage and the Manager Action Centre

-- Private bucket for checklist evidence photos: {organisation_id}/checklists/{run_id}/{uuid}.jpg
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('evidence', 'evidence', false, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

create policy "Staff can upload evidence to their organisation folder"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'evidence'
    and private.try_uuid((storage.foldername(name))[1]) is not null
    and private.module_member(private.try_uuid((storage.foldername(name))[1]), 'daily_operations')
    and private.has_permission(private.try_uuid((storage.foldername(name))[1]), 'checklists.complete')
  );

create policy "Members can view their organisation's evidence"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'evidence'
    and private.try_uuid((storage.foldername(name))[1]) is not null
    and private.is_org_member(private.try_uuid((storage.foldername(name))[1]))
  );

-- Manager Action Centre: one prioritised list of what needs attention.
-- SECURITY INVOKER — every source is filtered by the caller's RLS and permissions.
-- severity: 1 = critical, 2 = important, 3 = to do. Links are relative to /app/{slug}.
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
  -- Overdue checklists today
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
  -- Open corrective actions
  select 'corrective_action', 1, ca.title, coalesce(l.name, ''), ca.due_at, '/actions', ca.id
  from public.corrective_actions ca
  left join public.locations l on l.id = ca.location_id
  where ca.organisation_id = p_organisation_id and ca.status = 'open'
    and private.has_permission(p_organisation_id, 'actions.resolve')

  union all
  -- Procedures I still need to read and acknowledge
  select 'sop_acknowledgement', 3, d.title, coalesce(v.change_summary, ''), v.published_at,
         '/sops/' || d.id, v.id
  from public.sop_documents d
  join public.sop_versions v on v.id = d.current_version_id
  where d.organisation_id = p_organisation_id and d.archived_at is null
    and private.sop_ack_required(v.id, (select auth.uid()))
    and not exists (select 1 from public.sop_acknowledgements a
                    where a.version_id = v.id and a.user_id = (select auth.uid()))

  union all
  -- Procedures waiting for my approval
  select 'sop_review', 2, d.title, coalesce(v.change_summary, ''), v.submitted_at, '/sops/' || d.id, v.id
  from public.sop_versions v
  join public.sop_documents d on d.id = v.document_id
  where v.organisation_id = p_organisation_id and v.status = 'in_review'
    and private.has_permission(p_organisation_id, 'sops.approve')

  union all
  -- Overdue tasks I can see (mine, my role's, or all if I manage tasks)
  select 'task_overdue', case when t.priority in ('urgent', 'high') then 1 else 2 end,
         t.title, coalesce(l.name, ''), t.due_at, '/tasks/' || t.id, t.id
  from public.tasks t
  left join public.locations l on l.id = t.location_id
  where t.organisation_id = p_organisation_id and t.status = 'open' and t.due_at < now()

  union all
  -- Handovers from the last 48 hours waiting for an incoming manager
  select 'handover_unacknowledged', 2, h.shift_label, l.name, h.submitted_at, '/handovers/' || h.id, h.id
  from public.handovers h
  join public.locations l on l.id = h.location_id
  where h.organisation_id = p_organisation_id and h.acknowledged_at is null
    and h.submitted_at > now() - interval '48 hours'
    and h.author_id <> (select auth.uid())
    and private.has_permission(p_organisation_id, 'handovers.acknowledge')

  order by 2, 5 nulls last;
$$;

revoke all on function public.action_items(uuid) from public, anon;
grant execute on function public.action_items(uuid) to authenticated;
