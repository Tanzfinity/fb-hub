-- Taventra Hub · First 90 days: keeping new starters (roadmap, owner approved 18/12/2026).
-- Design: docs/superpowers/specs/2026-12-18-first-90-days-design.md (sickness absence included as a
-- sign, owner decision 18/12/2026). Not training: no courses, lessons or progress tracking.
--
-- * Permission staff.new_starters (Staff module): owner, admin, general manager, manager and
--   department manager by default. It reaches the people the holder manages
--   (private.rls_manageable_members: same site, same department unless departments.access_all).
-- * ns_plans (buddy) and ns_checkins (day 7/30/60/90: rating, short note) are written only through
--   ns_set_buddy() and ns_record_checkin(); nobody records their own. Managers in scope read them;
--   the new starter reads only ns_my_plan(): their buddy and check-in dates, never ratings or notes.
-- * ns_signs(): facts for a conversation, never a score, over the last 28 days, for active people
--   who started 0–120 days ago:
--     late             clocked in more than 10 minutes after the shift start, 2+ times (Time & Attendance)
--     missed           a published shift that has ended with no clock-in and no approved leave, 1+
--                      (Rota and Time & Attendance)
--     hours_down       rostered hours in the last 14 days under half those of the first 14 days,
--                      once 28+ days have passed (Rota)
--     requests         new unavailability entries and shift swap offers, 2+
--     sickness         separate approved sickness absences, 2+ (a count only: no dates or reasons)
--     checkin_overdue  check-ins more than 7 days overdue, 1+
-- * ns_early_leavers(): per site (primary assignment), people who left within 90 days of starting
--   and people who started, over the last months. Only people still on file are counted
--   (deleted people are in the 10-year archive, not here).
-- * Clean-up: check-ins and plans are deleted 12 months after day 90, or 12 months after the last
--   day if sooner (private.ns_purge, daily).
-- Tests: supabase/tests/new_starters_test.sql.

insert into public.permissions (key, module_key, description) values
  ('staff.new_starters', 'staff', 'See new starters in their first 90 days, set buddies, record check-ins and see signs to talk about')
on conflict (key) do nothing;

insert into public.role_template_permissions (role_key, permission_key)
select key, 'staff.new_starters' from public.role_templates
where key in ('owner', 'admin', 'general_manager', 'manager', 'department_manager')
on conflict do nothing;

insert into public.role_permissions (organisation_id, role_id, permission_key)
select r.organisation_id, r.id, 'staff.new_starters'
from public.roles r
where r.is_system and r.key in ('owner', 'admin', 'general_manager', 'manager', 'department_manager')
on conflict do nothing;

create table public.ns_plans (
  membership_id uuid primary key,
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  buddy_membership_id uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users (id) on delete set null,
  check (buddy_membership_id is null or buddy_membership_id <> membership_id),
  foreign key (membership_id, organisation_id) references public.memberships (id, organisation_id) on delete cascade,
  foreign key (buddy_membership_id, organisation_id) references public.memberships (id, organisation_id) on delete set null (buddy_membership_id)
);
comment on table public.ns_plans is
  'First 90 days: a new starter''s buddy. Written only by ns_set_buddy(); read by managers with staff.new_starters for the people they manage.';
create index ns_plans_membership_org on public.ns_plans (membership_id, organisation_id);
create index ns_plans_buddy_org on public.ns_plans (buddy_membership_id, organisation_id);
create index ns_plans_org on public.ns_plans (organisation_id);
create index ns_plans_updated_by on public.ns_plans (updated_by);

create table public.ns_checkins (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  membership_id uuid not null,
  day smallint not null check (day in (7, 30, 60, 90)),
  rating text not null check (rating in ('good', 'some_concerns', 'worried')),
  note text check (note is null or (char_length(note) between 1 and 500 and note = btrim(note))),
  done_at timestamptz not null default now(),
  done_by uuid references auth.users (id) on delete set null,
  unique (membership_id, day),
  foreign key (membership_id, organisation_id) references public.memberships (id, organisation_id) on delete cascade
);
comment on table public.ns_checkins is
  'First 90 days: day 7/30/60/90 check-ins (rating, short note; no health or personal details). Written only by ns_record_checkin(); read by managers in scope, never by the person. Deleted 12 months after day 90 or after leaving.';
create index ns_checkins_membership_org on public.ns_checkins (membership_id, organisation_id);
create index ns_checkins_org on public.ns_checkins (organisation_id);
create index ns_checkins_done_by on public.ns_checkins (done_by);

