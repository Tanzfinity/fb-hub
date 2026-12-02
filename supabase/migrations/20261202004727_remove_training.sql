-- F&B Hub · Remove the Training module (owner decision, 02/12/2026)
-- Verified before applying: no courses, assignments or training certificates existed.
-- Certificates, skills and onboarding (Staff Management) are kept.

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

  order by 2, 5 nulls last;
$$;

revoke all on function public.action_items(uuid) from public, anon;
grant execute on function public.action_items(uuid) to authenticated;

drop trigger if exists sop_documents_assign_training on public.sop_documents;
drop function if exists private.assign_training_for_sop();
drop function if exists public.submit_training_attempt(uuid, int[]);
drop function if exists public.publish_course(uuid);
drop function if exists public.save_course_draft(uuid, uuid, jsonb);

drop table if exists public.training_attempts;
drop table if exists public.training_assignments;
drop table if exists public.course_answer_keys;
drop table if exists public.course_questions;
drop table if exists public.course_lessons;
alter table if exists public.courses drop column if exists current_version_id;
drop table if exists public.course_versions;
drop table if exists public.courses;

drop function if exists private.training_assignment_before_write();
drop function if exists private.training_assignment_after_insert();

delete from public.role_permissions where permission_key in ('training.manage', 'training.assign');
delete from public.role_template_permissions where permission_key in ('training.manage', 'training.assign');
delete from public.permissions where key in ('training.manage', 'training.assign');

delete from public.organisation_modules where module_key = 'training';
delete from public.subscription_entitlements where module_key = 'training';
update public.business_templates
  set recommended_modules = array_remove(recommended_modules, 'training'),
      dashboard_widgets = dashboard_widgets - 'training_due';
update public.organisations
  set dashboard_widgets = array_remove(dashboard_widgets, 'training_due')
  where 'training_due' = any (dashboard_widgets);
alter table public.organisations drop constraint organisations_dashboard_widgets_valid;
alter table public.organisations add constraint organisations_dashboard_widgets_valid check (
  cardinality(dashboard_widgets) <= 20
  and dashboard_widgets <@ array['action_centre', 'getting_started', 'todays_checks', 'cleaning',
    'handovers', 'allergen_changes', 'maintenance', 'departments', 'events', 'audits',
    'location_comparison']
);
delete from public.modules where key = 'training';
