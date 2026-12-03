-- Showcase demo builder, after Phase 5c approval: countersigned checklists.
-- Yesterday's kitchen checks get one fridge reading outside the range (its
-- corrective action already resolved) and are left for a manager to countersign,
-- so the Action Centre shows "Checklist to countersign". The run before is
-- already countersigned by the General Manager. The demo itself is not rebuilt.

create or replace function private.demo_countersign(p_org uuid, p_users jsonb, p_today date)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_run uuid;
  v_ver uuid;
  ca public.corrective_actions;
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
  for ca in
    select a.* from public.corrective_actions a
    where a.organisation_id = p_org and a.source_type = 'checklist' and a.status = 'open'
      and a.created_at < (p_today at time zone 'Europe/London')
  loop
    perform private.demo_resolve_action(ca.id, ca.source_id, 'checklist', p_users ->> 'sous2',
      ca.created_at + interval '20 minutes',
      'Door seal was not closing. Reseated it, moved stock to the walk-in and re-checked at 3°C after 30 minutes.');
  end loop;
end;
$$;
revoke all on function private.demo_countersign(uuid, jsonb, date) from public, anon, authenticated;

do $$
declare
  v_def text := pg_get_functiondef('private.build_showcase_demo()'::regprocedure);
  v_new text;
begin
  if position('private.demo_countersign' in v_def) > 0 then
    return;
  end if;
  if position('case when v_item.label like ''%freezer%'' then -20 when v_n = 0 and v_item.position = 1 then 7.5 else 3 end end' in v_def) = 0
     or position('perform private.demo_food_safety(v_org, v_a, v_b, v_users, v_dept, v_login, v_today);' in v_def) = 0 then
    raise exception 'build_showcase_demo() has changed; patch it by hand';
  end if;
  v_new := replace(v_def,
    'case when v_item.label like ''%freezer%'' then -20 when v_n = 0 and v_item.position = 1 then 7.5 else 3 end end',
    'case when v_item.label like ''%freezer%'' then -20 when v_n = 0 and v_item.position = 1 then 7.5 when v_n = 1 and v_item.position = 1 then 6.8 else 3 end end');
  v_new := replace(v_new,
    'perform private.demo_food_safety(v_org, v_a, v_b, v_users, v_dept, v_login, v_today);',
    'perform private.demo_food_safety(v_org, v_a, v_b, v_users, v_dept, v_login, v_today);

  -- 13. Countersigned checklists (Phase 5c).
  perform private.demo_countersign(v_org, v_users, v_today);');
  execute v_new;
end;
$$;
