-- Taventra Hub · Spa online booking 2/6: the public menu, available times and frame list.
-- Plan: docs/superpowers/plans/2026-12-23-spa-online-booking.md. Tests: supabase/tests/spa_online_test.sql (O5–O9).
--  * private.spa_online_allot: the therapists and rooms for one request at one time, under the diary's own slot rule.
--  * private.spa_online_starts: the start times for a day. "Now" is an argument so the tests can fix it.
--  * public.spa_public_menu / _times / _frame: all a visitor can read. No names of staff or rooms, no places left.
-- Errors a visitor's screen understands: SP404 not open, SP429 too busy, 22023 not valid.

-- Smallest and largest party for an item, and its treatments in order; no row when it cannot be booked online.
create function private.spa_online_item(p_org uuid, p_location uuid, p_key text, out party_min integer,
  out party_max integer, out treatment_ids uuid[], out price_pence integer)
returns record
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_kind text;
begin
  select i.id, i.kind into v_id, v_kind from private.spa_online_items(p_org, p_location) i where i.item_key = p_key;
  if v_kind = 'treatment' then
    select case when t.guests = 2 then 2 else 1 end, case when t.guests = 2 then 2 when t.needs_therapist then 1 else 4 end,
           array[t.id], t.price_pence
    into party_min, party_max, treatment_ids, price_pence from public.spa_treatments t where t.id = v_id;
  elsif v_kind = 'package' then
    select 1, 4, (select array_agg(i.treatment_id order by i.sort) from public.spa_package_items i where i.package_id = v_id),
           p.price_pence
    into party_min, party_max, treatment_ids, price_pence from public.spa_packages p where p.id = v_id;
  end if;
end;
$$;
revoke all on function private.spa_online_item(uuid, uuid, text) from public, anon, authenticated;

-- One booking line per guest and treatment (one line for a couple), or null when the party does not fit.
-- Guests of one party do each treatment together. A therapist needs a published shift over the treatment. A treatment
-- room is taken only when nobody else is in it, so strangers never share one; other rooms are shared by places.
create function private.spa_online_allot(p_org uuid, p_location uuid, p_key text, p_party integer, p_starts timestamptz)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  it record;
  t public.spa_treatments;
  v_treat uuid;
  v_start timestamptz := p_starts;
  v_end timestamptz;
  v_turn integer;
  v_day date := (p_starts at time zone 'Europe/London')::date;
  v_th uuid[];
  v_seats uuid[];
  v_left integer;
  v_take integer;
  r record;
  v_lines jsonb := '[]';
begin
  it := private.spa_online_item(p_org, p_location, p_key);
  if it.treatment_ids is null or p_party is null or p_party not between it.party_min and it.party_max then
    raise exception 'Choose something this spa offers online.' using errcode = '22023';
  end if;
  foreach v_treat in array it.treatment_ids loop
    select * into t from public.spa_treatments x where x.id = v_treat;
    v_turn := private.spa_turnover(p_org, p_location, v_treat);
    v_end := v_start + make_interval(mins => t.minutes);
    -- opening hours, closures and shared equipment for the whole party
    if private.spa_slot_problem(p_org, p_location, '{}', v_treat, null, null, v_start, v_end, v_turn, p_party) is not null then
      return null;
    end if;
    v_th := '{}';
    if t.needs_therapist then
      select coalesce(array_agg(c.membership_id order by c.busy, c.membership_id), '{}') into v_th from (
        select l.membership_id, (select count(*) from public.spa_appointments a
                                 where a.location_id = p_location and a.therapist_id = l.membership_id
                                   and a.status in ('booked', 'checked_in')
                                   and a.starts_at >= (v_day::timestamp at time zone 'Europe/London')
                                   and a.starts_at < ((v_day + 1)::timestamp at time zone 'Europe/London')) as busy
        from public.spa_therapist_treatments l
        join public.memberships m on m.id = l.membership_id and m.status = 'active'
        where l.treatment_id = v_treat and l.organisation_id = p_org
          and exists (select 1 from public.shifts s where s.organisation_id = p_org and s.membership_id = l.membership_id
                      and s.location_id = p_location and s.status = 'published'
                      and s.starts_at <= v_start and s.ends_at >= v_end)
          and private.spa_slot_problem(p_org, p_location, '{}', null, l.membership_id, null, v_start, v_end, v_turn, 1) is null
        order by busy, l.membership_id
        limit p_party) c;
      if cardinality(v_th) < p_party then
        return null;
      end if;
    end if;
    -- rooms: one that takes everybody first, the smallest that does, then share the party out
    v_seats := '{}';
    v_left := p_party;
    for r in select x.id, x.capacity, (t.needs_therapist and x.kind = 'treatment') as alone from public.spa_rooms x
             where x.location_id = p_location and x.organisation_id = p_org and x.archived_at is null
               and (cardinality(t.room_kinds) = 0 or x.kind = any (t.room_kinds)) and x.capacity >= t.guests
             order by x.capacity < p_party, case when x.capacity < p_party then -x.capacity else x.capacity end, x.name, x.id loop
      v_take := least(v_left, r.capacity);
      if r.alone then
        if private.spa_slot_problem(p_org, p_location, '{}', null, null, r.id, v_start, v_end, v_turn, r.capacity) is not null then
          continue;
        end if;
      else
        while v_take > 0 and private.spa_slot_problem(p_org, p_location, '{}', null, null, r.id, v_start, v_end, v_turn, v_take)
              is not null loop
          v_take := v_take - 1;
        end loop;
      end if;
      v_seats := v_seats || array_fill(r.id, array[v_take]);
      v_left := v_left - v_take;
      exit when v_left = 0;
    end loop;
    if v_left > 0 then
      return null;
    end if;
    if t.guests = 2 then
      if v_seats[1] <> v_seats[2] then
        return null;
      end if;
      v_lines := v_lines || jsonb_build_object('treatment_id', v_treat, 'room_id', v_seats[1], 'therapist_ids', to_jsonb(v_th),
        'starts_at', v_start);
    else
      for i in 1..p_party loop
        v_lines := v_lines || jsonb_build_object('treatment_id', v_treat, 'room_id', v_seats[i], 'therapist_id', v_th[i],
          'starts_at', v_start, 'guest_label', case when p_party > 1 then 'Guest ' || i end);
      end loop;
    end if;
    v_start := v_end + make_interval(mins => v_turn);
  end loop;
  return v_lines;
