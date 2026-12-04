-- Taventra Hub · start and end dates for people in a business (04/12/2026).
-- Owner: "On people put a start date and an end date on the business. When they
-- end businesses can delete them, keep them and reactivate them when need it."
--
-- * memberships.starts_on / ends_on. The end date is the person's last day:
--   access ends after it (or at once with "end access now").
-- * Written only through set_member_dates() and reactivate_member(), with the
--   same checks as delete_member(): people.manage, every permission of the
--   person's role, may manage them, never yourself, never the last owner.
-- * An hourly job ends access for people whose last day has passed.
-- * The Staff module's staff_profiles.start_date stays in step with starts_on.
-- * Someone who has left is kept (status 'suspended' with ends_on set) until a
--   manager reactivates them or deletes them (delete_member, 10-year archive).

alter table public.memberships
  add column starts_on date default ((now() at time zone 'Europe/London')::date),
  add column ends_on date,
  add constraint memberships_dates_order check (ends_on is null or starts_on is null or ends_on >= starts_on);

comment on column public.memberships.starts_on is 'First day with the business (London date).';
comment on column public.memberships.ends_on is 'Last day with the business (London date); access ends after it.';

-- Existing people: the Staff profile start date, otherwise the day they joined.
update public.memberships m
set starts_on = coalesce(
  (select s.start_date from public.staff_profiles s where s.membership_id = m.id),
  (m.joined_at at time zone 'Europe/London')::date);

-- 1. Who may change a person's dates --------------------------------------------
create or replace function private.check_member_manageable(m public.memberships, p_action text)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is null then
    raise exception 'Not signed in.' using errcode = '28000';
  end if;
  if m.id is null or m.deleted_at is not null then
    raise exception 'Person not found.' using errcode = 'P0002';
  end if;
  if m.user_id = (select auth.uid()) then
    raise exception 'You cannot % yourself.', p_action using errcode = '42501';
  end if;
  if not private.has_permission(m.organisation_id, 'people.manage')
     or not private.holds_all_role_permissions(m.role_id)
     or not private.can_manage_member(m.id, 'people.manage') then
    raise exception 'You do not have permission to change this person.' using errcode = '42501';
  end if;
end;
$$;
revoke all on function private.check_member_manageable(public.memberships, text) from public, anon, authenticated;

-- 2. Set start and end dates -----------------------------------------------------
create or replace function public.set_member_dates(
  p_membership uuid, p_starts_on date, p_ends_on date, p_end_now boolean default false
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  m public.memberships;
  v_today date;
  v_end date := p_ends_on;
begin
  select * into m from public.memberships where id = p_membership for update;
  perform private.check_member_manageable(m, 'change the dates of');
  v_today := private.org_today(m.organisation_id);
  if p_end_now then
    v_end := least(coalesce(v_end, v_today), v_today);
  end if;
  if p_starts_on is not null and v_end is not null and v_end < p_starts_on then
    raise exception 'The end date must be on or after the start date.' using errcode = '22023';
  end if;
  if v_end is not null and exists (
       select 1 from public.roles r where r.id = m.role_id and r.key = 'owner')
     and not exists (
       select 1 from public.memberships o join public.roles r on r.id = o.role_id
       where o.organisation_id = m.organisation_id and o.id <> m.id and r.key = 'owner'
         and o.status = 'active' and o.deleted_at is null and o.ends_on is null) then
    raise exception 'An organisation must keep at least one active owner.' using errcode = 'P0001';
  end if;

  update public.memberships
  set starts_on = p_starts_on,
      ends_on = v_end,
      status = case when v_end is not null and (p_end_now or v_end < v_today) then 'suspended' else status end
  where id = m.id;
  update public.staff_profiles set start_date = p_starts_on
  where membership_id = m.id and start_date is distinct from p_starts_on;

  return case
    when v_end is not null and (p_end_now or v_end < v_today) then 'ended'
    when v_end is not null then 'leaving'
    else 'saved' end;
end;
$$;
revoke all on function public.set_member_dates(uuid, date, date, boolean) from public, anon;
grant execute on function public.set_member_dates(uuid, date, date, boolean) to authenticated;

-- 3. Reactivate someone who left (or was suspended) -------------------------------
create or replace function public.reactivate_member(p_membership uuid, p_starts_on date default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  m public.memberships;
begin
  select * into m from public.memberships where id = p_membership for update;
  perform private.check_member_manageable(m, 'reactivate');
  update public.memberships
  set status = 'active', ends_on = null, starts_on = coalesce(p_starts_on, starts_on)
  where id = m.id;
  if p_starts_on is not null then
    update public.staff_profiles set start_date = p_starts_on
    where membership_id = m.id and start_date is distinct from p_starts_on;
  end if;
end;
$$;
revoke all on function public.reactivate_member(uuid, date) from public, anon;
grant execute on function public.reactivate_member(uuid, date) to authenticated;

-- Reactivating through the older Suspend/Reactivate button clears a past end
-- date, so the hourly job does not end their access again.
create or replace function private.membership_reactivate_clears_end()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = 'active' and old.status <> 'active' and new.ends_on is not null
     and new.ends_on is not distinct from old.ends_on
     and new.ends_on < private.org_today(new.organisation_id) then
    new.ends_on := null;
  end if;
  return new;
end;
$$;
revoke all on function private.membership_reactivate_clears_end() from public, anon, authenticated;
create trigger memberships_reactivate_clears_end before update of status on public.memberships
  for each row execute function private.membership_reactivate_clears_end();

-- 4. Staff profile start date stays in step ----------------------------------------
create or replace function private.staff_profile_sync_start()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.memberships set starts_on = new.start_date
  where id = new.membership_id and new.start_date is not null
    and starts_on is distinct from new.start_date
    and (ends_on is null or new.start_date is null or new.start_date <= ends_on);
  return null;
end;
$$;
revoke all on function private.staff_profile_sync_start() from public, anon, authenticated;
create trigger staff_profiles_sync_start after insert or update of start_date on public.staff_profiles
  for each row execute function private.staff_profile_sync_start();

-- 5. End access after the last day (hourly) ----------------------------------------
create or replace function private.end_due_memberships()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
  n integer := 0;
begin
  for r in
    select m.id from public.memberships m
    where m.status = 'active' and m.deleted_at is null and m.ends_on is not null
      and m.ends_on < private.org_today(m.organisation_id)
  loop
    begin
      update public.memberships set status = 'suspended' where id = r.id;
      n := n + 1;
    exception when others then
      -- e.g. the last owner: leave them active rather than stop the whole job.
      null;
    end;
  end loop;
  return n;
end;
$$;
revoke all on function private.end_due_memberships() from public, anon, authenticated;

select cron.schedule('end-memberships', '7 * * * *', 'select private.end_due_memberships()');
