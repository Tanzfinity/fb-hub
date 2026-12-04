-- Phase 6A · Action Centre: priorities that rise with age, an owner for each item,
-- snooze, property filtering, rota and time items, and escalation alerts.
--
-- * public.action_items() gains a location_id column and seven rota / time kinds:
--   people not clocked in for a shift that has started, open shifts starting soon,
--   leave, shift claims, swaps and availability waiting for a decision, and
--   timesheets to approve (one line per property).
-- * public.action_centre() adds each item's state: priority raised after the
--   business's "raise after" hours (operational items only), owner and snooze.
-- * public.action_item_states holds owner and snooze per item. Changes go
--   through public.set_action_item(), which checks the caller can see the item.
-- * private.action_escalation_sweep() runs every 15 minutes (pg_cron, approved by
--   the owner 04/12/2026). For each person with actions.escalations it reads the
--   Action Centre AS THAT PERSON (role authenticated, their claims), so property,
--   department and permission scoping all apply, and notifies them once about
--   urgent items open longer than the business's "alert after" hours.

-- Permissions ------------------------------------------------------------------------
insert into public.permissions (key, module_key, description) values
  ('actions.manage', null, 'Take, assign and snooze Action Centre items'),
  ('actions.escalations', null, 'Receive alerts when urgent Action Centre items stay open too long')
on conflict (key) do nothing;

insert into public.role_template_permissions (role_key, permission_key)
select r.role_key, k.key
from (values
  ('owner', array['actions.manage', 'actions.escalations']),
  ('admin', array['actions.manage', 'actions.escalations']),
  ('general_manager', array['actions.manage', 'actions.escalations']),
  ('manager', array['actions.manage']),
  ('duty_manager', array['actions.manage']),
  ('department_manager', array['actions.manage']),
  ('head_chef', array['actions.manage']),
  ('supervisor', array['actions.manage'])
) as r(role_key, keys)
cross join lateral unnest(r.keys) as k(key)
where exists (select 1 from public.role_template_permissions t where t.role_key = r.role_key)
on conflict do nothing;

insert into public.role_permissions (organisation_id, role_id, permission_key)
select r.organisation_id, r.id, rtp.permission_key
from public.roles r
join public.role_template_permissions rtp on rtp.role_key = r.key
where r.is_system and rtp.permission_key in ('actions.manage', 'actions.escalations')
on conflict do nothing;

-- Settings ----------------------------------------------------------------------------
create table public.action_settings (
  organisation_id uuid primary key references public.organisations (id) on delete cascade,
  raise_after_hours integer not null default 4 check (raise_after_hours between 1 and 168),
  alert_after_hours integer not null default 2 check (alert_after_hours between 1 and 168),
  alerts_on boolean not null default true,
  updated_by uuid references auth.users (id) on delete set null,
  updated_at timestamptz not null default now()
);
comment on table public.action_settings is
  'Action Centre escalation: raise an operational item one priority level after raise_after_hours; alert people with actions.escalations about urgent items open longer than alert_after_hours.';

alter table public.action_settings enable row level security;
create policy "Members read their business's Action Centre settings"
  on public.action_settings for select to authenticated
  using (organisation_id in (select private.rls_member_orgs()));
create policy "Business managers add Action Centre settings"
  on public.action_settings for insert to authenticated
  with check (organisation_id in (select private.rls_permission_orgs('org.manage')));
create policy "Business managers change Action Centre settings"
  on public.action_settings for update to authenticated
  using (organisation_id in (select private.rls_permission_orgs('org.manage')))
  with check (organisation_id in (select private.rls_permission_orgs('org.manage')));
revoke all on public.action_settings from anon, authenticated;
grant select, insert, update on public.action_settings to authenticated;

create or replace function private.action_settings_stamp()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_by := (select auth.uid());
  new.updated_at := now();
  return new;
end;
$$;
create trigger action_settings_stamp before insert or update on public.action_settings
  for each row execute function private.action_settings_stamp();

