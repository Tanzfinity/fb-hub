-- F&B Hub · Stage H3c · Availability approval, opt-in birthdays and workforce reports.

-- 1. Availability: optional approval and date ranges --------------------------------
alter table public.availability
  add column status text not null default 'approved' check (status in ('pending', 'approved', 'declined')),
  add column starts_on date,
  add column ends_on date,
  add column decided_by uuid,
  add column decided_at timestamptz,
  add column decision_note text check (decision_note is null or char_length(decision_note) <= 200),
  add constraint availability_range_check check (starts_on is null or ends_on is null or ends_on >= starts_on);
comment on column public.availability.status is
  'pending when the organisation asks managers to approve availability; only approved rows are used for the rota.';
grant insert (starts_on, ends_on) on public.availability to authenticated;

alter table public.rota_settings
  add column availability_needs_approval boolean not null default false;
grant insert (availability_needs_approval) on public.rota_settings to authenticated;
grant update (availability_needs_approval) on public.rota_settings to authenticated;

create or replace function private.availability_before_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.membership_id := private.my_membership(new.organisation_id);
  if new.membership_id is null then
    raise exception 'You are not a member of this organisation.' using errcode = '42501';
  end if;
  new.status := case when coalesce((select rs.availability_needs_approval from public.rota_settings rs
                                    where rs.organisation_id = new.organisation_id), false)
                     then 'pending' else 'approved' end;
  new.decided_by := null;
  new.decided_at := null;
  new.decision_note := null;
  return new;
end;
$$;

create or replace function private.availability_after_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid;
  v_name text;
begin
  if new.status <> 'pending' then
    return new;
  end if;
  select coalesce(p.preferred_name, p.full_name, p.email) into v_name
  from public.memberships m join public.profiles p on p.id = m.user_id where m.id = new.membership_id;
  for v_user in
    select distinct m.user_id from public.memberships m
    join public.role_permissions rp on rp.role_id = m.role_id and rp.permission_key = 'rota.manage'
    where m.organisation_id = new.organisation_id and m.status = 'active' and m.id <> new.membership_id
      and (exists (select 1 from public.role_permissions a where a.role_id = m.role_id and a.permission_key = 'locations.access_all')
           or exists (select 1 from public.employee_assignments mine
                      join public.employee_assignments theirs on theirs.location_id = mine.location_id
                      where mine.membership_id = m.id and theirs.membership_id = new.membership_id))
  loop
    perform private.notify(new.organisation_id, v_user, 'availability.requested',
      format('Availability to approve from %s', coalesce(v_name, 'a team member')), '', '/approvals');
  end loop;
  return new;
end;
$$;
revoke all on function private.availability_after_insert() from public;
create trigger availability_after_insert after insert on public.availability
  for each row execute function private.availability_after_insert();

-- Approve or decline several availability entries at once. Returns how many changed.
create or replace function public.decide_availability(p_ids uuid[], p_approve boolean, p_note text default null)
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
  v_count int := 0;
  v_user uuid;
begin
  if p_ids is null or cardinality(p_ids) = 0 or cardinality(p_ids) > 200 then
    raise exception 'Choose up to 200 entries.' using errcode = 'P0001';
  end if;
  if p_note is not null and char_length(p_note) > 200 then
    raise exception 'Keep the note to 200 characters.' using errcode = 'P0001';
  end if;
  for r in select a.* from public.availability a where a.id = any (p_ids) and a.status = 'pending' for update loop
    if not (private.module_member(r.organisation_id, 'rota')
            and private.has_permission(r.organisation_id, 'rota.manage')
            and private.can_manage_member(r.membership_id, 'rota.manage'))
       or r.membership_id = private.my_membership(r.organisation_id) then
      raise exception 'You cannot decide this availability.' using errcode = '42501';
    end if;
    update public.availability
      set status = case when p_approve then 'approved' else 'declined' end,
          decided_by = auth.uid(), decided_at = now(), decision_note = nullif(trim(p_note), '')
      where id = r.id;
    select user_id into v_user from public.memberships where id = r.membership_id;
    perform private.notify(r.organisation_id, v_user, 'availability.decided',
      case when p_approve then 'Availability approved' else 'Availability not approved' end,
      coalesce(nullif(trim(p_note), ''), ''), '/rota/me');
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;
revoke all on function public.decide_availability(uuid[], boolean, text) from public, anon;
grant execute on function public.decide_availability(uuid[], boolean, text) to authenticated;

