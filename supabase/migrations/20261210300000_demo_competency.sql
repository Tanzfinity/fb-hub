-- Oakmere showcase demo: competency and qualifications (step 25 of the builder, 10/12/2026).
--
-- private.demo_competency(p_org, p_a, p_b, p_users, p_today) fills the competency compliance
-- tables (20261209300000–300400) for the showcase demo, acting as the demo login (Owner):
--  * seven qualification types a UK hotel and brasserie would recognise (food hygiene levels 2
--    and 3, allergen awareness, personal licence, first aid at work, fire marshal, manual
--    handling). The descriptions are the demo business's own refresh policy, not legal advice;
--  * which roles and departments require them (kitchens and restaurants: food hygiene; everyone
--    who prepares or serves food and drink: allergen awareness; duty managers and supervisors:
--    fire marshal; housekeeping and maintenance: manual handling; and so on);
--  * the certificates the builder already adds (step 4) are linked to their types, and new
--    certificates are added for the demo staff: most valid, a few expiring within 30 days, two
--    expired (the duty manager's and front office manager's first aid, from step 4) and two
--    missing (the newest food-and-drink starter's allergen awareness, the agency room
--    attendant's manual handling), so the compliance page and the Action Centre show each case.
-- All dates are relative to the build date. Only fictional demo staff are used.
--
-- The builder's call is wrapped in its own block: if the step fails, it is skipped with a warning
-- ("demo competency step skipped: ...") and the rest of the rebuild carries on. Nothing here
-- rebuilds the demo: the owner asks for rebuilds.

create or replace function private.demo_competency(
  p_org uuid, p_a uuid, p_b uuid, p_users jsonb, p_today date
) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_login text := p_users ->> 'login';
  v_role jsonb;
  v_type jsonb := '{}';
  v_ak uuid; v_ar uuid; v_ab uuid; v_ah uuid; v_af uuid; v_am uuid; v_bk uuid; v_bf uuid;
  d record;
  v_id uuid;
begin
  if v_login is null then
    return;
  end if;
  perform set_config('request.jwt.claims', json_build_object('sub', v_login, 'role', 'authenticated')::text, true);

  select jsonb_object_agg(key, id) into v_role from public.roles where organisation_id = p_org;
  select id into v_ak from public.departments where organisation_id = p_org and location_id = p_a and kind = 'kitchen';
  select id into v_ar from public.departments where organisation_id = p_org and location_id = p_a and kind = 'foh';
  select id into v_ab from public.departments where organisation_id = p_org and location_id = p_a and kind = 'bar';
  select id into v_ah from public.departments where organisation_id = p_org and location_id = p_a and kind = 'housekeeping';
  select id into v_af from public.departments where organisation_id = p_org and location_id = p_a and kind = 'reception';
  select id into v_am from public.departments where organisation_id = p_org and location_id = p_a and kind = 'maintenance';
  select id into v_bk from public.departments where organisation_id = p_org and location_id = p_b and kind = 'kitchen';
  select id into v_bf from public.departments where organisation_id = p_org and location_id = p_b and kind = 'foh';

  -- 1. Qualification types (names match the certificates step 4 adds, so those count).
  for d in select * from (values
      ('l2', 'Level 2 Food Safety and Hygiene',
       'Food hygiene for everyone who handles food. Our policy: refresh every three years.'),
      ('l3', 'Level 3 Food Safety and Hygiene',
       'Supervising food safety, for the people who run a kitchen. Our policy: refresh every three years.'),
      ('allergen', 'Allergen Awareness',
       'The 14 allergens, cross-contact and answering guests'' questions. Our policy: refresh every year.'),
      ('licence', 'Personal Licence (alcohol)',
       'Personal licence to sell alcohol, held by the general manager and the bar manager.'),
      ('first_aid', 'Emergency First Aid at Work',
       'One-day first aid at work course, so a trained first aider is on every shift. Valid for three years.'),
      ('fire', 'Fire Marshal',
       'Leading an evacuation and checking the floors. Our policy: refresh every three years.'),
      ('handling', 'Manual Handling',
       'Safe lifting, pushing and carrying (linen, trolleys, equipment). Our policy: refresh every three years.')
    ) x(code, name, descr)
  loop
    insert into public.qualification_types (organisation_id, name, description)
    values (p_org, d.name, d.descr)
    returning id into v_id;
    v_type := v_type || jsonb_build_object(d.code, v_id);
  end loop;

  -- 2. Who needs them (role and/or department; empty means any).
  insert into public.qualification_requirements (organisation_id, qualification_type_id, role_id, department_id)
  select p_org, (v_type ->> x.code)::uuid, (v_role ->> x.role_key)::uuid, x.dept
  from (values
      ('l2', null, v_ak), ('l2', null, v_ar), ('l2', null, v_bk), ('l2', null, v_bf),
      ('l3', 'head_chef', null), ('l3', 'department_manager', v_bk),
      ('allergen', null, v_ak), ('allergen', null, v_ar), ('allergen', null, v_ab),
      ('allergen', null, v_bk), ('allergen', null, v_bf),
      ('licence', 'general_manager', null), ('licence', 'department_manager', v_ab),
      ('first_aid', 'duty_manager', null), ('first_aid', 'department_manager', v_af),
      ('fire', 'duty_manager', null), ('fire', 'supervisor', null),
      ('handling', null, v_ah), ('handling', null, v_am)
    ) x(code, role_key, dept)
  where x.dept is not null or x.role_key is not null;

  -- 3. Link the certificates step 4 added to their types.
  update public.certificates c
  set qualification_type_id = t.id
  from public.qualification_types t
  where c.organisation_id = p_org and t.organisation_id = p_org and c.qualification_type_id is null
    and regexp_replace(lower(btrim(c.name)), '\s+', ' ', 'g') = regexp_replace(lower(btrim(t.name)), '\s+', ' ', 'g');

  -- 4. New certificates. The demo's active people with their primary department, in a stable
  --    order (their reserved .test addresses are numbered), so every rebuild gives the same mix.
  if to_regclass('pg_temp.demo_comp_people') is not null then
    drop table pg_temp.demo_comp_people;
  end if;
  create temporary table demo_comp_people on commit drop as
  select m.id as membership_id, m.user_id, r.key as role_key, ea.department_id,
         sp.employment_type, sp.start_date,
         row_number() over (order by u.email, m.id) as n
  from public.memberships m
  join public.roles r on r.id = m.role_id
  join auth.users u on u.id = m.user_id
  left join public.employee_assignments ea on ea.membership_id = m.id and ea.is_primary
  left join public.staff_profiles sp on sp.membership_id = m.id
  where m.organisation_id = p_org and m.status = 'active' and m.user_id <> v_login::uuid;

  -- Allergen awareness (yearly): most valid, every eleventh person expiring within 30 days, and
  -- the newest starter has not done it yet.
  insert into public.certificates (organisation_id, membership_id, name, issuer, issued_on, expires_on,
                                   qualification_type_id)
  select p_org, x.membership_id, 'Allergen Awareness', 'Online training provider',
         x.issued, x.issued + 365, (v_type ->> 'allergen')::uuid
  from (
    select pp.membership_id,
           case when pp.k % 11 = 0 then p_today - 365 + 4 + (pp.k % 20)::int
                else p_today - (20 + (pp.k * 29) % 290)::int end as issued
    from (select dp.*, row_number() over (order by dp.n) as k,
                 rank() over (order by dp.start_date desc nulls last, dp.n desc) as newest
          from demo_comp_people dp
          where dp.department_id in (v_ak, v_ar, v_ab, v_bk, v_bf)) pp
    where pp.newest > 1
  ) x;

  -- Fire marshal (three years) for duty managers and supervisors; the housekeeping supervisor's
  -- runs out in 20 days.
  insert into public.certificates (organisation_id, membership_id, name, issuer, issued_on, expires_on,
                                   qualification_type_id)
  select p_org, dp.membership_id, 'Fire Marshal', 'Fire safety training provider',
         case when dp.user_id = (p_users ->> 'hks')::uuid then p_today - 1095 + 20
              else p_today - (90 + (dp.n * 67) % 700)::int end,
         case when dp.user_id = (p_users ->> 'hks')::uuid then p_today + 20
              else p_today - (90 + (dp.n * 67) % 700)::int + 1095 end,
         (v_type ->> 'fire')::uuid
  from demo_comp_people dp
  where dp.role_key in ('duty_manager', 'supervisor');

  -- Manual handling (three years) for housekeeping and maintenance; the agency room attendant
  -- has no record here.
  insert into public.certificates (organisation_id, membership_id, name, issuer, issued_on, expires_on,
                                   qualification_type_id)
  select p_org, dp.membership_id, 'Manual Handling', 'Training provider',
         p_today - (45 + (dp.n * 41) % 900)::int, p_today - (45 + (dp.n * 41) % 900)::int + 1095,
         (v_type ->> 'handling')::uuid
  from demo_comp_people dp
  where dp.department_id in (v_ah, v_am) and dp.employment_type is distinct from 'agency';

  -- First aid: the second duty manager is in date (the first duty manager's and the front office
  -- manager's certificates from step 4 have expired).
  insert into public.certificates (organisation_id, membership_id, name, issuer, issued_on, expires_on,
                                   qualification_type_id)
  select p_org, dp.membership_id, 'Emergency First Aid at Work', 'Training provider',
         p_today - 400, p_today - 400 + 1095, (v_type ->> 'first_aid')::uuid
  from demo_comp_people dp
  where dp.user_id = (p_users ->> 'dm2')::uuid;
end;
$$;
revoke all on function private.demo_competency(uuid, uuid, uuid, jsonb, date) from public, anon, authenticated;

-- Step 25 of the builder, after the PMS step (24) and before the builder signs out.
do $$
declare
  v_def text := pg_get_functiondef('private.build_showcase_demo()'::regprocedure);
  v_old text := E'  perform set_config(''request.jwt.claims'', '''', true);\n'
    || E'  update private.showcase_demo set organisation_id = v_org, built_at = now();\n';
  v_new text := E'  -- 25. Competency and qualifications (10/12/2026). If it fails, the step is skipped with a\n'
    || E'  -- warning and the rest of the rebuild carries on.\n'
    || E'  begin\n'
    || E'    perform private.demo_competency(v_org, v_a, v_b, v_users, v_today);\n'
    || E'  exception when others then\n'
    || E'    raise warning ''demo competency step skipped: %'', sqlerrm;\n'
    || E'  end;\n\n'
    || v_old;
begin
  if position('demo competency step skipped' in v_def) > 0 then
    return;
  end if;
  if position(v_old in v_def) = 0 then
    raise exception 'demo builder: the closing sign-out was not found';
  end if;
  execute replace(v_def, v_old, v_new);
end;
$$;
