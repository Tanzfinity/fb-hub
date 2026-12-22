-- Taventra Hub · Notifications: department managers hear about their departments' work only.
--
-- Records with no department (out-of-range readings, food safety actions, repairs, audits to approve,
-- licence dates) were sent to everyone at the property with the permission. For people whose home is
-- a department they now follow the Action Centre's list (private.action_kind_departments(),
-- 20261222230010), so the bell and the Action Centre agree. Everyone else is told as before, and so
-- is anyone a record is given to. A repair or food safety alert at a property with no department
-- that deals with it still goes to everyone there with the permission. Notifications already sent are not touched.
--
-- Not changed, because their recipients already follow the department or are named people:
-- handovers, issues, shift claims and swaps, late and missed clock-ins (members_with_permission_in),
-- leave (leave_request_managers), briefings (briefing_audience), tasks, events, stocktakes,
-- escalations (read each person's own Action Centre) and items given to someone.
--
-- Only the recipient query of each function below changes. Previous definitions:
-- checklist_response_after_insert in 20261202010654_titles_and_demo_seed_fix.sql, fs_open_action in
-- 20261203112400_p5b_food_safety.sql, mt_job_after_insert in 20261204155658_p7a_maintenance_tables.sql,
-- au_submit_run in 20261204174620_p7b_audit_functions.sql, reg_licence_reminders in
-- 20261213003400_reg_attention.sql.
-- Roll back: docs/rollback/2026-12-22-department-home-action-centre.sql.

-- People with a permission at a property, less department managers whose departments do not deal
-- with that kind of Action Centre item.
create or replace function private.members_to_tell(p_org uuid, p_perm text, p_loc uuid, p_item_kind text)
returns setof uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_user uuid;
  v_departments text[] := coalesce(
    (select k.departments from private.action_kind_departments() k where k.kind = p_item_kind), '{}');
  v_scoped boolean;
  v_deals boolean;
  v_closed boolean;
  v_places uuid[];
begin
  for v_user in select u from private.members_with_permission(p_org, p_perm, p_loc) u loop
    select count(*) > 0,
           coalesce(bool_or(s.kind = any (v_departments) and (p_loc is null or s.location_id = p_loc)), false),
           coalesce(bool_or(s.kind = 'none'), false), array_agg(distinct s.location_id)
      into v_scoped, v_deals, v_closed, v_places
    from private.person_department_scope(p_org, v_user) s;
    if v_scoped and not v_deals and not v_closed and 'fallback' = any (v_departments) then
      v_deals := exists (select 1 from private.uncovered_places(p_org, v_places) p
                         where p.kind = p_item_kind and (p_loc is null or p.location_id = p_loc));
    end if;
    if not v_scoped or v_deals then
      return next v_user;
    end if;
  end loop;
end;
$$;
revoke all on function private.members_to_tell(uuid, text, uuid, text) from public, anon, authenticated;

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

  for v_user in select * from private.members_to_tell(new.organisation_id, 'actions.resolve', v_run.location_id, 'corrective_action') loop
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
  for v_user in select * from private.members_to_tell(p_org, 'actions.resolve', p_location, 'corrective_action') loop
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
  for v_user in select * from private.members_to_tell(new.organisation_id, 'maintenance.manage', new.location_id, 'maintenance_urgent') loop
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

  for v_user in select * from private.members_to_tell(r.organisation_id, 'audits.manage', r.location_id, 'audit_approval') loop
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
    from private.members_to_tell(r.organisation_id, 'regulatory.licences', r.location_id, 'reg_licence_due') u;
    insert into public.reg_licence_events (organisation_id, licence_id, kind, snapshot)
    values (r.organisation_id, r.id, r.kind, jsonb_build_object('on', r.on_date, 'days_left', r.days_left));
    v_sent := v_sent + 1;
  end loop;
  return v_sent;
end;
$function$;
