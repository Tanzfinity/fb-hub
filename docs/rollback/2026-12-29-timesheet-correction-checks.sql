-- Taventra Hub · Rollback of 20270115200060_timesheet_correction_checks.
-- Restores the previous definitions exactly as PostgreSQL printed them.
-- To apply the migration again, also remove 20270115200060 from supabase_migrations.schema_migrations.
begin;

CREATE OR REPLACE FUNCTION private.time_entry_before_update()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if old.status = 'approved' then
    raise exception 'This timesheet entry has been approved and cannot be changed.' using errcode = 'P0001';
  end if;
  -- Clocking functions run with this flag; everything else is a manager's correction.
  if coalesce(current_setting('fbhub.clocking', true), '') = 'on' then
    if old.clock_out_at is null and new.clock_out_at is not null and private.auto_approvable(new) then
      new.status := 'approved';
      new.auto_approved := true;
      new.approved_by := null;
      new.approved_at := now();
    end if;
    return new;
  end if;
  if new.status = 'open' and old.status <> 'open' then
    raise exception 'That change is not allowed.' using errcode = 'P0001';
  end if;
  if new.clock_in_at is distinct from old.clock_in_at or new.clock_out_at is distinct from old.clock_out_at
     or new.break_minutes_override is distinct from old.break_minutes_override then
    if old.clock_out_at is null and new.clock_out_at is null then
      raise exception 'Wait until they clock out before correcting this entry.' using errcode = 'P0001';
    end if;
    new.original_clock_in_at := coalesce(old.original_clock_in_at, old.clock_in_at);
    new.original_clock_out_at := coalesce(old.original_clock_out_at, old.clock_out_at);
    new.edited_by := (select auth.uid());
    new.edited_at := now();
    if new.status = 'open' then new.status := 'completed'; end if;
  end if;
  if new.status = 'approved' then
    if new.clock_out_at is null then
      raise exception 'Only finished entries can be approved.' using errcode = 'P0001';
    end if;
    if new.membership_id = private.my_membership(new.organisation_id) then
      raise exception 'Someone else must approve your own timesheet.' using errcode = 'P0001';
    end if;
    new.approved_by := (select auth.uid());
    new.approved_at := now();
  end if;
  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION public.add_time_entry(p_membership uuid, p_location uuid, p_in timestamp with time zone, p_out timestamp with time zone, p_break_minutes integer, p_note text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_org uuid := private.require_time_worker(p_location);
  v_id uuid;
begin
  if not (private.can_manage_member(p_membership, 'time.manage')
          or private.can_manage_visitor(p_membership, 'time.manage', p_location))
     or not private.time_in_scope(p_membership, p_location, null, private.time_departments(v_org, p_location))
     or not private.member_at_location(p_membership, p_location) then
    raise exception 'You cannot add time for this person here.' using errcode = 'P0001';
  end if;
  if p_out <= p_in or p_out - p_in > interval '24 hours' or p_out > now() then
    raise exception 'Check the start and finish times.' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.time_entries t where t.membership_id = p_membership
             and private.time_entry_range(t) && tstzrange(p_in, p_out)) then
    raise exception 'This overlaps time they already have.' using errcode = 'P0001';
  end if;
  insert into public.time_entries (organisation_id, location_id, membership_id, clock_in_at, clock_out_at, method,
    status, break_minutes_override, manager_note, edited_by, edited_at)
  values (v_org, p_location, p_membership, p_in, p_out, 'manager', 'completed',
    greatest(0, least(coalesce(p_break_minutes, 0), 600)), nullif(trim(coalesce(p_note, '')), ''),
    (select auth.uid()), now())
  returning id into v_id;
  return v_id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.add_time_for_shift(p_shift uuid, p_note text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_shift public.shifts;
  v_org uuid;
  v_id uuid;
begin
  select * into v_shift from public.shifts where id = p_shift;
  if v_shift.id is null then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  v_org := private.require_time_worker(v_shift.location_id);
  if v_shift.status <> 'published' or v_shift.membership_id is null then
    raise exception 'Only published shifts with someone on them can be added.' using errcode = 'P0001';
  end if;
  if v_shift.ends_at > now() then
    raise exception 'Wait until the shift has finished.' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.time_entries t where t.shift_id = v_shift.id) then
    raise exception 'This shift already has time recorded.' using errcode = 'P0001';
  end if;
  if not (private.can_manage_member(v_shift.membership_id, 'time.manage')
          or private.can_manage_visitor(v_shift.membership_id, 'time.manage', v_shift.location_id))
     or not private.time_in_scope(v_shift.membership_id, v_shift.location_id, v_shift.department_id,
                                  private.time_departments(v_org, v_shift.location_id)) then
    raise exception 'You cannot add time for this person here.' using errcode = 'P0001';
  end if;
  if v_shift.membership_id = private.my_membership(v_org) then
    raise exception 'Someone else must add your own time.' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.time_entries t where t.membership_id = v_shift.membership_id
             and private.time_entry_range(t) && tstzrange(v_shift.starts_at, v_shift.ends_at)) then
    raise exception 'This overlaps time they already have.' using errcode = 'P0001';
  end if;
  insert into public.time_entries (organisation_id, location_id, membership_id, shift_id, clock_in_at, clock_out_at,
    method, status, break_minutes_override, manager_note, edited_by, edited_at)
  values (v_org, v_shift.location_id, v_shift.membership_id, v_shift.id, v_shift.starts_at, v_shift.ends_at,
    'manager', 'completed', v_shift.break_minutes,
    coalesce(nullif(trim(coalesce(p_note, '')), ''), 'Worked as rostered (added by a manager)'),
    (select auth.uid()), now())
  returning id into v_id;
  return v_id;
end;
$function$;

drop function private.time_no_overlap(uuid, uuid, timestamptz, timestamptz);

commit;
