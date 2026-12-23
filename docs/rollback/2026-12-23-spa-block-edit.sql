-- Reverses 20261224030000 (change blocked time) and 20261224030010 (removing says what was seen).
-- Put the previous version of the app back first: the newer app calls public.spa_edit_block and sends p_seen when it
-- removes a block. Run this before docs/rollback/2026-12-22-spa-diary-board.sql, if that is needed too.
-- No data is lost: blocks that were changed, or that run past midnight, stay as they are and the previous app shows them.
-- WARNING: a colleague's change to a block can be removed from a page that is out of date again.
-- The two functions below are the previous definitions (20261223100030). Afterwards remove the two versions from
-- supabase_migrations.schema_migrations if they are to be applied again.
begin;

drop function public.spa_edit_block(uuid, uuid, uuid, uuid, timestamptz, timestamptz, text, boolean, jsonb);
drop function public.spa_unblock_time(uuid, uuid, jsonb);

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
  if p_starts_at is null or p_ends_at is null or not isfinite(p_starts_at) or not isfinite(p_ends_at) then
    raise exception 'Choose a start and an end time.' using errcode = '22023';
  end if;
  -- the longest block is a day on the London clock, which is 23 or 25 hours when the clocks change
  if p_ends_at < p_starts_at + interval '5 minutes'
     or (p_ends_at at time zone 'Europe/London') > (p_starts_at at time zone 'Europe/London') + interval '24 hours' then
    raise exception 'Block between 5 minutes and 24 hours.' using errcode = '22023';
  end if;
  if char_length(coalesce(v_reason, '')) > 80 then
    raise exception 'The reason is up to 80 characters.' using errcode = '22023';
  end if;
  if exists (select 1 from unnest(v_rooms) x
             where not exists (select 1 from public.spa_rooms r where r.id = x and r.organisation_id = p_org
                               and r.location_id = p_location and r.archived_at is null)) then
    raise exception 'Choose a room.' using errcode = '22023';
  end if;
  if exists (select 1 from unnest(v_therapists) x
             where not exists (select 1 from public.spa_therapist_treatments l
                               join public.memberships m on m.id = l.membership_id and m.status = 'active'
                               join public.spa_treatments tr on tr.id = l.treatment_id and tr.archived_at is null
                               where l.membership_id = x and l.organisation_id = p_org
                                 and tr.organisation_id = p_org and tr.location_id = p_location)) then
    raise exception 'Choose a therapist.' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('spa_diary:' || p_location::text, 0));
  select count(distinct a.booking_id) into v_n
  from public.spa_appointments a
  where a.location_id = p_location and a.organisation_id = p_org and a.status in ('booked', 'checked_in')
    and a.starts_at < p_ends_at and a.ends_at > p_starts_at
    and (a.room_id = any (v_rooms) or a.therapist_id = any (v_therapists));
  if v_n > 0 and not coalesce(p_force, false) then
    raise exception 'There are % bookings in that time. Move them first, or block anyway.', v_n using errcode = 'P0001';
  end if;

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

create function public.spa_unblock_time(p_org uuid, p_block uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  b public.spa_blocks;
begin
  select * into b from public.spa_blocks x where x.id = p_block and x.organisation_id = p_org;
  if b.id is null or not coalesce(private.spa_can_at(p_org, b.location_id, b.department_id, 'spa.block'), false) then
    raise exception 'You cannot change this blocked time.' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('spa_diary:' || b.location_id::text, 0));
  delete from public.spa_blocks where id = b.id;
  perform private.spa_refresh_clash(b.location_id, b.starts_at, b.ends_at);
end;
$$;

revoke all on function public.spa_unblock_time(uuid, uuid) from public, anon;
grant execute on function public.spa_unblock_time(uuid, uuid) to authenticated;
drop function private.spa_check_block(uuid, uuid, uuid[], uuid[], timestamptz, timestamptz, text);
drop function private.spa_block_bookings(uuid, uuid, uuid[], uuid[], timestamptz, timestamptz, boolean);
drop function private.spa_require_block_seen(public.spa_blocks, jsonb);

commit;
