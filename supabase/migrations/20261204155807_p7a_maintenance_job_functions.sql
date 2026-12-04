-- Taventra Hub · Phase 7A · Repair job changes. There is no UPDATE grant on
-- mt_jobs: every change after reporting goes through these functions, which check
-- who may do what and write the timeline entry in the same transaction.
--
--  * public.mt_manage_job: managers at the property set priority, the person
--    assigned, the contractor and the due date.
--  * public.mt_set_job_status: managers make any change; the person assigned can
--    move their own job between assigned, waiting and fixed. Fixed needs what was
--    done; cancelled needs a reason. A fixed service updates the equipment's last
--    service date.
--  * public.mt_import_fs_equipment: copies food-safety fridges and freezers into
--    the equipment register (runs as the caller, so RLS applies).

create or replace function private.mt_is_manager(p_org uuid, p_location uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.module_member(p_org, 'maintenance')
    and private.has_permission(p_org, 'maintenance.manage')
    and private.can_access_location(p_org, p_location);
$$;
revoke all on function private.mt_is_manager(uuid, uuid) from public;

create or replace function public.mt_manage_job(
  p_job uuid, p_priority text, p_assigned_to uuid, p_contractor text, p_due_on date
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  j public.mt_jobs;
  v_contractor text := nullif(btrim(coalesce(p_contractor, '')), '');
begin
  select * into j from public.mt_jobs where id = p_job for update;
  if j.id is null or not private.mt_is_manager(j.organisation_id, j.location_id) then
    raise exception 'You cannot change this job.' using errcode = '42501';
  end if;
  if j.status in ('fixed', 'cancelled') then
    raise exception 'Reopen the job before changing it.' using errcode = 'P0001';
  end if;
  if p_priority not in ('low', 'normal', 'high', 'urgent') then
    raise exception 'Choose a priority.' using errcode = 'P0001';
  end if;
  if char_length(v_contractor) > 120 then
    raise exception 'The contractor name is too long.' using errcode = 'P0001';
  end if;
  if p_assigned_to is not null and p_assigned_to is distinct from j.assigned_to
     and not private.can_own_incident(j.organisation_id, j.location_id, p_assigned_to) then
    raise exception 'That person does not work at this property.' using errcode = 'P0001';
  end if;

  if p_priority is distinct from j.priority then
    insert into public.mt_job_notes (organisation_id, job_id, kind, meta)
    values (j.organisation_id, j.id, 'priority', jsonb_build_object('from', j.priority, 'to', p_priority));
  end if;
  if p_assigned_to is distinct from j.assigned_to or v_contractor is distinct from j.contractor then
    insert into public.mt_job_notes (organisation_id, job_id, kind, meta)
    values (j.organisation_id, j.id, 'assigned',
            jsonb_build_object('assigned_to', p_assigned_to, 'contractor', v_contractor));
  end if;
  if p_due_on is distinct from j.due_on then
    insert into public.mt_job_notes (organisation_id, job_id, kind, meta)
    values (j.organisation_id, j.id, 'due', jsonb_build_object('due_on', p_due_on));
  end if;

  update public.mt_jobs set
    priority = p_priority,
    assigned_to = p_assigned_to,
    contractor = v_contractor,
    due_on = p_due_on,
    -- Giving a reported job to someone starts it; taking everyone off puts it back.
    status = case
      when status = 'reported' and (p_assigned_to is not null or v_contractor is not null) then 'assigned'
      when status = 'assigned' and p_assigned_to is null and v_contractor is null then 'reported'
      else status end,
    updated_at = now()
  where id = j.id;
end;
$$;
revoke all on function public.mt_manage_job(uuid, text, uuid, text, date) from public, anon;
grant execute on function public.mt_manage_job(uuid, text, uuid, text, date) to authenticated;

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
  v_assignee := j.assigned_to = (select auth.uid()) and private.module_member(j.organisation_id, 'maintenance');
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
revoke all on function public.mt_set_job_status(uuid, text, text, integer) from public, anon;
grant execute on function public.mt_set_job_status(uuid, text, text, integer) to authenticated;

-- Copy food-safety equipment not yet in the register (security invoker: RLS decides).
create or replace function public.mt_import_fs_equipment(p_organisation_id uuid)
returns integer
language sql
security invoker
set search_path = ''
as $$
  with added as (
    insert into public.mt_assets (organisation_id, location_id, name, category, fs_equipment_id)
    select e.organisation_id, e.location_id, e.name,
           case when e.kind in ('fridge', 'freezer', 'display') then 'refrigeration' else 'kitchen' end, e.id
    from public.fs_equipment e
    where e.organisation_id = p_organisation_id and e.archived_at is null
      and not exists (select 1 from public.mt_assets a where a.fs_equipment_id = e.id)
      and not exists (select 1 from public.mt_assets a where a.location_id = e.location_id and a.name = e.name)
      and (private.has_permission(p_organisation_id, 'locations.access_all')
           or e.location_id in (select x.location_id from private.rls_assigned_locations() x
                                where x.organisation_id = p_organisation_id))
    on conflict do nothing
    returning 1
  )
  select count(*)::integer from added;
$$;
revoke all on function public.mt_import_fs_equipment(uuid) from public, anon;
grant execute on function public.mt_import_fs_equipment(uuid) to authenticated;
