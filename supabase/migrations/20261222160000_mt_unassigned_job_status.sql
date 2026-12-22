-- Taventra Hub · Repairs: a job nobody is assigned to is changed by managers only.
--
-- public.mt_set_job_status() compared assigned_to with the caller. With nobody assigned the answer was null, not
-- false, so the permission check was skipped: any member of the business who called the function could mark any
-- unassigned job as fixed or waiting, with a cost, at any property. Other businesses were always refused.
-- Only that comparison changes. The person assigned and the property's managers can do what they could before.
-- Previous definition: 20261204155807_p7a_maintenance_job_functions.sql. CREATE OR REPLACE keeps the grants.
-- Tests: supabase/tests/maintenance_test.sql M13.

create or replace function public.mt_set_job_status(
  p_job uuid, p_status text, p_text text default null, p_cost_pence integer default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  j public.mt_jobs;
  v_manager boolean;
  v_assignee boolean;
  v_text text := nullif(btrim(coalesce(p_text, '')), '');
  v_day date;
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
    cost_pence = case when p_status = 'fixed' then p_cost_pence else cost_pence end,
    fixed_by = case when p_status = 'fixed' then (select auth.uid()) else null end,
    fixed_at = case when p_status = 'fixed' then now() else null end,
    updated_at = now()
  where id = j.id;

  insert into public.mt_job_notes (organisation_id, job_id, kind, meta, body)
  values (j.organisation_id, j.id, 'status',
          jsonb_build_object('from', j.status, 'to', p_status, 'cost_pence',
                             case when p_status = 'fixed' then p_cost_pence end),
          v_text);

  -- A finished service moves the equipment's service date on.
  if p_status = 'fixed' and j.kind = 'service' and j.asset_id is not null then
    v_day := private.org_today(j.organisation_id);
    update public.mt_assets
      set last_serviced_on = greatest(coalesce(last_serviced_on, v_day), v_day), updated_at = now()
      where id = j.asset_id;
  end if;
end;
$$;
