-- Taventra Hub · Rollback of 20270115200110_reopen_approved_time.
-- Restores the previous definitions exactly as PostgreSQL printed them.
-- Lost: the record of what was approved before each reopening. Copy public.time_entry_reopenings first.
-- To apply the migration again, also remove 20270115200110 from supabase_migrations.schema_migrations.
begin;

drop function public.reopen_timesheet_entry(uuid, text);
drop function public.timesheet_exports(uuid, date, date);
CREATE OR REPLACE FUNCTION private.time_entry_before_update()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_breaks int;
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
    if new.clock_out_at is null or new.clock_out_at <= new.clock_in_at then
      raise exception 'The finish time must be after the start time.' using errcode = 'P0001';
    end if;
    if new.clock_out_at - new.clock_in_at > interval '24 hours' then
      raise exception 'That is more than 24 hours. Check the start and finish times.' using errcode = 'P0001';
    end if;
    if new.clock_out_at > now() then
      raise exception 'The finish time cannot be in the future.' using errcode = 'P0001';
    end if;
    -- A break without an end counts for nothing in pay, so it has to be put in by hand.
    if new.break_minutes_override is null and exists (
         select 1 from public.time_breaks b where b.entry_id = new.id and b.ended_at is null) then
      raise exception 'They did not end their break. Enter the break in minutes.' using errcode = 'P0001';
    end if;
    v_breaks := coalesce(new.break_minutes_override,
      (select coalesce(sum(round(extract(epoch from b.ended_at - b.started_at) / 60)), 0)::int
         from public.time_breaks b where b.entry_id = new.id));
    if v_breaks > 0 and v_breaks >= round(extract(epoch from new.clock_out_at - new.clock_in_at) / 60) then
      raise exception 'The break must be shorter than the time worked.' using errcode = 'P0001';
    end if;
    if new.clock_in_at is distinct from old.clock_in_at or new.clock_out_at is distinct from old.clock_out_at then
      perform private.time_no_overlap(new.membership_id, new.id, new.clock_in_at, new.clock_out_at);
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

drop function private.can_reopen_time(uuid, uuid);
drop function private.time_exported_at(public.time_entries);
drop table public.time_entry_reopenings;

commit;
