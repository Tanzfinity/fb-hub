-- F&B Hub · Showcase demo business (owner request 03/12/2026).
--
-- A permanent, shared demo workspace for prospective customers: a hotel with a
-- restaurant and a second brasserie site, 70 people (the demo login, a general
-- manager, duty managers, a manager for each department, supervisors and
-- staff), rotas, timesheets, leave, checklists, tasks, procedures, handovers,
-- issues, briefings and allergen-approved dishes. All of it is sample data
-- about fictional people. Visitors sign in with one shared demo login and can
-- change anything; the platform rebuilds it with private.build_showcase_demo().
--
--  * The workspace is is_demo = true with no expiry, so the app shows the
--    "Demo account" banner on every page and the 24-hour demo clean-up never
--    removes it. Invitations stay blocked in demo workspaces.
--  * The demo login is the Owner. Only in this workspace, the Owner role also
--    holds allergens.manage and allergens.approve so visitors can try the Head
--    Chef's work; the real Head Chef rule is unchanged everywhere else.
--  * The 69 other people are auth users with no password and a reserved
--    .test address: nobody can sign in as them.
--  * HR & Pay is left off: it needs two-step sign-in, which a shared login
--    must not have.
--  * The demo login (email and password) is created once from the SQL console
--    and registered in private.showcase_demo; its password is never stored in
--    the repository.

create table private.showcase_demo (
  singleton boolean primary key default true check (singleton),
  login_user_id uuid not null references auth.users (id) on delete cascade,
  organisation_id uuid,
  built_at timestamptz
);
revoke all on table private.showcase_demo from public, anon, authenticated;

-- The 14 allergens as the jsonb allergen_save_ingredient() expects.
-- p_contains: {"gluten": ["wheat"], "milk": []}; p_may: {"sesame": "reason"}.
create or replace function private.demo_allergen_items(p_contains jsonb, p_may jsonb default '{}')
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_agg(jsonb_build_object(
    'key', a.key,
    'status', case when p_contains ? a.key then 'contains' when p_may ? a.key then 'may_contain' else 'not_present' end,
    'kinds', case when p_contains ? a.key then p_contains -> a.key else '[]'::jsonb end,
    'note', case when p_may ? a.key then p_may ->> a.key end))
  from public.allergens a;
$$;
revoke all on function private.demo_allergen_items(jsonb, jsonb) from public, anon, authenticated;

create or replace function private.build_showcase_demo()
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  c_slug constant text := 'oakmere-demo';
  c_domain constant text := '@team.oakmere-demo.test';
  v_login uuid;
  v_old uuid;
  v_org uuid;
  v_today date;
  v_monday date;
  v_a uuid; v_b uuid;                       -- locations
  d record;
  v_dept jsonb := '{}';                     -- code -> department id
  v_loc jsonb := '{}';                      -- code -> location id
  v_role jsonb := '{}';                     -- role key -> role id
  v_people jsonb;
  p record;
  v_i int := 0;
  v_user uuid;
  v_mem uuid;
  v_first text[] := array['Amelia','Oliver','Priya','Jack','Sophie','Mohammed','Grace','Harry','Chloe','Daniel',
    'Isla','Kwame','Emily','Thomas','Aisha','Liam','Hannah','Ryan','Zara','George','Megan','Callum','Leah','Ben',
    'Fatima','Joshua','Ellie','Samuel','Niamh','Arjun','Lucy','Ethan','Maya','Owen','Freya','Lewis','Ruby',
    'Adam','Katie','Tomasz','Jessica','Nathan','Olivia','Dylan','Holly','Reece','Abigail','Kieran','Laura',
    'Marcus','Bethany','Ewan','Charlotte','Jamal','Rosie','Connor','Anna','Matthew','Imogen','Rhys','Lily',
    'Sean','Eleanor','Patrick','Molly','Kofi','Alice','Jordan','Erin'];
  v_last text[] := array['Hughes','Patel','Wright','Evans','Clarke','Khan','Murphy','Roberts','Walker','Thompson',
    'Ahmed','Campbell','Davies','Robinson','Singh','Mensah','Turner','Kowalski','Edwards','Bennett','Lewis',
    'Morgan','Phillips','Hall','Okafor','Green','Baker','Watson','Fraser','Collins','Cooper','Ali','Price',
    'Reid','Ward','Shaw','Begum','Fletcher','Brennan','Nowak'];
  v_mems jsonb := '{}';                     -- code -> membership id (managers and named staff)
  v_users jsonb := '{}';                    -- code -> user id
  v_day date;
  v_s timestamptz; v_e timestamptz;
  v_start time; v_end time; v_break int;
  v_shift uuid;
  v_n int;
  v_tpl uuid; v_ver uuid; v_run uuid; v_item record;
  v_doc uuid; v_sop uuid; v_h uuid;
  v_sup jsonb := '{}'; v_ing jsonb := '{}'; v_rec jsonb := '{}';
  v_id uuid;
  v_leave_annual uuid; v_leave_absence uuid;
  v_skill uuid;
  v_chef uuid;
  v_text text;
