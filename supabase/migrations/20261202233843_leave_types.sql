-- F&B Hub · Stage H3a · Leave types and bank holidays
--
-- Each business sets up its own leave types (UK defaults are added for every
-- workspace): paid, unpaid or statutory pay (the payroll provider calculates
-- statutory pay), a pay multiplier, whether it uses the annual leave allowance,
-- whether it counts towards hours worked, whether it needs approval and whether
-- staff can ask for it themselves (no-shows and unplanned absences are recorded
-- by a manager). A type in use cannot be deleted; it is archived instead.
--
-- Deliberately no "sickness" default: the owner decided (02/12/2026) not to
-- store health information until a DPIA and an Article 9 policy are in place.
--
-- Bank holidays are kept per business (standard dates are added from the
-- statutory rules by the app; managers can add or remove days). Leave requests
-- get a type and the hours each day counts for.

-- Leave types ---------------------------------------------------------------------
create table public.leave_types (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  system_key text check (system_key is null or system_key in
    ('holiday', 'bank_holiday', 'toil', 'compassionate', 'family', 'unpaid', 'other', 'absence', 'no_show')),
  name text not null check (char_length(name) between 1 and 60),
  pay_type text not null default 'paid' check (pay_type in ('paid', 'unpaid', 'statutory')),
  pay_multiplier numeric(4, 2) not null default 1 check (pay_multiplier between 0 and 3),
  uses_allowance boolean not null default false,
  counts_as_worked boolean not null default true,
  needs_approval boolean not null default true,
  staff_can_request boolean not null default true,
  attendance_kind text check (attendance_kind is null or attendance_kind in ('no_show', 'unplanned')),
  sort_order smallint not null default 100,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  unique (id, organisation_id),
  unique (organisation_id, system_key),
  check (pay_type = 'paid' or not uses_allowance)
);
comment on table public.leave_types is
  'Leave and absence types per business. Records only the type of absence, never a health reason.';
create index leave_types_org_idx on public.leave_types (organisation_id, sort_order);
create trigger leave_types_audit after insert or update or delete on public.leave_types
  for each row execute function private.audit_row_change('organisation_id');

alter table public.leave_types enable row level security;
revoke all on public.leave_types from anon, authenticated;
grant select, delete on public.leave_types to authenticated;
grant insert (organisation_id, name, pay_type, pay_multiplier, uses_allowance, counts_as_worked,
              needs_approval, staff_can_request, attendance_kind, sort_order)
  on public.leave_types to authenticated;
grant update (name, pay_type, pay_multiplier, uses_allowance, counts_as_worked, needs_approval,
              staff_can_request, attendance_kind, sort_order, archived_at)
  on public.leave_types to authenticated;

create policy "Rota members read leave types"
  on public.leave_types for select to authenticated
  using ((select private.module_member(organisation_id, 'rota')));
create policy "Rota managers with access to every property add leave types"
  on public.leave_types for insert to authenticated
  with check (
    (select private.module_member(organisation_id, 'rota'))
    and (select private.has_permission(organisation_id, 'rota.manage'))
    and (select private.has_permission(organisation_id, 'locations.access_all'))
  );
create policy "Rota managers with access to every property change leave types"
  on public.leave_types for update to authenticated
  using (
    (select private.module_member(organisation_id, 'rota'))
    and (select private.has_permission(organisation_id, 'rota.manage'))
    and (select private.has_permission(organisation_id, 'locations.access_all'))
  )
  with check (true);
create policy "Rota managers with access to every property delete unused leave types"
  on public.leave_types for delete to authenticated
  using (
    (select private.module_member(organisation_id, 'rota'))
    and (select private.has_permission(organisation_id, 'rota.manage'))
    and (select private.has_permission(organisation_id, 'locations.access_all'))
  );

