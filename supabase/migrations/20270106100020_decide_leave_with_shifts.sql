-- Approving leave over published shifts (functional test, 25/12/2026): the person stayed on the rota and nobody was told.
-- One transaction: approve the request with decide_request (who may decide, notes, notifications: unchanged), then keep
-- the clashing shifts or make them open. The same days and times as record_leave_with_shifts.
-- Runs as the caller, so row security decides which shifts are seen and changed: never another department's.
-- Shifts that have started are left alone. Returns how many were opened, how many published ones remain, and how many
-- the caller cannot see: only the number, so that another manager can be asked (never where, when or which department).

-- Published shifts of this person, not started, on the days (and times) of this leave, wherever they work.
-- Null unless the caller may decide the request. In private: reached only through the two functions below.
create function private.leave_shifts_total(p_id uuid)
returns int
language sql stable security definer
set search_path = ''
as $$
  select count(s.id)::int
  from public.leave_requests r
  join public.organisations o on o.id = r.organisation_id
  left join public.shifts s on s.organisation_id = r.organisation_id and s.membership_id = r.membership_id
    and s.status = 'published' and s.starts_at > now()
    and (s.starts_at at time zone coalesce(o.timezone, 'Europe/London'))::date between r.starts_on and r.ends_on
    and (r.start_time is null
         or (s.starts_at < ((r.starts_on + r.end_time)::timestamp at time zone coalesce(o.timezone, 'Europe/London'))
             and s.ends_at > ((r.starts_on + r.start_time)::timestamp at time zone coalesce(o.timezone, 'Europe/London'))))
  where r.id = p_id and coalesce(private.request_manager_ok(r.organisation_id, r.membership_id), false)
  group by r.id;
$$;
revoke all on function private.leave_shifts_total(uuid) from public, anon;
grant execute on function private.leave_shifts_total(uuid) to authenticated;

-- For these requests: how many of those shifts the caller cannot see. Runs as the caller, so row security counts
-- the ones they can. Only requests with some.
create function public.leave_shifts_elsewhere(p_ids uuid[])
returns table (request_id uuid, shifts int)
language sql stable
set search_path = ''
as $$
  select x.id, x.n
  from (
    select r.id, private.leave_shifts_total(r.id) - (
      select count(*)::int from public.shifts s
      where s.organisation_id = r.organisation_id and s.membership_id = r.membership_id
        and s.status = 'published' and s.starts_at > now()
        and (s.starts_at at time zone o.tz)::date between r.starts_on and r.ends_on
        and (r.start_time is null
             or (s.starts_at < ((r.starts_on + r.end_time)::timestamp at time zone o.tz)
                 and s.ends_at > ((r.starts_on + r.start_time)::timestamp at time zone o.tz)))) as n
    from public.leave_requests r
    cross join lateral (select coalesce(max(z.timezone), 'Europe/London') as tz
                        from public.organisations z where z.id = r.organisation_id) o
    where r.id = any (p_ids[1:1000])
  ) x
  where x.n > 0;
$$;
revoke all on function public.leave_shifts_elsewhere(uuid[]) from public, anon;
grant execute on function public.leave_shifts_elsewhere(uuid[]) to authenticated;

create function public.decide_leave_with_shifts(p_id uuid, p_note text, p_internal_note text, p_overlap text)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  l record;
  v_tz text;
  v_opened int := 0;
  v_kept int;
begin
  if p_overlap is null or p_overlap not in ('keep', 'vacate') then
    raise exception 'Choose what to do with the shifts.' using errcode = '22023';
  end if;
  perform public.decide_request('leave', p_id, true, p_note, p_internal_note);

  select r.organisation_id, r.membership_id, r.starts_on, r.ends_on, r.start_time, r.end_time
    into strict l from public.leave_requests r where r.id = p_id;
  select coalesce(o.timezone, 'Europe/London') into v_tz from public.organisations o where o.id = l.organisation_id;

  if p_overlap = 'vacate' then
    with opened as (
      update public.shifts s set membership_id = null
      where s.organisation_id = l.organisation_id and s.membership_id = l.membership_id
        and s.starts_at > now()
        and (s.starts_at at time zone v_tz)::date between l.starts_on and l.ends_on
        and (l.start_time is null
             or (s.starts_at < ((l.starts_on + l.end_time)::timestamp at time zone v_tz)
                 and s.ends_at > ((l.starts_on + l.start_time)::timestamp at time zone v_tz)))
      returning s.id
    )
    select count(*) into v_opened from opened;
  end if;

  select count(*) into v_kept from public.shifts s
  where s.organisation_id = l.organisation_id and s.membership_id = l.membership_id and s.status = 'published'
    and (s.starts_at at time zone v_tz)::date between l.starts_on and l.ends_on
    and (l.start_time is null
         or (s.starts_at < ((l.starts_on + l.end_time)::timestamp at time zone v_tz)
             and s.ends_at > ((l.starts_on + l.start_time)::timestamp at time zone v_tz)));

  return jsonb_build_object('opened', v_opened, 'kept', v_kept, 'elsewhere',
    coalesce((select e.shifts from public.leave_shifts_elsewhere(array[p_id]) e), 0));
end;
$$;
revoke all on function public.decide_leave_with_shifts(uuid, text, text, text) from public, anon;
grant execute on function public.decide_leave_with_shifts(uuid, text, text, text) to authenticated;
