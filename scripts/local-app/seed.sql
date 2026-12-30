-- Taventra Hub · local app · demo business and sign-ins. LOCAL TEST ONLY (run by seed.sh).
--
-- The Oakmere showcase demo, built by the product's own private.build_showcase_demo(), then:
--   * the demo-only extra permissions of its Owner role removed, so every role is its template;
--   * the kinds of manager the demo lacks (spa, events, two departments, no department) added;
--   * a second business with its own owner.
-- Prints one JSON array, [{ key, email, password, name, role, … }], and nothing else.
\set ON_ERROR_STOP on
set client_min_messages = warning;
begin;

create temporary table people (
  key text primary key, email text, about text, user_id uuid, password text
) on commit drop;

create function pg_temp.add_user(p_email text, p_name text) returns uuid language sql as $$
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, raw_app_meta_data,
                          raw_user_meta_data, created_at, updated_at)
  values (gen_random_uuid(), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', p_email,
          now(), '{"provider":"email","providers":["email"]}', jsonb_build_object('full_name', p_name), now(), now())
  returning id;
$$;

-- A department manager in the demo business, with a shift today in their first department.
create function pg_temp.add_manager(p_email text, p_name text, p_title text, p_departments text[])
returns uuid language plpgsql as $$
declare
  v_org uuid := (select organisation_id from private.showcase_demo);
  v_today date := private.org_today(v_org);
  v_user uuid := pg_temp.add_user(p_email, p_name);
  v_member uuid;
  v_first boolean := true;
  v_name text;
  d record;
begin
  insert into public.memberships (organisation_id, user_id, role_id)
  select v_org, v_user, id from public.roles where organisation_id = v_org and key = 'department_manager'
  returning id into v_member;
  insert into public.staff_profiles (membership_id, organisation_id, job_title, employment_type, start_date)
  values (v_member, v_org, p_title, 'full_time', v_today - 700);
  foreach v_name in array p_departments loop
    select dep.id, dep.location_id into strict d
    from public.departments dep join public.locations l on l.id = dep.location_id
    where dep.organisation_id = v_org and dep.name = v_name and l.name = 'Oakmere House';
    insert into public.employee_assignments
      (organisation_id, membership_id, location_id, department_id, job_title, is_primary, is_main_department)
    values (v_org, v_member, d.location_id, d.id, p_title, v_first, v_first);
    if v_first then
      insert into public.shifts (organisation_id, location_id, department_id, membership_id, starts_at, ends_at,
                                 break_minutes, role_label, status, created_by)
      values (v_org, d.location_id, d.id, v_member, (v_today + time '09:00') at time zone 'Europe/London',
              (v_today + time '17:30') at time zone 'Europe/London', 30, p_title, 'published',
              (select login_user_id from private.showcase_demo));
    end if;
    v_first := false;
  end loop;
  return v_user;
end;
$$;

-- 1. The demo business ------------------------------------------------------------------------
insert into private.showcase_demo (login_user_id)
values (pg_temp.add_user('owner@oakmere-demo.test', 'Alex Taylor'))
on conflict (singleton) do update set login_user_id = excluded.login_user_id;
do $$ begin perform private.build_showcase_demo(); end $$;

-- 2. Default role templates only: the builder gives its Owner role extra permissions.
delete from public.role_permissions rp using public.roles r
where r.id = rp.role_id and r.organisation_id = (select organisation_id from private.showcase_demo)
  and not exists (select 1 from public.role_template_permissions t
                  where t.role_key = r.key and t.permission_key = rp.permission_key);

-- 3. One sign-in per kind of person ------------------------------------------------------------
insert into people (key, email, about, user_id)
select x.key, x.key || '@team.oakmere-demo.test', x.about, m.user_id
from (values
    ('general-manager', 'general_manager', null, 'General Manager', 'both properties'),
    ('duty-manager', 'duty_manager', null, 'Duty Manager', 'the whole of Oakmere House'),
    ('restaurant-manager', 'department_manager', 'Restaurant', 'Restaurant Manager', 'Restaurant'),
    ('bar-manager', 'department_manager', 'Bar', 'Bar Manager', 'Bar'),
    ('housekeeping-manager', 'department_manager', 'Housekeeping', 'Head Housekeeper', 'Housekeeping'),
    ('reception-manager', 'department_manager', 'Reception', 'Front Office Manager', 'Reception'),
    ('maintenance-manager', 'department_manager', 'Maintenance', 'Maintenance Manager', 'Maintenance'),
    ('kitchen-manager', 'department_manager', 'Kitchen', 'Kitchen Manager', 'Kitchen at Oakmere Brasserie'),
    ('foh-manager', 'department_manager', 'Front of house', 'Brasserie Manager', 'Front of house at Oakmere Brasserie'),
    ('head-chef', 'head_chef', 'Kitchen', 'Head Chef', 'Kitchen at Oakmere House'),
    ('supervisor', 'supervisor', 'Restaurant', 'Assistant Restaurant Manager', 'Restaurant'),
    ('events-manager', 'team_member', 'Events', 'Events Manager', 'Events'),
    ('spa-therapist', 'team_member', 'Spa', 'Spa Therapist', 'Spa (staff)'),
    ('staff', 'team_member', 'Restaurant', null, 'Restaurant (staff)'),
    ('hr', 'hr_payroll', null, 'HR Manager', 'both properties')
  ) x(key, role, department, title, about)
