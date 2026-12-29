-- Spa: "Find free times" and the online booking page never offer a time that has passed (29/12/2026). Staff were offered
-- 11:00 at 12:19. The online page's kept answers (1 to 15 minutes old) now leave out what has passed since.
-- Both functions are otherwise as they were. Undo: docs/rollback/2026-12-29-spa-past-times.sql.

CREATE OR REPLACE FUNCTION public.spa_availability(p_org uuid, p_location uuid, p_on date, p_treatment uuid)
 RETURNS TABLE(starts_at timestamp with time zone, therapist_ids uuid[], room_ids uuid[])
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  t public.spa_treatments%rowtype;
  v_has_hours boolean;
  v_turn integer;
  w record;
  v_local timestamp;
  v_start timestamptz;
  v_end timestamptz;
  v_th uuid[];
  v_rooms uuid[];
begin
  if not coalesce(private.spa_can(p_org, p_location, 'spa.book'), false) then
    raise exception 'You cannot book at this spa.' using errcode = '42501';
  end if;
  select * into t from public.spa_treatments x
  where x.id = p_treatment and x.organisation_id = p_org and x.location_id = p_location and x.archived_at is null;
  if t.id is null or p_on is null then
    raise exception 'Choose a treatment and a day.' using errcode = '22023';
  end if;
  v_turn := private.spa_turnover(p_org, p_location, p_treatment);
  v_has_hours := exists (select 1 from public.spa_opening_hours h where h.location_id = p_location and h.organisation_id = p_org);
  for w in
    select h.opens, h.closes from public.spa_opening_hours h
    where v_has_hours and h.location_id = p_location and h.organisation_id = p_org
      and h.weekday = extract(isodow from p_on)::integer
    union all
    select time '07:00', time '22:00' where not v_has_hours
    order by 1
  loop
    v_local := p_on + w.opens;
    while v_local + make_interval(mins => t.minutes) <= p_on + w.closes loop
      v_start := v_local at time zone 'Europe/London';
      -- a time that has passed is not free
      if v_start < now() then
        v_local := v_local + interval '5 minutes';
        continue;
      end if;
      v_end := v_start + make_interval(mins => t.minutes);
      select coalesce(array_agg(r.id order by r.name), '{}') into v_rooms from public.spa_rooms r
      where r.location_id = p_location and r.organisation_id = p_org and r.archived_at is null and r.capacity >= t.guests
        and private.spa_slot_problem(p_org, p_location, '{}', p_treatment, null, r.id, v_start, v_end, v_turn, t.guests) is null;
      if cardinality(v_rooms) > 0 then
        if t.needs_therapist then
          select coalesce(array_agg(l.membership_id order by l.membership_id), '{}') into v_th
          from public.spa_therapist_treatments l
          join public.memberships m on m.id = l.membership_id and m.status = 'active'
          where l.treatment_id = p_treatment and l.organisation_id = p_org
            and private.spa_slot_problem(p_org, p_location, '{}', p_treatment, l.membership_id, null, v_start, v_end,
                  v_turn, 1) is null;
        else
          v_th := '{}';
        end if;
        if not t.needs_therapist or cardinality(v_th) >= t.guests then
          starts_at := v_start;
          therapist_ids := v_th;
          room_ids := v_rooms;
          return next;
        end if;
      end if;
      v_local := v_local + interval '5 minutes';
    end loop;
  end loop;
end;
$function$;

CREATE OR REPLACE FUNCTION public.spa_public_times(p_slug text, p_on date, p_key text, p_party integer)
 RETURNS timestamp with time zone[]
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
 SET lock_timeout TO '2s'
AS $function$
declare
  v_loc uuid;
  v_starts timestamptz[];
  v_last timestamptz[];
  v_today date := (now() at time zone 'Europe/London')::date;
  v_first timestamptz;
begin
  select l.location_id into v_loc from private.spa_online_location(p_slug) l;
  if v_loc is null then
    raise exception 'Online booking is not open.' using errcode = 'SP404';
  end if;
  -- a day outside the booking window has no times: nothing to work out, keep or count
  if p_on is null or p_on < v_today
     or p_on > v_today + (select s.online_days_ahead from public.spa_settings s where s.location_id = v_loc) then
    return private.spa_online_starts(p_slug, p_on, p_key, p_party, now());
  end if;
  -- a kept answer can be up to 15 minutes old: the times that have passed since, or are now too soon, are left out
  select now() + make_interval(hours => s.online_min_notice_hours) into v_first
  from public.spa_settings s where s.location_id = v_loc;
  select c.starts into v_starts from private.spa_public_slots c
  where c.location_id = v_loc and c.on_date = p_on and c.item_key = p_key and c.party = p_party
    and c.computed_at > now() - interval '1 minute';
  if found then
    return array(select x from unnest(v_starts) x where x >= v_first order by x);
  end if;
  -- when the spa is busy, the last answer is used for up to 15 minutes: booking always checks the diary itself
  select c.starts into v_last from private.spa_public_slots c
  where c.location_id = v_loc and c.on_date = p_on and c.item_key = p_key and c.party = p_party
    and c.computed_at > now() - interval '15 minutes';
  -- one calculation at a time for a spa, at most 60 a minute, so a flood here cannot slow the rest of the database
  begin
    perform pg_advisory_xact_lock(hashtextextended('spa_times:' || v_loc::text, 0));
  exception when lock_not_available then
    if v_last is not null then
      return array(select x from unnest(v_last) x where x >= v_first order by x);
    end if;
    raise exception 'Too many people are looking at times just now.' using errcode = 'SP429';
  end;
  if (select count(*) from private.spa_public_slots c
      where c.location_id = v_loc and c.computed_at > now() - interval '1 minute') >= 60 then
    if v_last is not null then
      return array(select x from unnest(v_last) x where x >= v_first order by x);
    end if;
    raise exception 'Too many people are looking at times just now.' using errcode = 'SP429';
  end if;
  v_starts := private.spa_online_starts(p_slug, p_on, p_key, p_party, now());
  insert into private.spa_public_slots as c (location_id, on_date, item_key, party, starts)
  values (v_loc, p_on, p_key, p_party, v_starts)
  on conflict (location_id, on_date, item_key, party) do update set starts = excluded.starts, computed_at = now();
  return v_starts;
end;
$function$;
