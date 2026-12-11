-- Taventra Hub · Regulatory Intelligence R2 (2/3): "Test now" in the Console (spec §7; plan Task 16).
-- A platform admin at aal2 can queue one check of any source straight away, including one not yet
-- switched on (the pre-live check) and while the scheduled monitor's kill switch is off: manual
-- runs are allowed, scheduled runs are not. A test already waiting is returned, not repeated.
-- A test of a switched-off source records its result but never switches it on (003500).

create or replace function public.reg_admin_test_source(p_source uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_url text := (select s.value from private.app_settings s where s.key = 'functions_base_url');
  v_job uuid;
begin
  perform private.check_reg_admin();
  if not exists (select 1 from public.reg_sources where id = p_source) then
    raise exception 'source_not_found' using errcode = 'P0001';
  end if;
  select j.id into v_job from private.reg_monitor_jobs j
  where j.source_id = p_source and j.finished_at is null and j.queued_at > now() - interval '10 minutes'
  order by j.queued_at desc limit 1;
  if v_job is not null then
    return v_job;
  end if;
  insert into private.reg_monitor_jobs (kind, source_id, manual)
  values ('source_check', p_source, true)
  returning id into v_job;
  if v_url is not null then
    perform net.http_post(
      url := v_url || '/reg-monitor',
      body := jsonb_build_object('job_id', v_job),
      headers := '{"Content-Type": "application/json"}'::jsonb,
      timeout_milliseconds := 5000
    );
  end if;
  return v_job;
end;
$$;
revoke all on function public.reg_admin_test_source(uuid) from public, anon;
grant execute on function public.reg_admin_test_source(uuid) to authenticated;
