-- Taventra Hub · Shift notice tracker (roadmap idea-02).
--
-- * rota_change_notices: one row each time someone is told about a shift: a new shift
--   published for them, a time change, a shift given to someone else ("removed" for one
--   person, "added" for the other) or a published shift taken off the rota. It keeps the
--   times the person had been given, the new times, who told them and when, and the notice
--   they had (notice_minutes, measured to the earlier of the old and new start).
--   Rows are written only by triggers on publishing (publish_rota is unchanged): edits that
--   nobody has been told about are not recorded, and changes the person asked for (swaps,
--   picking up an open shift, marked by fbhub.rota_quiet) are not recorded either.
--   Nobody can insert, change or delete a row; signed-in users have SELECT only.
-- * rota_settings.notice_window_hours: the business's own notice window (default 7 days,
--   1 hour to 8 weeks). The Employment Rights Act 2025 notice periods and short-notice
--   payments are not set yet; this is a planning setting, not the legal rule, and nothing
--   here works out payments.
-- * rota_hours_by_person(): published rota hours per person over the last N complete weeks
--   (unpaid breaks taken off), for the 12-week reference the Act's guaranteed-hours offers are
--   expected to use. Runs as the caller, so the shifts it counts follow the rota's RLS.
-- RLS: rota module, rota.manage, the property, and the department rule (the set-based form
-- of private.can_access_department). Tests: supabase/tests/shift_notice_test.sql.

create table public.rota_change_notices (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  location_id uuid not null,
  department_id uuid,
  shift_id uuid not null,
  membership_id uuid not null,
  kind text not null check (kind in ('new', 'changed', 'added', 'removed', 'cancelled')),
  shift_starts_at timestamptz not null,
  shift_ends_at timestamptz not null,
  new_starts_at timestamptz,
  new_ends_at timestamptz,
  told_by uuid default auth.uid() references auth.users (id) on delete set null,
  told_at timestamptz not null default now(),
  notice_minutes integer generated always as (
    floor(extract(epoch from (least(shift_starts_at, coalesce(new_starts_at, shift_starts_at)) - told_at)) / 60)::integer
  ) stored,
  check (kind = 'changed' or (new_starts_at is null and new_ends_at is null)),
  check (kind <> 'changed' or (new_starts_at is not null and new_ends_at is not null)),
  foreign key (location_id, organisation_id) references public.locations (id, organisation_id) on delete cascade,
  foreign key (department_id, organisation_id) references public.departments (id, organisation_id)
    on delete set null (department_id)
);
comment on table public.rota_change_notices is
  'Each time a person was told about a shift (new, changed, given to someone else, cancelled) and the notice they had. Written only by triggers when a rota is published; read-only.';
create index rota_change_notices_when_idx on public.rota_change_notices (organisation_id, location_id, told_at);
create index rota_change_notices_shift_idx on public.rota_change_notices (shift_id);
create index rota_change_notices_member_idx on public.rota_change_notices (membership_id);
create index rota_change_notices_department_idx on public.rota_change_notices (department_id, organisation_id);
create index rota_change_notices_location_idx on public.rota_change_notices (location_id, organisation_id);
create index rota_change_notices_told_by_idx on public.rota_change_notices (told_by);

alter table public.rota_change_notices enable row level security;
revoke all on public.rota_change_notices from public, anon, authenticated;
grant select on public.rota_change_notices to authenticated;
create policy "Rota managers see shift notices at their properties"
  on public.rota_change_notices for select to authenticated
  using (
    coalesce(organisation_id in (select private.rls_module_orgs('rota')), false)
    and coalesce(organisation_id in (select private.rls_permission_orgs('rota.manage')), false)
    and (coalesce(organisation_id in (select private.rls_permission_orgs('locations.access_all')), false)
         or coalesce((organisation_id, location_id) in (select a.organisation_id, a.location_id from private.rls_assigned_locations() a), false))
    and (department_id IS NULL
         OR COALESCE((organisation_id IN (SELECT private.rls_all_department_orgs())), false)
         OR COALESCE(((organisation_id, location_id) IN (SELECT a.organisation_id, a.location_id FROM private.rls_department_assignments() a WHERE a.department_id IS NULL)), false)
         OR COALESCE(((organisation_id, location_id, department_id) IN (SELECT a.organisation_id, a.location_id, a.department_id FROM private.rls_department_assignments() a)), false))
  );