begin
  select login_user_id, organisation_id into v_login, v_old from private.showcase_demo;
  if v_login is null then
    raise exception 'Register the demo login in private.showcase_demo first.';
  end if;

  -- 1. Remove the previous build, its sample people, and anything a visitor
  --    added to the shared login (two-step factors, other workspaces).
  perform set_config('request.jwt.claims', '', true);
  delete from public.organisations where id = v_old or slug = c_slug;
  delete from public.audit_logs where organisation_id = v_old;
  delete from auth.users where email like '%' || c_domain;
  delete from auth.mfa_factors where user_id = v_login;
  delete from public.organisations o
  where exists (select 1 from public.memberships m where m.organisation_id = o.id and m.user_id = v_login);

  -- 2. The workspace, its system roles and the owner (inserted without a
  --    signed-in user, as platform maintenance, then marked as the demo).
  insert into public.organisations (name, slug, business_types, dashboard_widgets, created_by)
  values ('Oakmere House Hotel & Brasserie', c_slug, '{hotel,restaurant}',
          array['action_centre','todays_checks','allergen_changes','handovers','departments','location_comparison'],
          v_login)
  returning id into v_org;
  update public.organisations set is_demo = true, demo_expires_at = null, onboarding_completed_at = now()
  where id = v_org;
  v_today := private.org_today(v_org);
  v_monday := v_today - (extract(isodow from v_today)::int - 1);

  insert into public.roles (organisation_id, key, name, description, is_system)
  select v_org, rt.key, rt.name, rt.description, true from public.role_templates rt;
  insert into public.role_permissions (organisation_id, role_id, permission_key)
  select v_org, r.id, rtp.permission_key
  from public.role_template_permissions rtp
  join public.roles r on r.organisation_id = v_org and r.key = rtp.role_key;
  -- Demo only: the shared login can also do the Head Chef's allergen work.
  insert into public.role_permissions (organisation_id, role_id, permission_key)
  select v_org, r.id, k from public.roles r, unnest(array['allergens.manage', 'allergens.approve']) k
  where r.organisation_id = v_org and r.key = 'owner'
  on conflict do nothing;
  select jsonb_object_agg(key, id) into v_role from public.roles where organisation_id = v_org;

  update public.profiles set full_name = 'Alex Taylor' where id = v_login and full_name is null;
  insert into public.memberships (organisation_id, user_id, role_id) values (v_org, v_login, (v_role ->> 'owner')::uuid)
  returning id into v_mem;
  v_mems := v_mems || jsonb_build_object('login', v_mem);
  v_users := v_users || jsonb_build_object('login', v_login);

  insert into public.organisation_modules (organisation_id, module_key)
  select v_org, key from public.modules where status = 'available' and key <> 'hr_pay'
  on conflict do nothing;

  -- 3. Two properties and their departments.
  insert into public.locations (organisation_id, name, town, timezone, created_by, created_at)
  values (v_org, 'Oakmere House', 'Oakmere', 'Europe/London', v_login, now()) returning id into v_a;
  insert into public.locations (organisation_id, name, town, timezone, created_by, created_at)
  values (v_org, 'Oakmere Brasserie', 'Oakmere', 'Europe/London', v_login, now() + interval '1 second')
  returning id into v_b;
  v_loc := jsonb_build_object('A', v_a, 'B', v_b);
  for d in select * from (values
      ('AK', 'A', 'Kitchen', 'kitchen', 'red'), ('AR', 'A', 'Restaurant', 'foh', 'blue'),
      ('AB', 'A', 'Bar', 'bar', 'violet'), ('AH', 'A', 'Housekeeping', 'housekeeping', 'teal'),
      ('AF', 'A', 'Reception', 'reception', 'amber'), ('AM', 'A', 'Maintenance', 'maintenance', 'slate'),
      ('BK', 'B', 'Kitchen', 'kitchen', 'orange'), ('BF', 'B', 'Front of house', 'foh', 'green')) x(code, site, name, kind, colour)
  loop
    insert into public.departments (organisation_id, location_id, name, kind, colour)
    values (v_org, (v_loc ->> d.site)::uuid, d.name, d.kind, d.colour) returning id into v_id;
    v_dept := v_dept || jsonb_build_object(d.code, v_id);
  end loop;
  insert into public.employee_assignments (organisation_id, membership_id, location_id, job_title, is_primary)
  values (v_org, (v_mems ->> 'login')::uuid, v_a, 'Operations Director', true);
  insert into public.staff_profiles (membership_id, organisation_id, job_title, employment_type, start_date)
  values ((v_mems ->> 'login')::uuid, v_org, 'Operations Director', 'full_time', v_today - 1460);

  -- 4. The other 69 people. code: a name used below for specific people.
  --    pattern: the shift times this person usually works.
  v_people := '[
    {"code":"gm","dept":null,"site":"A","role":"general_manager","title":"General Manager","type":"full_time","pattern":"office"},
    {"code":"dm1","dept":null,"site":"A","role":"duty_manager","title":"Duty Manager","type":"full_time","pattern":"duty_am"},
    {"code":"dm2","dept":null,"site":"A","role":"duty_manager","title":"Duty Manager","type":"full_time","pattern":"duty_pm"},
    {"code":"chef","dept":"AK","role":"head_chef","title":"Head Chef","type":"full_time","pattern":"kitchen_am"},
    {"code":"sous1","dept":"AK","role":"supervisor","title":"Sous Chef","type":"full_time","pattern":"kitchen_pm"},
    {"code":"sous2","dept":"AK","role":"supervisor","title":"Sous Chef","type":"full_time","pattern":"kitchen_am"},
    {"dept":"AK","role":"team_member","title":"Chef de Partie","type":"full_time","pattern":"kitchen_pm"},
    {"dept":"AK","role":"team_member","title":"Chef de Partie","type":"full_time","pattern":"kitchen_am"},
    {"dept":"AK","role":"team_member","title":"Chef de Partie","type":"full_time","pattern":"kitchen_pm"},
    {"dept":"AK","role":"team_member","title":"Commis Chef","type":"full_time","pattern":"kitchen_am"},
    {"dept":"AK","role":"team_member","title":"Commis Chef","type":"apprentice","pattern":"kitchen_pm"},
    {"dept":"AK","role":"team_member","title":"Commis Chef","type":"part_time","pattern":"kitchen_am"},
    {"dept":"AK","role":"team_member","title":"Commis Chef","type":"part_time","pattern":"kitchen_pm"},
    {"dept":"AK","role":"team_member","title":"Kitchen Porter","type":"full_time","pattern":"kitchen_am"},
    {"dept":"AK","role":"team_member","title":"Kitchen Porter","type":"part_time","pattern":"kitchen_pm"},
    {"dept":"AK","role":"team_member","title":"Kitchen Porter","type":"casual","pattern":"kitchen_pm"},
    {"code":"rm","dept":"AR","role":"department_manager","title":"Restaurant Manager","type":"full_time","pattern":"foh_pm"},
    {"code":"arm","dept":"AR","role":"supervisor","title":"Assistant Restaurant Manager","type":"full_time","pattern":"foh_am"},
    {"code":"server1","dept":"AR","role":"team_member","title":"Server","type":"full_time","pattern":"foh_am"},
    {"dept":"AR","role":"team_member","title":"Server","type":"full_time","pattern":"foh_pm"},
    {"dept":"AR","role":"team_member","title":"Server","type":"part_time","pattern":"foh_am"},
    {"dept":"AR","role":"team_member","title":"Server","type":"part_time","pattern":"foh_pm"},
    {"dept":"AR","role":"team_member","title":"Server","type":"casual","pattern":"foh_pm"},
    {"dept":"AR","role":"team_member","title":"Server","type":"casual","pattern":"foh_am"},
    {"dept":"AR","role":"team_member","title":"Server","type":"part_time","pattern":"foh_pm"},
    {"dept":"AR","role":"team_member","title":"Host","type":"part_time","pattern":"foh_pm"},
    {"dept":"AR","role":"team_member","title":"Host","type":"casual","pattern":"foh_am"},
    {"code":"bm","dept":"AB","role":"department_manager","title":"Bar Manager","type":"full_time","pattern":"bar_late"},
    {"code":"hb","dept":"AB","role":"supervisor","title":"Head Bartender","type":"full_time","pattern":"bar_day"},
    {"code":"bartender1","dept":"AB","role":"team_member","title":"Bartender","type":"full_time","pattern":"bar_late"},
    {"dept":"AB","role":"team_member","title":"Bartender","type":"full_time","pattern":"bar_day"},
    {"dept":"AB","role":"team_member","title":"Bartender","type":"part_time","pattern":"bar_late"},
    {"dept":"AB","role":"team_member","title":"Bartender","type":"part_time","pattern":"bar_day"},
    {"dept":"AB","role":"team_member","title":"Bartender","type":"casual","pattern":"bar_late"},
    {"dept":"AB","role":"team_member","title":"Barback","type":"casual","pattern":"bar_late"},
    {"code":"hk","dept":"AH","role":"department_manager","title":"Head Housekeeper","type":"full_time","pattern":"hk"},
    {"code":"hks","dept":"AH","role":"supervisor","title":"Housekeeping Supervisor","type":"full_time","pattern":"hk"},
    {"code":"ra1","dept":"AH","role":"team_member","title":"Room Attendant","type":"full_time","pattern":"hk"},
    {"dept":"AH","role":"team_member","title":"Room Attendant","type":"full_time","pattern":"hk"},
    {"dept":"AH","role":"team_member","title":"Room Attendant","type":"full_time","pattern":"hk"},
    {"dept":"AH","role":"team_member","title":"Room Attendant","type":"part_time","pattern":"hk"},
    {"dept":"AH","role":"team_member","title":"Room Attendant","type":"part_time","pattern":"hk"},
    {"dept":"AH","role":"team_member","title":"Room Attendant","type":"part_time","pattern":"hk"},
    {"dept":"AH","role":"team_member","title":"Room Attendant","type":"casual","pattern":"hk"},
    {"dept":"AH","role":"team_member","title":"Room Attendant","type":"agency","pattern":"hk"},
    {"dept":"AH","role":"team_member","title":"Laundry Attendant","type":"part_time","pattern":"hk"},
    {"code":"fom","dept":"AF","role":"department_manager","title":"Front Office Manager","type":"full_time","pattern":"rec_am"},
    {"code":"rec1","dept":"AF","role":"team_member","title":"Receptionist","type":"full_time","pattern":"rec_am"},
    {"dept":"AF","role":"team_member","title":"Receptionist","type":"full_time","pattern":"rec_pm"},
    {"dept":"AF","role":"team_member","title":"Receptionist","type":"part_time","pattern":"rec_pm"},
    {"dept":"AF","role":"team_member","title":"Receptionist","type":"part_time","pattern":"rec_am"},
    {"dept":"AF","role":"team_member","title":"Night Porter","type":"full_time","pattern":"night"},
    {"dept":"AF","role":"team_member","title":"Night Porter","type":"part_time","pattern":"night"},
    {"code":"mm","dept":"AM","role":"department_manager","title":"Maintenance Manager","type":"full_time","pattern":"maint"},
    {"code":"tech1","dept":"AM","role":"team_member","title":"Maintenance Technician","type":"full_time","pattern":"maint"},
    {"dept":"AM","role":"team_member","title":"Maintenance Technician","type":"part_time","pattern":"maint"},
    {"code":"km","dept":"BK","role":"department_manager","title":"Kitchen Manager","type":"full_time","pattern":"bk_am"},
    {"dept":"BK","role":"team_member","title":"Chef de Partie","type":"full_time","pattern":"bk_pm"},
    {"dept":"BK","role":"team_member","title":"Commis Chef","type":"full_time","pattern":"bk_am"},
    {"dept":"BK","role":"team_member","title":"Commis Chef","type":"part_time","pattern":"bk_pm"},
    {"dept":"BK","role":"team_member","title":"Kitchen Porter","type":"part_time","pattern":"bk_pm"},
    {"dept":"BK","role":"team_member","title":"Kitchen Porter","type":"casual","pattern":"bk_am"},
    {"code":"bmgr","dept":"BF","role":"department_manager","title":"Brasserie Manager","type":"full_time","pattern":"bf_pm"},
    {"code":"bsup","dept":"BF","role":"supervisor","title":"Supervisor","type":"full_time","pattern":"bf_am"},
    {"dept":"BF","role":"team_member","title":"Server","type":"full_time","pattern":"bf_am"},
    {"dept":"BF","role":"team_member","title":"Server","type":"part_time","pattern":"bf_pm"},
    {"dept":"BF","role":"team_member","title":"Server","type":"part_time","pattern":"bf_am"},
    {"dept":"BF","role":"team_member","title":"Barista","type":"part_time","pattern":"bf_am"},
    {"dept":"BF","role":"team_member","title":"Server","type":"casual","pattern":"bf_pm"}
  ]';

  create temporary table demo_people (
    n int, code text, user_id uuid, membership_id uuid, location_id uuid, department_id uuid,
    title text, emp_type text, pattern text, full_name text
  ) on commit drop;

  for p in select * from jsonb_to_recordset(v_people)
    as x(code text, dept text, site text, role text, title text, type text, pattern text)
  loop
    v_i := v_i + 1;
    v_user := gen_random_uuid();
    insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, raw_app_meta_data,
                            raw_user_meta_data, created_at, updated_at)
    values (v_user, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
            'person' || lpad(v_i::text, 2, '0') || c_domain, now(), '{"provider":"email","providers":["email"]}',
            jsonb_build_object('full_name', v_first[v_i] || ' ' || v_last[1 + ((v_i * 7) % array_length(v_last, 1))]),
            now(), now());
    insert into public.memberships (organisation_id, user_id, role_id)
    values (v_org, v_user, (v_role ->> p.role)::uuid) returning id into v_mem;
    insert into demo_people values (
      v_i, p.code, v_user, v_mem,
      coalesce((v_loc ->> p.site)::uuid,
               (select location_id from public.departments where id = (v_dept ->> p.dept)::uuid)),
      (v_dept ->> p.dept)::uuid, p.title, p.type, p.pattern,
      v_first[v_i] || ' ' || v_last[1 + ((v_i * 7) % array_length(v_last, 1))]);
    if p.code is not null then
      v_mems := v_mems || jsonb_build_object(p.code, v_mem);
      v_users := v_users || jsonb_build_object(p.code, v_user);
    end if;
  end loop;

  insert into public.employee_assignments (organisation_id, membership_id, location_id, department_id, job_title, is_primary)
  select v_org, membership_id, location_id, department_id, title, true from demo_people;
  -- The general manager covers the brasserie too.
  insert into public.employee_assignments (organisation_id, membership_id, location_id, job_title, is_primary)
  values (v_org, (v_mems ->> 'gm')::uuid, v_b, 'General Manager', false);
  insert into public.staff_profiles (membership_id, organisation_id, job_title, employment_type, start_date)
  select membership_id, v_org, title, emp_type, v_today - (60 + (n * 53) % 1800) from demo_people;
  insert into public.birthdays (membership_id, organisation_id, birth_day, birth_month)
  select membership_id, v_org, extract(day from v_today + (n % 9) * 3)::smallint,
         extract(month from v_today + (n % 9) * 3)::smallint
  from demo_people where n % 6 = 0;

  -- Onboarding, certificates and skills.
  insert into public.onboarding_steps (organisation_id, title, position) values
    (v_org, 'Contract signed', 1), (v_org, 'Right to work checked', 2), (v_org, 'Uniform issued', 3),
    (v_org, 'Fire safety briefing', 4), (v_org, 'Allergen awareness training', 5),
    (v_org, 'Key procedures read and acknowledged', 6);
  insert into public.onboarding_progress (organisation_id, membership_id, step_id, completed_by, completed_at)
  select v_org, dp.membership_id, s.id, v_login, now() - interval '30 days'
  from demo_people dp cross join public.onboarding_steps s
  where s.organisation_id = v_org and (dp.n > 6 or s.position <= dp.n);
  insert into public.certificates (organisation_id, membership_id, name, issuer, issued_on, expires_on)
  select v_org, membership_id, 'Level 2 Food Safety and Hygiene', 'Training provider',
         v_today - (300 + (n * 37) % 700), v_today - (300 + (n * 37) % 700) + 1095
  from demo_people where department_id in ((v_dept ->> 'AK')::uuid, (v_dept ->> 'BK')::uuid,
                                           (v_dept ->> 'AR')::uuid, (v_dept ->> 'BF')::uuid);
  insert into public.certificates (organisation_id, membership_id, name, issuer, issued_on, expires_on)
  select v_org, membership_id, 'Level 3 Food Safety and Hygiene', 'Training provider', v_today - 1080, v_today + 15
  from demo_people where code in ('chef', 'km');
  insert into public.certificates (organisation_id, membership_id, name, issuer, issued_on, expires_on)
  select v_org, membership_id, 'Emergency First Aid at Work', 'Training provider', v_today - 1100, v_today - 5
  from demo_people where code in ('dm1', 'fom');
  insert into public.certificates (organisation_id, membership_id, name, issuer, issued_on, expires_on)
  select v_org, membership_id, 'Personal Licence (alcohol)', 'Local authority', v_today - 900, null
  from demo_people where code in ('bm', 'hb', 'gm');
  foreach v_text in array array['Grill', 'Pastry', 'Barista', 'Cocktails', 'Cellar management', 'Silver service',
                                  'Room inspection', 'Night audit']
  loop
    insert into public.skills (organisation_id, name) values (v_org, v_text) returning id into v_skill;
    insert into public.staff_skills (organisation_id, membership_id, skill_id, level)
    select v_org, membership_id, v_skill, case when n % 5 = 0 then 'trainer' when n % 2 = 0 then 'competent' else 'learning' end
    from demo_people
    where (v_text in ('Grill', 'Pastry') and department_id in ((v_dept ->> 'AK')::uuid, (v_dept ->> 'BK')::uuid))
       or (v_text in ('Barista', 'Cocktails', 'Cellar management') and department_id in ((v_dept ->> 'AB')::uuid, (v_dept ->> 'BF')::uuid))
       or (v_text = 'Silver service' and department_id = (v_dept ->> 'AR')::uuid)
       or (v_text = 'Room inspection' and department_id = (v_dept ->> 'AH')::uuid)
       or (v_text = 'Night audit' and department_id = (v_dept ->> 'AF')::uuid);
  end loop;

  -- 5. Leave (before the rota, so nobody is rota'd while on leave).
  select id into v_leave_annual from public.leave_types where organisation_id = v_org and system_key = 'holiday';
  select id into v_leave_absence from public.leave_types where organisation_id = v_org and system_key = 'absence';
  perform set_config('request.jwt.claims', json_build_object('sub', v_login, 'role', 'authenticated')::text, true);
  for p in select membership_id, n from demo_people where n in (8, 21, 40, 58) loop
    perform set_config('fbhub.leave_for', p.membership_id::text, true);
    insert into public.leave_requests (organisation_id, leave_type_id, starts_on, ends_on, note)
    values (v_org, v_leave_annual, v_monday + 7 + (p.n % 3), v_monday + 11 + (p.n % 3), 'Family holiday');
  end loop;
  for p in select membership_id, n from demo_people where n in (13, 33) loop
    perform set_config('fbhub.leave_for', p.membership_id::text, true);
    insert into public.leave_requests (organisation_id, leave_type_id, starts_on, ends_on, note)
    values (v_org, v_leave_absence, v_today - 6 - (p.n % 2), v_today - 6 - (p.n % 2), 'Unwell, called in at 07:00');
  end loop;
  perform set_config('fbhub.leave_for', '', true);
  -- Requests still waiting for a manager.
  for p in select user_id, n from demo_people where n in (11, 26, 37, 49, 62) loop
    perform set_config('request.jwt.claims', json_build_object('sub', p.user_id, 'role', 'authenticated')::text, true);
    insert into public.leave_requests (organisation_id, leave_type_id, starts_on, ends_on, note)
    values (v_org, v_leave_annual, v_monday + 21 + (p.n % 4), v_monday + 22 + (p.n % 4) + (p.n % 3),
            case when p.n % 2 = 0 then 'Wedding' else null end);
  end loop;
  perform set_config('request.jwt.claims', json_build_object('sub', v_login, 'role', 'authenticated')::text, true);
  -- Regular unavailability (entered by each person).
  for p in select user_id, n from demo_people where emp_type in ('part_time', 'casual') and n % 3 = 0 loop
    perform set_config('request.jwt.claims', json_build_object('sub', p.user_id, 'role', 'authenticated')::text, true);
    insert into public.availability (organisation_id, weekday, note)
    values (v_org, 1 + (p.n % 7), case when p.n % 2 = 0 then 'College on this day' else 'Childcare' end);
  end loop;
  perform set_config('request.jwt.claims', json_build_object('sub', v_login, 'role', 'authenticated')::text, true);

  -- 6. Rota: last two weeks, this week and the next two (the last one still a draft).
  perform set_config('fbhub.rota_quiet', 'on', true);
  for p in select * from demo_people loop
    for v_n in 0..34 loop
      v_day := v_monday - 14 + v_n;
      -- Days off: full-timers work 5 days, part-timers 4, casual staff 3.
      continue when ((v_n + p.n) % 7) < case p.emp_type when 'full_time' then 2 when 'apprentice' then 2
                                                  when 'part_time' then 3 else 4 end;
      continue when exists (select 1 from public.leave_requests l
                            where l.membership_id = p.membership_id and l.status = 'approved'
                              and v_day between l.starts_on and l.ends_on);
      v_break := 30;
      case p.pattern
        when 'office' then v_start := '09:00'; v_end := '17:30';
        when 'duty_am' then v_start := '07:00'; v_end := '15:30';
        when 'duty_pm' then v_start := '15:00'; v_end := '23:30';
        when 'kitchen_am' then v_start := '07:00'; v_end := '15:00';
        when 'kitchen_pm' then v_start := '14:00'; v_end := '22:30';
        when 'foh_am' then v_start := '07:00'; v_end := '15:00';
        when 'foh_pm' then v_start := '16:00'; v_end := '23:00';
        when 'bar_day' then v_start := '11:00'; v_end := '19:00';
        when 'bar_late' then v_start := '17:00'; v_end := '00:30';
        when 'hk' then v_start := '08:00'; v_end := '16:00';
        when 'rec_am' then v_start := '07:00'; v_end := '15:00';
        when 'rec_pm' then v_start := '15:00'; v_end := '23:00';
        when 'night' then v_start := '23:00'; v_end := '07:00'; v_break := 45;
        when 'maint' then v_start := '08:00'; v_end := '16:30';
        when 'bk_am' then v_start := '10:00'; v_end := '18:00';
        when 'bk_pm' then v_start := '16:00'; v_end := '23:00';
        when 'bf_am' then v_start := '10:30'; v_end := '17:30';
        else v_start := '17:00'; v_end := '23:00';
      end case;
      if p.emp_type in ('part_time', 'casual') and p.pattern <> 'night' then
        v_end := v_end - interval '2 hours';
        v_break := 20;
      end if;
      v_s := (v_day + v_start) at time zone 'Europe/London';
      v_e := ((v_day + case when v_end <= v_start then 1 else 0 end) + v_end) at time zone 'Europe/London';
      insert into public.shifts (organisation_id, location_id, department_id, membership_id, starts_at, ends_at,
                                 break_minutes, role_label, created_by)
      values (v_org, p.location_id, p.department_id, p.membership_id, v_s, v_e, v_break, p.title, v_login);
    end loop;
  end loop;
  -- Open shifts to fill, a training shift and a busy Saturday.
  insert into public.shifts (organisation_id, location_id, department_id, starts_at, ends_at, break_minutes, role_label, notes, created_by)
  values
    (v_org, v_a, (v_dept ->> 'AR')::uuid, (v_monday + 12 + time '17:00') at time zone 'Europe/London',
     (v_monday + 12 + time '23:30') at time zone 'Europe/London', 30, 'Server', 'Wedding party of 120', v_login),
    (v_org, v_a, (v_dept ->> 'AR')::uuid, (v_monday + 12 + time '17:00') at time zone 'Europe/London',
     (v_monday + 12 + time '23:30') at time zone 'Europe/London', 30, 'Server', 'Wedding party of 120', v_login),
    (v_org, v_a, (v_dept ->> 'AB')::uuid, (v_monday + 12 + time '18:00') at time zone 'Europe/London',
     (v_monday + 13 + time '01:00') at time zone 'Europe/London', 30, 'Bartender', 'Wedding party of 120', v_login),
    (v_org, v_b, (v_dept ->> 'BK')::uuid, (v_monday + 9 + time '16:00') at time zone 'Europe/London',
     (v_monday + 9 + time '23:00') at time zone 'Europe/London', 30, 'Commis Chef', null, v_login);
  update public.shifts set status = 'published', published_at = now() - interval '10 days'
  where organisation_id = v_org and starts_at < ((v_monday + 14) at time zone 'Europe/London');
  insert into public.shifts (organisation_id, location_id, department_id, membership_id, starts_at, ends_at,
                             break_minutes, role_label, notes, is_training, created_by)
  select v_org, location_id, department_id, membership_id,
         (v_monday + 15 + time '09:00') at time zone 'Europe/London',
         (v_monday + 15 + time '12:00') at time zone 'Europe/London', 0, title, 'Allergen awareness refresher', true, v_login
  from demo_people dp
  where dp.department_id = (v_dept ->> 'AR')::uuid and dp.n % 2 = 0
    and not exists (select 1 from public.shifts s where s.membership_id = dp.membership_id
                    and tstzrange(s.starts_at, s.ends_at) && tstzrange(
                      (v_monday + 15 + time '09:00') at time zone 'Europe/London',
                      (v_monday + 15 + time '12:00') at time zone 'Europe/London'));
  perform set_config('fbhub.rota_quiet', '', true);

  insert into public.rota_templates (organisation_id, location_id, name, created_by)
  values (v_org, v_a, 'Kitchen – standard week', v_login) returning id into v_tpl;
  insert into public.rota_template_shifts (organisation_id, template_id, weekday, start_time, end_time, break_minutes, department_id, role_label)
  select v_org, v_tpl, wd, t.s, t.e, 30, (v_dept ->> 'AK')::uuid, t.r
  from generate_series(1, 7) wd,
       (values (time '07:00', time '15:00', 'Chef de Partie'), (time '14:00', time '22:30', 'Chef de Partie'),
               (time '07:00', time '15:00', 'Kitchen Porter'), (time '14:00', time '22:30', 'Kitchen Porter')) t(s, e, r);

  -- 7. Timesheets for worked shifts: approved up to last week, this week waiting
  --    for approval, and today's early shifts still clocked in.
  insert into public.time_entries (organisation_id, location_id, membership_id, shift_id, clock_in_at, clock_out_at,
                                   method, status, approved_by, approved_at)
  select s.organisation_id, s.location_id, s.membership_id, s.id,
         s.starts_at + make_interval(mins => ((hashtext(s.id::text) % 9) - 6)),
         case when s.ends_at <= now() then s.ends_at + make_interval(mins => abs(hashtext(s.id::text) % 14)) end,
         'kiosk',
         case when s.ends_at > now() then 'open'
              when s.starts_at < ((v_monday) at time zone 'Europe/London') then 'approved' else 'completed' end,
         case when s.starts_at < ((v_monday) at time zone 'Europe/London') then v_login end,
         case when s.starts_at < ((v_monday) at time zone 'Europe/London') then s.ends_at + interval '1 day' end
  from public.shifts s
  where s.organisation_id = v_org and s.membership_id is not null and s.starts_at < now()
    and abs(hashtext(s.id::text)) % 40 <> 0;  -- a few missing clock-ins to follow up
  insert into public.time_breaks (organisation_id, entry_id, started_at, ended_at)
  select t.organisation_id, t.id, s.starts_at + (s.ends_at - s.starts_at) / 2,
         s.starts_at + (s.ends_at - s.starts_at) / 2 + make_interval(mins => s.break_minutes)
  from public.time_entries t join public.shifts s on s.id = t.shift_id
  where t.organisation_id = v_org and t.clock_out_at is not null and s.break_minutes > 0;

  -- 8. Tasks.
  insert into public.tasks (organisation_id, location_id, department_id, title, description, priority, due_at,
                            assignee_id, recurrence, status, completed_by, completed_at, created_by)
  values
    (v_org, v_a, (v_dept ->> 'AM')::uuid, 'Fix the leaking tap in room 214', 'Reported by housekeeping this morning.', 'high',
     now() + interval '3 hours', (v_users ->> 'tech1')::uuid, 'none', 'open', null, null, (v_users ->> 'hk')::uuid),
    (v_org, v_a, (v_dept ->> 'AK')::uuid, 'Deep clean the extraction canopy', null, 'normal', now() + interval '2 days',
     (v_users ->> 'sous1')::uuid, 'weekly', 'open', null, null, (v_users ->> 'chef')::uuid),
    (v_org, v_a, (v_dept ->> 'AK')::uuid, 'Defrost and clean the chest freezer', null, 'normal', now() - interval '5 hours',
     (v_users ->> 'sous2')::uuid, 'none', 'open', null, null, (v_users ->> 'chef')::uuid),
    (v_org, v_a, (v_dept ->> 'AB')::uuid, 'Line cleaning for the beer pumps', 'Every 7 days.', 'normal', now() + interval '1 day',
     (v_users ->> 'hb')::uuid, 'weekly', 'open', null, null, (v_users ->> 'bm')::uuid),
    (v_org, v_a, (v_dept ->> 'AB')::uuid, 'Stock count: spirits', null, 'low', now() - interval '1 day',
     (v_users ->> 'bartender1')::uuid, 'none', 'done', (v_users ->> 'bartender1')::uuid, now() - interval '20 hours', (v_users ->> 'bm')::uuid),
    (v_org, v_a, (v_dept ->> 'AH')::uuid, 'Turn mattresses on the second floor', null, 'normal', now() + interval '4 days',
     (v_users ->> 'hks')::uuid, 'none', 'open', null, null, (v_users ->> 'hk')::uuid),
    (v_org, v_a, (v_dept ->> 'AH')::uuid, 'Restock minibars, rooms 101–120', null, 'normal', now() + interval '5 hours',
     (v_users ->> 'ra1')::uuid, 'daily', 'open', null, null, (v_users ->> 'hk')::uuid),
    (v_org, v_a, (v_dept ->> 'AF')::uuid, 'Call the wedding party organiser to confirm numbers', null, 'urgent', now() + interval '2 hours',
     (v_users ->> 'fom')::uuid, 'none', 'open', null, null, (v_users ->> 'gm')::uuid),
    (v_org, v_a, (v_dept ->> 'AR')::uuid, 'Polish cutlery and glassware for Saturday', null, 'normal', now() + interval '3 days',
     (v_users ->> 'server1')::uuid, 'none', 'open', null, null, (v_users ->> 'rm')::uuid),
    (v_org, v_a, (v_dept ->> 'AR')::uuid, 'Update the specials board', null, 'low', now() - interval '2 hours',
     (v_users ->> 'arm')::uuid, 'daily', 'done', (v_users ->> 'arm')::uuid, now() - interval '3 hours', (v_users ->> 'rm')::uuid),
    (v_org, v_a, (v_dept ->> 'AM')::uuid, 'Test the fire alarm call points', 'Weekly test, record it in the fire log.', 'high',
     now() + interval '1 day', (v_users ->> 'mm')::uuid, 'weekly', 'open', null, null, (v_users ->> 'gm')::uuid),
    (v_org, v_a, null, 'Book the pest control visit', null, 'normal', now() + interval '6 days',
     (v_users ->> 'gm')::uuid, 'none', 'open', null, null, v_login),
    (v_org, v_b, (v_dept ->> 'BK')::uuid, 'Order more oat milk and sourdough', 'We ran out at 11:00 yesterday.', 'urgent',
     now() + interval '1 hour', (v_users ->> 'km')::uuid, 'none', 'open', null, null, (v_users ->> 'bmgr')::uuid),
    (v_org, v_b, (v_dept ->> 'BF')::uuid, 'Clean the coffee machine and descale', null, 'normal', now() + interval '8 hours',
     (v_users ->> 'bsup')::uuid, 'daily', 'open', null, null, (v_users ->> 'bmgr')::uuid),
    (v_org, v_b, (v_dept ->> 'BF')::uuid, 'Fix the wobbly table 6', null, 'low', now() + interval '2 days',
     null, 'none', 'open', null, null, (v_users ->> 'bmgr')::uuid);

  -- 9. Checklists (as the people who complete them).
  perform set_config('request.jwt.claims', json_build_object('sub', v_users ->> 'chef', 'role', 'authenticated')::text, true);
  v_tpl := public.save_checklist_template(v_org, null, v_a, 'Kitchen opening checks', 'Before breakfast service.',
    'food_safety', 'daily', '{1,2,3,4,5,6,7}', '07:30',
    '[{"kind":"check","label":"Hand-wash stations stocked with soap and paper towels"},
      {"kind":"temperature","label":"Walk-in fridge","min":"0","max":"5","unit":"°C","guidance":"Read the display, then check with the probe."},
      {"kind":"temperature","label":"Walk-in freezer","min":"-25","max":"-18","unit":"°C"},
      {"kind":"temperature","label":"Pastry fridge","min":"0","max":"5","unit":"°C"},
      {"kind":"check","label":"Probe thermometer cleaned and checked"},
      {"kind":"check","label":"No signs of pests"},
      {"kind":"text","label":"Anything the head chef should know?","required":false}]'::jsonb);
  perform public.save_checklist_template(v_org, null, v_a, 'Kitchen closing checks', null, 'closing', 'daily',
    '{1,2,3,4,5,6,7}', '22:30',
    '[{"kind":"check","label":"All food covered, labelled and dated"},{"kind":"temperature","label":"Walk-in fridge","min":"0","max":"5","unit":"°C"},
      {"kind":"check","label":"Surfaces cleaned and sanitised"},{"kind":"check","label":"Gas and equipment switched off"},
      {"kind":"check","label":"Floors mopped and bins emptied"}]'::jsonb);
  perform public.save_checklist_template(v_org, null, v_a, 'Hot holding and cooling log', 'Every service.', 'food_safety', 'daily',
    '{1,2,3,4,5,6,7}', '12:00',
    '[{"kind":"temperature","label":"Soup on the pass","min":"63","unit":"°C"},{"kind":"temperature","label":"Gravy","min":"63","unit":"°C"},
      {"kind":"temperature","label":"Rice cooled within 90 minutes","max":"8","unit":"°C"}]'::jsonb);
  perform set_config('request.jwt.claims', json_build_object('sub', v_users ->> 'bm', 'role', 'authenticated')::text, true);
  perform public.save_checklist_template(v_org, null, v_a, 'Bar opening checks', null, 'opening', 'daily',
    '{1,2,3,4,5,6,7}', '11:00',
    '[{"kind":"check","label":"Ice machine clean and full"},{"kind":"temperature","label":"Bottle fridge","min":"1","max":"8","unit":"°C"},
      {"kind":"check","label":"Garnishes prepared and dated"},{"kind":"check","label":"Till float counted"}]'::jsonb);
  perform public.save_checklist_template(v_org, null, v_a, 'Bar closing checks', null, 'closing', 'daily',
    '{1,2,3,4,5,6,7}', '23:45',
    '[{"kind":"check","label":"Glasswasher drained and cleaned"},{"kind":"check","label":"Fridges restocked"},
      {"kind":"check","label":"Till cashed up"},{"kind":"check","label":"Doors and windows locked"}]'::jsonb);
  perform set_config('request.jwt.claims', json_build_object('sub', v_users ->> 'hk', 'role', 'authenticated')::text, true);
  perform public.save_checklist_template(v_org, null, v_a, 'Room inspection', 'After each departure clean.', 'cleaning', 'daily',
    '{1,2,3,4,5,6,7}', '14:00',
    '[{"kind":"check","label":"Bed made with fresh linen"},{"kind":"check","label":"Bathroom cleaned, towels replaced"},
      {"kind":"check","label":"Minibar checked and restocked"},{"kind":"check","label":"No maintenance issues"},
      {"kind":"text","label":"Room number","required":true}]'::jsonb);
  perform set_config('request.jwt.claims', json_build_object('sub', v_users ->> 'fom', 'role', 'authenticated')::text, true);
  perform public.save_checklist_template(v_org, null, v_a, 'Reception night audit', null, 'closing', 'daily',
    '{1,2,3,4,5,6,7}', '02:00',
    '[{"kind":"check","label":"Arrivals checked in or marked as no-show"},{"kind":"check","label":"Payments reconciled"},
      {"kind":"check","label":"Fire alarm panel shows no faults"},{"kind":"text","label":"Rooms occupied","required":true}]'::jsonb);
  perform set_config('request.jwt.claims', json_build_object('sub', v_users ->> 'km', 'role', 'authenticated')::text, true);
  perform public.save_checklist_template(v_org, null, v_b, 'Brasserie opening checks', null, 'opening', 'daily',
    '{1,2,3,4,5,6,7}', '10:00',
    '[{"kind":"temperature","label":"Display fridge","min":"0","max":"5","unit":"°C"},{"kind":"check","label":"Tables laid"},
      {"kind":"check","label":"Coffee machine flushed and tested"}]'::jsonb);

  -- The kitchen opening checks: yesterday and the day before done, today under way
  -- with the walk-in fridge out of range (creates a corrective action).
  select current_version_id into v_ver from public.checklist_templates where id = v_tpl;
  for v_n in reverse 2..0 loop
    perform set_config('request.jwt.claims', json_build_object('sub',
      case when v_n = 1 then v_users ->> 'sous2' else v_users ->> 'chef' end, 'role', 'authenticated')::text, true);
    insert into public.checklist_runs (organisation_id, location_id, template_id, version_id, run_date, started_by, started_at)
    values (v_org, v_a, v_tpl, v_ver, v_today - v_n, (select auth.uid()),
            least(now() - interval '10 minutes', ((v_today - v_n) + time '07:20') at time zone 'Europe/London'))
    returning id into v_run;
    for v_item in select id, kind, position, label from public.checklist_items where version_id = v_ver order by position loop
      continue when v_n = 0 and v_item.position > 2;
      insert into public.checklist_responses (client_id, organisation_id, run_id, item_id, value_bool, value_number, value_text, responded_at)
      values (gen_random_uuid(), v_org, v_run, v_item.id,
              case when v_item.kind = 'check' then true end,
              case when v_item.kind = 'temperature' then
                case when v_item.label like '%freezer%' then -20 when v_n = 0 and v_item.position = 1 then 7.5 else 3 end end,
              case when v_item.kind = 'text' then 'All fine.' end,
              least(now() - interval '5 minutes', ((v_today - v_n) + time '07:25') at time zone 'Europe/London' + make_interval(mins => v_item.position)));
    end loop;
    if v_n > 0 then
      update public.checklist_runs set status = 'completed' where id = v_run;
    end if;
  end loop;

  -- 10. Procedures, handovers, issues and briefings.
  perform set_config('request.jwt.claims', json_build_object('sub', v_login, 'role', 'authenticated')::text, true);
  for p in select * from (values
    ('Handwashing', E'# When\n- Before handling food\n- After breaks, bins and raw meat\n\n# How\n1. Wet hands with warm water\n2. Use soap and rub for **at least 20 seconds**\n3. Rinse and dry with a paper towel\n4. Turn the tap off with the towel', true),
    ('Allergen information for guests', E'# Purpose\nGive guests accurate allergen information every time.\n\n# Steps\n1. Ask every table about allergies when taking the order\n2. Check the approved allergen information in F&B Hub, never guess\n3. Tell the kitchen and mark the order\n4. If unsure, say so and ask the head chef', true),
    ('Fire evacuation', E'# If the alarm sounds\n1. Stop work and switch off equipment if safe\n2. Leave by the nearest exit, do not use the lift\n3. Go to the assembly point in the car park\n4. Duty manager takes the roll call', true),
    ('Cleaning a guest room', E'# Order of work\n1. Strip the bed and remove rubbish\n2. Clean the bathroom top to bottom\n3. Make the bed with fresh linen\n4. Dust, hoover and restock\n5. Final check against the room inspection list', true),
    ('Opening the bar', E'# Before 11:00\n1. Switch on the glasswasher and coffee machine\n2. Count the till float\n3. Prepare and date garnishes\n4. Complete the bar opening checks', true),
    ('Accepting deliveries', E'# Check every delivery\n1. Chilled food at 8°C or below, frozen at -15°C or below\n2. Check use-by dates and packaging\n3. Check allergen labels match the specification\n4. Reject and record anything that fails', false)) x(title, body, approve)
  loop
    insert into public.sop_documents (organisation_id, title) values (v_org, p.title) returning id into v_doc;
    insert into public.sop_versions (organisation_id, document_id, version_no, body, change_summary)
    values (v_org, v_doc, 1, p.body, 'First version') returning id into v_sop;
    perform public.sop_transition(v_sop, 'submit', null);
    if p.approve then
      perform public.sop_transition(v_sop, 'approve', null);
    end if;
  end loop;

  insert into public.handovers (organisation_id, location_id, department_id, shift_label, notes, author_id, submitted_at)
  values (v_org, v_a, null, 'Night', 'Quiet night. Two late arrivals checked in after midnight. Fire panel clear.',
          (v_users ->> 'dm2')::uuid, now() - interval '7 hours') returning id into v_h;
  insert into public.handover_items (organisation_id, handover_id, kind, body, severity) values
    (v_org, v_h, 'maintenance', 'Dishwasher door seal is leaking', 'important'),
    (v_org, v_h, 'guest', 'Room 112 asked for a 13:00 late checkout', 'normal'),
    (v_org, v_h, 'stock', 'Running low on oat milk at the bar', 'normal');
  insert into public.handovers (organisation_id, location_id, department_id, shift_label, notes, author_id, submitted_at)
  values (v_org, v_a, (v_dept ->> 'AK')::uuid, 'Evening', 'Busy service, 142 covers. Prep list for tomorrow is on the pass.',
          (v_users ->> 'sous1')::uuid, now() - interval '14 hours') returning id into v_h;
  insert into public.handover_items (organisation_id, handover_id, kind, body, severity) values
    (v_org, v_h, 'stock', 'Only 2 kg of hake left for Friday', 'important'),
    (v_org, v_h, 'note', 'New apprentice starts on Monday, please pair with a chef de partie', 'normal');

  -- Issues (reported by staff; the reporter and time are set from the signed-in person).
  for p in select * from (values
    ('chef', v_a, (v_dept ->> 'AK')::uuid, 'maintenance', 'high', 'Walk-in fridge reading 7.5°C',
     'Door seal looks damaged. High-risk stock moved to the reach-in fridges.', 'in_progress', null),
    ('rec1', v_a, null::uuid, 'guest', 'medium', 'Room 207 reported a noisy radiator',
     'Guest asked to be moved if it is not fixed tonight.', 'open', null),
    ('arm', v_a, (v_dept ->> 'AR')::uuid, 'accident', 'low', 'Server cut a finger on a broken glass',
     'First aid given, plaster applied. Back at work.', 'resolved', 'Glass bin moved away from the service station.'),
    ('bsup', v_b, (v_dept ->> 'BF')::uuid, 'stock', 'low', 'Coffee beans delivery short by two bags',
     null, 'open', null)) x(who, loc, dept, kind, severity, title, description, status, resolution)
  loop
    perform set_config('request.jwt.claims', json_build_object('sub', v_users ->> p.who, 'role', 'authenticated')::text, true);
    insert into public.incident_reports (organisation_id, location_id, department_id, kind, severity, title, description)
    values (v_org, p.loc, p.dept, p.kind, p.severity, p.title, p.description) returning id into v_id;
    if p.status <> 'open' then
      perform set_config('request.jwt.claims', json_build_object('sub', v_login, 'role', 'authenticated')::text, true);
      update public.incident_reports set status = p.status, resolution_notes = p.resolution where id = v_id;
    end if;
  end loop;

  perform set_config('request.jwt.claims', json_build_object('sub', v_users ->> 'gm', 'role', 'authenticated')::text, true);
  insert into public.briefings (organisation_id, location_id, briefing_date, title, body) values
    (v_org, v_a, v_today, 'Today: wedding show-round and 140 covers tonight',
     E'**Covers:** 60 for lunch, 140 tonight.\n\n- Wedding show-round at 15:00 in the Garden Room.\n- The walk-in fridge is being repaired; use the reach-in fridges.\n- Specials: pan-fried hake, lemon tart.\n\nThanks all, have a great shift.');
  perform set_config('request.jwt.claims', json_build_object('sub', v_users ->> 'bmgr', 'role', 'authenticated')::text, true);
  insert into public.briefings (organisation_id, location_id, briefing_date, title, body) values
    (v_org, v_b, v_today, 'Brasserie: new autumn menu starts today',
     E'The new menu is live. Allergen information for every dish is approved in F&B Hub: check it before answering a guest.');

  -- 11. Allergens: suppliers, ingredients, sub-recipes and dishes, approved by the Head Chef.
  v_chef := (v_users ->> 'chef')::uuid;
  perform set_config('request.jwt.claims', json_build_object('sub', v_chef, 'role', 'authenticated')::text, true);
  for p in select * from (values ('fresh', 'Vale Fresh Produce', 'Orders by 14:00 for next-day delivery'),
                                 ('dairy', 'Meadow Dairy Co', null), ('fish', 'Coastline Fish Merchants', null),
                                 ('dry', 'Northern Catering Supplies', 'Dry goods and frozen')) x(code, name, contact)
  loop
    insert into public.allergen_suppliers (organisation_id, name, contact) values (v_org, p.name, p.contact) returning id into v_id;
    v_sup := v_sup || jsonb_build_object(p.code, v_id);
  end loop;
  for p in select * from (values
    ('flour', 'Plain flour', 'dry', 'label', '{"gluten":["wheat"]}', '{}'),
    ('butter', 'Unsalted butter', 'dairy', 'spec_sheet', '{"milk":[]}', '{}'),
    ('cream', 'Double cream', 'dairy', 'spec_sheet', '{"milk":[]}', '{}'),
    ('milk', 'Whole milk', 'dairy', 'spec_sheet', '{"milk":[]}', '{}'),
    ('eggs', 'Free-range eggs', 'fresh', 'label', '{"eggs":[]}', '{}'),
    ('sugar', 'Caster sugar', 'dry', 'label', '{}', '{}'),
    ('lemon', 'Lemons', 'fresh', 'supplier_statement', '{}', '{}'),
    ('apples', 'Bramley apples', 'fresh', 'supplier_statement', '{}', '{}'),
    ('almonds', 'Ground almonds', 'dry', 'label', '{"tree_nuts":["almond"]}', '{"peanuts":"Packed on a line that also handles peanuts"}'),
    ('hake', 'Hake fillet', 'fish', 'spec_sheet', '{"fish":[]}', '{}'),
    ('mussels', 'Rope-grown mussels', 'fish', 'spec_sheet', '{"molluscs":[]}', '{}'),
    ('potatoes', 'Maris Piper potatoes', 'fresh', 'supplier_statement', '{}', '{}'),
    ('oil', 'Rapeseed oil', 'dry', 'label', '{}', '{}'),
    ('onions', 'Onions', 'fresh', 'supplier_statement', '{}', '{}'),
    ('celery', 'Celery', 'fresh', 'supplier_statement', '{"celery":[]}', '{}'),
    ('wine', 'White wine (cooking)', 'dry', 'label', '{"sulphites":[]}', '{}'),
    ('mustard', 'Dijon mustard', 'dry', 'label', '{"mustard":[]}', '{}'),
    ('beef', 'Beef sirloin', 'fresh', 'spec_sheet', '{}', '{}'),
    ('sourdough', 'Sourdough loaf', 'dry', 'spec_sheet', '{"gluten":["wheat","rye"]}', '{"sesame":"Bakery also makes sesame loaves"}'),
    ('soy', 'Soy sauce', 'dry', 'label', '{"soybeans":[],"gluten":["wheat"]}', '{}'),
    ('peas', 'Garden peas (frozen)', 'dry', 'label', '{}', '{}'),
    ('panko', 'Panko breadcrumbs', 'dry', 'label', '{"gluten":["wheat"]}', '{}'),
    ('mayo', 'Mayonnaise', 'dry', 'label', '{"eggs":[],"mustard":[]}', '{}'),
    ('oats', 'Rolled oats', 'dry', 'label', '{"gluten":["oats"]}', '{}')) x(code, name, sup, source, contains, may)
  loop
    insert into public.allergen_ingredients (organisation_id, name, supplier_id, source)
    values (v_org, p.name, (v_sup ->> p.sup)::uuid, p.source) returning id into v_id;
    perform public.allergen_save_ingredient(v_id, private.demo_allergen_items(p.contains::jsonb, p.may::jsonb));
    v_ing := v_ing || jsonb_build_object(p.code, v_id);
  end loop;

  -- Recipes: code, name, sub-recipe?, category, lines ("i:" ingredient, "r:" sub-recipe, optional "|component").
  for p in select * from (values
    ('pastry', 'Shortcrust pastry', true, null, array['i:flour', 'i:butter', 'i:eggs']),
    ('custard', 'Vanilla custard', true, null, array['i:milk', 'i:cream', 'i:eggs', 'i:sugar']),
    ('stock', 'Fish stock', true, null, array['i:onions', 'i:celery', 'i:wine']),
    ('crumble', 'Oat crumble', true, null, array['i:oats', 'i:flour', 'i:butter', 'i:sugar']),
    ('chips', 'Triple-cooked chips', true, null, array['i:potatoes', 'i:oil']),
    ('porridge', 'Porridge with apple compote', false, 'Breakfast', array['i:oats|Porridge', 'i:milk|Porridge', 'i:apples|Compote', 'i:sugar|Compote']),
    ('eggs_toast', 'Scrambled eggs on sourdough', false, 'Breakfast', array['i:eggs|Eggs', 'i:butter|Eggs', 'i:cream|Eggs', 'i:sourdough|Toast']),
    ('mussels_dish', 'Mussels in white wine', false, 'Starters', array['i:mussels', 'r:stock|Sauce', 'i:cream|Sauce', 'i:sourdough|Bread']),
    ('soup', 'Pea and mint soup', false, 'Starters', array['i:peas', 'i:onions', 'i:oil', 'i:cream|Garnish']),
    ('hake_dish', 'Pan-fried hake, crushed potatoes', false, 'Mains', array['i:hake', 'i:butter', 'i:potatoes|Potatoes', 'r:stock|Sauce', 'i:lemon|Sauce']),
    ('steak', 'Sirloin steak, chips, peppercorn sauce', false, 'Mains', array['i:beef', 'r:chips|Chips', 'i:cream|Sauce', 'i:mustard|Sauce', 'i:wine|Sauce']),
    ('fishchips', 'Fish and chips, crushed peas', false, 'Mains', array['i:hake', 'i:panko|Coating', 'i:flour|Coating', 'i:eggs|Coating', 'r:chips|Chips', 'i:peas|Peas', 'i:mayo|Tartare sauce']),
    ('applepie', 'Apple pie with custard', false, 'Desserts', array['r:pastry|Pastry', 'i:apples|Filling', 'i:sugar|Filling', 'r:custard|Custard']),
    ('tart', 'Lemon tart', false, 'Desserts', array['r:pastry|Pastry', 'i:lemon|Filling', 'i:eggs|Filling', 'i:cream|Filling', 'i:sugar|Filling']),
    ('crumble_dish', 'Apple and almond crumble', false, 'Desserts', array['i:apples|Filling', 'r:crumble|Topping', 'i:almonds|Topping', 'r:custard|Custard']),
    ('bar_chips', 'Bowl of chips', false, 'Bar snacks', array['r:chips', 'i:mayo|Dip']),
    ('bar_beef', 'Beef and soy skewers', false, 'Bar snacks', array['i:beef', 'i:soy|Glaze', 'i:sugar|Glaze'])) x(code, name, sub, category, lines)
  loop
    insert into public.allergen_recipes (organisation_id, name, is_sub_recipe, category)
    values (v_org, p.name, p.sub, p.category) returning id into v_id;
    v_rec := v_rec || jsonb_build_object(p.code, v_id);
    v_n := 0;
    foreach v_text in array p.lines loop
      v_n := v_n + 1;
      insert into public.allergen_recipe_items (organisation_id, recipe_id, ingredient_id, sub_recipe_id, component, sort_order)
      values (v_org, v_id,
              case when v_text like 'i:%' then (v_ing ->> split_part(substr(v_text, 3), '|', 1))::uuid end,
              case when v_text like 'r:%' then (v_rec ->> split_part(substr(v_text, 3), '|', 1))::uuid end,
              nullif(split_part(v_text, '|', 2), ''), v_n);
    end loop;
  end loop;
  insert into public.allergen_recipe_cross_contact (organisation_id, recipe_id, allergen_key, kinds, note) values
    (v_org, (v_rec ->> 'bar_chips')::uuid, 'fish', '{}', 'Chips are fried in the same oil as battered fish'),
    (v_org, (v_rec ->> 'steak')::uuid, 'fish', '{}', 'Chips are fried in the same oil as battered fish'),
    (v_org, (v_rec ->> 'tart')::uuid, 'tree_nuts', '{almond}', 'Made on the same bench as the almond crumble');
  for p in select key, value from jsonb_each_text(v_rec) loop
    if not exists (select 1 from public.allergen_recipes where id = p.value::uuid and is_sub_recipe) then
      continue when p.key = 'bar_beef';   -- left for the visitor to approve
      perform public.allergen_approve(p.value::uuid, 'Checked against supplier specifications');
    end if;
  end loop;
  -- A supplier change after approval: the dish waits for the Head Chef's review.
  perform public.allergen_save_ingredient((v_ing ->> 'mayo')::uuid,
    private.demo_allergen_items('{"eggs":[],"mustard":[]}', '{"sesame":"New supplier recipe: made on a line that handles sesame"}'));

  -- Some staff have already confirmed they read the dishes.
  insert into public.allergen_acknowledgements (organisation_id, version_id, user_id)
  select v_org, r.approved_version_id, dp.user_id
  from public.allergen_recipes r cross join demo_people dp
  where r.organisation_id = v_org and r.approved_version_id is not null and dp.n % 3 <> 0 and dp.code is distinct from 'chef';

  perform set_config('request.jwt.claims', '', true);
  update private.showcase_demo set organisation_id = v_org, built_at = now();
  return c_slug;
end;
$$;
revoke all on function private.build_showcase_demo() from public, anon, authenticated;
