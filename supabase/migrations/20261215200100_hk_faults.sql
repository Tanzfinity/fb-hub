-- Taventra Hub · Housekeeping: report a fault to Maintenance; the room comes back when the
-- repair is done (15/12/2026, owner answer Q4; spec §10).
--  * hk_report_fault: anyone who cleans, inspects or manages the room raises a Maintenance job
--    for it ("Room 101: Shower leaking"); optionally the room goes out of order at once and is
--    linked to that job. A retry with the same device id returns the same job.
--  * When the linked job is marked fixed, the room goes back in service as dirty (it needs a
--    clean before the next guest). A second fault on a room already out of order does not
--    relink it; a manager who put the room back by hand keeps the room as it is; a cancelled
--    job changes nothing (a manager decides).
--  * hk_room_status.service_since: when the room stopped being usable (for the Action Centre's
--    "out of order for over a day" item). hk_set_service keeps it and clears the job link
--    when the room goes back in service.
--  * Jobs from Housekeeping come only through hk_report_fault: the mt_jobs insert policy is
--    unchanged, so a direct insert with source_type 'housekeeping' is refused.
-- Tests: supabase/tests/housekeeping_ops_test.sql (O4–O9).

alter table public.mt_jobs drop constraint mt_jobs_source_type_check;
alter table public.mt_jobs add constraint mt_jobs_source_type_check
  check (source_type in ('manual', 'handover', 'incident', 'housekeeping'));

alter table public.hk_room_status
  add column service_job_id uuid references public.mt_jobs (id) on delete set null,
  add column service_since timestamptz;
create index hk_room_status_service_job_idx on public.hk_room_status (service_job_id)
  where service_job_id is not null;

-- Rooms already out of use: since their last service change.
update public.hk_room_status s
set service_since = coalesce(
  (select max(e.at) from public.hk_room_events e where e.room_id = s.room_id and e.kind = 'service'),
  s.updated_at)
where s.service <> 'in_service';

alter table public.hk_room_events drop constraint hk_room_events_kind_check;
alter table public.hk_room_events add constraint hk_room_events_kind_check
  check (kind in ('created', 'occupancy', 'clean_started', 'clean_finished', 'inspection_started',
                  'inspected', 'sent_back', 'service', 'assigned', 'priority', 'fault_reported'));

