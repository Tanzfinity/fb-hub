-- Taventra Hub · Records without an owner are not everybody's (22/12/2026). CRITICAL.
-- Before: "assigned_to = auth.uid() and ..." is NULL, not false, when nobody is assigned, and
-- "if not v_manager and not v_owner" does not stop on NULL. 20261222160000 corrected this for repairs
-- (public.mt_set_job_status). An audit action without an owner could be closed the same way by any
-- member of the business, at any property, and a guard over a column that can be empty (never filled
-- in, or cleared when the person's account is deleted) had the fault in five more functions.
-- The repair function is set again here, unchanged, so that it is right whatever order the migrations
-- that touch it were applied in.
-- Now every one of these comparisons is coalesce(..., false): no owner means nobody's.
-- Every function in the database was searched for the fault; the "not your own"
-- checks (approving an audit, a count or a handover) are meant to pass on an empty name and stay.
-- Only the guards change. Previous definitions:
--   mt_set_job_status      20261222160000_mt_unassigned_job_status, patched by 20261222235040_maintenance_department_limits
--   au_set_action_status   20261204174620_p7b_audit_functions
--   ev_set_task_done       20261204201946_p7d_event_functions
--   au_cancel_run          20261204174620_p7b_audit_functions
--   st_cancel_stocktake    20261204190040_p7c_stock_functions
--   ev_withdraw_menu       20261205210100_ev_menus
--   fnb_add_refusal_note   20261213002400_fnb_refusals, patched by 20261222235020_refusals_department_limits
-- Rollback: none on purpose. docs/rollback/2026-12-22-department-home-security-fixes.sql leaves these
-- seven functions as they are here, and the other rollback scripts keep the corrected guards too.

CREATE OR REPLACE FUNCTION public.mt_set_job_status(p_job uuid, p_status text, p_text text DEFAULT NULL::text, p_cost_pence integer DEFAULT NULL::integer)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  j public.mt_jobs;
  v_manager boolean;
  v_assignee boolean;
  v_text text := nullif(btrim(coalesce(p_text, '')), '');
  v_day date;
  v_note uuid;
begin
  select * into j from public.mt_jobs where id = p_job for update;
  if j.id is null then
    raise exception 'You cannot change this job.' using errcode = '42501';
  end if;
  v_manager := private.mt_is_manager(j.organisation_id, j.location_id);
  v_assignee := coalesce(j.assigned_to = (select auth.uid()), false)
                and private.module_member(j.organisation_id, 'maintenance');
  if not v_manager and not v_assignee then
    raise exception 'You cannot change this job.' using errcode = '42501';
  end if;
  if p_status not in ('reported', 'assigned', 'waiting', 'fixed', 'cancelled') then
    raise exception 'Choose a status.' using errcode = 'P0001';
  end if;
  if p_status = j.status then
    return;
  end if;
  if not v_manager and (p_status not in ('assigned', 'waiting', 'fixed') or j.status in ('fixed', 'cancelled')) then
    raise exception 'Only a manager can cancel or reopen a job.' using errcode = '42501';
  end if;
  if p_status = 'fixed' and (v_text is null or char_length(v_text) < 3) then
    raise exception 'Say what was done to fix it.' using errcode = 'P0001';
  end if;
  if p_status = 'cancelled' and (v_text is null or char_length(v_text) < 3) then
    raise exception 'Give a reason for cancelling.' using errcode = 'P0001';
  end if;
  if char_length(v_text) > 2000 then
    raise exception 'That note is too long.' using errcode = 'P0001';
  end if;
  if p_cost_pence is not null and (p_cost_pence < 0 or p_cost_pence > 100000000) then
    raise exception 'Enter a cost between £0 and £1,000,000.' using errcode = 'P0001';
  end if;
  if p_status = 'assigned' and j.assigned_to is null and j.contractor is null then
    raise exception 'Assign someone first.' using errcode = 'P0001';
  end if;

  update public.mt_jobs set
    status = p_status,
    resolution = case when p_status in ('fixed', 'cancelled') then v_text else null end,
    fixed_by = case when p_status = 'fixed' then (select auth.uid()) else null end,
    fixed_at = case when p_status = 'fixed' then now() else null end,
    updated_at = now()
  where id = j.id;

  insert into public.mt_job_notes (organisation_id, job_id, kind, meta, body)
  values (j.organisation_id, j.id, 'status',
          jsonb_build_object('from', j.status, 'to', p_status),
          v_text)
  returning id into v_note;
  -- What it cost is kept apart from the job: only the people who manage repairs here read it.
  if p_status = 'fixed' then
    delete from public.mt_job_costs where job_id = j.id and note_id is null and p_cost_pence is null;
    if p_cost_pence is not null then
      insert into public.mt_job_costs (organisation_id, location_id, job_id, cost_pence)
      values (j.organisation_id, j.location_id, j.id, p_cost_pence)
      on conflict (job_id) where note_id is null
      do update set cost_pence = excluded.cost_pence, recorded_at = now();
      insert into public.mt_job_costs (organisation_id, location_id, job_id, note_id, cost_pence)
      values (j.organisation_id, j.location_id, j.id, v_note, p_cost_pence);
    end if;
  end if;

  -- A finished service moves the equipment's service date on.
  if p_status = 'fixed' and j.kind = 'service' and j.asset_id is not null then
    v_day := private.org_today(j.organisation_id);
    update public.mt_assets
      set last_serviced_on = greatest(coalesce(last_serviced_on, v_day), v_day), updated_at = now()
      where id = j.asset_id;
  end if;
end;
$function$;

CREATE OR REPLACE FUNCTION public.au_set_action_status(p_action uuid, p_status text, p_note text DEFAULT NULL::text, p_photo_path text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
  v_owner := coalesce(a.assigned_to = (select auth.uid()), false) and private.module_member(a.organisation_id, 'audits');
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
$function$;

CREATE OR REPLACE FUNCTION public.ev_set_task_done(p_organisation_id uuid, p_task_id uuid, p_done boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  t public.ev_tasks;
  e public.ev_events;
begin
  select * into t from public.ev_tasks where id = p_task_id and organisation_id = p_organisation_id for update;
  if t.id is not null then
    select * into e from public.ev_events where id = t.event_id;
  end if;
  if t.id is null or not (
       private.ev_can(p_organisation_id, e.location_id, 'events.manage')
       or (coalesce(t.assignee_id = (select auth.uid()), false) and private.module_member(p_organisation_id, 'events'))) then
    raise exception 'You cannot change this task.' using errcode = '42501';
  end if;
  if e.status = 'cancelled' then
    raise exception 'This event is cancelled.' using errcode = 'P0001';
  end if;
  update public.ev_tasks set done_at = case when p_done then coalesce(done_at, now()) end,
    done_by = case when p_done then coalesce(done_by, (select auth.uid())) end
  where id = t.id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.au_cancel_run(p_run uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  r public.au_runs;
begin
  select * into r from public.au_runs where id = p_run for update;
  if r.id is null or not (
       (coalesce(r.started_by = (select auth.uid()), false) and private.module_member(r.organisation_id, 'audits'))
       or private.au_can(r.organisation_id, r.location_id, 'audits.manage')) then
    raise exception 'You cannot cancel this audit.' using errcode = '42501';
  end if;
  if r.status <> 'in_progress' then
    raise exception 'Only an audit in progress can be cancelled.' using errcode = 'P0001';
  end if;
  update public.au_runs set status = 'cancelled', cancelled_by = (select auth.uid()), cancelled_at = now()
  where id = r.id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.st_cancel_stocktake(p_organisation_id uuid, p_stocktake_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  s public.st_stocktakes;
begin
  select * into s from public.st_stocktakes where id = p_stocktake_id and organisation_id = p_organisation_id for update;
  if s.id is null or not (
       (coalesce(s.started_by = (select auth.uid()), false) and private.st_can_count(p_organisation_id, s.location_id))
       or private.st_can(p_organisation_id, s.location_id, 'stock.manage')) then
    raise exception 'Only the person who started the stocktake or a manager can cancel it.' using errcode = '42501';
  end if;
  if s.status <> 'in_progress' then
    raise exception 'Only a stocktake in progress can be cancelled.' using errcode = 'P0001';
  end if;
  update public.st_stocktakes set status = 'cancelled', cancelled_by = (select auth.uid()), cancelled_at = now()
  where id = s.id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.ev_withdraw_menu(p_organisation_id uuid, p_menu_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  m public.ev_menus;
  e public.ev_events;
  v_uid uuid := (select auth.uid());
begin
  select * into m from public.ev_menus where id = p_menu_id and organisation_id = p_organisation_id;
  if m.id is not null then
    select * into e from public.ev_events where id = m.event_id and organisation_id = p_organisation_id;
  end if;
  if m.id is null or e.id is null or v_uid is null
     or not (private.ev_can(p_organisation_id, e.location_id, 'events.manage')
             or (coalesce(m.uploaded_by = v_uid, false) and private.ev_can_attach_menu(p_organisation_id, e.location_id))) then
    raise exception 'You cannot change this menu.' using errcode = '42501';
  end if;
  select * into e from public.ev_events where id = e.id for update;
  if e.status in ('cancelled', 'completed') then
    raise exception 'This event is closed. Reopen it before changing it.' using errcode = 'P0001';
  end if;
  select * into m from public.ev_menus where id = m.id for update;
  if m.withdrawn_at is not null then
    raise exception 'This menu version is already withdrawn.' using errcode = 'P0001';
  end if;
  update public.ev_menus set withdrawn_at = now(), withdrawn_by = v_uid where id = m.id;
  update public.ev_events set sheet_changed_at = now(), updated_at = now() where id = e.id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.fnb_add_refusal_note(p_org uuid, p_id uuid, p_body text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v public.fnb_refusals;
  v_id uuid;
begin
  select * into v from public.fnb_refusals r where r.id = p_id and r.organisation_id = p_org;
  if v.id is null then
    raise exception 'Refusal not found.' using errcode = 'P0002';
  end if;
  if not (private.fnb_sees_refusals(p_org, v.location_id)
          or (coalesce(v.recorded_by = (select auth.uid()), false)
              and private.fnb_can(p_org, v.location_id, 'fnb.refusals_record'))) then
    raise exception 'You cannot add notes to this refusal.' using errcode = '42501';
  end if;
  if char_length(btrim(coalesce(p_body, ''))) not between 1 and 500 then
    raise exception 'invalid_note' using errcode = 'P0001';
  end if;
  insert into public.fnb_refusal_notes (organisation_id, location_id, refusal_id, body, created_by)
  values (p_org, v.location_id, v.id, btrim(p_body), (select auth.uid()))
  returning id into v_id;
  return v_id;
end;
$function$;
