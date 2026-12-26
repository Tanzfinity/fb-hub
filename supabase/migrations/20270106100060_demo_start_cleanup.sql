-- Taventra Hub · Starting the public demo no longer cleans up after other visitors (26/12/2026).
--
-- 1. start_demo() was the only caller of cleanup_demos(), so one visitor deleted every expired
--    demo inside their own 8 second limit. A timeout rolled that back, and each retry did it all
--    again. A scheduled job now deletes them, four times an hour, a few at a time.
-- 2. Two starts at once for one visitor made two demos: both looked for an open demo before
--    either had saved one. The second now waits for the first and opens the same demo.
-- 3. A visitor back after 25 hours lost their own account to that clean-up and got an error.
--    They now get a new demo; the expired one is never reopened.
-- Expired demos waiting for the job do not count towards the limit of 500.
-- Tests: supabase/tests/demo_start_test.sql, scripts/db-local/races.sh (R6), cron_spread_test.sql.

drop function private.cleanup_demos();

-- Deletes expired demos, oldest first, then anonymous accounts over 25 hours old with no
-- workspace. Stops starting new deletions after p_max_time, so a run stays well inside the job's
-- limit; what is left waits for the next run. Returns the number of demos deleted.
create function private.cleanup_demos(p_limit integer default 20, p_max_time interval default '20 seconds')
returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  v_start timestamptz := clock_timestamp();
  v_ids uuid[];
  v_id uuid;
  n integer := 0;
begin
  select coalesce(array_agg(x.id order by x.demo_expires_at), '{}') into v_ids
  from (
    select o.id, o.demo_expires_at from public.organisations o
    where o.is_demo and o.demo_expires_at < now()
    order by o.demo_expires_at
    limit p_limit
    for update skip locked
  ) x;
  foreach v_id in array v_ids loop
    exit when clock_timestamp() - v_start >= p_max_time;
    -- One demo that cannot be deleted must not keep the rest. It is tried again next time.
    begin
      delete from public.organisations where id = v_id;
      delete from public.audit_logs where organisation_id = v_id;
      n := n + 1;
    exception when others then
      raise warning 'demo % not deleted: %', v_id, sqlerrm;
    end;
  end loop;

  select coalesce(array_agg(x.id), '{}') into v_ids
  from (
    select u.id from auth.users u
    where u.is_anonymous and u.created_at < now() - interval '25 hours'
      and not exists (select 1 from public.memberships m where m.user_id = u.id)
    order by u.created_at
    limit p_limit * 10
  ) x;
  foreach v_id in array v_ids loop
    exit when clock_timestamp() - v_start >= p_max_time;
    -- The lock start_demo() takes: an account that is starting a demo right now is left alone,
    -- and one that has just finished is seen by the second look at its memberships.
    if pg_try_advisory_xact_lock(hashtextextended('start_demo:' || v_id::text, 0)) then
      begin
        delete from auth.users u
        where u.id = v_id and not exists (select 1 from public.memberships m where m.user_id = u.id);
      exception when others then
        raise warning 'demo account % not deleted: %', v_id, sqlerrm;
      end;
    end if;
  end loop;
  return n;
end;
$$;
revoke all on function private.cleanup_demos(integer, interval) from public;

create or replace function public.start_demo()
returns text
language plpgsql security definer set search_path = ''
as $$
declare
  v_user uuid := (select auth.uid());
  v_slug text;
  v_org public.organisations;
begin
  if v_user is null or not coalesce(((select auth.jwt()) ->> 'is_anonymous')::boolean, false) then
    raise exception 'The demo is only for visitors who are not signed in.' using errcode = '42501';
  end if;

  -- One start at a time for each visitor, taken before looking for an open demo.
  perform pg_advisory_xact_lock(hashtextextended('start_demo:' || v_user::text, 0));

  select o.slug into v_slug
  from public.organisations o join public.memberships m on m.organisation_id = o.id
  where m.user_id = v_user and o.is_demo and o.demo_expires_at > now()
  limit 1;
  if v_slug is not null then
    return v_slug;
  end if;

  -- Expired demos are deleted by the demo-cleanup job, never here, and do not count.
  if (select count(*) from public.organisations
      where is_demo and (demo_expires_at is null or demo_expires_at > now())) >= 500 then
    raise exception 'The demo is very busy right now. Please try again later.' using errcode = 'P0001';
  end if;

  insert into public.profiles (id, full_name) values (v_user, 'Alex Morgan (demo)')
  on conflict (id) do update set full_name = 'Alex Morgan (demo)';
  insert into private.demo_sessions (user_id) values (v_user)
  on conflict (user_id) do update set created_at = now();

  v_org := public.create_organisation('The Harbour Hotel', 'demo-' || substr(md5(random()::text), 1, 10),
                                      '{hotel}', 'The Harbour Hotel');
  delete from private.demo_sessions where user_id = v_user;
  perform private.seed_demo(v_org.id, v_user);
  return v_org.slug;
end;
$$;

-- Minutes no other frequent job uses (see 20261215190000_spread_cron_minutes.sql).
select cron.schedule('demo-cleanup', '9,24,39,54 * * * *', 'select private.cleanup_demos()');