-- Publishing a shift, or announcing a change to one -----------------------------------------
create or replace function private.record_shift_notice()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  pv jsonb := old.published_version;
  nv jsonb := new.published_version;
  pm uuid;
  nm uuid;
  pd uuid;
  nd uuid;
begin
  if old.status = 'draft' and new.status = 'published' then
    if new.membership_id is not null then
      insert into public.rota_change_notices (organisation_id, location_id, department_id, shift_id, membership_id, kind,
                                              shift_starts_at, shift_ends_at)
      values (new.organisation_id, new.location_id, new.department_id, new.id, new.membership_id, 'new',
              new.starts_at, new.ends_at);
    end if;
    return new;
  end if;
  -- A change to a published shift is announced when publishing moves its published version on.
  -- Claims and swaps move it too, quietly (fbhub.rota_quiet): the person asked for those.
  if coalesce(current_setting('fbhub.rota_quiet', true), '') = 'on' then
    return new;
  end if;
  if pv is null or nv is null or pv = nv then
    return new;
  end if;
  pm := nullif(pv ->> 'membership_id', '')::uuid;
  nm := nullif(nv ->> 'membership_id', '')::uuid;
  -- A published version can name a department deleted since: keep only ones that still exist.
  select d.id into pd from public.departments d
  where d.id = nullif(pv ->> 'department_id', '')::uuid and d.organisation_id = new.organisation_id;
  select d.id into nd from public.departments d
  where d.id = nullif(nv ->> 'department_id', '')::uuid and d.organisation_id = new.organisation_id;
  if pm is distinct from nm then
    if pm is not null then
      insert into public.rota_change_notices (organisation_id, location_id, department_id, shift_id, membership_id, kind,
                                              shift_starts_at, shift_ends_at)
      values (new.organisation_id, new.location_id, pd, new.id, pm, 'removed',
              (pv ->> 'starts_at')::timestamptz, (pv ->> 'ends_at')::timestamptz);
    end if;
    if nm is not null then
      insert into public.rota_change_notices (organisation_id, location_id, department_id, shift_id, membership_id, kind,
                                              shift_starts_at, shift_ends_at)
      values (new.organisation_id, new.location_id, nd, new.id, nm, 'added',
              (nv ->> 'starts_at')::timestamptz, (nv ->> 'ends_at')::timestamptz);
    end if;
  elsif pm is not null
        and ((pv ->> 'starts_at')::timestamptz, (pv ->> 'ends_at')::timestamptz)
            is distinct from ((nv ->> 'starts_at')::timestamptz, (nv ->> 'ends_at')::timestamptz) then
    insert into public.rota_change_notices (organisation_id, location_id, department_id, shift_id, membership_id, kind,
                                            shift_starts_at, shift_ends_at, new_starts_at, new_ends_at)
    values (new.organisation_id, new.location_id, nd, new.id, pm, 'changed',
            (pv ->> 'starts_at')::timestamptz, (pv ->> 'ends_at')::timestamptz,
            (nv ->> 'starts_at')::timestamptz, (nv ->> 'ends_at')::timestamptz);
  end if;
  return new;
end;
$$;
revoke all on function private.record_shift_notice() from public, anon, authenticated;
create trigger shifts_record_notice after update on public.shifts
  for each row
  when ((old.status = 'draft' and new.status = 'published')
        or (old.status = 'published' and new.status = 'published' and old.published_version is distinct from new.published_version))
  execute function private.record_shift_notice();