alter table public.ns_plans enable row level security;
alter table public.ns_checkins enable row level security;
revoke all on public.ns_plans from public, anon, authenticated;
revoke all on public.ns_checkins from public, anon, authenticated;
grant select on public.ns_plans to authenticated;
grant select on public.ns_checkins to authenticated;

create policy "Managers see buddies of the people they manage"
  on public.ns_plans for select to authenticated
  using (
    coalesce(organisation_id in (select private.rls_module_orgs('staff')), false)
    and coalesce(membership_id in (select private.rls_manageable_members('staff.new_starters')), false)
  );
create policy "Managers see check-ins of the people they manage"
  on public.ns_checkins for select to authenticated
  using (
    coalesce(organisation_id in (select private.rls_module_orgs('staff')), false)
    and coalesce(membership_id in (select private.rls_manageable_members('staff.new_starters')), false)
  );

-- The caller may use First 90 days in this business (module on and the permission).
create function private.ns_can(p_org uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  return (select auth.uid()) is not null
     and private.module_enabled(p_org, 'staff')
     and private.has_permission(p_org, 'staff.new_starters');
end;
$$;
revoke all on function private.ns_can(uuid) from public, anon, authenticated;

-- Active people in the business the caller manages for First 90 days, with their start date,
-- who started within the given number of days (0 = today) or start later (p_future).
create function private.ns_people(p_org uuid, p_days int, p_future boolean)
returns table (membership_id uuid, starts_on date)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_today date := private.org_today(p_org);
begin
  return query
  select m.id, m.starts_on
  from public.memberships m
  where m.organisation_id = p_org and m.status = 'active' and m.starts_on is not null
    and m.starts_on >= v_today - p_days
    and (p_future or m.starts_on <= v_today)
    and (m.ends_on is null or m.ends_on >= v_today)
    and m.id in (select private.rls_manageable_members('staff.new_starters'));
end;
$$;
revoke all on function private.ns_people(uuid, int, boolean) from public, anon, authenticated;

create function public.ns_set_buddy(p_org uuid, p_membership uuid, p_buddy uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.ns_can(p_org) then
    raise exception 'You do not have permission to do that.' using errcode = '42501';
  end if;
  if p_membership = private.my_membership(p_org) then
    raise exception 'You cannot set your own buddy.' using errcode = '42501';
  end if;
  if not exists (select 1 from private.ns_people(p_org, 120, true) p where p.membership_id = p_membership) then
    raise exception 'You do not have permission to do that.' using errcode = '42501';
  end if;
  if p_buddy is not null and (
       p_buddy = p_membership
       or not exists (select 1 from public.memberships b
                      where b.id = p_buddy and b.organisation_id = p_org and b.status = 'active')
       or not exists (select 1 from public.employee_assignments mine
                      join public.employee_assignments theirs on theirs.location_id = mine.location_id
                      where mine.membership_id = p_membership and theirs.membership_id = p_buddy)) then
    raise exception 'Choose someone who works at the same site.' using errcode = '22023';
  end if;
  insert into public.ns_plans (membership_id, organisation_id, buddy_membership_id, updated_at, updated_by)
  values (p_membership, p_org, p_buddy, now(), (select auth.uid()))
  on conflict (membership_id) do update
    set buddy_membership_id = excluded.buddy_membership_id, updated_at = now(), updated_by = excluded.updated_by;
end;
$$;
revoke all on function public.ns_set_buddy(uuid, uuid, uuid) from public, anon;
grant execute on function public.ns_set_buddy(uuid, uuid, uuid) to authenticated;
comment on function public.ns_set_buddy(uuid, uuid, uuid) is
  'First 90 days: set or clear a new starter''s buddy (someone active at the same site). staff.new_starters for people the caller manages; never yourself.';

create function public.ns_record_checkin(p_org uuid, p_membership uuid, p_day int, p_rating text, p_note text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_start date;
  v_today date := private.org_today(p_org);
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_id uuid;
begin
  if not private.ns_can(p_org) then
    raise exception 'You do not have permission to do that.' using errcode = '42501';
  end if;
  if p_membership = private.my_membership(p_org) then
    raise exception 'You cannot record your own check-in.' using errcode = '42501';
  end if;
  if p_membership not in (select private.rls_manageable_members('staff.new_starters')) then
    raise exception 'You do not have permission to do that.' using errcode = '42501';
  end if;
  if p_day is null or p_day not in (7, 30, 60, 90)
     or p_rating is null or p_rating not in ('good', 'some_concerns', 'worried')
     or char_length(coalesce(v_note, '')) > 500 then
    raise exception 'Check the check-in details.' using errcode = '22023';
  end if;
  select m.starts_on into v_start from public.memberships m
  where m.id = p_membership and m.organisation_id = p_org and m.status = 'active';
  if v_start is null or v_today < v_start or v_today > v_start + 120 then
    raise exception 'Check-ins can be recorded from the start date to 120 days after it.' using errcode = '22023';
  end if;
  insert into public.ns_checkins (organisation_id, membership_id, day, rating, note, done_at, done_by)
  values (p_org, p_membership, p_day, p_rating, v_note, now(), (select auth.uid()))
  on conflict (membership_id, day) do update
    set rating = excluded.rating, note = excluded.note, done_at = now(), done_by = excluded.done_by
  returning id into v_id;
  return v_id;
end;
$$;
revoke all on function public.ns_record_checkin(uuid, uuid, int, text, text) from public, anon;
grant execute on function public.ns_record_checkin(uuid, uuid, int, text, text) to authenticated;
comment on function public.ns_record_checkin(uuid, uuid, int, text, text) is
  'First 90 days: record (or change) the day 7/30/60/90 check-in: rating and optional short note. staff.new_starters for people the caller manages; never yourself; from the start date to 120 days after.';

create function public.ns_new_starters(p_org uuid)
returns table (membership_id uuid, starts_on date, buddy_membership_id uuid, done_days int[])
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if not private.ns_can(p_org) then
    raise exception 'You do not have permission to do that.' using errcode = '42501';
  end if;
  return query
  select p.membership_id, p.starts_on, pl.buddy_membership_id,
         coalesce((select array_agg(c.day::int order by c.day) from public.ns_checkins c
                   where c.membership_id = p.membership_id), '{}')
  from private.ns_people(p_org, 120, true) p
  left join public.ns_plans pl on pl.membership_id = p.membership_id
  order by p.starts_on desc, p.membership_id;
end;
$$;
revoke all on function public.ns_new_starters(uuid) from public, anon;
grant execute on function public.ns_new_starters(uuid) to authenticated;
comment on function public.ns_new_starters(uuid) is
  'First 90 days: active people the caller manages who started up to 120 days ago or start later, with buddy and check-in days done.';

create function public.ns_signs(p_org uuid)
returns table (membership_id uuid, sign text, n int)
language plpgsql
stable
security definer
set search_path = ''
set jit = off
as $$
#variable_conflict use_column
declare
  v_today date;
  v_tz text;
  v_from date;
  v_rota boolean;
  v_time boolean;
begin
  if not private.ns_can(p_org) then
    raise exception 'You do not have permission to do that.' using errcode = '42501';
  end if;
  v_today := private.org_today(p_org);
  v_from := v_today - 27;
  select coalesce(o.timezone, 'Europe/London') into v_tz from public.organisations o where o.id = p_org;
  v_rota := private.module_enabled(p_org, 'rota');
  v_time := v_rota and private.module_enabled(p_org, 'time_attendance');

  return query
  with people as materialized (
    select p.membership_id as mid, p.starts_on from private.ns_people(p_org, 120, false) p
  ),
  shifts as materialized (
    select s.id, s.membership_id as mid, s.starts_at, s.ends_at,
           (s.starts_at at time zone v_tz)::date as day,
           greatest(0, round(extract(epoch from (s.ends_at - s.starts_at)) / 60) - coalesce(s.break_minutes, 0))::int as mins
    from public.shifts s
    join people p on p.mid = s.membership_id
    where v_rota and s.organisation_id = p_org and s.status = 'published'
      and s.starts_at >= ((p.starts_on)::timestamp at time zone v_tz)
      and s.starts_at < ((v_today + 1)::timestamp at time zone v_tz)
  ),
  late as (
    select t.membership_id as mid, count(*)::int as n
    from public.time_entries t
    join people p on p.mid = t.membership_id
    cross join lateral (
      select s.starts_at from shifts s
      where s.mid = t.membership_id
        and (s.id = t.shift_id
             or (t.shift_id is null and t.clock_in_at between s.starts_at - interval '2 hours' and s.ends_at))
      order by (s.id = t.shift_id) desc, abs(extract(epoch from (t.clock_in_at - s.starts_at)))
      limit 1) sh
    where v_time and t.organisation_id = p_org
      and t.clock_in_at >= (v_from::timestamp at time zone v_tz)
      and t.clock_in_at > sh.starts_at + interval '10 minutes'
    group by 1
  ),
  missed as (
    select s.mid, count(*)::int as n
    from shifts s
    where v_time and s.day >= v_from and s.ends_at < now()
      and not exists (
        select 1 from public.time_entries t
        where t.membership_id = s.mid and t.organisation_id = p_org
          and (t.shift_id = s.id or t.clock_in_at between s.starts_at - interval '2 hours' and s.ends_at))
      and not exists (
        select 1 from public.leave_requests lr
        where lr.membership_id = s.mid and lr.organisation_id = p_org and lr.status = 'approved'
          and s.day between lr.starts_on and lr.ends_on)
    group by 1
  ),
  hours as (
    select p.mid,
           coalesce(sum(s.mins) filter (where s.day < p.starts_on + 14), 0) as first_mins,
           coalesce(sum(s.mins) filter (where s.day > v_today - 14), 0) as last_mins
    from people p
    left join shifts s on s.mid = p.mid
    where v_rota and p.starts_on <= v_today - 28
    group by p.mid
  ),
  requests as (
    select r.mid, count(*)::int as n from (
      select a.membership_id as mid from public.availability a join people p on p.mid = a.membership_id
      where a.organisation_id = p_org and a.created_at >= (v_from::timestamp at time zone v_tz)
      union all
      select w.from_membership_id from public.shift_swaps w join people p on p.mid = w.from_membership_id
      where w.organisation_id = p_org and w.created_at >= (v_from::timestamp at time zone v_tz)
    ) r group by 1
  ),
  sickness as (
    select lr.membership_id as mid, count(*)::int as n
    from public.leave_requests lr
    join people p on p.mid = lr.membership_id
    join public.leave_types lt on lt.id = lr.leave_type_id and lt.system_key = 'sick'
    where lr.organisation_id = p_org and lr.status = 'approved'
      and lr.starts_on <= v_today and lr.ends_on >= v_from
    group by 1
  ),
  overdue as (
    select p.mid, count(*)::int as n
    from people p
    cross join unnest(array[7, 30, 60, 90]) d(day)
    where p.starts_on + d.day < v_today - 7
      and not exists (select 1 from public.ns_checkins c where c.membership_id = p.mid and c.day = d.day)
    group by 1
  )
  select l.mid, 'late', l.n from late l where l.n >= 2
  union all select m.mid, 'missed', m.n from missed m where m.n >= 1
  union all select h.mid, 'hours_down', 1 from hours h where h.first_mins > 0 and h.last_mins * 2 < h.first_mins
  union all select r.mid, 'requests', r.n from requests r where r.n >= 2
  union all select s.mid, 'sickness', s.n from sickness s where s.n >= 2
  union all select o.mid, 'checkin_overdue', o.n from overdue o where o.n >= 1
  order by 1, 2;
end;
$$;
revoke all on function public.ns_signs(uuid) from public, anon;
grant execute on function public.ns_signs(uuid) to authenticated;
comment on function public.ns_signs(uuid) is
  'First 90 days: facts to talk about (late, missed, hours_down, requests, sickness, checkin_overdue) over the last 28 days for new starters the caller manages. Counts only; never a score.';

create function public.ns_early_leavers(p_org uuid, p_months int default 12)
returns table (location_id uuid, leavers int, starters int)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_today date;
  v_from date;
  v_all boolean;
begin
  if not private.ns_can(p_org) then
    raise exception 'You do not have permission to do that.' using errcode = '42501';
  end if;
  if p_months is null or p_months not between 1 and 24 then
    raise exception 'Choose between 1 and 24 months.' using errcode = '22023';
  end if;
  v_today := private.org_today(p_org);
  v_from := (v_today - make_interval(months => p_months))::date;
  v_all := private.has_permission(p_org, 'locations.access_all');
  return query
  with people as (
    select m.id, m.starts_on, m.ends_on,
           (select ea.location_id from public.employee_assignments ea
            where ea.membership_id = m.id and ea.organisation_id = p_org
            order by ea.is_primary desc, ea.created_at, ea.id limit 1) as loc
    from public.memberships m
    where m.organisation_id = p_org and m.starts_on is not null
      and (m.starts_on > v_from or (m.ends_on is not null and m.ends_on > v_from))
  )
  select p.loc,
         count(*) filter (where p.ends_on is not null and p.ends_on > v_from and p.ends_on <= v_today
                          and p.ends_on - p.starts_on < 90)::int,
         count(*) filter (where p.starts_on > v_from and p.starts_on <= v_today)::int
  from people p
  group by p.loc
  having (p.loc is null and v_all) or (p.loc is not null and (v_all or private.can_access_location(p_org, p.loc)))
  order by p.loc;
end;
$$;
revoke all on function public.ns_early_leavers(uuid, int) from public, anon;
grant execute on function public.ns_early_leavers(uuid, int) to authenticated;
comment on function public.ns_early_leavers(uuid, int) is
  'First 90 days: per site, people who left within 90 days of starting and people who started, over the last months. Counts only; sites the caller can reach.';

create function public.ns_my_plan(p_org uuid)
returns table (starts_on date, buddy_name text, day int, due_on date, done boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_mid uuid := private.my_membership(p_org);
  v_today date;
begin
  if v_mid is null or not private.module_enabled(p_org, 'staff') then
    return;
  end if;
  v_today := private.org_today(p_org);
  return query
  select m.starts_on,
         (select coalesce(nullif(btrim(pr.preferred_name), ''), nullif(btrim(pr.full_name), ''), pr.email)
          from public.ns_plans pl
          join public.memberships b on b.id = pl.buddy_membership_id and b.status = 'active'
          join public.profiles pr on pr.id = b.user_id
          where pl.membership_id = m.id),
         d.day, m.starts_on + d.day,
         exists (select 1 from public.ns_checkins c where c.membership_id = m.id and c.day = d.day)
  from public.memberships m
  cross join unnest(array[7, 30, 60, 90]) d(day)
  where m.id = v_mid and m.starts_on is not null
    and m.starts_on <= v_today and m.starts_on >= v_today - 90
  order by d.day;
end;
$$;
revoke all on function public.ns_my_plan(uuid) from public, anon;
grant execute on function public.ns_my_plan(uuid) to authenticated;
comment on function public.ns_my_plan(uuid) is
  'First 90 days for the caller: start date, buddy''s name and the four check-in dates with done or not. Never ratings or notes.';

-- Check-ins due today or earlier and not done, for the Action Centre (one per person: the earliest).
create function private.ns_attention(p_org uuid)
returns table (membership_id uuid, day int, due_on date, overdue_days int, person text, location_id uuid)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_today date;
begin
  if p_org is null or not private.ns_can(p_org) then
    return;
  end if;
  v_today := private.org_today(p_org);
  return query
  select distinct on (p.membership_id) p.membership_id, d.day, p.starts_on + d.day, v_today - (p.starts_on + d.day),
         coalesce(nullif(btrim(pr.preferred_name), ''), nullif(btrim(pr.full_name), ''), pr.email, ''),
         (select ea.location_id from public.employee_assignments ea
          where ea.membership_id = p.membership_id order by ea.is_primary desc, ea.created_at, ea.id limit 1)
  from private.ns_people(p_org, 120, false) p
  cross join unnest(array[7, 30, 60, 90]) d(day)
  join public.memberships m on m.id = p.membership_id
  left join public.profiles pr on pr.id = m.user_id
  where p.starts_on + d.day <= v_today
    and p.membership_id <> coalesce(private.my_membership(p_org), '00000000-0000-0000-0000-000000000000'::uuid)
    and not exists (select 1 from public.ns_checkins c where c.membership_id = p.membership_id and c.day = d.day)
  order by p.membership_id, d.day;
end;
$$;
revoke all on function private.ns_attention(uuid) from public, anon;
grant execute on function private.ns_attention(uuid) to authenticated;

create function private.ns_purge()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.ns_checkins c
  using public.memberships m
  where m.id = c.membership_id
    and (m.starts_on is null
         or m.starts_on + 90 + 365 < private.org_today(m.organisation_id)
         or (m.ends_on is not null and m.ends_on + 365 < private.org_today(m.organisation_id)));
  delete from public.ns_plans p
  using public.memberships m
  where m.id = p.membership_id
    and (m.starts_on is null
         or m.starts_on + 90 + 365 < private.org_today(m.organisation_id)
         or (m.ends_on is not null and m.ends_on + 365 < private.org_today(m.organisation_id)));
end;
$$;
revoke all on function private.ns_purge() from public, anon, authenticated;

select cron.schedule('ns-purge', '41 4 * * *', 'select private.ns_purge()');
