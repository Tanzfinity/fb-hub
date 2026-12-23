-- Taventra Hub · Spa diary board: change blocked time, instead of removing it and adding it again.
--  * public.spa_edit_block (spa.block where the block is): the time, the room or therapist, and the reason of one block.
--    A block is one room or one therapist, so it can move to another but not become several. It keeps its id, who made
--    it and its department.
--  * p_seen is the block as the caller saw it ({"starts_at","ends_at","room_id","therapist_id","reason"}), read again
--    under the diary lock: if a colleague has changed it since, SP409 and nothing changes. There is no default.
--  * The checks are those of a new block, now in two helpers that public.spa_block_time uses as well
--    (private.spa_check_block, private.spa_block_bookings). Its arguments, answers and refusals are as before, except
--    that an end at or before the start is refused in its own words. Previous definition: 20261223100030.
--  * Bookings in the way are asked about when the time or the place changes, not when only the reason does. A room or
--    therapist no longer used here may keep a block it has; no block can be moved to one.
--  * Exactly the time of another block of the same room or therapist is refused: the diary would hide one under the other.
--  * Clashes are worked out again for the time left and the time taken. The audit trigger on spa_blocks records the change
--    without the reason, as before.
--  * A block could always run past midnight, up to 24 hours on the London clock; only the form did not offer it.
-- Rollback: docs/rollback/2026-12-23-spa-block-edit.sql. Tests: supabase/tests/spa_diary_board_test.sql (T, X, K, N).

-- What a new or changed block may be. Rooms and therapists already checked for number; an empty list is not looked at.
create function private.spa_check_block(p_org uuid, p_location uuid, p_rooms uuid[], p_therapists uuid[],
  p_starts_at timestamptz, p_ends_at timestamptz, p_reason text)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_starts_at is null or p_ends_at is null or not isfinite(p_starts_at) or not isfinite(p_ends_at) then
    raise exception 'Choose a start and an end time.' using errcode = '22023';
  end if;
  if p_ends_at <= p_starts_at then
    raise exception 'The end must be after the start.' using errcode = '22023';
  end if;
  -- the longest block is a day on the London clock, which is 23 or 25 hours when the clocks change
  if p_ends_at < p_starts_at + interval '5 minutes'
     or (p_ends_at at time zone 'Europe/London') > (p_starts_at at time zone 'Europe/London') + interval '24 hours' then
    raise exception 'Block between 5 minutes and 24 hours.' using errcode = '22023';
  end if;
  if char_length(coalesce(p_reason, '')) > 80 then
    raise exception 'The reason is up to 80 characters.' using errcode = '22023';
  end if;
  if exists (select 1 from unnest(p_rooms) x
             where not exists (select 1 from public.spa_rooms r where r.id = x and r.organisation_id = p_org
                               and r.location_id = p_location and r.archived_at is null)) then
    raise exception 'Choose a room.' using errcode = '22023';
  end if;
  if exists (select 1 from unnest(p_therapists) x
             where not exists (select 1 from public.spa_therapist_treatments l
                               join public.memberships m on m.id = l.membership_id and m.status = 'active'
                               join public.spa_treatments tr on tr.id = l.treatment_id and tr.archived_at is null
                               where l.membership_id = x and l.organisation_id = p_org
                                 and tr.organisation_id = p_org and tr.location_id = p_location)) then
    raise exception 'Choose a therapist.' using errcode = '22023';
  end if;
end;
$$;
revoke all on function private.spa_check_block(uuid, uuid, uuid[], uuid[], timestamptz, timestamptz, text)
  from public, anon, authenticated;

-- How many live bookings a block would cover (bookings, not guests; their treatment time, not turnover); refused with
-- the number unless p_force. Call it with the diary lock held.
create function private.spa_block_bookings(p_org uuid, p_location uuid, p_rooms uuid[], p_therapists uuid[],
  p_starts_at timestamptz, p_ends_at timestamptz, p_force boolean)
returns integer
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_n integer;
begin
  select count(distinct a.booking_id) into v_n
  from public.spa_appointments a
  where a.location_id = p_location and a.organisation_id = p_org and a.status in ('booked', 'checked_in')
    and a.starts_at < p_ends_at and a.ends_at > p_starts_at
    and (a.room_id = any (p_rooms) or a.therapist_id = any (p_therapists));
  if v_n > 0 and not coalesce(p_force, false) then
    raise exception 'There are % bookings in that time. Move them first, or block anyway.', v_n using errcode = 'P0001';
  end if;
  return v_n;
end;
$$;
revoke all on function private.spa_block_bookings(uuid, uuid, uuid[], uuid[], timestamptz, timestamptz, boolean)
  from public, anon, authenticated;

-- Refuses a change to a block that is no longer as the caller saw it.
create function private.spa_require_block_seen(p_block public.spa_blocks, p_seen jsonb)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if jsonb_typeof(p_seen) is distinct from 'object' then
    raise exception 'Say what the blocked time was before the change.' using errcode = '22023';
  end if;
  if (p_block.starts_at, p_block.ends_at, p_block.room_id, p_block.therapist_id, p_block.reason)
     is distinct from ((p_seen ->> 'starts_at')::timestamptz, (p_seen ->> 'ends_at')::timestamptz,
       (p_seen ->> 'room_id')::uuid, (p_seen ->> 'therapist_id')::uuid, p_seen ->> 'reason') then
    raise exception 'Somebody else has changed this blocked time since you opened it. Nothing was changed.'
      using errcode = 'SP409';
  end if;
end;
$$;
revoke all on function private.spa_require_block_seen(public.spa_blocks, jsonb) from public, anon, authenticated;

