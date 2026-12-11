-- Oakmere showcase demo: prep list, 86 board and refusals log (owner request, 11/12/2026).
--
-- A new step 31 gives the demo:
--   * twelve prep items for the Brasserie kitchen (Pastry, Grill, Larder and Sauces), with today's
--     all-day list part done (some done, one in progress, one not needed) and yesterday's evening
--     list left open, so the Action Centre shows "Prep list still open";
--   * three items on the 86 board: two in the Brasserie kitchen, one at the Oakmere House bar,
--     plus one brought back earlier today;
--   * eight refusals over the last fortnight at the House bar and the Brasserie, six reviewed (two
--     with notes) and two waiting for review, so they show in the Action Centre.
-- Every name and value is fictional; descriptions follow the screen's rule (no names, photos or ID
-- numbers). If the step fails it is skipped with a warning and the rebuild carries on. Nothing here
-- rebuilds the demo: the owner asks for rebuilds.

create or replace function private.demo_fnb(p_org uuid, p_users jsonb, p_brasserie uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_owner uuid := (p_users ->> 'login')::uuid;
  v_gm uuid := coalesce((p_users ->> 'gm')::uuid, v_owner);
  v_chef uuid := coalesce((p_users ->> 'chef')::uuid, v_owner);
  v_sous uuid := coalesce((p_users ->> 'sous1')::uuid, v_chef);
  v_sous2 uuid := coalesce((p_users ->> 'sous2')::uuid, v_chef);
  v_bmgr uuid := coalesce((p_users ->> 'bmgr')::uuid, v_gm);
  v_bsup uuid := coalesce((p_users ->> 'bsup')::uuid, v_gm);
  v_today date := private.org_today(p_org);
  v_house uuid;
  v_kitchen uuid;
  v_list uuid;
  v_old uuid;
  v_ref uuid;
  v_m_sous uuid;
  v_m_sous2 uuid;
  v_m_bsup uuid;
  v_m_bmgr uuid;
  p record;
begin
  select l.id into v_house from public.locations l
  where l.organisation_id = p_org and l.id <> p_brasserie order by l.created_at limit 1;
  select d.id into v_kitchen from public.departments d
  where d.organisation_id = p_org and d.location_id = p_brasserie and d.kind = 'kitchen' limit 1;
  select m.id into v_m_sous from public.memberships m where m.organisation_id = p_org and m.user_id = v_sous;
  select m.id into v_m_sous2 from public.memberships m where m.organisation_id = p_org and m.user_id = v_sous2;
  select m.id into v_m_bsup from public.memberships m where m.organisation_id = p_org and m.user_id = v_bsup;
  select m.id into v_m_bmgr from public.memberships m where m.organisation_id = p_org and m.user_id = v_bmgr;

  -- 1. Prep items (Brasserie kitchen), today's all-day list and yesterday's open evening list.
  insert into public.fnb_prep_lists (organisation_id, location_id, service_date, period, created_by, created_at)
  values (p_org, p_brasserie, v_today, 'all_day', v_chef, now() - interval '5 hours')
  returning id into v_list;
  insert into public.fnb_prep_lists (organisation_id, location_id, service_date, period, created_by, created_at)
  values (p_org, p_brasserie, v_today - 1, 'evening', v_sous, now() - interval '1 day 8 hours')
  returning id into v_old;

  for p in select * from (values
    (1, 'Vanilla crème pâtissière', 'Pastry', 'litre', 2.0, 'done', 'sous2'),
    (2, 'Sticky toffee pudding sponges', 'Pastry', 'portion', 24, 'done', 'sous2'),
    (3, 'Shortbread biscuits', 'Pastry', 'each', 40, 'doing', 'sous2'),
    (4, 'Braised short rib', 'Grill', 'portion', 16, 'done', 'sous'),
    (5, 'Marinated chicken thighs', 'Grill', 'kg', 4.0, 'to_do', 'sous'),
    (6, 'Burger patties, 6 oz', 'Grill', 'each', 30, 'to_do', null),
    (7, 'Chopped flat-leaf parsley', 'Larder', 'g', 300, 'done', null),
    (8, 'Pickled red onions', 'Larder', 'litre', 1.0, 'not_needed', null),
    (9, 'Caesar dressing', 'Larder', 'litre', 1.5, 'to_do', null),
    (10, 'House salad mix, washed', 'Larder', 'kg', 2.5, 'to_do', null),
    (11, 'Peppercorn sauce', 'Sauces', 'litre', 2.0, 'done', 'sous'),
    (12, 'Chicken stock', 'Sauces', 'litre', 10.0, 'to_do', null))
    x(n, name, section, unit, par, status, who)
  loop
    with i as (
      insert into public.fnb_prep_items (organisation_id, location_id, name, section, unit, par_quantity,
        department_id, sort, created_by, created_at)
      values (p_org, p_brasserie, p.name, p.section, p.unit, p.par, v_kitchen, p.n, v_chef, now() - interval '30 days')
      returning id
    )
    insert into public.fnb_prep_tasks (organisation_id, location_id, list_id, item_id, name, quantity, unit,
      department_id, assigned_to, status, done_by, done_at, note, sort)
    select p_org, p_brasserie, v_list, i.id, p.name, p.par, p.unit, v_kitchen,
      case p.who when 'sous' then v_m_sous when 'sous2' then v_m_sous2 end,
      p.status,
      case when p.status = 'done'
        then coalesce(case p.who when 'sous' then v_sous when 'sous2' then v_sous2 end, v_chef) end,
      case when p.status = 'done' then now() - make_interval(mins => 200 - p.n * 12) end,
      case p.n when 8 then 'Plenty left from yesterday.' when 2 then 'Two trays.' end,
      p.n
    from i;
  end loop;
  insert into public.fnb_prep_tasks (organisation_id, location_id, list_id, name, quantity, unit, department_id,
    status, done_by, done_at, sort)
  values
    (p_org, p_brasserie, v_old, 'Peppercorn sauce', 1.0, 'litre', v_kitchen, 'done', v_sous,
     now() - interval '1 day 4 hours', 1),
    (p_org, p_brasserie, v_old, 'Chicken stock', 5.0, 'litre', v_kitchen, 'to_do', null, null, 2);

  -- 2. The 86 board.
  insert into public.fnb_eighty_six (organisation_id, location_id, name, area, reason, note, marked_by, marked_at,
    back_by, back_at, expires_at)
  values
    (p_org, p_brasserie, 'Sticky toffee pudding', 'kitchen', 'ran_out', 'Last portion gone, more tomorrow.',
     v_sous2, now() - interval '50 minutes', null, null, private.fnb_next_reset(now() - interval '50 minutes')),
    (p_org, p_brasserie, 'Pan-fried sea bass', 'kitchen', 'supplier', 'Fish delivery short today.',
     v_chef, now() - interval '3 hours', null, null, private.fnb_next_reset(now() - interval '3 hours')),
    (p_org, coalesce(v_house, p_brasserie), 'Oakmere Pale Ale (draught)', 'bar', 'equipment', 'Line being cleaned.',
     v_bsup, now() - interval '90 minutes', null, null, private.fnb_next_reset(now() - interval '90 minutes')),
    (p_org, p_brasserie, 'Lemon tart', 'kitchen', 'quality', null,
     v_sous2, now() - interval '4 hours', v_sous2, now() - interval '2 hours',
     private.fnb_next_reset(now() - interval '4 hours'));

  -- 3. Refusals over the last fortnight; the two most recent are waiting for review.
  for p in select * from (values
    (13, 22, 'house', 'bar', 'alcohol', 'no_id', null::text, 'Group of three, about 18, said ID was in the car.', 'bsup', 'bmgr', true, 'Group came back later with passports and were served.'),
    (11, 21, 'house', 'bar', 'alcohol', 'intoxicated', null, 'Unsteady, slurring; offered water and a taxi number.', 'bmgr', 'bsup', true, null),
    (9, 20, 'brasserie', 'restaurant', 'alcohol', 'appeared_underage', 'other', 'Student card only, no date of birth.', 'bsup', null, true, null),
    (7, 23, 'house', 'bar', 'alcohol', 'id_not_accepted', 'driving_licence', 'Licence photo did not match; looked about 17.', 'bsup', 'bmgr', true, 'Shared with the team at the next briefing.'),
    (5, 19, 'house', 'bar', 'alcohol', 'proxy_purchase', null, 'Adult buying for two younger people waiting outside.', 'bmgr', null, true, null),
    (3, 21, 'brasserie', 'restaurant', 'alcohol', 'no_id', null, 'Table of four; one guest could not show ID.', 'bsup', null, true, null),
    (1, 22, 'house', 'bar', 'alcohol', 'appeared_underage', 'pass_card', 'PASS card looked altered; asked for another ID.', 'bsup', 'bmgr', false, null),
    (0, 20, 'house', 'bar', 'other_age_restricted', 'no_id', null, 'Asked for a lighter at the bar, about 16.', 'bmgr', null, false, null))
    x(days, hr, loc, area, product, reason, id_type, description, rec, witness, reviewed, note)
  loop
    insert into public.fnb_refusals (organisation_id, location_id, occurred_at, area, product, reason, id_type_seen,
      description, recorded_by, recorded_at, witness_id, reviewed_by, reviewed_at)
    values (p_org,
      case p.loc when 'house' then coalesce(v_house, p_brasserie) else p_brasserie end,
      least(((v_today - p.days)::timestamp + make_interval(hours => p.hr)) at time zone 'Europe/London',
            now() - interval '30 minutes'),
      p.area, p.product, p.reason, p.id_type, p.description,
      case p.rec when 'bsup' then v_bsup else v_bmgr end,
      least(((v_today - p.days)::timestamp + make_interval(hours => p.hr, mins => 10)) at time zone 'Europe/London',
            now() - interval '20 minutes'),
      case p.witness when 'bmgr' then v_m_bmgr when 'bsup' then v_m_bsup end,
      case when p.reviewed then v_gm end,
      case when p.reviewed then ((v_today - p.days + 1)::timestamp + interval '10 hours') at time zone 'Europe/London' end)
    returning id into v_ref;
    if p.note is not null then
      insert into public.fnb_refusal_notes (organisation_id, location_id, refusal_id, body, created_by, created_at)
      select r.organisation_id, r.location_id, r.id, p.note, v_gm, coalesce(r.reviewed_at, now())
      from public.fnb_refusals r where r.id = v_ref;
    end if;
  end loop;
end;
$$;

revoke all on function private.demo_fnb(uuid, jsonb, uuid) from public, anon, authenticated;

do $$
declare
  v_def text := pg_get_functiondef('private.build_showcase_demo()'::regprocedure);
  v_close text := E'  perform set_config(''request.jwt.claims'', '''', true);\n'
    || E'  update private.showcase_demo set organisation_id = v_org, built_at = now();\n';
begin
  if position('demo F&B step skipped' in v_def) > 0 then
    return;
  end if;
  if position(v_close in v_def) = 0 then
    raise exception 'demo builder: expected text not found';
  end if;
  v_def := replace(v_def, v_close,
    E'  -- 31. Prep list, 86 board and refusals log (11/12/2026).\n'
    || E'  begin\n'
    || E'    perform private.demo_fnb(v_org, v_users, v_b);\n'
    || E'  exception when others then\n'
    || E'    raise warning ''demo F&B step skipped: %'', sqlerrm;\n'
    || E'  end;\n\n'
    || v_close);
  execute v_def;
end;
$$;
