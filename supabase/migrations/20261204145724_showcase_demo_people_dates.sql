-- Showcase demo: start and end dates, leavers and a deleted person (04/12/2026).
-- Fictional data only. Recorded by the demo login (owner) through the same
-- functions the app uses:
--   * two team members who left (last day 18 and 40 days ago): kept, no access;
--   * one team member leaving in 12 days (still has access);
--   * one team member deleted with a reason (Settings → People → Deleted people).
-- Their rota shifts after their last day are removed, as a manager would.

-- Removes a person's shifts from a date on; shifts in a locked week stay.
create or replace function private.demo_drop_shifts_after(p_membership uuid, p_from date)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
begin
  for r in
    select s.id from public.shifts s
    where s.membership_id = p_membership
      and s.starts_at >= (p_from::timestamp at time zone 'Europe/London')
  loop
    begin
      delete from public.shifts where id = r.id;
    exception when others then
      null;
    end;
  end loop;
end;
$$;

revoke all on function private.demo_drop_shifts_after(uuid, date) from public, anon, authenticated;

create or replace function private.demo_people_dates(
  p_org uuid, p_a uuid, p_b uuid, p_users jsonb, p_today date
) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_people uuid[];
  v_ends date[] := array[p_today - 18, p_today - 40, p_today + 12];
  i int;
begin
  if not (p_users ? 'login') then
    return;
  end if;
  -- Four team members who started well before the earliest end date.
  select array_agg(id order by rn) into v_people from (
    select m.id, row_number() over (order by m.starts_on, m.id) as rn
    from public.memberships m join public.roles r on r.id = m.role_id
    where m.organisation_id = p_org and r.key = 'team_member' and m.status = 'active'
      and m.deleted_at is null and m.starts_on < p_today - 120
  ) x where rn in (5, 15, 25, 35);
  if coalesce(array_length(v_people, 1), 0) < 4 then
    return;
  end if;

  perform set_config('request.jwt.claims',
    json_build_object('sub', p_users ->> 'login', 'role', 'authenticated')::text, true);

  for i in 1..3 loop
    perform public.set_member_dates(v_people[i],
      (select starts_on from public.memberships where id = v_people[i]), v_ends[i]);
    perform private.demo_drop_shifts_after(v_people[i], v_ends[i] + 1);
  end loop;

  perform public.delete_member(v_people[4], 'Left at the end of the summer season.');
  perform private.demo_drop_shifts_after(v_people[4], p_today);
end;
$$;

revoke all on function private.demo_people_dates(uuid, uuid, uuid, jsonb, date)
  from public, anon, authenticated;

do $$
declare
  v_def text := pg_get_functiondef('private.build_showcase_demo()'::regprocedure);
begin
  if position('private.demo_people_dates' in v_def) > 0 then
    return;
  end if;
  if position('perform private.demo_phase6(v_org, v_a, v_b, v_users, v_today);' in v_def) = 0 then
    raise exception 'build_showcase_demo() has changed; patch it by hand';
  end if;
  execute replace(v_def,
    'perform private.demo_phase6(v_org, v_a, v_b, v_users, v_today);',
    'perform private.demo_phase6(v_org, v_a, v_b, v_users, v_today);

  -- 17. People: start and end dates, leavers, a deleted person (04/12/2026).
  perform private.demo_people_dates(v_org, v_a, v_b, v_users, v_today);');
end;
$$;