-- UK defaults for a workspace.
create or replace function private.seed_leave_types(p_org uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.leave_types
    (organisation_id, system_key, name, pay_type, uses_allowance, counts_as_worked,
     needs_approval, staff_can_request, attendance_kind, sort_order)
  values
    (p_org, 'holiday', 'Holiday', 'paid', true, true, true, true, null, 10),
    (p_org, 'bank_holiday', 'Bank holiday', 'paid', true, true, true, true, null, 20),
    (p_org, 'toil', 'Time off in lieu', 'paid', false, true, true, true, null, 30),
    (p_org, 'compassionate', 'Compassionate leave', 'paid', false, true, true, true, null, 40),
    (p_org, 'family', 'Family leave (statutory pay)', 'statutory', false, false, true, true, null, 50),
    (p_org, 'unpaid', 'Unpaid leave', 'unpaid', false, false, true, true, null, 60),
    (p_org, 'other', 'Other leave', 'unpaid', false, false, true, true, null, 70),
    (p_org, 'absence', 'Unplanned absence', 'unpaid', false, false, false, false, 'unplanned', 80),
    (p_org, 'no_show', 'No-show', 'unpaid', false, false, false, false, 'no_show', 90)
  on conflict (organisation_id, system_key) do nothing;
$$;
revoke all on function private.seed_leave_types(uuid) from public;

create or replace function private.organisation_after_insert_leave_types()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.seed_leave_types(new.id);
  return new;
end;
$$;
revoke all on function private.organisation_after_insert_leave_types() from public;
create trigger organisations_seed_leave_types after insert on public.organisations
  for each row execute function private.organisation_after_insert_leave_types();

select private.seed_leave_types(o.id) from public.organisations o;

-- Rota settings: bank holiday region and the hours a day of leave counts for -------
alter table public.rota_settings
  add column bank_holiday_region text not null default 'england_wales'
    check (bank_holiday_region in ('england_wales', 'scotland', 'northern_ireland')),
  add column leave_day_hours numeric(4, 2) not null default 8 check (leave_day_hours > 0 and leave_day_hours <= 24);
comment on column public.rota_settings.leave_day_hours is
  'Hours a day of paid leave counts for when the person has no contracted hours (contracted hours ÷ 5 otherwise).';
grant insert (bank_holiday_region, leave_day_hours) on public.rota_settings to authenticated;
grant update (bank_holiday_region, leave_day_hours) on public.rota_settings to authenticated;

-- Bank holidays per business -------------------------------------------------------
create table public.bank_holidays (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  holiday_on date not null,
  name text not null check (char_length(name) between 1 and 60),
  created_at timestamptz not null default now(),
  unique (organisation_id, holiday_on)
);
create trigger bank_holidays_audit after insert or update or delete on public.bank_holidays
  for each row execute function private.audit_row_change('organisation_id');

alter table public.bank_holidays enable row level security;
revoke all on public.bank_holidays from anon, authenticated;
grant select, delete on public.bank_holidays to authenticated;
grant insert (organisation_id, holiday_on, name) on public.bank_holidays to authenticated;

create policy "Rota members read bank holidays"
  on public.bank_holidays for select to authenticated
  using ((select private.module_member(organisation_id, 'rota')));
create policy "Rota managers with access to every property add bank holidays"
  on public.bank_holidays for insert to authenticated
  with check (
    (select private.module_member(organisation_id, 'rota'))
    and (select private.has_permission(organisation_id, 'rota.manage'))
    and (select private.has_permission(organisation_id, 'locations.access_all'))
  );
create policy "Rota managers with access to every property remove bank holidays"
  on public.bank_holidays for delete to authenticated
  using (
    (select private.module_member(organisation_id, 'rota'))
    and (select private.has_permission(organisation_id, 'rota.manage'))
    and (select private.has_permission(organisation_id, 'locations.access_all'))
  );

-- Leave requests: type, hours a day, who recorded it ---------------------------------
alter table public.leave_requests
  add column leave_type_id uuid,
  add column hours_per_day numeric(4, 2) check (hours_per_day is null or (hours_per_day > 0 and hours_per_day <= 24)),
  add column recorded_by uuid references auth.users (id) on delete set null;
comment on column public.leave_requests.hours_per_day is
  'Hours each day counts for (null: contracted hours ÷ 5, or the organisation''s leave day hours).';
comment on column public.leave_requests.recorded_by is 'Set when a manager recorded the leave or absence for the person.';

update public.leave_requests r
set leave_type_id = t.id
from public.leave_types t
where t.organisation_id = r.organisation_id
  and t.system_key = case r.kind when 'annual_leave' then 'holiday' when 'unpaid' then 'unpaid' else 'other' end;

alter table public.leave_requests
  alter column leave_type_id set not null,
  add constraint leave_requests_type_fk foreign key (leave_type_id, organisation_id)
    references public.leave_types (id, organisation_id);
create index leave_requests_type_idx on public.leave_requests (leave_type_id);

-- `kind` is now derived from the type (kept for existing balance code):
-- uses the allowance → annual_leave, unpaid → unpaid, anything else → other.
create or replace function private.leave_before_write()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_mine boolean;
  v_for text := nullif(current_setting('fbhub.leave_for', true), '');
  v_type public.leave_types;
begin
  if tg_op = 'INSERT' then
    select * into v_type from public.leave_types
      where id = new.leave_type_id and organisation_id = new.organisation_id;
    if v_type.id is null or v_type.archived_at is not null then
      raise exception 'Choose a type of leave.' using errcode = 'P0001';
    end if;
    new.kind := case when v_type.uses_allowance then 'annual_leave'
                     when v_type.pay_type = 'unpaid' then 'unpaid' else 'other' end;
    new.decision_note := null;
    if v_for is not null then
      -- Recorded by a manager through public.record_leave().
      new.membership_id := v_for::uuid;
      new.status := 'approved';
      new.recorded_by := (select auth.uid());
      new.decided_by := (select auth.uid());
      new.decided_at := now();
      return new;
    end if;
    new.membership_id := private.my_membership(new.organisation_id);
    if new.membership_id is null then
      raise exception 'You are not a member of this organisation.' using errcode = '42501';
    end if;
    if not v_type.staff_can_request then
      raise exception 'A manager records this type of absence.' using errcode = 'P0001';
    end if;
    new.recorded_by := null;
    if v_type.needs_approval then
      new.status := 'pending';
      new.decided_by := null;
      new.decided_at := null;
    else
      new.status := 'approved';
      new.decided_by := null;
      new.decided_at := now();
    end if;
    return new;
  end if;
  if new.leave_type_id is distinct from old.leave_type_id or new.hours_per_day is distinct from old.hours_per_day then
    raise exception 'That change is not allowed.' using errcode = 'P0001';
  end if;
  v_mine := old.membership_id = private.my_membership(old.organisation_id);
  if new.status = old.status then
    raise exception 'Nothing to change.' using errcode = 'P0001';
  end if;
  if new.status = 'cancelled' then
    if old.status not in ('pending', 'approved')
       or not (v_mine
               or (old.recorded_by is not null
                   and private.has_permission(old.organisation_id, 'rota.manage')
                   and private.can_manage_member(old.membership_id, 'rota.manage'))) then
      raise exception 'Only the person who asked can cancel this request.' using errcode = 'P0001';
    end if;
  elsif new.status in ('approved', 'declined') then
    if v_mine or old.status <> 'pending'
       or not private.has_permission(old.organisation_id, 'rota.manage')
       or not private.can_manage_member(old.membership_id, 'rota.manage') then
      raise exception 'You cannot decide this request.' using errcode = 'P0001';
    end if;
    new.decided_by := (select auth.uid());
    new.decided_at := now();
  else
    raise exception 'That change is not allowed.' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

create or replace function private.leave_after_write()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid;
  v_dates text := to_char(new.starts_on, 'DD/MM/YYYY') ||
    case when new.ends_on <> new.starts_on then ' – ' || to_char(new.ends_on, 'DD/MM/YYYY') else '' end;
  v_name text;
  v_type text;
begin
  select name into v_type from public.leave_types where id = new.leave_type_id;
  if tg_op = 'INSERT' then
    if new.recorded_by is not null then
      select user_id into v_user from public.memberships where id = new.membership_id;
      perform private.notify(new.organisation_id, v_user, 'leave.decided',
        format('%s recorded: %s', coalesce(v_type, 'Leave'), v_dates), '', '/rota/me');
      return new;
    end if;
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
      perform private.notify(new.organisation_id, v_user, 'leave.requested',
        format('%s request from %s: %s', coalesce(v_type, 'Leave'), coalesce(v_name, 'a team member'), v_dates),
        '', '/approvals');
    end loop;
  elsif new.status in ('approved', 'declined') and old.status = 'pending' then
    select user_id into v_user from public.memberships where id = new.membership_id;
    perform private.notify(new.organisation_id, v_user, 'leave.decided',
      case when new.status = 'approved' then 'Leave approved: ' else 'Leave not approved: ' end || v_dates,
      coalesce(new.decision_note, ''), '/rota/me');
  end if;
  return new;
end;
$$;

grant insert (leave_type_id, hours_per_day) on public.leave_requests to authenticated;

-- Managers record leave or an absence for someone they manage (approved at once).
create or replace function public.record_leave(
  p_org uuid,
  p_membership uuid,
  p_type uuid,
  p_from date,
  p_to date,
  p_hours numeric default null,
  p_note text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if not private.module_member(p_org, 'rota') or not private.has_permission(p_org, 'rota.manage') then
    raise exception 'You do not have permission to do that.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.memberships where id = p_membership and organisation_id = p_org and status = 'active')
     or not private.can_manage_member(p_membership, 'rota.manage') then
    raise exception 'You cannot record leave for this person.' using errcode = '42501';
  end if;
  if p_membership = private.my_membership(p_org) then
    raise exception 'Ask someone else to record your own leave.' using errcode = 'P0001';
  end if;
  perform set_config('fbhub.leave_for', p_membership::text, true);
  insert into public.leave_requests (organisation_id, leave_type_id, starts_on, ends_on, hours_per_day, note)
  values (p_org, p_type, p_from, p_to, p_hours, nullif(btrim(coalesce(p_note, '')), ''))
  returning id into v_id;
  perform set_config('fbhub.leave_for', '', true);
  return v_id;
end;
$$;
revoke all on function public.record_leave(uuid, uuid, uuid, date, date, numeric, text) from public, anon;
grant execute on function public.record_leave(uuid, uuid, uuid, date, date, numeric, text) to authenticated;

-- Hours a day of leave counts for this person (used by timesheets and payroll).
create or replace function private.leave_day_hours(p_membership uuid)
returns numeric
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select rp.contracted_hours / 5 from public.rota_people rp
      where rp.membership_id = p_membership and rp.contracted_hours > 0),
    (select s.leave_day_hours from public.rota_settings s
      join public.memberships m on m.organisation_id = s.organisation_id where m.id = p_membership),
    8);
$$;
revoke all on function private.leave_day_hours(uuid) from public;
