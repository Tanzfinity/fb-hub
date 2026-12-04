-- Taventra Hub · Phase 7B · Audit functions. Signed-in users have no INSERT, UPDATE or
-- DELETE grants on the audit tables: every change goes through these functions, which
-- check the module, the permission and the property, and keep submitted audits fixed.
--
--  * au_save_template: managers save a template; changed questions or pass mark
--    publish a new immutable version.
--  * au_set_template_archived
--  * au_start_run / au_record_answer / au_submit_run: the auditor walks round, answers
--    pass / fail / not applicable (append-only, the latest answer counts, device ids make
--    retries safe) and submits. Submitting scores the audit and turns every failed point
--    into a corrective action with an owner and a due date.
--  * au_approve_run: a manager who did not carry out the audit signs it off.
--  * au_cancel_run: an audit still in progress can be cancelled (it stays on record).
--  * au_manage_action / au_set_action_status: managers reassign and re-date actions;
--    the owner (or a manager) marks one done with what was done; managers cancel or reopen.
--  * au_schedule: which audits are due at which property (runs as the caller).

create or replace function private.au_can(p_org uuid, p_location uuid, p_perm text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.module_member(p_org, 'audits')
    and private.has_permission(p_org, p_perm)
    and case when p_location is null then private.has_permission(p_org, 'locations.access_all')
             else private.can_access_location(p_org, p_location) end;
$$;
revoke all on function private.au_can(uuid, uuid, text) from public;

-- Normalised questions of a version, to tell whether a save changes anything.
create or replace function private.au_version_questions(p_version uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'section', q.section, 'label', q.label, 'guidance', q.guidance, 'weight', q.weight,
           'critical', q.critical, 'photo_on_fail', q.photo_on_fail) order by q.position), '[]'::jsonb)
  from public.au_questions q where q.version_id = p_version;
$$;
revoke all on function private.au_version_questions(uuid) from public;

