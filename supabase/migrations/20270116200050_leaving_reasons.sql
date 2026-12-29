-- Taventra Hub · reason for leaving (owner, 29/12/2026).
-- A short fixed list with "Prefer not to record"; no free text, so no health details can be typed. The reason
-- sits in private.leaving_reasons, not on memberships, because colleagues may read that table. It is written
-- and read only by people who may set the person's leaving date (check_member_manageable: people.manage, all
-- the permissions of the person's role, and the person in reach), and it is in no audit entry.
-- It is deleted when the end date is removed, when the person comes back and when they are deleted.
-- set_member_dates gets a fifth parameter with a default, so it is dropped and made again with its grants;
-- null keeps the reason there is. member_dates_list() is the Joiners and leavers page.
-- Previous version: 20270104100050_last_owner_lock. Test: supabase/tests/leaving_test.sql.
create table private.leaving_reasons (
  membership_id uuid primary key,
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  reason text not null check (reason in ('new_job', 'pay_hours', 'moving_study', 'contract_end', 'retirement',
                                         'redundancy', 'dismissal', 'other', 'not_recorded')),
  recorded_by uuid,
  recorded_at timestamptz not null default now(),
  foreign key (membership_id, organisation_id) references public.memberships (id, organisation_id) on delete cascade
);
create index leaving_reasons_member_idx on private.leaving_reasons (membership_id, organisation_id);
create index leaving_reasons_org_idx on private.leaving_reasons (organisation_id);
alter table private.leaving_reasons enable row level security;
revoke all on private.leaving_reasons from public, anon, authenticated;
comment on table private.leaving_reasons is
  'Why someone is leaving, from a fixed list. Reached only through set_member_dates and member_dates_list. Never health details.';

create function private.leaving_reason_forget()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from private.leaving_reasons where membership_id = new.id;
  return null;
end;
$$;
revoke all on function private.leaving_reason_forget() from public, anon, authenticated;
create trigger memberships_forget_leaving_reason after update of ends_on, deleted_at, status on public.memberships
  for each row when ((new.ends_on is null and old.ends_on is not null) or (new.deleted_at is not null and old.deleted_at is null))
  execute function private.leaving_reason_forget();

drop function public.set_member_dates(uuid, date, date, boolean);
CREATE FUNCTION public.set_member_dates(p_membership uuid, p_starts_on date, p_ends_on date, p_end_now boolean DEFAULT false, p_reason text DEFAULT null)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  m public.memberships;
  v_today date;
  v_end date := p_ends_on;
begin
  select * into m from public.memberships where id = p_membership for update;
  perform private.check_member_manageable(m, 'change the dates of');
  if p_reason is not null and p_reason not in ('new_job', 'pay_hours', 'moving_study', 'contract_end', 'retirement',
                                               'redundancy', 'dismissal', 'other', 'not_recorded') then
    raise exception 'Choose a reason from the list.' using errcode = '22023';
  end if;
  v_today := private.org_today(m.organisation_id);
  if p_end_now then
    v_end := least(coalesce(v_end, v_today), v_today);
  end if;
  if p_starts_on is not null and v_end is not null and v_end < p_starts_on then
    raise exception 'The end date must be on or after the start date.' using errcode = '22023';
  end if;
  if v_end is not null and exists (
       select 1 from public.roles r where r.id = m.role_id and r.key = 'owner') then
    perform 1 from public.organisations o where o.id = m.organisation_id for no key update;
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

  -- Without an end date there is no reason (the trigger has removed any there was).
  if v_end is not null and p_reason is not null then
    insert into private.leaving_reasons (membership_id, organisation_id, reason, recorded_by)
    values (m.id, m.organisation_id, p_reason, (select auth.uid()))
    on conflict (membership_id) do update
      set reason = excluded.reason, recorded_by = excluded.recorded_by, recorded_at = now();
  end if;

  return case
    when v_end is not null and (p_end_now or v_end < v_today) then 'ended'
    when v_end is not null then 'leaving'
    else 'saved' end;
end;
$function$;

revoke all on function public.set_member_dates(uuid, date, date, boolean, text) from public, anon;
grant execute on function public.set_member_dates(uuid, date, date, boolean, text) to authenticated;

-- The people whose dates the caller may set, with their reason. Everybody the settings page allows, no others.
create function public.member_dates_list(p_org uuid)
returns table (membership_id uuid, full_name text, status text, starts_on date, ends_on date, reason text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.has_permission(p_org, 'people.manage') then
    raise exception 'You do not have permission to do that.' using errcode = '42501';
  end if;
  return query
  with roles as materialized (
    select r.id from public.roles r where r.organisation_id = p_org and private.holds_all_role_permissions(r.id)
  )
  select m.id, private.person_name(p.preferred_name, p.full_name), m.status, m.starts_on, m.ends_on, l.reason
  from public.memberships m
  left join public.profiles p on p.id = m.user_id
  left join private.leaving_reasons l on l.membership_id = m.id
  where m.organisation_id = p_org and m.deleted_at is null and m.user_id <> (select auth.uid())
    and m.role_id in (select roles.id from roles)
    and m.id in (select private.rls_manageable_members('people.manage'))
  order by m.id;
end;
$$;
revoke all on function public.member_dates_list(uuid) from public, anon;
grant execute on function public.member_dates_list(uuid) to authenticated;
