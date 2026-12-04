-- Bug scan, second round (04/12/2026).
-- 1. Action Centre: one item per day / period / property ---------------------------
-- Overdue checklists, missing temperatures and missed cleaning used the template,
-- equipment or cleaning-task id, which repeats every day (and, for an org-wide
-- template, at every property). The escalation alert therefore fired once and then
-- stayed silent for 30 days, today's owner and snooze carried over to tomorrow, and
-- an org-wide template overdue at two properties produced two items with one id.
-- These kinds now use an id derived from the item and its day or period (and
-- property), so each occurrence is its own item.
create or replace function public.action_items(p_organisation_id uuid)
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
         '/checklists',
         md5('checklist_overdue:' || tc.template_id || ':' || tc.location_id || ':'
             || private.org_today(p_organisation_id))::uuid,
         tc.location_id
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
         ((c.period_end + 1)::timestamp at time zone org.tz), '/food-safety/cleaning',
         md5('cleaning_missed:' || c.task_id || ':' || c.period_start)::uuid, c.location_id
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
         ((private.org_today(p_organisation_id) + time '12:00') at time zone org.tz), '/food-safety',
         md5('temperature_missing:' || e.id || ':' || private.org_today(p_organisation_id))::uuid, e.location_id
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

-- 2. Action Centre owners and snoozes only through public.set_action_item() ---------
-- Managers could insert rows directly (any kind, ref and title, given to another
-- manager), skipping the check that the item exists and is visible to them, and
-- sending an "Over to you: <any text>" notification.
create or replace function public.set_action_item(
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

  perform set_config('taventra.action_item_write', 'on', true);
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
  perform set_config('taventra.action_item_write', '', true);
end;
$$;
revoke all on function public.set_action_item(uuid, text, uuid, text, uuid, timestamptz, text) from public, anon;
grant execute on function public.set_action_item(uuid, text, uuid, text, uuid, timestamptz, text) to authenticated;

create or replace function private.action_item_state_via_rpc()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user in ('authenticated', 'anon')
     and coalesce(current_setting('taventra.action_item_write', true), '') <> 'on' then
    raise exception 'Use the Action Centre to take, give or snooze items.' using errcode = '42501';
  end if;
  return new;
end;
$$;
revoke all on function private.action_item_state_via_rpc() from public, anon, authenticated;
create trigger action_item_state_via_rpc before insert or update on public.action_item_states
  for each row execute function private.action_item_state_via_rpc();