-- 2. Birthdays: opt-in, day and month only, entered and removed by the person -------
create table public.birthdays (
  membership_id uuid primary key default gen_random_uuid(), -- replaced by the person's membership
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  birth_day smallint not null check (birth_day between 1 and 31),
  birth_month smallint not null check (birth_month between 1 and 12),
  created_at timestamptz not null default now(),
  check ((birth_month = 2 and birth_day <= 29) or (birth_month in (4, 6, 9, 11) and birth_day <= 30)
         or birth_month in (1, 3, 5, 7, 8, 10, 12)),
  foreign key (membership_id, organisation_id) references public.memberships (id, organisation_id) on delete cascade
);
comment on table public.birthdays is
  'Optional: a person chooses to share their birthday (day and month, no year) with their team. They can remove it at any time.';
create index birthdays_org_idx on public.birthdays (organisation_id);

create or replace function private.birthday_before_write()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.membership_id := private.my_membership(new.organisation_id);
  if new.membership_id is null then
    raise exception 'You are not a member of this organisation.' using errcode = '42501';
  end if;
  return new;
end;
$$;
revoke all on function private.birthday_before_write() from public;
create trigger birthday_before_insert before insert on public.birthdays
  for each row execute function private.birthday_before_write();

alter table public.birthdays enable row level security;
revoke all on public.birthdays from anon, authenticated;
grant select, delete on public.birthdays to authenticated;
grant insert (organisation_id, birth_day, birth_month) on public.birthdays to authenticated;

create policy "Members see birthdays their colleagues chose to share"
  on public.birthdays for select to authenticated
  using ((select private.is_org_member(organisation_id)));
create policy "People share their own birthday"
  on public.birthdays for insert to authenticated
  with check ((select private.is_org_member(organisation_id)));
create policy "People remove their own birthday"
  on public.birthdays for delete to authenticated
  using (membership_id = (select private.my_membership(organisation_id)));

-- 3. Reports ------------------------------------------------------------------------

-- Attendance per person at one property: lateness, early finishes and no-shows against
-- published shifts. For managers' conversations, not automatic decisions.
create or replace function public.attendance_summary(p_location uuid, p_from date, p_to date, p_grace int default 5)
returns table (membership_id uuid, full_name text, shifts int, late_count int, late_minutes int,
               early_count int, no_shows int, recorded_absences int)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_org uuid := private.require_time_manager(p_location);
begin
  if p_to < p_from or p_to - p_from > 92 then
    raise exception 'Choose a period of up to three months.' using errcode = 'P0001';
  end if;
  p_grace := least(greatest(coalesce(p_grace, 5), 0), 60);
  return query
  with s as (
    select sh.id, sh.membership_id, sh.starts_at, sh.ends_at,
      (select te.clock_in_at from public.time_entries te where te.shift_id = sh.id order by te.clock_in_at limit 1) as cin,
      (select te.clock_out_at from public.time_entries te where te.shift_id = sh.id order by te.clock_in_at desc limit 1) as cout,
      exists (select 1 from public.time_entries te where te.shift_id = sh.id) as clocked,
      exists (select 1 from public.leave_requests lr where lr.membership_id = sh.membership_id
              and lr.status = 'approved'
              and (sh.starts_at at time zone 'Europe/London')::date between lr.starts_on and lr.ends_on) as on_leave
    from public.shifts sh
    where sh.organisation_id = v_org and sh.location_id = p_location and sh.status = 'published'
      and sh.membership_id is not null and sh.ends_at < now()
      and (sh.starts_at at time zone 'Europe/London')::date between p_from and p_to
      and private.can_view_member(sh.membership_id, 'time.manage')
  ), agg as (
    select s.membership_id,
      count(*) filter (where not s.on_leave)::int as shifts,
      count(*) filter (where s.cin > s.starts_at + make_interval(mins => p_grace))::int as late_count,
      coalesce(sum(round(extract(epoch from (s.cin - s.starts_at)) / 60))
        filter (where s.cin > s.starts_at + make_interval(mins => p_grace)), 0)::int as late_minutes,
      count(*) filter (where s.cout is not null and s.cout < s.ends_at - make_interval(mins => p_grace))::int as early_count,
      count(*) filter (where not s.clocked and not s.on_leave)::int as no_shows
    from s group by s.membership_id
  )
  select agg.membership_id, coalesce(p.preferred_name, p.full_name, p.email)::text,
    agg.shifts, agg.late_count, agg.late_minutes, agg.early_count, agg.no_shows,
    (select count(*) from public.leave_requests lr join public.leave_types lt on lt.id = lr.leave_type_id
     where lr.membership_id = agg.membership_id and lr.status = 'approved' and lt.attendance_kind is not null
       and lr.starts_on <= p_to and lr.ends_on >= p_from)::int
  from agg
  join public.memberships m on m.id = agg.membership_id
  join public.profiles p on p.id = m.user_id
  order by agg.no_shows desc, agg.late_count desc, 2;
