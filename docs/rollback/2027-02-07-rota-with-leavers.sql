-- Rollback of 20270207100010_rota_with_leavers.sql: one shift of somebody who left stops a week from being published again. Put the old app back first: the new one calls publish_rota_week().
CREATE OR REPLACE FUNCTION private.shift_before_write()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_user uuid;
begin
  -- Somebody was erased: only their name leaves the record.
  if tg_op = 'UPDATE' and private.only_person_gone(to_jsonb(old), to_jsonb(new), '{membership_id,created_by}') then return new; end if;
  if new.membership_id is not null and not private.member_at_location(new.membership_id, new.location_id) then
    raise exception 'That person does not work at this property.' using errcode = 'P0001';
  end if;
  if new.department_id is not null and not exists (
    select 1 from public.departments d where d.id = new.department_id and d.location_id = new.location_id
  ) then
    raise exception 'That department is not at the chosen property.' using errcode = 'P0001';
  end if;
  -- A department-limited manager can only rota people from that department.
  if new.membership_id is not null and new.department_id is not null
     and (select auth.uid()) is not null
     and (tg_op = 'INSERT' or new.membership_id is distinct from old.membership_id
          or new.department_id is distinct from old.department_id)
     and private.has_permission(new.organisation_id, 'rota.manage')
     and not private.manages_all_departments(new.organisation_id, new.location_id) then
    select user_id into v_user from public.memberships where id = new.membership_id;
    if not private.person_can_access_department(new.organisation_id, v_user, new.location_id, new.department_id) then
      raise exception 'That person is not in this department''s team.' using errcode = 'P0001';
    end if;
  end if;
  if new.membership_id is not null and exists (
    select 1 from public.shifts s
    where s.membership_id = new.membership_id and s.id <> new.id
      and tstzrange(s.starts_at, s.ends_at) && tstzrange(new.starts_at, new.ends_at)
  ) then
    raise exception 'This person already has a shift at that time.' using errcode = 'P0001';
  end if;
  if tg_op = 'INSERT' and coalesce(current_setting('fbhub.rota_restore', true), '') <> 'on' then
    new.status := 'draft';
    new.published_at := null;
  end if;
  new.updated_at := now();
  return new;
end;
$function$
;

CREATE OR REPLACE FUNCTION public.publish_rota(p_organisation_id uuid, p_location_id uuid, p_week_start date)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_tz text;
  v_from timestamptz;
  v_to timestamptz;
  v_new int := 0;
  v_changed int := 0;
  v_cancelled int := 0;
  v_location text;
  r record;
  v_user uuid;
  v_when text;
