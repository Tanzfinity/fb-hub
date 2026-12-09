-- Oakmere showcase demo: the clock-in tablet (step 27 of the builder, 09/12/2026).
--
-- private.demo_clock_tablet(p_org, p_users) shows the PIN tablet and its photo records:
--  * a tablet link for Oakmere House, made by the demo login through public.create_kiosk_link
--    (the token itself is not kept: a manager makes a fresh link from Clocking set-up to try it);
--  * every active person already has a system-issued PIN (the memberships trigger issues them);
--  * yesterday's last finished clock-in at Oakmere House gets "No photo" records for its clock in
--    and clock out (camera unavailable), so the timesheet shows the manager what that looks like.
-- No photos of people are stored for the demo: the demo has no real staff faces to show.
--
-- The builder's call is wrapped in its own block: if the step fails, it is skipped with a warning
-- ("demo clock tablet step skipped: ...") and the rest of the rebuild carries on. Nothing here
-- rebuilds the demo: the owner asks for rebuilds.

create or replace function private.demo_clock_tablet(p_org uuid, p_users jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_login text := p_users ->> 'login';
  v_loc uuid;
  v_entry record;
begin
  if v_login is null then
    return;
  end if;
  select l.id into v_loc from public.locations l
  where l.organisation_id = p_org and l.name = 'Oakmere House';
  if v_loc is null then
    return;
  end if;

  perform set_config('request.jwt.claims', json_build_object('sub', v_login, 'role', 'authenticated')::text, true);
  perform public.create_kiosk_link(v_loc);
  perform set_config('request.jwt.claims', '', true);

  select t.id, t.membership_id, t.clock_in_at, t.clock_out_at into v_entry
  from public.time_entries t
  where t.organisation_id = p_org and t.location_id = v_loc and t.clock_out_at is not null
    and (t.clock_in_at at time zone 'Europe/London')::date = private.org_today(p_org) - 1
  order by t.clock_in_at desc, t.id
  limit 1;
  if v_entry.id is null then
    return;
  end if;
  insert into public.clock_photos (organisation_id, location_id, membership_id, entry_id, kind, taken_at, no_photo_reason)
  values (p_org, v_loc, v_entry.membership_id, v_entry.id, 'in', v_entry.clock_in_at, 'camera_unavailable'),
         (p_org, v_loc, v_entry.membership_id, v_entry.id, 'out', v_entry.clock_out_at, 'camera_unavailable');
end;
$$;

revoke all on function private.demo_clock_tablet(uuid, jsonb) from public, anon, authenticated;

-- Step 27 of the builder, after the housekeeping step (26) and before the builder signs out.
do $$
declare
  v_def text := pg_get_functiondef('private.build_showcase_demo()'::regprocedure);
  v_old text := E'  perform set_config(''request.jwt.claims'', '''', true);\n'
    || E'  update private.showcase_demo set organisation_id = v_org, built_at = now();\n';
  v_new text := E'  -- 27. Clock-in tablet: a tablet link and a "No photo" clock event (09/12/2026). If it fails,\n'
    || E'  -- the step is skipped with a warning and the rest of the rebuild carries on.\n'
    || E'  begin\n'
    || E'    perform private.demo_clock_tablet(v_org, v_users);\n'
    || E'  exception when others then\n'
    || E'    raise warning ''demo clock tablet step skipped: %'', sqlerrm;\n'
    || E'  end;\n\n'
    || v_old;
begin
  if position('demo clock tablet step skipped' in v_def) > 0 then
    return;
  end if;
  if position(v_old in v_def) = 0 then
    raise exception 'demo builder: the closing sign-out was not found';
  end if;
  execute replace(v_def, v_old, v_new);
end;
$$;