end;
$$;
revoke all on function public.attendance_summary(uuid, date, date, int) from public, anon;
grant execute on function public.attendance_summary(uuid, date, date, int) to authenticated;

-- Worked hours per person per week (Monday start) at one property, against contracted hours.
create or replace function public.overtime_summary(p_location uuid, p_from date, p_to date)
returns table (membership_id uuid, full_name text, week_start date, worked_minutes int, contracted_hours numeric)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_org uuid := private.require_time_manager(p_location);
begin
  if p_to < p_from or p_to - p_from > 92 then
    raise exception 'Choose a period of up to three months.' using errcode = 'P0001';
  end if;
  return query
  with e as (
    select te.membership_id,
      date_trunc('week', (te.clock_in_at at time zone 'Europe/London'))::date as wk,
      greatest(0, round(extract(epoch from (te.clock_out_at - te.clock_in_at)) / 60)::int
        - coalesce(te.break_minutes_override,
            (select coalesce(sum(round(extract(epoch from (tb.ended_at - tb.started_at)) / 60)), 0)::int
             from public.time_breaks tb where tb.entry_id = te.id and tb.ended_at is not null))) as mins
    from public.time_entries te
    where te.organisation_id = v_org and te.location_id = p_location and te.clock_out_at is not null
      and (te.clock_in_at at time zone 'Europe/London')::date between p_from and p_to
      and private.can_view_member(te.membership_id, 'time.manage')
  )
  select e.membership_id, coalesce(p.preferred_name, p.full_name, p.email)::text, e.wk,
    sum(e.mins)::int, rp.contracted_hours
  from e
  join public.memberships m on m.id = e.membership_id
  join public.profiles p on p.id = m.user_id
  left join public.rota_people rp on rp.membership_id = e.membership_id
  group by e.membership_id, p.preferred_name, p.full_name, p.email, e.wk, rp.contracted_hours
  order by 3, 2;
end;
$$;
revoke all on function public.overtime_summary(uuid, date, date) from public, anon;
grant execute on function public.overtime_summary(uuid, date, date) to authenticated;