begin
  if not (private.module_member(p_organisation_id, 'rota')
          and private.has_permission(p_organisation_id, 'rota.manage')
          and private.can_access_location(p_organisation_id, p_location_id)) then
    raise exception 'You cannot publish this rota.' using errcode = '42501';
  end if;
  select coalesce(timezone, 'Europe/London') into v_tz from public.organisations where id = p_organisation_id;
  v_from := (p_week_start::timestamp) at time zone v_tz;
  v_to := ((p_week_start + 7)::timestamp) at time zone v_tz;
  select name into v_location from public.locations where id = p_location_id;
  -- Changed published shifts: tell the people affected, then make this the published version.
  for r in
    select s.* from public.shifts s
    where s.organisation_id = p_organisation_id and s.location_id = p_location_id
      and s.status = 'published' and s.changed_since_publish
      and s.starts_at >= v_from and s.starts_at < v_to
      and private.can_manage_department(p_organisation_id, p_location_id, s.department_id)
  loop
    v_when := to_char(r.starts_at at time zone v_tz, 'Dy DD/MM HH24:MI') || '–' || to_char(r.ends_at at time zone v_tz, 'HH24:MI');
    if r.membership_id is not null then
      select user_id into v_user from public.memberships where id = r.membership_id;
      perform private.notify(p_organisation_id, v_user, 'shift.changed', 'Your shift has changed: ' || v_when, '', '/rota/me');
    end if;
    if (r.published_version ->> 'membership_id') is not null
       and (r.published_version ->> 'membership_id')::uuid is distinct from r.membership_id then
      select user_id into v_user from public.memberships where id = (r.published_version ->> 'membership_id')::uuid;
      perform private.notify(p_organisation_id, v_user, 'shift.removed',
        'A shift has been taken off your rota: ' || to_char((r.published_version ->> 'starts_at')::timestamptz at time zone v_tz, 'Dy DD/MM HH24:MI'),
        '', '/rota/me');
    end if;
    update public.shifts set previous_version = published_version, published_version = private.shift_version(shifts),
           published_at = now()
    where id = r.id;
    v_changed := v_changed + 1;
  end loop;
  -- Removed shifts people had seen.
  for r in
    select h.* from public.shift_history h
    where h.organisation_id = p_organisation_id and h.location_id = p_location_id
      and h.action = 'cancelled' and h.was_published and h.announced_at is null
      and h.shift_starts_at >= v_from and h.shift_starts_at < v_to
      and private.can_manage_department(p_organisation_id, p_location_id, nullif(h.before ->> 'department_id', '')::uuid)
  loop
    if r.membership_id is not null then
      select user_id into v_user from public.memberships where id = r.membership_id;
      perform private.notify(p_organisation_id, v_user, 'shift.removed',
        'A shift has been taken off your rota: ' || to_char(r.shift_starts_at at time zone v_tz, 'Dy DD/MM HH24:MI'),
        '', '/rota/me');
    end if;
    update public.shift_history set announced_at = now() where id = r.id;
    v_cancelled := v_cancelled + 1;
  end loop;
  -- New shifts.
  with published as (
    update public.shifts s set status = 'published', published_at = now(),
           published_version = private.shift_version(s), previous_version = null
    where s.organisation_id = p_organisation_id and s.location_id = p_location_id
      and s.status = 'draft' and s.starts_at >= v_from and s.starts_at < v_to
      and private.can_manage_department(p_organisation_id, p_location_id, s.department_id)
    returning s.membership_id
  )
  select count(*) into v_new from published;
  for v_user in
    select distinct m.user_id
    from public.shifts s join public.memberships m on m.id = s.membership_id
    where s.organisation_id = p_organisation_id and s.location_id = p_location_id
      and s.status = 'published' and s.published_at = now() and s.previous_version is null
      and s.starts_at >= v_from and s.starts_at < v_to
  loop
    perform private.notify(p_organisation_id, v_user, 'rota.published',
      format('Your rota for the week of %s is out · %s', to_char(p_week_start, 'DD/MM'), v_location),
      '', '/rota/me');
  end loop;
  if v_new + v_changed + v_cancelled > 0 then
    insert into public.rota_publications (organisation_id, location_id, week_start, new_count, changed_count, cancelled_count, snapshot)
    select p_organisation_id, p_location_id, p_week_start, v_new, v_changed, v_cancelled,
           coalesce(jsonb_agg(private.shift_version(s) || jsonb_build_object('id', s.id) order by s.starts_at), '[]'::jsonb)
    from public.shifts s
    where s.organisation_id = p_organisation_id and s.location_id = p_location_id
      and s.status = 'published' and s.starts_at >= v_from and s.starts_at < v_to;
  end if;
  return v_new + v_changed + v_cancelled;
end;
$function$
;

CREATE OR REPLACE FUNCTION public.revert_rota_week(p_organisation_id uuid, p_location_id uuid, p_week_start date)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_tz text;
  v_from timestamptz;
  v_to timestamptz;
  r record;
  v_restored int := 0;
  v_reverted int := 0;
  v_drafts int := 0;
  pv jsonb;