-- The answer that counts for each question of an audit (the latest), with the question.
create or replace function private.au_latest_answers(p_run uuid)
returns table (question_id uuid, result text, note text, photo_path text, action_owner uuid,
               action_due_on date, label text, weight smallint, critical boolean, photo_on_fail boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select q.id, a.result, a.note, a.photo_path, a.action_owner, a.action_due_on, q.label, q.weight, q.critical,
         q.photo_on_fail
  from public.au_runs r
  join public.au_questions q on q.version_id = r.version_id
  left join lateral (
    select x.result, x.note, x.photo_path, x.action_owner, x.action_due_on
    from public.au_answers x where x.run_id = r.id and x.question_id = q.id
    order by x.answered_at desc, x.received_at desc limit 1
  ) a on true
  where r.id = p_run;
$$;
revoke all on function private.au_latest_answers(uuid) from public;

create or replace function public.au_save_template(
  p_organisation_id uuid, p_template_id uuid, p_location_id uuid, p_name text, p_description text,
  p_category text, p_pass_mark integer, p_frequency text, p_questions jsonb
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  t public.au_templates;
  v_id uuid := p_template_id;
  v_name text := btrim(coalesce(p_name, ''));
  v_description text := nullif(btrim(coalesce(p_description, '')), '');
  v_questions jsonb := '[]'::jsonb;
  v_item jsonb;
  v_section text;
  v_label text;
  v_guidance text;
  v_weight integer;
  v_version uuid;
  v_version_no integer;
  v_old_pass smallint;
begin
  if not private.au_can(p_organisation_id, p_location_id, 'audits.manage') then
    if p_location_id is null and private.module_member(p_organisation_id, 'audits')
       and private.has_permission(p_organisation_id, 'audits.manage') then
      raise exception 'Only someone who works at every property can make a template for all properties.' using errcode = '42501';
    end if;
    raise exception 'You cannot change audit templates here.' using errcode = '42501';
  end if;
  if p_template_id is not null then
    select * into t from public.au_templates
      where id = p_template_id and organisation_id = p_organisation_id for update;
    if t.id is null or not private.au_can(p_organisation_id, t.location_id, 'audits.manage') then
      raise exception 'You cannot change this template.' using errcode = '42501';
    end if;
  end if;
  if char_length(v_name) not between 2 and 120 then
    raise exception 'Give the template a name (2 to 120 characters).' using errcode = 'P0001';
  end if;
  if char_length(v_description) > 1000 then
    raise exception 'The description is too long.' using errcode = 'P0001';
  end if;
  if p_category not in ('brand_standards', 'food_hygiene', 'health_safety', 'bar_cellar', 'housekeeping', 'other') then
    raise exception 'Choose a type of audit.' using errcode = 'P0001';
  end if;
  if p_frequency not in ('none', 'weekly', 'fortnightly', 'monthly', 'quarterly') then
    raise exception 'Choose how often it is done.' using errcode = 'P0001';
  end if;
  if p_pass_mark is null or p_pass_mark not between 0 and 100 then
    raise exception 'The pass mark must be between 0%% and 100%%.' using errcode = 'P0001';
  end if;
  if jsonb_typeof(p_questions) is distinct from 'array'
     or jsonb_array_length(p_questions) not between 1 and 200 then
    raise exception 'Add between 1 and 200 questions.' using errcode = 'P0001';
  end if;

  for v_item in select value from jsonb_array_elements(p_questions) loop
    v_section := btrim(coalesce(v_item ->> 'section', ''));
    v_label := btrim(coalesce(v_item ->> 'label', ''));
    v_guidance := nullif(btrim(coalesce(v_item ->> 'guidance', '')), '');
    v_weight := coalesce((v_item ->> 'weight')::integer, 1);
    if char_length(v_section) not between 1 and 80 then
      raise exception 'Every question needs a section (up to 80 characters).' using errcode = 'P0001';
    end if;
    if char_length(v_label) not between 2 and 300 then
      raise exception 'Every question needs wording (2 to 300 characters).' using errcode = 'P0001';
    end if;
    if char_length(v_guidance) > 500 then
      raise exception 'Guidance must be 500 characters or fewer.' using errcode = 'P0001';
    end if;
    if v_weight not between 1 and 10 then
      raise exception 'Weights must be between 1 and 10.' using errcode = 'P0001';
    end if;
    v_questions := v_questions || jsonb_build_array(jsonb_build_object(
      'section', v_section, 'label', v_label, 'guidance', v_guidance, 'weight', v_weight,
      'critical', coalesce((v_item ->> 'critical')::boolean, false),
      'photo_on_fail', coalesce((v_item ->> 'photo_on_fail')::boolean, false)));
  end loop;

  if v_id is null then
    insert into public.au_templates (organisation_id, location_id, name, description, category, pass_mark,
                                     frequency, created_by)
    values (p_organisation_id, p_location_id, v_name, v_description, p_category, p_pass_mark,
            p_frequency, (select auth.uid()))
    returning id into v_id;
  else
    update public.au_templates set
      location_id = p_location_id, name = v_name, description = v_description, category = p_category,
      pass_mark = p_pass_mark, frequency = p_frequency, updated_at = now()
    where id = v_id;
  end if;

  select v.pass_mark into v_old_pass from public.au_template_versions v where v.id = t.current_version_id;
  if t.current_version_id is null or v_old_pass is distinct from p_pass_mark::smallint
     or private.au_version_questions(t.current_version_id) is distinct from v_questions then
    select coalesce(max(version_no), 0) + 1 into v_version_no from public.au_template_versions where template_id = v_id;
    insert into public.au_template_versions (organisation_id, template_id, version_no, pass_mark, created_by)
    values (p_organisation_id, v_id, v_version_no, p_pass_mark, (select auth.uid()))
    returning id into v_version;
    insert into public.au_questions (organisation_id, version_id, position, section, label, guidance, weight,
                                     critical, photo_on_fail)
    select p_organisation_id, v_version, (e.ord - 1)::integer, e.q ->> 'section', e.q ->> 'label', e.q ->> 'guidance',
           (e.q ->> 'weight')::smallint, (e.q ->> 'critical')::boolean, (e.q ->> 'photo_on_fail')::boolean
    from jsonb_array_elements(v_questions) with ordinality as e(q, ord);
    update public.au_templates set current_version_id = v_version where id = v_id;
  end if;
  return v_id;
end;
$$;

create or replace function public.au_set_template_archived(p_template uuid, p_archived boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  t public.au_templates;
begin
  select * into t from public.au_templates where id = p_template for update;
  if t.id is null or not private.au_can(t.organisation_id, t.location_id, 'audits.manage') then
    raise exception 'You cannot change this template.' using errcode = '42501';
  end if;
  update public.au_templates
    set archived_at = case when p_archived then coalesce(archived_at, now()) end, updated_at = now()
    where id = t.id;
end;
$$;

create or replace function public.au_start_run(p_template uuid, p_location uuid, p_client_id uuid default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  t public.au_templates;
  v_id uuid;
begin
  select * into t from public.au_templates where id = p_template;
  if t.id is null or p_location is null
     or not (private.au_can(t.organisation_id, p_location, 'audits.conduct')
             or private.au_can(t.organisation_id, p_location, 'audits.manage')) then
    raise exception 'You cannot carry out this audit here.' using errcode = '42501';
  end if;
  if p_client_id is not null then
    select id into v_id from public.au_runs
      where organisation_id = t.organisation_id and client_id = p_client_id and started_by = (select auth.uid());
    if v_id is not null then
      return v_id;
    end if;
  end if;
  if t.archived_at is not null or t.current_version_id is null then
    raise exception 'This template is no longer in use.' using errcode = 'P0001';
  end if;
  if t.location_id is not null and t.location_id <> p_location then
    raise exception 'This template is for a different property.' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.locations l where l.id = p_location and l.archived_at is not null) then
    raise exception 'That property is archived.' using errcode = 'P0001';
  end if;
  insert into public.au_runs (organisation_id, location_id, template_id, version_id, client_id, started_by)
  values (t.organisation_id, p_location, t.id, t.current_version_id, p_client_id, (select auth.uid()))
  returning id into v_id;
  return v_id;
end;
$$;

create or replace function public.au_record_answer(
  p_run uuid, p_question uuid, p_result text, p_note text, p_photo_path text,
  p_action_owner uuid, p_action_due_on date, p_client_id uuid, p_answered_at timestamptz default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.au_runs;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_at timestamptz := coalesce(p_answered_at, now());
begin
  if p_client_id is null then
    raise exception 'Missing device id.' using errcode = 'P0001';
  end if;
  select * into r from public.au_runs where id = p_run for share;
  if r.id is null or r.started_by is distinct from (select auth.uid())
     or not private.module_member(r.organisation_id, 'audits') then
    raise exception 'You cannot answer this audit.' using errcode = '42501';
  end if;
  -- A retry of an answer already saved does nothing.
  if exists (select 1 from public.au_answers a where a.client_id = p_client_id and a.run_id = r.id) then
    return;
  end if;
  if r.status <> 'in_progress' then
    raise exception 'This audit has already been submitted.' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.au_questions q where q.id = p_question and q.version_id = r.version_id) then
    raise exception 'This question does not belong to this audit.' using errcode = 'P0001';
  end if;
  if p_result not in ('pass', 'fail', 'na') then
    raise exception 'Choose pass, fail or not applicable.' using errcode = 'P0001';
  end if;
  if char_length(v_note) > 1000 then
    raise exception 'That note is too long.' using errcode = 'P0001';
  end if;
  if v_at > now() + interval '5 minutes' then
    raise exception 'The device clock looks wrong. Please check the time on this device.' using errcode = 'P0001';
  end if;
  if v_at < now() - interval '72 hours' or v_at < r.started_at - interval '5 minutes' then
    raise exception 'This answer is too old to record.' using errcode = 'P0001';
  end if;
  if p_photo_path is not null
     and p_photo_path !~ ('^' || r.organisation_id::text || '/' || (select auth.uid())::text || '/[0-9a-f-]{36}\.jpg$') then
    raise exception 'That photo could not be attached.' using errcode = 'P0001';
  end if;
  if p_result = 'fail' then
    if p_action_owner is not null and not private.can_own_incident(r.organisation_id, r.location_id, p_action_owner) then
      raise exception 'That person does not work at this property.' using errcode = 'P0001';
    end if;
    if p_action_due_on is not null and p_action_due_on < private.org_today(r.organisation_id) then
      raise exception 'The due date cannot be in the past.' using errcode = 'P0001';
    end if;
  end if;

  insert into public.au_answers (client_id, organisation_id, run_id, question_id, result, note, photo_path,
                                 action_owner, action_due_on, answered_by, answered_at, received_at)
  values (p_client_id, r.organisation_id, r.id, p_question, p_result, v_note, p_photo_path,
          case when p_result = 'fail' then p_action_owner end,
          case when p_result = 'fail' then p_action_due_on end,
          (select auth.uid()), v_at, now())
  on conflict (client_id) do nothing;
end;
$$;

create or replace function public.au_submit_run(p_run uuid, p_summary text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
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
$$;

create or replace function public.au_approve_run(p_run uuid, p_note text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.au_runs;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_template text;
begin
  select * into r from public.au_runs where id = p_run for update;
  if r.id is null or not private.au_can(r.organisation_id, r.location_id, 'audits.manage') then
    raise exception 'You cannot approve this audit.' using errcode = '42501';
  end if;
  if r.status <> 'submitted' then
    raise exception 'Only a submitted audit can be approved.' using errcode = 'P0001';
  end if;
  if r.started_by = (select auth.uid()) then
    raise exception 'Someone other than the auditor must approve it.' using errcode = 'P0001';
  end if;
  if char_length(v_note) > 1000 then
    raise exception 'That note is too long.' using errcode = 'P0001';
  end if;
  update public.au_runs set status = 'approved', approved_by = (select auth.uid()), approved_at = now(),
    approval_note = v_note
  where id = r.id;
  if r.started_by is not null then
    select name into v_template from public.au_templates where id = r.template_id;
    perform private.notify(r.organisation_id, r.started_by, 'audit.approved',
      'Audit approved: ' || v_template, coalesce(v_note, ''), '/audits/runs/' || r.id);
  end if;
end;
$$;

create or replace function public.au_cancel_run(p_run uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.au_runs;
begin
  select * into r from public.au_runs where id = p_run for update;
  if r.id is null or not (
       (r.started_by = (select auth.uid()) and private.module_member(r.organisation_id, 'audits'))
       or private.au_can(r.organisation_id, r.location_id, 'audits.manage')) then
    raise exception 'You cannot cancel this audit.' using errcode = '42501';
  end if;
  if r.status <> 'in_progress' then
    raise exception 'Only an audit in progress can be cancelled.' using errcode = 'P0001';
  end if;
  update public.au_runs set status = 'cancelled', cancelled_by = (select auth.uid()), cancelled_at = now()
  where id = r.id;
end;
$$;

create or replace function public.au_manage_action(p_action uuid, p_assigned_to uuid, p_due_on date)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  a public.au_actions;
begin
  select * into a from public.au_actions where id = p_action for update;
  if a.id is null or not private.au_can(a.organisation_id, a.location_id, 'audits.manage') then
    raise exception 'You cannot change this action.' using errcode = '42501';
  end if;
  if a.status <> 'open' then
    raise exception 'Reopen the action before changing it.' using errcode = 'P0001';
  end if;
  if p_assigned_to is null then
    raise exception 'Choose who owns this action.' using errcode = 'P0001';
  end if;
  if p_due_on is null then
    raise exception 'Choose a due date.' using errcode = 'P0001';
  end if;
  if p_assigned_to is distinct from a.assigned_to
     and not private.can_own_incident(a.organisation_id, a.location_id, p_assigned_to) then
    raise exception 'That person does not work at this property.' using errcode = 'P0001';
  end if;
  if p_due_on is distinct from a.due_on and p_due_on < private.org_today(a.organisation_id) then
    raise exception 'The due date cannot be in the past.' using errcode = 'P0001';
  end if;
  update public.au_actions set assigned_to = p_assigned_to, due_on = p_due_on, updated_at = now()
  where id = a.id;
  if p_assigned_to is distinct from a.assigned_to and p_assigned_to is distinct from (select auth.uid()) then
    perform private.notify(a.organisation_id, p_assigned_to, 'audit.action_assigned',
      'An audit action for you', a.title, '/audits/actions/' || a.id);
  end if;
end;
$$;

create or replace function public.au_set_action_status(
  p_action uuid, p_status text, p_note text default null, p_photo_path text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  a public.au_actions;
  v_manager boolean;
  v_owner boolean;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_auditor uuid;
begin
  select * into a from public.au_actions where id = p_action for update;
  if a.id is null then
    raise exception 'You cannot change this action.' using errcode = '42501';
  end if;
  v_manager := private.au_can(a.organisation_id, a.location_id, 'audits.manage');
  v_owner := a.assigned_to = (select auth.uid()) and private.module_member(a.organisation_id, 'audits');
  if not v_manager and not v_owner then
    raise exception 'You cannot change this action.' using errcode = '42501';
  end if;
  if p_status not in ('open', 'done', 'cancelled') then
    raise exception 'Choose a status.' using errcode = 'P0001';
  end if;
  if p_status = a.status then
    return;
  end if;
  if not v_manager and (p_status <> 'done' or a.status <> 'open') then
    raise exception 'Only a manager can cancel or reopen an action.' using errcode = '42501';
  end if;
  if p_status in ('done', 'cancelled') and (v_note is null or char_length(v_note) < 3) then
    raise exception '%', case when p_status = 'done' then 'Say what was done.' else 'Give a reason for cancelling.' end
      using errcode = 'P0001';
  end if;
  if char_length(v_note) > 2000 then
    raise exception 'That note is too long.' using errcode = 'P0001';
  end if;
  if p_photo_path is not null and (p_status <> 'done'
     or p_photo_path !~ ('^' || a.organisation_id::text || '/' || (select auth.uid())::text || '/[0-9a-f-]{36}\.jpg$')) then
    raise exception 'That photo could not be attached.' using errcode = 'P0001';
  end if;

  update public.au_actions set
    status = p_status,
    closed_note = case when p_status = 'open' then null else v_note end,
    photo_path = case when p_status = 'done' then p_photo_path end,
    closed_by = case when p_status = 'open' then null else (select auth.uid()) end,
    closed_at = case when p_status = 'open' then null else now() end,
    updated_at = now()
  where id = a.id;

  if p_status = 'done' then
    select started_by into v_auditor from public.au_runs where id = a.run_id;
    if v_auditor is not null and v_auditor is distinct from (select auth.uid()) then
      perform private.notify(a.organisation_id, v_auditor, 'audit.action_done',
        left('Audit action done: ' || a.title, 200), v_note, '/audits/actions/' || a.id);
    end if;
  end if;
end;
$$;

-- Which audits are due where: every template with a frequency, at each property it
-- applies to that the caller can see. Never done → due from the day the template was made.
create or replace function public.au_schedule(p_organisation_id uuid)
returns table (template_id uuid, template_name text, category text, frequency text, location_id uuid,
               location_name text, last_submitted_at timestamptz, last_score numeric, last_passed boolean,
               next_due_on date, in_progress_run uuid)
language sql
stable
set search_path = ''
as $$
  select t.id, t.name, t.category, t.frequency, l.id, l.name, last.submitted_at, last.score_pct, last.passed,
         coalesce(((last.submitted_at at time zone coalesce(o.timezone, 'Europe/London'))::date + step.span)::date,
                  (t.created_at at time zone coalesce(o.timezone, 'Europe/London'))::date),
         open_run.id
  from public.au_templates t
  join public.organisations o on o.id = t.organisation_id
  cross join lateral (select case t.frequency when 'weekly' then interval '7 days'
                        when 'fortnightly' then interval '14 days' when 'monthly' then interval '1 month'
                        else interval '3 months' end as span) step
  join public.locations l on l.organisation_id = t.organisation_id and l.archived_at is null
    and (t.location_id is null or l.id = t.location_id)
  left join lateral (
    select r.submitted_at, r.score_pct, r.passed from public.au_runs r
    where r.template_id = t.id and r.location_id = l.id and r.status in ('submitted', 'approved')
    order by r.submitted_at desc limit 1
  ) last on true
  left join lateral (
    select r.id from public.au_runs r
    where r.template_id = t.id and r.location_id = l.id and r.status = 'in_progress'
    order by r.started_at desc limit 1
  ) open_run on true
  where t.organisation_id = p_organisation_id and t.archived_at is null and t.frequency <> 'none'
    and t.current_version_id is not null
    and private.can_access_location(t.organisation_id, l.id);
$$;

revoke all on function public.au_save_template(uuid, uuid, uuid, text, text, text, integer, text, jsonb) from public, anon;
revoke all on function public.au_set_template_archived(uuid, boolean) from public, anon;
revoke all on function public.au_start_run(uuid, uuid, uuid) from public, anon;
revoke all on function public.au_record_answer(uuid, uuid, text, text, text, uuid, date, uuid, timestamptz) from public, anon;
revoke all on function public.au_submit_run(uuid, text) from public, anon;
revoke all on function public.au_approve_run(uuid, text) from public, anon;
revoke all on function public.au_cancel_run(uuid) from public, anon;
revoke all on function public.au_manage_action(uuid, uuid, date) from public, anon;
revoke all on function public.au_set_action_status(uuid, text, text, text) from public, anon;
revoke all on function public.au_schedule(uuid) from public, anon;
grant execute on function public.au_save_template(uuid, uuid, uuid, text, text, text, integer, text, jsonb) to authenticated;
grant execute on function public.au_set_template_archived(uuid, boolean) to authenticated;
grant execute on function public.au_start_run(uuid, uuid, uuid) to authenticated;
grant execute on function public.au_record_answer(uuid, uuid, text, text, text, uuid, date, uuid, timestamptz) to authenticated;
grant execute on function public.au_submit_run(uuid, text) to authenticated;
grant execute on function public.au_approve_run(uuid, text) to authenticated;
grant execute on function public.au_cancel_run(uuid) to authenticated;
grant execute on function public.au_manage_action(uuid, uuid, date) to authenticated;
grant execute on function public.au_set_action_status(uuid, text, text, text) to authenticated;
grant execute on function public.au_schedule(uuid) to authenticated;
