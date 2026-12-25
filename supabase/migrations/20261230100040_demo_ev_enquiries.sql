-- Taventra Hub · Events online enquiries 5/5: the Oakmere showcase.
-- Plan: docs/superpowers/plans/2026-12-25-events-enquiries.md. Tests: supabase/tests/events_enquiries_test.sql
-- The step that adds the events team keeps its text under the name private.demo_events_people; private.demo_events_staff
-- now runs it and then switches online enquiries on with three waiting, in its own block: if that fails, the demo is
-- built without them. Nothing changes until the demo is rebuilt, which happens only when the owner asks.
alter function private.demo_events_staff(uuid, uuid, jsonb) rename to demo_events_people;

create function private.demo_event_enquiries(p_org uuid, p_a uuid, p_login uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_today date := private.org_today(p_org);
  p record;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_login, 'role', 'authenticated')::text, true);
  -- a rebuilt demo is a new business: it takes back the name its last build left
  delete from private.ev_online_slugs n where n.slug = 'oakmere-events' and n.organisation_id is null;
  perform public.ev_save_online(p_org, p_a, jsonb_build_object('enabled', true, 'slug', 'oakmere-events',
    'phone', '020 7946 0117', 'privacy_url', 'https://www.example.com/privacy',
    'intro', 'Tell us what you are planning and we will come back to you.'));
  for p in select * from (values
    ('party', 92, true, time '19:00', 70, 'Jamie Marlow', 'jamie.marlow', null, 'A 50th birthday with a buffet and a small dance floor.', 2),
    ('conference', 83, false, time '09:00', 40, 'Robin Fern', 'robin.fern', 'Fernhill Training Ltd', 'One day, 09:00 to 17:00. We need a screen and lunch.', 5),
    ('wedding', 85, false, null, 95, 'Ash Pryce', 'ash.pryce', null, 'Our families are travelling, so the date is fixed.', 26)
  ) x(kind, ahead, flexible, starts, guests, name, email, company, message, hours_ago)
  loop
    insert into public.ev_enquiries (organisation_id, location_id, ref, event_type, wanted_on, date_flexible, start_time,
      guests, name, email, phone, company, message, created_at)
    values (p_org, p_a, private.ev_new_ref(p_org), p.kind, v_today + p.ahead, p.flexible, p.starts, p.guests, p.name,
      p.email || '@guests.oakmere-demo.test', '020 7946 0118', p.company, p.message, now() - make_interval(hours => p.hours_ago));
  end loop;
end;
$$;
revoke all on function private.demo_event_enquiries(uuid, uuid, uuid) from public, anon, authenticated;

create function private.demo_events_staff(p_org uuid, p_a uuid, p_users jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.demo_events_people(p_org, p_a, p_users);
  if p_users ->> 'login' is null then
    return;
  end if;
  begin
    perform private.demo_event_enquiries(p_org, p_a, (p_users ->> 'login')::uuid);
  exception when others then
    raise warning 'demo events online enquiries skipped: %', sqlerrm;
  end;
end;
$$;
revoke all on function private.demo_events_staff(uuid, uuid, jsonb) from public, anon, authenticated;
