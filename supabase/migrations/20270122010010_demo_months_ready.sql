-- Taventra Hub · A new copy of the example business has its Finance months worked out before anybody opens it (30/12/2026).
-- Seen on live: the first visit to Finance in a new copy went over the time limit of a page and failed.
-- As in 20270120010030, and the months are worked out at the end of the build. No tables change.
-- Tests: supabase/tests/console_demos_full_test.sql (C13). Roll back: docs/rollback/2027-01-22-demo-months-ready.sql
create or replace function private.demo_build_next() returns uuid
language plpgsql security definer set search_path = ''
as $function$
declare
  d private.demos;
  v_org uuid;
  v_id uuid;
begin
  if not pg_try_advisory_xact_lock(hashtextextended('demo_build', 0)) then return null; end if;
  -- the row is not held while building, so the Console answers meanwhile; it is looked at again before it is written
  select * into d from private.demos where kind = 'sample' and build_state = 'waiting' and ends_at > now() and delete_asked_at is null
  order by created_at, id limit 1;
  if d.id is null then return null; end if;
  v_id := d.id;
  begin
    v_org := private.build_demo_copy(d.login_user_id, private.demo_copy_name(d.id));
    select * into d from private.demos where id = v_id and ends_at > now() and delete_asked_at is null for update;
    if d.id is null then raise exception 'the demo was ended meanwhile'; end if;
    update private.demos set organisation_id = v_org, build_state = 'ready', build_tries = build_tries + 1 where id = d.id;
    update public.organisations set demo_expires_at = d.ends_at where id = v_org;
    perform private.demo_apply_modules(d.id);
    -- Finance works its months out at the first visit; a whole year is too much for the time a page has. A copy without it is still a good copy.
    begin
      if private.module_enabled(v_org, 'finance') then
        perform private.fin_ensure(v_org, null, date_trunc('year', private.org_today(v_org))::date, private.org_today(v_org), null);
      end if;
    exception when others then
      raise warning 'demo %: the months of Finance are left for the first visit: %', v_id, sqlerrm;
    end;
  exception when query_canceled or others then
    raise warning 'demo % not built: %', v_id, sqlerrm;
    update private.demos set build_tries = build_tries + 1, build_state = case when build_tries >= 2 then 'failed' else 'waiting' end where id = v_id;
  end;
  perform set_config('request.jwt.claims', '', true);
  return v_id;
end;
$function$;