create or replace function public.spa_block_time(p_org uuid, p_location uuid, p_rooms uuid[], p_therapists uuid[],
  p_starts_at timestamptz, p_ends_at timestamptz, p_reason text, p_force boolean)
returns uuid[]
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rooms uuid[] := array(select distinct x from unnest(p_rooms) x);
  v_therapists uuid[] := array(select distinct x from unnest(p_therapists) x);
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_department uuid;
  v_n integer;
  v_id uuid;
  v_ids uuid[] := '{}';
  t record;
begin
  if not coalesce(private.spa_can(p_org, p_location, 'spa.block'), false) then
    raise exception 'You cannot block time at this spa.' using errcode = '42501';
  end if;
  if cardinality(v_rooms) + cardinality(v_therapists) not between 1 and 30 then
    raise exception 'Choose 1 to 30 rooms or therapists.' using errcode = '22023';
  end if;
  perform private.spa_check_block(p_org, p_location, v_rooms, v_therapists, p_starts_at, p_ends_at, v_reason);

  perform pg_advisory_xact_lock(hashtextextended('spa_diary:' || p_location::text, 0));
  v_n := private.spa_block_bookings(p_org, p_location, v_rooms, v_therapists, p_starts_at, p_ends_at, p_force);

  select s.department_id into v_department from public.spa_settings s
  where s.location_id = p_location and s.organisation_id = p_org;
  for t in select x as room_id, null::uuid as therapist_id from unnest(v_rooms) x
           union all select null, x from unnest(v_therapists) x loop
    v_id := null;
    update public.spa_blocks b set reason = v_reason
    where b.location_id = p_location and b.organisation_id = p_org
      and b.starts_at = p_starts_at and b.ends_at = p_ends_at
      and (b.room_id = t.room_id or b.therapist_id = t.therapist_id)
    returning b.id into v_id;
    if v_id is null then
      insert into public.spa_blocks (organisation_id, location_id, department_id, room_id, therapist_id, starts_at,
        ends_at, reason, created_by)
      values (p_org, p_location, v_department, t.room_id, t.therapist_id, p_starts_at, p_ends_at, v_reason,
              (select auth.uid()))
      returning id into v_id;
    end if;
    v_ids := v_ids || v_id;
  end loop;
  if v_n > 0 then
    perform private.spa_refresh_clash(p_location, p_starts_at, p_ends_at);
  end if;
  return v_ids;
end;
$$;

create function public.spa_edit_block(p_org uuid, p_block uuid, p_room uuid, p_therapist uuid, p_starts_at timestamptz,
  p_ends_at timestamptz, p_reason text, p_force boolean, p_seen jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  b public.spa_blocks;
  v_location uuid;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_same_place boolean;
begin
  select * into b from public.spa_blocks x where x.id = p_block and x.organisation_id = p_org;
  if b.id is null or not coalesce(private.spa_can_at(p_org, b.location_id, b.department_id, 'spa.block'), false) then
    raise exception 'You cannot change this blocked time.' using errcode = '42501';
  end if;
  v_location := b.location_id;
  perform pg_advisory_xact_lock(hashtextextended('spa_diary:' || v_location::text, 0));
  -- read again under the lock: somebody else may have changed or removed it while this call waited
  select * into b from public.spa_blocks x where x.id = p_block and x.organisation_id = p_org for update;
  if b.id is null then
    raise exception 'You cannot change this blocked time.' using errcode = '42501';
  end if;
  perform private.spa_require_block_seen(b, p_seen);
  if num_nonnulls(p_room, p_therapist) <> 1 then
    raise exception 'Choose one room or one therapist.' using errcode = '22023';
  end if;
  v_same_place := p_room is not distinct from b.room_id and p_therapist is not distinct from b.therapist_id;
  perform private.spa_check_block(p_org, v_location,
    case when v_same_place then '{}' else array_remove(array[p_room], null) end,
    case when v_same_place then '{}' else array_remove(array[p_therapist], null) end, p_starts_at, p_ends_at, v_reason);
  if v_same_place and p_starts_at = b.starts_at and p_ends_at = b.ends_at then
    update public.spa_blocks set reason = v_reason where id = b.id and reason is distinct from v_reason;
    return;
  end if;
  if exists (select 1 from public.spa_blocks x
             where x.location_id = v_location and x.organisation_id = p_org and x.id <> b.id
               and x.starts_at = p_starts_at and x.ends_at = p_ends_at
               and (x.room_id = p_room or x.therapist_id = p_therapist)) then
    raise exception 'That room or therapist is already blocked for exactly that time.' using errcode = '22023';
  end if;
  perform private.spa_block_bookings(p_org, v_location, array_remove(array[p_room], null),
    array_remove(array[p_therapist], null), p_starts_at, p_ends_at, p_force);
  update public.spa_blocks
  set room_id = p_room, therapist_id = p_therapist, starts_at = p_starts_at, ends_at = p_ends_at, reason = v_reason
  where id = b.id;
  -- the time left and the time taken, not the weeks between them
  perform private.spa_refresh_clash(v_location, b.starts_at, b.ends_at);
  perform private.spa_refresh_clash(v_location, p_starts_at, p_ends_at);
end;
$$;
revoke all on function public.spa_edit_block(uuid, uuid, uuid, uuid, timestamptz, timestamptz, text, boolean, jsonb)
  from public, anon;
grant execute on function public.spa_edit_block(uuid, uuid, uuid, uuid, timestamptz, timestamptz, text, boolean, jsonb)
  to authenticated;
