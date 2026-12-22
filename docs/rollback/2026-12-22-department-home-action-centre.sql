-- ROLLBACK ORDER for the department home work of 22/12/2026. Put the previous version of the app back
-- first, then run only as far down this list as needed, always from the top:
--   0. 2026-12-22-action-centre-one-part-at-a-time.sql (only if that migration is live)
--   1. 2026-12-22-department-home-audits-food-safety.sql
--   2. 2026-12-22-department-home-rota-templates.sql
--   3. 2026-12-22-department-home-security-fixes.sql
--   4. 2026-12-22-department-home-alerts.sql
--   5. 2026-12-22-department-home-checklists.sql
--   6. 2026-12-22-spa-diary-board.sql
--   7. 2026-12-22-department-home-other-limits.sql
--   8. 2026-12-22-department-home-action-centre.sql
--   9. 2026-12-22-department-home-events-housekeeping.sql
--  10. 2026-12-22-department-home-rota-privacy.sql
--  11. 2026-12-22-department-home-spa.sql
-- This file is number 8.
--
-- Taventra Hub · Roll back of the department home's Action Centre part:
--   20261222230000_action_centre_helpers_speed.sql
--   20261222230010_action_centre_departments.sql
--   20261222230020_department_notifications.sql
--   20261222230030_search_workspace_departments.sql
-- Puts back the earlier definitions exactly (read from the database before those migrations) and
-- drops the functions they added. No table or data changes. Run it in one transaction, and only
-- when no later migration uses these functions. The app works with or without it.

begin;

CREATE OR REPLACE FUNCTION public.action_items(p_organisation_id uuid)
 RETURNS TABLE(kind text, severity integer, title text, detail text, due_at timestamp with time zone, link text, ref_id uuid, location_id uuid)
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
 SET jit TO 'off'
 SET plan_cache_mode TO 'force_generic_plan'
AS $function$
begin
  return query select * from private.action_items_for(p_organisation_id, null);
end;
$function$;

CREATE OR REPLACE FUNCTION private.action_centre_for(p_org uuid, p_kinds text[])
 RETURNS TABLE(kind text, base_severity integer, severity integer, escalated boolean, title text, detail text, due_at timestamp with time zone, link text, ref_id uuid, location_id uuid, owner_id uuid, owner_name text, snoozed_until timestamp with time zone, snooze_note text)
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
#variable_conflict use_column
begin
  return query
  with cfg as (
    select coalesce((select s.raise_after_hours from public.action_settings s where s.organisation_id = p_org), 4) as raise_h
  )
  select i.kind, i.severity,
         case when e.esc then greatest(i.severity - 1, 1) else i.severity end,
         e.esc, i.title, i.detail, i.due_at, i.link, i.ref_id, i.location_id,
         st.owner_id, coalesce(p.preferred_name, p.full_name, p.email),
         case when st.snoozed_until > now() then st.snoozed_until end,
         case when st.snoozed_until > now() then st.snooze_note end
  from private.action_items_for(p_org, p_kinds) i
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
end;
$function$;

CREATE OR REPLACE FUNCTION private.checklist_response_after_insert()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_item public.checklist_items;
  v_run public.checklist_runs;
  v_template_name text;
  v_title text;
  v_action uuid;
  v_user uuid;
