-- Showcase demo: four weeks of checklist history, so Reports show checklist
-- completion over time and against the previous period (owner request 04/12/2026).
-- Fictional data only. Each daily checklist is completed by the person who set it
-- up, with every answer within its limits; a few are done late and a few are
-- missed, with fewer misses in the last fortnight. Records go through the normal
-- triggers: answers are entered, moved back to their day, then the checklist is
-- completed (its completion time is the latest answer's time).

create or replace function private.demo_checklist_history(
  p_org uuid, p_a uuid, p_b uuid, p_users jsonb, p_today date
) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tz text;
  t record;
  v_item record;
  v_day date;
  v_h int;
  v_late boolean;
  v_run uuid;
  v_done timestamptz;
begin
  select coalesce(timezone, 'Europe/London') into v_tz from public.organisations where id = p_org;
  -- The properties and their checklists have been in use for four weeks (reports only
  -- count days after a property and a checklist existed).
  update public.locations
  set created_at = least(created_at, ((p_today - 28)::timestamp + interval '9 hours') at time zone v_tz)
  where organisation_id = p_org;
  update public.checklist_templates
  set created_at = least(created_at, ((p_today - 28)::timestamp + interval '9 hours') at time zone v_tz)
  where organisation_id = p_org;

  for t in
    select ct.id, ct.location_id, ct.current_version_id as version_id, ct.created_by,
           coalesce(ct.due_time, time '12:00') as due_time, ct.weekdays
    from public.checklist_templates ct
    where ct.organisation_id = p_org and ct.current_version_id is not null
      and ct.frequency = 'daily' and ct.archived_at is null and ct.location_id is not null
  loop
    perform set_config('request.jwt.claims',
      json_build_object('sub', t.created_by, 'role', 'authenticated')::text, true);
    for v_day in select g::date from generate_series(p_today - 27, p_today - 1, interval '1 day') g loop
      continue when not (extract(isodow from v_day)::smallint = any (t.weekdays));
      continue when exists (
        select 1 from public.checklist_runs r
        where r.template_id = t.id and r.location_id = t.location_id and r.run_date = v_day and r.is_scheduled);
      v_h := abs(hashtext(t.id::text || v_day::text)) % 100;
      -- Missed: 9% in the older fortnight, 4% in the last one. Late: 8%, then 5%.
      continue when v_h < case when v_day < p_today - 13 then 9 else 4 end;
      v_late := v_h >= 100 - case when v_day < p_today - 13 then 8 else 5 end;
      v_done := ((v_day + t.due_time)::timestamp at time zone v_tz)
                + case when v_late then interval '50 minutes' else interval '-15 minutes' end;

      insert into public.checklist_runs (organisation_id, location_id, template_id, version_id, run_date)
      values (p_org, t.location_id, t.id, t.version_id, v_day)
      returning id into v_run;
      for v_item in
        select i.id, i.kind, i.position, i.label, i.min_value, i.max_value
        from public.checklist_items i where i.version_id = t.version_id order by i.position
      loop
        insert into public.checklist_responses (client_id, organisation_id, run_id, item_id, value_bool, value_number, value_text)
        values (gen_random_uuid(), p_org, v_run, v_item.id,
                case when v_item.kind = 'check' then true end,
                case when v_item.kind in ('temperature', 'number') then
                  case when v_item.min_value is not null and v_item.max_value is not null
                         then round((v_item.min_value + v_item.max_value) / 2 + (v_h % 3 - 1) * 0.5, 1)
                       when v_item.min_value is not null then v_item.min_value + 8 + v_h % 5
                       when v_item.max_value is not null then v_item.max_value - 3
                       else 0 end end,
                case when v_item.kind = 'text' then
                  case when v_item.label ilike 'room number%' then (101 + v_h % 40)::text
                       when v_item.label ilike 'rooms occupied%' then (38 + v_h % 25)::text
                       else 'All fine.' end end);
      end loop;
      -- Move the answers back to their day, then complete the checklist.
      update public.checklist_responses x
      set responded_at = v_done - make_interval(mins => 10 - least(o.n, 10))
      from (select r.id, row_number() over (order by r.received_at, r.id)::int as n
            from public.checklist_responses r where r.run_id = v_run) o
      where x.id = o.id;
      update public.checklist_runs set started_at = v_done - interval '15 minutes' where id = v_run;
      update public.checklist_runs set status = 'completed' where id = v_run;
    end loop;
  end loop;
end;
$$;

revoke all on function private.demo_checklist_history(uuid, uuid, uuid, jsonb, date)
  from public, anon, authenticated;

do $$
declare
  v_def text := pg_get_functiondef('private.build_showcase_demo()'::regprocedure);
begin
  if position('private.demo_checklist_history' in v_def) > 0 then
    return;
  end if;
  if position('perform private.demo_phase6(v_org, v_a, v_b, v_users, v_today);' in v_def) = 0 then
    raise exception 'build_showcase_demo() has changed; patch it by hand';
  end if;
  -- Before step 16, which sets the business's start date from the earliest record.
  execute replace(v_def,
    'perform private.demo_phase6(v_org, v_a, v_b, v_users, v_today);',
    'perform private.demo_checklist_history(v_org, v_a, v_b, v_users, v_today);
  perform private.demo_phase6(v_org, v_a, v_b, v_users, v_today);');
end;
$$;