-- Announcing a cancelled shift --------------------------------------------------------------
create or replace function private.record_cancel_notice()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  -- What the person had been told: the published version when there is one.
  seen jsonb := coalesce(nullif(new.before -> 'published_version', 'null'::jsonb), new.before);
begin
  insert into public.rota_change_notices (organisation_id, location_id, department_id, shift_id, membership_id, kind,
                                          shift_starts_at, shift_ends_at)
  select new.organisation_id, new.location_id, d.id, new.shift_id, new.membership_id, 'cancelled',
         coalesce((seen ->> 'starts_at')::timestamptz, new.shift_starts_at),
         coalesce((seen ->> 'ends_at')::timestamptz, (new.before ->> 'ends_at')::timestamptz, new.shift_starts_at)
  from (select nullif(seen ->> 'department_id', '')::uuid as dep) x
  left join public.departments d on d.id = x.dep and d.organisation_id = new.organisation_id;
  return new;
end;
$$;
revoke all on function private.record_cancel_notice() from public, anon, authenticated;
create trigger shift_history_record_notice after update on public.shift_history
  for each row
  when (old.announced_at is null and new.announced_at is not null and new.action = 'cancelled'
        and new.was_published and new.membership_id is not null)
  execute function private.record_cancel_notice();

-- The business's notice window ---------------------------------------------------------------
alter table public.rota_settings
  add column notice_window_hours integer not null default 168 check (notice_window_hours between 1 and 1344);
comment on column public.rota_settings.notice_window_hours is
  'Shift changes with less notice than this are flagged on the shift notice page. A planning setting chosen by the business, not the legal notice period (Employment Rights Act 2025 regulations not yet made).';
grant insert (notice_window_hours), update (notice_window_hours) on public.rota_settings to authenticated;

-- Rota hours per person over the last N complete weeks ---------------------------------------
create or replace function public.rota_hours_by_person(p_organisation_id uuid, p_location_id uuid, p_weeks integer default 12)
returns table (membership_id uuid, weeks_with_shifts integer, total_hours numeric, average_weekly_hours numeric)
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_tz text;
  v_mon date;
begin
  if not (private.module_member(p_organisation_id, 'rota')
          and private.has_permission(p_organisation_id, 'rota.manage')
          and (p_location_id is null or private.can_access_location(p_organisation_id, p_location_id))) then
    raise exception 'You cannot see rota hours here.' using errcode = '42501';
  end if;
  if p_weeks is null or p_weeks not between 1 and 52 then
    raise exception 'Choose between 1 and 52 weeks.' using errcode = '22023';
  end if;
  select coalesce(o.timezone, 'Europe/London') into v_tz from public.organisations o where o.id = p_organisation_id;
  v_mon := date_trunc('week', now() at time zone v_tz)::date;
  return query
  select s.membership_id,
         count(distinct date_trunc('week', s.starts_at at time zone v_tz))::integer,
         round(sum(greatest(extract(epoch from (s.ends_at - s.starts_at)) / 3600 - coalesce(s.break_minutes, 0) / 60.0, 0))::numeric, 2),
         round(sum(greatest(extract(epoch from (s.ends_at - s.starts_at)) / 3600 - coalesce(s.break_minutes, 0) / 60.0, 0))::numeric / p_weeks, 2)
  from public.shifts s
  where s.organisation_id = p_organisation_id
    and (p_location_id is null or s.location_id = p_location_id)
    and s.status = 'published'
    and s.membership_id is not null
    and s.starts_at >= ((v_mon - 7 * p_weeks)::timestamp at time zone v_tz)
    and s.starts_at < (v_mon::timestamp at time zone v_tz)
  group by s.membership_id;
end;
$$;
revoke all on function public.rota_hours_by_person(uuid, uuid, integer) from public, anon;
grant execute on function public.rota_hours_by_person(uuid, uuid, integer) to authenticated;