-- Item owner and snooze ------------------------------------------------------------------
create table public.action_item_states (
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  kind text not null check (kind ~ '^[a-z_]{1,40}$'),
  ref_id uuid not null,
  title text check (title is null or char_length(title) <= 200),
  owner_id uuid references auth.users (id) on delete set null,
  snoozed_until timestamptz,
  snooze_note text check (snooze_note is null or char_length(snooze_note) <= 200),
  updated_by uuid references auth.users (id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (organisation_id, kind, ref_id)
);
create index action_item_states_owner on public.action_item_states (owner_id) where owner_id is not null;
comment on table public.action_item_states is
  'Who is dealing with an Action Centre item and whether it is snoozed. Written through public.set_action_item().';

alter table public.action_item_states enable row level security;
create policy "Managers see item owners; people see items given to them"
  on public.action_item_states for select to authenticated
  using (organisation_id in (select private.rls_permission_orgs('actions.manage'))
         or owner_id = (select auth.uid()));
create policy "Managers record item owners and snoozes"
  on public.action_item_states for insert to authenticated
  with check (organisation_id in (select private.rls_permission_orgs('actions.manage')));
create policy "Managers change item owners and snoozes"
  on public.action_item_states for update to authenticated
  using (organisation_id in (select private.rls_permission_orgs('actions.manage')))
  with check (organisation_id in (select private.rls_permission_orgs('actions.manage')));
revoke all on public.action_item_states from anon, authenticated;
grant select, insert, update on public.action_item_states to authenticated;

create or replace function private.action_item_state_check()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.updated_by := (select auth.uid());
  new.updated_at := now();
  if new.owner_id is not null
     and (tg_op = 'INSERT' or new.owner_id is distinct from old.owner_id)
     and not exists (select 1 from private.members_with_permission(new.organisation_id, 'actions.manage') u
                     where u = new.owner_id) then
    raise exception 'Only managers can be given Action Centre items.' using errcode = '22023';
  end if;
  if new.snoozed_until is not null
     and (tg_op = 'INSERT' or new.snoozed_until is distinct from old.snoozed_until)
     and (new.snoozed_until <= now() or new.snoozed_until > now() + interval '7 days') then
    raise exception 'Snooze for up to seven days.' using errcode = '22023';
  end if;
  if new.owner_id is not null and new.owner_id is distinct from (select auth.uid())
     and (tg_op = 'INSERT' or new.owner_id is distinct from old.owner_id) then
    perform private.notify(new.organisation_id, new.owner_id, 'action.assigned',
      left('Over to you: ' || coalesce(new.title, 'an Action Centre item'), 200),
      'A manager asked you to deal with this. It is in your Action Centre.', '/actions?owner=me');
  end if;
  return new;
end;
$$;
revoke all on function private.action_item_state_check() from public, anon, authenticated;
create trigger action_item_state_check before insert or update on public.action_item_states
  for each row execute function private.action_item_state_check();

-- Kinds that can rise in priority and send escalation alerts (day-to-day operations).
create or replace function private.action_operational_kinds()
returns text[]
language sql
immutable
set search_path = ''
as $$
  select array['checklist_overdue', 'checklist_countersign', 'corrective_action', 'task_overdue',
               'handover_unacknowledged', 'incident_open', 'cleaning_missed', 'temperature_missing',
               'allergen_review', 'clock_in_missing', 'open_shift_soon', 'leave_pending',
               'claim_pending', 'swap_pending', 'timesheets_to_approve'];
$$;

-- Action items, now with the property and rota / time items ---------------------------
drop function public.action_items(uuid);

create function public.action_items(p_organisation_id uuid)
returns table (kind text, severity integer, title text, detail text, due_at timestamptz,
               link text, ref_id uuid, location_id uuid)
language sql
stable
set search_path = ''
as $$
  with org as (
    select id, coalesce(timezone, 'Europe/London') as tz from public.organisations where id = p_organisation_id
  )
  select 'checklist_countersign', 2, ct.name, l.name, cr.completed_at,
         '/checklists/runs/' || cr.id, cr.id, cr.location_id
  from public.checklist_runs cr
  join public.checklist_templates ct on ct.id = cr.template_id
  join public.locations l on l.id = cr.location_id
  where cr.organisation_id = p_organisation_id and cr.status = 'completed'
    and cr.completed_at > now() - interval '3 days'
    and cr.completed_by is distinct from (select auth.uid())
    and exists (select 1 from public.checklist_responses x where x.run_id = cr.id and x.is_out_of_range)
    and not exists (select 1 from public.checklist_verifications v where v.run_id = cr.id)
    and private.has_permission(p_organisation_id, 'checklists.manage')

  union all
  select 'checklist_overdue', case when tc.category = 'food_safety' then 1 else 2 end,
         tc.template_name, tc.location_name,
         ((private.org_today(p_organisation_id) + tc.due_time) at time zone org.tz),
         '/checklists', tc.template_id, tc.location_id
  from public.todays_checklists(p_organisation_id) tc
  cross join org
  where tc.is_overdue
    and (private.has_permission(p_organisation_id, 'checklists.complete')
         or private.has_permission(p_organisation_id, 'checklists.manage'))

  union all
  select 'corrective_action', 1, ca.title, coalesce(l.name, ''), ca.due_at, '/actions', ca.id, ca.location_id
  from public.corrective_actions ca
  left join public.locations l on l.id = ca.location_id
  where ca.organisation_id = p_organisation_id and ca.status = 'open'
    and private.has_permission(p_organisation_id, 'actions.resolve')

  union all
  select 'sop_acknowledgement', 3, d.title, coalesce(v.change_summary, ''), v.published_at,
         '/sops/' || d.id, v.id, null::uuid
  from public.sop_documents d
  join public.sop_versions v on v.id = d.current_version_id
  where d.organisation_id = p_organisation_id and d.archived_at is null
    and private.sop_ack_required(v.id, (select auth.uid()))
    and not exists (select 1 from public.sop_acknowledgements a
                    where a.version_id = v.id and a.user_id = (select auth.uid()))

  union all
  select 'sop_review', 2, d.title, coalesce(v.change_summary, ''), v.submitted_at, '/sops/' || d.id, v.id, null::uuid
  from public.sop_versions v
  join public.sop_documents d on d.id = v.document_id
  where v.organisation_id = p_organisation_id and v.status = 'in_review'
    and private.has_permission(p_organisation_id, 'sops.approve')

  union all
  select 'task_overdue', case when t.priority in ('urgent', 'high') then 1 else 2 end,
         t.title, coalesce(l.name, ''), t.due_at, '/tasks/' || t.id, t.id, t.location_id
  from public.tasks t
  left join public.locations l on l.id = t.location_id
  where t.organisation_id = p_organisation_id and t.status = 'open' and t.due_at < now()

  union all
  select 'handover_unacknowledged', 2, h.shift_label, l.name, h.submitted_at, '/handovers/' || h.id, h.id, h.location_id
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
         (ce.expires_on::timestamp at time zone org.tz), '/staff/' || ce.membership_id, ce.id, null::uuid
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
         r.title, l.name, r.reported_at, '/issues/' || r.id, r.id, r.location_id
  from public.incident_reports r
  join public.locations l on l.id = r.location_id
  where r.organisation_id = p_organisation_id and r.status <> 'resolved'
    and (r.assigned_to = (select auth.uid())
         or (r.assigned_to is null and private.has_permission(p_organisation_id, 'incidents.manage')))

  union all
  -- Briefings for today or yesterday that I still need to read.
  select 'briefing_unread', 2, b.title, coalesce(l.name, ''), b.published_at, '/briefings/' || b.id, b.id, b.location_id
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
         '/allergens/dishes/' || r.id, r.id, null::uuid
  from public.allergen_recipes r
  where r.organisation_id = p_organisation_id and r.archived_at is null
    and r.review_since is not null
    and private.module_member(p_organisation_id, 'allergens')
    and private.can_approve_allergens(p_organisation_id)

  union all
  -- Dishes never approved yet.
  select 'allergen_unapproved', 2, r.name, coalesce(r.category, ''), r.created_at,
         '/allergens/dishes/' || r.id, r.id, null::uuid
  from public.allergen_recipes r
  where r.organisation_id = p_organisation_id and r.archived_at is null
    and not r.is_sub_recipe and r.approved_version_id is null
    and private.module_member(p_organisation_id, 'allergens')
    and private.can_approve_allergens(p_organisation_id)

  union all
  -- Changed allergen information I have not confirmed reading (one line each).
  select 'allergen_unread', 2, v.name, '', v.approved_at, '/allergens/dishes/' || r.id, v.id, null::uuid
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
         ((c.period_end + 1)::timestamp at time zone org.tz), '/food-safety/cleaning', c.task_id, c.location_id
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
         ((private.org_today(p_organisation_id) + time '12:00') at time zone org.tz), '/food-safety', e.id, e.location_id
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

  union all
  -- Someone in my team whose published shift started over 15 minutes ago and who
  -- has not clocked in (ignoring people on approved leave that day).
  select 'clock_in_missing', 1, coalesce(p.preferred_name, p.full_name, p.email, ''), l.name, s.starts_at,
         '/rota?week=' || to_char(date_trunc('week', (s.starts_at at time zone org.tz))::date, 'YYYY-MM-DD')
           || '&view=day&day=' || to_char((s.starts_at at time zone org.tz)::date, 'YYYY-MM-DD'),
         s.id, s.location_id
  from public.shifts s
  join public.memberships m on m.id = s.membership_id and m.status = 'active'
  left join public.profiles p on p.id = m.user_id
  join public.locations l on l.id = s.location_id
  cross join org
  where s.organisation_id = p_organisation_id and s.status = 'published' and s.membership_id is not null
    and s.starts_at <= now() - interval '15 minutes'
    and s.starts_at > now() - interval '12 hours'
    and s.ends_at > now()
    and private.module_member(p_organisation_id, 'time_attendance')
    and private.has_permission(p_organisation_id, 'time.manage')
    and s.membership_id in (select private.rls_viewable_members('time.manage'))
    and s.membership_id is distinct from private.my_membership(p_organisation_id)
    and not exists (select 1 from public.time_entries te
                    where te.membership_id = s.membership_id
                      and (te.shift_id = s.id
                           or (te.clock_in_at >= s.starts_at - interval '3 hours' and te.clock_in_at < s.ends_at)))
    and not exists (select 1 from public.leave_requests lr
                    where lr.membership_id = s.membership_id and lr.status = 'approved'
                      and lr.start_time is null
                      and (s.starts_at at time zone org.tz)::date between lr.starts_on and lr.ends_on)

  union all
  -- Open shifts in departments I plan, starting in the next 48 hours.
  select 'open_shift_soon', case when s.starts_at < now() + interval '12 hours' then 1 else 2 end,
         coalesce(nullif(s.role_label, ''), d.name, ''), l.name, s.starts_at,
         '/rota?week=' || to_char(date_trunc('week', (s.starts_at at time zone org.tz))::date, 'YYYY-MM-DD')
           || '&view=day&day=' || to_char((s.starts_at at time zone org.tz)::date, 'YYYY-MM-DD'),
         s.id, s.location_id
  from public.shifts s
  join public.locations l on l.id = s.location_id
  left join public.departments d on d.id = s.department_id
  cross join org
  where s.organisation_id = p_organisation_id and s.membership_id is null and s.status = 'published'
    and s.starts_at > now() and s.starts_at < now() + interval '48 hours'
    and private.module_member(p_organisation_id, 'rota')
    and private.has_permission(p_organisation_id, 'rota.manage')
    and private.can_manage_department(p_organisation_id, s.location_id, s.department_id)

  union all
  -- Leave waiting for my decision (urgent when it starts within three days).
  select 'leave_pending', case when lr.starts_on <= private.org_today(p_organisation_id) + 3 then 1 else 2 end,
         coalesce(p.preferred_name, p.full_name, p.email, ''),
         to_char(lr.starts_on, 'DD/MM/YYYY')
           || case when lr.ends_on <> lr.starts_on then ' – ' || to_char(lr.ends_on, 'DD/MM/YYYY') else '' end,
         lr.created_at, '/approvals', lr.id, null::uuid
  from public.leave_requests lr
  join public.memberships m on m.id = lr.membership_id
  left join public.profiles p on p.id = m.user_id
  where lr.organisation_id = p_organisation_id and lr.status = 'pending'
    and private.module_member(p_organisation_id, 'rota')
    and private.has_permission(p_organisation_id, 'rota.manage')
    and lr.membership_id in (select private.rls_manageable_members('rota.manage'))
    and lr.membership_id is distinct from private.my_membership(p_organisation_id)

  union all
  -- Open-shift claims waiting for my decision.
  select 'claim_pending', case when s.starts_at < now() + interval '24 hours' then 1 else 2 end,
         coalesce(p.preferred_name, p.full_name, p.email, ''), l.name, c.created_at, '/approvals', c.id, s.location_id
  from public.shift_claims c
  join public.shifts s on s.id = c.shift_id
  join public.locations l on l.id = s.location_id
  join public.memberships m on m.id = c.membership_id
  left join public.profiles p on p.id = m.user_id
  where c.organisation_id = p_organisation_id and c.status = 'pending'
    and private.module_member(p_organisation_id, 'rota')
    and private.has_permission(p_organisation_id, 'rota.manage')
    and c.membership_id in (select private.rls_manageable_members('rota.manage'))
    and c.membership_id is distinct from private.my_membership(p_organisation_id)

  union all
  -- Shift swaps both people agreed, waiting for my approval.
  select 'swap_pending', case when s.starts_at < now() + interval '24 hours' then 1 else 2 end,
         coalesce(p.preferred_name, p.full_name, p.email, ''), l.name, sw.created_at, '/approvals', sw.id, s.location_id
  from public.shift_swaps sw
  join public.shifts s on s.id = sw.shift_id
  join public.locations l on l.id = s.location_id
  join public.memberships m on m.id = sw.from_membership_id
  left join public.profiles p on p.id = m.user_id
  where sw.organisation_id = p_organisation_id and sw.status = 'accepted'
    and private.module_member(p_organisation_id, 'rota')
    and private.has_permission(p_organisation_id, 'rota.manage')
    and sw.from_membership_id in (select private.rls_manageable_members('rota.manage'))
    and sw.from_membership_id is distinct from private.my_membership(p_organisation_id)
    and sw.taker_membership_id is distinct from private.my_membership(p_organisation_id)

  union all
  -- Availability changes waiting for my approval.
  select 'availability_pending', 3, coalesce(p.preferred_name, p.full_name, p.email, ''), '',
         av.created_at, '/approvals', av.id, null::uuid
  from public.availability av
  join public.memberships m on m.id = av.membership_id
  left join public.profiles p on p.id = m.user_id
  where av.organisation_id = p_organisation_id and av.status = 'pending'
    and private.module_member(p_organisation_id, 'rota')
    and private.has_permission(p_organisation_id, 'rota.manage')
    and av.membership_id in (select private.rls_manageable_members('rota.manage'))
    and av.membership_id is distinct from private.my_membership(p_organisation_id)

  union all
  -- Finished timesheets waiting for approval: one line per property, with the count.
  select 'timesheets_to_approve', case when min(te.clock_out_at) < now() - interval '3 days' then 2 else 3 end,
         l.name, count(*)::text, min(te.clock_out_at), '/rota/timesheets', te.location_id, te.location_id
  from public.time_entries te
  join public.locations l on l.id = te.location_id
  where te.organisation_id = p_organisation_id and te.status = 'completed'
    and private.module_member(p_organisation_id, 'time_attendance')
    and private.has_permission(p_organisation_id, 'time.manage')
    and te.membership_id in (select private.rls_viewable_members('time.manage'))
    and te.membership_id is distinct from private.my_membership(p_organisation_id)
  group by te.location_id, l.name

  order by 2, 5 nulls last;
$$;
revoke all on function public.action_items(uuid) from public, anon;
grant execute on function public.action_items(uuid) to authenticated;
comment on function public.action_items(uuid) is
  'Everything that needs attention for the signed-in person, with its property. Runs under their RLS and permissions.';

-- The Action Centre: items with escalation, owner and snooze ---------------------------
create function public.action_centre(p_org uuid)
returns table (kind text, base_severity integer, severity integer, escalated boolean, title text, detail text,
               due_at timestamptz, link text, ref_id uuid, location_id uuid,
               owner_id uuid, owner_name text, snoozed_until timestamptz, snooze_note text)
language sql
stable
set search_path = ''
as $$
  with cfg as (
    select coalesce((select s.raise_after_hours from public.action_settings s where s.organisation_id = p_org), 4) as raise_h
  )
  select i.kind, i.severity,
         case when e.esc then greatest(i.severity - 1, 1) else i.severity end,
         e.esc, i.title, i.detail, i.due_at, i.link, i.ref_id, i.location_id,
         st.owner_id, coalesce(p.preferred_name, p.full_name, p.email),
         case when st.snoozed_until > now() then st.snoozed_until end,
         case when st.snoozed_until > now() then st.snooze_note end
  from public.action_items(p_org) i
  cross join cfg
  left join public.action_item_states st
    on st.organisation_id = p_org and st.kind = i.kind and st.ref_id = i.ref_id
  left join public.profiles p on p.id = st.owner_id
  cross join lateral (
    select i.severity > 1
       and i.kind = any (private.action_operational_kinds())
       and i.due_at is not null
       and i.due_at <= now() - make_interval(hours => cfg.raise_h)
       and not coalesce(st.snoozed_until > now(), false) as esc
  ) e
  order by 3, 4 desc, 7 nulls last;
$$;
revoke all on function public.action_centre(uuid) from public, anon;
grant execute on function public.action_centre(uuid) to authenticated;
comment on function public.action_centre(uuid) is
  'Action Centre for the signed-in person: action_items() plus raised priority, owner and snooze.';

-- Take, assign, release, snooze ----------------------------------------------------------
create function public.set_action_item(
  p_org uuid, p_kind text, p_ref uuid, p_action text,
  p_owner uuid default null, p_until timestamptz default null, p_note text default null
) returns void
language plpgsql
set search_path = ''
as $$
declare
  v_title text;
  v_me uuid := (select auth.uid());
begin
  if p_action not in ('take', 'assign', 'release', 'snooze', 'unsnooze') then
    raise exception 'Unknown action.' using errcode = '22023';
  end if;
  if not private.has_permission(p_org, 'actions.manage') then
    raise exception 'You do not have permission to do that.' using errcode = '42501';
  end if;
  -- Only items the caller can see right now (their own RLS and permissions apply).
  select i.title into v_title from public.action_items(p_org) i
  where i.kind = p_kind and i.ref_id = p_ref limit 1;
  if not found then
    raise exception 'This item is no longer open.' using errcode = 'P0002';
  end if;
  if p_action = 'assign' and p_owner is null then
    raise exception 'Choose who should deal with it.' using errcode = '22023';
  end if;

  insert into public.action_item_states as st
    (organisation_id, kind, ref_id, title, owner_id, snoozed_until, snooze_note)
  values (p_org, p_kind, p_ref, left(v_title, 200),
          case p_action when 'take' then v_me when 'assign' then p_owner end,
          case when p_action = 'snooze' then p_until end,
          case when p_action = 'snooze' then nullif(btrim(coalesce(p_note, '')), '') end)
  on conflict (organisation_id, kind, ref_id) do update set
    title = excluded.title,
    owner_id = case p_action when 'take' then v_me when 'assign' then p_owner
                             when 'release' then null else st.owner_id end,
    snoozed_until = case p_action when 'snooze' then p_until when 'unsnooze' then null
                                  else st.snoozed_until end,
    snooze_note = case p_action when 'snooze' then nullif(btrim(coalesce(p_note, '')), '')
                                when 'unsnooze' then null else st.snooze_note end;
end;
$$;
revoke all on function public.set_action_item(uuid, text, uuid, text, uuid, timestamptz, text) from public, anon;
grant execute on function public.set_action_item(uuid, text, uuid, text, uuid, timestamptz, text) to authenticated;

-- Who an item can be given to: active members with actions.manage (at the property, if given).
create function public.action_assignees(p_org uuid, p_location uuid default null)
returns table (user_id uuid, name text)
language sql
stable
security definer
set search_path = ''
as $$
  select u.u, coalesce(p.preferred_name, p.full_name, p.email, '')
  from private.members_with_permission(p_org, 'actions.manage', p_location) u(u)
  left join public.profiles p on p.id = u.u
  where private.has_permission(p_org, 'actions.manage')
  order by 2;
$$;
revoke all on function public.action_assignees(uuid, uuid) from public, anon;
grant execute on function public.action_assignees(uuid, uuid) to authenticated;

-- Escalation alerts ---------------------------------------------------------------------
create table private.action_alerts (
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  kind text not null,
  ref_id uuid not null,
  user_id uuid not null references auth.users (id) on delete cascade,
  sent_at timestamptz not null default now(),
  primary key (organisation_id, kind, ref_id, user_id)
);
comment on table private.action_alerts is
  'Which escalation alerts were sent, so each person hears about each urgent item once. Kept 30 days.';

create function private.action_escalation_sweep()
returns integer
language plpgsql
set search_path = ''
as $$
declare
  r record;
  u uuid;
  v_items jsonb;
  v_new jsonb;
  v_n int;
  v_sent int := 0;
begin
  for r in
    select o.id, coalesce(s.alert_after_hours, 2) as alert_h
    from public.organisations o
    left join public.action_settings s on s.organisation_id = o.id
    where o.archived_at is null and o.suspended_at is null and not o.is_demo
      and coalesce(s.alerts_on, true)
  loop
    for u in select x from private.members_with_permission(r.id, 'actions.escalations') x loop
      begin
        -- Read the Action Centre as this person, under their RLS and permissions.
        perform set_config('request.jwt.claims',
          json_build_object('sub', u, 'role', 'authenticated')::text, true);
        perform set_config('role', 'authenticated', true);
        select coalesce(jsonb_agg(jsonb_build_object('kind', c.kind, 'ref', c.ref_id,
                 'title', c.title, 'detail', c.detail) order by c.due_at), '[]'::jsonb)
          into v_items
        from public.action_centre(r.id) c
        where c.severity = 1 and c.snoozed_until is null
          and c.kind = any (private.action_operational_kinds())
          and c.due_at <= now() - make_interval(hours => r.alert_h);
        perform set_config('role', 'none', true);
        perform set_config('request.jwt.claims', '', true);
      exception when others then
        perform set_config('role', 'none', true);
        perform set_config('request.jwt.claims', '', true);
        raise warning 'action escalation sweep skipped a person: %', sqlerrm;
        continue;
      end;

      with fresh as (
        insert into private.action_alerts (organisation_id, kind, ref_id, user_id)
        select r.id, x ->> 'kind', (x ->> 'ref')::uuid, u from jsonb_array_elements(v_items) x
        on conflict do nothing
        returning kind, ref_id
      )
      select coalesce(jsonb_agg(x), '[]'::jsonb) into v_new
      from jsonb_array_elements(v_items) x
      join fresh f on f.kind = x ->> 'kind' and f.ref_id = (x ->> 'ref')::uuid;
      v_n := jsonb_array_length(v_new);

      if v_n = 1 then
        perform private.notify(r.id, u, 'action.escalated',
          left('Still open: ' || coalesce(nullif(v_new -> 0 ->> 'title', ''), 'an urgent item'), 200),
          nullif(v_new -> 0 ->> 'detail', ''), '/actions');
      elsif v_n > 1 then
        perform private.notify(r.id, u, 'action.escalated',
          v_n || ' urgent items are still open',
          left((select string_agg(coalesce(nullif(x ->> 'title', ''), '—'), '; ')
                from (select x from jsonb_array_elements(v_new) x limit 3) y), 2000)
            || case when v_n > 3 then ' and ' || (v_n - 3) || ' more.' else '.' end,
          '/actions');
      end if;
      v_sent := v_sent + least(v_n, 1);
    end loop;
  end loop;

  delete from private.action_alerts where sent_at < now() - interval '30 days';
  delete from public.action_item_states where updated_at < now() - interval '30 days'
    and (snoozed_until is null or snoozed_until < now());
  return v_sent;
end;
$$;
revoke all on function private.action_escalation_sweep() from public, anon, authenticated;
comment on function private.action_escalation_sweep() is
  'Every 15 minutes (pg_cron): alert people with actions.escalations about urgent items open longer than the business allows. Reads each person''s Action Centre as them.';

-- Scheduled job (pg_cron approved by the owner 04/12/2026) ---------------------------
create extension if not exists pg_cron with schema pg_catalog;
grant usage on schema cron to postgres;
select cron.unschedule(jobid) from cron.job where jobname = 'action-escalations';
select cron.schedule('action-escalations', '*/15 * * * *', 'select private.action_escalation_sweep()');
