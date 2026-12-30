-- Taventra Hub · Roll back of the demos that only the owner gives (20270120010010 to 20270120010060).
-- Put the app of before back first: the app of 20/01/2027 needs these functions. Run the whole file in one transaction.
--
-- What happens to demos that were given:
--   * copies of the example business (made-up data) are deleted, with the sign-in that their link used;
--   * a business's own workspace is NEVER deleted. The job of before would delete any demo whose end has passed, so own workspaces lose their
--     end date here: open ones stay open without an end, ended ones stay closed. Bought ones are ordinary businesses and are not touched;
--   * the record stays in private.demos_given (nobody has a grant on it), so it is known whose workspace is whose. Drop it when it isn't needed.
-- The functions below are the definitions of 20270118050010 and before, as the database had them.

set check_function_bodies = off;

select cron.unschedule('demo-work');

update private.demos set delete_asked_at = coalesce(delete_asked_at, now()) where kind = 'sample';
select private.demo_delete_business(id) from private.demos where kind = 'sample' order by created_at;
update public.organisations o set demo_expires_at = null from private.demos d where d.organisation_id = o.id and o.is_demo;

drop trigger a_demo_set_up on public.organisations;
drop trigger bought_is_for_good on public.organisations;

create table private.demo_sessions (
  user_id uuid primary key references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table private.demo_sessions enable row level security;
revoke all on table private.demo_sessions from public, anon, authenticated;

CREATE OR REPLACE FUNCTION public.can_create_organisation()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select not coalesce(((select auth.jwt()) ->> 'is_anonymous')::boolean, false)
    and (
      private.is_platform_admin()
      or exists (
        select 1 from public.access_grants g
        join auth.users u on u.email::extensions.citext = g.email
        where u.id = (select auth.uid())
      )
    );
$function$;
revoke all on function can_create_organisation() from public, anon, authenticated;
grant execute on function can_create_organisation() to authenticated, service_role;

CREATE OR REPLACE FUNCTION private.organisation_access_gate()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_user uuid := (select auth.uid());
begin
  new.is_demo := false;
  new.demo_expires_at := null;
  if v_user is null then
    return new; -- maintenance by the platform (migrations, SQL console)
  end if;
  if exists (select 1 from private.demo_sessions
             where user_id = v_user and created_at > now() - interval '5 minutes') then
    new.is_demo := true;
    new.demo_expires_at := now() + interval '24 hours';
    return new;
  end if;
  if public.can_create_organisation() then
    return new;
  end if;
  raise exception 'New workspaces are set up by invitation. Request access and we will be in touch.'
    using errcode = 'P0001';
end;
$function$;
revoke all on function private.organisation_access_gate() from public, anon, authenticated;

CREATE OR REPLACE FUNCTION private.block_demo_invitations()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if exists (select 1 from public.organisations where id = new.organisation_id and is_demo) then
    raise exception 'Invitations are switched off in the demo.' using errcode = 'P0001';
  end if;
  return new;
end;
$function$;
revoke all on function private.block_demo_invitations() from public, anon, authenticated;

CREATE OR REPLACE FUNCTION private.check_module_rules()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_missing text;
  v_dependants text;
  v_demo_expires timestamptz;
  v_is_demo boolean;
begin
  if new.disabled_at is null and (tg_op = 'INSERT' or old.disabled_at is not null) then
    if not exists (select 1 from public.modules where key = new.module_key and status = 'available') then
      raise exception 'This module is not available yet.' using errcode = 'P0001';
    end if;

    if new.module_key not in (select private.org_granted_modules(new.organisation_id)) then
      select o.is_demo, o.demo_expires_at into v_is_demo, v_demo_expires
      from public.organisations o where o.id = new.organisation_id;
      if coalesce(v_is_demo, false) and (v_demo_expires is null or v_demo_expires > now()) then
        insert into public.subscription_entitlements (organisation_id, kind, module_key, source, valid_to, note)
        values (new.organisation_id, 'module', new.module_key, 'trial', v_demo_expires, 'Demo');
      else
        raise exception 'This module is not in your plan.' using errcode = 'P0001';
      end if;
    end if;

    select string_agg(dep.name, ', ' order by dep.sort_order) into v_missing
    from public.modules self
    cross join lateral unnest(self.depends_on) as d(key)
    join public.modules dep on dep.key = d.key
    where self.key = new.module_key
      and not exists (
        select 1 from public.organisation_modules om
        where om.organisation_id = new.organisation_id
          and om.module_key = d.key
          and om.disabled_at is null
      );
    if v_missing is not null then
      raise exception 'Switch on % first.', v_missing using errcode = 'P0001';
    end if;
    new.enabled_at := now();
    new.enabled_by := (select auth.uid());
  end if;

  if tg_op = 'UPDATE' and new.disabled_at is not null and old.disabled_at is null then
    select string_agg(m.name, ', ' order by m.sort_order) into v_dependants
    from public.organisation_modules om
    join public.modules m on m.key = om.module_key
    where om.organisation_id = new.organisation_id
      and om.disabled_at is null
      and new.module_key = any (m.depends_on)
      -- a dependant whose grant has ended no longer holds this module on
      and om.module_key in (select private.org_granted_modules(new.organisation_id));
    if v_dependants is not null then
      raise exception 'Switch off % first, because it depends on this module.', v_dependants
        using errcode = 'P0001';
    end if;
  end if;

  return new;
end;
$function$;
revoke all on function private.check_module_rules() from public, anon, authenticated;

CREATE OR REPLACE FUNCTION private.notify(p_org uuid, p_recipient uuid, p_kind text, p_title text, p_body text, p_path text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_slug text;
  v_module text;
begin
  if p_recipient is null or p_recipient = (select auth.uid()) then
    return;
  end if;
  select k.module_key into v_module
  from private.notification_kind_modules k where k.kind_prefix = split_part(p_kind, '.', 1);
  if v_module is not null
     and not (private.module_enabled(p_org, v_module) and private.person_module_ok(p_org, p_recipient, v_module)) then
    return;
  end if;
  select slug into v_slug from public.organisations where id = p_org;
  insert into public.notifications (organisation_id, recipient_id, kind, title, body, link)
  values (p_org, p_recipient, p_kind, left(p_title, 200), left(p_body, 2000),
          case when p_path is null then null else '/app/' || v_slug || p_path end);
end;
$function$;
revoke all on function private.notify(uuid,uuid,text,text,text,text) from public, anon, authenticated;

CREATE OR REPLACE FUNCTION public.start_demo()
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_user uuid := (select auth.uid());
  v_slug text;
  v_org public.organisations;
begin
  if v_user is null or not coalesce(((select auth.jwt()) ->> 'is_anonymous')::boolean, false) then
    raise exception 'The demo is only for visitors who are not signed in.' using errcode = '42501';
  end if;

  -- One start at a time for each visitor, taken before looking for an open demo.
  perform pg_advisory_xact_lock(hashtextextended('start_demo:' || v_user::text, 0));

  select o.slug into v_slug
  from public.organisations o join public.memberships m on m.organisation_id = o.id
  where m.user_id = v_user and o.is_demo and o.demo_expires_at > now()
  limit 1;
  if v_slug is not null then
    return v_slug;
  end if;

  -- Expired demos are deleted by the demo-cleanup job, never here, and do not count.
  if (select count(*) from public.organisations
      where is_demo and (demo_expires_at is null or demo_expires_at > now())) >= 500 then
    raise exception 'The demo is very busy right now. Please try again later.' using errcode = 'P0001';
  end if;

  insert into public.profiles (id, full_name) values (v_user, 'Alex Morgan (demo)')
  on conflict (id) do update set full_name = 'Alex Morgan (demo)';
  insert into private.demo_sessions (user_id) values (v_user)
  on conflict (user_id) do update set created_at = now();

  v_org := public.create_organisation('The Harbour Hotel', 'demo-' || substr(md5(random()::text), 1, 10),
                                      '{hotel}', 'The Harbour Hotel');
  delete from private.demo_sessions where user_id = v_user;
  perform private.seed_demo(v_org.id, v_user);
  return v_org.slug;
end;
$function$;
revoke all on function start_demo() from public, anon, authenticated;
grant execute on function start_demo() to authenticated, service_role;

CREATE OR REPLACE FUNCTION private.seed_demo(p_org uuid, p_user uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_loc uuid;
  v_kitchen uuid;
begin
  perform private.seed_demo_base(p_org, p_user);
  -- Hotel figures in practice mode (PMS, 06/12/2026). A failure never stops the sandbox.
  begin
    perform private.demo_pms(p_org);
  exception when others then
    raise warning 'demo pms step skipped: %', sqlerrm;
  end;
  insert into public.organisation_modules (organisation_id, module_key)
  values (p_org, 'incidents'), (p_org, 'briefings')
  on conflict do nothing;

  select id into v_loc from public.locations where organisation_id = p_org order by created_at limit 1;
  select id into v_kitchen from public.departments where location_id = v_loc and kind = 'kitchen' limit 1;

  insert into public.incident_reports (organisation_id, location_id, department_id, kind, severity, title, description) values
    (p_org, v_loc, v_kitchen, 'maintenance', 'high', 'Walk-in fridge reading 8°C',
     'Door seal looks damaged. Stock moved to the reach-in fridges for now.'),
    (p_org, v_loc, null, 'guest', 'medium', 'Room 7 reported a noisy radiator',
     'Guest asked to be moved if it is not fixed tonight.');

  insert into public.briefings (organisation_id, location_id, briefing_date, title, body) values
    (p_org, v_loc, private.org_today(p_org), 'Today: wedding party of 80 and a VIP lunch',
     E'**Covers:** 80 for the wedding breakfast at 14:00, 45 for lunch.\n\n- VIP on table 4 at 12:30: nut allergy, already marked on the booking.\n- The walk-in fridge is being repaired; use the reach-in fridges.\n- Specials: pan-fried hake, lemon tart.\n\nThanks all, have a great shift.');
end;
$function$;
revoke all on function private.seed_demo(uuid,uuid) from public, anon, authenticated;

CREATE OR REPLACE FUNCTION public.admin_overview()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  perform private.require_platform_admin();
  return jsonb_build_object(
    'businesses', (select count(*) from public.organisations where archived_at is null and not is_demo),
    'demos', (select count(*) from public.organisations where archived_at is null and is_demo),
    'suspended', (select count(*) from public.organisations where suspended_at is not null and archived_at is null),
    'new_this_month', (select count(*) from public.organisations
                       where not is_demo and created_at >= date_trunc('month', now() at time zone 'Europe/London') at time zone 'Europe/London'),
    'active_this_week', (select count(distinct a.organisation_id) from public.audit_logs a
                         join public.organisations o on o.id = a.organisation_id and not o.is_demo
                         where a.occurred_at > now() - interval '7 days'),
    'people', (select count(*) from public.memberships m join public.organisations o on o.id = m.organisation_id
               where m.status = 'active' and not o.is_demo and o.archived_at is null),
    'requests_waiting', (select count(*) from public.access_requests where status = 'new'));
end;
$function$;
revoke all on function admin_overview() from public, anon, authenticated;
grant execute on function admin_overview() to authenticated, service_role;

CREATE OR REPLACE FUNCTION public.admin_set_suspension(p_org uuid, p_suspend boolean, p_reason text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  perform private.require_platform_admin();
  if p_suspend and coalesce(trim(p_reason), '') = '' then
    raise exception 'Give a reason for suspending this business.' using errcode = 'P0001';
  end if;
  update public.organisations
    set suspended_at = case when p_suspend then coalesce(suspended_at, now()) end,
        suspended_reason = case when p_suspend then left(trim(p_reason), 300) end
    where id = p_org;
  if not found then
    raise exception 'Business not found.' using errcode = 'P0001';
  end if;
  perform private.platform_log(case when p_suspend then 'business.suspended' else 'business.reactivated' end,
                               p_org, jsonb_build_object('reason', nullif(trim(coalesce(p_reason, '')), '')));
end;
$function$;
revoke all on function admin_set_suspension(uuid,boolean,text) from public, anon, authenticated;
grant execute on function admin_set_suspension(uuid,boolean,text) to authenticated, service_role;

CREATE OR REPLACE FUNCTION public.admin_set_demo(p_org uuid, p_action text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  perform private.require_platform_admin();
  if p_action not in ('extend', 'end') then
    raise exception 'Unknown demo action.' using errcode = 'P0001';
  end if;
  update public.organisations
    set demo_expires_at = case when p_action = 'extend' then greatest(coalesce(demo_expires_at, now()), now()) + interval '7 days'
                               else now() end
    where id = p_org and is_demo;
  if not found then
    raise exception 'This is not a demo workspace.' using errcode = 'P0001';
  end if;
  perform private.platform_log('demo.' || p_action, p_org, '{}'::jsonb);
end;
$function$;
revoke all on function admin_set_demo(uuid,text) from public, anon, authenticated;
grant execute on function admin_set_demo(uuid,text) to authenticated, service_role;

CREATE OR REPLACE FUNCTION private.build_showcase_demo()
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
  -- Never a business that is not a demo: look first, delete after.
  select string_agg(format('"%s" (%s)', o.name, o.slug), ', ' order by o.slug) into v_text
  from public.organisations o where (o.id = v_old or o.slug = c_slug) and not o.is_demo;
  if v_text is not null then
    raise exception 'Nothing was built or deleted: % is not a demo, but has the web address of the demo (%) or is written down as the demo. Change that first.', v_text, c_slug;
  end if;
  select string_agg(format('"%s" (%s)', o.name, o.slug), ', ' order by o.slug) into v_text
  from public.organisations o join public.memberships m on m.organisation_id = o.id where m.user_id = v_login and not o.is_demo;
  if v_text is not null then
    raise exception 'Nothing was built or deleted: the demo sign-in is a member of a business that is not a demo: %. Take the demo sign-in out of it first.', v_text;
  end if;
  delete from public.organisations where (id = v_old or slug = c_slug) and is_demo;
  delete from public.audit_logs where organisation_id = v_old;
  delete from auth.users where email like '%' || c_domain;
  delete from auth.mfa_factors where user_id = v_login;
  delete from public.organisations o
  where o.is_demo and exists (select 1 from public.memberships m where m.organisation_id = o.id and m.user_id = v_login);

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
  -- The demo Owner holds every permission (demo only, owner request 06/12/2026).
  perform private.demo_owner_all_permissions(v_org);
  select jsonb_object_agg(key, id) into v_role from public.roles where organisation_id = v_org;

  update public.profiles set full_name = 'Alex Taylor' where id = v_login and full_name is null;
  insert into public.memberships (organisation_id, user_id, role_id) values (v_org, v_login, (v_role ->> 'owner')::uuid)
  returning id into v_mem;
  v_mems := v_mems || jsonb_build_object('login', v_mem);
  -- From here on the builder acts as the demo login unless a step says otherwise.
  perform set_config('request.jwt.claims', json_build_object('sub', v_login, 'role', 'authenticated')::text, true);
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
      ('BK', 'B', 'Kitchen', 'kitchen', 'orange'), ('BF', 'B', 'Front of house', 'foh', 'blue')) x(code, site, name, kind, colour)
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

  -- Front-of-house people are a Waiter or a Waitress, never a "Server" (owner, 10/12/2026).
  update demo_people set title = private.demo_waiting_title(full_name) where title = 'Server';
  insert into public.employee_assignments (organisation_id, membership_id, location_id, department_id, job_title, is_primary)
  select v_org, membership_id, location_id, department_id, title, true from demo_people;
  -- The general manager covers the brasserie too.
  insert into public.employee_assignments (organisation_id, membership_id, location_id, job_title, is_primary)
  values (v_org, (v_mems ->> 'gm')::uuid, v_b, 'General Manager', false);
  insert into public.staff_profiles (membership_id, organisation_id, job_title, employment_type, start_date)
  select membership_id, v_org, title, emp_type, v_today - (60 + (n * 53) % 1800) from demo_people;
  -- Birthdays are added by the person themselves.
  for p in select user_id, n from demo_people where n % 6 = 0 loop
    perform set_config('request.jwt.claims', json_build_object('sub', p.user_id, 'role', 'authenticated')::text, true);
    insert into public.birthdays (organisation_id, birth_day, birth_month)
    values (v_org, extract(day from v_today + (p.n % 9) * 3)::smallint, extract(month from v_today + (p.n % 9) * 3)::smallint);
  end loop;
  perform set_config('request.jwt.claims', json_build_object('sub', v_login, 'role', 'authenticated')::text, true);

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
    values (v_org, v_leave_absence, v_today - 6 - (p.n % 2), v_today - 6 - (p.n % 2), 'Called in at 07:00');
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
     (v_monday + 12 + time '23:30') at time zone 'Europe/London', 30, 'Waiter', 'Wedding party of 120', v_login),
    (v_org, v_a, (v_dept ->> 'AR')::uuid, (v_monday + 12 + time '17:00') at time zone 'Europe/London',
     (v_monday + 12 + time '23:30') at time zone 'Europe/London', 30, 'Waiter', 'Wedding party of 120', v_login),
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
                case when v_item.label like '%freezer%' then -20 when v_n = 0 and v_item.position = 1 then 7.5 when v_n = 1 and v_item.position = 1 then 6.8 else 3 end end,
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
    ('Allergen information for guests', E'# Purpose\nGive guests accurate allergen information every time.\n\n# Steps\n1. Ask every table about allergies when taking the order\n2. Check the approved allergen information in Taventra Hub, never guess\n3. Tell the kitchen and mark the order\n4. If unsure, say so and ask the head chef', true),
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
    ('arm', v_a, (v_dept ->> 'AR')::uuid, 'accident', 'low', 'Waiter cut a finger on a broken glass',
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
     E'The new menu is live. Allergen information for every dish is approved in Taventra Hub: check it before answering a guest.');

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
    ('lemon', 'Lemons', 'fresh', 'supplier', '{}', '{}'),
    ('apples', 'Bramley apples', 'fresh', 'supplier', '{}', '{}'),
    ('almonds', 'Ground almonds', 'dry', 'label', '{"tree_nuts":["almond"]}', '{"peanuts":"Packed on a line that also handles peanuts"}'),
    ('hake', 'Hake fillet', 'fish', 'spec_sheet', '{"fish":[]}', '{}'),
    ('mussels', 'Rope-grown mussels', 'fish', 'spec_sheet', '{"molluscs":[]}', '{}'),
    ('potatoes', 'Maris Piper potatoes', 'fresh', 'supplier', '{}', '{}'),
    ('oil', 'Rapeseed oil', 'dry', 'label', '{}', '{}'),
    ('onions', 'Onions', 'fresh', 'supplier', '{}', '{}'),
    ('celery', 'Celery', 'fresh', 'supplier', '{"celery":[]}', '{}'),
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
    perform public.allergen_save_ingredient(v_id, private.demo_allergen_items(p.contains::jsonb, p.may::jsonb),
      private.allergen_ingredient_seen(v_id));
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
      perform public.allergen_approve(p.value::uuid, 'Checked against supplier specifications',
        public.allergen_fingerprint(p.value::uuid));
    end if;
  end loop;
  -- A supplier change after approval: the dish waits for the Head Chef's review.
  perform public.allergen_save_ingredient((v_ing ->> 'mayo')::uuid,
    private.demo_allergen_items('{"eggs":[],"mustard":[]}', '{"sesame":"New supplier recipe: made on a line that handles sesame"}'),
    private.allergen_ingredient_seen((v_ing ->> 'mayo')::uuid));

  -- Some staff have already confirmed they read the dishes.
  insert into public.allergen_acknowledgements (organisation_id, version_id, user_id)
  select v_org, r.approved_version_id, dp.user_id
  from public.allergen_recipes r cross join demo_people dp
  where r.organisation_id = v_org and r.approved_version_id is not null and dp.n % 3 <> 0 and dp.code is distinct from 'chef';

  -- 12. Food safety records (Phase 5b).
  perform private.demo_food_safety(v_org, v_a, v_b, v_users, v_dept, v_login, v_today);

  -- 13. Countersigned checklists (Phase 5c).
  perform private.demo_countersign(v_org, v_users, v_today);

  -- 14. Rota planning: tags, budgets, forecasts, events, regular schedules (R4–R6).
  perform private.demo_rota_planning(v_org, v_a, v_b, v_users, v_today);

  -- 15. Sick, part-day and pending leave, and download records (04/12/2026 gaps work).
  perform private.demo_new_features(v_org, v_a, v_b, v_users, v_today);

  -- 16. Phase 6: report history, Action Centre owners and snooze (04/12/2026).
  perform private.demo_checklist_history(v_org, v_a, v_b, v_users, v_today);
  perform private.demo_phase6(v_org, v_a, v_b, v_users, v_today);

  -- 17. People: start and end dates, leavers, a deleted person (04/12/2026).
  perform private.demo_people_dates(v_org, v_a, v_b, v_users, v_today);

  -- 18. Equipment and maintenance (Phase 7A, 04/12/2026).
  perform private.demo_maintenance(v_org, v_a, v_b, v_users, v_today);

  -- 19. Audits and inspections (Phase 7B, 04/12/2026).
  perform private.demo_audits(v_org, v_a, v_b, v_users, v_today);

  -- 20. Stock (Phase 7C, 04/12/2026).
  perform private.demo_stock(v_org, v_a, v_b, v_users, v_today);

  -- 21. Events and banqueting (Phase 7D, 04/12/2026).
  perform private.demo_events(v_org, v_a, v_b, v_users, v_today);

  -- 23. Function sheet fields, templates, writers, readers and sharing (06/12/2026).
  -- Runs after step 21 and before step 22. If the events data it relies on has changed, the
  -- step is skipped with a warning and the rest of the rebuild carries on.
  begin
    perform private.demo_event_sheets(v_org, v_a, v_b, v_users, v_today);
  exception when others then
    raise warning 'demo step 23 skipped: %', sqlerrm;
  end;

  -- 22. Assistant in practice mode (Phase 8A, 04/12/2026).
  perform private.demo_assistant(v_org, v_users);

  -- 24. Hotel figures in practice mode (PMS, 06/12/2026). If it fails, the step is skipped
  -- with a warning and the rest of the rebuild carries on.
  begin
    perform set_config('request.jwt.claims', json_build_object('sub', v_login, 'role', 'authenticated')::text, true);
    perform private.demo_pms(v_org, v_a);
  exception when others then
    raise warning 'demo pms step skipped: %', sqlerrm;
  end;

  -- 25. Competency and qualifications (10/12/2026). If it fails, the step is skipped with a
  -- warning and the rest of the rebuild carries on.
  begin
    perform private.demo_competency(v_org, v_a, v_b, v_users, v_today);
  exception when others then
    raise warning 'demo competency step skipped: %', sqlerrm;
  end;

  -- 26. Housekeeping and rooms (10/12/2026). If it fails, the step is skipped with a warning
  -- and the rest of the rebuild carries on.
  begin
    perform private.demo_housekeeping(v_org, v_a, v_users);
  exception when others then
    raise warning 'demo housekeeping step skipped: %', sqlerrm;
  end;

  -- 27. Clock-in tablet: a tablet link and a "No photo" clock event (09/12/2026). If it fails,
  -- the step is skipped with a warning and the rest of the rebuild carries on.
  begin
    perform private.demo_clock_tablet(v_org, v_users);
  exception when others then
    raise warning 'demo clock tablet step skipped: %', sqlerrm;
  end;

  -- 28. Job positions, requests at every stage, sickness, contracts and default layouts
  -- (10/12/2026). If it fails, the step is skipped with a warning and the rebuild carries on.
  begin
    perform private.demo_people_requests(v_org, v_users);
  exception when others then
    raise warning 'demo people and requests step skipped: %', sqlerrm;
  end;

  -- 29. Equipment added before the readings started, so food safety scores count them (10/12/2026).
  begin
    update public.fs_equipment set created_at = least(created_at, now() - interval '90 days')
    where organisation_id = v_org;
  exception when others then
    raise warning 'demo equipment dates step skipped: %', sqlerrm;
  end;

  -- 30. HACCP plan and supplier approval (10/12/2026).
  begin
    perform private.demo_haccp_suppliers(v_org, v_users, v_b);
  exception when others then
    raise warning 'demo HACCP and suppliers step skipped: %', sqlerrm;
  end;

  -- 31. Prep list, 86 board and refusals log (11/12/2026).
  begin
    perform private.demo_fnb(v_org, v_users, v_b);
  exception when others then
    raise warning 'demo F&B step skipped: %', sqlerrm;
  end;

  -- 32. Regulatory Intelligence: licences and conditions (11/12/2026).
  begin
    perform private.demo_regulatory(v_org, v_mems, v_a, v_b);
  exception when others then
    raise warning 'demo regulatory step skipped: %', sqlerrm;
  end;

  -- 33. A map position for every site, so the rota shows the weather (12/12/2026).
  begin
    insert into public.clock_settings (location_id, organisation_id, latitude, longitude)
    select l.id, v_org, 51.5072, -0.1276 from public.locations l where l.organisation_id = v_org
    on conflict (location_id) do update
      set latitude = excluded.latitude, longitude = excluded.longitude, updated_at = now();
  exception when others then
    raise warning 'demo weather position step skipped: %', sqlerrm;
  end;

  -- 34. Housekeeping faults and lost property (15/12/2026). If it fails, the step is skipped
  -- with a warning and the rest of the rebuild carries on.
  begin
    perform private.demo_housekeeping_ops(v_org, v_a, v_users);
  exception when others then
    raise warning 'demo housekeeping ops step skipped: %', sqlerrm;
  end;

  -- 35. Spa & Wellness (16/12/2026). If it fails, the step is skipped with a warning and
  -- the rest of the rebuild carries on.
  begin
    perform private.demo_spa(v_org, v_a, v_users);
  exception when others then
    raise warning 'demo spa step skipped: %', sqlerrm;
  end;

  -- 36. Events staff department (17/12/2026). If it fails, the step is skipped with a
  -- warning and the rest of the rebuild carries on.
  begin
    perform private.demo_events_staff(v_org, v_a, v_users);
  exception when others then
    raise warning 'demo events staff step skipped: %', sqlerrm;
  end;

  -- 37. Two departments, courses to do, guest complaints put right (22/12/2026). If it
  -- fails, the step is skipped with a warning and the rest of the rebuild carries on.
  begin
    perform private.demo_staff_and_guest(v_org, v_a, v_users);
  exception when others then
    raise warning 'demo staff and guest step skipped: %', sqlerrm;
  end;

  -- 38. Departments on the kitchen, bar and reception checklists (22/12/2026). If it fails,
  -- the step is skipped with a warning and the rest of the rebuild carries on.
  begin
    perform private.demo_checklist_departments(v_org, v_a);
  exception when others then
    raise warning 'demo checklist departments step skipped: %', sqlerrm;
  end;

  -- 39. HR & Payroll (29/12/2026). If it fails, the step is skipped with a warning and the
  -- rest of the rebuild carries on.
  begin
    perform private.demo_hr(v_org, v_login);
  exception when others then
    raise warning 'demo HR step skipped: %', sqlerrm;
  end;

  -- 40. HR plan (29/12/2026). If it fails, the step is skipped with a warning.
  begin
    perform private.demo_hr_plan(v_org);
  exception when others then
    raise warning 'demo HR plan step skipped: %', sqlerrm;
  end;

  perform set_config('request.jwt.claims', '', true);
  update private.showcase_demo set organisation_id = v_org, built_at = now();
  return c_slug;
end;
$function$;
revoke all on function private.build_showcase_demo() from public, anon, authenticated;

CREATE OR REPLACE FUNCTION private.notify(p_org uuid, p_recipient uuid, p_kind text, p_title text, p_body text, p_path text, p_self boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_slug text;
  v_module text;
begin
  if p_recipient is null or (not coalesce(p_self, false) and p_recipient = (select auth.uid())) then
    return;
  end if;
  select k.module_key into v_module
  from private.notification_kind_modules k where k.kind_prefix = split_part(p_kind, '.', 1);
  if v_module is not null
     and not (private.module_enabled(p_org, v_module) and private.person_module_ok(p_org, p_recipient, v_module)) then
    return;
  end if;
  select slug into v_slug from public.organisations where id = p_org;
  insert into public.notifications (organisation_id, recipient_id, kind, title, body, link)
  values (p_org, p_recipient, p_kind, left(p_title, 200), left(p_body, 2000),
          case when p_path is null then null else '/app/' || v_slug || p_path end);
end;
$function$;
revoke all on function private.notify(uuid,uuid,text,text,text,text,boolean) from public, anon, authenticated;

CREATE OR REPLACE FUNCTION private.enable_demo_modules()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_key text;
begin
  if not exists (select 1 from public.organisations o where o.id = new.organisation_id and o.is_demo)
     or (select count(*) from public.memberships where organisation_id = new.organisation_id) <> 1 then
    return new;
  end if;
  -- dependencies first (modules with none sort before those that need one)
  for v_key in
    select m.key from public.modules m
    where m.status = 'available'
      and m.key in (
        select unnest(bt.recommended_modules) from public.business_templates bt
        join public.organisations o on o.id = new.organisation_id
        where bt.business_type = any (case when cardinality(o.business_types) = 0 then array['other'] else o.business_types end))
    order by cardinality(m.depends_on), m.sort_order
  loop
    insert into public.organisation_modules (organisation_id, module_key)
    values (new.organisation_id, v_key) on conflict do nothing;
  end loop;
  return new;
end;
$function$;
revoke all on function private.enable_demo_modules() from public, anon, authenticated;

CREATE OR REPLACE FUNCTION private.demo_checklist_departments(p_org uuid, p_a uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_login uuid;
begin
  perform private.demo_checklist_tags(p_org, p_a);
  update public.departments d set colour = 'pink' where d.organisation_id = p_org and d.name = 'Spa' and exists (select 1 from public.organisations g where g.id = p_org and g.is_demo);
  select d.login_user_id into v_login from private.showcase_demo d;
  begin
    perform private.demo_finance(p_org, v_login);
  exception when others then
    raise warning 'demo finance skipped: %', sqlerrm;
  end;
  begin
    perform private.demo_finance_days(p_org, v_login);
  exception when others then
    raise warning 'demo finance days skipped: %', sqlerrm;
  end;
  begin
    perform private.demo_finance_bills(p_org, v_login);
  exception when others then
    raise warning 'demo finance bills skipped: %', sqlerrm;
  end;
end;
$function$;
revoke all on function private.demo_checklist_departments(uuid,uuid) from public, anon, authenticated;

CREATE OR REPLACE FUNCTION private.demo_owner_all_permissions(p_org uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_role uuid;
  v_n integer;
begin
  select r.id into v_role
  from public.roles r
  join public.organisations o on o.id = r.organisation_id
  where r.organisation_id = p_org and r.key = 'owner' and r.is_system and o.is_demo and o.slug = 'oakmere-demo';
  if v_role is null then
    raise exception 'demo builder: the showcase demo Owner role was not found';
  end if;
  insert into public.role_permissions (organisation_id, role_id, permission_key)
  select p_org, v_role, p.key from public.permissions p
  on conflict do nothing;
  get diagnostics v_n = row_count;
  return v_n;
end;
$function$;
revoke all on function private.demo_owner_all_permissions(uuid) from public, anon, authenticated;

CREATE OR REPLACE FUNCTION private.metrics_nightly()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  o record;
  n integer := 0;
begin
  for o in select id from public.organisations where archived_at is null loop
    -- One business failing must not undo the others.
    begin
      perform private.metrics_refresh(o.id, private.org_today(o.id) - 2, private.org_today(o.id));
      n := n + 1;
    exception when others then
      raise warning 'metrics_nightly: business % skipped: %', o.id, sqlerrm;
    end;
  end loop;
  return n;
end;
$function$;
revoke all on function private.metrics_nightly() from public, anon, authenticated;

CREATE OR REPLACE FUNCTION private.action_escalation_sweep()
 RETURNS integer
 LANGUAGE plpgsql
 SET search_path TO ''
 SET jit TO 'off'
 SET plan_cache_mode TO 'force_generic_plan'
AS $function$
declare
  r record;
  u uuid;
  v_items jsonb;
  v_new jsonb;
  v_n int;
  v_sent int := 0;
begin
  for r in
    select o.id, coalesce(s.alert_after_hours, 2) as alert_h
    from public.organisations o
    left join public.action_settings s on s.organisation_id = o.id
    where o.archived_at is null and o.suspended_at is null and not o.is_demo
      and coalesce(s.alerts_on, true)
  loop
    for u in select x from private.members_with_permission(r.id, 'actions.escalations') x loop
      begin
        -- Read the Action Centre as this person, under their RLS and permissions.
        perform set_config('request.jwt.claims',
          json_build_object('sub', u, 'role', 'authenticated')::text, true);
        perform set_config('role', 'authenticated', true);
        select coalesce(jsonb_agg(jsonb_build_object('kind', c.kind, 'ref', c.ref_id,
                 'title', c.title, 'detail', c.detail) order by c.due_at), '[]'::jsonb)
          into v_items
        from private.action_centre_for(r.id, private.action_operational_kinds()) c
        where c.severity = 1 and c.snoozed_until is null
          and c.kind = any (private.action_operational_kinds())
          and c.due_at <= now() - make_interval(hours => r.alert_h);
        perform set_config('role', 'none', true);
        perform set_config('request.jwt.claims', '', true);
      exception when others then
        perform set_config('role', 'none', true);
        perform set_config('request.jwt.claims', '', true);
        raise warning 'action escalation sweep skipped a person: %', sqlerrm;
        continue;
      end;

      with fresh as (
        insert into private.action_alerts (organisation_id, kind, ref_id, user_id)
        select r.id, x ->> 'kind', (x ->> 'ref')::uuid, u from jsonb_array_elements(v_items) x
        on conflict do nothing
        returning kind, ref_id
      )
      select coalesce(jsonb_agg(x), '[]'::jsonb) into v_new
      from jsonb_array_elements(v_items) x
      join fresh f on f.kind = x ->> 'kind' and f.ref_id = (x ->> 'ref')::uuid;
      v_n := jsonb_array_length(v_new);

      if v_n = 1 then
        perform private.notify(r.id, u, 'action.escalated',
          left('Still open: ' || coalesce(nullif(v_new -> 0 ->> 'title', ''), 'an urgent item'), 200),
          nullif(v_new -> 0 ->> 'detail', ''), '/actions');
      elsif v_n > 1 then
        perform private.notify(r.id, u, 'action.escalated',
          v_n || ' urgent items are still open',
          left((select string_agg(coalesce(nullif(x ->> 'title', ''), '—'), '; ')
                from (select x from jsonb_array_elements(v_new) x limit 3) y), 2000)
            || case when v_n > 3 then ' and ' || (v_n - 3) || ' more.' else '.' end,
          '/actions');
      end if;
      v_sent := v_sent + least(v_n, 1);
    end loop;
  end loop;

  delete from private.action_alerts where sent_at < now() - interval '30 days';
  delete from public.action_item_states where updated_at < now() - interval '30 days'
    and (snoozed_until is null or snoozed_until < now());
  return v_sent;
end;
$function$;
revoke all on function private.action_escalation_sweep() from public, anon, authenticated;

CREATE OR REPLACE FUNCTION private.weather_sites()
 RETURNS TABLE(location_id uuid, latitude double precision, longitude double precision)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select cs.location_id, cs.latitude, cs.longitude
  from public.clock_settings cs
  join public.organisations o on o.id = cs.organisation_id
  where cs.latitude is not null and cs.longitude is not null
    and o.archived_at is null
    and (not o.is_demo
         or o.id in (select sd.organisation_id from private.showcase_demo sd))
    and private.module_enabled(cs.organisation_id, 'rota')
  order by cs.location_id
  limit 40;
$function$;
revoke all on function private.weather_sites() from public, anon, authenticated;

CREATE OR REPLACE FUNCTION private.demo_spa_diary(p_org uuid, p_a uuid, p_users jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  c_domain constant text := '@team.oakmere-demo.test';
  v_login text := p_users ->> 'login';
  v_today date := private.org_today(p_org);
  v_dep uuid;
  v_role uuid;
  v_t1 uuid; v_t2 uuid;          -- therapist memberships
  v_u uuid;
  v_r1 uuid; v_r2 uuid; v_nail uuid;
  v_massage uuid; v_facial uuid; v_hot uuid; v_mani uuid;
  v_conn uuid;
  v_id uuid;
  v_rose uuid; v_thermal uuid; v_couples uuid; v_session uuid; v_stones uuid;
  v_closed date;
  v_code text;
  at_ timestamptz;
  i int := 0;
  p record;
begin
  if v_login is null then
    return;
  end if;
  insert into public.organisation_modules (organisation_id, module_key)
  values (p_org, 'spa') on conflict do nothing;

  select id into v_dep from public.departments
  where organisation_id = p_org and location_id = p_a and name = 'Spa';
  if v_dep is null then
    insert into public.departments (organisation_id, location_id, name, kind)
    values (p_org, p_a, 'Spa', 'other') returning id into v_dep;
  end if;

  -- Two therapists with today's shifts (09:00–17:30 and 11:00–19:30).
  select id into v_role from public.roles where organisation_id = p_org and key = 'team_member';
  for p in select * from (values ('Isla Fernandes', time '09:00', time '17:30'),
                                 ('Noah Whitfield', time '11:00', time '19:30')) x(full_name, s, e)
  loop
    i := i + 1;
    v_u := gen_random_uuid();
    insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, raw_app_meta_data,
                            raw_user_meta_data, created_at, updated_at)
    values (v_u, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
            'spa-therapist-' || i || c_domain, now(), '{"provider":"email","providers":["email"]}',
            jsonb_build_object('full_name', p.full_name), now(), now());
    insert into public.memberships (organisation_id, user_id, role_id)
    values (p_org, v_u, v_role) returning id into v_id;
    insert into public.employee_assignments (organisation_id, membership_id, location_id, department_id, job_title, is_primary)
    values (p_org, v_id, p_a, v_dep, 'Spa Therapist', true);
    insert into public.staff_profiles (membership_id, organisation_id, job_title, employment_type, start_date)
    values (v_id, p_org, 'Spa Therapist', 'full_time', v_today - (200 * i));
    insert into public.shifts (organisation_id, location_id, department_id, membership_id, starts_at, ends_at,
                               break_minutes, role_label, status, created_by)
    values (p_org, p_a, v_dep, v_id, (v_today + p.s) at time zone 'Europe/London',
            (v_today + p.e) at time zone 'Europe/London', 30, 'Spa Therapist', 'published', v_login::uuid);
    if i = 1 then v_t1 := v_id; else v_t2 := v_id; end if;
  end loop;

  -- Set-up, as the Owner.
  perform set_config('request.jwt.claims', json_build_object('sub', v_login, 'role', 'authenticated')::text, true);
  perform public.spa_save_settings(p_org, p_a, v_dep, 10);
  v_r1 := public.spa_save_room(p_org, null, p_a, 'Willow Room', 'treatment', false);
  v_r2 := public.spa_save_room(p_org, null, p_a, 'Birch Room', 'treatment', false);
  v_nail := public.spa_save_room(p_org, null, p_a, 'Nail bar', 'nail_bar', false);
  v_massage := public.spa_save_treatment(p_org, null, p_a, 'Swedish massage', 60, false, 'MAS60', false);
  v_facial := public.spa_save_treatment(p_org, null, p_a, 'Signature facial', 75, true, 'FAC75', false);
  v_hot := public.spa_save_treatment(p_org, null, p_a, 'Hot stone massage', 90, false, null, false);
  v_mani := public.spa_save_treatment(p_org, null, p_a, 'Manicure', 45, false, null, false);

  -- Booking set-up (spa booking Phase 1, 22/12/2026), before the diary so today's bookings take a
  -- price snapshot. Its own block: if it fails, the v0 spa above and below is built without it.
  begin
    perform public.spa_save_booking_settings(p_org, p_a, 10, 24);
    perform public.spa_save_opening_hours(p_org, p_a,
      (select jsonb_agg(jsonb_build_object('weekday', d, 'opens', '09:00', 'closes', '20:00')) from generate_series(1, 7) d));
    -- Christmas Day closed: the next one after tomorrow, so it never lands on a demo booking day.
    v_closed := make_date(extract(year from v_today + 2)::integer, 12, 25);
    if v_closed < v_today + 2 then
      v_closed := make_date(extract(year from v_today + 2)::integer + 1, 12, 25);
    end if;
    perform public.spa_save_closure(p_org, p_a, v_closed, 'Christmas Day');
    v_stones := public.spa_save_equipment(p_org, null, p_a, 'Hot stone set', 2, false);
    perform public.spa_save_equipment(p_org, null, p_a, 'Facial steamer', 1, false);
    perform public.spa_save_treatment_extras(p_org, v_massage, jsonb_build_object('price_pence', 7500,
      'vat_rate_bp', 2000, 'category', 'Massage', 'room_kinds', jsonb_build_array('treatment'),
      'description', 'Full-body massage with light to medium pressure.'));
    perform public.spa_save_treatment_extras(p_org, v_facial, jsonb_build_object('price_pence', 8500,
      'vat_rate_bp', 2000, 'category', 'Facial', 'room_kinds', jsonb_build_array('treatment')));
    perform public.spa_save_treatment_extras(p_org, v_hot, jsonb_build_object('price_pence', 9500,
      'vat_rate_bp', 2000, 'category', 'Massage', 'turnover_minutes', 15, 'room_kinds', jsonb_build_array('treatment'),
      'equipment', jsonb_build_array(jsonb_build_object('equipment_id', v_stones, 'units', 1))));
    perform public.spa_save_treatment_extras(p_org, v_mani, jsonb_build_object('price_pence', 3500,
      'vat_rate_bp', 2000, 'category', 'Hands and feet', 'room_kinds', jsonb_build_array('nail_bar')));
    -- A room for two, and a couples massage: two therapists, priced per person.
    v_rose := public.spa_save_room(p_org, null, p_a, 'Rose Suite', 'treatment', false);
    perform public.spa_save_room_capacity(p_org, v_rose, 2);
    v_couples := public.spa_save_treatment(p_org, null, p_a, 'Couples massage', 60, false, null, false);
    perform public.spa_save_treatment_extras(p_org, v_couples, jsonb_build_object('price_pence', 8000,
      'vat_rate_bp', 2000, 'category', 'Massage', 'guests', 2, 'room_kinds', jsonb_build_array('treatment'),
      'description', 'Side-by-side massage for two guests. The price is per person.'));
    -- A thermal suite booked by capacity: no therapist, one place per guest.
    v_thermal := public.spa_save_room(p_org, null, p_a, 'Thermal suite', 'thermal', false);
    perform public.spa_save_room_capacity(p_org, v_thermal, 8);
    v_session := public.spa_save_treatment(p_org, null, p_a, 'Thermal suite session', 120, false, null, false);
    perform public.spa_save_treatment_extras(p_org, v_session, jsonb_build_object('price_pence', 3500,
      'vat_rate_bp', 2000, 'category', 'Thermal', 'turnover_minutes', 0, 'needs_therapist', false,
      'room_kinds', jsonb_build_array('thermal')));
    perform public.spa_save_package(p_org, null, p_a, jsonb_build_object('name', 'Thermal and massage',
      'price_pence', 9500, 'vat_rate_bp', 2000,
      'description', 'Two hours in the thermal suite and a Swedish massage.',
      'inclusions', 'Robe and slippers, herbal tea in the relaxation room.',
      'items', jsonb_build_array(v_session, v_massage)));
  exception when others then
    raise warning 'demo spa booking set-up skipped: %', sqlerrm;
    v_rose := null; v_thermal := null; v_couples := null; v_session := null;
  end;
  perform public.spa_set_therapist_treatments(p_org, v_t1, array_remove(array[v_massage, v_facial, v_hot, v_couples], null));
  perform public.spa_set_therapist_treatments(p_org, v_t2, array_remove(array[v_massage, v_hot, v_mani, v_couples], null));
  perform public.spa_publish_consent_form(p_org, p_a, 'Treatment consent',
    'I have told my therapist about anything that may affect my treatment, and I agree to the treatment described to me. I can stop the treatment at any time.');
  perform public.spa_publish_consult_form(p_org, p_a,
    '[{"id":"q1","text":"Are you pregnant or could you be?","type":"yes_no"},
      {"id":"q2","text":"Do you have any allergies or skin sensitivities?","type":"text"},
      {"id":"q3","text":"Have you had a skin treatment or sunburn in the last two weeks?","type":"yes_no"}]'::jsonb);

  -- Today's diary. Bookings are made now and dated to the build day; statuses earlier in the day
  -- are set as the therapist would have set them.
  for p in select * from (values
      (1, v_t1, v_r1, v_massage, time '09:30', 'Grace Holloway', '214', 'completed', true),
      (2, v_t1, v_r1, v_facial, time '11:00', 'Priya Nair', '108', 'checked_in', true),
      (3, v_t1, v_r1, v_hot, time '14:00', 'Tom Ashworth', 'Day guest', 'booked', false),
      (4, v_t2, v_r2, v_massage, time '11:30', 'Hannah Clarke', '305', 'no_show', false),
      (5, v_t2, v_nail, v_mani, time '13:00', 'Ellie Brooks', '221', 'booked', false),
      (6, v_t2, v_r2, v_hot, time '16:00', 'Marcus Webb', '117', 'cancelled', false),
      (7, v_t2, v_r2, v_massage, time '17:45', 'Sofia Romano', 'Day guest', 'booked', false)
    ) x(n, ther, room, tr, st, guest, stay, status, consent)
  loop
    at_ := (v_today + p.st) at time zone 'Europe/London';
    v_id := public.spa_book(p_org, p_a, p.tr, p.ther, p.room, at_, p.guest, p.stay);
    if p.consent then
      perform public.spa_record_consent(p_org, v_id, true);
    end if;
    if p.status <> 'booked' then
      if p.status = 'completed' then
        perform public.spa_set_status(p_org, v_id, 'checked_in');
      end if;
      perform public.spa_set_status(p_org, v_id, p.status);
    end if;
  end loop;

  -- The practice booking system: one booking in the Willow Room at 14:30 (a clash with the hot
  -- stone massage) and one with a code Taventra does not know.
  insert into public.integration_connections (organisation_id, location_id, provider, kind, status)
  values (p_org, p_a, 'mock_spa_booking', 'spa_booking', 'active') returning id into v_conn;
  perform public.spa_import(p_org, v_conn, p_a, jsonb_build_array(
    jsonb_build_object('externalId', 'DEMO-SPA-1', 'date', v_today::text, 'start', '14:30', 'minutes', 60,
                       'treatmentCode', 'MAS60', 'status', 'booked', 'roomRef', 'Willow Room'),
    jsonb_build_object('externalId', 'DEMO-SPA-2', 'date', v_today::text, 'start', '15:30', 'minutes', 30,
                       'treatmentCode', 'SCALP30', 'status', 'booked')));

  -- Spa booking Phase 1 (22/12/2026): a gift voucher, a thermal session paid with it, a couples
  -- booking for tomorrow charged to the room, and a waitlist guest who matches the cancelled hot stone
  -- massage at 16:00 (the Action Centre shows the match while that slot is still ahead). Its own block.
  if v_couples is not null then
    begin
      v_code := public.spa_issue_voucher(p_org, jsonb_build_object('location_id', p_a, 'kind', 'value',
        'value_pence', 5000, 'purpose', 'multi', 'expires_on', (v_today + 365)::text,
        'buyer_name', 'Daniel Hart')) ->> 'code';
      perform public.spa_book_booking(p_org, p_a, jsonb_build_object('guest_name', 'Amelia Hart',
        'guest_stay_ref', 'Day guest', 'payment', 'desk', 'source', 'desk', 'voucher_code', v_code,
        'lines', jsonb_build_array(jsonb_build_object('treatment_id', v_session, 'room_id', v_thermal,
          'starts_at', (v_today + time '10:00') at time zone 'Europe/London'))));
      perform public.spa_book_booking(p_org, p_a, jsonb_build_object('guest_name', 'Olivia Carter',
        'guest_email', 'olivia.carter@guests.oakmere-demo.test', 'guest_stay_ref', '412', 'payment', 'room_charge',
        'source', 'phone', 'notes', 'Anniversary: two glasses of water in the room, please.',
        'lines', jsonb_build_array(jsonb_build_object('treatment_id', v_couples, 'room_id', v_rose,
          'therapist_ids', jsonb_build_array(v_t1, v_t2), 'guest_label', 'Olivia Carter',
          'starts_at', (v_today + 1 + time '11:00') at time zone 'Europe/London'))));
      perform public.spa_save_waitlist(p_org, null, p_a, jsonb_build_object('on_date', v_today::text,
        'treatment_id', v_hot, 'earliest', '15:00', 'latest', '18:00', 'guest_name', 'Ruth Okafor',
        'notes', 'Staying in room 209 until Friday.'));
    exception when others then
      raise warning 'demo spa booking diary skipped: %', sqlerrm;
    end;
  end if;

  perform set_config('request.jwt.claims', json_build_object('sub', v_login, 'role', 'authenticated')::text, true);
end;
$function$;
revoke all on function private.demo_spa_diary(uuid,uuid,jsonb) from public, anon, authenticated;

CREATE OR REPLACE FUNCTION private.demo_events_people(p_org uuid, p_a uuid, p_users jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  c_domain constant text := '@team.oakmere-demo.test';
  v_login text := p_users ->> 'login';
  v_today date := private.org_today(p_org);
  v_dep uuid;
  v_role uuid;
  v_u uuid;
  v_m uuid;
  d int;
  i int := 0;
  p record;
begin
  if v_login is null then
    return;
  end if;

  select id into v_dep from public.departments
  where organisation_id = p_org and location_id = p_a and name = 'Events';
  if v_dep is null then
    insert into public.departments (organisation_id, location_id, name, kind, colour)
    values (p_org, p_a, 'Events', 'events', 'green') returning id into v_dep;
  else
    update public.departments set kind = 'events', colour = 'green' where id = v_dep;
  end if;

  if exists (select 1 from auth.users where email = 'events-team-1' || c_domain) then
    return;
  end if;

  select id into v_role from public.roles where organisation_id = p_org and key = 'team_member';
  for p in select * from (values ('Priya Castell', 'Events Manager', time '10:00', time '18:30', 2000),
                                 ('Tom Ashdown', 'Events Coordinator', time '12:00', time '20:30', 900),
                                 ('Grace Mbeki', 'Events Supervisor', time '15:00', time '23:30', 420))
                          x(full_name, title, s, e, days_in)
  loop
    i := i + 1;
    v_u := gen_random_uuid();
    insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, raw_app_meta_data,
                            raw_user_meta_data, created_at, updated_at)
    values (v_u, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
            'events-team-' || i || c_domain, now(), '{"provider":"email","providers":["email"]}',
            jsonb_build_object('full_name', p.full_name), now(), now());
    insert into public.memberships (organisation_id, user_id, role_id)
    values (p_org, v_u, v_role) returning id into v_m;
    insert into public.employee_assignments (organisation_id, membership_id, location_id, department_id, job_title, is_primary)
    values (p_org, v_m, p_a, v_dep, p.title, true);
    insert into public.staff_profiles (membership_id, organisation_id, job_title, employment_type, start_date)
    values (v_m, p_org, p.title, 'full_time', v_today - p.days_in);
    -- Five shifts in the next seven days, each person with two different days off.
    for d in 0..6 loop
      continue when (d + i) % 7 in (5, 6);
      insert into public.shifts (organisation_id, location_id, department_id, membership_id, starts_at, ends_at,
                                 break_minutes, role_label, status, created_by)
      values (p_org, p_a, v_dep, v_m, (v_today + d + p.s) at time zone 'Europe/London',
              (v_today + d + p.e) at time zone 'Europe/London', 30, p.title, 'published', v_login::uuid);
    end loop;
  end loop;
end;
$function$;
revoke all on function private.demo_events_people(uuid,uuid,jsonb) from public, anon, authenticated;

CREATE OR REPLACE FUNCTION private.demo_staff_and_guest(p_org uuid, p_a uuid, p_users jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  c_domain constant text := '%@team.oakmere-demo.test';
  v_login uuid := (p_users ->> 'login')::uuid;
  v_today date := private.org_today(p_org);
  v_m uuid;
  v_type uuid;
  v_cert uuid;
  v_dep uuid;
  v_issue uuid;
  p record;
begin
  if v_login is null then
    return;
  end if;

  -- Second departments. The first department stays the home and main one.
  for p in select * from (values ('Callum Ward', 'Bar'), ('Maya Ali', 'Restaurant'),
                                 ('Ellie Collins', 'Reception'), ('Grace Mbeki', 'Restaurant'))
                          x(full_name, dept)
  loop
    select m.id into v_m from public.memberships m
    join public.profiles pr on pr.id = m.user_id join auth.users u on u.id = m.user_id
    where m.organisation_id = p_org and pr.full_name = p.full_name and u.email like c_domain
    order by m.id limit 1;
    select d.id into v_dep from public.departments d
    where d.organisation_id = p_org and d.location_id = p_a and d.name = p.dept;
    continue when v_m is null or v_dep is null;
    update public.employee_assignments ea set is_main_department = true
    where ea.id = (select e.id from public.employee_assignments e
                   where e.membership_id = v_m and e.location_id = p_a and e.department_id is not null
                   order by e.is_primary desc, e.created_at, e.id limit 1)
      and not exists (select 1 from public.employee_assignments e
                      where e.membership_id = v_m and e.location_id = p_a and e.is_main_department);
    insert into public.employee_assignments (organisation_id, membership_id, location_id, department_id)
    select p_org, v_m, p_a, v_dep
    where not exists (select 1 from public.employee_assignments e
                      where e.membership_id = v_m and e.location_id = p_a and e.department_id = v_dep);
  end loop;

  -- Courses to do: days from today until due; done_ago = days since the certificate was issued.
  for p in select * from (values
      ('Kwame Clarke',   'Level 2 Food Safety and Hygiene', 'Level 2 Food Safety and Hygiene', -6,   null::int),
      ('Callum Ward',    'Allergen Awareness',              'Allergen Awareness',               9,   null),
      ('Niamh Evans',    'Personal Licence (alcohol)',      'Personal Licence (alcohol)',       28,  null),
      ('Grace Mbeki',    'Wedding and banqueting service',  null,                               21,  null),
      ('Holly Shaw',     'Manual Handling',                 'Manual Handling',                  -2,  12),
      ('Marcus Cooper',  'Emergency First Aid at Work',     'Emergency First Aid at Work',      5,   3))
                          x(full_name, course, type_name, due_in, done_ago)
  loop
    select m.id into v_m from public.memberships m
    join public.profiles pr on pr.id = m.user_id join auth.users u on u.id = m.user_id
    where m.organisation_id = p_org and pr.full_name = p.full_name and u.email like c_domain
    order by m.id limit 1;
    continue when v_m is null;
    select q.id into v_type from public.qualification_types q
    where q.organisation_id = p_org and q.name = p.type_name;
    v_cert := null;
    if p.done_ago is not null then
      insert into public.certificates (organisation_id, membership_id, name, issuer, issued_on, expires_on,
                                       qualification_type_id, created_by)
      values (p_org, v_m, p.course, 'Example Training Ltd', v_today - p.done_ago,
              v_today - p.done_ago + 1095, v_type, v_login)
      returning id into v_cert;
    end if;
    insert into public.assigned_qualifications (organisation_id, membership_id, name, provider, due_on,
                                                qualification_type_id, certificate_id, created_by)
    values (p_org, v_m, p.course, 'Example Training Ltd', v_today + p.due_in, v_type, v_cert, v_login);
  end loop;

  -- Guest complaints put right this week.
  for p in select * from (values
      ('Main course arrived cold', 'Restaurant', 'restaurant', 'food_quality', array['apology', 'replacement'], 0,    'happy',     1),
      ('Long wait for the bill',   'Restaurant', 'restaurant', 'wait_time',    array['apology', 'discount'],    1200, 'happy',     2),
      ('Noise from the bar below', 'Reception',  'rooms',      'noise',        array['apology', 'room_move'],   0,    'happy',     3),
      ('Long wait at the bar',     'Bar',        'bar',        'wait_time',    array['apology', 'free_item'],   850,  'not_happy', 4))
                          x(title, dept, area, cause, recovery, cost, outcome, days_ago)
  loop
    select d.id into v_dep from public.departments d
    where d.organisation_id = p_org and d.location_id = p_a and d.name = p.dept;
    insert into public.incident_reports (organisation_id, location_id, department_id, kind, severity, title, reported_by)
    values (p_org, p_a, v_dep, 'guest', 'low', p.title, v_login) returning id into v_issue;
    insert into public.guest_recoveries (incident_id, organisation_id, location_id, department_id, area, cause,
                                         recovery, cost_pence, outcome, handled_by)
    values (v_issue, p_org, p_a, v_dep, p.area, p.cause, p.recovery, p.cost, p.outcome, v_login);
    update public.incident_reports
    set status = 'resolved', resolution_notes = 'Put right with the guest at the time.' where id = v_issue;
    update public.incident_reports
    set reported_at = now() - make_interval(days => p.days_ago, hours => 1),
        resolved_at = now() - make_interval(days => p.days_ago) where id = v_issue;
  end loop;
end;
$function$;
revoke all on function private.demo_staff_and_guest(uuid,uuid,jsonb) from public, anon, authenticated;

CREATE OR REPLACE FUNCTION private.spa_online_location(p_slug text)
 RETURNS TABLE(organisation_id uuid, location_id uuid)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select s.organisation_id, s.location_id
  from public.spa_settings s
  join public.organisations o on o.id = s.organisation_id and o.archived_at is null and o.suspended_at is null
  join public.locations l on l.id = s.location_id and l.archived_at is null
  where s.online_slug = p_slug and s.online_enabled and private.module_enabled(s.organisation_id, 'spa');
$function$;
revoke all on function private.spa_online_location(text) from public, anon, authenticated;

CREATE OR REPLACE FUNCTION private.ev_online_location(p_slug text)
 RETURNS TABLE(organisation_id uuid, location_id uuid)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select s.organisation_id, s.location_id
  from public.ev_online_settings s
  join public.organisations o on o.id = s.organisation_id and o.archived_at is null and o.suspended_at is null
  join public.locations l on l.id = s.location_id and l.archived_at is null
  where s.slug = p_slug and s.enabled and private.module_enabled(s.organisation_id, 'events');
$function$;
revoke all on function private.ev_online_location(text) from public, anon, authenticated;

CREATE OR REPLACE FUNCTION private.demo_spa_online(p_org uuid, p_a uuid, p_login uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_today date := private.org_today(p_org);
  v_dep uuid;
  v_key text;
  v_at timestamptz;
  p record;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_login, 'role', 'authenticated')::text, true);
  select department_id into v_dep from public.spa_settings where location_id = p_a and organisation_id = p_org;

  -- Two weeks of shifts, two days off a week each, so guests find times. A new shift is always a draft: publish after.
  insert into public.shifts (organisation_id, location_id, department_id, membership_id, starts_at, ends_at,
                             break_minutes, role_label, status, created_by)
  select p_org, p_a, v_dep, t.membership_id,
         (d.day::date + case when t.n = 1 then time '09:00' else time '11:00' end) at time zone 'Europe/London',
         (d.day::date + case when t.n = 1 then time '17:30' else time '19:30' end) at time zone 'Europe/London',
         30, 'Spa Therapist', 'draft', p_login
  from (select m.membership_id, row_number() over (order by u.email) as n
        from (select distinct x.membership_id from public.spa_therapist_treatments x where x.organisation_id = p_org) m
        join public.memberships ms on ms.id = m.membership_id
        join auth.users u on u.id = ms.user_id) t
  cross join generate_series(v_today + 1, v_today + 13, interval '1 day') d(day)
  where t.n <= 2 and extract(isodow from d.day)::integer not in (t.n * 2 - 1, t.n * 2)
    and not exists (select 1 from public.shifts s where s.membership_id = t.membership_id
                    and (s.starts_at at time zone 'Europe/London')::date = d.day::date);
  update public.shifts set status = 'published', published_at = now()
  where organisation_id = p_org and department_id = v_dep and role_label = 'Spa Therapist' and status = 'draft';

  update public.spa_treatments set online = true
  where organisation_id = p_org and location_id = p_a and price_pence > 0 and archived_at is null;
  update public.spa_packages set online = true
  where organisation_id = p_org and location_id = p_a and archived_at is null;
  -- a rebuilt demo is a new business: it takes back the name its last build left
  delete from private.spa_online_slugs n where n.slug = 'oakmere-spa' and n.organisation_id is null;
  perform public.spa_save_online(p_org, p_a, jsonb_build_object('enabled', true, 'slug', 'oakmere-spa',
    'phone', '020 7946 0117', 'privacy_url', 'https://www.example.com/privacy', 'days_ahead', 60,
    'policy_text', 'Please arrive 15 minutes before your treatment. Tell us as early as you can if your plans change.'));

  -- Two requests waiting for an answer, at the first times a guest would be offered.
  for p in select * from (values ('Swedish massage', 2, 'Charlotte Reed', 'charlotte.reed@guests.oakmere-demo.test'),
                                 ('Signature facial', 3, 'James Okoro', 'james.okoro@guests.oakmere-demo.test')
                         ) x(treatment, ahead, guest, email)
  loop
    select 't:' || t.id into v_key from public.spa_treatments t
    where t.organisation_id = p_org and t.location_id = p_a and t.name = p.treatment and t.archived_at is null;
    select s.starts into v_at
    from generate_series(v_today + p.ahead, v_today + 13, interval '1 day') d(day)
    cross join lateral unnest(private.spa_online_starts('oakmere-spa', d.day::date, v_key, 1, now())) s(starts)
    order by s.starts limit 1;
    if v_at is not null then
      perform private.spa_book_core(p_org, p_a, jsonb_build_object('guest_name', p.guest, 'guest_email', p.email,
        'guest_phone', '020 7946 0118', 'payment', 'unpaid',
        'lines', private.spa_online_allot(p_org, p_a, v_key, 1, v_at)), 'online', 'requested');
    end if;
  end loop;
end;
$function$;
revoke all on function private.demo_spa_online(uuid,uuid,uuid) from public, anon, authenticated;

CREATE OR REPLACE FUNCTION private.demo_event_enquiries(p_org uuid, p_a uuid, p_login uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_today date := private.org_today(p_org);
  p record;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_login, 'role', 'authenticated')::text, true);
  -- a rebuilt demo is a new business: it takes back the name its last build left
  delete from private.ev_online_slugs n where n.slug = 'oakmere-events' and n.organisation_id is null;
  perform public.ev_save_online(p_org, p_a, jsonb_build_object('enabled', true, 'slug', 'oakmere-events',
    'phone', '020 7946 0117', 'privacy_url', 'https://www.example.com/privacy',
    'intro', 'Tell us what you are planning and we will come back to you.'));
  for p in select * from (values
    ('party', 92, true, time '19:00', 70, 'Jamie Marlow', 'jamie.marlow', null, 'A 50th birthday with a buffet and a small dance floor.', 2),
    ('conference', 83, false, time '09:00', 40, 'Robin Fern', 'robin.fern', 'Fernhill Training Ltd', 'One day, 09:00 to 17:00. We need a screen and lunch.', 5),
    ('wedding', 85, false, null, 95, 'Ash Pryce', 'ash.pryce', null, 'Our families are travelling, so the date is fixed.', 26)
  ) x(kind, ahead, flexible, starts, guests, name, email, company, message, hours_ago)
  loop
    insert into public.ev_enquiries (organisation_id, location_id, ref, event_type, wanted_on, date_flexible, start_time,
      guests, name, email, phone, company, message, created_at)
    values (p_org, p_a, private.ev_new_ref(p_org), p.kind, v_today + p.ahead, p.flexible, p.starts, p.guests, p.name,
      p.email || '@guests.oakmere-demo.test', '020 7946 0118', p.company, p.message, now() - make_interval(hours => p.hours_ago));
  end loop;
end;
$function$;
revoke all on function private.demo_event_enquiries(uuid,uuid,uuid) from public, anon, authenticated;

CREATE OR REPLACE FUNCTION private.ev_document_by_token(p_token text)
 RETURNS TABLE(document_id uuid, event_id uuid)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select d.id, d.event_id
  from private.ev_document_links k
  join public.ev_documents d on d.id = k.document_id
  join public.organisations o on o.id = d.organisation_id and o.archived_at is null and o.suspended_at is null
  where p_token ~ '^[A-Za-z0-9_-]{43}$'
    and k.token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex')
    and private.module_enabled(d.organisation_id, 'events');
$function$;
revoke all on function private.ev_document_by_token(text) from public, anon, authenticated;

CREATE OR REPLACE FUNCTION private.cleanup_demos(p_limit integer DEFAULT 20, p_max_time interval DEFAULT '00:00:20'::interval)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_start timestamptz := clock_timestamp();
  v_ids uuid[];
  v_id uuid;
  n integer := 0;
begin
  select coalesce(array_agg(x.id order by x.demo_expires_at), '{}') into v_ids
  from (
    select o.id, o.demo_expires_at from public.organisations o
    where o.is_demo and o.demo_expires_at < now()
    order by o.demo_expires_at
    limit p_limit
    for update skip locked
  ) x;
  foreach v_id in array v_ids loop
    exit when clock_timestamp() - v_start >= p_max_time;
    -- One demo that cannot be deleted must not keep the rest. It is tried again next time.
    begin
      delete from public.organisations where id = v_id;
      delete from public.audit_logs where organisation_id = v_id;
      n := n + 1;
    exception when others then
      raise warning 'demo % not deleted: %', v_id, sqlerrm;
    end;
  end loop;

  select coalesce(array_agg(x.id), '{}') into v_ids
  from (
    select u.id from auth.users u
    where u.is_anonymous and u.created_at < now() - interval '25 hours'
      and not exists (select 1 from public.memberships m where m.user_id = u.id)
    order by u.created_at
    limit p_limit * 10
  ) x;
  foreach v_id in array v_ids loop
    exit when clock_timestamp() - v_start >= p_max_time;
    -- The lock start_demo() takes: an account that is starting a demo right now is left alone,
    -- and one that has just finished is seen by the second look at its memberships.
    if pg_try_advisory_xact_lock(hashtextextended('start_demo:' || v_id::text, 0)) then
      begin
        delete from auth.users u
        where u.id = v_id and not exists (select 1 from public.memberships m where m.user_id = u.id);
      exception when others then
        raise warning 'demo account % not deleted: %', v_id, sqlerrm;
      end;
    end if;
  end loop;
  return n;
end;
$function$;
revoke all on function private.cleanup_demos(integer,interval) from public, anon, authenticated;

CREATE OR REPLACE FUNCTION private.keep_demo_login_out()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if exists (select 1 from private.showcase_demo d where d.login_user_id = new.user_id)
    and not exists (select 1 from public.organisations o where o.id = new.organisation_id and o.is_demo) then
    raise exception 'This is the sign-in of the example business, which many people use. It cannot join a real business. Use your own email address.' using errcode = 'P0001';
  end if;
  return new;
end;
$function$;
revoke all on function private.keep_demo_login_out() from public, anon, authenticated;

CREATE OR REPLACE FUNCTION private.demo_hr(p_org uuid, p_login uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  o constant uuid := p_org;
  a uuid; b uuid; v_hr uuid; v_hr2 uuid; m_hr uuid; m_hr2 uuid; m_login uuid;
  -- name -> membership, name -> user, position -> id
  mem jsonb; usr jsonb; pos jsonb;
  v_today constant date := private.org_today(p_org);
  m1 constant date := date_trunc('month', v_today)::date;
  m0 constant date := (m1 - interval '1 month')::date;
  v uuid; w uuid; j jsonb; r record; n int; v_pence bigint; v_split bigint[]; v_ver int; v_wage int; v_contract jsonb; ans jsonb; v_dep uuid;
  hr_claims text; login_claims text;
begin
  if not exists (select 1 from public.organisations g where g.id = o and g.is_demo) then raise exception 'Only for the demo'; end if;
  select l.id into strict a from public.locations l where l.organisation_id = o and l.name = 'Oakmere House';
  select l.id into strict b from public.locations l where l.organisation_id = o and l.name = 'Oakmere Brasserie';
  insert into public.organisation_modules (organisation_id, module_key) values (o, 'hr_pay') on conflict do nothing;

  -- 1. Two people in HR. Like the rest of the team they have no password.
  for r in select * from (values ('hr1', 'Harriet Cole', 'HR Manager', date '2023-03-06'), ('hr2', 'Marcus Bell', 'HR Assistant', date '2024-09-02')) x(code, name, title, since) loop
    insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
    values (gen_random_uuid(), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', r.code || '@team.oakmere-demo.test', now(), '{"provider":"email","providers":["email"]}',
      jsonb_build_object('full_name', r.name), now(), now()) returning id into v;
    insert into public.profiles (id, full_name) values (v, r.name) on conflict (id) do update set full_name = excluded.full_name;
    insert into public.memberships (organisation_id, user_id, role_id, starts_on) select o, v, q.id, r.since from public.roles q where q.organisation_id = o and q.key = 'hr_payroll' returning id into w;
    insert into public.employee_assignments (organisation_id, membership_id, location_id, job_title, is_primary) values (o, w, a, r.title, true);
    if r.code = 'hr1' then v_hr := v; m_hr := w; else v_hr2 := v; m_hr2 := w; end if;
  end loop;
  hr_claims := json_build_object('sub', v_hr, 'role', 'authenticated', 'aal', 'aal2')::text;
  login_claims := json_build_object('sub', p_login, 'role', 'authenticated', 'aal', 'aal2')::text;
  select jsonb_object_agg(p.full_name, m.id), jsonb_object_agg(p.full_name, m.user_id) into mem, usr
  from public.memberships m join public.profiles p on p.id = m.user_id where m.organisation_id = o and m.deleted_at is null;
  select m.id into strict m_login from public.memberships m where m.organisation_id = o and m.user_id = p_login;
  select jsonb_object_agg(q.name, q.id) into pos from public.job_positions q where q.organisation_id = o and q.archived_at is null;

  -- 2. HR set-up
  perform set_config('request.jwt.claims', hr_claims, true);
  perform public.hr_save_setup(o, (public.hr_setup(o) ->> 'version')::int, jsonb_build_object(
    'report_readers', jsonb_build_array(m_hr, m_hr2), 'outside_name', 'Example adviser (made up)', 'outside_phone', '01632 960145',
    'dpia', jsonb_build_object('cases', v_today - 60, 'accidents', v_today - 60, 'surveys', v_today - 60, 'applicants', v_today - 60, 'changes', v_today - 60),
    'parts', '{"cases": true, "accidents": true, "surveys": true, "applicants": true, "changes": true}'::jsonb,
    'tips_by', 'we', 'tips_way', 'hours', 'one_to_one_every_weeks', 6,
    'help_lines', '[{"name": "Example staff helpline (made up)", "phone": "01632 960177", "web": ""}]'::jsonb,
    'key_figures', jsonb_build_object(pos ->> 'Waitress', '["checks_on_time", "procedures_read", "certificates_in_date"]'::jsonb, pos ->> 'Waiter', '["checks_on_time", "procedures_read", "certificates_in_date"]'::jsonb)));
  perform public.hr_save_listening(o, '{"thanks": true, "activities": true, "well_being": true, "ask_hr": true}');
  perform public.hr_save_union_details(o, 0, 'Oakmere House Hotel & Brasserie (example)', '[]', '[]');

  -- 3. Letters: two to sign (one for the shared sign-in, so that a visitor sees how it looks), one signed
  v_contract := jsonb_build_object('title', 'Contract of employment (example)', 'employer', 'Oakmere House Hotel & Brasserie (example)', 'employer_address', '1 Example Lane, Oakmere',
    'items', jsonb_build_array(
      jsonb_build_object('key', 'job', 'label', 'Job', 'value', 'Operations Director'), jsonb_build_object('key', 'first_day', 'label', 'First day', 'value', to_char(v_today - 1460, 'DD/MM/YYYY')),
      jsonb_build_object('key', 'earlier_job', 'label', 'Earlier job that counts', 'value', 'None'), jsonb_build_object('key', 'pay', 'label', 'Pay', 'value', '£52,000 a year, paid each month'),
      jsonb_build_object('key', 'hours', 'label', 'Hours and days', 'value', '40 hours a week, five days out of seven'), jsonb_build_object('key', 'holiday', 'label', 'Holiday', 'value', '28 days a year, public holidays included'),
      jsonb_build_object('key', 'place', 'label', 'Place of work', 'value', 'Oakmere House and Oakmere Brasserie'), jsonb_build_object('key', 'length', 'label', 'How long the job lasts', 'value', 'Permanent'),
      jsonb_build_object('key', 'probation', 'label', 'Probation', 'value', 'None'), jsonb_build_object('key', 'benefits', 'label', 'Benefits', 'value', 'Meals on shift')),
    'sections', '[{"heading": "About this letter", "text": "This is an example letter in a made-up business. Signing it means nothing."}]'::jsonb);
  v := public.hr_save_letter(null, m_login, 'contract', v_contract, null);
  perform public.hr_send_letter(v, public.hr_letter(v) ->> 'fingerprint');
  v := public.hr_save_letter(null, (mem ->> 'Zara Robinson')::uuid, 'change', jsonb_build_object('title', 'Change to your hours', 'employer', 'Oakmere House Hotel & Brasserie (example)',
    'sections', jsonb_build_array(jsonb_build_object('heading', 'What changes', 'text', 'From ' || to_char(m1 + interval '2 months', 'DD/MM/YYYY') || ' you work 35 hours a week instead of 40, as you asked. Everything else stays the same.'))), null);
  perform public.hr_send_letter(v, public.hr_letter(v) ->> 'fingerprint');
  v := public.hr_save_letter(null, (mem ->> 'George Lewis')::uuid, 'other', jsonb_build_object('title', 'Your new locker and uniform', 'employer', 'Oakmere House Hotel & Brasserie (example)',
    'sections', '[{"heading": "", "text": "You have locker 14 and two sets of uniform. Please hand them back when you leave."}]'::jsonb), null);
  j := public.hr_send_letter(v, public.hr_letter(v) ->> 'fingerprint');
  perform set_config('request.jwt.claims', json_build_object('sub', usr ->> 'George Lewis', 'role', 'authenticated', 'amr', json_build_array(json_build_object('method', 'password', 'timestamp', extract(epoch from now())::bigint)))::text, true);
  perform public.hr_sign_letter(v, public.hr_my_letter(v) ->> 'fingerprint', 'George Lewis');

  -- 4. Goals, a talk, feedback and what somebody would like to be
  perform set_config('request.jwt.claims', login_claims, true);
  w := public.hr_add_goal(o, 'business', null, null, null, 'Guests rate us 4.6 or better', (v_today + interval '6 months')::date);
  perform public.hr_update_goal(w, 'on_the_way', null, null);
  perform public.hr_add_goal(o, 'person', m_login, null, null, 'Visit both properties every week', v_today + 90);
  perform set_config('request.jwt.claims', json_build_object('sub', usr ->> 'Hannah Nowak', 'role', 'authenticated', 'aal', 'aal2')::text, true);
  select d.id into strict v_dep from public.departments d where d.organisation_id = o and d.location_id = a and d.name = 'Restaurant';
  perform public.hr_add_goal(o, 'team', null, a, v_dep, 'Offer dessert at every table', v_today + 60, w);
  v := public.hr_add_goal(o, 'person', (mem ->> 'Zara Robinson')::uuid, null, null, 'Run a section on a Saturday', v_today + 45, w);
  perform public.hr_update_goal(v, 'on_the_way', null, 'Two good Fridays already.');
  perform public.hr_add_goal(o, 'person', (mem ->> 'Zara Robinson')::uuid, null, null, 'Learn the new wine list', v_today + 30);
  w := public.hr_write_up((mem ->> 'Zara Robinson')::uuid, null, 'one_to_one', v_today - 20, 'We talked about running a section alone. Next step: one Friday with Ryan beside you.');
  perform public.hr_say_feedback((mem ->> 'Zara Robinson')::uuid, 'Table 12 asked for you by name. Well done.');
  perform public.hr_plan_meeting((mem ->> 'Zara Robinson')::uuid, 'one_to_one', (v_today + 8 + time '15:00') at time zone 'Europe/London');
  perform public.hr_add_step((mem ->> 'Zara Robinson')::uuid, 'Two shifts beside the Assistant Restaurant Manager', v_today + 40, null);
  perform set_config('request.jwt.claims', json_build_object('sub', usr ->> 'Zara Robinson', 'role', 'authenticated')::text, true);
  perform public.hr_meeting_say(w, 'I would like to learn the wine list too.');
  perform public.hr_save_wish((mem ->> 'Zara Robinson')::uuid, (pos ->> 'Assistant Restaurant Manager')::uuid);

  -- 5. A career path, and who could take over
  perform set_config('request.jwt.claims', login_claims, true);
  perform public.hr_save_position(o, (pos ->> 'Waitress')::uuid, '{}', array[(pos ->> 'Assistant Restaurant Manager')::uuid]);
  perform public.hr_save_position(o, (pos ->> 'Assistant Restaurant Manager')::uuid, '{}', array[(pos ->> 'Restaurant Manager')::uuid]);
  perform set_config('request.jwt.claims', hr_claims, true);
  perform public.hr_save_successor(o, null, (pos ->> 'Restaurant Manager')::uuid, a, (mem ->> 'Ryan Murphy')::uuid, 'Ready in about a year. Has covered two weeks already.');

  -- 6. Pay: rates, bands, payroll numbers and bonuses. Amounts sit above the adult minimum wage of the day.
  select x.adult_pence into strict v_wage from private.minimum_wage_on(null, false, null, v_today + 120) x;
  n := 0;
  for r in select m.id, s.job_title, s.employment_type, m.user_id from public.memberships m join public.staff_profiles s on s.membership_id = m.id
           where m.organisation_id = o and m.status in ('active', 'suspended') and m.deleted_at is null and m.id not in (m_hr, m_login) order by m.status = 'suspended', m.starts_on, m.id loop
    n := n + 1;
    perform public.hr_save_personal(r.id, jsonb_build_object('payroll_id', 'OAK' || lpad(n::text, 3, '0')), null);
    if r.job_title ~ '(Manager|Head Chef|Head Housekeeper)$' and r.job_title !~ '^Assistant' then perform public.pay_set_rate(r.id, 'salary', 3200000 + (n % 5) * 50000, m0, null);
    else perform public.pay_set_rate(r.id, 'hourly', v_wage + 15 + (n % 6) * 12 + case when r.job_title ~ '(Sous|Partie|Supervisor|Head|Assistant)' then 150 else 0 end, m0, null); end if;
  end loop;
  perform public.pay_save_band(o, (pos ->> x.name)::uuid, null, 'hourly', v_wage + x.lo, v_wage + x.hi, m0) from (values ('Room Attendant', 10, 90), ('Waiter', 10, 90), ('Waitress', 10, 90), ('Chef de Partie', 120, 260)) x(name, lo, hi);
  v := public.pay_ask((mem ->> 'Kieran Turner')::uuid, 'bonus', 15000, v_today, 'Covered two nights on reception at short notice');
  perform public.pay_ask((mem ->> 'Grace Thompson')::uuid, 'bonus', 20000, v_today, 'Trained two new chefs');
  perform public.pay_ask((mem ->> 'Adam Baker')::uuid, 'bonus', 25000, v_today, 'Ran the linen count for a month');
  perform set_config('request.jwt.claims', login_claims, true);
  perform public.pay_decide(v, (select q.version from private.pay_requests q where q.id = v), 'approve', null);

  -- 7. Last month's tips of the Brasserie: the same total as its daily closes in Finance
  perform set_config('request.jwt.claims', hr_claims, true);
  perform public.pay_save_tip_policy(o, 'How we share tips (example)', null, v_today - 120, v_today - 100, 'Most people wanted the hours to decide. Kitchen and front of house share together.', v_today - 90, v_today + 900);
  select coalesce(nullif(sum(q.pence), 0), 328000) into v_pence from private.fin_day_other q where q.organisation_id = o and q.location_id = b and q.kind = 'tips' and q.day >= m0 and q.day < m1;
  v := public.pay_tips_start(o, b, m0, v_pence);
  select jsonb_agg(jsonb_build_object('membership_id', x.id, 'minutes', x.minutes, 'pence', 0) order by x.id), private.tip_split(v_pence, array_agg(x.minutes::bigint order by x.id)) into strict j, v_split
  from (select m.id, case coalesce(s.employment_type, '') when 'full_time' then 9600 when 'part_time' then 5400 else 2700 end + (row_number() over (order by m.id))::int * 60 as minutes
        from public.memberships m join public.employee_assignments e on e.membership_id = m.id and e.location_id = b left join public.staff_profiles s on s.membership_id = m.id join public.roles q on q.id = m.role_id
        where m.organisation_id = o and m.status = 'active' and q.key <> 'general_manager' and m.id not in (select t.membership_id from private.tip_people(o, b, m0) t)) x;
  select jsonb_agg(x.e || jsonb_build_object('pence', v_split[x.i::int]) order by x.i) into strict j from jsonb_array_elements(j) with ordinality x(e, i);
  perform public.pay_tips_save(v, (select t.version from private.tip_periods t where t.id = v), jsonb_build_object('pence', v_pence::text, 'paid_how', 'payroll', 'reason', 'Example hours, typed in from the paper rota',
    'basis', (select private.tip_basis(t) from private.tip_periods t where t.id = v), 'shares', j), true);

  -- 8. Benefits
  for r in select * from (values ('pension', 'Workplace pension', 'Example Pensions (made up)', 'The pension provider and payroll decide who must join.', 'Everybody'),
      ('meals', 'Meals on shift', null, 'One hot meal on every shift of six hours or more.', 'Everybody'), ('discount', 'Half price at the Brasserie', null, 'For you and one guest, Monday to Thursday.', 'After three months')) x(kind, name, provider, about, who) loop
    v := public.hr_save_benefit(o, null, null, jsonb_build_object('kind', r.kind, 'name', r.name, 'provider', r.provider, 'about', r.about, 'who_for', r.who));
    for w in select q.id from public.memberships q where q.id in (m_login, (mem ->> 'Zara Robinson')::uuid, (mem ->> 'George Lewis')::uuid, (mem ->> 'Adam Baker')::uuid, (mem ->> 'Kieran Turner')::uuid) loop
      perform public.hr_set_benefit_member(v, w, jsonb_build_object('state', case when r.kind = 'discount' and w <> m_login then 'offered' else 'joined' end, 'on_date', v_today - 200));
    end loop;
  end loop;

  -- 9. Surveys: one that is finished, with 12 answers, and one that is open
  v := gen_random_uuid();
  perform public.hr_send_survey(o, jsonb_build_object('title', 'How is work going?', 'ends_on', v_today + 14, 'questions',
    '[{"text": "I know what is expected of me", "kind": "choice"}, {"text": "My rota comes early enough", "kind": "choice"}, {"text": "I can speak to my manager", "kind": "choice"}]'::jsonb), v);
  n := 0;
  for r in select m.user_id from private.hr_survey_people(o, null, null) p join public.memberships m on m.id = p.membership_id order by m.id limit 12 loop
    n := n + 1;
    ans := jsonb_build_array(3 + n % 2, 2 + n % 3, 4 - n % 2);
    perform set_config('request.jwt.claims', json_build_object('sub', r.user_id, 'role', 'authenticated')::text, true);
    perform public.hr_survey_answer(v, ans);
  end loop;
  update private.hr_surveys s set sent_on = v_today - 44, ends_on = v_today - 30 where s.id = v;
  perform private.hr_survey_finish(v);
  delete from public.notifications q where q.organisation_id = o and q.kind = 'hr.survey';
  perform set_config('request.jwt.claims', hr_claims, true);
  perform public.hr_send_survey(o, jsonb_build_object('title', 'Staff meals', 'location_id', a, 'ends_on', v_today + 14, 'questions',
    '[{"text": "I like the staff meals", "kind": "choice"}, {"text": "There is enough time to eat", "kind": "choice"}]'::jsonb), gen_random_uuid());

  -- 10. Thank-yous, activities and Ask HR
  perform public.hr_post_activity(o, jsonb_build_object('title', 'Staff quiz night', 'on', v_today + 12, 'at', '20:00', 'place', 'Oakmere House bar', 'details', 'Teams of four. Friends welcome.', 'location_id', null), gen_random_uuid());
  perform public.hr_post_activity(o, jsonb_build_object('title', 'Walk by the river', 'on', v_today + 25, 'at', '10:30', 'place', 'Meet at the staff door', 'details', 'About two hours, easy path.', 'location_id', null), gen_random_uuid());
  perform set_config('request.jwt.claims', json_build_object('sub', usr ->> 'Ryan Murphy', 'role', 'authenticated')::text, true);
  perform public.hr_send_thanks(o, (mem ->> 'Zara Robinson')::uuid, 'Thank you for staying late on Saturday.', gen_random_uuid());
  perform set_config('request.jwt.claims', json_build_object('sub', usr ->> 'Amelia Roberts', 'role', 'authenticated')::text, true);
  perform public.hr_send_thanks(o, m_login, 'Thank you for your help with the Christmas menus.', gen_random_uuid());
  perform set_config('request.jwt.claims', json_build_object('sub', usr ->> 'Zara Robinson', 'role', 'authenticated')::text, true);
  v := gen_random_uuid();
  perform public.hr_ask(o, 'How many days of holiday can I take over into next year?', v);
  perform set_config('request.jwt.claims', hr_claims, true);
  perform public.hr_question_say(v, 'It is in your contract, under Holiday. Shall we look at it together on Thursday?');
  perform set_config('request.jwt.claims', json_build_object('sub', usr ->> 'George Lewis', 'role', 'authenticated')::text, true);
  perform public.hr_ask(o, 'Where do I send my new address?', gen_random_uuid());

  -- 11. An accident, and one case. The case is about somebody who is not on the team, and only the two people in HR can open it.
  perform set_config('request.jwt.claims', json_build_object('sub', usr ->> 'Ruby Bennett', 'role', 'authenticated')::text, true);
  v := public.hr_report_accident(o, jsonb_build_object('location_id', a, 'severity', 'medium', 'make_safe', 'The floor by the linen lift was wet. It is dry and a sign is up.'),
    jsonb_build_object('happened_on', v_today - 9, 'happened_at', '10:15', 'place', 'Second floor, by the linen lift', 'what_happened', 'Slipped on a wet floor (example).', 'at_work', true,
      'person', jsonb_build_object('user_id', usr ->> 'Adam Baker'), 'person_job', 'Room Attendant', 'injury', 'Bruised wrist', 'injury_kinds', '[]'::jsonb, 'to_hospital', false, 'first_aid', 'Cold pack'));
  perform set_config('request.jwt.claims', hr_claims, true);
  v := public.hr_case_open(o, jsonb_build_object('kind', 'grievance', 'location_id', a, 'about', '[{"name": "Jonah Pike"}]'::jsonb, 'raised_by', '{"name": "Mina Croft"}'::jsonb));
  perform public.hr_case_add_handler(v, v_hr2, 'helps');
  perform public.hr_case_add_note(v, 'Example case with made-up people. Mina says the late shifts were not shared fairly in the summer.');

  -- 12. Hiring: three vacancies (one waits for approval) and 14 applicants
  for r in select * from (values (1, 'Hannah Nowak', 'Waiter', 'Restaurant', 2, '30 hours a week', 'replaces', 'Look after a section, take orders and make guests feel at home.'),
      (2, 'Lewis Davies', 'Room Attendant', 'Housekeeping', 1, '24 hours a week', 'new', 'Clean and prepare bedrooms, and report what needs repair.'),
      (3, 'Jack Fraser', 'Chef de Partie', 'Kitchen', 1, '40 hours a week', 'new', 'Run the larder section.')) x(n, asks, job, dep, places, hours, why, about) loop
    perform set_config('request.jwt.claims', json_build_object('sub', usr ->> r.asks, 'role', 'authenticated', 'aal', 'aal2')::text, true);
    v := public.hr_ask_vacancy(o, null, null, jsonb_build_object('position_id', pos ->> r.job, 'location_id', a, 'department_id', (select d.id from public.departments d where d.organisation_id = o and d.location_id = a and d.name = r.dep),
      'places', r.places, 'hours', r.hours, 'pay_from_pence', v_wage + 15, 'pay_to_pence', v_wage + 90, 'pay_per', 'hour', 'show_pay', true, 'about', r.about, 'why', r.why, 'note', 'Example vacancy', 'on_page', false,
      'score_questions', '["Has done similar work", "Works well with others"]'::jsonb));
    if r.n < 3 then
      perform set_config('request.jwt.claims', login_claims, true);
      perform public.hr_decide_vacancy(v, (select x.version from private.hr_vacancies x where x.id = v), true, null);
      update private.hr_vacancies x set opened_on = v_today - 24 where x.id = v;
      pos := pos || jsonb_build_object('vacancy ' || r.n, v);
    end if;
  end loop;
  for r in select x.*, row_number() over () as i from (values (1, 'Sam Ashby', 'job_board', 'interview'), (1, 'Nia Forrest', 'told_by_staff', 'offer'), (1, 'Luca Marsh', 'walked_in', 'shortlist'), (1, 'Tess Holloway', 'college', 'shortlist'),
      (1, 'Omar Quill', 'job_board', 'new'), (1, 'Ivy Penrose', 'job_board', 'new'), (1, 'Finn Barlow', 'agency', 'new'), (1, 'Rosa Linden', 'job_board', 'not_this_time'), (1, 'Kit Thornbury', 'other', 'withdrew'),
      (2, 'Maja Winslow', 'told_by_staff', 'interview'), (2, 'Theo Garrick', 'job_board', 'shortlist'), (2, 'Anya Beckett', 'job_board', 'new'), (2, 'Joel Farrow', 'walked_in', 'new'), (2, 'Edie Marlow', 'college', 'not_this_time')) x(vac, name, source, stage) loop
    perform set_config('request.jwt.claims', json_build_object('sub', usr ->> case r.vac when 1 then 'Hannah Nowak' else 'Lewis Davies' end, 'role', 'authenticated', 'aal', 'aal2')::text, true);
    v := public.hr_add_applicant((pos ->> ('vacancy ' || r.vac))::uuid, jsonb_build_object('name', r.name, 'email', lower(replace(r.name, ' ', '.')) || '@applicant.example', 'phone', '01632 9602' || lpad(r.i::text, 2, '0'), 'source', r.source));
    if r.stage in ('interview', 'offer') then
      w := public.hr_save_interview(v, null, null, jsonb_build_object('on_date', v_today + case r.stage when 'offer' then -3 else 4 end, 'at_time', '14:30', 'place', 'Oakmere House, front desk',
        'people', jsonb_build_array(mem ->> case r.vac when 1 then 'Hannah Nowak' else 'Lewis Davies' end, mem ->> 'Amelia Roberts')));
    end if;
    if r.stage = 'offer' then
      perform public.hr_give_scores(w, '["Has done similar work", "Works well with others"]', '[{"score": 4}, {"score": 5}]', null);
      perform public.hr_make_offer(v, (select x.version from private.hr_applicants x where x.id = v), v_wage + 40, 'hour', v_today + 21);
    elsif r.stage not in ('new', 'interview') then
      perform public.hr_move_applicant(v, (select x.version from private.hr_applicants x where x.id = v), r.stage, case r.stage when 'not_this_time' then 'Can''t work at weekends' end);
    end if;
    update private.hr_applicants x set applied_on = v_today - (22 - r.i::int) where x.id = v;
  end loop;
  perform set_config('request.jwt.claims', '', true);
end;
$function$;
revoke all on function private.demo_hr(uuid,uuid) from public, anon, authenticated;

CREATE OR REPLACE FUNCTION public.my_sign_in_is_shared()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select exists (select 1 from private.showcase_demo d where d.login_user_id = (select auth.uid()));
$function$;
revoke all on function my_sign_in_is_shared() from public, anon, authenticated;
grant execute on function my_sign_in_is_shared() to authenticated, service_role;

CREATE OR REPLACE FUNCTION private.shared_demo_read_only()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_demo uuid; v_org uuid;
begin
  -- a job, the builder, or a change that follows from another one (a person who is deleted takes their records along)
  if (select auth.uid()) is null or pg_trigger_depth() > 1 then return coalesce(new, old); end if;
  v_demo := private.shared_demo();
  if v_demo is null then return coalesce(new, old); end if;
  if tg_nargs = 0 then
    v_org := coalesce(new.organisation_id, old.organisation_id);
  else
    execute format('select p.organisation_id from private.%I p where p.id = $1', tg_argv[0]) into v_org using (to_jsonb(coalesce(new, old)) ->> tg_argv[1])::uuid;
  end if;
  if v_org is distinct from v_demo then return coalesce(new, old); end if;
  -- "opened" and "downloaded" are marks of reading
  if tg_op = 'UPDATE' and to_jsonb(new) - '{opened_at,downloaded_at}'::text[] = to_jsonb(old) - '{opened_at,downloaded_at}'::text[] then return new; end if;
  raise exception 'This example business is shared by many visitors, so this can''t be changed here. Start your own demo to try it.' using errcode = 'P0001', hint = 'shared_demo';
end;
$function$;
revoke all on function private.shared_demo_read_only() from public, anon, authenticated;

CREATE OR REPLACE FUNCTION public.workspace_context(p_slug text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  with me as (
    select (select auth.uid()) as uid
  ),
  org as (
    select o.* from public.organisations o
    where o.slug = lower(p_slug) and o.archived_at is null
  ),
  membership as (
    select m.id, m.role_id, r.key as role_key, r.name as role_name
    from public.memberships m
    join org on org.id = m.organisation_id
    join me on m.user_id = me.uid
    join public.roles r on r.id = m.role_id and r.organisation_id = m.organisation_id
    where m.status = 'active'
  ),
  mods as (
    select private.workspace_modules(org.id) as j from org
  ),
  perms as (
    select array_agg(rp.permission_key) as keys
    from public.role_permissions rp join membership on rp.role_id = membership.role_id
  ),
  assignments as (
    select ea.location_id, ea.department_id, ea.job_position_id
    from public.employee_assignments ea join membership on ea.membership_id = membership.id
  ),
  -- Departments this person can see (departments RLS), not archived.
  visible_departments as (
    select d.id, d.location_id from public.departments d join org on d.organisation_id = org.id
    where d.archived_at is null
  ),
  -- 20261210600200: the departments the person runs, by the single level rule (empty below
  -- department level; private.workspace_managed_departments, under the caller's RLS).
  managed as (
    select x.id from org, private.workspace_managed_departments(org.id) as x(id)
  )
  select case when not exists (select 1 from membership) then null else jsonb_build_object(
    'organisation', (select to_jsonb(org) from org),
    'membership_id', (select id from membership),
    'role', (select jsonb_build_object('id', role_id, 'key', role_key, 'name', role_name) from membership),
    'permissions', coalesce((select to_jsonb(keys) from perms where keys is not null), '[]'::jsonb),
    'modules', coalesce((select j -> 'modules' from mods), '[]'::jsonb),
    'org_modules', coalesce((select j -> 'org_modules' from mods), '[]'::jsonb),
    'granted_modules', coalesce((select j -> 'granted_modules' from mods), '[]'::jsonb),
    'plan', (select j -> 'plan' from mods),
    'profile', (
      select jsonb_build_object('full_name', p.full_name, 'preferred_name', p.preferred_name)
      from public.profiles p join me on p.id = me.uid),
    'organisations', coalesce((
      select jsonb_agg(jsonb_build_object('id', o.id, 'name', o.name, 'slug', o.slug) order by o.name)
      from public.organisations o where o.archived_at is null), '[]'::jsonb),
    'unread', (
      select count(*) from public.notifications n join org on org.id = n.organisation_id
      join me on n.recipient_id = me.uid where n.read_at is null),
    'assigned_location_ids', coalesce((
      select jsonb_agg(distinct a.location_id) from assignments a), '[]'::jsonb),
    'department_ids', coalesce((
      select jsonb_agg(distinct a.department_id) from assignments a
      join visible_departments vd on vd.id = a.department_id), '[]'::jsonb),
    'department_kinds', coalesce((
      select jsonb_agg(distinct d.kind) from assignments a
      join public.departments d on d.id = a.department_id
      join visible_departments vd on vd.id = d.id), '[]'::jsonb),
    'whole_property_location_ids', coalesce((
      select jsonb_agg(distinct a.location_id) from assignments a where a.department_id is null), '[]'::jsonb),
    'managed_department_ids', coalesce((select jsonb_agg(id order by id) from managed), '[]'::jsonb),
    'job_positions', coalesce((
      select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name) order by p.name, p.id)
      from public.job_positions p
      where p.id in (select a.job_position_id from assignments a)), '[]'::jsonb),
    -- 20261210600200: the single level rule (private.workspace_level).
    'workspace_level', (select private.workspace_level(org.id) from org),
    -- 20261217090000: properties and policy acceptances for the shell.
    'locations', coalesce((
      select jsonb_agg(jsonb_build_object('id', l.id, 'name', l.name, 'created_at', l.created_at)
                       order by l.name, l.id)
      from public.locations l join org on l.organisation_id = org.id
      where l.archived_at is null), '[]'::jsonb),
    'aup_versions', coalesce((
      select jsonb_agg(distinct la.version)
      from public.legal_acceptances la join me on la.user_id = me.uid
      where la.document = 'acceptable-use-policy'), '[]'::jsonb),
    -- 20270105100000: this session still has to pass two-step sign-in. Never in a demo (20270118030050).
    'two_step_pending', (select not org.is_demo and private.two_step_pending() from org),
    'shared_demo', (select org.is_demo and org.id is not distinct from private.shared_demo() from org)
  ) end;
$function$;
revoke all on function workspace_context(text) from public, anon, authenticated;
grant execute on function workspace_context(text) to authenticated, service_role;

CREATE OR REPLACE FUNCTION private.hr_job_org(p_slug text)
 RETURNS uuid
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select o.id from private.hr_job_pages j
  join public.organisations o on o.id = j.organisation_id and o.archived_at is null and o.suspended_at is null
  where j.slug = p_slug and private.hr_part_on(o.id, 'job_page')
    and not exists (select 1 from private.showcase_demo d where d.organisation_id = o.id)
    and (o.is_demo and not exists (select 1 from public.memberships m join auth.users u on u.id = m.user_id where m.organisation_id = o.id and u.is_anonymous)
         or not o.is_demo and exists (select 1 from private.app_settings a where a.key = 'jobs_public' and a.value = 'on'));
$function$;
revoke all on function private.hr_job_org(text) from public, anon, authenticated;

CREATE OR REPLACE FUNCTION private.two_step_ok(p_org uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select private.session_is_aal2() or exists (select 1 from public.organisations o where o.id = p_org and o.is_demo);
$function$;
revoke all on function private.two_step_ok(uuid) from public, anon, authenticated;

CREATE OR REPLACE FUNCTION private.two_step_owed()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select private.two_step_pending() and (
    exists (select 1 from private.platform_admins a where a.user_id = (select auth.uid()))
    or exists (select 1 from public.memberships m join public.organisations o on o.id = m.organisation_id where m.user_id = (select auth.uid()) and not o.is_demo)
    or not (exists (select 1 from public.memberships m where m.user_id = (select auth.uid()))
            or exists (select 1 from private.showcase_demo d where d.login_user_id = (select auth.uid()))));
$function$;
revoke all on function private.two_step_owed() from public, anon, authenticated;
grant execute on function private.two_step_owed() to authenticated;

-- What the migrations added.
drop function admin_create_demo(uuid,text,text,text,text,text[],date,uuid);
drop function admin_demo_bought(uuid);
drop function admin_demo_delete(uuid,text);
drop function admin_demo_end(uuid);
drop function admin_demo_new_link(uuid);
drop function admin_demo_retry(uuid);
drop function admin_demo_set_end(uuid,date);
drop function admin_demo_set_modules(uuid,text[]);
drop function admin_demos();
drop function demo_claim(text);
drop function demo_link(text);
drop function demo_make_account(text,text,text);
drop function demo_open_sample(text);
drop function my_demo_to_set_up();
drop function my_ended_demo(text);
drop function private.app_kind(uuid);
drop function private.bought_is_for_good();
drop function private.build_demo_copy(uuid,text);
drop function private.build_oakmere(uuid,uuid);
drop function private.demo_account(citext);
drop function private.demo_apply_modules(uuid);
drop function private.demo_build_login();
drop function private.demo_build_next();
drop function private.demo_by_token(text);
drop function private.demo_check_modules(text[]);
drop function private.demo_copies_max();
drop function private.demo_copies_now();
drop function private.demo_copy();
drop function private.demo_copy_name(uuid);
drop function private.demo_delete_business(uuid);
drop function private.demo_domain();
drop function private.demo_kind(uuid);
drop function private.demo_last_day(date);
drop function private.demo_link_password(text);
drop function private.demo_make_user(text,text,text);
drop function private.demo_modules_with_needs(text[]);
drop function private.demo_new_link(uuid);
drop function private.demo_not_public(uuid);
drop function private.demo_page_name(text);
drop function private.demo_pause_ended(uuid);
drop function private.demo_set_end(uuid,timestamp with time zone);
drop function private.demo_set_up();
drop function private.demo_slug();
drop function private.demo_to_set_up();
drop function private.demo_work();
drop function private.require_demo(uuid);
drop function private.require_demo_admin();

alter table private.demos rename to demos_given;
-- Its indexes give their names free, so that the migrations can be applied again later.
do $$
declare r record;
begin
  for r in select c.relname from pg_index i join pg_class c on c.oid = i.indexrelid where i.indrelid = 'private.demos_given'::regclass and c.relname not like 'demos\_given%' loop
    execute format('alter index private.%I rename to %I', r.relname, 'demos_given_' || r.relname);
  end loop;
end $$;
