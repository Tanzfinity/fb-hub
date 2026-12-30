-- Taventra Hub · An own workspace that ended and was not bought is deleted 90 days after its last day (owner decision of 30/12/2026).
-- A job of its own, five times a night: it deletes one workspace that is due, then marks the ones that the Console is to warn about.
-- The row of the demo stays locked from the last look until it is gone: "They bought it" either comes first, and then nothing is
-- deleted, or finds that the demo is not there any more. What the owner deletes by hand still goes with private.cleanup_demos.
-- Roll back: docs/rollback/2027-01-21-demos-finish.sql. Test: supabase/tests/demos_finish_test.sql

CREATE OR REPLACE FUNCTION private.demo_delete_business(p_demo uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  d private.demos;
  v_people uuid[];
  v_run_out boolean;
begin
  select * into d from private.demos where id = p_demo for update;
  -- by itself: an own workspace that is over, not bought, and announced in the Console for 14 full days
  v_run_out := d.delete_asked_at is null and d.kind = 'own';
  if d.id is null or d.bought_at is not null or not (d.delete_asked_at is not null or d.kind = 'sample' and d.ends_at <= now()
      or v_run_out and coalesce(d.delete_warned_at <= now() - interval '14 days' and now() >= private.demo_delete_due(d), false)) then
    raise exception 'This demo is not to be deleted.' using errcode = 'P0001';
  end if;
  if d.organisation_id is not null then
    perform 1 from public.organisations o where o.id = d.organisation_id for update;
    if not exists (select 1 from public.organisations o where o.id = d.organisation_id and o.is_demo) then
      raise exception 'This demo is not to be deleted.' using errcode = 'P0001';
    end if;
    -- Nobody asked for it, so nothing may be odd: the business ends at the same moment as its demo, was not there before it,
    -- is not the shared example, and was never bought.
    if v_run_out and (not exists (select 1 from public.organisations o where o.id = d.organisation_id and o.demo_expires_at = d.ends_at and o.created_at >= d.created_at)
        or exists (select 1 from private.showcase_demo s where s.organisation_id = d.organisation_id)
        or exists (select 1 from private.platform_audit_log l where l.organisation_id = d.organisation_id and l.action = 'demo.bought')) then
      raise exception 'This demo is not to be deleted.' using errcode = 'P0001';
    end if;
    select coalesce(array_agg(m.user_id), '{}') into v_people from public.memberships m where m.organisation_id = d.organisation_id;
    insert into private.storage_purge_queue (bucket_id, path)
    select s.bucket_id, s.name from storage.objects s where split_part(s.name, '/', 1) = d.organisation_id::text on conflict do nothing;
    delete from public.organisations where id = d.organisation_id;
    delete from public.audit_logs where organisation_id = d.organisation_id;
  end if;
  v_people := coalesce(v_people, '{}') || case when d.login_user_id is null then '{}'::uuid[] else array[d.login_user_id] end;
  delete from auth.users u where u.id = any (v_people)
    and (d.kind = 'own' or u.id = d.login_user_id or u.email like '%.oakmere-demo.test')
    and not exists (select 1 from public.memberships m where m.user_id = u.id)
    and not exists (select 1 from private.platform_admins a where a.user_id = u.id)
    and not exists (select 1 from public.access_grants g where g.email = u.email::extensions.citext)
    and not exists (select 1 from private.demos o where o.login_user_id = u.id and o.id <> d.id);
  if d.kind = 'own' or d.delete_asked_at is not null then
    delete from private.demos where id = d.id;
  end if;
end;
$function$;

create function private.demo_run_out() returns void
language plpgsql security definer set search_path = ''
as $function$
declare v private.demos;
begin
  -- the one that failed last comes after the others; demo_delete_business looks at everything again
  select * into v from private.demos d
  where d.delete_warned_at is not null and now() >= private.demo_delete_due(d)
  order by d.delete_tried_at nulls first, d.ends_at limit 1
  for update skip locked;
  if v.id is not null then
    update private.demos set delete_tried_at = now() where id = v.id;
    begin
      perform private.demo_delete_business(v.id);
      perform private.platform_log('demo.run_out', v.organisation_id, jsonb_build_object('business', v.business_name));
    exception when query_canceled or others then -- also when it takes too long: the note that it was tried must stay
      raise warning 'demo % not deleted: %', v.id, sqlstate;
    end;
  end if;
  -- Warned the night before the last 14 days begin, so that they are 14 full days.
  update private.demos x set delete_warned_at = now() where x.id in (
    select d.id from private.demos d
    where d.kind = 'own' and d.delete_warned_at is null and now() >= private.uk_day_start(private.uk_last_day(private.demo_delete_due(d)) - 14, false)
    for update skip locked);
end;
$function$;
revoke all on function private.demo_run_out() from public, anon, authenticated;
-- A workspace that was used for months takes longer than the two minutes that a job has by itself.
select cron.schedule('demo-run-out', '35 1-5 * * *', $$set statement_timeout to '10min'; select private.demo_run_out()$$);