-- Report a fault ----------------------------------------------------------------------------------
create or replace function public.hk_report_fault(
  p_org uuid, p_room_id uuid, p_title text, p_details text, p_priority text, p_out_of_order boolean,
  p_client_id uuid
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.hk_rooms;
  st public.hk_room_status;
  e public.hk_room_events;
  v_title text := btrim(coalesce(p_title, ''));
  v_details text := nullif(btrim(coalesce(p_details, '')), '');
  v_job uuid;
begin
  st := private.require_hk_room(p_org, p_room_id,
          array['housekeeping.clean', 'housekeeping.inspect', 'housekeeping.manage']);
  if not private.module_enabled(p_org, 'maintenance') then
    raise exception 'Maintenance is not switched on for this business.' using errcode = 'P0001';
  end if;
  e := private.hk_retry(p_org, p_room_id, p_client_id);
  if e.id is not null then
    return e.mt_job_id;
  end if;
  if char_length(v_title) < 3 or char_length(v_title) > 80 then
    raise exception 'Describe the fault in 3 to 80 characters.' using errcode = 'P0001';
  end if;
  if char_length(coalesce(v_details, '')) > 2000 then
    raise exception 'Keep the details to 2,000 characters.' using errcode = 'P0001';
  end if;
  if p_priority is null or p_priority not in ('low', 'normal', 'high', 'urgent') then
    raise exception 'Choose low, normal, high or urgent.' using errcode = 'P0001';
  end if;
  select * into r from public.hk_rooms where id = p_room_id;

  insert into public.mt_jobs (organisation_id, location_id, kind, title, details, priority, source_type, source_id)
  values (p_org, r.location_id, 'fault', 'Room ' || r.number || ': ' || v_title, v_details, p_priority,
          'housekeeping', r.id)
  returning id into v_job;

  insert into public.hk_room_events (organisation_id, room_id, kind, note, mt_job_id, client_id, actor_id)
  values (p_org, r.id, 'fault_reported', v_title, v_job, p_client_id, (select auth.uid()));

  -- Out of order now, linked to this job, only when the room was in use: a room already out of
  -- use keeps its reason and its link.
  if coalesce(p_out_of_order, false) and st.service = 'in_service' then
    update public.hk_room_status
    set service = 'out_of_order', note = left(v_title, 500), service_job_id = v_job, service_since = now(),
        updated_by = (select auth.uid()), updated_at = now()
    where room_id = r.id;
    insert into public.hk_room_events (organisation_id, room_id, kind, from_value, to_value, note, mt_job_id, actor_id)
    values (p_org, r.id, 'service', 'in_service', 'out_of_order', v_title, v_job, (select auth.uid()));
  end if;
  return v_job;
end;
$$;
revoke all on function public.hk_report_fault(uuid, uuid, text, text, text, boolean, uuid) from public, anon;
grant execute on function public.hk_report_fault(uuid, uuid, text, text, text, boolean, uuid) to authenticated;

-- Back in service when the linked repair is done ----------------------------------------------------
create or replace function private.hk_after_job_fixed()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  st public.hk_room_status;
begin
  select * into st from public.hk_room_status
  where room_id = new.source_id and service_job_id = new.id and service <> 'in_service'
  for update;
  if st.room_id is null then
    return new;
  end if;
  update public.hk_room_status
  set service = 'in_service', cleanliness = 'dirty', note = null, current_run_id = null, current_run_kind = null,
      service_job_id = null, service_since = null, updated_by = (select auth.uid()), updated_at = now()
  where room_id = st.room_id;
  insert into public.hk_room_events (organisation_id, room_id, kind, from_value, to_value, note, mt_job_id, actor_id)
  values (st.organisation_id, st.room_id, 'service', st.service, 'in_service', 'Repair finished', new.id,
          (select auth.uid()));
  return new;
end;
$$;
revoke all on function private.hk_after_job_fixed() from public;

create trigger mt_jobs_hk_after_fixed
after update of status on public.mt_jobs
for each row
when (new.status = 'fixed' and old.status <> 'fixed' and new.source_type = 'housekeeping')
execute function private.hk_after_job_fixed();

-- Service by hand: keeps service_since and the job link while the room is out of use; clears
-- both when it goes back in service. Signature and grants unchanged.
create or replace function public.hk_set_service(p_org uuid, p_room_id uuid, p_service text, p_note text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  st public.hk_room_status;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  st := private.require_hk_room(p_org, p_room_id, array['housekeeping.manage']);
  if p_service is null or p_service not in ('in_service', 'out_of_order', 'out_of_service') then
    raise exception 'Choose in service, out of order or out of service.' using errcode = 'P0001';
  end if;
  if p_service <> 'in_service' and v_note is null then
    raise exception 'Give the reason the room cannot be used.' using errcode = 'P0001';
  end if;
  if char_length(coalesce(v_note, '')) > 500 then
    raise exception 'Keep the reason to 500 characters.' using errcode = 'P0001';
  end if;
  if st.service = p_service then
    return;
  end if;
  if p_service = 'in_service' then
    update public.hk_room_status
    set service = 'in_service', cleanliness = 'dirty', note = null, current_run_id = null, current_run_kind = null,
        service_job_id = null, service_since = null, updated_by = (select auth.uid()), updated_at = now()
    where room_id = p_room_id;
  else
    update public.hk_room_status
    set service = p_service, note = v_note,
        service_since = case when st.service = 'in_service' then now() else coalesce(service_since, now()) end,
        updated_by = (select auth.uid()), updated_at = now()
    where room_id = p_room_id;
  end if;
  perform private.hk_log(p_org, p_room_id, 'service', st.service, p_service, v_note, null, null);
end;
$$;