begin
  if not (private.module_member(p_organisation_id, 'rota')
          and private.has_permission(p_organisation_id, 'rota.manage')
          and private.can_access_location(p_organisation_id, p_location_id)) then
    raise exception 'You cannot change this rota.' using errcode = '42501';
  end if;
  select coalesce(timezone, 'Europe/London') into v_tz from public.organisations where id = p_organisation_id;
  v_from := (p_week_start::timestamp) at time zone v_tz;
  v_to := ((p_week_start + 7)::timestamp) at time zone v_tz;
  perform set_config('fbhub.rota_action', 'reverted', true);
  -- Changed published shifts go back to their published version.
  for r in
    select s.id, s.published_version from public.shifts s
    where s.organisation_id = p_organisation_id and s.location_id = p_location_id
      and s.status = 'published' and s.changed_since_publish
      and s.starts_at >= v_from and s.starts_at < v_to
      and private.can_manage_department(p_organisation_id, p_location_id, s.department_id)
  loop
    pv := r.published_version;
    update public.shifts set
      membership_id = nullif(pv ->> 'membership_id', '')::uuid,
      department_id = nullif(pv ->> 'department_id', '')::uuid,
      starts_at = (pv ->> 'starts_at')::timestamptz, ends_at = (pv ->> 'ends_at')::timestamptz,
      break_minutes = (pv ->> 'break_minutes')::int, break_start = nullif(pv ->> 'break_start', '')::time,
      role_label = pv ->> 'role_label', notes = pv ->> 'notes',
      is_training = coalesce((pv ->> 'is_training')::boolean, false),
      required_skill_id = nullif(pv ->> 'required_skill_id', '')::uuid
    where id = r.id;
    v_reverted := v_reverted + 1;
  end loop;
  -- Drafts that were never published come off (kept in the history).
  with gone as (
    delete from public.shifts s
    where s.organisation_id = p_organisation_id and s.location_id = p_location_id
      and s.status = 'draft' and s.starts_at >= v_from and s.starts_at < v_to
      and private.can_manage_department(p_organisation_id, p_location_id, s.department_id)
    returning 1
  )
  select count(*) into v_drafts from gone;
  -- Published shifts taken off but not yet announced come back.
  perform set_config('fbhub.rota_restore', 'on', true);
  for r in
    select h.* from public.shift_history h
    where h.organisation_id = p_organisation_id and h.location_id = p_location_id
      and h.action = 'cancelled' and h.was_published and h.announced_at is null
      and h.shift_starts_at >= v_from and h.shift_starts_at < v_to
      and private.can_manage_department(p_organisation_id, p_location_id, nullif(h.before ->> 'department_id', '')::uuid)
  loop
    pv := coalesce(r.before -> 'published_version', r.before);
    insert into public.shifts (id, organisation_id, location_id, membership_id, department_id, starts_at, ends_at,
                               break_minutes, break_start, role_label, notes, is_training, required_skill_id,
                               status, published_at, published_version, previous_version)
    values (r.shift_id, p_organisation_id, p_location_id, nullif(pv ->> 'membership_id', '')::uuid,
            nullif(pv ->> 'department_id', '')::uuid, (pv ->> 'starts_at')::timestamptz, (pv ->> 'ends_at')::timestamptz,
            (pv ->> 'break_minutes')::int, nullif(pv ->> 'break_start', '')::time, pv ->> 'role_label', pv ->> 'notes',
            coalesce((pv ->> 'is_training')::boolean, false), nullif(pv ->> 'required_skill_id', '')::uuid,
            'published', (r.before ->> 'published_at')::timestamptz, pv, r.before -> 'previous_version');
    update public.shift_history set announced_at = now(), withdrawn_at = now() where id = r.id;
    v_restored := v_restored + 1;
  end loop;
  perform set_config('fbhub.rota_restore', '', true);
  perform set_config('fbhub.rota_action', '', true);
  return jsonb_build_object('reverted', v_reverted, 'drafts', v_drafts, 'restored', v_restored);
end;
$function$
;

drop function public.publish_rota_week(uuid, uuid, date);
drop function private.shift_person_still(uuid, uuid, timestamptz);
drop function private.member_works_on(uuid, uuid, date);