-- Clocked labour cost by property and department (from the linked shift). Pay access only.
create or replace function public.labour_cost_breakdown(p_org uuid, p_from date, p_to date)
returns table (location_id uuid, department_id uuid, worked_minutes int, cost_pence bigint, uncosted_entries int)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.hr_can(p_org, 'pay.manage') or not private.module_enabled(p_org, 'time_attendance') then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if p_to < p_from or p_to - p_from > 92 then
    raise exception 'Choose a period of up to three months.' using errcode = 'P0001';
  end if;
  return query
  with e as (
    select te.location_id as loc, sh.department_id as dep, te.membership_id,
      (te.clock_in_at at time zone 'Europe/London')::date as d,
      greatest(0, round(extract(epoch from (te.clock_out_at - te.clock_in_at)) / 60)::int
        - coalesce(te.break_minutes_override,
            (select coalesce(sum(round(extract(epoch from (tb.ended_at - tb.started_at)) / 60)), 0)::int
             from public.time_breaks tb where tb.entry_id = te.id and tb.ended_at is not null))) as mins
    from public.time_entries te
    left join public.shifts sh on sh.id = te.shift_id
    where te.organisation_id = p_org and te.clock_out_at is not null
      and (te.clock_in_at at time zone 'Europe/London')::date between p_from and p_to
      and private.can_access_location(p_org, te.location_id)
  )
  select e.loc, e.dep, sum(e.mins)::int,
    coalesce(sum(round(e.mins * r.amount_pence / 60.0)) filter (where r.pay_type = 'hourly'), 0)::bigint,
    count(*) filter (where r.pay_type is distinct from 'hourly')::int
  from e
  left join lateral private.rate_on(e.membership_id, e.d) r on true
  group by e.loc, e.dep
  order by 4 desc;
end;
$$;
revoke all on function public.labour_cost_breakdown(uuid, date, date) from public, anon;
grant execute on function public.labour_cost_breakdown(uuid, date, date) to authenticated;

-- Pay rate changes recorded in a period, with the rate each one replaced. Logged.
create or replace function public.pay_rate_changes(p_org uuid, p_from date, p_to date)
returns table (membership_id uuid, full_name text, pay_type text, amount_pence int,
               previous_pay_type text, previous_pence int, effective_from date, recorded_at timestamptz, note text)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.hr_can(p_org, 'pay.manage') then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if p_to < p_from or p_to - p_from > 366 then
    raise exception 'Choose a period of up to a year.' using errcode = 'P0001';
  end if;
  perform private.hr_log(p_org, null, 'view_pay_list',
    jsonb_build_object('report', 'pay_rate_changes', 'from', p_from, 'to', p_to));
  return query
  select pr.membership_id, coalesce(p.preferred_name, p.full_name, p.email)::text, pr.pay_type, pr.amount_pence,
    prev.pay_type, prev.amount_pence, pr.effective_from, pr.created_at, pr.note
  from private.pay_rates pr
  join public.memberships m on m.id = pr.membership_id
  join public.profiles p on p.id = m.user_id
  left join lateral (
    select x.pay_type, x.amount_pence from private.pay_rates x
    where x.membership_id = pr.membership_id
      and (x.effective_from, x.created_at) < (pr.effective_from, pr.created_at)
    order by x.effective_from desc, x.created_at desc limit 1
  ) prev on true
  where pr.organisation_id = p_org
    and (pr.created_at at time zone 'Europe/London')::date between p_from and p_to
    and private.can_view_member(pr.membership_id, 'pay.manage')
  order by pr.created_at desc;
end;
$$;
revoke all on function public.pay_rate_changes(uuid, date, date) from public, anon;
grant execute on function public.pay_rate_changes(uuid, date, date) to authenticated;

-- People who left (membership removed) in a period. Needs staff.view across every property,
-- because a removed person no longer has a property or department to check against.
create or replace function public.team_leavers(p_org uuid, p_from date, p_to date)
returns table (left_at timestamptz, full_name text, joined_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not (private.module_member(p_org, 'staff')
          and private.has_permission(p_org, 'staff.view')
          and private.has_permission(p_org, 'locations.access_all')) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if p_to < p_from or p_to - p_from > 366 then
    raise exception 'Choose a period of up to a year.' using errcode = 'P0001';
  end if;
  return query
  select al.occurred_at,
    coalesce(p.preferred_name, p.full_name, p.email, 'Former team member')::text,
    nullif(al.changes ->> 'joined_at', '')::timestamptz
  from public.audit_logs al
  left join public.profiles p on p.id = private.try_uuid(al.changes ->> 'user_id')
  where al.organisation_id = p_org and al.entity_type = 'memberships' and al.action = 'delete'
    and (al.occurred_at at time zone 'Europe/London')::date between p_from and p_to
  order by al.occurred_at desc;
end;
$$;
revoke all on function public.team_leavers(uuid, date, date) from public, anon;
grant execute on function public.team_leavers(uuid, date, date) to authenticated;