end;
$$;
revoke all on function private.spa_online_allot(uuid, uuid, text, integer, timestamptz) from public, anon, authenticated;

-- Start times on every clock quarter-hour inside the spa's opening hours (a spa that opens at 09:10 starts at 09:15). A spa with no opening hours offers none:
-- without them nothing would stop a session at any time of day.
create function private.spa_online_starts(p_slug text, p_on date, p_key text, p_party integer, p_now timestamptz)
returns timestamptz[]
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  s public.spa_settings;
  it record;
  h record;
  v_today date := (p_now at time zone 'Europe/London')::date;
  v_local timestamp;
  v_start timestamptz;
  v_out timestamptz[] := '{}';
begin
  select x.* into s from public.spa_settings x join private.spa_online_location(p_slug) l on l.location_id = x.location_id;
  if s.location_id is null then
    raise exception 'Online booking is not open.' using errcode = 'SP404';
  end if;
  it := private.spa_online_item(s.organisation_id, s.location_id, p_key);
  if it.treatment_ids is null or p_on is null or p_party is null or p_party not between it.party_min and it.party_max then
    raise exception 'Choose something this spa offers online.' using errcode = '22023';
  end if;
  if p_on < v_today or p_on > v_today + s.online_days_ahead then
    return v_out;
  end if;
  for h in select o.opens, o.closes from public.spa_opening_hours o
           where o.location_id = s.location_id and o.organisation_id = s.organisation_id
             and o.weekday = extract(isodow from p_on)::integer order by o.opens loop
    v_local := date_bin('15 minutes', p_on + h.opens + interval '15 minutes' - interval '1 microsecond', timestamp '2000-01-01');
    while v_local < p_on + h.closes loop
      v_start := v_local at time zone 'Europe/London';
      -- the second test skips the hour that does not exist when the clocks go forward
      if v_start >= p_now + make_interval(hours => s.online_min_notice_hours)
         and v_start at time zone 'Europe/London' = v_local
         and private.spa_online_allot(s.organisation_id, s.location_id, p_key, p_party, v_start) is not null then
        v_out := v_out || v_start;
      end if;
      v_local := v_local + interval '15 minutes';
    end loop;
  end loop;
  return v_out;
end;
$$;
revoke all on function private.spa_online_starts(text, date, text, integer, timestamptz) from public, anon, authenticated;