begin
  if not new.is_out_of_range then
    return new;
  end if;
  select * into v_item from public.checklist_items where id = new.item_id;
  select * into v_run from public.checklist_runs where id = new.run_id;
  select name into v_template_name from public.checklist_templates where id = v_run.template_id;

  v_title := left(format('%s: %s%s (safe range %s to %s%s)', v_item.label, new.value_number,
    coalesce(v_item.unit, ''), coalesce(v_item.min_value::text, '…'), coalesce(v_item.max_value::text, '…'),
    coalesce(v_item.unit, '')), 200);

  insert into public.corrective_actions (organisation_id, location_id, source_type, source_id, title, details, created_by)
  values (new.organisation_id, v_run.location_id, 'checklist', new.id, v_title,
          left(format('Recorded during "%s". %s', v_template_name, coalesce(new.comment, '')), 2000), new.responded_by)
  returning id into v_action;

  for v_user in select * from private.members_with_permission(new.organisation_id, 'actions.resolve', v_run.location_id) loop
    perform private.notify(new.organisation_id, v_user, 'corrective_action.created',
      'Out-of-range reading', v_title, '/actions');
  end loop;
  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION private.fs_open_action(p_org uuid, p_location uuid, p_source text, p_source_id uuid, p_title text, p_details text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_action uuid;
  v_user uuid;
begin
  insert into public.corrective_actions (organisation_id, location_id, source_type, source_id, title, details, created_by)
  values (p_org, p_location, p_source, p_source_id, left(p_title, 200), left(p_details, 2000), (select auth.uid()))
  returning id into v_action;
  for v_user in select * from private.members_with_permission(p_org, 'actions.resolve', p_location) loop
    perform private.notify(p_org, v_user, 'corrective_action.created', left(p_title, 200),
      left(coalesce(p_details, ''), 2000), '/actions');
  end loop;
  return v_action;
end;
$function$;

CREATE OR REPLACE FUNCTION private.mt_job_after_insert()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_user uuid;
  v_location text;
  v_urgent boolean := new.priority in ('high', 'urgent');
begin
  if new.kind <> 'fault' then
    return new;
  end if;
  select name into v_location from public.locations where id = new.location_id;
  for v_user in select * from private.members_with_permission(new.organisation_id, 'maintenance.manage', new.location_id) loop
    continue when v_user = new.reported_by;
    perform private.notify(new.organisation_id, v_user,
      case when v_urgent then 'maintenance.reported_urgent' else 'maintenance.reported' end,
      format('%sNew fault at %s: %s', case when v_urgent then 'Urgent · ' else '' end, v_location, new.title),
      coalesce(new.details, ''), '/maintenance/' || new.id);
  end loop;
  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION public.au_submit_run(p_run uuid, p_summary text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  r public.au_runs;
  v_summary text := nullif(btrim(coalesce(p_summary, '')), '');
  v_pass_mark smallint;
  v_missing integer;
  v_no_photo integer;
  v_possible integer;
  v_scored integer;
  v_pct numeric(5, 2);
  v_critical boolean;
  v_passed boolean;
  v_today date;
  v_template text;
  v_location text;
  v_actions integer;
  v_owner record;
  v_user uuid;
begin
  select * into r from public.au_runs where id = p_run for update;
  if r.id is null or r.started_by is distinct from (select auth.uid())
     or not private.module_member(r.organisation_id, 'audits') then
    raise exception 'Only the person carrying out this audit can submit it.' using errcode = '42501';
  end if;
  if r.status <> 'in_progress' then
    raise exception 'This audit has already been submitted.' using errcode = 'P0001';
  end if;
  if char_length(v_summary) > 2000 then
    raise exception 'The summary is too long.' using errcode = 'P0001';
  end if;

  select count(*) filter (where result is null),
         count(*) filter (where result = 'fail' and photo_on_fail and photo_path is null),
         coalesce(sum(weight) filter (where result in ('pass', 'fail')), 0),
         coalesce(sum(weight) filter (where result = 'pass'), 0),
         coalesce(bool_or(result = 'fail' and critical), false)
    into v_missing, v_no_photo, v_possible, v_scored, v_critical
  from private.au_latest_answers(r.id);
  if v_missing > 0 then
    raise exception 'Answer every question first (% left).', v_missing using errcode = 'P0001';
  end if;
  if v_no_photo > 0 then
    raise exception 'Add a photo to each failed point that needs one (% left).', v_no_photo using errcode = 'P0001';
  end if;
  if v_possible = 0 then
    raise exception 'At least one question must be a pass or a fail.' using errcode = 'P0001';
  end if;

  select pass_mark into v_pass_mark from public.au_template_versions where id = r.version_id;
  v_pct := round(100.0 * v_scored / v_possible, 2);
  v_passed := v_pct >= v_pass_mark and not v_critical;
  v_today := private.org_today(r.organisation_id);

  update public.au_runs set
    status = 'submitted', submitted_at = now(), summary = v_summary, points_possible = v_possible,
    points_scored = v_scored, score_pct = v_pct, pass_mark = v_pass_mark, critical_failed = v_critical,
    passed = v_passed
  where id = r.id;

  -- Every failed point becomes a corrective action. With no owner chosen, the auditor
  -- owns it; with no date, it is due tomorrow (critical) or in a week.
  insert into public.au_actions (organisation_id, location_id, run_id, question_id, title, details, critical,
                                 assigned_to, due_on)
  select r.organisation_id, r.location_id, r.id, l.question_id, l.label, l.note, l.critical,
         coalesce(l.action_owner, r.started_by),
         coalesce(l.action_due_on, v_today + case when l.critical then 1 else 7 end)
  from private.au_latest_answers(r.id) l where l.result = 'fail';
  get diagnostics v_actions = row_count;

  select t.name into v_template from public.au_templates t where t.id = r.template_id;
  select l.name into v_location from public.locations l where l.id = r.location_id;

  for v_owner in
    select assigned_to, count(*) as n from public.au_actions
    where run_id = r.id and assigned_to is distinct from r.started_by and assigned_to is not null
    group by assigned_to
  loop
    perform private.notify(r.organisation_id, v_owner.assigned_to, 'audit.action_assigned',
      case when v_owner.n = 1 then 'An audit action for you' else format('%s audit actions for you', v_owner.n) end,
      format('%s at %s', v_template, v_location), '/audits/actions?view=mine');
  end loop;

  for v_user in select * from private.members_with_permission(r.organisation_id, 'audits.manage', r.location_id) loop
    continue when v_user = r.started_by;
    perform private.notify(r.organisation_id, v_user,
      case when v_passed then 'audit.submitted' else 'audit.failed' end,
      left(format('Audit to approve: %s at %s', v_template, v_location), 200),
      format('Score %s%%%s · %s', trim(to_char(v_pct, 'FM990.0')),
             case when v_passed then ' · passed' when v_critical then ' · critical failure' else ' · below the pass mark' end,
             case when v_actions = 1 then '1 action' else v_actions || ' actions' end),
      '/audits/runs/' || r.id);
  end loop;
end;
$function$;

CREATE OR REPLACE FUNCTION private.reg_licence_reminders(p_limit integer DEFAULT 500)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_sent integer := 0;
  r record;
begin
  for r in
    with lic as (
      select rl.id, rl.organisation_id, rl.location_id, rl.type, rl.reference, rl.expires_on, rl.next_date_on,
             l.name as location_name,
             (now() at time zone coalesce(o.timezone, 'Europe/London'))::date as today
      from public.reg_licences rl
      join public.organisations o on o.id = rl.organisation_id
      left join public.locations l on l.id = rl.location_id
      where rl.status not in ('surrendered', 'expired')
        and (rl.expires_on is not null or rl.next_date_on is not null)
    ), due as (
      select lic.*, d.on_date, d.on_date - lic.today as days_left,
             case when d.on_date - lic.today <= 14 then 'reminder_14' else 'reminder_60' end as kind
      from lic
      cross join lateral (select min(x.on_date) as on_date
                          from (values (lic.expires_on), (lic.next_date_on)) x(on_date)
                          where x.on_date >= lic.today) d
      where d.on_date <= lic.today + 60
    )
    select due.* from due
    where private.module_enabled(due.organisation_id, 'regulatory_intelligence')
      and not exists (select 1 from public.reg_licence_events e
                      where e.licence_id = due.id and e.kind = due.kind and e.snapshot ->> 'on' = due.on_date::text)
    order by due.on_date, due.id
    limit greatest(coalesce(p_limit, 500), 1)
  loop
    perform private.notify(r.organisation_id, u, 'regulatory.licence_due', 'Licence date coming up',
              coalesce(nullif(r.reference, ''), initcap(replace(r.type, '_', ' ')))
              || coalesce(' at ' || r.location_name, '') || ': '
              || case when r.on_date = r.expires_on then 'expires' else 'fee or renewal due' end
              || ' on ' || to_char(r.on_date, 'DD/MM/YYYY') || ' (' || r.days_left || ' days).',
              '/regulatory/licences/' || r.id, true)
    from private.members_with_permission(r.organisation_id, 'regulatory.licences', r.location_id) u;
    insert into public.reg_licence_events (organisation_id, licence_id, kind, snapshot)
    values (r.organisation_id, r.id, r.kind, jsonb_build_object('on', r.on_date, 'days_left', r.days_left));
    v_sent := v_sent + 1;
  end loop;
  return v_sent;
end;
$function$;

CREATE OR REPLACE FUNCTION public.search_workspace(p_org uuid, p_q text)
 RETURNS TABLE(kind text, id uuid, title text, detail text)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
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
$function$;

CREATE OR REPLACE FUNCTION private.rls_manageable_members(p_perm text)
 RETURNS SETOF uuid
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
#variable_conflict use_column
begin
  return query
  select target.id
  from public.memberships target
  where target.organisation_id in (select private.rls_permission_orgs(p_perm))
    and (
      target.organisation_id in (select private.rls_permission_orgs('locations.access_all'))
      or exists (
        select 1
        from public.employee_assignments mine
        join public.memberships me on me.id = mine.membership_id
          and me.user_id = (select auth.uid()) and me.status = 'active'
        join public.employee_assignments theirs on theirs.location_id = mine.location_id
        where theirs.membership_id = target.id
          and (mine.department_id is null
               or theirs.department_id = mine.department_id
               or target.organisation_id in (select private.rls_permission_orgs('departments.access_all')))
      )
    );
end;
$function$;

CREATE OR REPLACE FUNCTION private.person_module_ok(org uuid, person uuid, module text)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  return (
    select not coalesce((select md.department_scoped from public.modules md where md.key = module), true)
      or exists (
        select 1
        from public.memberships m
        where m.organisation_id = org and m.user_id = person and m.status = 'active'
          and (
            exists (select 1 from public.role_permissions rp where rp.role_id = m.role_id
                    and rp.permission_key in ('locations.access_all', 'departments.access_all'))
            or not exists (
              select 1 from public.employee_assignments ea
              join public.locations l on l.id = ea.location_id and l.archived_at is null
              left join public.departments d on d.id = ea.department_id
              where ea.membership_id = m.id and (ea.department_id is null or d.archived_at is null))
            or exists (
              select 1 from public.employee_assignments ea
              join public.locations l on l.id = ea.location_id and l.archived_at is null
              left join public.departments d on d.id = ea.department_id
              where ea.membership_id = m.id
                and (ea.department_id is null
                     or (d.archived_at is null
                         and (not exists (select 1 from public.department_modules dm
                                          where dm.department_id = ea.department_id)
                              or exists (select 1 from public.department_modules dm
                                         where dm.department_id = ea.department_id
                                           and dm.module_key = module)))))
          )
      )
  );
end;
$function$;

drop function private.members_to_tell(uuid, text, uuid, text);
drop function private.action_items_scoped(uuid, text[]);
drop function private.my_uncovered_places(uuid);
drop function private.uncovered_places(uuid, uuid[]);
drop function private.action_kind_departments();
drop function private.my_department_scope(uuid);
drop function private.person_department_scope(uuid, uuid);

commit;
