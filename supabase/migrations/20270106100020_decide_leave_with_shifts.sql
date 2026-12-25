-- Approving leave over published shifts (functional test, 25/12/2026): the person stayed on the rota and nobody was told.
-- One transaction: approve the request with decide_request (who may decide, notes, notifications: unchanged), then keep
-- the clashing shifts or make them open. The same days and times as record_leave_with_shifts.
-- Runs as the caller, so row security decides which shifts are seen and changed: never another department's.
-- Shifts that have started are left alone. Returns how many were opened and how many published ones remain.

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

  return jsonb_build_object('opened', v_opened, 'kept', v_kept);
end;
$$;
revoke all on function public.decide_leave_with_shifts(uuid, text, text, text) from public, anon;
grant execute on function public.decide_leave_with_shifts(uuid, text, text, text) to authenticated;
