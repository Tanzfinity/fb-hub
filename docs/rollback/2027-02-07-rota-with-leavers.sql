-- Rollback of 20270207100010_rota_with_leavers.sql: one shift of somebody who left stops a week from being published again. Put the old app back first: the new one calls publish_rota_week().
do $p$
declare
  d text := pg_get_functiondef('private.shift_before_write()'::regprocedure);
  was1 constant text := $q$  -- The person is checked when they are given the shift. Somebody who left since keeps it until the week is published:
  -- publish_rota_week() makes it an open shift. revert_rota_week() decides for itself.
  if new.membership_id is not null
     and (tg_op = 'INSERT' or new.membership_id is distinct from old.membership_id or new.location_id is distinct from old.location_id)
     and coalesce(current_setting('fbhub.rota_action', true), '') <> 'reverted' then
    select (new.starts_at at time zone coalesce(o.timezone, 'Europe/London'))::date, m.ends_on into v_day, v_last
      from public.memberships m join public.organisations o on o.id = m.organisation_id where m.id = new.membership_id;
    if not (private.member_at_location(new.membership_id, new.location_id) or private.member_works_on(new.membership_id, new.location_id, v_day)) then
      raise exception 'That person does not work at this property.' using errcode = 'P0001';
    end if;
    -- A draft may still be moved about; a shift that staff can see may not go to somebody who has left by then.
    if new.status = 'published' and v_day > v_last then
      raise exception 'Their last day is %, before this shift.', to_char(v_last, 'DD/MM/YYYY') using errcode = 'P0001';
    end if;
  end if;
$q$;
  now1 constant text := $q$  if new.membership_id is not null and not private.member_at_location(new.membership_id, new.location_id) then
    raise exception 'That person does not work at this property.' using errcode = 'P0001';
  end if;
$q$;
  was2 constant text := $q$declare
  v_user uuid;
  v_day date;
  v_last date;
$q$;
  now2 constant text := $q$declare
  v_user uuid;
$q$;
begin
  if (length(d) - length(replace(d, was1, ''))) / length(was1) <> 1 then raise exception 'private.shift_before_write has changed: read it again.'; end if;
  d := replace(d, was1, now1);
  if (length(d) - length(replace(d, was2, ''))) / length(was2) <> 1 then raise exception 'private.shift_before_write has changed: read it again.'; end if;
  d := replace(d, was2, now2);
  execute d;
end $p$;

do $p$
declare
  d text := pg_get_functiondef('private.shift_swap_before_write()'::regprocedure);
  was1 constant text := $q$    if (v_me is distinct from old.from_membership_id
        and v_shift.membership_id is not distinct from old.from_membership_id
        and (old.return_shift_id is null
             or (select s.membership_id from public.shifts s where s.id = old.return_shift_id) is not distinct from old.taker_membership_id))
       or old.status not in ('offered', 'accepted') then$q$;
  was2 constant text := $q$    for v_user in select user_id from public.memberships where id in (old.from_membership_id, old.taker_membership_id) and status = 'active' loop
      perform private.notify(new.organisation_id, v_user, 'shift.swap_decided',
        'A shift offer was withdrawn: ' || v_when, '', '/rota/me');
    end loop;$q$;
begin
  if (length(d) - length(replace(d, was1, ''))) / length(was1) <> 1 then raise exception 'private.shift_swap_before_write has changed: read it again.'; end if;
  execute replace(d, was1, $q$    if v_me is distinct from old.from_membership_id or old.status not in ('offered', 'accepted') then$q$);
  d := pg_get_functiondef('private.shift_swap_after_write()'::regprocedure);
  if (length(d) - length(replace(d, was2, ''))) / length(was2) <> 1 then raise exception 'private.shift_swap_after_write has changed: read it again.'; end if;
  execute replace(d, was2, $q$    select user_id into v_user from public.memberships where id = old.taker_membership_id;
    perform private.notify(new.organisation_id, v_user, 'shift.swap_decided',
      'A shift offer was withdrawn: ' || v_when, '', '/rota/me');$q$);
end $p$;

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

do $p$
declare
  d text := pg_get_functiondef('public.revert_rota_week(uuid,uuid,date)'::regprocedure);
  was1 constant text := $q$    values (r.shift_id, p_organisation_id, p_location_id,
            private.shift_person_still(nullif(pv ->> 'membership_id', '')::uuid, p_location_id, (pv ->> 'starts_at')::timestamptz),$q$;
  now1 constant text := $q$    values (r.shift_id, p_organisation_id, p_location_id, nullif(pv ->> 'membership_id', '')::uuid,$q$;
  was2 constant text := $q$    update public.shifts set
      membership_id = private.shift_person_still(nullif(pv ->> 'membership_id', '')::uuid, p_location_id, (pv ->> 'starts_at')::timestamptz),$q$;
  now2 constant text := $q$    update public.shifts set
      membership_id = nullif(pv ->> 'membership_id', '')::uuid,$q$;
begin
  if (length(d) - length(replace(d, was1, ''))) / length(was1) <> 1 then raise exception 'public.revert_rota_week has changed: read it again.'; end if;
  d := replace(d, was1, now1);
  if (length(d) - length(replace(d, was2, ''))) / length(was2) <> 1 then raise exception 'public.revert_rota_week has changed: read it again.'; end if;
  d := replace(d, was2, now2);
  execute d;
end $p$;

drop function public.publish_rota_week(uuid, uuid, date);
drop function private.shift_person_still(uuid, uuid, timestamptz);
drop function private.member_works_on(uuid, uuid, date);
