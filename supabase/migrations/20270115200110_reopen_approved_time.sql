-- Taventra Hub · Reopening an approved timesheet entry (29/12/2026).
-- An approved entry could never be corrected, so a wrong approval stayed wrong. Someone with pay access and
-- two-step sign-in can now take the approval back, with a reason. What was approved stays on record
-- (COMPLIANCE_CHECKLIST 2.10), the person is told, and nobody can do it to their own time. The entry itself
-- still cannot be changed while approved. Test: supabase/tests/time_corrections_test.sql.
-- Rollback: docs/rollback/2026-12-29-reopen-approved-time.sql.

-- One row per reopening: the entry exactly as it was approved, and why it was opened again. Only
-- public.reopen_timesheet_entry() writes here and nothing changes a row afterwards.
create table public.time_entry_reopenings (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  entry_id uuid not null,
  reason text not null check (char_length(btrim(reason)) between 3 and 300),
  reopened_by uuid references auth.users (id) on delete set null,
  reopened_at timestamptz not null default now(),
  clock_in_at timestamptz not null,
  clock_out_at timestamptz not null,
  break_minutes integer not null,
  manager_note text,
  approved_by uuid references auth.users (id) on delete set null,
  approved_at timestamptz,
  auto_approved boolean not null,
  -- The last payroll download that already had this time in it, if any.
  exported_at timestamptz,
  foreign key (entry_id, organisation_id) references public.time_entries (id, organisation_id) on delete cascade
);
create index time_entry_reopenings_entry_idx on public.time_entry_reopenings (entry_id, organisation_id);
create index time_entry_reopenings_org_idx on public.time_entry_reopenings (organisation_id);
create index time_entry_reopenings_reopened_by_idx on public.time_entry_reopenings (reopened_by);
create index time_entry_reopenings_approved_by_idx on public.time_entry_reopenings (approved_by);
alter table public.time_entry_reopenings enable row level security;
revoke all on public.time_entry_reopenings from anon, authenticated;
grant select on public.time_entry_reopenings to authenticated;
-- Whoever may see the entry (the person, and their time managers) may see that it was reopened and why.
create policy "People who see the time entry see its reopenings" on public.time_entry_reopenings
  for select to authenticated
  using (exists (select 1 from public.time_entries e where e.id = entry_id));

create or replace function private.time_entry_before_update()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_breaks int;
begin
  -- public.reopen_timesheet_entry() takes back one approval and nothing else.
  if old.status = 'approved' and current_setting('fbhub.reopen', true) = old.id::text then
    new := old;
    new.status := 'completed';
    new.approved_by := null;
    new.approved_at := null;
    new.auto_approved := false;
    return new;
  end if;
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

-- The last payroll download made after the approval that covers the day and the property.
create function private.time_exported_at(e public.time_entries)
returns timestamptz
language sql stable security definer set search_path = '' as $$
  select max(a.occurred_at)
  from public.audit_logs a
  where a.organisation_id = e.organisation_id
    and a.entity_type = 'export' and a.changes ->> 'kind' = 'payroll'
    and a.occurred_at >= e.approved_at
    and (e.clock_in_at at time zone 'Europe/London')::date::text between a.changes ->> 'from' and a.changes ->> 'to'
    and (a.entity_id is null or a.entity_id = e.location_id);
$$;
revoke all on function private.time_exported_at(public.time_entries) from public;

-- Whether the caller may reopen approved time at a property: pay access with two-step sign-in, for a
-- property they cover. (Also where HR & Pay is switched off: private.fin_sees_pay has that rule.)
create function private.can_reopen_time(p_org uuid, p_location uuid)
returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(private.module_member(p_org, 'time_attendance') and private.fin_sees_pay(p_org)
                  and private.can_access_location(p_org, p_location), false);
$$;
revoke all on function private.can_reopen_time(uuid, uuid) from public;

-- Which approved entries of a property are already in a payroll download, to say so before reopening.
create function public.timesheet_exports(p_location uuid, p_from date, p_to date)
returns table (entry_id uuid, exported_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
declare
  v_org uuid := (select l.organisation_id from public.locations l where l.id = p_location);
begin
  if v_org is null or not private.can_reopen_time(v_org, p_location) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if p_to < p_from or p_to - p_from > 62 then
    raise exception 'Choose a period of up to two months.' using errcode = 'P0001';
  end if;
  return query
    select x.id, x.at
    from (select e.id, private.time_exported_at(e) as at
          from public.time_entries e
          where e.organisation_id = v_org and e.location_id = p_location and e.status = 'approved'
            and e.clock_in_at >= (p_from::timestamp at time zone 'Europe/London')
            and e.clock_in_at < ((p_to + 1)::timestamp at time zone 'Europe/London')) x
    where x.at is not null;
end;
$$;

-- Takes back an approval so that the time can be corrected and approved again. Returns when the time was
-- last in a payroll download, or null.
create function public.reopen_timesheet_entry(p_entry uuid, p_reason text)
returns timestamptz
language plpgsql security definer set search_path = '' as $$
declare
  e public.time_entries;
  v_reason text := btrim(coalesce(p_reason, ''));
  v_exported timestamptz;
begin
  select * into e from public.time_entries t where t.id = p_entry for update;
  if e.id is null or not private.can_reopen_time(e.organisation_id, e.location_id)
     or not private.covers_person(e.membership_id) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if e.membership_id = private.my_membership(e.organisation_id) then
    raise exception 'Someone else must reopen your own timesheet.' using errcode = 'P0001';
  end if;
  if e.status <> 'approved' then
    raise exception 'Only approved time can be reopened.' using errcode = 'P0001';
  end if;
  if char_length(v_reason) < 3 or char_length(v_reason) > 300 then
    raise exception 'Say why, in 3 to 300 characters.' using errcode = 'P0001';
  end if;
  v_exported := private.time_exported_at(e);
  insert into public.time_entry_reopenings (organisation_id, entry_id, reason, reopened_by, clock_in_at, clock_out_at,
    break_minutes, manager_note, approved_by, approved_at, auto_approved, exported_at)
  values (e.organisation_id, e.id, v_reason, (select auth.uid()), e.clock_in_at, e.clock_out_at,
    coalesce(e.break_minutes_override,
      (select coalesce(sum(round(extract(epoch from b.ended_at - b.started_at) / 60)), 0)::int
         from public.time_breaks b where b.entry_id = e.id and b.ended_at is not null)),
    e.manager_note, e.approved_by, e.approved_at, e.auto_approved, v_exported);
  perform set_config('fbhub.reopen', e.id::text, true);
  update public.time_entries set status = 'completed' where id = e.id;
  perform set_config('fbhub.reopen', '', true);
  perform private.notify(e.organisation_id, (select m.user_id from public.memberships m where m.id = e.membership_id),
    'time.reopened',
    format('Your approved time on %s was reopened', to_char(e.clock_in_at at time zone 'Europe/London', 'DD/MM/YYYY')),
    v_reason, '/rota/me');
  return v_exported;
end;
$$;
revoke all on function public.timesheet_exports(uuid, date, date) from public, anon;
revoke all on function public.reopen_timesheet_entry(uuid, text) from public, anon;
grant execute on function public.timesheet_exports(uuid, date, date) to authenticated;
grant execute on function public.reopen_timesheet_entry(uuid, text) to authenticated;