-- Times worked out in the last minute. Holds no guest data. Also the count behind the limit of 60 a minute.
create table private.spa_public_slots (
  location_id uuid not null references public.locations (id) on delete cascade,
  on_date date not null,
  item_key text not null,
  party integer not null,
  starts timestamptz[] not null,
  computed_at timestamptz not null default now(),
  primary key (location_id, on_date, item_key, party)
);
create index spa_public_slots_recent_idx on private.spa_public_slots (location_id, computed_at);
alter table private.spa_public_slots enable row level security;
revoke all on private.spa_public_slots from public, anon, authenticated;

create function public.spa_public_menu(p_slug text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object('spa', l.name, 'business', o.name, 'phone', s.online_contact_phone, 'policy', s.online_policy_text,
    'privacy_url', s.online_privacy_url, 'accent', s.online_accent, 'theme', s.online_theme, 'days_ahead', s.online_days_ahead,
    'cancel_hours', s.online_cancel_hours, 'request', not s.online_auto_confirm, 'demo', o.is_demo, 'payment', 'none',
    'items', coalesce((
      select jsonb_agg(jsonb_build_object('key', i.item_key, 'kind', i.kind, 'name', coalesce(t.name, p.name), 'category', t.category,
          'description', coalesce(t.description, p.description), 'inclusions', p.inclusions,
          'treatments', case when i.kind = 'package' then steps.names end,
          'minutes', steps.minutes, 'price_pence', d.price_pence, 'party_min', d.party_min, 'party_max', d.party_max,
          'consultation', steps.consultation)
        order by i.kind desc, t.category nulls last, coalesce(t.name, p.name), i.item_key)
      from private.spa_online_items(s.organisation_id, s.location_id) i
      cross join lateral private.spa_online_item(s.organisation_id, s.location_id, i.item_key) d
      left join public.spa_treatments t on i.kind = 'treatment' and t.id = i.id
      left join public.spa_packages p on i.kind = 'package' and p.id = i.id
      cross join lateral (
        select jsonb_agg(x.name order by u.n) as names, bool_or(x.needs_consultation) as consultation,
               sum(x.minutes + case when u.n < cardinality(d.treatment_ids)
                                    then private.spa_turnover(s.organisation_id, s.location_id, x.id) else 0 end) as minutes
        from unnest(d.treatment_ids) with ordinality u(id, n) join public.spa_treatments x on x.id = u.id) steps
    ), '[]'))
  from private.spa_online_location(p_slug) f
  join public.spa_settings s on s.location_id = f.location_id
  join public.locations l on l.id = f.location_id
  join public.organisations o on o.id = f.organisation_id;
$$;
revoke all on function public.spa_public_menu(text) from public;
grant execute on function public.spa_public_menu(text) to anon, authenticated;

create function public.spa_public_times(p_slug text, p_on date, p_key text, p_party integer)
returns timestamptz[]
language plpgsql
security definer
set search_path = ''
set lock_timeout = '2s'
as $$
declare
  v_loc uuid;
  v_starts timestamptz[];
  v_last timestamptz[];
  v_today date := (now() at time zone 'Europe/London')::date;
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
  select c.starts into v_starts from private.spa_public_slots c
  where c.location_id = v_loc and c.on_date = p_on and c.item_key = p_key and c.party = p_party
    and c.computed_at > now() - interval '1 minute';
  if found then
    return v_starts;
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
      return v_last;
    end if;
    raise exception 'Too many people are looking at times just now.' using errcode = 'SP429';
  end;
  if (select count(*) from private.spa_public_slots c
      where c.location_id = v_loc and c.computed_at > now() - interval '1 minute') >= 60 then
    if v_last is not null then
      return v_last;
    end if;
    raise exception 'Too many people are looking at times just now.' using errcode = 'SP429';
  end if;
  v_starts := private.spa_online_starts(p_slug, p_on, p_key, p_party, now());
  insert into private.spa_public_slots as c (location_id, on_date, item_key, party, starts)
  values (v_loc, p_on, p_key, p_party, v_starts)
  on conflict (location_id, on_date, item_key, party) do update set starts = excluded.starts, computed_at = now();
  return v_starts;
end;
$$;
revoke all on function public.spa_public_times(text, date, text, integer) from public;
grant execute on function public.spa_public_times(text, date, text, integer) to anon, authenticated;

-- The websites that may frame this spa's booking screen; none when it is not open.
create function public.spa_public_frame(p_slug text)
returns text[]
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(array_agg(s.origin order by s.origin), '{}')
  from private.spa_online_location(p_slug) l join public.spa_online_sites s on s.location_id = l.location_id;
$$;
revoke all on function public.spa_public_frame(text) from public;
grant execute on function public.spa_public_frame(text) to anon, authenticated;
