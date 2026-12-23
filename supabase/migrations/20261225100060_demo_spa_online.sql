-- Taventra Hub · Demo: spa online booking in the Oakmere showcase (builder step 35).
-- The step built on 22/12/2026 keeps its text under the name private.demo_spa_diary; private.demo_spa now runs it
-- and then switches online booking on, in its own block: if that fails, the spa is built without it.
-- Nothing changes until the demo is rebuilt, which happens only when the owner asks.
alter function private.demo_spa(uuid, uuid, jsonb) rename to demo_spa_diary;

create function private.demo_spa_online(p_org uuid, p_a uuid, p_login uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_today date := private.org_today(p_org);
  v_dep uuid;
  v_key text;
  v_at timestamptz;
  p record;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_login, 'role', 'authenticated')::text, true);
  select department_id into v_dep from public.spa_settings where location_id = p_a and organisation_id = p_org;

  -- Two weeks of shifts, two days off a week each, so guests find times. A new shift is always a draft: publish after.
  insert into public.shifts (organisation_id, location_id, department_id, membership_id, starts_at, ends_at,
                             break_minutes, role_label, status, created_by)
  select p_org, p_a, v_dep, t.membership_id,
         (d.day::date + case when t.n = 1 then time '09:00' else time '11:00' end) at time zone 'Europe/London',
         (d.day::date + case when t.n = 1 then time '17:30' else time '19:30' end) at time zone 'Europe/London',
         30, 'Spa Therapist', 'draft', p_login
  from (select m.membership_id, row_number() over (order by u.email) as n
        from (select distinct x.membership_id from public.spa_therapist_treatments x where x.organisation_id = p_org) m
        join public.memberships ms on ms.id = m.membership_id
        join auth.users u on u.id = ms.user_id) t
  cross join generate_series(v_today + 1, v_today + 13, interval '1 day') d(day)
  where t.n <= 2 and extract(isodow from d.day)::integer not in (t.n * 2 - 1, t.n * 2)
    and not exists (select 1 from public.shifts s where s.membership_id = t.membership_id
                    and (s.starts_at at time zone 'Europe/London')::date = d.day::date);
  update public.shifts set status = 'published', published_at = now()
  where organisation_id = p_org and department_id = v_dep and role_label = 'Spa Therapist' and status = 'draft';

  update public.spa_treatments set online = true
  where organisation_id = p_org and location_id = p_a and price_pence > 0 and archived_at is null;
  update public.spa_packages set online = true
  where organisation_id = p_org and location_id = p_a and archived_at is null;
  -- a rebuilt demo is a new business: it takes back the name its last build left
  delete from private.spa_online_slugs n where n.slug = 'oakmere-spa' and n.organisation_id is null;
  perform public.spa_save_online(p_org, p_a, jsonb_build_object('enabled', true, 'slug', 'oakmere-spa',
    'phone', '020 7946 0117', 'privacy_url', 'https://www.example.com/privacy', 'days_ahead', 60,
    'policy_text', 'Please arrive 15 minutes before your treatment. Tell us as early as you can if your plans change.'));

  -- Two requests waiting for an answer, at the first times a guest would be offered.
  for p in select * from (values ('Swedish massage', 2, 'Charlotte Reed', 'charlotte.reed@guests.oakmere-demo.test'),
                                 ('Signature facial', 3, 'James Okoro', 'james.okoro@guests.oakmere-demo.test')
                         ) x(treatment, ahead, guest, email)
  loop
    select 't:' || t.id into v_key from public.spa_treatments t
    where t.organisation_id = p_org and t.location_id = p_a and t.name = p.treatment and t.archived_at is null;
    select s.starts into v_at
    from generate_series(v_today + p.ahead, v_today + 13, interval '1 day') d(day)
    cross join lateral unnest(private.spa_online_starts('oakmere-spa', d.day::date, v_key, 1, now())) s(starts)
    order by s.starts limit 1;
    if v_at is not null then
      perform private.spa_book_core(p_org, p_a, jsonb_build_object('guest_name', p.guest, 'guest_email', p.email,
        'guest_phone', '020 7946 0118', 'payment', 'unpaid',
        'lines', private.spa_online_allot(p_org, p_a, v_key, 1, v_at)), 'online', 'requested');
    end if;
  end loop;
end;
$$;
revoke all on function private.demo_spa_online(uuid, uuid, uuid) from public, anon, authenticated;

create function private.demo_spa(p_org uuid, p_a uuid, p_users jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.demo_spa_diary(p_org, p_a, p_users);
  if p_users ->> 'login' is null then
    return;
  end if;
  begin
    perform private.demo_spa_online(p_org, p_a, (p_users ->> 'login')::uuid);
  exception when others then
    raise warning 'demo spa online booking skipped: %', sqlerrm;
  end;
end;
$$;
revoke all on function private.demo_spa(uuid, uuid, jsonb) from public, anon, authenticated;