cross join lateral (
  select m.user_id from public.memberships m
  join public.roles r on r.id = m.role_id and r.key = x.role
  join public.employee_assignments a on a.membership_id = m.id
  left join public.departments d on d.id = a.department_id
  join auth.users u on u.id = m.user_id
  where m.organisation_id = (select organisation_id from private.showcase_demo)
    and d.name is not distinct from x.department and (x.title is null or a.job_title = x.title)
    -- The plain staff member works in one department only.
    and (x.key <> 'staff' or 1 = (select count(*) from public.employee_assignments o where o.membership_id = m.id))
  order by u.email limit 1) m;

do $$ begin
  if (select count(*) from people) <> 15 then
    raise exception 'local seed: the demo no longer has everyone expected (found %)',
      (select string_agg(key, ', ') from people);
  end if;
end $$;

-- The demo's Events Manager has the staff role; here they get the default Department Manager role.
update public.memberships m set role_id = r.id
from public.roles r, people p
where r.organisation_id = m.organisation_id and r.key = 'department_manager'
  and p.key = 'events-manager' and m.user_id = p.user_id
  and m.organisation_id = (select organisation_id from private.showcase_demo);

insert into people (key, email, about, user_id) values
  ('spa-manager', 'spa-manager@team.oakmere-demo.test', 'Spa',
   pg_temp.add_manager('spa-manager@team.oakmere-demo.test', 'Nadia Rahman', 'Spa Manager', '{Spa}')),
  ('two-departments', 'two-departments@team.oakmere-demo.test', 'Restaurant (main) and Bar',
   pg_temp.add_manager('two-departments@team.oakmere-demo.test', 'Felix Osei', 'Food and Beverage Manager', '{Restaurant,Bar}')),
  ('no-department', 'no-department@team.oakmere-demo.test', 'no department or property',
   pg_temp.add_manager('no-department@team.oakmere-demo.test', 'Robin Hale', 'Department Manager', '{}'));
-- Started less than 90 days ago, so "Your first papers" is open to them.
insert into people (key, email, about, user_id)
select 'new-starter', 'new-starter@team.oakmere-demo.test', 'Oakmere House (staff, new)', m.user_id
from public.memberships m join public.profiles p on p.id = m.user_id
where m.organisation_id = (select organisation_id from private.showcase_demo) and p.full_name = 'Owen Brennan';
insert into people (key, email, about, user_id)
select 'owner', 'owner@oakmere-demo.test', 'the whole business', login_user_id from private.showcase_demo;

-- 4. Another business --------------------------------------------------------------------------
insert into people (key, email, about, user_id)
values ('other-business-owner', 'owner@harbour-inn.test', 'Harbour Inn (another business)',
        pg_temp.add_user('owner@harbour-inn.test', 'Sam Porter'));
insert into public.access_grants (email) values ('owner@harbour-inn.test');
select set_config('request.jwt.claims', json_build_object('sub', user_id, 'role', 'authenticated')::text, true) as c
from people where key = 'other-business-owner' \gset
set local role authenticated;
select id as harbour from public.create_organisation('Harbour Inn', 'harbour-inn', '{restaurant}', 'Harbour Inn') \gset
reset role;
insert into public.subscription_entitlements (organisation_id, kind, module_key, source)
select :'harbour', 'module', key, 'manual' from public.modules where status = 'available' and key <> 'hr_pay';
insert into public.organisation_modules (organisation_id, module_key)
select :'harbour', key from public.modules where status = 'available' and key <> 'hr_pay' on conflict do nothing;
insert into public.departments (organisation_id, location_id, name, kind)
select :'harbour', l.id, d.name, d.kind
from public.locations l, (values ('Restaurant', 'foh'), ('Kitchen', 'kitchen')) d(name, kind)
where l.organisation_id = :'harbour'
  and not exists (select 1 from public.departments e where e.location_id = l.id and e.name = d.name);
select set_config('request.jwt.claims', '', true) as c \gset

-- 5. Addresses, passwords and the accepted policy ----------------------------------------------
update people set password = translate(encode(extensions.gen_random_bytes(18), 'base64'), '+/', 'Az') || '-7q';
update auth.users u
set email = p.email, encrypted_password = extensions.crypt(p.password, extensions.gen_salt('bf', 6))
from people p where p.user_id = u.id;
insert into public.legal_acceptances (user_id, organisation_id, document, version)
select user_id, null, 'acceptable-use-policy', :'policy_version' from people
on conflict do nothing;

-- 6. A demo of one business, not the one that visitors share: that one is read-only for staff records, pay and finance
-- (20270118030060). To see it as visitors do: update private.showcase_demo set organisation_id = (select id from
-- public.organisations where slug = 'oakmere-demo').
update private.showcase_demo set organisation_id = null;

select json_agg(json_build_object('key', p.key, 'email', p.email, 'password', p.password, 'name', pr.full_name,
         'role', r.name, 'about', p.about, 'business', o.slug) order by p.key)
from people p
join public.profiles pr on pr.id = p.user_id
join public.memberships m on m.user_id = p.user_id
join public.roles r on r.id = m.role_id
join public.organisations o on o.id = m.organisation_id;
commit;
