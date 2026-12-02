-- F&B Hub · Access by approval + public demo sandbox (owner decisions, 02/12/2026)
--
-- 1. Businesses cannot create a workspace until the platform owner approves them:
--    creating an organisation needs a platform admin or an access grant for the
--    user's email. Invited staff still sign up and join existing workspaces.
-- 2. Visitors can request access through a public form (rate limited).
-- 3. "Try the demo": an anonymous visitor gets their own sample workspace,
--    deleted after 24 hours. Demo workspaces cannot invite anyone.

-- Platform administration ------------------------------------------------------
create table private.platform_admins (
  user_id uuid primary key references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);
comment on table private.platform_admins is 'F&B Hub platform owners. Managed with SQL only (not exposed through the API).';

create or replace function private.is_platform_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from private.platform_admins where user_id = (select auth.uid()));
$$;
revoke all on function private.is_platform_admin() from public;
grant execute on function private.is_platform_admin() to authenticated;

create or replace function public.am_platform_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.is_platform_admin();
$$;
revoke all on function public.am_platform_admin() from public, anon;
grant execute on function public.am_platform_admin() to authenticated;

-- Access grants and requests ---------------------------------------------------
create table public.access_grants (
  email citext primary key check (email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' and char_length(email) <= 254),
  note text check (note is null or char_length(note) <= 500),
  granted_by uuid default auth.uid() references auth.users (id) on delete set null,
  granted_at timestamptz not null default now()
);

create table public.access_requests (
  id uuid primary key default gen_random_uuid(),
  business_name text not null check (char_length(btrim(business_name)) between 2 and 120),
  contact_name text not null check (char_length(btrim(contact_name)) between 2 and 120),
  email citext not null check (email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' and char_length(email) <= 254),
  phone text check (phone is null or char_length(phone) <= 30),
  message text check (message is null or char_length(message) <= 1000),
  status text not null default 'new' check (status in ('new', 'granted', 'declined')),
  handled_by uuid references auth.users (id) on delete set null,
  handled_at timestamptz,
  created_at timestamptz not null default now()
);
create index access_requests_created_idx on public.access_requests (created_at desc);
create index access_requests_email_idx on public.access_requests (email);
create index access_grants_by_idx on public.access_grants (granted_by);
create index access_requests_by_idx on public.access_requests (handled_by);

alter table public.access_grants enable row level security;
alter table public.access_requests enable row level security;
grant select, insert, delete on public.access_grants to authenticated;
grant select on public.access_requests to authenticated;
grant update (status, handled_by, handled_at) on public.access_requests to authenticated;

create policy "Platform admins manage access grants" on public.access_grants
  for all to authenticated
  using ((select private.is_platform_admin()))
  with check ((select private.is_platform_admin()));
create policy "Platform admins read access requests" on public.access_requests
  for select to authenticated using ((select private.is_platform_admin()));
create policy "Platform admins handle access requests" on public.access_requests
  for update to authenticated
  using ((select private.is_platform_admin()))
  with check ((select private.is_platform_admin()));

-- Public form: anyone may ask for access. Limited to 3 per email per day and
-- 100 per day overall to blunt abuse; no data is returned.
create or replace function public.request_access(
  p_business_name text, p_contact_name text, p_email text, p_phone text default null, p_message text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select count(*) from public.access_requests where created_at > now() - interval '1 day') >= 100
     or (select count(*) from public.access_requests
         where email = lower(btrim(p_email))::extensions.citext and created_at > now() - interval '1 day') >= 3 then
    raise exception 'We have already received your request. We will be in touch.' using errcode = 'P0001';
  end if;
  insert into public.access_requests (business_name, contact_name, email, phone, message)
  values (btrim(p_business_name), btrim(p_contact_name), lower(btrim(p_email)),
          nullif(btrim(coalesce(p_phone, '')), ''), nullif(btrim(coalesce(p_message, '')), ''));
end;
$$;
revoke all on function public.request_access(text, text, text, text, text) from public;
grant execute on function public.request_access(text, text, text, text, text) to anon, authenticated;

-- Can the signed-in user create a workspace?
create or replace function public.can_create_organisation()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select not coalesce(((select auth.jwt()) ->> 'is_anonymous')::boolean, false)
    and (
      private.is_platform_admin()
      or exists (
        select 1 from public.access_grants g
        join auth.users u on u.email::extensions.citext = g.email
        where u.id = (select auth.uid())
      )
    );
$$;
revoke all on function public.can_create_organisation() from public, anon;
grant execute on function public.can_create_organisation() to authenticated;

-- Demo workspaces ----------------------------------------------------------------
alter table public.organisations
  add column is_demo boolean not null default false,
  add column demo_expires_at timestamptz;
create index organisations_demo_idx on public.organisations (demo_expires_at) where is_demo;

create table private.demo_sessions (
  user_id uuid primary key references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);

-- Every new organisation passes this gate (create_organisation inserts it).
create or replace function private.organisation_access_gate()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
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
$$;
revoke all on function private.organisation_access_gate() from public;
create trigger organisations_access_gate before insert on public.organisations
  for each row execute function private.organisation_access_gate();

create or replace function private.block_demo_invitations()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from public.organisations where id = new.organisation_id and is_demo) then
    raise exception 'Invitations are switched off in the demo.' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
revoke all on function private.block_demo_invitations() from public;
create trigger invitations_block_demo before insert on public.invitations
  for each row execute function private.block_demo_invitations();

-- Removes expired demo workspaces and the anonymous visitors who only had those.
create or replace function private.cleanup_demos()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_orgs uuid[];
begin
  select coalesce(array_agg(id), '{}') into v_orgs
  from public.organisations where is_demo and demo_expires_at < now();
  if cardinality(v_orgs) > 0 then
    delete from public.organisations where id = any (v_orgs);
    delete from public.audit_logs where organisation_id = any (v_orgs);
  end if;
  delete from auth.users u
  where u.is_anonymous and u.created_at < now() - interval '25 hours'
    and not exists (select 1 from public.memberships m where m.user_id = u.id);
end;
$$;
revoke all on function private.cleanup_demos() from public;

-- Fills a new demo workspace with a realistic sample hotel.
create or replace function private.seed_demo(p_org uuid, p_user uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_loc uuid;
  v_loc2 uuid;
  v_today date := private.org_today(p_org);
  v_tpl uuid;
  v_ver uuid;
  v_run uuid;
  v_item record;
  v_doc uuid;
  v_sop uuid;
  v_h uuid;
  v_mem uuid;
  v_skill uuid;
begin
  insert into public.organisation_modules (organisation_id, module_key)
  values (p_org, 'tasks'), (p_org, 'staff'), (p_org, 'handovers'), (p_org, 'sop_library'), (p_org, 'daily_operations')
  on conflict do nothing;

  select id into v_loc from public.locations where organisation_id = p_org order by created_at limit 1;
  insert into public.locations (organisation_id, name) values (p_org, 'Quayside Bistro') returning id into v_loc2;
  insert into public.departments (organisation_id, location_id, name, kind) values
    (p_org, v_loc, 'Kitchen', 'kitchen'), (p_org, v_loc, 'Restaurant', 'foh'), (p_org, v_loc, 'Bar', 'bar'),
    (p_org, v_loc, 'Housekeeping', 'housekeeping'), (p_org, v_loc, 'Reception', 'reception'),
    (p_org, v_loc2, 'Kitchen', 'kitchen'), (p_org, v_loc2, 'Front of house', 'foh');

  -- Checklists, with today's opening checks under way and one fridge out of range.
  v_tpl := public.save_checklist_template(p_org, null, v_loc, 'Kitchen opening checks',
    'Before breakfast service.', 'food_safety', 'daily', '{1,2,3,4,5,6,7}', '08:00',
    '[{"kind":"check","label":"Hand-wash stations stocked with soap and paper towels"},
      {"kind":"temperature","label":"Walk-in fridge","min":"0","max":"5","unit":"°C","guidance":"Read the display, then check with the probe."},
      {"kind":"temperature","label":"Freezer","min":"-25","max":"-18","unit":"°C"},
      {"kind":"check","label":"Probe thermometer cleaned and checked"},
      {"kind":"text","label":"Anything the head chef should know?","required":false}]'::jsonb);
  perform public.save_checklist_template(p_org, null, v_loc, 'Bar closing checks', null, 'closing', 'daily',
    '{1,2,3,4,5,6,7}', '23:30',
    '[{"kind":"check","label":"Glasswasher drained and cleaned"},{"kind":"check","label":"Fridges restocked"},
      {"kind":"temperature","label":"Bottle fridge","min":"1","max":"8","unit":"°C"},{"kind":"check","label":"Till cashed up"}]'::jsonb);
  perform public.save_checklist_template(p_org, null, v_loc2, 'Bistro opening checks', null, 'opening', 'daily',
    '{1,2,3,4,5,6,7}', '11:00',
    '[{"kind":"check","label":"Tables laid"},{"kind":"temperature","label":"Display fridge","min":"0","max":"5","unit":"°C"}]'::jsonb);

  select current_version_id into v_ver from public.checklist_templates where id = v_tpl;
  insert into public.checklist_runs (organisation_id, location_id, template_id, version_id, run_date)
  values (p_org, v_loc, v_tpl, v_ver, v_today) returning id into v_run;
  for v_item in select id, kind, position from public.checklist_items where version_id = v_ver order by position loop
    if v_item.position = 1 then
      insert into public.checklist_responses (client_id, organisation_id, run_id, item_id, value_bool, responded_at)
      values (gen_random_uuid(), p_org, v_run, v_item.id, true, now() - interval '50 minutes');
    elsif v_item.position = 2 then
      insert into public.checklist_responses (client_id, organisation_id, run_id, item_id, value_number, responded_at)
      values (gen_random_uuid(), p_org, v_run, v_item.id, 8, now() - interval '45 minutes');
    end if;
  end loop;

  -- Tasks
  insert into public.tasks (organisation_id, location_id, title, description, priority, due_at, assignee_id, recurrence) values
    (p_org, v_loc, 'Replace the bulb in the lift lobby', 'Guest mentioned it at check-in.', 'high', now() - interval '3 hours', null, 'none'),
    (p_org, v_loc, 'Deep clean the fryer', null, 'normal', now() + interval '1 day', p_user, 'none'),
    (p_org, v_loc, 'Restock minibars, rooms 10–14', null, 'normal', now() + interval '4 hours', p_user, 'daily'),
    (p_org, v_loc2, 'Order more oat milk', 'We ran out at 11:00 yesterday.', 'urgent', now() + interval '2 hours', null, 'none');

  -- Procedures: one approved (to read), one waiting for approval.
  insert into public.sop_documents (organisation_id, title) values (p_org, 'Handwashing') returning id into v_doc;
  insert into public.sop_versions (organisation_id, document_id, version_no, body, change_summary)
  values (p_org, v_doc, 1,
    E'# When\n- Before handling food\n- After breaks, bins and raw meat\n\n# How\n1. Wet hands with warm water\n2. Use soap and rub for **at least 20 seconds**\n3. Rinse and dry with a paper towel\n4. Turn the tap off with the towel',
    'First version') returning id into v_sop;
  perform public.sop_transition(v_sop, 'submit');
  perform public.sop_transition(v_sop, 'approve');
  insert into public.sop_documents (organisation_id, title) values (p_org, 'Allergen information for guests') returning id into v_doc;
  insert into public.sop_versions (organisation_id, document_id, version_no, body, change_summary)
  values (p_org, v_doc, 1,
    E'# Purpose\nGive guests accurate allergen information every time.\n\n# Steps\n1. Ask every table about allergies when taking the order\n2. Check the allergen matrix, never guess\n3. Tell the kitchen and mark the order\n4. If unsure, say so and ask the head chef',
    'New procedure for review') returning id into v_sop;
  perform public.sop_transition(v_sop, 'submit');

  -- Last night's handover with open issues.
  insert into public.handovers (organisation_id, location_id, shift_label, notes)
  values (p_org, v_loc, 'Night', 'Quiet night. Two late arrivals checked in after midnight.') returning id into v_h;
  insert into public.handover_items (organisation_id, handover_id, kind, body, severity) values
    (p_org, v_h, 'maintenance', 'Dishwasher door seal is leaking', 'important'),
    (p_org, v_h, 'guest', 'Room 12 asked for a 13:00 late checkout', 'normal'),
    (p_org, v_h, 'stock', 'Running low on oat milk at the bar', 'normal');

  -- Team records for the demo manager.
  select id into v_mem from public.memberships where organisation_id = p_org and user_id = p_user;
  insert into public.staff_profiles (membership_id, organisation_id, job_title, employment_type, start_date)
  values (v_mem, p_org, 'General Manager', 'full_time', v_today - 400);
  insert into public.onboarding_steps (organisation_id, title, position) values
    (p_org, 'Contract signed', 1), (p_org, 'Uniform issued', 2), (p_org, 'Fire safety briefing', 3),
    (p_org, 'Key procedures read and acknowledged', 4);
  insert into public.certificates (organisation_id, membership_id, name, issuer, issued_on, expires_on)
  values (p_org, v_mem, 'Level 3 Food Safety and Hygiene', 'Training provider', v_today - 1075, v_today + 20);
  insert into public.skills (organisation_id, name) values (p_org, 'Barista') returning id into v_skill;
  insert into public.staff_skills (organisation_id, membership_id, skill_id, level) values (p_org, v_mem, v_skill, 'trainer');
  insert into public.skills (organisation_id, name) values (p_org, 'Grill'), (p_org, 'Cellar management');
end;
$$;
revoke all on function private.seed_demo(uuid, uuid) from public;

-- Called right after an anonymous sign-in on the "Try the demo" page.
create or replace function public.start_demo()
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := (select auth.uid());
  v_slug text;
  v_org public.organisations;
begin
  if v_user is null or not coalesce(((select auth.jwt()) ->> 'is_anonymous')::boolean, false) then
    raise exception 'The demo is only for visitors who are not signed in.' using errcode = '42501';
  end if;

  select o.slug into v_slug
  from public.organisations o join public.memberships m on m.organisation_id = o.id
  where m.user_id = v_user and o.is_demo and o.demo_expires_at > now()
  limit 1;
  if v_slug is not null then
    return v_slug;
  end if;

  perform private.cleanup_demos();
  if (select count(*) from public.organisations where is_demo) >= 500 then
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
$$;
revoke all on function public.start_demo() from public, anon;
grant execute on function public.start_demo() to authenticated;
