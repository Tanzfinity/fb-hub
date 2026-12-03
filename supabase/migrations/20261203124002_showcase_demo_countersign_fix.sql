-- Fix: match yesterday's checklist corrective action by its run (its created_at is
-- the build time, not the back-dated reading time) and date it at the reading.
create or replace function private.demo_countersign(p_org uuid, p_users jsonb, p_today date)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_run uuid;
  v_ver uuid;
  r record;
begin
  -- The run two days ago (completed by the head chef): countersigned by the GM.
  select id into v_run from public.checklist_runs
  where organisation_id = p_org and status = 'completed' and run_date = p_today - 2
  order by started_at limit 1;
  if v_run is not null then
    perform set_config('request.jwt.claims',
      json_build_object('sub', p_users ->> 'gm', 'role', 'authenticated')::text, true);
    insert into public.checklist_verifications (organisation_id, run_id, note)
    values (p_org, v_run, 'Checked on my walk-round. All readings within range.')
    returning id into v_ver;
    update public.checklist_verifications
    set verified_at = least(now() - interval '1 hour', ((p_today - 2) + time '11:05') at time zone 'Europe/London')
    where id = v_ver;
  end if;

  -- Yesterday's run: its out-of-range reading opened a corrective action; show it resolved.
  select id into v_run from public.checklist_runs
  where organisation_id = p_org and status = 'completed' and run_date = p_today - 1
  order by started_at limit 1;
  for r in
    select a.id, a.source_id, x.responded_at
    from public.corrective_actions a
    join public.checklist_responses x on x.id = a.source_id or x.run_id = a.source_id
    where a.organisation_id = p_org and a.source_type = 'checklist' and a.status = 'open'
      and x.run_id = v_run and x.is_out_of_range
  loop
    update public.corrective_actions set created_at = r.responded_at where id = r.id;
    perform private.demo_resolve_action(r.id, r.source_id, 'checklist', p_users ->> 'sous2',
      r.responded_at + interval '20 minutes',
      'Door seal was not closing. Reseated it, moved stock to the walk-in and re-checked at 3°C after 30 minutes.');
  end loop;
end;
$$;
revoke all on function private.demo_countersign(uuid, jsonb, date) from public, anon, authenticated;
