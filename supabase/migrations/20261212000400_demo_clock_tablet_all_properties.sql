-- Oakmere showcase demo: a clock-in tablet at every property (09/12/2026).
--
-- Replaces private.demo_clock_tablet (20261212000300), which set up a tablet only at Oakmere
-- House. Every demo clock record is a tablet clock-in at both properties, so the Clock page at
-- Oakmere Brasserie said clocking was not set up. Now each property gets a tablet link (made by
-- the demo login through public.create_kiosk_link; the token is not kept), and each property's
-- last finished clock-in yesterday gets "No photo" records (camera unavailable) for its clock in
-- and clock out, so the timesheet shows the manager what that looks like wherever they look.
-- No photos of people are stored for the demo. The builder's call (step 27) is unchanged.

create or replace function private.demo_clock_tablet(p_org uuid, p_users jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_login text := p_users ->> 'login';
  v_loc record;
  v_entry record;
begin
  if v_login is null then
    return;
  end if;
  for v_loc in
    select l.id from public.locations l where l.organisation_id = p_org order by l.name, l.id
  loop
    perform set_config('request.jwt.claims', json_build_object('sub', v_login, 'role', 'authenticated')::text, true);
    perform public.create_kiosk_link(v_loc.id);
    perform set_config('request.jwt.claims', '', true);

    select t.id, t.membership_id, t.clock_in_at, t.clock_out_at into v_entry
    from public.time_entries t
    where t.organisation_id = p_org and t.location_id = v_loc.id and t.clock_out_at is not null
      and (t.clock_in_at at time zone 'Europe/London')::date = private.org_today(p_org) - 1
    order by t.clock_in_at desc, t.id
    limit 1;
    if v_entry.id is not null then
      insert into public.clock_photos (organisation_id, location_id, membership_id, entry_id, kind, taken_at, no_photo_reason)
      values (p_org, v_loc.id, v_entry.membership_id, v_entry.id, 'in', v_entry.clock_in_at, 'camera_unavailable'),
             (p_org, v_loc.id, v_entry.membership_id, v_entry.id, 'out', v_entry.clock_out_at, 'camera_unavailable');
    end if;
  end loop;
end;
$$;

revoke all on function private.demo_clock_tablet(uuid, jsonb) from public, anon, authenticated;
